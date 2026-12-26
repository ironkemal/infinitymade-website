/**
 * Logopädie vor der Abrechnung: Angaben, die nach der Einreichung nicht mehr zu heilen sind (Vertrag nach § 125,
 * Anlage 3a Ziffer 4), und der Behandlungsbeginn. Je Angabe steht der Weg dabei, den es dafür gibt.
 *
 * Was hier fehlt, prüft ein anderer Ort: Versichertennummer, Name und Therapiebericht `preflight.js`,
 * Entlassmanagement `entlass-pruefung.js`, Menge und Ablauf nach 7 oder 9 Monaten `lib/mengendeckel.js` (kürzt,
 * hält nicht an). Heilbare Angaben (Frequenz, Leitsymptomatik, Heilmittel) stehen nicht hier.
 */
import { sektorDerGruppe } from '../../ai/validators/catalog.js';
import { berlinHeute } from '../../lib/berlin-tag.js';

const DAY = 86400000;
const tagMonatJahr = (/** @type {string} */ iso) => iso.split('-').reverse().join('.');

/**
 * Letzter Tag für den Beginn: 28 Kalendertage, dringlich 14 (HeilM-RL § 15). Im Entlassmanagement gilt eine eigene
 * Frist, dann null.
 * @param {Record<string, any>} rx
 */
function spaetesterBeginn(rx) {
  if (rx.entlassmanagement === true || !rx.ausstellungsdatum) return null;
  return new Date(Date.parse(`${String(rx.ausstellungsdatum).slice(0, 10)}T00:00:00Z`) + (rx.is_dringend ? 14 : 28) * DAY).toISOString().slice(0, 10);
}

/**
 * Zuerst benutzt: mapPrescriptionToDtaShape() in api/abrechnung.routes.js, also vor jeder Kassendatei.
 * @param {{ rx: Record<string, any>, lead?: { geburtsdatum?: string | null } | null, tage: (string | null | undefined)[] }} angaben
 *   tage: Zeitstempel der erbrachten Leistungen
 */
export function haltBeiLogo({ rx, lead, tage }) {
  /** @type {{ code: string, field: string, message: string }[]} */
  const errors = [];
  const melde = (/** @type {string} */ code, /** @type {string} */ field, /** @type {string} */ message) => errors.push({ code, field, message });
  const nachEinreichung = 'Nach der Einreichung geht das nicht mehr.';

  if (!lead?.geburtsdatum) {
    melde('LOGO_GEBURTSDATUM_FEHLT', 'patient_geburtsdatum', 'Geburtsdatum fehlt in der Patientenakte. Bitte von der Versichertenkarte übernehmen. '
      + 'Ist es auf der Verordnung falsch: Auf dem Vordruck berichtigt es die Arztpraxis mit Unterschrift und Datum, ein Ausdruck aus der Arztsoftware braucht eine neue Verordnung. ' + nachEinreichung);
  }
  const dg = String(rx.diagnosegruppe || '').trim().toUpperCase();
  // Zahnärztliche Gruppen (SPZ, SCZ, OFZ) stehen nicht im Katalog der HeilM-RL, gehören aber zur Logopädie.
  if (!dg || (sektorDerGruppe(dg) !== 'logopaedie' && !['SPZ', 'SCZ', 'OFZ'].includes(dg))) {
    melde('LOGO_DIAGNOSEGRUPPE', 'diagnosegruppe', `${dg ? `Die Diagnosegruppe ${dg} gibt es in der Logopädie nicht.` : 'Die Diagnosegruppe fehlt.'} `
      + `Falsch übernommen: in der Verordnung berichtigen. Steht es so auf der Verordnung: von der Arztpraxis mit Unterschrift und Datum ändern lassen. ${nachEinreichung}`);
  }
  // Nicht geladen (undefined) heißt nicht „fehlt“: dann entscheidet V:01015 im Preflight.
  if (rx.diagnose_freitext !== undefined && ![rx.icd10, rx.icd10_2, rx.diagnose_freitext].some((w) => String(w || '').trim())) {
    melde('LOGO_DIAGNOSE_FEHLT', 'icd10', `Diagnose fehlt, weder ICD-10-Code noch Text. Bitte von der Arztpraxis mit Unterschrift und Datum ergänzen lassen. ${nachEinreichung}`);
  }
  if (rx.unterschrift_vorhanden === false) {
    melde('LOGO_ARZTUNTERSCHRIFT_FEHLT', 'unterschrift_vorhanden', `Stempel oder Unterschrift der Arztpraxis fehlt. Bitte dort nachholen lassen. ${nachEinreichung}`);
  }
  const erster = tage.filter((t) => !!t && !Number.isNaN(Date.parse(t))).map((t) => berlinHeute(new Date(String(t)))).sort()[0];
  const frist = spaetesterBeginn(rx);
  if (erster && frist && erster > frist) {
    melde('LOGO_BEGINN_FRIST', 'behandlungsbeginn', `Die erste Behandlung (${tagMonatJahr(erster)}) liegt nach der Frist (${tagMonatJahr(frist)}). `
      + 'Falsches Datum oder falsches „dringlich“ berichtigen, sonst braucht es eine neue Verordnung.');
  }
  if (!errors.length) return;
  throw Object.assign(new Error(errors.map((e) => e.message).join(' ')), {
    status: 422, code: errors[0].code, validation: { ok: false, errors, warnings: [] },
  });
}
