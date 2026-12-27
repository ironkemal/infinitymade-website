import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verknuepfeSerie } from './serie-verknuepfen.js';
import { datenbank } from '../tools/test-supabase-attrappe.js';

const DIENSTE = [{ id: 'l30', gkv_position_nr: '33102' }, { id: 'l45', gkv_position_nr: '33103' }, { id: 'l60', gkv_position_nr: '33104' }];
const ITEMS = [{ code: '33102', einheiten: 5 }, { code: '33103', einheiten: 5 }];
/** Termin am n-ten Januar 2027. @param {string} id @param {number} tag @param {string} dienst @param {number} [stunde] */
const termin = (id, tag, dienst, stunde = 9) => {
  const start = Date.UTC(2027, 0, tag, stunde);
  return { id, status: 'confirmed', service_id: dienst, start_time: new Date(start).toISOString(), end_time: new Date(start + 45 * 60000).toISOString() };
};
/** @param {any} [o] */
function praxis({ rx = {}, sitzungen, bookings = [], fehler, antwort = true } = {}) {
  const db = datenbank({
    prescriptions: [{ id: 'rx', status: 'confirmed', therapie_bereich: 'stimme', diagnosegruppe: 'SP1', anzahl_einheiten: 10, heilmittel_items: ITEMS, ausstellungsdatum: '2027-01-04', ...rx }],
    prescription_sessions: sitzungen || [], bookings, services: DIENSTE,
  }, { fehler });
  /** @type {any[]} */ const toasts = [];
  /** @type {any[]} */ const fragen = [];
  const los = (ids = bookings.map((/** @type {any} */ b) => b.id)) => verknuepfeSerie('rx', ids, {
    supabase: db, getOwnerId: () => 'o1', emit: () => {}, showToast: (/** @type {any[]} */ ...a) => toasts.push(a),
    showConfirmModal: async (/** @type {any} */ o) => { fragen.push(o); return antwort; }, meldePodoSerienBindung: async () => false,
  });
  const jeZeile = () => [0, 1].map((i) => db.tabellen.prescription_sessions.filter((s) => (s.heilmittel_index ?? 0) === i && s.booking_id).map((s) => s.booking_id));
  return { db, los, toasts, fragen, jeZeile };
}

test('Fall 13: Eine gemischte Serie verteilt jeden Termin auf seine Zeile', async () => {
  const p = praxis({ bookings: [termin('a', 11, 'l45'), termin('b', 12, 'l30'), termin('c', 13, 'l45'), termin('d', 14, 'l30')] });
  await p.los();
  assert.deepEqual(p.jeZeile(), [['b', 'd'], ['a', 'c']]);
  assert.deepEqual(p.toasts, []);
  assert.equal(p.db.tabellen.prescription_sessions.length, 10, 'der Abgleich legt genau die verordneten Termine an');
});

test('Fall 12, 13: Überzählige und unpassende Termine bleiben ohne Zuordnung und werden genannt', async () => {
  const p = praxis({ bookings: [...[11, 12, 13, 14, 15, 18].map((t) => termin(`e${t}`, t, 'l30')), termin('x', 19, 'l60')] });
  await p.los();
  assert.deepEqual(p.jeZeile().map((l) => l.length), [5, 0], 'die sechste Einheit rutscht nicht in die andere Zeile');
  assert.match(p.toasts[0][0], /^5 von 7 .*Einzel 30 Min: alle 5 Termine sind vergeben/);
  assert.match(p.toasts[0][0], /passt zu keinem Heilmittel/);
});

test('Fall 18, 19: Doppelbehandlung zählt zwei Einheiten, 10 Einheiten sind 5 Termine', async () => {
  const p = praxis({ rx: { heilmittel_items: [{ code: '33103', einheiten: 10, doppelbehandlung: true }] }, bookings: [11, 12, 13, 14, 15, 18].map((t) => termin(`e${t}`, t, 'l45')) });
  await p.los();
  assert.equal(p.db.tabellen.prescription_sessions.filter((s) => s.booking_id).length, 5);
  const gemischt = praxis({ rx: { heilmittel_items: [{ code: '33102', einheiten: 5, doppelbehandlung: true }, { code: '33103', einheiten: 4 }] }, bookings: [termin('a', 11, 'l30')] });
  await gemischt.los();
  assert.deepEqual([0, 1].map((i) => gemischt.db.tabellen.prescription_sessions.filter((s) => s.heilmittel_index === i).length), [3, 4]);
});

test('Fall 18: selber Tag: gleiche Zeile nie, andere Zeile nur nach Rückfrage', async () => {
  const bookings = [termin('a', 11, 'l30'), termin('b', 11, 'l30', 14), termin('c', 11, 'l45', 16)];
  const ja = praxis({ bookings });
  await ja.los();
  assert.deepEqual(ja.jeZeile(), [['a'], ['c']]);
  assert.equal(ja.fragen.length, 1);
  const nein = praxis({ bookings, antwort: false });
  await nein.los();
  assert.deepEqual(nein.jeZeile(), [['a'], []]);
});

test('Fall 20: Abgerechnete Verordnung: erst prüfen, dann abgleichen, für alle Fachbereiche', async () => {
  for (const therapie_bereich of ['stimme', 'physio', 'ergo']) {
    for (const zu of [{ extern_abgerechnet_am: '2027-01-10' }, { abrechnung_status: 'gesendet' }, { status: 'billed' }]) {
      const p = praxis({ rx: { therapie_bereich, ...zu }, bookings: [termin('a', 11, 'l30')] });
      await p.los();
      assert.equal(p.db.vorgaenge.some((v) => v.art !== 'select'), false, `${therapie_bereich} ${JSON.stringify(zu)}`);
      assert.match(p.toasts[0][0], /ohne Zuordnung: Die Verordnung ist .*abgerechnet/);
    }
  }
});

test('Fall 17: Nimmt ein zweiter Arbeitsplatz die Einheit, meldet die Serie die Lücke', async () => {
  const p = praxis({ bookings: [termin('a', 11, 'l30')] });
  const from = p.db.from.bind(p.db);
  p.db.from = (/** @type {string} */ t) => {
    const q = from(t);
    if (t !== 'prescription_sessions') return q;
    const update = q.update;
    q.update = (/** @type {any} */ w) => { p.db.tabellen.prescription_sessions[0].booking_id = 'fremd'; return update(w); };
    return q;
  };
  await p.los();
  assert.equal(p.db.tabellen.prescription_sessions[0].booking_id, 'fremd');
  assert.match(p.toasts[0][0], /^0 von 1 .*nicht mehr frei/);
});

test('Fall 27: Scheitert der Abgleich, wird nichts zugeordnet und es steht da', async () => {
  const p = praxis({ bookings: [termin('a', 11, 'l30')], fehler: (/** @type {any} */ v) => (v.art === 'upsert' ? 'Netz weg' : null) });
  await p.los();
  assert.deepEqual(p.jeZeile(), [[], []]);
  assert.equal(p.toasts[0][1], 'error');
});

test('Fall 29, 30: Physio und Ergo füllen weiter der Nummer nach', async () => {
  for (const therapie_bereich of ['physio', 'ergo']) {
    const p = praxis({ rx: { therapie_bereich, heilmittel_items: null, anzahl_einheiten: 3 }, bookings: [termin('a', 11, 'l45'), termin('b', 11, 'l30', 14)] });
    await p.los();
    assert.deepEqual(p.db.tabellen.prescription_sessions.map((s) => [s.session_number, s.booking_id]), [[1, 'a'], [2, 'b'], [3, null]]);
    assert.deepEqual(p.toasts, []);
  }
});
