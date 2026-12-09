import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standortSichtbar, nachStandort, standortAbfrage } from './standort-regel.js';
import { termineDesStandorts } from './standort-plan-laden.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const zeilen = [{ id: 1, business_id: A }, { id: 2, business_id: B }, { id: 3, business_id: null }, { id: 4 }];
const ids = (/** @type {{ id: number }[]} */ l) => l.map(z => z.id).join(',');

test('Zeilen: getrennt → eigener Standort + standortfreie; gemeinsam oder Einzelpraxis → alle', () => {
  assert.equal(ids(nachStandort(zeilen, A)), '1,3,4');
  assert.equal(ids(nachStandort(zeilen, B)), '2,3,4');
  assert.equal(ids(nachStandort(zeilen, A, { geteilt: true })), '1,2,3,4');
  assert.equal(ids(nachStandort(zeilen, null)), '1,2,3,4');
  assert.deepEqual(nachStandort(null, A), []);
  assert.equal(standortSichtbar({ business_id: B }, A), false);
  assert.equal(standortSichtbar({ business_id: B }, A, { geteilt: true }), true);
});

test('Kalender (termineDesStandorts) = dieselbe Regel, ohne Teilen-Schalter', () => {
  assert.equal(ids(termineDesStandorts(zeilen, A)), '1,3,4');
  assert.equal(ids(termineDesStandorts(zeilen, undefined)), '1,2,3,4');
});

test('Abfrage: .or() nur mit UUID, sonst nur standortfreie Zeilen; gemeinsam ungefiltert', () => {
  /** @type {string[]} */
  const log = [];
  const q = { or(/** @type {string} */ f) { log.push('or:' + f); return q; }, is(/** @type {string} */ k, /** @type {null} */ v) { log.push(`is:${k}=${v}`); return q; } };
  standortAbfrage(q, A);
  standortAbfrage(q, A, { geteilt: true });
  standortAbfrage(q, null);
  standortAbfrage(q, 'x),owner_id.neq.(y');
  assert.deepEqual(log, [`or:business_id.eq.${A},business_id.is.null`, 'is:business_id=null']);
});
