import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { anwesenheitZiel, darfFremdStempeln } from './lib/anwesenheit-ziel.js';
import { korrekturPruefen, korrekturNotiz, pauseNachFortsetzen } from './lib/anwesenheit-korrektur.js';
import { anwesenheitStatus } from './lib/anwesenheit-status.js';
import { mitarbeiterDarfStandort } from './lib/standort-zuordnung.js';
import { berlinHeute, berlinLocalToUTC } from './lib/berlin-tag.js';

const source = readFileSync(new URL('./server.js', import.meta.url), 'utf8');
const CHEF = '00000000-0000-4000-8000-00000000000a';
const MA = '00000000-0000-4000-8000-00000000000b';
const FREMD = '00000000-0000-4000-8000-00000000000c';
const chef = { userId: CHEF, tenantId: CHEF, role: 'owner' };
const profile = [
  { id: MA, role: 'employee', owner_id: CHEF, is_active: true, plan_status: 'active' },
  { id: CHEF, role: 'owner', owner_id: null, is_active: true, plan_status: 'active' },
  { id: FREMD, role: 'employee', owner_id: 'anderer-inhaber', is_active: true, plan_status: 'active' },
];

function datenbank(attendance, zeiten = []) {
  const daten = { profiles: profile, attendance, working_hours: zeiten };
  const schreib = [];
  return {
    schreib,
    supabase: {
      from(table) {
        const filter = {};
        let aktion = null;
        const kette = {
          select() { return kette; },
          eq(k, v) { filter[k] = v; return kette; },
          in(k, v) { filter[k] = v; return kette; },
          maybeSingle() {
            const z = daten[table].find((r) => Object.entries(filter).every(([k, v]) => r[k] === v));
            return Promise.resolve({ data: z || null, error: null });
          },
          single() { return kette.maybeSingle(); },
          update(felder) { aktion = ['update', felder]; return kette; },
          insert(zeile) { schreib.push(['insert', table, zeile]); return Promise.resolve({ error: null }); },
          then(resolve) {
            if (aktion) schreib.push([aktion[0], table, aktion[1], { ...filter }]);
            const rows = daten[table].filter((r) => Object.entries(filter).every(([k, v]) => (Array.isArray(v) ? v.includes(r[k]) : r[k] === v)));
            return Promise.resolve({ data: rows, error: null }).then(resolve);
          },
        };
        return kette;
      },
    },
  };
}

async function rufe(start, ende, methode, { auth, body, attendance = [], zeiten = [] }) {
  const block = source.slice(source.indexOf(start), source.indexOf(ende));
  const db = datenbank(attendance, zeiten);
  const protokoll = [];
  let handler;
  vm.runInNewContext(block, {
    app: { [methode]: (_p, ...rest) => { handler = rest.at(-1); } },
    attendanceLimiter: () => {}, requireAuthAI: () => {}, BUSINESS_TZ: 'Europe/Berlin', console,
    supabase: db.supabase, anwesenheitZiel, darfFremdStempeln, korrekturPruefen, korrekturNotiz, pauseNachFortsetzen,
    anwesenheitStatus, mitarbeiterDarfStandort,
    anwesenheitProtokoll: (_req, action, zielId, st, extra) => protokoll.push([action, zielId, st, extra]),
  });
  let status = 200, result;
  await handler({ auth, body }, { status(n) { status = n; return this; }, json(v) { result = v; return this; } });
  return { status, result, schreib: db.schreib, protokoll };
}
const korrektur = (o) => rufe("app.post('/api/attendance/korrektur'", '// PATCH /api/attendance/:id/note', 'post', o);
const checkIn = (o) => rufe("app.post('/api/attendance/check-in'", '// POST /api/attendance/check-out', 'post', o);
const checkOut = (o) => rufe("app.post('/api/attendance/check-out'", '// GET /api/attendance/today', 'post', o);

const gestern = (() => { const d = new Date(`${berlinHeute()}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
const body = { employee_id: MA, date: gestern, beginn: '08:00', ende: '16:00', pause_minuten: 30, grund: 'Ende vergessen' };

test('Korrektur: Inhaber:in korrigiert einen Tag; alter Stand steht in der Notiz, Zeiten im Protokoll', async () => {
  const alt = { id: 'a1', employee_id: MA, owner_id: CHEF, date: gestern, check_in_at: `${gestern}T07:10:00.000Z`, check_out_at: null, pause_minuten: 0, status: 'incomplete', note: null };
  const r = await korrektur({ auth: chef, body, attendance: [alt] });
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(JSON.stringify(r.result)), { ok: true, nachgetragen: false });
  const [art, tabelle, felder, filter] = r.schreib[0];
  assert.deepEqual([art, tabelle, filter.id], ['update', 'attendance', 'a1']);
  assert.equal(felder.pause_minuten, 30);
  assert.equal(felder.status, 'present');
  assert.match(felder.note, /vorher 08:10–offen; Grund: Ende vergessen/);
  assert.equal(r.protokoll[0][0], 'attendance_korrektur');
  assert.equal(r.protokoll[0][1], MA);
  assert.equal(JSON.stringify(r.protokoll[0][3]).includes('Ende vergessen'), false, 'Grund gehört nicht ins Protokoll');
});

test('Korrektur: fehlender Tag wird nachgetragen, mit owner_id der Inhaber:in', async () => {
  const r = await korrektur({ auth: chef, body });
  assert.equal(r.status, 200);
  assert.equal(r.result.nachgetragen, true);
  const [art, , zeile] = r.schreib[0];
  assert.equal(art, 'insert');
  assert.deepEqual([zeile.employee_id, zeile.owner_id, zeile.date], [MA, CHEF, gestern]);
  assert.equal(r.protokoll[0][0], 'attendance_nachtrag');
});

test('Korrektur: Angestellte dürfen nicht, auch nicht für sich selbst', async () => {
  const r = await korrektur({ auth: { userId: MA, tenantId: CHEF, role: 'employee' }, body: { ...body, employee_id: undefined } });
  assert.equal(r.status, 403);
  assert.equal(r.schreib.length, 0);
  assert.equal(r.protokoll[0][0], 'attendance_korrektur_denied');
});

test('Korrektur: fremde Praxis → 404, ungültige Zeiten → 400, nichts geschrieben', async () => {
  const fremd = await korrektur({ auth: chef, body: { ...body, employee_id: FREMD } });
  assert.equal(fremd.status, 404);
  const falsch = await korrektur({ auth: chef, body: { ...body, ende: '07:00' } });
  assert.equal(falsch.status, 400);
  assert.equal(fremd.schreib.length + falsch.schreib.length, 0);
});

test('Korrektur: Zeile mit fremder owner_id wird nicht angefasst', async () => {
  const alt = { id: 'x', employee_id: MA, owner_id: 'anderer-inhaber', date: gestern, check_in_at: null, check_out_at: null, status: 'absent', note: null };
  const r = await korrektur({ auth: chef, body, attendance: [alt] });
  assert.equal(r.status, 404);
  assert.equal(r.schreib.length, 0);
});

test('Weiterarbeiten: ausgecheckter Tag wird wieder geöffnet, die Zeit dazwischen ist Pause', async () => {
  const heute = berlinHeute();
  const vorEinerStunde = new Date(Date.now() - 60 * 60000).toISOString();
  const alt = { id: 'h1', employee_id: MA, owner_id: CHEF, date: heute, check_in_at: new Date(Date.now() - 5 * 3600000).toISOString(), check_out_at: vorEinerStunde, pause_minuten: 15, status: 'present' };
  const r = await checkIn({ auth: { userId: MA, tenantId: CHEF, role: 'employee' }, body: {}, attendance: [alt] });
  assert.equal(r.status, 200);
  assert.equal(r.result.fortgesetzt, true);
  const [art, , felder, filter] = r.schreib[0];
  assert.deepEqual([art, filter.id, felder.check_out_at], ['update', 'h1', null]);
  assert.ok(felder.pause_minuten >= 74 && felder.pause_minuten <= 76, `Pause ${felder.pause_minuten}`);
});

test('Weiterarbeiten: offener Tag bleibt 409', async () => {
  const alt = { id: 'h2', employee_id: MA, owner_id: CHEF, date: berlinHeute(), check_in_at: new Date().toISOString(), check_out_at: null, status: 'present' };
  const r = await checkIn({ auth: { userId: MA, tenantId: CHEF, role: 'employee' }, body: {}, attendance: [alt] });
  assert.equal(r.status, 409);
  assert.equal(r.schreib.length, 0);
});

test('Korrektur: Status kommt aus dem Arbeitsfenster und dem korrigierten Beginn (nicht vom alten Stand)', async () => {
  const wt = new Date(`${gestern}T12:00:00Z`).getUTCDay();
  const zeiten = [{ user_id: MA, day_of_week: wt, is_active: true, start_time: '08:00:00', end_time: '16:00:00' }];
  const alt = { id: 'a1', employee_id: MA, owner_id: CHEF, date: gestern, check_in_at: `${gestern}T09:30:00.000Z`, check_out_at: null, pause_minuten: 0, status: 'late', note: null };
  const frueh = await korrektur({ auth: chef, body: { ...body, beginn: '07:55' }, attendance: [alt], zeiten });
  assert.equal(frueh.schreib[0][2].status, 'present');
  const spaet = await korrektur({ auth: chef, body: { ...body, beginn: '08:30' }, attendance: [{ ...alt, status: 'present' }], zeiten });
  assert.equal(spaet.schreib[0][2].status, 'late');
});

test('Auschecken nach dem 23:55-Abschluss: Status kommt neu aus dem Arbeitsfenster statt „Unvollständig“', async () => {
  const heute = berlinHeute();
  const wt = new Date(`${heute}T12:00:00Z`).getUTCDay();
  const zeiten = [{ user_id: MA, day_of_week: wt, is_active: true, start_time: '08:00:00', end_time: '16:00:00' }];
  const ma = { userId: MA, tenantId: CHEF, role: 'employee' };
  const zeile = (beginn) => ({ id: 'n1', employee_id: MA, owner_id: CHEF, date: heute, check_in_at: berlinLocalToUTC(heute, beginn).toISOString(), check_out_at: null, status: 'incomplete' });
  const puenktlich = await checkOut({ auth: ma, body: {}, attendance: [zeile('07:50')], zeiten });
  assert.equal(puenktlich.status, 200);
  const [art, , felder, filter] = puenktlich.schreib[0];
  assert.deepEqual([art, filter.id, felder.status], ['update', 'n1', 'present']);
  assert.ok(felder.check_out_at);
  const spaet = await checkOut({ auth: ma, body: {}, attendance: [zeile('08:30')], zeiten });
  assert.equal(spaet.schreib[0][2].status, 'late');
  // Die Inhaber:in stempelt für die Person: gleiche Regel.
  const fremd = await checkOut({ auth: chef, body: { employee_id: MA }, attendance: [zeile('07:50')], zeiten });
  assert.equal(fremd.schreib[0][2].status, 'present');
});

test('Auschecken eines normalen Tages ändert den Status nicht', async () => {
  const heute = berlinHeute();
  for (const status of ['present', 'late']) {
    const r = await checkOut({ auth: { userId: MA, tenantId: CHEF, role: 'employee' }, body: {}, attendance: [{ id: 'n2', employee_id: MA, owner_id: CHEF, date: heute, check_in_at: new Date().toISOString(), check_out_at: null, status }] });
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.schreib[0][2]), ['check_out_at']);
  }
});
