// S-78 (0159): /api/services/public liefert Leistungen nur, wenn die Praxis Online-Termine annimmt —
// dieselbe Bedingung wie die Policy services_oeffentlich_lesen. Synthetische Werte, keine DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { leistungenEinmalig } from '../lib/leistungen-einmalig.js';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const start = source.indexOf("app.get('/api/services/public'");
const end = source.indexOf('// GET /api/team/public', start);
assert.ok(start >= 0 && end > start);
const routeSource = source.slice(start, end);

const OWNER = '59000000-0000-4000-8000-00000000000a';
const ZEILEN = [{ id: 's1', name: 'Synthetische Leistung', duration: 30 }];

/** @param {{ buchbar?: any, rpcFehler?: any, zeilen?: any[], fehlerFolge?: any[] }} opt */
function fixture(opt = {}) {
  /** @type {any} */
  let handler;
  /** @type {any[]} */
  const rpcAufrufe = [];
  let tabellenLesen = 0;
  /** @type {string[]} */
  const selects = [];
  const kette = {
    select(/** @type {string} */ s) { selects.push(s); return kette; }, eq() { return kette; }, not() { return kette; },
    order() {
      const fehler = (opt.fehlerFolge || [])[tabellenLesen++];
      return Promise.resolve(fehler ? { data: null, error: fehler } : { data: opt.zeilen ?? ZEILEN, error: null });
    },
  };
  const supabase = {
    rpc: async (/** @type {string} */ name, /** @type {any} */ args) => {
      rpcAufrufe.push([name, args]);
      return { data: opt.buchbar ?? null, error: opt.rpcFehler ?? null };
    },
    from: () => kette,
  };
  vm.runInNewContext(routeSource, {
    app: { get: (/** @type {any} */ _p, /** @type {any} */ fn) => { handler = fn; } },
    supabase,
    leistungenEinmalig,
    UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    console: { error() {} },
  });
  return {
    rpcAufrufe,
    selects,
    get tabellenLesen() { return tabellenLesen; },
    async run(/** @type {any} */ query) {
      const res = { code: 200, body: /** @type {any} */ (undefined),
        status(/** @type {number} */ c) { this.code = c; return this; },
        json(/** @type {any} */ b) { this.body = b; return this; } };
      await handler({ query }, res);
      return res;
    },
  };
}

test('buchbare Praxis: Leistungen kommen, Pruefung mit owner_id', async () => {
  const f = fixture({ buchbar: true });
  const r = await f.run({ owner_id: OWNER });
  assert.equal(r.code, 200);
  // JSON-Vergleich: der Handler läuft in einem vm-Kontext (eigene Object-Prototypen).
  assert.equal(JSON.stringify(r.body.services), JSON.stringify(ZEILEN));
  assert.equal(JSON.stringify(f.rpcAufrufe), JSON.stringify([['services_oeffentlich_buchbar', { p_konto: OWNER }]]));
});

for (const buchbar of [false, null]) {
  test(`nicht buchbare Praxis (${buchbar}): leere Liste, services wird nicht gelesen`, async () => {
    const f = fixture({ buchbar });
    const r = await f.run({ owner_id: OWNER });
    assert.equal(r.code, 200);
    assert.deepEqual(Array.from(r.body.services), []);
    assert.equal(f.tabellenLesen, 0);
  });
}

test('RPC-Fehler: 500, keine Leistungen', async () => {
  const f = fixture({ rpcFehler: { message: 'synthetisch' } });
  const r = await f.run({ owner_id: OWNER });
  assert.equal(r.code, 500);
  assert.equal(f.tabellenLesen, 0);
});

for (const owner_id of [undefined, '', 'abc', `${OWNER},owner_id.neq.x`, [OWNER, OWNER]]) {
  test(`ungueltige owner_id ${JSON.stringify(owner_id)}: 400 ohne DB-Zugriff`, async () => {
    const f = fixture({ buchbar: true });
    const r = await f.run({ owner_id });
    assert.equal(r.code, 400);
    assert.equal(f.rpcAufrufe.length, 0);
    assert.equal(f.tabellenLesen, 0);
  });
}

test('zwei Standorte mit derselben Leistung: die Liste zeigt sie einmal (10.12.2026)', async () => {
  const zeile = (id, standort) => ({ id, name: 'Elektrotherapie', duration: 20, gkv_position_nr: 'X1302', kostentraeger_typ: null, description: null, standort: { archiviert_am: null }, _s: standort });
  const f = fixture({ buchbar: true, zeilen: [zeile('a', 1), zeile('b', 2), { id: 'c', name: 'Heiße Rolle', duration: 15, standort: { archiviert_am: null } }] });
  const res = await f.run({ owner_id: OWNER });
  assert.equal(res.code, 200);
  assert.deepEqual(res.body.services.map((/** @type {any} */ s) => s.id), ['a', 'c']);
});

test('online_buchbar=false fehlt in der Liste, das Feld selbst wird nicht ausgeliefert (0178)', async () => {
  const f = fixture({ buchbar: true, zeilen: [
    { id: 'a', name: 'KG', duration: 20, online_buchbar: true, standort: { archiviert_am: null } },
    { id: 'z', name: 'Hausbesuchszuschlag', duration: 10, online_buchbar: false, standort: { archiviert_am: null } },
    { id: 'n', name: 'Fango', duration: 20, online_buchbar: null, standort: null },
  ] });
  const res = await f.run({ owner_id: OWNER });
  assert.deepEqual(res.body.services.map((/** @type {any} */ s) => s.id), ['a', 'n']);
  assert.ok(res.body.services.every((/** @type {any} */ s) => !('online_buchbar' in s) && !('standort' in s)));
  assert.match(f.selects[0], /online_buchbar/);
});

test('ältere DB ohne online_buchbar bzw. Standort-Join (42703): Liste kommt trotzdem (onprem B1)', async () => {
  const fehlt = { code: '42703', message: 'synthetisch' };
  const f = fixture({ buchbar: true, fehlerFolge: [fehlt, fehlt] });
  const res = await f.run({ owner_id: OWNER });
  assert.equal(res.code, 200);
  assert.equal(JSON.stringify(res.body.services), JSON.stringify(ZEILEN));
  assert.equal(f.selects.length, 3);
  assert.doesNotMatch(f.selects[1], /online_buchbar/);
  assert.doesNotMatch(f.selects[2], /online_buchbar|standort/);
  const anderer = fixture({ buchbar: true, fehlerFolge: [{ code: '42501', message: 'synthetisch' }] });
  assert.equal((await anderer.run({ owner_id: OWNER })).code, 500, 'andere Fehler bleiben Fehler');
});
