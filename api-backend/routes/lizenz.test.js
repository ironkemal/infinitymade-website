// POST /api/lizenz/aktualisieren — Box-only, nur Inhaber:in, Fehler lassen die Lizenz unberuehrt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-dummy';
const { createLizenzRouter, lizenzAnzeige } = await import('./lizenz.js');

const authAls = (/** @type {{userId:string, tenantId:string}|null} */ wer) => (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
  if (!wer) return res.status(401).json({ error: 'Missing bearer token' });
  req.auth = { ...wer, role: wer.rolle || (wer.userId === wer.tenantId ? 'owner' : 'employee') };
  next();
};
const zustand = { vorhanden: true, paket: 'praxis', max_behandler: 3, max_standorte: 1, gueltig_bis: 1, pruefen_bis: 2, geprueft_am: 3, modus: 'voll', hinweis: null, uhr_unplausibel: false, aktiv: true, sperren: false, lizenz_nr: 7 };

async function mitServer(router, fn) {
  const app = express();
  app.use('/api', router);
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  try { await fn(`http://127.0.0.1:${srv.address().port}/api`); } finally { srv.close(); }
}
const post = (b) => fetch(`${b}/lizenz/aktualisieren`, { method: 'POST' });

test('ohne Anmeldung 401, SaaS 404, Mitarbeiter 403', async () => {
  const dienst = { erneuern: async () => { throw new Error('nicht aufrufen'); } };
  await mitServer(createLizenzRouter({ dienst, auth: authAls(null), kutu: () => true }), async (b) => assert.equal((await post(b)).status, 401));
  await mitServer(createLizenzRouter({ dienst, auth: authAls({ userId: 'o', tenantId: 'o' }), kutu: () => false }), async (b) => assert.equal((await post(b)).status, 404));
  await mitServer(createLizenzRouter({ dienst, auth: authAls({ userId: 'e', tenantId: 'o' }), kutu: () => true }), async (b) => assert.equal((await post(b)).status, 403));
});

test('Konto mit userId==tenantId aber Rolle employee (ohne Inhaber) wird abgewiesen (requireOwner)', async () => {
  const dienst = { erneuern: async () => { throw new Error('nicht aufrufen'); } };
  await mitServer(createLizenzRouter({ dienst, auth: authAls({ userId: 'x', tenantId: 'x', rolle: 'employee' }), kutu: () => true }), async (b) => assert.equal((await post(b)).status, 403));
});

test('Inhaber:in: Erfolg liefert nur Anzeigefelder', async () => {
  const dienst = { erneuern: async () => ({ ok: true, zustand }) };
  await mitServer(createLizenzRouter({ dienst, auth: authAls({ userId: 'o', tenantId: 'o' }), kutu: () => true }), async (b) => {
    const r = await post(b);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.equal(j.lizenz.paket, 'praxis');
    assert.ok(!('lizenz_nr' in j.lizenz) && !('sperren' in j.lizenz) && !('aktiv' in j.lizenz));
  });
});

test('Fehlergruende werden klar und ohne Interna gemeldet', async () => {
  const faelle = [['netz', 502], ['merkez_fehler', 502], ['unbekannt', 404], ['signatur_abgelehnt', 502], ['inaktiv', 409], ['keine_merkez_url', 409], ['zu_alt', 502], ['signatur', 502]];
  for (const [grund, status] of faelle) {
    const dienst = { erneuern: async () => ({ ok: false, grund, zustand }) };
    await mitServer(createLizenzRouter({ dienst, auth: authAls({ userId: 'o', tenantId: 'o' }), kutu: () => true }), async (b) => {
      const r = await post(b);
      assert.equal(r.status, status, grund);
      const j = await r.json();
      assert.ok(j.error && !/Error|stack|ECONN/.test(j.error), grund);
      assert.equal(j.code, grund);
    });
  }
});

test('Unerwarteter Fehler: 500 ohne Details', async () => {
  const dienst = { erneuern: async () => { throw new Error('geheim: db passwort'); } };
  await mitServer(createLizenzRouter({ dienst, auth: authAls({ userId: 'o', tenantId: 'o' }), kutu: () => true }), async (b) => {
    const r = await post(b);
    assert.equal(r.status, 500);
    assert.ok(!(await r.text()).includes('geheim'));
  });
});

test('lizenzAnzeige: null bleibt null', () => {
  assert.equal(lizenzAnzeige(null), null);
});
