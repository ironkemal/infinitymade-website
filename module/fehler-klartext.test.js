import test from 'node:test';
import assert from 'node:assert/strict';
import { klartext } from './fehler-klartext.js';

test('technische Meldung wird ein deutscher Satz, ohne „Fehler:“ davor', () => {
  assert.equal(klartext('Fehler: Failed to fetch'), 'Keine Verbindung zum Server. Bitte die Internetverbindung prüfen und noch einmal versuchen.');
  assert.equal(klartext('Fehler: TypeError: Failed to fetch'), klartext('Fehler: Failed to fetch'));
  assert.equal(klartext('Fehler: duplicate key value violates unique constraint "x_key"'), 'Diesen Eintrag gibt es schon.');
  assert.equal(klartext('Fehler: new row violates row-level security policy for table "leads"'), 'Dafür fehlt die Berechtigung.');
  assert.match(klartext('Fehler: conflicting key value violates exclusion constraint "no_overlapping_bookings"'), /schon einen Termin/);
  assert.match(klartext('Fehler: new row for relation "x" violates check constraint "y"'), /^Das hat nicht geklappt/);
});
test('was nicht geklappt hat, bleibt stehen', () => {
  assert.equal(klartext('Termin wurde nicht gespeichert: JWT expired'), 'Termin wurde nicht gespeichert. Die Anmeldung ist abgelaufen. Bitte neu anmelden.');
});
test('verständliche Texte bleiben unverändert', () => {
  for (const t of ['Gespeichert ✓', 'Fehler: Diese Verordnung gehört zu einer anderen Praxis.', 'Termin um 09:30 verschoben', '']) assert.equal(klartext(t), t);
  assert.equal(klartext(null), '');
});
