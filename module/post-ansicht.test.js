import test from 'node:test';
import assert from 'node:assert/strict';
import { ARTEN } from './post-ansicht.js';

test('Zuweiser: ohne E-Mail-Adresse ist „Bearbeiten" der Hauptknopf, mit Adresse „E-Mail schreiben"', () => {
  assert.equal(ARTEN.b2b.knoepfe({ email: null }).haupt.akt, 'bearbeiten');
  assert.equal(ARTEN.b2b.knoepfe({ email: 'a@b.de' }).haupt.akt, 'schreiben');
  assert.deepEqual(ARTEN.b2b.satz({ contact_name: 'Frau Beispiel', status: 'partner' }), ['Frau Beispiel, Partner', false]);
});

test('Patientenpost: fehlende Adresse steht rot in der Zeile', () => {
  assert.deepEqual(ARTEN.b2c.satz({ email: '' }), ['Keine E-Mail-Adresse', true]);
  assert.deepEqual(ARTEN.b2c.satz({ email: 'a@b.de' }), ['a@b.de', false]);
});
