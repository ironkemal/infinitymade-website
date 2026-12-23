import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gemeinsamGeschlossen, naechsterSondertag, wochenSatz } from './verfuegbarkeit-ansicht.js';

test('Verfügbarkeit: entfernte Mitarbeitende werden schon in der Abfrage ausgeschlossen, Altdaten bleiben', () => {
  const quelle = readFileSync(new URL('./verfuegbarkeit-ansicht.js', import.meta.url), 'utf8');
  assert.match(quelle, /from\('profiles'\)[^;]*\.not\('is_active', 'is', false\)/);
});

test('Satz unter der Person: Tage und Stunden, ohne gespeicherte Zeiten rot', () => {
  const tag = (/** @type {number} */ d, an = true) => ({ day_of_week: d, start_time: '08:00:00', end_time: '16:00:00', is_active: an });
  assert.deepEqual(wochenSatz([tag(1), tag(2), tag(6, false)]), { text: '2 Arbeitstage, 16 Std./Woche', rot: false });
  assert.deepEqual(wochenSatz([tag(1, false)]), { text: 'Kein Arbeitstag', rot: false });
  assert.equal(wochenSatz([]).rot, true);
});

test('Nächster Sondertag: vergangene zählen nicht', () => {
  const l = [{ date: '2026-12-31', type: 'closed' }, { date: '2026-10-01', type: 'holiday' }, { date: '2026-12-24', type: 'holiday' }];
  assert.equal(naechsterSondertag(l, '2026-10-23'), 'Nächster: 24.12.2026, Feiertag');
  assert.equal(naechsterSondertag(l, '2027-01-01'), 'Keine eingetragen');
});

test('Alle Standorte: ein Tag gilt nur als geschlossen, wenn er es überall ist', () => {
  assert.deepEqual([...gemeinsamGeschlossen([{ closed_days: [0, 6] }, { closed_days: ['0'] }])], [0]);
  assert.equal(gemeinsamGeschlossen([]).size, 0);
});
