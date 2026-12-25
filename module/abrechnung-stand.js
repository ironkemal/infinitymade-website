// § 302 SGB V — Nur-lesende Standanzeige für Praxisinhaber in den Einstellungen
// (onprem/REGISTER.md: O-118 Kostenträger-Stand, O-120 ITSG-Ablaufhinweis,
// O-116/O-132 Empfängerzertifikate, O-123 Datenaustauschzähler read-only).
//
// Bewusst ohne Schreib- oder Zurücksetzen-Schaltflächen: Das Vorstellen eines
// Datenaustauschzählers bleibt dem Admin-/Restore-Skript vorbehalten (O-123).

/**
 * Maskiert HTML-Sonderzeichen sicher gegen XSS.
 * @param {unknown} v
 * @returns {string}
 */
function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Formatiert ein ISO-Datum / einen ISO-Zeitstempel als deutsches Datum (TT.MM.JJJJ).
 * @param {string | null | undefined} iso
 * @returns {string}
 */
export function formatiereDeDatum(iso) {
  if (!iso) return '—';
  const s = String(iso).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Berlin',
  }).format(d);
}

/**
 * Erzeugt die rein lesende HTML-Übersicht für §302-Stand und Datenaustauschzähler.
 *
 * @param {{
 *   kostentraeger?: { stand?: string | null, quelle?: string | null } | null,
 *   itsgZertifikat?: { vorhanden?: boolean, validTo?: string | null, daysLeft?: number | null, status?: string } | null,
 *   empfaengerAnker?: { status?: string, anzahl?: number, gueltigBis?: string | null, fruehesterAblauf?: string | null, warnung?: string | null } | null,
 *   datenaustauschZaehler?: Array<{ absender_ik: string, empfaenger_ik: string, letzte_referenz: number, letzte_transfernummer: number, aktualisiert_am?: string | null }> | null,
 * } | null | undefined} stand
 * @returns {string}
 */
export function renderAbrechnungStandHtml(stand) {
  const kt = stand?.kostentraeger || null;
  const cert = stand?.itsgZertifikat || null;
  const anker = stand?.empfaengerAnker || null;
  const zaehler = Array.isArray(stand?.datenaustauschZaehler) ? stand.datenaustauschZaehler : [];

  const ktText = kt?.stand
    ? `Stand ${esc(formatiereDeDatum(kt.stand))}${kt.quelle ? ` (${esc(kt.quelle)})` : ''}`
    : 'Kein Kostenträger-Stand hinterlegt.';

  let certBadge = 'Noch nicht hinterlegt';
  let certFarbe = 'var(--text-muted)';
  if (cert?.status === 'ok') {
    certBadge = `Gültig bis ${esc(formatiereDeDatum(cert.validTo))}`;
    certFarbe = 'var(--success, #15803d)';
  } else if (cert?.status === 'bald_ablaufend') {
    const tage = typeof cert.daysLeft === 'number' ? ` (${cert.daysLeft === 1 ? '1 Tag' : `${cert.daysLeft} Tage`})` : '';
    certBadge = `Läuft bald ab: ${esc(formatiereDeDatum(cert.validTo))}${esc(tage)} — bitte bei der ITSG erneuern`;
    certFarbe = 'var(--warning-text, #92400e)';
  } else if (cert?.status === 'abgelaufen') {
    certBadge = `Abgelaufen seit ${esc(formatiereDeDatum(cert.validTo))} — keine Einreichung möglich`;
    certFarbe = 'var(--danger, #b91c1c)';
  } else if (cert?.status === 'ungueltig') {
    certBadge = 'Ablaufdatum unlesbar — bitte Zertifikat prüfen';
    certFarbe = 'var(--warning-text, #92400e)';
  }

  let ankerText = 'Nicht verfügbar';
  let ankerFarbe = 'var(--text-muted)';
  if (anker?.status === 'ok') {
    ankerText = `${Number(anker.anzahl || 0)} Zertifikate lokal gebündelt (frühester Ablauf: ${esc(formatiereDeDatum(anker.fruehesterAblauf))})`;
    ankerFarbe = 'var(--success, #15803d)';
  } else if (anker?.status === 'warnung') {
    ankerText = `${Number(anker.anzahl || 0)} Zertifikate (Hinweis: ${esc(anker.warnung || 'baldige Rotation nötig')})`;
    ankerFarbe = 'var(--warning-text, #92400e)';
  } else if (anker?.status === 'abgelaufen') {
    ankerText = esc(anker.warnung || 'ITSG-Empfängerliste abgelaufen — Update erforderlich');
    ankerFarbe = 'var(--danger, #b91c1c)';
  }

  const zaehlerHtml = zaehler.length > 0
    ? `<div style="overflow-x:auto;margin-top:8px;">
        <table style="width:100%;border-collapse:collapse;font-size:12px;color:var(--text-main);">
          <thead>
            <tr style="border-bottom:1px solid var(--border);text-align:left;color:var(--text-muted);">
              <th style="padding:6px 8px 6px 0;font-weight:600;">Absender-IK</th>
              <th style="padding:6px 8px;font-weight:600;">Annahmestelle-IK</th>
              <th style="padding:6px 8px;font-weight:600;">Letzte Referenz</th>
              <th style="padding:6px 8px;font-weight:600;">Transfernr.</th>
              <th style="padding:6px 0 6px 8px;font-weight:600;">Stand</th>
            </tr>
          </thead>
          <tbody>
            ${zaehler.map((z) => `
              <tr style="border-bottom:1px solid var(--border);">
                <td style="padding:6px 8px 6px 0;font-family:monospace;">${esc(z.absender_ik)}</td>
                <td style="padding:6px 8px;font-family:monospace;">${esc(z.empfaenger_ik)}</td>
                <td style="padding:6px 8px;font-family:monospace;">${esc(String(z.letzte_referenz))}</td>
                <td style="padding:6px 8px;font-family:monospace;">${esc(String(z.letzte_transfernummer))}</td>
                <td style="padding:6px 0 6px 8px;color:var(--text-muted);">${esc(formatiereDeDatum(z.aktualisiert_am))}</td>
              </tr>`).join('')}
          </tbody>
        </table>
      </div>`
    : '<div style="margin-top:6px;font-size:12px;color:var(--text-muted);">Noch keine §302-Übermittlung gezählt.</div>';

  return `
    <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--border);" data-testid="abrechnung-stand-block">
      <div style="font-size:13px;font-weight:600;color:var(--text-main);margin-bottom:10px;">§302-Datenstand &amp; Datenaustauschzähler</div>
      <div style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;font-size:13px;color:var(--text-main);background:var(--bg-card-solid, var(--bg-surface, transparent));border:1px solid var(--border);border-radius:8px;padding:12px;">
        <div><span style="color:var(--text-muted);">Kostenträgerdatei:</span> <strong>${ktText}</strong></div>
        <div><span style="color:var(--text-muted);">Eigenes ITSG-Zertifikat:</span> <span style="color:${certFarbe};font-weight:500;">${certBadge}</span></div>
        <div><span style="color:var(--text-muted);">ITSG-Empfängerzertifikate:</span> <span style="color:${ankerFarbe};">${ankerText}</span></div>
        <div style="margin-top:6px;padding-top:8px;border-top:1px solid var(--border);">
          <div style="font-size:12px;font-weight:600;color:var(--text-main);">Datenaustauschzähler (nur lesend)</div>
          <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">Zeigt den aktuellen Zählerstand je Datenannahmestelle für Rückfragen oder Prüfungen. Änderungen sind im Browser gesperrt.</div>
          ${zaehlerHtml}
        </div>
      </div>
    </div>`;
}

/**
 * Lädt den §302-Stand vom Backend und rendert ihn nur lesend in `mountEl`.
 * Schlägt bei Offline-/Netzwerkfehlern weich fehl, ohne andere Einstellungen zu stören.
 *
 * @param {{
 *   mountEl: HTMLElement | null,
 *   supabase: any,
 *   apiBase?: string,
 *   fetchImpl?: typeof fetch,
 * }} opts
 */
export async function ladeUndZeigeAbrechnungStand({
  mountEl,
  supabase,
  apiBase,
  fetchImpl = globalThis.fetch,
}) {
  if (!mountEl || typeof fetchImpl !== 'function') return;

  const base = String(apiBase || /** @type {any} */ (globalThis).PRAXURA_CONFIG?.apiBase || '/api').replace(/\/+$/, '');

  try {
    const sess = await supabase?.auth?.getSession?.();
    const token = sess?.data?.session?.access_token;
    if (!token) return;

    const resp = await fetchImpl(`${base}/billing/abrechnung/stand`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!resp.ok) {
      mountEl.innerHTML = '';
      return;
    }
    const daten = await resp.json();
    mountEl.innerHTML = renderAbrechnungStandHtml(daten);
  } catch {
    mountEl.innerHTML = '';
  }
}
