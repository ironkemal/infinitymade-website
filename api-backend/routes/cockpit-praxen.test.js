import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { createCockpitPraxenRouter, OWNER_SPALTEN, baueEinrichtung, fachbereichVon, pruefePaketEingabe, pruefeAusnahmeEingabe } from './cockpit-praxen.js';

const OWNER = '11111111-1111-4111-8111-111111111111';
const OPS_AKTEUR = '22222222-2222-4222-8222-222222222222';
const STANDORT = '33333333-3333-4333-8333-333333333333';
const FREIGABE = '44444444-4444-4444-8444-444444444444';
const ANDERER_OWNER = '55555555-5555-4555-8555-555555555555';
const GEHEIM = 'DE89370400440532013000-GEHEIM';

function owner(extra = {}) {
  return {
    id: OWNER, business_name: 'Testpraxis', sector: 'ergotherapy', plan: 'starter', plan_status: 'active',
    trial_ends_at: null, billing_interval: 'month', current_period_end: null, created_at: '2026-01-01T00:00:00Z',
    is_active: true, avv_accepted_at: '2026-01-02T00:00:00Z', agb_accepted_at: null, deletion_scheduled_at: null,
    stripe_subscription_id: 'sub_secret', has_dta_pro: false, city: 'Köln', country: 'DE',
    ik_number: '123456789', praxis_logo_url: 'https://x/logo.png', praxis_stempel_path: null,
    iban: GEHEIM, steuernummer: '12/345/67890', ust_id: null, kim_adresse: 'a@kim.example', telematik_id: null,
    booking_slug: 'testpraxis', tablet_kiosk_pin_set: true, ausfall_enabled: false, booking_auto_approve: true,
    booking_request_link_enabled: true, gps_checkin_pruefen: false, datev_einstellungen: { konto: 1 },
    ...extra,
  };
}

function makeSupabase({
  owners = [owner()], employees = [], businesses = [], logFehler = false, updFehler = false,
  ausnahmen = [], ausnahmeTabelleFehlt = false, standortverwaltung = false, standortKonfigFehler = null,
  standortRpc = () => ({ data: { id: STANDORT, business_name: 'Zusatzstandort', archiviert_am: null }, error: null }),
} = {}) {
  const log = [];
  const selects = [];
  const updates = [];
  const upserts = [];
  const deletes = [];
  const logUpdates = [];
  const rpcAufrufe = [];
  return {
    log, selects, updates, upserts, deletes, logUpdates, rpcAufrufe,
    async rpc(name, args) {
      rpcAufrufe.push({ name, args });
      return standortRpc(name, args);
    },
    from(table) {
      const f = {};
      let ins = null;
      let upd = null;
      let ups = null;
      let del = false;
      let kopf = false;
      let nurAktiv = false;
      let oder = null;
      let bereich = null;
      const b = {
        select(cols, opts) { selects.push({ table, cols }); if (opts?.head) kopf = true; return b; },
        not(c, op, v) { if (c === 'is_active' && op === 'is' && v === false) nurAktiv = true; return b; },
        or(ausdruck) { oder = /id\.eq\.([^,]+),owner_id\.eq\.([^,]+)/.exec(ausdruck)?.[1] || null; return b; },
        range(von, bis) { bereich = [von, bis]; return b; },
        insert(row) { ins = row; return b; },
        update(p) { upd = p; return b; },
        upsert(r) { ups = r; return b; },
        delete() { del = true; return b; },
        eq(c, v) { f[c] = v; return b; },
        is(c, v) { f[c] = v; return b; },
        in(c, v) { f[c] = v; return b; },
        order() { return b; },
        limit() { return b; },
        async maybeSingle() {
          if (table === 'data_access_log' && ins) {
            if (logFehler) return { data: null, error: { code: 'X' } };
            log.push({ table, ...ins });
            return { data: { id: log.length }, error: null };
          }
          if (table === 'standort_ops_konfiguration') {
            assert.equal(f.id, true);
            return standortKonfigFehler
              ? { data: null, error: { code: standortKonfigFehler } }
              : { data: { aktiv: standortverwaltung }, error: null };
          }
          if (table === 'praxis_ueberschreibung') return ausnahmeTabelleFehlt ? { data: null, error: { code: '42P01' } } : { data: ausnahmen.find((a) => a.owner_id === f.owner_id) || null, error: null };
          if (table === 'profiles') return { data: owners.find((o) => o.id === f.id && f.role === 'owner') || null, error: null };
          return { data: null, error: null };
        },
        then(res, rej) { return run().then(res, rej); },
      };
      async function run() {
        const r = await run0();
        if (bereich && Array.isArray(r?.data)) return { ...r, data: r.data.slice(bereich[0], bereich[1] + 1) };
        return r;
      }
      async function run0() {
        // Kopfzählung (lib/praxis-nutzung.js zaehleNutzung): Regel der DB 0147 nachgebildet.
        if (kopf) {
          const aktiv = (z) => !nurAktiv || z.is_active !== false;
          if (table === 'profiles' && oder) {
            const n = owners.filter((o) => o.id === oder && o.ist_behandler === true && aktiv(o)).length
              + employees.filter((e) => e.owner_id === oder && e.ist_behandler === true && aktiv(e)).length;
            return { count: n, error: null };
          }
          if (table === 'profiles') return { count: employees.filter((e) => e.owner_id === f.owner_id && aktiv(e)).length, error: null };
          if (table === 'businesses') {
            return { count: businesses.filter((x) => x.owner_id === f.owner_id && (f.archiviert_am !== null || x.archiviert_am == null)).length, error: null };
          }
          return { count: 0, error: null };
        }
        if (ups) { upserts.push({ table, row: ups }); return { error: null }; }
        if (del) { deletes.push({ table, filter: { ...f } }); return { error: null }; }
        if (table === 'praxis_ueberschreibung') return ausnahmeTabelleFehlt ? { data: null, error: { code: '42P01' } } : { data: ausnahmen, error: null };
        if (table === 'data_access_log' && upd) { logUpdates.push({ id: f.id, patch: upd }); return { error: null }; }
        if (upd) { if (updFehler) return { error: { code: 'U' } }; updates.push({ table, patch: upd, filter: { ...f } }); return { error: null }; }
        if (ins) {
          if (logFehler) return { error: { code: 'X' } };
          log.push({ table, ...ins });
          return { error: null };
        }
        if (table === 'profiles' && f.role === 'owner') return { data: owners, error: null };
        if (table === 'profiles' && f.role === 'employee') return { data: employees.filter((e) => f.owner_id.includes(e.owner_id)), error: null };
        if (table === 'businesses') {
          return {
            data: businesses.filter((x) => (f.owner_id === x.owner_id || (Array.isArray(f.owner_id) && f.owner_id.includes(x.owner_id)))
              && (f.archiviert_am !== null || x.archiviert_am == null)),
            error: null,
          };
        }
        return { data: [], error: null };
      }
      return b;
    },
  };
}

async function call(supabase, path, rolle = 'support', { method = 'GET', body, akteurId = OPS_AKTEUR } = {}) {
  const erlaubt = [];
  const app = express();
  app.use('/praxen', createCockpitPraxenRouter({
    supabase,
    requireCockpitRole: (roles) => {
      erlaubt.push(roles);
      return (req, res, next) => {
        if (!roles.includes(rolle)) return res.status(403).json({ error: 'COCKPIT_ROLE_FORBIDDEN' });
        req.cockpitUser = { id: akteurId, role: rolle };
        return next();
      };
    },
  }));
  const srv = http.createServer(app);
  // An 127.0.0.1 binden: ohne Adresse lauscht der Server auf ::, und hält ein anderer Prozess denselben Port
  // auf 127.0.0.1, antwortet dieser (Flake 09.12.2026: "Client sent an HTTP request to an HTTPS server").
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const res = await fetch(`http://127.0.0.1:${srv.address().port}/praxen${path}`, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, body: await res.json(), erlaubt: erlaubt[0] };
  } finally { srv.close(); }
}

test('Detail: nur Ja/Nein für Bank/Steuer/KIM, keine Rohwerte, keine Personen', async () => {
  const sb = makeSupabase({
    employees: [{ owner_id: OWNER, is_active: true, ist_behandler: true }, { owner_id: OWNER, is_active: false, ist_behandler: true }, { owner_id: OWNER, is_active: true, ist_behandler: false }],
    businesses: [{ owner_id: OWNER, business_name: 'Standort A', sector: 'ergotherapy', is_default: true }],
  });
  const r = await call(sb, `/${OWNER}`);
  assert.equal(r.status, 200);
  const text = JSON.stringify(r.body);
  for (const roh of [GEHEIM, '12/345/67890', 'a@kim.example', 'sub_secret', '123456789', 'https://x/logo.png']) {
    assert.ok(!text.includes(roh), `Rohwert ${roh} darf nicht ausgeliefert werden`);
  }
  assert.equal(r.body.einrichtung.bankverbindung, true);
  assert.equal(r.body.einrichtung.kim, true);
  assert.equal(r.body.einrichtung.telematik_id, false);
  assert.equal(r.body.fachbereich, 'ergotherapie');
  assert.equal(r.body.paket.stripe_abo, true);
  assert.equal(r.body.grenzen.mitarbeiter_genutzt, 2);
  assert.equal(r.body.grenzen.behandler_genutzt, 1);
  assert.equal(r.body.grenzen.max_mitarbeiter, 2);
  assert.equal(r.body.grenzen.mitarbeiter_voll, true);
  assert.equal(r.body.standorte.length, 1);
});

test('Detail: Zugriffsprotokoll ohne E-Mail; Whitelist ohne select(*)', async () => {
  const sb = makeSupabase();
  const r = await call(sb, `/${OWNER}`, 'sales');
  assert.equal(r.status, 200);
  assert.deepEqual(sb.log, [{
    table: 'data_access_log', owner_id: OWNER, method: 'GET', path: '/api/cockpit/praxen/:ownerId',
    resource: 'betreiber_praxis', resource_id: OWNER, action: 'read',
    metadata: { ops_member_id: OPS_AKTEUR, ops_rolle: 'sales' },
  }]);
  assert.ok(sb.selects.every((s) => s.cols !== '*'));
  assert.ok(sb.selects.some((s) => s.cols === OWNER_SPALTEN));
  assert.ok(!/(^|,)(email|password|.*token.*|patient.*)(,|$)/i.test(OWNER_SPALTEN));
});

test('Detail: Protokoll schlägt fehl -> 503 und keine Daten', async () => {
  const r = await call(makeSupabase({ logFehler: true }), `/${OWNER}`);
  assert.equal(r.status, 503);
  assert.equal(r.body.error, 'COCKPIT_ACCESS_LOG_FAILED');
  assert.equal(r.body.einrichtung, undefined);
});

test('Detail: ungültige ID 400, unbekannte Praxis 404, kein Log bei 404', async () => {
  assert.equal((await call(makeSupabase(), '/abc')).status, 400);
  const sb = makeSupabase({ owners: [] });
  assert.equal((await call(sb, `/${OWNER}`)).status, 404);
  assert.equal(sb.log.length, 0);
});

test('Liste: Zahlen statt Personen, Rollen read-only für alle vier', async () => {
  const sb = makeSupabase({ employees: [{ owner_id: OWNER, is_active: true, ist_behandler: true }] });
  const r = await call(sb, '');
  assert.equal(r.status, 200);
  assert.deepEqual(r.erlaubt, ['founder', 'tech', 'support', 'sales']);
  assert.equal(r.body.praxen.length, 1);
  assert.equal(r.body.praxen[0].mitarbeiter, 1);
  assert.equal(r.body.praxen[0].name, 'Testpraxis');
  assert.equal(sb.log.length, 0);
  assert.ok(!JSON.stringify(r.body).includes(GEHEIM));
});

test('Hilfsfunktionen', () => {
  assert.equal(fachbereichVon('physiotherapy'), 'physiotherapie');
  assert.equal(fachbereichVon(null), 'unbekannt');
  assert.equal(baueEinrichtung({}).auto_annahme, false);
  assert.equal(baueEinrichtung({ datev_einstellungen: {} }).datev, false);
});

const morgen = () => new Date(Date.now() + 86400000).toISOString().slice(0, 10);
const gut = { plan: 'professional', plan_status: 'active', grund: 'Pilotvertrag vereinbart' };

test('Paket setzen: nur founder (support/sales/tech 403, nichts geschrieben)', async () => {
  for (const rolle of ['support', 'sales', 'tech']) {
    const sb = makeSupabase({ owners: [owner({ stripe_subscription_id: null })] });
    const r = await call(sb, `/${OWNER}/plan`, rolle, { method: 'POST', body: gut });
    assert.equal(r.status, 403, rolle);
    assert.equal(sb.updates.length + sb.log.length, 0);
  }
});

test('Paket setzen: founder schreibt, Protokoll vorher/nachher mit Grund', async () => {
  const sb = makeSupabase({ owners: [owner({ stripe_subscription_id: null })] });
  const r = await call(sb, `/${OWNER}/plan`, 'founder', { method: 'POST', body: gut });
  assert.equal(r.status, 200);
  assert.deepEqual(sb.updates, [{ table: 'profiles', patch: { plan: 'professional', plan_status: 'active' }, filter: { id: OWNER, role: 'owner' } }]);
  assert.equal(sb.log.length, 1);
  assert.equal(sb.log[0].action, 'update');
  assert.equal(sb.log[0].metadata.von.plan, 'starter');
  assert.equal(sb.log[0].metadata.nach.plan, 'professional');
  assert.equal(sb.log[0].metadata.grund, 'Pilotvertrag vereinbart');
  // Ergebnis wird an die Protokollzeile gehängt (Eintrag entsteht vor der Änderung)
  assert.deepEqual(sb.logUpdates, [{ id: 1, patch: { status_code: 200 } }]);
});

test('Paket setzen: schlägt die Änderung fehl, markiert das Protokoll 500 statt Erfolg', async () => {
  const sb = makeSupabase({ owners: [owner({ stripe_subscription_id: null })], updFehler: true });
  const r = await call(sb, `/${OWNER}/plan`, 'founder', { method: 'POST', body: gut });
  assert.equal(r.status, 500);
  assert.equal(sb.log.length, 1);
  assert.deepEqual(sb.logUpdates, [{ id: 1, patch: { status_code: 500 } }]);
});

test('Paket setzen: Stripe-Abo verlangt Bestätigung (409), mit Bestätigung geht es', async () => {
  const sb = makeSupabase();
  const r1 = await call(sb, `/${OWNER}/plan`, 'founder', { method: 'POST', body: gut });
  assert.equal(r1.status, 409);
  assert.equal(r1.body.error, 'STRIPE_ABO_AKTIV');
  assert.equal(sb.updates.length + sb.log.length, 0);
  const r2 = await call(sb, `/${OWNER}/plan`, 'founder', { method: 'POST', body: { ...gut, stripe_bestaetigt: true } });
  assert.equal(r2.status, 200);
  assert.equal(r2.body.stripe_abo, true);
  assert.equal(sb.log[0].metadata.stripe_abo, true);
});

test('Paket setzen: gelöschte Praxis 409, unbekannte 404, Protokollfehler 503 ohne Update', async () => {
  const del = makeSupabase({ owners: [owner({ plan_status: 'deleted', stripe_subscription_id: null })] });
  assert.equal((await call(del, `/${OWNER}/plan`, 'founder', { method: 'POST', body: gut })).status, 409);
  assert.equal(del.updates.length, 0);
  assert.equal((await call(makeSupabase({ owners: [] }), `/${OWNER}/plan`, 'founder', { method: 'POST', body: gut })).status, 404);
  const lf = makeSupabase({ owners: [owner({ stripe_subscription_id: null })], logFehler: true });
  const r = await call(lf, `/${OWNER}/plan`, 'founder', { method: 'POST', body: gut });
  assert.equal(r.status, 503);
  assert.equal(lf.updates.length, 0);
});

test('Eingabeprüfung: Plan, Status, Grund, Testdatum', () => {
  assert.equal(pruefePaketEingabe({ ...gut, plan: 'gold' }).error, 'INVALID_PLAN');
  assert.equal(pruefePaketEingabe({ ...gut, plan_status: 'deleted' }).error, 'INVALID_PLAN_STATUS');
  assert.equal(pruefePaketEingabe({ ...gut, plan_status: 'expired' }).error, 'INVALID_PLAN_STATUS');
  assert.equal(pruefePaketEingabe({ ...gut, grund: 'ok' }).error, 'INVALID_GRUND');
  assert.equal(pruefePaketEingabe({ ...gut, grund: 'x'.repeat(301) }).error, 'INVALID_GRUND');
  assert.equal(pruefePaketEingabe({ ...gut, plan_status: 'trial' }).error, 'INVALID_TRIAL_DATE');
  assert.equal(pruefePaketEingabe({ ...gut, plan_status: 'trial', trial_ends_at: '2020-01-01' }).error, 'INVALID_TRIAL_DATE');
  assert.equal(pruefePaketEingabe({ ...gut, plan_status: 'trial', trial_ends_at: '2099-01-01' }).error, 'INVALID_TRIAL_DATE');
  const ok = pruefePaketEingabe({ ...gut, plan_status: 'trial', trial_ends_at: morgen() });
  assert.equal(ok.ok, true);
  assert.ok(ok.trialEndsAt.endsWith('T23:59:59Z'));
});

const ausnahmeGut = { max_mitarbeiter: 5, grund: 'Pilotpraxis, drei Standorte geplant' };

test('Grenzen: Ausnahme hebt max_mitarbeiter, unbegrenzt = null, Standort-Freigabe', async () => {
  const sb = makeSupabase({ ausnahmen: [{ owner_id: OWNER, max_mitarbeiter: 5, mitarbeiter_unbegrenzt: false, mehrere_standorte: true }] });
  const r = await call(sb, `/${OWNER}`);
  assert.equal(r.body.grenzen.max_mitarbeiter, 5);
  assert.equal(r.body.grenzen.ausnahme, true);
  assert.equal(r.body.grenzen.mehrere_standorte_erlaubt, true);
  const liste = await call(sb, '');
  assert.equal(liste.body.praxen[0].max_mitarbeiter, 5);
  assert.equal(liste.body.praxen[0].ausnahme, true);
  const unb = makeSupabase({ ausnahmen: [{ owner_id: OWNER, max_mitarbeiter: null, mitarbeiter_unbegrenzt: true, mehrere_standorte: false }] });
  assert.equal((await call(unb, `/${OWNER}`)).body.grenzen.max_mitarbeiter, null);
});

test('Grenzen: Tabelle fehlt (Migration offen) -> es gilt der Plan, Ansicht läuft', async () => {
  const r = await call(makeSupabase({ ausnahmeTabelleFehlt: true }), `/${OWNER}`);
  assert.equal(r.status, 200);
  assert.equal(r.body.grenzen.max_mitarbeiter, 2);
  assert.equal(r.body.grenzen.ausnahme, false);
});

test('Ausnahme setzen: nur founder, Protokoll vor Upsert, Zurücksetzen löscht', async () => {
  for (const rolle of ['support', 'sales', 'tech']) {
    const sb = makeSupabase();
    assert.equal((await call(sb, `/${OWNER}/ausnahme`, rolle, { method: 'PUT', body: ausnahmeGut })).status, 403);
    assert.equal(sb.upserts.length + sb.log.length, 0);
  }
  const sb = makeSupabase();
  const r = await call(sb, `/${OWNER}/ausnahme`, 'founder', { method: 'PUT', body: ausnahmeGut });
  assert.equal(r.status, 200);
  assert.equal(sb.upserts[0].row.max_mitarbeiter, 5);
  assert.equal(sb.upserts[0].row.owner_id, OWNER);
  assert.equal(sb.log[0].resource, 'betreiber_ausnahme');
  assert.equal(sb.log[0].metadata.grund, ausnahmeGut.grund);
  assert.deepEqual(sb.logUpdates, [{ id: 1, patch: { status_code: 200 } }]);
  const sb2 = makeSupabase();
  const r2 = await call(sb2, `/${OWNER}/ausnahme`, 'founder', { method: 'PUT', body: { zuruecksetzen: true, grund: 'Ausnahme endet' } });
  assert.equal(r2.status, 200);
  assert.deepEqual(sb2.deletes, [{ table: 'praxis_ueberschreibung', filter: { owner_id: OWNER } }]);
});

test('Ausnahme setzen: Tabelle fehlt 503, Protokollfehler 503, gelöscht 409', async () => {
  const fehlt = makeSupabase({ ausnahmeTabelleFehlt: true });
  const r = await call(fehlt, `/${OWNER}/ausnahme`, 'founder', { method: 'PUT', body: ausnahmeGut });
  assert.equal(r.status, 503);
  assert.equal(fehlt.upserts.length, 0);
  const lf = makeSupabase({ logFehler: true });
  assert.equal((await call(lf, `/${OWNER}/ausnahme`, 'founder', { method: 'PUT', body: ausnahmeGut })).status, 503);
  assert.equal(lf.upserts.length, 0);
  const del = makeSupabase({ owners: [owner({ plan_status: 'deleted' })] });
  assert.equal((await call(del, `/${OWNER}/ausnahme`, 'founder', { method: 'PUT', body: ausnahmeGut })).status, 409);
});

test('Ausnahme-Eingabe: Grenzen und Widersprüche', () => {
  assert.equal(pruefeAusnahmeEingabe({ ...ausnahmeGut, grund: 'ab' }).error, 'INVALID_GRUND');
  assert.equal(pruefeAusnahmeEingabe({ ...ausnahmeGut, max_mitarbeiter: -1 }).error, 'INVALID_MAX_MITARBEITER');
  assert.equal(pruefeAusnahmeEingabe({ ...ausnahmeGut, max_mitarbeiter: 1.5 }).error, 'INVALID_MAX_MITARBEITER');
  assert.equal(pruefeAusnahmeEingabe({ ...ausnahmeGut, max_mitarbeiter: 5000 }).error, 'INVALID_MAX_MITARBEITER');
  assert.equal(pruefeAusnahmeEingabe({ ...ausnahmeGut, mitarbeiter_unbegrenzt: true }).error, 'MAX_UND_UNBEGRENZT');
  assert.equal(pruefeAusnahmeEingabe({ grund: 'Grund ok' }).error, 'NICHTS_ZU_SETZEN');
  assert.equal(pruefeAusnahmeEingabe({ grund: 'Grund ok', mehrere_standorte: true }).ok, true);
});

const standortEingabe = { freigabe_id: FREIGABE, name: 'Zusatzstandort', grund: 'Erweiterung der Praxis', rechtsperson_bestaetigt: true };
const statusEingabe = { archivieren: true, grund: 'Standortbetrieb eingestellt' };
const anlagePfad = `/${OWNER}/standorte`;
const statusPfad = `${anlagePfad}/${STANDORT}/status`;

test('Standortdetail und Liste bleiben auf älterer Produktdatenbank lesbar', async () => {
  for (const standortKonfigFehler of ['42P01', 'PGRST205']) {
    const sb = makeSupabase({
      businesses: [{ id: STANDORT, owner_id: OWNER, business_name: 'Standort A', is_default: true }],
      standortKonfigFehler,
    });
    const detail = await call(sb, `/${OWNER}`, 'founder');
    assert.equal(detail.status, 200);
    assert.equal(detail.body.standortverwaltung, false);
    assert.deepEqual(detail.body.standorte, [{ id: STANDORT, name: 'Standort A', fachbereich: 'unbekannt', hauptstandort: true, archiviert_am: null }]);
    assert.equal((await call(sb, '')).body.praxen[0].standorte, 1);
    assert.ok(sb.selects.every(({ cols }) => !cols.includes('archiviert_am')));
  }
});

test('Standortdetail führt archivierte Standorte separat und zählt nur aktive', async () => {
  const archiviert = '2026-01-02T00:00:00Z';
  const sb = makeSupabase({
    standortverwaltung: true,
    businesses: [
      { id: STANDORT, owner_id: OWNER, business_name: 'Standort A', is_default: true, archiviert_am: null },
      { id: FREIGABE, owner_id: OWNER, business_name: 'Standort B', is_default: false, archiviert_am: archiviert },
      { id: OPS_AKTEUR, owner_id: ANDERER_OWNER, business_name: 'Andere Praxis', is_default: true, archiviert_am: null },
    ],
  });
  const detail = await call(sb, `/${OWNER}`, 'founder');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.standortverwaltung, true);
  assert.equal(detail.body.grenzen.standorte_genutzt, 1);
  assert.deepEqual(detail.body.standorte.map(({ id, archiviert_am }) => [id, archiviert_am]), [[STANDORT, null], [FREIGABE, archiviert]]);
  assert.equal((await call(sb, '')).body.praxen[0].standorte, 1);
});

test('Standortänderungen sind ausschließlich founder mit verifiziertem Audit-Akteur erlaubt', async () => {
  const sb = makeSupabase();
  for (const rolle of ['support', 'sales', 'tech']) {
    for (const [path, body] of [[anlagePfad, standortEingabe], [statusPfad, statusEingabe]]) {
      const r = await call(sb, path, rolle, { method: 'POST', body });
      assert.equal(r.status, 403, rolle);
    }
  }
  const r = await call(sb, anlagePfad, 'founder', { method: 'POST', body: standortEingabe, akteurId: 'ungültig' });
  assert.equal(r.status, 403);
  assert.deepEqual(sb.rpcAufrufe, []);
});

test('Standortanlage und Statuswechsel prüfen IDs, Grenzen und explizite Bestätigung', async () => {
  const sb = makeSupabase();
  const faelle = [
    ['/keine-uuid/standorte', standortEingabe],
    [`${anlagePfad}/keine-uuid/status`, statusEingabe],
    [anlagePfad, { ...standortEingabe, freigabe_id: 1 }],
    [anlagePfad, { ...standortEingabe, name: '  A  ' }],
    [anlagePfad, { ...standortEingabe, name: 'x'.repeat(121) }],
    [anlagePfad, { ...standortEingabe, name: 'Ort\0 A' }],
    [anlagePfad, { ...standortEingabe, rechtsperson_bestaetigt: 'true' }],
    [anlagePfad, { ...standortEingabe, grund: 'abc' }],
    [statusPfad, { ...statusEingabe, archivieren: 1 }],
    [statusPfad, { ...statusEingabe, grund: 'x'.repeat(301) }],
  ];
  for (const [path, body] of faelle) {
    assert.equal((await call(sb, path, 'founder', { method: 'POST', body })).status, 400);
  }
  assert.deepEqual(sb.rpcAufrufe, []);
});

test('Standortanlage gibt Nutzer und Freigabe-ID unverändert an genau eine DB-Operation weiter', async () => {
  const sb = makeSupabase();
  const body = { ...standortEingabe, name: '  Zusatzstandort  ', akteur_id: ANDERER_OWNER, owner_id: ANDERER_OWNER };
  const r = await call(sb, anlagePfad, 'founder', { method: 'POST', body });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { id: STANDORT, business_name: 'Zusatzstandort', archiviert_am: null });
  const aufruf = {
    name: 'ops_standort_anlegen',
    args: { p_owner_id: OWNER, p_freigabe_id: FREIGABE, p_name: 'Zusatzstandort', p_grund: body.grund, p_akteur_id: OPS_AKTEUR },
  };
  assert.deepEqual(sb.rpcAufrufe, [aufruf]);
  assert.deepEqual((await call(sb, anlagePfad, 'founder', { method: 'POST', body })).body, r.body);
  assert.deepEqual(sb.rpcAufrufe, [aufruf, aufruf]);
  assert.deepEqual(sb.log, []);
  assert.deepEqual(sb.updates, []);
  assert.deepEqual(sb.upserts, []);
});

test('Statuswechsel lässt fremden Standort ablehnen und leitet Archivieren und Reaktivieren weiter', async () => {
  const sb = makeSupabase({
    standortRpc: (_name, args) => args.p_owner_id === OWNER
      ? { data: { id: STANDORT, business_name: 'Zusatzstandort', archiviert_am: args.p_archivieren ? '2026-01-02T00:00:00Z' : null }, error: null }
      : { data: null, error: { message: 'STANDORT_NICHT_GEFUNDEN' } },
  });
  const gepflegt = await call(sb, statusPfad, 'founder', { method: 'POST', body: statusEingabe });
  assert.equal(gepflegt.status, 200);
  assert.equal(gepflegt.body.archiviert_am, '2026-01-02T00:00:00Z');
  const aktiviert = await call(sb, statusPfad, 'founder', { method: 'POST', body: { ...statusEingabe, archivieren: false } });
  assert.equal(aktiviert.status, 200);
  assert.equal(aktiviert.body.archiviert_am, null);
  const fremd = await call(sb, `/${ANDERER_OWNER}/standorte/${STANDORT}/status`, 'founder', { method: 'POST', body: statusEingabe });
  assert.equal(fremd.status, 404);
  assert.deepEqual(fremd.body, { error: 'STANDORT_NICHT_GEFUNDEN' });
  assert.deepEqual(sb.rpcAufrufe[0], {
    name: 'ops_standort_status',
    args: { p_owner_id: OWNER, p_standort_id: STANDORT, p_archivieren: true, p_grund: statusEingabe.grund, p_akteur_id: OPS_AKTEUR },
  });
  assert.equal(sb.rpcAufrufe[1].args.p_archivieren, false);
  assert.equal(sb.rpcAufrufe[2].args.p_owner_id, ANDERER_OWNER);
  assert.deepEqual(sb.log, []);
});

test('Standort-RPC meldet stabile Konflikte und sperrt vor Migration oder bei DB-Fehler', async () => {
  const faelle = [
    [{ message: 'STANDORT_ZUKUNFTSTERMIN' }, 409, 'STANDORT_ZUKUNFTSTERMIN'],
    [{ message: 'STANDORT_HAUPTSTANDORT' }, 409, 'STANDORT_HAUPTSTANDORT'],
    [{ message: 'STANDORT_LIMIT' }, 409, 'STANDORT_LIMIT'],
    [{ message: 'STANDORT_FREIGABE_KONFLIKT' }, 409, 'STANDORT_FREIGABE_KONFLIKT'],
    [{ message: 'STANDORT_OPS_INAKTIV' }, 503, 'STANDORT_OPS_INAKTIV'],
    [{ code: 'PGRST202' }, 503, 'STANDORT_OPS_INAKTIV'],
    [{ code: 'XX000', message: 'Interne Fehlermeldung' }, 500, 'COCKPIT_STANDORT_WRITE_FAILED'],
  ];
  for (const [error, status, code] of faelle) {
    const sb = makeSupabase({ standortRpc: () => ({ error, data: null }) });
    const r = await call(sb, statusPfad, 'founder', { method: 'POST', body: statusEingabe });
    assert.equal(r.status, status);
    assert.deepEqual(r.body, { error: code });
    assert.equal(sb.rpcAufrufe.length, 1);
    assert.deepEqual(sb.log, []);
  }
});

test('A8: Behandler-Zählung wie DB 0147 — Inhaber:in zählt, ist_behandler NULL/false nicht, inaktive nicht', async () => {
  const sb = makeSupabase({
    owners: [owner({ ist_behandler: true })],
    employees: [
      { owner_id: OWNER, is_active: true, ist_behandler: true },
      { owner_id: OWNER, is_active: true, ist_behandler: null },
      { owner_id: OWNER, is_active: true, ist_behandler: false },
      { owner_id: OWNER, is_active: false, ist_behandler: true },
      { owner_id: ANDERER_OWNER, is_active: true, ist_behandler: true },
    ],
  });
  const detail = await call(sb, `/${OWNER}`, 'founder');
  assert.equal(detail.status, 200);
  assert.equal(detail.body.grenzen.behandler_genutzt, 2);   // Inhaber:in + 1 Mitarbeiter:in mit true
  assert.equal(detail.body.grenzen.mitarbeiter_genutzt, 3); // aktive Mitarbeiter:innen, Inhaber:in nicht
  const liste = await call(sb, '');
  assert.equal(liste.body.praxen[0].mitarbeiter, 3);
});

test('A5: Plan-Vorschau zeigt Überschreitung ohne etwas zu ändern', async () => {
  const sb = makeSupabase({
    owners: [owner({ plan: 'klinik', stripe_subscription_id: null })],
    employees: Array.from({ length: 4 }, () => ({ owner_id: OWNER, is_active: true, ist_behandler: true })),
    standortverwaltung: true,
    businesses: [
      { id: STANDORT, owner_id: OWNER, business_name: 'A', is_default: true, archiviert_am: null },
      { id: FREIGABE, owner_id: OWNER, business_name: 'B', is_default: false, archiviert_am: null },
    ],
  });
  const r = await call(sb, `/${OWNER}/plan-vorschau?plan=starter`, 'support');
  assert.equal(r.status, 200);
  assert.equal(r.body.ueberschreitung, true);
  assert.deepEqual(r.body.punkte.map((p) => [p.art, p.genutzt, p.grenze]), [['mitarbeiter', 4, 2], ['standorte', 2, 1]]);
  assert.equal(sb.updates.length, 0);
  assert.equal((await call(sb, `/${OWNER}/plan-vorschau?plan=enterprise`, 'support')).body.ueberschreitung, false);
  assert.equal((await call(sb, `/${OWNER}/plan-vorschau?plan=gold`, 'support')).status, 400);
  assert.equal((await call(sb, `/abc/plan-vorschau?plan=starter`, 'support')).status, 400);
});

test('A5: Planwechsel über die Grenze braucht Bestätigung (409), danach wird gesetzt; Protokoll nennt die Art', async () => {
  const sb = makeSupabase({
    owners: [owner({ plan: 'professional', stripe_subscription_id: null })],
    employees: Array.from({ length: 3 }, () => ({ owner_id: OWNER, is_active: true, ist_behandler: false })),
  });
  const body = { plan: 'starter', plan_status: 'active', grund: 'Downgrade auf Wunsch' };
  const ohne = await call(sb, `/${OWNER}/plan`, 'founder', { method: 'POST', body });
  assert.equal(ohne.status, 409);
  assert.equal(ohne.body.error, 'PLAN_UEBERSCHREITUNG');
  assert.equal(ohne.body.punkte[0].art, 'mitarbeiter');
  assert.equal(sb.updates.length, 0);
  assert.equal(sb.log.length, 0);
  const mit = await call(sb, `/${OWNER}/plan`, 'founder', { method: 'POST', body: { ...body, ueberschreitung_bestaetigt: true } });
  assert.equal(mit.status, 200);
  assert.equal(sb.updates.length, 1);
  assert.deepEqual(sb.log[0].metadata.ueberschreitung, ['mitarbeiter']);
});
