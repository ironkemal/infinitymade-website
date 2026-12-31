// @ts-nocheck
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { lsApply, lsCollect, lsFlags, lsWireToggle } from './leitsymptomatik-feld.js';

let el;
beforeEach(() => {
  el = {};
  for (const id of ['xLsA', 'xLsB', 'xLsC', 'xLsD', 'xLsDText', 'xLsDHinweis']) {
    const h = {};
    el[id] = { checked: false, value: '', disabled: false, placeholder: '', dataset: {}, addEventListener: (n, f) => { h[n] = f; }, aendere(w) { Object.assign(this, w); h.change?.(); } };
  }
  globalThis.document = { getElementById: (id) => el[id] || null };
});

test('Text neben einem Buchstaben setzt das vierte Kreuz nicht', () => {
  lsApply('x', '1000', 'Pathologisches Nagelwachstum');
  assert.deepEqual([el.xLsA.checked, el.xLsD.checked, el.xLsDText.disabled], [true, false, false]);
  assert.deepEqual(lsCollect('x'), { code: '1000', patText: 'Pathologisches Nagelwachstum' });
});

test('Nur Text, kein Kreuz: „0000“ mit Text, auch nach erneutem Öffnen; ganz leer bleibt leer', () => {
  el.xLsDText.value = 'Druckschmerz';
  const v = lsCollect('x');
  assert.deepEqual(v, { code: '0000', patText: 'Druckschmerz' });
  lsApply('x', v.code, v.patText);
  assert.deepEqual(lsCollect('x'), v);
  lsApply('x', null, null);
  assert.deepEqual(lsCollect('x'), { code: null, patText: null });
});

test('Alte Einträge: Buchstaben, Präfix und Text ohne Kode', () => {
  assert.deepEqual(lsFlags('DF-c'), [false, false, true, false]);
  assert.deepEqual(lsFlags('ac'), [true, false, true, false]);
  assert.deepEqual(lsFlags(null, 'Schmerz'), [false, false, false, true]);
  assert.deepEqual(lsFlags('1000', null, { a: false, b: true }), [false, true, false, false]);
});

test('Textzeile bleibt stehen und ist nur neben a, b, c gesperrt', () => {
  lsWireToggle('x');
  el.xLsA.aendere({ checked: true }); assert.equal(el.xLsDText.disabled, true);
  el.xLsD.aendere({ checked: true }); assert.equal(el.xLsDText.disabled, false);
  el.xLsD.aendere({ checked: false }); el.xLsA.aendere({ checked: false }); assert.equal(el.xLsDText.disabled, false);
});

test('Langer Text bleibt vollständig, und der Hinweis nennt die Grenze der Abrechnung', () => {
  const lang = 'Schmerzhafte Bewegungseinschränkung durch Gelenkfunktionsstörung, auch bei Bandscheibenprolaps';
  lsApply('x', '0000', lang);
  assert.equal(el.xLsDText.value, lang);
  assert.match(el.xLsDHinweis.textContent, /höchstens 70, bitte sinngemäß kürzen/);
  lsApply('x', '1000', lang); assert.match(el.xLsDHinweis.textContent, /der Buchstabe genügt/);
  lsApply('x', '0000', 'Kurzer Text'); assert.equal(el.xLsDHinweis.textContent, '');
  el.xLsDText.value = 'erste Zeile\nzweite  Zeile'; assert.equal(lsCollect('x').patText, 'erste Zeile zweite Zeile');
});
