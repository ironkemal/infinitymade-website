import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ersatzDatum, zeilenStand } from './termin-konflikte.js';

// F2 (Abnahme 14.12.2026): „Überspringen“ im Serien-Prüfdialog ergab eine Einheit weniger.
// Der Ersatztermin folgt dem Rhythmus der Serie, hinter dem letzten Termin.
test('Di/Fr wöchentlich: Ersatz ist der nächste Serientag nach dem letzten Termin', () => {
  // 29.12.2026 ist ein Dienstag.
  const daten = ['2026-12-29', '2027-01-01', '2027-01-05', '2027-01-08', '2027-01-12', '2027-01-15'];
  assert.equal(ersatzDatum(daten), '2027-01-19');
});

test('endet die Serie an einem Dienstag, folgt der Freitag', () => {
  assert.equal(ersatzDatum(['2026-12-29', '2027-01-01', '2027-01-05']), '2027-01-08');
});

test('alle zwei Wochen dienstags bleibt bei zwei Wochen Abstand', () => {
  assert.equal(ersatzDatum(['2027-01-05', '2027-01-19', '2027-02-02']), '2027-02-16');
});

test('täglich: der nächste Tag', () => {
  assert.equal(ersatzDatum(['2027-01-04', '2027-01-05', '2027-01-06']), '2027-01-07');
});

test('ein einzelner Termin: eine Woche später', () => {
  assert.equal(ersatzDatum(['2027-01-05']), '2027-01-12');
});

test('Reihenfolge der Zeilen und schon angehängte Ersatztermine zählen mit', () => {
  // Ersatz 19.01. schon angehängt, zweiter Ersatz danach: Fr 22.01.
  assert.equal(ersatzDatum(['2027-01-19', '2026-12-29', '2027-01-01', '2027-01-05', '2027-01-08', '2027-01-12', '2027-01-15']), '2027-01-22');
});

test('ungültige Eingaben ergeben kein Datum', () => {
  assert.equal(ersatzDatum([]), null);
  assert.equal(ersatzDatum(['kaputt']), null);
});

// F6 (Abnahme 14.12.2026): eine Serie mit Terminen in der Vergangenheit war gesperrt, der Einzeltermin
// nur gewarnt. Reine Hinweise (keine Sperre) gibt die Zeile nach „Trotzdem eintragen“ frei.
test('zeilenStand: frei, nur Hinweis oder gesperrt', () => {
  assert.deepEqual(zeilenStand([]), { frei: true, hinweis: false });
  assert.deepEqual(zeilenStand([{ grund: 'Termin liegt in der Vergangenheit.', sperre: false }]), { frei: false, hinweis: true });
  assert.deepEqual(zeilenStand([{ grund: 'Praxis geschlossen.', sperre: true }, { grund: 'Termin liegt in der Vergangenheit.', sperre: false }]), { frei: false, hinweis: false });
});
