// SCOPE: Physiotherapie-Schulter only (Stand 08/2026). Podologie: kein §125a-Vertrag
//        → siehe Guard in validate.js. Ergotherapie-Blanko (seit 01.04.2024) ist hier
//        ebenfalls NICHT abgebildet — separater Regelsatz, wenn priorisiert.
//
// Blankoverordnung rules (Physiotherapie, Schulter-Diagnosen, seit 1.11.2024).
//
// Key constraints:
//   - 16 Wochen Gültigkeit ab Ausstellungsdatum
//   - Behandlungsbeginn innerhalb 28 Tage ab Ausstellung (dringend: 14 Tage)
//   - ICD muss auf der Blanko-Schulterliste (65 primäre EX-Diagnosen / 66 Zeilen) sein
//   - Diagnosegruppe immer EX
//   - "BLANKOVERORDNUNG" muss im Feld "Heilmittel nach Maßgabe des Kataloges" stehen
//   - Keine Höchstmenge, ABER Ampelsystem mit 9% Vergütungsabschlag in der roten Zone
//   - Zusätzliche Vergütung: PD (verpflichtend), Bedarfsdiagnostik (max 1x), Pauschale nur bis 31.12.2026 — Beträge je Behandlungstag in diagnosegruppen.json
//     + 55€ Mehraufwandspauschale (pro Verordnung)

import { heilmittelCatalog, lookupBlankoShoulder, BLANKO_AMPEL, blankoVerguetungFuer } from './catalog.js';
import { parseIsoDatum, addDays, pruefeBehandlungsbeginn } from './fristen.js';
import { blattgebuehrFuer } from '../../billing/zuzahlung/calculator.js';
import { istBlankoText, istErgoBlankoDg, normErgoDg, blankoZusatzangabenVorhanden, ERGO_BLANKO_TEXTE } from './katalogRules.js';
import { BLANKO_WOCHEN, blankoGueltigBis, beginnAuswege } from '../../lib/ergo-gueltigkeit.js';

const GUELTIG_WOCHEN = 16;
const ROTE_AMPEL_ABSCHLAG_PERCENT = 9;
const BLANKO_SHOULDER_COUNT = Object.keys(heilmittelCatalog.blanko_physio_shoulder).length;

/**
 * @typedef {import('./validate.js').RezeptEingabe} RezeptEingabe
 * @typedef {import('./validate.js').ValidatorBefund} ValidatorBefund
 */

/**
 * @param {{
 *   heilmittel_typ?: string | null,
 *   vorrangig_einheiten?: number | string | null,
 *   ergaenzend_einheiten?: number | string | null
 * }} opts
 */
function classifyAmpel({ heilmittel_typ, vorrangig_einheiten, ergaenzend_einheiten }) {
  // heilmittel_typ ∈ {"weichteil_arthrose_knorpel", "fraktur"}
  const cfg = (heilmittel_typ && BLANKO_AMPEL[heilmittel_typ]) || BLANKO_AMPEL.weichteil_arthrose_knorpel;
  const vorrang = Number(vorrangig_einheiten) || 0;
  const ergaenz = Number(ergaenzend_einheiten) || 0;
  const vorrangRot = vorrang >= cfg.vorrangig.rot_ab;
  const ergaenzRot = ergaenz >= cfg.ergaenzend.rot_ab;
  return {
    in_red_zone: vorrangRot || ergaenzRot,
    vorrangig: { count: vorrang, threshold_rot: cfg.vorrangig.rot_ab, in_red: vorrangRot },
    ergaenzend: { count: ergaenz, threshold_rot: cfg.ergaenzend.rot_ab, in_red: ergaenzRot },
    abschlag_percent: (vorrangRot || ergaenzRot) ? ROTE_AMPEL_ABSCHLAG_PERCENT : 0
  };
}

/**
 * @param {RezeptEingabe} rezept
 */
export function validateBlanko(rezept) {
  /** @type {ValidatorBefund[]} */
  const warnings = [];
  /** @type {ValidatorBefund[]} */
  const blockers = [];

  // Mandatory Blanko marker check
  const markerOk = rezept.is_blanko === true || istBlankoText(rezept.heilmittel_feld_text, rezept.heilmittel);
  if (!markerOk) {
    blockers.push({
      code: 'BLANKO_MARKER_MISSING',
      msg: 'Im Feld "Heilmittel nach Maßgabe des Kataloges" muss "BLANKOVERORDNUNG" eingetragen sein. Ohne diese Kennzeichnung ist die Verordnung nicht als Blankoverordnung gültig.',
      field: 'heilmittel_feld_text',
      regulation: 'Rahmenvertrag § 125a SGB V — Anlage Muster 13 Kennzeichnung'
    });
  }

  // ICD must be on Blanko shoulder list
  const blankoEntry = lookupBlankoShoulder(rezept.icd10);
  if (!blankoEntry) {
    blockers.push({
      code: 'NOT_ON_BLANKO_LIST',
      msg: `ICD-10 ${rezept.icd10} ist nicht auf der Blanko-Schulterliste (${BLANKO_SHOULDER_COUNT} zulässige EX-Diagnosen seit 1.11.2024). Bitte als Standardverordnung ausstellen.`,
      field: 'icd10',
      regulation: 'KBV Diagnoseliste Blankoverordnung Physiotherapie Stand 2026-01-01'
    });
  }

  // Diagnosegruppe MUST be EX
  if (rezept.diagnosegruppe && rezept.diagnosegruppe !== 'EX') {
    blockers.push({
      code: 'BLANKO_DG_NOT_EX',
      msg: `Bei Blankoverordnung Physiotherapie ist nur Diagnosegruppe EX zulässig. Angegeben: ${rezept.diagnosegruppe}.`,
      field: 'diagnosegruppe'
    });
  }

  // Ausstellungsdatum & deadlines (§ 13a Abs. 2 i. V. m. § 15 Abs. 1 HeilM-RL: 28 Tage / dringlich 14 Tage)
  const ausstellung = parseIsoDatum(rezept.ausstellungsdatum);
  if (!ausstellung) {
    blockers.push({
      code: 'AUSSTELLUNGSDATUM_INVALID',
      msg: 'Ausstellungsdatum fehlt oder ist ungültig.',
      field: 'ausstellungsdatum'
    });
  }

  const validityEnd = ausstellung ? addDays(ausstellung, GUELTIG_WOCHEN * 7) : null;
  const fristPruefung = pruefeBehandlungsbeginn({
    ausstellungsdatum: ausstellung,
    behandlungsbeginn: rezept.behandlungsbeginn,
    isDringend: !!rezept.is_dringend,
    afterDeadlineCode: 'BLANKO_BEGIN_AFTER_28D',
    afterDeadlineBlocker: true,
    afterMessage: ({ beginIso, latestStartIso, tage }) =>
      `Bei Blankoverordnung muss die Behandlung innerhalb von ${tage} Tagen nach Ausstellung beginnen. Geplant: ${beginIso}, Frist: ${latestStartIso}.`,
    afterExtra: { regulation: 'NOVENTI-Leitfaden Blankoverordnung Physiotherapie' }
  });
  blockers.push(.../** @type {ValidatorBefund[]} */ (fristPruefung.blockers));
  warnings.push(.../** @type {ValidatorBefund[]} */ (fristPruefung.warnings));

  // Ampelsystem evaluation (only if user provided session counts)
  let ampel = null;
  if (rezept.heilmittel_typ_blanko) {
    ampel = classifyAmpel({
      heilmittel_typ: rezept.heilmittel_typ_blanko,
      vorrangig_einheiten: rezept.vorrangig_einheiten,
      ergaenzend_einheiten: rezept.ergaenzend_einheiten
    });
    if (ampel.in_red_zone) {
      warnings.push({
        code: 'BLANKO_RED_AMPEL',
        msg: `Behandlungsvolumen liegt in der roten Zone des Ampelsystems → ${ROTE_AMPEL_ABSCHLAG_PERCENT}% Vergütungsabschlag. ${ampel.vorrangig.in_red ? `Vorrangiges Heilmittel (${ampel.vorrangig.count} ≥ ${ampel.vorrangig.threshold_rot}). ` : ''}${ampel.ergaenzend.in_red ? `Ergänzendes Heilmittel (${ampel.ergaenzend.count} ≥ ${ampel.ergaenzend.threshold_rot}).` : ''}`,
        field: 'anzahl_einheiten',
        ampel
      });
    }
  }

  // Automatic billing bonuses — NUR wenn die Verordnung fehlerfrei ist.
  // Bei Blockern darf kein abrechenbarer Betrag ausgewiesen werden (stille Falschabrechnung).
  const ok = blockers.length === 0;
  const verguetung = blankoVerguetungFuer(String(rezept.behandlungsbeginn || rezept.ausstellungsdatum || '').slice(0, 10));
  /** @type {{ physiotherapeutische_diagnostik: number, mehraufwandspauschale?: number, bedarfsdiagnostik?: number }} */
  const bonuses = {
    physiotherapeutische_diagnostik: verguetung.physiotherapeutische_diagnostik
  };
  if (verguetung.mehraufwandspauschale) bonuses.mehraufwandspauschale = verguetung.mehraufwandspauschale;
  // Bedarfsdiagnostik is optional (max 1x), only if therapist flags it
  if (rezept.include_bedarfsdiagnostik) {
    bonuses.bedarfsdiagnostik = verguetung.bedarfsdiagnostik;
  }
  const total_bonuses_eur = Object.values(bonuses).reduce((a, b) => a + b, 0);

  return {
    ok,
    warnings,
    blockers,
    computed: {
      verordnung_typ: 'blanko_physio_shoulder',
      blanko_diagnose: blankoEntry?.diagnose || null,
      gueltig_bis: validityEnd ? validityEnd.toISOString().slice(0,10) : null,
      behandlungsbeginn_spaetestens: fristPruefung.latestStartIso,
      gueltig_wochen: GUELTIG_WOCHEN,
      ampel,
      bonuses_eur: ok ? bonuses : null,
      total_bonuses_eur: ok ? Number(total_bonuses_eur.toFixed(2)) : null,
      zuzahlung_required: true,
      zuzahlung_percent: 10,
      zuzahlung_eur_per_blatt: blattgebuehrFuer(rezept.behandlungsbeginn),
      regulation_source: '§§ 73 Abs. 10, 125a SGB V — Blankoverordnung Physiotherapie (seit 1.11.2024)'
    }
  };
}

/**
 * Blankoverordnung Ergotherapie (§ 125a SGB V, ab 01.04.2024; Scheibe E9a).
 *
 * Zugelassen: SB1, PS3, PS4 ohne ICD-/Leitsymptomatik-Einschränkung.
 * Anzahl, Heilmittel, ergänzendes Heilmittel und Frequenz sind leer erlaubt; trotzdem eingetragene
 * Werte werden mit Hinweis ignoriert, nicht gelöscht.
 * Fristen: Beginn ≤ 28 Tage (dringlich ≤ 14 Tage), gültig höchstens 16 Wochen ab dem Tag nach
 * der Ausstellung (Tag 112 ja, Tag 113 nein). Kein Entlassmanagement.
 *
 * @param {RezeptEingabe} rezept
 */
export function validateErgoBlanko(rezept) {
  /** @type {ValidatorBefund[]} */
  const warnings = [];
  /** @type {ValidatorBefund[]} */
  const blockers = [];
  /** @type {ValidatorBefund[]} */
  const hinweise = [];

  const dg = normErgoDg(rezept.diagnosegruppe);
  const hatText = istBlankoText(rezept.heilmittel_feld_text, rezept.heilmittel);

  if (rezept.entlassmanagement === true) {
    blockers.push({
      code: 'BLANKO_ENTLASSMANAGEMENT_VERBOTEN',
      msg: ERGO_BLANKO_TEXTE.entlassVerboten,
      field: 'entlassmanagement',
      regulation: 'Vertrag § 125a SGB V Ergotherapie, § 1 Abs. 5'
    });
  }

  if (!dg) {
    blockers.push({
      code: 'BLANKO_DG_FEHLT',
      msg: ERGO_BLANKO_TEXTE.dgFehlt,
      field: 'diagnosegruppe',
      regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 j)'
    });
  } else if (!istErgoBlankoDg(dg)) {
    blockers.push({
      code: 'BLANKO_DG_NICHT_ZUGELASSEN',
      msg: ERGO_BLANKO_TEXTE.dgNichtZugelassen(String(rezept.diagnosegruppe || dg).trim()),
      field: 'diagnosegruppe',
      regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 1 B und Anlage 3 Nr. 1 Abs. 5, j)'
    });
  }

  // Häkchen ↔ Text Abgleich (nur wenn Widerspruch besteht; undefined/null bei is_blanko ist kein Widerspruch)
  if (rezept.is_blanko === true && !hatText) {
    warnings.push({
      code: 'BLANKO_HAKEN_OHNE_TEXT',
      msg: ERGO_BLANKO_TEXTE.hakenOhneText,
      field: 'heilmittel_feld_text',
      regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 Nr. 1 Abs. 1b'
    });
  } else if (rezept.is_blanko === false && hatText) {
    warnings.push({
      code: 'BLANKO_TEXT_OHNE_HAKEN',
      msg: ERGO_BLANKO_TEXTE.textOhneHaken,
      field: 'is_blanko',
      regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 Nr. 1 Abs. 2'
    });
  }

  const ausstellung = parseIsoDatum(rezept.ausstellungsdatum);
  if (!ausstellung) {
    blockers.push({
      code: 'AUSSTELLUNGSDATUM_INVALID',
      msg: 'Ausstellungsdatum fehlt oder ist ungültig.',
      field: 'ausstellungsdatum'
    });
  }

  const gueltigBisIso = ausstellung ? blankoGueltigBis(ausstellung.toISOString().slice(0, 10)) : null;
  const fristPruefung = pruefeBehandlungsbeginn({
    ausstellungsdatum: ausstellung,
    behandlungsbeginn: rezept.behandlungsbeginn,
    isDringend: !!rezept.is_dringend,
    afterDeadlineCode: 'BLANKO_BEGIN_AFTER_28D',
    afterDeadlineBlocker: true,
    afterMessage: ({ beginIso, latestStartIso, tage }) =>
      `Bei Blankoverordnung muss die Behandlung innerhalb von ${tage} Tagen nach Ausstellung beginnen. Geplant: ${beginIso}, Frist: ${latestStartIso}. ${beginnAuswege(true)}`,
    afterExtra: { regulation: 'Vertrag § 125a SGB V Ergotherapie, BFAK Nr. 4' }
  });
  blockers.push(.../** @type {ValidatorBefund[]} */ (fristPruefung.blockers));
  warnings.push(.../** @type {ValidatorBefund[]} */ (fristPruefung.warnings));

  // Trotzdem eingetragene Werte werden mit Hinweis ignoriert, nicht gelöscht (Anlage 3 Nr. 1 Abs. 2, BFAK Nr. 3).
  if (dg && istErgoBlankoDg(dg) && blankoZusatzangabenVorhanden({
    heilmittel: rezept.heilmittel,
    heilmittel_feld_text: rezept.heilmittel_feld_text,
    heilmittel_position: rezept.heilmittel_position,
    heilmittel_items: rezept.heilmittel_items,
    ergaenzendes_heilmittel: rezept.ergaenzendes_heilmittel,
    ergaenzend_einheiten: rezept.ergaenzend_einheiten,
    anzahl: rezept.anzahl_einheiten,
    frequenz: rezept.frequenz,
  })) {
    hinweise.push({
      code: 'BLANKO_ZUSATZANGABEN_IGNORIERT',
      msg: ERGO_BLANKO_TEXTE.zusatzIgnoriert,
      field: 'heilmittel',
      nur_hinweis: true,
      regulation: 'Vertrag § 125a SGB V Ergotherapie, Anlage 3 Nr. 1 Abs. 2'
    });
  }

  return {
    ok: blockers.length === 0,
    warnings,
    blockers,
    hinweise,
    computed: {
      verordnung_typ: 'blanko_ergo',
      diagnosegruppe: dg || null,
      gueltig_bis: gueltigBisIso,
      gueltig_wochen: BLANKO_WOCHEN,
      behandlungsbeginn_spaetestens: fristPruefung.latestStartIso,
      latest_start_date: fristPruefung.latestStartIso,
      zuzahlung_required: true,
      zuzahlung_percent: 10,
      zuzahlung_eur_per_blatt: blattgebuehrFuer(rezept.behandlungsbeginn),
      regulation_source: '§§ 73 Abs. 11, 125a SGB V — Blankoverordnung Ergotherapie (seit 01.04.2024)'
    }
  };
}
