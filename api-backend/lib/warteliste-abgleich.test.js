import { test } from 'node:test';
import assert from 'node:assert/strict';
import { benoetigteDauer, passendFuerLuecke, pruefeLuecke, pruefeZusatzfelder, slotAusTermin, warumNichtPassend } from './warteliste-abgleich.js';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

// Dienstag 08.12.2026, 09:30–10:00 Berlin (UTC+1)
const termin = { start_time: '2026-12-08T08:30:00Z', end_time: '2026-12-08T09:00:00Z', service_id: 's1', user_id: A, business_id: B };

test('slotAusTermin: Berliner Ortszeit, Wochentag, Dauer, Standort und Behandler:in', () => {
  assert.deepEqual(slotAusTermin(termin), {
    datum: '2026-12-08', wochentag: 'Di', zeit: '09:30', minuten: 570, dauer: 30, service_id: 's1', behandler_id: A, business_id: B,
  });
  // Sommerzeit: 31.03.2026 07:00Z = 09:00 Berlin
  assert.equal(slotAusTermin({ start_time: '2026-03-31T07:00:00Z' }).zeit, '09:00');
  assert.equal(slotAusTermin({ start_time: '2026-03-31T07:00:00Z' }).dauer, null);
});

test('warumNichtPassend: jedes Kriterium einzeln, NULL heißt egal', () => {
  const slot = slotAusTermin(termin);
  assert.equal(warumNichtPassend({}, slot), null);
  assert.equal(warumNichtPassend({ gueltig_bis: '2026-12-07' }, slot), 'abgelaufen');
  assert.equal(warumNichtPassend({ gueltig_bis: '2026-12-08' }, slot), null);   // einschließlich
  assert.equal(warumNichtPassend({ business_id: A }, slot), 'standort');
  assert.equal(warumNichtPassend({ business_id: B }, slot), null);
  assert.equal(warumNichtPassend({ behandler_id: B }, slot), 'behandler');
  assert.equal(warumNichtPassend({ service_id: 's2' }, slot), 'leistung');
  assert.equal(warumNichtPassend({ preferred_days: ['Mo', 'Mi'] }, slot), 'tag');
  assert.equal(warumNichtPassend({ preferred_days: ['Di'] }, slot), null);
  assert.equal(warumNichtPassend({ preferred_time_from: '10:00' }, slot), 'uhrzeit');
  assert.equal(warumNichtPassend({ preferred_time_to: '09:00:00' }, slot), 'uhrzeit');
  assert.equal(warumNichtPassend({ preferred_time_from: '08:00', preferred_time_to: '12:00' }, slot), null);
  assert.equal(warumNichtPassend({ dauer_min: 45 }, slot), 'dauer');
  assert.equal(warumNichtPassend({ dauer_min: 30 }, slot), null);
  // Termin ohne Standort/Behandler:in: Wunsch schließt ihn nicht aus
  assert.equal(warumNichtPassend({ business_id: A, behandler_id: A }, slotAusTermin({ start_time: termin.start_time })), null);
});

test('pruefeZusatzfelder: nur übergebene Felder, leere Werte = null, Grenzen', () => {
  assert.deepEqual(pruefeZusatzfelder({}), { ok: true, felder: {} });
  assert.deepEqual(pruefeZusatzfelder({ business_id: '', behandler_id: null, dauer_min: '', gueltig_bis: '' }),
    { ok: true, felder: { business_id: null, behandler_id: null, dauer_min: null, gueltig_bis: null } });
  assert.deepEqual(pruefeZusatzfelder({ business_id: A, dauer_min: '45', gueltig_bis: '2027-01-31' }),
    { ok: true, felder: { business_id: A, dauer_min: 45, gueltig_bis: '2027-01-31' } });
  assert.equal(pruefeZusatzfelder({ business_id: 'x' }).ok, false);
  assert.equal(pruefeZusatzfelder({ dauer_min: 4 }).ok, false);
  assert.equal(pruefeZusatzfelder({ dauer_min: 481 }).ok, false);
  assert.equal(pruefeZusatzfelder({ dauer_min: 12.5 }).ok, false);
  assert.equal(pruefeZusatzfelder({ gueltig_bis: '31.01.2027' }).ok, false);
});

test('benoetigteDauer: eigene Dauer vor Leistungsdauer vor 30 Minuten (wie Einbuchen)', () => {
  assert.equal(benoetigteDauer({ dauer_min: 45, services: { duration_minutes: 20 } }), 45);
  assert.equal(benoetigteDauer({ dauer_min: null, services: { duration_minutes: 20 } }), 20);
  assert.equal(benoetigteDauer({ services: null }), 30);
  assert.equal(benoetigteDauer({}), 30);
});

test('pruefeLuecke: Behandler:in Pflicht, Standort optional, Startzeit gültig', () => {
  assert.deepEqual(pruefeLuecke({ start_time: '2026-12-08T08:30:00Z', user_id: A, business_id: B }),
    { ok: true, luecke: { start: Date.parse('2026-12-08T08:30:00Z'), empId: A, businessId: B } });
  assert.equal(pruefeLuecke({ start_time: '2026-12-08T08:30:00Z', user_id: A, business_id: '' }).ok, true);
  assert.equal(/** @type {any} */ (pruefeLuecke({ start_time: '2026-12-08T08:30:00Z', user_id: A })).luecke.businessId, null);
  for (const kaputt of [null, 'x', {}, { start_time: '2026-12-08T08:30:00Z' }, { start_time: '2026-12-08T08:30:00Z', user_id: 'kein-uuid' },
    { start_time: 'morgen', user_id: A }, { start_time: 5, user_id: A }, { start_time: '2026-12-08T08:30:00Z', user_id: A, business_id: 'x' }]) {
    assert.equal(pruefeLuecke(kaputt).ok, false, JSON.stringify(kaputt));
  }
});

test('passendFuerLuecke: Wunschkriterien zuerst, dann Verfügbarkeit für die benötigte Dauer', () => {
  const slot = slotAusTermin({ start_time: termin.start_time, user_id: A, business_id: B });   // Di 09:30, Lücke
  /** @type {any[]} */
  const geprueft = [];
  // Synthetische Verfügbarkeit: ab 09:30 sind 40 Minuten frei.
  const pruefe = (/** @type {any} */ e, /** @type {number} */ dauer) => { geprueft.push([e.id, dauer]); return dauer > 40 ? [{ grund: 'belegt' }] : []; };
  const eintraege = [
    { id: 'kurz', dauer_min: 30 },
    { id: 'leistung', services: { duration_minutes: 40 } },
    { id: 'zu-lang', services: { duration_minutes: 60 } },
    { id: 'anderer-standort', business_id: A },
    { id: 'falscher-tag', preferred_days: ['Mo'] },
    { id: 'ohne-angabe' },
  ];
  assert.deepEqual(passendFuerLuecke(eintraege, slot, pruefe).map(e => [e.id, e.benoetigt_min]),
    [['kurz', 30], ['leistung', 40], ['ohne-angabe', 30]]);
  // Wer an den Wunschkriterien scheitert, wird gar nicht erst auf Verfügbarkeit geprüft.
  assert.deepEqual(geprueft.map(([id]) => id), ['kurz', 'leistung', 'zu-lang', 'ohne-angabe']);
  // Eine Dauer im Slot (z. B. aus einem Termin) zählt im Lücken-Modus nicht: die Prüfung entscheidet.
  assert.equal(passendFuerLuecke([{ id: 'x', dauer_min: 60 }], { ...slot, dauer: 10 }, () => []).length, 1);
});
