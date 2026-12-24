/**
 * sitzung-nummer.js — „4/6“, „4 von 6“ oder nur „Nr. 6“.
 *
 * Der Ersatz für eine abgesagte Sitzung bekommt die nächste freie Nummer (sitzung-abgleich.js), bei fünf
 * verordneten Einheiten also die 6. „6/5“ sähe aus, als wäre eine Einheit zu viel vergeben. Liegt die Nummer
 * über der verordneten Menge, steht deshalb nur sie da.
 *
 * Nur für Sitzungsnummern. Eine gezählte Menge (2 von 5 erbracht) ist keine Nummer.
 *
 * @param {number | string} nummer  `prescription_sessions.session_number`
 * @param {number | string} menge  verordnete Menge; ist sie unbekannt („?“), bleibt es bei „6/?“
 * @param {string} [trenner]
 * @returns {string}
 */
export function sitzungVonMenge(nummer, menge, trenner = '/') {
  return Number(nummer) > Number(menge) ? `Nr. ${nummer}` : `${nummer}${trenner}${menge}`;
}
