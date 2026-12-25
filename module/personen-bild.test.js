import { test } from 'node:test';
import assert from 'node:assert/strict';
import { figurFuer, personenBild } from './personen-bild.js';

test('Bild folgt nur dem gespeicherten Geschlecht', () => {
  assert.deepEqual(['f', 'w', 'weiblich', 'm', 'd', '', null, undefined, 'unbekannt'].map(figurFuer),
    ['f', 'f', 'f', 'm', 'neutral', 'neutral', 'neutral', 'neutral', 'neutral']);
});

test('nie aus Vorname oder Anrede raten', () => {
  assert.match(personenBild({ first_name: 'Erika', anrede: 'Frau', geschlecht: null }), /data-figur="neutral"/);
});

test('Altbestand in metadata zählt, die Spalte gewinnt', () => {
  assert.match(personenBild({ metadata: { geschlecht: 'w' } }), /data-figur="f"/);
  assert.match(personenBild({ geschlecht: 'm', metadata: { geschlecht: 'w' } }), /data-figur="m"/);
  assert.match(personenBild(null), /data-figur="neutral"/);
});

test('reiner Schmuck: für Vorleser unsichtbar, fremder Wert landet nicht im HTML', () => {
  const html = personenBild({ geschlecht: '"><script>' }, 'klein');
  assert.match(html, /aria-hidden="true"/);
  assert.doesNotMatch(html, /script/);
});
