import test from 'node:test';
import assert from 'node:assert/strict';
import { patientName, satzVon, tageText, uhrzeitText, wartezeit, zeitenFrage } from './warteliste-ansicht.js';
import { freieZeitenFuerEintrag } from './warteliste-einbuchen.js';

const HEUTE = '2026-10-23';

test('Wartezeit in Tagen, Wochen, Monaten; Berliner Kalendertag zählt', () => {
  assert.equal(wartezeit('2026-10-23T06:00:00Z', HEUTE), 'heute');
  assert.equal(wartezeit('2026-10-21T22:30:00Z', HEUTE), '1 Tag');   // 22.10., 00:30 Uhr Berlin
  assert.equal(wartezeit('2026-10-14T09:00:00Z', HEUTE), '9 Tage');
  assert.equal(wartezeit('2026-09-17T09:00:00Z', HEUTE), '5 Wochen');
  assert.equal(wartezeit('2026-08-01T09:00:00Z', HEUTE), '2 Monate');
  assert.equal(wartezeit(null, HEUTE), '');
});

test('Wunsch: vorbelegte 08–18 Uhr sind kein Wunsch, rechts steht die genaue Zeit', () => {
  const e = { preferred_days: ['Mo', 'Mi', 'Fr'], preferred_time_from: '08:00:00', preferred_time_to: '12:00:00' };
  assert.equal(tageText(e), 'Mo, Mi oder Fr');
  assert.deepEqual([uhrzeitText(e, true), uhrzeitText(e)], ['vormittags', '08:00 bis 12:00 Uhr']);
  assert.equal(uhrzeitText({ preferred_time_from: '08:00:00', preferred_time_to: '18:00:00' }), '');
  assert.equal(uhrzeitText({ preferred_time_from: '13:00:00', preferred_time_to: '17:00:00' }, true), 'nachmittags');
  assert.equal(uhrzeitText({ preferred_time_from: '13:00:00', preferred_time_to: '14:00:00' }, true), '13:00 bis 14:00 Uhr');
  assert.equal(uhrzeitText({ preferred_time_from: '15:00:00' }), 'ab 15:00 Uhr');
});

test('Satz: rot nur bei „Dringend" oder abgelaufenem Wunsch', () => {
  assert.deepEqual(satzVon({ priority: 3, services: { title: 'KG' }, preferred_days: ['Mo'] }, HEUTE), { text: 'Dringend, Mo, KG', rot: true });
  assert.deepEqual(satzVon({ priority: 2, preferred_days: [] }, HEUTE), { text: 'Jede Zeit passt', rot: false });
  assert.deepEqual(satzVon({ priority: 1, gueltig_bis: '2026-10-22' }, HEUTE), { text: 'Wunsch abgelaufen am 22.10.2026', rot: true });
  assert.equal(satzVon({ priority: 3, status: 'matched', gueltig_bis: '2026-10-01' }, HEUTE).rot, false);
  assert.equal(patientName({ leads: { title: 'Firma' } }), 'Firma');
});

test('Frage behauptet „passt zum Wunsch" nur, wenn es für jede Kachel stimmt', () => {
  const e = { preferred_days: ['Mo'] }, z = (passt) => ({ datum: '2026-10-26', zeit: '09:20', passt });
  assert.equal(zeitenFrage(e, [z(true)], 'Mia'), 'Freie Zeiten bei Mia, die zum Wunsch passen');
  assert.equal(zeitenFrage(e, [z(true), z(false)], ''), 'Nächste freie Zeiten');
  assert.equal(zeitenFrage({}, [z(true)], ''), 'Nächste freie Zeiten');
});

const JETZT = new Date('2026-10-23T10:15:00+02:00');
const team = [{ id: 'a', full_name: 'Anna' }, { id: 'b', full_name: 'Bea' }, { id: 'e', full_name: 'Empfang', ist_behandler: false }];
/** @param {string[]} zugeordnet */
const lauf = async (eintrag, zugeordnet = []) => {
  /** @type {any[]} */
  const anfragen = [];
  const supabase = { from: () => ({ select: () => ({ eq: async () => ({ data: zugeordnet.map((employee_id) => ({ employee_id })), error: null }) }) }) };
  const fetchImpl = /** @type {any} */ (async (url, o) => { anfragen.push({ url, auth: o.headers.Authorization, ...JSON.parse(o.body) }); return { ok: true, json: async () => ({ slots: ['09:20', '14:20'] }) }; });
  return { r: await freieZeitenFuerEintrag(eintrag, { supabase, API: '/api', token: 't', team, fetchImpl, jetzt: JETZT }), anfragen };
};

test('Freie Zeiten: nur Wunschtage, Praxis-Route mit Standort und Dauer, Wunschfenster zuerst', async () => {
  const { r, anfragen } = await lauf({ service_id: 's', services: { duration_minutes: 45, business_id: 'nord' }, preferred_days: ['Mo'], preferred_time_from: '13:00', preferred_time_to: '17:00' }, ['b']);
  assert.deepEqual(anfragen.map((a) => a.date), ['2026-10-26', '2026-11-02']);
  assert.deepEqual([anfragen[0].url, anfragen[0].auth, anfragen[0].userId, anfragen[0].businessId, anfragen[0].duration], ['/api/booking/get-slots-praxis', 'Bearer t', 'b', 'nord', 45]);
  assert.deepEqual([r.behandlerId, r.person], ['b', 'Bea']);
  assert.ok(r.zeiten.length && r.zeiten.every((z) => z.zeit === '14:20' && z.passt));
});

test('Freie Zeiten: Wunsch-Behandlerin geht vor; ist niemand zugeordnet und aktiv, wird nichts vorgeschlagen', async () => {
  assert.equal((await lauf({ behandler_id: 'a', service_id: 's' }, ['b'])).r.behandlerId, 'a');
  const { r, anfragen } = await lauf({ service_id: 's' }, ['weg']);
  assert.deepEqual([r.zeiten, anfragen.length], [[], 0]);
  assert.equal((await lauf({ behandler_id: 'weg' })).anfragen.length, 0);
});
