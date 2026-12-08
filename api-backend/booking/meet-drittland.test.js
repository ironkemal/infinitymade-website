// DSGVO-Audit B-03 (08.12.2026): Der Google-Meet-Termin (Drittland) darf weder Patientenname noch
// Kontaktdaten noch die Leistung tragen (Art. 9, Art. 44 ff. DSGVO, §203 StGB). Quelltextprüfung,
// weil der Aufruf mitten in der Buchungsroute steht.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('Meet-Termin an Google enthält keine Patienten- oder Leistungsdaten', () => {
  const start = source.indexOf('calendar.events.insert({');
  assert.ok(start > 0, 'events.insert gefunden');
  const ende = source.indexOf('}, { timeout:', start);
  assert.ok(ende > start);
  const block = source.slice(start, ende);
  for (const verboten of ['customerName', 'customerEmail', 'customerPhone', 'service.title', 'leadId']) {
    assert.ok(!block.includes(verboten), `${verboten} darf nicht an Google gehen`);
  }
  assert.equal((source.match(/calendar\.events\.(insert|update|patch)\(/g) || []).length, 1, 'kein zweiter Schreibweg zu Google');
});
