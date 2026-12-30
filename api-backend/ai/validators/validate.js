// Top-level rezept validator — picks the right engine based on input shape.
//
// Strategy:
//   1. If `heilmittel_feld_text` contains "BLANKOVERORDNUNG" OR rezept_typ === 'blanko'
//      → run blankoRules
//   2. Else if ICD is on KBV LHB/BVB Diagnoseliste AND a non-Podologie
//      diagnosegruppe is present
//      → run lhbBvbRules (with explicit opt-in flag `rezept_typ === 'lhb_bvb'` for
//        clean separation; we auto-detect unless DG is missing or Podologie)
//   3. Else → standardRules
//
// Always returns the same shape: { ok, warnings, blockers, computed, engine }.
// Hat die Diagnosegruppe einen Heilmittelkatalog, kommen dessen Warnungen und
// `hinweise` (reine Information, macht keinen Entwurf) dazu.

import { validateStandard } from './standardRules.js';
import { validateLhbBvb } from './lhbBvbRules.js';
import { validateBlanko, validateErgoBlanko } from './blankoRules.js';
import { fristNachBereich } from './fristen.js';
import { mitBefundArt } from './befund-art.js';
import { lookupLhbBvb, lookupBlankoShoulder, getIcdDgRules, getKatalogGruppe, heilmittelCatalog, sektorDerGruppe, icdFuerListe, istPhysioOderErgo } from './catalog.js';
import { pruefeKatalog, pruefeErgoPositionen, istBlankoText, istErgoBlankoDg, normErgoDg, ERGO_BLANKO_TEXTE, lhbDgPasst, lhbKreuzHindernis, hatGueltigeLhbGenehmigung, LHB_NICHT_AUF_LISTE_LOGO, BLANKO_LOGO_MELDUNG } from './katalogRules.js';

/**
 * @typedef {object} RezeptEingabe
 * @property {string | ReadonlyArray<unknown> | null} [icd10]
 * @property {string | null} [icd10_2]
 * @property {string | null} [frequenz]
 * @property {boolean | null} [is_lhb_bvb]
 * @property {boolean | null} [entlassmanagement]
 * @property {string | null} [entlassungsdatum]
 * @property {string | null} [diagnosegruppe]
 * @property {number | string | null} [anzahl_einheiten]
 * @property {string | null} [ausstellungsdatum]
 * @property {string | null} [behandlungsbeginn]
 * @property {boolean | null} [is_dringend]
 * @property {string | null} [patient_geburtsdatum]
 * @property {string | null} [insurance_type]
 * @property {string | null} [diagnose_freitext]
 * @property {string | null} [diagnosetext]
 * @property {string | null} [heilmittel]
 * @property {string | null} [heilmittel_feld_text]
 * @property {string | null} [rezept_typ]
 * @property {string | null} [heilmittel_typ_blanko]
 * @property {number | string | null} [vorrangig_einheiten]
 * @property {number | string | null} [ergaenzend_einheiten]
 * @property {boolean | null} [include_bedarfsdiagnostik]
 * @property {boolean | null} [is_blanko]
 * @property {string | null} [therapie_bereich]
 * @property {unknown} [leitsymptomatik]
 * @property {string | null} [pat_leitsymptomatik]
 * @property {string | null} [heilmittel_position]
 * @property {ReadonlyArray<any> | null} [heilmittel_items]
 * @property {string | null} [ergaenzendes_heilmittel]
 * @property {string | null} [ergaenzend_position]
 */

/**
 * @typedef {object} ValidatorBefund
 * @property {string} code
 * @property {string} msg
 * @property {string} [field]
 * @property {string} [regulation]
 * @property {boolean} [requires_confirmation]
 * @property {number} [max_allowed]
 * @property {number} [requested]
 * @property {string} [latest_allowed]
 * @property {number | null} [heuristic_max]  null = nachfragen statt rechnen
 * @property {string[]} [allowed]
 * @property {string} [hinweis]
 * @property {boolean} [nur_hinweis]  Bedingung zur Kenntnis, macht keinen Entwurf
 * @property {string} [diagnosegruppe]
 * @property {string[]} [affected_codes]
 * @property {string[]} [hints]
 * @property {unknown} [ampel]
 * @property {boolean | null} [alter_erfuellt]
 * @property {boolean} [beleg_fehlt]
 * @property {boolean} [kreuz_fehlt]  Menge nur mit LHB/BVB-Kreuz abrechenbar
 * @property {'hinweis' | 'klaerung'} [art]
 */

/**
 * @typedef {object} ValidatorResult
 * @property {boolean} ok
 * @property {ValidatorBefund[]} warnings
 * @property {ValidatorBefund[]} blockers
 * @property {Record<string, unknown>} computed
 * @property {string | null} [engine]
 * @property {ValidatorBefund[]} [hinweise]
 */

const PODOLOGIE_DGS = new Set(Object.keys(getIcdDgRules()));

/**
 * Prüft, ob die normalisierte Diagnosegruppe zu Podologie (DF/NF/QF/UI1/UI2) gehört.
 * @param {string | null | undefined} dg
 * @returns {boolean}
 */
function istPodologieDg(dg) {
  if (!dg) return false;
  const norm = String(dg).trim().toUpperCase().replace(/\s+/g, '').replace(/-[ABC]$/, '');
  return PODOLOGIE_DGS.has(norm);
}

/**
 * Prüft, ob eine Diagnosegruppe nicht-leer angegeben ist.
 * @param {string | null | undefined} dg
 * @returns {boolean}
 */
function hatDiagnosegruppe(dg) {
  return !!String(dg || '').trim();
}

/**
 * Prüft, ob für ein Rezept ein automatischer LHB/BVB-Bezug möglich ist
 * (vorhandene Nicht-Podologie-Diagnosegruppe und ICD auf der KBV-Diagnoseliste).
 * @param {RezeptEingabe} rezept
 * @returns {boolean}
 */
function istAutoLhbKandidat(rezept) {
  return !!rezept.icd10
    && hatDiagnosegruppe(rezept.diagnosegruppe)
    && !istPodologieDg(rezept.diagnosegruppe)
    && !!lookupLhbBvb(icdFuerListe(rezept.icd10, rezept.diagnosegruppe), rezept.ausstellungsdatum);
}

/**
 * Kreuz „LHB / BVB“ bei Physio oder Ergo ohne Anspruch nach der Liste (gkv-302, 25.4): derselbe Grund wie in der Kassendatei.
 * @param {RezeptEingabe} rezept
 * @returns {ValidatorBefund | null}
 */
function lhbKreuzOhneAnspruch(rezept) {
  if (!rezept.is_lhb_bvb || !istPhysioOderErgo(rezept) || hatGueltigeLhbGenehmigung(rezept)) return null;
  const diagnosegruppe = getKatalogGruppe(rezept.diagnosegruppe, rezept.therapie_bereich)?.code || rezept.diagnosegruppe;
  return lhbKreuzHindernis(heilmittelCatalog, { ...rezept, diagnosegruppe, geburtsdatum: rezept.patient_geburtsdatum });
}

/**
 * @param {RezeptEingabe} rezept
 * @returns {string}
 */
function inferRezeptTyp(rezept) {
  // Haken „Blankoverordnung“ in der Maske geht jeder anderen Angabe vor.
  if (rezept.is_blanko === true) return 'blanko';
  if (rezept.rezept_typ) return rezept.rezept_typ;
  if (istBlankoText(rezept.heilmittel_feld_text, rezept.heilmittel)) return 'blanko';
  if (rezept.icd10 && lookupBlankoShoulder(rezept.icd10) && rezept.diagnosegruppe === 'EX') {
    // Strong hint: ICD on Blanko list + EX. But without the marker, this is only suggestive.
    // Don't auto-promote — surface as warning instead.
    return 'standard';
  }
  // Fehlende DG muss in standard → DG_UNKNOWN laufen; Podologie-DG steht nach
  // HeilM-RL § 8 Abs. 2 S. 1 nicht auf der LHB/BVB-Liste und bleibt standard.
  if (istAutoLhbKandidat(rezept)) {
    return 'lhb_bvb';
  }
  return 'standard';
}

// Guard: Blankoverordnung ist nach § 125a SGB V bislang nur für Ergotherapie (ab 01.04.2024)
// und Physiotherapie (ab 01.11.2024) vertraglich in Kraft. Dieses Modul bildet ausschließlich
// das Physiotherapie-Schulterprofil ab. Läuft ein Rezept mit Blanko-Kennzeichnung in die
// Blanko-Weiche, passt aber nicht auf dieses Profil (z. B. Podologie: Diagnosegruppe DF,
// ICD E11.7x), wird die Engine gar nicht erst betreten — sonst entstünden mehrere irreführende
// Einzelfehler (NOT_ON_BLANKO_LIST + BLANKO_DG_NOT_EX) statt einer verständlichen Aussage.
// Ratsbeschluss 2026-08-05 (konsey/tutanak/2026-08-05-blanko-fachbereich.md).
/**
 * @param {RezeptEingabe} rezept
 * @returns {boolean}
 */
function istErgoRezept(rezept) {
  // Ein genannter Bereich geht vor: Physio mit Diagnosegruppe SB1 ist ein Fehler, keine Ergo-Verordnung.
  if (rezept.therapie_bereich) return /^ergo/i.test(rezept.therapie_bereich);
  return sektorDerGruppe(rezept.diagnosegruppe) === 'ergotherapie';
}

/**
 * @param {RezeptEingabe} rezept
 * @returns {ValidatorResult | null}
 */
function blankoScopeGuard(rezept) {
  if (istErgoRezept(rezept)) return null;
  const sektor = sektorDerGruppe(rezept.diagnosegruppe);
  const bereich = rezept.therapie_bereich || '';
  const msg = /^(?:stimme|logo)/i.test(bereich) || sektor === 'logopaedie' ? BLANKO_LOGO_MELDUNG : null;
  if (msg) {
    return {
      ok: false,
      warnings: [],
      blockers: [{ code: 'BLANKO_NICHT_VERFUEGBAR', msg, field: 'rezept_typ', regulation: '§125a SGB V' }],
      computed: {}
    };
  }
  const icdOffList = !lookupBlankoShoulder(rezept.icd10);
  const dgNotEx = !!rezept.diagnosegruppe && rezept.diagnosegruppe !== 'EX';
  if (!icdOffList && !dgNotEx) return null;
  return {
    ok: false,
    warnings: [],
    blockers: [{
      code: 'BLANKO_NICHT_VERFUEGBAR',
      msg: 'Blankoverordnung ist nach § 125a SGB V nur für Physiotherapie (Schulter-Diagnosen, Diagnosegruppe EX) und Ergotherapie (SB1, PS3, PS4) vertraglich vereinbart — für andere Fachbereiche wie Podologie besteht kein Vertrag nach § 125a SGB V. Bitte ICD-10 und Diagnosegruppe prüfen oder als Standardverordnung (Muster 13) ausstellen.',
      field: 'rezept_typ',
      regulation: '§125a SGB V — Blankoverordnung nur Ergotherapie (ab 01.04.2024) und Physiotherapie (ab 01.11.2024)'
    }],
    computed: {}
  };
}

/**
 * @param {RezeptEingabe | null | undefined} rezept
 * @returns {ValidatorResult}
 */
export function validateRezept(rezept) {
  if (!rezept || typeof rezept !== 'object') {
    return {
      ok: false,
      engine: null,
      warnings: [],
      blockers: [{ code: 'INVALID_INPUT', msg: 'Rezept payload missing or not an object.' }],
      computed: {}
    };
  }

  // Ergo: Das Wort im Text zählt auch, wenn die Maske „standard“ mitschickt; sonst liefe sie als normale Verordnung durch.
  const typ = istErgoRezept(rezept) && istBlankoText(rezept.heilmittel_feld_text, rezept.heilmittel) ? 'blanko' : inferRezeptTyp(rezept);
  const katalog = typ === 'blanko' ? null : getKatalogGruppe(rezept.diagnosegruppe, rezept.therapie_bereich);
  // Mit Katalogeintrag meldet pruefeKatalog() die Positionen, sonst diese Zeile.
  const positionen = !katalog && /^ergo/i.test(rezept.therapie_bereich || '')
    ? pruefeErgoPositionen({ heilmittel: rezept.heilmittel, heilmittelPosition: rezept.heilmittel_position, heilmittelItems: rezept.heilmittel_items }, typ === 'blanko')
    : [];

  if (typ === 'blanko') {
    const guarded = blankoScopeGuard(rezept);
    if (guarded) return mitBefundArt({ ...guarded, warnings: [...guarded.warnings, ...positionen], engine: 'blanko' }, rezept);
  }

  /** @type {ValidatorResult} */
  let result;
  switch (typ) {
    case 'blanko':
      result = istErgoRezept(rezept) ? validateErgoBlanko(rezept) : validateBlanko(rezept);
      break;
    case 'lhb_bvb':
      result = validateLhbBvb(rezept);
      break;
    case 'standard':
    default: {
      result = validateStandard(rezept);
      const kreuzBefund = lhbKreuzOhneAnspruch(rezept);
      if (kreuzBefund) result.warnings.push(kreuzBefund);
      // Cross-check: did the user miss a Blanko or LHB opportunity?
      if (rezept.icd10) {
        if (lookupBlankoShoulder(rezept.icd10) && rezept.diagnosegruppe === 'EX' && !result.warnings.some(w => w.code === 'BLANKO_HINT')) {
          result.warnings.push({
            code: 'BLANKO_HINT',
            msg: `ICD ${rezept.icd10} ist für Blankoverordnung Physiotherapie zugelassen. Falls eine Blankoverordnung gewünscht ist, muss "BLANKOVERORDNUNG" im Feld "Heilmittel nach Maßgabe des Kataloges" eingetragen sein.`,
            field: 'heilmittel_feld_text'
          });
        }
        if (
          !kreuzBefund && istAutoLhbKandidat(rezept)
          && !result.warnings.some(w => w.code === 'LHB_HINT')
        ) {
          result.warnings.push({
            code: 'LHB_HINT',
            msg: `ICD ${rezept.icd10} ist auf der KBV-Diagnoseliste für langfristigen Heilmittelbedarf / besonderen Verordnungsbedarf. Bei chronischem/schwerem Verlauf kann der Arzt bis zu 12 Wochen Behandlungsmenge verordnen.`,
            field: 'icd10'
          });
        }
      }
      break;
    }
  }

  // Kreuz ohne gelistete Diagnose: nur mit Genehmigung der Kasse. Den Nachweis gibt es hier noch nicht.
  if (typ === 'standard' && rezept.is_lhb_bvb && sektorDerGruppe(rezept.diagnosegruppe) === 'logopaedie') {
    result.warnings.push({
      code: 'NOT_ON_LHB_BVB_LIST',
      msg: LHB_NICHT_AUF_LISTE_LOGO,
      field: 'is_lhb_bvb'
    });
  }

  result.warnings.push(...positionen);
  if (katalog) {
    const lhb = lookupLhbBvb(icdFuerListe(rezept.icd10, rezept.diagnosegruppe), rezept.ausstellungsdatum);
    const k = pruefeKatalog(katalog.code, katalog.gruppe, {
      leitsymptomatik: rezept.leitsymptomatik,
      leitsymptomatikFreitext: rezept.pat_leitsymptomatik,
      heilmittel: rezept.heilmittel,
      heilmittelPosition: rezept.heilmittel_position,
      heilmittelItems: rezept.heilmittel_items,
      ergaenzendesHeilmittel: rezept.ergaenzendes_heilmittel,
      ergaenzendPosition: rezept.ergaenzend_position,
      ergaenzendEinheiten: rezept.ergaenzend_einheiten,
      anzahl: rezept.anzahl_einheiten,
      ausstellungsdatum: rezept.ausstellungsdatum,
      geburtsdatum: rezept.patient_geburtsdatum,
      frequenz: rezept.frequenz,
      lhb: !!lhb && lhbDgPasst(lhb.diagnosegruppen, katalog.code),
    });
    result.warnings.push(...k.warnungen);
    result.hinweise = [...(result.hinweise || []), ...k.hinweise];
  }

  // Ergotherapie § 125a Anlage 3 Nr. 1 Abs. 3–4 (B-20): SB1/PS3/PS4 ohne Wort „BLANKOVERORDNUNG“.
  if (typ !== 'blanko' && istErgoRezept(rezept) && istErgoBlankoDg(rezept.diagnosegruppe)) {
    const dg = normErgoDg(rezept.diagnosegruppe);
    const anzahlOk = Number(rezept.anzahl_einheiten) > 0;
    const hmExplizitLeer = Object.hasOwn(rezept, 'heilmittel')
      && !String(rezept.heilmittel || '').trim()
      && !String(rezept.heilmittel_position || '').trim()
      && !(Array.isArray(rezept.heilmittel_items) && rezept.heilmittel_items.length);
    if (!anzahlOk || hmExplizitLeer) {
      result.warnings.push({
        code: 'BLANKO_WORT_UND_ANGABEN_FEHLEN',
        msg: ERGO_BLANKO_TEXTE.wortUndAngabenFehlen(dg),
        field: 'heilmittel_feld_text',
        regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 Nr. 1 Abs. 4'
      });
    } else {
      result.hinweise = [
        ...(result.hinweise || []),
        {
          code: 'ERGO_NORMALE_VERORDNUNG_STATT_BLANKO',
          msg: ERGO_BLANKO_TEXTE.normaleVoStattBlanko(dg),
          field: 'heilmittel_feld_text',
          nur_hinweis: true,
          regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 Nr. 1 Abs. 3'
        }
      ];
    }
  }

  fristNachBereich(result, rezept);
  return mitBefundArt({ ...result, engine: typ }, rezept);
}
