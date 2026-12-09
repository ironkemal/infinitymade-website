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
