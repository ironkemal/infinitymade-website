// LHB (Langfristiger Heilmittelbedarf) / BVB (Besonderer Verordnungsbedarf) rules.
//
// When an ICD-10 is on the KBV Diagnoseliste:
//   - The standard Höchstmenge can be exceeded.
//   - Behandlungsmenge may cover up to 12 weeks per Verordnung.
//   - The prescription is exempt from Wirtschaftlichkeitsprüfung (LHB)
//     or excluded from the doctor's Verordnungsvolumen (BVB).
//
// Hinweis field may carry a temporal restriction, e.g.
//   "längstens 1 Jahr nach Akutereignis"
// We surface this as a warning so the receptionist confirms the Akutereignis-Datum.

import { lookupLhbBvb, getDiagnosegruppe, icdFuerListe } from './catalog.js';
import { parseIsoDatum, pruefeBehandlungsbeginn } from './fristen.js';
import { blattgebuehrFuer } from '../../billing/zuzahlung/calculator.js';
import { lhbDgPasst, lhbGrenze } from './katalogRules.js';

const MAX_WEEKS_PER_VERORDNUNG = 12;

/**
 * Altersgrenze aus dem Hinweistext der Diagnoseliste gegen den Ausstellungstag.
 * @param {string|null|undefined} hinweis
 * @param {string|null|undefined} geburt  JJJJ-MM-TT
 * @param {string|null|undefined} ausgestellt  JJJJ-MM-TT
 * @returns {boolean|null} `null`: keine Altersgrenze im Text oder Datum fehlt
 */
export function altersKriteriumErfuellt(hinweis, geburt, ausgestellt) {
  const m = altersgrenze(hinweis);
  const g = String(geburt || '').slice(0, 10), a = String(ausgestellt || '').slice(0, 10);
  if (!m || !/^\d{4}-\d\d-\d\d$/.test(g) || !/^\d{4}-\d\d-\d\d$/.test(a)) return null;
  const alter = Number(a.slice(0, 4)) - Number(g.slice(0, 4)) - (a.slice(5) < g.slice(5) ? 1 : 0);
  return m.ab ? alter >= m.jahre : alter < m.jahre;
}

/**
 * @param {string|null|undefined} hinweis
 * @returns {{ ab: boolean, jahre: number } | null}
 */
function altersgrenze(hinweis) {
  const m = String(hinweis || '').match(/(bis zum|ab) vollendete[nm] (\d+)\. Lebensjahr/i);
  if (m) return { ab: m[1].toLowerCase() === 'ab', jahre: Number(m[2]) };
  return /bei Erwachsenen/.test(String(hinweis || '')) ? { ab: true, jahre: 18 } : null;
}

/**
 * Verlangt die Liste einen zweiten ICD-Code, muss einer davon auf der Verordnung stehen.
 * Verglichen wird der ganze Code ohne Punkt, Leerzeichen, Zusätze und Sicherheitskennzeichen;
 * Freitext wie „ohne G99.2“ zählt nicht.
 * @param {Record<string, any>} entry
 * @param {RezeptEingabe} rezept
 * @returns {boolean}
 */
function zweiterIcdFehlt(entry, rezept) {
  const verlangt = [entry.second_icd, ...(entry.second_icds || [])].filter(c => c);
  if (!verlangt.length) return false;
  const vorhanden = [rezept.icd10, rezept.icd10_2].join(',').toUpperCase().split(/[,;|]/)
    .filter(teil => /^\s*(?:[A-Z]\s?\d{2}\s*\.?\s*\d{0,2}[*†+!\-]*(?:\s*[GVAZ](?![A-Z0-9]))?[*†+!\-]*\s*)+$/.test(teil))
    .join(' ').replace(/([A-Z])\s(?=\d)/g, '$1').replace(/[.*†+!\-]/g, '').replace(/\s+(?=[GVAZ]\b)/g, '')
    .split(/\s+/).map(c => c.replace(/(\d)[GVAZ]$/, '$1'));
  return !verlangt.some(soll => {
    const code = soll.replace(/[.*†+!\-]/g, '');
    return vorhanden.some(ist => soll.includes('-') ? ist.startsWith(code) : ist === code);
  });
}

/**
 * @typedef {import('./validate.js').RezeptEingabe} RezeptEingabe
 * @typedef {import('./validate.js').ValidatorBefund} ValidatorBefund
 */

/**
 * @param {RezeptEingabe} rezept
 */
export function validateLhbBvb(rezept) {
  /** @type {ValidatorBefund[]} */
  const warnings = [];
  /** @type {ValidatorBefund[]} */
  const blockers = [];

  const entry = lookupLhbBvb(icdFuerListe(rezept.icd10, rezept.diagnosegruppe), rezept.ausstellungsdatum);
  if (!entry) {
    return {
      ok: false,
      warnings: [],
      blockers: [{
        code: 'NOT_ON_LHB_BVB_LIST',
        msg: `ICD-10 ${rezept.icd10} ist nicht auf der KBV-Diagnoseliste für LHB/BVB. Bitte als Standardverordnung prüfen oder Genehmigung der Krankenkasse einholen.`,
        field: 'icd10'
      }],
      computed: { verordnung_typ: 'lhb_bvb' }
    };
  }

  // Verify the Diagnosegruppe declared on the rezept is in the allowed list for this ICD.
  let hasDgMismatch = false;
  if (rezept.diagnosegruppe && !entry.diagnosegruppen.includes(rezept.diagnosegruppe)) {
    // Tolerate group prefix match (e.g. sub-specifier suffix like DF-a vs catalog DF)
    const dg = rezept.diagnosegruppe;
    if (!lhbDgPasst(entry.diagnosegruppen, dg)) {
      hasDgMismatch = true;
      warnings.push({
        code: 'DG_MISMATCH_LHB',
        msg: `Diagnosegruppe '${rezept.diagnosegruppe}' passt nicht zu den auf der LHB/BVB-Liste für ${rezept.icd10} hinterlegten Gruppen: ${entry.diagnosegruppen.join(', ')}.`,
        field: 'diagnosegruppe',
        allowed: entry.diagnosegruppen
      });
    }
  }

  const alterErfuellt = altersgrenze(entry.hinweis)
    ? altersKriteriumErfuellt(entry.hinweis, rezept.patient_geburtsdatum, rezept.ausstellungsdatum) : true;

  const zweitFehlt = zweiterIcdFehlt(entry, rezept);
  // Mit LHB-Kreuz muss jede Voraussetzung belegt sein (E42), auch unter der Regel-Höchstmenge.
  const wege = [];
  if (rezept.is_lhb_bvb && alterErfuellt === null) wege.push('Für die Altersbedingung das Geburtsdatum eintragen.');
  if (rezept.is_lhb_bvb && zweitFehlt) wege.push('Der zweite ICD-10-Code fehlt: zweite Diagnose der Verordnung nachtragen, falls sie dort steht, sonst Kreuz entfernen oder Genehmigung eintragen.');

  // Hinweis surfacing (temporal restriction)
  if (entry.hinweis || wege.length) {
    const folge = alterErfuellt === false
      ? 'Die Altersbedingung ist am Ausstellungstag nicht erfüllt, es gilt die normale Höchstmenge.'
      : wege.join(' ') || 'Bitte sicherstellen, dass diese Bedingung erfüllt ist (z. B. Akutereignis-Datum prüfen).';
    const bedingung = entry.hinweis ? `: "${entry.hinweis}"` : '';
    warnings.push({
      code: 'LHB_BVB_HINWEIS',
      msg: `Bedingung der LHB/BVB-Anerkennung für ${rezept.icd10}${bedingung}. ${folge}`,
      field: 'icd10',
      hinweis: entry.hinweis,
      alter_erfuellt: alterErfuellt,
      beleg_fehlt: wege.length > 0
    });
  }

  const dgMeta = getDiagnosegruppe(rezept.diagnosegruppe || entry.diagnosegruppen[0]);
  const anzahl = Number(rezept.anzahl_einheiten) || 0;
  let maxSessions = null;
  const ueberRegelmenge = dgMeta?.hoechstmenge != null && anzahl > dgMeta.hoechstmenge;
  const ohneAnspruch = hasDgMismatch || alterErfuellt === false
    || (ueberRegelmenge && (alterErfuellt === null || zweitFehlt));

  if (ohneAnspruch) {
    // Ohne passende Diagnosegruppe greift die LHB/BVB-Ausnahme nicht (HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1):
    // 12-Wochen-Heuristik überspringen; Regelhöchstmenge nur prüfen, wenn DG-Metadaten bekannt sind (kein 6er-Fallback).
    if (anzahl <= 0) {
      blockers.push({
        code: 'ANZAHL_REQUIRED',
        msg: 'Anzahl der Behandlungseinheiten fehlt.',
        field: 'anzahl_einheiten'
      });
    } else if (ueberRegelmenge && alterErfuellt === false && !hasDgMismatch) {
      // Das Alterskriterium ist als einziger Teil des Hinweises bindend und aus dem Geburtsdatum
      // berechenbar (HeilM-RL § 7 Abs. 7 S. 2–3, maßgeblich ist der Ausstellungstag).
      warnings.push({
        code: 'LHB_BVB_ALTER',
        msg: `${rezept.icd10} gilt nur unter der Altersbedingung „${entry.hinweis}“ als langfristiger oder besonderer Bedarf. Am Ausstellungstag ist sie nicht erfüllt, deshalb gilt die Regelhöchstmenge von ${dgMeta.hoechstmenge} Einheiten (angegeben: ${anzahl}).`,
        field: 'anzahl_einheiten',
        max_allowed: dgMeta.hoechstmenge,
        regulation: 'HeilM-RL § 7 Abs. 7 S. 2–3'
      });
    } else if (dgMeta?.hoechstmenge != null && anzahl > dgMeta.hoechstmenge) {
      warnings.push({
        code: 'OVER_HOECHSTMENGE',
        msg: `Für Diagnosegruppe ${rezept.diagnosegruppe} liegt die Regelhöchstmenge bei ${dgMeta.hoechstmenge} Behandlungseinheiten je Verordnung (angegeben: ${anzahl}). ${hasDgMismatch
          ? 'Bei nicht passender Diagnosegruppe greift die LHB/BVB-Ausnahme nicht.'
          : 'Die Bedingung der Diagnoseliste (Alter oder zweiter ICD-10-Code) ist nicht belegt, deshalb greift die LHB/BVB-Ausnahme nicht.'}`,
        field: 'anzahl_einheiten',
        max_allowed: dgMeta.hoechstmenge,
        requested: anzahl,
        regulation: 'HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1',
        requires_confirmation: true
      });
    }
  } else {
    const grenze = lhbGrenze(rezept.diagnosegruppe, dgMeta, rezept.frequenz, anzahl);
    maxSessions = grenze.max;

    if (grenze.ueber) {
      warnings.push({
        code: 'OVER_12_WEEKS_HEURISTIC',
        msg: grenze.text,
        field: grenze.feld,
        heuristic_max: maxSessions,
        regulation: 'HeilM-RL § 7 Abs. 6 S. 3–4',
        // Nur die Empfehlung des Katalogs steht dagegen; bei Logopädie ist sie ohne Angabe verbindlich (Anlage 3a i).
        ...(grenze.nurEmpfehlung ? { nur_hinweis: true } : {})
      });
    } else if (anzahl <= 0) {
      blockers.push({
        code: 'ANZAHL_REQUIRED',
        msg: 'Anzahl der Behandlungseinheiten fehlt.',
        field: 'anzahl_einheiten'
      });
    }
  }

  const ausstellung = parseIsoDatum(rezept.ausstellungsdatum);
  if (!ausstellung) {
    blockers.push({
      code: 'AUSSTELLUNGSDATUM_INVALID',
      msg: 'Ausstellungsdatum fehlt oder ist ungültig.',
      field: 'ausstellungsdatum'
    });
  }

  // § 15 HeilM-RL (28 Tage regulär, 14 Tage bei dringendem Bedarf) gilt auch für LHB/BVB.
  const fristPruefung = pruefeBehandlungsbeginn({
    ausstellungsdatum: ausstellung,
    behandlungsbeginn: rezept.behandlungsbeginn,
    isDringend: !!rezept.is_dringend
  });
  blockers.push(.../** @type {ValidatorBefund[]} */ (fristPruefung.blockers));
  warnings.push(.../** @type {ValidatorBefund[]} */ (fristPruefung.warnings));

  const lhbTyp = entry.physio ? 'lhb_bvb_physio' : (entry.ergo ? 'lhb_bvb_ergo' : 'lhb_bvb');

  return {
    ok: blockers.length === 0,
    warnings,
    blockers,
    computed: {
      verordnung_typ: ohneAnspruch ? 'standard' : lhbTyp,
      lhb_bvb_diagnose: entry.diagnose,
      allowed_diagnosegruppen: entry.diagnosegruppen,
      hinweis: entry.hinweis,
      max_sessions_heuristic: maxSessions,
      max_weeks_per_verordnung: ohneAnspruch ? null : MAX_WEEKS_PER_VERORDNUNG,
      latest_start_date: fristPruefung.latestStartIso,
      exempt_from_wirtschaftlichkeitspruefung: !ohneAnspruch,
      zuzahlung_required: true,
      zuzahlung_percent: 10,
      zuzahlung_eur_per_blatt: blattgebuehrFuer(rezept.behandlungsbeginn),
      regulation_source: ohneAnspruch
        ? 'HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1'
        : 'KBV Diagnoseliste § 32 Abs. 1a SGB V / § 106b Abs. 2 Satz 4 SGB V'
    }
  };
}
