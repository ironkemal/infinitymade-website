// Echte Speicherrouten (POST confirm, PATCH) mit echtem Validator: Hinweise machen
// eine Verordnung nicht zum Entwurf. Nur Datenbank und Arztregister sind ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validiereBarcodeErfassung, computedMitErfassung } from './rezept-erfassung.js';
import { heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
  rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, entwurfStand, pruefungNachArt, standVeraltet,
  ermittleGueltigBis, therapieBereichAusRezept } from './rezept-felder.js';
import { itemsMitDeckel, itemsNachAenderung } from './mengendeckel.js';
import { mitLogoZeiten } from './logo-eingabe.js';
import { mitGespeicherterBestaetigung } from './mengen-klaerung.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { istPraxisPfad } from './storage-pfad.js';
import { normalisiereGeschlecht } from './geschlecht.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const ROUTEN = { post: '/api/rezept/confirm', patch: '/api/rezept/:id' };

/** @param {'post'|'patch'} method @param {Record<string, any>} rezept @param {{ geburtsdatum?: string | null, proceed?: boolean, validator?: (input: any) => any }} [opts] */
async function speichere(method, rezept, { geburtsdatum = '2016-03-08', proceed = false, validator = validateRezept } = {}) {
  /** @type {Record<string, any>[]} */
  const geschrieben = [];
  /** @type {Record<string, any> | null} */
  let protokoll = null;
  const supabase = { from(/** @type {string} */ table) {
    let operation = 'select';
    /** @type {any} */
    const chain = {
      select() { return chain; }, eq() { return chain; }, or() { return chain; }, in() { return chain; }, limit() { return chain; }, order() { return chain; },
      ilike() { return chain; }, single() { return chain; }, maybeSingle() { return chain; },
      insert(/** @type {any} */ v) { operation = 'insert'; if (table === 'prescriptions') geschrieben.push(v); if (table === 'prescription_validations') protokoll = v; return chain; },
      update(/** @type {any} */ v) { operation = 'update'; if (table === 'prescriptions') geschrieben.push(v); return chain; },
      then(/** @type {any} */ ok, /** @type {any} */ nein) {
        let data = { id: 'synthetic' };
        /** @type {any} */
        let antwort = data;
        if (table === 'prescriptions' && operation === 'select') antwort = { id: 'synthetic', owner_id: 'tenant', status: 'parsed' };
        else if (table === 'prescriptions' && operation === 'update') antwort = [data];
        else if (table === 'prescription_validations' && operation === 'select') antwort = null;
        return Promise.resolve({ data: antwort, error: null }).then(ok, nein);
      },
    };
    return chain;
  } };
  const bindings = {
    supabase, istPraxisPfad, validiereBarcodeErfassung, computedMitErfassung, heilmittelPositionAufloesen, ersatzBereichLaden,
    kartenIkNormalisieren, artFelderAusRezept, rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt,
    entlassFelderAusRezept, behandlungsbeginnFuerPatch, ermittleGueltigBis, therapieBereichAusRezept, statusAusAbrechnungStatus,
    normalisiereGeschlecht, pruefeHeilmittelItems, entwurfStand, pruefungNachArt, standVeraltet, rezeptEingabe, ergoSperreBeimSpeichern, itemsMitDeckel, itemsNachAenderung, mitGespeicherterBestaetigung, mitLogoZeiten, validateRezept: validator,
    kostentraegerIkAufloesen: async () => null,
    resolveOrCreateArzt: async () => ({ id: 'synthetic-doctor' }),
    console: { error: (/** @type {unknown[]} */ ...a) => assert.fail(String(a[1] ?? a[0])) },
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
    patient_neu: true, proceed_anyway: proceed, parsed: {
      patient: { first_name: 'Synthetic', last_name: 'Fixture', geburtsdatum },
      arzt: { ausstellungsdatum: '2026-11-02' },
      rezept: { therapiebereich: 'physiotherapy', heilmittel: 'KG', anzahl_einheiten: 6, diagnosegruppe: 'WS',
        icd10: 'M54.5', behandlungsbeginn: '2026-11-05', ...rezept },
    } } }, res);
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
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

// ── Logopädie: mehrere Behandlungszeiten (S3) ───────────────────────────────

const LOGO = { therapiebereich: 'logo', heilmittel: 'Sprachtherapie', icd10: 'R47.8', diagnosegruppe: 'SP1', frequenz: '1-3x wöchentlich', leitsymptomatik: ['a'] };
const logoZeilen = (/** @type {[string | null, number][]} */ ...z) => z.map(([code, einheiten]) => ({ code, einheiten, doppelbehandlung: false }));

for (const method of /** @type {const} */ (['post', 'patch'])) {
  const name = method.toUpperCase();
  test(`Fall 01, 03, 10 ${name}: zwei Behandlungszeiten werden bestätigt gespeichert, der Kopf trägt die erste`, async () => {
    const { res, zeile } = await speichere(method, { ...LOGO, heilmittel_items: logoZeilen(['33102', 5], ['33103', 5]), anzahl_einheiten: 10 }, { geburtsdatum: ALT_60 });
    assert.equal(res.status, 'confirmed', JSON.stringify(res.validation.warnings));
    assert.deepEqual(zeile.heilmittel_items.map((/** @type {any} */ i) => [i.code, i.einheiten]), [['33102', 5], ['33103', 5]]);
    assert.deepEqual([zeile.heilmittel_position, zeile.anzahl_einheiten, zeile.vorrangig_einheiten], ['33102', 10, 5]);
  });
  test(`Fall 06 ${name}: ergänzendes Heilmittel wird gespeichert, bleibt aber Entwurf`, async () => {
    const { res, zeile } = await speichere(method, { ...LOGO, heilmittel_position: '33103', anzahl_einheiten: 10, ergaenzendes_heilmittel: 'Wärme' }, { geburtsdatum: ALT_60 });
    assert.equal(res.status, 'parsed');
    assert.equal(zeile.ergaenzendes_heilmittel, 'Wärme');
    assert.ok(zeile.warnings.some((/** @type {any} */ w) => w.code === 'HM_ERGAENZEND_NICHT_ZULAESSIG'));
  });
  test(`Fall 09 ${name}: Einzel ohne Zeit wird mit Marke bestätigt, aus einer Altdatei bleibt es Entwurf`, async () => {
    const ohne = { ...LOGO, anzahl_einheiten: 10 };
    const maske = await speichere(method, ohne, { geburtsdatum: ALT_60 });
    assert.deepEqual([maske.res.status, maske.zeile.heilmittel_position, maske.zeile.heilmittel_items?.[0]?.minuten_angenommen], ['confirmed', '33102', true]);
    const datei = await speichere(method, { ...ohne, aus_import: true }, { geburtsdatum: ALT_60 });
    assert.deepEqual([datei.res.status, datei.zeile.heilmittel_position], ['parsed', '33102']);
  });
  test(`Fall 09 ${name}: Gruppe ohne Zeit bleibt Entwurf ohne Position`, async () => {
    const { res, zeile } = await speichere(method, { ...LOGO, heilmittel: 'Sprachtherapie Gruppe', anzahl_einheiten: 10 }, { geburtsdatum: ALT_60 });
    assert.deepEqual([res.status, zeile.heilmittel_position], ['parsed', null]);
  });
}
