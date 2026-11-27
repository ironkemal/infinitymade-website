import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { passtInWunschZeitfenster, passtZuWunschTag } from './warteliste-einbuchen.js';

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
