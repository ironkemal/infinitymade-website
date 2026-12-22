import test from 'node:test';
import assert from 'node:assert/strict';
import { laufende, naechsterVon, nochOffen, trifft } from './patientenliste.js';

const JETZT = new Date('2026-10-23T08:15:00Z');

test('Nächster Termin: nur bestätigt oder angefragt, ab vor einer Stunde, der früheste', () => {
  const termine = [
    { start_time: '2026-10-23T06:00:00Z', status: 'confirmed' },   // vorbei
    { start_time: '2026-10-24T06:00:00Z', status: 'completed' },
    { start_time: '2026-10-30T06:00:00Z', status: 'confirmed' },
    { start_time: '2026-10-27T06:00:00Z', status: 'pending' }];
  assert.equal(naechsterVon(termine, undefined, JETZT), '2026-10-27T06:00:00Z');
  assert.equal(naechsterVon(termine, '2026-10-25T06:00:00Z', JETZT), '2026-10-25T06:00:00Z');
  assert.equal(naechsterVon(undefined, undefined, JETZT), '');
});

test('Laufende Verordnungen: ohne Entwurf und ohne Abgerechnetes, offene Einheiten zuerst', () => {
  const l = laufende([
    { id: 'voll', quelle: 'physio', status: 'in_therapy', erbracht: 6, verordnet: 6 },
    { id: 'entwurf', quelle: 'physio', status: 'parsed', entwurf: true, erbracht: 0, verordnet: 6 },
    { id: 'alt', quelle: 'podologie', status: 'abgerechnet', erbracht: 1, verordnet: 3 },
    { id: 'offen', quelle: 'podologie', status: 'aktiv', erbracht: 1, verordnet: 3 }]);
  assert.deepEqual(l.map((v) => v.id), ['offen', 'voll']);
  assert.equal(nochOffen({ offen: 0, erbracht: 1, verordnet: 6 }), false, 'alles verplant: nicht noch einmal buchen');
});

test('Suche: Ort, Patientennummer und Abrechnungsstatus als Wort', () => {
  const nie = () => false, r = { id: '1', city: 'Musterstadt', patientennummer: 'P-1008' };
  assert.equal(trifft(r, 'muster', nie), true);
  assert.equal(trifft(r, '1008', nie), true);
  assert.equal(trifft(r, '100', nie), false, 'Nummer nur ganz, sonst träfe jede Ziffer');
  assert.equal(trifft(r, 'Teilabsetzung', nie, 'teilabsetzung'), true);
  assert.equal(trifft(r, 'bereit', nie, 'abrechenbar'), true);
  assert.equal(trifft(r, 'zzz', nie, 'aktiv'), false);
});
