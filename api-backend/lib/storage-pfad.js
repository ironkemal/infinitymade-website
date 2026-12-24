// storage-pfad.js — zweite Sicherung für Dateipfade im Backend (24.12.2026).
//
// Pfade in unseren Tabellen schreibt teils der Browser. Migration 0192 lässt dort nur noch den Ordner der
// eigenen Praxis zu (CHECK, NOT VALID: Altzeilen einer Box bleiben ungeprüft). service_role umgeht die
// Storage-Policies, deshalb prüft das Backend vor jedem Aufruf mit einem gespeicherten Pfad selbst.
// Gleiche Regel wie der CHECK, dazu: kein Leerzeichen am Rand eines Segments, kein leerer Dateiname, keine
// halben Unicode-Zeichen (Postgres lehnte sie erst beim Schreiben ab).

const VERBOTEN = /[%\\?#\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u;

/**
 * Liegt der Pfad im Ordner dieser Praxis (und ggf. im genannten Unterordner) und ist er eindeutig?
 * @param {unknown} pfad
 * @param {unknown} ownerId Inhaber-ID aus der Sitzung bzw. der geprüften Zeile, nie aus dem Pfad
 * @param {string} [unterordner] z. B. 'formulare'
 * @returns {pfad is string}
 */
export function istPraxisPfad(pfad, ownerId, unterordner) {
  if (typeof pfad !== 'string' || typeof ownerId !== 'string' || !/^[\w-]+$/.test(ownerId)) return false;
  const praefix = unterordner ? `${ownerId}/${unterordner}/` : `${ownerId}/`;
  if (!pfad.startsWith(praefix) || VERBOTEN.test(pfad)) return false;
  return pfad.split('/').every((s) => s !== '' && s !== '.' && s !== '..' && s === s.trim());
}
