// Phase F (09.12.2026, Migration 0168): Fußbefund-Storno. Stornierte Einträge bleiben im Verlauf,
// zählen aber nicht mehr als gültiger Befund; ein Storno trifft den ganzen Eintrag (alle Fassungen).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eintragStorniert, gruppiereBefunde } from './fussbefund.js';

const zeilen = [
  { id: 'a1', eintrag_id: 'a1', version: 1, ist_aktuell: false, erstellt_am: '2026-12-01T09:00:00Z' },
  { id: 'a2', eintrag_id: 'a1', version: 2, ist_aktuell: true, erstellt_am: '2026-12-01T09:00:00Z',
    storniert_am: '2026-12-09T10:00:00Z', storno_grund: 'falscher Patient' },
  { id: 'b1', eintrag_id: 'b1', version: 1, ist_aktuell: true, erstellt_am: '2026-12-02T09:00:00Z' },
];

test('eintragStorniert: Storno der Kopf-Fassung gilt für alle Fassungen des Eintrags', () => {
  assert.equal(eintragStorniert(zeilen[0], zeilen), true, 'Vorversion eines stornierten Eintrags');
  assert.equal(eintragStorniert(zeilen[1], zeilen), true);
  assert.equal(eintragStorniert(zeilen[2], zeilen), false);
  assert.equal(eintragStorniert(null, zeilen), false);
});

test('gruppiereBefunde: stornierter Eintrag bleibt im Verlauf, Kopf trägt den Grund', () => {
  const eintraege = gruppiereBefunde(zeilen).flatMap((s) => s.eintraege);
  assert.equal(eintraege.length, 2);
  const a = eintraege.find((e) => e.eintragId === 'a1');
  assert.equal(a.kopf.id, 'a2');
  assert.equal(a.kopf.storno_grund, 'falscher Patient');
});
