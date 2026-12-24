// Tor „Kassenabrechnung / Zuzahlung extern“ (0181). In-Memory, kein Netz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createExternGate, externAbgerechnetKonflikt, sperrenFuer } from './extern-betrieb.js';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const M = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** @param {{ inhaber?: any, mitarbeiter?: any, fehler?: 'ich' | 'inhaber' | null, user?: string | null }} o */
function db({ inhaber = {}, mitarbeiter = {}, fehler = null, user = A } = {}) {
  const profile = /** @type {Record<string, any>} */ ({
    [A]: { id: A, role: 'owner', owner_id: null, kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura', ...inhaber },
    [M]: { id: M, role: 'employee', owner_id: A, kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura', ...mitarbeiter },
  });
  return {
    auth: { getUser: async () => ({ data: { user: user ? { id: user } : null } }) },
    from: () => {
      let id = ''; let spalten = '';
      const q = {
        select(/** @type {string} */ s) { spalten = s; return q; },
        eq(/** @type {string} */ _k, /** @type {string} */ v) { id = v; return q; },
        async maybeSingle() {
          const einstellung = spalten.includes('zuzahlung_kasse');
          if ((fehler === 'inhaber' && einstellung) || (fehler === 'ich' && !einstellung)) return { data: null, error: { code: '42703' } };
          return { data: profile[id] || null, error: null };
        },
      };
      return q;
    },
  };
}

/** @param {any} supabase @param {any} req */
async function lauf(supabase, req) {
  const erg = /** @type {any} */ ({ weiter: false, status: 200, body: null });
  const res = {
    status(/** @type {number} */ c) { erg.status = c; return res; },
    type() { return res; },
    json(/** @type {any} */ b) { erg.body = b; return res; },
    send(/** @type {any} */ b) { erg.body = b; return res; },
  };
  await createExternGate({ supabase })({ method: 'POST', headers: { authorization: 'Bearer t' }, query: {}, ...req }, res, () => { erg.weiter = true; });
  return erg;
}

const KASSE = ['/abrechnung/create', '/abrechnung/create-podologie', '/abrechnung/korrektur', '/abrechnung/x/upload-signed',
  '/abrechnung/zeile/x/vkz01-ausnahme', '/abrechnung/zuzahlungsforderung'];
const ZUZAHLUNG = [
  { path: '/belegliste', body: { type: 'zuzahlung' } }, { path: '/zuzahlung/korrektur' }, { path: '/zuzahlung/guthaben/x/verrechnen' },
  { path: '/mahnwesen/create', body: { prescriptionId: 'x' } }, { path: '/abrechnung/zuzahlungsforderung' },
  { method: 'GET', path: '/prescription/x/zuzahlungsrechnung' }, { method: 'GET', path: '/prescription/x/rechnung', query: { type: 'rzg_quittung' } },
];

test('Bestandspraxis ohne Einstellung: kein Weg gesperrt', async () => {
  for (const path of KASSE) assert.equal((await lauf(db(), { path })).weiter, true, path);
  for (const r of ZUZAHLUNG) assert.equal((await lauf(db(), r)).weiter, true, r.path);
});

test('Kassenabrechnung extern: jeder Erstellweg endet mit 409, auch anders geschrieben', async () => {
  const s = db({ inhaber: { kassenabrechnung_extern: true } });
  for (const path of [...KASSE, '/Abrechnung/CREATE', '/abrechnung/create/', '/abrechnung/create//']) {
    const r = await lauf(s, { path });
    assert.deepEqual([r.weiter, r.status, r.body?.code], [false, 409, 'KASSENABRECHNUNG_EXTERN'], path);
  }
  assert.equal((await lauf(s, { path: '/belegliste', body: { type: 'zuzahlung' } })).weiter, true, 'Zuzahlung bleibt eigene Einstellung');
});

test('Kassenabrechnung extern: Rückmeldungen und Zahlungen zu Altläufen bleiben offen', () => {
  for (const path of ['/abrechnung/x/mark-sent', '/abrechnung/x/annahme-bestaetigen', '/abrechnung/x/upload-zaa', '/abrechnung/x/zahlung', '/extern-abgerechnet']) {
    assert.deepEqual(sperrenFuer({ method: 'POST', path }), [], path);
  }
  assert.deepEqual(sperrenFuer({ method: 'PATCH', path: '/abrechnung/zeile/x/absetzung' }), []);
});

test('Zuzahlung extern: Kassieren, Beleg, Korrektur, Guthaben und Mahnung gesperrt; Storno frei', async () => {
  const s = db({ inhaber: { zuzahlung_kasse: 'extern' } });
  for (const r of ZUZAHLUNG) {
    const e = await lauf(s, r);
    assert.deepEqual([e.weiter, e.status], [false, 409], r.path);
  }
  for (const r of [
    { path: '/belegliste', body: { type: 'storno' } }, { path: '/belegliste', body: { type: 'verkauf' } },
    { path: '/mahnwesen/create', body: { ausfallrechnungId: 'x' } }, { path: '/abrechnung/create' },
    { method: 'GET', path: '/prescription/x/rechnung', query: { type: 'rechnung_privat' } }, { method: 'GET', path: '/belegliste' },
  ]) assert.equal((await lauf(s, r)).weiter, true, r.path);
});

test('Mitarbeiter: es zählt die Zeile des Inhabers, nie die eigene', async () => {
  assert.equal((await lauf(db({ user: M, inhaber: { kassenabrechnung_extern: true } }), { path: '/abrechnung/create' })).status, 409);
  assert.equal((await lauf(db({ user: M, mitarbeiter: { kassenabrechnung_extern: true } }), { path: '/abrechnung/create' })).weiter, true);
});

test('Lesefehler oder fehlende Spalten sperren mit 503', async () => {
  for (const s of [db({ fehler: 'ich' }), db({ fehler: 'inhaber' }), db({ inhaber: { kassenabrechnung_extern: undefined } }), db({ inhaber: { zuzahlung_kasse: null } })]) {
    const r = await lauf(s, { path: '/abrechnung/create' });
    assert.deepEqual([r.weiter, r.status, r.body?.code], [false, 503, 'EXTERN_NICHT_PRUEFBAR']);
  }
});

test('Druckwege tragen das Token in der Adresse', async () => {
  const s = db({ inhaber: { zuzahlung_kasse: 'extern' } });
  const r = await lauf(s, { method: 'GET', path: '/prescription/x/zuzahlungsrechnung', headers: {}, query: { token: 't' } });
  assert.equal(r.status, 409);
  assert.match(String(r.body), /anderen System/);
});

test('ohne Anmeldung antwortet die Route selbst', async () => {
  assert.equal((await lauf(db({ user: null }), { path: '/abrechnung/create' })).weiter, true);
  assert.equal((await lauf(db(), { path: '/abrechnung/create', headers: {} })).weiter, true);
});

test('markierte Verordnungen: Konflikt nennt nur Ids', () => {
  assert.equal(externAbgerechnetKonflikt([{ id: '1', extern_abgerechnet_am: null }]), null);
  const k = externAbgerechnetKonflikt([{ id: '1' }, { id: '2', extern_abgerechnet_am: '2026-12-01' }]);
  assert.deepEqual(k?.verordnungen, ['2']);
});

test('Verdrahtung: Tor vor allen Billing-Routern, Prüfung in allen drei Erstellwegen vor dem Anlegen', () => {
  const server = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');
  const ersteBilling = server.indexOf("app.use('/api/billing'");
  assert.ok(server.slice(ersteBilling, server.indexOf('\n', ersteBilling)).includes('createExternGate({ supabase })'));
  const routen = readFileSync(new URL('../api/abrechnung.routes.js', import.meta.url), 'utf8');
  for (const start of ["router.post('/abrechnung/create',", "router.post('/abrechnung/create-podologie',", "router.post('/abrechnung/korrektur',"]) {
    const teil = routen.slice(routen.indexOf(start));
    const pruefung = teil.indexOf('externAbgerechnetKonflikt(');
    const anlegen = teil.search(/\.from\('abrechnung'\)\s*\.insert\(/);
    assert.ok(pruefung > 0 && pruefung < anlegen, start);
  }
});

test('/create und /korrektur: erst verknüpfen, dann veröffentlichen; Fehler verwirft den Entwurf', () => {
  const routen = readFileSync(new URL('../api/abrechnung.routes.js', import.meta.url), 'utf8');
  for (const [start, fehler] of [["router.post('/abrechnung/create',", 'if (!await verknuepfeVerordnungen('], ["router.post('/abrechnung/korrektur',", 'await verknuepfeVerordnungen(']]) {
    const teil = routen.slice(routen.indexOf(start));
    const verknuepft = teil.indexOf(fehler);
    const veroeffentlicht = teil.indexOf('await registriereVeroeffentlicht(');
    assert.ok(verknuepft > 0 && verknuepft < veroeffentlicht, start);
    assert.match(teil.slice(verknuepft, verknuepft + 400), /status\(409\)\.json\(await verwirfOhneVerordnungen/);
  }
});

// Bewusst ohne Sperre, mit Grund. Eine neue Schreibroute lässt den Test scheitern, bis sie hier ODER in der Pfadliste steht.
const FREI = /** @type {Record<string, string>} */ ({
  'POST /abrechnung/annahmestellen': 'nur lesend: Annahmestellen bestimmen',
  'POST /abrechnung/preflight': 'nur lesend: Prüfung ohne Datei',
  'POST /abrechnung/absetzung-sperren': 'nur lesend: welche Absetzung ist noch zu klären',
  'POST /abrechnung/:id/artefakte/:versionId/ausmustern-wiederholen': 'räumt alte Dateien auf',
  'POST /abrechnung/:id/begleitzettel': 'fehlender Begleitzettel zu einer vorhandenen Datei, keine neue Abrechnung',
  'POST /abrechnung/:id/upload-zaa': 'hält Kassenantwort zu Altläufen fest',
  'POST /abrechnung/:id/mark-sent': 'hält Versand zu Altläufen fest',
  'POST /abrechnung/:id/annahme-bestaetigen': 'hält Annahme zu Altläufen fest',
  'POST /abrechnung/:id/zahlung': 'hält Zahlung der Kasse zu Altläufen fest',
  'POST /abrechnung/:id/belegnummern-nachtragen': 'schreibt nur die schon eingereichte Belegnummer fest, erzeugt keine Datei',
  'PATCH /abrechnung/zeile/:id/absetzung': 'hält Absetzung zu Altläufen fest',
  'PATCH /prescription/:id/position': 'Stammdaten der Verordnung',
  'PATCH /verordnung/:id/abrechnungsstatus': 'nur offen/bereit, erzeugt keine Datei',
  'POST /extern-abgerechnet': 'die Markierung selbst',
  'POST /podologie/behandlungen/:id/empfangsnachweis': 'Dokumentation der Behandlung',
  'POST /ausfall/create': 'Ausfallrechnung, keine Zuzahlung', 'PATCH /ausfall/:id/status': 'Ausfallrechnung, keine Zuzahlung',
  'PATCH /mahnwesen/:id/status': 'Stand einer vorhandenen Mahnung, bucht nichts',
  'POST /rechnungen/:id/zahlung': 'Zuzahlungsrechnungen sperrt die Datenbank (pruefe_rechnung_zahlung_owner)',
  'POST /rechnungen/:id/abschliessen': 'nur Privat, Selbstzahler, BG',
  'POST /rechnungen/:id/zahlungen/:zahlungId/storno': 'Rückabwicklung bleibt möglich',
  'POST /rechnungen/:id/zahlungen/:zahlungId/erstatten': 'Rückzahlung bleibt möglich',
  'POST /rechnungen/:id/storno': 'Rückabwicklung bleibt möglich',
});

test('jede Schreibroute der Abrechnung ist gesperrt oder ausdrücklich frei', () => {
  const ordner = new URL('../api/', import.meta.url);
  /** @type {string[]} */
  const routen = [];
  for (const datei of readdirSync(ordner)) {
    if (!datei.endsWith('.routes.js') || datei === 'warteliste.routes.js') continue; // Warteliste hängt an /api/warteliste
    for (const m of readFileSync(new URL(datei, ordner), 'utf8').matchAll(/router\.(post|put|patch|delete)\(\s*(['"`])(.+?)\2/g)) {
      routen.push(`${m[1].toUpperCase()} ${m[3]}`);
    }
  }
  assert.ok(routen.length > 25, 'Routen gefunden');
  const gesperrt = (/** @type {string} */ r) => {
    const [method, pfad] = r.split(' ');
    const path = pfad.replace(/:[A-Za-z]+/g, 'x');
    return [{}, { type: 'zuzahlung' }, { prescriptionId: 'x' }].some((body) => sperrenFuer({ method, path, body, query: {} }).length > 0);
  };
  assert.deepEqual(routen.filter((r) => !gesperrt(r) && !FREI[r]), [], 'Neue Route: in REGELN (extern-betrieb.js) sperren oder hier mit Grund freigeben');
  assert.deepEqual(Object.keys(FREI).filter((r) => !routen.includes(r) || gesperrt(r)), [], 'Freigabe ohne Route oder mit Sperre');
});
