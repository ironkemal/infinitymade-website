// § 302 DTA file builder — Anlage 1 V21 format, Heilmittel (Leistungsbereich B).
//
// Dateieinheit ist DAV × Kassenart (Kap. 5.3.1) — nicht Kostenträger. Innerhalb
// der Datei wird zweistufig gruppiert: je Kostenträger-IK, darin je Karten-IK.
// Jede Karten-IK-Gruppe ist EINE Gesamtrechnung mit eigener SLGA und eigenen
// GES-Summen. Die Summe der ganzen Datei steht in keinem GES-Segment.
//
// Output structure (kein UNA — Anlage 1 TP5 V21 sieht es nicht vor, siehe unten):
//   UNB ... B ...                              // Leistungsbereich B
//     [UNH SLGA:21:0:0]                        // nur bei Sammelrechnung:
//       FKT('J', IK-KK leer) REC GES* NAM      //   kein UST
//     [UNT]
//     UNH SLGA:21:0:0                          // je Karten-IK eine Gesamtrechnung
//       FKT('', IK-KK gesetzt) REC [UST] [SKO]* GES* NAM
//     UNT
//     UNH SLLA:21:0:0                          // genau eine je Gesamtrechnung
//       FKT REC
//       (INV [URI] NAD [IMG] [EVO]             // je Verordnung ein Block
//          (EHE [TXT] [MWS])+
//        ZHE DIA+ [SKZ] (BES | GZF))+
//     UNT
//     ... naechste Gesamtrechnung ...
//   UNZ
//
// Eine SLLA je Gesamtrechnung: Kap. 5.3.2 (Block je Karten-IK mit einer SLGA
// und einer SLLA), Kap. 5.5.3.1 (FKT und REC 1 je SLLA, INV 1 - n je SLLA) und
// Kap. 5.5.3.3 (die Segmentfolge INV bis BES ist je Abrechnungsfall
// wiederholbar). Bis zum 24.12.2026 schrieb der Builder eine SLLA je
// Verordnung; gespeicherte Dateien haben diese Form weiter und werden von
// zuzahlungsforderung-ursprung.js gelesen.
//
// Die frühere Annahme „eine Krankenkasse je Datei" (Faz A2) ist damit
// aufgehoben. Sie war nicht bloss eine Vereinfachung: der Builder nahm
// prescriptions[0] fuer die ganze Datei und rechnete die GES-Summen ueber
// alle Rezepte — mit einer zweiten Karten-IK ergab das still falsche Summen.

import { calcSessionZuzahlung, blattgebuehrFuer, ersterBehandlungstagAus } from '../zuzahlung/calculator.js';
import { ohneSchienen } from '../codes/ergo-schienen-zeilen.js';
import { assertNichtSoftwareHerstellerIkAlsAbsender } from './software-hersteller-ik.js';
import {
  buildUNB, buildUNH, buildUNT, buildUNZ,
} from './envelope.js';
import { tp5VersionFuerDatum } from './tp5-version.js';
import {
  buildSLGA_FKT, buildSLGA_REC, buildSLGA_UST, buildSLGA_SKO,
  buildSLGA_GES, buildSLGA_NAM,
  buildSLLA_FKT, buildSLLA_REC, buildSLLA_INV, buildSLLA_URI,
  buildSLLA_NAD, buildSLLA_IMG, buildSLLA_EVO,
  buildSLLA_EHE, buildSLLA_TXT, buildSLLA_MWS,
  buildSLLA_ZHE, buildSLLA_DIA, buildSLLA_SKZ,
  buildSLLA_BES, buildSLLA_GZF,
} from './segments.js';
import { buildLogischerDateiname, buildPhysikalischerDateiname } from './filename.js';
import { buildAuftragsdatei } from './auftragsdatei.js';
import {
  validateVerarbeitungskennzeichen,
  validateVerordnungsart,
  validateZuzahlungskennzeichen,
  isPhysioAbrechnungscode,
  summenstatusFuer,
} from '../codes/anlage3_v22.js';
import {
  preflight as runPreflight,
  pruefeDatenstrom,
  segmenteTrennen,
  isValidBelegnummer,
  isValidIkChecksum,
} from './preflight.js';
import { icdFuerDta } from '../utils/icd-code.js';

/**
 * @typedef {import('./preflight.js').DtaInput} DtaInput
 * @typedef {import('./preflight.js').DtaBeleg} DtaBeleg
 * @typedef {import('./preflight.js').DtaPosition} DtaPosition
 * @typedef {import('./preflight.js').DtaPatient} DtaPatient
 * @typedef {import('./preflight.js').DtaLeistungserbringer} DtaLeistungserbringer
 * @typedef {import('./preflight.js').DtaKostentraeger} DtaKostentraeger
 * @typedef {import('./preflight.js').DtaRechnung} DtaRechnung
 * @typedef {import('./preflight.js').DtaRechnungssteller} DtaRechnungssteller
 * @typedef {import('./preflight.js').DtaVerordnung} DtaVerordnung
 * @typedef {import('./preflight.js').PreflightFinding} PreflightFinding
 * @typedef {import('./preflight.js').PreflightResult} PreflightResult
 * @typedef {import('./preflight.js').DtaError} DtaError
 * @typedef {import('./segments.js').SlgaUstParams} SlgaUstParams
 * @typedef {import('./segments.js').SlgaSkoParams} SlgaSkoParams
 */

/**
 * @typedef {object} DtaFallTotals
 * @property {number} brutto
 * @property {number} prozZuzahlung
 * @property {number} pauschZuzahlung
 * @property {number} gesZuzahlung
 * @property {number} netto
 * @property {number} [serviceBrutto]
 */

/**
 * @typedef {object} DtaGesamtTotals
 * @property {number} brutto
 * @property {number} gesZuzahlung
 * @property {number} netto
 * @property {number} [serviceBrutto]
 */

/**
 * @typedef {object} DtaStatusTotals
 * @property {string} status
 * @property {number} brutto
 * @property {number} gesZuzahlung
 * @property {number} netto
 * @property {number} [serviceBrutto]
 */

/**
 * @typedef {object} DtaGruppe
 * @property {string} kostentraegerIk
 * @property {string} kartenIk
 * @property {string | number} einzelRechnungsnummer
 * @property {number[]} prescriptionIndices
 * @property {number} prescriptionCount
 * @property {DtaGesamtTotals} totals
 */

/**
 * @typedef {object} DtaBuildResult
 * @property {string} filename
 * @property {string} logischerDateiname
 * @property {string} auftragsdatei
 * @property {number} transfernummer
 * @property {string} content
 * @property {number} segmentCount
 * @property {number} messageCount
 * @property {number} byteLength
 * @property {DtaGesamtTotals & { prescriptions: number, fallTotals: DtaFallTotals[] }} totals
 * @property {DtaGruppe[]} gruppen
 * @property {string | null} davIk
 * @property {string | null} kassenart
 * @property {boolean} sammelrechnung
 * @property {PreflightFinding[]} preflightWarnings
 */

/** @param {unknown} v @returns {number} */
const num = (v) => Number(v) || 0;
/** @param {number | string} v @returns {number} */
const r2 = (v) => +Number(v).toFixed(2);
/** @param {unknown} v @returns {Date | null} */
const parseDate = (v) => {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(/** @type {string | number} */ (v));
  return Number.isNaN(d.getTime()) ? null : d;
};

// ---------------------------------------------------------------------------
// Input shape (per prescription):
// {
//   patient: { kvnr, versichertenstatus, nachname, vorname, geburtsdatum,
//              strasse?, plz?, ort?, laenderkennzeichen?, belegnummer },
//   doctor:  { lanr, bsnr },
//   verordnung: {
//     ausstellungsdatum, icd10, diagnosetext?, diagnosegruppe,
//     verordnungsart, verordnungsbesonderheiten?, unfallkennzeichen?,
//     hausbesuch?, leitsymptomatik, patLeitsymptomatik?,
//     dringend, heilmittelBereich = '1', therapiefrequenz,
//     zuzahlungskennzeichen,        // '3'=zuzahlungspflichtig, '1'=befreit, '0'=keine
//                                   //   gesetzliche Zuzahlung (Anlage 3 TP5 §8.1.3) —
//                                   //   O-101, 14.09.2026: vorher stand hier faelschlich
//                                   //   '0'=zuzahlungspflichtig
//     kostentraegerIk, krankenkasseIk,
//     genehmigung?: { kennzeichen, datum, art },
//     evoId?,
//   },
//   tarif:   { abrechnungscode, tarifkennzeichen },   // beide Pflicht, kein Rückfall auf '22'
//   sessions: [{ positionsnummer, datumLeistung, anzahl?, einzelbetrag, zuzahlungProPos? }],
// }
// ---------------------------------------------------------------------------

/**
 * Karten-IK der Verordnung (`krankenkasseIk`) — Pflicht, 9 Ziffern.
 * Kein Rückfall auf `kostentraegerIk`: beide sind verschiedene Mussfelder
 * (Anlage 1 TP5 V21 §5.5.2 / §5.5.3.1). Die Routen prüfen das schon vor dem
 * Bau mit Patientennamen (abrechnung.routes.js); dies hier ist das Netz darunter.
 *
 * @param {DtaVerordnung | null | undefined} verordnung
 * @returns {string}
 */
function kartenIkPflicht(verordnung) {
  const ik = String(verordnung?.krankenkasseIk ?? '').trim();
  if (!/^\d{9}$/.test(ik)) {
    const e = /** @type {DtaError} */ (new Error(
      'IK der Krankenkasse von der Versichertenkarte fehlt oder ist nicht 9-stellig ' +
      '— in der Verordnung eintragen (Anlage 1 TP5 V21 §5.5.3.1).'
    ));
    e.status = 422;
    throw e;
  }
  return ik;
}

/**
 * @param {unknown} raw
 * @param {number} num
 * @returns {boolean}
 */
export function isValidTwoDecimalPrecision(raw, num) {
  if (Math.abs(num - Math.round(num * 100) / 100) > 1e-6) {
    return false;
  }
  if (typeof raw === 'string') {
    const parts = raw.trim().split(/[.,]/);
    if (parts.length === 2 && parts[1].length > 2) {
      if (/[1-9]/.test(parts[1].slice(2))) {
        return false;
      }
    }
  }
  return true;
}

/**
 * @param {DtaPosition | null | undefined} s
 * @param {number} [index=0]
 * @returns {{ anzahl: number, einzelbetrag: number, numZu: number, isPositionFrei: boolean }}
 */
export function parseVkz03Session(s, index = 0) {
  const posLabel = s?.positionsnummer || index;

  // 0. position_frei validation
  if (s?.position_frei !== undefined && s?.position_frei !== null) {
    if (typeof s.position_frei !== 'boolean') {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: position_frei für Position ${posLabel} muss boolesch (true/false) sein, erhalten: "${s.position_frei}".`
      ));
      e.status = 422;
      throw e;
    }
  }
  const isPositionFrei = s?.position_frei === true;

  // 1. Anzahl (Menge)
  let anzahl = 1;
  if (s?.anzahl !== undefined && s?.anzahl !== null) {
    if (typeof s.anzahl !== 'number' && typeof s.anzahl !== 'string') {
      const e = /** @type {DtaError} */ (new Error(`VKZ 03: Anzahl "${s.anzahl}" ungültig (nur Zahl oder String zulässig, Position ${posLabel}).`));
      e.status = 422;
      throw e;
    }
    if (typeof s.anzahl === 'string' && s.anzahl.trim() === '') {
      const e = /** @type {DtaError} */ (new Error(`VKZ 03: Anzahl "${s.anzahl}" ungültig (> 0 erwartet, Position ${posLabel}).`));
      e.status = 422;
      throw e;
    }
    const anzahlStr = typeof s.anzahl === 'string' ? s.anzahl.trim().replace(',', '.') : String(s.anzahl);
    const n = Number(anzahlStr);
    if (!Number.isFinite(n) || n <= 0) {
      const e = /** @type {DtaError} */ (new Error(`VKZ 03: Anzahl "${s.anzahl}" ungültig (> 0 erwartet, Position ${posLabel}).`));
      e.status = 422;
      throw e;
    }
    if (!isValidTwoDecimalPrecision(s.anzahl, n)) {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: Anzahl "${s.anzahl}" hat unzulässige Nachkommastellen ` +
        `(maximal 2 Dezimalstellen zulässig für EHE, Position ${posLabel}).`
      ));
      e.status = 422;
      throw e;
    }
    anzahl = r2(n);
  }

  // 2. Einzelbetrag
  if (s?.einzelbetrag === undefined || s?.einzelbetrag === null) {
    const e = /** @type {DtaError} */ (new Error(`VKZ 03: Einzelbetrag fehlt (Position ${posLabel}).`));
    e.status = 422;
    throw e;
  }
  if (typeof s.einzelbetrag !== 'number' && typeof s.einzelbetrag !== 'string') {
    const e = /** @type {DtaError} */ (new Error(
      `VKZ 03: Einzelbetrag "${s.einzelbetrag}" ungültig (nur Zahl oder String zulässig, Position ${posLabel}).`
    ));
    e.status = 422;
    throw e;
  }
  if (typeof s.einzelbetrag === 'string' && s.einzelbetrag.trim() === '') {
    const e = /** @type {DtaError} */ (new Error(`VKZ 03: Einzelbetrag "${s.einzelbetrag}" ungültig (> 0 erwartet, Position ${posLabel}).`));
    e.status = 422;
    throw e;
  }
  const betragStr = typeof s.einzelbetrag === 'string' ? s.einzelbetrag.trim().replace(',', '.') : String(s.einzelbetrag);
  const nBetrag = Number(betragStr);
  if (!Number.isFinite(nBetrag) || nBetrag <= 0) {
    const e = /** @type {DtaError} */ (new Error(`VKZ 03: Einzelbetrag "${s.einzelbetrag}" ungültig (> 0 erwartet, Position ${posLabel}).`));
    e.status = 422;
    throw e;
  }
  if (!isValidTwoDecimalPrecision(s.einzelbetrag, nBetrag)) {
    const e = /** @type {DtaError} */ (new Error(
      `VKZ 03: Einzelbetrag "${s.einzelbetrag}" hat unzulässige Nachkommastellen ` +
      `(maximal 2 Dezimalstellen zulässig für EHE, Position ${posLabel}).`
    ));
    e.status = 422;
    throw e;
  }
  const einzelbetrag = r2(nBetrag);

  // 3. Forderungs-Zuzahlung
  let numZu = 0;
  if (isPositionFrei) {
    if (s?.zuzahlungProPos !== undefined && s?.zuzahlungProPos !== null) {
      if (typeof s.zuzahlungProPos !== 'number' && typeof s.zuzahlungProPos !== 'string') {
        const e = /** @type {DtaError} */ (new Error(
          `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} ungültig (nur Zahl oder String zulässig).`
        ));
        e.status = 422;
        throw e;
      }
      if (typeof s.zuzahlungProPos === 'string' && s.zuzahlungProPos.trim() === '') {
        const e = /** @type {DtaError} */ (new Error(
          `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} ungültig.`
        ));
        e.status = 422;
        throw e;
      }
      const zuStr = typeof s.zuzahlungProPos === 'string' ? s.zuzahlungProPos.trim().replace(',', '.') : String(s.zuzahlungProPos);
      const nZu = Number(zuStr);
      if (!Number.isFinite(nZu)) {
        const e = /** @type {DtaError} */ (new Error(
          `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} ungültig.`
        ));
        e.status = 422;
        throw e;
      }
      if (!isValidTwoDecimalPrecision(s.zuzahlungProPos, nZu)) {
        const e = /** @type {DtaError} */ (new Error(
          `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} hat unzulässige Nachkommastellen ` +
          `(maximal 2 Dezimalstellen zulässig für EHE).`
        ));
        e.status = 422;
        throw e;
      }
      if (r2(nZu) !== 0) {
        const e = /** @type {DtaError} */ (new Error(
          `VKZ 03: Widersprüchliche Angaben für Position ${posLabel} — position_frei ist true, aber Forderungs-Zuzahlung ist ${nZu} € (> 0).`
        ));
        e.status = 422;
        throw e;
      }
    }
    numZu = 0;
  } else {
    if (s?.zuzahlungProPos === undefined || s?.zuzahlungProPos === null) {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: Explizite Forderungs-Zuzahlung für Position ${posLabel} fehlt. ` +
        'Bei Zuzahlungsforderungen ist die Forderungs-Zuzahlung je Position zwingend anzugeben (kein 10%-Fallback).'
      ));
      e.status = 422;
      throw e;
    }
    if (typeof s.zuzahlungProPos !== 'number' && typeof s.zuzahlungProPos !== 'string') {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} ungültig (nur Zahl oder String zulässig).`
      ));
      e.status = 422;
      throw e;
    }
    if (typeof s.zuzahlungProPos === 'string' && s.zuzahlungProPos.trim() === '') {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} ungültig ` +
        `(erwartet: finite Zahl in [0, Einzelbetrag ${einzelbetrag} €]).`
      ));
      e.status = 422;
      throw e;
    }
    const zuStr = typeof s.zuzahlungProPos === 'string' ? s.zuzahlungProPos.trim().replace(',', '.') : String(s.zuzahlungProPos);
    const nZu = Number(zuStr);
    if (!Number.isFinite(nZu) || nZu < 0 || r2(nZu) > r2(einzelbetrag)) {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} ungültig ` +
        `(erwartet: finite Zahl in [0, Einzelbetrag ${einzelbetrag} €]).`
      ));
      e.status = 422;
      throw e;
    }
    if (!isValidTwoDecimalPrecision(s.zuzahlungProPos, nZu)) {
      const e = /** @type {DtaError} */ (new Error(
        `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" für Position ${posLabel} hat unzulässige Nachkommastellen ` +
        `(maximal 2 Dezimalstellen zulässig für EHE).`
      ));
      e.status = 422;
      throw e;
    }
    numZu = r2(nZu);
  }

  return { anzahl, einzelbetrag, numZu, isPositionFrei };
}

/**
 * @param {DtaBeleg | null | undefined} item
 * @param {string} [vkz='01']
 * @returns {DtaFallTotals}
 */
export function calcAbrechnungsfallTotals(item, vkz = '01') {
  const effectiveVkz = vkz || item?.vkz || '01';
  const { sessions = [], verordnung = /** @type {Partial<DtaVerordnung>} */ ({}) } = /** @type {Partial<DtaBeleg>} */ (item || {});
  let prozZuzahlung = 0, pauschZuzahlung = 0;
  // Verordnungsblattgebühr: 10 € / ab 01.01.2027 15 € je ERSTEM Behandlungstag
  // (§ 61 Satz 3 SGB V i. d. F. BGBl. 2026 I Nr. 228, wissensbank W-43; Ops #415).
  const blattgebuehr = blattgebuehrFuer(ersterBehandlungstagAus(ohneSchienen(sessions).map(s => s?.datumLeistung)));

  if (effectiveVkz === '03') {
    const kz = String(verordnung.zuzahlungskennzeichen ?? '').trim();
    if (kz === '0' || kz === '3' || !['1', '2', '5'].includes(kz)) {
      const e = /** @type {DtaError} */ (new Error(
        `Zuzahlungskennzeichen "${kz}" ist für VKZ 03 (Zuzahlungsforderung) unzulässig. ` +
        'Erlaubt sind Kennzeichen 1 (Befreiung), 2 (Zahlungsunwillig trotz Mahnung) oder 5 (Jahreswechsel) — Anlage 1 TP5 V21 Kap. 7.4.2.'
      ));
      e.status = 422;
      throw e;
    }

    let serviceBrutto = 0;
    let pflichtigBrutto = 0;
    prozZuzahlung = r2(sessions.reduce((a, s, i) => {
      const parsed = parseVkz03Session(s, i);
      const zeileBrutto = parsed.einzelbetrag * parsed.anzahl;
      serviceBrutto += zeileBrutto;

      const sessionZu = calcSessionZuzahlung({
        preis_eur: parsed.einzelbetrag,
        zuzahlung_eur_position: parsed.numZu,
        position_frei: parsed.isPositionFrei,
      });
      if (!parsed.isPositionFrei && sessionZu > 0) {
        pflichtigBrutto += zeileBrutto;
      }

      return a + sessionZu * parsed.anzahl;
    }, 0));
    serviceBrutto = r2(serviceBrutto);
    pflichtigBrutto = r2(pflichtigBrutto);

    const explicitPausch = verordnung.pauschZuzahlung ?? item?.pauschZuzahlung;
    if (verordnung.pauschaleFrei === true || item?.pauschaleFrei === true) {
      pauschZuzahlung = 0.00;
    } else if (explicitPausch !== undefined && explicitPausch !== null && explicitPausch !== '') {
      pauschZuzahlung = Math.max(0, Math.min(blattgebuehr, r2(num(explicitPausch)), r2(pflichtigBrutto - prozZuzahlung)));
    } else {
      pauschZuzahlung = Math.max(0, Math.min(blattgebuehr, r2(pflichtigBrutto - prozZuzahlung)));
    }
    pauschZuzahlung = r2(pauschZuzahlung);

    const gesZuzahlung = r2(prozZuzahlung + pauschZuzahlung);

    if (gesZuzahlung <= 0) {
      const e = /** @type {DtaError} */ (new Error(
        'VKZ 03: Zuzahlungsforderung ergibt 0,00 € — Nullforderungen sind unzulässig (GZF muss > 0 sein).'
      ));
      e.status = 422;
      throw e;
    }

    return {
      brutto: 0.00,
      serviceBrutto,
      prozZuzahlung,
      pauschZuzahlung,
      gesZuzahlung,
      netto: gesZuzahlung,
    };
  }

  // --- Non-VKZ 03 (VKZ 01 / 02 / 04) ---
  const serviceBrutto = r2(sessions.reduce((a, s) => a + num(s.einzelbetrag) * num(s.anzahl || 1), 0));
  const kz = String(verordnung.zuzahlungskennzeichen ?? '').trim();

  if (kz === '3' || kz === '4' || kz === '5') {
    let pflichtigBrutto = 0;
    prozZuzahlung = r2(sessions.reduce((a, s) => {
      const anzahl = num(s.anzahl || 1);
      const einzel = num(s.einzelbetrag);
      const frei = s.position_frei === true;
      const sessionZu = calcSessionZuzahlung({
        preis_eur: einzel,
        zuzahlung_eur_position: s.zuzahlungProPos,
        position_frei: frei,
      });
      if (!frei && sessionZu > 0) {
        pflichtigBrutto += einzel * anzahl;
      }
      return a + sessionZu * anzahl;
    }, 0));
    pflichtigBrutto = r2(pflichtigBrutto);

    const explicitPausch = verordnung.pauschZuzahlung ?? item?.pauschZuzahlung;
    // Bei KZ '5' (Wechsel von befreit -> pflichtig während der Behandlung) war der
    // erste Behandlungstag definitionsgemäß zuzahlungsfrei; ohne explizite Vorgabe
    // fällt daher keine Verordnungsblattgebühr an (§ 61 S. 3 SGB V).
    const pauschFrei = verordnung.pauschaleFrei === true || item?.pauschaleFrei === true ||
      (kz === '5' && verordnung.pauschaleFrei === undefined && explicitPausch === undefined);
    if (pauschFrei) {
      pauschZuzahlung = 0.00;
    } else if (explicitPausch !== undefined && explicitPausch !== null && explicitPausch !== '') {
      pauschZuzahlung = Math.max(0, Math.min(blattgebuehr, r2(num(explicitPausch)), r2(pflichtigBrutto - prozZuzahlung)));
    } else {
      pauschZuzahlung = Math.max(0, Math.min(blattgebuehr, r2(pflichtigBrutto - prozZuzahlung)));
    }
    pauschZuzahlung = r2(pauschZuzahlung);
  }
  const gesZuzahlung = r2(prozZuzahlung + pauschZuzahlung);
  const netto = r2(serviceBrutto - gesZuzahlung);
  return { brutto: serviceBrutto, prozZuzahlung, pauschZuzahlung, gesZuzahlung, netto };
}

/**
 * Die eine SLLA einer Gesamtrechnung: FKT und REC einmal, danach je Verordnung ein Block INV … BES/GZF in der übergebenen Reihenfolge.
 * @param {{
 *   prescriptions: DtaBeleg[],
 *   rechnung: DtaRechnung,
 *   absender: DtaLeistungserbringer,
 *   kostentraegerIk: string,
 *   krankenkasseIk: string,
 *   vkz: string,
 *   nachrichtenreferenz: number,
 *   versionsnummer?: string,
 * }} opts
 * @returns {string[]}
 */
function buildSLLAMessage({
  prescriptions,
  rechnung,
  absender,
  kostentraegerIk,
  krankenkasseIk,
  vkz,
  nachrichtenreferenz,
  versionsnummer = '21',
}) {
  const lines = [
    ...buildSLLA_FKT({
      vkz,
      ikLeistungserbringer: absender.ik,
      ikKostentraeger:      kostentraegerIk,
      // Karten-IK und Kostenträger-IK sind zwei Felder (Anlage 1 TP5 V21 §5.5.3.1);
      // der frühere Rückfall auf die Kostenträger-IK ist am 30.09.2026 entfernt
      // (gkv-302): er schrieb bei Ersatzkassen die falsche IK in Mussfeld 5.
      ikKrankenkasse:       krankenkasseIk,
      ikRechnungssteller:   rechnung.rechnungsstellerIk && rechnung.rechnungsstellerIk !== absender.ik
                              ? rechnung.rechnungsstellerIk : '',
    }),
    ...buildSLLA_REC({
      sammelRechnungsnummer: rechnung.sammelRechnungsnummer,
      einzelRechnungsnummer: rechnung.einzelRechnungsnummer || '0',
      rechnungsdatum:        rechnung.datum,
      rechnungsart:          rechnung.rechnungsart || '1',
    }),
    ...prescriptions.flatMap(p => buildSLLAFall(p, vkz)),
  ];

  return [
    buildUNH({ nachrichtenreferenz, nachrichtenart: 'SLLA', versionsnummer }),
    ...lines,
    buildUNT({ segmentCount: lines.length + 2, nachrichtenreferenz }),
  ];
}

/**
 * Block INV … BES/GZF einer Verordnung innerhalb der SLLA. Der Ursprungsbezug (URI) gehört in den Block (Kap. 5.5.3.1: 1 je INV).
 * @param {DtaBeleg} prescription
 * @param {string} vkz
 * @returns {string[]}
 */
function buildSLLAFall(prescription, vkz) {
  const { patient, doctor, verordnung, tarif, sessions, urspruenglich } = prescription;
  const totals = calcAbrechnungsfallTotals(prescription, vkz);

  const lines = [
    ...buildSLLA_INV({
      versichertennummer:           patient.kvnr,
      versichertenstatus:           patient.versichertenstatus,
      beleginformation:             '',
      belegnummer:                  patient.belegnummer,
      kennzeichenBesondereVersorgung: '',
    }),
  ];

  if (vkz === '03') {
    if (!urspruenglich) {
      const e = /** @type {DtaError} */ (new Error(
        'Ursprüngliche Rechnungsinformation (URI) fehlt für Korrekturverfahren (VKZ 03) ' +
        '— Anlage 1 TP5 V21 § 5.5.3.1.'
      ));
      e.status = 422;
      throw e;
    }
    const origIk = String(urspruenglich.ikLeistungserbringer ?? urspruenglich.origIkLeistungserbringer ?? '').trim();
    if (!/^\d{9}$/.test(origIk)) {
      const e = /** @type {DtaError} */ (new Error(
        `URI: Ursprüngliche Absender-IK "${origIk}" ungültig (9 Stellen erwartet) — Anlage 1 TP5 V21 § 5.5.3.1.`
      ));
      e.status = 422;
      throw e;
    }
    if (!isValidIkChecksum(origIk)) {
      const e = /** @type {DtaError} */ (new Error(
        `URI: Ursprüngliche Absender-IK "${origIk}" Prüfziffer ungültig — Anlage 1 TP5 V21 § 5.5.3.1.`
      ));
      e.status = 422;
      throw e;
    }
    const origSammel = String(urspruenglich.sammelRechnungsnummer ?? urspruenglich.origSammelRechnungsnummer ?? '').trim();
    if (!origSammel) {
      const e = /** @type {DtaError} */ (new Error('URI: Ursprüngliche Sammelrechnungsnummer fehlt — Anlage 1 TP5 V21 § 5.5.3.1.'));
      e.status = 422;
      throw e;
    }
    if (origSammel.length > 14) {
      const e = /** @type {DtaError} */ (new Error(`URI: Ursprüngliche Sammelrechnungsnummer > 14 Zeichen (${origSammel.length}) — Anlage 1 TP5 V21 § 5.5.3.1.`));
      e.status = 422;
      throw e;
    }
    if (!/^[A-Za-z0-9]+([-/][A-Za-z0-9]+)*$/.test(origSammel)) {
      const e = /** @type {DtaError} */ (new Error(`URI: Ursprüngliche Sammelrechnungsnummer "${origSammel}" enthält unzulässige Zeichen — Anlage 1 TP5 V21 § 5.5.3.1.`));
      e.status = 422;
      throw e;
    }
    const origDatum = parseDate(urspruenglich.rechnungsdatum ?? urspruenglich.origRechnungsdatum);
    if (!origDatum) {
      const e = /** @type {DtaError} */ (new Error('URI: Ursprüngliches Rechnungsdatum fehlt oder ungültig — Anlage 1 TP5 V21 § 5.5.3.1.'));
      e.status = 422;
      throw e;
    }
    const origBeleg = String(urspruenglich.belegnummer ?? urspruenglich.origBelegnummer ?? '').trim();
    if (!origBeleg) {
      const e = /** @type {DtaError} */ (new Error('URI: Ursprüngliche Belegnummer fehlt — Anlage 1 TP5 V21 § 5.5.3.1.'));
      e.status = 422;
      throw e;
    }
    if (!isValidBelegnummer(origBeleg)) {
      const e = /** @type {DtaError} */ (new Error(`URI: Ursprüngliche Belegnummer "${origBeleg}" ungültig — Anlage 1 TP5 V21 § 5.5.3.1.`));
      e.status = 422;
      throw e;
    }

    lines.push(...buildSLLA_URI({
      origIkLeistungserbringer:  origIk,
      origSammelRechnungsnummer: origSammel,
      origEinzelRechnungsnummer: urspruenglich.einzelRechnungsnummer ?? urspruenglich.origEinzelRechnungsnummer ?? '0',
      origRechnungsdatum:        origDatum,
      origBelegnummer:           origBeleg,
    }));
  } else if (vkz === '02' || vkz === '04') {
    if (!urspruenglich) {
      const e = /** @type {DtaError} */ (new Error(
        `Ursprüngliche Rechnungsinformation (URI) fehlt für Korrekturverfahren (VKZ ${vkz}) — Anlage 1 TP5 V21 § 7.2.`
      ));
      e.status = 422;
      throw e;
    }
    lines.push(...buildSLLA_URI({
      origIkLeistungserbringer:  /** @type {string} */ (urspruenglich.ikLeistungserbringer ?? urspruenglich.origIkLeistungserbringer),
      origSammelRechnungsnummer: /** @type {string} */ (urspruenglich.sammelRechnungsnummer ?? urspruenglich.origSammelRechnungsnummer),
      origEinzelRechnungsnummer: urspruenglich.einzelRechnungsnummer ?? urspruenglich.origEinzelRechnungsnummer ?? '0',
      origRechnungsdatum:        /** @type {Date | string} */ (urspruenglich.rechnungsdatum ?? urspruenglich.origRechnungsdatum),
      origBelegnummer:           /** @type {string} */ (urspruenglich.belegnummer ?? urspruenglich.origBelegnummer),
    }));
  } else if (vkz !== '01' && urspruenglich) {
    lines.push(...buildSLLA_URI({
      origIkLeistungserbringer:  /** @type {string} */ (urspruenglich.ikLeistungserbringer ?? urspruenglich.origIkLeistungserbringer),
      origSammelRechnungsnummer: /** @type {string} */ (urspruenglich.sammelRechnungsnummer ?? urspruenglich.origSammelRechnungsnummer),
      origEinzelRechnungsnummer: urspruenglich.einzelRechnungsnummer ?? urspruenglich.origEinzelRechnungsnummer ?? '0',
      origRechnungsdatum:        /** @type {Date | string} */ (urspruenglich.rechnungsdatum ?? urspruenglich.origRechnungsdatum),
      origBelegnummer:           /** @type {string} */ (urspruenglich.belegnummer ?? urspruenglich.origBelegnummer),
    }));
  }

  lines.push(...buildSLLA_NAD({
    nachname:           patient.nachname,
    vorname:            patient.vorname,
    geburtsdatum:       patient.geburtsdatum,
    strasse:            patient.strasse,
    plz:                patient.plz,
    ort:                patient.ort,
    laenderkennzeichen: patient.laenderkennzeichen,
  }));

  if (verordnung.imageLink) {
    lines.push(...buildSLLA_IMG(verordnung.imageLink));
  }
  if (verordnung.evoId) {
    lines.push(...buildSLLA_EVO({ evoId: verordnung.evoId }));
  }

  const kz = String(verordnung.zuzahlungskennzeichen ?? '').trim();
  const hatZuzahlung = kz === '3' || kz === '4' || kz === '5' || totals.gesZuzahlung > 0;

  for (let sIndex = 0; sIndex < sessions.length; sIndex++) {
    const s = sessions[sIndex];
    let anzahl = s.anzahl || 1;
    let einzelbetrag = s.einzelbetrag;
    let zuzahlung = hatZuzahlung
      ? calcSessionZuzahlung({ preis_eur: num(s.einzelbetrag), zuzahlung_eur_position: s.zuzahlungProPos, position_frei: s.position_frei === true })
      : '';

    if (vkz === '03') {
      const parsed = parseVkz03Session(s, sIndex);
      anzahl = parsed.anzahl;
      einzelbetrag = parsed.einzelbetrag;
      zuzahlung = parsed.numZu;
    }

    lines.push(...buildSLLA_EHE({
      abrechnungscode:  tarif.abrechnungscode,
      tarifkennzeichen: tarif.tarifkennzeichen,
      positionsnummer:  s.positionsnummer,
      anzahl,
      einzelbetrag,
      datumLeistung:    s.datumLeistung,
      zuzahlung,
      kilometer:        s.kilometer != null ? s.kilometer : '',
    }));
    if (s.text)    lines.push(...buildSLLA_TXT({ text: s.text }));
    if (s.mwsSatz) lines.push(...buildSLLA_MWS({ satz: s.mwsSatz, betrag: s.mwsBetrag }));
  }

  lines.push(...buildSLLA_ZHE({
    bsnr:                          doctor?.bsnr || '999999999',
    lanr:                          doctor?.lanr || '999999999',
    verordnungsdatum:              verordnung.ausstellungsdatum,
    zuzahlungskennzeichen:         verordnung.zuzahlungskennzeichen,
    diagnosegruppe:                verordnung.diagnosegruppe || '9999',
    verordnungsartHeilmittel:      verordnung.verordnungsart,
    verordnungsbesonderheiten:     verordnung.verordnungsbesonderheiten || '',
    unfallkennzeichen:             verordnung.unfallkennzeichen || '',
    bvgSonstigesSer:               verordnung.bvgSonstigesSer || '',
    therapieberichtAngefordert:    verordnung.therapieberichtAngefordert ? '1' : '',
    hausbesuch:                    verordnung.hausbesuch ? '1' : '',
    leitsymptomatik:               verordnung.leitsymptomatik,
    patientenLeitsymptomatik:      verordnung.patLeitsymptomatik || '',
    dringlicherBehandlungsbedarf:  verordnung.dringend ? '1' : '0',
    heilmittelBereich:             verordnung.heilmittelBereich || '1',
    therapiefrequenz:              verordnung.therapiefrequenz,
  }));

  // DIA (M, 1..n) — je Diagnose ein eigenes Segment (Anlage 1 TP5 V21,
  // Kap. 5.5.3.3, S. 72).
  //
  // Vorher ging genau ein DIA hinaus, und der podologische Mapper hat seine
  // zwei ICD-Kodes vorher mit einem Komma zusammengeklebt. Das Feld ist
  // an..12 fuer EINEN Schluessel — die Annahmestelle liest "E11.40,I70.24"
  // nicht als zwei Diagnosen, sondern als einen unbekannten Kode und setzt ab.
  //
  // `icd10Liste` ist der neue Weg, `icd10` bleibt als Einzelwert zulaessig
  // (so rufen die Fixtures und der physiotherapeutische Pfad heute auf). Der
  // Komma-Split ist Absicht und kein Rest: er faengt Altbestaende ein, die den
  // zusammengeklebten String noch mitbringen.
  // Bindestrich am Ende ("E11.7-") entfernen, damit das DIA-Segment nie einen Strich bekommt (gkv-302 30.09.2026, ICD-10-GM 2026 Metadaten Feld 7).
  // Sonderzeichen (†*!) und Zusätze (GVZA, LRB) vor DTA-Übermittlung entfernen (gkv-302 01.10.2026, Anlage 1 TP5 V21 §5.5.3.3 DIA).
  const icdListe = (Array.isArray(verordnung.icd10Liste) && verordnung.icd10Liste.length
      ? verordnung.icd10Liste
      : String(verordnung.icd10 || '').split(','))
    .map(s => icdFuerDta(String(s ?? '').trim()))
    .filter(Boolean);

  if (icdListe.length === 0) {
    // Kein Kode — dann traegt der Freitext die Diagnose. Mindestens ein DIA
    // muss stehen, das Segment ist Mussfeld.
    lines.push(...buildSLLA_DIA({ icd10: '', text: verordnung.diagnosetext || '' }));
  } else {
    // Der Freitext gehoert zur Hauptdiagnose, nicht an jede Zeile — sonst
    // stuende derselbe Befund mehrfach in der Datei.
    icdListe.forEach((kode, idx) => {
      lines.push(...buildSLLA_DIA({
        icd10: kode,
        text:  idx === 0 ? (verordnung.diagnosetext || '') : '',
      }));
    });
  }

  if (verordnung.genehmigung) {
    lines.push(...buildSLLA_SKZ({
      genehmigungskennzeichen: verordnung.genehmigung.kennzeichen,
      genehmigungsdatum:       verordnung.genehmigung.datum,
      artGenehmigung:          verordnung.genehmigung.art,
    }));
  }

  if (vkz === '03') {
    lines.push(...buildSLLA_GZF({
      gesZuzahlungForderung:    totals.gesZuzahlung,
      prozZuzahlungForderung:   totals.prozZuzahlung,
      pauschZuzahlungForderung: totals.pauschZuzahlung,
    }));
  } else {
    const besAktiv = totals.gesZuzahlung > 0;
    lines.push(...buildSLLA_BES({
      brutto:          totals.brutto,
      gesZuzahlung:    besAktiv ? totals.gesZuzahlung : '',
      prozZuzahlung:   besAktiv ? totals.prozZuzahlung : '',
      pauschZuzahlung: besAktiv ? totals.pauschZuzahlung : '',
      // pauschKorrektur only for VKZ '04'
      pauschKorrektur: vkz === '04' && prescription.pauschKorrektur != null
                         ? prescription.pauschKorrektur : '',
    }));
  }

  return lines;
}

/**
 * @param {{
 *   rechnung: DtaRechnung,
 *   absender: DtaLeistungserbringer,
 *   empfaenger: DtaKostentraeger,
 *   kostentraegerIk: string,
 *   krankenkasseIk: string,
 *   vkz: string,
 *   perStatusTotals: DtaStatusTotals[],
 *   gesamtTotals: DtaGesamtTotals,
 *   nachrichtenreferenz: number,
 *   ust?: SlgaUstParams,
 *   skonto?: SlgaSkoParams[],
 *   rechnungssteller?: DtaRechnungssteller,
 *   sammelrechnung?: string,
 *   versionsnummer?: string,
 * }} opts
 * @returns {{ lines: string[] }}
 */
function buildSLGAMessage({
  rechnung, absender, empfaenger, kostentraegerIk, krankenkasseIk,
  vkz, perStatusTotals, gesamtTotals, nachrichtenreferenz,
  ust, skonto, rechnungssteller,
  sammelrechnung = '',            // 'J' = Sammelrechnungs-SLGA, '' = Gesamtrechnungs-SLGA
  versionsnummer = '21',
}) {
  const istSammel = sammelrechnung === 'J';
  const lines = [
    ...buildSLGA_FKT({
      vkz,
      sammelrechnung,
      ikLeistungserbringer:     absender.ik,
      ikKostentraeger:          kostentraegerIk,
      // Kein Rückfall auf die Kostenträger-IK (gkv-302, 30.09.2026) — ein leeres
      // Feld wirft in buildSLGA_FKT. In der Sammelrechnungs-SLGA bleibt es leer
      // (Kap. 5.5.2 S. 32).
      ikKrankenkasse:           istSammel ? '' : (krankenkasseIk || ''),
      ikAbsenderDatei:          absender.ik,
    }),
    ...buildSLGA_REC({
      sammelRechnungsnummer: rechnung.sammelRechnungsnummer,
      einzelRechnungsnummer: rechnung.einzelRechnungsnummer || '0',
      rechnungsdatum:        rechnung.datum,
      rechnungsart:          rechnung.rechnungsart || '1',
    }),
  ];
  // UST gehoert NICHT in die Sammelrechnungs-SLGA (Kap. 5.5.2 S. 34).
  if (ust && !istSammel) lines.push(...buildSLGA_UST(ust));
  if (Array.isArray(skonto)) for (const s of skonto) lines.push(...buildSLGA_SKO(s));

  // GES rows: '00' = total, then per-Versichertenstatus
  const gesRows = [{ status: '00', ...gesamtTotals }, ...perStatusTotals];
  if (gesRows.length < 2) {
    // Mindestens zwei Zeilen sind Pflicht. Ohne Aufschluesselung ist der
    // ehrliche Wert '99' ("nicht zuzuordnende Status", § 8.1.6) — hier stand
    // frueher '1', das ist gar kein Summenstatus, sondern die erste Stelle
    // eines Versichertenstatus.
    gesRows.push({ status: '99', ...gesamtTotals });
  }
  lines.push(...buildSLGA_GES(gesRows.map(r => ({
    status:          r.status,
    rechnungsbetrag: vkz === '03' ? r.gesZuzahlung : r.netto,
    brutto:          vkz === '03' ? 0 : r.brutto,
    zuzahlung:       r.gesZuzahlung,
  }))));

  lines.push(...buildSLGA_NAM({
    name1: rechnungssteller?.name || absender.name || 'Praxis',
    name2: rechnungssteller?.kontakt || '',
    name3: rechnungssteller?.telefon || '',
    name4: rechnungssteller?.email || '',
  }));

  const unh = buildUNH({ nachrichtenreferenz, nachrichtenart: 'SLGA', versionsnummer });
  const unt = buildUNT({ segmentCount: lines.length + 2, nachrichtenreferenz });
  return { lines: [unh, ...lines, unt] };
}

/**
 * @param {DtaInput} opts
 * @returns {DtaBuildResult}
 */
export function buildDtaFile({
  absender,         // { ik, name }
  empfaenger,       // { ik, name }
  rechnung,         // { sammelRechnungsnummer, einzelRechnungsnummer?, datum, datennummer, rechnungsart?, anwendungsreferenz? }
  prescriptions,    // array
  kind = 'echt',    // 'echt' | 'test' | 'erprobung'
  vkz = '01',
  rechnungssteller, // optional override for NAM
  ust,              // optional UST segment
  skonto,           // optional SKO segments array
  preflight = true, // run DMRZ-style preflight before building; set false to skip (dev only)
  // --- Dateieinheit (Anlage 1 TP5 V21, Kap. 5.3.1) -------------------------
  davIk,            // IK der Datenannahmestelle, für die diese Datei bestimmt ist
  kassenart,        // 'AO'|'EK'|'BK'|'IK'|'BN'|'LK'|'GK'|'SB'
  // Transfernummer (0..999) — Anhang 1 § 4.3 nennt keinen Wertebereich; der
  // Bereich stammt aus GGT Anlage 2, Feld TRANSFER_NUMMER ("Sie wird ab '999' wieder auf '0' gesetzt").
  // Seit 20.09.2026 vergibt der Aufrufer sie zwingend aus einem dauerhaften
  // Zaehler je (Absender-IK, Empfaenger-IK) ueber `naechste_transfernummer()`
  // (Migration 0029). Der frühere Notweg (Modulo aus datennummer) ist
  // ersatzlos entfernt, da die Spezifikation ausdrücklich untersagt, die
  // Transfernummer aus der Vorlaufsatz-Nummer abzuleiten.
  transfernummer: transfernummerVorgabe,
  // Sammelrechnung vorgeben. Ohne Vorgabe entscheidet der Builder (`istSammel` unten). Mit der Rechnungsart hat das nichts zu tun:
  // Sie bleibt 1 (Selbstabrechner), 3 hiesse Abrechnungsstelle mit Inkassovollmacht (Anlage 3 § 8.1.4).
  sammelrechnung = false,
  // Optional: { 'E11.7': false, … } — nur `false` erzeugt die Warnung V:01016
  // (nicht endständiger ICD). Ohne Angabe ändert sich nichts.
  icdTerminal,
}) {
  /** @type {PreflightFinding[]} */
  let preflightWarnings = [];
  if (preflight) {
    // `rechnungssteller` kommt seit 20.09.2026 mit: aus ihm entsteht das
    // NAM-Segment (..30 Zeichen), und der Preflight prueft jetzt dessen Laenge
    // (Schritt 1.9 d). Ohne die Uebergabe haette er `absender.name` geprueft
    // und damit einen anderen Wert als den, der tatsaechlich in die Datei geht.
    const pf = runPreflight({ absender, empfaenger, rechnung, prescriptions, vkz, rechnungssteller, icdTerminal });
    preflightWarnings = pf.warnings || [];
    if (!pf.ok) {
      const summary = pf.errors.slice(0, 5).map(e => `[${e.code}] ${e.where}: ${e.message}`).join('; ');
      const err = /** @type {DtaError} */ (new Error(`Preflight failed (${pf.errors.length} errors): ${summary}`));
      err.preflight = pf;
      throw err;
    }
  }
  if (!absender?.ik || !empfaenger?.ik) throw new Error('absender.ik and empfaenger.ik are required');
  // Korkuluk (compliance/LEGAL_DECISIONS.md, 2026-09-21): die künftige
  // Software-Hersteller-IK (ARGE·IK Klassifikation 68) darf niemals als
  // Absender einer Echtbetrieb-Datei auftauchen — nur Testverfahren.
  // No-Op, solange SOFTWARE_HERSTELLER_IK (software-hersteller-ik.js) `null` ist.
  assertNichtSoftwareHerstellerIkAlsAbsender({ kind, absenderIk: absender.ik });
  if (!Array.isArray(prescriptions) || prescriptions.length === 0) {
    throw new Error('at least one prescription required');
  }
  validateVerarbeitungskennzeichen(vkz);
  prescriptions.forEach((p, i) => {
    if (!p.verordnung?.verordnungsart) {
      throw new Error(`prescription[${i}].verordnung.verordnungsart required`);
    }
    validateVerordnungsart(p.verordnung.verordnungsart);
    validateZuzahlungskennzeichen(/** @type {string} */ (p.verordnung.zuzahlungskennzeichen));
    if (vkz === '03') {
      const kz = String(p.verordnung.zuzahlungskennzeichen ?? '').trim();
      if (kz === '0' || kz === '3' || !['1', '2', '5'].includes(kz)) {
        const e = /** @type {DtaError} */ (new Error(
          `prescription[${i}].verordnung.zuzahlungskennzeichen "${kz}" ist für VKZ 03 unzulässig ` +
          '(erlaubt sind nur 1, 2 oder 5) — Anlage 1 TP5 V21 Kap. 7.4.2.'
        ));
        e.status = 422;
        throw e;
      }
    }
    const ac = String(p.tarif?.abrechnungscode ?? '').trim();
    if (!ac) throw new Error(`prescription[${i}].tarif.abrechnungscode fehlt`);
    if (!isPhysioAbrechnungscode(ac)) {
      throw new Error(`prescription[${i}].tarif.abrechnungscode "${ac}" is not a Heilmittel code (Leistungsbereich B)`);
    }
  });

  // --- Dateieinheit pruefen (Kap. 5.3.1) -----------------------------------
  //
  // Eine DTA-Datei gehoert genau EINER Datenannahmestelle und EINER Kassenart.
  // Kommt ein Gemisch herein, ist das kein Fall zum Zurechtbiegen: welche
  // Zeile in welche Datei gehoert, kann der Builder nicht wissen — das weiss
  // nur der Aufrufer, der die Kassen ausgewaehlt hat. Also abweisen statt
  // still die erste nehmen. (Genau der Fehler, den der alte Code eine Ebene
  // tiefer machte: prescriptions[0].kostentraegerIk fuer die ganze Datei.)
  //
  // Solange die Rezepte die beiden Felder nicht tragen — heute ist das so —
  // ist die Pruefung wirkungslos und aendert nichts an der Ausgabe.
  const davSet = new Set(), kassenartSet = new Set();
  for (const p of prescriptions) {
    if (p.verordnung.davIk)     davSet.add(p.verordnung.davIk);
    if (p.verordnung.kassenart) kassenartSet.add(p.verordnung.kassenart);
  }
  if (davIk)     davSet.add(davIk);
  if (kassenart) kassenartSet.add(kassenart);
  if (davSet.size > 1) {
    throw new Error(
      `Datei enthält mehrere Datenannahmestellen (${[...davSet].join(', ')}). ` +
      `Eine DTA-Datei gilt genau einer DAV × Kassenart — Anlage 1 TP5 V21, Kap. 5.3.1.`
    );
  }
  if (kassenartSet.size > 1) {
    throw new Error(
      `Datei enthält mehrere Kassenarten (${[...kassenartSet].join(', ')}). ` +
      `Eine DTA-Datei gilt genau einer DAV × Kassenart — Anlage 1 TP5 V21, Kap. 5.3.1.`
    );
  }

  const testIndikator = kind === 'echt' ? '2' : kind === 'erprobung' ? '1' : '0';
  const erstellungsdatum = rechnung.datum || new Date();
  const versionsnummer = tp5VersionFuerDatum(erstellungsdatum);

  // Zwei getrennte Namen (gkv-302 Audit 10.09.2026, Anhang 1 zur Anlage 1 TP5
  // Kap. 4) — vorher trug ein einziger 16-stelliger String beide Rollen und
  // erfuellte keine davon spezifikationsgemaess:
  //   logischerDateiname     → UNB-Anwendungsreferenz (unten) + Auftragsdatei-Feld
  //                            "DATEINAME" (auftragsdatei.js, seit 17.09.2026 erzeugt)
  //   physikalischerDateiname → Storage-Dateiname, `abrechnung.dateiname`, Download
  const logischerDateiname = buildLogischerDateiname({
    absenderIk:       absender.ik,
    rolle:            'S', // Selbstabrechner — Praxura ist kein Abrechnungsdienstleister
    abrechnungsmonat: (erstellungsdatum instanceof Date ? erstellungsdatum : new Date(erstellungsdatum)).getMonth() + 1,
  });
  // Transfernummer ist auf 0..999 begrenzt (Anhang 1 § 4.3 nennt keinen Wertebereich;
  // der Bereich stammt aus GGT Anlage 2, Feld TRANSFER_NUMMER).
  //
  // Der Aufrufer MUSS sie zwingend vorgeben — aus `naechste_transfernummer()`
  // (Migration 0029), einem eigenen Zaehler je (Absender-IK, Empfaenger-IK).
  // Die Spezifikation stellt klar: die Transfernummer hat "keinen Bezug zur lfd. Nr.
  // des Vorlaufsatzes" (GGT Anlage 2 / Anhang 1 § 4.3). Der alte Notweg (Modulo aus
  // `rechnung.datennummer`) ist entfernt; fehlt oder ist die Vorgabe ungültig, wird geworfen.
  const tnr = Number(transfernummerVorgabe);
  if (!Number.isInteger(tnr) || tnr < 0 || tnr > 999) {
    throw new Error(
      `transfernummer must be an integer in [0, 999], got ${JSON.stringify(transfernummerVorgabe)}. ` +
      'Die Transfernummer muss vom Aufrufer ueber naechste_transfernummer() (Migration 0029) vergeben werden ' +
      'und darf gemaess GGT Anlage 2 / Anhang 1 § 4.3 nicht aus rechnung.datennummer abgeleitet werden ' +
      '("keinen Bezug zur lfd. Nr. des Vorlaufsatzes").'
    );
  }
  const transfernummer = tnr;
  const physikalischerDateiname = buildPhysikalischerDateiname({
    kind:           kind === 'echt' ? 'echt' : 'test',
    transfernummer,
  });
  const filename = physikalischerDateiname;

  // Betraege je Abrechnungsfall — in der Reihenfolge der Eingabe. Diese
  // Reihenfolge ist bindend: der Aufrufer haelt `prescriptions[i]` und seine
  // DB-Zeilen ueber den Index zusammen (abrechnung.routes.js, Belegnummer
  // einfrieren). Die Gruppierung unten arbeitet deshalb mit Indizes und
  // sortiert das Eingabe-Array nicht um.
  const fallTotals = prescriptions.map(p => calcAbrechnungsfallTotals(p, vkz));

  // Karten-IK der Zeile — Pflicht, kein Rückfall auf die Kostenträger-IK.
  /** @param {DtaBeleg} p @returns {string} */
  const kartenIkVon = (p) => kartenIkPflicht(p.verordnung);

  // Summen ueber eine Indexmenge — nie ueber die ganze Datei.
  //
  // Der Kern des Fehlers, den dieser Umbau behebt: die GES-Zeilen wurden aus
  // ALLEN Rezepten der Datei gebildet und in die eine SLGA geschrieben. Bei
  // einer zweiten Karten-IK sieht dann jede Kasse die Summe der jeweils
  // anderen mit. Das ist keine Dateiabweisung, sondern still falsche Zahlen —
  // die teurere Sorte Fehler.
  /**
   * @param {number[]} indizes
   * @returns {{ gesamt: DtaGesamtTotals, perStatus: DtaStatusTotals[] }}
   */
  function summenFuer(indizes) {
    /** @type {Map<string, { brutto: number, gesZuzahlung: number, netto: number, serviceBrutto: number }>} */
    const perStatus = new Map();
    let brutto = 0, gesZ = 0, serviceBruttoTotal = 0;
    for (const i of indizes) {
      const t = fallTotals[i];
      brutto += t.brutto;
      gesZ   += t.gesZuzahlung;
      serviceBruttoTotal += (t.serviceBrutto ?? t.brutto);
      // Nicht die erste Stelle des Versichertenstatus, sondern der daraus
      // abgeleitete Summenstatus (11/31/51/99) — § 8.1.6. Die alte Fassung
      // schrieb '01'/'03'/'05' in die GES-Zeile, Werte ohne Schluessel.
      const vs = summenstatusFuer(prescriptions[i].patient.versichertenstatus || '1');
      const cur = perStatus.get(vs) || { brutto: 0, gesZuzahlung: 0, netto: 0, serviceBrutto: 0 };
      cur.brutto       += t.brutto;
      cur.gesZuzahlung += t.gesZuzahlung;
      cur.netto        += t.netto;
      cur.serviceBrutto += (t.serviceBrutto ?? t.brutto);
      perStatus.set(vs, cur);
    }
    const isVkz03 = vkz === '03';
    return {
      gesamt: {
        brutto:       r2(brutto),
        gesZuzahlung: r2(gesZ),
        netto:        r2(isVkz03 ? gesZ : (brutto - gesZ)),
        ...(isVkz03 ? { serviceBrutto: r2(serviceBruttoTotal) } : {}),
      },
      perStatus: [...perStatus.entries()].map(([status, t]) => ({
        status,
        brutto:       r2(t.brutto),
        gesZuzahlung: r2(t.gesZuzahlung),
        netto:        r2(t.netto),
        ...(isVkz03 ? { serviceBrutto: r2(t.serviceBrutto) } : {}),
      })),
    };
  }

  // Zwei Ebenen: Kostenträger-IK → Karten-IK → Rezeptindizes.
  // Map haelt die Einfuegereihenfolge fest; bei genau einer Karten-IK — dem
  // heutigen Normalfall — entsteht daraus exakt eine Gruppe mit den Rezepten
  // in Eingabereihenfolge, also zeichengleich die bisherige Ausgabe.
  /** @type {Map<string, Map<string, number[]>>} */
  const nachKostentraeger = new Map();
  prescriptions.forEach((p, i) => {
    const ktIk     = p.verordnung.kostentraegerIk;
    const kartenIk = kartenIkVon(p);
    if (!nachKostentraeger.has(ktIk)) nachKostentraeger.set(ktIk, new Map());
    const nachKarte = /** @type {Map<string, number[]>} */ (nachKostentraeger.get(ktIk));
    if (!nachKarte.has(kartenIk)) nachKarte.set(kartenIk, []);
    /** @type {number[]} */ (nachKarte.get(kartenIk)).push(i);
  });

  // Die Rechnungsnummer muss fuer die Krankenkasse ohne weitere Merkmale eindeutig sein (Anlage 1 TP5 V21, Kap. 5.5.2). Rechnet ein
  // Kostentraeger fuer mehrere Krankenkassen-IK ab, braucht es deshalb je Gesamtrechnung eine Einzelnummer, und die gibt es nur mit
  // Sammelrechnung. Einzel- und Sammelrechnungen duerfen nicht in einer Datei gemischt sein (Kap. 5.3.2): Es gilt fuer die GANZE
  // Datei. `sammelrechnung: false` kann das nicht abwaehlen, sonst entstuende wieder zweimal dieselbe Nummer.
  const istSammel = sammelrechnung || [...nachKostentraeger.values()].some(nachKarte => nachKarte.size > 1);

  let nachrRef = 0;
  let einzelZaehler = 0;
  /** @type {string[]} */
  const allLines = [];
  /** @type {DtaGruppe[]} */
  const gruppen = [];

  for (const [ktIk, nachKarte] of nachKostentraeger) {
    // Erst die Gesamtrechnungen dieses Kostenträgers rechnen, dann — falls
    // Sammelrechnung — die Sammel-SLGA daraus aufaddieren. Aufaddiert werden
    // die bereits gerundeten Gruppensummen, nicht die Rohwerte: sonst kann die
    // Sammel-SLGA um einen Cent von der Summe ihrer Gesamtrechnungen abweichen.
    const teile = [...nachKarte.entries()].map(([kartenIk, indizes]) => ({
      kartenIk, indizes, ...summenFuer(indizes),
    }));

    if (istSammel) {
      /** @type {Map<string, { brutto: number, gesZuzahlung: number, netto: number }>} */
      const sammelPerStatus = new Map();
      let sBrutto = 0, sGesZ = 0, sNetto = 0;
      for (const t of teile) {
        sBrutto += t.gesamt.brutto;
        sGesZ   += t.gesamt.gesZuzahlung;
        sNetto  += t.gesamt.netto;
        for (const row of t.perStatus) {
          const cur = sammelPerStatus.get(row.status) || { brutto: 0, gesZuzahlung: 0, netto: 0 };
          cur.brutto       += row.brutto;
          cur.gesZuzahlung += row.gesZuzahlung;
          cur.netto        += row.netto;
          sammelPerStatus.set(row.status, cur);
        }
      }
      nachrRef += 1;
      allLines.push(...buildSLGAMessage({
        rechnung: { ...rechnung, einzelRechnungsnummer: '0' }, absender, empfaenger,
        kostentraegerIk: ktIk,
        krankenkasseIk:  '',            // Mussfeld-Verbot in der Sammel-SLGA
        vkz,
        perStatusTotals: [...sammelPerStatus.entries()].map(([status, t]) => ({
          status, brutto: r2(t.brutto), gesZuzahlung: r2(t.gesZuzahlung), netto: r2(t.netto),
        })),
        gesamtTotals: { brutto: r2(sBrutto), gesZuzahlung: r2(sGesZ), netto: r2(sNetto) },
        nachrichtenreferenz: nachrRef,
        ust, skonto, rechnungssteller,
        sammelrechnung: 'J',
        versionsnummer,
      }).lines);
    }

    for (const teil of teile) {
      // Ohne Sammelrechnung bleibt die Einzelrechnungsnummer, was sie heute
      // ist ('0'); mit Sammelrechnung zaehlt sie je Gesamtrechnung hoch und
      // muss in SLGA und der zugehoerigen SLLA gleich lauten.
      const einzelNr = istSammel
        ? String(++einzelZaehler)
        : (rechnung.einzelRechnungsnummer || '0');
      const rechnungFuerGruppe = { ...rechnung, einzelRechnungsnummer: einzelNr };

      nachrRef += 1;
      allLines.push(...buildSLGAMessage({
        rechnung: rechnungFuerGruppe,
        absender, empfaenger,
        kostentraegerIk: ktIk,
        krankenkasseIk:  teil.kartenIk,
        vkz,
        perStatusTotals: teil.perStatus,
        gesamtTotals:    teil.gesamt,
        nachrichtenreferenz: nachrRef,
        ust, skonto, rechnungssteller,
        sammelrechnung: '',
        versionsnummer,
      }).lines);

      nachrRef += 1;
      allLines.push(...buildSLLAMessage({
        prescriptions: teil.indizes.map(i => prescriptions[i]),
        rechnung: rechnungFuerGruppe,
        absender,
        kostentraegerIk: ktIk,
        krankenkasseIk:  teil.kartenIk,
        vkz,
        nachrichtenreferenz: nachrRef,
        versionsnummer,
      }));

      gruppen.push({
        kostentraegerIk:       ktIk,
        kartenIk:              teil.kartenIk,
        einzelRechnungsnummer: einzelNr,
        prescriptionIndices:   [...teil.indizes],
        prescriptionCount:     teil.indizes.length,
        totals:                teil.gesamt,
      });
    }
  }

  // Dateisumme — geht in KEIN GES-Segment, sondern nur in die
  // `abrechnung`-Zeile und den Begleitzettel. Aus den gerundeten
  // Gruppensummen gebildet, damit Datei- und Gruppenebene zusammenpassen.
  const isVkz03 = vkz === '03';
  const gesamt = {
    brutto:       r2(gruppen.reduce((a, g) => a + g.totals.brutto, 0)),
    gesZuzahlung: r2(gruppen.reduce((a, g) => a + g.totals.gesZuzahlung, 0)),
    netto:        r2(gruppen.reduce((a, g) => a + g.totals.netto, 0)),
    ...(isVkz03 ? { serviceBrutto: r2(gruppen.reduce((a, g) => a + (g.totals.serviceBrutto ?? g.totals.brutto), 0)) } : {}),
  };

  if (rechnung.anwendungsreferenz && rechnung.anwendungsreferenz !== logischerDateiname) {
    throw new Error('UNB-Anwendungsreferenz muss mit dem logischen Namen der Auftragsdatei übereinstimmen');
  }

  // UNB / UNZ wrap
  const unb = buildUNB({
    absenderIk:          absender.ik,
    empfaengerIk:        empfaenger.ik,
    erstellungsdatum,
    datennummer:         rechnung.datennummer,
    leistungsbereich:    'B',
    anwendungsreferenz:  rechnung.anwendungsreferenz || logischerDateiname,
    testIndikator,
  });
  const unz = buildUNZ({ messageCount: nachrRef, datennummer: rechnung.datennummer });

  // Kein UNA mehr (gkv-302 Audit 19.09.2026): die Anlage 1 TP5 V21 sieht das
  // Segment nicht vor, und in der echten, von der Kasse angenommenen
  // Referenzdatei steht es nicht. Begruendung ausfuehrlich in encoding.js.
  // Damit faellt auch das `- 1` weg, das vorher den UNA-Abschluss abzog.
  const content      = unb + allLines.join('') + unz;
  const segmentCount = segmenteTrennen(content).length;
  const byteLength   = Buffer.byteLength(content, 'latin1');

  // Selbstpruefung des erzeugten Datenstroms. Der Preflight oben sieht nur die
  // EINGABE; die beiden Formfehler, die der Audit vom 19.09.2026 gefunden hat
  // (ungepolsterte UNT/UNZ-Zaehler, Summenstatus '01' statt '11'), standen
  // ausschliesslich in der AUSGABE und konnten deshalb monatelang unbemerkt
  // bleiben. Ab hier liest die Pipeline einmal ihr eigenes Ergebnis.
  pruefeDatenstrom(content);

  // Auftragsdatei (Anhang 2 zur Anlage 1 TP5, Kap. 9, §3.1 — Nutzdatendatei
  // geht nie allein, die Dateien muessen "paarweise" ankommen). Ihr Feld
  // "DATEINAME" ist bewusst identisch zur UNB-Anwendungsreferenz oben.
  // Verschluesselung/Signatur/Uebermittlung sind bewusst NICHT Teil dieser
  // Funktion (Konsey 2026-09-17) — siehe auftragsdatei.js Kopfkommentar.
  const auftragsdatei = buildAuftragsdatei({
    absenderIk:          absender.ik,
    empfaengerIk:        empfaenger.ik,
    logischerDateiname,
    erstellungsdatum,
    transfernummer,
    nutzdateiByteLength: byteLength,
    kind,
  });

  return {
    filename,
    logischerDateiname,
    auftragsdatei,
    // Die tatsaechlich verwendete Transfernummer — der Aufrufer schreibt sie
    // auf `abrechnung.transfernummer`, damit ein zweiter Sendeversuch derselben
    // Datei dieselbe Nummer traegt (Anhang 1 § 4.3).
    transfernummer,
    content,
    segmentCount,
    messageCount: nachrRef,
    byteLength,
    totals: { ...gesamt, prescriptions: prescriptions.length, fallTotals },
    // Je Gesamtrechnung eine Zeile, in Erzeugungsreihenfolge. Der Aufrufer
    // braucht das fuer den Begleitzettel: pro Gesamtrechnung einer, und darin
    // die Karten-IK dieser Gruppe — nicht die des ersten Rezepts.
    gruppen,
    davIk:     davIk     || null,
    kassenart: kassenart || null,
    sammelrechnung: istSammel,
    preflightWarnings,
  };
}
