// § 302 SGB V Preflight Validator
//
// Run before uploading a DTA file to DMRZ / Datenannahmestelle.
// Mirrors the ~30 most common DMRZ rejection rules so the practice doesn't
// waste a submission cycle on trivial format errors.
//
// IMPORTANT: passing preflight is NOT a guarantee of acceptance. The real
// Annahmestelle additionally verifies:
//   - IK validity against the live Kostenträgerdatei (we can't replicate without daily refresh)
//   - ITSG digital signature (Sprint 9-10)
//   - Cross-file uniqueness (Datennummer per IK pair across all time)
// But it catches everything that's deterministic from the file content alone.
//
// Returns: { ok: boolean, errors: [{code, severity, where, message}], warnings: [...] }

import {
  VERARBEITUNGSKENNZEICHEN,
  VERORDNUNGSART_HEILMITTEL,
  ZUZAHLUNGSKENNZEICHEN,
  TARIFBEREICH,
  ABRECHNUNGSCODE,
  SUMMENSTATUS,
} from '../codes/anlage3_v22.js';
import { ohneSchienen } from '../codes/ergo-schienen-zeilen.js';
import { istGueltigerLegs, GUELTIGE_LEGS } from '../codes/legs.js';
import { LEITSYMPTOMATIK_MUSTER } from './leitsymptomatik.js';
import { icdFuerDta } from '../utils/icd-code.js';
import { icdDgPreflightBefund } from '../../ai/validators/icdDgRules.js';
import { getIcdDgRules } from '../../ai/validators/catalog.js';
import { behandlungstageJeDatum, TAGESHOECHSTZAHL } from '../utils/behandlungstage.js';
import { calcSessionZuzahlung, blattgebuehrFuer, ersterBehandlungstagAus } from '../zuzahlung/calculator.js';
import { pruefeAusgabeStruktur } from './output-validator.js';
import { isValidTwoDecimalPrecision } from './builder.js';
import { istStichtag } from '../../lib/berlin-tag.js';
import { sperrSatz, teileErgoTermine } from '../../lib/ergo-gueltigkeit.js';
import { hasKvnrChecksum, isDtaDecimal } from './strict-fields.js';
import { DIAGNOSEGRUPPEN } from '../../ai/catalogs/rezept-optionen.js';
import { bereichsRegeln } from '../../ai/validators/katalogRules.js';
import { FACHBEREICHE, fachbereichAusAbrechnungscode } from '../codes/fachbereich.js';

const DIAGNOSEGRUPPEN_KODE_SET = new Set(/** @type {readonly string[]} */ (DIAGNOSEGRUPPEN));

/**
 * @typedef {import('../../../module/typen/gkv.js').IK} IK
 * @typedef {import('../../../module/typen/gkv.js').Positionsnummer} Positionsnummer
 * @typedef {import('../../../module/typen/gkv.js').Abrechnungscode} Abrechnungscode
 * @typedef {import('../../../module/typen/gkv.js').Tarifkennzeichen} Tarifkennzeichen
 */

/**
 * @typedef {object} DtaLeistungserbringer
 * @property {IK} ik
 * @property {string} [name]
 */

/**
 * @typedef {object} DtaKostentraeger
 * @property {IK} ik
 * @property {string} [name]
 */

/**
 * @typedef {object} DtaRechnung
 * @property {string} sammelRechnungsnummer
 * @property {string | number} [einzelRechnungsnummer]
 * @property {Date | string} datum
 * @property {number | string} datennummer
 * @property {string} [rechnungsart]
 * @property {IK} [rechnungsstellerIk]
 * @property {string} [anwendungsreferenz]
 */

/**
 * @typedef {object} DtaRechnungssteller
 * @property {string} [name]
 * @property {string} [kontakt]
 * @property {string} [telefon]
 * @property {string} [email]
 */

/**
 * @typedef {object} DtaPatient
 * @property {string} [kvnr]
 * @property {string} [versichertenstatus]
 * @property {string} nachname
 * @property {string} vorname
 * @property {Date | string} geburtsdatum
 * @property {string} [strasse]
 * @property {string} [plz]
 * @property {string} [ort]
 * @property {string} [laenderkennzeichen]
 * @property {string} belegnummer
 */

/**
 * @typedef {object} DtaDoctor
 * @property {string} [lanr]
 * @property {string} [bsnr]
 */

/**
 * @typedef {object} DtaUnterbrechung
 * @property {Date | string} [von]
 * @property {Date | string} [bis]
 * @property {string} [grund]
 * @property {boolean} [dokumentiert]
 */

/**
 * @typedef {object} DtaGenehmigung
 * @property {string} kennzeichen
 * @property {Date | string} datum
 * @property {string} art
 */

/**
 * @typedef {object} DtaVerordnung
 * @property {Date | string} ausstellungsdatum
 * @property {string} [icd10]
 * @property {Array<string | null | undefined>} [icd10Liste]
 * @property {string} [diagnosetext]
 * @property {string} [diagnosegruppe]
 * @property {string} verordnungsart
 * @property {string} [verordnungsbesonderheiten]
 * @property {string} [unfallkennzeichen]
 * @property {string} [bvgSonstigesSer]
 * @property {boolean} [therapieberichtAngefordert]
 * @property {boolean} [berichtAngefordert]
 * @property {string} [berichtStatus]
 * @property {string} [rezeptart]
 * @property {boolean} [hausbesuch]
 * @property {string} leitsymptomatik
 * @property {string} [patLeitsymptomatik]
 * @property {boolean} [dringend]
 * @property {string} [heilmittelBereich]
 * @property {string | number} therapiefrequenz
 * @property {string | number} zuzahlungskennzeichen
 * @property {IK} kostentraegerIk
 * @property {IK} [krankenkasseIk]
 * @property {DtaGenehmigung} [genehmigung]
 * @property {import('./segments.js').SllaImgParams} [imageLink]
 * @property {string} [evoId]
 * @property {DtaUnterbrechung[]} [unterbrechungen]
 * @property {number | string | null} [pauschZuzahlung]
 * @property {boolean} [pauschaleFrei]
 * @property {IK} [davIk]
 * @property {string} [kassenart]
 * @property {string} [arztLanr]
 * @property {string} [arztBsnr]
 */

/**
 * @typedef {object} DtaTarif
 * @property {Abrechnungscode} abrechnungscode
 * @property {Tarifkennzeichen} tarifkennzeichen
 */

/**
 * @typedef {object} DtaPosition
 * @property {Positionsnummer} positionsnummer
 * @property {Date | string} datumLeistung
 * @property {number | string | null} [anzahl]
 * @property {number | string} einzelbetrag
 * @property {number | string | null} [zuzahlungProPos]
 * @property {boolean} [position_frei]
 * @property {number | string | null} [kilometer]
 * @property {string} [text]
 * @property {number | string} [mwsSatz]
 * @property {number | string | null} [mwsBetrag]
 * @property {string} [requiredCert]
 * @property {boolean} [hasCert]
 * @property {string} [therapistId]
 */

/**
 * @typedef {object} DtaUrspruenglich
 * @property {IK} [ikLeistungserbringer]
 * @property {IK} [origIkLeistungserbringer]
 * @property {string} [sammelRechnungsnummer]
 * @property {string} [origSammelRechnungsnummer]
 * @property {string | number} [einzelRechnungsnummer]
 * @property {string | number} [origEinzelRechnungsnummer]
 * @property {Date | string} [rechnungsdatum]
 * @property {Date | string} [origRechnungsdatum]
 * @property {string} [belegnummer]
 * @property {string} [origBelegnummer]
 */

/**
 * @typedef {object} DtaBeleg
 * @property {DtaPatient} patient
 * @property {DtaDoctor} [doctor]
 * @property {DtaVerordnung} verordnung
 * @property {DtaTarif} tarif
 * @property {DtaPosition[]} sessions
 * @property {DtaUrspruenglich} [urspruenglich]
 * @property {string} [vkz]
 * @property {string} [rezeptart]
 * @property {number | string | null} [pauschZuzahlung]
 * @property {boolean} [pauschaleFrei]
 * @property {number | string | null} [pauschKorrektur]
 */

/**
 * @typedef {object} DtaInput
 * @property {DtaLeistungserbringer} absender
 * @property {DtaKostentraeger} empfaenger
 * @property {DtaRechnung} rechnung
 * @property {DtaBeleg[]} prescriptions
 * @property {'echt' | 'test' | 'erprobung'} [kind]
 * @property {string} [vkz]
 * @property {DtaRechnungssteller} [rechnungssteller]
 * @property {import('./segments.js').SlgaUstParams} [ust]
 * @property {import('./segments.js').SlgaSkoParams[]} [skonto]
 * @property {boolean} [preflight]
 * @property {IK} [davIk]
 * @property {string} [kassenart]
 * @property {number | string} [transfernummer]
 * @property {boolean} [sammelrechnung]
 * @property {Record<string, boolean>} [icdTerminal]
 * @property {Record<string, import('../../ai/validators/icdDgRules.js').IcdDgRule> | null} [icdDgRegeln]
 */

/**
 * @typedef {object} PreflightFinding
 * @property {string} code
 * @property {'error' | 'warning'} severity
 * @property {string} where
 * @property {string} message
 */

/**
 * @typedef {object} PreflightTotals
 * @property {number} brutto
 * @property {number} zuzahlung
 * @property {number} netto
 * @property {number} [serviceBrutto]
 */

/**
 * @typedef {object} PreflightResult
 * @property {boolean} ok
 * @property {PreflightFinding[]} errors
 * @property {PreflightFinding[]} warnings
 * @property {PreflightTotals} [totals]
 */

/**
 * @typedef {Error & { status?: number, code?: string, fehler?: string[], preflight?: PreflightResult }} DtaError
 */

// ---------------------------------------------------------------------------
// Atomic field validators
// ---------------------------------------------------------------------------

// IK Prüfziffer per ARGE-IK spec (Modulo 10 algorithm):
//   - Position 1-2: Klassifikation (10..69 = Kostenträger, 80..99 = Leistungserbringer, 70..79 = Sonstige)
//   - Position 3-8: laufende Nummer
//   - Position 9:   Prüfziffer
// Algorithm: digits at pos 3..8 multiplied by [2,1,2,1,2,1]; cross-sum
// of products; sum mod 10 must equal Prüfziffer.
/**
 * @param {string | null | undefined} ik
 * @returns {boolean}
 */
export function isValidIkChecksum(ik) {
  if (!/^\d{9}$/.test(/** @type {string} */ (ik))) return false;
  const weights = [2, 1, 2, 1, 2, 1];
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    const prod = Number((/** @type {string} */ (ik))[i + 2]) * weights[i];
    sum += prod >= 10 ? (prod - 9) : prod;  // digit-sum of product
  }
  return (sum % 10) === Number((/** @type {string} */ (ik))[8]);
}

/**
 * @param {string | null | undefined} ik
 * @returns {'kostentraeger' | 'sonstige' | 'leistungserbringer' | null}
 */
export function ikKlassifikation(ik) {
  if (!/^\d{9}$/.test(/** @type {string} */ (ik))) return null;
  const pre = Number((/** @type {string} */ (ik)).slice(0, 2));
  if (pre >= 10 && pre <= 69) return 'kostentraeger';
  if (pre >= 70 && pre <= 79) return 'sonstige';
  if (pre >= 80 && pre <= 99) return 'leistungserbringer';
  return null;
}

// KVNR (Krankenversichertennummer, lebenslang): 1 capital letter + 9 digits.
// Checksum per §290 Anlage 1, not merely the printed shape.
/**
 * @param {unknown} kvnr
 * @returns {boolean}
 */
export function isValidKvnr(kvnr) {
  return hasKvnrChecksum(kvnr);
}

// Versichertenstatus: 5 chars, first digit 1/3/5/9 (Mitglied/Familie/Rentner/sonst).
/**
 * @param {string | null | undefined} vs
 * @returns {boolean}
 */
export function isValidVersichertenstatus(vs) {
  return /^[1359]\d{4}$/.test(vs || '');
}

// LANR (Lebenslange Arztnummer): 9 Ziffern.
//
// Ersatzwert bei fehlendem Wert ist 999999999 — Anlage 1 TP5 V21, Kap. 5.5.3.3
// (SLLA: B Heilmittel, ZHE-Segment): "Ist kein Wert vorhanden, ist das Feld mit
// '999999999' zu übermitteln". Nicht 999999900 — das ist die KBV-Pseudo-LANR
// aus dem §295-Kontext und gehört nicht in die §302-Heilmittelabrechnung.
// (333333300 gilt ausschliesslich für SLLA: O / SAPV, nicht für Heilmittel.)
export const LANR_ERSATZWERT = '999999999';
export const BSNR_ERSATZWERT = '999999999';

/**
 * @param {string | null | undefined} lanr
 * @returns {boolean}
 */
export function isValidLanr(lanr) {
  if (lanr === LANR_ERSATZWERT) return true;
  if (!/^\d{9}$/.test(lanr || '')) return false;
  // Mod-10 check: pos 1-6 with alternating weights 4,9,4,9,4,9 (KBV spec)
  const weights = [4, 9, 4, 9, 4, 9];
  let sum = 0;
  for (let i = 0; i < 6; i++) {
    const prod = Number((/** @type {string} */ (lanr))[i]) * weights[i];
    sum += prod;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number((/** @type {string} */ (lanr))[6]);  // Fachgruppe at pos 8-9 not part of checksum
}

// BSNR (Betriebsstättennummer): 9 digits, dummy 999999999 allowed.
/**
 * @param {string | null | undefined} bsnr
 * @returns {boolean}
 */
export function isValidBsnr(bsnr) {
  return /^\d{9}$/.test(bsnr || '');
}

// ICD-10-GM: Buchstabe + 2 Ziffern + optional .1-2 Ziffern + optional Sonderzeichen (†*!) + Diagnosesicherheit (GVZA) / Seitenlokalisation (LRB).
// B neu, †*! neu, Buchstaben nach dem Punkt nicht mehr erlaubt (Beleg: in icd10_titles hat kein Kode einen Buchstaben nach dem Punkt).
// Vor der Prüfung: trim, Großbuchstaben, Leerzeichen weg, EIN †/*/! und ein Strich nur am Ende weg — gleiche Zerlegung wie icdFuerDta (gkv-302 01.10.2026).
/**
 * @param {unknown} code
 * @returns {boolean}
 */
export function isValidIcd10(code) {
  if (!code) return false;
  // Dieselbe Zerlegung wie icdFuerDta: höchstens EIN †/*/! und ein Strich, beide nur am Ende
  // (auch „E11.40G†", „E11.7-G"); was danach übrig ist, muss Kern + Zusätze sein.
  const bereinigt = String(code).trim().toUpperCase().replace(/\s+/g, '')
    .replace(/[†*!](?=[-GVZALRB]*$)/, '')
    .replace(/\.?-+(?=[GVZALRB]{0,2}$)/, '');
  return /^[A-Z]\d{2}(\.\d{1,2})?([GVZA]?[LRB]?|[LRB]?[GVZA]?)$/.test(bereinigt);
}

// Diagnosegruppe (Anlage 1 TP5 V21 Kap. 5.5.3.3 ZHE: ..4 AN M, inkl. ZÄ-Schlüssel wie CD2a/ZNSZ
// und Ersatzwert 9999; Alt-/HeilM-RL-Prüfung gegen 44er-Katalog separat nur als Warnung V:01019).
/**
 * @param {string | null | undefined} g
 * @returns {boolean}
 */
export function isValidDiagnosegruppe(g) {
  return typeof g === 'string' && /^(?:9999|[A-Z][A-Za-z0-9]{1,3})$/.test(g);
}

// Tarifkennzeichen: 5 chars, pos 1-2 = valid Tarifbereich, pos 3-5 = Sondertarif.
/**
 * @param {string | null | undefined} tk
 * @returns {boolean}
 */
export function isValidTarifkennzeichen(tk) {
  if (!/^[A-Z0-9]{5}$/.test(tk || '')) return false;
  return Boolean((/** @type {Readonly<Record<string, string>>} */ (TARIFBEREICH))[(/** @type {string} */ (tk)).slice(0, 2)]);
}

/**
 * @param {string | null | undefined} pn
 * @returns {boolean}
 */
export function isValidPositionsnummer(pn) {
  return /^\d{5}$/.test(pn || '');
}

// German PLZ: 5 digits.
/**
 * @param {string | null | undefined} plz
 * @returns {boolean}
 */
export function isValidPlz(plz) {
  return /^\d{5}$/.test(plz || '');
}

// Belegnummer (SLLA.INV, Feld 4): ..10 AN M — hoechstens 10 Stellen,
// alphanumerisch (Anlage 1 TP5 V21 § 5.5.3.1, S. 45).
//
// Zeichen: die Spezifikation schreibt fuer dieses Feld keine Beschraenkung vor
// (wo sie eine will, sagt sie es — vgl. Diagnosegruppe "nur 0-9 und Buchstaben").
// Der Bindestrich ist kein EDIFACT-Trennzeichen (: + , ? '), also unkritisch.
// Uebernommen wird hier freiwillig die Gliederungszeichen-Regel der Rechnungs-
// nummer (V21 § 5.5.2): nicht am Anfang/Ende, nicht doppelt — so passt die
// Nummer auch durch die strengste Pruefstufe einer Datenannahmestelle.
//
// Die Laengengrenze war bisher ungeprueft, weil id.slice(0,10) sie nie reissen
// konnte. Mit <Patientennummer>-<Verordnungsnummer> ist sie erreichbar
// (7-stellige Patientennummer + "-" + 3-stellige Verordnungsnummer = 11) und
// eine Ueberlaenge ist ein Syntaxfehler: die Kasse weist die GANZE Datei ab.
/**
 * @param {string | number | null | undefined} bn
 * @returns {boolean}
 */
export function isValidBelegnummer(bn) {
  const s = String(bn || '');
  if (s.length === 0 || s.length > 10) return false;
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9]|[-/](?=[A-Za-z0-9]))*$/.test(s)) return false;
  return true;
}

// Datum: YYYY-MM-DD or Date object; must be a real, parseable date.
/**
 * @param {unknown} v
 * @returns {Date | null}
 */
function parseDate(v) {
  if (!v) return null;
  if (!(v instanceof Date)) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$)/.test(v)) return null;
    if (!istStichtag(v.slice(0, 10))) return null;
    // Date parses 24:00 as the next day; a billing timestamp must not roll over.
    if (v.length > 10 && (+v.slice(11, 13) > 23 || +v.slice(14, 16) > 59 || +v.slice(17, 19) > 59)) return null;
  }
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ---------------------------------------------------------------------------
// Builders for error rows
// ---------------------------------------------------------------------------

/**
 * @param {PreflightFinding[]} errors
 * @param {string} code
 * @param {string} where
 * @param {string} message
 */
const E = (errors, code, where, message) => errors.push({ code, severity: 'error', where, message });
/**
 * @param {PreflightFinding[]} warnings
 * @param {string} code
 * @param {string} where
 * @param {string} message
 */
const W = (warnings, code, where, message) => warnings.push({ code, severity: 'warning', where, message });

// ---------------------------------------------------------------------------
// Main entry
// ---------------------------------------------------------------------------

/**
 * @param {DtaInput} input
 * @returns {PreflightResult}
 */
export function preflight(input) {
  /** @type {PreflightFinding[]} */
  const errors = [];
  /** @type {PreflightFinding[]} */
  const warnings = [];

  // -------- file-level --------
  if (!input.absender?.ik) E(errors, 'F:01001', 'absender.ik', 'Absender-IK fehlt');
  else {
    if (!/^\d{9}$/.test(input.absender.ik)) E(errors, 'F:01002', 'absender.ik', 'Absender-IK muss 9 Ziffern haben');
    else {
      if (!isValidIkChecksum(input.absender.ik)) E(errors, 'F:01003', 'absender.ik', 'Absender-IK Prüfziffer ungültig');
      if (ikKlassifikation(input.absender.ik) !== 'leistungserbringer')
        W(warnings, 'F:01004', 'absender.ik', 'Absender-IK Klassifikation ist nicht Leistungserbringer (80-99)');
    }
  }

  if (!input.empfaenger?.ik) E(errors, 'F:02001', 'empfaenger.ik', 'Empfänger-IK fehlt');
  else if (!/^\d{9}$/.test(input.empfaenger.ik)) E(errors, 'F:02002', 'empfaenger.ik', 'Empfänger-IK muss 9 Ziffern haben');
  else if (!isValidIkChecksum(input.empfaenger.ik)) E(errors, 'F:02003', 'empfaenger.ik', 'Empfänger-IK Prüfziffer ungültig');

  // --- Rechnungsnummern (SLGA REC Kap. 5.5.2, S. 34 + SLLA REC Kap. 5.5.3.1, S. 44) ---
  // Ein Längen- oder Zeichenverstoß wird in Prüfstufe 2 erkannt (Anhang 2 Kap. 9 § 3.2):
  // die Annahmestelle weist die GANZE DATEI ab.
  // Die 14er-Grenze stand bis zum 20.09.2026 unbelegt im Code und ist nun durch Anlage 1
  // TP5 V21 belegt (..14 AN M; Notation Kap. 5.1 (8)).
  if (!input.rechnung?.sammelRechnungsnummer) {
    E(errors, 'F:03001', 'rechnung.sammelRechnungsnummer', 'Sammelrechnungsnummer fehlt');
  } else {
    if (input.rechnung.sammelRechnungsnummer.length > 14) {
      E(errors, 'F:03002', 'rechnung.sammelRechnungsnummer', 'Sammelrechnungsnummer max. 14 Zeichen');
    }
    // Genau dieser Regex deckt alle vier Forderungen in einem ab: nur alphanumerisch
    // plus '-' und '/', kein Gliederungszeichen am Anfang oder Ende, keine zwei hintereinander.
    if (!/^[A-Za-z0-9]+([-/][A-Za-z0-9]+)*$/.test(input.rechnung.sammelRechnungsnummer)) {
      E(errors, 'F:03006', 'rechnung.sammelRechnungsnummer', 'Sammelrechnungsnummer enthält unzulässige Zeichen (nur A-Z a-z 0-9, Gliederung nur - und /)');
    }
  }

  // Einzel-Rechnungsnummer: ..6 AN M (Kap. 5.5.3.1). Vorgabewert '0' (builder.js) muss
  // durchgehen; ein fehlender Wert ist kein Fehler hier (den setzt der Builder).
  if (input.rechnung?.einzelRechnungsnummer && String(input.rechnung.einzelRechnungsnummer).length > 6) {
    E(errors, 'F:03007', 'rechnung.einzelRechnungsnummer', 'Einzelrechnungsnummer max. 6 Zeichen');
  }

  if (!/^[0-9]+$/.test(String(input.rechnung?.datennummer ?? '')) || !Number.isInteger(Number(input.rechnung?.datennummer)) || Number(input.rechnung.datennummer) < 1)
    E(errors, 'F:03003', 'rechnung.datennummer', 'Datennummer muss eine ganze Zahl von 1 bis 99999 sein');
  else if (/** @type {number} */ (input.rechnung.datennummer) > 99999)
    E(errors, 'F:03004', 'rechnung.datennummer', 'Datennummer überschreitet 5-stelligen Wertebereich');

  const rechnungsDatum = parseDate(input.rechnung?.datum);
  if (!rechnungsDatum)
    E(errors, 'F:03005', 'rechnung.datum', 'Rechnungsdatum fehlt oder ist kein gültiges Kalenderdatum');

  const vkz = input.vkz || '01';
  const isVkz03 = vkz === '03';
  if (input.vkz && !VERARBEITUNGSKENNZEICHEN[input.vkz])
    E(errors, 'F:04001', 'vkz', `VKZ "${input.vkz}" unbekannt`);

  // --- Feldlängen (Schritt 1.9 d) ------------------------------------------
  //
  // Bis zum 20.09.2026 prüfte der Preflight nur vier Felder auf Länge. Alles
  // andere kam ungeprüft aus Anwenderdaten — und eine Überlänge ist kein
  // Schönheitsfehler: die Annahmestelle weist in Prüfstufe 2 die GANZE DATEI
  // zurück, nicht die eine Zeile. Ein Praxisname mit 31 Zeichen hätte also
  // eine komplette Einreichung gekostet, ohne dass irgendjemand die Ursache
  // gesehen hätte.
  //
  // Alle Grenzen unten sind AUS DER SPEZIFIKATION abgelesen, nicht geschätzt:
  // Anlage 1 TP5 V21, Kap. 5.5.2 (SLGA.NAM) und 5.5.3.1 (SLLA.NAD),
  // wissensbank/gemeinsam/302-tp5/Anlage_1_TP5_V21_20260115.txt.
  // Wo die Vorlage keine Länge nennt, steht hier KEINE Prüfung — eine
  // erfundene Grenze wäre schlimmer als keine.
  //
  // ⚠️ Gezählt wird der Klartext, nicht die entwertete Fassung: die
  //    Spezifikation meint die Nutzzeichen. `escapeEdifact()` kann ein Feld
  //    beim Schreiben verlängern (`?+`), das ist eine Transportfrage.
  /** @param {unknown} wert @returns {number} */
  const laenge = (wert) => String(wert ?? '').trim().length;
  /**
   * @param {unknown} wert
   * @param {number} max
   * @param {string} code
   * @param {string} wo
   * @param {string} was
   */
  const pruefeLaenge = (wert, max, code, wo, was) => {
    const n = laenge(wert);
    if (n > max) {
      E(errors, code, wo,
        `${was}: ${n} Zeichen, erlaubt sind höchstens ${max} `
        + `(Anlage 1 TP5 V21). Bei Überlänge weist die Annahmestelle die ganze Datei zurück.`);
    }
  };

  // SLGA.NAM „Name 1" — ..30 AN M. Das ist `profiles.business_name`; der
  // Builder nimmt `rechnungssteller.name`, sonst `absender.name`.
  pruefeLaenge(
    input.rechnungssteller?.name || input.absender?.name,
    30, 'F:03010', 'absender.name',
    'Praxisname (Einstellungen → Praxis)');

  if (!Array.isArray(input.prescriptions) || input.prescriptions.length === 0) {
    E(errors, 'F:05001', 'prescriptions', 'Mindestens ein Rezept erforderlich');
    return { ok: false, errors, warnings };
  }

  // -------- per-prescription --------
  const seenBelegnummern = new Set();
  let totalBrutto = 0, totalZuzahlung = 0, totalServiceBrutto = 0;

  input.prescriptions.forEach((p, i) => {
    const at = `prescription[${i}]`;

    // Patient
    if (!isValidKvnr(p.patient?.kvnr))
      E(errors, 'P:01001', `${at}.patient.kvnr`, `KVNR ungültig (erwartet: 1 Buchstabe + 9 Ziffern, ist: "${p.patient?.kvnr}")`);
    if (!isValidVersichertenstatus(p.patient?.versichertenstatus))
      E(errors, 'P:01002', `${at}.patient.versichertenstatus`, `Versichertenstatus ungültig (5 Ziffern, beginnt mit 1/3/5/9)`);
    if (!p.patient?.nachname) E(errors, 'P:01003', `${at}.patient.nachname`, 'Nachname fehlt');
    if (!p.patient?.vorname)  E(errors, 'P:01004', `${at}.patient.vorname`, 'Vorname fehlt');
    if (!parseDate(p.patient?.geburtsdatum))
      E(errors, 'P:01005', `${at}.patient.geburtsdatum`, 'Geburtsdatum ungültig');
    if (!p.patient?.belegnummer)
      E(errors, 'P:01006', `${at}.patient.belegnummer`, 'Belegnummer fehlt (Muss-Feld in INV)');
    else if (seenBelegnummern.has(p.patient.belegnummer))
      E(errors, 'P:01007', `${at}.patient.belegnummer`, `Belegnummer "${p.patient.belegnummer}" doppelt im selben Sammel`);
    else seenBelegnummern.add(p.patient.belegnummer);

    if (p.patient?.belegnummer && !isValidBelegnummer(p.patient.belegnummer))
      E(errors, 'P:01009', `${at}.patient.belegnummer`,
        `Belegnummer "${p.patient.belegnummer}" ungültig: höchstens 10 Stellen, nur Buchstaben und Ziffern, ` +
        `Bindestrich nur zwischen zwei Zeichen (Anlage 1 TP5 V21 § 5.5.3.1)`);

    if (p.patient?.plz && !isValidPlz(p.patient.plz))
      W(warnings, 'P:01008', `${at}.patient.plz`, 'PLZ ist nicht 5-stellig (nur bei DE Pflicht)');

    // Feldlängen SLLA.NAD (Schritt 1.9 d) — Anlage 1 TP5 V21, Kap. 5.5.3.1.
    // Diese fünf kommen direkt aus der Patientenakte und sind damit die
    // wahrscheinlichste Quelle einer Überlänge: ein Doppelname, eine lange
    // Straße, ein langer Ortsname. Folge wäre die Abweisung der ganzen Datei.
    pruefeLaenge(p.patient?.nachname, 47, 'P:01010', `${at}.patient.nachname`, 'Nachname des Versicherten');
    pruefeLaenge(p.patient?.vorname,  30, 'P:01011', `${at}.patient.vorname`,  'Vorname des Versicherten');
    pruefeLaenge(p.patient?.strasse,  30, 'P:01012', `${at}.patient.strasse`,  'Straße/Nr. des Versicherten');
    pruefeLaenge(p.patient?.plz,       7, 'P:01013', `${at}.patient.plz`,       'PLZ des Versicherten');
    pruefeLaenge(p.patient?.ort,      25, 'P:01014', `${at}.patient.ort`,       'Wohnort des Versicherten');

    // Arzt — §302 fordert für LANR/BSNR nur "9 Stellen, nur Ziffern 0-9" und
    // erlaubt den Ersatzwert 999999999 (Anlage 1 TP5 V21, 5.5.3.3). Eine
    // Prüfziffernprüfung schreibt die Spezifikation NICHT vor; sie darf den
    // Versand deshalb nicht blockieren, sondern nur warnen.
    const lanrIn = p.doctor?.lanr;
    if (lanrIn && !/^\d{9}$/.test(lanrIn))
      E(errors, 'D:01001', `${at}.doctor.lanr`, `LANR "${lanrIn}" muss genau 9 Ziffern haben`);
    else if (lanrIn === LANR_ERSATZWERT)
      W(warnings, 'D:01003', `${at}.doctor.lanr`,
        'LANR fehlt — es wird der Ersatzwert 999999999 übermittelt. Bitte gegen den Urbeleg prüfen: steht auf der Verordnung eine Arztnummer, führt der Ersatzwert zur Bemängelung und zum Korrekturverfahren (VKZ 4).');
    else if (lanrIn && !isValidLanr(lanrIn))
      W(warnings, 'D:01001', `${at}.doctor.lanr`, `LANR "${lanrIn}" besteht die Prüfziffernprüfung nicht — bitte gegen den Urbeleg prüfen`);

    const bsnrIn = p.doctor?.bsnr;
    if (bsnrIn && !isValidBsnr(bsnrIn))
      E(errors, 'D:01002', `${at}.doctor.bsnr`, `BSNR "${bsnrIn}" muss genau 9 Ziffern haben`);
    else if (bsnrIn === BSNR_ERSATZWERT)
      W(warnings, 'D:01004', `${at}.doctor.bsnr`,
        'BSNR fehlt — es wird der Ersatzwert 999999999 übermittelt. Bitte gegen den Urbeleg prüfen.');

    // Verordnung
    const v = p.verordnung || /** @type {Partial<DtaVerordnung>} */ ({});
    const ausstellung = parseDate(v.ausstellungsdatum);
    if (!ausstellung)
      E(errors, 'V:01001', `${at}.verordnung.ausstellungsdatum`, 'Ausstellungsdatum ungültig');

    // ICD-10 ODER Diagnosetext — nicht ICD-10 zwingend.
    //
    // Bis zum 20.09.2026 stand hier ein bedingungsloses `if (!isValidIcd10(...))`.
    // Damit war eine Verordnung OHNE ICD-Kode gar nicht abrechenbar — obwohl
    // die Spezifikation den Fall ausdruecklich vorsieht (Anlage 1 TP5 V21,
    // Kap. 5.5.3.3, S. 72): „Ist im Feld 'ICD-10-Code' kein ICD-10-Code
    // eingetragen, ist der Diagnosetext anzugeben." Auf Muster 13 ist der
    // ICD-Kode keine Pflichtangabe (Anlage 3 k) — das war also kein Randfall,
    // sondern unmittelbar verlorene Einnahme.
    //
    // Der Riegel bleibt bestehen, er verschiebt sich nur: ohne BEIDES wird
    // weiterhin abgewiesen. Das ist wichtig, denn ein leeres DIA'-Segment ist
    // ein leeres MUSS-Feld, und dafuer weist Pruefstufe 2 die GANZE Datei ab.
    // `icdHaupt` leer, aber `icd10Liste` gefuellt heisst: auf der Maske stand
    // nur das zweite ICD-Feld (icd10_2). Bis 26.09.2026 lief das hier in
    // `isValidIcd10('')` → V:01002 auf einem leeren Feld, und der einzige Kode
    // wurde unten als „= v.icd10" uebersprungen, also nie geprueft (gkv-302).
    const icdHaupt = String(v.icd10 ?? '').trim();
    const hatIcd  = !!icdHaupt
                 || (Array.isArray(v.icd10Liste) && v.icd10Liste.some(k => String(k ?? '').trim()));
    const hatText = !!String(v.diagnosetext ?? '').trim();
    // SLLA.DIA Feld 2 — ..70 AN (Anlage 1 TP5 V21, Kap. 5.5.3.3).
    pruefeLaenge(v.diagnosetext, 70, 'V:01021', `${at}.verordnung.diagnosetext`, 'Diagnosetext');

    if (hatIcd) {
      if (icdHaupt && !isValidIcd10(icdHaupt))
        E(errors, 'V:01002', `${at}.verordnung.icd10`, `ICD-10 "${v.icd10}" ungültiges Format`);
    } else if (!hatText) {
      E(errors, 'V:01015', `${at}.verordnung.icd10`,
        'Weder ICD-10-Kode noch Diagnosetext vorhanden. Eines von beiden ist Pflicht '
        + '(Anlage 1 TP5 V21, Kap. 5.5.3.3, S. 72) — ohne Angabe entsteht ein leeres '
        + 'DIA-Segment und die Kasse weist die ganze Datei zurück.');
    }

    // Zweite und weitere Diagnose. Seit dem 19.09.2026 bekommt jede ein
    // eigenes DIA-Segment (vorher wurden sie mit Komma in EIN Feld geklebt) —
    // damit wandert auch jede einzeln in die Datei und muss einzeln stimmen.
    // Ungeprueft waere das eine Luecke, die es vorher nicht gab.
    if (Array.isArray(v.icd10Liste)) {
      v.icd10Liste
        .map(k => String(k ?? '').trim())
        .filter(Boolean)
        .forEach((kode, k) => {
          if (k === 0 && icdHaupt) return;          // = v.icd10, oben geprueft
          if (!isValidIcd10(kode))
            E(errors, 'V:01014', `${at}.verordnung.icd10Liste[${k}]`,
              `Weiterer ICD-10-Kode "${kode}" hat ein ungültiges Format`);
        });
    }

    // Nicht endstaendiger ICD-Kode: WARNUNG, kein Fehler (gkv-302 + wissensbank
    // 29.09.2026, SPEC-RULES Z-18). Der Kode wird laut TA V21 Kap. 5.5.3.3 (DIA)
    // unveraendert aus der Verordnung uebernommen, Pruefstufe 3 prueft den ICD
    // nicht — die Datei wird deshalb nicht abgewiesen. Korrigieren kann die
    // Praxis den Kode nicht selbst: nur der Arzt, mit neuer Unterschrift + Datum
    // (Podo Anlage 3 Ziffer 4 Abs. 4/5, 5 k). Ohne `input.icdTerminal` entfaellt
    // die Pruefung vollstaendig (Fizyo-Pfad unveraendert).
    // Bindestrich-bereinigt prüfen und melden (gkv-302 30.09.2026).
    if (input.icdTerminal && typeof input.icdTerminal === 'object') {
      const kodes = [icdHaupt, ...(Array.isArray(v.icd10Liste) ? v.icd10Liste : [])]
        .map(k => icdFuerDta(/** @type {string | null} */ (k))).filter(Boolean);   // Zusätze (†*!, GVZA, LRB) weg, sonst trifft der Katalog nicht (01.10.2026)
      [...new Set(kodes)].forEach(kode => {
        if ((/** @type {Record<string, boolean>} */ (input.icdTerminal))[kode] === false)
          W(warnings, 'V:01016', `${at}.verordnung.icd10`,
            `ICD-10 "${kode}" ist nicht endständig. Bitte mit der Verordnung vergleichen — Korrektur nur durch den Arzt (neue Unterschrift + Datum).`);
      });
    }

    // ICD <-> Diagnosegruppe (gkv-302 30.09.2026, SPEC-RULES „Podologie DF/NF/QF:
    // ICD-Satz ohne therapierelevanten Kode"). Bis heute prüfte der Preflight das
    // GAR NICHT — auch UI1/UI2 (hard_before_dta) liefen serverseitig ungesperrt durch.
    // Blocker nur bei Status `mismatch` in einer DG mit enforcement hard_before_dta
    // (UI1/UI2, seit 0047 auch DF/NF/QF). DF/NF/QF mit Diagnosetext → Warnung
    // (Freitext kann den ICD heilen, Software kann ihn nicht bewerten). Folge ohne
    // Sperre: keine Dateiabweisung, sondern Prüfstufe-4-Absetzung der Verordnung.
    // Regeln: ai/validators/diagnosegruppen.json (Spiegel der Tabelle diagnosegruppen).
    {
      const befund = icdDgPreflightBefund({
        // Zusätze abstreifen wie im DIA-Segment (icdFuerDta), sonst meldet der Abgleich „M17.1R“ als fremd.
        icd10: [icdHaupt, ...(Array.isArray(v.icd10Liste) ? v.icd10Liste : [])].map(k => icdFuerDta(/** @type {string | null} */ (k))).filter(Boolean).join(','),
        diagnosegruppe: v.diagnosegruppe,
        diagnosetext: v.diagnosetext,
      }, input.icdDgRegeln ?? getIcdDgRules());
      if (befund?.art === 'fehler') {
        E(errors, 'V:01018', `${at}.verordnung.icd10`,
          `ICD-10 (${befund.kodes.join(', ')}) passt nicht zur Diagnosegruppe ${befund.dg} und es ist kein `
          + 'Diagnosetext angegeben. Die Diagnose ist damit erkennbar nicht therapierelevant — '
          + 'Korrektur nur durch den Arzt (neue Unterschrift + Datum) vor der Einreichung.');
      } else if (befund?.art === 'warnung') {
        W(warnings, 'V:01018', `${at}.verordnung.icd10`,
          `ICD-10 (${befund.kodes.join(', ')}) passt nicht zur Diagnosegruppe ${befund.dg}; der `
          + 'Diagnosetext wird übermittelt. Bitte gegen die Verordnung prüfen.');
      }
    }

    if (!isValidDiagnosegruppe(v.diagnosegruppe))
      E(errors, 'V:01003', `${at}.verordnung.diagnosegruppe`, `Diagnosegruppe "${v.diagnosegruppe}" ungültig`);
    else if (v.diagnosegruppe === '9999')
      W(warnings, 'V:01019', `${at}.verordnung.diagnosegruppe`,
        'Diagnosegruppe "9999" (TP5-Ersatzwert ohne Diagnosegruppe) — außerhalb der 44 aktuellen HeilM-RL-Diagnosegruppen; bitte gegen den Urbeleg prüfen.');
    else if (!DIAGNOSEGRUPPEN_KODE_SET.has(/** @type {string} */ (v.diagnosegruppe)))
      W(warnings, 'V:01019', `${at}.verordnung.diagnosegruppe`,
        `Diagnosegruppe "${v.diagnosegruppe}" steht nicht im 44er-HeilM-RL-Katalog (z. B. Alt-DG vor 2021 oder ZÄ-Indikationsschlüssel) — bitte gegen den Urbeleg prüfen.`);

    if (!VERORDNUNGSART_HEILMITTEL[/** @type {string} */ (v.verordnungsart)])
      E(errors, 'V:01004', `${at}.verordnung.verordnungsart`, `Verordnungsart "${v.verordnungsart}" nicht 03/04/05`);

    if (!ZUZAHLUNGSKENNZEICHEN[/** @type {string} */ (v.zuzahlungskennzeichen)]) {
      E(errors, 'V:01005', `${at}.verordnung.zuzahlungskennzeichen`, `Zuzahlungskennzeichen "${v.zuzahlungskennzeichen}" ungültig`);
    } else if (isVkz03 && (v.zuzahlungskennzeichen === '0' || v.zuzahlungskennzeichen === '3' || !['1', '2', '5'].includes(/** @type {string} */ (v.zuzahlungskennzeichen)))) {
      E(errors, 'V:01005', `${at}.verordnung.zuzahlungskennzeichen`,
        `Zuzahlungskennzeichen "${v.zuzahlungskennzeichen}" ist für VKZ 03 unzulässig (erlaubt sind nur 1, 2 oder 5) — Anlage 1 TP5 V21 Kap. 7.4.2`);
    }

    if (!v.leitsymptomatik)
      E(errors, 'V:01006', `${at}.verordnung.leitsymptomatik`, 'Leitsymptomatik fehlt');

    // Bis 06.09.2026 prüfte der Preflight nur, OB das Feld gefüllt ist.
    // Deshalb fiel nie auf, dass darin „DF-c" und „c" standen — Werte, die
    // die Annahmestelle in Prüfstufe 2 abweist und dabei nicht die Zeile,
    // sondern die ganze Datei zurückgibt.
    else if (!LEITSYMPTOMATIK_MUSTER.test(String(v.leitsymptomatik)))
      E(errors, 'V:01010', `${at}.verordnung.leitsymptomatik`,
        `Leitsymptomatik "${v.leitsymptomatik}" hat nicht das Format an4 ` +
        `(vier Stellen 0/1 für a-b-c-patientenindividuell)`);

    // Anlage 1 TP5 V21, S. 71: der Freitext ist „zwingend anzugeben falls
    // 4. Stelle bei 'Leitsymptomatik' = '1' oder falls im Feld der Wert
    // '0000' übertragen wird".
    const lsWert = String(v.leitsymptomatik || '');
    const brauchtText = lsWert === '0000' || (/^[01]{4}$/.test(lsWert) && lsWert[3] === '1');
    if (brauchtText && !String(v.patLeitsymptomatik || '').trim())
      E(errors, 'V:01011', `${at}.verordnung.patLeitsymptomatik`,
        lsWert === '0000'
          ? 'Keine Leitsymptomatik angekreuzt — dann ist die patientenindividuelle '
            + 'Leitsymptomatik als Text Pflicht. Im Einvernehmen mit der verordnenden '
            + 'Ärztin oder dem Arzt nachtragen (ohne neue Unterschrift zulässig).'
          : 'Vierte Stelle der Leitsymptomatik ist gesetzt, aber der Freitext fehlt');

    // Feld ist ..70 AN. Längeres schneidet der Datenstrom ab — und ein
    // abgeschnittener Befund ist schlimmer als ein gemeldeter.
    if (String(v.patLeitsymptomatik || '').length > 70)
      E(errors, 'V:01012', `${at}.verordnung.patLeitsymptomatik`,
        `Patientenindividuelle Leitsymptomatik ist ${String(v.patLeitsymptomatik).length} Zeichen lang (max. 70)`);

    // „0000" mit Freitext ist zulässig (Podologie-Vertrag Anlage 3 l): „Alternativ
    // kann eine patientenindividuelle Leitsymptomatik … als Freitext angegeben
    // werden"). Trotzdem einen Hinweis wert — auf dem Papier fehlt dann jedes
    // Kreuz, und das ist häufiger ein Übertragungsfehler als eine Absicht.
    if (lsWert === '0000' && String(v.patLeitsymptomatik || '').trim())
      W(warnings, 'V:01013', `${at}.verordnung.leitsymptomatik`,
        'Kein Katalog-Kreuz gesetzt, nur Freitext — bitte gegen den Urbeleg prüfen');

    if (!v.therapiefrequenz)
      E(errors, 'V:01007', `${at}.verordnung.therapiefrequenz`, 'Therapiefrequenz fehlt');
    // „0“ = Verordnung ohne Frequenzangabe (Anlage 1 TP5, Kap. 5.5.3.3): zulässig, aber oft nur nicht erfasst.
    if (String(v.therapiefrequenz) === '0' && String(v.heilmittelBereich) !== '2')
      W(warnings, 'V:01020', `${at}.verordnung.therapiefrequenz`,
        'Keine Therapiefrequenz erfasst — bitte gegen den Urbeleg prüfen');

    if (!isValidIkChecksum(v.kostentraegerIk))
      E(errors, 'V:01008', `${at}.verordnung.kostentraegerIk`, 'Kostenträger-IK Prüfziffer ungültig');

    // Karten-IK (SLGA/SLLA-FKT Mussfeld) ist ein eigenes Feld, KEIN Rückfall auf
    // die Kostenträger-IK (gkv-302, 30.09.2026).
    if (!isValidIkChecksum(String(v.krankenkasseIk ?? '').trim()))
      E(errors, 'V:01017', `${at}.verordnung.krankenkasseIk`,
        'IK der Krankenkasse von der Versichertenkarte fehlt, ist nicht 9-stellig oder hat eine ungültige Prüfziffer');

    if (v.berichtAngefordert && v.berichtStatus !== 'erledigt') {
      E(errors, 'V:01009', `${at}.verordnung`, `Therapiebericht angefordert aber ausstehend (Status: "${v.berichtStatus || 'offen'}")`);
    }

    // Arbeitsunfall (ZHE8=1) / BG darf nicht über § 302 SGB V abgerechnet werden (#290)
    if (String(v.unfallkennzeichen ?? '').trim() === '1' || v.rezeptart === 'bg' || p.rezeptart === 'bg') {
      E(errors, 'S:01014', `${at}.verordnung.unfallkennzeichen`,
        'Arbeitsunfall / Berufsgenossenschaft (ZHE-Feld 8 = 1) ist nicht über § 302 SGB V GKV-abrechenbar');
    }


    // Tarif
    const t = p.tarif || /** @type {Partial<DtaTarif>} */ ({});
    const ac = String(t.abrechnungscode ?? '').trim();
    if (!ac)
      E(errors, 'T:01001', `${at}.tarif.abrechnungscode`, 'Abrechnungscode fehlt');
    else if (!ABRECHNUNGSCODE[ac])
      E(errors, 'T:01001', `${at}.tarif.abrechnungscode`, `Abrechnungscode "${ac}" unbekannt`);
    else if (ABRECHNUNGSCODE[ac].leistungsbereich !== 'B')
      E(errors, 'T:01002', `${at}.tarif.abrechnungscode`, `Abrechnungscode "${ac}" nicht Leistungsbereich B (Heilmittel)`);
    if (!isValidTarifkennzeichen(t.tarifkennzeichen))
      E(errors, 'T:01003', `${at}.tarif.tarifkennzeichen`, `Tarifkennzeichen "${t.tarifkennzeichen}" ungültig (5 Zeichen, gültiger Tarifbereich)`);

    // Abrechnungscode und Tarifkennzeichen ergeben zusammen den LEGS. Beide
    // Teile können für sich formal gültig sein und trotzdem eine Kombination
    // bilden, die in keinem §125-Vertrag steht — genau so entstand '7108000'
    // (Tarifbereich aus der PLZ abgeleitet). Die Kasse ordnet darüber die
    // Vergütungsvereinbarung zu; findet sie keine, setzt sie ab.
    // Deshalb hier gegen die Vertragsliste prüfen, nicht nur gegen die Form.
    // Nur für Heilmittel (Leistungsbereich B) — GUELTIGE_LEGS ist die
    // Heilmittel-Vertragsliste. Andere Leistungsbereiche haben eigene
    // Verträge und dürfen hier nicht dagegen geprüft werden.
    else if (ABRECHNUNGSCODE[ac]?.leistungsbereich === 'B'
             && !istGueltigerLegs(ac + t.tarifkennzeichen)) {
      E(errors, 'T:01004', `${at}.tarif`,
        `LEGS "${ac}${t.tarifkennzeichen}" steht in keinem §125-Vertrag. ` +
        `Zulässig: ${GUELTIGE_LEGS.join(', ')}`);
    }

    // Ursprüngliche Rechnungsinformation (URI) für Korrekturverfahren (VKZ 03)
    if (isVkz03) {
      if (!p.urspruenglich) {
        E(errors, 'P:01006', `${at}.urspruenglich`,
          `Ursprüngliche Rechnungsinformation (URI) fehlt für Korrekturverfahren (VKZ 03) — Anlage 1 TP5 V21 § 5.5.3.1`);
      } else {
        const u = p.urspruenglich;
        const origIk = String(u.ikLeistungserbringer ?? u.origIkLeistungserbringer ?? '').trim();
        if (!origIk) {
          E(errors, 'F:01001', `${at}.urspruenglich.ikLeistungserbringer`, 'Ursprüngliche Absender-IK fehlt');
        } else if (!/^\d{9}$/.test(origIk)) {
          E(errors, 'F:01002', `${at}.urspruenglich.ikLeistungserbringer`, `Ursprüngliche Absender-IK "${origIk}" ungültig (9 Stellen erwartet)`);
        } else if (!isValidIkChecksum(origIk)) {
          E(errors, 'F:01003', `${at}.urspruenglich.ikLeistungserbringer`, `Ursprüngliche Absender-IK "${origIk}" Prüfziffer ungültig`);
        }

        const origSammel = String(u.sammelRechnungsnummer ?? u.origSammelRechnungsnummer ?? '').trim();
        if (!origSammel) {
          E(errors, 'F:03001', `${at}.urspruenglich.sammelRechnungsnummer`, 'Ursprüngliche Sammelrechnungsnummer fehlt');
        } else if (origSammel.length > 14) {
          E(errors, 'F:03002', `${at}.urspruenglich.sammelRechnungsnummer`, `Ursprüngliche Sammelrechnungsnummer > 14 Zeichen (${origSammel.length})`);
        } else if (!/^[A-Za-z0-9]+([-/][A-Za-z0-9]+)*$/.test(origSammel)) {
          E(errors, 'F:03006', `${at}.urspruenglich.sammelRechnungsnummer`, `Ursprüngliche Sammelrechnungsnummer "${origSammel}" enthält unzulässige Zeichen`);
        }

        const origDatum = parseDate(u.rechnungsdatum ?? u.origRechnungsdatum);
        if (!origDatum) {
          E(errors, 'F:03005', `${at}.urspruenglich.rechnungsdatum`, 'Ursprüngliches Rechnungsdatum fehlt oder ungültig');
        }

        const origEinzel = u.einzelRechnungsnummer ?? u.origEinzelRechnungsnummer;
        if (origEinzel != null && String(origEinzel).trim().length > 6) {
          E(errors, 'F:03007', `${at}.urspruenglich.einzelRechnungsnummer`, `Ursprüngliche Einzelrechnungsnummer > 6 Zeichen`);
        }

        const origBeleg = String(u.belegnummer ?? u.origBelegnummer ?? '').trim();
        if (!origBeleg) {
          E(errors, 'P:01006', `${at}.urspruenglich.belegnummer`, 'Ursprüngliche Belegnummer fehlt');
        } else if (!isValidBelegnummer(origBeleg)) {
          E(errors, 'P:01009', `${at}.urspruenglich.belegnummer`,
            `Ursprüngliche Belegnummer "${origBeleg}" ungültig (höchstens 10 Stellen, alphanumerisch)`);
        }
      }
    }

    // Sessions
    if (!Array.isArray(p.sessions) || p.sessions.length === 0) {
      E(errors, 'S:01001', `${at}.sessions`, 'Mindestens eine Leistung erforderlich');
    } else {
      // Behandlungsunterbrechung. Podologie (Abrechnungscode 71/72): keine 14-Tage-Grenze
      // (HeilM-RL § 16 Abs. 4 S. 5), sondern 12 Kalenderwochen nach der letzten Behandlung
      // (Podologie-Vertrag § 7 Abs. 7, Stand 16.06.2025) — gkv-302 21.10.2026. Vorher wurde
      // eine normale Podo-VO mit 4–6 Wochen Abstand hier hart abgewiesen.
      const istPodo = ['71', '72'].includes(String(p.tarif?.abrechnungscode || ''));
      const istPhysio = ['21', '22'].includes(String(p.tarif?.abrechnungscode || ''));
      const maxPause = istPodo ? 84 : 14;
      const kanon = fachbereichAusAbrechnungscode(p.tarif?.abrechnungscode);
      const pauseNurWarnung = !!kanon && bereichsRegeln(FACHBEREICHE[kanon].sektor).pauseNurWarnung;
      if (kanon === 'ergo') {
        // Ergotherapie: eigene Regel (lib/ergo-gueltigkeit.js). Der Abbilder nimmt verfallene Termine vorher heraus; hier hält nur,
        // was auf anderem Weg hereinkommt. Berichtsgebühren (X9702 / 59702 / 69702 / 89702) sind keine Behandlungstermine.
        const behandlungsSitzungen = ohneSchienen(p.sessions).filter(s => !/^[568X]9702$/i.test(String(s.positionsnummer || '').trim()));
        const { sperre } = teileErgoTermine({
          termine: behandlungsSitzungen.map(s => ({ tag: parseDate(s.datumLeistung)?.toISOString().slice(0, 10) ?? null })),
          unterbrechungen: /** @type {any[] | undefined} */ (p.verordnung?.unterbrechungen), blanko: p.verordnung?.verordnungsart === '05',
        });
        if (sperre) E(errors, 'S:01010', `${at}.sessions`, sperrSatz(sperre));
      } else if (p.sessions.length > 1) {
        const sorted = [...p.sessions].sort((a, b) => {
          const da = parseDate(a.datumLeistung);
          const db = parseDate(b.datumLeistung);
          return (da ? da.getTime() : 0) - (db ? db.getTime() : 0);
        });
        for (let k = 1; k < sorted.length; k++) {
          const prevD = parseDate(sorted[k - 1].datumLeistung);
          const currD = parseDate(sorted[k].datumLeistung);
          if (prevD && currD) {
            const diffTime = currD.getTime() - prevD.getTime();
            const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
            // §125-Vertrag §7(3a) Physiotherapie; Logopädie nur für die Warnung unten. Ergo und Podologie: kein Kürzel.
            // Neither free text nor a client approval flag suffices.
            const pauseBelegt = (istPhysio || pauseNurWarnung) && Array.isArray(p.verordnung?.unterbrechungen)
              && p.verordnung.unterbrechungen.some(n => n?.von === sorted[k - 1].datumLeistung
                && n?.bis === sorted[k].datumLeistung && ['T', 'K', 'F'].includes(/** @type {string} */ (n.grund))
                && n.dokumentiert === true);
            if (diffDays > maxPause && !pauseBelegt) {
              if (pauseNurWarnung) W(warnings, 'S:01010', `${at}.sessions`,
                `Pause von ${diffDays} Tagen zwischen ${sorted[k - 1].datumLeistung} und ${sorted[k].datumLeistung}. Bitte den Grund (Ferien, Krankheit oder Therapie) in der Akte festhalten. Gab es keinen Grund, ist die Verordnung ungültig und es braucht eine neue.`);
              else E(errors, 'S:01010', `${at}.sessions`, istPodo
                ? `Behandlungspause von ${diffDays} Tagen zwischen ${sorted[k - 1].datumLeistung} und ${sorted[k].datumLeistung} — nach mehr als 12 Kalenderwochen ist die Verordnung ungültig (Podologie-Vertrag § 7 Abs. 7). Spätere Behandlungen gehören auf eine neue Verordnung.`
                : `Unzulässige Behandlungsunterbrechung von ${diffDays} Tagen zwischen den Sitzungen vom ${sorted[k - 1].datumLeistung} und ${sorted[k].datumLeistung} (maximal 14 Tage erlaubt)`);
            }
          }
        }
      }

      // Je Tag nur EINE Behandlung (HeilM-RL § 12 Abs. 8; gkv-302 30.09.2026).
      // 78610 Nagelkorrekturspange darf zweimal je Tag (Anlage 2 § 2 c). Bisher
      // warnte nur das Frontend; hier wird die Datei nicht gebaut.
      for (const { datum, gruppe, anzahl } of behandlungstageJeDatum(p.sessions, s => s.datumLeistung, s => s.positionsnummer, s => s.anzahl)) {
        const max = (/** @type {Readonly<Record<string, number>>} */ (TAGESHOECHSTZAHL))[gruppe] ?? 1;
        if (anzahl > max)
          E(errors, 'S:01013', `${at}.sessions`,
            gruppe === 'nagelspange'
              ? `Am ${datum} ist die Nagelkorrekturspange (78610) ${anzahl}× erfasst — höchstens ${max}× je Tag (Anlage 2 § 2 c).`
              : `Am ${datum} sind ${anzahl} Behandlungen (78010/78020) erfasst — je Tag ist nur eine abrechenbar `
                + '(HeilM-RL § 12 Abs. 8). Doppelten Behandlungstag stornieren.');
      }

      let pBrutto = 0, pPflichtigBrutto = 0, pZu = 0;
      p.sessions.forEach((s, j) => {
        const sat = `${at}.sessions[${j}]`;
        // Apply the same wire-field bounds to every processing procedure.
        const comma = isVkz03;
        if (!isDtaDecimal(s.anzahl ?? 1, 4, { positive: true, comma }))
          E(errors, 'S:01015', `${sat}.anzahl`, 'Anzahl muss positiv sein und in EHE ..4,2 passen');
        if (!isDtaDecimal(s.einzelbetrag, 10, { positive: true, comma }))
          E(errors, 'S:01016', `${sat}.einzelbetrag`, 'Einzelbetrag muss positiv sein und in EHE ..10,2 passen');
        if (s.zuzahlungProPos != null && (!isDtaDecimal(s.zuzahlungProPos, 10, { comma })
            || Number(String(s.zuzahlungProPos).replace(',', '.')) > Number(String(s.einzelbetrag).replace(',', '.'))))
          E(errors, 'S:01017', `${sat}.zuzahlungProPos`, 'Zuzahlung muss zwischen 0 und Einzelbetrag liegen und in EHE ..10,2 passen');
        if (!isValidPositionsnummer(s.positionsnummer))
          E(errors, 'S:01002', `${sat}.positionsnummer`, `Positionsnummer "${s.positionsnummer}" muss 5 Ziffern haben`);

        const sDate = parseDate(s.datumLeistung);
        if (!sDate)
          E(errors, 'S:01003', `${sat}.datumLeistung`, 'Leistungsdatum ungültig');
        else {
          // Leistung darf nicht vor Ausstellung liegen
          if (ausstellung && sDate < ausstellung)
            E(errors, 'S:01004', `${sat}.datumLeistung`, 'Leistungsdatum liegt vor Ausstellungsdatum');
          // Leistung darf nicht in der Zukunft liegen
          if (sDate > new Date())
            E(errors, 'S:01005', `${sat}.datumLeistung`, 'Leistungsdatum liegt in der Zukunft');
          // Rechnungsdatum muss >= letztes Leistungsdatum sein
          if (rechnungsDatum && sDate > rechnungsDatum)
            E(errors, 'S:01006', `${sat}.datumLeistung`, 'Leistungsdatum nach Rechnungsdatum');
        }

        // Therapist qualification certificate gating check
        if (s.requiredCert && s.hasCert === false) {
          E(errors, 'S:01011', `${sat}.therapist`, `Der Therapeut für die Sitzung am ${s.datumLeistung} (ID: ${s.therapistId || 'unbekannt'}) besitzt nicht das benötigte Zertifikat '${s.requiredCert}'.`);
        }

        if (isVkz03) {
          // 0. position_frei
          let isPositionFrei = false;
          if (s.position_frei !== undefined && s.position_frei !== null) {
            if (typeof s.position_frei !== 'boolean') {
              E(errors, 'S:01007', `${sat}.position_frei`,
                `VKZ 03: position_frei muss boolesch (true/false) sein, erhalten: "${s.position_frei}"`);
            } else {
              isPositionFrei = s.position_frei === true;
            }
          }

          // 1. anzahl validation
          let anzahl = 1;
          if (s.anzahl !== undefined && s.anzahl !== null) {
            if (typeof s.anzahl !== 'number' && typeof s.anzahl !== 'string') {
              E(errors, 'S:01007', `${sat}.anzahl`, `Anzahl "${s.anzahl}" ungültig (nur Zahl oder String zulässig)`);
            } else if (typeof s.anzahl === 'string' && s.anzahl.trim() === '') {
              E(errors, 'S:01007', `${sat}.anzahl`, `Anzahl "${s.anzahl}" ungültig (> 0 erwartet)`);
            } else {
              const anzahlStr = typeof s.anzahl === 'string' ? s.anzahl.trim().replace(',', '.') : String(s.anzahl);
              const n = Number(anzahlStr);
              if (!Number.isFinite(n) || n <= 0) {
                E(errors, 'S:01007', `${sat}.anzahl`, `Anzahl "${s.anzahl}" ungültig (> 0 erwartet)`);
              } else if (!isValidTwoDecimalPrecision(s.anzahl, n)) {
                E(errors, 'S:01007', `${sat}.anzahl`,
                  `Anzahl "${s.anzahl}" hat unzulässige Nachkommastellen (maximal 2 Dezimalstellen zulässig für EHE)`);
              } else {
                anzahl = Math.round((n + Number.EPSILON) * 100) / 100;
              }
            }
          }

          // 2. einzelbetrag validation
          let betrag = 0;
          if (s.einzelbetrag === undefined || s.einzelbetrag === null) {
            E(errors, 'S:01007', `${sat}.einzelbetrag`, 'Einzelbetrag fehlt');
          } else if (typeof s.einzelbetrag !== 'number' && typeof s.einzelbetrag !== 'string') {
            E(errors, 'S:01007', `${sat}.einzelbetrag`, `Einzelbetrag "${s.einzelbetrag}" ungültig (nur Zahl oder String zulässig)`);
          } else if (typeof s.einzelbetrag === 'string' && s.einzelbetrag.trim() === '') {
            E(errors, 'S:01007', `${sat}.einzelbetrag`, `Einzelbetrag "${s.einzelbetrag}" ungültig (> 0 erwartet)`);
          } else {
            const betragStr = typeof s.einzelbetrag === 'string' ? s.einzelbetrag.trim().replace(',', '.') : String(s.einzelbetrag);
            const n = Number(betragStr);
            if (!Number.isFinite(n) || n <= 0) {
              E(errors, 'S:01007', `${sat}.einzelbetrag`, `Einzelbetrag "${s.einzelbetrag}" ungültig (> 0 erwartet)`);
            } else if (!isValidTwoDecimalPrecision(s.einzelbetrag, n)) {
              E(errors, 'S:01007', `${sat}.einzelbetrag`,
                `Einzelbetrag "${s.einzelbetrag}" hat unzulässige Nachkommastellen (maximal 2 Dezimalstellen zulässig für EHE)`);
            } else {
              betrag = Math.round((n + Number.EPSILON) * 100) / 100;
              if (betrag > 9999.99)
                W(warnings, 'S:01008', `${sat}.einzelbetrag`, 'Einzelbetrag > 9.999,99 € — auffällig hoch');
            }
          }

          pBrutto += betrag * anzahl;

          // 3. Forderungs-Zuzahlung validation
          let numZu = 0;
          if (isPositionFrei) {
            if (s.zuzahlungProPos !== undefined && s.zuzahlungProPos !== null) {
              if (typeof s.zuzahlungProPos !== 'number' && typeof s.zuzahlungProPos !== 'string') {
                E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                  `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" ungültig (nur Zahl oder String zulässig)`);
              } else if (typeof s.zuzahlungProPos === 'string' && s.zuzahlungProPos.trim() === '') {
                E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                  `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" ungültig`);
              } else {
                const zuStr = typeof s.zuzahlungProPos === 'string' ? s.zuzahlungProPos.trim().replace(',', '.') : String(s.zuzahlungProPos);
                const nZu = Number(zuStr);
                if (!Number.isFinite(nZu)) {
                  E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                    `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" ungültig`);
                } else if (!isValidTwoDecimalPrecision(s.zuzahlungProPos, nZu)) {
                  E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                    `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" hat unzulässige Nachkommastellen`);
                } else if (Math.round((nZu + Number.EPSILON) * 100) / 100 !== 0) {
                  E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                    `VKZ 03: Widersprüchliche Angaben — position_frei ist true, aber Forderungs-Zuzahlung ist > 0`);
                } else {
                  numZu = 0;
                }
              }
            } else {
              numZu = 0;
            }
          } else {
            if (s.zuzahlungProPos === undefined || s.zuzahlungProPos === null) {
              E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                `VKZ 03: Explizite Forderungs-Zuzahlung für Position ${s.positionsnummer || 'unbekannt'} fehlt (kein 10%-Fallback)`);
            } else if (typeof s.zuzahlungProPos !== 'number' && typeof s.zuzahlungProPos !== 'string') {
              E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" ungültig (nur Zahl oder String zulässig)`);
            } else if (typeof s.zuzahlungProPos === 'string' && s.zuzahlungProPos.trim() === '') {
              E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" ungültig (Wert zwischen 0 und Einzelbetrag ${betrag} € erwartet)`);
            } else {
              const zuStr = typeof s.zuzahlungProPos === 'string' ? s.zuzahlungProPos.trim().replace(',', '.') : String(s.zuzahlungProPos);
              const nZu = Number(zuStr);
              if (!Number.isFinite(nZu) || nZu < 0 || nZu > betrag + 0.0001) {
                E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                  `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" ungültig (Wert zwischen 0 und Einzelbetrag ${betrag} € erwartet)`);
              } else if (!isValidTwoDecimalPrecision(s.zuzahlungProPos, nZu)) {
                E(errors, 'S:01007', `${sat}.zuzahlungProPos`,
                  `VKZ 03: Forderungs-Zuzahlung "${s.zuzahlungProPos}" hat unzulässige Nachkommastellen`);
              } else {
                numZu = Math.round((nZu + Number.EPSILON) * 100) / 100;
              }
            }
          }

          if (!isPositionFrei && numZu > 0) {
            pPflichtigBrutto += betrag * anzahl;
          }
          pZu += numZu * anzahl;
        } else {
          // --- Non-VKZ 03 (VKZ 01 / 02 / 04) ---
          const betrag = Number(s.einzelbetrag);
          if (!Number.isFinite(betrag) || betrag <= 0)
            E(errors, 'S:01007', `${sat}.einzelbetrag`, `Einzelbetrag "${s.einzelbetrag}" ungültig (> 0 erwartet)`);
          if (betrag > 9999.99)
            W(warnings, 'S:01008', `${sat}.einzelbetrag`, 'Einzelbetrag > 9.999,99 € — auffällig hoch');

          const anzahl = Number(s.anzahl || 1);
          pBrutto += betrag * anzahl;

          const kz = String(v?.zuzahlungskennzeichen ?? '').trim();
          if (kz === '3' || kz === '4' || kz === '5') {
            const frei = s.position_frei === true;
            const zu = calcSessionZuzahlung({
              preis_eur: betrag,
              zuzahlung_eur_position: s.zuzahlungProPos,
              position_frei: frei,
            });
            if (!frei && zu > 0) {
              pPflichtigBrutto += betrag * anzahl;
            }
            pZu += zu * anzahl;
          }
        }
      });

      /** @param {number | string} x @returns {number} */
      const r2 = (x) => Math.round((+x + Number.EPSILON) * 100) / 100;
      const explicitPausch = v?.pauschZuzahlung ?? p?.pauschZuzahlung;
      // Verordnungsblattgebühr: 10 € / ab 01.01.2027 15 € je ERSTEM Behandlungstag (#415, W-43)
      const blattgebuehr = blattgebuehrFuer(ersterBehandlungstagAus(ohneSchienen(p.sessions || []).map(s => s?.datumLeistung)));

      if (isVkz03) {
        const pProzZu = r2(pZu);
        const pflichtigBrutto = r2(pPflichtigBrutto);
        let pPauschZu = 0;
        if (v?.pauschaleFrei === true || p?.pauschaleFrei === true) {
          pPauschZu = 0;
        } else if (explicitPausch !== undefined && explicitPausch !== null && explicitPausch !== '') {
          pPauschZu = Math.max(0, Math.min(blattgebuehr, r2(Number(explicitPausch) || 0), r2(pflichtigBrutto - pProzZu)));
        } else {
          pPauschZu = Math.max(0, Math.min(blattgebuehr, r2(pflichtigBrutto - pProzZu)));
        }
        const pGesZu = r2(pProzZu + pPauschZu);
        if (pGesZu <= 0) {
          E(errors, 'S:01007', `${at}.zuzahlung`,
            'VKZ 03: Zuzahlungsforderung ergibt 0,00 € — Nullforderungen sind unzulässig (GZF muss > 0 sein)');
        }
        totalServiceBrutto += r2(pBrutto);
        totalZuzahlung += pGesZu;
      } else {
        const kz = String(v?.zuzahlungskennzeichen ?? '').trim();
        let pGesZu = 0;
        if (kz === '3' || kz === '4' || kz === '5') {
          const expected = pPflichtigBrutto * 0.10;
          const tolerance = 0.01 * p.sessions.length;
          if (Math.abs(pZu - expected) > tolerance + 0.005)
            W(warnings, 'S:01009', `${at}.sessions`,
              `Zuzahlung-Summe ${pZu.toFixed(2)} € weicht von 10% Brutto (${expected.toFixed(2)} €) ab`);
          const pProzZu = r2(pZu);
          const pflichtigBrutto = r2(pPflichtigBrutto);
          const pauschFrei = v?.pauschaleFrei === true || p?.pauschaleFrei === true ||
            (kz === '5' && v?.pauschaleFrei === undefined && explicitPausch === undefined);
          let pPauschZu = 0;
          if (pauschFrei) {
            pPauschZu = 0;
          } else if (explicitPausch !== undefined && explicitPausch !== null && explicitPausch !== '') {
            pPauschZu = Math.max(0, Math.min(blattgebuehr, r2(Number(explicitPausch) || 0), r2(pflichtigBrutto - pProzZu)));
          } else {
            pPauschZu = Math.max(0, Math.min(blattgebuehr, r2(pflichtigBrutto - pProzZu)));
          }
          pGesZu = r2(pProzZu + pPauschZu);
        }
        totalBrutto += r2(pBrutto);
        totalZuzahlung += pGesZu;
      }
    }
  });

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    totals: {
      brutto: +totalBrutto.toFixed(2),
      zuzahlung: +totalZuzahlung.toFixed(2),
      netto: +(isVkz03 ? totalZuzahlung : (totalBrutto - totalZuzahlung)).toFixed(2),
      ...(isVkz03 ? { serviceBrutto: +totalServiceBrutto.toFixed(2) } : {}),
    },
  };
}

// ---------------------------------------------------------------------------
// Selbstpruefung des ERZEUGTEN Datenstroms
// ---------------------------------------------------------------------------
//
// Alles oberhalb prueft die Eingabe. Das reicht nicht: der Audit vom
// 19.09.2026 hat zwei Fehler gefunden, die ausschliesslich beim Schreiben
// entstanden — ungepolsterte UNT/UNZ-Zaehler und ein Summenstatus, den es
// nicht gibt. Eine fehlerfreie Eingabe kann durch einen fehlerhaften Builder
// laufen, und genau das ist passiert, ueber Monate, ohne dass irgendetwas
// Alarm geschlagen haette.
//
// Bewusst schmal gehalten: hier steht nur, was sich aus dem Text allein und
// ohne Kenntnis der Eingabe beweisen laesst. Ein zweiter vollstaendiger
// Validator waere eine zweite Wahrheit, die irgendwann von der ersten
// abweicht.

// Segmente trennen und dabei das Entwertungszeichen achten: ein `?'` in einem
// Freitext beendet KEIN Segment. Der naive `split("'")` in den Tests kommt
// damit nicht klar — hier darf er nicht stehen, sonst meldet die Pruefung
// Fehler, die es nicht gibt (oder uebersieht welche).
/**
 * @param {string} inhalt
 * @returns {string[]}
 */
export function segmenteTrennen(inhalt) {
  const out = [];
  let akt = '';
  for (let i = 0; i < inhalt.length; i++) {
    const c = inhalt[i];
    if (c === '?') { akt += c + (inhalt[i + 1] ?? ''); i++; continue; }
    if (c === "'") { if (akt) out.push(akt); akt = ''; continue; }
    akt += c;
  }
  if (akt.trim()) out.push(akt);
  return out;
}

/**
 * Felder EINES Segments trennen — dieselbe Regel eine Ebene tiefer.
 *
 * Commit `d8249d6` hat die SEGMENT-Trennung entwertungsfest gemacht, die
 * FELD-Trennung blieb naiv (`raw.split('+')`). Das ist derselbe Fehler, nur
 * kleiner und teurer: schickt eine Kasse in einem FEHL-Freitext ein
 * entwertetes Plus (`?+`), zerfaellt das Segment an der falschen Stelle —
 * die Absetzung landet dann auf dem falschen Beleg oder geht ganz verloren.
 * Das sind Euro, keine Kosmetik.
 *
 * Das Entwertungszeichen bleibt im Ergebnis stehen, genau wie bei
 * `segmenteTrennen()`. Wer den Klartext braucht, entwertet selbst — ein
 * stilles Auflösen hier würde die beiden Funktionen unterschiedlich machen,
 * und dann wüsste niemand mehr, welche Ebene was liefert.
 *
 * @param {string} segment  ein Segment OHNE den abschliessenden Apostroph
 * @returns {string[]} Felder in Reihenfolge; `['']` bei leerer Eingabe
 */
export function felderTrennen(segment) {
  const out = [];
  let akt = '';
  const s = String(segment ?? '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '?') { akt += c + (s[i + 1] ?? ''); i++; continue; }
    if (c === '+') { out.push(akt); akt = ''; continue; }
    akt += c;
  }
  out.push(akt);
  return out;
}

/**
 * Prueft den fertigen EDIFACT-Text gegen sich selbst.
 * Wirft bei Abweichung — eine Datei mit falschen Zaehlern darf nicht einmal
 * entstehen, geschweige denn hochgeladen werden.
 *
 * @param {string} inhalt  vollstaendiger Datenstrom (UNB … UNZ)
 * @param {{ altdatei?: boolean }} [opts]  altdatei: gespeicherte Datei, die vor dem 24.12.2026 entstanden sein kann. Sie darf je
 *   Verordnung eine eigene SLLA haben; alle anderen Pruefungen gelten unveraendert.
 * @returns {{segmente:number, nachrichten:number}}
 */
export function pruefeDatenstrom(inhalt, opts) {
  const fehler = [];
  const segmente = segmenteTrennen(String(inhalt || ''));
  fehler.push(...pruefeAusgabeStruktur(String(inhalt || ''), segmente.map(felderTrennen), opts));

  let offen = null;        // { referenz, anzahl }
  let unhZaehler = 0;
  let unzGesehen = false;

  for (const seg of segmente) {
    const felder = felderTrennen(seg);   // s. felderTrennen(): `?+` ist kein Trenner
    const tag = felder[0];

    if (offen) offen.anzahl += 1;   // UNH selbst wird beim Oeffnen mitgezaehlt

    switch (tag) {
      case 'UNH':
        if (offen) fehler.push(`UNH ${felder[1]} beginnt, obwohl Nachricht ${offen.referenz} nicht mit UNT geschlossen wurde`);
        unhZaehler += 1;
        offen = { referenz: felder[1], anzahl: 1 };
        break;

      case 'UNT': {
        if (!offen) { fehler.push('UNT ohne vorangehendes UNH'); break; }
        const gezaehlt = String(felder[1] ?? '');
        if (!/^\d{6}$/.test(gezaehlt)) {
          fehler.push(`UNT-Segmentzähler "${gezaehlt}" ist nicht 6-stellig mit führenden Nullen (Anlage 1 TP5 V21, Kap. 5.4)`);
        }
        if (Number(gezaehlt) !== offen.anzahl) {
          fehler.push(`UNT der Nachricht ${offen.referenz} meldet ${Number(gezaehlt)} Segmente, gezählt wurden ${offen.anzahl}`);
        }
        if (String(felder[2] ?? '') !== String(offen.referenz)) {
          fehler.push(`UNT-Nachrichtenreferenz "${felder[2]}" passt nicht zum UNH "${offen.referenz}"`);
        }
        offen = null;
        break;
      }

      case 'GES': {
        const status = String(felder[1] ?? '');
        if (!(/** @type {Readonly<Record<string, string>>} */ (SUMMENSTATUS))[status]) {
          fehler.push(`GES-Summenstatus "${status}" steht nicht in der Schlüsseltabelle (erlaubt: ${Object.keys(SUMMENSTATUS).join(', ')}) — Anlage 3 TP5 V21, § 8.1.6`);
        }
        break;
      }

      case 'UNZ': {
        unzGesehen = true;
        const gezaehlt = String(felder[1] ?? '');
        if (!/^\d{6}$/.test(gezaehlt)) {
          fehler.push(`UNZ-Nachrichtenzähler "${gezaehlt}" ist nicht 6-stellig mit führenden Nullen (Anlage 1 TP5 V21, Kap. 5.4)`);
        }
        if (Number(gezaehlt) !== unhZaehler) {
          fehler.push(`UNZ meldet ${Number(gezaehlt)} Nachrichten, gezählt wurden ${unhZaehler} UNH`);
        }
        break;
      }
    }
  }

  if (offen) fehler.push(`Nachricht ${offen.referenz} wurde nie mit UNT geschlossen`);
  if (!unzGesehen) fehler.push('UNZ fehlt — der Datenstrom ist nicht abgeschlossen');
  if (segmente[0] && !segmente[0].startsWith('UNB')) {
    fehler.push(`Datenstrom beginnt mit "${segmente[0].slice(0, 12)}…" statt mit UNB`);
  }

  if (fehler.length) {
    const err = /** @type {DtaError} */ (new Error(
      `Selbstprüfung des erzeugten DTA-Datenstroms fehlgeschlagen (${fehler.length}):\n  ` +
      fehler.join('\n  ')
    ));
    err.code = 'DTA_SELBSTPRUEFUNG';
    err.fehler = fehler;
    throw err;
  }

  return { segmente: segmente.length, nachrichten: unhZaehler };
}

// Convenience: throw if preflight fails. Use in build pipeline.
/**
 * @param {DtaInput} input
 * @returns {PreflightResult}
 */
export function assertPreflight(input) {
  const r = preflight(input);
  if (!r.ok) {
    const summary = r.errors.slice(0, 5).map(e => `[${e.code}] ${e.where}: ${e.message}`).join('\n  ');
    const more = r.errors.length > 5 ? `\n  ... +${r.errors.length - 5} weitere` : '';
    const err = /** @type {DtaError} */ (new Error(`Preflight failed (${r.errors.length} errors):\n  ${summary}${more}`));
    err.preflight = r;
    throw err;
  }
  return r;
}
