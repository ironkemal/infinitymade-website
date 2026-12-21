import test from 'node:test';
import assert from 'node:assert/strict';
import { createNurLesenGate, nurLesenBetroffen, NUR_LESEN_ANTWORT } from './nur-lesen.js';
import { praxisNurLesen } from './dagitim.js';

/** Fake: auth.getUser + profiles. */
function fakeSupabase({ users = {}, profiles = {}, fehler = false } = {}) {
  return {
    auth: { getUser: async (/** @type {string} */ t) => (users[t] ? { data: { user: { id: users[t] } }, error: null } : { data: { user: null }, error: { message: 'bad' } }) },
    from() {
      let id = null;
      const q = {
        select: () => q,
        eq: (/** @type {string} */ _k, /** @type {string} */ v) => { id = v; return q; },
        maybeSingle: async () => (fehler ? { data: null, error: { code: 'XX000' } } : { data: profiles[/** @type {string} */ (id)] || null, error: null }),
      };
      return q;
    },
  };
}

async function lauf(gate, { method = 'POST', path = '/patients', token = 't1' } = {}) {
  let status = 200; let body = null; let weiter = false;
  const res = { status(/** @type {number} */ s) { status = s; return this; }, json(/** @type {any} */ b) { body = b; return this; } };
  await gate({ method, path, headers: token ? { authorization: `Bearer ${token}` } : {} }, res, () => { weiter = true; });
  return { status, body, weiter };
}

const profile = (/** @type {string} */ st) => ({
  owner1: { id: 'owner1', role: 'owner', owner_id: null, plan_status: st },
  emp1: { id: 'emp1', role: 'employee', owner_id: 'owner1', plan_status: 'active' },
});
const users = { t1: 'owner1', t2: 'emp1' };
const saas = (/** @type {unknown} */ s) => ['canceled', 'expired', 'deleted'].includes(/** @type {string} */ (s));

test('Pfade: Lesen frei, Schreiben betroffen, Ausnahmen offen', () => {
  assert.equal(nurLesenBetroffen('GET', '/patients'), false);
  assert.equal(nurLesenBetroffen('HEAD', '/x'), false);
  assert.equal(nurLesenBetroffen('POST', '/patients'), true);
  assert.equal(nurLesenBetroffen('DELETE', '/abrechnung/abc'), true);
  assert.equal(nurLesenBetroffen('POST', '/support/tickets'), false);
  assert.equal(nurLesenBetroffen('POST', '/support/tickets/abc/messages'), false);
  assert.equal(nurLesenBetroffen('POST', '/lizenz/aktualisieren'), false);
  assert.equal(nurLesenBetroffen('POST', '/cockpit/praxen'), false);
  assert.equal(nurLesenBetroffen('POST', '/dsgvo/loeschen'), false);
});

test('praxisNurLesen: nur canceled/expired/deleted, nie auf der Box', () => {
  // SaaS (nicht Box) ist in der Testumgebung der Normalfall.
  for (const s of ['canceled', 'expired', 'deleted']) assert.equal(praxisNurLesen(s), true, s);
  for (const s of ['active', 'trial', 'past_due', 'pending', null, undefined, 3]) assert.equal(praxisNurLesen(s), false, String(s));
});

test('gekündigte Praxis: Schreiben 403 PRAXIS_NUR_LESEN, Lesen frei', async () => {
  const gate = createNurLesenGate({ supabase: fakeSupabase({ users, profiles: profile('canceled') }), nurLesen: saas });
  const r = await lauf(gate);
  assert.equal(r.status, 403); assert.equal(r.body.code, NUR_LESEN_ANTWORT.code); assert.equal(r.weiter, false);
  assert.equal((await lauf(gate, { method: 'GET' })).weiter, true);
  assert.equal((await lauf(gate, { path: '/support/tickets' })).weiter, true);
});

test('Mitarbeitende zählen nach Status der Inhaber:in', async () => {
  const gate = createNurLesenGate({ supabase: fakeSupabase({ users, profiles: profile('expired') }), nurLesen: saas });
  assert.equal((await lauf(gate, { token: 't2' })).status, 403);
  const aktiv = createNurLesenGate({ supabase: fakeSupabase({ users, profiles: profile('active') }), nurLesen: saas });
  assert.equal((await lauf(aktiv, { token: 't2' })).weiter, true);
  assert.equal((await lauf(aktiv)).weiter, true);
});

test('Lesefehler: fail-closed 503; Ausnahme im Tor: 503', async () => {
  const gate = createNurLesenGate({ supabase: fakeSupabase({ users, profiles: profile('active'), fehler: true }), nurLesen: saas });
  const r = await lauf(gate);
  assert.equal(r.status, 503); assert.equal(r.body.code, 'PRAXIS_STATUS_PRUEFUNG');
  const kaputt = createNurLesenGate({ supabase: { auth: { getUser: async () => { throw new Error('boom'); } } }, nurLesen: saas });
  assert.equal((await lauf(kaputt)).status, 503);
});

test('kein/falscher Token oder unbekanntes Konto: weiter (Route antwortet selbst)', async () => {
  const gate = createNurLesenGate({ supabase: fakeSupabase({ users, profiles: profile('canceled') }), nurLesen: saas });
  assert.equal((await lauf(gate, { token: null })).weiter, true);
  assert.equal((await lauf(gate, { token: 'falsch' })).weiter, true);
  const leer = createNurLesenGate({ supabase: fakeSupabase({ users, profiles: {} }), nurLesen: saas });
  assert.equal((await lauf(leer)).weiter, true);
});

test('Box: Tor aus, keine Datenbankabfrage', async () => {
  const gate = createNurLesenGate({ supabase: { auth: { getUser: () => { throw new Error('nicht aufrufen'); } } }, nurLesen: () => false });
  assert.equal((await lauf(gate)).weiter, true);
});

import fs from 'node:fs';
import { NUR_LESEN_PLAN_STATUS } from './dagitim.js';

test('Statusliste: Datenbank (0170), Server (dagitim.js) und Oberfläche (module/nur-lesen.js) stimmen überein', () => {
  const sortiert = (/** @type {string[]} */ a) => [...a].sort().join(',');
  const liste = (/** @type {string} */ text, /** @type {RegExp} */ re) => [...text.matchAll(re)].map((m) => [...m[1].matchAll(/'([a-z_]+)'/g)].map((x) => x[1]));
  const sql = fs.readFileSync(new URL('../db/migrations/0170_nur_lesen_gekuendigt.sql', import.meta.url), 'utf8');
  const sqlListen = liste(sql, /plan_status (?:NOT )?IN \(([^)]*)\)/g);
  assert.ok(sqlListen.length >= 2, 'beide Stellen in 0170 gefunden');
  const modul = fs.readFileSync(new URL('../../module/nur-lesen.js', import.meta.url), 'utf8');
  const modulListe = liste(modul, /NUR_LESEN_STATUS = \[([^\]]*)\]/g)[0];
  assert.ok(modulListe && modulListe.length > 0, 'Liste im Modul gefunden');
  const soll = sortiert([...NUR_LESEN_PLAN_STATUS]);
  for (const l of sqlListen) assert.equal(sortiert(l), soll, 'SQL');
  assert.equal(sortiert(modulListe), soll, 'Modul');
});

// ───────────────────────── Box-Tor (Vertragsende, Konsey 21.12.2026) ─────────────────────────
import { createKutuNurLesenGate, kutuNurLesenBetroffen, LIZENZ_NUR_LESEN_ANTWORT } from './nur-lesen.js';

function fakeLizenzDb(/** @type {any} */ zeile, /** @type {{ n: number }} */ zaehler = { n: 0 }, fehler = false) {
  return {
    from(/** @type {string} */ t) {
      assert.equal(t, 'box_lizenz_status');
      const q = { select: () => q, eq: () => q, maybeSingle: async () => { zaehler.n++; return fehler ? { data: null, error: { code: 'X' } } : { data: zeile, error: null }; } };
      return q;
    },
  };
}

test('Box-Tor: Pfade — Schreiben betroffen, Export/DSGVO/Lizenz/Support/lesende POSTs offen', () => {
  assert.equal(kutuNurLesenBetroffen('POST', '/booking/manual-create'), true);
  assert.equal(kutuNurLesenBetroffen('PATCH', '/rezept/abc'), true);
  assert.equal(kutuNurLesenBetroffen('DELETE', '/billing/abrechnung/1'), true);
  assert.equal(kutuNurLesenBetroffen('POST', '/ai/ocr'), true);
  assert.equal(kutuNurLesenBetroffen('GET', '/dsgvo/export'), false);
  assert.equal(kutuNurLesenBetroffen('GET', '/billing/datev/export'), false);
  assert.equal(kutuNurLesenBetroffen('GET', '/praxis-export'), false);
  assert.equal(kutuNurLesenBetroffen('POST', '/dsgvo/loeschen'), false);
  assert.equal(kutuNurLesenBetroffen('POST', '/lizenz/aktualisieren'), false);
  assert.equal(kutuNurLesenBetroffen('POST', '/support/tickets'), false);
  assert.equal(kutuNurLesenBetroffen('POST', '/setup/owner'), false);
  assert.equal(kutuNurLesenBetroffen('POST', '/patients/lookup'), false);
  assert.equal(kutuNurLesenBetroffen('POST', '/booking/get-slots'), false);
});

test('Box-Tor: modus nur_lesen → 403 LIZENZ_NUR_LESEN; voll → weiter; Export bleibt offen', async () => {
  const gate = createKutuNurLesenGate({ supabase: fakeLizenzDb({ modus: 'nur_lesen' }), istKutuFn: () => true });
  const w = await lauf(gate, { method: 'POST', path: '/booking/manual-create', token: null });
  assert.equal(w.status, 403); assert.deepEqual(w.body, LIZENZ_NUR_LESEN_ANTWORT); assert.equal(w.weiter, false);
  assert.equal((await lauf(gate, { method: 'GET', path: '/dsgvo/export' })).weiter, true);
  assert.equal((await lauf(gate, { method: 'POST', path: '/dsgvo/loeschen' })).weiter, true);
  assert.equal((await lauf(gate, { method: 'POST', path: '/lizenz/aktualisieren' })).weiter, true);
  const voll = createKutuNurLesenGate({ supabase: fakeLizenzDb({ modus: 'voll' }), istKutuFn: () => true });
  assert.equal((await lauf(voll, { method: 'POST', path: '/booking/manual-create' })).weiter, true);
  const ohne = createKutuNurLesenGate({ supabase: fakeLizenzDb({ modus: 'ohne_neue' }), istKutuFn: () => true });
  assert.equal((await lauf(ohne, { method: 'POST', path: '/booking/manual-create' })).weiter, true);
});

test('Box-Tor: SaaS aus (keine DB-Abfrage); Lesefehler/keine Zeile → fail-open; Modus wird zwischengespeichert', async () => {
  const z = { n: 0 };
  const saasGate = createKutuNurLesenGate({ supabase: fakeLizenzDb({ modus: 'nur_lesen' }, z), istKutuFn: () => false });
  assert.equal((await lauf(saasGate, { method: 'POST', path: '/x' })).weiter, true);
  assert.equal(z.n, 0);
  const kaputt = createKutuNurLesenGate({ supabase: fakeLizenzDb(null, { n: 0 }, true), istKutuFn: () => true });
  assert.equal((await lauf(kaputt, { method: 'POST', path: '/x' })).weiter, true);
  const leer = createKutuNurLesenGate({ supabase: fakeLizenzDb(null), istKutuFn: () => true });
  assert.equal((await lauf(leer, { method: 'POST', path: '/x' })).weiter, true);
  const z2 = { n: 0 }; let t = 1000;
  const cached = createKutuNurLesenGate({ supabase: fakeLizenzDb({ modus: 'nur_lesen' }, z2), istKutuFn: () => true, jetzt: () => t, ttlMs: 30_000 });
  await lauf(cached, { path: '/x' }); await lauf(cached, { path: '/y' });
  assert.equal(z2.n, 1);
  t += 31_000; await lauf(cached, { path: '/z' });
  assert.equal(z2.n, 2);
});
