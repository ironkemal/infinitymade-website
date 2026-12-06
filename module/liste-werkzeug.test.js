import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  leerHtml, fehlerHtml, zaehleGruppen, chipsHtml, sucheHtml, trefferText, balkenHtml,
} from './liste-werkzeug.js';

test('leerHtml: ein Satz, Symbol, optional genau eine Aktion — Text wird escaped', () => {
  const ohne = leerHtml({ text: 'Noch nichts <da>' });
  assert.match(ohne, /class="hw-leer"/);
  assert.match(ohne, /<svg/);
  assert.match(ohne, /Noch nichts &lt;da&gt;/);
  assert.doesNotMatch(ohne, /<button/);

  const mit = leerHtml({ text: 'Leer', aktion: { schluessel: 'neu', label: 'Erste Rechnung erstellen' } });
  assert.equal((mit.match(/<button/g) || []).length, 1);
  assert.match(mit, /data-hw-aktion="neu"/);
  assert.match(mit, /Erste Rechnung erstellen/);
});

test('fehlerHtml: role=alert und Knopf „Erneut laden"', () => {
  const h = fehlerHtml('Rechnungen konnten nicht geladen werden.');
  assert.match(h, /role="alert"/);
  assert.match(h, /data-hw-aktion="neu-laden"/);
  assert.match(h, /Erneut laden/);
});

test('zaehleGruppen: zählt je Gruppe in Reihenfolge des ersten Auftretens, leere Gruppen nicht', () => {
  const liste = [{ s: 'b' }, { s: 'a' }, { s: 'b' }, { s: null }, { s: '' }];
  assert.deepEqual(zaehleGruppen(liste, (e) => e.s), [
    { schluessel: 'b', anzahl: 2 },
    { schluessel: 'a', anzahl: 1 },
  ]);
  assert.deepEqual(zaehleGruppen([], (e) => e), []);
  assert.deepEqual(zaehleGruppen(undefined, (e) => e), []);
});

test('chipsHtml: genau der aktive Chip ist gedrückt, Zähler und Warnklasse', () => {
  const h = chipsHtml([
    { schluessel: 'alle', label: 'Alle', anzahl: 5 },
    { schluessel: 'pruefen', label: 'Bitte prüfen', anzahl: 2, warn: true },
  ], 'pruefen');
  assert.equal((h.match(/aria-pressed="true"/g) || []).length, 1);
  assert.match(h, /data-chip="pruefen" aria-pressed="true"/);
  assert.match(h, /hw-chip hw-chip-warn/);
  assert.match(h, /<span class="hw-chip-zahl">5<\/span>/);
});

test('sucheHtml: escaped Wert und Platzhalter', () => {
  const h = sucheHtml({ id: 'x', platzhalter: 'Suchen "a"', label: 'L', wert: '<b>' });
  assert.match(h, /id="x"/);
  assert.match(h, /value="&lt;b&gt;"/);
  assert.match(h, /placeholder="Suchen &quot;a&quot;"/);
});

test('trefferText: alle, Teilmenge, keine, leer', () => {
  assert.equal(trefferText(5, 5, 'Verordnungen'), '5 Verordnungen');
  assert.equal(trefferText(2, 5, 'Verordnungen'), '2 von 5 Verordnungen');
  assert.equal(trefferText(0, 5, 'Verordnungen'), 'Keine Treffer');
  assert.equal(trefferText(0, 0, 'Verordnungen'), '');
});

test('balkenHtml: Anteil, voll, zu viel, ohne Verordnet', () => {
  assert.match(balkenHtml(3, 6), /3 \/ 6/);
  assert.match(balkenHtml(3, 6), /width:50%/);
  assert.match(balkenHtml(6, 6), /hw-balken-voll/);
  assert.match(balkenHtml(7, 6), /hw-balken-zuviel/);
  assert.match(balkenHtml(7, 6), /width:100%/);
  assert.match(balkenHtml(2, 0), /—/);
});
