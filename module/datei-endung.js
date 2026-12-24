// @ts-check
/**
 * datei-endung.js — Dateiendung für Ablagepfade.
 *
 * Die Datenbank nimmt nur Pfade ohne Sonderzeichen an (Migration 0192). Ein Dateiname wie
 * „Bescheid.pdf #2“ ergab sonst einen Pfad, den sie ablehnt: Die Datei lag dann in der Ablage,
 * der Eintrag fehlte. Deshalb bleiben nur a–z und 0–9 übrig.
 *
 * @param {string | null | undefined} dateiname
 * @param {string} [ersatz] wenn keine brauchbare Endung übrig bleibt
 * @returns {string}
 */
export function dateiEndung(dateiname, ersatz = 'pdf') {
  const teile = String(dateiname || '').split('.');
  const roh = teile.length > 1 ? String(teile.pop()) : '';
  return roh.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10) || ersatz;
}
