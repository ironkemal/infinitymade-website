/**
 * kiosk.js — „Tablet an Patient übergeben" (Kiosk-Modus)
 *
 * Herkunft
 * ────────
 * Aus `dashboard.js:22706-22898` herausgelöst (Konsey 2026-08-13: „neuer Code
 * in eine neue Datei", Einkreisungsverfahren). Der Umzug ist einseitig — zurück
 * nach dashboard.js wandert hier nichts.
 *
 * Was sich am 14.08.2026 geändert hat (Konsey 2026-08-14, Paket P1)
 * ────────────────────────────────────────────────────────────────
 * Der Kiosk war live und hatte drei Löcher. Alle drei sind hier geschlossen:
 *
 *  1. „PIN vergessen?" hat den PIN OHNE Prüfung auf NULL gesetzt und den Kiosk
 *     verlassen. Ein Tipp auf dem Tablet in Patientenhand ergab das volle
 *     Dashboard — und die Sperre war dauerhaft weg. Jetzt beendet der Link die
 *     SITZUNG (signOut + Login). „Vergessen" ist kein Notausgang.
 *  2. `if (!storedPin || entered === storedPin)` akzeptierte jede Eingabe,
 *     solange kein PIN gesetzt war. Der Vergleich ist komplett weg — geprüft
 *     wird serverseitig, fail-closed.
 *  3. Klartext-PIN in `profiles.tablet_kiosk_pin`. Die Spalte ist gedroppt;
 *     der scrypt-Hash liegt in `kiosk_pins` (ohne RLS-Policy, nur service_role).
 *
 * Dazu vier Punkte, die niemand gemeldet hatte und die beim Codelesen auffielen:
 *  4. ESC/F11 verliess den Vollbildmodus — das Overlay blieb, aber die
 *     Browserleiste kam zurück. Wird jetzt bewacht.
 *  5. Der `bookings-realtime`-Kanal lief weiter: der Terminhinweis eines
 *     ANDEREN Patienten poppte vor den Augen des Patienten auf. Wird abgemeldet.
 *  6. Das Verschieben von `#panel-anamnese` ins Overlay lief ohne try/finally —
 *     eine Exception im Kiosk liess das Panel verwaist zurück und das Dashboard
 *     wirkte leer.
 *  7. Es gab überhaupt keine Protokollierung. Laut `legal-de` war genau das der
 *     eigentliche Art.-32-Mangel: ein unbefugter Zugriff wäre nicht nachweisbar.
 *
 * Was sich am 30.09.2026 geändert hat (Kemal-Entscheidung, Anamnese je Fachbereich)
 * ───────────────────────────────────────────────────────────────────────────────
 *  · Zweiter Knopf „Nur Einwilligung": dieselbe Kiosk-Hülle (Vollbild, PIN-Ausstieg,
 *    Protokoll), aber statt der Anamnese läuft nur der Einwilligungs-Ablauf
 *    (`openEinwilligung`). Der volle Kiosk mit Anamnese bleibt.
 *  · Kiosk betreten/verlassen meldet `praxura:kiosk` — module/anamnese.js zeichnet
 *    das Formular dann neu (nurPraxis-Felder weg, Hinweise, „weiß nicht") und speichert
 *    mit `quelle='kiosk'` (ungeprüft bis die Praxis bestätigt).
 *
 * ⚠ EHRLICHE GRENZE (Konsey, „Ödün verilenler"): Der Kiosk ist eine
 *   IRRTUMSSPERRE, keine Sicherheitsgrenze. Die Supabase-Sitzung der Therapeutin
 *   bleibt auf dem Gerät offen, gleicher Origin, gleiches Token. Wer entschlossen
 *   ist, kommt daran vorbei. Das ist bewusst akzeptiert — der Gegenwert wäre die
 *   Token-/Expiry-Infrastruktur einer eigenen sitzungslosen Seite (Option C,
 *   vertagt). Diese Datei soll das NICHT heimlich zu reparieren versuchen.
 */

import { oeffneFormularAuswahl } from './formular-unterschreiben.js?v=20261225bt4';

// Vom Aufrufer (dashboard.js) injizierte Abhängigkeiten.
let supabase = null;
let API = '';
let showToast = (m) => console.log(m);
let t = (k) => k;
let getBookingsChannel = () => null;
let neuerBookingsKanal = () => null;   // baut den Realtime-Kanal neu (dashboard.js)
let openEinwilligung = null;      // (opts) => Promise — module/patienten-einwilligung.js
let _pinAktion = null;           // Dialogzweck und Auslöser bis zum Schließen
let _titelAlt = null;             // Kopfzeilentexte des Overlays, im Einwilligungs-Modus ersetzt

let _kioskActive = false;
let _fsHandler = null;
let _einwilligungController = null;
let _startElement = null;

// ─────────────────────────────────────────────────────────────────────────────
// Hilfen
// ─────────────────────────────────────────────────────────────────────────────

const PIN_INPUTS = ['kioskPin1', 'kioskPin2', 'kioskPin3', 'kioskPin4'];

function $(id) { return document.getElementById(id); }

function clearPinInputs() {
  PIN_INPUTS.forEach(id => { const el = $(id); if (el) el.value = ''; });
  $('kioskPin1')?.focus();
}

function setPinError(msg) {
  const el = $('kioskPinError');
  if (el) el.textContent = msg || '';
}

async function authHeaders() {
  const { data } = await supabase.auth.getSession();
  return {
    'Content-Type': 'application/json',
    'Authorization': 'Bearer ' + (data?.session?.access_token || ''),
  };
}

/**
 * Gerätebezeichnung fürs Protokoll. Bewusst grob: Bildschirmgröße + Plattform.
 * Kein User-Agent-Volltext, kein Fingerprint — protokolliert wird, WER wann in
 * den Kiosk ging, nicht welches Gerät sich wie eindeutig identifizieren lässt.
 */
function deviceLabel() {
  try {
    const w = window.screen?.width || 0;
    const h = window.screen?.height || 0;
    const plat = navigator.platform || navigator.userAgentData?.platform || 'unknown';
    return `${plat} ${w}x${h}`;
  } catch { return 'unknown'; }
}

/** Fire-and-forget. Ein fehlgeschlagenes Protokoll darf den Kiosk nie blockieren. */
function auditKiosk(event) {
  authHeaders()
    .then(headers => fetch(`${API}/kiosk/audit`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ event, deviceLabel: deviceLabel() }),
    }))
    .catch(() => { /* still */ });
}

// ─────────────────────────────────────────────────────────────────────────────
// Init
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @param {object} deps  { supabase, API, showToast, t, getBookingsChannel }
 *   getBookingsChannel() liefert den `bookings-realtime`-Kanal oder null.
 */
export function initKioskMode(deps = {}) {
  if (deps.supabase) supabase = deps.supabase;
  if (deps.API) API = deps.API;
  if (deps.showToast) showToast = deps.showToast;
  if (deps.t) t = deps.t;
  if (deps.getBookingsChannel) getBookingsChannel = deps.getBookingsChannel;
  if (deps.neuerBookingsKanal) neuerBookingsKanal = deps.neuerBookingsKanal;
  if (deps.openEinwilligung) openEinwilligung = deps.openEinwilligung;

  const setup = document.querySelector('dialog#kioskPinSetupModal');
  $('kioskStartBtn')?.addEventListener('click', e => oeffneKioskPinAktion(setup, 'anamnese', e.currentTarget));
  $('kioskEinwilligungBtn')?.addEventListener('click', e => oeffneKioskPinAktion(setup, 'einwilligung', e.currentTarget));
  $('settingsKioskPinBtn')?.addEventListener('click', e => oeffneKioskPinAktion(setup, null, e.currentTarget));
  $('kioskPinEinrichtungBtn')?.addEventListener('click', e => oeffneKioskPinAktion(setup, null, e.currentTarget));
  $('kioskExitBtn')?.addEventListener('click', () => showKioskPinModal('exit'));

  $('kioskPinCancelBtn')?.addEventListener('click', () => {
    hideKioskPinModal();
    $('kioskExitBtn')?.focus();
  });
  $('kioskPinConfirmBtn')?.addEventListener('click', handleKioskPinConfirm);
  $('kioskPinForgotBtn')?.addEventListener('click', handleKioskPinForgot);

  $('kioskSetupCancelBtn')?.addEventListener('click', () => schliessePinDialog(setup));
  setup?.addEventListener('cancel', e => {
    e.preventDefault();
    schliessePinDialog(setup);
  });
  // Phase E: vergessene PIN in den Einstellungen zurücksetzen (Server verlangt frische Anmeldung).
  $('kioskSetupVergessenBtn')?.addEventListener('click', () => {
    const aktion = _pinAktion;
    if (!aktion || aktion.speichert) return;
    aktion.zuruecksetzen = true;
    $('kioskSetupCurrentPinRow').hidden = true;
    $('kioskSetupHint').textContent = 'Neue PIN festlegen. Dafür ist eine Anmeldung in den letzten 10 Minuten nötig — sonst bitte erst ab- und wieder anmelden.';
    $('kioskSetupError').textContent = '';
    $('kioskSetupPin')?.focus();
  });
  $('kioskPinSetupForm')?.addEventListener('submit', e => {
    e.preventDefault();
    void handleKioskPinSetup();
  });

  // Nach dem Neuladen eines Kiosk-Tabs: gesperrt zurück, ohne Formular — nur PIN.
  if (merkerGesetzt()) kioskNachNeuladen();

  // PIN-Ziffern: automatisch weiterspringen
  PIN_INPUTS.forEach((id, idx, arr) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', () => {
      el.value = el.value.replace(/[^0-9]/g, '').slice(0, 1);
      if (el.value && idx < arr.length - 1) $(arr[idx + 1])?.focus();
      if (idx === arr.length - 1 && el.value) handleKioskPinConfirm();
    });
    el.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !el.value && idx > 0) $(arr[idx - 1])?.focus();
    });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Start / PIN-Einrichtung
// ─────────────────────────────────────────────────────────────────────────────

async function pinStatus() {
  const headers = await authHeaders();
  const res = await fetch(`${API}/kiosk/pin/status`, { headers, signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error('status');
  const status = await res.json();
  if (typeof status?.pinSet !== 'boolean') throw new Error('status');
  return status;          // { pinSet, lockedUntil }
}

/** Wird nach dem authentifizierten Start für die persönliche PIN-Einrichtung aufgerufen. */
export async function bieteKioskPinEinrichtungAn() {
  const hinweis = $('kioskPinEinrichtung');
  if (!hinweis || _kioskActive || merkerGesetzt()) return;
  try {
    const { pinSet } = await pinStatus();
    if (!pinSet) hinweis.hidden = false;
  } catch { /* Kontoeinstellungen und Praxisarbeit bleiben bei Statusfehlern erreichbar. */ }
}

/**
 * Ohne Patient gibt es seit 29.11.2026 keinen Bogen — das Tablet wäre leer. Während des Ladens oder
 * Speicherns wird ebenfalls nicht übergeben (Zustand meldet module/anamnese.js am Panel).
 */
function kioskBereit(modus) {
  const panel = $('panel-anamnese');
  let grund = '';
  if (!$('anamPatientSelect')?.value) grund = 'Bitte zuerst einen Patienten auswählen.';
  else if (panel?.dataset.anamSpeichert === '1') grund = 'Es wird gerade gespeichert. Bitte kurz warten.';
  else if (modus !== 'einwilligung' && panel?.dataset.anamBereit !== '1') {
    grund = 'Die Anamnese ist noch nicht geladen. Bitte kurz warten oder den Patienten neu auswählen.';
  }
  else if (modus !== 'einwilligung' && panel?.dataset.anamIntern === '1') {
    grund = 'Interne Angaben oder eine Beschwerde sind noch nicht gespeichert. Bitte zuerst speichern oder abbrechen.';
  }
  if (grund) showToast(grund, 'error');
  return !grund;
}

async function oeffneKioskPinAktion(dialog, modus, ausloeser) {
  if (!dialog || _kioskActive || _pinAktion || (modus && !kioskBereit(modus))) return;
  const aktion = { dialog, modus, ausloeser, pinSet: false, speichert: false };
  _pinAktion = aktion;
  try {
    const status = await pinStatus();
    aktion.pinSet = status.pinSet;
  } catch {
    _pinAktion = null;
    showToast(t(modus ? 'kiosk_status_error' : 'kiosk_settings_status_error'), 'error');
    return;
  }

  // Kann inzwischen von einem anderen Tab aus eingerichtet worden sein.
  const einrichtungAbgeschlossen = aktion.pinSet && ausloeser === $('kioskPinEinrichtungBtn');
  if (einrichtungAbgeschlossen && document.activeElement === ausloeser) $('mainArea')?.focus({ preventScroll: true });
  if (aktion.pinSet) $('kioskPinEinrichtung')?.remove();
  if (einrichtungAbgeschlossen || !ausloeser?.getClientRects().length) {
    _pinAktion = null;
    return;
  }
  if (modus && aktion.pinSet) {
    _pinAktion = null;
    enterKioskMode(modus);
    return;
  }
  $('kioskSetupCurrentPinRow').hidden = !aktion.pinSet;
  $('kioskSetupTitle').textContent = t(aktion.pinSet ? 'kiosk_change_title' : 'kiosk_setup_title');
  $('kioskSetupHint').textContent = t(aktion.pinSet ? 'kiosk_change_sub' : 'kiosk_setup_sub');
  $('kioskSetupError').textContent = '';
  dialog.showModal();
  $(aktion.pinSet ? 'kioskSetupCurrentPin' : 'kioskSetupPin').focus();
}

function schliessePinDialog(dialog) {
  if (!dialog?.open || _pinAktion?.speichert) return;
  const ausloeser = _pinAktion?.ausloeser;
  _pinAktion = null;
  for (const id of ['kioskSetupCurrentPin', 'kioskSetupPin', 'kioskSetupPinConfirm']) $(id).value = '';
  dialog.close();
  if (ausloeser) (ausloeser.isConnected ? ausloeser : $('mainArea'))?.focus({ preventScroll: true });
}

/**
 * Welche Route mit welchem Inhalt: Ändern (alte PIN), erstmals setzen, oder Zurücksetzen ohne alte PIN (Phase E,
 * 09.12.2026) — Letzteres nur aus den Einstellungen und nur mit frischer Anmeldung (Server prüft, guvenlik W-E-KIOSK-1).
 * @param {{ pinSet?: boolean, zuruecksetzen?: boolean }} aktion
 * @param {string} pin
 * @param {string} currentPin
 */
export function pinSpeicherAnfrage(aktion, pin, currentPin) {
  if (aktion?.zuruecksetzen) return { pfad: '/kiosk/pin/reset', body: { pin } };
  return { pfad: '/kiosk/pin/set', body: aktion?.pinSet ? { pin, currentPin } : { pin } };
}

async function handleKioskPinSetup() {
  const aktion = _pinAktion;
  if (!aktion?.dialog.open || aktion.speichert) return;
  const pin = $('kioskSetupPin')?.value || '';
  const confirm2 = $('kioskSetupPinConfirm')?.value || '';
  const currentPin = $('kioskSetupCurrentPin')?.value || '';
  const errEl = $('kioskSetupError');
  const setErr = (m) => { if (errEl) errEl.textContent = m; };

  if (aktion.pinSet && !aktion.zuruecksetzen && !/^\d{4}$/.test(currentPin)) return setErr(t('kiosk_err_current_pin_format'));
  if (!/^\d{4}$/.test(pin)) return setErr(t('kiosk_err_pin_format'));
  if (pin !== confirm2) return setErr(t('kiosk_err_pin_mismatch'));

  const speichern = $('kioskSetupSaveBtn'), abbrechen = $('kioskSetupCancelBtn');
  setErr('');
  aktion.speichert = speichern.disabled = abbrechen.disabled = true;
  try {
    const headers = await authHeaders();
    const anfrage = pinSpeicherAnfrage(aktion, pin, currentPin);
    const res = await fetch(`${API}${anfrage.pfad}`, {
      method: 'POST',
      headers,
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify(anfrage.body),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body?.ok !== true) return setErr(body?.hinweis || body?.error || t('kiosk_err_pin_save'));
  } catch {
    return setErr(t('kiosk_err_pin_save'));
  } finally {
    aktion.speichert = speichern.disabled = abbrechen.disabled = false;
  }

  $('kioskPinEinrichtung')?.remove();
  schliessePinDialog(aktion.dialog);
  if (aktion.modus) enterKioskMode(aktion.modus);
  else showToast(t('kiosk_pin_saved'), 'success');
}

// ─────────────────────────────────────────────────────────────────────────────
// Betreten / Verlassen
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Vollbild-Wächter. ESC/F11 verlässt den Vollbildmodus; das Overlay bliebe
 * stehen, aber Adressleiste und Tabs kämen zurück. Wir fordern Vollbild erneut
 * an — und wenn der Browser das ohne Nutzergeste verweigert (Chrome tut das),
 * erzwingen wir das PIN-Modal, damit niemand halb-offen weiterarbeitet.
 */
function onFullscreenChange() {
  if (!_kioskActive) return;
  if (document.fullscreenElement) return;

  const p = document.documentElement.requestFullscreen?.();
  if (p && typeof p.catch === 'function') {
    p.catch(() => { if (_kioskActive) showKioskPinModal('exit'); });
  } else {
    showKioskPinModal('exit');
  }
}

/** Texte der Kopfzeile im Einwilligungs-Modus setzen / zurückstellen. */
function setzeKopf(titel, sub) {
  const t1 = document.querySelector('#kioskOverlay [data-i18n="kiosk_overlay_title"]');
  const t2 = document.querySelector('#kioskOverlay [data-i18n="kiosk_overlay_sub"]');
  const kopf = $('kioskExitBtn')?.parentElement;
  if (titel != null) {
    _titelAlt = { t1: t1?.textContent, t2: t2?.textContent };
    if (t1) t1.textContent = titel;
    if (t2) t2.textContent = sub || '';
    if (kopf) Object.assign(kopf.style, { position: 'sticky', top: '0', zIndex: '1' });
  } else if (_titelAlt) {
    if (t1) t1.textContent = _titelAlt.t1;
    if (t2) t2.textContent = _titelAlt.t2;
    _titelAlt = null;
    if (kopf) Object.assign(kopf.style, { position: '', top: '', zIndex: '' });
  }
}

/** Nach dem Einwilligungs-Ablauf: kein Formular, nur die Rückgabe-Bitte — Ausstieg bleibt die PIN. */
function kioskNachNeuladen() {
  const overlay = $('kioskOverlay');
  if (!overlay) return;
  _kioskActive = true;
  const formContent = $('kioskFormContent');
  if (formContent) formContent.innerHTML = '';
  ['kioskStartBtn', 'kioskEinwilligungBtn'].forEach(id => { const b = $(id); if (b) b.style.display = 'none'; });
  kioskSperre(true);
  overlay.hidden = false;
  document.body.style.overflow = 'hidden';
  hintergrundInert(true);
  zeigeDanke();
  try { getBookingsChannel()?.unsubscribe(); } catch { /* egal */ }
  showKioskPinModal();
}

function zeigeDanke() {
  const formContent = $('kioskFormContent');
  if (formContent && _kioskActive) {
    formContent.innerHTML = '<div style="text-align:center;padding:48px 16px;color:var(--text-main);font-size:22px;line-height:1.5;">'
      + 'Vielen Dank.<br><span style="font-size:17px;color:var(--text-muted);">Bitte geben Sie das Tablet an das Praxisteam zurück.</span></div>';
  }
}

// P0 canli-test 30.09.2026: Im Kiosk lag der Patientenwähler offen — wer das Tablet
// hielt, konnte jeden Patienten der Praxis wählen, dessen Anamnese sehen und eine
// Kiosk-Fassung darüber schreiben (Art. 9 DSGVO, § 203 StGB). Deshalb für die Dauer
// des Kiosks: Wähler und „Rezept hinzufügen" gesperrt UND unsichtbar.
const KIOSK_GESPERRT = ['anamPatientSuche', 'anamPatientSelect', 'anamRezeptBtn'];

// guvenlik S-37/A-20 (30.09.2026): Der Kiosk ist eine Fehlbedien-Sperre, keine
// Sicherheitsgrenze — aber zwei einfache Wege heraus dürfen nicht offen bleiben:
//  · Neu laden (Tablet nach unten ziehen / F5) nahm das Overlay weg und zeigte das
//    Dashboard mit der Sitzung der Therapeutin. Deshalb merkt sich der Tab den
//    Kiosk (sessionStorage) und kehrt nach dem Laden gesperrt zurück — nur die
//    PIN öffnet ihn wieder.
//  · Tab-Taste: das Dashboard hinter dem Overlay wird `inert`.
const KIOSK_MERKER = 'praxura.kiosk.aktiv';
function merker(an) {
  try { an ? sessionStorage.setItem(KIOSK_MERKER, '1') : sessionStorage.removeItem(KIOSK_MERKER); } catch { /* privat/blockiert: dann eben ohne */ }
}
function merkerGesetzt() {
  try { return sessionStorage.getItem(KIOSK_MERKER) === '1'; } catch { return false; }
}
function hintergrundInert(an) {
  const overlay = $('kioskOverlay');
  // Topbar steht unter #app (nicht body > header) — P1 canli-test 30.09.2026: Tab erreichte „Abmelden".
  document.querySelectorAll('#app > header.topbar, .dashboard-layout, .px-mobil-leiste').forEach(el => {
    if (overlay && el.contains(overlay)) return;   // nie das Overlay selbst sperren
    el.inert = an;
  });
}

function kioskSperre(an) {
  for (const id of KIOSK_GESPERRT) {
    const el = $(id);
    if (!el) continue;
    el.disabled = an;
    const gruppe = el.closest('.form-group') || el;
    gruppe.hidden = an;
  }
}

function enterKioskMode(modus = 'anamnese') {
  const overlay = $('kioskOverlay');
  if (!overlay || _kioskActive || !kioskBereit(modus)) return;   // erneut: zwischen Klick und PIN-Abfrage kann der Patient wechseln

  const formContent = $('kioskFormContent');
  const nurEinwilligung = modus === 'einwilligung';
  const anamPanel = nurEinwilligung ? null : $('panel-anamnese');
  const patientId = $('anamPatientSelect')?.value || null;   // vor dem Verschieben lesen
  _startElement = $(nurEinwilligung ? 'kioskEinwilligungBtn' : 'kioskStartBtn');

  // try/finally: wenn das Verschieben mittendrin scheitert, muss der Kiosk
  // trotzdem in einem definierten Zustand landen — sonst hängt das Panel
  // zwischen zwei Eltern und das Dashboard sieht leer aus.
  try {
    if (formContent && anamPanel) {
      formContent.innerHTML = '';
      const startBtn = $('kioskStartBtn');
      if (startBtn) startBtn.style.display = 'none';
      const ewBtn = $('kioskEinwilligungBtn');
      if (ewBtn) ewBtn.style.display = 'none';
      kioskSperre(true);
      formContent.appendChild(anamPanel);
      anamPanel.classList.add('active');
    } else if (nurEinwilligung && formContent) {
      formContent.innerHTML = '';
      kioskSperre(true);   // P2 30.09.2026: auch hier — Tab + Pfeiltaste wechselte sonst den Patienten dahinter
      setzeKopf('Einwilligung', 'Bitte lesen und unterschreiben Sie auf dem Tablet');
      ['kioskStartBtn', 'kioskEinwilligungBtn'].forEach(id => { const b = $(id); if (b) b.style.display = 'none'; });
    }
  } finally {
    _kioskActive = true;
    overlay.hidden = false;
    overlay.scrollTop = 0;
    document.body.style.overflow = 'hidden';
    merker(true);
    hintergrundInert(true);

    // Terminhinweise anderer Patienten gehören nicht vor die Augen dieses
    // Patienten. Kanal abmelden, beim Verlassen wieder anmelden.
    try { getBookingsChannel()?.unsubscribe(); } catch { /* egal */ }

    _fsHandler = onFullscreenChange;
    document.addEventListener('fullscreenchange', _fsHandler);

    document.documentElement.requestFullscreen?.().catch(() => {});
    auditKiosk('enter');   // der Server kennt nur enter/exit/forgot_signout — der Modus wird (noch) nicht unterschieden
    document.dispatchEvent(new CustomEvent('praxura:kiosk', { detail: { aktiv: true, modus } }));
    if (nurEinwilligung && openEinwilligung && patientId && formContent) {
      _einwilligungController = new AbortController();
      const { signal } = _einwilligungController;
      openEinwilligung({
        patientId,
        host: formContent,
        signal,
        onClose: () => oeffneFormularAuswahl({
          supabase,
          leadId: patientId,
          showToast,
          nurEinwilligungen: true,
          host: formContent,
          signal,
          onFertig: zeigeDanke,
        }),
      }).catch(() => { if (!signal.aborted) zeigeDanke(); });
    } else if (nurEinwilligung) {
      zeigeDanke();
    }
  }
}

function exitKioskMode() {
  const overlay = $('kioskOverlay');

  try {
    _einwilligungController?.abort();
    _einwilligungController = null;
    // Idempotent: das Panel geht nach mainArea zurück, egal wo es gerade hängt.
    const anamPanel = $('panel-anamnese');
    const mainArea = $('mainArea');
    if (anamPanel && mainArea && anamPanel.parentElement !== mainArea) {
      mainArea.appendChild(anamPanel);
    }
    const startBtn = $('kioskStartBtn');
    if (startBtn) startBtn.style.display = '';
    const ewBtn = $('kioskEinwilligungBtn');
    if (ewBtn) ewBtn.style.display = '';
    setzeKopf(null);
    kioskSperre(false);
  } finally {
    _kioskActive = false;
    if (overlay) overlay.hidden = true;
    document.body.style.overflow = '';
    merker(false);
    hintergrundInert(false);

    if (_fsHandler) {
      document.removeEventListener('fullscreenchange', _fsHandler);
      _fsHandler = null;
    }
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});

    // Ein abgemeldeter supabase-js-v2-Kanal lässt sich nicht erneut joinen („tried to join
    // multiple times") — alten entfernen, neuen bauen (P2 canli-test 30.09.2026).
    try {
      const alt = getBookingsChannel();
      if (alt) supabase?.removeChannel?.(alt);
      neuerBookingsKanal();
    } catch { /* egal */ }

    auditKiosk('exit');
    document.dispatchEvent(new CustomEvent('praxura:kiosk', { detail: { aktiv: false } }));
    _startElement?.focus({ preventScroll: true });
    _startElement = null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PIN-Modal
// ─────────────────────────────────────────────────────────────────────────────

function showKioskPinModal() {
  clearPinInputs();
  setPinError('');
  const title = $('kioskPinTitle');
  const sub = $('kioskPinSubtitle');
  if (title) title.textContent = t('kiosk_pin_title');
  if (sub) sub.textContent = t('kiosk_pin_subtitle');
  const m = $('kioskPinModal');
  if (m) {
    m.hidden = false;
    $('kioskOverlay').inert = true;
  }
  $('kioskPin1')?.focus();
}

function hideKioskPinModal() {
  const m = $('kioskPinModal');
  if (m) m.hidden = true;
  const overlay = $('kioskOverlay');
  if (overlay) overlay.inert = false;
}

/**
 * Prüfung läuft ausschliesslich auf dem Server. Kein Vergleich im Browser,
 * kein „wenn kein PIN gesetzt ist, lass durch". Bei Netzwerkfehler bleibt der
 * Kiosk zu (fail-closed).
 */
async function handleKioskPinConfirm() {
  const entered = PIN_INPUTS.map(id => $(id)?.value || '').join('');
  if (entered.length < 4) return setPinError(t('kiosk_err_pin_incomplete'));

  const confirmBtn = $('kioskPinConfirmBtn');
  if (confirmBtn) confirmBtn.disabled = true;

  try {
    const headers = await authHeaders();
    const res = await fetch(`${API}/kiosk/pin/verify`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ pin: entered }),
    });
    const body = await res.json().catch(() => ({}));

    if (res.ok && body.ok === true) {
      hideKioskPinModal();
      exitKioskMode();
      return;
    }

    if (res.status === 423) {
      const bis = body.lockedUntil
        ? new Date(body.lockedUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
        : '';
      setPinError(`${t('kiosk_err_locked')} ${bis}`.trim());
    } else if (typeof body.remainingAttempts === 'number') {
      setPinError(`${t('kiosk_err_pin_wrong')} (${body.remainingAttempts})`);
    } else {
      setPinError(body.error || t('kiosk_err_pin_wrong'));
    }
    clearPinInputs();
  } catch {
    setPinError(t('kiosk_err_network'));
    clearPinInputs();
  } finally {
    if (confirmBtn) confirmBtn.disabled = false;
  }
}

/**
 * „PIN vergessen?" — beendet die SITZUNG, nicht den Kiosk.
 *
 * Vorher war das der schnellste Weg vom Patienten-Tablet ins volle Dashboard:
 * ein Tipp, kein PIN, und `tablet_kiosk_pin` wurde gleich mit gelöscht. Wer den
 * PIN wirklich vergessen hat, meldet sich neu an — das kostet die Therapeutin
 * zwanzig Sekunden und dem Patienten öffnet es nichts.
 */
async function handleKioskPinForgot() {
  if (!window.confirm(t('kiosk_forgot_confirm'))) return;

  auditKiosk('forgot_signout');
  try { await supabase.auth.signOut({ scope: 'local' }); } catch { /* trotzdem weiter */ } // nur das Tablet, nicht den Praxis-PC (18.11.2026)
  window.location.href = 'login.html';
}
