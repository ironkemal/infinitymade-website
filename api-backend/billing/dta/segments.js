// § 302 SGB V — Anlage 1 V21 segment builders.
//
// Reference: Anlage_1_TP5_V21_20260115.pdf
//   - §5.5.2  SLGA Nutzsegmente            (p.30-38)
//   - §5.5.3.1 SLLA Basis-Segmente         (p.39-48)
//   - §5.5.3.3 SLLA Heilmittel-spezifisch  (p.63-75)
//
// Code lists referenced: Anlage_3_TP5_V22_20260218.pdf §8.x
//
// Conventions:
//   - Each builder returns an ARRAY of segment lines (mostly length 1; SLGA
//     GES helper returns one per status row).
//   - Trailing empty Kann-fields are dropped by buildSegment automatically.
//   - Empty Kann-fields in the middle MUST be passed as '' to keep their `+`.

import { buildSegment, fmtAmount, fmtDate, freitext } from './encoding.js';
import { LEITSYMPTOMATIK_MUSTER } from './leitsymptomatik.js';
import { SUMMENSTATUS } from '../codes/anlage3_v22.js';

/**
 * @typedef {object} SlgaFktParams
 * @property {string} [vkz='01']
 * @property {string} [sammelrechnung='']  'J' for Sammelrechnung-SLGA, else ''
 * @property {string} ikLeistungserbringer
 * @property {string} ikKostentraeger
 * @property {string} [ikKrankenkasse='']
 * @property {string} ikAbsenderDatei
 */

/**
 * @typedef {object} RecParams
 * @property {string} sammelRechnungsnummer
 * @property {string | number} [einzelRechnungsnummer='0']
 * @property {Date | string} rechnungsdatum
 * @property {string} [rechnungsart='1']
 */

/**
 * @typedef {object} SlgaUstParams
 * @property {string} steuernummer
 * @property {boolean} [ustBefreit]
 */

/**
 * @typedef {object} SlgaSkoParams
 * @property {number | string} skontoProzent
 * @property {number | string} zahlungszielTage
 */

/**
 * @typedef {object} SlgaGesRow
 * @property {string} status
 * @property {number | string} rechnungsbetrag
 * @property {number | string} brutto
 * @property {number | string | null} [zuzahlung]
 */

/**
 * @typedef {object} SlgaNamParams
 * @property {string} name1
 * @property {string} [name2='']
 * @property {string} [name3='']
 * @property {string} [name4='']
 */

/**
 * @typedef {object} SllaFktParams
 * @property {string} [vkz='01']
 * @property {string} ikLeistungserbringer
 * @property {string} ikKostentraeger
 * @property {string} ikKrankenkasse
 * @property {string} [ikRechnungssteller='']
 */

/**
 * @typedef {object} SllaInvParams
 * @property {string} [versichertennummer='']
 * @property {string} [versichertenstatus='']
 * @property {string} [beleginformation='']
 * @property {string} belegnummer
 * @property {string} [kennzeichenBesondereVersorgung='']
 */

/**
 * @typedef {object} SllaUriParams
 * @property {string} origIkLeistungserbringer
 * @property {string} origSammelRechnungsnummer
 * @property {string | number} [origEinzelRechnungsnummer='0']
 * @property {Date | string} origRechnungsdatum
 * @property {string} origBelegnummer
 */

/**
 * @typedef {object} SllaNadParams
 * @property {string} nachname
 * @property {string} vorname
 * @property {Date | string} geburtsdatum
 * @property {string} [strasse='']
 * @property {string} [plz='']
 * @property {string} [ort='']
 * @property {string} [laenderkennzeichen='']
 */

/**
 * @typedef {object} SllaImgParams
 * @property {number | string} abrechnungsjahr
 * @property {number | string} abrechnungsmonat
 * @property {string} ikStelle
 */

/**
 * @typedef {object} SllaEvoParams
 * @property {string} evoId
 */

/**
 * @typedef {object} SllaEheParams
 * @property {string} abrechnungscode
 * @property {string} tarifkennzeichen
 * @property {string} positionsnummer
 * @property {number | string} [anzahl=1]
 * @property {number | string} einzelbetrag
 * @property {Date | string} datumLeistung
 * @property {number | string} [zuzahlung='']
 * @property {number | string} [kilometer='']
 */

/**
 * @typedef {object} SllaTxtParams
 * @property {string} text
 */

/**
 * @typedef {object} SllaMwsParams
 * @property {number | string} satz
 * @property {number | string | null | undefined} betrag
 */

/**
 * @typedef {object} SllaZheParams
 * @property {string} bsnr
 * @property {string} lanr
 * @property {Date | string} verordnungsdatum
 * @property {string | number} zuzahlungskennzeichen
 * @property {string} diagnosegruppe
 * @property {string | number} verordnungsartHeilmittel
 * @property {string} [verordnungsbesonderheiten='']
 * @property {string} [unfallkennzeichen='']
 * @property {string} [bvgSonstigesSer='']
 * @property {string} [therapieberichtAngefordert='']
 * @property {string} [hausbesuch='']
 * @property {string} leitsymptomatik
 * @property {string} [patientenLeitsymptomatik='']
 * @property {string | number} dringlicherBehandlungsbedarf
 * @property {string} [heilmittelBereich='']
 * @property {string | number} therapiefrequenz
 */

/**
 * @typedef {object} SllaDiaParams
 * @property {string} [icd10='']
 * @property {string} [text='']
 */

/**
 * @typedef {object} SllaSkzParams
 * @property {string} genehmigungskennzeichen
 * @property {Date | string} genehmigungsdatum
 * @property {string} artGenehmigung
 */

/**
 * @typedef {object} SllaBesParams
 * @property {number | string} brutto
 * @property {number | string} [gesZuzahlung='']
 * @property {number | string} [prozZuzahlung='']
 * @property {number | string} [pauschZuzahlung='']
 * @property {number | string} [pauschKorrektur='']
 */

/**
 * @typedef {object} SllaGzfParams
 * @property {number | string} gesZuzahlungForderung
 * @property {number | string} [prozZuzahlungForderung='']
 * @property {number | string} [pauschZuzahlungForderung='']
 */

// ===========================================================================
// SLGA segments — §5.5.2
// ===========================================================================

// FKT (SLGA) — §5.5.2 p.31-32
// Fields: VKZ, Sammelrechnung(K), IK-LE/RS, IK-KT, IK-KK(K), IK-Absender
/**
 * @param {SlgaFktParams} opts
 * @returns {string[]}
 */
export function buildSLGA_FKT({
  vkz = '01',
  sammelrechnung = '',           // 'J' for Sammelrechnung-SLGA, else ''
  ikLeistungserbringer,          // = Rechnungssteller for Gesamtrechnungs-SLGA
  ikKostentraeger,
  ikKrankenkasse = '',           // M for Gesamtrechnungs-SLGA, '' for Sammel
  ikAbsenderDatei,               // = UNB.Absender
}) {
  // Kreuzpruefung Feld 2 gegen Feld 5 (Anlage 1 TP5 V21, Kap. 5.5.2, S. 31-32).
  //
  // Die beiden Felder sind nicht unabhaengig: entweder ist dies eine
  // Sammelrechnungs-SLGA (Feld 2 = 'J'), dann DARF Feld 5 nicht belegt sein —
  // oder es ist eine Gesamtrechnungs-SLGA (Feld 2 leer), dann MUSS Feld 5 die
  // Karten-IK tragen. Beides zugleich oder beides leer ergibt eine Datei, der
  // die Annahmestelle nicht ansieht, welcher Kasse die Summen gehoeren.
  //
  // Hart statt still, aus demselben Grund wie bei ZHE.Leitsymptomatik weiter
  // unten: das faellt in Pruefstufe 2, und dort wird die GANZE Datei
  // abgewiesen, nicht die einzelne Rechnung.
  if (sammelrechnung !== '' && sammelrechnung !== 'J') {
    throw new Error(
      `SLGA.FKT.Sammelrechnung "${sammelrechnung}" ungültig — erlaubt sind nur ` +
      `"J" (Sammelrechnung) oder "" (Gesamtrechnung). Anlage 1 TP5 V21, Kap. 5.5.2 S. 31.`
    );
  }
  if (sammelrechnung === 'J' && ikKrankenkasse !== '') {
    throw new Error(
      `SLGA.FKT: In der Sammelrechnungs-SLGA muss das Feld "IK der Krankenkasse" ` +
      `LEER bleiben, übergeben wurde "${ikKrankenkasse}". Anlage 1 TP5 V21, Kap. 5.5.2 S. 32.`
    );
  }
  if (sammelrechnung === '' && !ikKrankenkasse) {
    throw new Error(
      `SLGA.FKT: In der Gesamtrechnungs-SLGA ist das Feld "IK der Krankenkasse" ` +
      `ein Mussfeld, es kam leer an. Anlage 1 TP5 V21, Kap. 5.5.2 S. 32.`
    );
  }
  return [buildSegment('FKT', [
    vkz,
    sammelrechnung,
    ikLeistungserbringer,
    ikKostentraeger,
    ikKrankenkasse,
    ikAbsenderDatei,
  ])];
}

// REC (SLGA) — §5.5.2 p.32-34
// Rechnungsnummer is composite Sammel:Einzel; Einzel='0' if unused.
/**
 * @param {RecParams} opts
 * @returns {string[]}
 */
export function buildSLGA_REC({
  sammelRechnungsnummer,
  einzelRechnungsnummer = '0',
  rechnungsdatum,
  rechnungsart = '1',             // Anlage 3 §8.1.4
}) {
  return [buildSegment('REC', [
    [sammelRechnungsnummer, einzelRechnungsnummer],
    fmtDate(rechnungsdatum),
    rechnungsart,
  ])];
}

// UST (SLGA) — §5.5.2 p.34, K, NOT in Sammelrechnungs-SLGA
/**
 * @param {SlgaUstParams} opts
 * @returns {string[]}
 */
export function buildSLGA_UST({ steuernummer, ustBefreit }) {
  return [buildSegment('UST', [
    steuernummer,
    ustBefreit ? 'J' : '',
  ])];
}

// SKO (SLGA) — §5.5.2 p.35, K, max 9
/**
 * @param {SlgaSkoParams} opts
 * @returns {string[]}
 */
export function buildSLGA_SKO({ skontoProzent, zahlungszielTage }) {
  return [buildSegment('SKO', [
    fmtAmount(skontoProzent),
    String(zahlungszielTage),
  ])];
}

// GES (SLGA) — §5.5.2 p.35-37. M, min 2 max 9. Status '00' first then per-VS.
// Fields: Status(n2), Gesamtrechnungsbetrag, Gesamtbruttobetrag, GesZuzahlung(K)
/**
 * @param {SlgaGesRow[]} rows
 * @returns {string[]}
 */
export function buildSLGA_GES(rows) {
  // rows: [{ status, rechnungsbetrag, brutto, zuzahlung }]
  return rows.map(r => {
    // Kein padStart mehr. Das alte `String(r.status).padStart(2,'0')` sah aus
    // wie eine Formatierung, war aber die Stelle, an der ein falscher Wert
    // unauffaellig wurde: aus '1' machte es '01', und '01' ist in § 8.1.6
    // nicht vergeben. Zulaessig sind nur 00/11/31/51/99 — wer hier etwas
    // anderes uebergibt, hat einen Denkfehler und keinen Formfehler, und der
    // gehoert laut gemeldet (dieselbe Linie wie FKT und ZHE oben: Pruefstufe 2
    // weist die ganze Datei ab, nicht die einzelne Zeile).
    const status = String(r.status ?? '');
    if (!(/** @type {Readonly<Record<string, string>>} */ (SUMMENSTATUS))[status]) {
      throw new Error(
        `SLGA.GES.Summenstatus "${status}" ungültig — erlaubt sind nur ` +
        `${Object.keys(SUMMENSTATUS).join(', ')}. Anlage 3 TP5 V21, § 8.1.6.`
      );
    }
    return buildSegment('GES', [
      status,
      fmtAmount(r.rechnungsbetrag),
      fmtAmount(r.brutto),
      r.zuzahlung != null ? fmtAmount(r.zuzahlung) : '',
    ]);
  });
}

// NAM (SLGA) — §5.5.2 p.37-38. M, 1.
// Vier Freitextfelder (Name und Anschrift des Rechnungsstellers) — das Komma
// darin ist zu entwerten, siehe `freitext()` in encoding.js.
/**
 * @param {SlgaNamParams} opts
 * @returns {string[]}
 */
export function buildSLGA_NAM({ name1, name2 = '', name3 = '', name4 = '' }) {
  return [buildSegment('NAM', [
    freitext(name1), freitext(name2), freitext(name3), freitext(name4),
  ])];
}

// ===========================================================================
// SLLA Basis-Segmente — §5.5.3.1
// ===========================================================================

// FKT (SLLA) — §5.5.3.1 p.41
// Fields: VKZ, Freifeld(K, leer), IK-LE, IK-KT, IK-KK, IK-Rechnungssteller(K)
/**
 * @param {SllaFktParams} opts
 * @returns {string[]}
 */
export function buildSLLA_FKT({
  vkz = '01',
  ikLeistungserbringer,
  ikKostentraeger,
  ikKrankenkasse,
  ikRechnungssteller = '',
}) {
  return [buildSegment('FKT', [
    vkz,
    '',                            // Freifeld
    ikLeistungserbringer,
    ikKostentraeger,
    ikKrankenkasse,
    ikRechnungssteller,
  ])];
}

// REC (SLLA) — §5.5.3.1 p.42-44. Identical shape to SLGA-REC.
export const buildSLLA_REC = buildSLGA_REC;

// INV (SLLA) — §5.5.3.1 p.44-45
// Fields: VersNr(K), VersStatus(K), Beleginfo(K), Belegnummer(M), Besond.Vers.(K)
/**
 * @param {SllaInvParams} opts
 * @returns {string[]}
 */
export function buildSLLA_INV({
  versichertennummer = '',
  versichertenstatus = '',
  beleginformation = '',         // Anlage 3 §8.1.18
  belegnummer,                   // M
  kennzeichenBesondereVersorgung = '',
}) {
  return [buildSegment('INV', [
    versichertennummer,
    versichertenstatus,
    beleginformation,
    belegnummer,
    kennzeichenBesondereVersorgung,
  ])];
}

// URI (SLLA) — §5.5.3.1 p.46-47. M when VKZ ≠ '01'.
/**
 * @param {SllaUriParams} opts
 * @returns {string[]}
 */
export function buildSLLA_URI({
  origIkLeistungserbringer,
  origSammelRechnungsnummer,
  origEinzelRechnungsnummer = '0',
  origRechnungsdatum,
  origBelegnummer,
}) {
  return [buildSegment('URI', [
    origIkLeistungserbringer,
    [origSammelRechnungsnummer, origEinzelRechnungsnummer],
    fmtDate(origRechnungsdatum),
    origBelegnummer,
  ])];
}

// NAD (SLLA) — §5.5.3.1 p.47-48. 7 separate fields. No 'geschlecht'.
/**
 * @param {SllaNadParams} opts
 * @returns {string[]}
 */
export function buildSLLA_NAD({
  nachname,
  vorname,
  geburtsdatum,
  strasse = '',
  plz = '',
  ort = '',
  laenderkennzeichen = '',
}) {
  // Name, Strasse und Ort sind Freitext (Komma entwerten — „Musterstr. 1a,
  // Hinterhaus" ist eine reale Eingabe). PLZ und Laenderkennzeichen sind
  // Kodes und bleiben unberuehrt.
  return [buildSegment('NAD', [
    freitext(nachname),
    freitext(vorname),
    fmtDate(geburtsdatum),
    freitext(strasse),
    plz,
    freitext(ort),
    laenderkennzeichen,
  ])];
}

// IMG (SLLA) — §5.5.3.1 p.48. K, 0..1.
/**
 * @param {SllaImgParams} opts
 * @returns {string[]}
 */
export function buildSLLA_IMG({ abrechnungsjahr, abrechnungsmonat, ikStelle }) {
  return [buildSegment('IMG', [
    String(abrechnungsjahr),
    String(abrechnungsmonat).padStart(2, '0'),
    ikStelle,
  ])];
}

// EVO (SLLA) — §5.5.3.1 p.48. K, single field = eVO-ID.
/**
 * @param {SllaEvoParams} opts
 * @returns {string[]}
 */
export function buildSLLA_EVO({ evoId }) {
  return [buildSegment('EVO', [evoId])];
}

// ===========================================================================
// SLLA Heilmittel-spezifische Segmente — §5.5.3.3
// ===========================================================================

// EHE (SLLA-B) — §5.5.3.3 p.65-67
// Fields:
//   1 Leistungserbringergruppe (DEG abrechnungscode:tarifkennzeichen)
//   2 Abrechnungspositionsnummer (5-stellig, Anlage 3 §8.2.1)
//   3 Anzahl/Menge (n..4,2)
//   4 Einzelbetrag (n..10,2)
//   5 Datum der Leistungserbringung
//   6 Betrag der Zuzahlung (K)
//   7 Gefahrene Kilometer (K)
/**
 * @param {SllaEheParams} opts
 * @returns {string[]}
 */
export function buildSLLA_EHE({
  abrechnungscode,                // §8.1.5.1, Pflicht
  tarifkennzeichen,               // §8.1.5.2, 5-stellig
  positionsnummer,                // §8.2.1, an..5
  anzahl = 1,
  einzelbetrag,
  datumLeistung,
  zuzahlung = '',                 // per position
  kilometer = '',
}) {
  if (!String(abrechnungscode ?? '').trim()) throw new Error('EHE: abrechnungscode fehlt');
  return [buildSegment('EHE', [
    [abrechnungscode, tarifkennzeichen],
    positionsnummer,
    fmtAmount(anzahl),
    fmtAmount(einzelbetrag),
    fmtDate(datumLeistung),
    zuzahlung === '' ? '' : fmtAmount(zuzahlung),
    kilometer === '' ? '' : String(kilometer),
  ])];
}

// TXT (SLLA-B) — §5.5.3.3 p.67. K, 0..1 per EHE.
/**
 * @param {SllaTxtParams} opts
 * @returns {string[]}
 */
export function buildSLLA_TXT({ text }) {
  return [buildSegment('TXT', [freitext(text)])];
}

// MWS (SLLA-B) — §5.5.3.3 p.67-68. K, 0..1 per EHE.
/**
 * @param {SllaMwsParams} opts
 * @returns {string[]}
 */
export function buildSLLA_MWS({ satz, betrag }) {
  return [buildSegment('MWS', [fmtAmount(satz), fmtAmount(betrag)])];
}

// ZHE (SLLA-B) — §5.5.3.3 p.68-72. M, 1 per INV. Verordnung & Therapy data.
/**
 * @param {SllaZheParams} opts
 * @returns {string[]}
 */
export function buildSLLA_ZHE({
  bsnr,                          // M, '999999999' if leer
  lanr,                          // M, '999999999' if leer
  verordnungsdatum,              // M
  zuzahlungskennzeichen,         // M, Anlage 3 §8.1.3
  diagnosegruppe,                // M, '9999' if leer
  verordnungsartHeilmittel,      // M, §8.1.12 (n2)
  verordnungsbesonderheiten = '',// K, §8.1.11
  unfallkennzeichen = '',        // K, §8.1.2
  bvgSonstigesSer = '',          // K, §8.1.2.1
  // field 10 Behandlungsbeginn — no longer used, always empty
  therapieberichtAngefordert = '', // K
  hausbesuch = '',                 // K
  leitsymptomatik,                 // M, an4 (Stellen a/b/c/d each 0|1)
  patientenLeitsymptomatik = '',   // K, M if d=1 or leitsymptomatik='0000'
  dringlicherBehandlungsbedarf,    // M, n1
  heilmittelBereich = '',          // K
  therapiefrequenz,                // M, n1
}) {
  // Letzte Reissleine vor dem Datenstrom. Ein Buchstabe an dieser Stelle
  // faellt in Pruefstufe 2 — dort weist die Annahmestelle nicht die einzelne
  // Verordnung ab, sondern die GANZE Datei. Deshalb hier hart statt still:
  // ein Fehlschlag beim Erzeugen kostet Sekunden, eine zurueckgewiesene
  // Monatsabrechnung kostet einen Einreichungszyklus.
  if (!LEITSYMPTOMATIK_MUSTER.test(String(leitsymptomatik ?? ''))) {
    throw new Error(
      `ZHE.Leitsymptomatik "${leitsymptomatik}" ungültig — erwartet vier Stellen 0/1 ` +
      `(a-b-c-patientenindividuell) oder "9999". Anlage 1 TP5 V21, Kap. 5.5.3.3.`
    );
  }
  return [buildSegment('ZHE', [
    bsnr,
    lanr,
    fmtDate(verordnungsdatum),
    String(zuzahlungskennzeichen),
    diagnosegruppe,
    String(verordnungsartHeilmittel).padStart(2, '0'),
    verordnungsbesonderheiten,
    unfallkennzeichen,
    bvgSonstigesSer,
    '',                          // field 10 Behandlungsbeginn (obsolete)
    therapieberichtAngefordert,
    hausbesuch,
    leitsymptomatik,
    freitext(patientenLeitsymptomatik),   // ..70 AN Freitext — Komma entwerten
    String(dringlicherBehandlungsbedarf),
    heilmittelBereich,
    String(therapiefrequenz),
  ])];
}

// DIA (SLLA-B) — §5.5.3.3 p.72. M, 1..n per ZHE for Heilmittel.
// Either icd10 OR text must be filled.
//
// „1..n" heisst: je Diagnose ein eigenes Segment. Zwei ICD-Kodes in EIN Feld
// zu schreiben ("E11.40,I70.24") ist kein zulaessiger Kurzweg — das Feld ist
// an..12 fuer EINEN Schluessel, und das Komma darin liest die Annahmestelle
// als Teil des Kodes. Die Schleife darueber steht in builder.js, damit dieses
// Modul bei „ein Segment je Aufruf" bleibt wie alle anderen hier.
// Der Diagnosetext ist Freitext (Komma entwerten), der Kode nicht.
/**
 * @param {SllaDiaParams} opts
 * @returns {string[]}
 */
export function buildSLLA_DIA({ icd10 = '', text = '' }) {
  return [buildSegment('DIA', [icd10, freitext(text)])];
}

// SKZ (SLLA-B) — §5.5.3.3 p.72-73. K, 0..1 per ZHE. Kostenzusage data.
/**
 * @param {SllaSkzParams} opts
 * @returns {string[]}
 */
export function buildSLLA_SKZ({
  genehmigungskennzeichen,
  genehmigungsdatum,
  artGenehmigung,                // §8.1.17, an2
}) {
  return [buildSegment('SKZ', [
    genehmigungskennzeichen,
    fmtDate(genehmigungsdatum),
    artGenehmigung,
  ])];
}

// BES (SLLA-B) — §5.5.3.3 p.73-74. M for VKZ 01/02/04/10.
// Fields:
//   1 Gesamtbetrag Brutto                          (M)
//   2 Gesamtbetrag gesetzliche Zuzahlung           (K, = 3 + 4)
//   3 Gesamtbetrag prozentuale Zuzahlung           (K)
//   4 pauschaler Zuzahlungsbetrag                  (K, Blattgebühr-Deckel 10 €/ab 2027 15 €)
//   5 Pauschale Korrekturabzug                     (K, VKZ 04 only)
/**
 * @param {SllaBesParams} opts
 * @returns {string[]}
 */
export function buildSLLA_BES({
  brutto,
  gesZuzahlung = '',
  prozZuzahlung = '',
  pauschZuzahlung = '',
  pauschKorrektur = '',
}) {
  return [buildSegment('BES', [
    fmtAmount(brutto),
    gesZuzahlung === '' ? '' : fmtAmount(gesZuzahlung),
    prozZuzahlung === '' ? '' : fmtAmount(prozZuzahlung),
    pauschZuzahlung === '' ? '' : fmtAmount(pauschZuzahlung),
    pauschKorrektur === '' ? '' : fmtAmount(pauschKorrektur),
  ])];
}

// GZF (SLLA-B) — §5.5.3.3 p.74-75. M for VKZ 03 ONLY (replaces BES).
/**
 * @param {SllaGzfParams} opts
 * @returns {string[]}
 */
export function buildSLLA_GZF({
  gesZuzahlungForderung,
  prozZuzahlungForderung = '',
  pauschZuzahlungForderung = '',
}) {
  return [buildSegment('GZF', [
    fmtAmount(gesZuzahlungForderung),
    prozZuzahlungForderung === '' ? '' : fmtAmount(prozZuzahlungForderung),
    pauschZuzahlungForderung === '' ? '' : fmtAmount(pauschZuzahlungForderung),
  ])];
}
