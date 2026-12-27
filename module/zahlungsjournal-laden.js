import { alsBerlinDatum } from './berlin-datum.js';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { fehlertextAus } from './api-sitzung.js?v=20261118s1';
/** Anzeige der Belegart (belegliste.type, CHECK in db/SCHEMA.sql) — vorher stand „zuzahlung" roh da (canli-test 20.10.2026). */
/** @type {Record<string, string>} */
const BELEGART = { zuzahlung: 'Zuzahlung', barverkauf: 'Barverkauf', storno: 'Storno', erstattung: 'Erstattung', ausfall: 'Ausfallhonorar', rechnung: 'Rechnung' };

/**
 * Berechnet Tagessumme (heute bzw. Einzeltag) und Zeitraum-Saldo centgenau (V-12).
 *
 * @param {Array<{ amount_eur?: number | string | null, created_at?: string | null, zahlart?: string | null }>} rows
 * @param {string} heuteIso  YYYY-MM-DD (Europe/Berlin)
 */
export function berechneJournalSummen(rows, heuteIso) {
  let gesamtCent = 0;
  let heuteCent = 0;
  let heuteAnzahl = 0;
  /** @type {Record<string, number>} */
  const nachZahlartCent = {};
  /** @type {Record<string, number>} */
  const heuteZahlartCent = {};

  for (const r of rows || []) {
    const cent = Math.round(Number(r?.amount_eur || 0) * 100);
    if (!Number.isFinite(cent)) continue;
    gesamtCent += cent;
    const z = r?.zahlart || 'sonstiges';
    nachZahlartCent[z] = (nachZahlartCent[z] || 0) + cent;
    const tag = r?.created_at ? alsBerlinDatum(r.created_at) : '';
    if (tag && tag === heuteIso) {
      heuteCent += cent;
      heuteAnzahl++;
      heuteZahlartCent[z] = (heuteZahlartCent[z] || 0) + cent;
    }
  }
  return {
    anzahl: (rows || []).length,
    gesamtEur: gesamtCent / 100,
    heuteAnzahl,
    heuteEur: heuteCent / 100,
    nachZahlartEur: Object.fromEntries(Object.entries(nachZahlartCent).map(([k, v]) => [k, v / 100])),
    heuteZahlartEur: Object.fromEntries(Object.entries(heuteZahlartCent).map(([k, v]) => [k, v / 100])),
  };
}

/** @param {string} iso */
function fmtTagDe(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso || '');
}

/**
 * Latest filter request owns the rendered journal; stale responses never append.
 * @param {object} deps
 * @param {Document | any} deps.document
 * @param {any} deps.supabase
 * @param {string} deps.API
 * @param {Location | { origin: string }} deps.location
 * @param {Function} deps.fetch
 * @param {Function} deps.escapeHtml
 * @param {Function} deps.zahlartLabel
 * @param {Function} deps.fmtEur
 * @param {Function} deps.getUserId
 * @param {Function} deps.showToast
 * @param {Function} deps.triggerStorno
 */
export function erstelleZahlungsjournalLader({ document, supabase, API, location, fetch,
  escapeHtml, zahlartLabel, fmtEur, getUserId, showToast, triggerStorno }) {
  let generation = 0;
  let zeitraumInitialisiert = false;
return async function loadBelegliste() {
  const request = ++generation;
  const tbody = document.getElementById('beleglisteBody');
  const empty = document.getElementById('beleglisteEmpty');
  if (!tbody) return;
  tbody.innerHTML = '';
  if (empty) empty.hidden = true;

  if (!zeitraumInitialisiert) {
    const heute = alsBerlinDatum(new Date());
    const von = document.getElementById('blFilterFrom'), bis = document.getElementById('blFilterTo');
    if (von && !von.value) von.value = heute.slice(0, 7) + '-01';
    if (bis && !bis.value) bis.value = new Date(Date.UTC(Number(heute.slice(0, 4)), Number(heute.slice(5, 7)), 0)).toISOString().slice(0, 10);
    zeitraumInitialisiert = true;
  }
  const from = document.getElementById('blFilterFrom')?.value || '';
  const to = document.getElementById('blFilterTo')?.value || '';
  const type = document.getElementById('blFilterType')?.value || 'all';
  const zahlart = document.getElementById('blFilterZahlart')?.value || 'all';

  try {
  const { data: { session } } = await supabase.auth.getSession();
  if (request !== generation) return;
  const token = session?.access_token || '';

  // Use the Express backend endpoint to fetch and filter Belege
  const url = new URL(`${API}/billing/belegliste`, location.origin); // Box: API="/api" (relativ)
  if (type !== 'all') url.searchParams.append('type', type);
  if (zahlart !== 'all') url.searchParams.append('zahlart', zahlart);
  if (from) url.searchParams.append('from', from);
  if (to) url.searchParams.append('to', to);

    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'Authorization': 'Bearer ' + token
      }
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => null);
      throw new Error(fehlertextAus(res.status, errData, 'Zahlungsjournal konnte nicht geladen werden.'));
    }

    const rows = await res.json();
    if (request !== generation) return;

    const summaryEl = document.getElementById('blSummary');
    const heuteIso = alsBerlinDatum(new Date());
    if (!rows || !rows.length) {
      empty.hidden = false;
      if (summaryEl) { summaryEl.innerHTML = ''; summaryEl.hidden = true; }
      return;
    }
    empty.hidden = true;

    if (summaryEl) {
      const s = berechneJournalSummen(rows, heuteIso);
      const einzeltag = from && from === to;
      const tagesWert = einzeltag ? s.gesamtEur : s.heuteEur;
      const tagesAnzahl = einzeltag ? s.anzahl : s.heuteAnzahl;
      const tagesLabel = einzeltag ? `Tagessumme (${fmtTagDe(from)})` : `Tagessumme heute (${fmtTagDe(heuteIso)})`;
      const tagesZahlarten = Object.entries(einzeltag ? s.nachZahlartEur : s.heuteZahlartEur)
        .filter(([, v]) => Math.abs(v) > 0.001)
        .map(([k, v]) => `${escapeHtml(zahlartLabel(k))}: ${fmtEur(v)}`)
        .join(' · ');
      const gesamtZahlarten = Object.entries(s.nachZahlartEur)
        .filter(([, v]) => Math.abs(v) > 0.001)
        .map(([k, v]) => `${escapeHtml(zahlartLabel(k))}: ${fmtEur(v)}`)
        .join(' · ');
      const tagesFarbe = tagesWert < 0 ? 'var(--danger)' : 'var(--success)';
      const gesamtFarbe = s.gesamtEur < 0 ? 'var(--danger)' : 'var(--text-main)';
      summaryEl.innerHTML = `
        <div>
          <div style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.03em;">${escapeHtml(tagesLabel)}</div>
          <div style="font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;color:${tagesFarbe};">${fmtEur(tagesWert)} <span style="font-size:12px;font-weight:500;color:var(--text-muted);">(${tagesAnzahl} ${tagesAnzahl === 1 ? 'Beleg' : 'Belege'})</span></div>
          ${tagesZahlarten ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${tagesZahlarten}</div>` : ''}
        </div>
        ${einzeltag ? '' : `<div style="text-align:right;">
          <div style="font-size:11px;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.03em;">Saldo Auswahl (${s.anzahl} ${s.anzahl === 1 ? 'Beleg' : 'Belege'})</div>
          <div style="font-size:18px;font-weight:700;font-variant-numeric:tabular-nums;color:${gesamtFarbe};">${fmtEur(s.gesamtEur)}</div>
          ${gesamtZahlarten ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${gesamtZahlarten}</div>` : ''}
        </div>`}`;
      summaryEl.hidden = false;
    }

    rows.forEach((/** @type {any} */ r) => {
      const dateStr = new Date(r.created_at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin' });
      const isNegative = Number(r.amount_eur) < 0;
      const color = isNegative ? 'var(--danger)' : 'var(--success)';
      const tr = document.createElement('tr');
      tr.style.borderBottom = '1px solid var(--border)';

      // Rechnungszahlungen storniert der Server hier nie (409): Zahlung und Rechnungsstatus
      // müssen gemeinsam zurück. Statt eines Knopfs, der immer scheitert, der Weg dorthin (Live-Test 19.12.2026).
      const ueberRechnung = !!r.invoice_id && r.type !== 'storno' && r.type !== 'erstattung' && !r.bereits_storniert;
      const stornoBtn = ueberRechnung
        ? '<span style="font-size:11.5px;color:var(--text-muted);" title="Rechnungszahlungen werden in der Rechnung unter „Zahlungen“ als Fehlbuchung storniert.">über Rechnung</span>'
        : r.type !== 'storno' && r.type !== 'erstattung' && !r.bereits_storniert
        ? `<button class="btn-ghost btn-sm bl-storno-btn" data-id="${escapeHtml(r.id || '')}" data-nr="${r.beleg_nr}" data-val="${r.amount_eur}" data-rx="${r.prescription_id || ''}" data-pat="${r.patient_id || ''}" data-ref="${escapeHtml(r.reference_text || '')}">Storno</button>`
        : '';

      tr.innerHTML = `
        <td style="font-family:monospace;font-weight:600;color:var(--text-main);">${String(r.beleg_nr).padStart(6, '0')}</td>
        <td style="color:var(--text-main);">${dateStr}</td>
        <td><span class="badge" style="background:var(--border);color:var(--text-main);">${escapeHtml(BELEGART[r.anzeige_art || r.type] || r.anzeige_art || r.type)}</span></td>
        <td style="color:var(--text-muted);">${r.zahlart ? escapeHtml(zahlartLabel(r.zahlart)) : '—'}</td>
        <td style="color:${color};font-weight:600;text-align:right;">${fmtEur(r.amount_eur)}</td>
        <td style="color:var(--text-main);">${escapeHtml(r.reference_text || '')}</td>
        <td style="color:var(--text-muted);font-size:12px;">${escapeHtml(r.storno_reason || (r.type === 'storno' || r.type === 'erstattung' ? '—' : ''))}</td>
        <td style="color:var(--text-muted);">${r.created_by ? (r.created_by === getUserId() ? 'Sie' : 'Benutzer ' + String(r.created_by).slice(0, 8)) : 'System'}</td>
        <td>${stornoBtn}</td>
      `;
      tbody.appendChild(tr);
    });

    // Wire Storno Event
    tbody.querySelectorAll('.bl-storno-btn').forEach((/** @type {any} */ btn) => {
      btn.addEventListener('click', () => triggerStorno(btn.dataset.nr, btn.dataset.val, btn.dataset.ref, btn.dataset.rx || null, btn.dataset.pat || null, btn.dataset.id || null));
    });
  } catch (err) {
    if (request !== generation) return;
    // PR-02: nicht nur kurz melden — eine leere Tabelle sähe aus wie „keine Zahlungen“.
    const summe = document.getElementById('blSummary');
    if (summe) { summe.innerHTML = ''; summe.hidden = true; }
    tbody.innerHTML = `<tr><td colspan="9">${fehlerHtml('Das Zahlungsjournal konnte nicht geladen werden. Bitte Verbindung prüfen.')}</td></tr>`;
    tbody.querySelector?.('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => loadBelegliste());
    showToast('Zahlungsjournal: ' + /** @type {any} */ (err).message, 'error');
  }
}

}
