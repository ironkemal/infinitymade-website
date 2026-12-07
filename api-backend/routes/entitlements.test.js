// GET /api/entitlements — SaaS-Plan, Box ohne Lizenz, Box mit Lizenz, Nutzung, 401, Fehlerfall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-dummy';
const { createEntitlementsRouter } = await import('./entitlements.js');

const fakeAuth = (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
  if (!req.headers['x-user']) return res.status(401).json({ error: 'Missing bearer token' });
  req.auth = { userId: 'e1', tenantId: 'o1', role: 'employee' };
  next();
};

/** Minimaler Supabase-Ersatz: Kette bis zum await, Zaehler je Tabelle/Filter. */
function fakeSupabase({ owner = { id: 'o1', plan: 'professional', plan_status: 'active' }, counts = { mit: 3, beh: 4, std: 1, archiviert: 0 }, fehler = false, ohneArchivspalte = false } = {}) {
  const baue = (/** @type {string} */ tabelle) => {
    const st = { tabelle, filter: [] };
    /** @type {any} */
    const q = {
      select: () => q,
      eq: (/** @type {string} */ k, /** @type {any} */ v) => { st.filter.push(`${k}=${v}`); return q; },
      not: () => q,
      is: (/** @type {string} */ k, /** @type {any} */ v) => { st.filter.push(`${k}=${v}`); return q; },
      or: () => { st.filter.push('or'); return q; },
      maybeSingle: async () => ({ data: owner, error: null }),
      then: (/** @type {any} */ ok) => {
        const f = st.filter.join(',');
        const archivfilter = f.includes('archiviert_am=null');
        const count = tabelle === 'businesses' ? counts.std - (archivfilter ? counts.archiviert : 0) : f.includes('ist_behandler=true') ? counts.beh : counts.mit;
        const error = archivfilter && ohneArchivspalte ? { code: '42703' } : fehler ? { message: 'x' } : null;
        return Promise.resolve({ count, error }).then(ok);
      },
    };
    return q;
  };
  return { from: baue };
}

/** @param {any} router @param {(base: string) => Promise<void>} fn */
async function mitServer(router, fn) {
  const app = express();
  app.use('/api', router);
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  try { await fn(`http://127.0.0.1:${/** @type {any} */ (srv.address()).port}/api`); } finally { srv.close(); }
}

test('ohne Anmeldung 401', async () => {
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase(), auth: fakeAuth }), async (b) => {
    assert.equal((await fetch(`${b}/entitlements`)).status, 401);
  });
});

test('SaaS professional: Grenze 8, Nutzung aus Zaehlung', async () => {
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase(), auth: fakeAuth, kutu: () => false }), async (b) => {
    const r = await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.max_mitarbeiter, 8);
    assert.equal(j.mehrere_standorte, false);
    assert.deepEqual(j.nutzung, { mitarbeiter: 3, behandler: 4, standorte: 1 });
    assert.equal(r.headers.get('cache-control'), 'no-store');
  });
});

test('Box ohne Lizenz: unbegrenzt, Modus ohne_lizenz', async () => {
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase(), auth: fakeAuth, kutu: () => true }), async (b) => {
    const j = await (await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } })).json();
    assert.equal(j.modus, 'ohne_lizenz');
    assert.equal(j.max_mitarbeiter, null);
    assert.equal(j.mehrere_standorte, true);
  });
});

test('SaaS zählt aktive Standorte und bleibt vor der Archivmigration erreichbar', async () => {
  for (const [ohneArchivspalte, standorte] of [[false, 2], [true, 3]]) {
    const sb = fakeSupabase({ ohneArchivspalte: Boolean(ohneArchivspalte), counts: { mit: 3, beh: 4, std: 3, archiviert: 1 } });
    await mitServer(createEntitlementsRouter({ supabase: sb, auth: fakeAuth, kutu: () => false }), async (b) => {
      const r = await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } });
      assert.equal(r.status, 200);
      assert.equal((await r.json()).nutzung.standorte, standorte);
    });
  }
});

test('Box mit Lizenz: Paket und max_behandler aus der Lizenz', async () => {
  const lizenz = () => ({ paket: 'praxis', max_behandler: 5, stand: 'aktiv' });
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase(), auth: fakeAuth, kutu: () => true, lizenz }), async (b) => {
    const j = await (await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } })).json();
    assert.deepEqual([j.paket, j.max_behandler, j.mehrere_standorte], ['praxis', 5, false]);
  });
});

test('Zaehlfehler: 500 statt falscher Nutzung', async () => {
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase({ fehler: true }), auth: fakeAuth }), async (b) => {
    assert.equal((await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } })).status, 500);
  });
});

test('Box: lizenz-Zustand wird mitgeliefert, im SaaS nie', async () => {
  const zustand = { vorhanden: true, paket: 'praxis', modus: 'voll', hinweis: null };
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase(), auth: fakeAuth, kutu: () => true, lizenzZustand: () => zustand }), async (b) => {
    const r = await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } });
    assert.deepEqual((await r.json()).lizenz, zustand);
  });
  await mitServer(createEntitlementsRouter({ supabase: fakeSupabase(), auth: fakeAuth, kutu: () => false, lizenzZustand: () => zustand }), async (b) => {
    const r = await fetch(`${b}/entitlements`, { headers: { 'x-user': '1' } });
    assert.equal((await r.json()).lizenz, null);
  });
});
