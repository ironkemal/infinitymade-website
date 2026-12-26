import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nurAnsicht, ruhig } from './einstellungen-mobil.js';

test('Telefon zeigt Praxis-Einstellungen nur an, Persönliches und Tablet bleiben frei', () => {
  assert.equal(nurAnsicht('praxis', 'telefon'), true);
  assert.equal(nurAnsicht('konto', 'telefon'), false);
  assert.equal(nurAnsicht('praxis', 'tablet'), false);
  assert.equal(nurAnsicht('praxis', 'telefon', 'praxis'), false, '„Hier bearbeiten“ hebt es auf');
  assert.equal(nurAnsicht('', 'telefon'), false);
});
test('Überschriften ohne Versalien', () => assert.equal(ruhig('SYSTEM & DATENSCHUTZ'), 'System & Datenschutz'));
