/**
 * design-entscheidung.js — wann gilt das neue Design? (Standard für alle seit 25.12.2026)
 *
 * Auswertung:
 *   1. Wunsch „alt" (?design=alt) → Alt.
 *   2. Lokale Vorschau (nur wenn /api/config `designVorschau:true`, das liefert allein dev_server.cjs)
 *      und Wunsch „neu" → Neu, ohne Serverfrage.
 *   3. Sonst fragt der Server (GET /design/entscheidung). Nur ein ausdrückliches `neu:false` (Notschalter
 *      DESIGN_NEU_AUS) heißt Alt. Keine oder kaputte Antwort = Neu, damit ein Netzfehler das Aussehen
 *      nicht wechselt.
 * Das Design erteilt keine Rechte.
 * Antworten, die zu einer anderen Sitzung gehören (Nutzerwechsel während des Wartens), werden verworfen.
 */

/**
 * Rein, testbar.
 * @param {{ wunsch?: string | null, vorschau?: boolean, serverNeu?: boolean | null }} param0
 * @returns {'neu' | 'alt'}
 */
export function entscheideDesign({ wunsch, vorschau, serverNeu }) {
  if (wunsch === 'alt') return 'alt';
  if (vorschau === true && wunsch === 'neu') return 'neu';
  return serverNeu === false ? 'alt' : 'neu';
}

/**
 * Server fragen; jeder Fehler (Netz, Status, JSON, Timeout, falscher Typ) → null (= keine Antwort).
 * @param {{ apiBase?: string, token?: any, fetchFn?: typeof fetch, timeoutMs?: number }} param0
 * @returns {Promise<boolean | null>}
 */
export async function frageServer({ apiBase, token, fetchFn = globalThis.fetch, timeoutMs = 5000 }) {
  const abbruch = new AbortController();
  const uhr = setTimeout(() => abbruch.abort(), timeoutMs);
  try {
    // Auch das Lesen der Sitzung unterliegt dem Zeitlimit (hängendes getSession darf init nicht blockieren).
    const t = await Promise.race([Promise.resolve().then(token), new Promise((ok) => abbruch.signal.addEventListener('abort', () => ok(null)))]);
    if (!t) return null;
    const r = await fetchFn(`${apiBase}/design/entscheidung`, {
      headers: { Authorization: `Bearer ${t}` }, cache: 'no-store', signal: abbruch.signal,
    });
    if (!r.ok) return null;
    const neu = (await r.json())?.neu;
    return typeof neu === 'boolean' ? neu : null;
  } catch { return null; } finally { clearTimeout(uhr); }
}

/**
 * Entscheidet und setzt/entfernt `data-design` am <html>. Gibt 'neu' | 'alt' zurück.
 * @param {{
 *   wunsch?: string | null,
 *   vorschau?: boolean,
 *   apiBase?: string,
 *   token?: any,
 *   aktuell?: (() => Promise<any> | any) | null,
 *   fetchFn?: typeof fetch,
 *   wurzel?: HTMLElement | null
 * }} param0
 * @returns {Promise<'neu' | 'alt'>}
 */
export async function setzeDesign({ wunsch, vorschau, apiBase, token, aktuell, fetchFn, wurzel = globalThis.document?.documentElement }) {
  const uid = await aktuell?.();
  /** @type {boolean | null} */
  let serverNeu = null;
  if (wunsch !== 'alt' && !(vorschau === true && wunsch === 'neu')) {
    serverNeu = await frageServer({ apiBase, token, fetchFn });
  }
  if (aktuell && (await aktuell()) !== uid) serverNeu = null; // Antwort gehört zu einer anderen Sitzung
  const ergebnis = entscheideDesign({ wunsch, vorschau, serverNeu });
  if (wurzel) {
    if (ergebnis === 'neu') wurzel.setAttribute('data-design', 'neu'); else wurzel.removeAttribute('data-design');
  }
  return ergebnis;
}
