import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRezept } from '../ai/validators/validate.js';
import { mitBefundArt } from '../ai/validators/befund-art.js';
import { entwurfStand } from './rezept-felder.js';
import { run as rezeptValidate } from '../ai/tasks/rezept-validate.js';
import { sitzungenProWoche } from '../../module/frequenz-pruefung.js';
import { parseMuster13Text } from '../../module/rezept-text-scan.js';

const brauchtKlaerung = (/** @type {any} */ validation, /** @type {any} */ rezept) => entwurfStand({ validation: mitBefundArt(validation, rezept) }).entwurf;
const basis = {
  icd10: 'G80.0', diagnosegruppe: 'ZN', heilmittel: 'KG-ZNS', anzahl_einheiten: 20,
  ausstellungsdatum: '2026-11-02', behandlungsbeginn: '2026-11-05', patient_geburtsdatum: '1980-01-01',
};
const pruefe = (/** @type {Record<string, any>} */ abweichung) => {
  const eingabe = { ...basis, ...abweichung };
  const v = mitBefundArt(validateRezept(eingabe), eingabe);
  return { v, klaerung: brauchtKlaerung(v, eingabe), codes: v.warnings.map(w => w.code) };
};

const WOECHENTLICH = /** @type {const} */ ([
  ['2x wöchentlich', 2], ['1-2x wöchentl.', 2], ['1–2x wöch.', 2], ['2× pro Woche', 2], ['2x/W', 2],
  ['2/Woche', 2], ['2 mal pro Woche', 2], ['1-2x wtl.', 2], ['1x, ggf. 2x wöchentlich', 2],
  ['1x wöchentlich, ggf. 2x wöchentlich', 2], ['1-3x pro Woche', 3],
]);
for (const [text, n] of WOECHENTLICH) {
  test(`Frequenz „${text}“ zählt als ${n} je Woche, Server wie Browser`, () => {
    assert.equal(sitzungenProWoche(text), n);
    const zuViel = pruefe({ frequenz: text, anzahl_einheiten: 12 * n + 1 });
    assert.equal(zuViel.v.warnings.find(w => w.code === 'OVER_12_WEEKS_HEURISTIC')?.heuristic_max, 12 * n);
    assert.ok(!pruefe({ frequenz: text, anzahl_einheiten: 12 * n }).codes.includes('OVER_12_WEEKS_HEURISTIC'));
  });
}
// Regel-Höchstmenge ZN: 10. Darunter sinkt die Grenze bei Physio nicht.
for (const [text, max] of /** @type {const} */ ([['Täglich', 60], ['werktäglich', 60], ['2x täglich', 120], ['1x alle 2 Wochen', 10], ['1x 14-tägig', 10], ['1x monatlich', 10], ['jede 2. Woche', 10]])) {
  test(`Frequenz „${text}“ wird gerechnet: ${max} Einheiten in 12 Wochen`, () => {
    assert.equal(pruefe({ frequenz: text }).v.computed.max_sessions_heuristic, max);
    assert.equal(pruefe({ frequenz: text, anzahl_einheiten: max }).klaerung, false);
    assert.ok(pruefe({ frequenz: text, anzahl_einheiten: max + 1 }).klaerung);
  });
}
for (const text of ['1,5x pro Woche', '1.5x pro Woche', '1-2', 'für 12 Wochen', 'nach Bedarf', 'täglich 2x pro Woche']) {
  test(`Frequenz „${text}“ ist nicht lesbar, kein Rechenwert`, () => {
    const w = pruefe({ frequenz: text }).v.warnings.find(x => x.code === 'OVER_12_WEEKS_HEURISTIC');
    assert.equal(w?.heuristic_max, null);
  });
}

test('Textscan reicht die Einheit der Frequenz mit, ohne Einheit bleibt sie „1-2“', () => {
  const vorlage = (/** @type {string} */ f) => `Heilmittelverordnung · Muster 13\nHeilmittel\nDiagnosegruppe DF ICD-10 E11.74\nAusgestellt am 07.10.2026\nFrequenz ${f}`;
  for (const [ein, aus] of [['1-2', '1-2'], ['2x wöchentlich', '2x wöchentlich'], ['1-2 x pro Woche', '1-2 x pro Woche'], ['1x alle 2 Wochen', '1x alle 2 Wochen']]) {
    assert.equal(parseMuster13Text(vorlage(ein))?.rezept.frequenz, aus, ein);
  }
});

const M47 = { icd10: 'M47.0-', diagnosegruppe: 'WS', heilmittel: 'KG', anzahl_einheiten: 12, frequenz: '2x pro Woche' };
for (const icd10_2 of ['G99.2', 'G992', 'g 99.2', 'G99.2*', 'G99.2-', 'G99.2†', 'G99.2 G', 'G99.2G', 'G99.2!', 'M54.5, G99.2']) {
  test(`zweiter ICD „${icd10_2}“ erfüllt die Bedingung`, () => {
    assert.ok(!pruefe({ ...M47, icd10_2 }).codes.includes('OVER_HOECHSTMENGE'));
  });
}
for (const icd10_2 of ['G99.29', 'ohne G99.2', 'kein G992', 'G99', '', null]) {
  test(`zweiter ICD „${icd10_2}“ erfüllt die Bedingung nicht`, () => {
    assert.ok(pruefe({ ...M47, icd10_2 }).codes.includes('OVER_HOECHSTMENGE'));
  });
}

test('Haupt-ICD ohne Punkt wird bei Logopädie auf der Liste gefunden', () => {
  const logo = { diagnosegruppe: 'SP1', heilmittel: 'Sprachtherapie 45', anzahl_einheiten: 30, frequenz: '3x pro Woche', patient_geburtsdatum: '2020-01-01' };
  const punkt = pruefe({ ...logo, icd10: 'F80.1' });
  const ohne = pruefe({ ...logo, icd10: 'F801' });
  assert.deepEqual(ohne.codes, punkt.codes);
  assert.equal(ohne.v.engine, 'lhb_bvb');
});

test('LHB-Kreuz ohne Geburtsdatum bei Altersbedingung: Klärung auch unter der Regelmenge', () => {
  const r = pruefe({ icd10: 'F80.1', diagnosegruppe: 'SP1', heilmittel: 'Sprachtherapie 45', anzahl_einheiten: 10, frequenz: '1x pro Woche', patient_geburtsdatum: null, is_lhb_bvb: true });
  assert.ok(r.klaerung);
  assert.match(r.v.warnings.find(w => w.code === 'LHB_BVB_HINWEIS')?.msg || '', /Geburtsdatum eintragen/);
});
test('LHB-Kreuz ohne zweiten ICD: Klärung auch unter der Regelmenge, mit den Wegen', () => {
  const r = pruefe({ ...M47, anzahl_einheiten: 6, is_lhb_bvb: true });
  assert.ok(r.klaerung);
  const w = r.v.warnings.find(x => r.v.warnings && x.code === 'LHB_BVB_HINWEIS');
  assert.match(w?.msg || '', /zweite Diagnose der Verordnung nachtragen, falls sie dort steht, sonst Kreuz entfernen oder Genehmigung eintragen/);
  assert.equal(w?.art, 'klaerung');
});
test('ohne Kreuz bleibt beides wie bisher bestätigt', () => {
  assert.ok(!pruefe({ ...M47, anzahl_einheiten: 6 }).klaerung);
  assert.ok(!pruefe({ icd10: 'F80.1', diagnosegruppe: 'SP1', heilmittel: 'Sprachtherapie 45', anzahl_einheiten: 10, frequenz: '1x pro Woche', patient_geburtsdatum: null }).klaerung);
});

for (const icd10 of ['M40.0-', 'M41.2-']) {
  test(`${icd10} „bei Erwachsenen“: Kind über der Regelmenge ohne Anspruch`, () => {
    const eingabe = { icd10, diagnosegruppe: 'WS', heilmittel: 'KG', anzahl_einheiten: 12, frequenz: '2x pro Woche' };
    assert.ok(pruefe({ ...eingabe, patient_geburtsdatum: '2014-01-01' }).codes.includes('LHB_BVB_ALTER'));
    assert.ok(!pruefe({ ...eingabe, patient_geburtsdatum: '1980-01-01' }).codes.some(c => c === 'LHB_BVB_ALTER' || c === 'OVER_HOECHSTMENGE'));
  });
}

test('mitBefundArt rechnet art selbst und übernimmt nie ein mitgeliefertes', () => {
  const v = mitBefundArt({ ok: true, warnings: [{ code: 'OVER_HOECHSTMENGE', msg: 'x', art: 'hinweis' }], blockers: [], computed: {}, engine: 'standard' });
  assert.equal(v.warnings[0].art, 'klaerung');
  assert.ok(brauchtKlaerung(v));
});
test('KI-Aufgabe rezept-validate liefert dieselbe Einteilung', async () => {
  const eingabe = { ...basis, anzahl_einheiten: 40, frequenz: '1x pro Woche' };
  const r = await rezeptValidate(eingabe);
  assert.ok(r.warnings.length);
  assert.deepEqual(r.warnings.map(w => w.art), mitBefundArt(validateRezept(eingabe), eingabe).warnings.map(w => w.art));
});
