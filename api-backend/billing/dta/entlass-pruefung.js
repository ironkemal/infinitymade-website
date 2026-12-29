// Entlassmanagement vor der Abrechnung, für alle Bereiche außer Podologie (eigener Weg).
// HeilM-RL § 16a, HV Ergo § 6 (5) / § 7 (4), HV Logo § 6 (3), § 7 (3): Beginn bis 7, Ende bis
// 12 Kalendertage nach Entlassung; der Entlasstag zählt nicht mit.
import { istStichtag, berlinHeute } from '../../lib/berlin-tag.js';

const DAY = 86400000;
/**
 * @param {string} day
 * @param {number} count
 */
const plusDays = (day, count) => new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY).toISOString().slice(0, 10);

/** @typedef {(code: string, field: string, message: string) => void} Melden */

/**
 * @param {unknown} entlassmanagement
 * @param {Melden} error
 * @param {string} praefix  Bereichskürzel der Fehlercodes
 */
export function pruefeEntlassMerkmal(entlassmanagement, error, praefix) {
  if (typeof entlassmanagement !== 'boolean') error(`${praefix}_ENTLASSMERKMAL_UNGEKLAERT`, 'entlassmanagement', 'Entlassmanagement muss vor Abrechnung ausdrücklich anhand der Verordnung bestätigt oder ausgeschlossen sein.');
}

/**
 * Nur aufrufen, wenn das Merkmal bejaht ist.
 * @param {{ blanko: boolean, entlassdatum: unknown, first?: string, last?: string }} angaben
 * @param {Melden} error
 * @param {string} praefix
 */
export function pruefeEntlassFristen({ blanko, entlassdatum, first, last }, error, praefix) {
  if (blanko) error(`${praefix}_BLANKO_ENTLASS_UNZULAESSIG`, 'rezept_typ', 'Blankoverordnung und Entlassmanagement dürfen nicht kombiniert werden.');
  if (typeof entlassdatum !== 'string' || !istStichtag(entlassdatum)) error(`${praefix}_ENTLASSDATUM_FEHLT`, 'entlassdatum', 'Für Entlassmanagement ist das tatsächliche Entlassdatum erforderlich.');
  else if (first && last) {
    if (first < entlassdatum) error(`${praefix}_BEGINN_VOR_ENTLASSUNG`, 'sessions', 'Eine Leistung liegt vor der Entlassung.');
    if (first > plusDays(entlassdatum, 7)) error(`${praefix}_ENTLASS_BEGINN_FRIST`, 'sessions', 'Behandlungsbeginn später als sieben Kalendertage nach Entlassung.');
    if (last > plusDays(entlassdatum, 12)) error(`${praefix}_ENTLASS_ENDE_FRIST`, 'sessions', 'Leistung später als zwölf Kalendertage nach Entlassung.');
  }
}

/** Zahnärztliche Diagnosegruppen der Logopädie (HeilM-RL ZÄ). */
const ZAHNARZT_LOGO = new Set(['SPZ', 'SCZ', 'OFZ']);

/**
 * Entlass-Prüfung für Ergo und Logopädie; wirft mit 422 wie die Physio-Prüfung.
 * @param {{ rx: Record<string, any>, bereich: 'ergo' | 'logo', tage: (string | null | undefined)[] }} angaben
 *   tage: Zeitstempel der erbrachten Leistungen
 */
export function haltBeiEntlass({ rx, bereich, tage }) {
  /** @type {{ code: string, field: string, message: string }[]} */
  const errors = [];
  /** @type {Melden} */
  const error = (code, field, message) => errors.push({ code, field, message });
  const praefix = bereich.toUpperCase();
  pruefeEntlassMerkmal(rx.entlassmanagement, error, praefix);
  if (rx.entlassmanagement === true) {
    const dates = tage.filter(t => !!t && !Number.isNaN(Date.parse(t))).map(t => berlinHeute(new Date(String(t)))).sort();
    // Ergotherapie: Termine nach dem 12. Tag kommen nicht in die Datei (lib/ergo-sperre.js), die davor bleiben abrechenbar (§ 7 Abs. 4).
    const ende = istStichtag(rx.entlassungsdatum) ? plusDays(rx.entlassungsdatum, 12) : null;
    const last = bereich === 'ergo' && ende ? dates.filter(d => d <= ende).at(-1) ?? dates[0] : dates.at(-1);
    pruefeEntlassFristen({ blanko: rx.is_blanko === true || rx.rezept_typ === 'blanko', entlassdatum: rx.entlassungsdatum ?? null, first: dates[0], last }, error, praefix);
    // Das Dateifeld hat eine Stelle: Zahnarzt (1) oder Entlassung (4). Der Vorrang steht nirgends.
    if (ZAHNARZT_LOGO.has(String(rx.diagnosegruppe || '').trim().toUpperCase())) error('ENTLASS_ZAHNARZT_KENNZEICHEN_OFFEN', 'diagnosegruppe',
      'Zahnärztliche Verordnung im Entlassmanagement: Das Kennzeichen für die Datei ist nicht geklärt. Bitte vor der Abrechnung bei der Krankenkasse erfragen und nicht abrechnen.');
  }
  if (!errors.length) return;
  throw Object.assign(new Error(errors.map(e => e.message).join(' ')), {
    status: 422, code: errors[0].code, validation: { ok: false, errors, warnings: [] },
  });
}
