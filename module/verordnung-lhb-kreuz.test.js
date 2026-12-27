// Kreuz „LHB / BVB“ ohne Listeneintrag: Browser und Server melden dasselbe, für Physio und Ergo. Erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateRezept } from '../api-backend/ai/validators/validate.js';
import * as serverRegeln from '../api-backend/ai/validators/katalogRules.js';
import { entwurfStand, pruefungNachArt } from '../api-backend/lib/rezept-felder.js';
import { haltBeiKreuzOhneAnspruch } from '../api-backend/billing/codes/lhb-anspruch.js';
import * as browserRegeln from './katalog-regeln.js';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';

const CODE = 'NOT_ON_LHB_BVB_LIST';
const zeilen = (/** @type {Record<string, number>} */ g) => Object.entries(g).map(([code, hoechstmenge]) => ({ code, label: code, hoechstmenge, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_ranges: [] }));
const REGELN = /** @type {Record<string, any>} */ ({
  physiotherapy: regelnFuerBereich('physiotherapy', zeilen({ WS: 6, ZN: 10, EX: 6, SO3: 6 })),
  ergotherapie: regelnFuerBereich('ergotherapie', zeilen({ SB1: 10, EN1: 10, EN2: 10, PS4: 10 })),
  logopaedie: regelnFuerBereich('logopaedie', zeilen({ ST1: 10 })),
  podologie: regelnFuerBereich('podologie', zeilen({ DF: 6 })),
});
const VO = { leitsymptomatik: '1000', leitsymptomatikFreitext: '', heilmittelItems: null, ergaenzendesHeilmittel: '', ergaenzendEinheiten: null, anzahl: 6, frequenz: '1x wöchentlich',
  ausstellungsdatum: '2026-12-14', behandlungsbeginn: '', geburtsdatum: '1980-05-05', versichertennummer: 'A123456780', kasseIk: '101575519', arztLanr: '123456601', arztBsnr: '987654321',
  rezeptart: 'gkv', blanko: false, lhbKreuz: true };
const PHYSIO = { ...VO, bereich: 'physiotherapy', diagnosegruppe: 'WS', icd: 'M54.5', heilmittel: 'KG', heilmittelPosition: '20501' };
const ERGO = { ...VO, bereich: 'ergotherapie', diagnosegruppe: 'SB1', icd: 'M19.04', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittelPosition: '54102' };
const LOGO = { ...VO, bereich: 'logopaedie', diagnosegruppe: 'ST1', icd: 'R49.0', heilmittel: 'Stimmtherapie', heilmittelPosition: '33102' };
const PODO = { ...VO, bereich: 'podologie', diagnosegruppe: 'DF', icd: 'E11.74', heilmittel: 'Hornhautabtragung', heilmittelPosition: '78010' };

/** @param {any} vo */
function beide(vo) {
  const browser = pruefeVerordnung(vo, REGELN[vo.bereich], { heute: '2026-12-15' }).befunde.filter((/** @type {any} */ b) => b.code === CODE);
  const roh = validateRezept({ icd10: vo.icd, diagnosegruppe: vo.diagnosegruppe, therapie_bereich: vo.bereich, heilmittel: vo.heilmittel, heilmittel_position: vo.heilmittelPosition,
    leitsymptomatik: vo.leitsymptomatik, anzahl_einheiten: vo.anzahl, frequenz: vo.frequenz, ausstellungsdatum: vo.ausstellungsdatum, patient_geburtsdatum: vo.geburtsdatum,
    is_blanko: vo.blanko, is_lhb_bvb: vo.lhbKreuz });
  const v = pruefungNachArt(roh, { rezeptart: vo.rezeptart === 'gkv' ? 'kassen' : vo.rezeptart, anzahl: vo.anzahl });
  const server = [...v.blockers, ...v.warnings].filter((/** @type {any} */ b) => b.code === CODE);
  assert.deepEqual(browser.map((/** @type {any} */ b) => [b.text, b.art]), server.map((/** @type {any} */ b) => [b.msg, b.art]), `Browser ≠ Server: ${JSON.stringify(vo)}`);
  return browser;
}

test('Physio und Ergo: Kreuz ohne Listeneintrag ist eine Klärung, unter und über der Höchstmenge', () => {
  const TEXT = browserRegeln.LHB_NICHT_AUF_LISTE;
  assert.ok(TEXT);
  assert.equal(TEXT, serverRegeln.LHB_NICHT_AUF_LISTE);
  for (const vo of [PHYSIO, ERGO]) for (const anzahl of [6, 12]) {
    const b = beide({ ...vo, anzahl });
    assert.deepEqual(b.map((/** @type {any} */ x) => [x.text, x.art, x.schwere, x.feld]), [[TEXT, 'klaerung', 'warnung', 'icd']]);
  }
});

test('Gelistet, ohne Kreuz oder ohne ICD: kein Befund', () => {
  assert.equal(beide({ ...PHYSIO, icd: 'G35.0', diagnosegruppe: 'ZN' }).length, 0);
  assert.equal(beide({ ...ERGO, icd: 'G35.0', diagnosegruppe: 'EN2' }).length, 0);
  for (const vo of [PHYSIO, ERGO]) for (const mehr of [{ lhbKreuz: false }, { lhbKreuz: undefined }, { icd: '' }]) assert.equal(beide({ ...vo, ...mehr }).length, 0);
});

test('Stichtag der Liste: G23.2 am 30.12.2026 nicht, am 04.01.2027 gelistet', () => {
  for (const vo of [{ ...PHYSIO, diagnosegruppe: 'ZN' }, { ...ERGO, diagnosegruppe: 'EN1' }]) {
    assert.equal(beide({ ...vo, icd: 'G23.2', ausstellungsdatum: '2026-12-30' }).length, 1);
    assert.equal(beide({ ...vo, icd: 'G23.2', ausstellungsdatum: '2027-01-04' }).length, 0);
  }
});

test('Logo: eigener Satz für das Kreuz ohne Listeneintrag, Server und Browser gleich, sonst ändert sich nichts', () => {
  const befunde = (/** @type {any} */ vo) => pruefeVerordnung(vo, REGELN.logopaedie, { heute: '2026-12-15' }).befunde;
  for (const anzahl of [6, 12]) for (const icd of ['R49.0', '']) {
    const vo = { ...LOGO, anzahl, icd };
    assert.deepEqual(beide(vo).map((/** @type {any} */ x) => [x.text, x.art, x.feld]), [[serverRegeln.LHB_NICHT_AUF_LISTE_LOGO, 'klaerung', 'icd']]);
    assert.deepEqual(befunde(vo).filter((/** @type {any} */ b) => b.code !== CODE), befunde({ ...vo, lhbKreuz: false }));
    for (const mehr of [{ lhbKreuz: false }, { lhbKreuz: undefined }, { blanko: true }]) assert.equal(beide({ ...vo, ...mehr }).length, 0);
    for (const rezeptart of ['privat', 'selbstzahler', 'bg']) assert.equal(beide({ ...vo, rezeptart }).length, 0, rezeptart);
  }
  assert.equal(beide({ ...LOGO, icd: 'F80.1', diagnosegruppe: 'SP1' }).length, 0, 'gelistet');
  assert.equal(beide({ ...LOGO, icd: 'F80.1' }).length, 0, 'gelistet, andere Diagnosegruppe');
});

test('Unverändert: Podologie, Blanko, Privat, Selbstzahler und BG', () => {
  assert.deepEqual(pruefeVerordnung(PODO, REGELN.podologie, { heute: '2026-12-15' }).befunde,
    pruefeVerordnung({ ...PODO, lhbKreuz: false }, REGELN.podologie, { heute: '2026-12-15' }).befunde);
  beide(PODO);
  for (const vo of [PHYSIO, ERGO]) {
    assert.equal(beide({ ...vo, blanko: true }).length, 0);
    assert.equal(beide({ ...vo, heilmittel: 'BLANKOVERORDNUNG' }).length, 0);
    for (const rezeptart of ['privat', 'selbstzahler', 'bg']) assert.equal(beide({ ...vo, rezeptart }).length, 0, rezeptart);
  }
});

test('Gespeicherte Verordnung: das Kreuz kommt aus der Datenbankzeile', () => {
  const vo = voAusGespeicherterVerordnung({ therapie_bereich: 'physio', icd10: 'M54.5', diagnosegruppe: 'WS', heilmittel: 'KG', heilmittel_position: '20501', anzahl_einheiten: 6,
    ausstellungsdatum: '2026-12-14', rezeptart: 'kassen', is_lhb_bvb: true });
  assert.ok(pruefeVerordnung(vo, REGELN.physiotherapy, { heute: '2026-12-15' }).befunde.some((/** @type {any} */ b) => b.code === CODE));
});

// ── Jeder Grund, an dem die Kassendatei anhält, muss schon die Prüfung aufhalten ──
const HIRN = { heilmittel: 'Hirnleistungstraining', heilmittelPosition: '54104' };
/** Grund → Code der Prüfung, Angaben je Bereich. `null` heißt: Anspruch besteht. @type {Array<[string, string | null, any, any]>} */
const GRUENDE = [
  ['ICD leer', 'LHB_ICD_FEHLT', { icd: '' }, { icd: '' }],
  ['ICD null', 'LHB_ICD_FEHLT', { icd: null }, { icd: null }],
  ['ICD Leerzeichen', 'LHB_ICD_FEHLT', { icd: '   ' }, { icd: '   ' }],
  ['ICD Freitext', 'LHB_ICD_FEHLT', { icd: 'Rückenschmerz' }, { icd: 'Rückenschmerz' }],
  ['nicht gelistet', CODE, {}, {}],
  ['Diagnosegruppe passt nicht', 'DG_MISMATCH_LHB', { icd: 'G35.0' }, { icd: 'G35.0' }],
  ['Diagnosegruppe passt nicht, ICD ohne Punkt', 'DG_MISMATCH_LHB', { icd: 'G350' }, { icd: 'G350' }],
  ['Alter nicht erfüllt', 'LHB_BVB_HINWEIS', { icd: 'R26.0', diagnosegruppe: 'SO3' }, { icd: 'F00.1', diagnosegruppe: 'PS4', ...HIRN }],
  ['Anspruch', null, { icd: 'G35.0', diagnosegruppe: 'ZN' }, { icd: 'G35.0', diagnosegruppe: 'EN2' }],
  ['Anspruch mit Alter', null, { icd: 'R26.0', diagnosegruppe: 'SO3', geburtsdatum: '1940-01-01' }, { icd: 'F00.1', diagnosegruppe: 'PS4', geburtsdatum: '1940-01-01', ...HIRN }],
];
const LHB_CODES = /^(LHB_ICD_FEHLT|NOT_ON_LHB_BVB_LIST|DG_MISMATCH_LHB|LHB_BVB_HINWEIS)$/;
/** @param {any} vo */
const serverRezept = (vo) => ({ icd10: vo.icd, diagnosegruppe: vo.diagnosegruppe, therapie_bereich: vo.bereich, heilmittel: vo.heilmittel, heilmittel_position: vo.heilmittelPosition,
  leitsymptomatik: vo.leitsymptomatik, anzahl_einheiten: vo.anzahl, frequenz: vo.frequenz, ausstellungsdatum: vo.ausstellungsdatum, patient_geburtsdatum: vo.geburtsdatum,
  is_blanko: vo.blanko, is_lhb_bvb: vo.lhbKreuz });
/** Satz der Kassendatei oder null. @param {any} vo @param {string} bereich */
function kassendatei(vo, bereich) {
  try { haltBeiKreuzOhneAnspruch({ rx: serverRezept(vo), bereich, geburtsdatum: vo.geburtsdatum }); return null; }
  catch (e) { assert.equal(/** @type {any} */ (e).code, 'LHB_KREUZ_OHNE_ANSPRUCH', String(e)); return /** @type {Error} */ (e).message; }
}
for (const [bereich, basis, stelle] of /** @type {Array<[string, any, 2 | 3]>} */ ([['physio', PHYSIO, 2], ['ergo', ERGO, 3]])) for (const fall of GRUENDE) {
  const [grund, code] = fall;
  test(`${bereich}, ${grund}: Server, Browser und Kassendatei sagen dasselbe`, () => {
    for (const anzahl of [1, 10]) for (const rezept_typ of ['standard', null, 'lhb_bvb']) {
      const vo = { ...basis, ...fall[stelle], anzahl }, was = JSON.stringify([anzahl, rezept_typ]);
      if (rezept_typ === 'lhb_bvb' && vo.icd === 'G350') continue;   // der ausdrückliche Typ sucht den Code wie geschrieben und sperrt ohnehin
      const satz = kassendatei(vo, bereich);
      const v = validateRezept(/** @type {any} */ ({ ...serverRezept(vo), rezept_typ }));
      const browser = pruefeVerordnung(vo, REGELN[vo.bereich], { heute: '2026-12-15' }).befunde;
      const amServer = [...v.blockers, ...v.warnings].filter((b) => LHB_CODES.test(b.code) && b.art !== 'hinweis').map((b) => b.code);
      const imBrowser = browser.filter((/** @type {any} */ b) => LHB_CODES.test(b.code) && b.art === 'klaerung').map((/** @type {any} */ b) => b.code);
      assert.equal(satz === null, code === null, `Kassendatei: ${satz}`);
      assert.deepEqual([amServer, imBrowser], [code ? [code] : [], code ? [code] : []], was);
      if (code) assert.equal(entwurfStand({ proceedAnyway: false, validation: v }).entwurf, true, was);
      if (code === 'LHB_ICD_FEHLT' || code === CODE) {
        assert.deepEqual([...new Set([...v.blockers, ...v.warnings].filter((b) => b.code === code).map((b) => b.msg)), browser.find((/** @type {any} */ b) => b.code === code).text], [satz, satz], was);
      }
      if (rezept_typ === 'standard' && code) assert.equal([...v.blockers, ...v.warnings].find((b) => b.code === code)?.msg, satz, was);
    }
  });
}

test('Fehlender ICD steht nur einmal da: mit Kreuz als Klärung, sonst als Hinweis wie bisher', () => {
  const codes = (/** @type {any} */ vo) => pruefeVerordnung(vo, REGELN[vo.bereich], { heute: '2026-12-15' }).befunde.map((/** @type {any} */ b) => b.code).filter((/** @type {string} */ c) => /ICD_FEHLT|PFLICHT_ICD/.test(c));
  for (const icd of ['', null, '  ', 'Rückenschmerz']) {
    for (const vo of [PHYSIO, ERGO]) {
      assert.deepEqual(codes({ ...vo, icd }), ['LHB_ICD_FEHLT']);
      assert.deepEqual(codes({ ...vo, icd, lhbKreuz: false }), ['ICD_FEHLT']);
      assert.deepEqual(codes({ ...vo, icd, blanko: true }), ['ICD_FEHLT']);
      assert.deepEqual(codes({ ...vo, icd, rezeptart: 'privat' }), []);
    }
    assert.deepEqual([codes({ ...LOGO, icd }), codes({ ...PODO, icd })], [['ICD_FEHLT'], ['PFLICHT_ICD']]);
  }
});
test('Physio ohne Kreuz: Diagnosegruppe und Alter der Liste melden im Browser weiter nichts', () => {
  for (const mehr of [{ icd: 'G35.0' }, { icd: 'R26.0', diagnosegruppe: 'SO3' }]) {
    const b = pruefeVerordnung({ ...PHYSIO, ...mehr, lhbKreuz: false }, REGELN.physiotherapy, { heute: '2026-12-15' }).befunde;
    assert.deepEqual(b.filter((/** @type {any} */ x) => LHB_CODES.test(x.code)), []);
  }
});

test('Nur der zweite ICD-10-Code ausgefüllt: gespeicherte Zeile meldet wie Server und Kassendatei den fehlenden ersten', () => {
  for (const vo of [PHYSIO, ERGO]) for (const icd10 of [null, '', '  ']) for (const icd10_2 of ['G35.0', 'M54.5']) {
    const rx = { ...serverRezept(vo), icd10, icd10_2, rezept_typ: null }, bereich = vo === PHYSIO ? 'physio' : 'ergo';
    const ausZeile = pruefeVerordnung(voAusGespeicherterVerordnung({ ...rx, geburtsdatum: vo.geburtsdatum }), REGELN[vo.bereich], { heute: '2026-12-15' }).befunde;
    const server = validateRezept(/** @type {any} */ (rx));
    assert.deepEqual([ausZeile, [...server.blockers, ...server.warnings]].map((l) => l.map((/** @type {any} */ b) => b.code).filter((/** @type {string} */ c) => LHB_CODES.test(c))), [['LHB_ICD_FEHLT'], ['LHB_ICD_FEHLT']], JSON.stringify([bereich, icd10, icd10_2]));
    assert.throws(() => haltBeiKreuzOhneAnspruch({ rx, bereich }), /lesbarer ICD-10-Code/);
  }
});

test('Kreuz mit fehlendem Beleg: Geburtsdatum oder Pflicht-Zweitcode fehlt → Rückfrage, Kassendatei hält an', () => {
  /** @type {Array<[any, string, any, RegExp | null]>} Verordnung, ICD, Änderung, erwarteter Text */
  const faelle = [];
  for (const vo of [PHYSIO, ERGO]) {
    const wirbel = vo === ERGO ? { ...ERGO, diagnosegruppe: 'EN2' } : PHYSIO; // M47.0- gilt bei Ergo für EN2, nicht für SB1
    faelle.push([wirbel, 'M47.00', {}, /zweite/], [wirbel, 'M47.00, G99.2', {}, null], [wirbel, 'M47.00, M54.5', {}, /zweite/],
      [vo, 'M41.05', { geburtsdatum: '' }, /Geburtsdatum/], [vo, 'M41.05', { geburtsdatum: '2015-05-05' }, null]);
  }
  for (const [vo, icd, mehr, text] of faelle) {
    const voll = { ...vo, icd, ...mehr }, wo = `${vo.bereich} ${icd}`;
    const browser = pruefeVerordnung(voll, REGELN[vo.bereich], { heute: '2026-12-15' }).befunde.filter((/** @type {any} */ b) => b.code === 'LHB_BVB_HINWEIS');
    const [icd10, icd10_2] = icd.split(', ');
    const roh = validateRezept({ icd10, icd10_2, diagnosegruppe: vo.diagnosegruppe, therapie_bereich: vo.bereich, heilmittel: vo.heilmittel, heilmittel_position: vo.heilmittelPosition, leitsymptomatik: vo.leitsymptomatik,
      anzahl_einheiten: vo.anzahl, frequenz: vo.frequenz, ausstellungsdatum: vo.ausstellungsdatum, patient_geburtsdatum: voll.geburtsdatum, is_blanko: false, is_lhb_bvb: true });
    const v = pruefungNachArt(roh, { rezeptart: 'kassen', anzahl: vo.anzahl });
    const server = [...v.blockers, ...v.warnings].filter((/** @type {any} */ b) => b.code === 'LHB_BVB_HINWEIS');
    const datei = () => haltBeiKreuzOhneAnspruch({ rx: { rezept_typ: 'standard', is_lhb_bvb: true, icd10, icd10_2: icd10_2 || null, diagnosegruppe: vo.diagnosegruppe, ausstellungsdatum: vo.ausstellungsdatum },
      bereich: vo.bereich === 'ergotherapie' ? 'ergo' : 'physio', geburtsdatum: voll.geburtsdatum || null });
    // Der Hinweis zur Liste steht auch bei belegtem Anspruch da; nur ohne Beleg ist er eine Rückfrage.
    const offen = (/** @type {any[]} */ liste) => liste.filter(b => b.art === 'klaerung').length;
    assert.equal(offen(browser), text ? 1 : 0, wo);
    assert.equal(offen(server), text ? 1 : 0, wo);
    if (!text) { assert.doesNotThrow(datei, wo); continue; }
    for (const satz of [browser.find((/** @type {any} */ b) => b.art === 'klaerung')?.text, server.find((/** @type {any} */ b) => b.art === 'klaerung')?.msg]) assert.match(satz, text, wo);
    assert.throws(datei, (/** @type {any} */ e) => e.status === 422 && text.test(e.message), wo);
  }
});
