import test from 'node:test';
import assert from 'node:assert/strict';
import { createPaket302Gate, istPaket302Pfad } from './paket302.js';
import { entitlementsFuer } from './entitlements.js';

/** Minimaler Fake: auth.getUser + profiles/praxis_ueberschreibung. */
function fakeSupabase({ users = {}, profiles = {}, ueber = null, ueberFehler = false, profilFehler = false } = {}) {
  return {
    auth: { getUser: async (/** @type {string} */ t) => (users[t] ? { data: { user: { id: users[t] } }, error: null } : { data: { user: null }, error: { message: 'bad' } }) },
    from(/** @type {string} */ tabelle) {
      let id = null;
      const q = {
        select: () => q,
        eq: (/** @type {string} */ _k, /** @type {string} */ v) => { id = v; return q; },
        maybeSingle: async () => {
          if (tabelle === 'praxis_ueberschreibung') return ueberFehler ? { data: null, error: { code: 'x' } } : { data: ueber, error: null };
          if (profilFehler) return { data: null, error: { code: 'XX000', message: 'db' } };
          return { data: profiles[/** @type {string} */ (id)] || null, error: null };
        },
      };
      return q;
    },
  };
}

async function lauf(gate, { method = 'POST', path = '/abrechnung/create', token = 't1' } = {}) {
  let status = 200; let body = null; let weiter = false;
  const res = { status(/** @type {number} */ s) { status = s; return this; }, json(/** @type {any} */ b) { body = b; return this; } };
  await gate({ method, path, headers: token ? { authorization: `Bearer ${token}` } : {} }, res, () => { weiter = true; });
  return { status, body, weiter };
}

const profile = (/** @type {string} */ plan, /** @type {string} */ st = 'active') => ({
  owner1: { id: 'owner1', role: 'owner', owner_id: null, plan, plan_status: st },
  emp1: { id: 'emp1', role: 'employee', owner_id: 'owner1', plan: 'mitarbeiter', plan_status: 'active' },
});
const users = { t1: 'owner1', t2: 'emp1' };

test('entitlements: abrechnung302 je Plan und Status', () => {
  const e = (/** @type {string} */ plan, /** @type {string} */ planStatus) => entitlementsFuer({ istKutu: false, plan, planStatus }).abrechnung302;
  assert.equal(e('starter', 'active'), false);
  assert.equal(e('professional', 'active'), true);
  assert.equal(e('klinik', 'trial'), true);
  assert.equal(e('enterprise', 'past_due'), true);
  assert.equal(e('professional', 'canceled'), true); // 9-Monats-Frist: Status sperrt nicht
  assert.equal(e('pending', 'active'), false);
  assert.equal(entitlementsFuer({ istKutu: true }).abrechnung302, true);
  assert.equal(entitlementsFuer({ istKutu: true, lizenz: { paket: 'solo', max_behandler: 1, stand: 'beendet' } }).abrechnung302, true);
});

test('Pfade: nur Erzeugen/Einreichen per POST', () => {
  for (const p of ['/abrechnung/create', '/abrechnung/create-podologie', '/abrechnung/korrektur', '/abrechnung/abc/upload-signed', '/abrechnung/abc/upload-zaa', '/abrechnung/abc/mark-sent', '/belegliste', '/abrechnung/zuzahlungsforderung']) assert.equal(istPaket302Pfad('POST', p), true, p);
  for (const [m, p] of [['GET', '/abrechnung/create'], ['GET', '/abrechnung/abc/dta-bytes'], ['GET', '/abrechnung/abc/artefakte/v/download'], ['GET', '/belegliste/export'], ['POST', '/abrechnung/preflight'], ['POST', '/abrechnung/abc/zahlung'], ['GET', '/belegliste'], ['POST', '/abrechnung/abc/annahme-bestaetigen']]) assert.equal(istPaket302Pfad(m, p), false, `${m} ${p}`);
});

test('Pfade: Schreibweise (Gross-/Kleinschreibung, Schrägstrich am Ende) umgeht das Gate nicht', () => {
  for (const p of ['/Abrechnung/create', '/abrechnung/CREATE', '/abrechnung/create/', '/ABRECHNUNG/Create-Podologie', '/abrechnung/ABC/Upload-Signed/', '/Belegliste/', '/abrechnung/zuzahlungsforderung//']) assert.equal(istPaket302Pfad('POST', p), true, p);
  assert.equal(istPaket302Pfad('post', '/abrechnung/create'), true);
  for (const p of ['/Belegliste/export', '/abrechnung/Preflight/', '/abrechnung/abc/dta-bytes/']) assert.equal(istPaket302Pfad('POST', p), false, p);
  assert.equal(istPaket302Pfad('GET', '/Abrechnung/Create'), false);
});

test('Starter: Erzeugen gesperrt (403 PAKET_302), Lesen frei', async () => {
  const gate = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('starter') }), kutu: () => false });
  const r = await lauf(gate);
  assert.equal(r.status, 403); assert.equal(r.body.code, 'PAKET_302'); assert.equal(r.weiter, false);
  const lesen = await lauf(gate, { method: 'GET', path: '/abrechnung/abc/dta-bytes' });
  assert.equal(lesen.weiter, true);
});

test('Professional/Klinik: erlaubt; Mitarbeiter:in zaehlt nach Plan des Inhabers', async () => {
  const gate = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('professional') }), kutu: () => false });
  assert.equal((await lauf(gate)).weiter, true);
  assert.equal((await lauf(gate, { token: 't2' })).weiter, true);
  const gesperrt = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('starter') }), kutu: () => false });
  assert.equal((await lauf(gesperrt, { token: 't2' })).status, 403);
});

test('gekuendigte Praxis (canceled/expired): wird NICHT gesperrt (9-Monats-Frist)', async () => {
  for (const st of ['canceled', 'expired']) {
    const gate = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('klinik', st) }), kutu: () => false });
    assert.equal((await lauf(gate)).weiter, true, st);
  }
});

test('Lesefehler der Datenbank: fail-closed 503 statt Durchlassen', async () => {
  const gate = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('professional'), profilFehler: true }), kutu: () => false });
  const r = await lauf(gate);
  assert.equal(r.status, 503); assert.equal(r.body.code, 'PAKET_302_PRUEFUNG'); assert.equal(r.weiter, false);
});

test('Box: immer durchgelassen, ohne Datenbankzugriff', async () => {
  const gate = createPaket302Gate({ supabase: { auth: { getUser: () => { throw new Error('nicht aufrufen'); } } }, kutu: () => true });
  assert.equal((await lauf(gate)).weiter, true);
});

test('Starter: abweichende Schreibweise wird ebenfalls mit 403 PAKET_302 abgewiesen', async () => {
  const gate = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('starter') }), kutu: () => false });
  for (const path of ['/Abrechnung/Create', '/abrechnung/create/']) {
    const r = await lauf(gate, { path });
    assert.equal(r.status, 403, path); assert.equal(r.body.code, 'PAKET_302');
  }
});

test('Kein/falscher Token: weiter (Route antwortet 401), Ausnahme im Gate: 503', async () => {
  const gate = createPaket302Gate({ supabase: fakeSupabase({ users, profiles: profile('starter') }), kutu: () => false });
  assert.equal((await lauf(gate, { token: null })).weiter, true);
  assert.equal((await lauf(gate, { token: 'falsch' })).weiter, true);
  const kaputt = createPaket302Gate({ supabase: { auth: { getUser: async () => { throw new Error('boom'); } } }, kutu: () => false });
  assert.equal((await lauf(kaputt)).status, 503);
});
