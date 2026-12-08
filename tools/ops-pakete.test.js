import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OPS_PAKETE, paketFeld, paketKurzname, paketOptionen } from '../ops/pakete.js';
import { BOX_PAKETE } from '../api-backend/lib/pakete.js';

test('Ops-Auswahl enthaelt jedes Box-Paket (Drift-Schutz) plus pilot und individuell', () => {
  const ids = OPS_PAKETE.map((p) => p.id);
  for (const id of Object.keys(BOX_PAKETE)) assert.ok(ids.includes(id), `${id} fehlt in ops/pakete.js`);
  assert.deepEqual(ids.filter((i) => !(i in BOX_PAKETE)).sort(), ['individuell', 'pilot']);
});

test('SQL-CHECK nennt genau die Ops-Pakete', () => {
  const sql = readFileSync(new URL('../ops/schema-pakete.sql', import.meta.url), 'utf8');
  const m = sql.match(/paket in \(([^)]*)\)/);
  assert.ok(m, 'CHECK gefunden');
  const inSql = m[1].split(',').map((x) => x.trim().replace(/'/g, '')).sort();
  assert.deepEqual(inSql, OPS_PAKETE.map((p) => p.id).sort());
});

test('paketFeld: nur gueltige Auswahl wird geschrieben', () => {
  assert.deepEqual(paketFeld('solo'), { paket: 'solo' });
  for (const x of ['', null, undefined, 'starter', 'enterprise', 'toString']) assert.deepEqual(paketFeld(x), {}, String(x));
});

test('paketKurzname und Optionen: Altwerte bleiben unberuehrt, Ausgabe wird maskiert', () => {
  assert.equal(paketKurzname('praxis'), 'Praxis');
  assert.equal(paketKurzname('starter'), null);
  const esc = (/** @type {string} */ s) => String(s).replace(/</g, '&lt;');
  const html = paketOptionen('team', esc);
  assert.match(html, /value="team" selected/);
  assert.doesNotMatch(html, /value="" selected/);
  assert.match(paketOptionen(null, esc), /value="" selected/);
  assert.match(paketOptionen('starter', esc), /value=""\s*>—/, 'unbekannter Wert: leere Auswahl, nichts wird erfunden');
});
