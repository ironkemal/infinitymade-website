import test from 'node:test';
import assert from 'node:assert/strict';
import { tiHinweise } from './ti-format.js';

test('leer und unauffällig: kein Hinweis', () => {
  assert.deepEqual(tiHinweise({ kim_adresse: null, telematik_id: null }), []);
  assert.deepEqual(tiHinweise({ kim_adresse: 'praxis@anbieter.kim.telematik', telematik_id: '1-abc.123' }), []);
});
test('normale Mailadresse und verrutschte ID: je ein Hinweis', () => {
  assert.equal(tiHinweise({ kim_adresse: 'praxis@web.de', telematik_id: '1-abc' }).length, 1);
  assert.equal(tiHinweise({ kim_adresse: 'a@b.kim.telematik', telematik_id: 'abc 123' }).length, 1);
});
