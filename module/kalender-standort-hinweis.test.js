import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standortHinweisText, zeigeKalenderFehler, zeigeStandortHinweis } from './kalender-standort-hinweis.js';

test('Text: nichts ausgeblendet → leer, Einzahl, Mehrzahl', () => {
  assert.equal(standortHinweisText(0), '');
  assert.equal(standortHinweisText(-2), '');
  assert.match(standortHinweisText(1), /^1 Termin in diesem Zeitraum liegt an einem anderen Standort\./);
  assert.match(standortHinweisText(3), /^3 Termine in diesem Zeitraum liegen an anderen Standorten\. Zum Anzeigen oben den Standort wechseln\.$/);
});

test('Anzeige: Feld wird gefüllt und wieder versteckt, fehlendes Feld stört nicht', () => {
  const el = { textContent: '', hidden: true };
  const doc = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (id === 'calStandortHinweis' ? el : null) });
  zeigeStandortHinweis([1, 2, 3], [1], doc);
  assert.equal(el.hidden, false);
  assert.match(el.textContent, /^2 Termine/);
  zeigeStandortHinweis([1], [1], doc);
  assert.equal(el.hidden, true);
  assert.equal(el.textContent, '');
  zeigeStandortHinweis([1, 2], [], /** @type {any} */ ({ getElementById: () => null }));
  zeigeStandortHinweis(null, null, doc);
  assert.equal(el.hidden, true);
});

test('Ladefehler: Zeile sagt es und lädt auf Klick neu; der nächste Erfolg räumt sie weg', () => {
  let klick = () => {}, geladen = 0;
  const el = { textContent: '', innerHTML: '', hidden: true, querySelector: () => ({ addEventListener: (/** @type {string} */ _a, /** @type {() => void} */ f) => { klick = f; } }) };
  const doc = /** @type {any} */ ({ getElementById: () => el });
  zeigeKalenderFehler(() => { geladen++; }, doc);
  assert.equal(el.hidden, false);
  assert.match(el.innerHTML, /Termine konnten nicht geladen werden/);
  klick();
  assert.equal(geladen, 1);
  zeigeStandortHinweis([1], [1], doc);
  assert.equal(el.hidden, true);
});
