import test from 'node:test';
import assert from 'node:assert/strict';
import { wortVergleich } from './notiz-ki.js';
import { leseVorschauFelder } from './ki-vorschau-dialog.js';

const markiert = (/** @type {Array<{ t: string, x: boolean }>} */ l) => l.filter((w) => w.x).map((w) => w.t);

test('wortVergleich markiert nur geänderte Wörter und verliert keinen Text', () => {
  const alt = 'Knie links geschwolen\nkein Druck', neu = 'Knie links geschwollen,\nkein Druck.';
  const v = wortVergleich(alt, neu);
  assert.deepEqual(markiert(v.alt), ['geschwolen', 'Druck']);
  assert.deepEqual(markiert(v.neu), ['geschwollen,', 'Druck.']);
  assert.equal(v.alt.map((w) => w.t).join(''), alt);
  assert.equal(v.neu.map((w) => w.t).join(''), neu);
  assert.deepEqual(markiert(wortVergleich('Knie links', 'Knie rechts').neu), ['rechts']);
});

test('Vorschau zeigt die Notiz lesbar; Zusatzfelder fallen auf die Rohansicht zurück', () => {
  const vor = 'Korrigiere die folgende Notiz gemäß der Systemanweisung:\n';
  assert.deepEqual(leseVorschauFelder(vor + JSON.stringify({ notiz: 'Knie' })), { aktion: 'notiz', betreff: '', text: 'Knie', anweisung: '', termine: [] });
  assert.equal(leseVorschauFelder(vor + JSON.stringify({ notiz: 'Knie', mehr: 1 })), null);
});
