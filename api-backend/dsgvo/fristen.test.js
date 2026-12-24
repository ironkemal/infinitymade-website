import test from 'node:test';
import assert from 'node:assert/strict';
import { grenzeIso, fristGrenzeIso, fristEintraege, fristenSchritt, bereinigeAusfallMelder, bereinigeMailPruefwerte, starteFristen } from './fristen.js';
import { TABELLEN, KATEGORIEN } from './klassifikation.js';

// Mini-Fake für die genutzten supabase-js-Aufrufe; protokolliert jede Abfrage.
/** @param {Record<string, any>} [daten] */
function fakeSupabase(daten = {}) {
  /** @type {any[]} */
  const log = [];
  const from = (/** @type {string} */ table) => {
    /** @type {{ table: string, op: string, filter: any[], cols?: any, opt?: any, range?: number[] }} */
    const q = { table, op: 'select', filter: [] };
    const api = {
      select(/** @type {any} */ cols) { q.cols = cols; return api; },
      delete(/** @type {any} */ opt) { q.op = 'delete'; q.opt = opt; return api; },
      lt(/** @type {string} */ f, /** @type {any} */ v) { q.filter.push(['lt', f, v]); return api; },
      in(/** @type {string} */ f, /** @type {any} */ v) { q.filter.push(['in', f, v]); return api; },
      is(/** @type {string} */ f, /** @type {any} */ v) { q.filter.push(['is', f, v]); return api; },
      not() { return api; },
      limit() { q.range = [1, 0]; return api; }, // Zeilen mit Datei: siehe blaettern.test.js
      order() { return api; },
      range(/** @type {number} */ a, /** @type {number} */ b) { q.range = [a, b]; return api; },
      then(/** @type {any} */ res, /** @type {any} */ rej) {
        log.push(q);
        let out;
        if (q.op === 'delete') {
          const inIds = q.filter.find((f) => f[0] === 'in' && f[1] === 'id');
          out = { error: null, count: inIds ? inIds[2].length : (daten[`${table}:count`] ?? 0) };
        } else if (q.range) {
          out = { data: q.range[0] === 0 ? (daten[table] || []) : [], error: null };
        } else {
          const ids = (/** @type {any[]} */ (q.filter.find((f) => f[0] === 'in')))[2];
          out = { data: (daten[table] || []).filter((/** @type {any} */ r) => ids.includes(r.patient_id)), error: null };
        }
        return Promise.resolve(out).then(res, rej);
      },
    };
    return api;
  };
  return { from, log };
}

test('grenzeIso: 6 Monate zurück', () => {
  assert.equal(grenzeIso(6, Date.parse('2026-10-09T12:00:00Z')), '2026-04-09T12:00:00.000Z');
});

test('Klassifikation: Fristen für booking_requests (6), patients (6, ohne Verweis), data_access_log (12)', () => {
  const m = Object.fromEntries(fristEintraege().map((e) => [e.table, e.loeschfrist]));
  assert.deepEqual(m.booking_requests.status, ['declined', 'cancelled', 'pending']);
  assert.equal(m.booking_requests.monate, 6);
  assert.equal((/** @type {any} */ (m.patients.nurOhneVerweis)).table, 'booking_requests');
  assert.equal(m.data_access_log.monate, 12);
  const reihenfolge = fristEintraege().map((e) => e.table);
  assert.ok(reihenfolge.indexOf('booking_requests') < reihenfolge.indexOf('patients'), 'Anfragen vor patients');
});

test('Sicherheitsnetz: keine Frist auf Tabellen mit gesetzlicher Aufbewahrung', () => {
  for (const t of TABELLEN.filter((x) => x.loeschfrist)) {
    assert.ok(!Object.hasOwn(KATEGORIEN, t.kategorie), `${t.table} (${t.kategorie}) hat Aufbewahrungspflicht`);
  }
});

test('Lauf: Status-Filter, approved bleibt; patients nur ohne Verweis', async () => {
  const sb = fakeSupabase({
    'booking_requests:count': 3,
    patients: [{ id: 'p1' }, { id: 'p2' }],
    booking_requests: [{ patient_id: 'p2' }],
  });
  const r = await fristenSchritt(sb, { jetzt: Date.parse('2026-10-09T00:00:00Z') });
  const br = sb.log.find((q) => q.table === 'booking_requests' && q.op === 'delete');
  assert.deepEqual((/** @type {any} */ (br)).filter.find((/** @type {any} */ f) => f[0] === 'in'), ['in', 'status', ['declined', 'cancelled', 'pending']]);
  const pd = sb.log.find((q) => q.table === 'patients' && q.op === 'delete');
  assert.deepEqual((/** @type {any} */ (pd)).filter, [['in', 'id', ['p1']]]);
  assert.deepEqual(r.map((x) => [x.table, x.geloescht]), [['booking_requests', 3], ['patients', 1], ['mail_versandprotokoll', 0], ['data_access_log', 0]]);
});

test('Start: nur Instanz 0; einmal je Tag', async () => {
  assert.equal(starteFristen({ supabase: /** @type {any} */ ({}), env: { NODE_APP_INSTANCE: '1' } }), null);
  let n = 0;
  const sb = { from: () => { n++; return fakeSupabase().from('x'); } };
  const h = starteFristen({ supabase: sb, env: {}, timer: /** @type {any} */ ({ setTimeout: () => null, setInterval: () => null }), log: { log() {} }, jetzt: () => Date.parse('2026-10-09T10:00:00Z') });
  await (/** @type {NonNullable<typeof h>} */ (h)).tick();
  const nachErstem = n;
  await (/** @type {NonNullable<typeof h>} */ (h)).tick();
  assert.ok(nachErstem > 0);
  assert.equal(n, nachErstem, 'zweiter Tick am selben Tag tut nichts');
});

test('bereinigeAusfallMelder: leert gemeldet_von nach 12 Monaten und überspringt sauber vor Migration', async () => {
  /** @type {any[]} */
  const calls = [];
  const sbOk = {
    from(/** @type {string} */ table) {
      const q = { table, payload: null, filters: /** @type {any[]} */ ([]) };
      const api = {
        update(/** @type {any} */ p) { q.payload = p; return api; },
        not(/** @type {string} */ c, /** @type {string} */ op, /** @type {any} */ v) { q.filters.push(['not', c, op, v]); return api; },
        lt(/** @type {string} */ c, /** @type {any} */ v) { q.filters.push(['lt', c, v]); return api; },
        then(/** @type {any} */ res) { calls.push(q); return Promise.resolve({ error: null, count: 2 }).then(res); },
      };
      return api;
    },
  };
  const r = await bereinigeAusfallMelder(sbOk, { jetzt: Date.parse('2026-12-01T12:00:00Z') });
  assert.deepEqual(r, { table: 'time_offs.gemeldet_von', geleert: 2 });
  assert.deepEqual(calls[0].payload, { gemeldet_von: null });
  assert.deepEqual(calls[0].filters, [
    ['not', 'gemeldet_von', 'is', null],
    ['lt', 'gemeldet_am', '2025-12-01T12:00:00.000Z'],
  ]);

  const sbVorMigration = {
    from() {
      const api = {
        update() { return api; },
        not() { return api; },
        lt() { return api; },
        then(/** @type {any} */ res) { return Promise.resolve({ error: { code: '42703', message: 'column gemeldet_von does not exist' }, count: null }).then(res); },
      };
      return api;
    },
  };
  const rVor = await bereinigeAusfallMelder(sbVorMigration);
  assert.equal(rVor.uebersprungen, true);
  assert.equal(rVor.fehler, undefined);
});

test('fristGrenzeIso (tage) & bereinigeMailPruefwerte (0163)', async () => {
  assert.equal(fristGrenzeIso({ tage: 30 }, Date.parse('2026-12-31T12:00:00Z')), '2026-12-01T12:00:00.000Z');
  assert.ok(fristEintraege(TABELLEN).some((e) => e.table === 'mail_versandprotokoll' && e.loeschfrist.tage === 30));

  /** @type {any[]} */
  const calls = [];
  const sbOk = {
    from(/** @type {string} */ table) {
      const q = { table, payload: null, filters: /** @type {any[]} */ ([]) };
      const api = {
        update(/** @type {any} */ p) { q.payload = p; return api; },
        neq(/** @type {string} */ c, /** @type {any} */ v) { q.filters.push(['neq', c, v]); return api; },
        or(/** @type {string} */ expr) { q.filters.push(['or', expr]); return api; },
        lt(/** @type {string} */ c, /** @type {any} */ v) { q.filters.push(['lt', c, v]); return api; },
        then(/** @type {any} */ res) { calls.push(q); return Promise.resolve({ error: null, count: 4 }).then(res); },
      };
      return api;
    },
  };
  const r = await bereinigeMailPruefwerte(sbOk, { jetzt: Date.parse('2026-12-07T12:00:00Z') });
  assert.deepEqual(r, { table: 'mail_versandprotokoll.pruefwerte', geleert: 4 });
  assert.deepEqual(calls[0].payload, { inhalt_hmac: null, empfaenger_hmac: null });
  assert.deepEqual(calls[0].filters, [
    ['neq', 'status', 'in_arbeit'],
    ['or', 'inhalt_hmac.not.is.null,empfaenger_hmac.not.is.null'],
    ['lt', 'pruefwert_bis', '2026-12-07T12:00:00.000Z'],
  ]);

  const sbVorMigration = {
    from() {
      const api = {
        update() { return api; },
        neq() { return api; },
        or() { return api; },
        lt() { return api; },
        then(/** @type {any} */ res) { return Promise.resolve({ error: { code: '42P01', message: 'relation "mail_versandprotokoll" does not exist' }, count: null }).then(res); },
      };
      return api;
    },
  };
  const rVor = await bereinigeMailPruefwerte(sbVorMigration);
  assert.equal(rVor.uebersprungen, true);
  assert.equal(rVor.fehler, undefined);
});
