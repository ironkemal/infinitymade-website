// Design-Entscheidung (für alle seit 25.12.2026): Entscheidung, Auth, Cache, Leckfreiheit (A02, A04, A08, A19, A20).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-dummy';
const { createDesignRouter, designNeuErlaubt } = await import('./design.js');

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
/**
 * @param {{ headers: Record<string, string | undefined>, auth?: { userId: string, tenantId: string, role: string } }} req
 * @param {{ status: (c: number) => { json: (b: unknown) => unknown } }} res
 * @param {() => void} next
 */
const fakeAuth = (req, res, next) => {
  const rolle = req.headers['x-rolle'];
  if (!rolle) return res.status(401).json({ error: 'Missing bearer token' });
  req.auth = { userId: 'u', tenantId: req.headers['x-tenant'] || T1, role: rolle };
  next();
};

test('rein: neu für jeden Mandanten und beide Rollen, nur der Notschalter gewinnt', () => {
  for (const tenantId of [T1, T2]) for (const role of ['owner', 'employee']) assert.equal(designNeuErlaubt({ tenantId, role }, {}), true, role);
  for (const aus of ['1', 'true', 'yes', 'on', 'JA', ' x ']) assert.equal(designNeuErlaubt({ tenantId: T1, role: 'owner' }, { DESIGN_NEU_AUS: aus }), false, 'AUS=' + aus);
  for (const an of ['', '0', 'false', 'no', 'off']) assert.equal(designNeuErlaubt({ tenantId: T1, role: 'owner' }, { DESIGN_NEU_AUS: an }), true, 'AUS=' + an);
  assert.equal(designNeuErlaubt({ tenantId: T1, role: 'admin' }, {}), false);
  assert.equal(designNeuErlaubt({ tenantId: null, role: 'owner' }, {}), false);
  assert.equal(designNeuErlaubt(null, {}), false);
});

test('rein: eine alte Pilotliste in der Umgebung schließt niemanden mehr aus', () => {
  const env = { DESIGN_NEU_PILOT_TENANTS: T1, DESIGN_NEU_PILOT_ROLLEN: 'owner' };
  assert.equal(designNeuErlaubt({ tenantId: T2, role: 'employee' }, env), true);
});

/**
 * @param {Record<string, string | undefined>} env
 * @param {(url: string) => Promise<void>} fn
 */
async function mitServer(env, fn) {
  const app = express();
  app.use('/api', createDesignRouter({ auth: fakeAuth, env }));
  const server = http.createServer(app);
  await /** @type {Promise<void>} */ (new Promise((r) => server.listen(0, '127.0.0.1', r)));
  try { await fn(`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}/api/design/entscheidung`); }
  finally { await new Promise((r) => server.close(r)); }
}

test('Route: 401 ohne Auth, private/no-store, nur {neu}; Notschalter wirkt', async () => {
  await mitServer({}, async (url) => {
    assert.equal((await fetch(url)).status, 401);
    const r = await fetch(url, { headers: { 'x-rolle': 'owner' } });
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('cache-control'), 'private, no-store');
    const body = await r.json();
    assert.deepEqual(body, { neu: true });
    assert.doesNotMatch(JSON.stringify(body) + [...r.headers.keys()].join(), new RegExp(T1));
  });
  await mitServer({ DESIGN_NEU_AUS: '1' }, async (url) => {
    assert.deepEqual(await (await fetch(url, { headers: { 'x-rolle': 'owner' } })).json(), { neu: false });
  });
});
