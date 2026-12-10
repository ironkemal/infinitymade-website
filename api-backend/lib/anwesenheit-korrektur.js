// Anwesenheit: Korrektur/Nachtrag durch die Praxisleitung und Weiterarbeiten nach einer Pause (10.12.2026).
//
// Warum: Ein vergessener Stempel (oder ein „Unvollständig“ aus dem 23:55-Abschluss) ließ sich
// nirgends richtigstellen, und wer mittags auscheckte, konnte am selben Tag nicht weiterarbeiten.
// Arbeitszeit = Ende − Beginn − Pause (ArbZG §4). Korrekturen bleiben nachvollziehbar: der alte
// Stand und der Grund stehen in `attendance.note` und im Zugriffsprotokoll (resource 'attendance').
// Geschrieben wird nur über den Server (service_role); Angestellte haben seit 0177 keine Schreib-Policy.

import { berlinHeute, berlinLocalToUTC, istStichtag } from './berlin-tag.js';
import { wartelisteZeitfensterGueltig } from '../booking/warteliste-zeitfenster.js';

/** Aufbewahrung der Arbeitszeitnachweise: zwei Jahre (§16 Abs. 2 ArbZG) — ältere Tage nicht mehr korrigieren. */
const MAX_TAGE_ZURUECK = 730;
const UHRZEIT = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

/** @param {string} hhmm */
const minutenVon = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * Prüft den Body einer Korrektur. Rein; `jetzt` für Tests.
 * @param {any} body { date, beginn 'HH:MM', ende 'HH:MM'|null, pause_minuten?, grund }
 * @param {Date} [jetzt]
 * @returns {{ ok: false, error: string } | { ok: true, date: string, check_in_at: string, check_out_at: string|null, pause_minuten: number, grund: string }}
 */
export function korrekturPruefen(body, jetzt = new Date()) {
  const { date, beginn, ende = null, pause_minuten = 0, grund } = body || {};
  const heute = berlinHeute(jetzt);
  if (!istStichtag(date)) return { ok: false, error: 'Bitte ein gültiges Datum angeben.' };
  if (date > heute) return { ok: false, error: 'Zukünftige Tage lassen sich nicht eintragen.' };
  const grenze = new Date(`${heute}T12:00:00Z`);
  grenze.setUTCDate(grenze.getUTCDate() - MAX_TAGE_ZURUECK);
  if (date < grenze.toISOString().slice(0, 10)) return { ok: false, error: 'Einträge älter als zwei Jahre lassen sich nicht mehr ändern.' };
  if (typeof beginn !== 'string' || !UHRZEIT.test(beginn)) return { ok: false, error: 'Bitte den Arbeitsbeginn als Uhrzeit angeben.' };
  const endeLeer = ende == null || ende === '';
  if (!endeLeer && (typeof ende !== 'string' || !UHRZEIT.test(ende))) return { ok: false, error: 'Bitte das Arbeitsende als Uhrzeit angeben.' };
  if (endeLeer && date !== heute) return { ok: false, error: 'Für einen vergangenen Tag bitte auch das Arbeitsende angeben.' };
  if (!endeLeer && !wartelisteZeitfensterGueltig(beginn, ende)) return { ok: false, error: 'Das Arbeitsende muss nach dem Beginn liegen.' };
  if (date === heute) {
    const jetztHhmm = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(jetzt);
    if (beginn > jetztHhmm || (!endeLeer && ende > jetztHhmm)) return { ok: false, error: 'Zeiten in der Zukunft lassen sich nicht eintragen.' };
  }
  const pause = Number(pause_minuten);
  const spanne = endeLeer ? 24 * 60 : minutenVon(/** @type {string} */ (ende)) - minutenVon(beginn);
  if (!Number.isInteger(pause) || pause < 0 || pause >= spanne) return { ok: false, error: 'Die Pause muss kürzer sein als die Zeit zwischen Beginn und Ende.' };
  const text = typeof grund === 'string' ? grund.trim() : '';
  if (text.length < 3) return { ok: false, error: 'Bitte einen Grund für die Änderung angeben.' };
  return {
    ok: true,
    date,
    check_in_at: berlinLocalToUTC(date, beginn).toISOString(),
    check_out_at: endeLeer ? null : berlinLocalToUTC(date, /** @type {string} */ (ende)).toISOString(),
    pause_minuten: pause,
    grund: text.slice(0, 200),
  };
}

/**
 * Minuten Pause, wenn jemand nach dem Auschecken am selben Tag weiterarbeitet.
 * @param {{ check_out_at?: string|null, pause_minuten?: number|null }} eintrag
 * @param {string} jetztIso
 */
export function pauseNachFortsetzen(eintrag, jetztIso) {
  const bisher = Number(eintrag?.pause_minuten) || 0;
  if (!eintrag?.check_out_at) return bisher;
  const dazu = Math.max(0, Math.floor((Date.parse(jetztIso) - Date.parse(eintrag.check_out_at)) / 60000));
  return Math.min(1440, bisher + dazu);
}

/** @param {string|null|undefined} iso */
const hhmm = (iso) => (iso ? new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso)) : 'offen');

/**
 * Notiz, die an `attendance.note` angehängt wird (max. 500 Zeichen gesamt, ältere Einträge werden vorne gekürzt).
 * @param {{ alteNotiz?: string|null, vorher?: { check_in_at?: string|null, check_out_at?: string|null, pause_minuten?: number|null } | null, grund: string, jetzt?: Date }} p
 */
export function korrekturNotiz({ alteNotiz, vorher, grund, jetzt = new Date() }) {
  const wann = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(jetzt);
  const alt = vorher
    ? `vorher ${hhmm(vorher.check_in_at)}–${hhmm(vorher.check_out_at)}${vorher.pause_minuten ? `, Pause ${vorher.pause_minuten} Min.` : ''}`
    : 'nachgetragen';
  const neu = `[Korrektur ${wann}: ${alt}; Grund: ${grund}]`;
  const gesamt = alteNotiz ? `${alteNotiz} ${neu}` : neu;
  return gesamt.length > 500 ? gesamt.slice(gesamt.length - 500) : gesamt;
}
