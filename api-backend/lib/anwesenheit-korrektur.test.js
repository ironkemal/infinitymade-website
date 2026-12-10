import test from 'node:test';
import assert from 'node:assert/strict';
import { korrekturPruefen, pauseNachFortsetzen, korrekturNotiz } from './anwesenheit-korrektur.js';

// 10.12.2026, 15:00 Berlin (Winter, UTC+1)
const JETZT = new Date('2026-12-10T14:00:00Z');
const gut = { date: '2026-12-09', beginn: '08:00', ende: '16:30', pause_minuten: 30, grund: 'Stempel vergessen' };

test('Korrektur: gültiger Vortag wird in UTC umgerechnet', () => {
  const k = korrekturPruefen(gut, JETZT);
  assert.equal(k.ok, true);
  assert.equal(k.check_in_at, '2026-12-09T07:00:00.000Z');
  assert.equal(k.check_out_at, '2026-12-09T15:30:00.000Z');
  assert.equal(k.pause_minuten, 30);
  assert.equal(k.grund, 'Stempel vergessen');
});

test('Korrektur: Sommerzeit rechnet mit UTC+2', () => {
  const k = korrekturPruefen({ ...gut, date: '2026-07-01' }, JETZT);
  assert.equal(k.ok && k.check_in_at, '2026-07-01T06:00:00.000Z');
});

test('Korrektur: ungültige Eingaben werden abgewiesen', () => {
  const fehler = (b) => { const k = korrekturPruefen({ ...gut, ...b }, JETZT); return k.ok ? 'OK' : k.error; };
  assert.match(fehler({ date: '2026-02-30' }), /gültiges Datum/);
  assert.match(fehler({ date: '2026-12-11' }), /Zukünftige/);
  assert.match(fehler({ date: '2024-11-01' }), /zwei Jahre/);
  assert.match(fehler({ beginn: '8:00' }), /Arbeitsbeginn/);
  assert.match(fehler({ ende: '25:00' }), /Arbeitsende als Uhrzeit/);
  assert.match(fehler({ ende: '07:00' }), /nach dem Beginn/);
  assert.match(fehler({ ende: null }), /vergangenen Tag/);
  assert.match(fehler({ pause_minuten: 510 }), /Pause/);
  assert.match(fehler({ pause_minuten: -5 }), /Pause/);
  assert.match(fehler({ pause_minuten: 1.5 }), /Pause/);
  assert.match(fehler({ grund: '  ' }), /Grund/);
  assert.match(fehler({ date: '2026-12-10', beginn: '08:00', ende: '16:00' }), /Zukunft/);
});

test('Korrektur: heute ohne Ende bleibt offen (noch anwesend)', () => {
  const k = korrekturPruefen({ date: '2026-12-10', beginn: '08:00', ende: '', grund: 'Beginn vergessen' }, JETZT);
  assert.equal(k.ok, true);
  assert.equal(k.ok && k.check_out_at, null);
});

test('Pause beim Weiterarbeiten: Minuten seit dem Auschecken kommen dazu', () => {
  assert.equal(pauseNachFortsetzen({ check_out_at: '2026-12-10T11:00:00Z', pause_minuten: 10 }, '2026-12-10T11:45:30Z'), 55);
  assert.equal(pauseNachFortsetzen({ check_out_at: null, pause_minuten: 10 }, '2026-12-10T11:45:00Z'), 10);
  assert.equal(pauseNachFortsetzen({ check_out_at: '2026-12-10T11:00:00Z' }, '2026-12-10T10:00:00Z'), 0);
});

test('Korrekturnotiz: alter Stand und Grund, nie länger als 500 Zeichen', () => {
  const n = korrekturNotiz({ alteNotiz: null, vorher: { check_in_at: '2026-12-09T07:05:00Z', check_out_at: null, pause_minuten: 0 }, grund: 'Ende vergessen', jetzt: JETZT });
  assert.equal(n, '[Korrektur 10.12.2026, 15:00: vorher 08:05–offen; Grund: Ende vergessen]');
  assert.match(korrekturNotiz({ vorher: null, grund: 'x y z', jetzt: JETZT }), /nachgetragen; Grund: x y z/);
  assert.equal(korrekturNotiz({ alteNotiz: 'a'.repeat(490), vorher: null, grund: 'Grund', jetzt: JETZT }).length, 500);
});
