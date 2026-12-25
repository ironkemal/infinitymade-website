/**
 * person-bloecke.js — benannter Block mit Linien-Symbol, für alles, was zu einer Person gehört.
 *
 * Warum (25.12.2026): Akte und Patientenliste zeigten dieselbe Person in zwei Sprachen, einmal als Blöcke, einmal als
 * grauer Kasten. Beide nutzen jetzt diese Bausteine; Aussehen in design/seiten.css (`pk-*`), nur neues Design.
 * Erste Verwendung: patientenkarte.js (Kopf der Akte), patientenliste.js (gewählte Person).
 */

/** 24er-Raster wie in module/geteilte-ansicht.js. */
const SYMBOL = {
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20c.8-4 3.7-6 7.5-6s6.7 2 7.5 6"/>',
  versicherung: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="M3 10h18M7 14.5h4"/>',
  kontakt: '<path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z"/>',
  termin: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  verordnung: '<rect x="5" y="4.5" width="14" height="16.5" rx="2.5"/><path d="M9 3h6v3H9zM8.5 11h7M8.5 15h4.5"/>',
  betrag: '<circle cx="12" cy="12" r="8.5"/><path d="M15 8.8A4 4 0 1 0 15 15.2M7.5 11h5M7.5 13.3h5"/>',
  notiz: '<path d="M12 20h8.5M16.5 4a2.1 2.1 0 0 1 3 3L8 18.5 4 19.5l1-4Z"/>',
};

/** @typedef {keyof typeof SYMBOL} BlockArt */

/** Kopf eines Blocks. @param {BlockArt} art @param {string} titel  Text aus dem Programm, nie eine Eingabe */
const kopf = (art, titel) => `<svg viewBox="0 0 24 24" aria-hidden="true">${SYMBOL[art]}</svg>${titel}`;

/**
 * Block mit mehreren beschrifteten Zeilen. Leere Werte zeigen „—“: Die Lücke soll auffallen.
 * @param {BlockArt} art
 * @param {string} titel
 * @param {Array<[string, string]>} zeilen  [Beschriftung, fertiges HTML]
 */
export function zeilenBlock(art, titel, zeilen) {
  return `<section class="pk-block"><h3>${kopf(art, titel)}</h3>
      <dl>${zeilen.map(([k, w]) => `<div><dt>${k}</dt><dd>${w || '—'}</dd></div>`).join('')}</dl></section>`;
}

/**
 * Block mit genau einer Aussage, der Titel ist die Beschriftung. Ohne Inhalt entfällt er.
 * @param {BlockArt} art
 * @param {string} titel
 * @param {string} html
 */
export const wertBlock = (art, titel, html) => (html ? `<section class="pk-block pk-block--wert"><h3>${kopf(art, titel)}</h3><p>${html}</p></section>` : '');
