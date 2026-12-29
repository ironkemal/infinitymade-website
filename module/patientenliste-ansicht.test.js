import test from 'node:test';
import assert from 'node:assert/strict';
import { karteiZahlen, laufende, LUECKEN, naechsterVon, nochOffen, nurReserviert, trifft } from './patientenliste.js';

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

test('Startansicht: Lücken zählen Festnetz oder Handy, leere Texte gelten als fehlend', () => {
  assert.equal(LUECKEN.telefon.trifft({ id: '1', phone: ' ', handy: '0170' }, ''), false);
  assert.equal(LUECKEN.telefon.trifft({ id: '1', phone: ' ', handy: null }, ''), true);
  assert.equal(LUECKEN.email.trifft({ id: '1', email: ' ' }, ''), true);
  assert.equal(LUECKEN.termin.trifft({ id: '1' }, '2026-10-27T06:00:00Z'), false);
  assert.equal(LUECKEN.termin.trifft({ id: '1' }, ''), true);
});

test('Kartei-Zahlen: Termine nur, wenn sicher bekannt; ohne Termin zählt nicht mit', () => {
  const rows = [
    { id: '1', created_at: '2026-10-20T08:00:00Z', insurance_type: 'gkv', t: '2026-10-25T08:00:00Z' },
    { id: '2', created_at: '2026-01-20T08:00:00Z', insurance_type: 'pkv', t: '2026-11-25T08:00:00Z' },
    { id: '3', created_at: null, insurance_type: null, t: '' }];
  assert.deepEqual(karteiZahlen(rows, (r) => r.t, JETZT), [['Termin in 7 Tagen', 1], ['Neu in 30 Tagen', 1], ['Versicherung', '1 gesetzlich, 1 privat']]);
  assert.equal(karteiZahlen(rows, null, JETZT).some(([k]) => k === 'Termin in 7 Tagen'), false);
});

test('Nur reserviert: gilt für den nächsten Termin, ein zugesagter zur selben Zeit geht vor', () => {
  const s = '2026-10-27T06:00:00Z', gleich = '2026-10-27T06:00:00+00:00';
  assert.equal(nurReserviert(s, [{ start_time: gleich, status: 'pending' }], undefined), true);
  assert.equal(nurReserviert(s, [{ start_time: s, status: 'pending' }, { start_time: s, status: 'confirmed' }], undefined), false);
  assert.equal(nurReserviert(s, [], gleich, true), true, 'aus der praxisweiten Abfrage');
  assert.equal(nurReserviert(s, [], gleich, false), false);
  assert.equal(nurReserviert(s, [{ start_time: '2026-11-01T06:00:00Z', status: 'pending' }], s, false), false, 'späterer Termin zählt nicht');
  assert.equal(nurReserviert('', [], undefined, true), false);
});
