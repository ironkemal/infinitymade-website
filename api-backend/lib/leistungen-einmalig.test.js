import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leistungenEinmalig } from './leistungen-einmalig.js';

const l = (id, name, extra = {}) => ({ id, name, duration: 20, gkv_position_nr: 'X1302', kostentraeger_typ: null, description: null, ...extra });

test('gleiche Leistung an zwei Standorten erscheint einmal, die erste Zeile bleibt', () => {
  const r = leistungenEinmalig([l('a', 'Elektrotherapie'), l('b', 'Elektrotherapie'), l('c', 'Heiße Rolle')]);
  assert.deepEqual(r.map((x) => x.id), ['a', 'c']);
});

test('Groß-/Kleinschreibung und Leerzeichen zählen nicht', () => {
  assert.equal(leistungenEinmalig([l('a', 'Heiße Rolle'), l('b', ' heiße  rolle ')]).length, 1);
});

test('abweichende Dauer, Position oder Kostenträger bleiben getrennt', () => {
  const r = leistungenEinmalig([
    l('a', 'KG'), l('b', 'KG', { duration: 30 }), l('c', 'KG', { gkv_position_nr: 'X0501' }),
    l('d', 'KG', { kostentraeger_typ: 'selbstzahler' }),
  ]);
  assert.equal(r.length, 4);
});

test('Beschreibung nur an einem Standort: diese Zeile gewinnt, an der ersten Stelle', () => {
  const r = leistungenEinmalig([l('a', 'KG'), l('x', 'Fango'), l('b', 'KG', { description: 'Bitte Handtuch mitbringen.' })]);
  assert.deepEqual(r.map((x) => x.id), ['b', 'x']);
  const beide = leistungenEinmalig([l('a', 'KG', { description: 'Text A' }), l('b', 'KG', { description: 'Text B' })]);
  assert.deepEqual(beide.map((x) => x.id), ['a'], 'erste eigene Beschreibung bleibt');
});

test('leere oder fehlende Liste', () => {
  assert.deepEqual(leistungenEinmalig([]), []);
  assert.deepEqual(leistungenEinmalig(/** @type {any} */ (null)), []);
});
