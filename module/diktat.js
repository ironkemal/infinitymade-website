/**
// Diktat / Spracheingabe Modul für Mail-Assistent (K5 / M4).
//
// Web Speech API ist KESINLIKLE YASAK (DSGVO / O-237).
// Ablauf: MediaRecorder -> POST /api/ai/transkribieren -> Azure Audio -> Plain text in Textarea.
//
// Zweiter Weg seit 24.12.2026 (nur Praxis-Box, `diktat_lokal`): dieselbe Anfrage, aber als WAV und an den
// Diktat-Dienst auf dem Server der Praxis — kein Cloud-Dienst, auch nicht ersatzweise (legal-de, guvenlik).
// Nur auf diesem Weg gibt es das Mikrofon auch an Behandlungsnotizen.
*/
import { wandleInWav } from './diktat-wav.js?v=20261224dl1';

export const DIKTAT_LEGAL_NOTICE = 'Ausnahme ohne vorherige Text-Vorschau: Ihre Sprache wird zur Umschrift direkt an Microsoft Azure (EU, Schweden) übertragen und von Praxura nicht gespeichert. Bitte keine Patientennamen, Diagnosen oder sensiblen Personendaten diktieren.';
const DIKTAT_BUTTON_HINWEIS = 'Sprachdiktat starten (Ausnahme ohne Text-Vorschau, Audio direkt an Azure EU — keine Namen oder Diagnosen diktieren)';

export const DIKTAT_LOKAL_HINWEIS = 'Ihre Sprache wird auf dem Praxura-Server Ihrer Praxis in Text umgewandelt; die Aufnahme wird danach nicht aufbewahrt. Der Text kann Fehler enthalten – bitte vor dem Speichern prüfen. Bitte nur selbst diktieren, keine Gespräche mit Patienten aufnehmen.';
const DIKTAT_LOKAL_MAIL_ZUSATZ = ' Nutzen Sie danach die E-Mail-KI, prüfen Sie in deren Vorschau Namen und Diagnosen.';
/** Fremde Stimmen im Hintergrund wären eine Gesprächsaufnahme (§ 201 StGB). */
const DIKTAT_LOKAL_NOTIZ_ZUSATZ = ' Bitte erst nach der Behandlung und außer Hörweite anderer Personen diktieren.';
const DIKTAT_LOKAL_BUTTON_HINWEIS = 'Sprachdiktat starten (wird auf dem Praxura-Server Ihrer Praxis umgewandelt)';
/** Feste Texte je Fehlercode des lokalen Wegs; alles andere bekommt die allgemeine Meldung. @type {Record<string, string>} */
const LOKAL_FEHLER = {
  DIKTAT_LOKAL_BESETZT: 'Gerade laufen mehrere Diktate. Bitte in einer Minute noch einmal versuchen.',
  DIKTAT_LOKAL_NICHT_BEREIT: 'Das Sprachdiktat auf Ihrem Praxis-Server antwortet gerade nicht. Bitte tippen Sie den Text.',
  AI_TASK_GESPERRT: 'Das Sprachdiktat ist in den Praxiseinstellungen ausgeschaltet.'
};

export const MIME_CANDIDATES = Object.freeze([
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/ogg;codecs=opus',
  'audio/ogg',
  'audio/mp4'
]);

/**
 * Wählt den besten unterstützten MIME-Typ für MediaRecorder.
 * Rein und testbar.
 *
 * @param {Function} [isTypeSupportedFn]
 * @returns {string}
 */
export function getPreferredMimeType(isTypeSupportedFn) {
  const check = typeof isTypeSupportedFn === 'function'
    ? isTypeSupportedFn
    : (typeof globalThis !== 'undefined' && typeof globalThis.MediaRecorder?.isTypeSupported === 'function'
        ? globalThis.MediaRecorder.isTypeSupported.bind(globalThis.MediaRecorder)
        : null);

  if (typeof check === 'function') {
    for (const mime of MIME_CANDIDATES) {
      try {
        if (check(mime)) return mime;
      } catch {}
    }
  }
  return 'audio/webm';
}

/**
 * Formatiert Sekunden als M:SS.
 * Rein und testbar.
 *
 * @param {number} totalSeconds
 * @returns {string}
 */
export function formatDuration(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

/**
 * Fügt Text an der aktuellen Cursorposition ein.
 * Gibt den neuen Text und den Auswahlbereich zurück, damit der eingefügte Teil markiert bleibt.
 * Rein und testbar.
 *
 * @param {string} originalText
 * @param {number|undefined} selectionStart
 * @param {number|undefined} selectionEnd
 * @param {string} textToInsert
 * @returns {{newText: string, selectionStart: number, selectionEnd: number}}
 */
export function insertTextAtCursor(originalText = '', selectionStart, selectionEnd, textToInsert = '') {
  const text = String(originalText || '');
  const insert = String(textToInsert || '');
  const len = text.length;

  let start = typeof selectionStart === 'number' && Number.isFinite(selectionStart) ? selectionStart : len;
  let end = typeof selectionEnd === 'number' && Number.isFinite(selectionEnd) ? selectionEnd : start;

  if (start < 0) start = 0;
  if (start > len) start = len;
  if (end < start) end = start;
  if (end > len) end = len;

  const newText = text.slice(0, start) + insert + text.slice(end);
  const newStart = start;
  const newEnd = start + insert.length;

  return {
    newText,
    selectionStart: newStart,
    selectionEnd: newEnd
  };
}

const MIC_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>';
const STOP_SVG = '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="2"/></svg>';

/**
 * Verbindet ein Textarea mit dem Praxura-Diktat-Assistenten.
 *
 * @param {HTMLTextAreaElement} textarea
 * @param {Object} [options]
 * @returns {Object|null}
 */
export function attachDiktat(textarea, options = {}) {
  if (!textarea || typeof textarea !== 'object') return null;
  if (textarea._diktatAttached) {
    // Einstellung geändert (ein/aus, lokal/Cloud)? Dann neu aufbauen, sonst zeigt der Knopf einen falschen Hinweis.
    const alt = textarea._diktatController;
    const gleich = !alt?.stand || options.diktat_verfuegbar === undefined
      || (alt.stand.verfuegbar === (options.diktat_verfuegbar !== false) && alt.stand.lokal === (options.diktat_lokal === true));
    if (gleich) return alt || null;
    alt.dispose();
  }

  const doc = textarea.ownerDocument || globalThis.document;
  if (!doc) return null;

  const diktatVerfuegbar = options.diktat_verfuegbar !== false;
  const lokal = options.diktat_lokal === true;
  const buttonHinweis = lokal ? DIKTAT_LOKAL_BUTTON_HINWEIS : DIKTAT_BUTTON_HINWEIS;
  const hinweisText = lokal ? DIKTAT_LOKAL_HINWEIS + (options.mailFeld ? DIKTAT_LOKAL_MAIL_ZUSATZ : options.notizFeld ? DIKTAT_LOKAL_NOTIZ_ZUSATZ : '') : DIKTAT_LEGAL_NOTICE;
  /** Wohin der Text gehört (z. B. Patient). Ändert sich das während des Diktats, wird der Text verworfen. */
  const zielSchluessel = typeof options.zielSchluessel === 'function' ? options.zielSchluessel : () => '';
  const getToken = options.getToken || (async () => null);
  const apiBase = options.apiBase || '/api/ai';

  // Wrapper aufbauen
  let wrapper = textarea.closest('.diktat-wrap');
  if (!wrapper) {
    wrapper = doc.createElement('div');
    wrapper.className = 'diktat-wrap';
    textarea.parentNode.insertBefore(wrapper, textarea);
    wrapper.appendChild(textarea);
  }

  textarea.classList.add('diktat-textarea');

  // Controls container
  const controls = doc.createElement('div');
  controls.className = 'diktat-controls';

  // Status overlay (Timer, Pegel, Text)
  const statusOverlay = doc.createElement('div');
  statusOverlay.className = 'diktat-status';
  statusOverlay.hidden = true;

  const timerEl = doc.createElement('span');
  timerEl.className = 'diktat-timer';
  timerEl.textContent = '0:00';

  const levelWrap = doc.createElement('div');
  levelWrap.className = 'diktat-level';
  const levelBar = doc.createElement('div');
  levelBar.className = 'diktat-level-bar';
  levelWrap.appendChild(levelBar);

  const statusText = doc.createElement('span');
  statusText.className = 'diktat-status-text';

  statusOverlay.appendChild(timerEl);
  statusOverlay.appendChild(levelWrap);
  statusOverlay.appendChild(statusText);

  // 44x44 Button (dauerhafter Hinweis auf Diktat-Ausnahme per title & aria-label, legal-de)
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.className = 'diktat-btn';
  btn.setAttribute('aria-label', buttonHinweis);
  btn.title = buttonHinweis;
  btn.innerHTML = MIC_SVG;

  // DSGVO-Hinweis (bei jedem Aufnahmestart sichtbar, nicht dauerhaft über localStorage unterdrückbar)
  const notice = doc.createElement('div');
  notice.className = 'diktat-notice';
  notice.setAttribute('role', 'note');
  notice.hidden = true;
  notice.innerHTML = `<span class="diktat-notice-text">${hinweisText}</span><button type="button" class="diktat-notice-close" aria-label="Hinweis für jetzt ausblenden">×</button>`;

  // Angeglichene Fachwörter (nur lokaler Weg) — jede Änderung am gehörten Text ist sichtbar (legal-de)
  const korrekturEl = doc.createElement('div');
  korrekturEl.className = 'diktat-notice diktat-korrekturen';
  korrekturEl.setAttribute('role', 'status');
  korrekturEl.hidden = true;

  controls.appendChild(statusOverlay);
  controls.appendChild(btn);
  wrapper.appendChild(controls);
  wrapper.appendChild(notice);
  wrapper.appendChild(korrekturEl);

  const closeNotice = () => {
    notice.hidden = true;
  };

  notice.querySelector('.diktat-notice-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    closeNotice();
  });

  // Falls diktat_verfuegbar false ist, Button gar nicht anzeigen
  if (!diktatVerfuegbar) {
    controls.style.display = 'none';
    notice.hidden = true;
  }

  // Zustand
  let isRecording = false;
  let isProcessing = false;
  /** Zählt Aufnahmen und Abbrüche: ein abgebrochener Lauf sendet nichts mehr und fügt nichts mehr ein. */
  let lauf = 0;
  /** @type {AbortController|null} */
  let anfrage = null;
  let mediaRecorder = null;
  let stream = null;
  let audioContext = null;
  let analyser = null;
  let animId = null;
  let timerInterval = null;
  let seconds = 0;
  let chunks = [];

  // Berechtigungs-/Kontextprüfung
  const isSecure = globalThis.isSecureContext !== false;
  const hasMedia = typeof globalThis.navigator !== 'undefined' && Boolean(globalThis.navigator.mediaDevices?.getUserMedia);

  function setUnavailable(reason = 'Diktat nicht verfügbar') {
    btn.disabled = true;
    btn.classList.add('is-unavailable');
    btn.title = reason;
  }

  if (!isSecure || !hasMedia) {
    setUnavailable('Diktat nicht verfügbar (HTTPS oder Mikrofonunterstützung fehlt)');
  }

  function resetToIdle() {
    isRecording = false;
    isProcessing = false;
    btn.disabled = false;
    btn.classList.remove('is-recording', 'is-processing');
    btn.setAttribute('aria-label', buttonHinweis);
    btn.title = buttonHinweis;
    btn.innerHTML = MIC_SVG;
    statusOverlay.hidden = true;
    statusText.textContent = '';
    levelBar.style.transform = 'scaleY(0)';
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    seconds = 0;
    chunks = [];
  }

  function cleanupMedia() {
    if (stream) {
      try {
        stream.getTracks().forEach((track) => track.stop());
      } catch {}
      stream = null;
    }
    if (audioContext) {
      try { audioContext.close().catch(() => {}); } catch {}
      audioContext = null;
      analyser = null;
    }
  }

  function cancelRecording() {
    if (!isRecording && !isProcessing) return;
    lauf++;
    anfrage?.abort();
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch {}
    }
    cleanupMedia();
    resetToIdle();
  }

  // Panel-Schließung beobachten (Modal hidden oder Panel-Wechsel)
  const panelOrModal = textarea.closest('.panel, .modal-overlay');
  let observer = null;
  if (panelOrModal && typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver(() => {
      const isHidden = panelOrModal.hidden || panelOrModal.style.display === 'none' || panelOrModal.classList.contains('hidden');
      if (isHidden && (isRecording || isProcessing)) {
        cancelRecording();
      }
    });
    observer.observe(panelOrModal, { attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
  }

  async function startRecording() {
    if (isRecording || isProcessing || textarea.disabled || textarea.readOnly) return;

    // Diktat-Ausnahmehinweis bei jedem Aufnahmestart einblenden (kein dauerhaftes Unterdrücken per localStorage).
    notice.hidden = false;
    korrekturEl.hidden = true;
    const ziel = zielSchluessel();

    try {
      stream = await globalThis.navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      setUnavailable('Diktat nicht verfügbar (Mikrofon-Zugriff verweigert)');
      return;
    }

    isRecording = true;
    const meinLauf = ++lauf;
    chunks = [];
    seconds = 0;

    btn.classList.add('is-recording');
    btn.setAttribute('aria-label', 'Diktat beenden');
    btn.title = 'Diktat beenden';
    btn.innerHTML = STOP_SVG;

    statusOverlay.hidden = false;
    statusText.textContent = '';
    timerEl.textContent = '0:00';

    // AudioContext Pegelmesser
    try {
      const AudioCtx = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (AudioCtx) {
        audioContext = new AudioCtx();
        const source = audioContext.createMediaStreamSource(stream);
        analyser = audioContext.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const updateLevel = () => {
          if (!isRecording) return;
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
          const avg = sum / dataArray.length;
          const scale = Math.min(1, Math.max(0.08, avg / 128));
          levelBar.style.transform = `scaleY(${scale.toFixed(2)})`;
          animId = requestAnimationFrame(updateLevel);
        };
        updateLevel();
      }
    } catch {}

    // MediaRecorder
    const mimeType = getPreferredMimeType();
    try {
      mediaRecorder = new MediaRecorder(stream, { mimeType });
    } catch {
      mediaRecorder = new MediaRecorder(stream);
    }

    mediaRecorder.ondataavailable = (e) => {
      if (meinLauf === lauf && e.data && e.data.size > 0) chunks.push(e.data);
    };

    mediaRecorder.onstop = async () => {
      if (meinLauf !== lauf) return; // abgebrochen: cancelRecording hat schon aufgeräumt
      const recordedSeconds = seconds;
      cleanupMedia();

      isProcessing = true;
      btn.disabled = true;
      btn.classList.remove('is-recording');
      btn.classList.add('is-processing');
      statusText.textContent = 'Wird umgeschrieben…';
      levelBar.style.transform = 'scaleY(0)';

      let audioBlob = null;
      try {
        audioBlob = new Blob(chunks, { type: mimeType });
      } catch {
        audioBlob = null;
      }
      chunks = []; // Ses Blob'u hemen bırakılır

      if (!audioBlob || audioBlob.size === 0) {
        resetToIdle();
        return;
      }

      let fehlerGrund = null;
      try {
        let typ = mimeType;
        if (lokal) {
          audioBlob = await wandleInWav(audioBlob);
          typ = 'audio/wav';
        }
        if (meinLauf !== lauf) return;
        anfrage = typeof AbortController === 'function' ? new AbortController() : null;
        const token = await getToken();
        if (!token) {
          fehlerGrund = 'Keine gültige Sitzung für das Diktat vorhanden.';
          throw new Error(fehlerGrund);
        }

        const res = await (options.fetchImpl || globalThis.fetch)(`${apiBase}/transkribieren`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': typ,
            'X-Audio-Duration': String(recordedSeconds)
          },
          body: audioBlob,
          ...(anfrage ? { signal: anfrage.signal } : {})
        });

        audioBlob = null; // Blob sofort freigeben

        if (!res.ok) {
          const code = lokal ? (await res.json().catch(() => null))?.code : null;
          fehlerGrund = res.status === 413
            ? 'Audiodatei zu groß (max. 10 MB / 3 Min.).'
            : (code && Object.hasOwn(LOKAL_FEHLER, code) ? LOKAL_FEHLER[code] : 'Diktat derzeit nicht verfügbar.');
          throw new Error(fehlerGrund);
        }

        const data = await res.json();
        const text = data?.text;
        // Wird das Feld gerade gespeichert (gesperrt), kurz warten: der Text soll nicht verloren gehen.
        for (let i = 0; i < 40 && textarea.disabled && meinLauf === lauf; i++) await new Promise((r) => setTimeout(r, 250));
        if (meinLauf !== lauf || textarea.isConnected === false) return;
        if (zielSchluessel() !== ziel || textarea.disabled || textarea.readOnly) {
          fehlerGrund = 'Der Eintrag wurde gewechselt – das Diktat wurde nicht eingefügt.';
          throw new Error(fehlerGrund);
        }

        if (typeof text === 'string' && text.trim().length > 0) {
          const original = textarea.value;
          const selStart = textarea.selectionStart;
          const selEnd = textarea.selectionEnd;

          // Leerzeichen-Trennung wenn nötig
          let textToInsert = text.trim();
          if (selStart > 0 && !/\s$/.test(original.slice(0, selStart))) {
            textToInsert = ' ' + textToInsert;
          }

          const { newText, selectionStart, selectionEnd } = insertTextAtCursor(
            original,
            selStart,
            selEnd,
            textToInsert
          );

          textarea.value = newText;
          textarea.focus();
          try {
            textarea.setSelectionRange(selectionStart, selectionEnd);
          } catch {}
          textarea.dispatchEvent(new Event('input', { bubbles: true }));
          textarea.dispatchEvent(new Event('change', { bubbles: true }));
          const geaendert = lokal && Array.isArray(data.korrekturen) ? data.korrekturen : [];
          if (geaendert.length) {
            korrekturEl.textContent = `Schreibweise angepasst: ${geaendert.map((k) => `„${k.gehoert}“ → „${k.ersetzt}“`).join(', ')}. Bitte prüfen.`;
            korrekturEl.hidden = false;
          }
        } else if (lokal) {
          fehlerGrund = 'Es wurde keine Sprache erkannt. Bitte näher am Mikrofon sprechen.';
        }
      } catch {
        // Mail-Schreiben wird nicht beeinträchtigt; feste Meldung ohne Rohfehler (M4 Privacy)
        if (!fehlerGrund && meinLauf === lauf) fehlerGrund = 'Diktat derzeit nicht verfügbar.';
      } finally {
        if (meinLauf === lauf) { anfrage = null; resetToIdle(); }
      }

      if (fehlerGrund) {
        setUnavailable(fehlerGrund);
        const toast = doc.createElement('div');
        toast.className = 'diktat-toast';
        toast.setAttribute('role', 'status');
        toast.textContent = fehlerGrund;
        wrapper.appendChild(toast);
        setTimeout(() => {
          toast.remove();
          btn.disabled = false;
          btn.classList.remove('is-unavailable');
          btn.setAttribute('aria-label', buttonHinweis);
          btn.title = buttonHinweis;
        }, 3000);
      }
    };

    mediaRecorder.start(250);

    // 3-Minuten Timer (180 Sekunden)
    timerInterval = setInterval(() => {
      // Fenster geschlossen oder anderer Patient: Mikrofon sofort aus, nichts senden.
      if (textarea.isConnected === false || zielSchluessel() !== ziel) { cancelRecording(); return; }
      seconds++;
      timerEl.textContent = formatDuration(seconds);
      if (seconds >= 180) {
        stopRecording();
        const info = doc.createElement('div');
        info.className = 'diktat-toast';
        info.textContent = 'Maximale Aufnahmedauer (3 Minuten) erreicht.';
        wrapper.appendChild(info);
        setTimeout(() => info.remove(), 4000);
      }
    }, 1000);
  }

  function stopRecording() {
    if (!isRecording) return;
    isRecording = false;
    if (timerInterval) { clearInterval(timerInterval); timerInterval = null; }
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    if (mediaRecorder && mediaRecorder.state !== 'inactive') {
      try { mediaRecorder.stop(); } catch {}
    }
  }

  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  });

  const controller = {
    stand: { verfuegbar: diktatVerfuegbar, lokal },
    start: startRecording,
    stop: stopRecording,
    cancel: cancelRecording,
    dispose: () => {
      cancelRecording();
      observer?.disconnect();
      controls.remove();
      notice.remove();
      korrekturEl.remove();
      textarea._diktatAttached = false;
      delete textarea._diktatController;
    }
  };

  textarea._diktatAttached = true;
  textarea._diktatController = controller;
  return controller;
}

/**
 * Verbindet alle Mail-Assistent-Textareas in Praxura.
 * Wird aus module/ki-client.js aufgerufen.
 *
 * @param {Object} [deps]
 */
export function attachDiktatToMailInputs(deps = {}) {
  const doc = deps.document || globalThis.document;
  if (!doc) return;

  const mailInputIds = ['aiInput', 'b2cAiInput', 'composeBody'];

  // Vorhandene alte Platzhalter-Buttons (Spracheingabe) ausblenden, um Dopplung zu vermeiden
  ['aiVoiceBtn', 'b2cAiVoiceBtn'].forEach((id) => {
    const el = doc.getElementById(id);
    if (el) el.style.display = 'none';
  });

  for (const id of mailInputIds) {
    const textarea = doc.getElementById(id);
    if (textarea && textarea.tagName === 'TEXTAREA') {
      attachDiktat(textarea, { ...deps, mailFeld: true });
    }
  }
}

/** Weitere Funktion an denselben Notizfeldern (notiz-ki.js), gesetzt von ki-client.js. @type {null | ((feld: any, zielSchluessel?: () => string) => void)} */
let notizHaken = null;
/** @param {typeof notizHaken} haken */
export function setzeNotizHaken(haken) { notizHaken = haken; }

/** Zuletzt gemeldeter Stand des lokalen Diktats; Notizfelder entstehen teils erst mit ihrem Fenster. @type {any} */
let lokalStand = null;

/**
 * Stand aus ki-client.js übernehmen und das feste Notizfeld (Behandlungsnotizen je Patient) verbinden.
 * @param {any} [deps] wie attachDiktat, zusätzlich diktat_lokal
 */
export function setzeDiktatLokal(deps = {}) {
  lokalStand = deps;
  const doc = deps.document || globalThis.document;
  verdrahteNotizDiktat('notesTherapist', () => String(/** @type {any} */ (doc?.getElementById('notesPatient'))?.value || ''));
}

/**
 * Mikrofon an einem Notizfeld — NUR mit lokalem Diktat. Über die Cloud dürfen hier keine Diagnosen laufen,
 * deshalb gibt es auf jenem Weg an Notizen keinen Knopf.
 * @param {string} id
 * @param {() => string} [zielSchluessel]
 */
export function verdrahteNotizDiktat(id, zielSchluessel) {
  const feld = /** @type {any} */ ((lokalStand?.document || globalThis.document)?.getElementById(id));
  if (!feld || feld.tagName !== 'TEXTAREA') return;
  if (notizHaken) notizHaken(feld, zielSchluessel); else feld._notizKi?.dispose();
  if (lokalStand?.diktat_lokal !== true) { feld._diktatController?.dispose(); return; }
  attachDiktat(feld, { ...lokalStand, diktat_verfuegbar: true, notizFeld: true, zielSchluessel });
}
