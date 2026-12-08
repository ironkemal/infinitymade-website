// /api/team/public: owner_id geht in einen PostgREST-`.or()`-Filter (service_role). Ohne UUID-Prüfung
// liess sich der Filter erweitern (`<uuid>,role.neq.x`) und das Team aller Praxen auslesen.
// Ausserdem gilt dieselbe Buchbar-Bedingung wie bei /api/services/public (S-78, 0159).
// Synthetische Werte, keine DB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const start = source.indexOf("app.get('/api/team/public'");
const end = source.indexOf('// GET /api/krankenkassen', start);
assert.ok(start >= 0 && end > start);
const routeSource = source.slice(start, end);

const OWNER = '59000000-0000-4000-8000-00000000000b';
const ZEILEN = [
  { id: OWNER, owner_first_name: 'Test', owner_last_name: 'Inhaber', business_name: null, role: 'owner', avatar_url: null, is_active: true },
  { id: '59000000-0000-4000-8000-00000000000c', owner_first_name: null, owner_last_name: null, business_name: null, role: 'employee', avatar_url: null, is_active: false },
];

/** @param {{ buchbar?: any, rpcFehler?: any }} opt */
function fixture(opt = {}) {
  /** @type {any} */
  let handler;
  /** @type {any[]} */
  const rpcAufrufe = [];
  /** @type {string[]} */
  const orFilter = [];
  const kette = {
    select() { return kette; },
    or(/** @type {string} */ f) { orFilter.push(f); return Promise.resolve({ data: ZEILEN, error: null }); },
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
    UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    console: { error() {} },
  });
  return {
    rpcAufrufe,
    orFilter,
    async run(/** @type {any} */ query) {
      const res = { code: 200, body: /** @type {any} */ (undefined),
        status(/** @type {number} */ c) { this.code = c; return this; },
        json(/** @type {any} */ b) { this.body = b; return this; } };
      await handler({ query }, res);
      return res;
    },
  };
}

test('buchbare Praxis: aktives Team kommt, Filter nur mit der geprueften UUID', async () => {
  const f = fixture({ buchbar: true });
  const r = await f.run({ owner_id: OWNER });
  assert.equal(r.code, 200);
  assert.equal(JSON.stringify(r.body.team), JSON.stringify([{ id: OWNER, name: 'Test Inhaber', avatar_url: null }]));
  assert.equal(JSON.stringify(f.rpcAufrufe), JSON.stringify([['services_oeffentlich_buchbar', { p_konto: OWNER }]]));
  assert.equal(JSON.stringify(f.orFilter), JSON.stringify([`id.eq.${OWNER},owner_id.eq.${OWNER}`]));
});

for (const buchbar of [false, null]) {
  test(`nicht buchbare Praxis (${buchbar}): leeres Team, profiles wird nicht gelesen`, async () => {
    const f = fixture({ buchbar });
    const r = await f.run({ owner_id: OWNER });
    assert.equal(r.code, 200);
    assert.equal(r.body.team.length, 0);
    assert.equal(f.orFilter.length, 0);
  });
}

test('RPC-Fehler: 500, kein Team', async () => {
  const f = fixture({ rpcFehler: { message: 'synthetisch' } });
  const r = await f.run({ owner_id: OWNER });
  assert.equal(r.code, 500);
  assert.equal(f.orFilter.length, 0);
});

for (const owner_id of [undefined, '', 'abc', `${OWNER},role.neq.zzz`, `${OWNER})`, [OWNER, OWNER]]) {
  test(`ungueltige owner_id ${JSON.stringify(owner_id)}: 400 ohne DB-Zugriff`, async () => {
    const f = fixture({ buchbar: true });
    const r = await f.run({ owner_id });
    assert.equal(r.code, 400);
    assert.equal(f.rpcAufrufe.length, 0);
    assert.equal(f.orFilter.length, 0);
  });
}
