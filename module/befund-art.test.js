/**
 * E6f Punkt 2: Der Browser teilt Befunde ein wie der Server (befund-art.js). Reine Hinweise
 * öffnen keinen Dialog „Als Entwurf speichern?“.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BEFUND_ART, SERVER_CODE, befundArt } from './befund-art.js';
import { BEFUND_ART as SERVER_ART, befundArt as serverArt } from '../api-backend/ai/validators/befund-art.js';
import { validateRezept } from '../api-backend/ai/validators/validate.js';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';

const lies = (/** @type {string} */ d) => readFileSync(new URL(d, import.meta.url), 'utf8');

test('gleiche Codes, gleiche Bedingungen wie auf dem Server', () => {
  assert.deepEqual(Object.keys(BEFUND_ART).sort(), Object.keys(SERVER_ART).sort());
  const rezepte = [];
  for (const heilmittel of ['', 'KG']) for (const anzahl of [null, 0, 6]) for (const frequenz of ['', '1x pro Woche']) for (const lhbKreuz of [false, true]) {
    rezepte.push({ vo: { heilmittel, anzahl, frequenz, lhbKreuz }, rezept: { heilmittel, anzahl_einheiten: anzahl, frequenz, is_lhb_bvb: lhbKreuz } });
  }
  for (const code of Object.keys(SERVER_ART)) for (const { vo, rezept } of rezepte) {
    for (const alter_erfuellt of [true, false, null]) for (const beleg_fehlt of [true, false]) {
      const extra = { alter_erfuellt, beleg_fehlt };
      assert.equal(befundArt({ code, schwere: 'warnung', ...extra }, vo), serverArt({ code, msg: '', ...extra }, /** @type {any} */ (rezept)), JSON.stringify({ code, vo, extra }));
    }
  }
});

test('eigene Browsernamen zeigen auf vorhandene Servercodes; Unbekanntes ist Klärung', () => {
  for (const ziel of Object.values(SERVER_CODE)) assert.ok(Object.hasOwn(SERVER_ART, ziel), ziel);
  assert.equal(befundArt({ code: 'NEU', schwere: 'warnung' }, {}), 'klaerung');
  assert.equal(befundArt({ code: 'toString', schwere: 'warnung' }, {}), 'klaerung');
  assert.equal(befundArt({ code: 'NEU', schwere: 'hinweis' }, {}), 'hinweis');
  assert.equal(befundArt({ code: 'LHB_BVB_HINWEIS', schwere: 'warnung' }), 'klaerung', 'ohne Verordnung bleibt Bedingtes Klärung');
  assert.equal(befundArt({ code: 'ICD_DG_MISMATCH', schwere: 'warnung' }, {}), 'hinweis');
  assert.equal(befundArt({ code: 'ICD_DG_MISMATCH', schwere: 'blocker' }, {}), 'klaerung');
});

const ERGO = regelnFuerBereich('ergotherapie', ['EN1', 'SB1'].map(code => (
  { code, label: code, hoechstmenge: 10, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_ranges: [] })));
const zeile = (/** @type {Record<string, any>} */ ueber = {}) => ({
  therapie_bereich: 'ergo', diagnosegruppe: 'EN1', leitsymptomatik: '1000', icd10: 'I69.4', is_lhb_bvb: false,
  heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', anzahl_einheiten: 10, frequenz: '1-2x wöchentlich',
  ausstellungsdatum: '2026-12-01', behandlungsbeginn: null, versichertennummer: 'A123456780', krankenkasse_ik: '101575519',
  doctor_lanr: '123456601', doctor_bsnr: '987654321', rezeptart: 'kassen', leads: { geburtsdatum: '1950-05-05' }, ...ueber });
const pruefe = (/** @type {any} */ row) => pruefeVerordnung(voAusGespeicherterVerordnung(row), ERGO, { heute: '2026-12-10' }).befunde;
const klaerungen = (/** @type {any} */ row) => pruefe(row).filter((/** @type {any} */ b) => b.art !== 'hinweis').map((/** @type {any} */ b) => b.code);

test('Ergo I69.4: Bedingung der Diagnoseliste bleibt sichtbar, ist aber kein Entwurfsgrund', () => {
  const lhb = pruefe(zeile()).find((/** @type {any} */ b) => b.code === 'LHB_BVB_HINWEIS');
  assert.equal(lhb?.art, 'hinweis');
  assert.deepEqual(klaerungen(zeile()), []);
});

test('unzulässiges Heilmittel bleibt Entwurfsgrund', () => {
  const row = zeile({ diagnosegruppe: 'SB1', icd10: 'M54.5', heilmittel: 'Hirnleistungstraining', heilmittel_position: '54104' });
  assert.deepEqual(klaerungen(row), ['HM_NICHT_ZULAESSIG']);
});

test('LHB-Kreuz: Browser und Server teilen den Bedingungstext gleich ein', () => {
  const faelle = [
    ['I69.4', {}], ['I69.4', { is_lhb_bvb: true }],
    ['F84.0', {}], ['F84.0', { is_lhb_bvb: true }], ['F84.0', { is_lhb_bvb: true, leads: { geburtsdatum: '' } }],
    ['M47.0', { is_lhb_bvb: true }], ['M47.0', { is_lhb_bvb: true, icd10_2: 'G99.2' }],
    ['M24.41', {}], ['M24.41', { is_lhb_bvb: true }], ['M24.41', { is_lhb_bvb: true, icd10_2: 'Z98.88' }],
  ];
  for (const [icd10, ueber] of /** @type {[string, any][]} */ (faelle)) {
    const row = zeile({ icd10, ...ueber });
    const art = (/** @type {any[]} */ liste) => liste.filter(b => b.code === 'LHB_BVB_HINWEIS').map(b => b.art);
    const server = validateRezept(/** @type {any} */ ({ ...row, patient_geburtsdatum: row.leads.geburtsdatum }));
    assert.deepEqual(art(pruefe(row)), art(server.warnings), `${icd10} ${JSON.stringify(ueber)}`);
  }
});

test('Maske: gelesen wird das LHB-Kreuz, und nur Klärungen führen in den Entwurfsdialog', () => {
  assert.match(lies('verordnung-pruefen-knopf.js'), /lhbKreuz:\s*haken\('rzLhbBvb'\)/);
  const save = lies('../dashboard.js').split('async function saveRezept() {')[1].split('\n}\n')[0];
  assert.match(save, /pruefung\.befunde\.filter\(b => b\.art !== 'hinweis'\)/);
});
