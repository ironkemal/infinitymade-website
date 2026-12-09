/**
 * behandelt-von.js — Wer hat behandelt? (Behandler-Lizenz O-33, Rechte-Trennung)
 *
 * Eine Behandlung (Podologie) bzw. ein Befund (Physio) gehört immer einem Konto,
 * das als Behandler:in zählt. Konten ohne Behandlung (Empfang, ist_behandler=false)
 * dürfen dort nicht als Person stehen — sonst liesse sich die Lizenzgrenze umgehen,
 * indem Behandelnde als „Empfang" angelegt werden.
 *
 * Kein zusätzlicher Klick im Alltag: Wer selbst Behandler:in ist, wird automatisch
 * eingetragen. Nur ein Empfangskonto muss eine behandelnde Person wählen.
 * Die Datenbank (Trigger aus 0150) bleibt die Instanz, die wirklich sperrt.
 */

/**
 * @typedef {{ id: string, business_name?: string, email?: string, ist_behandler?: boolean|null }} Person
 */

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string,string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);

/**
 * @param {object} p
 * @param {string|null|undefined} p.sessionId   angemeldetes Konto
 * @param {boolean|null|undefined} p.selbstBehandler  ist_behandler des angemeldeten Kontos (null/undefined = unbekannt → wie Behandler:in)
 * @param {Person[]} p.members                  Team der Praxis
 * @returns {{ id: string|null, brauchtAuswahl: boolean, kandidaten: Person[] }}
 */
export function behandeltVonErmitteln({ sessionId, selbstBehandler, members }) {
  const alle = Array.isArray(members) ? members.filter(Boolean) : [];
  const kandidaten = alle.filter((m) => m.ist_behandler !== false);
  if (selbstBehandler === false) return { id: null, brauchtAuswahl: true, kandidaten };
  return { id: sessionId || null, brauchtAuswahl: false, kandidaten };
}

/**
 * Auswahlfeld nur für Empfangskonten; sonst leerer String.
 * @param {object} p
 * @param {{ brauchtAuswahl: boolean, kandidaten: Person[] }} p.entscheidung
 * @param {string} p.id   Element-ID des Selects
 * @param {string} [p.label]
 * @param {string} [p.style] zusätzliche Inline-Stile für das Select
 */
export function behandeltVonFeldHtml({ entscheidung, id, label = 'Behandelt von *', style = '' }) {
  if (!entscheidung?.brauchtAuswahl) return '';
  const optionen = entscheidung.kandidaten
    .map((m) => `<option value="${esc(m.id)}">${esc(m.business_name || m.email?.split('@')[0] || '—')}</option>`)
    .join('');
  return `<div class="behandelt-von-feld">
    <label for="${esc(id)}" style="display:block;font-size:12px;color:var(--text-muted);margin-bottom:4px;">${esc(label)}</label>
    <select id="${esc(id)}" class="form-input" required style="min-height:44px;width:100%;box-sizing:border-box;background:var(--bg-card-solid);color:var(--text-main);border:1px solid var(--border);border-radius:6px;padding:8px 12px;font-size:14px;${esc(style)}">
      <option value="">Bitte wählen</option>${optionen}
    </select>
  </div>`;
}

/**
 * Endgültige Person fürs Speichern.
 * @param {{ id: string|null, brauchtAuswahl: boolean }} entscheidung
 * @param {HTMLSelectElement|null|undefined} select
 * @returns {{ id: string|null, fehlt: boolean }} fehlt = Auswahl nötig, aber leer
 */
export function behandeltVonLesen(entscheidung, select) {
  if (!entscheidung?.brauchtAuswahl) return { id: entscheidung?.id ?? null, fehlt: false };
  const wert = select?.value || '';
  return wert ? { id: wert, fehlt: false } : { id: null, fehlt: true };
}

export const BEHANDELT_VON_PFLICHT_TEXT = 'Bitte wählen Sie die behandelnde Person. Konten ohne Behandlung (z. B. Empfang) können nicht als Behandler:in eingetragen werden.';

/**
 * @param {{ message?: string }|null|undefined} error
 * @param {string} rueckfall
 */
export function behandeltVonFehlerText(error, rueckfall) {
  const m = String(error?.message || '');
  if (m.includes('TRAEGER_KEIN_BEHANDLER')) {
    return 'Dieses Konto ist als Empfang/Verwaltung geführt und kann nicht als behandelnde Person eingetragen werden. Bitte eine Behandler:in wählen.';
  }
  if (m.includes('BEHANDELT_VON_FEHLT')) {
    return 'Bitte wählen Sie die behandelnde Person. Nachträge ohne Person (z. B. für ausgeschiedene Kräfte) kann nur eine Behandler:in oder die Inhaber:in erfassen.';
  }
  if (m.includes('TRAEGER_FREMD')) {
    return 'Die gewählte Person gehört nicht zu dieser Praxis. Bitte eine Behandler:in der Praxis wählen.';
  }
  return rueckfall;
}
