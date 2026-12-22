import test from 'node:test';
import assert from 'node:assert/strict';
import { satzVon } from './notizen-ansicht.js';

test('Satz in der Liste: ohne geladenen Stand keine Aussage', () => {
  const wann = new Map([['a', '2026-10-20T09:00:00Z'], ['b', '']]);
  assert.equal(satzVon('a', wann), 'Geändert am 20.10.2026');
  assert.equal(satzVon('b', wann), 'Notiz vorhanden');
  assert.equal(satzVon('c', wann), 'Keine Notiz');
  assert.equal(satzVon('c', null), '');
});
