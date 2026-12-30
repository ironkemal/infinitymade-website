// Rufname/„verstorben“ in den Nachbarmodulen: Import trennt Rufname vom Vornamen, Mahnwesen schlägt nichts vor.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lageVon } from './mahnwesen-ansicht.js';
import { patientPasstZurSuche } from './patientenliste.js';

test('Mahnwesen: Verstorbene bekommen keinen Mahnvorschlag, auch nicht nach abgelaufener Frist', () => {
  /** @type {any} */ const f = { faellig: true, art: 'rechnung', ziel: '2026-01-01', posten: { datum: '2025-12-01' }, mahnung: null };
  assert.equal(lageVon(f, '2026-02-01').stufe, 1);
  for (const mahnung of [null, { level: 1, sent_at: '2026-01-02', status: 'offen' }]) {
    const l = lageVon({ ...f, mahnung, verstorben: true }, '2026-02-20');
    assert.deepEqual([l.stufe, l.zuTun, l.haupt], [null, false, 'kassieren']);
  }
});

test('Patientensuche findet den Rufnamen', () => {
  const helfer = { nameMitGeburt: (/** @type {any} */ l) => `${l.first_name} ${l.last_name}`, geburtsdatum: () => '' };
  const p = { id: '1', title: 'Johannes Beispiel', first_name: 'Johannes', last_name: 'Beispiel', rufname: 'Jojo' };
  assert.equal(patientPasstZurSuche(p, 'jojo beisp', helfer), true);
  assert.equal(patientPasstZurSuche({ ...p, rufname: null }, 'jojo', helfer), false);
});

test('Amtlicher Name bleibt amtlich: displayName liest den Rufnamen nicht', () => {
  const s = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  for (const name of ['displayName', 'displayNameWithBirth']) {
    const i = s.indexOf(`function ${name}(`); assert.ok(i > 0, name);
    assert.doesNotMatch(s.slice(i, s.indexOf('\n}', i)), /rufname/);
  }
});
