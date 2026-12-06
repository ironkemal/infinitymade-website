import test from 'node:test';
import assert from 'node:assert/strict';
import { normalisiereTelefon, telefonVergleichsschluessel, pruefeTelefon } from './telefon.js';
import { normalisiereTelefon as frontNormalisiereTelefon } from '../../module/patient-pflichtfelder.js';

const FAELLE = [
  [null, null],
  [undefined, null],
  ['', null],
  ['   ', null],
  ['--- / ()', null],
  ['+', null],
  ['00', null],
  ['0', null],
  ['0170 1234567', '+491701234567'],
  ['0170 / 123-45 67', '+491701234567'],
  ['(030) 123 45-67', '+49301234567'],
  ['+49 170 1234567', '+491701234567'],
  ['+49 (0) 170 1234567', '+491701234567'],
  ['+49 (0) 30 123456', '+4930123456'],
  ['0049 170 1234567', '+491701234567'],
  ['0049 (0) 170 1234567', '+491701234567'],
  ['491701234567', '+491701234567'],
  ['49 0170 1234567', '+491701234567'],
  ['+43 664 1234567', '+436641234567'],
  ['0041 79 123 45 67', '+41791234567'],
  ['+90 532 123 45 67', '+905321234567'],
  // Befund B1 (Test 06.12.2026): „(0)“ hinter jeder Landesvorwahl entfällt, andere Nullen bleiben
  ['+44 (0)20 7946 0000', '+442079460000'],
  ['+43 (0) 660 1234567', '+436601234567'],
  ['0043 (0)660 1234567', '+436601234567'],
  ['+39 06 1234567', '+39061234567'],
  ['(0)170 1234567', '+491701234567'],
  ['1701234567', '1701234567'],
  ['123456', '123456'],
];

test('normalisiereTelefon: kanonische E.164-Normalisierung inkl. +49 (0) und Leerwert-Schutz', () => {
  for (const [eingabe, erwartet] of FAELLE) {
    assert.equal(normalisiereTelefon(eingabe), erwartet, `Backend für ${JSON.stringify(eingabe)}`);
    assert.equal(frontNormalisiereTelefon(eingabe), erwartet, `Frontend-Parität für ${JSON.stringify(eingabe)}`);
  }
});

test('telefonVergleichsschluessel: alle Schreibweisen derselben deutschen Nummer ergeben denselben Schlüssel', () => {
  const varianten = [
    '0170 1234567',
    '0170/123-4567',
    '+49 170 1234567',
    '+49 (0) 170 1234567',
    '0049 170 1234567',
    '0049 (0) 170 123 45 67',
    '491701234567',
  ];
  const schluessel = new Set(varianten.map(telefonVergleichsschluessel));
  assert.deepEqual([...schluessel], ['491701234567']);
  assert.equal(telefonVergleichsschluessel(''), '');
  assert.equal(telefonVergleichsschluessel('---'), '');
});

test('pruefeTelefon: gültige deutsche/internationale Nummern und leere Werte erlaubt, Ungültiges abgewiesen', () => {
  for (const ok of [null, undefined, '', '   ', '0170 1234567', '+49 (0) 30 / 123-456', '0043 664 1234567', '030.123456']) {
    assert.equal(pruefeTelefon(ok), null, `erwartet gültig: ${JSON.stringify(ok)}`);
  }
  for (const bad of ['abc', '12345', '0170', '0170+1234567', '1234567890123456', '0170 <script>', '0'.repeat(41), 12345678]) {
    assert.match(String(pruefeTelefon(bad)), /Telefonnummer/, `erwartet Fehler: ${JSON.stringify(bad)}`);
  }
  assert.match(String(pruefeTelefon('abc', { feld: 'Handynummer' })), /Handynummer/);
});
