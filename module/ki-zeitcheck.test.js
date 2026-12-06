import { test } from 'node:test';
import assert from 'node:assert/strict';

import { extrahiereZeiten, pruefeGenannteZeiten } from './ki-zeitcheck.js';

test('extrahiereZeiten erkennt Uhrzeiten und Daten in üblichen Schreibweisen', () => {
  const { zeiten, daten } = extrahiereZeiten('Di, 08.12. um 9:30 Uhr oder 10 Uhr, auch 14.15 Uhr und am 10.12.2026 um 11:00.');
  assert.deepEqual([...zeiten].sort(), ['09:30', '10:00', '11:00', '14:15']);
  assert.deepEqual([...daten].sort(), ['08.12.', '10.12.']);
});

test('keine Warnung, wenn alle genannten Zeiten aus den geprüften Slots stammen', () => {
  const slots = ['Dienstag, 08.12., 09:30 Uhr', 'Donnerstag, 10.12., 10:00 Uhr'];
  assert.deepEqual(pruefeGenannteZeiten({ text: 'Wir bieten Dienstag, 08.12., 09:30 Uhr oder Donnerstag, 10.12., 10:00 Uhr an.', erlaubteQuellen: slots }), []);
});

test('erfundene Zeit und erfundenes Datum werden gemeldet', () => {
  const r = pruefeGenannteZeiten({ text: 'Wie wäre Mittwoch, 09.12. um 15:45 Uhr?', erlaubteQuellen: ['Dienstag, 08.12., 09:30 Uhr'] });
  assert.deepEqual(r, ['09.12.', '15:45']);
});

test('Zeiten aus Anweisung oder Wunschzeit gelten als bekannt', () => {
  const r = pruefeGenannteZeiten({
    text: 'Passt Ihnen 10 Uhr? Sie wünschen sich 8:00 Uhr.',
    erlaubteQuellen: ['Dienstag 10 Uhr vorschlagen', 'Zeit: Di · ab 8:00 Uhr'],
  });
  assert.deepEqual(r, []);
});

test('ohne genannte Zeiten kommt nichts zurück (Praxis-Öffnungszeiten-Fließtext ohne Zahlen)', () => {
  assert.deepEqual(pruefeGenannteZeiten({ text: 'Bitte rufen Sie uns an, dann finden wir einen Termin.' }), []);
  assert.deepEqual(pruefeGenannteZeiten({ text: '' }), []);
});

test('Telefonnummer und Versichertennummer lösen keine Zeitwarnung aus', () => {
  assert.deepEqual(pruefeGenannteZeiten({ text: 'Rufen Sie 0228 123456 an, Rezept Nr. 2026.12.5.' }), []);
});
