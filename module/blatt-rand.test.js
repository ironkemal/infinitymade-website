import test from 'node:test';
import assert from 'node:assert/strict';
import { randGueltig } from './blatt-rand.js';

const p = (...z) => z.map(([x, y]) => ({ x, y }));
test('Blattrand: gerades und schräges Viereck gelten, verdrehte, eingeknickte und winzige nicht', () => {
  assert.equal(randGueltig(p([10, 10], [90, 12], [88, 130], [12, 128]), 100, 140), true);
  assert.equal(randGueltig(p([0, 0], [100, 0], [100, 140], [0, 140]), 100, 140), true);
  assert.equal(randGueltig(p([10, 10], [90, 130], [90, 10], [10, 130]), 100, 140), false, 'überkreuzt');
  assert.equal(randGueltig(p([10, 10], [90, 10], [30, 30], [10, 130]), 100, 140), false, 'eingeknickt');
  assert.equal(randGueltig(p([10, 10], [20, 10], [20, 20], [10, 20]), 100, 140), false, 'winzig');
});
