// Nur-Lesen gekündigter Praxen (Melih 08.12.2026): Gekündigte Praxen sehen und exportieren ihre Daten,
// ändern können sie nichts mehr (Datenbank: nur_lesen_sperre, Server: lib/nur-lesen.js). Dieses Modul ist
// die Oberflächenseite: Status erkennen, Banner zeigen, Sperrmeldungen verständlich machen.
// Box: nie (Lizenz statt Abo). Aus dashboard.js ausgelagert (tools/.dashboard-baseline).

const NUR_LESEN_STATUS = ['canceled', 'expired', 'deleted'];

/** @param {unknown} planStatus plan_status der Praxis (Inhaber:in) @param {boolean} istKutu */
export function nurLesenAktiv(planStatus, istKutu) {
  return !istKutu && NUR_LESEN_STATUS.includes(/** @type {string} */ (planStatus));
}

/** @param {unknown} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));

/**
 * @param {{ deletion_scheduled_at?: string | null } | null} profil
 * @param {{ istInhaber?: boolean }} [o]
 */
export function nurLesenBannerHtml(profil, { istInhaber = true } = {}) {
  const del = profil?.deletion_scheduled_at ? new Date(profil.deletion_scheduled_at) : null;
  const loeschung = del && !Number.isNaN(del.getTime())
    ? ` Die Praxis wird am <strong>${esc(del.toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' }))}</strong> gelöscht. Bitte vorher exportieren.`
    : '';
  const aktion = istInhaber
    ? '<button type="button" class="btn-ghost" data-nur-lesen-reaktivieren style="font-size:12px;padding:5px 10px;">Abo reaktivieren</button>'
    : '<span style="color:var(--text-muted);">Bitte wenden Sie sich an die Praxisinhaberin bzw. den Praxisinhaber.</span>';
  return `<div id="nurLesenBanner" role="status" style="position:sticky;top:0;z-index:50;display:flex;gap:12px;flex-wrap:wrap;align-items:center;padding:10px 14px;background:rgba(220,53,53,0.10);border-bottom:1px solid rgba(220,53,53,0.35);font-size:13px;line-height:1.5;color:var(--text-main);">
    <span><strong>Nur Lesen:</strong> Das Abo dieser Praxis ist beendet. Sie können Ihre Daten ansehen und exportieren, aber nichts mehr ändern.${loeschung} Abrechnungsdateien (§ 302) sind nicht im Sammelexport: bitte vorher als ZIP herunterladen.</span>
    <a href="#" data-dsgvo-export class="btn-ghost" style="font-size:12px;padding:5px 10px;text-decoration:none;">⬇ Daten exportieren</a>
    ${istInhaber ? '<button type="button" class="btn-ghost" data-abrechnungsdateien-export style="font-size:12px;padding:5px 10px;">⬇ Abrechnungsdateien (ZIP)</button>' : ''}
    ${aktion}
  </div>`;
}

/**
 * Banner oben in die Seite setzen (einmalig).
 * @param {{ deletion_scheduled_at?: string | null } | null} profil
 * @param {{ istInhaber: boolean, reaktivieren: () => void, dateienLaden?: () => void, doc?: Document }} o
 */
export function zeigeNurLesenBanner(profil, { istInhaber, reaktivieren, dateienLaden, doc = document }) {
  if (doc.getElementById('nurLesenBanner')) return;
  const host = doc.createElement('div');
  host.innerHTML = nurLesenBannerHtml(profil, { istInhaber });
  const banner = host.firstElementChild;
  if (!banner) return;
  doc.body.prepend(banner);
  banner.querySelector('[data-nur-lesen-reaktivieren]')?.addEventListener('click', () => reaktivieren());
  banner.querySelector('[data-abrechnungsdateien-export]')?.addEventListener('click', () => dateienLaden?.());
}

/**
 * Lädt das ZIP aller Abrechnungsdateien (GET /api/billing/abrechnungsdateien/export, nur Inhaber:in).
 * Kein Link: der Aufruf trägt das Sitzungstoken, die Datei entsteht nur im Browser.
 * @param {{ apiBase: string, getToken: () => Promise<string | null>, meldung: (text: string, art?: string) => void, fetchImpl?: typeof fetch, doc?: Document, url?: typeof URL }} o
 */
export async function ladeAbrechnungsdateien({ apiBase, getToken, meldung, fetchImpl = globalThis.fetch, doc = globalThis.document, url = URL }) {
  try {
    const token = await getToken();
    if (!token) { meldung('Bitte neu anmelden.', 'error'); return false; }
    meldung('Abrechnungsdateien werden zusammengestellt …', 'info');
    const res = await fetchImpl(`${apiBase}/api/billing/abrechnungsdateien/export`, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) {
      /** @type {any} */ let b = null; try { b = await res.json(); } catch { /* kein JSON */ }
      meldung(res.status === 429 ? 'Zu viele Downloads. Bitte in einer Stunde erneut versuchen.' : (b?.error || 'Der Download konnte nicht erstellt werden.'), 'error');
      return false;
    }
    const blob = await res.blob();
    const href = url.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = href; a.download = `abrechnungsdateien-${new Date().toISOString().slice(0, 10)}.zip`;
    doc.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => url.revokeObjectURL(href), 10000);
    meldung('Abrechnungsdateien heruntergeladen. Bitte die Datei UEBERSICHT.csv prüfen (FEHLER.txt, falls vorhanden).', 'success');
    return true;
  } catch {
    meldung('Der Download konnte nicht erstellt werden.', 'error');
    return false;
  }
}

/**
 * Meldung für eine Sperre durch Datenbank (Trigger-Text PRAXIS_NUR_LESEN) oder Server (403 PRAXIS_NUR_LESEN).
 * @param {unknown} fehler  Supabase-Fehler, Error oder Serverantwort-Objekt
 * @returns {string | null} Anzeigetext oder null, wenn es keine Nur-Lesen-Sperre ist
 */
export function nurLesenMeldung(fehler) {
  const e = /** @type {any} */ (fehler);
  const text = `${e?.code ?? ''} ${e?.message ?? ''} ${e?.error ?? ''}`;
  if (!text.includes('PRAXIS_NUR_LESEN')) return null;
  return 'Diese Praxis ist gekündigt (Nur Lesen). Daten können angesehen und exportiert, aber nicht mehr geändert werden. Zum Reaktivieren: Einstellungen › Abonnement.';
}
