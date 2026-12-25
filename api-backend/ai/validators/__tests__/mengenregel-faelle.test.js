// Beispielfälle der Mengenregel bei LHB/BVB (gkv-302, 24.12.2026, Abschnitt 24.1 bis 24.5), wörtlich.
// Jeder Fall geht durch den Regelmotor und durch die Entscheidung bestätigt oder Entwurf.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRezept } from '../validate.js';
import { entwurfStand } from '../../../lib/rezept-felder.js';

const basis = { ausstellungsdatum: '2026-12-14', behandlungsbeginn: '2026-12-16', patient_geburtsdatum: '1980-01-01' };
const ZN = { icd10: 'G35.0', diagnosegruppe: 'ZN', heilmittel: 'KG-ZNS', therapie_bereich: 'physiotherapie' };
const WS = { icd10: 'M51.1', diagnosegruppe: 'WS', heilmittel: 'KG', therapie_bereich: 'physiotherapie', frequenz: '2x pro Woche' };
const G35_WS = { ...ZN, diagnosegruppe: 'WS', heilmittel: 'KG', frequenz: '2x pro Woche' };
const SP5 = { icd10: 'I69.3', diagnosegruppe: 'SP5', heilmittel: 'Sprachtherapie 45', therapie_bereich: 'stimme' };
const PS4 = {
  icd10: 'F00.1', diagnosegruppe: 'PS4', heilmittel: 'Hirnleistungstraining', heilmittel_position: '54104',
  leitsymptomatik: '1000', therapie_bereich: 'ergotherapie', patient_geburtsdatum: '1950-06-01',
};

/**
 * @typedef {{ klaerung?: string[], hinweis?: string[], text?: RegExp }} Soll  Codes je Art; ohne Klärung ist die Verordnung bestätigt
 * @type {Array<[string, Record<string, unknown>, Soll]>}
 */
const FAELLE = [
  // 24.1
  ['Physio G35.0, ZN, 12 Einheiten, „täglich“', { ...ZN, anzahl_einheiten: 12, frequenz: 'täglich' }, {}],
  ['Physio G35.0, ZN, 12 Einheiten, „alle 2 Wochen“', { ...ZN, anzahl_einheiten: 12, frequenz: 'alle 2 Wochen' },
    { klaerung: ['OVER_12_WEEKS_HEURISTIC'], text: /höchstens 10 abrechenbar/ }],
  ['Physio G35.0, ZN, 12 Einheiten, „nach Bedarf“', { ...ZN, anzahl_einheiten: 12, frequenz: 'nach Bedarf' },
    { klaerung: ['OVER_12_WEEKS_HEURISTIC'], text: /nicht lesbar\. .*Bitte Frequenz nachtragen/ }],
  ['… mit „1x pro Woche“ bestätigt', { ...ZN, anzahl_einheiten: 12, frequenz: '1x pro Woche' }, {}],
  // 24.2
  ['Logo I69.3, SP5, 20 Einheiten, „1x pro Woche“', { ...SP5, anzahl_einheiten: 20, frequenz: '1x pro Woche' },
    { klaerung: ['OVER_12_WEEKS_HEURISTIC'], hinweis: ['LHB_BVB_HINWEIS'], text: /höchstens 12 abrechenbar/ }],
  ['Logo I69.3, SP5, 10 Einheiten, „alle 2 Wochen“', { ...SP5, anzahl_einheiten: 10, frequenz: 'alle 2 Wochen' },
    { klaerung: ['OVER_12_WEEKS_HEURISTIC'], hinweis: ['LHB_BVB_HINWEIS'], text: /höchstens 6 abrechenbar/ }],
  ['Ergo F00.1, PS4, 76 Jahre, 10 Einheiten, „alle 2 Wochen“', { ...PS4, anzahl_einheiten: 10, frequenz: 'alle 2 Wochen' },
    { hinweis: ['LHB_BVB_HINWEIS'] }],
  // 24.3
  ['Physio G35.0, ZN, 36 Einheiten, leer', { ...ZN, anzahl_einheiten: 36, frequenz: '' }, {}],
  ['Physio G35.0, ZN, 40 Einheiten, leer', { ...ZN, anzahl_einheiten: 40, frequenz: '' },
    { klaerung: ['OVER_12_WEEKS_HEURISTIC'], text: /^Es ist keine Frequenz angegeben\. Dann gilt die Empfehlung des Heilmittelkatalogs\. .*höchstens 36 abrechenbar/ }],
  ['Logo I69.3, SP5, 40 Einheiten, leer', { ...SP5, anzahl_einheiten: 40, frequenz: '' },
    { klaerung: ['OVER_12_WEEKS_HEURISTIC'], hinweis: ['LHB_BVB_HINWEIS'], text: /höchstens 36 abrechenbar/ }],
  // 24.4
  ['M51.1 ohne G55.1, 6 Einheiten, Kreuz', { ...WS, anzahl_einheiten: 6, is_lhb_bvb: true },
    { klaerung: ['LHB_BVB_HINWEIS'], text: /zweite Diagnose der Verordnung nachtragen.*Kreuz entfernen/ }],
  ['M51.1 mit G55.1, 18 Einheiten, Kreuz', { ...WS, icd10_2: 'G55.1', anzahl_einheiten: 18, is_lhb_bvb: true },
    { hinweis: ['LHB_BVB_HINWEIS'], text: /Akutereignis/ }],
  ['M51.1 ohne G55.1, 6 Einheiten, kein Kreuz', { ...WS, anzahl_einheiten: 6 }, { hinweis: ['LHB_BVB_HINWEIS'] }],
  // 24.5
  ['G35.0, Gruppe WS, 6 Einheiten, kein Kreuz', { ...G35_WS, anzahl_einheiten: 6 }, { hinweis: ['DG_MISMATCH_LHB'] }],
  ['G35.0, Gruppe WS, 12 Einheiten, kein Kreuz', { ...G35_WS, anzahl_einheiten: 12 },
    { klaerung: ['OVER_HOECHSTMENGE'], hinweis: ['DG_MISMATCH_LHB'], text: /Regelhöchstmenge bei 6 / }],
  ['G35.0, Gruppe WS, 6 Einheiten, Kreuz', { ...G35_WS, anzahl_einheiten: 6, is_lhb_bvb: true },
    { klaerung: ['DG_MISMATCH_LHB'] }],
];

for (const [titel, rezept, { klaerung = [], hinweis = [], text }] of FAELLE) {
  test(`Abschnitt 24: ${titel} → ${klaerung.length ? 'Klärung' : 'bestätigt'}`, () => {
    const validation = validateRezept(/** @type {any} */ ({ ...basis, ...rezept }));
    const codes = (/** @type {string} */ art) => validation.warnings.filter(w => w.art === art).map(w => w.code).sort();
    assert.deepEqual(validation.blockers, []);
    assert.deepEqual([codes('klaerung'), codes('hinweis')], [klaerung, hinweis], JSON.stringify(validation.warnings));
    if (text) assert.match(validation.warnings.map(w => w.msg).join('\n'), text);
    const stand = entwurfStand({ proceedAnyway: false, validation });
    assert.equal(stand.entwurf, klaerung.length > 0);
    assert.equal(stand.gruende.length > 0, klaerung.length > 0);
  });
}
