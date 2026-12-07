import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createBookingsFromRequestFactory } from './from-request.js';
import { raumBuchungsFehler } from '../lib/raum-automatik.js';
import { folgeterminePruefen } from './folgetermine.js';
import { anfrageCommit } from './anfrage-commit.js';

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const start = source.indexOf("app.post('/api/booking-request/approve'");
const code = source.slice(start, source.indexOf('// POST /api/booking-request/decline', start));

/** @param {any} rpcResult @param {{ getAvailableSlots?: (...args: any[]) => Promise<any>, vorhandene?: string | null }} [opts] */
function fixture(rpcResult, opts = {}) {
  /** @type {string[]} */
  const writes = [];
  /** @type {any[]} */
  const rpcCalls = [];
  /** @type {any[]} */
  const neueAkten = [];
  /** @type {any[]} */
  const gebucht = [];
  /** @type {any} */
  let handler;
  const request = { id: 'request', owner_id: 'owner', employee_id: 'employee', updated_at: '2026-10-15T00:00:00Z', status: 'pending', preferred_date: '2026-11-01', preferred_time: '10:00', patients: { vorname: 'QA', nachname: 'Test' } };
  const supabase = {
    from(/** @type {string} */ table) {
      const b = {
        select: () => b, eq: () => b,
        maybeSingle: async () => ({ data: table === 'profiles' ? { id: 'owner' } : request }),
        insert: () => { writes.push(table); throw new Error('Verbotener nichtatomarer Insert'); },
        update: () => { writes.push(table); throw new Error('Verbotenes nichtatomares Update'); },
      };
      return b;
    },
    rpc: async (/** @type {string} */ name, /** @type {any} */ args) => { rpcCalls.push({ name, args }); return rpcResult; },
  };
  const createBookingsFromRequest = createBookingsFromRequestFactory({
    supabase, berlinLocalToUTC: (/** @type {string} */ date, /** @type {string} */ time) => new Date(`${date}T${time}:00Z`),
    generateRecurringDates: () => [], getAvailableSlots: opts.getAvailableSlots || (async () => ({ slots: ['10:00'] })),
  });
  vm.runInNewContext(code, {
    app: { post: (/** @type {any} */ _path, /** @type {any} */ _auth, /** @type {any} */ _limiter, /** @type {any} */ fn) => { handler = fn; } }, requireAuthAI: () => {}, bookingRequestApprovalLimiter: () => {},
    supabase, gehoertZurPraxis: async () => true, anfrageKorrekturenPruefen: async () => ({ aenderungen: {} }),
    createBookingsFromRequest, folgeterminePruefen, raumBuchungsFehler,
    vorhandeneAkte: async () => (opts.vorhandene === undefined ? 'lead-qa' : opts.vorhandene),
    akteNachAnnahme: async (/** @type {any} */ _sb, /** @type {any} */ o) => { neueAkten.push(o); return 'lead-neu'; },
    leadAlsGebuchtMarkieren: async (/** @type {any} */ _sb, /** @type {any} */ id) => { gebucht.push(id); },
    anfrageCommit, console: { error: () => {} },
  });
  const res = { statusCode: 200, body: /** @type {any} */ (undefined), status(/** @type {number} */ n) { this.statusCode = n; return this; }, json(/** @type {any} */ body) { this.body = body; return this; } };
  return { writes, rpcCalls, neueAkten, gebucht, res, run: (/** @type {any} */ extra = {}) => handler({ auth: { userId: 'owner' }, body: { request_id: 'request', owner_id: 'owner', ...extra } }, res) };
}

for (const errorCode of ['PGRST202', '42883']) {
  test(`fehlende atomare RPC ${errorCode}: 503 ohne Kalender-/Anfrage-Schreibzugriff`, async () => {
    const f = fixture({ error: { code: errorCode } }); await f.run();
    assert.equal(f.res.statusCode, 503); assert.equal(f.writes.length, 0);
  });
}
for (const errorCode of ['23P01', '40001', 'PT409']) {
  test(`Konflikt ${errorCode}: 409 ohne Bestätigung und ohne Rohfehler-Echo`, async () => {
    const f = fixture({ error: { code: errorCode, message: 'INTERNAL_SECRET_DETAIL' } }); await f.run();
    assert.equal(f.res.statusCode, 409);
    assert.equal(f.writes.length, 0);
    assert.equal(f.rpcCalls.length, 1);
    assert.ok(!String(f.res.body?.error || '').includes('INTERNAL_SECRET_DETAIL'));
  });
}
test('Berechtigungsfehler 42501 bleibt 500 ohne Schreibzugriff', async () => {
  const f = fixture({ error: { code: '42501', message: 'permission denied' } }); await f.run();
  assert.equal(f.res.statusCode, 500);
  assert.equal(f.writes.length, 0);
  assert.equal(f.rpcCalls.length, 1);
});
test('Veralteter Stand wird nicht als belegter Termin gemeldet', async () => {
  for (const code of ['40001', 'PT409']) {
    const f = fixture({ error: { code, message: 'Anfrage wurde inzwischen bearbeitet' } }); await f.run();
    assert.equal(f.res.statusCode, 409);
    assert.match(f.res.body.error, /inzwischen bearbeitet/);
    assert.doesNotMatch(f.res.body.error, /belegt/);
  }
  const belegt = fixture({ error: { code: '23P01' } }); await belegt.run();
  assert.match(belegt.res.body.error, /belegt/);
});
test('Fehler im atomaren Anfrageupdate wird nicht als Erfolg gemeldet', async () => {
  const f = fixture({ error: { code: '23514', message: 'request update rejected' } }); await f.run();
  assert.equal(f.res.statusCode, 500); assert.equal(f.writes.length, 0);
});
for (const data of [null, {}, { booking_id: 'b', booking_ids: [] }]) {
  test(`leeres/unvollständiges RPC-Ergebnis ist kein Erfolg: ${JSON.stringify(data)}`, async () => {
    const f = fixture({ data }); await f.run(); assert.equal(f.res.statusCode, 500);
  });
}
test('Erfolg übernimmt ausschließlich IDs der atomaren RPC', async () => {
  const f = fixture({ data: { booking_id: 'persisted', booking_ids: ['persisted'], sessions_created: 1 } }); await f.run();
  assert.equal(f.res.statusCode, 200); assert.equal(f.res.body.booking_id, 'persisted');
  assert.equal(f.writes.length, 0); assert.equal(f.rpcCalls.length, 1);
  assert.equal(f.rpcCalls[0].args.p_actor_id, 'owner');
  assert.equal(f.rpcCalls[0].args.p_expected_updated_at, '2026-10-15T00:00:00Z');
  assert.equal(f.rpcCalls[0].args.p_bookings.length, 1);
});

for (const [label, err, expected] of /** @type {Array<[string, { code: string, message: string }, string]>} */ ([
  ['Raumkonflikt P0001', { code: 'P0001', message: 'Kein freier Raum mit der benötigten Ausstattung am Terminstandort verfügbar. Bitte Zeit oder Raumwahl prüfen.' }, 'Kein freier Raum mit der benötigten Ausstattung'],
  ['Sondertag P0001', { code: 'P0001', message: 'Praxis geschlossen (Sondertag) am 09.12.2026' }, 'Praxis an diesem Tag geschlossen'],
  ['Geschlossener Wochentag P0001', { code: 'P0001', message: 'Geschäft ist an diesem Tag geschlossen (closed_days check)' }, 'Wochentag geschlossen'],
  ['Standort-Leistung-Mismatch 23514', { code: '23514', message: 'Leistung gehört nicht zu diesem Mandanten oder Standort.' }, 'gehört nicht zum Standort'],
])) {
  test(`${label}: 409 mit klarer Meldung statt 500`, async () => {
    const f = fixture({ error: err }); await f.run();
    assert.equal(f.res.statusCode, 409);
    assert.match(f.res.body.error, new RegExp(expected));
  });
}

test('deaktivierter Therapeut (Person nicht verfügbar): 400 statt 500', async () => {
  const f = fixture({}, { getAvailableSlots: async () => { throw new Error('Person nicht verfügbar'); } });
  await f.run();
  assert.equal(f.res.statusCode, 400);
  assert.match(f.res.body.error, /nicht aktiv/);
});
test('ungültige Folgetermine: 400 ohne Datenbankzugriff', async () => {
  const f = fixture({ data: { booking_id: 'b', booking_ids: ['b'] } });
  await f.run({ folgetermine: [{ date: '2026-02-30', time: '10:00' }] });
  assert.equal(f.res.statusCode, 400); assert.equal(f.rpcCalls.length, 0);
});

test('gültige Folgetermine gehen als Terminzeilen in den atomaren Commit', async () => {
  const f = fixture({ data: { booking_id: 'b1', booking_ids: ['b1', 'b2', 'b3'] } },
    { getAvailableSlots: async () => ({ slots: ['10:00'] }) });
  await f.run({ folgetermine: [{ date: '2026-11-03', time: '10:00' }, { date: '2026-11-08', time: '10:00' }] });
  assert.equal(f.rpcCalls.length, 1);
  assert.equal(f.rpcCalls[0].args.p_bookings.length, 3);
});

test('Neue Akte erst nach erfolgreicher Bestätigung, mit den IDs der RPC', async () => {
  const ok = { data: { booking_id: 'persisted', booking_ids: ['persisted'], sessions_created: 1 } };
  const neu = fixture(ok, { vorhandene: null }); await neu.run();
  assert.equal(neu.res.statusCode, 200);
  assert.equal(neu.rpcCalls[0].args.p_bookings[0].lead_id, undefined);
  assert.equal(neu.neueAkten.length, 1);
  assert.deepEqual([...neu.neueAkten[0].bookingIds], ['persisted']);
  assert.equal(neu.neueAkten[0].ownerId, 'owner');
  assert.deepEqual(neu.gebucht, ['lead-neu'], 'auch die neue Akte steht auf gebucht');

  const bestand = fixture(ok); await bestand.run();
  assert.equal(bestand.rpcCalls[0].args.p_bookings[0].lead_id, 'lead-qa');
  assert.equal(bestand.neueAkten.length, 0);
  assert.deepEqual(bestand.gebucht, ['lead-qa']);

  const konflikt = fixture({ error: { code: 'PT409', message: 'Anfrage wurde inzwischen bearbeitet' } }, { vorhandene: null }); await konflikt.run();
  assert.equal(konflikt.res.statusCode, 409);
  assert.equal(konflikt.neueAkten.length, 0, 'bei Konflikt keine Akte');
  assert.equal(konflikt.gebucht.length, 0, 'bei Konflikt nicht gebucht');
});
