// Echte Speicherrouten (POST confirm, PATCH) mit echtem Validator: Hinweise machen
// eine Verordnung nicht zum Entwurf. Nur Datenbank und Arztregister sind ersetzt.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validiereBarcodeErfassung, computedMitErfassung } from './rezept-erfassung.js';
import { heilmittelPositionAufloesen, ersatzBereichLaden, ergoSperreBeimSpeichern, kartenIkNormalisieren, artFelderAusRezept,
  rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt, entlassFelderAusRezept, behandlungsbeginnFuerPatch, entwurfStand, pruefungNachArt,
  ermittleGueltigBis, therapieBereichAusRezept } from './rezept-felder.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { istPraxisPfad } from './storage-pfad.js';
import { normalisiereGeschlecht } from './geschlecht.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { validateRezept } from '../ai/validators/validate.js';
import { rezeptEingabe } from '../ai/validators/rezept-eingabe.js';
import { abgeleiteterBeginn, ohneAbgeleitetenBeginn } from './behandlungsbeginn.js';

const source = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const ROUTEN = { post: '/api/rezept/confirm', patch: '/api/rezept/:id' };

/** @param {'post'|'patch'} method @param {Record<string, any>} rezept @param {{ geburtsdatum?: string | null, proceed?: boolean, validator?: (input: any) => any, sitzungen?: any[], sitzungsFehler?: string, bestehend?: Record<string, any>, ausstellungsdatum?: string, erwartet?: number }} [opts] */
async function speichere(method, rezept, { geburtsdatum = '2016-03-08', proceed = false, validator = validateRezept, sitzungen = [], sitzungsFehler = '', bestehend = {}, ausstellungsdatum = '2026-11-02', erwartet = 200 } = {}) {
  /** @type {Record<string, any>[]} */
  const geschrieben = [];
  /** @type {Record<string, any> | null} */
  let protokoll = null;
  const supabase = { from(/** @type {string} */ table) {
    let operation = 'select';
    /** @type {any} */
    const chain = {
      select() { return chain; }, eq() { return chain; }, or() { return chain; }, in() { return chain; }, limit() { return chain; },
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
        return Promise.resolve({ data: antwort, error: null }).then(ok, nein);
      },
    };
    return chain;
  } };
  const bindings = {
    supabase, istPraxisPfad, validiereBarcodeErfassung, computedMitErfassung, heilmittelPositionAufloesen, ersatzBereichLaden,
    kartenIkNormalisieren, artFelderAusRezept, rezeptartWechselPruefen, bgFelderAusRezept, bgAenderungGesperrt,
    entlassFelderAusRezept, behandlungsbeginnFuerPatch, ermittleGueltigBis, therapieBereichAusRezept, statusAusAbrechnungStatus,
    normalisiereGeschlecht, pruefeHeilmittelItems, entwurfStand, pruefungNachArt, rezeptEingabe, ergoSperreBeimSpeichern, abgeleiteterBeginn, ohneAbgeleitetenBeginn, validateRezept: validator,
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
    patient_neu: true, proceed_anyway: proceed, parsed: {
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
  ['R13.0+SC, 80 Jahre, 30 Einheiten', R13, { geburtsdatum: ALT_80 }, 'confirmed', []],
  ['R13.0+SC, Tag vor dem 70. Geburtstag', R13, { geburtsdatum: '1956-11-03' }, 'parsed', ['LHB_BVB_ALTER']],
  ['R13.0+SC, am 70. Geburtstag', R13, { geburtsdatum: '1956-11-02' }, 'confirmed', []],
  ['R13.0+SC, Tag nach dem 70. Geburtstag', R13, { geburtsdatum: '1956-11-01' }, 'confirmed', []],
  ['F80.1+SP1, 6 Jahre, 30 Einheiten', F80, { geburtsdatum: KIND_6 }, 'confirmed', []],
  ['F80.1+SP1, 13 Jahre, 30 Einheiten', F80, { geburtsdatum: KIND_13 }, 'parsed', ['LHB_BVB_ALTER']],
  ['F80.1+SP1, 13 Jahre, 10 Einheiten', { ...F80, anzahl_einheiten: 10 }, { geburtsdatum: KIND_13 }, 'confirmed', []],
  ['F80.1+SP1, Tag vor dem 12. Geburtstag', F80, { geburtsdatum: '2014-11-03' }, 'confirmed', []],
  ['F80.1+SP1, am 12. Geburtstag', F80, { geburtsdatum: '2014-11-02' }, 'parsed', ['LHB_BVB_ALTER']],
  ['F80.1+SP1, Tag nach dem 12. Geburtstag', F80, { geburtsdatum: '2014-11-01' }, 'parsed', ['LHB_BVB_ALTER']],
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

  const altsystem = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: [], bestehend: { therapie_bereich: 'ergo', behandlungsbeginn: '2026-02-02', hinweise: 'Aus Altsystem übernommen' } });
  assert.deepEqual(klaerung(altsystem.res), ['START_AFTER_DEADLINE']);
  assert.match(altsystem.protokoll.result.warnings.find((/** @type {any} */ w) => w.code === 'START_AFTER_DEADLINE').msg, /2026-02-02/);
});
test('PATCH Logo wie Ergo; Physio liest keine Sitzungen', async () => {
  const LOGO = { ...R13, anzahl_einheiten: 10, behandlungsbeginn: null };
  const logo = await speichere('patch', LOGO, { ...ERGO_OPTS, bestehend: { therapie_bereich: 'stimme' }, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.deepEqual(klaerung(logo.res), ['START_AFTER_DEADLINE']);
  const physio = await speichere('patch', { behandlungsbeginn: null }, { ...ERGO_OPTS, bestehend: { therapie_bereich: 'physio' }, sitzungen: erbracht('2026-02-02T09:00:00Z') });
  assert.deepEqual(klaerung(physio.res), []);
});
test('PATCH Ergo: Altsystem-Beginn gilt für die Prüfung und bleibt an der Verordnung stehen', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-10T09:00:00Z') });
  const { zeile } = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungen: [], bestehend: { therapie_bereich: 'ergo', behandlungsbeginn: '2026-01-08', hinweise: 'Aus Altsystem übernommen' } });
  assert.equal(zeile.computed.zuzahlung_eur_per_blatt, 10);
  assert.equal('behandlungsbeginn' in zeile, false);
});
test('PATCH Ergo: Sitzungen nicht ladbar → 500, nichts gespeichert', async () => {
  const { zeile } = await speichere('patch', ERGO, { ...ERGO_OPTS, sitzungsFehler: 'timeout', erwartet: 500 });
  assert.equal(zeile, undefined);
});
