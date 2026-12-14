import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachPatientSearch } from '../patient-suche.js';

// F1 (Abnahme 14.12.2026): die Trefferliste der Patientensuche blieb nach Tab aus dem Feld
// offen und verdeckte die Verordnungsmaske.
test('Tab aus dem Suchfeld schließt die offene Trefferliste', () => {
  /** @type {Record<string, Function>} */ const h = {};
  globalThis.document = /** @type {any} */ ({ addEventListener() {} });
  const inputEl = /** @type {any} */ ({ dataset: {}, value: '', setAttribute() {}, removeAttribute() {}, addEventListener: (t, f) => { h[t] = f; } });
  const listEl = /** @type {any} */ ({ hidden: false, querySelectorAll: () => [{ dataset: { id: 'p1' } }], addEventListener() {} });
  attachPatientSearch(inputEl, { loadLeads: async () => [], listEl, containerEl: /** @type {any} */ ({ contains: () => false }) });
  let verhindert = false;
  h.keydown({ key: 'Tab', preventDefault: () => { verhindert = true; }, stopPropagation() {} });
  assert.equal(listEl.hidden, true);
  assert.equal(verhindert, false, 'Tab wandert weiter zum nächsten Feld');
});
