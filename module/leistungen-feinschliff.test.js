import { test } from 'node:test';
import assert from 'node:assert/strict';

import { katalogOffen } from './leistungen-feinschliff.js';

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
