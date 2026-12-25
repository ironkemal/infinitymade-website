// E6f Punkt 7: Vorschlagslisten zeigen bei Ergo und Logo die echte Positionsnummer (54102, 59952) statt der Vorlage (X4102).
// Reine Anzeige: der gewählte Wert und die Verordnung behalten den Katalogcode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { heilmittelOptionsHtml, heilmittelVorschlagHtml, searchHeilmittel } from '../katalog-suche.js';

const zeile = (/** @type {string} */ bereich, /** @type {string} */ code, extra = {}) => ({ bereich, code, label: 'Leistung', kuerzel: null, preis_eur: null, ...extra });

test('Vorschlagszeile: Ergo und Logo mit echter Nummer, Hausbesuch nach Fachbereich', () => {
  for (const [bereich, code, soll] of [['ergotherapie', 'X4102', '54102'], ['ergo', 'X9952', '59952'], ['logopaedie', 'X3103', '33103'], ['stimme', 'X9933', '39933']]) {
    const html = heilmittelVorschlagHtml(zeile(bereich, code));
    assert.ok(html.includes(`>${soll}<`), `${bereich} ${code}: ${html}`);
    assert.ok(!html.includes(code));
  }
});

test('Vorschlagszeile: Physio, Podologie, Kürzel und Katalogtexte a)/b)/c) unverändert', () => {
  assert.match(heilmittelVorschlagHtml(zeile('physiotherapie', 'X0501')), />X0501</);
  assert.match(heilmittelVorschlagHtml(zeile('physiotherapie', 'X9922')), />X9922</);
  assert.match(heilmittelVorschlagHtml(zeile('podologie', '78010', { preis_eur: 34.5 })), />78010<.*34,50 €/);
  assert.match(heilmittelVorschlagHtml(zeile('ergotherapie', 'X4102', { kuerzel: 'MFB' })), />MFB</);
  assert.match(heilmittelVorschlagHtml({ __ls: 'a', kuerzel: 'A', label: 'Hyperkeratose' }), />A<.*Hyperkeratose/);
});

test('Auswahlliste: Anzeige übersetzt, gespeicherter Wert bleibt der Katalogcode', () => {
  const html = heilmittelOptionsHtml([zeile('ergotherapie', 'X4102'), zeile('physiotherapie', 'X0501')], 'X4102');
  assert.match(html, /<option value="X4102" selected>54102 – Leistung<\/option>/);
  assert.match(html, /<option value="X0501">X0501 – Leistung<\/option>/);
});

test('Suche: die angezeigte Nummer findet die Position, Physio und Podologie suchen unverändert', async () => {
  const gesucht = /** @type {string[]} */ ([]);
  const sb = { rpc: async (/** @type {string} */ _n, /** @type {any} */ p) => { gesucht.push(p.p_q); return { data: [] }; } };
  for (const [bereich, q] of [['ergo', '54102'], ['ergo', '599'], ['stimme', '33103'], ['ergo', '30'], ['physio', '54102'], ['podo', '78010'], ['ergo', 'HLT']]) await searchHeilmittel(sb, q, { bereich });
  assert.deepEqual(gesucht, ['X4102', 'X99', 'X3103', '30', '54102', '78010', 'Hirnleistungstraining']);
});
