import { test } from 'node:test';
import assert from 'node:assert/strict';

import { eintraegeFuer, TERMIN_SELEKTOR, AUSLOESER_SELEKTOR } from './kalender-kontextmenue.js';

const ids = (termin) => eintraegeFuer(termin).map(e => e.id);
const eintrag = (termin, id) => eintraegeFuer(termin).find(e => e.id === id);

test('offener Termin: alle Handlungen wählbar', () => {
  const t = { id: '1', status: 'confirmed' };
  assert.deepEqual(ids(t), [
    'wahrgenommen', 'nicht_erschienen', 'verschieben', 'trenner', 'oeffnen', 'absagen',
  ]);
  for (const id of ['wahrgenommen', 'nicht_erschienen', 'verschieben']) {
    assert.equal(eintrag(t, id).deaktiviert, false, id);
  }
});

test('fehlender Status gilt als offen — sonst waere das Menue nach einem Teil-Select leer', () => {
  // Die Wochenansicht laedt nicht alle Spalten; ein Termin ohne `status` darf
  // deshalb nicht wie ein abgeschlossener behandelt werden.
  assert.equal(eintrag({ id: '1' }, 'wahrgenommen').deaktiviert, false);
});

test('erledigter Termin: Statuswechsel abgeblendet, Öffnen und Absagen bleiben', () => {
  for (const status of ['completed', 'no_show', 'cancelled', 'pending']) {
    const t = { id: '1', status };
    assert.equal(eintrag(t, 'wahrgenommen').deaktiviert, true, status);
    assert.equal(eintrag(t, 'nicht_erschienen').deaktiviert, true, status);
    assert.equal(eintrag(t, 'verschieben').deaktiviert, true, status);
    // Absagen bleibt: ein doppelt gebuchter oder falsch angelegter Termin muss
    // auch dann noch weggehen, wenn er schon abgehakt wurde.
    assert.equal(eintrag(t, 'absagen').deaktiviert, undefined, status);
    assert.ok(eintrag(t, 'oeffnen'));
  }
});

test('die Eintraege wechseln nie die Plaetze', () => {
  // Abblenden statt Weglassen ist Absicht: ein Menue mit wanderndem Inhalt
  // trifft man nicht mehr blind.
  const offen = ids({ status: 'confirmed' });
  const zu = ids({ status: 'completed' });
  assert.deepEqual(offen, zu);
});

test('Gruppentermin fuehrt nur ins Panel', () => {
  // Die Handlungen betreffen die Kinder-Buchungen, nicht den Kopf.
  const t = { id: '1', status: 'confirmed', is_group: true };
  assert.deepEqual(ids(t), ['oeffnen']);
});

test('Teilnehmer einer Gruppe ist ein normaler Termin', () => {
  const t = { id: '2', status: 'confirmed', is_group: true, group_parent_id: '1' };
  assert.ok(ids(t).includes('wahrgenommen'));
});

test('Absagen ist als gefaehrlich markiert, sonst nichts', () => {
  const gefaehrlich = eintraegeFuer({ status: 'confirmed' }).filter(e => e.gefahr);
  assert.deepEqual(gefaehrlich.map(e => e.id), ['absagen']);
});

test('der Selektor deckt alle drei Ansichten ab', () => {
  for (const klasse of ['.dv-booking-block', '.wv-booking-block', '.month-event-pill']) {
    assert.ok(TERMIN_SELEKTOR.includes(klasse), klasse);
  }
});

test('Chrome1911: zukünftige Sitzung zeigt Sperrgrund, Verschieben bleibt möglich', () => {
  const termin = { start_time: '2099-01-01T08:00:00+01:00', status: 'confirmed' };
  assert.equal(eintrag(termin, 'wahrgenommen').label, 'Termin liegt in der Zukunft');
  assert.equal(eintrag(termin, 'wahrgenommen').deaktiviert, true);
  assert.equal(eintrag(termin, 'verschieben').deaktiviert, false);
});

test('AUSLOESER_SELEKTOR zeigt auf den 1-Tipp-Knopf', () => {
  assert.equal(AUSLOESER_SELEKTOR, '[data-cal-status-btn]');
});

test('Ein-Tipp-Status: kein eigener Weg, Logo-Gruppe und Zukunft bleiben gesperrt', async () => {
  const { statusTriggerHtml } = await import('./kalender-block.js');
  const { readFileSync } = await import('node:fs');
  const quelle = readFileSync(new URL('./kalender-kontextmenue.js', import.meta.url), 'utf8');
  // Der Knopf öffnet dasselbe Menü mit denselben Handlungen wie der Rechtsklick; geschrieben wird hier nichts.
  assert.match(quelle, /oeffneAmAusloeser\(termin, knopf, aktionen\)/);
  assert.doesNotMatch(quelle, /\bsupabase\b\s*\.|fetch\(/);
  const dash = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  assert.match(dash, /wahrgenommen: mitTermin\(\(b\) => \{ bkActionBookingCache = b; return handleTerminStarten\(\); \}\)/, 'Abschluss nur über das Fenster mit Bestätigung');
  const logo = { status: 'confirmed', start_time: '2020-01-01T09:00:00Z', prescription_sessions: [{ prescriptions: { therapie_bereich: 'stimme' } }, { prescriptions: { therapie_bereich: 'stimme' } }] };
  assert.match(statusTriggerHtml(logo), /data-cal-status-btn/);
  assert.equal(eintrag(logo, 'wahrgenommen').deaktiviert, false);
  assert.equal(eintrag({ ...logo, start_time: '2999-01-01T09:00:00Z' }, 'wahrgenommen').deaktiviert, true);
  assert.equal(statusTriggerHtml({ ...logo, is_group: true }), '', 'Gruppenkopf: Abschluss je Teilnehmer');
  assert.deepEqual(ids({ ...logo, is_group: true }), ['oeffnen']);
});
