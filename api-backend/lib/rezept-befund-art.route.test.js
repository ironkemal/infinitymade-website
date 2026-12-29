// Echte Speicherrouten (POST confirm, PATCH) mit echtem Validator: Hinweise machen
// eine Verordnung nicht zum Entwurf. Nur Datenbank und Arztregister sind ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validiereBarcodeErfassung, computedMitErfassung } from './rezept-erfassung.js';
import { heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
  rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
  ermittleGueltigBis, therapieBereichAusRezept } from './rezept-felder.js';
import { hinweiseFuerPatch, pruefeAltsystemVermerk } from './altsystem-vermerk.js';
import { itemsMitDeckel, itemsNachAenderung, mengenDeckel } from './mengendeckel.js';
import { mitGespeicherterBestaetigung, passeAnTermineAn } from './mengen-klaerung.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { istPraxisPfad } from './storage-pfad.js';
import { normalisiereGeschlecht } from './geschlecht.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn } from './behandlungsbeginn.js';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const ROUTEN = { post: '/api/rezept/confirm', patch: '/api/rezept/:id' };

/** @param {'post'|'patch'} method @param {Record<string, any>} rezept @param {{ geburtsdatum?: string | null, proceed?: boolean, validator?: (input: any) => any, sitzungen?: any[], sitzungsFehler?: string, bestehend?: Record<string, any>, ausstellungsdatum?: string, erwartet?: number, bestaetigung?: any, erwartetUpdatedAt?: string }} [opts] */
async function speichere(method, rezept, { geburtsdatum = '2016-03-08', proceed = false, validator = validateRezept, sitzungen = [], sitzungsFehler = '', bestehend = {}, ausstellungsdatum = '2026-11-02', erwartet = 200, bestaetigung = null, erwartetUpdatedAt } = {}) {
  /** @type {Record<string, any>[]} */
  const geschrieben = [];
  /** @type {Record<string, any> | null} */
  let protokoll = null;
  const supabase = { from(/** @type {string} */ table) {
    let operation = 'select';
    /** @type {any} */
    const chain = {
      select() { return chain; }, eq() { return chain; }, is() { return chain; }, or() { return chain; }, in() { return chain; }, limit() { return chain; }, order() { return chain; },
      ilike() { return chain; }, single() { return chain; }, maybeSingle() { return chain; },
      insert(/** @type {any} */ v) { operation = 'insert'; if (table === 'prescriptions') geschrieben.push(v); if (table === 'prescription_validations') protokoll = v; return chain; },
      update(/** @type {any} */ v) { operation = 'update'; if (table === 'prescriptions') geschrieben.push(v); return chain; },
      then(/** @type {any} */ ok, /** @type {any} */ nein) {
        let data = { id: 'synthetic' };
        /** @type {any} */
        let antwort = data;
        if (table === 'prescriptions' && operation === 'select') antwort = { id: 'synthetic', owner_id: 'tenant', status: 'parsed', ...bestehend };
        else if (table === 'prescription_sessions') return Promise.resolve({ data: sitzungsFehler ? null : sitzungen, error: sitzungsFehler ? { message: sitzungsFehler } : null }).then(ok, nein);
        else if (table === 'prescriptions' && operation === 'update') antwort = [data];
        else if (table === 'prescription_validations' && operation === 'select') antwort = bestaetigung;
        return Promise.resolve({ data: antwort, error: null }).then(ok, nein);
      },
    };
    return chain;
  } };
  const bindings = {
    supabase, mengenDeckel, istPraxisPfad, hinweiseFuerPatch, pruefeAltsystemVermerk, validiereBarcodeErfassung, computedMitErfassung, heilmittelPositionAufloesen, ersatzBereichLaden,
    kartenIkNormalisieren, artFelderAusRezept, rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt,
    entlassFelderAusRezept, behandlungsbeginnFuerPatch, rezeptTypFuerPatch, ermittleGueltigBis, therapieBereichAusRezept, statusAusAbrechnungStatus,
    normalisiereGeschlecht, pruefeHeilmittelItems, entwurfStand, pruefungNachArt, standVeraltet, rezeptEingabe, ergoSperreBeimSpeichern, itemsMitDeckel, itemsNachAenderung, mitGespeicherterBestaetigung, passeAnTermineAn, abgeleiteterBeginn, ohneAbgeleitetenBeginn, pruefeMitBeginn, validateRezept: validator,
    kostentraegerIkAufloesen: async () => null,
    resolveOrCreateArzt: async () => ({ id: 'synthetic-doctor' }),
    console: { error: (/** @type {unknown[]} */ ...a) => { if (erwartet === 200) assert.fail(String(a[1] ?? a[0])); } },
    requireAuthAI: () => {},
  };
  /** @type {any} */
  let handler;
  const app = { [method]: (/** @type {string} */ _r, /** @type {unknown} */ _m, /** @type {any} */ h) => { handler = h; } };
  const start = source.indexOf(`app.${method}('${ROUTEN[method]}',`);
  assert.ok(start >= 0);
  const end = source.indexOf('\n});', start) + '\n});'.length;
  new Function(...Object.keys(bindings), 'app', source.slice(start, end))(...Object.values(bindings), app);
  const res = { statusCode: 200, /** @type {any} */ body: null,
    status(/** @type {number} */ c) { this.statusCode = c; return this; }, json(/** @type {any} */ v) { this.body = v; return this; } };
  await handler({ auth: { tenantId: 'tenant', userId: 'user' }, params: { id: 'synthetic' }, body: {
    patient_neu: true, proceed_anyway: proceed, expected_updated_at: erwartetUpdatedAt, parsed: {
      patient: { first_name: 'Synthetic', last_name: 'Fixture', geburtsdatum },
      arzt: { ausstellungsdatum },
      rezept: { therapiebereich: 'physiotherapy', heilmittel: 'KG', anzahl_einheiten: 6, diagnosegruppe: 'WS',
        icd10: 'M54.5', behandlungsbeginn: '2026-11-05', ...rezept },
    } } }, res);
  assert.equal(res.statusCode, erwartet, JSON.stringify(res.body));
  return { res: res.body, zeile: geschrieben[0], protokoll };
}

for (const method of /** @type {const} */ (['post', 'patch'])) {
  const name = method.toUpperCase();
  test(`${name}: Physio-Kind ist bestätigt, der Hinweis bleibt sichtbar`, async () => {
    const { res, zeile } = await speichere(method, {});
    assert.equal(res.status, 'confirmed');
    assert.equal(zeile.status, 'confirmed');
    assert.equal(zeile.confirmed_by, 'user');
    assert.ok(zeile.confirmed_at);
    assert.deepEqual(res.validation.warnings.map((/** @type {any} */ w) => [w.code, w.art]), [['ZUZAHLUNG_BEFREIT', 'hinweis']]);
    assert.deepEqual(zeile.warnings, res.validation.warnings);
  });
  test(`${name}: Erwachsener ist bestätigt`, async () => {
    const { res } = await speichere(method, {}, { geburtsdatum: '1980-03-08' });
    assert.equal(res.status, 'confirmed');
    assert.deepEqual(res.validation.warnings, []);
  });
  for (const [fall, rezept, opts] of /** @type {const} */ ([
    ['proceed_anyway', {}, { proceed: true }],
    ['Fristablauf', { behandlungsbeginn: '2026-12-15' }, {}],
    ['Höchstmenge', { anzahl_einheiten: 30 }, {}],
    ['Blocker (Beginn vor Ausstellung)', { behandlungsbeginn: '2026-11-01' }, {}],
    ['unbekannter Code', {}, { validator: () => ({ ok: true, computed: {}, blockers: [], warnings: [{ code: 'NEU_UNBEKANNT', msg: 'x' }] }) }],
  ])) {
    test(`${name}: Kind + ${fall} bleibt Entwurf`, async () => {
      const { res, zeile } = await speichere(method, rezept, opts);
      assert.equal(res.status, 'parsed');
      assert.equal(zeile.status, 'parsed');
    });
  }
}

// ── Teil (b): bedingte Codes, Alter am Ausstellungstag (2026-11-02) ─────────

const R13 = { therapiebereich: 'logo', heilmittel: 'Stimm-, Sprech-, Sprach- und Schlucktherapie', icd10: 'R13.0', diagnosegruppe: 'SC', anzahl_einheiten: 30, frequenz: '3x pro Woche' };
const F80 = { ...R13, icd10: 'F80.1', diagnosegruppe: 'SP1' };
const ALT_60 = '1966-03-08';
const ALT_80 = '1946-03-08';
const KIND_6 = '2020-03-08';
const KIND_13 = '2013-03-08';
const M75 = { icd10: 'M75.1', diagnosegruppe: 'EX', frequenz: '2x pro Woche' };
const PODO = { therapiebereich: 'podo', heilmittel: 'Nagelspangenbehandlung', icd10: 'L60.0', diagnosegruppe: 'DF', anzahl_einheiten: 6 };

/** @typedef {[string, Record<string, any>, { geburtsdatum?: string | null }, 'confirmed' | 'parsed', string[]]} Fall */
/** @type {Fall[]} */
const FAELLE = [
  ['R13.0+SC, 60 Jahre, 30 Einheiten', R13, { geburtsdatum: ALT_60 }, 'parsed', ['LHB_BVB_ALTER']],
  ['R13.0+SC, 60 Jahre, 10 Einheiten', { ...R13, anzahl_einheiten: 10 }, { geburtsdatum: ALT_60 }, 'confirmed', []],
  ['R13.0+SC, 80 Jahre, 30 Einheiten, Kreuz', { ...R13, is_lhb_bvb: true }, { geburtsdatum: ALT_80 }, 'confirmed', []],
  ['R13.0+SC, Tag vor dem 70. Geburtstag', R13, { geburtsdatum: '1956-11-03' }, 'parsed', ['LHB_BVB_ALTER']],
  ['R13.0+SC, am 70. Geburtstag, Kreuz', { ...R13, is_lhb_bvb: true }, { geburtsdatum: '1956-11-02' }, 'confirmed', []],
  ['R13.0+SC, Tag nach dem 70. Geburtstag, Kreuz', { ...R13, is_lhb_bvb: true }, { geburtsdatum: '1956-11-01' }, 'confirmed', []],
  ['F80.1+SP1, 6 Jahre, 30 Einheiten, Kreuz', { ...F80, is_lhb_bvb: true }, { geburtsdatum: KIND_6 }, 'confirmed', []],
  ['F80.1+SP1, 13 Jahre, 30 Einheiten', F80, { geburtsdatum: KIND_13 }, 'parsed', ['LHB_BVB_ALTER']],
  ['F80.1+SP1, 13 Jahre, 10 Einheiten', { ...F80, anzahl_einheiten: 10 }, { geburtsdatum: KIND_13 }, 'confirmed', []],
  ['F80.1+SP1, Tag vor dem 12. Geburtstag, Kreuz', { ...F80, is_lhb_bvb: true }, { geburtsdatum: '2014-11-03' }, 'confirmed', []],
  ['F80.1+SP1, am 12. Geburtstag', F80, { geburtsdatum: '2014-11-02' }, 'parsed', ['LHB_BVB_ALTER']],
  ['F80.1+SP1, Tag nach dem 12. Geburtstag', F80, { geburtsdatum: '2014-11-01' }, 'parsed', ['LHB_BVB_ALTER']],
  // Ohne Kreuz ginge Verordnungsart 03 statt 04 an die Kasse (S4S5 Punkt 8).
  ['R13.0+SC, 80 Jahre, 30 Einheiten, Kreuz fehlt', R13, { geburtsdatum: ALT_80 }, 'parsed', ['LHB_KREUZ_FEHLT']],
  ['R13.0+SC, 80 Jahre, 10 Einheiten, Kreuz fehlt', { ...R13, anzahl_einheiten: 10 }, { geburtsdatum: ALT_80 }, 'confirmed', []],
  ['F80.1+SP1, 6 Jahre, 30 Einheiten, Kreuz fehlt', F80, { geburtsdatum: KIND_6 }, 'parsed', ['LHB_KREUZ_FEHLT']],
  ['F80.1+SP1, 6 Jahre, 40 Einheiten, Kreuz fehlt', { ...F80, anzahl_einheiten: 40 }, { geburtsdatum: KIND_6 }, 'parsed', ['OVER_12_WEEKS_HEURISTIC']],
  ['Kreuz, Diagnose nicht auf der Liste', { ...R13, icd10: 'R47.0', diagnosegruppe: 'SP5', is_lhb_bvb: true }, { geburtsdatum: ALT_60 }, 'parsed', ['OVER_HOECHSTMENGE', 'NOT_ON_LHB_BVB_LIST']],
  ['Kreuz, Diagnose nicht auf der Liste, 10 Einheiten', { ...R13, icd10: 'R47.0', diagnosegruppe: 'SP5', is_lhb_bvb: true, anzahl_einheiten: 10 }, { geburtsdatum: ALT_60 }, 'parsed', ['NOT_ON_LHB_BVB_LIST']],
  ['Geburtsdatum fehlt, über Höchstmenge', F80, { geburtsdatum: null }, 'parsed', ['OVER_HOECHSTMENGE']],
  ['Geburtsdatum fehlt, 10 Einheiten', { ...F80, anzahl_einheiten: 10 }, { geburtsdatum: null }, 'confirmed', []],
  ['LHB-Kreuz trotz falschem Alter', { ...F80, anzahl_einheiten: 10, is_lhb_bvb: true }, { geburtsdatum: KIND_13 }, 'parsed', ['LHB_BVB_HINWEIS']],
  ['LHB-Kreuz bei passendem Alter', { ...F80, is_lhb_bvb: true }, { geburtsdatum: KIND_6 }, 'confirmed', []],
  ['zweiter ICD fehlt, über Höchstmenge', { icd10: 'M47.0-', diagnosegruppe: 'WS', anzahl_einheiten: 12, frequenz: '3x pro Woche' }, { geburtsdatum: ALT_60 }, 'parsed', ['OVER_HOECHSTMENGE']],
  ['zweiter ICD vorhanden', { icd10: 'M47.0-', icd10_2: 'G99.2', diagnosegruppe: 'WS', anzahl_einheiten: 12, frequenz: '3x pro Woche' }, { geburtsdatum: ALT_60 }, 'confirmed', []],
  ['DG passt nicht zur Liste, ohne Kreuz', { icd10: 'G60.0', diagnosegruppe: 'CS' }, { geburtsdatum: ALT_60 }, 'confirmed', []],
  ['DG passt nicht zur Liste, mit Kreuz', { icd10: 'G60.0', diagnosegruppe: 'CS', is_lhb_bvb: true }, { geburtsdatum: ALT_60 }, 'parsed', ['DG_MISMATCH_LHB']],
  ['M75.1+EX vollständig', M75, { geburtsdatum: ALT_60 }, 'confirmed', []],
  ['M75.1+EX ohne Frequenz', { ...M75, frequenz: '' }, { geburtsdatum: ALT_60 }, 'parsed', ['BLANKO_HINT']],
  ['Podo L60.0 mit Diagnosetext', { ...PODO, diagnose_text: 'Diabetisches Fußsyndrom' }, { geburtsdatum: ALT_60 }, 'confirmed', []],
  ['Podo L60.0 ohne Diagnosetext', PODO, { geburtsdatum: ALT_60 }, 'parsed', ['ICD_DG_MISMATCH_STRENG']],
  ['LHB, 1x pro Woche, 20 Einheiten', { icd10: 'G80.0', diagnosegruppe: 'ZN', anzahl_einheiten: 20, frequenz: '1x pro Woche' }, { geburtsdatum: ALT_60 }, 'parsed', ['OVER_12_WEEKS_HEURISTIC']],
];

for (const method of /** @type {const} */ (['post', 'patch'])) {
  for (const [titel, rezept, opts, status, klaerungen] of FAELLE) {
    test(`${method.toUpperCase()}: ${titel} → ${status}`, async () => {
      const { res, zeile } = await speichere(method, rezept, opts);
      const codes = res.validation.warnings.filter((/** @type {any} */ w) => w.art === 'klaerung').map((/** @type {any} */ w) => w.code);
      assert.deepEqual(codes, klaerungen, JSON.stringify(res.validation.warnings));
      assert.equal(res.status, status, JSON.stringify(res.validation));
      assert.equal(zeile.status, status);
    });
  }
}

for (const method of /** @type {const} */ (['post', 'patch'])) {
  test(`${method.toUpperCase()}: Diagnosetext geht an den Validator, aber nicht ins Prüfprotokoll`, async () => {
    const { res, protokoll } = await speichere(method, { ...PODO, diagnose_text: 'Freitext-Sentinel Ferse' }, { geburtsdatum: ALT_60 });
    assert.equal(res.status, 'confirmed');
    assert.ok(protokoll);
    assert.doesNotMatch(JSON.stringify(protokoll), /Sentinel/);
  });
}

// ── E6f: Behandlungsbeginn bei Ergo/Logo aus den erbrachten Sitzungen ─────────

const ERGO = { therapiebereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', icd10: 'M54.5', diagnosegruppe: 'SB1',
  anzahl_einheiten: 10, frequenz: '1x pro Woche', behandlungsbeginn: null };
const erbracht = (/** @type {string} */ done_at) => [{ status: 'done', done_at }];
const klaerung = (/** @type {any} */ res) => res.validation.warnings.filter((/** @type {any} */ w) => w.art === 'klaerung').map((/** @type {any} */ w) => w.code);
const ERGO_OPTS = { geburtsdatum: ALT_60, ausstellungsdatum: '2026-01-04', bestehend: { therapie_bereich: 'ergo' } };

test('PATCH Ergo: 2026 begonnen → 10 € Pauschale; der Tag wird weder gespeichert noch protokolliert', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-10T09:00:00Z') });
  const { res, zeile, protokoll } = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: erbracht('2026-01-12T09:00:00Z') });
  assert.equal(res.status, 'confirmed', JSON.stringify(res.validation));
  assert.equal(zeile.computed.zuzahlung_eur_per_blatt, 10);
  assert.equal(zeile.behandlungsbeginn, null);
  assert.ok(protokoll);
  assert.equal(protokoll.input_snapshot.behandlungsbeginn, null);
});
test('PATCH Ergo: erste Sitzung an Tag 29 bleibt Klärung, letzter zulässiger Tag nicht', async () => {
  const spaet = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.deepEqual([spaet.res.status, klaerung(spaet.res)], ['parsed', ['START_AFTER_DEADLINE']]);
  assert.equal(spaet.zeile.behandlungsbeginn, null);
  assert.ok(spaet.protokoll);
  assert.doesNotMatch(JSON.stringify(spaet.protokoll), /2026-02-02/);
  assert.doesNotMatch(JSON.stringify(spaet.zeile), /2026-02-02/);
  assert.equal(spaet.protokoll.result.warnings[0].code, 'START_AFTER_DEADLINE');
  assert.equal(spaet.protokoll.result.warnings[0].latest_allowed, '2026-02-01');
  assert.match(spaet.protokoll.result.warnings[0].msg, /^Behandlungsbeginn liegt nach /);
  const rechtzeitig = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: erbracht('2026-02-01T22:30:00Z') });
  assert.equal(rechtzeitig.res.status, 'confirmed');
});
test('PATCH Logo und Entlassmanagement: abgeleiteter Tag nicht im Prüfprotokoll; Altsystem bleibt erhalten', async () => {
  const LOGO = { ...R13, anzahl_einheiten: 10, behandlungsbeginn: null };
  const logo = await speichere('patch', LOGO, { ...ERGO_OPTS, bestehend: { therapie_bereich: 'stimme' }, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.deepEqual(klaerung(logo.res), ['START_AFTER_DEADLINE']);
  assert.doesNotMatch(JSON.stringify(logo.protokoll), /2026-02-02/);
  assert.doesNotMatch(JSON.stringify(logo.zeile), /2026-02-02/);
  assert.match(logo.protokoll.result.warnings.find((/** @type {any} */ w) => w.code === 'START_AFTER_DEADLINE').msg, /^Behandlungsbeginn liegt nach /);

  const entlass = await speichere('patch', { ...ERGO, entlassmanagement: true, entlassungsdatum: '2026-01-04' }, { ...ERGO_OPTS, sitzungen: erbracht('2026-01-12T09:00:00Z') });
  assert.deepEqual(klaerung(entlass.res), ['START_AFTER_DEADLINE']);
  assert.doesNotMatch(JSON.stringify(entlass.protokoll), /2026-01-12/);
  assert.doesNotMatch(JSON.stringify(entlass.zeile), /2026-01-12/);
  assert.match(entlass.protokoll.result.warnings.find((/** @type {any} */ w) => w.code === 'START_AFTER_DEADLINE').msg, /^Behandlungsbeginn liegt nach /);

  const altsystem = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: [], bestehend: { therapie_bereich: 'ergo', behandlungsbeginn: '2026-02-02', hinweise: 'Aus Altsystem übernommen am 09.02.2026. Teilweise im Altsystem erbracht: 3 Einheit(en).' } });
  assert.deepEqual(klaerung(altsystem.res), ['START_AFTER_DEADLINE']);
  assert.match(altsystem.protokoll.result.warnings.find((/** @type {any} */ w) => w.code === 'START_AFTER_DEADLINE').msg, /2026-02-02/);
});
test('PATCH Logo mit gespeicherter Bestätigung und geprüftem Stand: abgeleiteter Tag weder an der Verordnung noch im Prüfprotokoll', async () => {
  const rezept = { ...R13, icd10: 'I69.3', diagnosegruppe: 'SP5', is_lhb_bvb: true, anzahl_einheiten: 40, frequenz: '2x wöchentlich', behandlungsbeginn: null };
  const updated_at = '2026-01-20T08:00:00.123456+00:00';
  const opts = { ...ERGO_OPTS, bestehend: { therapie_bereich: 'stimme', updated_at }, sitzungen: erbracht('2026-02-02T09:00:00Z'),
    bestaetigung: { input_snapshot: { anzahl_einheiten: 40, frequenz: '2x wöchentlich', icd10: 'I69.3', icd10_2: '', diagnosegruppe: 'SP5', zulaessig: 24 } } };
  const { res, zeile, protokoll } = await speichere('patch', rezept, { ...opts, erwartetUpdatedAt: '2026-01-20T09:00:00.123456+01:00' });
  assert.ok(res.validation.warnings.some((/** @type {any} */ w) => w.bestaetigt === true), 'die Bestätigung der Menge gilt weiter');
  assert.deepEqual([res.status, klaerung(res)], ['parsed', ['START_AFTER_DEADLINE']]);
  assert.ok(protokoll);
  assert.equal(zeile.behandlungsbeginn, null);
  assert.ok(zeile.warnings.some((/** @type {any} */ w) => w.bestaetigt === true));
  assert.doesNotMatch(JSON.stringify([zeile, protokoll]), /2026-02-02|02\.02\.2026/);
  const veraltet = await speichere('patch', rezept, { ...opts, erwartetUpdatedAt: '2026-01-19T08:00:00Z', erwartet: 409 });
  assert.deepEqual([veraltet.res.code, veraltet.zeile, veraltet.protokoll], ['KONFLIKT_VERALTET', undefined, null]);
});
test('PATCH Logo und Physio wie Ergo: erste Sitzung nach der Frist bleibt Klärung', async () => {
  const LOGO = { ...R13, anzahl_einheiten: 10, behandlungsbeginn: null };
  const logo = await speichere('patch', LOGO, { ...ERGO_OPTS, bestehend: { therapie_bereich: 'stimme' }, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.deepEqual(klaerung(logo.res), ['START_AFTER_DEADLINE']);
  const physio = await speichere('patch', { behandlungsbeginn: null }, { ...ERGO_OPTS, bestehend: { therapie_bereich: 'physio' }, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.deepEqual([physio.res.status, klaerung(physio.res)], ['parsed', ['START_AFTER_DEADLINE']]);
  assert.doesNotMatch(JSON.stringify([physio.zeile, physio.protokoll]), /2026-02-02/);
});
test('PATCH Physio: rechtzeitig begonnen bleibt bestätigt, dringend gilt 14 Tage; gespeichert wird dasselbe wie ohne Sitzungen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-10T09:00:00Z') });
  const opts = { ...ERGO_OPTS, bestehend: { therapie_bereich: 'physio' } };
  const blanko = { ...M75, is_blanko: true, heilmittel_feld_text: 'BLANKOVERORDNUNG', behandlungsbeginn: null };
  for (const rezept of [{ behandlungsbeginn: null }, blanko]) {
    const ohne = await speichere('patch', rezept, opts);
    const mit = await speichere('patch', rezept, { ...opts, sitzungen: erbracht('2026-01-09T09:00:00Z') });
    assert.equal(mit.res.status, ohne.res.status);
    assert.deepEqual([mit.zeile.computed, mit.zeile.behandlungsbeginn, mit.zeile.warnings], [ohne.zeile.computed, null, ohne.zeile.warnings]);
  }
  assert.equal((await speichere('patch', { behandlungsbeginn: null }, { ...opts, sitzungen: erbracht('2026-01-09T09:00:00Z') })).res.status, 'confirmed');
  const dringend = await speichere('patch', { behandlungsbeginn: null, is_dringend: true }, { ...opts, sitzungen: erbracht('2026-01-19T09:00:00Z') });
  assert.deepEqual(klaerung(dringend.res), ['START_AFTER_DEADLINE']);
  const spaet = await speichere('patch', blanko, { ...opts, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.ok(spaet.res.validation.blockers.some((/** @type {any} */ b) => b.code === 'BLANKO_BEGIN_AFTER_28D'), JSON.stringify(spaet.res.validation));
  assert.doesNotMatch(JSON.stringify([spaet.zeile, spaet.protokoll]), /2026-02-02/);
});
test('PATCH Ergo: Altsystem-Beginn gilt für die Prüfung und bleibt an der Verordnung stehen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-10T09:00:00Z') });
  const { zeile } = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: [], bestehend: { therapie_bereich: 'ergo', behandlungsbeginn: '2026-01-08', hinweise: 'Aus Altsystem übernommen am 09.02.2026. Teilweise im Altsystem erbracht: 3 Einheit(en).' } });
  assert.equal(zeile.computed.zuzahlung_eur_per_blatt, 10);
  assert.equal('behandlungsbeginn' in zeile, false);
});
test('PATCH Ergo: Sitzungen nicht ladbar → 500, nichts gespeichert', async () => {
  const { zeile } = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungsFehler: 'timeout', erwartet: 500 });
  assert.equal(zeile, undefined);
});

// ── Kreuz „LHB / BVB“ ohne Listeneintrag (P1, gkv-302 25.4) ─────────────────
const M19 = { therapiebereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', diagnosegruppe: 'SB1', icd10: 'M19.04', leitsymptomatik: '1000', frequenz: '1x pro Woche' };
const RUECKEN = { frequenz: '1x pro Woche', is_lhb_bvb: true };
for (const method of /** @type {const} */ (['post', 'patch'])) {
  test(`${method.toUpperCase()}: Kreuz ohne Listeneintrag bleibt Entwurf, ohne Kreuz bestätigt`, async () => {
    for (const [rezept, bereich] of /** @type {const} */ ([[RUECKEN, 'physio'], [{ ...M19, is_lhb_bvb: true }, 'ergo']])) {
      const opts = { geburtsdatum: '1980-03-08', bestehend: { therapie_bereich: bereich, rezept_typ: 'standard' } };
      const mit = await speichere(method, rezept, opts);
      assert.deepEqual([mit.res.status, mit.res.validation.warnings.filter((/** @type {any} */ w) => w.art === 'klaerung').map((/** @type {any} */ w) => w.code)], ['parsed', ['NOT_ON_LHB_BVB_LIST']], bereich);
      const ohne = await speichere(method, { ...rezept, is_lhb_bvb: false }, opts);
      assert.equal(ohne.res.status, 'confirmed', JSON.stringify(ohne.res.validation));
    }
  });
}
test('PATCH: Kreuz entfernt setzt rezept_typ „lhb_bvb“ bei Physio und Ergo auf „standard“', async () => {
  for (const [rezept, bereich] of /** @type {const} */ ([[RUECKEN, 'physio'], [M19, 'ergo']])) {
    const { zeile } = await speichere('patch', { ...rezept, is_lhb_bvb: false }, { bestehend: { therapie_bereich: bereich, rezept_typ: 'lhb_bvb' } });
    assert.deepEqual([zeile.rezept_typ, zeile.is_lhb_bvb], ['standard', false], bereich);
  }
});
test('PATCH: jeder andere Wert von rezept_typ bleibt unberührt', async () => {
  for (const [name, rezept, bestehend] of /** @type {Array<[string, any, any]>} */ ([
    ['Kreuz bleibt', RUECKEN, { therapie_bereich: 'physio', rezept_typ: 'lhb_bvb' }],
    ['Kreuz neu gesetzt', RUECKEN, { therapie_bereich: 'physio', rezept_typ: 'standard' }],
    ['Blanko', { ...M75, is_blanko: true, heilmittel_feld_text: 'BLANKOVERORDNUNG' }, { therapie_bereich: 'physio', rezept_typ: 'blanko' }],
    ['Blanko, Haken entfernt', {}, { therapie_bereich: 'physio', rezept_typ: 'blanko' }],
    ['Standard', {}, { therapie_bereich: 'physio', rezept_typ: 'standard' }],
    ['Podologie', PODO, { therapie_bereich: 'podo', rezept_typ: 'lhb_bvb' }],
    ['Logopädie', R13, { therapie_bereich: 'logo', rezept_typ: 'lhb_bvb' }],
  ])) {
    const { zeile } = await speichere('patch', rezept, { bestehend });
    assert.equal('rezept_typ' in zeile, false, name);
  }
});
test('PATCH nach Einreichung: 409, und die Datenbank sperrt rezept_typ und Kreuz selbst', async () => {
  const { zeile } = await speichere('patch', { is_lhb_bvb: false }, { bestehend: { therapie_bereich: 'physio', rezept_typ: 'lhb_bvb', belegnummer: 'B-1' }, erwartet: 409 });
  assert.equal(zeile, undefined);
  const schema = readFileSync(new URL('../../db/SCHEMA-RLS.sql', import.meta.url), 'utf8');
  const sperre = schema.slice(schema.indexOf('if old.belegnummer is null and old.extern_abgerechnet_am is null then'), schema.indexOf('Eingereichte Verordnung ist festgeschrieben'));
  for (const feld of ['rezept_typ', 'is_lhb_bvb', 'icd10', 'diagnosegruppe']) assert.match(sperre, new RegExp(`new\\.${feld}\\s+is distinct from old\\.${feld}`));
});
for (const method of /** @type {const} */ (['post', 'patch'])) {
  test(`${method.toUpperCase()}: Kreuz ohne lesbaren ICD, mit falscher Gruppe oder falschem Alter bleibt Entwurf, auch mit rezept_typ „standard“`, async () => {
    const hirn = { heilmittel: 'Hirnleistungstraining', heilmittel_position: '54104', icd10: 'F00.1', diagnosegruppe: 'PS4' };
    for (const [bereich, basis, alter] of /** @type {Array<[string, any, any]>} */ ([['physio', RUECKEN, { icd10: 'R26.0', diagnosegruppe: 'SO3' }], ['ergo', { ...M19, is_lhb_bvb: true }, hirn]])) {
      for (const [mehr, code] of /** @type {Array<[any, string]>} */ ([[{ icd10: '' }, 'LHB_ICD_FEHLT'], [{ icd10: null }, 'LHB_ICD_FEHLT'], [{ icd10: 'Rückenschmerz' }, 'LHB_ICD_FEHLT'],
        [{ icd10: 'G35.0' }, 'DG_MISMATCH_LHB'], [alter, 'LHB_BVB_HINWEIS']])) for (const rezept_typ of ['standard', undefined]) {
        const { res, zeile } = await speichere(method, { ...basis, ...mehr, rezept_typ }, { geburtsdatum: '1980-03-08', bestehend: { therapie_bereich: bereich, rezept_typ: 'standard' } });
        assert.deepEqual([zeile.status, klaerung(res)], ['parsed', [code]], JSON.stringify([bereich, mehr, rezept_typ]));
      }
    }
  });
}

// ── Verordnungspauschale: Stichtag 01.01.2027 (BLATTGEBUEHR_STAFFEL). Werte an b5ef5e0f gemessen ──
test('PATCH Physio, Maskenfeld leer: gespeicherte Zuzahlungswerte vor und nach dem 01.01.2027 wie bisher', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 0 });
  for (const [heute, ausstellungsdatum, beginn, pauschale] of /** @type {const} */ ([
    ['2026-12-20', '2026-12-10', '2026-12-15', 10],
    ['2026-12-31', '2026-12-10', '2026-12-31', 10],
    ['2027-01-01', '2026-12-10', '2027-01-01', 15],
    ['2027-02-10', '2027-01-04', '2027-01-12', 15],
    ['2027-02-10', '2026-12-10', '2026-12-15', 15],   // Bestand: Bei Physio zählt hier der Tag des Speicherns. Die Forderung rechnet mit dem ersten Behandlungstag.
  ])) for (const gespeichert of [null, beginn]) {
    t.mock.timers.setTime(Date.parse(`${heute}T17:00:00Z`));
    const { res, zeile } = await speichere('patch', { behandlungsbeginn: null }, { geburtsdatum: ALT_60, ausstellungsdatum,
      bestehend: { therapie_bereich: 'physio', rezept_typ: 'standard', behandlungsbeginn: gespeichert }, sitzungen: [{ status: 'done', done_at: `${beginn}T09:00:00Z` }] });
    const c = zeile.computed;
    assert.deepEqual([res.status, c.zuzahlung_required, c.zuzahlung_percent, c.zuzahlung_eur_per_blatt, zeile.zuzahlung_befreit, zeile.behandlungsbeginn],
      ['confirmed', true, 10, pauschale, false, null], JSON.stringify([heute, beginn]));
  }
});

// ── E6e Korrektur 3: Speichern an der Verordnung wählt dieselbe Aufteilung wie „Neu berechnen“ ─────
const erbrachtZeile1 = (/** @type {number} */ n) => Array.from({ length: n }, (_, i) => ({ status: 'done', booking_id: `b${i}`, heilmittel_index: 0, done_at: '2026-11-05T09:00:00Z', bookings: { start_time: '2026-11-05T09:00:00Z' } }));
const zweiHeilmittel = (/** @type {number} */ a, /** @type {number} */ b) => [{ code: '54102', bezeichnung: 'Motorisch-funktionelle Behandlung', einheiten: a, doppelbehandlung: false }, { code: '54103', bezeichnung: 'Sensomotorisch-perzeptive Behandlung', einheiten: b, doppelbehandlung: false }];
const speichereZwei = (/** @type {number} */ a, /** @type {number} */ b, /** @type {any[]} */ sitzungen, mehr = {}) => speichere('patch', { therapiebereich: 'ergotherapy', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102',
  anzahl_einheiten: a + b, heilmittel_items: zweiHeilmittel(a, b), diagnosegruppe: 'SB1', icd10: 'M19.9', behandlungsbeginn: null, ...mehr },
{ geburtsdatum: '1970-01-01', proceed: true, bestehend: { therapie_bereich: 'ergo', heilmittel_items: zweiHeilmittel(4, 12).map((it, i) => ({ ...it, einheiten_zulaessig: [3, 7][i] })) }, sitzungen });
const zulaessigeZeilen = (/** @type {any} */ r) => r.zeile.heilmittel_items.map((/** @type {any} */ it) => it.einheiten_zulaessig);

test('Speichern, Ergo: 4 + 12 auf 2 + 12 bei zwei erbrachten speichert 2 + 8, ohne Erbrachtes 1 + 9, eine passende eigene Wahl bleibt', async () => {
  const r = await speichereZwei(2, 12, erbrachtZeile1(2));
  assert.deepEqual([zulaessigeZeilen(r), r.res.hinweis, r.res.heilmittel_items.map((/** @type {any} */ it) => it.einheiten_zulaessig)], [[2, 8], '', [2, 8]]);
  assert.deepEqual(zulaessigeZeilen(await speichereZwei(2, 12, [])), [1, 9]);
  assert.deepEqual(zulaessigeZeilen(await speichereZwei(2, 12, erbrachtZeile1(1), { aufteilung: [2, 8] })), [2, 8], 'eigene Wahl bleibt');
  assert.deepEqual(zulaessigeZeilen(await speichereZwei(2, 12, erbrachtZeile1(2), { aufteilung: [1, 9] })), [2, 8], 'eigene Wahl passt nicht zum Erbrachten');
});

test('Speichern, Ergo: Passt keine Aufteilung zum Erbrachten, nennt die Antwort den Halt der Kassendatei', async () => {
  const r = await speichereZwei(3, 12, erbrachtZeile1(3));
  assert.deepEqual(zulaessigeZeilen(r), [2, 8]);
  assert.match(r.res.hinweis, /sind 3 Einheiten erbracht und höchstens 2 abrechenbar: Die Kassendatei wird anhalten/);
});

for (const method of /** @type {const} */ (['post', 'patch'])) {
  const opts = method === 'patch' ? { ...ERGO_OPTS } : { geburtsdatum: ALT_60, ausstellungsdatum: '2026-01-04' };
  test(`${method.toUpperCase()} Ergo: zahnärztliche Kassenverordnung wird abgelehnt, nichts gespeichert (E11b)`, async () => {
    const { res, zeile } = await speichere(method, { ...ERGO, verordner_art: 'zahnarzt' }, { ...opts, erwartet: 422 });
    assert.equal(res.code, 'VERORDNER_NICHT_ZULAESSIG');
    assert.equal(zeile, undefined);
  });
  test(`${method.toUpperCase()}: psychotherapeutisch und privat bleiben frei, andere Fachbereiche auch; Unbekanntes wird abgelehnt`, async () => {
    assert.equal((await speichere(method, { ...ERGO, verordner_art: 'psychotherapeut' }, opts)).zeile.verordner_art, 'psychotherapeut');
    assert.equal((await speichere(method, { ...ERGO, rezeptart: 'privat', verordner_art: 'zahnarzt' }, opts)).zeile.verordner_art, 'zahnarzt');
    assert.equal((await speichere(method, { verordner_art: 'zahnarzt' }, {})).zeile.verordner_art, 'zahnarzt');
    assert.equal('verordner_art' in (await speichere(method, {}, {})).zeile, false);
    assert.equal((await speichere(method, { ...ERGO, verordner_art: 'heilpraktiker' }, { ...opts, erwartet: 400 })).zeile, undefined);
  });
}
test('PATCH Ergo: gespeicherte zahnärztliche Angabe sperrt auch, wenn der Aufrufer sie nicht mitschickt', async () => {
  const { res } = await speichere('patch', ERGO, { ...ERGO_OPTS, bestehend: { therapie_bereich: 'ergo', verordner_art: 'zahnarzt' }, erwartet: 422 });
  assert.equal(res.code, 'VERORDNER_NICHT_ZULAESSIG');
});
