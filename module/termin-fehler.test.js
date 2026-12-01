import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fehlerAnzeige } from './termin-fehler.js';

test('Text wird sichtbar', () => {
  assert.deepEqual(fehlerAnzeige('Zeitraum belegt'), { sichtbar: true, text: 'Zeitraum belegt' });
});

test('leer, null, undefined, nur Leerzeichen -> versteckt', () => {
  for (const v of ['', null, undefined, '   ']) assert.equal(fehlerAnzeige(v).sichtbar, false);
});

test('Text wird getrimmt', () => {
  assert.equal(fehlerAnzeige('  x  ').text, 'x');
});

// Befund B4 (01.12.2026): „Bitte einen Patienten aus der Liste auswählen“ blieb nach der Auswahl stehen.
import { zeigeTerminFehler, verdrahteTerminFehler } from './termin-fehler.js';

function dom() {
  /** @type {Record<string, Function[]>} */
  const hoerer = {};
  const box = { textContent: '', hidden: true, scrollIntoView() {} };
  const modal = { addEventListener: (/** @type {string} */ t, /** @type {Function} */ f) => { (hoerer[t] ||= []).push(f); } };
  const prev = globalThis.document;
  globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (id === 'bkSaveError' ? box : id === 'bookingModal' ? modal : null) });
  const feuere = async (/** @type {string} */ t) => { for (const f of hoerer[t] || []) f({ type: t }); await new Promise((r) => setTimeout(r, 0)); };
  return { box, feuere, zurueck: () => { globalThis.document = prev; } };
}

test('Fehler mit Prüfung verschwindet, sobald die Ursache behoben ist', async () => {
  const d = dom();
  try {
    verdrahteTerminFehler();
    let patient = '';
    zeigeTerminFehler('Bitte einen Patienten aus der Liste auswählen.', () => !patient);
    assert.equal(d.box.hidden, false);
    await d.feuere('input');            // Tippen ohne Auswahl: bleibt
    assert.equal(d.box.hidden, false);
    patient = 'lead-1';
    await d.feuere('click');            // Auswahl aus der Liste
    assert.equal(d.box.hidden, true);
    assert.equal(d.box.textContent, '');
  } finally { d.zurueck(); }
});

test('Andere Fehler (ohne Prüfung, z. B. Serverantwort) bleiben bei Eingaben sichtbar', async () => {
  const d = dom();
  try {
    verdrahteTerminFehler();
    zeigeTerminFehler('Zeitraum belegt');
    await d.feuere('change');
    assert.equal(d.box.hidden, false);
    // Neuer Fehler mit Prüfung ersetzt den alten; wirft die Prüfung, bleibt die Meldung stehen
    zeigeTerminFehler('Bitte eine Leistung auswählen.', () => { throw new Error('x'); });
    await d.feuere('change');
    assert.equal(d.box.hidden, false);
  } finally { d.zurueck(); }
});
