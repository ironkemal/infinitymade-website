/**
 * Interne Kalendereinträge (Teamsitzung, Fahrtzeit, Verwaltung): Termine ohne Patient.
 * Gegenstück zu `module/kalender-blocker-regel.js`; ein Test hält beide Codelisten gleich.
 * Nicht `is_internal` prüfen: das tragen auch BLANKO_PD/BLANKO_MA, und die werden abgerechnet.
 */
export const BLOCKER_CODES = Object.freeze(['INTERN_MEETING', 'INTERN_FAHRT', 'INTERN_VERWALTUNG']);

/** @param {any} termin  Zeile aus `bookings` mit `lead_id` und `services(code)` */
export function istInternerBlocker(termin) {
  return BLOCKER_CODES.includes(termin?.services?.code) && !termin.lead_id;
}
