import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { leerGrundText, passtInWunschZeitfenster, passtZuWunschTag } from './warteliste-einbuchen.js';
import { readFileSync } from 'node:fs';

describe('module/warteliste-einbuchen.js — Wunschfenster-Abgleich', () => {
  it('passtInWunschZeitfenster prüft Grenzen inklusiv und offene Fenster', () => {
    assert.equal(passtInWunschZeitfenster('09:30', '08:00:00', '12:00:00'), true);
    assert.equal(passtInWunschZeitfenster('08:00', '08:00', '12:00'), true);
    assert.equal(passtInWunschZeitfenster('12:00', '08:00', '12:00'), true);
    assert.equal(passtInWunschZeitfenster('14:00', '08:00', '12:00'), false);
    assert.equal(passtInWunschZeitfenster('14:00', null, null), true);
    assert.equal(passtInWunschZeitfenster('', '08:00', '12:00'), false);
  });

  it('passtZuWunschTag erkennt Wochentage und leere Liste als flexibel', () => {
    assert.equal(passtZuWunschTag(1, ['Mo', 'Mi']), true);
    assert.equal(passtZuWunschTag(2, ['Mo', 'Mi']), false);
    assert.equal(passtZuWunschTag(5, []), true);
    assert.equal(passtZuWunschTag(5, null), true);
  });
});

describe('module/warteliste-einbuchen.js — Standort und leere Liste (09.12.2026)', () => {
  it('leerGrundText nennt den Grund statt nur „keine Lücken“', () => {
    assert.match(leerGrundText('standort_plan'), /anderen Standort/);
    assert.match(leerGrundText('working_hours_inactive'), /arbeitet/);
    assert.match(leerGrundText('custom_day_closed'), /geschlossen/);
    assert.equal(leerGrundText('unbekannt'), 'Keine freien Lücken an diesem Tag.');
  });
  it('Standort kommt aus Eintrag/Leistung, Buchung nutzt den Standort der Zeitliste', () => {
    const src = readFileSync(new URL('./warteliste-einbuchen.js', import.meta.url), 'utf8');
    assert.match(src, /businessId: standortWunsch,/);
    assert.match(src, /business_id: slotStandort \|\| standortWunsch/);
    assert.match(src, /owner_id: ownerId,/);
    assert.doesNotMatch(src, /businessId: getBusinessId\?\.\(\) \|\| null/);
  });
});

describe('module/warteliste-einbuchen.js — Leistungsstandort ohne Kopfzeilen-Treffer (09.12.2026)', () => {
  /** @param {any} antwort */
  const fakeSb = (antwort) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => antwort }) }) }) });
  it('liest den Standort der Leistung aus der DB', async () => {
    const { leseLeistungsStandort } = await import('./warteliste-einbuchen.js');
    assert.equal(await leseLeistungsStandort(fakeSb({ data: { business_id: 'nord' } }), 's1'), 'nord');
    assert.equal(await leseLeistungsStandort(fakeSb({ data: { business_id: null } }), 's1'), null);
    assert.equal(await leseLeistungsStandort({ from() { throw new Error('x'); } }, 's1'), null);
  });
  it('Dialog fällt nur ohne bekannten Standort auf die DB-Abfrage zurück', () => {
    const src = readFileSync(new URL('./warteliste-einbuchen.js', import.meta.url), 'utf8');
    assert.match(src, /if \(!standortWunsch && eintrag\.service_id\) standortWunsch = await leseLeistungsStandort\(supabase, eintrag\.service_id\);/);
    const dash = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
    assert.match(dash, /services:service_id\(id, title, business_id, duration_minutes\)'\)\n\s+\.eq\('owner_id', getOwnerId\(\)\)\.eq\('status', status\)/);
  });
});

describe('module/warteliste-einbuchen.js — Dauer bei Leistung anderer Standorte (09.12.2026)', () => {
  it('nimmt die Dauer aus dem Join vor getServices()', () => {
    const src = readFileSync(new URL('./warteliste-einbuchen.js', import.meta.url), 'utf8');
    assert.match(src, /Number\(eintrag\.dauer_min\) \|\| Number\(eintrag\.services\?\.duration_minutes\) \|\| Number\(service\?\.duration_minutes\) \|\| 30/);
  });
});

describe('module/warteliste-einbuchen.js — Kalender nach Standortplan', () => {
  it('tageNachStandortPlan blendet Tage an fremdem Standort aus, ohne Planeintrag bleibt der Tag', async () => {
    const { tageNachStandortPlan } = await import('./warteliste-einbuchen.js');
    const plan = [
      { employee_id: 'e1', business_id: 'nord', weekday: 3 }, // Mi Nord
      { employee_id: 'e1', business_id: 'mitte', weekday: 4 }, // Do Mitte
    ];
    const tage = ['2026-12-08', '2026-12-09', '2026-12-10']; // Di, Mi, Do
    assert.deepEqual(tageNachStandortPlan(tage, plan, 'e1', 'nord'), ['2026-12-08', '2026-12-09']);
    assert.deepEqual(tageNachStandortPlan(tage, plan, 'e1', null), tage);
    assert.deepEqual(tageNachStandortPlan(tage, [], 'e1', 'nord'), tage);
    assert.deepEqual(tageNachStandortPlan(tage, plan, 'e2', 'nord'), tage);
  });
});

describe('module/warteliste-einbuchen.js — Praxis-Route (guvenlik S-59)', () => {
  it('Zeitsuche nutzt die angemeldete Route mit Token, nicht das öffentliche get-slots', () => {
    const src = readFileSync(new URL('./warteliste-einbuchen.js', import.meta.url), 'utf8');
    assert.match(src, /\/booking\/get-slots-praxis`/);
    assert.match(src, /Authorization: `Bearer \$\{token\}`/);
    assert.doesNotMatch(src, /\/booking\/get-slots`/);
  });
});
