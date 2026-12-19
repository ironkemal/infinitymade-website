import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
const { createAusfallMeldenRouter } = await import('./ausfall-melden.js');

const OWNER = '10000000-0000-4000-8000-000000000001';
const MELDER = '10000000-0000-4000-8000-000000000002';
const ZIEL = '10000000-0000-4000-8000-000000000003';
const MELDER_TEIL = '10000000-0000-4000-8000-000000000004';
const BIZ1 = 'a1000000-0000-4000-8000-000000000001';
const BIZ2 = 'a1000000-0000-4000-8000-000000000002';
const ENTRY_ID = 'd1000000-0000-4000-8000-000000000099';

/**
 * Minimaler In-Memory-Supabase-Fake für Routentests.
 * @param {{ rpcResult?: { data?: any, error?: any }, aktiv?: boolean, fehlerTabelle?: string, overrides?: any[], bookings?: any[], timeOffs?: any[], dataAccessLog?: any[], profiles?: any[], leads?: any[], eba?: any[] }} [cfg]
 */
function erstelleFakeSupabase(cfg = {}) {
  /** @type {any[]} */
  const writes = [];
  /** @type {any[]} */
  const rpcCalls = [];
  /** @type {Array<{ table: string, ops: string[] }>} */
  const reads = [];

  const tabellen = {
    profiles: cfg.profiles ?? [
      { id: OWNER, role: 'owner', owner_id: null, is_active: true, business_name: 'Praxis Leitung' },
      { id: MELDER, role: 'employee', owner_id: OWNER, is_active: true, business_name: 'Empfang NordSued' },
      { id: ZIEL, role: 'employee', owner_id: OWNER, is_active: true, business_name: 'Therapeutin Anna' },
      { id: MELDER_TEIL, role: 'employee', owner_id: OWNER, is_active: true, business_name: 'Empfang NurNord' },
    ],
    businesses: [
      { id: BIZ1, owner_id: OWNER, business_name: 'Standort Nord', closed_days: [0, 6] },
      { id: BIZ2, owner_id: OWNER, business_name: 'Standort Süd', closed_days: [0, 6] },
    ],
    employee_business_assignments: cfg.eba ?? [
      { employee_id: MELDER, business_id: BIZ1 },
      { employee_id: MELDER, business_id: BIZ2 },
      { employee_id: ZIEL, business_id: BIZ1 },
      { employee_id: ZIEL, business_id: BIZ2 },
      { employee_id: MELDER_TEIL, business_id: BIZ1 },
    ],
    employee_scope_overrides: cfg.overrides ?? [
      { employee_id: MELDER, business_id: BIZ1, module: 'ausfall_melden', has_access: true },
      { employee_id: MELDER, business_id: BIZ2, module: 'ausfall_melden', has_access: true },
      { employee_id: MELDER_TEIL, business_id: BIZ1, module: 'ausfall_melden', has_access: true },
    ],
    mitarbeiter_anstellung: [],
    working_hours: [1, 2, 3, 4, 5].map((day_of_week) => ({
      user_id: ZIEL, day_of_week, start_time: '08:00:00', end_time: '16:00:00', is_active: true,
    })),
    employee_standort_plan: [],
    custom_days: [],
    bookings: cfg.bookings ?? [
      { id: 'bk-alt', owner_id: OWNER, user_id: ZIEL, start_time: '2026-12-01T07:00:00Z', end_time: '2026-12-01T07:30:00Z', status: 'confirmed', customer_name: 'Vorbei' },
      { id: 'bk-jetzt', owner_id: OWNER, user_id: ZIEL, start_time: '2026-12-01T08:00:00Z', end_time: '2026-12-01T08:30:00Z', status: 'confirmed', customer_name: 'Gerade', customer_phone: '0170123' },
      { id: 'bk-spaeter', owner_id: OWNER, user_id: ZIEL, start_time: '2026-12-01T10:00:00Z', end_time: '2026-12-01T10:30:00Z', status: 'confirmed', customer_name: 'Spaeter', customer_phone: '0170456' },
    ],
    time_offs: cfg.timeOffs ?? [],
    data_access_log: cfg.dataAccessLog ?? [],
  };

  /** @param {string} table */
  function from(table) {
    /** @type {Array<(r: any) => boolean>} */
    const filters = [];
    let mode = 'select';
    /** @type {any} */
    let payload = null;
    /** @type {[number, number] | null} */
    let bereich = null;
    /** @type {string[]} */
    const ops = [];

    const builder = {
      select() { return builder; },
      eq(/** @type {string} */ k, /** @type {any} */ v) { ops.push(`eq:${k}`); filters.push((r) => String(r[k]) === String(v)); return builder; },
      in(/** @type {string} */ k, /** @type {any[]} */ vals) { ops.push(`in:${k}`); filters.push((r) => vals.map(String).includes(String(r[k]))); return builder; },
      is(/** @type {string} */ k, /** @type {any} */ v) { filters.push((r) => (r[k] ?? null) === v); return builder; },
      not(/** @type {string} */ k, /** @type {string} */ op, /** @type {any} */ v) {
        if (op === 'is' && v === null) filters.push((r) => r[k] !== null && r[k] !== undefined);
        return builder;
      },
      gte() { return builder; },
      lte() { return builder; },
      lt() { return builder; },
      range(/** @type {number} */ von, /** @type {number} */ bis) { bereich = [von, bis]; return builder; },
      or() { return builder; },
      order() { return builder; },
      limit(/** @type {number} */ n) { bereich = [0, n - 1]; return builder; },
      insert(/** @type {any} */ p) { mode = 'insert'; payload = p; return builder; },
      update(/** @type {any} */ p) { mode = 'update'; payload = p; return builder; },
      then(/** @type {any} */ res, /** @type {any} */ rej) {
        const rows = /** @type {any[]} */ (/** @type {Record<string, any>} */ (tabellen)[table] || []);
        if (mode === 'insert') {
          writes.push({ table, op: 'insert', payload });
          return Promise.resolve({ data: [payload], error: null }).then(res, rej);
        }
        if (mode === 'update') {
          writes.push({ table, op: 'update', payload });
          const matched = rows.filter((r) => filters.every((f) => f(r)));
          return Promise.resolve({
            data: matched.map((r) => ({ ...r, ...payload })),
            error: null,
          }).then(res, rej);
        }
        reads.push({ table, ops });
        if (cfg.fehlerTabelle === table) return Promise.resolve({ data: null, error: { code: 'XX000', message: 'Lesefehler' } }).then(res, rej);
        const matched = rows.filter((r) => filters.every((f) => f(r)));
        const seite = bereich ? matched.slice(bereich[0], bereich[1] + 1) : matched;
        return Promise.resolve({ data: seite, error: null }).then(res, rej);
      },
    };
    return builder;
  }

  /** @param {string} name @param {any} args */
  async function rpc(name, args) {
    rpcCalls.push({ name, args });
    const istProbe = Object.values(args || {}).every((v) => v === null);
    if (istProbe) {
      return cfg.aktiv === false
        ? { data: null, error: { code: '42501', message: 'permission denied for function ausfall_melden_speichern' } }
        : { data: { bereit: true }, error: null };
    }
    if (cfg.rpcResult) return cfg.rpcResult;
    return { data: { id: ENTRY_ID, employee_id: args.p_ziel_id, zieltag: args.p_tag }, error: null };
  }

  return { from, rpc, writes, rpcCalls, reads };
}

/**
 * @param {any} supabase
 * @param {{ userId: string, tenantId: string, role: string }} auth
 * @param {string} method
 * @param {string} urlPath
 * @param {any} [body]
 */
async function callRoute(supabase, auth, method, urlPath, body) {
  const app = express();
  app.use(express.json());
  app.use('/api', createAusfallMeldenRouter({
    supabase,
    jetzt: () => new Date('2026-12-01T08:15:00Z'), // 09:15 Berlin
    rateLimitDisabled: true,
    authMiddleware: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => { req.auth = auth; next(); },
  }));
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(null)));
  const addr = /** @type {import('node:net').AddressInfo} */ (srv.address());
  try {
    const resp = await fetch(`http://127.0.0.1:${addr.port}${urlPath}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: resp.status, body: await resp.json() };
  } finally {
    srv.close();
  }
}

test('GET /berechtigung: Melder mit beiden Standorten sieht Ziel; Teilrecht an nur 1 Standort nicht', async () => {
  const sb = erstelleFakeSupabase();
  const rVoll = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/berechtigung');
  assert.equal(rVoll.status, 200);
  assert.equal(rVoll.body.erlaubt, true);
  assert.deepEqual(rVoll.body.ziele.map((/** @type {any} */ z) => z.id), [MELDER_TEIL, ZIEL]);

  const rTeil = await callRoute(sb, { userId: MELDER_TEIL, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/berechtigung');
  assert.equal(rTeil.status, 200);
  assert.equal(rTeil.body.erlaubt, false);
  assert.deepEqual(rTeil.body.ziele, []);
});

test('POST /ausfall-melden: gesperrte DB-Funktion liefert 503 und schreibt NIE direkt in time_offs', async () => {
  const sb = erstelleFakeSupabase({ aktiv: false });
  const r = await callRoute(
    sb,
    { userId: MELDER, tenantId: OWNER, role: 'employee' },
    'POST',
    '/api/ausfall-melden',
    { zielId: ZIEL, datum: '2026-12-01', melderId: OWNER } // melderId im Body muss ignoriert werden!
  );
  assert.equal(r.status, 503);
  assert.equal(r.body.code, 'AUSFALL_NICHT_FREIGESCHALTET');
  assert.equal(sb.rpcCalls.length, 1, 'nur die Freischaltungs-Probe');
  assert.equal(sb.rpcCalls[0].args.p_melder_id, null);
  assert.equal(sb.writes.length, 0, 'Kein Direktschreiben in time_offs als Rückfall!');
  assert.equal(sb.reads.length, 0, 'Ausgeschaltet: keine Tabelle gelesen');
});

test('POST /ausfall-melden: Erfolg gibt Anrufliste ab jetzt mit laufend-Markierung zurück', async () => {
  const sb = erstelleFakeSupabase();
  const r = await callRoute(
    sb,
    { userId: MELDER, tenantId: OWNER, role: 'employee' },
    'POST',
    '/api/ausfall-melden',
    { zielId: ZIEL, datum: '2026-12-01' }
  );
  assert.equal(r.status, 201);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.anrufliste.length, 2);
  assert.equal(r.body.anrufliste[0].id, 'bk-jetzt');
  assert.equal(r.body.anrufliste[0].laufend, true);
  assert.equal(r.body.anrufliste[1].id, 'bk-spaeter');
  assert.equal(r.body.anrufliste[1].laufend, false);
});

test('POST /:id/pruefen und /sperre-aufheben: nur Inhaber, leert gemeldet_von bei Prüfung', async () => {
  const sb = erstelleFakeSupabase({
    timeOffs: [{ id: ENTRY_ID, owner_id: OWNER, employee_id: ZIEL, type: 'abwesend', approved_at: null, gemeldet_von: MELDER, gemeldet_am: '2026-12-01T07:15:00Z' }],
  });

  const rEmp = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'POST', `/api/ausfall-melden/${ENTRY_ID}/pruefen`);
  assert.equal(rEmp.status, 403);

  const rOwn = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', `/api/ausfall-melden/${ENTRY_ID}/pruefen`);
  assert.equal(rOwn.status, 200);
  const upd = sb.writes.find((w) => w.table === 'time_offs' && w.op === 'update');
  assert.ok(upd);
  assert.equal(upd.payload.approved_by, OWNER);
  assert.equal(upd.payload.gemeldet_von, null);
  assert.ok(upd.payload.approved_at);

  const rSperreEmp = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'POST', '/api/ausfall-melden/sperre-aufheben', { zielId: ZIEL, datum: '2026-12-01' });
  assert.equal(rSperreEmp.status, 403);

  const rSperreOwn = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', '/api/ausfall-melden/sperre-aufheben', { zielId: ZIEL, datum: '2026-12-01' });
  assert.equal(rSperreOwn.status, 200);
  const logIns = sb.writes.find((w) => w.table === 'data_access_log' && w.op === 'insert');
  assert.equal(logIns.payload.action, 'SPERRE_AUFGEHOBEN');
});

test('GET /ausfall-melden/offen: nur Inhaber, zeigt nur protokollierte Meldungen (keine manuellen Abwesenheiten)', async () => {
  const MANUELL_ID = 'd1000000-0000-4000-8000-000000000088';
  const sb = erstelleFakeSupabase({
    timeOffs: [
      { id: ENTRY_ID, owner_id: OWNER, employee_id: ZIEL, start_date: '2026-12-01T00:00:00+01:00', end_date: '2026-12-01T23:59:59+01:00', type: 'abwesend', created_at: '2026-12-01T07:15:00Z', approved_at: null, gemeldet_am: '2026-12-01T07:15:00Z' },
      { id: MANUELL_ID, owner_id: OWNER, employee_id: ZIEL, start_date: '2026-12-02T00:00:00+01:00', end_date: '2026-12-02T23:59:59+01:00', type: 'abwesend', created_at: '2026-12-01T07:20:00Z', approved_at: null },
    ],
    dataAccessLog: [
      { owner_id: OWNER, resource: 'ausfall_melden', action: 'INSERT', resource_id: ENTRY_ID, user_id: MELDER, occurred_at: '2026-12-01T07:15:00Z' },
    ],
  });

  const rEmp = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/offen');
  assert.equal(rEmp.status, 403);

  const rOwn = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'GET', '/api/ausfall-melden/offen');
  assert.equal(rOwn.status, 200);
  assert.equal(rOwn.body.eintraege.length, 1);
  assert.equal(rOwn.body.eintraege[0].id, ENTRY_ID);
  assert.equal(rOwn.body.eintraege[0].personName, 'Therapeutin Anna');
  assert.equal(rOwn.body.eintraege[0].melderName, 'Empfang NordSued');
  assert.equal(rOwn.body.eintraege[0].datum, '2026-12-01');
});

// ── Härtung 0188 / Abgleich 16.12.2026 ─────────────────────────────────────────────────────────

test('ausgeschaltet: Berechtigung sagt aktiv:false, Tage/Sperre 503 — ohne eine Tabelle zu lesen', async () => {
  const sb = erstelleFakeSupabase({ aktiv: false });
  const rBer = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/berechtigung');
  assert.equal(rBer.status, 200);
  assert.deepEqual(rBer.body, { erlaubt: false, ziele: [], aktiv: false });
  const rTage = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', `/api/ausfall-melden/tage?zielId=${ZIEL}`);
  assert.equal(rTage.status, 503);
  assert.equal(rTage.body.code, 'AUSFALL_NICHT_FREIGESCHALTET');
  const rSperre = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', '/api/ausfall-melden/sperre-aufheben', { zielId: ZIEL, datum: '2026-12-01' });
  assert.equal(rSperre.status, 503);
  assert.equal(sb.reads.length, 0, 'keine Tabelle im Aus-Zustand');
  assert.equal(sb.writes.length, 0);
  assert.ok(sb.rpcCalls.every((c) => Object.values(c.args).every((v) => v === null)), 'nur Proben, nie ein echter Aufruf');
});

test('Probe: alter Rumpf (0143 wirft bei NULL) oder fehlende Funktion gilt als ausgeschaltet', async () => {
  for (const fehler of [
    { code: '22023', message: 'AUSFALL_UNGUELTIGE_EINGABE' },
    { code: 'PGRST202', message: 'Could not find the function' },
  ]) {
    const sb = erstelleFakeSupabase();
    sb.rpc = async (/** @type {string} */ name, /** @type {any} */ args) => { sb.rpcCalls.push({ name, args }); return { data: null, error: fehler }; };
    const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/berechtigung');
    assert.equal(r.body.aktiv, false, fehler.code);
    assert.equal(sb.reads.length, 0);
  }
});

test('Standortzuordnungen nur für Standorte der eigenen Praxis abgefragt (in business_id)', async () => {
  const sb = erstelleFakeSupabase();
  await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/berechtigung');
  const eba = sb.reads.filter((r) => r.table === 'employee_business_assignments');
  assert.ok(eba.length >= 1);
  assert.ok(eba.every((r) => r.ops.includes('in:business_id')), 'nie ohne Mandantenfilter');
});

test('Lesefehler in der Praxisliste → 500 statt still unvollständiger Liste', async () => {
  const sb = erstelleFakeSupabase({ fehlerTabelle: 'mitarbeiter_anstellung' });
  const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', '/api/ausfall-melden/berechtigung');
  assert.equal(r.status, 500);
});

test('POST: Anrufliste mit Gruppentermin-Teilnehmenden, Kopf selbst nicht; fremde Leads ausgeblendet', async () => {
  const sb = erstelleFakeSupabase({
    bookings: [
      { id: 'bk-gruppe', owner_id: OWNER, user_id: ZIEL, is_group: true, start_time: '2026-12-01T09:00:00Z', end_time: '2026-12-01T10:00:00Z', status: 'confirmed', customer_name: 'Gruppenkopf' },
      { id: 'bk-tn1', owner_id: OWNER, user_id: MELDER, group_parent_id: 'bk-gruppe', start_time: '2026-12-01T09:00:00Z', end_time: '2026-12-01T10:00:00Z', status: 'confirmed', customer_name: 'Teilnehmer Eins', leads: { owner_id: OWNER, first_name: 'Tea', last_name: 'Eins', phone: '0170111' } },
      { id: 'bk-einzel', owner_id: OWNER, user_id: ZIEL, start_time: '2026-12-01T11:00:00Z', end_time: '2026-12-01T11:30:00Z', status: 'confirmed', customer_name: 'Einzel', leads: { owner_id: 'fremd', first_name: 'Fremd', last_name: 'Lead', phone: '0999' } },
    ],
  });
  const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'POST', '/api/ausfall-melden', { zielId: ZIEL, datum: '2026-12-01' });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.anrufliste.map((/** @type {any} */ t) => t.id), ['bk-tn1', 'bk-einzel']);
  assert.equal(r.body.anrufliste[0].patientName, 'Tea Eins');
  assert.equal(r.body.anrufliste[1].patientName, 'Einzel', 'fremder Lead nicht angezeigt');
  assert.equal(r.body.anrufliste[1].telefon, '');
});

test('POST: Anrufliste nicht ladbar → anrufliste:null (nie eine scheinbar leere Liste)', async () => {
  const sb = erstelleFakeSupabase({ fehlerTabelle: 'bookings' });
  const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'POST', '/api/ausfall-melden', { zielId: ZIEL, datum: '2026-12-01' });
  assert.equal(r.status, 201);
  assert.equal(r.body.ok, true);
  assert.equal(r.body.anrufliste, null);
});

test('sperre-aufheben: fremde Person 404, Großbuchstaben-UUID wird kanonisch protokolliert', async () => {
  const sb = erstelleFakeSupabase();
  const rFremd = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', '/api/ausfall-melden/sperre-aufheben', { zielId: '20000000-0000-4000-8000-000000000002', datum: '2026-12-01' });
  assert.equal(rFremd.status, 404);
  assert.equal(sb.writes.length, 0);

  const sb2 = erstelleFakeSupabase();
  // Die DB vergleicht uuid-Werte unabhängig von der Schreibweise; die Attrappe bildet das nach.
  const orig = sb2.from;
  sb2.from = (/** @type {string} */ t) => {
    const b = orig(t);
    if (t !== 'profiles') return b;
    const eq = b.eq;
    b.eq = (/** @type {string} */ k, /** @type {any} */ v) => eq(k, k === 'id' ? String(v).toLowerCase() : v);
    return b;
  };
  const r = await callRoute(sb2, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', '/api/ausfall-melden/sperre-aufheben', { zielId: ZIEL.toUpperCase(), datum: '2026-12-01' });
  assert.equal(r.status, 200);
  const log = sb2.writes.find((w) => w.table === 'data_access_log');
  assert.equal(log.payload.metadata.betroffener_id, ZIEL, 'kanonisch aus der DB, nicht aus dem Body');
});

test('Inhaber-Routen verlangen role=owner UND userId=tenantId', async () => {
  const sb = erstelleFakeSupabase();
  for (const [methode, pfad, body] of [
    ['GET', '/api/ausfall-melden/offen', undefined],
    ['POST', `/api/ausfall-melden/${ENTRY_ID}/pruefen`, undefined],
    ['POST', '/api/ausfall-melden/sperre-aufheben', { zielId: ZIEL, datum: '2026-12-01' }],
  ]) {
    const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'owner' }, /** @type {string} */ (methode), /** @type {string} */ (pfad), body);
    assert.equal(r.status, 403, String(pfad));
  }
  assert.equal(sb.writes.length, 0);
});

test('Ratenbegrenzung je Person, nicht je IP: ein volles Team hinter einer Praxis-IP sperrt sich nicht gegenseitig', async () => {
  const sb = erstelleFakeSupabase({ aktiv: false });
  const app = express();
  app.use(express.json());
  app.use('/api', createAusfallMeldenRouter({
    supabase: sb,
    jetzt: () => new Date('2026-12-01T08:15:00Z'),
    authMiddleware: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: String(req.headers['x-test-user']), tenantId: OWNER, role: 'employee' }; next();
    },
  }));
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, '127.0.0.1', () => r(null)));
  const port = /** @type {import('node:net').AddressInfo} */ (srv.address()).port;
  const hol = (/** @type {string} */ user) => fetch(`http://127.0.0.1:${port}/api/ausfall-melden/berechtigung`, { headers: { 'x-test-user': user } }).then((r) => r.status);
  try {
    // 12 Personen laden morgens je zweimal das Dashboard: 24 Aufrufe von derselben IP in einer Minute.
    const personen = Array.from({ length: 12 }, (_, i) => `30000000-0000-4000-8000-${String(i).padStart(12, '0')}`);
    const stati = [];
    for (const p of [...personen, ...personen]) stati.push(await hol(p));
    assert.ok(stati.every((s) => s === 200), `kein 429 für das Team: ${stati.join(',')}`);
    // Eine einzelne Person bleibt begrenzt (20/min).
    const einer = [];
    for (let i = 0; i < 21; i++) einer.push(await hol(MELDER));
    assert.equal(einer.at(-1), 429);
    assert.equal(await hol(personen[0]), 200, 'die anderen sind davon nicht betroffen');
  } finally {
    srv.close();
  }
});

test('/offen: echte Meldung bleibt sichtbar, auch wenn mehr als 50 neuere manuelle „abwesend“-Einträge ungeprüft sind', async () => {
  const manuell = Array.from({ length: 60 }, (_, i) => ({
    id: `d2000000-0000-4000-8000-${String(i).padStart(12, '0')}`, owner_id: OWNER, employee_id: ZIEL, type: 'abwesend',
    start_date: '2026-12-03T00:00:00Z', created_at: `2026-12-02T08:${String(i).padStart(2, '0')}:00Z`, approved_at: null,
  }));
  const sb = erstelleFakeSupabase({
    timeOffs: [
      ...manuell,
      { id: ENTRY_ID, owner_id: OWNER, employee_id: ZIEL, type: 'abwesend', start_date: '2026-12-01T00:00:00Z', created_at: '2026-12-01T07:15:00Z', approved_at: null, gemeldet_am: '2026-12-01T07:15:00Z' },
    ],
    dataAccessLog: [{ owner_id: OWNER, resource: 'ausfall_melden', action: 'INSERT', resource_id: ENTRY_ID, user_id: MELDER, occurred_at: '2026-12-01T07:15:00Z' }],
  });
  const r = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'GET', '/api/ausfall-melden/offen');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.eintraege.map((/** @type {any} */ e) => e.id), [ENTRY_ID]);
  assert.equal(r.body.eintraege[0].datum, '2026-12-01', '00:00 UTC = derselbe Berliner Tag');
});

test('/:id/pruefen bestätigt nur Ausfallmeldungen, nie einen Urlaubs- oder Krank-Eintrag', async () => {
  const URLAUB = 'd3000000-0000-4000-8000-000000000001';
  const sb = erstelleFakeSupabase({ timeOffs: [{ id: URLAUB, owner_id: OWNER, employee_id: ZIEL, type: 'urlaub', approved_at: null }] });
  const r = await callRoute(sb, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', `/api/ausfall-melden/${URLAUB}/pruefen`);
  assert.equal(r.status, 404);
});

test('Großgeschriebene UUIDs werden wie kleingeschriebene behandelt (Tage, Prüfen)', async () => {
  const sb = erstelleFakeSupabase();
  const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', `/api/ausfall-melden/tage?zielId=${ZIEL.toUpperCase()}`);
  assert.notEqual(r.status, 400, 'nicht „unklar“ wegen Schreibweise');
  const self = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'GET', `/api/ausfall-melden/tage?zielId=${MELDER.toUpperCase()}`);
  assert.equal(self.status, 400, 'Selbstmeldung bleibt auch großgeschrieben abgelehnt');
  const sb2 = erstelleFakeSupabase({ timeOffs: [{ id: ENTRY_ID, owner_id: OWNER, employee_id: ZIEL, type: 'abwesend', approved_at: null, gemeldet_am: '2026-12-01T07:15:00Z' }] });
  const p = await callRoute(sb2, { userId: OWNER, tenantId: OWNER, role: 'owner' }, 'POST', `/api/ausfall-melden/${ENTRY_ID.toUpperCase()}/pruefen`);
  assert.equal(p.status, 200);
});

test('POST: nicht (mehr) wählbarer Tag → 400 mit Hinweis „Dialog neu öffnen“, keine Speicherung', async () => {
  const sb = erstelleFakeSupabase();
  const r = await callRoute(sb, { userId: MELDER, tenantId: OWNER, role: 'employee' }, 'POST', '/api/ausfall-melden', { zielId: ZIEL, datum: '2026-11-30' });
  assert.equal(r.status, 400);
  assert.equal(r.body.code, 'AUSFALL_TAG_UNGUELTIG');
  assert.match(r.body.error, /neu öffnen/);
  assert.ok(sb.rpcCalls.every((c) => c.args.p_melder_id === null), 'nur die Probe, kein Speichern');
});
