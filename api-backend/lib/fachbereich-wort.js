/**
 * Wortlaut je Fachbereich für Servertexte (Scheibe E3): Ergotherapie liest „Verordnung“,
 * alle anderen bekommen den bisherigen Text. Beide Sätze stehen ausgeschrieben an der Fundstelle.
 *
 * @param {unknown} bereich  `therapie_bereich` der Verordnung oder `sector` der Praxis
 * @param {string} standard
 * @param {string} ergo
 */
export function wortFuer(bereich, standard, ergo) {
  const b = String(bereich ?? '').trim().toLowerCase();
  return b === 'ergo' || b === 'ergotherapie' ? ergo : standard;
}
