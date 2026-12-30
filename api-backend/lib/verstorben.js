// Verstorbene Patienten: welche Schreiben und Forderungen gestoppt werden (Konsey 3a, 28.12.2026).
// Nur Regeln, keine DB. Gestoppt wird, was die Praxis neu auslöst; bestehende Rechnungen, Zahlungen und
// die Dokumentation laufen weiter, es wird nichts gelöscht (§ 630f Abs. 3 BGB).
// Verwendung: billing/api/mahnwesen.routes.js, billing/api/ausfall.routes.js, billing/api/warteliste.routes.js,
// lib/sondertag-mitteilung.js (einteilen, damit auch die Terminerinnerung).

/** @typedef {{ verstorben?: boolean | null, verstorben_am?: string | null }} VerstorbenFelder */

/** @param {VerstorbenFelder | null | undefined} lead */
export const istVerstorben = (lead) => lead?.verstorben === true;

export const MAHNSPERRE_VERSTORBEN = 'Patient ist als verstorben eingetragen. Es wird keine Mahnung erstellt. Bitte die Forderung mit den Erben außerhalb von Praxura klären.';

/** @param {string} iso */
const berlinTag = (iso) => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

/**
 * Darf für diesen Termin eine Ausfallrechnung entstehen? Vor dem Sterbetag ja, ab dem Sterbetag nie.
 * Ohne Sterbetag ist die Reihenfolge unbekannt: dann erst das Datum eintragen. Nicht übersteuerbar.
 * @param {VerstorbenFelder | null | undefined} lead
 * @param {string} terminStart
 * @returns {string | null} Meldung oder null
 */
export function ausfallSperreVerstorben(lead, terminStart) {
  if (!istVerstorben(lead)) return null;
  const am = String(lead?.verstorben_am || '').slice(0, 10);
  if (!am) return 'Patient ist als verstorben eingetragen, der Sterbetag fehlt. Bitte zuerst den Sterbetag in der Patientenakte eintragen.';
  return berlinTag(terminStart) >= am ? 'Der Termin liegt am oder nach dem Sterbetag. Dafür gibt es keine Ausfallrechnung.' : null;
}
