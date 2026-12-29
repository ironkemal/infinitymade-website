// Ergotherapie: Was fehlt der Verordnung vor der Einreichung? Kassendatei und Auswahlliste sagen dasselbe (E18a, Vertrag § 125 Anlage 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preflight } from '../dta/preflight.js';
import { physioFixture } from '../dta/fixtures.js';
import { ERGO_GRUPPEN, fehlendeAngaben } from '../../lib/ergo-gueltigkeit.js';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { checkPrescriptionCompliance, istHarterRiegel } = await import('../../../module/abrechnung-freigabe.js');

const LEAD = { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1960-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000', patientennummer: 7 };
/** @param {Record<string, any>} [extra] */
const rx = (extra = {}) => ({ id: 'aaaaaaaa-0000-0000-0000-000000000001', patient_id: 'p', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', rezeptart: 'kassen',
  therapie_bereich: 'ergo', heilmittel_position: 'X4102', heilmittel: 'Motorisch-funktionelle Behandlung: Einzelbehandlung', ausstellungsdatum: '2026-10-01', is_dringend: false,
  icd10: 'M54.5', icd10_2: null, diagnose_freitext: null, diagnosegruppe: 'SB1', frequenz: '1x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 10,
  unterschrift_vorhanden: true, is_blanko: false, entlassmanagement: false, entlassungsdatum: null, zuzahlung_befreit: false, befreiungen: [], unterbrechungen: [],
  prescription_sessions: [{ id: 's0', status: 'done', done_at: '2026-10-05T08:00:00Z', session_number: 1, heilmittel_index: 0 }], ...extra });
/** @returns {any} */
const datei = (/** @type {any} */ extra = {}, lead = LEAD) => mapPrescriptionToDtaShape(rx(extra), lead, null, null, 'ergotherapie');
const liste = (/** @type {any} */ extra = {}, lead = LEAD) => checkPrescriptionCompliance({ ...rx(extra), leads: lead }, new Map());

test('Vollständige Verordnung: nichts zu melden, Datei entsteht', () => {
  assert.equal(datei().sessions.length, 1);
  assert.deepEqual(liste({ diagnosegruppe: ' sb 1-a' }).ergoFehlt, [], 'Schreibweise ist egal');
  assert.deepEqual(liste().ergoFehlt, []);
  assert.equal(istHarterRiegel(liste()), false);
});

/** @type {[string, any, any, string][]} */
const FAELLE = [
  ['Geburtsdatum', {}, { ...LEAD, geburtsdatum: null }, 'ERGO_GEBURTSDATUM_FEHLT'],
  ['Versichertennummer', {}, { ...LEAD, versichertennummer: '' }, 'ERGO_VERSICHERTENNUMMER_FEHLT'],
  ['Diagnose', { icd10: ' ' }, LEAD, 'ERGO_DIAGNOSE_FEHLT'],
  ['Diagnosegruppe leer', { diagnosegruppe: null }, LEAD, 'ERGO_DIAGNOSEGRUPPE'],
  ['Diagnosegruppe der Physiotherapie', { diagnosegruppe: 'WS' }, LEAD, 'ERGO_DIAGNOSEGRUPPE'],
  ['Anzahl', { anzahl_einheiten: null }, LEAD, 'ERGO_ANZAHL_FEHLT'],
  ['Unterschrift', { unterschrift_vorhanden: false }, LEAD, 'ERGO_ARZTUNTERSCHRIFT_FEHLT'],
];
for (const [name, extra, lead, code] of FAELLE) {
  test(`${name} fehlt: Datei hält an, die Liste sperrt mit demselben Satz`, () => {
    const issues = liste(extra, lead);
    assert.deepEqual(issues.ergoFehlt.map((a) => [a.code, a.art]), [[code, 'stop']]);
    assert.equal(istHarterRiegel(issues), true);
    assert.throws(() => datei(extra, lead), (/** @type {any} */ e) => e.status === 422 && e.code === code && e.message === issues.ergoFehlt[0].text);
  });
}

test('Mehreres fehlt: alles auf einmal, nicht einzeln nacheinander', () => {
  assert.throws(() => datei({ icd10: null, unterschrift_vorhanden: false }, { ...LEAD, geburtsdatum: /** @type {any} */ (null) }),
    (/** @type {any} */ e) => e.validation.errors.length === 3);
});

test('Freiwilliges, Unbekanntes und nicht Geladenes ist kein Fehler', () => {
  assert.equal(datei({ hinweise: null, unterschrift_vorhanden: null, leitsymptomatik: null, pat_leitsymptomatik: 'Knopf schließen' }).sessions.length, 1);
  assert.deepEqual(fehlendeAngaben({ rezeptart: 'kassen' }, null), [], 'nicht geladen heißt nicht „fehlt“');
  assert.deepEqual(fehlendeAngaben(rx({ rezeptart: 'privat', icd10: null, diagnosegruppe: null }), LEAD), [], 'privat');
  assert.deepEqual(fehlendeAngaben(rx({ is_blanko: true, anzahl_einheiten: null }), LEAD), [], 'Blanko hat keine Anzahl');
});

test('Nur Diagnosetext: erlaubt, der Text steht in der Datei. Mit Kode bleibt der Text in der Praxis', () => {
  assert.equal(datei({ icd10: null, diagnose_freitext: 'Rückenschmerz' }).verordnung.diagnosetext, 'Rückenschmerz');
  assert.deepEqual(liste({ icd10: null, diagnose_freitext: 'Rückenschmerz' }).ergoFehlt.map((a) => `${a.code}/${a.art}`), ['ERGO_ICD_FEHLT/warn']);
  assert.equal(datei({ diagnose_freitext: 'Rückenschmerz' }).verordnung.diagnosetext, '');
  assert.equal(datei({ icd10: null, icd10_2: 'M54.5', diagnose_freitext: 'Rückenschmerz' }).verordnung.diagnosetext, '');
  const quelle = readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
  assert.equal(quelle.match(/unterschrift_vorhanden, diagnose_freitext,/g)?.length, 2, 'Erstellen und Vorprüfung laden den Text');
});

test('Später Beginn ist ein Hinweis: Tag 28 geht, Tag 29 fällt auf, dringlich ab Tag 15, Entlassmanagement nie', () => {
  const am = (/** @type {string} */ t) => ({ prescription_sessions: [{ id: 's0', status: 'done', done_at: `${t}T08:00:00Z`, session_number: 1, heilmittel_index: 0 }] });
  const codes = (/** @type {any} */ x) => liste(x).ergoFehlt.map((a) => `${a.code}/${a.art}`);
  assert.deepEqual(codes(am('2026-10-29')), []);
  assert.deepEqual(codes(am('2026-10-30')), ['ERGO_BEGINN_SPAET/warn']);
  assert.deepEqual(codes({ ...am('2026-10-15'), is_dringend: true }), []);
  assert.deepEqual(codes({ ...am('2026-10-16'), is_dringend: true }), ['ERGO_BEGINN_SPAET/warn']);
  assert.deepEqual(codes({ ...am('2026-10-30'), entlassmanagement: true, entlassungsdatum: '2026-10-28' }), []);
  assert.equal(istHarterRiegel(liste(am('2026-10-30'))), false);
  assert.equal(datei(am('2026-10-30')).sessions.length, 1);
  assert.doesNotMatch(liste({ ...am('2026-10-30'), is_blanko: true }).ergoFehlt[0].text, /Folgeverordnung|Absprache/, 'Blanko kennt keine Ausnahme');
});

test('Andere Fachbereiche: keine Ergo-Angaben', () => {
  assert.deepEqual(checkPrescriptionCompliance({ ...rx({ therapie_bereich: 'physio', icd10: null, diagnosegruppe: null }), leads: LEAD }, new Map()).ergoFehlt, []);
});

test('Diagnosegruppen gleichen dem Katalog', () => {
  const katalog = JSON.parse(readFileSync(new URL('../../ai/validators/diagnosegruppen.json', import.meta.url), 'utf8')).ergo;
  assert.deepEqual([...ERGO_GRUPPEN].sort(), Object.keys(katalog).sort());
});

test('Diagnosetext: 70 Zeichen gehen, 71 halten an, sonst weist die Annahmestelle die ganze Datei ab', () => {
  const gemeldet = (/** @type {number} */ n) => {
    const i = structuredClone(physioFixture);
    Object.assign(i.prescriptions[0].verordnung, { icd10: '', icd10Liste: [], diagnosetext: 'x'.repeat(n) });
    return preflight(i).errors.some((/** @type {any} */ e) => e.code === 'V:01021');
  };
  assert.deepEqual([gemeldet(70), gemeldet(71)], [false, true]);
});
