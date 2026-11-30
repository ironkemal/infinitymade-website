import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalisiereFachbereich,
  behandlungsartenFuerBereich,
  behandlungsartOptionsHtml,
  UNSICHER_OPTION,
} from './anfrage-behandlungsart.js';

test('normalisiereFachbereich erkennt alle vier Heilmittelbereiche', () => {
  assert.equal(normalisiereFachbereich('physiotherapy'), 'physio');
  assert.equal(normalisiereFachbereich('physio'), 'physio');
  assert.equal(normalisiereFachbereich('ergotherapie'), 'ergo');
  assert.equal(normalisiereFachbereich('logopaedie'), 'logo');
  assert.equal(normalisiereFachbereich('podologie'), 'podo');
  assert.equal(normalisiereFachbereich('praxis'), null);
  assert.equal(normalisiereFachbereich(''), null);
});

test('Physio zeigt ausschließlich Physio-Bezeichnungen (keine Ergo/Logo/Podologie, kein isoliertes Thermotherapie)', () => {
  const liste = behandlungsartenFuerBereich('physiotherapy');
  assert.equal(liste[0], 'Erstgespräch');
  assert.ok(liste.includes('Krankengymnastik (KG)'));
  assert.ok(liste.includes('Wärme- / Kältetherapie'));
  assert.ok(liste.includes(UNSICHER_OPTION));
  assert.equal(liste.includes('Thermotherapie'), false);
  assert.equal(liste.some((x) => /Hornhaut|Schlucktherapie|Hirnleistung/i.test(x)), false);

  const html = behandlungsartOptionsHtml('physiotherapy');
  assert.equal(html.includes('Ergotherapie'), false);
  assert.equal(html.includes('Logopädie'), false);
  assert.equal(html.includes('Podologie'), false);
  assert.equal(html.includes('<optgroup'), false);
});

test('Interdisziplinäre Praxis zeigt alle Fachbereiche gruppiert', () => {
  const html = behandlungsartOptionsHtml('praxis');
  assert.ok(html.includes('<optgroup label="Physiotherapie">'));
  assert.ok(html.includes('<optgroup label="Ergotherapie">'));
  assert.ok(html.includes('<optgroup label="Logopädie">'));
  assert.ok(html.includes('<optgroup label="Podologie">'));
});
