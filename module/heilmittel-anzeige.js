/**
 * Ergo- und Logo-Positionen für Menschen (E6c, B6): die echte Nummer statt der Vorlage („X4102“ → „54102“) und
 * Heilmitteltexte ohne vorangestellten Code. Reine Anzeige, gespeichert und verglichen wird weiter mit Code.
 * Erste Ziffer wie positionsnummerFuer() in api-backend/billing/codes/fachbereich.js für die eigene Praxis.
 * Physio und Podologie kommen unverändert zurück: X3… und X4… gibt es nur in der Logopädie und der Ergotherapie.
 */

/** @param {unknown} bereich  jede Schreibweise (heilmittel-zeilen.js normalizeBereich) */
const ersteZiffer = (bereich) => /^ergo/i.test(String(bereich ?? '')) ? '5' : /^(logo|stimme|speech)/i.test(String(bereich ?? '')) ? '3' : '';

/**
 * „X4102“ → „54102“, „X3103“ → „33103“. X9… (Hausbesuch, Bericht) gibt es in jedem Fachbereich, dort entscheidet `bereich`.
 * @param {unknown} code
 * @param {unknown} [bereich]
 */
export function positionText(code, bereich) {
  const x = String(code ?? '');
  if (!/^X[349]\d{3}$/.test(x)) return x;
  const ziffer = x[1] === '4' ? '5' : x[1] === '3' ? '3' : ersteZiffer(bereich);
  return ziffer ? ziffer + x.slice(1) : x;
}

/**
 * „X4102 – Motorisch-…“ → „Motorisch-…“; ein Code ohne Text wird zur Nummer.
 * @param {unknown} text
 */
export function heilmittelText(text) {
  return String(text ?? '').replace(/\bX[34]\d{3}\s*[–—-]\s*/g, '').replace(/\bX[34]\d{3}\b/g, (c) => positionText(c));
}
