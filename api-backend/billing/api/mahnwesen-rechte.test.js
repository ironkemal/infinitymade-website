// G83: GET /mahnwesen/offene zeigt der Mitarbeit nur Forderungen der Praxen mit Recht „Abrechnung“, jede Art gleich. Erfundene Daten.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'http://mahnwesen-rechte.test';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-test-key';
const originalFetch = globalThis.fetch;
after(() => { globalThis.fetch = originalFetch; });
/** @type {{ rolle: string, rechte: string[], rechteFehler: boolean }} */
let s;
const PRAXEN = ['b1', 'b2', null];
const leads = { first_name: 'Mia', last_name: 'Test' };
/** @type {Record<string, any[]>} */
const TABELLEN = {
  prescriptions: PRAXEN.map((business_id) => ({ id: `rx-${business_id}`, business_id, zuzahlung_eur: 10, zuzahlung_befreit: false, abrechnung_id: 'a', leads })),
  ausfallrechnungen: PRAXEN.map((business_id) => ({ id: `af-${business_id}`, business_id, rechnung_nr: 1, amount_eur: 20, status: 'offen', created_at: '2026-01-02', faellig_am: '2026-01-16', leads })),
  invoices: PRAXEN.map((business_id) => ({ id: `re-${business_id}`, business_id, invoice_type: 'privat', status: 'sent', faellig_am: '2026-01-16', total_patient: 30, patient_name: 'Mia Test' })),
};
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(String(input));
  assert.equal(url.hostname, 'mahnwesen-rechte.test', 'Kein echter Backend-Zugriff erlaubt');
  const json = (/** @type {any} */ d, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json' } });
  const tabelle = url.pathname.split('/').at(-1) || '';
  const id = s.rolle === 'owner' ? 'inhaber' : 'team';
  if (url.pathname === '/auth/v1/user') return json({ id });
  if (tabelle === 'profiles') return json({ id, role: s.rolle, owner_id: s.rolle === 'owner' ? null : 'inhaber', is_active: true, plan_status: 'active', kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' });
  if (tabelle === 'get_my_permissions') return s.rechteFehler ? json({ message: 'kaputt' }, 500)
    : json([{ module: 'abrechnung', has_access: s.rechte.includes(JSON.parse(String(options.body)).p_business_id) }]);
  // Wie PostgREST: nur die angeforderten Spalten kommen zurück.
  const felder = String(url.searchParams.get('select')).replace(/\w+:\w+\([^)]*\)/g, 'leads').split(',').map((x) => x.trim());
  return json(Number(url.searchParams.get('offset') || 0) ? [] : (TABELLEN[tabelle] || []).map((z) => Object.fromEntries(Object.entries(z).filter(([k]) => felder.includes(k)))));
};
const { default: router } = await import('./mahnwesen.routes.js');
const griff = (/** @type {any} */ (router)).stack.find((/** @type {any} */ l) => l.route?.path === '/mahnwesen/offene').route.stack[0].handle;

/** @param {Partial<typeof s>} x @returns {Promise<string[]>} */
async function ids(x) {
  s = { rolle: 'employee', rechte: [], rechteFehler: false, ...x };
  /** @type {any} */ const r = { status: 200 };
  const res = { status(/** @type {number} */ c) { r.status = c; return res; }, json(/** @type {any} */ v) { r.body = v; return res; } };
  await griff({ headers: { authorization: 'Bearer synthetic-token' } }, res);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body.map((/** @type {any} */ f) => f.id).sort();
}

test('Mahnwesen-Liste: Inhaber sieht alles, Mitarbeit je Art nur ihre Praxen, ohne Praxis nichts', async () => {
  assert.equal((await ids({ rolle: 'owner' })).length, 9);
  assert.deepEqual(await ids({ rechte: ['b1'] }), ['af-b1', 're-b1', 'rx-b1']);
  assert.deepEqual(await ids({ rechte: ['b1', 'b2'] }), ['af-b1', 'af-b2', 're-b1', 're-b2', 'rx-b1', 'rx-b2']);
  assert.deepEqual(await ids({ rechte: [] }), []);
});
test('Mahnwesen-Liste: scheitert die Rechteabfrage, bleibt sie leer', async () => {
  assert.deepEqual(await ids({ rechte: ['b1', 'b2'], rechteFehler: true }), []);
});
