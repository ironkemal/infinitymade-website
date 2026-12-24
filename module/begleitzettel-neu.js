/**
 * Begleitzettel fehlt an einer fertigen Abrechnung: Hinweis und „Neu erzeugen“ (E6c, B4). Genutzt nach dem Erstellen
 * (abrechnung-auswahl.js) und in „Bisherige Abrechnungen“ (abrechnung-detail.js). Der Server baut den Zettel aus den
 * eingefrorenen Zeilen der Datei: api-backend/billing/api/begleitzettel-neu.routes.js.
 */

export const BEGLEITZETTEL_FEHLT = 'Begleitzettel konnte nicht gespeichert werden.';

/**
 * Zeile für das Protokoll nach dem Erstellen. Leer, wenn der Server keinen Fehler meldet.
 * @param {any} antwort  Antwort von /abrechnung/create, /create-podologie oder /korrektur
 * @param {(s: string) => string} esc
 */
export function begleitzettelHinweisHtml(antwort, esc) {
  if (!antwort?.begleitzettelFehler || !antwort.abrechnungId) return '';
  return `<div style="padding:2px 0;color:var(--danger);">${esc(BEGLEITZETTEL_FEHLT)}
    <button type="button" class="ab-begleit-neu btn-ghost" data-id="${esc(antwort.abrechnungId)}" style="margin-left:6px;padding:4px 10px;font-size:12px;">Neu erzeugen</button></div>`;
}

/**
 * @param {{ supabase: any, apiBase: string, abrechnungId: string }} p
 * @returns {Promise<string>} Pfad des gespeicherten Zettels; wirft mit der Meldung des Servers
 */
export async function erzeugeBegleitzettel({ supabase, apiBase, abrechnungId }) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session?.access_token) throw new Error('Nicht angemeldet');
  const res = await fetch(`${apiBase}/billing/abrechnung/${encodeURIComponent(abrechnungId)}/begleitzettel`, {
    method: 'POST', headers: { Authorization: 'Bearer ' + session.access_token } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `HTTP ${res.status}`);
  return json.begleitzettelPath;
}
