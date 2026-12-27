import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zieheSitzungInKalender } from './sitzung-ziehen.js';
import { passendeLeistungId } from './verordnung-leistung-match.js';
import { datenbank } from '../tools/test-supabase-attrappe.js';

const LOGO = [{ id: 'l30', title: 'Stimmtherapie 30', gkv_position_nr: 'X3102', duration_minutes: 30 }, { id: 'l45', title: 'Stimmtherapie 45', gkv_position_nr: 'X3103', duration_minutes: 45 }];
/** @param {any} [o] */
function praxis({ rx = {}, sitzung = {}, dienste = LOGO, fehler } = {}) {
  const db = datenbank({
    leads: [{ id: 'p1', first_name: 'Test', last_name: 'Person' }],
    prescriptions: [{
      id: 'rx', patient_id: 'p1', status: 'confirmed', therapie_bereich: 'stimme', diagnosegruppe: 'SP1', anzahl_einheiten: 10, heilmittel: 'Stimmtherapie',
      heilmittel_position: '33102', heilmittel_items: [{ code: '33102', einheiten: 5 }, { code: '33103', einheiten: 5 }], ausstellungsdatum: '2027-01-04', ...rx,
    }],
    prescription_sessions: [
      { id: 's1', prescription_id: 'rx', session_number: 1, heilmittel_index: 0, status: 'planned', booking_id: null },
      { id: 's6', prescription_id: 'rx', session_number: 6, heilmittel_index: 1, status: 'planned', booking_id: null, ...sitzung },
    ],
    bookings: [], services: dienste,
  }, { fehler });
  /** @type {any[]} */ const toasts = [];
  const ziehe = (/** @type {string} */ id) => zieheSitzungInKalender(id, '2027-01-12T09:00:00.000Z', 'u1', {
    supabase: db, getOwnerId: () => 'o1', ownerServices: dienste, pufferMin: 5, refreshBookingViews: async () => {},
    findMatchingServiceId: async (/** @type {any} */ r) => passendeLeistungId(r, dienste),
    showToast: (/** @type {any[]} */ ...a) => toasts.push(a), showConfirmModal: async () => true,
  });
  return { db, ziehe, toasts };
}
const minuten = (/** @type {any} */ b) => (Date.parse(b.end_time) - Date.parse(b.start_time)) / 60000;

test('Fall 15: Ziehen nimmt Leistung, Dauer und Notiz der Zeile und bindet die Einheit', async () => {
  const p = praxis();
  await p.ziehe('s6');
  const [b] = p.db.tabellen.bookings;
  assert.equal(b.service_id, 'l45');
  assert.equal(minuten(b), 45);
  assert.equal(b.notes, 'Sitzung 6 — Einzel 45 Min');
  assert.equal(p.db.tabellen.prescription_sessions[1].booking_id, b.id);
  assert.equal(p.db.tabellen.prescription_sessions[0].booking_id, null);
});

test('Fall 15, 17, 22: vergebene Einheit und Entwurf legen keinen Termin an', async () => {
  for (const o of [{ sitzung: { booking_id: 'fremd' } }, { rx: { status: 'parsed' } }]) {
    const p = praxis(o);
    await p.ziehe('s6');
    assert.equal(p.db.tabellen.bookings.length, 0, JSON.stringify(o));
    assert.equal(p.toasts[0][1], 'error');
  }
});

test('Fall 15: Fehlt die Leistung für die Zeile, wird keine andere genommen', async () => {
  const p = praxis({ dienste: LOGO.slice(0, 1) });
  await p.ziehe('s6');
  assert.equal(p.db.tabellen.bookings.length, 0);
  assert.match(p.toasts[0][0], /Einzel 45 Min.*keine passende Leistung/);
});

test('Fall 17: Scheitert die Zuordnung, steht das sichtbar da und kein Zähler bleibt stehen', async () => {
  const p = praxis({ fehler: (/** @type {any} */ v) => (v.tabelle === 'prescription_sessions' && v.art === 'update' ? 'Konflikt' : null) });
  await p.ziehe('s6');
  assert.equal(p.db.tabellen.prescription_sessions[1].booking_id, null);
  assert.equal(p.toasts.at(-1)[1], 'error');
  assert.match(p.toasts.at(-1)[0], /Konflikt/);
});

test('Fall 29: Physio bindet wie bisher, ohne Logo-Prüfung', async () => {
  const p = praxis({ rx: { therapie_bereich: 'physio', status: 'parsed', heilmittel: 'KG', heilmittel_position: null, heilmittel_items: null }, dienste: [{ id: 'kg', title: 'KG', duration_minutes: 20 }] });
  await p.ziehe('s6');
  assert.equal(p.db.tabellen.bookings.length, 1);
  assert.equal(minuten(p.db.tabellen.bookings[0]), 20);
  assert.equal(p.db.tabellen.bookings[0].notes, 'Sitzung 6 — KG');
  assert.equal(p.db.tabellen.prescription_sessions[1].booking_id, p.db.tabellen.bookings[0].id);
});

test('Fall 17: Vergibt ein zweiter Arbeitsplatz die Einheit im selben Moment, behält sein Termin sie', async () => {
  /** @type {any} */ let p = null;
  p = praxis({ fehler: (/** @type {any} */ v) => {
    if (v.tabelle === 'prescription_sessions' && v.art === 'update') p.db.tabellen.prescription_sessions[1].booking_id = 'fremd';
    return null;
  } });
  await p.ziehe('s6');
  assert.equal(p.db.tabellen.prescription_sessions[1].booking_id, 'fremd');
  assert.match(p.toasts[0][0], /NICHT zugeordnet/);
  assert.equal(p.toasts[0][1], 'error');
});
