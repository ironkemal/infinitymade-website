// leistung-beschreibung.js: Praxis sieht den Standardtext und kann ihn ersetzen (legal-de 10.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standardHinweis, leistungsBeschreibungFelder, BESCHREIBUNG_MAX } from './leistung-beschreibung.js';

test('Hinweis nennt den Standardtext oder sagt, dass nur der Name erscheint', () => {
  assert.match(standardHinweis('Manuelle Therapie'), /allgemeine Text „Gezielte Handgriffe/);
  assert.match(standardHinweis('Gutschein'), /nur der Name/);
  assert.match(standardHinweis('  '), /nur der Name/);
});

/** @param {string|null} wert */
const form = (wert) => /** @type {any} */ ({ querySelector: (sel) => (sel === '.leistung-beschreibung textarea' && wert !== null ? { value: wert } : null) });

test('Speicherwert: Text getrimmt, leer = null, ohne Feld kein Eintrag', () => {
  assert.deepEqual(leistungsBeschreibungFelder(form('  Bitte Handtuch mitbringen. ')), { description: 'Bitte Handtuch mitbringen.' });
  assert.deepEqual(leistungsBeschreibungFelder(form('   ')), { description: null });
  assert.deepEqual(leistungsBeschreibungFelder(form(null)), {});
  assert.equal(leistungsBeschreibungFelder(form('x'.repeat(900))).description.length, BESCHREIBUNG_MAX);
});
