// Brücken-Tor: findet Gebautes ohne Zugang, lässt Verbundenes in Ruhe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findeLose, vergleiche } from './check-bruecken.mjs';

test('findet Datei, Export und Route ohne Aufrufer', () => {
  const lose = findeLose(new Map([
    ['dashboard.js', "import { a } from './module/a.js'; a();"],
    ['module/a.js', 'export function a() {}\nexport function verloren() {}'],
    ['module/b.js', 'export function b() {}'],
    ['api-backend/server.js', "app.post('/api/niemand-ruft', x);"],
  ]));
  assert.deepEqual(lose, ['datei module/b.js', 'export module/a.js verloren', 'route api-backend/server.js POST /api/niemand-ruft']);
});

test('Route gilt als angebunden, auch wenn der Pfad aus einem Wort zusammengesetzt wird', () => {
  assert.deepEqual(findeLose(new Map([
    ['dashboard.js', "const pfad = gruppe ? 'gruppe-zurueck' : 'sitzung-zurueck'; fetch(`${API}/${pfad}`);"],
    ['api-backend/server.js', "app.post('/gruppe-zurueck', x);"],
  ])), []);
});

test('Bekanntes stoppt nicht, Neues schon, Erledigtes wird gemeldet', () => {
  assert.deepEqual(vergleiche(['x', 'y'], { x: 'Grund', z: 'Grund' }), { neu: ['y'], erledigt: ['z'] });
});
