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

import { lookupLhbBvb, getDiagnosegruppe, icdFuerListe, istPhysioOderErgo, sektorDerGruppe } from './catalog.js';
import { parseIsoDatum, pruefeBehandlungsbeginn } from './fristen.js';
import { blattgebuehrFuer } from '../../billing/zuzahlung/calculator.js';
import { bereichsRegeln, lhbAnspruch, lhbGrenze, lhbIcd, mengeFuerHoechstmenge, ueberHoechstmengeText, LHB_ICD_FEHLT, LHB_NICHT_AUF_LISTE } from './katalogRules.js';

const MAX_WEEKS_PER_VERORDNUNG = 12;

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
    if (istPhysioOderErgo(rezept) && !lhbIcd(rezept.icd10)) {
      return { ok: false, warnings: [], blockers: [{ code: 'LHB_ICD_FEHLT', msg: LHB_ICD_FEHLT, field: 'icd10' }], computed: { verordnung_typ: 'lhb_bvb' } };
    }
    return {
      ok: false,
      warnings: [],
      blockers: [{
        code: 'NOT_ON_LHB_BVB_LIST',
        msg: istPhysioOderErgo(rezept) ? LHB_NICHT_AUF_LISTE
          : `ICD-10 ${rezept.icd10} ist nicht auf der KBV-Diagnoseliste für LHB/BVB. Bitte als Standardverordnung prüfen oder Genehmigung der Krankenkasse einholen.`,
        field: 'icd10'
      }],
      computed: { verordnung_typ: 'lhb_bvb' }
    };
  }

  const dgMeta = getDiagnosegruppe(rezept.diagnosegruppe || entry.diagnosegruppen[0]);
  const anzahl = mengeFuerHoechstmenge(rezept.anzahl_einheiten, rezept.heilmittel_items);
  const { dgPasst, alterErfuellt, zweitFehlt, ueberRegelmenge, besteht } = lhbAnspruch(entry, rezept, dgMeta?.hoechstmenge, anzahl);
  const hasDgMismatch = !dgPasst;
  const ohneAnspruch = !besteht;
  const { mengendeckel } = bereichsRegeln(sektorDerGruppe(rezept.diagnosegruppe));

  // Verify the Diagnosegruppe declared on the rezept is in the allowed list for this ICD.
  if (hasDgMismatch) {
    warnings.push({
      code: 'DG_MISMATCH_LHB',
      msg: `Diagnosegruppe '${rezept.diagnosegruppe}' passt nicht zu den auf der LHB/BVB-Liste für ${rezept.icd10} hinterlegten Gruppen: ${entry.diagnosegruppen.join(', ')}.`,
      field: 'diagnosegruppe',
      allowed: entry.diagnosegruppen
    });
  }

  // Mit LHB-Kreuz muss jede Voraussetzung belegt sein (E42), auch unter der Regel-Höchstmenge.
  const wege = [];
  if (rezept.is_lhb_bvb && alterErfuellt === null) wege.push('Für die Altersbedingung das Geburtsdatum eintragen.');
  if (rezept.is_lhb_bvb && zweitFehlt) wege.push('Der zweite ICD-10-Code fehlt: zweite Diagnose der Verordnung nachtragen, falls sie dort steht, sonst Kreuz entfernen.');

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

  let maxSessions = null;

  if (ohneAnspruch) {
    // Ohne passende Diagnosegruppe greift die LHB/BVB-Ausnahme nicht (HeilM-RL § 7 Abs. 5 / § 8 Abs. 2 S. 1):
    // 12-Wochen-Heuristik überspringen; Regelhöchstmenge nur prüfen, wenn DG-Metadaten bekannt sind (kein 6er-Fallback).
    if (anzahl <= 0) {
      blockers.push({
        code: 'ANZAHL_REQUIRED',
        msg: 'Anzahl der Behandlungseinheiten fehlt.',
        field: 'anzahl_einheiten'
      });
    } else if (dgMeta && ueberRegelmenge && alterErfuellt === false && !hasDgMismatch) {
      // Das Alterskriterium ist als einziger Teil des Hinweises bindend und aus dem Geburtsdatum
      // berechenbar (HeilM-RL § 7 Abs. 7 S. 2–3, maßgeblich ist der Ausstellungstag).
      warnings.push({
        code: 'LHB_BVB_ALTER',
        msg: mengendeckel
          ? ueberHoechstmengeText(String(rezept.diagnosegruppe), dgMeta.hoechstmenge, anzahl, `Langfristiger oder besonderer Bedarf gilt bei ${rezept.icd10} nur „${entry.hinweis}“, das war am Ausstellungstag nicht erfüllt.`)
          : `${rezept.icd10} gilt nur unter der Altersbedingung „${entry.hinweis}“ als langfristiger oder besonderer Bedarf. Am Ausstellungstag ist sie nicht erfüllt, deshalb gilt die Regelhöchstmenge von ${dgMeta.hoechstmenge} Einheiten (angegeben: ${anzahl}).`,
        field: 'anzahl_einheiten',
        max_allowed: dgMeta.hoechstmenge,
        regulation: 'HeilM-RL § 7 Abs. 7 S. 2–3'
      });
    } else if (dgMeta?.hoechstmenge != null && anzahl > dgMeta.hoechstmenge) {
      const grund = hasDgMismatch
        ? 'Bei nicht passender Diagnosegruppe greift die LHB/BVB-Ausnahme nicht.'
        : 'Die Bedingung der Diagnoseliste (Alter oder zweiter ICD-10-Code) ist nicht belegt, deshalb greift die LHB/BVB-Ausnahme nicht.';
      warnings.push({
        code: 'OVER_HOECHSTMENGE',
        msg: mengendeckel
          ? ueberHoechstmengeText(String(rezept.diagnosegruppe), dgMeta.hoechstmenge, anzahl, grund)
          : `Für Diagnosegruppe ${rezept.diagnosegruppe} liegt die Regelhöchstmenge bei ${dgMeta.hoechstmenge} Behandlungseinheiten je Verordnung (angegeben: ${anzahl}). ${grund}`,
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
    // Ohne Kreuz ginge Verordnungsart 03 statt 04 an die Kasse, und über der Höchstmenge weist sie die Datei ab.
    const kreuzText = mengendeckel && ueberRegelmenge && !rezept.is_lhb_bvb
      ? `Mehr als ${dgMeta?.hoechstmenge} Einheiten gehen nur bei langfristigem oder besonderem Bedarf. ${rezept.icd10} steht auf der Diagnoseliste: bitte „LHB/BVB“ ankreuzen.` : '';

    if (grenze.ueber) {
      warnings.push({
        code: 'OVER_12_WEEKS_HEURISTIC',
        msg: kreuzText ? `${grenze.text} ${kreuzText}` : grenze.text,
        ...(kreuzText ? { kreuz_fehlt: true } : {}),
        field: grenze.feld,
        heuristic_max: maxSessions,
        regulation: 'HeilM-RL § 7 Abs. 6 S. 3–4'
      });
    } else if (anzahl <= 0) {
      blockers.push({
        code: 'ANZAHL_REQUIRED',
        msg: 'Anzahl der Behandlungseinheiten fehlt.',
        field: 'anzahl_einheiten'
      });
    } else if (kreuzText) {
      warnings.push({ code: 'LHB_KREUZ_FEHLT', msg: kreuzText, field: 'is_lhb_bvb', regulation: 'HeilM-RL § 7 Abs. 6 und 7' });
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
