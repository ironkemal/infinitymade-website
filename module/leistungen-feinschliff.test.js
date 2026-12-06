import { test } from 'node:test';
import assert from 'node:assert/strict';

import { katalogOffen, anzahlEinzahl } from './leistungen-feinschliff.js';

test('katalogOffen: offen nur, solange nichts eingerichtet ist', () => {
  assert.equal(katalogOffen({ eingerichtet: 0, gesamt: 13, gewaehlt: null }), true);
  assert.equal(katalogOffen({ eingerichtet: 3, gesamt: 13, gewaehlt: null }), false);
  assert.equal(katalogOffen({ eingerichtet: 13, gesamt: 13, gewaehlt: null }), false);
  assert.equal(katalogOffen({ eingerichtet: 0, gesamt: 0, gewaehlt: null }), false);
});

test('katalogOffen: die Wahl der Person gewinnt', () => {
  assert.equal(katalogOffen({ eingerichtet: 3, gesamt: 13, gewaehlt: false }), false);
  assert.equal(katalogOffen({ eingerichtet: 13, gesamt: 13, gewaehlt: true }), true);
});

test('anzahlEinzahl: nur genau eine Leistung wird Einzahl', () => {
  assert.equal(anzahlEinzahl('1 Leistungen'), '1 Leistung');
  assert.equal(anzahlEinzahl('0 von 1 Leistungen'), '0 von 1 Leistung');
  assert.equal(anzahlEinzahl('11 Leistungen'), '11 Leistungen');
  assert.equal(anzahlEinzahl('1 von 21 Leistungen'), '1 von 21 Leistungen');
  assert.equal(anzahlEinzahl('2 Leistungen'), '2 Leistungen');
  assert.equal(anzahlEinzahl(''), '');
});
