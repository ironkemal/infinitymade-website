import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { setzeWartelisteLeistung } from './warteliste-ansicht.js';

/** Minimaler Select-Ersatz ohne DOM. */
function fakeSelect(werte) {
  const options = werte.map((value) => ({ value, textContent: value }));
  return {
    options, value: '',
    ownerDocument: { createElement: () => ({ value: '', textContent: '' }) },
    appendChild(o) { options.push(o); },
  };
}

describe('setzeWartelisteLeistung — Leistung eines anderen Standorts (09.12.2026)', () => {
  it('ergänzt fehlende Leistung statt das Feld leer zu lassen', () => {
    const sel = fakeSelect(['', 'nord-1']);
    setzeWartelisteLeistung(/** @type {any} */ (sel), 'mitte-vojta', 'KG-ZNS Vojta Erwachsene Einzel');
    assert.equal(sel.value, 'mitte-vojta');
    assert.equal(sel.options.length, 3);
    assert.match(sel.options[2].textContent, /Vojta.*anderer Standort/);
  });
  it('vorhandene Leistung und leere Auswahl bleiben unverändert', () => {
    const sel = fakeSelect(['', 'nord-1']);
    setzeWartelisteLeistung(/** @type {any} */ (sel), 'nord-1', 'X');
    assert.equal(sel.value, 'nord-1');
    assert.equal(sel.options.length, 2);
    setzeWartelisteLeistung(/** @type {any} */ (sel), null, null);
    assert.equal(sel.value, '');
    assert.equal(sel.options.length, 2);
  });
});
