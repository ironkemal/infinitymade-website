// Paketauswahl fuer Kundenvertraege im Ops-Dashboard (Quelle der Standardpakete: api-backend/lib/pakete.js,
// Gleichlauf per tools/ops-pakete.test.js). 'pilot' und 'individuell' sind Vertragsarten, keine Box-Lizenzpakete.
export const OPS_PAKETE = Object.freeze([
  { id: 'pilot', label: 'Pilot (ohne Lizenzpaket)' },
  { id: 'solo', label: 'Solo (1 Behandler:in)' },
  { id: 'praxis', label: 'Praxis (2–5 Behandler:innen)' },
  { id: 'team', label: 'Team (6–10 Behandler:innen)' },
  { id: 'individuell', label: 'Individuell (ab 11 oder mehrere Standorte)' },
]);

const kurz = (/** @type {string} */ id) => id.charAt(0).toUpperCase() + id.slice(1);

/** @param {unknown} id @returns {string | null} Kurzname fuer Listen; unbekannt/leer -> null */
export function paketKurzname(id) {
  return typeof id === 'string' && OPS_PAKETE.some((p) => p.id === id) ? kurz(id) : null;
}

/**
 * <option>-Liste. Unbekannte Altwerte werden NICHT stillschweigend ueberschrieben: leere Auswahl bleibt leer.
 * @param {string | null | undefined} aktuell
 * @param {(s: string) => string} esc
 */
export function paketOptionen(aktuell, esc) {
  const leer = `<option value="" ${aktuell ? '' : 'selected'}>—</option>`;
  return leer + OPS_PAKETE.map((p) => `<option value="${esc(p.id)}" ${p.id === aktuell ? 'selected' : ''}>${esc(p.label)}</option>`).join('');
}

/**
 * Nur gesetzte Auswahl wird mitgeschrieben. So bleibt Speichern auch dann moeglich, wenn die Spalte
 * (ops/schema-pakete.sql) noch nicht angelegt ist, solange niemand ein Paket waehlt.
 * @param {string | null | undefined} wert
 * @returns {{ paket?: string }}
 */
export function paketFeld(wert) {
  return wert && OPS_PAKETE.some((p) => p.id === wert) ? { paket: wert } : {};
}
