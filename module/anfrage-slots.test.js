import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatTerminLabel, kandidatenTage, waehleZeiten, passtZurTageszeit, ladeSlotsFuerAnfrage, heuteBerlin,
} from './anfrage-slots.js';

// 2026-12-06 ist ein Sonntag.
const JETZT = new Date('2026-12-06T10:00:00Z');

/** Antwortet je Datum mit einer festen Zeitenliste. */
const fetchMit = (proTag, calls = []) => async (url, opts) => {
  const body = JSON.parse(opts.body);
  calls.push({ url, body });
  const zeiten = proTag[body.date];
  if (zeiten === 'fehler') return { ok: false, status: 500, json: async () => ({}) };
  return { ok: true, status: 200, json: async () => ({ slots: zeiten || [] }) };
};

test('formatTerminLabel liefert Wochentag, Datum und Zeit im erlaubten Schema-Format', () => {
  assert.equal(formatTerminLabel('2026-12-08', '09:30'), 'Dienstag, 08.12., 09:30 Uhr');
  assert.equal(formatTerminLabel('2026-12-10', '10:00:00'), 'Donnerstag, 10.12., 10:00 Uhr');
  assert.match(formatTerminLabel('2026-12-09', '14:15'), /^[A-Za-zÄÖÜäöüß]{2,12}, \d{2}\.\d{2}\., \d{2}:\d{2} Uhr$/);
});

test('heuteBerlin nutzt die Berliner Zeitzone (Mitternachtsgrenze)', () => {
  assert.equal(heuteBerlin(new Date('2026-12-05T23:30:00Z')), '2026-12-06');
  assert.equal(heuteBerlin(new Date('2026-12-06T22:30:00Z')), '2026-12-06');
  assert.equal(heuteBerlin(new Date('2026-12-06T23:30:00Z')), '2026-12-07');
});

test('kandidatenTage: nur Wunschwochentage, frühestens morgen, höchstens 6', () => {
  const tage = kandidatenTage({ notizen: 'Zeit: Di, Do · Vormittag' }, '2026-12-06');
  assert.deepEqual(tage.slice(0, 3), ['2026-12-08', '2026-12-10', '2026-12-15']);
  assert.ok(tage.length <= 6);
  assert.ok(tage.every(d => ['2', '4'].includes(String(new Date(`${d}T12:00:00Z`).getUTCDay()))));
});

test('kandidatenTage: ohne Wunschtage ab morgen; Wunschdatum in der Zukunft hat Vorrang', () => {
  assert.deepEqual(kandidatenTage({ notizen: 'Zeit: Flexibel' }, '2026-12-06').slice(0, 2), ['2026-12-07', '2026-12-08']);
  assert.equal(kandidatenTage({ preferred_date: '2026-12-20', notizen: '' }, '2026-12-06')[0], '2026-12-20');
  assert.equal(kandidatenTage({ preferred_date: '2026-11-01', notizen: '' }, '2026-12-06')[0], '2026-12-07');
});

test('waehleZeiten: bis zu 3 gleichmäßig verteilte Zeiten, ohne Duplikate', () => {
  assert.deepEqual(waehleZeiten(['09:00', '09:30']), ['09:00', '09:30']);
  assert.deepEqual(waehleZeiten(['08:00', '09:00', '10:00', '11:00', '12:00']), ['08:00', '10:00', '12:00']);
});

test('passtZurTageszeit nutzt die Fenster aus serien-vorschlag', () => {
  assert.equal(passtZurTageszeit('09:30', { fenster: [[8, 12]] }), true);
  assert.equal(passtZurTageszeit('13:00', { fenster: [[8, 12]] }), false);
  assert.equal(passtZurTageszeit('13:00', null), true);
});

test('ladeSlotsFuerAnfrage: geprüfte Labels, höchstens 3 Tage, Parameter wie die Maske', async () => {
  const calls = [];
  const slots = await ladeSlotsFuerAnfrage({
    req: { employee_id: 'emp-1', service_id: 'svc-1', services: { duration_minutes: 20 }, notizen: 'Zeit: Di, Do, Fr · Vormittag' },
    API: '/api',
    jetzt: JETZT,
    fetchImpl: fetchMit({
      '2026-12-08': ['08:00', '09:00', '10:00', '11:00', '15:00'],
      '2026-12-10': ['09:30'],
      '2026-12-11': ['10:00', '10:20'],
      '2026-12-15': ['08:30'],
    }, calls),
  });
  assert.deepEqual(slots.map(s => s.label), [
    'Dienstag, 08.12., 08:00 Uhr', 'Dienstag, 08.12., 10:00 Uhr', 'Dienstag, 08.12., 11:00 Uhr',
    'Donnerstag, 10.12., 09:30 Uhr',
    'Freitag, 11.12., 10:00 Uhr', 'Freitag, 11.12., 10:20 Uhr',
  ]);
  assert.equal(calls[0].url, '/api/booking/get-slots');
  assert.deepEqual(calls[0].body, { userId: 'emp-1', date: '2026-12-08', duration: 20, serviceId: 'svc-1' });
});

test('ladeSlotsFuerAnfrage: fehlender Therapeut, Serverfehler und leere Tage ergeben []', async () => {
  const basis = { API: '/api', jetzt: JETZT };
  assert.deepEqual(await ladeSlotsFuerAnfrage({ ...basis, req: { notizen: '' }, fetchImpl: fetchMit({}) }), []);
  assert.deepEqual(await ladeSlotsFuerAnfrage({ ...basis, req: { employee_id: 'e', notizen: 'Zeit: Di' }, fetchImpl: fetchMit({ '2026-12-08': 'fehler' }) }), []);
  assert.deepEqual(await ladeSlotsFuerAnfrage({ ...basis, req: { employee_id: 'e', notizen: 'Zeit: Di' }, fetchImpl: fetchMit({}) }), []);
});

test('ladeSlotsFuerAnfrage: Netzwerkfehler oder Timeout blockieren nie', async () => {
  const wirft = async () => { throw new Error('offline'); };
  assert.deepEqual(await ladeSlotsFuerAnfrage({ API: '/api', jetzt: JETZT, req: { employee_id: 'e', notizen: 'Zeit: Di' }, fetchImpl: wirft }), []);
  const haengt = (_url, opts) => new Promise((_res, rej) => opts.signal.addEventListener('abort', () => rej(new Error('abort'))));
  const t0 = Date.now();
  assert.deepEqual(await ladeSlotsFuerAnfrage({ API: '/api', jetzt: JETZT, timeoutMs: 40, req: { employee_id: 'e', notizen: 'Zeit: Di' }, fetchImpl: haengt }), []);
  assert.ok(Date.now() - t0 < 1500);
});

test('ladeSlotsFuerAnfrage: Tageszeit-Wunsch filtert, fällt bei keinem Treffer auf alle Zeiten zurück', async () => {
  const req = { employee_id: 'e', notizen: 'Zeit: Di · Vormittag' };
  const nurNachmittag = await ladeSlotsFuerAnfrage({ API: '/api', jetzt: JETZT, req, fetchImpl: fetchMit({ '2026-12-08': ['14:00', '15:00'] }) });
  assert.deepEqual(nurNachmittag.map(s => s.label), ['Dienstag, 08.12., 14:00 Uhr', 'Dienstag, 08.12., 15:00 Uhr']);
  const gemischt = await ladeSlotsFuerAnfrage({ API: '/api', jetzt: JETZT, req, fetchImpl: fetchMit({ '2026-12-08': ['09:00', '14:00'] }) });
  assert.deepEqual(gemischt.map(s => s.label), ['Dienstag, 08.12., 09:00 Uhr']);
});
