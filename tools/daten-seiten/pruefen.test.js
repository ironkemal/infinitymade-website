import { test } from 'node:test';
import assert from 'node:assert/strict';
import { textImBereich, obPasst } from './pruefen.mjs';

const RL = [
  'SP5',
  'Störungen der Sprache nach Abschluss der',
  'Sprachentwicklung',
  '- Hirnleistungstraining/ neuro-psycholo-',
  'gisch orientierte Behandlung',
  'Grob- und Feinmotorik, Gleichge-',
  'wicht',
];

test('textImBereich: echte Texte trotz Silbentrennung und Spaltenmischung', () => {
  assert.ok(textImBereich(RL, '1-7', 'Störungen der Sprache nach Abschluss der Sprachentwicklung'));
  assert.ok(textImBereich(RL, '1-7', 'Hirnleistungstraining/ neuropsychologisch orientierte Behandlung'));
  assert.ok(textImBereich(RL, '1-7', 'Grob- und Feinmotorik (z.B. Gleichgewicht)'));
});

test('textImBereich: erfundenes Wort fällt durch', () => {
  assert.equal(textImBereich(RL, '1-7', 'Störungen der Sprache nach Schlaganfall'), false);
  assert.equal(textImBereich(RL, '1-7', ''), false);
  assert.equal(textImBereich(RL, 'kaputt', 'Sprache'), false);
});

test('obPasst: Grundzahl gleich, Sonderfall-Text erlaubt, andere Zahl nicht', () => {
  assert.ok(obPasst(18, 18));
  assert.ok(obPasst(null, null));
  assert.ok(obPasst(18, 'bis zu 18 Einheiten; bis zu 50 Einheiten längstens bis zur Vollendung des 18. Lebensjahres'));
  assert.equal(obPasst(18, 'bis zu 30 Einheiten'), false);
  assert.equal(obPasst(18, 20), false);
});
