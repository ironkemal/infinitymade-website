import test from 'node:test';
import assert from 'node:assert/strict';
import { bestaetigt, hatAufbau } from './barcode-stark.js';

const satz = (n) => ['13', ...Array.from({ length: n - 1 }, (_, i) => `f${i}`)].join('\t');

test('Nur ein Inhalt mit Muster-13-Aufbau zählt als Lesung', () => {
  assert.equal(hatAufbau(satz(33)), true);
  assert.equal(hatAufbau(satz(32)), false);
  assert.equal(hatAufbau(satz(33).replace('13', '16')), false);
});

test('Erst zwei gleiche Lesungen gelten; eine einzelne kann ein falsches Zeichen enthalten', () => {
  const stimmen = new Map(), gut = satz(33), falsch = gut.replace('f3', 'f8');
  assert.deepEqual([...[bestaetigt(stimmen, [falsch])].flat()].filter(Boolean), []);
  assert.deepEqual([...[bestaetigt(stimmen, [gut])].flat()].filter(Boolean), []);
  assert.deepEqual([...[bestaetigt(stimmen, [gut])].flat()].filter(Boolean), [gut]);
});
