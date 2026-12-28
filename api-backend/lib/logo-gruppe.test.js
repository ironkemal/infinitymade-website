// SG.1 (online), SG.6 (Benachrichtigung) und der Kassenhalt für Logopädie-Gruppentermine.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { istGruppenLeistung, istLogoPraxis } from './logo-gruppe.js';
import { validateService } from '../booking/public-guards.js';
import { zuErinnern } from './terminerinnerung.js';
import { betroffene } from './sondertag-mitteilung.js';
import { LOGO_POSITIONS } from '../billing/codes/logo_positions.js';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { mapPrescriptionToDtaShape } = await import('../billing/api/abrechnung.routes.js');
const { SOLL_SITZUNGSFELDER } = await import('../billing/zuzahlung/verordnung-soll.js');
const { haltBeiLogoBetrag } = await import('../billing/dta/logo-pruefung.js');

const db = (tabellen, fehler) => ({ from: (t) => ({ select: () => ({ eq: (_k, id) => ({ maybeSingle: async () => (fehler === t ? { error: { message: 'x' } }
  : { data: (tabellen[t] || []).find((z) => z.id === id) || null }) }) }) }) });
const praxis = (sector, leistung = {}) => db({ services: [{ id: 's', owner_id: 'o', ...leistung }], profiles: [{ id: 'o', sector }] });

test('Gruppenleistung: Schalter oder Logopädie-Gruppenposition', () => {
  assert.ok(istGruppenLeistung({ is_group: true }));
  assert.ok(!istGruppenLeistung({ is_group: false }) && !istGruppenLeistung(null));
  for (const p of Object.values(LOGO_POSITIONS)) {
    for (const code of [p.x, p.hpnr]) assert.equal(istGruppenLeistung({ gkv_position_nr: code }), !!p.gruppe, code);
  }
});

test('SG.1: Online-Buchung und Anfrage einer Gruppe lehnt der Server nur in der Logopädie ab', async () => {
  for (const sector of ['logopaedie', 'physiotherapy', 'ergotherapie', 'podologie']) {
    const r = await validateService(praxis(sector, { is_group: true }), 's');
    assert.equal(r.ok, sector !== 'logopaedie', sector);
    if (!r.ok) assert.match(r.error, /Gruppentermine.*nicht online/);
    assert.equal((await validateService(praxis(sector), 's')).ok, true, `Einzeltermin ${sector}`);
  }
  const kaputt = db({ services: [{ id: 's', owner_id: 'o', is_group: true }] }, 'profiles');
  assert.deepEqual(await validateService(kaputt, 's'), { ok: false, status: 500, error: 'Interner Serverfehler' });
});

test('SG.1: die öffentliche Zeitenliste ist für Logopädie-Gruppen leer, die der Praxis nicht', async () => {
  const quelle = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
  const code = quelle.slice(quelle.indexOf('const slotsHandler = '), quelle.indexOf("app.post('/api/booking/get-slots',"));
  const frage = async (sector, istPraxis, is_group = true) => {
    const basis = praxis(sector, { is_group });
    const supabase = { from: (t) => (t === 'profiles' ? { select: (f) => (f === 'owner_id' ? { eq: () => ({ maybeSingle: async () => ({ data: { owner_id: 'o' } }) }) } : basis.from(t).select()) } : basis.from(t)) };
    const handler = vm.runInNewContext(`${code};slotsHandler`, { supabase, istGruppenLeistung, istLogoPraxis, UUID_RE_SLOTS: /./, SLOT_STEP_MINUTES: 15,
      slotParameter: () => ({ ok: true, duration: 30, buffer: 0, step: 15 }), getAvailableSlots: async () => ({ slots: ['09:00'], businessId: 'b' }), console });
    let body;
    await handler({ praxis: istPraxis })({ body: { userId: 'u', date: '2099-06-01', duration: 30, serviceId: 's' }, auth: { tenantId: 'o' } },
      { json: (x) => { body = x; }, status() { return this; }, setHeader() {} });
    return [...body.slots];
  };
  assert.deepEqual(await frage('logopaedie', false), []);
  assert.deepEqual(await frage('logopaedie', true), ['09:00']);
  assert.deepEqual(await frage('logopaedie', false, false), ['09:00']);
  assert.deepEqual(await frage('physiotherapy', false), ['09:00']);
});

const jetzt = new Date('2026-12-10T06:00:00Z');
const t = (id, mehr = {}) => ({ id, start_time: '2026-12-11T09:00:00Z', status: 'confirmed', created_at: '2026-12-01T00:00:00Z', ...mehr });
const GRUPPE = [
  t('kopf', { is_group: true }), t('a', { group_parent_id: 'kopf', lead_id: 'A' }), t('b', { group_parent_id: 'kopf', lead_id: 'B' }),
  t('a-doppelt', { group_parent_id: 'kopf', lead_id: 'A' }), t('c-ab', { group_parent_id: 'kopf', lead_id: 'C', status: 'cancelled' }),
  t('kopf-ab', { is_group: true, status: 'cancelled' }), t('d', { group_parent_id: 'kopf-ab', lead_id: 'D' }),
  t('einzel', { lead_id: 'E' }), t('einzel2', { lead_id: 'E' }),
];
test('SG.6: Erinnerung und Sondertag erreichen jedes Kind einmal, nie den Kopf, nie Abgesagtes', () => {
  const erwartet = ['a', 'b', 'einzel', 'einzel2'];
  assert.deepEqual(zuErinnern(GRUPPE, { jetzt }).map((x) => x.termin.id).sort(), erwartet);
  const tage = [{ id: 'x', date: '2026-12-11', type: 'closed' }];
  assert.deepEqual(betroffene(GRUPPE, tage, jetzt).map((x) => x.termin.id).sort(), erwartet);
});

test('SG.6: ohne is_group (Erinnerungsjob) bekommt der Kopf ebenfalls nichts', () => {
  const ohne = GRUPPE.map(({ is_group: _weg, ...b }) => b);
  assert.deepEqual(zuErinnern(ohne, { jetzt }).map((x) => x.termin.id).sort(), ['a', 'b', 'einzel', 'einzel2']);
  // Beide Wege brauchen den Gruppenbezug, die Mitteilung zusätzlich den Schalter.
  const quelle = (/** @type {string} */ d) => readFileSync(new URL(d, import.meta.url), 'utf8');
  assert.match(quelle('./terminerinnerung-job.js'), /\.select\('[^']*group_parent_id,/);
  assert.match(quelle('../routes/sondertag-mitteilung.js'), /\.select\('[^']*group_parent_id,is_group,/);
});

const LEAD = { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000', patientennummer: 7 };
const rx = (bereich, bookings) => ({ id: 'aaaaaaaa-0000-0000-0000-000000000001', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', ausstellungsdatum: '2026-08-03', icd10: 'R47.8',
  diagnosegruppe: 'SP1', frequenz: '2x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 10, zuzahlung_befreit: false, befreiungen: [], entlassmanagement: false,
  therapie_bereich: bereich, heilmittel_position: 'X3103', heilmittel: 'Sprachtherapie', leads: LEAD,
  prescription_sessions: [{ id: 's0', status: 'done', done_at: '2026-08-10T08:00:00Z', session_number: 1, heilmittel_index: 0, bookings }] });

test('Logopädie: ein erbrachter Gruppentermin hält Datei und Betrag an', () => {
  for (const b of [{ group_parent_id: 'kopf' }, { is_group: true }]) {
    for (const bereich of ['logo', 'stimme']) {
      assert.throws(() => mapPrescriptionToDtaShape(rx(bereich, b), LEAD, null, null, 'logopaedie'), (e) => e.status === 422 && /Gruppentermin/.test(e.message));
    }
    assert.throws(() => haltBeiLogoBetrag(rx('logo', b)), /Gruppentermin/);
  }
  for (const b of [undefined, null, { is_group: false, group_parent_id: null }]) {
    assert.doesNotThrow(() => mapPrescriptionToDtaShape(rx('logo', b), LEAD, null, null, 'logopaedie'));
    assert.doesNotThrow(() => haltBeiLogoBetrag(rx('logo', b)));
  }
});

test('Physio, Ergo: ein Gruppentermin ändert die Datei nicht', () => {
  for (const [bereich, sektor, position, dg, icd10] of [['physio', 'physiotherapy', 'X0501', 'WS', 'M545'], ['ergo', 'ergotherapie', 'X4102', 'EN1', 'I63.9']]) {
    const datei = (b) => mapPrescriptionToDtaShape({ ...rx(bereich, b), heilmittel_position: position, diagnosegruppe: dg, icd10 }, LEAD, null, null, sektor);
    assert.deepEqual(datei({ group_parent_id: 'kopf' }), datei(null), bereich);
  }
});

test('Alle Lesestellen der Kasse laden die Gruppenfelder', () => {
  assert.match(SOLL_SITZUNGSFELDER, /is_group, group_parent_id/);
  for (const [datei, n] of [['../billing/api/abrechnung.routes.js', 3], ['../billing/api/nachforderung.js', 1]]) {
    const treffer = readFileSync(new URL(datei, import.meta.url), 'utf8').match(/hausbesuch, is_group, group_parent_id,/g);
    assert.equal(treffer?.length, n, datei);
  }
});
