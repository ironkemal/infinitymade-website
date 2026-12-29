// Ergo und Logo auf den Abrechnungswegen: eigene Positionsnummer, eigener Abrechnungscode, eigener
// Preis. Die Regeln selbst prüft codes/fachbereich.test.js, die Preise preise/resolver-ergo-logo.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERGO_PREISFENSTER } from '../codes/ergo_positions.js';
import { LOGO_PREISFENSTER } from '../codes/logo_positions.js';
import { preisFehltErgoLogo } from '../zuzahlung/verordnung-soll.js';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape, bereichFuerAbrechnung } = await import('./abrechnung.routes.js');
const { betragFuerEinheiten } = await import('./zuzahlung.routes.js');

const LEAD = {
  first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780',
  versichertenstatus: '10000', patientennummer: 7,
};
/** @param {Record<string, any>} extra */
const rx = (extra) => ({
  id: 'aaaaaaaa-0000-0000-0000-000000000001', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400',
  ausstellungsdatum: '2026-09-01', icd10: 'F80.0', anzahl_einheiten: 1, zuzahlung_befreit: false, befreiungen: [], entlassmanagement: false,
  prescription_sessions: [{ id: 's1', status: 'done', done_at: '2026-09-10T08:00:00Z', session_number: 1, heilmittel_index: 0 }],
  ...extra,
});
/** @param {Record<string, any>} r @param {any} [sektor] @param {any} [opts] @returns {any} */
const abbilden = (r, sektor, opts) => mapPrescriptionToDtaShape(rx({ diagnosegruppe: r.therapie_bereich === 'ergo' || (!r.therapie_bereich && sektor === 'ergotherapie') ? 'SB1' : 'SP1', ...r }), LEAD, null, null, sektor, opts);
const preis = (/** @type {any} */ fenster, /** @type {string} */ x) => fenster[0].positionen.find((/** @type {any} */ p) => p.x === x);

test('Kassendatei: Ergo-Verordnung bekommt 5er-Nummer, Code 26 und den Ergo-Preis', () => {
  const p = preis(ERGO_PREISFENSTER, 'X4102');
  for (const code of ['X4102', '54102']) {
    const d = abbilden({ therapie_bereich: 'ergo', heilmittel_position: code }, 'physiotherapy');
    assert.equal(d.tarif.abrechnungscode, '26');
    assert.deepEqual([d.sessions[0].positionsnummer, d.sessions[0].einzelbetrag, d.sessions[0].zuzahlungProPos], ['54102', p.preis, p.zuzahlung]);
  }
});

test('Kassendatei: Logo-Verordnung (stimme) bekommt 3er-Nummer und Code 23, 24 und 25 lassen sich übergeben', () => {
  const p = preis(LOGO_PREISFENSTER, 'X3103');
  const d = abbilden({ therapie_bereich: 'stimme', heilmittel_position: 'X3103' }, 'logopaedie');
  assert.equal(d.tarif.abrechnungscode, '23');
  assert.deepEqual([d.sessions[0].positionsnummer, d.sessions[0].einzelbetrag, d.sessions[0].zuzahlungProPos], ['33103', p.preis, p.zuzahlung]);
  for (const [qualifikation, code] of [['sprachheilpaedagoge', '24'], ['sonstiger_sprachtherapeut', '25']]) {
    const e = abbilden({ therapie_bereich: 'stimme', heilmittel_position: 'X3103' }, 'logopaedie', { qualifikation });
    assert.deepEqual([e.tarif.abrechnungscode, e.sessions[0].positionsnummer], [code, '33103']);
  }
});

test('Fehlt der Bereich an der Verordnung, gilt der Sektor einer Ergo-Praxis', () => {
  const d = abbilden({ therapie_bereich: null, heilmittel_position: 'X4102' }, 'ergotherapie');
  assert.deepEqual([d.tarif.abrechnungscode, d.sessions[0].positionsnummer], ['26', '54102']);
});

test('Fehlt der Bereich an der Verordnung, gilt der Sektor einer Logo-Praxis', () => {
  const d = abbilden({ therapie_bereich: '', heilmittel_position: 'X3103' }, 'logopaedie');
  assert.deepEqual([d.tarif.abrechnungscode, d.sessions[0].positionsnummer], ['23', '33103']);
});

test('Kassendatei hält mit 422 an: unbekannter Bereich, fremde Position, kaputtes Format, kein Festpreis', () => {
  assert.throws(() => abbilden({ therapie_bereich: 'gaertnerei', heilmittel_position: 'X0501' }, 'physiotherapy'), { status: 422, code: 'FACHBEREICH_UNBEKANNT' });
  for (const [bereich, position, code] of [
    ['ergo', 'X0501', 'PREIS_POSITION_UNBEKANNT'], ['ergo', '20501', 'PREIS_POSITION_UNBEKANNT'], ['stimme', 'X0501', 'PREIS_POSITION_UNBEKANNT'],
    ['stimme', '54102', 'PREIS_POSITION_UNBEKANNT'], ['ergo', 'E', 'POSITIONSNUMMER_UNGUELTIG'], ['ergo', 'X4405', 'PREIS_NICHT_FESTGELEGT'],
  ]) {
    assert.throws(() => abbilden({ therapie_bereich: bereich, heilmittel_position: position }, 'physiotherapy'), { status: 422, code }, `${bereich} ${position}`);
  }
});

test('Zuzahlungskorrektur: Ergo/Logo-Betrag aus der eigenen Liste, unbekannte Position 422 statt 0 €', () => {
  /** @param {string} bereich @param {string} code */
  const betrag = (bereich, code) => betragFuerEinheiten({
    rx: rx({ therapie_bereich: bereich, heilmittel_position: code, anzahl_einheiten: 2 }), lead: LEAD, sector: 'physiotherapy', einheiten: 2, heute: '2026-09-20',
  });
  for (const [bereich, code, fenster] of /** @type {const} */ ([['ergo', 'X4102', ERGO_PREISFENSTER], ['stimme', 'X3103', LOGO_PREISFENSTER]])) {
    const erwartet = Math.round((2 * preis(fenster, code).zuzahlung + 10) * 100) / 100;
    assert.ok(JSON.stringify(betrag(bereich, code)).includes(String(erwartet)), `${bereich}: ${JSON.stringify(betrag(bereich, code))}`);
    assert.throws(() => betrag(bereich, 'X0501'), { status: 422, code: 'PREIS_POSITION_UNBEKANNT' });
  }
  assert.doesNotThrow(() => betrag('physio', 'X9999'), 'Physio rechnet unverändert weiter');
});

test('preisFehltErgoLogo: nur Ergo und Logo halten an, nie Physio oder Podologie', () => {
  const soll = (/** @type {any} */ o = {}) => /** @type {any} */ ({ unbekannt: false, totals: {}, ...o });
  assert.equal(preisFehltErgoLogo(soll({ unbekannt: true }), { therapie_bereich: 'ergo' }), true);
  assert.equal(preisFehltErgoLogo(soll({ unbekannt: true }), { therapie_bereich: null }, 'logopaedie'), true);
  for (const b of ['physio', 'podo']) assert.equal(preisFehltErgoLogo(soll({ unbekannt: true }), { therapie_bereich: b }), false, b);
  assert.equal(preisFehltErgoLogo(soll(), { therapie_bereich: 'stimme', heilmittel_position: '33103' }), false);
  for (const code of ['X0501', '', null]) assert.equal(preisFehltErgoLogo(soll(), { therapie_bereich: 'stimme', heilmittel_position: code }), true, String(code));
});

test('Abrechnung mit stimme-Beleg ist Logopädie mit Code 23, auch in einer Physio-Praxis', async () => {
  const kette = (/** @type {any} */ data) => { const q = /** @type {any} */ ({ select: () => q, eq: () => q, limit: () => q, maybeSingle: async () => ({ data }) }); return q; };
  const db = /** @type {any} */ ({ from: (/** @type {string} */ t) => kette(t === 'profiles' ? { sector: 'physiotherapy' } : { therapie_bereich: 'stimme' }) });
  assert.deepEqual(await bereichFuerAbrechnung(db, { id: 'ab', owner_id: 'o' }), { bereich: 'logopaedie', eigenerAbrechnungscode: '23' });
});
