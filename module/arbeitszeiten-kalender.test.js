import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { wochenStundenZusammenfassung, tagesStatusBeschreibung } from './arbeitszeiten-kalender.js';

describe('module/arbeitszeiten-kalender.js — Stunden & Tagesstatus', () => {
  it('wochenStundenZusammenfassung zählt aktive Tage und Wochenstunden', () => {
    const res = wochenStundenZusammenfassung([
      { day_of_week: 1, is_active: true, start_time: '08:00:00', end_time: '16:00:00' },
      { day_of_week: 2, is_active: true, start_time: '08:00:00', end_time: '12:30:00' },
      { day_of_week: 6, is_active: false, start_time: '09:00:00', end_time: '13:00:00' },
    ]);
    assert.equal(res.aktiveTage, 2);
    assert.equal(res.stunden, 12.5);
    assert.equal(res.text, '2 Arbeitstage · 12,5 Std./Woche');
  });

  it('tagesStatusBeschreibung priorisiert Sondertag vor regulärer Arbeitszeit', () => {
    const wh = [{ day_of_week: 1, is_active: true, start_time: '08:00', end_time: '17:00' }];
    const reg = tagesStatusBeschreibung('2026-10-12', 1, wh, null);
    assert.equal(reg.status, 'Regulär geöffnet');
    assert.equal(reg.zeiten, '08:00 – 17:00 Uhr');

    const feiertag = tagesStatusBeschreibung('2026-10-12', 1, wh, { type: 'holiday', note: 'Urlaub' });
    assert.equal(feiertag.status, 'Feiertag');
    assert.equal(feiertag.zeiten, 'Ganztägig');
    assert.equal(feiertag.hinweis, 'Urlaub');

    const zu = tagesStatusBeschreibung('2026-10-18', 0, wh, null);
    assert.equal(zu.status, 'Geschlossen');
  });
});
