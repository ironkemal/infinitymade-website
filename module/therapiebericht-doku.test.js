import test from 'node:test';
import assert from 'node:assert/strict';
import { haengeDokuAn } from './therapiebericht.js';

test('Dokumentation einfügen: Getipptes bleibt stehen, Neues kommt darunter', () => {
  assert.deepEqual(haengeDokuAn('', '01.12.2026: MT LWS'), { text: '01.12.2026: MT LWS', neu: 1, zuViel: 0 });
  assert.deepEqual(haengeDokuAn('Guter Verlauf. ', '01.12.2026: MT LWS'), { text: 'Guter Verlauf.\n01.12.2026: MT LWS', neu: 1, zuViel: 0 });
});

test('Dokumentation einfügen: zweiter Klick und überlappender Zeitraum verdoppeln nichts', () => {
  const eins = haengeDokuAn('Eigener Satz', 'A: 1\nB: 2').text;
  assert.deepEqual(haengeDokuAn(eins, 'A: 1\nB: 2'), { text: eins, neu: 0, zuViel: 0 });
  assert.deepEqual(haengeDokuAn(eins, 'B: 2\nC: 3'), { text: 'Eigener Satz\nA: 1\nB: 2\nC: 3', neu: 1, zuViel: 0 });
  assert.deepEqual(haengeDokuAn('x', ''), { text: 'x', neu: 0, zuViel: 0 });
});

test('Dokumentation einfügen: zu lang → Feld unverändert statt mitten im Satz abgeschnitten', () => {
  assert.deepEqual(haengeDokuAn('abc', '1234567', 10), { text: 'abc', neu: 0, zuViel: 1 });
  assert.equal(haengeDokuAn('abc', '123456', 10).text, 'abc\n123456');
});
