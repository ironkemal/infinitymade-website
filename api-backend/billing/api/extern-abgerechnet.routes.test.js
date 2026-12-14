// GET/POST /api/billing/extern-abgerechnet (Ops #419 Schritt 4). In-Memory-Adapter, keine Zugangsdaten, kein Netz.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-unused-key';
const { createExternAbgerechnetRouter } = await import('./extern-abgerechnet.routes.js');

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const FREMD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const id = (/** @type {number} */ n) => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
const sitzungen = (/** @type {number} */ n, tag = '2026-12-01') => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, status: 'done', done_at: `${tag}T09:0${i}:00Z` }));
const rx = (/** @type {number} */ n, extra = {}) => ({
  id: id(n), owner_id: T, therapie_bereich: 'physio', rezeptart: 'kassen', status: 'completed', abrechnung_status: 'bereit',
  abrechnung_id: null, belegnummer: null, extern_abgerechnet_am: null, ausstellungsdatum: '2026-11-01', anzahl_einheiten: 3,
  leads: { first_name: 'Test', last_name: 'Person' }, prescription_sessions: sitzungen(3), ...extra,
});

/** @param {any[]} rezepte @param {any[]} [behandlungen] @param {{ updFehler?: any[] }} [o] */
function fake(rezepte, behandlungen = [], { updFehler = [] } = {}) {
  const tabellen = /** @type {Record<string, any[]>} */ ({ prescriptions: rezepte, podologie_behandlungen: behandlungen });
  const s = {
    updates: 0,
    from(/** @type {string} */ tabelle) {
      /** @type {Array<(r: any) => boolean>} */
      const f = [];
      /** @type {any} */
      let patch = null; let bereich = [0, 1e9];
      const q = {
        select() { return q; }, order() { return q; }, limit() { return q; },
        update(/** @type {any} */ p) { patch = p; return q; },
        range(/** @type {number} */ a, /** @type {number} */ b) { bereich = [a, b]; return q; },
        eq(/** @type {string} */ k, /** @type {any} */ v) { f.push(r => r[k] === v); return q; },
        in(/** @type {string} */ k, /** @type {any[]} */ v) { f.push(r => v.includes(r[k])); return q; },
        is(/** @type {string} */ k, /** @type {any} */ v) { f.push(r => (r[k] ?? null) === v); return q; },
        not(/** @type {string} */ k) { f.push(r => r[k] != null); return q; },
        or(/** @type {string} */ a) {
          const t = a.split(',').map(x => /^(\w+)\.(is|eq)\.(\w+)$/.exec(x) || []);
          f.push(r => t.some(([, k, op, v]) => (op === 'is' ? r[k] == null : r[k] === v))); return q;
        },
        then(/** @type {any} */ ok, /** @type {any} */ nein) {
          if (patch) {
            s.updates += 1;
            const e = updFehler.shift();
            if (e) return Promise.resolve({ data: null, error: e }).then(ok, nein);
          }
          const t = tabellen[tabelle].filter(r => f.every(x => x(r)));
          if (patch) for (const r of t) Object.assign(r, patch);
          return Promise.resolve({ data: t.slice(bereich[0], bereich[1] + 1).map(r => ({ ...r })), error: null }).then(ok, nein);
        },
      };
      return q;
    },
  };
  return s;
}

/** @param {any} supabase @param {'get'|'post'} methode @param {any} [body] @param {any} [auth] */
async function ruf(supabase, methode, body, auth = { role: 'owner', userId: T, tenantId: T }) {
  /** @type {any[]} */
  const protokoll = [];
  const router = /** @type {any} */ (createExternAbgerechnetRouter({ supabase, heute: () => '2026-12-14', pauseMs: 0, log: /** @type {any} */ ((/** @type {any} */ _s, /** @type {any} */ e) => protokoll.push(e)) }));
  const stack = router.stack.find((/** @type {any} */ l) => l.route?.methods[methode]).route.stack;
  let status = 200;
  /** @type {any} */
  let antwort;
  const res = { status(/** @type {number} */ c) { status = c; return res; }, json(/** @type {any} */ v) { antwort = v; return res; } };
  const req = { auth, body, headers: {}, path: '/extern-abgerechnet' };
  let weiter = false;
  stack.at(-2).handle(req, res, () => { weiter = true; });   // requireOwner
  if (weiter) await stack.at(-1).handle(req, res);
  return { status, antwort, protokoll };
}

test('Mitarbeiter: 403, nichts geändert', async () => {
  const s = fake([rx(1)]);
  for (const m of /** @type {const} */ (['get', 'post'])) {
    assert.equal((await ruf(s, m, { ids: [id(1)], datum: '2026-12-10' }, { role: 'employee', userId: FREMD, tenantId: T })).status, 403);
  }
  assert.equal(s.updates, 0);
});

test('markieren und zurücknehmen, Protokoll mit altem und neuem Datum ohne Patientendaten', async () => {
  const daten = [rx(1), rx(2)];
  const s = fake(daten);
  const r = await ruf(s, 'post', { ids: [id(1), id(2)], datum: '2026-12-10' });
  assert.deepEqual([r.status, r.antwort], [200, { ok: true, anzahl: 2 }]);
  assert.deepEqual(daten.map(d => d.extern_abgerechnet_am), ['2026-12-10', '2026-12-10']);
  assert.equal(/** @type {any} */ (daten[0]).extern_abgerechnet_von, T);
  const z = await ruf(s, 'post', { ids: [id(1)], zuruecknehmen: true });
  assert.equal(z.status, 200);
  assert.deepEqual(daten.map(d => d.extern_abgerechnet_am), [null, '2026-12-10']);
  assert.deepEqual(z.protokoll.map(p => p.metadata), [{ alt: '2026-12-10', neu: null }]);
  assert.doesNotMatch(JSON.stringify([...r.protokoll, ...z.protokoll]), /Person/);
});

test('eine unpassende Verordnung: keine wird geändert', async () => {
  /** @type {Array<[string, any]>} */
  const faelle = [
    ['privat', { rezeptart: 'privat' }], ['BG', { rezeptart: 'bg' }], ['Entwurf', { status: 'parsed' }], ['storniert', { status: 'cancelled' }],
    ['in Abrechnung', { abrechnung_id: 'x', abrechnung_status: 'in_abrechnung' }], ['Belegnummer', { belegnummer: '1-1' }],
    ['abgesetzt', { abrechnung_status: 'rejected' }], ['teilabgesetzt', { abrechnung_status: 'teilabsetzung' }],
    ['schon markiert', { extern_abgerechnet_am: '2026-12-01' }], ['nichts erbracht', { prescription_sessions: [] }],
    ['vor Ausstellung', { ausstellungsdatum: '2026-12-11', prescription_sessions: sitzungen(3, '2026-12-01') }],
    ['vor letzter Behandlung', { prescription_sessions: sitzungen(3, '2026-12-12') }],
  ];
  for (const [name, extra] of faelle) {
    const s = fake([rx(1), rx(2, extra)]);
    const r = await ruf(s, 'post', { ids: [id(1), id(2)], datum: '2026-12-10' });
    assert.deepEqual([r.status, r.antwort.code, r.antwort.fehler?.map((/** @type {any} */ f) => f.id), s.updates], [422, 'NICHT_MARKIERBAR', [id(2)], 0], name);
  }
});

test('fremde, doppelte, falsche Ids und falsches Datum', async () => {
  const s = fake([rx(1), rx(2, { owner_id: FREMD })]);
  assert.equal((await ruf(s, 'post', { ids: [id(1), id(2)], datum: '2026-12-10' })).status, 404);
  assert.equal((await ruf(s, 'post', { ids: [id(1), id(1)], datum: '2026-12-10' })).status, 400);
  assert.equal((await ruf(s, 'post', { ids: ['1'], datum: '2026-12-10' })).status, 400);
  assert.equal((await ruf(s, 'post', { ids: [], datum: '2026-12-10' })).status, 400);
  assert.equal((await ruf(s, 'post', { ids: [id(1)], datum: '2026-02-30' })).status, 400);
  assert.equal((await ruf(s, 'post', { ids: [id(1)], datum: '2026-12-15' })).status, 422);
  assert.equal((await ruf(s, 'post', { ids: [id(2)], zuruecknehmen: true })).status, 404);
  assert.equal(s.updates, 0);
});

test('offene Einheiten: erst nach Bestätigung des Abbruchs; von Hand „bereit“ ist schon bestätigt', async () => {
  const s = fake([rx(1, { abrechnung_status: null, status: 'in_therapy', prescription_sessions: sitzungen(1) })]);
  const r = await ruf(s, 'post', { ids: [id(1)], datum: '2026-12-10' });
  assert.deepEqual([r.status, r.antwort.code, s.updates], [428, 'ABBRUCH_BESTAETIGEN', 0]);
  assert.equal((await ruf(s, 'post', { ids: [id(1)], datum: '2026-12-10', abbruchBestaetigt: true })).status, 200);
  assert.equal((await ruf(fake([rx(1, { prescription_sessions: sitzungen(1) })]), 'post', { ids: [id(1)], datum: '2026-12-10' })).status, 200);
});

test('Podologie zählt abrechenbare Behandlungstage', async () => {
  const podo = rx(1, { therapie_bereich: 'podo', prescription_sessions: [], anzahl_einheiten: 1 });
  assert.equal((await ruf(fake([podo]), 'post', { ids: [id(1)], datum: '2026-12-10' })).status, 422);
  const beh = [{ id: 'b1', owner_id: T, verordnung_id: id(1), behandlungsdatum: '2026-12-02', hpnr_codes: ['78010'], storniert_am: null }];
  assert.equal((await ruf(fake([podo], beh), 'post', { ids: [id(1)], datum: '2026-12-10' })).status, 200);
});

test('Sperrkonflikt wird wiederholt, CHECK-Verletzung meldet 409', async () => {
  const belegt = { code: 'PT409', message: 'PHYSIO_SOURCE_OWNER_BUSY' };
  const s = fake([rx(1)], [], { updFehler: [belegt, belegt] });
  assert.equal((await ruf(s, 'post', { ids: [id(1)], datum: '2026-12-10' })).status, 200);
  assert.equal(s.updates, 3);
  assert.equal((await ruf(fake([rx(1)], [], { updFehler: [{ code: '23514' }] }), 'post', { ids: [id(1)], datum: '2026-12-10' })).status, 409);
});

test('Liste: fertige zuerst, Abbrüche gekennzeichnet, nichts Erbrachtes und Unpassendes fehlt', async () => {
  const r = await ruf(fake([
    rx(1, { abrechnung_status: null, status: 'in_therapy', prescription_sessions: sitzungen(1) }), rx(2),
    rx(3, { prescription_sessions: [] , abrechnung_status: null }), rx(4, { rezeptart: 'privat' }), rx(5, { status: 'parsed' }),
    rx(6, { extern_abgerechnet_am: '2026-12-01' }), rx(7, { owner_id: FREMD }),
  ]), 'get');
  assert.deepEqual(r.antwort.offen.map((/** @type {any} */ z) => [z.id, z.abbruch, z.erbracht, z.verordnet]), [[id(2), false, 3, 3], [id(1), true, 1, 3]]);
  assert.deepEqual(r.antwort.markiert.map((/** @type {any} */ z) => z.id), [id(6)]);
});
