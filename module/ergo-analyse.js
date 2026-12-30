// @ts-check
/**
 * ergo-analyse.js — Frage nach der Analyse des ergotherapeutischen Bedarfs im Abschlussfenster (54002 / 54003, E6b).
 *
 * Warum: Sie wird bei Therapiebeginn zusätzlich zur Behandlung abgerechnet und ginge sonst verloren. Ob sie an diesem Termin
 * möglich ist, entscheidet der Server (api-backend/lib/ergo-analyse.js). Nichts ist vorab angehakt.
 * Zuerst benutzt: behandlungsdoku.js `schliesseSitzungAb()`.
 */
import { esc } from './start-aufgaben.js?v=20261225bt2';

/** @typedef {{ moeglich: boolean, gesetzt: boolean, grund: string | null, hinweis: string | null, umfeld?: string | null, position: string | null, unklar?: boolean }} AnalyseStand */

/** @param {{ supabase: any, apiBase: string, bookingId: string, istErgo: boolean }} o @returns {Promise<AnalyseStand | null>} */
export async function ladeAnalyseStand({ supabase, apiBase, bookingId, istErgo }) {
  if (!istErgo) return null;
  try {
    const { data: { session } } = await supabase.auth.getSession();
    const res = await fetch(`${apiBase}/booking/${encodeURIComponent(bookingId)}/analyse`, { headers: { Authorization: `Bearer ${session?.access_token || ''}` }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error('nicht geprüft');
    return await res.json();
  } catch {
    return { moeglich: false, gesetzt: false, grund: null, hinweis: null, position: null, unklar: true };
  }
}

/** @param {AnalyseStand | null} stand */
export function analyseHtml(stand) {
  if (stand?.unklar) return '<p class="doku-meta" data-analyse-unklar role="status">Ob die Analyse des ergotherapeutischen Bedarfs abrechenbar ist, konnte nicht geprüft werden. Wurde sie heute erbracht, bitte das Fenster schließen und neu öffnen.</p>';
  const umfeld = stand?.umfeld ? `<p class="doku-meta" data-umfeld-hinweis>${esc(stand.umfeld)}</p>` : '';
  if (!stand?.moeglich) return `${stand?.grund ? `<p class="doku-meta" data-analyse-grund>${esc(stand.grund)}</p>` : ''}${umfeld}`;
  return `${umfeld}<div data-analyse-block><label class="doku-haken"><input type="checkbox" data-analyse${stand.gesetzt ? ' checked' : ''}> Analyse des ergotherapeutischen Bedarfs heute erbracht (${esc(stand.position)})</label>
    <p class="doku-meta">Wird zusätzlich abgerechnet, mit Zuzahlung, und verbraucht keine Einheit. Nur bei Therapiebeginn möglich.${stand.hinweis ? ` ${esc(stand.hinweis)}` : ''}</p></div>`;
}

/**
 * Angabe für den Server. Leer, wenn nicht gefragt wurde: Dann ändert der Abschluss an einer vorgemerkten Analyse nichts.
 * @param {ParentNode} wurzel @param {AnalyseStand | null} stand @returns {{ analyse?: boolean }}
 */
export function leseAnalyse(wurzel, stand) {
  const feld = /** @type {HTMLInputElement | null} */ (wurzel.querySelector('[data-analyse]'));
  return stand?.moeglich && feld ? { analyse: feld.checked } : {};
}
