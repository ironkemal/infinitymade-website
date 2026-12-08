// Handler-Tests für POST /team/mitarbeiter/:id/entfernen und /reaktivieren (S-77, Konsey 07.12.2026: Handler-Tests
// vor jeder Änderung an der Identitätsschicht). Der Router bleibt unverändert; Supabase (PostgREST + Auth) wird
// über ein ersetztes globalThis.fetch nachgestellt. Kein Netz, keine echte Datenbank.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { randomUUID } from 'node:crypto';

const SB = 'http://supabase.test';
process.env.SUPABASE_URL = SB;
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test';
delete process.env.SUPABASE_PUBLIC_URL; // SaaS-Zweig (istKutu() false)

/** @type {Record<string, any[]>} */
let tabellen = {};
/** @type {{ methode: string, pfad: string, query: Record<string, string>, body: any }[]} */
let aufrufe = [];
/** @type {Record<string, string>} */
let tokens = {};
let adminFehler = false;
/** @type {((body: any) => string | null) | null} */
let profilUpdateFehler = null;
const echtesFetch = globalThis.fetch;

const json = (/** @type {any} */ x, status = 200, extra = {}) =>
  new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json', ...extra } });

/** @param {string} spalte @param {string} wert @returns {(r: any) => boolean} */
function bedingung(spalte, wert) {
  if (wert.startsWith('eq.')) return (r) => String(r[spalte]) === wert.slice(3);
  if (wert === 'is.null') return (r) => r[spalte] == null;
  if (wert === 'is.true') return (r) => r[spalte] === true;
  if (wert === 'is.false') return (r) => r[spalte] === false;
  if (wert === 'not.is.false') return (r) => r[spalte] !== false;
  if (wert === 'not.is.null') return (r) => r[spalte] != null;
  throw new Error(`Fake-Supabase: Filter nicht unterstützt: ${spalte}=${wert}`);
}

/** @param {URLSearchParams} q @returns {(r: any) => boolean} */
function filterAus(q) {
  /** @type {((r: any) => boolean)[]} */
  const fs = [];
  for (const [k, v] of q.entries()) {
    if (['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)) continue;
    if (k === 'or') {
      const teile = v.replace(/^\(|\)$/g, '').split(',').map((t) => { const i = t.indexOf('.'); return bedingung(t.slice(0, i), t.slice(i + 1)); });
      fs.push((r) => teile.some((f) => f(r)));
    } else fs.push(bedingung(k, v));
  }
  return (r) => fs.every((f) => f(r));
}

/** @type {typeof fetch} */
async function fakeFetch(input, init) {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  if (url.origin !== SB) return echtesFetch(input, init);
  const methode = String(init?.method || (typeof input === 'object' && 'method' in input ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(init?.headers || (typeof input === 'object' && 'headers' in input ? input.headers : undefined));
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  const query = Object.fromEntries(url.searchParams.entries());
  aufrufe.push({ methode, pfad: url.pathname, query, body });

  if (url.pathname === '/auth/v1/user') {
    const token = (headers.get('authorization') || '').replace(/^Bearer /i, '');
    const id = tokens[token];
    if (!id) return json({ msg: 'invalid' }, 401);
    return json({ id, aud: 'authenticated', role: 'authenticated', email: `${id}@test.invalid`, app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
  }
  if (/^\/auth\/v1\/admin\/users\//.test(url.pathname) && methode === 'PUT') {
    if (adminFehler) return json({ msg: 'boom', code: 500, error_code: 'unexpected_failure' }, 500);
    return json({ id: url.pathname.split('/').pop(), aud: 'authenticated', role: 'authenticated', email: 'x@test.invalid', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' });
  }
  if (url.pathname === '/rest/v1/rpc/mitarbeiter_reaktivieren') { // Nachbild von 0164 (Lock entfällt im Einzelprozess)
    const p = (tabellen.profiles ||= []);
    const fehler = profilUpdateFehler ? profilUpdateFehler({ is_active: true }) : null;
    if (fehler) return json({ code: 'P0001', message: fehler, details: null, hint: null }, 400);
    const aktiv = p.filter((r) => r.owner_id === body.p_owner && r.role === 'employee' && r.is_active !== false && r.id !== body.p_mitarbeiter).length;
    if (body.p_limit !== null && aktiv >= body.p_limit) return json({ code: 'P0001', message: 'MITARBEITER_LIMIT', details: null, hint: null }, 400);
    const z = p.find((r) => r.id === body.p_mitarbeiter && r.owner_id === body.p_owner && r.role === 'employee' && r.is_active === false);
    if (!z) return json({ code: 'P0001', message: 'MITARBEITER_NICHT_REAKTIVIERBAR', details: null, hint: null }, 400);
    z.is_active = true;
    return json(null);
  }
  if (url.pathname.startsWith('/rest/v1/rpc/')) return json(null);
  if (url.pathname.startsWith('/rest/v1/')) {
    const tabelle = url.pathname.slice('/rest/v1/'.length);
    const zeilen = (tabellen[tabelle] ||= []);
    const passt = filterAus(url.searchParams);
    if (methode === 'GET' || methode === 'HEAD') {
      const treffer = zeilen.filter(passt);
      const extra = /count=exact/.test(headers.get('prefer') || '')
        ? { 'content-range': treffer.length ? `0-${treffer.length - 1}/${treffer.length}` : '*/0' } : {};
      if (methode === 'HEAD') return new Response(null, { status: 200, headers: extra });
      if (/vnd\.pgrst\.object/.test(headers.get('accept') || '')) {
        if (treffer.length === 1) return json(treffer[0], 200, extra);
        return json({ code: 'PGRST116', details: `The result contains ${treffer.length} rows`, hint: null, message: 'JSON object requested, multiple (or no) rows returned' }, 406);
      }
      return json(treffer, 200, extra);
    }
    if (methode === 'PATCH') {
      const fehler = tabelle === 'profiles' && profilUpdateFehler ? profilUpdateFehler(body) : null;
      if (fehler) return json({ code: 'P0001', message: fehler, details: null, hint: null }, 400);
      for (const r of zeilen.filter(passt)) Object.assign(r, body);
      return new Response(null, { status: 204 });
    }
    if (methode === 'DELETE') {
      tabellen[tabelle] = zeilen.filter((r) => !passt(r));
      return new Response(null, { status: 204 });
    }
    if (methode === 'POST') {
      const neu = Array.isArray(body) ? body : [body];
      for (const n of neu) {
        const schluessel = query.on_conflict;
        const vorhanden = schluessel ? zeilen.find((r) => r[schluessel] === n[schluessel]) : null;
        if (vorhanden) Object.assign(vorhanden, n); else zeilen.push({ ...n });
      }
      return new Response(null, { status: 201 });
    }
  }
  throw new Error(`Fake-Supabase: nicht behandelt: ${methode} ${url.pathname}${url.search}`);
}

globalThis.fetch = fakeFetch;
const { default: router } = await import('./mitarbeiter-zugang.js');
globalThis.fetch = fakeFetch; // supabase-js bindet fetch beim Erzeugen; sicherheitshalber erneut setzen

let zaehler = 0;
/** Frischer Zustand je Test; eigener Inhaber je Test, weil der Limiter je Inhaber zählt. */
function neuerFall({ ohneInhaber = false } = {}) {
  zaehler += 1;
  const owner = randomUUID(); // auth-js verlangt für Admin-Aufrufe echte UUIDs
  const ma = randomUUID();
  const fremd = randomUUID();
  aufrufe = [];
  adminFehler = false;
  profilUpdateFehler = null;
  tokens = { [`t-${owner}`]: owner, [`t-${ma}`]: ma };
  tabellen = {
    profiles: [
      { id: owner, role: ohneInhaber ? 'employee' : 'owner', owner_id: ohneInhaber ? 'x' : null, is_active: true, plan: 'enterprise', plan_status: 'active' },
      { id: ma, role: 'employee', owner_id: owner, is_active: true, ist_behandler: true, email: 'ma@praxis.test' },
      { id: fremd, role: 'employee', owner_id: randomUUID(), is_active: true, ist_behandler: true, email: 'fremd@praxis.test' },
    ],
    mitarbeiter_anstellung: [],
    employee_standort_plan: [{ owner_id: owner, employee_id: ma, business_id: 'b1', weekday: 1 }, { owner_id: owner, employee_id: ma, business_id: 'b2', weekday: 2 }],
    employee_business_assignments: [{ employee_id: ma, business_id: 'b1' }, { employee_id: ma, business_id: 'b2' }],
    box_lizenz_status: [],
    praxis_ueberschreibung: [],
    data_access_log: [],
  };
  return { owner, ma, fremd, tokenOwner: `t-${owner}`, tokenMa: `t-${ma}` };
}

/** @param {(base: string) => Promise<void>} fn */
async function mitServer(fn) {
  const app = express();
  app.use(express.json());
  app.use('/api', router);
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(undefined)));
  try { await fn(`http://127.0.0.1:${srv.address().port}/api`); } finally { srv.close(); }
}
const post = (/** @type {string} */ base, /** @type {string} */ pfad, /** @type {string} */ token) =>
  echtesFetch(`${base}${pfad}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: '{}' });
const adminAufrufe = () => aufrufe.filter((a) => /\/auth\/v1\/admin\/users\//.test(a.pfad));
const profil = (/** @type {string} */ id) => tabellen.profiles.find((p) => p.id === id);

const stumm = async (/** @type {() => Promise<void>} */ fn) => {
  const e = console.error;
  console.error = () => {};
  try { await fn(); } finally { console.error = e; }
};

// ── /entfernen ───────────────────────────────────────────────────────────────

test('entfernen: Mitarbeiter:in (kein Inhaber) wird abgewiesen, nichts verändert', async () => {
  const f = neuerFall();
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/entfernen`, f.tokenMa);
    assert.ok([401, 403].includes(r.status), `Status ${r.status}`);
  });
  assert.equal(adminAufrufe().length, 0);
  assert.equal(profil(f.ma).is_active, true);
});

test('entfernen: Konto eines anderen Inhabers → 404, kein Bann', async () => {
  const f = neuerFall();
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.fremd}/entfernen`, f.tokenOwner);
    assert.equal(r.status, 404);
  });
  assert.equal(adminAufrufe().length, 0);
  assert.equal(profil(f.fremd).is_active, true);
});

test('entfernen: Erfolg sperrt das Konto, beendet Sitzungen, deaktiviert das Profil und räumt den Einsatzplan auf', async () => {
  const f = neuerFall();
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/entfernen`, f.tokenOwner);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.ok(!j.aufraeumen_offen);
  });
  const admin = adminAufrufe();
  assert.equal(admin.length, 1);
  assert.equal(admin[0].body.ban_duration, '876000h');
  assert.equal(admin[0].body.app_metadata.einrichtung_hash, null);
  assert.ok(aufrufe.some((a) => a.pfad === '/rest/v1/rpc/auth_sitzungen_beenden' && a.body.p_user === f.ma));
  assert.equal(profil(f.ma).is_active, false);
  assert.equal(profil(f.ma).owner_id, f.owner, 'owner_id bleibt (GoBD)');
  assert.equal(tabellen.employee_standort_plan.filter((r) => r.employee_id === f.ma).length, 0);
  assert.equal(tabellen.mitarbeiter_anstellung.find((r) => r.employee_id === f.ma)?.austritt_am?.length, 10, 'Austrittsdatum vermerkt');
});

test('entfernen: Standort-Zuordnungen bleiben stehen, Auth-E-Mail wird nicht angefasst (S-77 Option B)', async () => {
  const f = neuerFall();
  await mitServer(async (b) => { assert.equal((await post(b, `/team/mitarbeiter/${f.ma}/entfernen`, f.tokenOwner)).status, 200); });
  assert.equal(tabellen.employee_business_assignments.filter((r) => r.employee_id === f.ma).length, 2);
  assert.ok(!aufrufe.some((a) => a.methode === 'DELETE' && a.pfad.endsWith('/employee_business_assignments')));
  assert.ok(!('email' in adminAufrufe()[0].body), 'Bann ändert die Auth-E-Mail nicht; Umschreiben wäre S-77 Variante A+ (Wieder-öffnen-Kriterien im Tutanak)');
  assert.equal(profil(f.ma).email, 'ma@praxis.test');
});

test('entfernen: scheitert der Bann, bleibt das Profil aktiv (500)', async () => {
  const f = neuerFall();
  adminFehler = true;
  await stumm(() => mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/entfernen`, f.tokenOwner);
    assert.equal(r.status, 500);
  }));
  assert.equal(profil(f.ma).is_active, true, 'ohne Bann kein Deaktivieren');
  assert.equal(tabellen.employee_standort_plan.filter((r) => r.employee_id === f.ma).length, 2, 'Einsatzplan unberührt');
});

test('entfernen: bereits entferntes Konto → 200 bereits_entfernt, kein zweiter Bann (idempotent)', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/entfernen`, f.tokenOwner);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).bereits_entfernt, true);
  });
  assert.equal(adminAufrufe().length, 0);
});

// ── /reaktivieren ────────────────────────────────────────────────────────────

test('reaktivieren: Mitarbeiter:in und fremdes Konto werden abgewiesen', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  profil(f.fremd).is_active = false;
  await mitServer(async (b) => {
    const a = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenMa);
    assert.ok([401, 403].includes(a.status), `Status ${a.status}`);
    assert.equal((await post(b, `/team/mitarbeiter/${f.fremd}/reaktivieren`, f.tokenOwner)).status, 404);
  });
  assert.equal(adminAufrufe().length, 0);
  assert.equal(profil(f.fremd).is_active, false);
});

test('reaktivieren: aktives Konto → 409', async () => {
  const f = neuerFall();
  await mitServer(async (b) => { assert.equal((await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner)).status, 409); });
  assert.equal(adminAufrufe().length, 0);
});

test('reaktivieren: Erfolg hebt den Bann auf, vergibt neuen Code und neues Passwort, beendet Sitzungen, hebt den Austritt auf', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  tabellen.mitarbeiter_anstellung.push({ employee_id: f.ma, owner_id: f.owner, austritt_am: '2026-12-01' });
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner);
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true);
    assert.match(j.einrichtungscode, /\S{4,}/);
    assert.ok(j.gueltig_bis);
  });
  const admin = adminAufrufe();
  assert.equal(admin.length, 1);
  assert.equal(admin[0].body.ban_duration, 'none');
  assert.ok(admin[0].body.password && admin[0].body.password.length >= 32, 'altes Passwort ungültig, Zufallspasswort gesetzt');
  assert.match(admin[0].body.app_metadata.einrichtung_hash, /^[0-9a-f]{16,}$/i);
  assert.ok(!('email' in admin[0].body), 'E-Mail bleibt unverändert');
  assert.equal(profil(f.ma).is_active, true);
  assert.ok(aufrufe.some((a) => a.pfad === '/rest/v1/rpc/auth_sitzungen_beenden'));
  assert.equal(tabellen.mitarbeiter_anstellung[0].austritt_am, null);
});

test('reaktivieren: scheitert das Entsperren, geht das Konto zurück in den gesperrten Zustand (500)', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  adminFehler = true;
  await stumm(() => mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner);
    assert.equal(r.status, 500);
  }));
  assert.equal(profil(f.ma).is_active, false, 'kein halb reaktiviertes Konto');
});

test('reaktivieren: DB-Sperre PLAN_LIMIT → 409 mit Code, keine Entsperrung', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  profilUpdateFehler = (b) => (b.is_active === true ? 'PLAN_LIMIT' : null);
  await stumm(() => mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner);
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, 'PLAN_LIMIT');
  }));
  assert.equal(adminAufrufe().length, 0);
  assert.equal(profil(f.ma).is_active, false);
});

test('reaktivieren: SaaS-Mitarbeitergrenze wird atomar in der RPC geprüft (409 MITARBEITER_LIMIT), ohne Entsperrung', async () => {
  const f = neuerFall();
  profil(f.owner).plan = 'starter'; // Grenze 2
  profil(f.ma).is_active = false;
  tabellen.profiles.push(
    { id: randomUUID(), role: 'employee', owner_id: f.owner, is_active: true },
    { id: randomUUID(), role: 'employee', owner_id: f.owner, is_active: true },
  );
  await stumm(() => mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner);
    assert.equal(r.status, 409);
    const j = await r.json();
    assert.equal(j.code, 'MITARBEITER_LIMIT');
    assert.match(j.error, /Plan erweitern anfragen/);
  }));
  const rpc = aufrufe.find((a) => a.pfad === '/rest/v1/rpc/mitarbeiter_reaktivieren');
  assert.deepEqual(rpc?.body, { p_owner: f.owner, p_mitarbeiter: f.ma, p_limit: 2 });
  assert.equal(adminAufrufe().length, 0);
  assert.equal(profil(f.ma).is_active, false);
});

test('reaktivieren: Behandlergrenze der Lizenz greift früh mit Klartext (409), ohne Entsperrung', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  profil(f.owner).ist_behandler = true;
  tabellen.box_lizenz_status = [{ max_behandler: 1, max_standorte: 1, modus: 'voll' }];
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner);
    assert.equal(r.status, 409);
    assert.equal((await r.json()).code, 'PLAN_LIMIT');
  });
  assert.equal(adminAufrufe().length, 0);
  assert.equal(profil(f.ma).is_active, false);
});

test('reaktivieren: Hinweis einsatzplan_pruefen nur bei mindestens zwei Standorten', async () => {
  const f = neuerFall();
  profil(f.ma).is_active = false;
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${f.ma}/reaktivieren`, f.tokenOwner);
    assert.equal(r.status, 200);
    assert.equal((await r.json()).einsatzplan_pruefen, true);
  });
  const g = neuerFall();
  profil(g.ma).is_active = false;
  tabellen.employee_business_assignments = tabellen.employee_business_assignments.filter((r) => r.business_id === 'b1');
  await mitServer(async (b) => {
    const r = await post(b, `/team/mitarbeiter/${g.ma}/reaktivieren`, g.tokenOwner);
    assert.equal(r.status, 200);
    assert.ok(!('einsatzplan_pruefen' in (await r.json())));
  });
});

test.after(() => { globalThis.fetch = echtesFetch; });
