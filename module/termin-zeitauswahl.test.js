import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeitschritte, kombiniereDatumUndZeit, zeitAusDatetimeLocal } from './termin-zeitauswahl.js';

test('zeitschritte erzeugt 24h-Raster 06:00 bis 21:45', () => {
  const s = zeitschritte();
  assert.equal(s[0], '06:00');
  assert.equal(s.at(-1), '21:45');
  assert.equal(s.includes('10:15'), true);
  assert.equal(s.length, 64);
});

test('kombiniereDatumUndZeit übernimmt bestehendes Datum oder Ersatzdatum', () => {
  assert.equal(kombiniereDatumUndZeit('2026-12-21T09:00', '14:30', '2026-12-20'), '2026-12-21T14:30');
  assert.equal(kombiniereDatumUndZeit('', '10:00', '2026-12-21'), '2026-12-21T10:00');
  assert.equal(kombiniereDatumUndZeit('2026-12-21T09:00', '', '2026-12-20'), '2026-12-21T09:00');
});

test('zeitAusDatetimeLocal extrahiert HH:MM', () => {
  assert.equal(zeitAusDatetimeLocal('2026-12-21T10:45'), '10:45');
  assert.equal(zeitAusDatetimeLocal(''), '');
});
