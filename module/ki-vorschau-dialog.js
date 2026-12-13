/**
 * ki-vorschau-dialog.js — Pflichtvorschau-Modal vor der Mail-KI-Übertragung (Teil B3, O-284).
 *
 * - Zeigt die exakt maskierten Nachrichten, Anbieter + EU-Region, Jeton-Modellhinweis,
 *   Pflichthinweis (keine Anonymitätsgarantie) und Abbruchgarantie.
 * - Ermöglicht bis zu 30 manuelle Nachschwärzungen mit Server-Aktualisierung (409 Re-Preview).
 * - Eigener Modal-Container (#kiVorschauModal, z-index 1200) oberhalb #htmlModal / #emailComposeModal.
 */

const MAX_SCHWAERZUNGEN = 30;
const MIN_SCHWAERZUNG_LEN = 3;
const MAX_SCHWAERZUNG_LEN = 200;
const DELIMITER_RE = /[⟦⟧]|<<|>>/;
const CTRL_RE = /[\u0000-\u001F\u007F]/;

/** @type {Record<string, string>} */
const REGION_LABELS = {
  germanywestcentral: 'Deutschland (Frankfurt, EU)',
  swedencentral: 'Schweden (EU)',
  westeurope: 'Westeuropa (Niederlande, EU)',
  northeurope: 'Nordeuropa (Irland, EU)',
  francecentral: 'Frankreich (EU)',
  italynorth: 'Italien (EU)',
  polandcentral: 'Polen (EU)',
  spaincentral: 'Spanien (EU)'
};

/** @param {unknown} v */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c] || c));
}

/**
 * Formatiert eine maskierte Nachricht sicher für die Anzeige (Platzhalter optisch hervorgehoben).
 * @param {string} text
 * @returns {string}
 */
export function formatiereVorschauTextHtml(text) {
  const safe = esc(text);
  return safe.replace(
    /⟦[A-Z_]+_[a-f0-9]{32}_[1-9][0-9]*⟧/g,
    (tok) => `<mark class="ki-vorschau-token" style="background:var(--primary-dim,rgba(37,99,235,.12));color:var(--text-main);border:1px solid var(--border);border-radius:4px;padding:0 4px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:0.88em;">${tok}</mark>`
  );
}

/**
 * Validiert eine einzelne Nachschwärzung vor dem Hinzufügen.
 * @param {string} raw
 * @param {string[]} bestehend
 * @returns {{ ok: true, wert: string } | { ok: false, fehler: string }}
 */
export function pruefeNachschwaerzung(raw, bestehend = []) {
  const wert = String(raw || '').trim();
  if (wert.length < MIN_SCHWAERZUNG_LEN) {
    return { ok: false, fehler: `Bitte mindestens ${MIN_SCHWAERZUNG_LEN} Zeichen eingeben.` };
  }
  if (wert.length > MAX_SCHWAERZUNG_LEN) {
    return { ok: false, fehler: `Höchstens ${MAX_SCHWAERZUNG_LEN} Zeichen pro Begriff.` };
  }
  if (CTRL_RE.test(wert) || DELIMITER_RE.test(wert)) {
    return { ok: false, fehler: 'Unzulässige Sonder- oder Steuerzeichen.' };
  }
  if (bestehend.includes(wert)) {
    return { ok: false, fehler: 'Dieser Begriff ist bereits geschwärzt.' };
  }
  if (bestehend.length >= MAX_SCHWAERZUNGEN) {
    return { ok: false, fehler: `Höchstens ${MAX_SCHWAERZUNGEN} Begriffe pro Anfrage möglich.` };
  }
  return { ok: true, wert };
}

/**
 * Öffnet oder aktualisiert den Pflichtvorschau-Dialog.
 *
 * Rückgabe:
 * - `null`: abgebrochen (keine Daten übertragen)
 * - `{ action: 'repreview', schwaerzungen: string[] }`: Vorschau serverseitig mit aktualisierten Schwärzungen neu laden
 * - `{ action: 'confirm', kennung: string, schwaerzungen: string[] }`: Nutzer bestätigt exakt diese Vorschau
 *
 * @param {{
 *   kennung: string,
 *   expiresAt: number,
 *   nachrichten: Array<{ role: string, content: string }>,
 *   schwaerzungen?: string[],
 *   anbieter: { name: string, region?: string | null, modus: string, modellHinweis?: string | null, eigener?: boolean },
 *   hinweis: string,
 *   abbruchHinweis?: string
 * }} vorschau
 * @param {{ document?: Document, isSourceEdited?: () => boolean }} [deps]
 * @returns {Promise<null | { action: 'repreview', schwaerzungen: string[] } | { action: 'confirm', kennung: string, schwaerzungen: string[] }>}
 */
export function zeigeKiVorschauDialog(vorschau, deps = {}) {
  const doc = deps.document || globalThis.document;
  if (!doc || !doc.body || !vorschau || typeof vorschau !== 'object') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let modal = /** @type {(HTMLElement & { _prevFocus?: HTMLElement | null }) | null} */ (doc.getElementById('kiVorschauModal'));
    if (!modal) {
      modal = /** @type {HTMLElement & { _prevFocus?: HTMLElement | null }} */ (doc.createElement('div'));
      modal.id = 'kiVorschauModal';
      modal.className = 'modal-overlay';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'kiVorschauTitle');
      modal.style.cssText = 'position:fixed;inset:0;z-index:1200;display:none;align-items:center;justify-content:center;padding:12px;background:rgba(15,23,42,0.58);';
      doc.body.appendChild(modal);
    }
    // Fokus-Ursprung nur beim ersten Öffnen merken (nicht bei Re-Preview mit dem entfernten Button überschreiben)
    const active = /** @type {HTMLElement | null} */ (doc.activeElement || null);
    if (!modal.classList.contains('open') && active && !modal.contains(active)) {
      modal._prevFocus = active;
    }

    const aktiveSchwaerzungen = Array.isArray(vorschau.schwaerzungen) ? [...vorschau.schwaerzungen] : [];
    const regionRaw = vorschau.anbieter?.region || '';
    const regionText = REGION_LABELS[regionRaw] || regionRaw || 'EU-Region';
    const userMsgs = (vorschau.nachrichten || []).filter((m) => m.role !== 'system');
    const sysMsgs = (vorschau.nachrichten || []).filter((m) => m.role === 'system');
    const abbruchText = vorschau.abbruchHinweis || 'Bei Abbruch werden keine Daten an den KI-Dienst übertragen.';

    modal.innerHTML = `
      <div class="ki-vorschau-card" style="width:100%;max-width:680px;max-height:90vh;display:flex;flex-direction:column;background:var(--bg-card-solid,#fff);color:var(--text-main,#0f172a);border:1px solid var(--border,#cbd5e1);border-radius:14px;box-shadow:0 20px 44px rgba(15,23,42,0.22);overflow:hidden;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px;border-bottom:1px solid var(--border,#e2e8f0);">
          <h3 id="kiVorschauTitle" style="margin:0;font-size:16px;font-weight:700;color:var(--text-main);letter-spacing:-0.01em;">Vorschau vor der KI-Übertragung</h3>
          <button type="button" id="kiVorschauCloseBtn" class="btn-ghost btn-sm" aria-label="Vorschau abbrechen" style="min-width:40px;min-height:40px;font-size:18px;line-height:1;">×</button>
        </div>

        <div style="padding:14px 16px;overflow-y:auto;display:flex;flex-direction:column;gap:12px;font-size:13.5px;line-height:1.5;">
          <div style="padding:10px 12px;border:1px solid var(--border,#cbd5e1);border-radius:10px;background:var(--bg-body,rgba(15,23,42,0.03));display:flex;flex-direction:column;gap:4px;">
            <div style="font-size:12.5px;color:var(--text-main);">
              <strong>Anbieter &amp; Region:</strong> ${esc(vorschau.anbieter?.name || 'KI-Dienst')} · ${esc(regionText)}
            </div>
            ${vorschau.anbieter?.modellHinweis ? `<div style="font-size:12px;color:var(--text-muted);">${esc(vorschau.anbieter.modellHinweis)}</div>` : ''}
            <div style="font-size:12px;color:var(--text-main);margin-top:2px;">${esc(vorschau.hinweis)}</div>
          </div>

          <div>
            <div style="font-size:12.5px;font-weight:600;color:var(--text-main);margin-bottom:6px;">
              Dieser maskierte Inhalt wird an den KI-Dienst gesendet:
            </div>
            <div id="kiVorschauNachrichten" style="display:flex;flex-direction:column;gap:8px;max-height:220px;overflow-y:auto;padding:10px 12px;border:1px solid var(--border,#cbd5e1);border-radius:10px;background:var(--bg-body,rgba(15,23,42,0.02));">
              ${userMsgs.map((m) => `<div style="white-space:pre-wrap;word-break:break-word;font-size:13px;color:var(--text-main);">${formatiereVorschauTextHtml(m.content)}</div>`).join('<hr style="border:none;border-top:1px solid var(--border);margin:4px 0;">')}
            </div>
            ${sysMsgs.length ? `
              <details style="margin-top:8px;font-size:12px;color:var(--text-muted);">
                <summary style="cursor:pointer;user-select:none;padding:4px 0;">Systemanweisung anzeigen (${sysMsgs.length})</summary>
                <div style="margin-top:6px;white-space:pre-wrap;word-break:break-word;padding:8px 10px;border:1px solid var(--border);border-radius:8px;background:var(--bg-body,rgba(15,23,42,0.02));color:var(--text-muted);max-height:140px;overflow-y:auto;">
                  ${sysMsgs.map((m) => formatiereVorschauTextHtml(m.content)).join('\n---\n')}
                </div>
              </details>
            ` : ''}
          </div>

          <div style="padding:10px 12px;border:1px solid var(--border,#cbd5e1);border-radius:10px;display:flex;flex-direction:column;gap:8px;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <label for="kiVorschauSchwaerzInput" style="font-size:12.5px;font-weight:600;color:var(--text-main);">
                Begriff zusätzlich schwärzen (optional)
              </label>
              <span id="kiVorschauSchwaerzCount" style="font-size:11.5px;color:var(--text-muted);font-variant-numeric:tabular-nums;">${aktiveSchwaerzungen.length} / ${MAX_SCHWAERZUNGEN}</span>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input type="text" id="kiVorschauSchwaerzInput" class="form-input" maxlength="${MAX_SCHWAERZUNG_LEN}" placeholder="Wort oder Name zum Schwärzen (min. 3 Zeichen)…" style="flex:1 1 180px;min-height:40px;font-size:13px;">
              <button type="button" id="kiVorschauAddSchwaerzBtn" class="btn-secondary btn-sm" style="min-height:40px;white-space:nowrap;">Hinzufügen</button>
            </div>
            <div id="kiVorschauSchwaerzFehler" role="status" aria-live="polite" style="font-size:12px;color:var(--danger,#b91c1c);min-height:0;" hidden></div>
            <div id="kiVorschauChips" style="display:flex;gap:6px;flex-wrap:wrap;"></div>
            <div id="kiVorschauRepreviewWrap" hidden>
              <button type="button" id="kiVorschauRepreviewBtn" class="btn-secondary btn-sm" style="min-height:40px;">
                Vorschau mit Schwärzungen aktualisieren
              </button>
            </div>
          </div>

          <div style="font-size:12px;color:var(--text-muted);">${esc(abbruchText)}</div>
        </div>

        <div style="display:flex;justify-content:flex-end;align-items:center;gap:10px;flex-wrap:wrap;padding:12px 16px;border-top:1px solid var(--border,#e2e8f0);background:var(--bg-card-solid,#fff);">
          <button type="button" id="kiVorschauCancelBtn" class="btn-secondary" style="min-height:44px;flex:0 1 auto;">Abbrechen</button>
          <button type="button" id="kiVorschauConfirmBtn" class="btn-primary" style="min-height:44px;flex:0 1 auto;">Geprüft – jetzt an KI senden</button>
        </div>
      </div>
    `;

    modal.hidden = false;
    modal.style.display = 'flex';
    modal.classList.add('open');

    const inputEl = /** @type {HTMLInputElement | null} */ (modal.querySelector('#kiVorschauSchwaerzInput'));
    const addBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauAddSchwaerzBtn'));
    const errEl = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauSchwaerzFehler'));
    const chipsEl = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauChips'));
    const countEl = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauSchwaerzCount'));
    const repreviewWrap = /** @type {HTMLElement | null} */ (modal.querySelector('#kiVorschauRepreviewWrap'));
    const repreviewBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauRepreviewBtn'));
    const confirmBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauConfirmBtn'));
    const cancelBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauCancelBtn'));
    const closeBtn = /** @type {HTMLButtonElement | null} */ (modal.querySelector('#kiVorschauCloseBtn'));

    const initialKey = JSON.stringify([...aktiveSchwaerzungen].sort());
    let settled = false;

    const showErr = (msg) => {
      if (!errEl) return;
      errEl.textContent = msg || '';
      errEl.hidden = !msg;
    };

    const renderChips = () => {
      if (countEl) countEl.textContent = `${aktiveSchwaerzungen.length} / ${MAX_SCHWAERZUNGEN}`;
      const geaendert = JSON.stringify([...aktiveSchwaerzungen].sort()) !== initialKey;
      if (repreviewWrap) repreviewWrap.hidden = !geaendert;
      if (confirmBtn) {
        confirmBtn.disabled = geaendert;
        confirmBtn.title = geaendert ? 'Bitte zuerst die Vorschau mit den neuen Schwärzungen aktualisieren.' : '';
      }
      if (!chipsEl) return;
      chipsEl.innerHTML = aktiveSchwaerzungen.map((term, idx) => (
        `<span style="display:inline-flex;align-items:center;gap:4px;padding:4px 8px;border:1px solid var(--border);border-radius:999px;font-size:12px;background:var(--bg-body,rgba(15,23,42,0.04));color:var(--text-main);">
          <span>${esc(term)}</span>
          <button type="button" data-rm-idx="${idx}" aria-label="Schwärzung entfernen" style="border:none;background:transparent;color:var(--text-muted);cursor:pointer;padding:0 2px;font-size:14px;line-height:1;">×</button>
        </span>`
      )).join('');
      chipsEl.querySelectorAll('[data-rm-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const i = Number(btn.getAttribute('data-rm-idx'));
          if (Number.isInteger(i) && i >= 0 && i < aktiveSchwaerzungen.length) {
            aktiveSchwaerzungen.splice(i, 1);
            showErr('');
            renderChips();
          }
        });
      });
    };

    const onBackdropClick = (/** @type {MouseEvent} */ e) => {
      if (e.target === modal) finish(null);
    };

    const cleanup = () => {
      doc.removeEventListener('keydown', onKeyDown, true);
      modal?.removeEventListener('click', onBackdropClick);
      if (modal) {
        modal.classList.remove('open');
        modal.hidden = true;
        modal.style.display = 'none';
        const restore = modal._prevFocus;
        modal._prevFocus = null;
        try { restore?.focus?.(); } catch {}
      }
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      if (result?.action !== 'repreview') cleanup();
      else {
        doc.removeEventListener('keydown', onKeyDown, true);
        modal?.removeEventListener('click', onBackdropClick);
      }
      resolve(result);
    };

    const onKeyDown = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };

    const addTerm = () => {
      const check = pruefeNachschwaerzung(inputEl?.value || '', aktiveSchwaerzungen);
      if (!check.ok) {
        showErr(check.fehler);
        return;
      }
      aktiveSchwaerzungen.push(check.wert);
      if (inputEl) inputEl.value = '';
      showErr('');
      renderChips();
    };

    addBtn?.addEventListener('click', addTerm);
    inputEl?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addTerm();
      }
    });
    repreviewBtn?.addEventListener('click', () => {
      if (repreviewBtn) repreviewBtn.disabled = true;
      finish({ action: 'repreview', schwaerzungen: [...aktiveSchwaerzungen] });
    });
    confirmBtn?.addEventListener('click', () => {
      if (deps.isSourceEdited?.() === true) {
        finish(null);
        return;
      }
      finish({ action: 'confirm', kennung: vorschau.kennung, schwaerzungen: [...aktiveSchwaerzungen] });
    });
    cancelBtn?.addEventListener('click', () => finish(null));
    closeBtn?.addEventListener('click', () => finish(null));
    modal.addEventListener('click', onBackdropClick);
    doc.addEventListener('keydown', onKeyDown, true);

    renderChips();
    try { confirmBtn?.focus?.(); } catch {}
  });
}

export function schliesseKiVorschauDialog(doc = globalThis.document) {
  const modal = doc?.getElementById?.('kiVorschauModal');
  if (modal) {
    modal.classList.remove('open');
    modal.hidden = true;
    modal.style.display = 'none';
  }
}
