import { test } from 'node:test';
import assert from 'node:assert/strict';
import { logoVorTermin } from './logo-termin.js';
import { LOGO_TEXT } from './logo-zeilen-regeln.js';
import { datenbank } from '../tools/test-supabase-attrappe.js';

const ZEIT = '2027-01-12T09:00:00.000Z';
const ITEMS = [{ code: '33102', einheiten: 5 }, { code: '33103', einheiten: 5 }];
/** @param {any} [o] */
function praxis({ rx = {}, sitzungen = {}, termine = [], fehler, antwort = true, ...mehr } = {}) {
  const alle = [...Array(10)].map((_, i) => ({
    id: `s${i + 1}`, prescription_id: 'rx', session_number: i + 1, heilmittel_index: i < 5 ? 0 : 1, status: 'planned', booking_id: null, ...sitzungen[i + 1],
  }));
  const db = datenbank({
    prescriptions: [{ id: 'rx', status: 'confirmed', therapie_bereich: 'stimme', diagnosegruppe: 'SP1', anzahl_einheiten: 10, heilmittel_items: ITEMS, ausstellungsdatum: '2027-01-04', ...rx }],
    prescription_sessions: alle, bookings: termine,
  }, { fehler });
  /** @type {string[]} */ const meldungen = [];
  /** @type {string[]} */ const fragen = [];
  const los = (/** @type {any[]} */ sessionIds, opt = {}) => logoVorTermin({
    supabase: db, sessionIds, terminZeit: ZEIT, logoPraxis: true, fehler: (t) => meldungen.push(t),
    dialog: async (o) => { fragen.push(o.message); return antwort; }, ...mehr, ...opt,
  });
  return { db, los, meldungen, fragen };
}
const voll = Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, { booking_id: `b${n}` }]));
const termine = [1, 2, 3, 4, 5].map((n) => ({ id: `b${n}`, status: 'confirmed', start_time: `2027-01-0${n + 4}T09:00:00.000Z` }));

test('Fall 12: Die sechste Einheit einer Zeile wird vor dem Termin gestoppt, die andere Zeile bleibt buchbar', async () => {
  const p = praxis({ sitzungen: { ...voll, 6: { heilmittel_index: 0 } }, termine });
  assert.equal(await p.los(['s6']), false);
  assert.match(p.meldungen[0], /alle 5 Einheiten vergeben/);
  assert.equal(await p.los(['s7']), true);
  assert.equal(p.db.vorgaenge.every((v) => v.art === 'select'), true, 'die Prüfung schreibt nichts');
});

test('Fall 12: Logo-Verordnung ohne freie Einheit hält an, andere Verordnungen und Termine ohne Verordnung laufen durch', async () => {
  const p = praxis();
  assert.equal(await p.los([null], { verordnung: { id: 'rx', therapie_bereich: 'stimme' } }), false);
  assert.match(p.meldungen[0], /keine offene Behandlung gewählt/);
  assert.equal(await p.los([], { verordnung: { id: 'rx', therapie_bereich: 'physio' } }), true);
  assert.equal(await p.los([]), true);
});

test('Fall 18: zweite Einheit am selben Tag: Halt; bei ST3 frei; andere Zeile: Rückfrage', async () => {
  const amTag = { sitzungen: { 1: { booking_id: 'b1' } }, termine: [{ id: 'b1', status: 'confirmed', start_time: '2027-01-12T14:00:00.000Z' }] };
  const halt = praxis(amTag);
  assert.equal(await halt.los(['s2']), false);
  assert.deepEqual(halt.meldungen, [LOGO_TEXT.selberTag]);
  assert.equal(await praxis({ ...amTag, rx: { diagnosegruppe: 'ST3' } }).los(['s2']), true);
  const ja = praxis(amTag);
  assert.equal(await ja.los(['s6']), true);
  assert.equal(ja.fragen.length, 1);
  assert.equal(await praxis({ ...amTag, antwort: false }).los(['s6']), false);
  // Ein abgesagter Termin belegt den Tag nicht.
  assert.equal(await praxis({ ...amTag, termine: [{ ...amTag.termine[0], status: 'cancelled' }] }).los(['s2']), true);
  // Zwei Einheiten in einem Aufruf zählen gegeneinander.
  assert.equal(await praxis().los(['s1', 's2']), false);
});

test('Fall 20, 22: Entwurf, abgerechnete Verordnung und Termin vor der Ausstellung halten an', async () => {
  for (const [rx, text] of /** @type {[any, RegExp][]} */ ([
    [{ status: 'parsed' }, /^Bitte zuerst die Verordnung bestätigen\.$/],
    [{ status: 'billed' }, /abgerechnet/],
    [{ abrechnung_status: 'gesendet' }, /abgerechnet/],
    [{ extern_abgerechnet_am: '2027-01-10' }, /extern abgerechnet/],
    [{ ausstellungsdatum: '2027-02-01' }, /./],
  ])) {
    const p = praxis({ rx });
    assert.equal(await p.los(['s1']), false, JSON.stringify(rx));
    assert.match(p.meldungen[0], text);
  }
});

test('Fall 17: Eine inzwischen vergebene oder erbrachte Einheit bekommt keinen zweiten Termin', async () => {
  for (const s of [{ booking_id: 'fremd' }, { status: 'done' }, { status: 'cancelled' }]) {
    const p = praxis({ sitzungen: { 1: s } });
    assert.equal(await p.los(['s1']), false);
    assert.match(p.meldungen[0], /inzwischen vergeben/);
  }
});

test('Fall 27: Ladefehler hält in der Logopädie sichtbar an, beide Abfragen; andere Fachbereiche prüfen wie bisher', async () => {
  for (const nr of [1, 2]) {
    const fehler = (/** @type {any} */ v) => (v.nr === nr ? 'Netz weg' : null);
    const p = praxis({ fehler });
    assert.equal(await p.los(['s1']), false);
    assert.match(p.meldungen[0], /nicht geladen .*nicht gespeichert/);
  }
  assert.equal(await praxis({ fehler: () => 'Netz weg' }).los(['s1'], { logoPraxis: false }), true);
});

test('Fall 29 bis 31: Physio, Ergo und Podologie laufen ohne weitere Abfrage durch', async () => {
  for (const therapie_bereich of ['physio', 'ergo', 'podo', null]) {
    const p = praxis({ rx: { therapie_bereich, status: 'billed' }, sitzungen: voll });
    assert.equal(await p.los(['s1']), true, String(therapie_bereich));
    assert.equal(p.db.vorgaenge.length, 1);
    assert.deepEqual(p.meldungen, []);
  }
});
