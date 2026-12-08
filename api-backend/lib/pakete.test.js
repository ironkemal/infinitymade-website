import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BOX_PAKETE, INDIVIDUELL_AB_BEHANDLER, istBoxPaket, paketFuerBehandler } from './pakete.js';

test('Katalog: drei Standardpakete, aufsteigende Grenzen, ab 11 individuell', () => {
  assert.deepEqual(Object.keys(BOX_PAKETE), ['solo', 'praxis', 'team']);
  const max = Object.values(BOX_PAKETE).map((p) => p.max_behandler);
  assert.deepEqual(max, [1, 5, 10]);
  assert.equal(INDIVIDUELL_AB_BEHANDLER, Math.max(...max) + 1);
  for (const p of Object.values(BOX_PAKETE)) assert.equal(p.max_standorte, 1, 'mehrere Standorte nur individuell');
});

test('paketFuerBehandler: Grenzfaelle der Webseite', () => {
  const erwartet = [[1, 'solo'], [2, 'praxis'], [5, 'praxis'], [6, 'team'], [10, 'team'], [11, null], [50, null]];
  for (const [n, id] of erwartet) assert.equal(paketFuerBehandler(n), id, `n=${n}`);
  for (const ungueltig of [0, -1, 1.5, NaN, '3', null, undefined]) assert.equal(paketFuerBehandler(/** @type {any} */ (ungueltig)), null);
});

test('istBoxPaket: nur Katalog-IDs, keine Prototyp-Namen oder SaaS-Altnamen', () => {
  assert.ok(istBoxPaket('solo') && istBoxPaket('praxis') && istBoxPaket('team'));
  for (const x of ['starter', 'enterprise', 'toString', '__proto__', 'constructor', '', null, 1]) assert.equal(istBoxPaket(x), false, String(x));
});
