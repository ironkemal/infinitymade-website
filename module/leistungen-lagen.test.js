import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefLagen } from './leistungen-lagen.js';

test('Leistungen: fehlende Dauer, fehlender Preis, nicht online; intern zählt nie', () => {
  const d = (stufen, mehr = {}) => ({ kostentraeger_typ: 'privat', price_config: { durations: stufen }, ...mehr });
  assert.deepEqual(pruefLagen(d({ 30: { active: false, price: 20 } })), ['dauer']);
  assert.deepEqual(pruefLagen(d({ 30: { active: true, price: 0 } })), ['preis']);
  assert.deepEqual(pruefLagen(d({ 30: { active: true, price: 0 }, 60: { active: true, price: 50 } })), []);
  assert.deepEqual(pruefLagen(d({ 30: { active: true, price: 20 } }, { online_buchbar: false })), ['offline']);
  assert.deepEqual(pruefLagen({ duration_minutes: 30, price: 25 }), []);
  assert.deepEqual(pruefLagen(null), []);
});
