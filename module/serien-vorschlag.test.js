import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wunschTageAus, proWocheAus, schlageFolgetermine } from './serien-vorschlag.js';

test('wunschTageAus liest die Widget-Zeile, Flexibel und Fehlendes ergeben []', () => {
  assert.deepEqual(wunschTageAus('Zeit: Di, Mi, Sa · Nachmittag\nWie bald: Diese / nächste Woche'), [2, 3, 6]);
  assert.deepEqual(wunschTageAus('Zeit: Flexibel (alle Tage) · Flexibel'), []);
  assert.deepEqual(wunschTageAus(''), []);
  assert.deepEqual(wunschTageAus('Freitext Mo Di'), []);
});

test('proWocheAus', () => {
  assert.equal(proWocheAus('2x pro Woche'), 2);
  assert.equal(proWocheAus('2–3x pro Woche'), 2);
  assert.equal(proWocheAus('1x/Woche'), 1);
  assert.equal(proWocheAus('täglich'), 7);
  assert.equal(proWocheAus(''), null);
  assert.equal(proWocheAus(null), null);
});

test('Beispiel Testkonto: Di 08.12., 3 Sitzungen, Di/Mi/Sa, 2x pro Woche → Mi 09.12. und Di 15.12.', () => {
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-08', anzahl: 3, wunschTage: [2, 3, 6], proWoche: 2 }), ['2026-12-09', '2026-12-15']);
});

test('ohne Frequenz werden alle Wunschtage je Woche genutzt', () => {
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-08', anzahl: 3, wunschTage: [2, 3, 6], proWoche: null }), ['2026-12-09', '2026-12-12']);
});

test('mehr Termine pro Woche als genannte Tage: nie erfundene Tage', () => {
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-08', anzahl: 4, wunschTage: [2], proWoche: 3 }), ['2026-12-15', '2026-12-22', '2026-12-29']);
});

test('ohne Wunschtage: gleicher Wochentag wie der erste Termin', () => {
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-08', anzahl: 3, wunschTage: [], proWoche: 1 }), ['2026-12-15', '2026-12-22']);
});

test('Start nicht auf Wunschtag, Sonntag am Wochenende, Jahreswechsel', () => {
  // Fr 11.12. Start; Wunsch Mo, So; 1x/Woche → Mo 14.12., Mo 21.12.
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-11', anzahl: 3, wunschTage: [1, 0], proWoche: 1 }), ['2026-12-14', '2026-12-21']);
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-29', anzahl: 3, wunschTage: [2], proWoche: 1 }), ['2027-01-05', '2027-01-12']);
});

test('eine Sitzung oder ungültiges Datum: keine Vorschläge', () => {
  assert.deepEqual(schlageFolgetermine({ startDatum: '2026-12-08', anzahl: 1, wunschTage: [2] }), []);
  assert.deepEqual(schlageFolgetermine({ startDatum: '', anzahl: 5, wunschTage: [2] }), []);
});

test('nie ein Vorschlag am oder vor dem Starttag, immer aufsteigend und eindeutig', () => {
  for (const start of ['2026-12-06', '2026-12-07', '2026-12-13']) {
    const v = schlageFolgetermine({ startDatum: start, anzahl: 10, wunschTage: [1, 3, 5], proWoche: 2 });
    assert.equal(v.length, 9);
    assert.ok(v.every((d, i) => d > start && (i === 0 || d > v[i - 1])));
  }
});

import { tageszeitAus, zeitwunschHinweis, naechsterWunschtag } from './serien-vorschlag.js';
test('naechsterWunschtag springt von Sonntag auf den nächsten gewünschten Wochentag (Prüfbericht 20.12.2026)', () => {
  assert.equal(naechsterWunschtag('2026-12-20', 'Zeit: Mo · Vormittag'), '2026-12-21');
  assert.equal(naechsterWunschtag('2026-12-20', 'Zeit: Mi, Fr · Nachmittag'), '2026-12-23');
  assert.equal(naechsterWunschtag('2026-12-21', 'Zeit: Mo · Vormittag'), '2026-12-21');
  assert.equal(naechsterWunschtag('2026-12-20', 'Zeit: Flexibel (alle Tage)'), '2026-12-20');
  assert.equal(naechsterWunschtag('2026-12-20', ''), '2026-12-20');
});
test('Tageszeit: Widget-Format mit Klammer, Altformular, flexibel', () => {
  assert.deepEqual(tageszeitAus('Zeit: Mo, Mi · Vormittag (8–12)')?.fenster, [[8, 12]]);
  assert.deepEqual(tageszeitAus('Zeit: Di · Später Nachmittag (ab 16 Uhr)')?.fenster, [[16, 20]]);
  assert.deepEqual(tageszeitAus('Zeit: Di · Nachmittag')?.fenster, [[12, 19]]);
  assert.equal(tageszeitAus('Zeit: Di · Flexibel'), null);
  assert.equal(tageszeitAus('Bitte Hintereingang'), null);
  assert.equal(tageszeitAus(null), null);
});
test('Hinweis nur außerhalb des Fensters', () => {
  const w = tageszeitAus('Zeit: Di, Mi, Sa · Nachmittag (12–16)');
  assert.equal(zeitwunschHinweis('15:00', w), '');
  assert.equal(zeitwunschHinweis('16:00', w), 'Patient wünscht Nachmittag');
  assert.equal(zeitwunschHinweis('09:30', w), 'Patient wünscht Nachmittag');
  assert.equal(zeitwunschHinweis('', w), '');
  assert.equal(zeitwunschHinweis('10:00', null), '');
});
