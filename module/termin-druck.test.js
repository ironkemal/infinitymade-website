import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { druckeTerminzettel } from './termin-druck.js';

const vorher = globalThis.window;
afterEach(() => { globalThis.window = vorher; });
function drucke(termine) {
  let html = '';
  globalThis.window = { open: () => ({ document: { write: (s) => { html = s; }, close() {} } }) };
  assert.equal(druckeTerminzettel({ patientName: 'Test Person', termine }), true);
  return html;
}

test('zugesagte Termine: Zettel wie bisher', () => {
  const html = drucke([{ start: '2026-12-30T09:00:00', leistung: 'KG' }]);
  assert.match(html, /Ihre vereinbarten Termine/);
  assert.doesNotMatch(html, /noch nicht verbindlich/);
});

test('reservierter Termin: Vorbehalt in seiner Zeile, kein „vereinbart“ für das ganze Blatt', () => {
  const html = drucke([{ start: '2026-12-30T09:00:00', leistung: 'KG' }, { start: '2027-01-06T09:00:00', leistung: 'KG', vorbehalt: 'reserviert, noch nicht verbindlich' }]);
  assert.equal(html.split('reserviert, noch nicht verbindlich').length - 1, 1);
  assert.match(html, /06\.01\.2027[\s\S]*reserviert, noch nicht verbindlich/);
  assert.doesNotMatch(html, /vereinbarten Termine/);
});
