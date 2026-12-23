// PATCH /prescription/:id/position prüft die Position gegen die Liste des eigenen Fachbereichs.
// Echter Router und echtes Supabase-SDK, HTTP nur synthetisch.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://position.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
/** @type {{ bereich: string|null, sektor: string, gespeichert: any[] }} */
const lage = { bereich: null, sektor: 'physiotherapy', gespeichert: [] };
/** @param {any} body @param {number} [status] */
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  if (url.pathname === '/rest/v1/profiles') return zeile({ id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', sector: lage.sektor });
  if (url.pathname === '/rest/v1/prescriptions' && options.method === 'PATCH') {
    lage.gespeichert.push(JSON.parse(options.body)); return new Response(null, { status: 204 });
  }
  if (url.pathname === '/rest/v1/prescriptions') return zeile({ id: 'rx', owner_id: 'inhaber', abrechnung_status: 'bereit', therapie_bereich: lage.bereich });
  throw new Error('Unerwarteter Aufruf ' + url.pathname);
});
const { default: router } = await import('./abrechnung.routes.js');
const app = express();
app.use(express.json(), router);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

/** @param {string|null} bereich @param {string} sektor @param {string} position */
async function setze(bereich, sektor, position) {
  Object.assign(lage, { bereich, sektor, gespeichert: [] });
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}/prescription/rx/position`, {
    method: 'PATCH', headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, body: JSON.stringify({ position }),
  });
  return [res.status, lage.gespeichert[0]?.heilmittel_position ?? null];
}

test('eigene Position wird als X-Vorlage gespeichert, auch aus der fünfstelligen Nummer', async () => {
  for (const [bereich, sektor, position, x] of /** @type {const} */ ([
    ['ergo', 'ergotherapie', 'X4102', 'X4102'], ['ergo', 'ergotherapie', '54102', 'X4102'],
    ['stimme', 'logopaedie', 'X3103', 'X3103'], ['stimme', 'logopaedie', '33103', 'X3103'],
    [null, 'ergotherapie', '54102', 'X4102'], [null, 'logopaedie', '33103', 'X3103'],
    ['physio', 'physiotherapy', '20501', 'X0501'], ['physio', 'physiotherapy', 'X0501', 'X0501'],
  ])) assert.deepEqual(await setze(bereich, sektor, position), [200, x], `${bereich}/${sektor} ${position}`);
});

test('fremde Position wird abgelehnt und nicht gespeichert', async () => {
  for (const [bereich, sektor, position] of /** @type {const} */ ([
    ['ergo', 'ergotherapie', 'X0501'], ['ergo', 'ergotherapie', '20501'], ['ergo', 'ergotherapie', '24102'],
    ['stimme', 'logopaedie', 'X4102'], ['physio', 'physiotherapy', 'X4102'],
  ])) assert.deepEqual(await setze(bereich, sektor, position), [400, null], `${bereich} ${position}`);
});
