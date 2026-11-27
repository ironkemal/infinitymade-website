import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { zerlegeDatetimeLocal, baueDatetimeLocal } from './termin-modal-picker.js';

describe('module/termin-modal-picker.js — Datetime-Helfer', () => {
  it('zerlegeDatetimeLocal trennt Datum und Uhrzeit sauber', () => {
    assert.deepEqual(zerlegeDatetimeLocal('2026-10-30T09:30'), { date: '2026-10-30', time: '09:30' });
    assert.deepEqual(zerlegeDatetimeLocal('2026-10-30T14:15:00'), { date: '2026-10-30', time: '14:15' });
    assert.deepEqual(zerlegeDatetimeLocal(''), { date: null, time: null });
    assert.deepEqual(zerlegeDatetimeLocal('ungueltig'), { date: null, time: null });
  });

  it('baueDatetimeLocal kombiniert ISO-Datum und 24h-Zeit', () => {
    assert.equal(baueDatetimeLocal('2026-10-30', '09:30'), '2026-10-30T09:30');
    assert.equal(baueDatetimeLocal('2026-10-30', '14:00:00'), '2026-10-30T14:00');
    assert.equal(baueDatetimeLocal('kaputt', '09:30'), '');
    assert.equal(baueDatetimeLocal('2026-10-30', ''), '');
  });
});
