// @ts-check
/**
 * kalender-blocker-regel.js — woran man einen Kalendereintrag ohne Patient erkennt (Phase 2.2).
 *
 * Eigene Datei ohne Importe: Raster, Kontextmenü, Zähler und Anruflisten brauchen nur diese Regel, nicht die
 * Maske aus kalender-blocker.js (sonst entstünden Importkreise über raum-auswahl.js).
 * Serverseitiges Gegenstück: api-backend/lib/kalender-blocker.js.
 */

/** @typedef {'INTERN_MEETING' | 'INTERN_FAHRT' | 'INTERN_VERWALTUNG'} BlockerCode */

/** @type {ReadonlyArray<{ code: BlockerCode, kurz: string, leistung: string, titel: string, dauer: number, raum: boolean, farbe: string }>} */
export const BLOCKER_TYPEN = Object.freeze([
  { code: 'INTERN_MEETING', kurz: 'Meeting', leistung: 'Teamsitzung / Meeting', titel: 'Teamsitzung', dauer: 60, raum: true, farbe: '#64748b' },
  { code: 'INTERN_FAHRT', kurz: 'Fahrtzeit', leistung: 'Fahrtzeit', titel: 'Fahrtzeit', dauer: 30, raum: false, farbe: '#64748b' },
  { code: 'INTERN_VERWALTUNG', kurz: 'Verwaltung', leistung: 'Verwaltung / Büro', titel: 'Verwaltung', dauer: 60, raum: false, farbe: '#64748b' },
]);

/** @param {unknown} code */
export const blockerTyp = (code) => BLOCKER_TYPEN.find((t) => t.code === code) || null;

/**
 * Ist das ein interner Kalendereintrag? Ein Termin mit Patient oder Verordnung ist nie einer, egal welche Leistung.
 * @param {any} b Zeile aus `bookings` mit `services(code)`
 */
export function istInternerBlocker(b) {
  return !!blockerTyp(b?.services?.code) && !b.lead_id && !b.verordnung_id;
}

/** Überschrift eines Blockers im Kalender. @param {any} b */
export function blockerTitel(b) {
  return String(b?.customer_name || '').trim() || blockerTyp(b?.services?.code)?.titel || 'Intern';
}

/** CSS-Zusatz für den Kalenderblock, leer bei Patiententerminen. @param {any} b */
export const blockerKlasse = (b) => (istInternerBlocker(b) ? ' kal-intern' : '');
