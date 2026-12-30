// E18c: Eingabe der mit der Arztpraxis geänderten Frequenz im Verordnungsdetail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frequenzAenderungHtml } from './ergo-frequenz.js';

const RX = { id: 'rx', therapie_bereich: 'ergo', rezeptart: 'kassen', is_blanko: false, status: 'in_therapy', ausstellungsdatum: '2026-10-01', frequenz: '1-3x <b>' };
const html = (/** @type {any} */ mehr = {}) => frequenzAenderungHtml({ ...RX, ...mehr }, (s) => String(s).replace(/</g, '&lt;'));

test('Offen: leere Felder, kein Vorschlag', () => {
  const h = html();
  assert.match(h, /data-frequenz-speichern/);
  assert.doesNotMatch(h, /value=|placeholder|data-frequenz-weg/);
});

test('Eingetragen: beide Frequenzen, Datum, Vermerk auf der Verordnung, entfernbar', () => {
  const h = html({ frequenz_geaendert: '4x pro Woche', frequenz_geaendert_am: '2026-10-05' });
  assert.match(h, /4x pro Woche, mit der Arztpraxis vereinbart am 05\.10\.2026\. Verordnet: 1-3x &lt;b>\./);
  assert.match(h, /Vorderseite der Verordnung/);
  assert.match(h, /data-frequenz-weg/);
});

test('Abgerechnet: Stand bleibt lesbar, keine Knöpfe', () => {
  assert.doesNotMatch(html({ frequenz_geaendert: '4x', frequenz_geaendert_am: '2026-10-05', belegnummer: '1' }), /<button/);
  assert.equal(html({ belegnummer: '1' }), '');
});

test('Nur Ergo-Kassenverordnungen, nicht Blanko', () => {
  for (const mehr of [{ therapie_bereich: 'physio' }, { therapie_bereich: 'stimme' }, { therapie_bereich: 'podo' }, { rezeptart: 'privat' }, { rezeptart: 'bg' }, { is_blanko: true }]) assert.equal(html(mehr), '', JSON.stringify(mehr));
});
