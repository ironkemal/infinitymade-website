import { test } from 'node:test';
import assert from 'node:assert/strict';
import { wertBlock, zeilenBlock } from './person-bloecke.js';

test('Zeilenblock: Lücke bleibt sichtbar, Symbol ist Schmuck', () => {
  const html = zeilenBlock('versicherung', 'Versicherung', [['Krankenkasse', ''], ['Versicherten-Nr.', 'A1']]);
  assert.match(html, /<dt>Krankenkasse<\/dt><dd>—<\/dd>/);
  assert.match(html, /<dd>A1<\/dd>/);
  assert.match(html, /<svg[^>]*aria-hidden="true"/);
});

test('Wertblock ohne Inhalt entfällt ganz', () => {
  assert.equal(wertBlock('betrag', 'Offener Betrag', ''), '');
  assert.match(wertBlock('termin', 'Nächster Termin', 'Keiner'), /<h3>.*Nächster Termin<\/h3><p>Keiner<\/p>/);
});
