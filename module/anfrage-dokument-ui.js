/**
 * module/anfrage-dokument-ui.js
 *
 * Zeigt eine vom Patienten freiwillig hochgeladene Arztmeldung / Verordnung
 * im Anfragen-Detail-Modal des Dashboards an und öffnet sie sicher über eine
 * signierte Kurzzeit-URL (`GET /api/booking-request/:id/dokument`).
 */

/**
 * @param {{ id?: string, dokument_pfad?: string | null, dokument_name?: string | null } | null | undefined} req
 * @param {(s: string) => string} esc
 * @returns {string}
 */
export function anfrageDokumentZeileHtml(req, esc) {
  if (!req?.dokument_pfad || !req?.id) return '';
  const name = esc(req.dokument_name || 'Arztmeldung');
  const id = esc(req.id);
  return `<div class="detail-row"><span class="detail-label">Arztmeldung / Verordnung</span><span>${name} <button type="button" class="btn-ghost btn-sm" style="margin-left:8px" onclick="oeffneAnfrageDokument('${id}')">Ansehen</button></span></div>`;
}

/**
 * @param {{ requestId: string, supabase: any, apiBase: string, showToast?: (msg: string, typ?: string) => void }} ctx
 */
export async function oeffneAnfrageDokument({ requestId, supabase, apiBase, showToast }) {
  if (!requestId || !supabase || !apiBase) return;
  try {
    const token = (await supabase.auth.getSession())?.data?.session?.access_token;
    if (!token) {
      showToast?.('Bitte erneut anmelden, um das Dokument zu öffnen.', 'error');
      return;
    }
    const resp = await fetch(`${apiBase}/booking-request/${encodeURIComponent(requestId)}/dokument`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || !data?.url) {
      showToast?.(data?.error || 'Dokument konnte nicht geöffnet werden.', 'error');
      return;
    }
    window.open(data.url, '_blank', 'noopener,noreferrer');
  } catch {
    showToast?.('Dokument konnte nicht geladen werden.', 'error');
  }
}
