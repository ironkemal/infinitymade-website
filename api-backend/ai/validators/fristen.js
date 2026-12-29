/**
 * Gemeinsame Fristen- und Datumshelfer für die Backend-Rezeptvalidierung
 * (`standardRules.js`, `lhbBvbRules.js`, `blankoRules.js`).
 *
 * Quelle: G-BA HeilM-RL § 15 Abs. 1 (und § 13a Abs. 2 für Blankoverordnung) —
 * 28 Kalendertage regulär, 14 Kalendertage bei dringlichem Behandlungsbedarf.
 */
import { beginnAuswege, folgeBeginnGilt } from '../../lib/ergo-gueltigkeit.js';
import { istErgoBg, bgBeginnFrist, bgGueltigBis, bgVerordnungHinweise } from '../../lib/ergo-bg.js';

/** @type {Readonly<{ normal: number, dringend: number }>} */
export const FRIST_TAGE = Object.freeze({ normal: 28, dringend: 14 });

const MS_PRO_TAG = 86400000;

/**
 * Parst ein ISO-Datum (`YYYY-MM-DD`) als UTC-Mitternacht, um Zeitzonen-Versatz zu vermeiden.
 * @param {string | null | undefined} s
 * @returns {Date | null}
 */
export function parseIsoDatum(s) {
  if (typeof s !== 'string') return null;
  const trimmed = s.trim();
  if (!trimmed) return null;
  const d = new Date(`${trimmed}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Addiert eine Tagesanzahl (in UTC-Millisekunden) auf ein Datum.
 * @param {Date} date
 * @param {number} days
 * @returns {Date}
 */
export function addDays(date, days) {
  return new Date(date.getTime() + days * MS_PRO_TAG);
}

/**
 * Berechnet die gerundete Tagesdifferenz `b - a`.
 * @param {Date} a
 * @param {Date} b
 * @returns {number}
 */
export function daysBetween(a, b) {
  return Math.round((b.getTime() - a.getTime()) / MS_PRO_TAG);
}

/**
 * Wandelt `Date` oder ISO-String sicher in ein `Date`-Objekt (UTC-Mitternacht) um.
 * @param {Date | string | null | undefined} wert
 * @returns {Date | null}
 */
function alsDatum(wert) {
  if (wert instanceof Date) {
    return Number.isNaN(wert.getTime()) ? null : wert;
  }
  return parseIsoDatum(wert);
}

/**
 * Berechnet das späteste erlaubte Datum für den Behandlungsbeginn:
 * 14 Kalendertage bei `isDringend`, sonst 28 Kalendertage ab Ausstellungsdatum.
 * @param {Date | string | null | undefined} ausstellungsdatum
 * @param {boolean} [isDringend=false]
 * @returns {Date | null}
 */
export function spaetesterBeginn(ausstellungsdatum, isDringend = false) {
  const ausstellung = alsDatum(ausstellungsdatum);
  if (!ausstellung) return null;
  const tage = isDringend ? FRIST_TAGE.dringend : FRIST_TAGE.normal;
  return addDays(ausstellung, tage);
}

/**
 * Prüft den Behandlungsbeginn gegen Ausstellungsdatum und Beginnfrist (§ 15 HeilM-RL).
 *
 * @param {object} [opts]
 * @param {Date | string | null | undefined} [opts.ausstellungsdatum]
 * @param {Date | string | null | undefined} [opts.behandlungsbeginn]
 * @param {boolean} [opts.isDringend=false]
 * @param {string} [opts.afterDeadlineCode='START_AFTER_DEADLINE']
 * @param {boolean} [opts.afterDeadlineBlocker=false]
 * @param {string} [opts.beforeMessage]
 * @param {string | ((ctx: { beginIso: string, latestStartIso: string, tage: number, isDringend: boolean }) => string)} [opts.afterMessage]
 * @param {Record<string, unknown>} [opts.afterExtra]
 * @returns {{ latestStart: Date | null, latestStartIso: string | null, blockers: Array<object>, warnings: Array<object> }}
 */
export function pruefeBehandlungsbeginn({
  ausstellungsdatum,
  behandlungsbeginn,
  isDringend = false,
  afterDeadlineCode = 'START_AFTER_DEADLINE',
  afterDeadlineBlocker = false,
  beforeMessage = 'Behandlungsbeginn liegt vor dem Ausstellungsdatum.',
  afterMessage,
  afterExtra
} = {}) {
  /** @type {Array<object>} */
  const blockers = [];
  /** @type {Array<object>} */
  const warnings = [];
  const ausstellung = alsDatum(ausstellungsdatum);
  const latestStart = spaetesterBeginn(ausstellung, isDringend);
  const latestStartIso = latestStart ? latestStart.toISOString().slice(0, 10) : null;

  const begin = alsDatum(behandlungsbeginn);
  if (!ausstellung || !begin || !latestStart || !latestStartIso) {
    return { latestStart, latestStartIso, blockers, warnings };
  }

  if (daysBetween(ausstellung, begin) < 0) {
    blockers.push({
      code: 'START_BEFORE_AUSSTELLUNG',
      msg: beforeMessage,
      field: 'behandlungsbeginn'
    });
    return { latestStart, latestStartIso, blockers, warnings };
  }

  if (begin > latestStart) {
    const beginIso = typeof behandlungsbeginn === 'string' && behandlungsbeginn.trim()
      ? behandlungsbeginn.trim()
      : begin.toISOString().slice(0, 10);
    const tage = isDringend ? FRIST_TAGE.dringend : FRIST_TAGE.normal;
    const msg = typeof afterMessage === 'function'
      ? afterMessage({ beginIso, latestStartIso, tage, isDringend: !!isDringend })
      : (afterMessage || (
        `Behandlungsbeginn (${beginIso}) liegt nach der regulären Verordnungsgültigkeit (${latestStartIso}). `
        + `${isDringend ? 'Bei "dringender Behandlungsbedarf" soll die Behandlung innerhalb von 14 Tagen beginnen.' : 'Verordnungen sind 28 Tage nach Ausstellung gültig.'} `
        + 'Bitte prüfen Sie mit dem verordnenden Arzt, ob eine erneute Ausstellung erforderlich ist.'
      ));

    const meldung = {
      code: afterDeadlineCode,
      msg,
      field: 'behandlungsbeginn',
      latest_allowed: latestStartIso,
      ...(afterDeadlineBlocker ? {} : { requires_confirmation: true }),
      ...(afterExtra || {})
    };
    if (afterDeadlineBlocker) {
      blockers.push(meldung);
    } else {
      warnings.push(meldung);
    }
  }

  return { latestStart, latestStartIso, blockers, warnings };
}

/**
 * Beginnfrist, die bei Ergo und Logopädie von der Regel abweicht; Physio und Podologie bleiben unberührt.
 * Entlassmanagement: sieben Kalendertage nach Entlassung statt 28/14 (HeilM-RL § 16a (3)).
 * Logopädie: eine versäumte Frist ist nicht abhakbar (RL § 15 (2)), der Text nennt die Auswege.
 *
 * @param {{ warnings: any[], computed?: Record<string, any> }} result  Ergebnis einer Engine; wird angepasst
 * Ergotherapie: Eine Folgeverordnung bleibt gültig, wenn sie binnen 28 Tagen nach dem letzten Termin der vorherigen beginnt
 * (Vertrag § 7 Abs. 5). `folge_letzter_termin` kommt aus lib/behandlungsbeginn.js. Sonst nennt die Meldung die Auswege; bei Blanko gibt es keine.
 * @param {{ diagnosegruppe?: unknown, therapie_bereich?: unknown, rezeptart?: unknown, ausstellungsdatum?: string | null, behandlungsbeginn?: string | null, is_dringend?: boolean | null, is_lhb_bvb?: boolean | null, rezept_typ?: string | null, hinweise?: string | null, bg_kostenzusage_datum?: string | null, entlassmanagement?: boolean | null, entlassungsdatum?: string | null, folge_letzter_termin?: string | null, is_blanko?: boolean | null }} rezept
 */
export function fristNachBereich(result, rezept) {
  if (istErgoBg(rezept)) {
    const frueherBg = result.warnings.findIndex(w => w.code === 'START_AFTER_DEADLINE');
    if (frueherBg >= 0) result.warnings.splice(frueherBg, 1);
    const frist = bgBeginnFrist(rezept);
    const gueltig = bgGueltigBis(rezept);
    if (result.computed) {
      result.computed.latest_start_date = frist?.frist ?? null;
      result.computed.bg_gueltig_bis = gueltig?.bis ?? null;
    }
    for (const h of bgVerordnungHinweise(rezept)) {
      if (h.code === 'BG_BEGINN_VERSAEUMT') {
        result.warnings.push({ code: 'BG_BEGINN_VERSAEUMT', msg: h.msg, field: 'behandlungsbeginn', ...(frist ? { latest_allowed: frist.frist } : {}) });
      } else if (h.code === 'BG_GUELTIGKEIT_ABGELAUFEN') {
        result.warnings.push({ code: 'BG_GUELTIGKEIT_ABGELAUFEN', msg: h.msg, field: 'ausstellungsdatum' });
      } else if (h.code === 'BG_LANGZEIT_KOSTENZUSAGE') {
        result.warnings.push({ code: 'BG_LANGZEIT_KOSTENZUSAGE', msg: h.msg, field: 'ausstellungsdatum' });
      } else if (h.code === 'BG_LANGZEIT_PAUSE') {
        result.warnings.push({ code: 'BG_LANGZEIT_PAUSE', msg: h.msg, field: 'ausstellungsdatum' });
      } else if (h.code === 'BG_PAUSE') {
        result.warnings.push({ code: 'BG_PAUSE', msg: h.msg, field: 'ausstellungsdatum' });
      }
    }
    return;
  }
  const dg = String(rezept.diagnosegruppe || '').trim().toUpperCase();
  const logo = /^(?:ST\d|SP\d|SPZ|RE\d|SF|SC|SCZ|OFZ)/.test(dg);
  if (!logo && !/^(?:SB\d|EN\d|PS\d)/.test(dg)) return;
  const entlassen = rezept.entlassmanagement === true ? parseIsoDatum(rezept.entlassungsdatum) : null;
  const frueher = result.warnings.findIndex(w => w.code === 'START_AFTER_DEADLINE');
  if (entlassen) {
    const spaetestens = addDays(entlassen, 7).toISOString().slice(0, 10);
    if (frueher >= 0) result.warnings.splice(frueher, 1);
    if (result.computed) result.computed.latest_start_date = spaetestens;
    const beginn = parseIsoDatum(rezept.behandlungsbeginn);
    if (!beginn || beginn <= addDays(entlassen, 7)) return;
    result.warnings.push({
      code: 'START_AFTER_DEADLINE',
      msg: `Behandlungsbeginn (${rezept.behandlungsbeginn}) liegt nach der Frist im Entlassmanagement (${spaetestens}, sieben Kalendertage nach Entlassung). Falsches Datum oder falsche Angabe zur Entlassung berichtigen, sonst braucht es eine neue Verordnung.`,
      field: 'behandlungsbeginn',
      latest_allowed: spaetestens
    });
  } else if (!logo && frueher >= 0) {
    if (rezept.is_blanko !== true && folgeBeginnGilt(rezept.behandlungsbeginn, rezept.folge_letzter_termin)) result.warnings.splice(frueher, 1);
    else result.warnings[frueher] = { ...result.warnings[frueher],
      msg: `Behandlungsbeginn (${rezept.behandlungsbeginn}) liegt nach der Frist (${result.warnings[frueher].latest_allowed}). ${beginnAuswege(rezept.is_blanko === true)}` };
  } else if (logo && frueher >= 0) {
    const { requires_confirmation: _abhaken, ...warnung } = result.warnings[frueher];
    result.warnings[frueher] = {
      ...warnung,
      msg: `Behandlungsbeginn (${rezept.behandlungsbeginn}) liegt nach der Frist (${warnung.latest_allowed}). Falsches Datum oder falsches „dringlich“ berichtigen, sonst braucht es eine neue Verordnung.`
    };
  }
}
