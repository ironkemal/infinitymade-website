/**
 * mail-ki.js — Einheitliche, ruhige Mail-KI-Leiste (Teil B3, O-284).
 *
 * - Nutzt ausschließlich requestKiTask('mail-assist', ...) inkl. Pflichtvorschau (409).
 * - KEIN Sprachdiktat in diesem Modul (Diktat bleibt ausdrückliche Ausnahme in module/diktat.js).
 * - Immer sichtbare Leiste: zeigt bei deaktivierter KI den klaren Grund, Schreiben/Senden läuft frei weiter.
 * - Explizites „Übernehmen“ + 1-Schritt-„Rückgängig“ (feuert input-Event für Compose-Idempotenz).
 * - „Zusammenfassen“ bleibt lesend/kopierbar und überschreibt das Mailfeld nicht.
 * - Stale-Discard bei Kontext-/Patientenwechsel, Textänderung oder Modal-Schließen.
 */

import { getKiConfig, requestKiTask, createKiSourceGuard, schliesseKiVorschauDialog } from './ki-client.js?v=20261227cv2';
import { kiArbeitetText } from './sende-animation.js?v=20261222ki1';

export const MAIL_KI_ENTWURF_HINWEIS = 'KI-Entwurf — bitte vor dem Versand prüfen.';

/**
 * Anlässe für Mails an Patienten (Melih, 27.12.2026): wählen nur die Anweisung, starten nichts.
 * Wortlaut und Zusatz sind Auflagen von legal-de: kein Tag, keine Uhrzeit, kein Grund, keine Unterlagen per E-Mail.
 */
const ANLASS_ZUSATZ = 'Neutraler Betreff, keine Angaben zu Gesundheit, Behandlung, Verordnung oder Krankenkasse, keine Werbung.';
export const PATIENTEN_ANLAESSE = Object.freeze([
  { text: 'Termin abstimmen', anweisung: `Bitte um Rückmeldung zu passenden Zeiten für einen Termin. Keinen Tag, keine Uhrzeit, keinen Behandlungsgrund nennen. ${ANLASS_ZUSATZ}` },
  { text: 'Unterlagen fehlen', anweisung: `Teile der angeschriebenen Person mit, dass uns noch Unterlagen von ihr fehlen. Bitte um Anruf bei uns oder Abgabe in unserer Praxis. Art der Unterlagen nicht nennen und nicht um Zusendung per E-Mail bitten. ${ANLASS_ZUSATZ}` },
  { text: 'Um Rückruf bitten', anweisung: `Bitte die angeschriebene Person freundlich, uns in unserer Praxis zurückzurufen. Keinen Grund nennen. ${ANLASS_ZUSATZ}` },
]);

/** @type {Record<string, { label: string, brauchtText: boolean }>} */
const AKTION_META = {
  schreiben: { label: 'Entwurf schreiben', brauchtText: false },
  verbessern: { label: 'Verbessern', brauchtText: true },
  kuerzen: { label: 'Kürzen', brauchtText: true },
  zusammenfassen: { label: 'Zusammenfassen', brauchtText: true }
};

const ICON_SPARK = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z"/></svg>';

/** @param {unknown} v */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c] || c));
}

/**
 * Bindet die einheitliche Mail-KI-Leiste an ein Mail-Textfeld (und optional Betrefffeld).
 *
 * @param {{
 *   hostEl?: HTMLElement | null,
 *   textEl: HTMLTextAreaElement,
 *   betreffEl?: HTMLInputElement | null,
 *   getKontext?: () => Promise<{ slots?: Array<{ label: string }>, anweisung?: string }> | { slots?: Array<{ label: string }>, anweisung?: string },
 *   getToken: () => Promise<string | null | undefined>,
 *   apiBase?: string,
 *   isOwner?: () => boolean,
 *   getRole?: () => string,
 *   aktionen?: Array<'schreiben' | 'verbessern' | 'kuerzen' | 'zusammenfassen'>,
 *   contextId?: string,
 *   getAnlaesse?: () => readonly { text: string, anweisung: string }[],
 *   onApply?: (info: { aktion: string, text: string, betreff: string | null }) => void,
 *   onOpenSettings?: () => void,
 *   transformText?: (text: string) => string,
 *   deps?: Record<string, any>
 * }} opts
 * @returns {{ refresh: (nextContextId?: string) => Promise<void>, dispose: () => void }}
 */
export function mountMailKi(opts) {
  const noop = { refresh: async () => {}, dispose: () => {} };
  if (!opts || !opts.textEl) return noop;

  const {
    textEl,
    betreffEl = null,
    getKontext = () => ({}),
    getToken,
    apiBase = '/api/ai',
    isOwner,
    getRole,
    aktionen = ['schreiben', 'verbessern', 'kuerzen', 'zusammenfassen'],
    getAnlaesse = () => [],
    onApply = null,
    onOpenSettings = null,
    transformText = (s) => s,
    deps = {}
  } = opts;

  const doc = deps.document || textEl.ownerDocument || globalThis.document;
  if (!doc) return noop;

  const erlaubteAktionen = aktionen.filter((a) => Object.prototype.hasOwnProperty.call(AKTION_META, a));
  if (erlaubteAktionen.length === 0) return noop;

  const root = doc.createElement('section');
  root.className = 'mail-ki-leiste';
  root.setAttribute('aria-label', 'E-Mail-Assistent (KI)');
  root.style.cssText = 'margin:0 0 10px 0;padding:10px 12px;border:1px solid var(--border,#cbd5e1);border-radius:10px;background:var(--bg-card-solid,#fff);color:var(--text-main,#0f172a);display:flex;flex-direction:column;gap:8px;';

  if (opts.hostEl) {
    opts.hostEl.innerHTML = '';
    opts.hostEl.appendChild(root);
  } else if (textEl.parentNode) {
    textEl.parentNode.insertBefore(root, textEl);
  } else {
    return noop;
  }

  root.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
      <span style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--text-main);">
        ${ICON_SPARK}
        <span>E-Mail-Assistent (KI)</span>
      </span>
      <span data-mk-badge style="font-size:11.5px;font-weight:600;padding:2px 8px;border-radius:999px;border:1px solid var(--border);color:var(--text-muted);">Wird geprüft…</span>
    </div>
    <div data-mk-actions style="display:flex;gap:6px;flex-wrap:wrap;">
      ${erlaubteAktionen.map((a) => `<button type="button" class="btn-secondary btn-sm" data-mk-action="${a}" disabled style="min-height:36px;font-size:12.5px;padding:6px 10px;">${esc(AKTION_META[a].label)}</button>`).join('')}
    </div>
    <div data-mk-anlaesse role="group" aria-label="Anlass der E-Mail" hidden style="display:none;gap:6px;flex-wrap:wrap;"></div>
    <div data-mk-prompt-wrap hidden style="display:none;gap:6px;flex-wrap:wrap;align-items:center;">
      <input type="text" data-mk-prompt class="form-input" maxlength="500" placeholder="Kurz beschreiben, was die E-Mail enthalten soll…" aria-label="Anweisung für den KI-Entwurf" style="flex:1 1 190px;min-height:38px;font-size:13px;">
      <button type="button" data-mk-prompt-go class="btn-primary btn-sm" style="min-height:38px;white-space:nowrap;">Vorschau laden</button>
    </div>
    <div data-mk-status role="status" aria-live="polite" style="display:none;font-size:12px;color:var(--text-muted);line-height:1.45;" hidden></div>
    <div data-mk-result hidden style="display:none;padding:10px 12px;border:1px solid var(--border);border-radius:8px;background:var(--bg-body,rgba(15,23,42,0.03));flex-direction:column;gap:8px;"></div>
    <div data-mk-undo-bar hidden style="display:none;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:6px 10px;border:1px solid var(--border);border-radius:8px;font-size:12px;color:var(--text-main);">
      <span>${esc(MAIL_KI_ENTWURF_HINWEIS)}</span>
      <button type="button" data-mk-undo-btn class="btn-ghost btn-sm" style="min-height:34px;font-size:12px;">Rückgängig</button>
    </div>
  `;

  const badgeEl = /** @type {HTMLElement | null} */ (root.querySelector('[data-mk-badge]'));
  const actionBtns = /** @type {HTMLButtonElement[]} */ ([...root.querySelectorAll('[data-mk-action]')]);
  const promptWrap = /** @type {HTMLElement | null} */ (root.querySelector('[data-mk-prompt-wrap]'));
  const promptInput = /** @type {HTMLInputElement | null} */ (root.querySelector('[data-mk-prompt]'));
  const promptGoBtn = /** @type {HTMLButtonElement | null} */ (root.querySelector('[data-mk-prompt-go]'));
  const statusEl = /** @type {HTMLElement | null} */ (root.querySelector('[data-mk-status]'));
  const resultEl = /** @type {HTMLElement | null} */ (root.querySelector('[data-mk-result]'));
  const undoBar = /** @type {HTMLElement | null} */ (root.querySelector('[data-mk-undo-bar]'));
  const undoBtn = /** @type {HTMLButtonElement | null} */ (root.querySelector('[data-mk-undo-btn]'));

  const anlassEl = /** @type {HTMLElement | null} */ (root.querySelector('[data-mk-anlaesse]'));

  /** @type {{ text: string, anweisung: string } | null} */
  let anlass = null;
  let disposed = false;
  let activeContextId = String(opts.contextId || '');
  let runSeq = 0;
  let configSeq = 0;
  let mailKiAktiv = false;
  let busy = false;
  /** @type {{ text: string, betreff: string | null } | null} */
  let undoSnapshot = null;

  const kiDeps = () => ({
    ...deps,
    apiBase,
    getToken,
    isOwner,
    getRole
  });

  /** @param {HTMLElement | null} el @param {boolean} show @param {string} [mode] */
  const setVis = (el, show, mode = 'flex') => {
    if (!el) return;
    el.hidden = !show;
    el.style.display = show ? mode : 'none';
  };

  const setStatus = (msg, { fehler = false, zeigeEinstellungen = false } = {}) => {
    if (!statusEl) return;
    statusEl.innerHTML = '';
    if (!msg) {
      setVis(statusEl, false, 'block');
      return;
    }
    statusEl.style.color = fehler ? 'var(--danger,#b91c1c)' : 'var(--text-muted)';
    const span = doc.createElement('span');
    span.textContent = msg;
    statusEl.appendChild(span);
    if (zeigeEinstellungen && typeof onOpenSettings === 'function') {
      const sp = doc.createTextNode(' ');
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'btn-ghost btn-sm';
      btn.style.cssText = 'font-size:12px;padding:2px 8px;min-height:30px;text-decoration:underline;';
      btn.textContent = 'KI-Einstellungen';
      btn.addEventListener('click', () => onOpenSettings());
      statusEl.appendChild(sp);
      statusEl.appendChild(btn);
    }
    setVis(statusEl, true, 'block');
  };

  const clearResult = () => {
    if (resultEl) {
      resultEl.innerHTML = '';
      setVis(resultEl, false, 'flex');
    }
  };

  const clearUndo = () => {
    undoSnapshot = null;
    setVis(undoBar, false, 'flex');
  };

  const updateButtonStates = () => {
    for (const btn of actionBtns) {
      btn.disabled = !mailKiAktiv || busy;
    }
    if (promptGoBtn) promptGoBtn.disabled = !mailKiAktiv || busy;
    zeichneAnlaesse();
  };

  /** @param {{ text: string, anweisung: string } | null} neu */
  const setzeAnlass = (neu) => {
    anlass = neu;
    if (promptInput) {
      // Der Server nimmt höchstens 500 Zeichen Anweisung: Platz für den festen Teil abziehen, nichts still abschneiden.
      promptInput.maxLength = neu ? 499 - neu.anweisung.length : 500;
      promptInput.value = promptInput.value.slice(0, promptInput.maxLength);
      promptInput.placeholder = neu ? 'Ergänzen, wenn nötig …' : 'Kurz beschreiben, was die E-Mail enthalten soll…';
    }
    zeichneAnlaesse();
  };

  /** Nur bei bereiter KI und nur, wo der Aufrufer Anlässe nennt. Ein Klick wählt die Anweisung, gestartet wird von Hand. */
  const zeichneAnlaesse = () => {
    if (!anlassEl) return;
    const liste = mailKiAktiv ? getAnlaesse() : [];
    if (anlassEl.childElementCount !== liste.length) {
      anlassEl.innerHTML = liste.map((a, i) => `<button type="button" class="btn-ghost btn-sm" data-mk-anlass="${i}" style="min-height:36px;font-size:12.5px;padding:6px 12px;border:1px solid var(--border);border-radius:999px;">${esc(a.text)}</button>`).join('');
    }
    anlassEl.querySelectorAll('button').forEach((b, i) => {
      const an = liste[i] === anlass;
      b.disabled = busy;
      b.setAttribute('aria-pressed', String(an));
      b.style.borderColor = an ? 'var(--primary)' : 'var(--border)';
    });
    setVis(anlassEl, liste.length > 0, 'flex');
  };

  anlassEl?.addEventListener('click', (e) => {
    const knopf = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-mk-anlass]'));
    const neu = knopf && getAnlaesse()[Number(knopf.dataset.mkAnlass)];
    if (!neu || busy || !mailKiAktiv || !promptInput) return;
    setzeAnlass(anlass === neu ? null : neu);
    setVis(promptWrap, true, 'flex');
    setStatus('');
    promptInput.focus();
  });

  const invalidateState = () => {
    runSeq++;
    busy = false;
    schliesseKiVorschauDialog(doc);
    clearResult();
    clearUndo();
    setVis(promptWrap, false, 'flex');
    if (promptInput) promptInput.value = '';
    setzeAnlass(null);
    updateButtonStates();
  };

  /** @param {string} nextText @param {string | null} nextBetreff @param {{ erzwingeBetreff?: boolean }} [o] */
  const setzeFeldwerte = (nextText, nextBetreff, { erzwingeBetreff = false } = {}) => {
    textEl.value = nextText;
    textEl.dispatchEvent(new Event('input', { bubbles: true }));
    if (betreffEl && typeof nextBetreff === 'string' && (erzwingeBetreff || nextBetreff.trim())) {
      betreffEl.value = nextBetreff;
      betreffEl.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };

  /**
   * @param {'schreiben' | 'verbessern' | 'kuerzen' | 'zusammenfassen'} aktion
   * @param {string} [anweisungOverride]
   */
  async function starteAktion(aktion, anweisungOverride = '') {
    if (disposed || !mailKiAktiv || busy) return;
    const aktText = String(textEl.value || '').trim();
    const aktBetreff = betreffEl ? String(betreffEl.value || '').trim() : '';
    const eigene = String(anweisungOverride || promptInput?.value || '').trim();
    const anweisung = aktion === 'schreiben' && anlass ? [anlass.anweisung, eigene].filter(Boolean).join(' ') : eigene;

    if (AKTION_META[aktion].brauchtText && !aktText) {
      setStatus(`Bitte zuerst einen Text eingeben, um „${AKTION_META[aktion].label}“ zu nutzen.`, { fehler: true });
      return;
    }
    if (aktion === 'schreiben' && !anweisung && !aktText) {
      setVis(promptWrap, true, 'flex');
      try { promptInput?.focus?.(); } catch {}
      setStatus('Bitte kurz beschreiben, was die E-Mail enthalten soll.', { fehler: true });
      return;
    }

    const myRun = ++runSeq;
    const myCtx = activeContextId;
    busy = true;
    clearResult();
    updateButtonStates();
    setStatus('Vorschau wird vorbereitet …');

    const guard = createKiSourceGuard(
      betreffEl ? [textEl, betreffEl] : [textEl],
      () => [textEl.value, betreffEl ? betreffEl.value : '', activeContextId]
    );

    try {
      const kontext = (await Promise.resolve(getKontext())) || {};
      if (disposed || runSeq !== myRun || activeContextId !== myCtx) return;

      /** @type {Record<string, unknown>} */
      const payload = { aktion };
      if (aktText) payload.text = aktText.slice(0, 5000);
      if (aktBetreff) payload.betreff = aktBetreff.slice(0, 200);
      const finalAnweisung = (anweisung || kontext.anweisung || '').trim();
      if (finalAnweisung) payload.anweisung = finalAnweisung.slice(0, 500);
      if (Array.isArray(kontext.slots)) payload.slots = kontext.slots;

      const res = await (deps.requestKiTask || requestKiTask)('mail-assist', payload, {
        ...kiDeps(),
        fokusZurueck: actionBtns.find((b) => b.dataset.mkAction === aktion) || null,
        onKiGesendet: () => { if (!disposed && runSeq === myRun) setStatus(kiArbeitetText(aktion)); },
        isSourceEdited: () => disposed || runSeq !== myRun || activeContextId !== myCtx || guard.isSourceEdited()
      });

      if (disposed || runSeq !== myRun || activeContextId !== myCtx) return;
      if (guard.isSourceEdited()) {
        setStatus('Sie haben den Text inzwischen geändert. Der KI-Vorschlag wurde deshalb verworfen.');
        return;
      }

      setStatus('');
      if (aktion === 'zusammenfassen' && Array.isArray(res.punkte)) {
        renderZusammenfassung(res.punkte);
      } else {
        const finalText = transformText(String(res.text || ''));
        const finalBetreff = typeof res.betreff === 'string' && res.betreff.trim() ? res.betreff.trim() : null;
        renderEntwurf({ aktion, text: finalText, betreff: finalBetreff });
      }
    } catch (/** @type {any} */ err) {
      if (disposed || runSeq !== myRun || activeContextId !== myCtx) return;
      if (err?.canceled) {
        setStatus('Abgebrochen. Es wurden keine Daten an den KI-Dienst übertragen.');
      } else {
        setStatus(err?.message || 'KI-Assistent derzeit nicht verfügbar. Manuelles Schreiben bleibt möglich.', { fehler: true });
      }
    } finally {
      guard.dispose();
      if (runSeq === myRun) {
        busy = false;
        updateButtonStates();
      }
    }
  }

  /** Rollt das Ergebnis auf, sobald das Häkchen im Sendefenster ausblendet. */
  const zeigeErgebnis = () => {
    setVis(resultEl, true, 'flex');
    if (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
    const fenster = doc.getElementById('kiVorschauModal');
    resultEl?.animate?.(
      [{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }, { opacity: 1, clipPath: 'inset(0 0 0 0)' }],
      { duration: 480, delay: fenster && !fenster.hidden ? 760 : 0, easing: 'cubic-bezier(.16,1,.3,1)', fill: 'backwards' }
    );
  };

  /** @param {string[]} punkte */
  function renderZusammenfassung(punkte) {
    if (!resultEl) return;
    const copyText = punkte.map((p) => `- ${p}`).join('\n');
    resultEl.innerHTML = `
      <div style="font-size:12px;font-weight:600;color:var(--text-main);">${esc(MAIL_KI_ENTWURF_HINWEIS)}</div>
      <ul style="margin:0;padding-left:18px;font-size:13px;line-height:1.5;color:var(--text-main);">
        ${punkte.map((p) => `<li>${esc(p)}</li>`).join('')}
      </ul>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
        <button type="button" data-mk-copy class="btn-secondary btn-sm" style="min-height:36px;">Zusammenfassung kopieren</button>
        <button type="button" data-mk-dismiss class="btn-ghost btn-sm" style="min-height:36px;">Schließen</button>
      </div>
    `;
    zeigeErgebnis();
    resultEl.querySelector('[data-mk-copy]')?.addEventListener('click', async () => {
      try {
        await globalThis.navigator?.clipboard?.writeText(copyText);
        setStatus('Zusammenfassung in die Zwischenablage kopiert.');
      } catch {
        setStatus('Kopieren nicht möglich — Text bitte direkt markieren.', { fehler: true });
      }
    });
    resultEl.querySelector('[data-mk-dismiss]')?.addEventListener('click', () => clearResult());
  }

  /** @param {{ aktion: string, text: string, betreff: string | null }} entwurf */
  function renderEntwurf(entwurf) {
    if (!resultEl) return;
    resultEl.innerHTML = `
      <div style="font-size:12px;font-weight:600;color:var(--text-main);">${esc(MAIL_KI_ENTWURF_HINWEIS)}</div>
      ${entwurf.betreff && betreffEl ? `<div style="font-size:12.5px;color:var(--text-muted);"><strong>Betreff:</strong> <span style="color:var(--text-main);">${esc(entwurf.betreff)}</span></div>` : ''}
      <div style="white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.5;color:var(--text-main);max-height:180px;overflow-y:auto;">${esc(entwurf.text)}</div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end;">
        <button type="button" data-mk-dismiss class="btn-ghost btn-sm" style="min-height:36px;">Verwerfen</button>
        <button type="button" data-mk-apply class="btn-primary btn-sm" style="min-height:36px;">Übernehmen</button>
      </div>
    `;
    zeigeErgebnis();
    resultEl.querySelector('[data-mk-dismiss]')?.addEventListener('click', () => clearResult());
    resultEl.querySelector('[data-mk-apply]')?.addEventListener('click', () => {
      undoSnapshot = {
        text: textEl.value,
        betreff: betreffEl ? betreffEl.value : null
      };
      setzeFeldwerte(entwurf.text, entwurf.betreff);
      clearResult();
      setVis(promptWrap, false, 'flex');
      setVis(undoBar, true, 'flex');
      onApply?.(entwurf);
    });
  }

  undoBtn?.addEventListener('click', () => {
    if (!undoSnapshot) return;
    const snap = undoSnapshot;
    clearUndo();
    setzeFeldwerte(snap.text, snap.betreff, { erzwingeBetreff: true });
    setStatus('Vorheriger Text wurde wiederhergestellt.');
  });

  for (const btn of actionBtns) {
    btn.addEventListener('click', () => {
      const aktion = /** @type {'schreiben' | 'verbessern' | 'kuerzen' | 'zusammenfassen'} */ (btn.dataset.mkAction);
      if (aktion === 'schreiben') {
        if (promptWrap && promptWrap.hidden) {
          setVis(promptWrap, true, 'flex');
          try { promptInput?.focus?.(); } catch {}
          return;
        }
        starteAktion('schreiben');
        return;
      }
      setVis(promptWrap, false, 'flex');
      starteAktion(aktion);
    });
  }

  promptGoBtn?.addEventListener('click', () => starteAktion('schreiben'));
  promptInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      starteAktion('schreiben');
    }
  });

  // Modal-Close-Beobachter: Dashboard-Modals nutzen hidden/display:none/.hidden (nie .open).
  // Wenn das Host-Element aus dem DOM entfernt wurde (z. B. #htmlModal neu gerendert), räumt der Observer sich selbst auf.
  /** @type {MutationObserver | null} */
  let modalObserver = null;
  const parentModal = typeof textEl.closest === 'function' ? textEl.closest('.modal-overlay') : null;
  if (parentModal && typeof globalThis.MutationObserver === 'function') {
    modalObserver = new MutationObserver(() => {
      if (!root.isConnected) { dispose(); return; }
      const geschlossen = parentModal.hidden || parentModal.style.display === 'none' || parentModal.classList.contains('hidden');
      if (geschlossen) invalidateState();
    });
    modalObserver.observe(parentModal, { attributes: true, attributeFilter: ['class', 'hidden', 'style'] });
  }

  /** @param {string} [nextContextId] */
  async function refresh(nextContextId) {
    if (disposed) return;
    if (nextContextId !== undefined && String(nextContextId) !== activeContextId) {
      activeContextId = String(nextContextId);
      invalidateState();
    }
    const myCfgSeq = ++configSeq;
    try {
      const cfg = await (deps.getKiConfig || getKiConfig)(kiDeps());
      if (disposed || configSeq !== myCfgSeq) return;
      mailKiAktiv = cfg.effective === true && (cfg.capabilities?.mailAssist === true || cfg.capabilities?.mailDraft === true);
      if (badgeEl) {
        badgeEl.textContent = mailKiAktiv ? 'Mit Pflichtvorschau bereit' : 'Deaktiviert';
        badgeEl.style.color = mailKiAktiv ? 'var(--success,#15803d)' : 'var(--text-muted)';
      }
      if (!mailKiAktiv) {
        setStatus(
          `${cfg.disabledReasonText || 'E-Mail-KI ist derzeit ausgeschaltet.'} Manuelles Schreiben und Senden bleiben verfügbar.`,
          { fehler: false, zeigeEinstellungen: true }
        );
      } else {
        setStatus('');
      }
    } catch {
      if (disposed || configSeq !== myCfgSeq) return;
      mailKiAktiv = false;
      if (badgeEl) {
        badgeEl.textContent = 'Nicht erreichbar';
        badgeEl.style.color = 'var(--text-muted)';
      }
      setStatus('E-Mail-KI ist derzeit nicht erreichbar. Manuelles Schreiben und Senden bleiben verfügbar.');
    }
    updateButtonStates();
  }

  const dispose = () => {
    disposed = true;
    runSeq++;
    configSeq++;
    schliesseKiVorschauDialog(doc);
    clearUndo();
    modalObserver?.disconnect();
    modalObserver = null;
    root.remove();
  };

  refresh();
  return { refresh, dispose };
}

/**
 * Kompakter Einstieg für den Mail-Compose-Dialog (#emailComposeModal) ohne Wachstum in dashboard.js.
 * @param {{
 *   getToken: () => Promise<string | null | undefined>,
 *   apiBase?: string,
 *   isOwner?: () => boolean,
 *   getRole?: () => string,
 *   onOpenSettings?: () => void,
 *   getAnlaesse?: () => readonly { text: string, anweisung: string }[]
 * }} opts
 */
export function mountComposeMailKi(opts) {
  const doc = globalThis.document;
  const textEl = /** @type {HTMLTextAreaElement | null} */ (doc?.getElementById('composeBody'));
  const betreffEl = /** @type {HTMLInputElement | null} */ (doc?.getElementById('composeSubject'));
  if (!textEl) return { refresh: async () => {}, dispose: () => {} };
  const wrap = textEl.closest('.compose-body-wrap') || textEl.parentElement;
  let host = doc?.getElementById('composeMailKiHost');
  if (!host && wrap?.parentElement) {
    host = doc.createElement('div');
    host.id = 'composeMailKiHost';
    wrap.parentElement.insertBefore(host, wrap);
  }
  return mountMailKi({
    hostEl: host,
    textEl,
    betreffEl,
    aktionen: ['schreiben', 'verbessern', 'kuerzen', 'zusammenfassen'],
    ...opts
  });
}
