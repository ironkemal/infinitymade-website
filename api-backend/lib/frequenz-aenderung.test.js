// Mit der Arztpraxis geänderte Frequenz: speichern, entfernen, in die Kassendatei geben (E18c).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { speichereFrequenzAenderung } from './frequenz-aenderung.js';
import { berlinHeute } from './berlin-tag.js';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape } = await import('../billing/api/abrechnung.routes.js');

const STAND = '2026-10-05T08:00:00.123456+00:00', NEU = '2026-10-06T07:00:00+00:00';
const RX = { id: 'rx', owner_id: 't', updated_at: STAND, therapie_bereich: 'ergo', rezeptart: 'kassen', is_blanko: false, entlassmanagement: false, ausstellungsdatum: '2026-10-01',
  frequenz: '1-3x wöchentlich', abrechnung_status: 'bereit', belegnummer: null, abrechnung_id: null, extern_abgerechnet_am: null };

/** Wertet die Filter aus wie die Datenbank. @param {any} rx */
function db(rx) {
  /** @type {any[]} */
  const updates = [];
  const from = (/** @type {string} */ tabelle) => {
    assert.equal(tabelle, 'prescriptions');
    /** @type {any} */
    let werte = null;
    /** @type {[string, unknown][]} */
    const filter = [];
    const passt = () => filter.every(([k, v]) => rx[k] === v);
    /** @type {any} */
    const q = { select: () => q, eq: (/** @type {string} */ k, /** @type {unknown} */ v) => { filter.push([k, v]); return q; },
      update: (/** @type {any} */ v) => { werte = v; return q; },
      maybeSingle: async () => ({ data: passt() ? rx : null, error: null }),
      then: (/** @type {any} */ ok) => { if (passt()) updates.push(werte); return Promise.resolve({ data: passt() ? [{ id: rx.id, updated_at: NEU }] : [], error: null }).then(ok); } };
    return q;
  };
  return { supabase: { from }, updates };
}
const setze = async (/** @type {any} */ rx, /** @type {any} */ mehr = {}) => {
  const d = db({ ...RX, ...rx });
  return { ...await speichereFrequenzAenderung(d.supabase, { tenantId: 't', id: 'rx', frequenz: '4x pro Woche', am: '2026-10-05', ...mehr }), updates: d.updates };
};

test('Speichern: neue Frequenz und Tag der Absprache, die verordnete Frequenz und die Menge bleiben unberührt', async () => {
  const r = await setze({}, { frequenz: ' 4x pro Woche ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(Object.keys(r.updates[0]).sort(), ['frequenz_geaendert', 'frequenz_geaendert_am', 'updated_at']);
  assert.deepEqual([r.updates[0].frequenz_geaendert, r.updates[0].frequenz_geaendert_am, r.body.updated_at], ['4x pro Woche', '2026-10-05', NEU]);
});

test('Entfernen setzt beide Felder zurück', async () => {
  const r = await setze({ frequenz_geaendert: '4x pro Woche' }, { frequenz: null, am: null });
  assert.deepEqual([r.status, r.updates[0].frequenz_geaendert, r.updates[0].frequenz_geaendert_am], [200, null, null]);
});

/** @type {[string, any, any, number, string | undefined][]} */
const ABGELEHNT = [
  ['fremde Praxis', { owner_id: 'andere' }, {}, 404, undefined],
  ['veralteter Stand', {}, { erwartetUpdatedAt: '2026-10-04T08:00:00Z' }, 409, 'KONFLIKT_VERALTET'],
  ['Beleg an der Kasse', { belegnummer: '1-1' }, {}, 409, undefined],
  ['in einer Abrechnung', { abrechnung_id: 'a' }, {}, 409, undefined],
  ['im anderen System abgerechnet', { extern_abgerechnet_am: '2026-10-05' }, {}, 409, undefined],
  ['Status gesendet', { abrechnung_status: 'gesendet' }, {}, 409, undefined],
  ['Physiotherapie', { therapie_bereich: 'physio' }, {}, 422, 'NICHT_VORGESEHEN'],
  ['Logopädie', { therapie_bereich: 'stimme' }, {}, 422, 'NICHT_VORGESEHEN'],
  ['Podologie', { therapie_bereich: 'podo' }, {}, 422, 'NICHT_VORGESEHEN'],
  ['Privat', { rezeptart: 'privat' }, {}, 422, 'NICHT_VORGESEHEN'],
  ['Blanko', { is_blanko: true }, {}, 422, 'NICHT_VORGESEHEN'],
  ['ohne Datum', {}, { am: '' }, 422, 'DATUM_UNGUELTIG'],
  ['vor der Ausstellung', {}, { am: '2026-09-30' }, 422, 'DATUM_UNGUELTIG'],
  ['in der Zukunft', {}, { am: '2099-01-01' }, 422, 'DATUM_UNGUELTIG'],
  ['kein Kalendertag', {}, { am: '2026-10-32' }, 422, 'DATUM_UNGUELTIG'],
  ['ohne Frequenz', {}, { frequenz: ' ' }, 422, 'FREQUENZ_FEHLT'],
  ['unlesbar', {}, { frequenz: 'nach Bedarf' }, 422, 'THERAPIEFREQUENZ_UNLESBAR'],
  ['mehrmals täglich', {}, { frequenz: '2x täglich' }, 422, 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH'],
  ['wie verordnet', {}, { frequenz: '1-3x wöchentlich' }, 422, 'FREQUENZ_GLEICH'],
];
for (const [name, rx, mehr, status, code] of ABGELEHNT) {
  test(`Abgelehnt: ${name}, nichts wird geschrieben`, async () => {
    const r = await setze(rx, mehr);
    assert.deepEqual([r.status, r.body.code, r.updates.length], [status, code, 0], JSON.stringify(r.body));
    assert.ok(r.body.error);
  });
}

test('Ausstellungstag und heute sind erlaubt', async () => {
  assert.equal((await setze({}, { am: RX.ausstellungsdatum })).status, 200);
  assert.equal((await setze({}, { am: berlinHeute() })).status, 200);
});

test('Kassendatei: geänderte Frequenz statt der verordneten, sonst wie bisher', () => {
  const datei = (/** @type {any} */ extra) => mapPrescriptionToDtaShape({ ...RX, id: 'aaaaaaaa-0000-0000-0000-000000000001', patient_id: 'p', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400',
    heilmittel_position: 'X4102', heilmittel: 'Motorisch-funktionelle Behandlung: Einzelbehandlung', icd10: 'M54.5', diagnosegruppe: 'SB1', leitsymptomatik: ['a'], anzahl_einheiten: 10,
    unterschrift_vorhanden: true, befreiungen: [], unterbrechungen: [], zuzahlung_befreit: false,
    prescription_sessions: [{ id: 's0', status: 'done', done_at: '2026-10-05T08:00:00Z', session_number: 1, heilmittel_index: 0 }], ...extra },
  /** @type {any} */ ({ first_name: 'Mia', last_name: 'Test', geburtsdatum: '1960-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000', patientennummer: 7 }), null, null, 'ergotherapie').verordnung.therapiefrequenz;
  assert.deepEqual([datei({}), datei({ frequenz_geaendert: null }), datei({ frequenz_geaendert: '4x pro Woche' }), datei({ frequenz: '', frequenz_geaendert: '2x pro Woche' })], ['3', '3', '4', '2']);
});

test('Wächter: Jede Abfrage für die Kassendatei lädt die geänderte Frequenz', () => {
  const quelle = readFileSync(new URL('../billing/api/abrechnung.routes.js', import.meta.url), 'utf8');
  // Nur die Felder der Verordnung; die Felder der Sitzung (Gruppengröße, E10) stehen in einer eigenen Liste.
  const listen = (quelle.match(/\$\{mitEntlass \? '[^']*'/g) || []).filter((l) => /entlassmanagement/.test(l));
  assert.equal(listen.length, 2, 'Kassendatei und Vorprüfung');
  for (const l of listen) assert.match(l, /frequenz_geaendert/);
});
