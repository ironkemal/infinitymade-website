// Eigene Termine im Ops-Kalender: Tabelle nur für Mitglieder, Modul liest/schreibt nur ops_events.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const schema = lies('ops/schema-events.sql');
const kalender = lies('ops/calendar.js');

test('ops_events: RLS an, Zugriff nur über ops_is_member()', () => {
  assert.match(schema, /create table if not exists ops_events/);
  assert.match(schema, /alter table ops_events enable row level security/);
  assert.match(schema, /for all to authenticated\s+using \(ops_is_member\(\)\) with check \(ops_is_member\(\)\)/);
  assert.doesNotMatch(schema, /to anon/);
  assert.match(schema, /kind in \('fest', 'option', 'frist'\)/);
});

test('calendar.js: eigene Termine als Kategorie, Schreibzugriff nur auf ops_events', () => {
  assert.match(kalender, /const CATEGORIES = \['eigene',/);
  assert.match(kalender, /sb\.from\('ops_events'\)\s*\.select\(/);
  assert.match(kalender, /sb\.from\('ops_events'\)\.insert\(/);
  assert.match(kalender, /sb\.from\('ops_events'\)\.update\(row\)\.eq\('id', ev\.id\)/);
  assert.match(kalender, /sb\.from\('ops_events'\)\.delete\(\)\.eq\('id', ev\.id\)/);
  // Fehlt die Tabelle, zeigt der Kalender einen Hinweis statt abzubrechen.
  assert.match(kalender, /ownSchemaMissing = isMissingTableError\(ownRes\.error\)/);
  // Nutzertext läuft durch esc(): keine rohe Ausgabe von Titel/Ort/Notiz im HTML.
  // confirmDialog() escaped selbst und ist deshalb ausgenommen.
  const html = kalender.split('\n').filter((z) => !z.includes('confirmDialog(')).join('\n');
  assert.doesNotMatch(html, /\$\{ev\.(title|subtitle|message)\}/);
});
