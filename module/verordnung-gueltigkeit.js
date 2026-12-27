/**
 * Fristen einer gespeicherten Verordnung, je Fachbereich: bis wann muss die Behandlung beginnen, und wie lange gilt
 * die Verordnung danach?
 *
 * Warum ein eigenes Modul: Akte, Überblick, Startseite, Verordnungsliste und Prüfung rechneten jede für sich ab dem
 * Ausstellungsdatum. In der Logopädie zählt bei einer Entlassverordnung aber der Entlasstag (7 Tage), und statt der
 * 90-Tage-Warnung gelten 7 oder 9 Monate ab Ausstellung (Vertrag nach § 125 Logopädie, § 7 (3) und (5)). Welcher Bereich
 * abweicht, steht allein in `bereichsRegeln()`; die übrigen Bereiche rechnen wie bisher.
 */
import { behandlungsbeginnFrist, BEHANDLUNGSBEGINN_TAGE } from './heilmittel-fristen.js?v=20261121f01';
import { bereichsRegeln, letzterGueltigerTag, lhbEintrag, zulaessigeMenge } from './katalog-regeln.js?v=20261225s46';
import { BEREICHE, bereichSchluessel } from './verordnung-regeln.js?v=20261225s46';
import { icdFuerListe } from './logo-zeilen-regeln.js?v=20261227s7';
import { datumDe } from './datum.js?v=20261001a';

const DAY = 86400000;
/** Gleicher Wortlaut wie der Preflight vor der Kassendatei (api-backend/billing/dta/preflight.js, S:01010 Logopädie). */
export const PAUSE_GRUND_TEXT = 'Bitte den Grund (Ferien, Krankheit oder Therapie) in der Akte festhalten. '
  + 'Gab es keinen Grund, ist die Verordnung ungültig und es braucht eine neue.';
/** Entlassmanagement: Beginn bis 7, letzte Behandlung bis 12 Kalendertage nach Entlassung, der Entlasstag zählt nicht. */
const ENTLASS_TAGE = { beginn: 7, ende: 12 };

const plusTage = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * Regeln des Fachbereichs einer Verordnung. Zuerst benutzt: ueberblick-listen.js (Pause nur als Warnung).
 * @param {Record<string, any> | null | undefined} rx
 */
export const regelnDerVerordnung = (rx) => bereichsRegeln(bereichSchluessel(rx?.therapie_bereich));

/** @param {Record<string, any>} rx @returns {string | null} Entlasstag, wenn er die Fristen dieser Verordnung bestimmt */
function entlasstag(rx) {
  const tag = String(rx.entlassungsdatum || '').slice(0, 10);
  return rx.entlassmanagement === true && regelnDerVerordnung(rx).gueltigkeitAbAusstellung && !Number.isNaN(Date.parse(`${tag}T00:00:00Z`)) ? tag : null;
}

/**
 * Letzter Tag für den Behandlungsbeginn und die Länge der Frist.
 * Zuerst benutzt: ueberblick-listen.js `fristenAuswerten()`.
 * @param {Record<string, any>} rx  ausstellungsdatum, is_dringend, therapie_bereich, entlassmanagement, entlassungsdatum
 * @returns {{ frist: string | null, tage: number, nachEntlassung: boolean }}
 */
export function beginnFrist(rx) {
  const entlassen = entlasstag(rx);
  if (entlassen) return { frist: plusTage(entlassen, ENTLASS_TAGE.beginn), tage: ENTLASS_TAGE.beginn, nachEntlassung: true };
  const dringend = !!rx.is_dringend;
  return {
    frist: behandlungsbeginnFrist(rx.ausstellungsdatum, dringend),
    tage: dringend ? BEHANDLUNGSBEGINN_TAGE.dringend : BEHANDLUNGSBEGINN_TAGE.normal,
    nachEntlassung: false,
  };
}

/**
 * Letzter Tag, dessen Behandlung noch mit der Kasse abrechenbar ist. Gleiche Rechnung wie der Server
 * (api-backend/lib/mengendeckel.js). Zuerst benutzt: `fristHinweise()`.
 * @param {Record<string, any>} rx
 * @returns {string | null} null: der Bereich kennt keine Gültigkeit ab Ausstellung
 */
export function gueltigBis(rx) {
  const regeln = regelnDerVerordnung(rx);
  if (!regeln.gueltigkeitAbAusstellung) return null;
  const entlassen = entlasstag(rx);
  if (entlassen) return plusTage(entlassen, ENTLASS_TAGE.ende);
  const profil = /** @type {any} */ (BEREICHE)[bereichSchluessel(rx.therapie_bereich)];
  const gruppe = profil?.katalog?.[String(rx.diagnosegruppe || '').trim().toUpperCase()];
  const angaben = { ...rx, patient_geburtsdatum: rx.leads?.geburtsdatum ?? null };
  return letzterGueltigerTag(rx, zulaessigeMenge(angaben, gruppe, lhbEintrag(profil?.lhb, icdFuerListe(rx.icd10, rx.diagnosegruppe), rx.ausstellungsdatum)).lhb);
}

/**
 * Fristhinweise einer Verordnung in der Akte. Bis 25.12.2026 `computeRxDeadlineAlerts()` in dashboard.js; für
 * Physiotherapie, Ergotherapie und Podologie unverändert. Zuerst benutzt: dashboard.js `loadPatientDetailRezepte()`.
 * @param {Record<string, any>} rx
 * @param {Date} [jetzt]
 * @returns {{ level: 'danger' | 'warning', icon: string, msg: string }[]}
 */
export function fristHinweise(rx, jetzt = new Date()) {
  /** @type {{ level: 'danger' | 'warning', icon: string, msg: string }[]} */
  const alerts = [];
  const now = new Date(jetzt);
  now.setHours(0, 0, 0, 0);
  const heute = now.getTime();
  if (!rx.ausstellungsdatum) return alerts;
  // Abgeschlossen oder abgerechnet: keine Frist mehr offen.
  if (['completed', 'billed', 'cancelled'].includes(rx.status) || rx.extern_abgerechnet_am) return alerts;

  const kasse = !['privat', 'selbstzahler'].includes(rx.rezeptart);
  const ersterDone = (rx.prescription_sessions || []).find((/** @type {any} */ s) => s && (s.status === 'done' || s.status === 'completed'));
  const started = rx.behandlungsbeginn ? new Date(rx.behandlungsbeginn)
    : (ersterDone ? new Date(ersterDone.done_at || ersterDone.created_at || rx.ausstellungsdatum) : null);

  if (!started) {
    const { frist, nachEntlassung } = kasse ? beginnFrist(rx) : { frist: null, nachEntlassung: false };
    const daysLeft = frist ? Math.round((new Date(frist).getTime() - heute) / DAY) : null;
    if (daysLeft !== null && daysLeft < 0) {
      alerts.push({ level: 'danger', icon: '🔴', msg: `Behandlungsbeginn-Frist abgelaufen (seit ${Math.abs(daysLeft)} Tagen)` });
    } else if (daysLeft !== null && daysLeft <= 14) {
      alerts.push({ level: 'warning', icon: '🟡', msg: `Behandlungsbeginn-Frist: noch ${daysLeft} Tag${daysLeft !== 1 ? 'e' : ''}${nachEntlassung ? ' (7 Tage nach Entlassung)' : ''}` });
    }
    return alerts;
  }

  if (regelnDerVerordnung(rx).gueltigkeitAbAusstellung) {
    const bis = kasse ? gueltigBis(rx) : null;
    if (!bis) return alerts;
    const daysLeft = Math.round((new Date(bis).getTime() - heute) / DAY);
    if (daysLeft < 0) {
      alerts.push({ level: 'warning', icon: '🟡', msg: `Gültig bis ${datumDe(bis)}. Spätere Behandlungen sind nicht mit der Kasse abrechenbar, frühere schon.` });
    } else if (daysLeft <= 60) {
      alerts.push({ level: 'warning', icon: '🟡', msg: `Nur noch bis ${datumDe(bis)} gültig. Behandlungen danach sind nicht mit der Kasse abrechenbar.` });
    }
    return alerts;
  }

  // 3 Monate ab Beginn (6 Monate bei LHB/BVB: hier vereinfacht 3).
  const rest3m = Math.round((started.getTime() + 90 * DAY - heute) / DAY);
  if (rest3m < 0) alerts.push({ level: 'warning', icon: '🟡', msg: `Therapie-Frist abgelaufen (um ${Math.abs(rest3m)} ${rest3m === -1 ? 'Tag' : 'Tage'} überschritten)` });

  // 9 Monate Abrechnungsfrist
  const deadline9m = new Date(started.getTime() + 274 * DAY);
  const daysLeft9m = Math.round((deadline9m.getTime() - heute) / DAY);
  if (daysLeft9m < 0) {
    alerts.push({ level: 'danger', icon: '🔴', msg: `Abrechnungsfrist abgelaufen (um ${Math.abs(daysLeft9m)} ${daysLeft9m === -1 ? 'Tag' : 'Tage'} überschritten)` });
  } else if (daysLeft9m <= 60) {
    alerts.push({ level: 'warning', icon: '🟡', msg: `Abrechnungsfrist in ${daysLeft9m} Tagen (bis ${deadline9m.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })})` });
  }
  return alerts;
}
