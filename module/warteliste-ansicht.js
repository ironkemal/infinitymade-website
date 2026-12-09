/**
 * warteliste-ansicht.js — die Tabelle im Warteliste-Bildschirm.
 *
 * Warum es das gibt
 * ─────────────────
 * Die Warteliste zeigte bis zum 03.09.2026 ausschliesslich `status = 'waiting'`.
 * Das war richtig, solange niemand vermittelt wurde. Seit ein abgesagter Termin
 * per Klick an einen Nachrücker gehen kann (`module/warteliste-nachruecker.js`),
 * ist es ein Loch: in dem Moment, in dem jemand den Platz annimmt, wird sein
 * Eintrag `matched` — und verschwindet vom Bildschirm.
 *
 * Menschen sagen aber danach ab. Der Nachrücker meldet sich nicht, kann doch
 * nicht, wird wieder krank. Bisher gab es dann keinen Weg zurück: der Wartende
 * war unsichtbar und musste neu eingetragen werden — mit neuem Datum, also
 * hinten in der Reihe, obwohl er in Wahrheit am längsten wartet.
 *
 * Deshalb zwei Ansichten auf dieselbe Tabelle, umschaltbar, und in der zweiten
 * ein Weg zurück. Die Umschaltung ist bewusst kein Filterfeld: es gibt genau
 * zwei Zustände, die jemanden interessieren, und ein Reiterpaar zeigt beide,
 * ohne dass man erst etwas eintippen muss.
 *
 * (`cancelled` fehlt absichtlich. Ein abgesagter Wartelisten-Eintrag ist
 * erledigt; ihn zu zeigen hiesse, den Bildschirm mit Vergangenheit zu füllen.)
 */

import { zusatzInfo, istAbgelaufen } from './warteliste-zusatzfelder.js?v=20261209d1';
export { fuelleWartelisteZusatz, leseWartelisteZusatz } from './warteliste-zusatzfelder.js?v=20261209d1';

/** @type {Record<string, string>} */
const ESC_MAP = {
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
};
/** @param {any} s */
const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ESC_MAP[c] || c);

/** @type {Record<number, string>} */
const PRIO_LABEL = {
  1: 'Normal',
  2: '<span style="color:#f59e0b;font-weight:600;">Hoch</span>',
  3: '<span style="color:#dc2626;font-weight:700;">Dringend</span>',
};

const ICON_STIFT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>';
const ICON_ZURUECK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-2px;"><polyline points="9 14 4 9 9 4"/><path d="M20 20v-7a4 4 0 0 0-4-4H4"/></svg>';

/** Welcher Reiter ist gewählt? Steht im DOM, damit niemand den Zustand doppelt hält. */
export function wartelisteStatus() {
  const aktiv = /** @type {HTMLElement | null} */ (document.querySelector('#wlStatusTabs [data-wl-status].btn-primary'));
  return aktiv?.dataset.wlStatus === 'matched' ? 'matched' : 'waiting';
}

/**
 * Reiter setzen — der gewählte trägt `btn-primary`, der andere `btn-ghost`.
 * @param {string} status
 */
export function setzeWartelisteStatus(status) {
  document.querySelectorAll('#wlStatusTabs [data-wl-status]').forEach(node => {
    const btn = /** @type {HTMLElement} */ (node);
    const gewaehlt = btn.dataset.wlStatus === status;
    btn.className = gewaehlt ? 'btn-primary' : 'btn-ghost';
  });
}

/** @param {any} e */
function patientName(e) {
  const l = e.leads;
  if (!l) return '—';
  return `${l.first_name || ''} ${l.last_name || ''}`.trim() || l.title || '—';
}

/** @param {any} e */
function zeitfenster(e) {
  return (e.preferred_time_from && e.preferred_time_to)
    ? `${e.preferred_time_from.slice(0, 5)} – ${e.preferred_time_to.slice(0, 5)}`
    : 'Egal';
}

/**
 * Baut Tabelle, Leermeldung und Kopfzeile für den gewählten Reiter.
 *
 * `aufZurueck(id, knopf)` wird beim Klick auf „Zurück auf die Warteliste"
 * gerufen und darf asynchron sein; der Knopf sperrt sich für die Dauer selbst.
 * In der `waiting`-Ansicht gibt es ihn nicht.
 * @param {object} [o]
 * @param {any[]} [o.rows]
 * @param {string} [o.status]
 * @param {((id?: string) => Promise<any> | any) | null} [o.aufZurueck]
 * @param {((eintrag: any) => Promise<any> | any) | null} [o.aufEinbuchen]
 * @param {any[]} [o.team]  für den Namen der gewünschten Behandler:in (Phase D)
 */
export function rendereWarteliste({ rows = [], status = 'waiting', aufZurueck = null, aufEinbuchen = null, team = [] } = {}) {
  const tbody = document.getElementById('wlTableBody');
  const leerEl = document.getElementById('wlEmpty');
  const summaryEl = document.getElementById('wlSummary');
  if (!tbody) return;
  // Späte Antwort für den ANDEREN Reiter verwerfen. Beim Öffnen lädt das Panel
  // „Wartend"; wer sofort auf „Vermittelt" klickt, bekam dessen (leere) Antwort
  // zuerst — und danach überschrieb die langsamere „Wartend"-Antwort die Liste,
  // während der Reiter auf „Vermittelt" stand (QA 26.09.2026: „Tabs filtern nicht").
  if (document.querySelector('#wlStatusTabs [data-wl-status]') && status !== wartelisteStatus()) return;

  const vermittelt = status === 'matched';

  if (summaryEl) {
    const wort = vermittelt
      ? `vermittelte${rows.length === 1 ? 'r' : ''} Eintr${rows.length === 1 ? 'ag' : 'äge'}`
      : `Patient${rows.length !== 1 ? 'en' : ''} auf der Warteliste`;
    summaryEl.innerHTML = `<span style="font-size:13px;"><strong>${rows.length}</strong> ${wort}</span>`;
  }

  if (leerEl) {
    const text = document.getElementById('wlEmptyText');
    if (text) {
      text.textContent = vermittelt
        ? 'Noch niemand aus der Warteliste vermittelt.'
        : 'Keine Patienten auf der Warteliste.';
    }
    leerEl.hidden = rows.length > 0;
  }

  if (rows.length === 0) { tbody.innerHTML = ''; return; }

  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  tbody.innerHTML = rows.map(e => {
    // Phase D: Wunsch-Details, Ablauf und „kontaktiert“ unter dem Namen (abgelaufen = markiert, nicht gelöscht).
    const info = zusatzInfo(e, { team });
    const abgelaufen = !vermittelt && istAbgelaufen(e, heute);
    const kontakt = !vermittelt && e.notified_at
      ? `kontaktiert ${new Date(e.notified_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : '';
    const unterzeile = [info, kontakt].filter(Boolean).join(' · ');
    const tage = Array.isArray(e.preferred_days) ? (e.preferred_days.join(', ') || 'Egal') : 'Egal';
    // In der vermittelten Ansicht zählt, WANN vermittelt wurde — das Eintragsdatum
    // steht dort nur noch für die Wartezeit davor und ist die schwächere Auskunft.
    const datum = vermittelt && e.notified_at
      ? new Date(e.notified_at).toLocaleDateString('de-DE')
      : new Date(e.created_at).toLocaleDateString('de-DE');

    const aktion = vermittelt
      ? `<button class="btn-ghost" data-wl-zurueck="${e.id}" style="font-size:12px;padding:3px 8px;">${ICON_ZURUECK} Zurück auf die Warteliste</button>`
      : `<div style="display:flex;gap:6px;flex-wrap:wrap;">
           ${aufEinbuchen ? `<button class="btn-primary" data-wl-einbuchen="${e.id}" style="font-size:12px;padding:4px 10px;">Einbuchen</button>` : ''}
           <button class="btn-ghost" style="font-size:12px;padding:3px 8px;" onclick="openWlEntry('${e.id}')">${ICON_STIFT} Bearbeiten</button>
         </div>`;

    return `<tr>
      <td><strong>${escapeHtml(patientName(e))}</strong>${abgelaufen ? ' <span style="font-size:11px;padding:1px 6px;border-radius:6px;background:var(--warning-dim);color:var(--warning-text);">abgelaufen</span>' : ''}${unterzeile ? `<div style="color:var(--text-muted);font-size:12px;">${escapeHtml(unterzeile)}</div>` : ''}</td>
      <td>${escapeHtml(e.services?.title || '—')}</td>
      <td>${escapeHtml(tage)}</td>
      <td>${zeitfenster(e)}</td>
      <td>${PRIO_LABEL[e.priority] || 'Normal'}</td>
      <td style="color:var(--text-muted);font-size:12px;">${datum}</td>
      <td>${aktion}</td>
    </tr>`;
  }).join('');

  // Delegiert und per `onclick` gesetzt: `innerHTML` hat die alten Knöpfe eben
  // weggeworfen, `addEventListener` würde sich bei jedem Aufbau erneut stapeln.
  tbody.onclick = async (ev) => {
    const target = /** @type {Element | null} */ (ev.target);
    const einbBtn = /** @type {HTMLButtonElement | null} */ (target?.closest?.('[data-wl-einbuchen]') || null);
    if (einbBtn && aufEinbuchen) {
      const eintrag = rows.find(r => String(r.id) === String(einbBtn.dataset.wlEinbuchen));
      if (eintrag) await aufEinbuchen(eintrag);
      return;
    }
    const btn = /** @type {HTMLButtonElement | null} */ (target?.closest?.('[data-wl-zurueck]') || null);
    if (!btn || !aufZurueck) return;
    btn.disabled = true;
    const vorher = btn.innerHTML;
    btn.textContent = '…';
    try {
      await aufZurueck(btn.dataset.wlZurueck);
    } finally {
      btn.disabled = false;
      btn.innerHTML = vorher;
    }
  };
}

/**
 * Setzt die Leistung im Warteliste-Formular. Die Auswahlliste zeigt nur Leistungen des Standorts aus der
 * Kopfzeile; gehört die gespeicherte Leistung zu einem anderen Standort, blieb das Feld leer und beim
 * Speichern wurde leicht die falsche Standort-Variante gewählt (09.12.2026). Dann als eigene Option ergänzen.
 * @param {HTMLSelectElement | null} sel
 * @param {string | null | undefined} serviceId
 * @param {string | null | undefined} titel
 */
export function setzeWartelisteLeistung(sel, serviceId, titel) {
  if (!sel) return;
  const id = serviceId ? String(serviceId) : '';
  if (id && !Array.from(sel.options).some((o) => o.value === id)) {
    const opt = (sel.ownerDocument || document).createElement('option');
    opt.value = id;
    opt.textContent = `${titel || 'Leistung'} (anderer Standort)`;
    sel.appendChild(opt);
  }
  sel.value = id;
}
