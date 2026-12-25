/**
 * fehler-klartext.js — technische Fehlermeldungen in einen Satz übersetzen, den das Praxisteam versteht (PR-11).
 *
 * An rund sechzig Stellen stand `showToast('Fehler: ' + error.message)`. Bei einem Verbindungsabbruch las die
 * Empfangskraft dann „Fehler: Failed to fetch“, bei einer Datenbankregel „violates check constraint …“.
 * Übersetzt wird an EINER Stelle (showToast), der Originaltext geht in die Konsole.
 */

'use strict';

/** @type {[RegExp, string][]} Reihenfolge zählt: das Genauere zuerst. */
const MUSTER = [
  [/failed to fetch|networkerror|load failed|fetch failed|network request failed|err_internet/i, 'Keine Verbindung zum Server. Bitte die Internetverbindung prüfen und noch einmal versuchen.'],
  [/statement timeout|canceling statement|gateway time-?out|timed? ?out/i, 'Der Server hat zu lange gebraucht. Bitte noch einmal versuchen.'],
  [/no_overlapping_bookings|exclusion constraint/i, 'Zu dieser Zeit gibt es schon einen Termin.'],
  [/duplicate key|unique constraint/i, 'Diesen Eintrag gibt es schon.'],
  [/row-level security|permission denied|insufficient[_ ]privilege/i, 'Dafür fehlt die Berechtigung.'],
  [/\bjwt\b|invalid refresh token|auth session missing/i, 'Die Anmeldung ist abgelaufen. Bitte neu anmelden.'],
  [/foreign key constraint/i, 'Der Eintrag wird noch an anderer Stelle verwendet.'],
  [/violates|invalid input syntax|null value in column|value too long|out of range|schema cache|does not exist|unexpected token|json object requested|cannot read propert|is not a function|is not defined/i, 'Das hat nicht geklappt. Bitte die Angaben prüfen und noch einmal versuchen.'],
];

/**
 * „Termin nicht gespeichert: Failed to fetch“ → „Termin nicht gespeichert. Keine Verbindung zum Server. …“
 * Verständliche Texte bleiben Zeichen für Zeichen, wie sie sind.
 *
 * @param {unknown} meldung
 * @returns {string}
 */
export function klartext(meldung) {
  const text = String(meldung ?? '');
  const treffer = MUSTER.find(([re]) => re.test(text));
  if (!treffer) return text;
  const vorn = text.match(/^([^:]{3,80}):\s/)?.[1]?.trim() || '';
  const eigenerSatz = vorn && !/^fehler$/i.test(vorn) && !/error$/i.test(vorn) && !MUSTER.some(([re]) => re.test(vorn));
  return eigenerSatz ? `${vorn.replace(/[.!]$/, '')}. ${treffer[1]}` : treffer[1];
}
