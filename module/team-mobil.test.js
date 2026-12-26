import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unterzeile, BEREICHE } from './team-mobil.js';

test('Zeile unter dem Namen: Rolle, und wer da ist seit wann', () => {
  assert.equal(unterzeile('Mitarbeiter', '', ''), 'Mitarbeiter');
  assert.equal(unterzeile('Mitarbeiter', 'Nicht gestartet', ''), 'Mitarbeiter');
  assert.equal(unterzeile('Mitarbeiter', 'Anwesend', 'seit 08:03 · Pause 30 Min.'), 'Mitarbeiter · Anwesend seit 08:03');
  assert.equal(unterzeile('Mitarbeiter', 'Beendet', '08:03 – 16:00'), 'Mitarbeiter · Beendet');
});
test('jeder Reiter der Person hat am Handy einen Platz (Kalender: Kachel)', () => {
  const html = readFileSync(new URL('../dashboard.html', import.meta.url), 'utf8');
  const detail = html.slice(html.indexOf('id="teamDetailView"'), html.indexOf('id="tab-info"'));
  const reiter = [...detail.matchAll(/data-tab="([a-z]+)"/g)].map((m) => m[1]).filter((n) => n !== 'kalender').sort();
  assert.deepEqual(BEREICHE.flatMap(([, r]) => r.map(([n]) => n)).sort(), reiter);
});
