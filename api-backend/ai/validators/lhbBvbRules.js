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

import { lookupLhbBvb, getDiagnosegruppe } from './catalog.js';
import { parseIsoDatum, pruefeBehandlungsbeginn } from './fristen.js';
import { blattgebuehrFuer } from '../../billing/zuzahlung/calculator.js';

const MAX_WEEKS_PER_VERORDNUNG = 12;

/**
 * Höchste Frequenz eines Freitextes in Einheiten je Woche („1-3x wöchentlich" → 3,
 * „alle 2 Wochen" → 0,5). `null` heißt nicht lesbar — dann wird nicht geraten.
 * @param {string|null|undefined} text
 * @returns {number|null}
 */
export function hoechsteFrequenzProWoche(text) {
  const t = String(text || '').toLowerCase().replace(/[–—]/g, '-').trim();
  const span = t.match(/alle\s+(\d+)\s*(?:(?:-|bis)\s*\d+)?\s*wochen/);
  if (span) return Number(span[1]) > 0 ? 1 / Number(span[1]) : null;
  const m = t.match(/(\d+)\s*(?:(?:-|bis)\s*(\d+))?\s*(?:x|mal)?\s*(pro woche|in der woche|w[oö]chentl|\/\s*woche|w\b|pro monat|im monat|monatl)/);
  if (!m) return /^t[äa]glich/.test(t) ? 5 : /^w[oö]chentlich/.test(t) ? 1 : null;
  const n = Math.max(Number(m[1]), Number(m[2]) || 0);
  if (!n) return null;
  return /monat/.test(m[3]) ? n / 4 : n;
}

/**
 * Altersgrenze aus dem Hinweistext der Diagnoseliste gegen den Ausstellungstag.
 * @param {string|null|undefined} hinweis
 * @param {string|null|undefined} geburt  JJJJ-MM-TT
 * @param {string|null|undefined} ausgestellt  JJJJ-MM-TT
 * @returns {boolean|null} `null`: keine Altersgrenze im Text oder Datum fehlt
 */
export function altersKriteriumErfuellt(hinweis, geburt, ausgestellt) {
  const m = String(hinweis || '').match(/(bis zum|ab) vollendete[nm] (\d+)\. Lebensjahr/i);
  const g = String(geburt || '').slice(0, 10), a = String(ausgestellt || '').slice(0, 10);
  if (!m || !/^\d{4}-\d\d-\d\d$/.test(g) || !/^\d{4}-\d\d-\d\d$/.test(a)) return null;
  const alter = Number(a.slice(0, 4)) - Number(g.slice(0, 4)) - (a.slice(5) < g.slice(5) ? 1 : 0);
  return m[1].toLowerCase() === 'ab' ? alter >= Number(m[2]) : alter < Number(m[2]);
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

  const entry = lookupLhbBvb(rezept.icd10, rezept.ausstellungsdatum);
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
    const prefixHit = entry.diagnosegruppen.some((/** @type {string} */ d) =>
      dg.startsWith(d) || d.startsWith(dg)
    );
    if (!prefixHit) {
      hasDgMismatch = true;
      warnings.push({
        code: 'DG_MISMATCH_LHB',
        msg: `Diagnosegruppe '${rezept.diagnosegruppe}' passt nicht zu den auf der LHB/BVB-Liste für ${rezept.icd10} hinterlegten Gruppen: ${entry.diagnosegruppen.join(', ')}.`,
        field: 'diagnosegruppe',
        allowed: entry.diagnosegruppen
      });
    }
  }

  // Hinweis surfacing (temporal restriction)
  if (entry.hinweis) {
    warnings.push({
      code: 'LHB_BVB_HINWEIS',
      msg: `Bedingung der LHB/BVB-Anerkennung für ${rezept.icd10}: "${entry.hinweis}". Bitte sicherstellen, dass diese Bedingung erfüllt ist (z. B. Akutereignis-Datum prüfen).`,
      field: 'icd10',
      hinweis: entry.hinweis,
      nur_hinweis: true
    });
  }

  const dgMeta = getDiagnosegruppe(rezept.diagnosegruppe || entry.diagnosegruppen[0]);
  const anzahl = Number(rezept.anzahl_einheiten) || 0;

  // Das Alterskriterium ist als einziger Teil des Hinweises bindend und aus dem Geburtsdatum
  // berechenbar (HeilM-RL § 7 Abs. 7 S. 2–3, maßgeblich ist der Ausstellungstag).
  if (!hasDgMismatch && dgMeta?.hoechstmenge != null && anzahl > dgMeta.hoechstmenge
      && altersKriteriumErfuellt(entry.hinweis, rezept.patient_geburtsdatum, rezept.ausstellungsdatum) === false) {
    warnings.push({
      code: 'LHB_BVB_ALTER',
      msg: `${rezept.icd10} gilt nur unter der Altersbedingung „${entry.hinweis}“ als langfristiger oder besonderer Bedarf. Am Ausstellungstag ist sie nicht erfüllt, deshalb gilt die Regelhöchstmenge von ${dgMeta.hoechstmenge} Einheiten (angegeben: ${anzahl}).`,
      field: 'anzahl_einheiten',
      max_allowed: dgMeta.hoechstmenge,
      regulation: 'HeilM-RL § 7 Abs. 7 S. 2–3'
    });
  }
  let maxSessions = null;

  if (hasDgMismatch) {
    // Ohne passende Diagnosegruppe greift die LHB/BVB-Ausnahme nicht (HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1):
    // 12-Wochen-Heuristik überspringen; Regelhöchstmenge nur prüfen, wenn DG-Metadaten bekannt sind (kein 6er-Fallback).
    if (anzahl <= 0) {
      blockers.push({
        code: 'ANZAHL_REQUIRED',
        msg: 'Anzahl der Behandlungseinheiten fehlt.',
        field: 'anzahl_einheiten'
      });
    } else if (dgMeta?.hoechstmenge != null && anzahl > dgMeta.hoechstmenge) {
      warnings.push({
        code: 'OVER_HOECHSTMENGE',
        msg: `Für Diagnosegruppe ${rezept.diagnosegruppe} liegt die Regelhöchstmenge bei ${dgMeta.hoechstmenge} Behandlungseinheiten je Verordnung (angegeben: ${anzahl}). Bei nicht passender Diagnosegruppe greift die LHB/BVB-Ausnahme nicht.`,
        field: 'anzahl_einheiten',
        max_allowed: dgMeta.hoechstmenge,
        requested: anzahl,
        regulation: 'HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1',
        requires_confirmation: true
      });
    }
  } else {
    // HeilM-RL § 7 Abs. 6 S. 3–4: 12 Wochen × höchste VERORDNETE Frequenz. Bis 24.12.2026
    // stand hier die Frequenzempfehlung des Katalogs — „1x pro Woche, 30 Einheiten" ging
    // ohne Wort durch. Unter die Regelhöchstmenge sinkt die Grenze nie: die gilt auch ohne LHB/BVB.
    const proWoche = hoechsteFrequenzProWoche(rezept.frequenz);
    const regelMenge = dgMeta?.hoechstmenge ?? 0;
    maxSessions = proWoche ? Math.max(Math.ceil(MAX_WEEKS_PER_VERORDNUNG * proWoche), regelMenge) : null;
    const katalogFreq = hoechsteFrequenzProWoche(dgMeta?.frequency_hint);
    if (maxSessions === null && katalogFreq) maxSessions = Math.max(MAX_WEEKS_PER_VERORDNUNG * katalogFreq, regelMenge);

    if (maxSessions !== null && anzahl > maxSessions) {
      warnings.push({
        code: 'OVER_12_WEEKS_HEURISTIC',
        msg: proWoche
          ? `Bei langfristigem Heilmittelbedarf und besonderem Verordnungsbedarf ist je Verordnung höchstens die Menge für 12 Wochen zulässig. Bei der verordneten Frequenz sind das ${maxSessions} Einheiten, angegeben sind ${anzahl}.`
          : `Die Frequenz der Verordnung fehlt oder ist nicht lesbar. Je Verordnung ist höchstens die Menge für 12 Wochen zulässig, nach der Empfehlung des Heilmittelkatalogs ${maxSessions} Einheiten (angegeben: ${anzahl}).`,
        field: proWoche ? 'anzahl_einheiten' : 'frequenz',
        heuristic_max: maxSessions,
        regulation: 'HeilM-RL § 7 Abs. 6 S. 3–4',
        ...(proWoche ? {} : { nur_hinweis: true })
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
      verordnung_typ: hasDgMismatch ? 'standard' : lhbTyp,
      lhb_bvb_diagnose: entry.diagnose,
      allowed_diagnosegruppen: entry.diagnosegruppen,
      hinweis: entry.hinweis,
      max_sessions_heuristic: maxSessions,
      max_weeks_per_verordnung: hasDgMismatch ? null : MAX_WEEKS_PER_VERORDNUNG,
      latest_start_date: fristPruefung.latestStartIso,
      exempt_from_wirtschaftlichkeitspruefung: !hasDgMismatch,
      zuzahlung_required: true,
      zuzahlung_percent: 10,
      zuzahlung_eur_per_blatt: blattgebuehrFuer(rezept.behandlungsbeginn),
      regulation_source: hasDgMismatch
        ? 'HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1'
        : 'KBV Diagnoseliste § 32 Abs. 1a SGB V / § 106b Abs. 2 Satz 4 SGB V'
    }
  };
}
