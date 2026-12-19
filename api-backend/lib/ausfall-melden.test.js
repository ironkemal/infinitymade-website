import test from 'node:test';
import assert from 'node:assert/strict';
import {
  berechneAusfallTage,
  berlinDatumUndMinuten,
  filtereAnruflisteAbJetzt,
  uebersetzeDbFehler,
  FEHLER_UNKLAR,
} from './ausfall-melden.js';

const ZIEL = '10000000-0000-4000-8000-000000000003';
const INHABER = '10000000-0000-4000-8000-000000000001';
const BIZ1 = 'a1000000-0000-4000-8000-000000000001';
const BIZ2 = 'a1000000-0000-4000-8000-000000000002';

/** Mo–Fr 08:00–16:00 für ZIEL */
function moFrArbeitszeiten(userId = ZIEL, start = '08:00:00', end = '16:00:00') {
  return [1, 2, 3, 4, 5].map((day_of_week) => ({
    user_id: userId,
    day_of_week,
    start_time: start,
    end_time: end,
    is_active: true,
  }));
}

test('berechneAusfallTage: während Arbeitsfenster heute -> heute und nächster Arbeitstag', () => {
  // Dienstag 2026-12-01 07:30 Berlin (06:30 UTC im Winter)
  const res = berechneAusfallTage({
    jetzt: '2026-12-01T06:30:00Z',
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [BIZ1],
  });
  assert.equal(res.ok, true);
  assert.equal(res.heute, '2026-12-01');
  assert.equal(res.naechsterTag, '2026-12-02');
  assert.deepEqual(res.tage?.map((t) => t.datum), ['2026-12-01', '2026-12-02']);
});

test('berechneAusfallTage: nach Feierabend heute -> nur nächster Arbeitstag', () => {
  // Dienstag 2026-12-01 16:05 Berlin (15:05 UTC), Dienst endet 16:00
  const res = berechneAusfallTage({
    jetzt: '2026-12-01T15:05:00Z',
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [BIZ1],
  });
  assert.equal(res.ok, true);
  assert.equal(res.heute, '2026-12-01');
  assert.equal(res.naechsterTag, '2026-12-02');
  assert.deepEqual(res.tage?.map((t) => t.datum), ['2026-12-02']);
});

test('berechneAusfallTage: Schließtage (closed_days) und Sondertage (closed/holiday/special) werden beachtet', () => {
  // Mittwoch 2026-12-02 (dow=3) ist closed_days, Donnerstag 2026-12-03 ist Feiertag (holiday),
  // Freitag 2026-12-04 ist special 09:00–13:00 → nächster Arbeitstag muss 2026-12-04 sein.
  const res = berechneAusfallTage({
    jetzt: '2026-12-01T15:30:00Z', // 16:30 Berlin (nach Feierabend)
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [BIZ1],
    closedDaysByBusiness: new Map([[BIZ1, [0, 3, 6]]]),
    customDays: [
      { date: '2026-12-03', type: 'holiday', business_id: null },
      { date: '2026-12-04', type: 'special', start_time: '09:00', end_time: '13:00', business_id: BIZ1 },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.naechsterTag, '2026-12-04');
  assert.deepEqual(res.tage?.map((t) => t.datum), ['2026-12-04']);
});

test('berechneAusfallTage: Sommerzeit-Umstellung (DST) und Mitternachtsübergang in Europe/Berlin', () => {
  // 2026-03-28 23:30 UTC = 2026-03-29 00:30 CET (Sonntag, vor Zeitumstellung um 02:00 → 03:00 CEST)
  const mitternacht = berlinDatumUndMinuten('2026-03-28T23:30:00Z');
  assert.deepEqual(mitternacht, { datum: '2026-03-29', minuten: 30 });

  // 2026-03-29 14:30 UTC = 16:30 CEST (Sommerzeit aktiv, +2h) → Sonntag frei, nächster Tag Montag 2026-03-30
  const dstRes = berechneAusfallTage({
    jetzt: '2026-03-29T14:30:00Z',
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [BIZ1],
  });
  assert.equal(dstRes.ok, true);
  assert.equal(dstRes.heute, '2026-03-29');
  assert.equal(dstRes.naechsterTag, '2026-03-30');
  assert.deepEqual(dstRes.tage?.map((t) => t.datum), ['2026-03-30']);

  // Winterzeit-Rückstellung 2026-10-25 (Sonntag) 23:15 UTC = Montag 2026-10-26 00:15 CET
  const winterRes = berechneAusfallTage({
    jetzt: '2026-10-25T23:15:00Z',
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [BIZ1],
  });
  assert.equal(winterRes.ok, true);
  assert.equal(winterRes.heute, '2026-10-26');
  assert.deepEqual(winterRes.tage?.map((t) => t.datum), ['2026-10-26', '2026-10-27']);
});

test('berechneAusfallTage: zwei Standorte — Standortplan und Standort-Schließtag wirken zusammen', () => {
  // Dienstag 2026-12-01 (dow=2): Person ist laut Plan nur an BIZ2 von 08:00–12:00 eingeteilt,
  // BIZ1 hat Dienstag offen, aber BIZ2 ist am Dienstag (dow=2) geschlossen → heute NICHT offen!
  // Mittwoch 2026-12-02 (dow=3): Person an BIZ1 von 08:00–16:00 → Mittwoch ist nächster Arbeitstag.
  const res = berechneAusfallTage({
    jetzt: '2026-12-01T08:00:00Z', // 09:00 Berlin
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [BIZ1, BIZ2],
    closedDaysByBusiness: new Map([[BIZ1, [0, 6]], [BIZ2, [0, 2, 6]]]),
    standortPlan: [
      { employee_id: ZIEL, business_id: BIZ2, weekday: 2, von: '08:00', bis: '12:00' },
      { employee_id: ZIEL, business_id: BIZ1, weekday: 3, von: '08:00', bis: '16:00' },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.heute, '2026-12-01');
  assert.equal(res.naechsterTag, '2026-12-02');
  assert.deepEqual(res.tage?.map((t) => t.datum), ['2026-12-02']);
});

test('berechneAusfallTage: Fail-Closed — Arbeitszeiten des Inhabers zählen NICHT, ohne Standorte Abbruch', () => {
  const nurInhaberWh = berechneAusfallTage({
    jetzt: '2026-12-01T08:00:00Z',
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(INHABER),
    standortIds: [BIZ1],
  });
  assert.equal(nurInhaberWh.ok, false);
  assert.equal(nurInhaberWh.meldung, FEHLER_UNKLAR);

  const ohneStandort = berechneAusfallTage({
    jetzt: '2026-12-01T08:00:00Z',
    zielId: ZIEL,
    workingHours: moFrArbeitszeiten(),
    standortIds: [],
  });
  assert.equal(ohneStandort.ok, false);
  assert.equal(ohneStandort.meldung, FEHLER_UNKLAR);
});

test('filtereAnruflisteAbJetzt: nur Termine ab jetzt, laufende markiert, abgesagte ignoriert', () => {
  const jetzt = '2026-12-01T09:15:00Z'; // 10:15 Berlin
  const liste = filtereAnruflisteAbJetzt([
    { id: 'alt', start_time: '2026-12-01T08:00:00Z', end_time: '2026-12-01T08:30:00Z', status: 'confirmed', customer_name: 'Vergangen' },
    { id: 'laeuft', start_time: '2026-12-01T09:00:00Z', end_time: '2026-12-01T09:30:00Z', status: 'confirmed', customer_name: 'Laufend', customer_phone: '0170111' },
    { id: 'storno', start_time: '2026-12-01T10:00:00Z', end_time: '2026-12-01T10:30:00Z', status: 'cancelled', customer_name: 'Storno' },
    { id: 'spaeter', start_time: '2026-12-01T11:00:00Z', end_time: '2026-12-01T11:30:00Z', status: 'confirmed', leads: { first_name: 'Erika', last_name: 'Muster', handy: '0170222' }, services: { title: 'KG' } },
  ], jetzt);
  assert.deepEqual(liste.map((x) => [x.id, x.laufend, x.patientName, x.telefon]), [
    ['laeuft', true, 'Laufend', '0170111'],
    ['spaeter', false, 'Erika Muster', '0170222'],
  ]);
});

test('uebersetzeDbFehler: ordnet RPC-Sperre, Wiederholung, Limit und Rechte sauber zu', () => {
  assert.equal(uebersetzeDbFehler({ code: '42501', message: 'permission denied for function ausfall_melden_speichern' }).status, 503);
  assert.equal(uebersetzeDbFehler({ code: '42883', message: 'function does not exist' }).status, 503);
  assert.equal(uebersetzeDbFehler({ code: '23505', message: 'AUSFALL_WIEDERHOLUNG_GESPERRT' }).status, 409);
  assert.equal(uebersetzeDbFehler({ code: 'P0001', message: 'AUSFALL_LIMIT_MELDER' }).status, 429);
  assert.equal(uebersetzeDbFehler({ code: '42501', message: 'AUSFALL_RECHT_FEHLT' }).status, 403);
  assert.equal(uebersetzeDbFehler({ code: 'P0001', message: 'AUSFALL_SELBSTMELDUNG' }).status, 400);
});

test('uebersetzeDbFehler: fehlende Funktion (PGRST202) = nicht freigeschaltet; Rechtefehler IN der Funktion bleibt 403', () => {
  const r = uebersetzeDbFehler({ code: 'PGRST202', message: 'Could not find the function public.ausfall_melden_speichern' });
  assert.equal(r.status, 503);
  assert.equal(r.code, 'AUSFALL_NICHT_FREIGESCHALTET');
  assert.notEqual(uebersetzeDbFehler({ code: '42501', message: 'AUSFALL_RECHT_FEHLT' }).status, 503);
});

test('uebersetzeDbFehler: Person schon abwesend (Härtung) = 409 mit klarer Meldung, kein Serverfehler', () => {
  const r = uebersetzeDbFehler({ code: 'P0001', message: 'AUSFALL_SCHON_ABWESEND' });
  assert.equal(r.status, 409);
  assert.equal(r.code, 'AUSFALL_SCHON_ABWESEND');
  assert.match(r.error, /bereits eine Abwesenheit/);
});
