/**
 * booking-request.js — Patient appointment request wizard
 * Vanilla ES module, no framework dependencies
 */

'use strict';

// Import statt eigenem Literal (O-01, 11.09.2026): supabase-config.js nutzt
// top-level await, das haelt JEDEN Importeur an, bis /api/config zurueck ist —
// dieselbe Garantie, die auch die anderen Frontend-Dateien nutzen. Vorher hatte
// diese Datei GAR KEINEN Import und ein eigenes Literal; in der Kundenbox waere
// das die Cloud-VPS statt der eigenen Box gewesen (G1).
import { API_BASE, IST_KUTU } from './supabase-config.js';
import { getPublicClient } from './module/public-supabase.js?v=20261009k15';
import { ladeKennung } from './module/public-owner.js?v=20261102w7';
import { apiFehlertext, fehlertextAus } from './module/api-sitzung.js?v=20261118s1';
import { powVorrat, sendeMitPow } from './module/anfrage-pow.js?v=20261209pw1';
import { praxisRechtstexteAnbringen, NICHT_EINGERICHTET } from './module/termin-rechtstexte.js?v=20261210b04';
import { anliegenFuerBereich, zahlungsartenFuer, hausbesuchFrageNoetig, anliegenNotiz, findAnliegen, WUNDE_HINWEIS, heilmittelFrage, behandlungsartFuer, patientenLeistungen } from './module/anfrage-anliegen.js?v=20261227s11';
import { behandlungsartOptionsHtml, normalisiereFachbereich } from './module/anfrage-behandlungsart.js?v=20261227s11';
import { passeAnfrageTexteAn } from './module/anfrage-logo-texte.js?v=20261227s11';
import { leistungInfo, leistungenFiltern, leistungenGruppieren, SUCHE_AB, setzeLeistungsFachbereich } from './module/leistung-info.js?v=20261227s11';
import { macheDreiteilig, datumHinweis } from './module/datum-dreiteilig.js?v=20261210pd2';

// ─── Constants ──────────────────────────────────────────────────────────────

/** How far ahead (days) patients can book */
const MAX_DAYS_AHEAD = 60;

/** Step metadata for the progress bar */
const STEPS = [
  { label: 'Patient' },
  { label: 'Zahlung' },
  { label: 'Leistung' },
  { label: 'Termin' },
  { label: 'Angaben' },
  { label: 'Ihre Daten' },
  { label: 'Absenden' },
];

// ─── State ──────────────────────────────────────────────────────────────────

const state = {
  owner_id: null,
  isNewPatient: true,
  patient_id: null,
  patient: {},
  payment_type: null,
  anliegen: null,          // Podologie: Grund des Besuchs (module/anfrage-anliegen.js)
  hausbesuch: false,       // Podologie: Zusatz-Schalter unter der Anliegen-Karte
  hausbesuch_adresse: '',
  hb_auf_rezept: null,     // 'ja' | 'nein' | 'unklar' | null (freiwillige Frage)
  service_id: null,
  // Patient:in kennt die Leistung nicht (z. B. Verordnung): Praxis legt sie beim Bestätigen fest.
  leistungOffen: false,
  /** @type {any[]} öffentliche Leistungen ohne Filter (für die Suche) */
  leistungenAlle: [],
  service: null,
  session_count: 1,
  employee_id: null,
  preferred_date: null,
  preferred_time: null,
  preferred_days: [],       // ['Mo', 'Di', ...] oder ['Flexibel']
  preferred_daytime: 'Flexibel',
  preferred_urgency: 'So bald wie möglich',
  // GKV
  krankenkasse: null,
  arzt_name: null,
  verordnung_datum: null,
  icd10_diagnose: null,
  diagnosegruppe: null,
  behandlungsart: null,
  heilmittel_wahl: null,   // Podologie: Rezept-Wortlaut (freiwillig), landet als Klartext in behandlungsart
  verordnung_sitzungen: null,
  frequenz: null,
  verordnung_typ: null,
  doppelbehandlung: false,
  // PKV
  pkv_versicherung: null,
  arzt_ueberweisung: false,
  arzt_ueberweisung_name: null,
  // BG
  bg_aktenzeichen: null,
  bg_name: null,
  unfalldatum: null,
  durchgangsarzt: null,
  bg_diagnose: null,
  bg_behandlungsart: null,
  bg_anzahl: null,
  bg_frequenz: null,
  // common
  notizen: '',
  dokument: null, // { dataBase64, filename, size } | null (freiwilliger Arzt-Upload)
  dsgvo_consent: false,
};

/** Logical step sequence (0-6). Step 4 skipped for Selbstzahler. Step 5 skipped for existing patients. */
let stepSequence = [0, 1, 2, 3, 4, 5, 6];
let currentStepIndex = 0;

// Calendar state
let calYear = 0;
let calMonth = 0;

// Cache loaded data
let teamMembers = [];
let cachedSlots = {}; // key: "employeeId|date" → array of time strings

// ─── Utility helpers ────────────────────────────────────────────────────────

function q(selector) {
  // show()/hide() are called with bare element IDs (no "#"), which
  // querySelector treats as a tag-name selector and never matches.
  if (/^[a-zA-Z][\w-]*$/.test(selector)) return document.getElementById(selector);
  return document.querySelector(selector);
}

function show(el) {
  if (typeof el === 'string') el = q(el);
  if (el) el.hidden = false;
}

function hide(el) {
  if (typeof el === 'string') el = q(el);
  if (el) el.hidden = true;
}

function setLoading(btn, loading) {
  if (!btn) return;
  const spinner = btn.querySelector('.spinner');
  const label = btn.querySelector('[id$="Label"]') || btn;
  if (loading) {
    btn.disabled = true;
    if (spinner) spinner.style.display = 'inline-block';
  } else {
    btn.disabled = false;
    if (spinner) spinner.style.display = 'none';
  }
}

function showFieldError(errorElId, msg) {
  const el = document.getElementById(errorElId);
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
  el.style.display = 'block';
}

function clearFieldError(errorElId) {
  const el = document.getElementById(errorElId);
  if (!el) return;
  el.textContent = '';
  el.classList.remove('visible');
  el.style.display = 'none';
}

function clearAllErrors() {
  document.querySelectorAll('.br-field-error').forEach(el => {
    el.textContent = '';
    el.classList.remove('visible');
    el.style.display = 'none';
  });
  document.querySelectorAll('input.error, select.error, textarea.error').forEach(el => {
    el.classList.remove('error');
  });
}

function fieldError(inputId, errorId, msg) {
  const inp = document.getElementById(inputId);
  if (inp) inp.classList.add('error');
  showFieldError(errorId, msg);
}

function markValid(inputId) {
  const inp = document.getElementById(inputId);
  if (inp) inp.classList.remove('error');
}

const BEKANNTE_500 = new Set([
  'Anfrage konnte nicht gespeichert werden',
  'Praxisangaben nicht verfügbar',
]);

async function apiFetch(path, options = {}) {
  const url = `${API_BASE}${path}`;
  let res;
  try {
    res = await fetch(url, {
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
  } catch {
    throw new Error('Verbindung zum Server fehlgeschlagen');
  }
  if (!res.ok) {
    const body = await res.clone().json().catch(() => null);
    const meldung = res.status === 500 && typeof body?.error === 'string' && BEKANNTE_500.has(body.error.trim())
      ? body.error.trim()
      : (body
        ? fehlertextAus(res.status, body, 'Die Anfrage ist fehlgeschlagen. Bitte versuchen Sie es erneut.')
        : await apiFehlertext(res, 'Die Anfrage ist fehlgeschlagen. Bitte versuchen Sie es erneut.'));
    // status/code für die Rechenaufgabe (#394): bei POW_* einmal still neu lösen, 404 = alter Server.
    throw Object.assign(new Error(meldung), { status: res.status, code: typeof body?.code === 'string' ? body.code : undefined });
  }
  return res.json();
}

// Rechenaufgabe gegen Anfrage-Fluten (Ops #394, guvenlik S-06): beim Öffnen vorrechnen, beim Senden verbrauchen.
const anfragePow = powVorrat({ holeAufgabe: () => apiFetch('/booking-request/challenge') });

function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dateStr(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function formatDateDE(isoStr) {
  if (!isoStr) return '–';
  const [y, m, d] = isoStr.split('-');
  return `${d}.${m}.${y}`;
}

function getInitials(name) {
  if (!name) return '?';
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');
}

// ─── Progress bar ────────────────────────────────────────────────────────────

function buildProgressBar() {
  const labels = document.getElementById('progressLabels');
  if (!labels) return;
  labels.innerHTML = '';
  STEPS.forEach((s, i) => {
    const span = document.createElement('span');
    span.className = 'br-step-label';
    span.textContent = s.label;
    span.dataset.step = i;
    labels.appendChild(span);
  });
}

function updateProgressBar(stepIndex) {
  const totalSteps = STEPS.length;
  const currentNum = Math.min(totalSteps, Math.max(1, stepIndex + 1));
  const pct = (currentNum / totalSteps) * 100;
  const fill = document.getElementById('progressFill');
  if (fill) fill.style.width = `${Math.max(8, pct)}%`;

  const track = document.getElementById('progressTrack');
  if (track) {
    track.setAttribute('aria-valuenow', String(currentNum));
    track.setAttribute('aria-valuemax', String(totalSteps));
    track.setAttribute('aria-label', `Schritt ${currentNum} von ${totalSteps}`);
  }

  const numEl = document.getElementById('progressStepNum');
  if (numEl) numEl.textContent = `Schritt ${currentNum} von ${totalSteps}`;

  document.querySelectorAll('.br-step-label').forEach(el => {
    const i = parseInt(el.dataset.step, 10);
    el.classList.remove('active', 'done');
    if (i === stepIndex) el.classList.add('active');
    else if (i < stepIndex) el.classList.add('done');
  });
}

// ─── Step navigation ─────────────────────────────────────────────────────────

function rebuildStepSequence() {
  const seq = [0, 1, 2, 3];
  if (state.payment_type !== 'selbstzahler') seq.push(4);
  if (state.isNewPatient) seq.push(5);
  seq.push(6);
  stepSequence = seq;
}

function currentLogicalStep() {
  return stepSequence[currentStepIndex];
}

function showStep(logicalStep) {
  document.querySelectorAll('.br-step').forEach(el => el.classList.remove('active'));
  const el = document.getElementById(`step-${logicalStep}`);
  if (el) el.classList.add('active');
  updateProgressBar(logicalStep);
}

async function nextStep() {
  clearAllErrors();
  if (!(await validateCurrentStep())) return;
  currentStepIndex = Math.min(currentStepIndex + 1, stepSequence.length - 1);
  const logical = currentLogicalStep();
  showStep(logical);
  onStepEnter(logical);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function prevStep() {
  clearAllErrors();
  currentStepIndex = Math.max(currentStepIndex - 1, 0);
  const logical = currentLogicalStep();
  showStep(logical);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ─── Step 0: Patient type ─────────────────────────────────────────────────────

function initStep0() {
  const btnNew = document.getElementById('toggleNew');
  const btnExisting = document.getElementById('toggleExisting');
  const existingForm = document.getElementById('existingPatientForm');
  const newMsg = document.getElementById('newPatientMessage');

  btnNew.addEventListener('click', () => {
    state.isNewPatient = true;
    state.patient_id = null;
    btnNew.classList.add('active');
    btnExisting.classList.remove('active');
    hide(existingForm);
    show(newMsg);
    hide('foundPatientCard');
    hide('lookupVornameWrap');
    clearFieldError('lookupStatus');
  });

  btnExisting.addEventListener('click', () => {
    state.isNewPatient = false;
    state.patient_id = null;
    btnExisting.classList.add('active');
    btnNew.classList.remove('active');
    show(existingForm);
    hide(newMsg);
    const status = document.getElementById('lookupStatus');
    status.textContent = '';
    status.className = 'br-lookup-state';
  });

  document.getElementById('step0Next').addEventListener('click', nextStep);
  const lookupGeburt = /** @type {HTMLInputElement} */ (document.getElementById('lookupGeburt'));
  lookupGeburt.max = heuteIso();
  macheDreiteilig(lookupGeburt);
}

async function lookupExistingPatient() {
  const nachname = document.getElementById('lookupNachname').value.trim();
  const geburt = document.getElementById('lookupGeburt').value;
  const vornameWrap = document.getElementById('lookupVornameWrap');
  const vorname = document.getElementById('lookupVorname').value.trim();
  const status = document.getElementById('lookupStatus');
  const foundCard = document.getElementById('foundPatientCard');

  clearFieldError('lookupNachnameError');
  clearFieldError('lookupGeburtError');
  clearFieldError('lookupVornameError');
  hide(foundCard);

  if (!nachname) {
    fieldError('lookupNachname', 'lookupNachnameError', 'Bitte Nachname eingeben.');
    return false;
  }
  if (!geburt) {
    fieldError('lookupGeburt', 'lookupGeburtError', datumHinweis(/** @type {HTMLInputElement} */ (document.getElementById('lookupGeburt'))) || 'Bitte Geburtsdatum eingeben.');
    return false;
  }
  if (!vornameWrap.hidden && !vorname) {
    fieldError('lookupVorname', 'lookupVornameError', 'Bitte Vorname eingeben.');
    return false;
  }

  status.textContent = 'Suche läuft…';
  status.className = 'br-lookup-state loading';

  try {
    // P5: Name und Geburtsdatum per POST im Body statt in der GET-URL.
    const body = { owner_id: state.owner_id, nachname, geburtsdatum: geburt };
    if (!vornameWrap.hidden && vorname) body.vorname = vorname;
    const data = await apiFetch('/patients/lookup', { method: 'POST', body: JSON.stringify(body) });
    const pat = data && data.patient;
    if (pat && pat.id) {
      state.patient_id = pat.id;
      state.patient_display = pat.display_name || '';
      state.isNewPatient = false;
      status.textContent = '';
      status.className = 'br-lookup-state';
      document.getElementById('foundPatientName').textContent = pat.display_name || '';
      show(foundCard);
      return true;
    }
    if (data && data.multiple) {
      state.patient_id = null;
      show(vornameWrap);
      status.textContent = 'Mehrere Patienten gefunden. Bitte geben Sie zusätzlich Ihren Vornamen ein.';
      status.className = 'br-lookup-state not-found';
      return false;
    }
    state.patient_id = null;
    status.textContent = 'Patient nicht gefunden. Sie werden als neuer Patient angemeldet.';
    status.className = 'br-lookup-state not-found';
    state.isNewPatient = true;
    return true; // allow proceeding as new patient
  } catch (err) {
    state.patient_id = null;
    status.textContent = 'Suche fehlgeschlagen. Bitte erneut versuchen.';
    status.className = 'br-lookup-state not-found';
    return false;
  }
}

async function validateStep0() {
  if (!state.isNewPatient) {
    // Existing patient mode: run the lookup now; a confirmed match sets
    // state.patient_id, an unmatched search falls back to new-patient mode.
    return lookupExistingPatient();
  }
  return true;
}

// ─── Step 1: Zahlungsart ───────────────────────────────────────────────────

/** Zahlungsart-Karten von Schritt 2 (die Anliegen-Karten haben data-anliegen, nicht data-value). */
function zahlungKarten() {
  return document.querySelectorAll('#step-1 .br-select-card[data-value]');
}

function waehleZahlung(art) {
  state.payment_type = art;
  if (state.anliegenAktiv) aktualisiereHausbesuch();
  zahlungKarten().forEach(c => {
    const active = c.dataset.value === art;
    c.classList.toggle('selected', active);
    c.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  clearFieldError('paymentTypeError');
}

/** Hausbesuch-Zusatz: Adresse (Pflicht) und freiwillige Rezept-Frage ein-/ausblenden. */
function aktualisiereHausbesuch() {
  const an = state.hausbesuch;
  const adr = document.getElementById('hbAdresseWrap');
  if (adr) adr.hidden = !an;
  const frage = document.getElementById('hbRezeptFrage');
  const zeigeFrage = hausbesuchFrageNoetig(state.anliegen, state.payment_type, an);
  if (frage) frage.hidden = !zeigeFrage;
  // Nicht gestellte Antworten nie mitschicken.
  if (!zeigeFrage) {
    state.hb_auf_rezept = null;
    document.querySelectorAll('#hbRezeptFrage .br-hb-antwort').forEach(b => b.classList.remove('selected'));
  }
  if (!an) {
    state.hausbesuch_adresse = '';
    const inp = document.getElementById('hbAdresse');
    if (inp) inp.value = '';
    clearFieldError('hbAdresseError');
  }
  document.querySelectorAll('#anliegenGrid input[data-hb]').forEach(c => { c.checked = an && c.dataset.hb === state.anliegen; });
}

function setzeHausbesuch(key, an) {
  if (state.anliegen !== key) waehleAnliegen(key);
  state.hausbesuch = an;
  aktualisiereHausbesuch();
}

/** Anliegen gewaehlt -> nur passende Zahlungsarten zeigen; bleibt genau eine, wird sie gesetzt. */
function waehleAnliegen(key) {
  if (state.anliegen !== key) state.hausbesuch = false;
  state.anliegen = key;
  document.querySelectorAll('#anliegenGrid .br-select-card').forEach(c => c.classList.toggle('selected', c.dataset.anliegen === key));
  clearFieldError('anliegenError');
  const erlaubt = zahlungsartenFuer(key);
  zahlungKarten().forEach(c => { c.hidden = !erlaubt.includes(c.dataset.value); });
  if (state.payment_type && !erlaubt.includes(state.payment_type)) waehleZahlung(null);
  if (erlaubt.length === 1) waehleZahlung(erlaubt[0]);
  // Ist die Zahlungsart durch das Anliegen eindeutig, entfaellt die Frage.
  const zahlungBlock = document.getElementById('zahlungBlock');
  if (zahlungBlock) zahlungBlock.hidden = erlaubt.length === 1;
  aktualisiereHausbesuch();
}

/** Podologie: Anliegen-Karten aufbauen. Andere Fachbereiche: Schritt bleibt wie bisher. */
function initAnliegen(bereich) {
  const liste = anliegenFuerBereich(bereich);
  if (!liste.length) return;
  const grid = document.getElementById('anliegenGrid');
  grid.innerHTML = '';
  liste.forEach(a => {
    const wrap = document.createElement('div');
    wrap.className = 'br-anliegen-wrap';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'br-select-card';
    btn.dataset.anliegen = a.key;
    btn.innerHTML = `<span class="card-title">${escHtml(a.titel)}</span><span class="card-desc">${escHtml(a.hinweis)}</span>`;
    btn.addEventListener('click', () => waehleAnliegen(a.key));
    const hb = document.createElement('label');
    hb.className = 'br-hb-switch';
    hb.innerHTML = '<input type="checkbox" data-hb="' + escHtml(a.key) + '" /> <span>Ich brauche einen Hausbesuch</span>';
    hb.querySelector('input').addEventListener('change', e => setzeHausbesuch(a.key, e.target.checked));
    wrap.append(btn, hb);
    grid.appendChild(wrap);
  });
  document.getElementById('hbAdresse').addEventListener('input', e => { state.hausbesuch_adresse = e.target.value; clearFieldError('hbAdresseError'); });
  document.querySelectorAll('#hbRezeptFrage .br-hb-antwort').forEach(b => {
    b.addEventListener('click', () => {
      state.hb_auf_rezept = b.dataset.antwort;
      document.querySelectorAll('#hbRezeptFrage .br-hb-antwort').forEach(x => x.classList.toggle('selected', x === b));
    });
  });
  document.getElementById('wundeHinweis').textContent = WUNDE_HINWEIS;
  document.getElementById('anliegenBlock').hidden = false;
  document.getElementById('step1Titel').textContent = 'Was ist Ihr Anliegen?';
  document.getElementById('step1Desc').textContent = 'Wählen Sie den Grund Ihres Besuchs.';
  state.anliegenAktiv = true;
}

function initStep1() {
  zahlungKarten().forEach(card => {
    card.addEventListener('click', () => waehleZahlung(card.dataset.value));
  });

  document.getElementById('step1Back').addEventListener('click', prevStep);
  document.getElementById('step1Next').addEventListener('click', nextStep);
}

function validateStep1() {
  if (state.anliegenAktiv) {
    if (!state.anliegen) {
      showFieldError('anliegenError', 'Bitte Ihr Anliegen auswählen.');
      return false;
    }
    if (state.hausbesuch && !state.hausbesuch_adresse.trim()) {
      showFieldError('hbAdresseError', 'Bitte die Adresse für den Hausbesuch angeben.');
      return false;
    }
  }
  if (!state.payment_type) {
    showFieldError('paymentTypeError', 'Bitte eine Zahlungsart auswählen.');
    document.getElementById('paymentTypeError').style.display = 'block';
    return false;
  }
  return true;
}

// ─── Step 2: Leistung + Sitzungen ─────────────────────────────────────────

function initStep2() {
  document.getElementById('step2Back').addEventListener('click', prevStep);
  document.getElementById('step2Next').addEventListener('click', nextStep);

  const sessionInput = document.getElementById('sessionCount');
  document.getElementById('sessionMinus').addEventListener('click', () => {
    const v = parseInt(sessionInput.value, 10);
    if (v > 1) sessionInput.value = v - 1;
    state.session_count = parseInt(sessionInput.value, 10);
  });
  document.getElementById('sessionPlus').addEventListener('click', () => {
    const v = parseInt(sessionInput.value, 10);
    const max = (state.payment_type === 'gkv' || state.payment_type === 'bg') ? 99 : 20;
    if (v < max) sessionInput.value = v + 1;
    state.session_count = parseInt(sessionInput.value, 10);
  });
  sessionInput.addEventListener('change', () => {
    state.session_count = Math.max(1, parseInt(sessionInput.value, 10) || 1);
    sessionInput.value = state.session_count;
  });
}

/** Suchfeld über der Leistungsliste: ab SUCHE_AB Einträgen sichtbar, Listener nur einmal. */
function richteLeistungSucheEin(anzahl) {
  const wrap = document.getElementById('leistungSucheWrap');
  const feld = /** @type {HTMLInputElement} */ (document.getElementById('leistungSuche'));
  wrap.hidden = anzahl < SUCHE_AB;
  if (wrap.hidden) feld.value = '';
  if (feld.dataset.verdrahtet) return;
  feld.dataset.verdrahtet = '1';
  feld.addEventListener('input', () => zeichneLeistungen());
  feld.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
}

const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

/** Zeichnet die (gefilterte) Leistungsliste. Die gewählte Leistung bleibt immer sichtbar. */
function zeichneLeistungen() {
  const grid = document.getElementById('servicesGrid');
  const treffer = document.getElementById('leistungTreffer');
  const alle = state.leistungenAlle || [];
  const suche = /** @type {HTMLInputElement} */ (document.getElementById('leistungSuche')).value.trim();
  const gefiltert = leistungenFiltern(alle, suche);
  const liste = state.service_id && !gefiltert.some((s) => s.id === state.service_id)
    ? [...alle.filter((s) => s.id === state.service_id), ...gefiltert] : gefiltert;

  treffer.textContent = suche ? (gefiltert.length ? `${gefiltert.length} von ${alle.length} Leistungen` : '') : '';
  grid.innerHTML = '';
  if (!gefiltert.length && suche) {
    const leer = document.createElement('div');
    leer.className = 'br-leistung-leer';
    leer.innerHTML = `<p>Keine Leistung zu „${escHtml(suche)}“ gefunden.</p><button type="button" class="btn-ghost">Suche zurücksetzen</button>`;
    leer.querySelector('button').addEventListener('click', () => {
      const feld = /** @type {HTMLInputElement} */ (document.getElementById('leistungSuche'));
      feld.value = '';
      zeichneLeistungen();
      feld.focus();
    });
    grid.appendChild(leer);
  }

  // GKV/BG haben eine Verordnung: „Praxis wählt“ zuerst, sonst am Ende (Melih 10.12.2026, Vorschlag 1).
  const offenZuerst = state.payment_type === 'gkv' || state.payment_type === 'bg';
  if (offenZuerst) grid.appendChild(offeneLeistungKarte(grid));

  // Ab 10 Leistungen mit Zwischenüberschriften (Vorschlag 3, 11.12.2026); beim Suchen flach.
  const gruppen = suche ? null : leistungenGruppieren(liste);
  /** @param {any} svc */
  const zeichneKarte = (svc) => {
    const info = leistungInfo(svc);
    const gewaehlt = svc.id === state.service_id;
    const karte = document.createElement('div');
    karte.className = 'br-leistung' + (gewaehlt ? ' selected' : '');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'br-select-card' + (gewaehlt ? ' selected' : '');
    btn.dataset.id = svc.id;
    btn.setAttribute('aria-pressed', gewaehlt ? 'true' : 'false');
    // Beta-Rückmeldung 31.08.2026: Preis und Dauer gehören nicht in die Patientenansicht.
    // svc.duration bleibt im Datensatz, die Zeitsuche braucht sie.
    btn.innerHTML = `
      <span class="card-title">${escHtml(svc.name || 'Leistung')}</span>
      ${info ? `<span class="card-desc">${escHtml(info.kurz)}</span>` : ''}
    `;
    btn.addEventListener('click', () => {
      grid.querySelectorAll('.br-leistung, .br-select-card').forEach((c) => c.classList.remove('selected'));
      grid.querySelectorAll('.br-select-card').forEach((c) => c.setAttribute('aria-pressed', 'false'));
      karte.classList.add('selected');
      btn.classList.add('selected');
      btn.setAttribute('aria-pressed', 'true');
      state.service_id = svc.id;
      state.service = svc;
      state.leistungOffen = false;
      clearFieldError('serviceError');
      showSessionPicker();
    });
    karte.appendChild(btn);

    if (info && (info.details.length || info.hinweis)) {
      karte.classList.add('hat-mehr');
      const detailId = `leistungDetails-${svc.id}`;
      const mehr = document.createElement('button');
      mehr.type = 'button';
      mehr.className = 'br-leistung-mehr';
      mehr.setAttribute('aria-expanded', 'false');
      mehr.setAttribute('aria-controls', detailId);
      mehr.innerHTML = `<span>Mehr erfahren</span>${CHEVRON}`;
      const details = document.createElement('div');
      details.className = 'br-leistung-details';
      details.id = detailId;
      details.hidden = true;
      details.innerHTML = info.details.map((t) => `<p>${escHtml(t)}</p>`).join('')
        + (info.hinweis ? `<p class="br-leistung-hinweis">${escHtml(info.hinweis)}</p>` : '');
      mehr.addEventListener('click', () => {
        const offen = mehr.getAttribute('aria-expanded') === 'true';
        mehr.setAttribute('aria-expanded', offen ? 'false' : 'true');
        mehr.querySelector('span').textContent = offen ? 'Mehr erfahren' : 'Weniger anzeigen';
        details.hidden = offen;
      });
      karte.append(mehr, details);
    }
    grid.appendChild(karte);
  };
  if (gruppen) {
    for (const g of gruppen) {
      const kopf = document.createElement('h3');
      kopf.className = 'br-leistung-gruppe';
      kopf.textContent = g.titel;
      grid.appendChild(kopf);
      g.leistungen.forEach(zeichneKarte);
    }
  } else {
    liste.forEach(zeichneKarte);
  }
  if (!offenZuerst) grid.appendChild(offeneLeistungKarte(grid));
}

/**
 * Karte „Weiß ich nicht, die Praxis wählt“. Die Anfrage geht ohne service_id raus; das
 * Dashboard zeigt „— keine Leistung —“ und die Praxis wählt beim Bestätigen
 * (module/anfrage-bearbeiten.js). Automatisch angenommen wird so eine Anfrage nie (server.js).
 * @param {HTMLElement} grid
 */
function offeneLeistungKarte(grid) {
  const karte = document.createElement('div');
  karte.className = 'br-leistung br-leistung-offen' + (state.leistungOffen ? ' selected' : '');
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'br-select-card' + (state.leistungOffen ? ' selected' : '');
  btn.dataset.id = 'offen';
  btn.setAttribute('aria-pressed', state.leistungOffen ? 'true' : 'false');
  btn.innerHTML = `
    <span class="card-title">Weiß ich nicht, die Praxis wählt</span>
    <span class="card-desc">Zum Beispiel, wenn Sie eine Verordnung haben. Die Praxis legt die passende Leistung fest.</span>
  `;
  btn.addEventListener('click', () => {
    grid.querySelectorAll('.br-leistung, .br-select-card').forEach((c) => c.classList.remove('selected'));
    grid.querySelectorAll('.br-select-card').forEach((c) => c.setAttribute('aria-pressed', 'false'));
    karte.classList.add('selected');
    btn.classList.add('selected');
    btn.setAttribute('aria-pressed', 'true');
    state.service_id = null;
    state.service = null;
    state.leistungOffen = true;
    clearFieldError('serviceError');
    showSessionPicker();
  });
  karte.appendChild(btn);
  return karte;
}

async function loadServices() {
  const grid = document.getElementById('servicesGrid');
  const loading = document.getElementById('servicesLoading');
  show(loading);
  hide(grid);

  try {
    const data = await apiFetch(`/services/public?owner_id=${encodeURIComponent(state.owner_id)}`);
    const alle = Array.isArray(data) ? data : (data.services || []);
    // Podologie: Patient wählt keine GKV-Positionen (podoloji 09.10.2026, module/anfrage-anliegen.js).
    const services = state.anliegenAktiv ? patientenLeistungen(alle, state.anliegen) : alle;
    state.leistungDurchPraxis = state.anliegenAktiv && !services.length;
    if (state.leistungDurchPraxis) { state.service_id = null; state.service = null; state.leistungOffen = false; }

    grid.innerHTML = '';
    if (state.leistungDurchPraxis || !services.length) {
      document.getElementById('leistungSucheWrap').hidden = true;
      document.getElementById('leistungTreffer').textContent = '';
    }
    if (state.leistungDurchPraxis) {
      grid.innerHTML = '<p style="color:var(--text-muted); font-size:0.9rem;">Die passende Leistung legt die Praxis bei der Bestätigung fest. Sie können einfach weitergehen.</p>';
      grid.style.display = 'block';
      show(grid);
      hide(loading);
      return;
    }
    // Früher gewählte Leistung, die nach Anliegen-Wechsel nicht mehr wählbar ist, verwerfen
    if (state.service_id && !services.some((x) => x.id === state.service_id)) { state.service_id = null; state.service = null; }
    if (!services.length) {
      grid.innerHTML = '<p style="color:var(--text-muted); font-size:0.9rem;">Keine Leistungen verfügbar.</p>';
      grid.style.display = 'block';
      show(grid);
      hide(loading);
      return;
    }

    state.leistungenAlle = services;
    richteLeistungSucheEin(services.length);
    zeichneLeistungen();
    grid.style.display = 'grid';
    show(grid);
    hide(loading);
  } catch (err) {
    loading.textContent = 'Leistungen konnten nicht geladen werden.';
  }
}

function showSessionPicker() {
  const picker = document.getElementById('sessionPicker');
  const counter = picker.querySelector('.session-counter');
  const label = document.getElementById('sessionPickerLabel');
  const hint = document.getElementById('sessionHint');
  const input = document.getElementById('sessionCount');

  if (state.payment_type === 'gkv' || state.payment_type === 'bg') {
    // Session count comes from the Verordnung in the next step — no need to ask twice.
    hide(counter);
    label.textContent = 'Anzahl der Sitzungen';
    hint.textContent = 'Sie geben die Anzahl im nächsten Schritt anhand Ihrer Verordnung an.';
  } else {
    show(counter);
    input.max = 20;
    if (parseInt(input.value, 10) > 20) input.value = 1;
    label.textContent = 'Wie viele Sitzungen möchten Sie buchen?';
    hint.textContent = 'Maximale Buchung: 20 Sitzungen.';
    state.session_count = parseInt(input.value, 10) || 1;
  }
  show(picker);
  picker.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function validateStep2() {
  if (!state.service_id && !state.leistungDurchPraxis && !state.leistungOffen) {
    const fehler = document.getElementById('serviceError');
    fehler.textContent = 'Bitte eine Leistung auswählen oder „Weiß ich nicht, die Praxis wählt“.';
    fehler.style.display = 'block';
    // Meldung steht unter der Liste; mit der festen Weiter-Leiste (Handy) wäre sie sonst außer Sicht.
    fehler.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    return false;
  }
  return true;
}

// ─── Step 3: Therapeut + Bevorzugte Wochentage & Tageszeit ──────────────────

function initStep3() {
  document.getElementById('step3Back').addEventListener('click', prevStep);
  document.getElementById('step3Next').addEventListener('click', nextStep);

  // Bevorzugte Wochentage (Mehrfachauswahl; "Flexibel" schließt einzelne Tage aus und umgekehrt)
  const dayBtns = Array.from(document.querySelectorAll('#prefDaysGrid .br-day-chip'));
  dayBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.day;
      if (val === 'Flexibel') {
        const aktiv = btn.classList.toggle('selected');
        dayBtns.forEach(b => { if (b !== btn) b.classList.remove('selected'); });
        state.preferred_days = aktiv ? ['Flexibel'] : [];
      } else {
        const flexBtn = dayBtns.find(b => b.dataset.day === 'Flexibel');
        if (flexBtn) flexBtn.classList.remove('selected');
        btn.classList.toggle('selected');
        state.preferred_days = dayBtns
          .filter(b => b.dataset.day !== 'Flexibel' && b.classList.contains('selected'))
          .map(b => b.dataset.day);
      }
      clearFieldError('schedulerError');
    });
  });

  // Bevorzugte Tageszeit (Einzelauswahl)
  const dtBtns = Array.from(document.querySelectorAll('#prefDaytimeGrid .br-day-chip'));
  dtBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      dtBtns.forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      state.preferred_daytime = btn.dataset.daytime || 'Flexibel';
      clearFieldError('schedulerError');
    });
  });

  // Dringlichkeit (Einzelauswahl)
  const urgBtns = Array.from(document.querySelectorAll('#prefUrgencyGrid .br-day-chip'));
  urgBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      urgBtns.forEach(b => b.classList.remove('selected'));
      btn.classList.add('selected');
      state.preferred_urgency = btn.dataset.urgency || 'So bald wie möglich';
    });
  });
}

function formatWunschTageText() {
  if (!state.preferred_days || !state.preferred_days.length) return '–';
  const tage = state.preferred_days.includes('Flexibel')
    ? 'Flexibel (alle Tage)'
    : state.preferred_days.join(', ');
  const tageszeit = state.preferred_daytime || 'Flexibel';
  return `${tage} · ${tageszeit}`;
}

function baueZeitwunschNotiz(basisNotiz) {
  const zeilen = [
    `Zeit: ${formatWunschTageText()}`,
    state.preferred_urgency ? `Wie bald: ${state.preferred_urgency}` : '',
    basisNotiz ? String(basisNotiz).trim() : '',
  ].filter(Boolean);
  return zeilen.join('\n').substring(0, 500);
}

async function loadTeam() {
  const list = document.getElementById('teamList');
  list.innerHTML = '<div class="br-slots-loading"><div class="spinner dark"></div></div>';

  try {
    const data = await apiFetch(`/team/public?owner_id=${encodeURIComponent(state.owner_id)}`);
    teamMembers = Array.isArray(data) ? data : (data.team || data.members || []);
  } catch {
    teamMembers = [];
  }

  list.innerHTML = '';

  // "Keine Präferenz" first
  const anyBtn = buildTeamButton(null, 'Keine Präferenz', true);
  anyBtn.classList.add('selected');
  list.appendChild(anyBtn);

  teamMembers.forEach(m => {
    list.appendChild(buildTeamButton(m.id || m.user_id, m.full_name || m.name || 'Therapeut', false));
  });
}

function buildTeamButton(id, name, generic) {
  const btn = document.createElement('button');
  btn.className = 'br-team-member';
  btn.dataset.id = id || '';

  const avatar = document.createElement('span');
  avatar.className = 'br-avatar' + (generic ? ' generic' : '');
  avatar.textContent = generic ? 'Alle' : getInitials(name);

  const label = document.createElement('span');
  label.textContent = name;

  btn.appendChild(avatar);
  btn.appendChild(label);

  btn.addEventListener('click', () => {
    document.querySelectorAll('.br-team-member').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    state.employee_id = id || null;
  });

  return btn;
}

function initCalendar() {
  const today = new Date();
  calYear = today.getFullYear();
  calMonth = today.getMonth();
  renderCalendar();
}

function renderCalendar() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const maxDate = new Date(today);
  maxDate.setDate(maxDate.getDate() + MAX_DAYS_AHEAD);

  // Prevent going before current month
  const prevBtn = document.getElementById('calPrev');
  const isPastMonth = calYear < today.getFullYear() || (calYear === today.getFullYear() && calMonth <= today.getMonth());
  prevBtn.disabled = isPastMonth;

  // Prevent going beyond max date month
  const nextBtn = document.getElementById('calNext');
  const isMaxMonth = calYear > maxDate.getFullYear() || (calYear === maxDate.getFullYear() && calMonth >= maxDate.getMonth());
  nextBtn.disabled = isMaxMonth;

  const monthNames = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
    'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  document.getElementById('calMonthYear').textContent = `${monthNames[calMonth]} ${calYear}`;

  const grid = document.getElementById('calGrid');
  grid.innerHTML = '';

  const firstDay = new Date(calYear, calMonth, 1);
  // Adjust so Mon=0
  let startDow = firstDay.getDay(); // 0=Sun
  startDow = (startDow + 6) % 7;   // Mon=0

  const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();

  // Leading blanks
  for (let i = 0; i < startDow; i++) {
    const blank = document.createElement('button');
    blank.className = 'br-cal-day empty';
    blank.disabled = true;
    blank.textContent = '';
    grid.appendChild(blank);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const btn = document.createElement('button');
    btn.className = 'br-cal-day';
    btn.textContent = d;

    const cellDate = new Date(calYear, calMonth, d);
    cellDate.setHours(0, 0, 0, 0);
    const isoStr = dateStr(calYear, calMonth, d);

    const isPast = cellDate < today;
    const isTooFar = cellDate > maxDate;

    if (isPast || isTooFar) {
      btn.disabled = true;
    } else {
      const isToday = cellDate.getTime() === today.getTime();
      if (isToday) btn.classList.add('today');
      if (state.preferred_date === isoStr) btn.classList.add('selected');

      btn.addEventListener('click', () => {
        grid.querySelectorAll('.br-cal-day').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        state.preferred_date = isoStr;
        state.preferred_time = null;
        fetchAndRenderSlots(isoStr);
        clearFieldError('schedulerError');
      });
    }

    grid.appendChild(btn);
  }
}

async function fetchAndRenderSlots(date) {
  const slotsList = document.getElementById('slotsList');
  state.preferred_time = null;

  slotsList.innerHTML = '<div class="br-slots-loading"><div class="spinner dark"></div> Zeiten werden geladen…</div>';

  const duration = state.service ? (state.service.duration || 60) : 60;

  try {
    let slots = [];

    if (state.employee_id) {
      // Single therapist
      const cacheKey = `${state.employee_id}|${date}`;
      if (cachedSlots[cacheKey]) {
        slots = cachedSlots[cacheKey];
      } else {
        const data = await apiFetch('/booking/get-slots', {
          method: 'POST',
          body: JSON.stringify({ userId: state.employee_id, date, duration }),
        });
        slots = Array.isArray(data) ? data : (data.slots || []);
        cachedSlots[cacheKey] = slots;
      }
    } else {
      // Aggregate from all team members
      const allSlotSets = await Promise.allSettled(
        teamMembers.map(m => {
          const uid = m.id || m.user_id;
          const cacheKey = `${uid}|${date}`;
          if (cachedSlots[cacheKey]) return Promise.resolve(cachedSlots[cacheKey]);
          return apiFetch('/booking/get-slots', {
            method: 'POST',
            body: JSON.stringify({ userId: uid, date, duration }),
          }).then(data => {
            const s = Array.isArray(data) ? data : (data.slots || []);
            cachedSlots[cacheKey] = s;
            return s;
          });
        })
      );
      const allFlat = allSlotSets
        .filter(r => r.status === 'fulfilled')
        .flatMap(r => r.value);
      // Unique sorted times
      slots = [...new Set(allFlat.map(s => (typeof s === 'string' ? s : s.time || s.start)))].sort();
    }

    renderSlots(slots, date);
  } catch (err) {
    slotsList.innerHTML = '<p class="br-slots-empty">Termine konnten nicht geladen werden. Bitte erneut versuchen.</p>';
  }
}

function renderSlots(slots, date) {
  const slotsList = document.getElementById('slotsList');
  slotsList.innerHTML = '';

  if (!slots || slots.length === 0) {
    slotsList.innerHTML = '<p class="br-slots-empty">Für diesen Tag keine freien Termine. Bitte einen anderen Tag wählen.</p>';
    return;
  }

  const now = new Date();
  const isToday = date === todayStr();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  slots.forEach(s => {
    const time = typeof s === 'string' ? s : (s.time || s.start || '');
    const display = time.substring(0, 5); // "HH:MM"
    const [hh, mm] = display.split(':').map(Number);
    const isPast = isToday && (hh * 60 + mm) <= nowMinutes;

    const btn = document.createElement('button');
    btn.className = 'br-slot';
    btn.textContent = display;
    if (isPast) {
      btn.classList.add('past');
      btn.disabled = true;
      btn.title = 'Dieser Termin liegt in der Vergangenheit.';
    } else {
      if (state.preferred_time === time) btn.classList.add('selected');
      btn.addEventListener('click', () => {
        slotsList.querySelectorAll('.br-slot').forEach(b => b.classList.remove('selected'));
        btn.classList.add('selected');
        state.preferred_time = time;
        clearFieldError('schedulerError');
      });
    }
    slotsList.appendChild(btn);
  });
}

function validateStep3() {
  if (!state.preferred_days || !state.preferred_days.length) {
    showFieldError('schedulerError', 'Bitte mindestens einen bevorzugten Wochentag oder „Flexibel“ auswählen.');
    document.getElementById('schedulerError').style.display = 'block';
    return false;
  }
  return true;
}

// ─── Step 4: Zusatzinfos ────────────────────────────────────────────────────

function initStep4() {
  document.getElementById('step4Back').addEventListener('click', prevStep);
  document.getElementById('step4Next').addEventListener('click', nextStep);

  // Fachbereichsreine, patientenfreundliche Behandlungsarten direkt beim Start setzen
  const bgSel = document.getElementById('bgBehandlungsart');
  if (bgSel) bgSel.innerHTML = behandlungsartOptionsHtml(state.bereich, bgSel.value, 'Bitte wählen…');
  const gkvSel = document.getElementById('gkvHeilmittel');
  if (gkvSel && !state.anliegenAktiv && normalisiereFachbereich(state.bereich)) {
    gkvSel.innerHTML = behandlungsartOptionsHtml(state.bereich, gkvSel.value, 'Bitte wählen…');
  }

  // GKV Unterschrift toggle — ohne Unterschrift keine Anfrage
  document.querySelectorAll('input[name="gkvUnterschrift"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const block = document.getElementById('gkvUnterschriftBlock');
      const rest = document.getElementById('gkvRestFields');
      if (radio.value === 'nein' && radio.checked) {
        show(block);
        hide(rest);
      } else if (radio.value === 'ja' && radio.checked) {
        hide(block);
        show(rest);
      }
    });
  });

  // PKV ueberweisung toggle
  document.querySelectorAll('input[name="pkvUeberweisung"]').forEach(radio => {
    radio.addEventListener('change', () => {
      const pkvArztWrap = document.getElementById('pkvArztWrap');
      if (radio.value === 'ja' && radio.checked) {
        show(pkvArztWrap);
      } else if (radio.value === 'nein' && radio.checked) {
        hide(pkvArztWrap);
      }
    });
  });

  // Freiwilliger Dokument-Upload (PDF, JPG, PNG, WebP, max. 5 MB)
  const dokInput = document.getElementById('brDokInput');
  const dokBtn = document.getElementById('brDokBtn');
  const dokFile = document.getElementById('brDokFile');
  const dokName = document.getElementById('brDokName');
  const dokClear = document.getElementById('brDokClear');
  const dokErr = document.getElementById('brDokError');
  const ERLAUBTE_MIME = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  const MAX_BYTES = 5 * 1024 * 1024;

  const setzeDokFehler = (msg) => {
    if (!dokErr) return;
    dokErr.textContent = msg || '';
    dokErr.style.display = msg ? 'block' : 'none';
  };
  const leereDok = () => {
    state.dokument = null;
    if (dokInput) dokInput.value = '';
    if (dokName) dokName.textContent = '';
    if (dokFile) dokFile.hidden = true;
    setzeDokFehler('');
  };

  dokBtn?.addEventListener('click', () => dokInput?.click());
  dokClear?.addEventListener('click', leereDok);
  dokInput?.addEventListener('change', () => {
    setzeDokFehler('');
    const f = dokInput.files?.[0];
    if (!f) return;
    if (f.size > MAX_BYTES) {
      leereDok();
      setzeDokFehler('Die Datei ist größer als 5 MB. Bitte wählen Sie eine kleinere Datei.');
      return;
    }
    const extOk = /\.(pdf|jpe?g|png|webp)$/i.test(f.name || '');
    if (f.type && !ERLAUBTE_MIME.includes(f.type) && !extOk) {
      leereDok();
      setzeDokFehler('Bitte wählen Sie ein Foto (JPG, PNG, WebP) oder eine PDF-Datei.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        leereDok();
        setzeDokFehler('Die Datei konnte nicht gelesen werden.');
        return;
      }
      state.dokument = { dataBase64: dataUrl, filename: f.name || 'arztmeldung', size: f.size };
      if (dokName) dokName.textContent = `${state.dokument.filename} (${Math.max(1, Math.round(f.size / 1024))} KB)`;
      if (dokFile) dokFile.hidden = false;
    };
    reader.onerror = () => {
      leereDok();
      setzeDokFehler('Die Datei konnte nicht gelesen werden.');
    };
    reader.readAsDataURL(f);
  });

  // Direktes Notizfeld in Schritt 4 (synchronisiert mit Schritt 6)
  const s4Notizen = document.getElementById('step4Notizen');
  const s4Counter = document.getElementById('step4NotizenCount');
  s4Notizen?.addEventListener('input', () => {
    const val = s4Notizen.value;
    state.notizen = val;
    if (s4Counter) {
      s4Counter.textContent = String(val.length);
      s4Counter.closest('.br-char-count')?.classList.toggle('warn', val.length > 450);
    }
    const s6 = document.getElementById('notizen');
    const s6c = document.getElementById('notizenCount');
    if (s6 && s6.value !== val) s6.value = val;
    if (s6c) {
      s6c.textContent = String(val.length);
      s6c.closest('.br-char-count')?.classList.toggle('warn', val.length > 450);
    }
  });
}

function showStep4Fields() {
  hide('fields-gkv');
  hide('fields-pkv');
  hide('fields-selbstzahler');
  hide('fields-bg');

  const extras = document.getElementById('step4Extras');
  if (extras) extras.hidden = state.payment_type === 'selbstzahler';
  const s4Notizen = document.getElementById('step4Notizen');
  const s4Counter = document.getElementById('step4NotizenCount');
  if (s4Notizen && s4Notizen.value !== (state.notizen || '')) {
    s4Notizen.value = state.notizen || '';
    if (s4Counter) s4Counter.textContent = String(s4Notizen.value.length);
  }

  const desc = document.getElementById('step4Desc');
  switch (state.payment_type) {
    case 'gkv':
      show('fields-gkv');
      desc.textContent = 'Bitte füllen Sie die Angaben zur Verordnung aus.';
      break;
    case 'pkv':
      show('fields-pkv');
      desc.textContent = 'Angaben zu Ihrer Privatversicherung.';
      break;
    case 'selbstzahler':
      show('fields-selbstzahler');
      desc.textContent = 'Keine weiteren Angaben erforderlich.';
      break;
    case 'bg':
      show('fields-bg');
      desc.textContent = 'Bitte füllen Sie die Angaben zum Arbeitsunfall aus.';
      break;
  }
}

async function loadKrankenkassen() {
  const sel = document.getElementById('gkvKrankenkasse');
  sel.innerHTML = '<option value="">Wird geladen…</option>';
  try {
    const data = await apiFetch(`/krankenkassen?owner_id=${encodeURIComponent(state.owner_id)}`);
    const list = Array.isArray(data) ? data : (data.krankenkassen || []);
    sel.innerHTML = '<option value="">Bitte wählen…</option>';
    list.forEach(kk => {
      const opt = document.createElement('option');
      // canli-test P2 30.09: der Name, nicht die UUID — Zusammenfassung, Owner-Detail und die
      // IK-Auflösung am Server (kostentraegerIkAufloesen, nach Name) lesen diesen Wert.
      opt.value = kk.name || kk.bezeichnung || kk.id;
      opt.textContent = kk.name || kk.bezeichnung || kk.id;
      sel.appendChild(opt);
    });
  } catch {
    sel.innerHTML = '<option value="">Laden fehlgeschlagen — bitte manuell eingeben</option>';
    // Replace with text input fallback
    const wrapper = sel.closest('.br-field');
    if (wrapper && !wrapper.querySelector('#gkvKrankenkasseText')) {
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.id = 'gkvKrankenkasseText';
      inp.placeholder = 'z.B. AOK Bayern';
      wrapper.insertBefore(inp, sel.nextSibling);
      sel.style.display = 'none';
    }
  }
}

/** Klartext fuer `behandlungsart`: Podologie -> Rezept-Wortlaut/feste Zeile, sonst der Katalog-Wert. */
function behandlungsartAktuell() {
  if (state.anliegenAktiv) return behandlungsartFuer(state.anliegen, state.payment_type, state.heilmittel_wahl);
  return state.behandlungsart;
}

/** Schritt 4: Katalog-Select (andere Fachbereiche) oder Rezept-Wortlaut-Optionen (Podologie). */
function zeigeHeilmittelFrage() {
  const selWrap = document.getElementById('gkvHeilmittelWrap');
  const wahlWrap = document.getElementById('gkvHeilmittelWahlWrap');
  if (!selWrap || !wahlWrap) return;
  if (!state.anliegenAktiv) { selWrap.hidden = false; wahlWrap.hidden = true; return; }
  selWrap.hidden = true;
  const f = heilmittelFrage(state.anliegen, state.payment_type);
  if (!f || f.typ !== 'wahl') { wahlWrap.hidden = true; state.heilmittel_wahl = null; return; }
  const box = document.getElementById('gkvHeilmittelWahl');
  if (!box.children.length) {
    f.optionen.forEach(text => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'br-hb-antwort';
      b.textContent = text;
      b.addEventListener('click', () => {
        // Zweiter Tap auf dieselbe Option nimmt die Wahl zurueck (freiwillig).
        state.heilmittel_wahl = state.heilmittel_wahl === text ? null : text;
        box.querySelectorAll('.br-hb-antwort').forEach(x => x.classList.toggle('selected', x.textContent === state.heilmittel_wahl));
      });
      box.appendChild(b);
    });
  }
  wahlWrap.hidden = false;
}

function validateStep4() {
  let ok = true;
  clearAllErrors();

  if (state.payment_type === 'gkv') {
    const usR = document.querySelector('input[name="gkvUnterschrift"]:checked');
    if (!usR) {
      showFieldError('gkvUnterschriftError', 'Bitte auswählen.');
      document.getElementById('gkvUnterschriftError').style.display = 'block';
      return false;
    }
    if (usR.value === 'nein') {
      // Anfrage bewusst blockiert — Erklärtext ist bereits sichtbar (gkvUnterschriftBlock).
      return false;
    }

    const kk = document.getElementById('gkvKrankenkasse');
    const kkText = document.getElementById('gkvKrankenkasseText');
    const kkVal = (kkText && kkText.style.display !== 'none') ? kkText.value.trim() : kk.value;
    if (!kkVal) { fieldError('gkvKrankenkasse', 'gkvKrankenkasseError', 'Bitte Krankenkasse auswählen.'); ok = false; }
    else state.krankenkasse = kkVal;

    const arzt = document.getElementById('gkvArzt').value.trim();
    if (!arzt) { fieldError('gkvArzt', 'gkvArztError', 'Bitte Arztname eingeben.'); ok = false; }
    else state.arzt_name = arzt;

    const vd = document.getElementById('gkvVerordDatum').value;
    if (!vd) { fieldError('gkvVerordDatum', 'gkvVerordDatumError', 'Bitte Verordnungsdatum eingeben.'); ok = false; }
    else state.verordnung_datum = vd;

    state.icd10_diagnose = document.getElementById('gkvIcd10').value.trim() || null;
    state.diagnosegruppe = document.getElementById('gkvDiagnosegruppe').value.trim() || null;

    // Podologie (Anliegen aktiv): Rezept-Wortlaut, freiwillig — nie blockierend.
    if (!state.anliegenAktiv) {
      const hm = document.getElementById('gkvHeilmittel').value;
      if (!hm) { fieldError('gkvHeilmittel', 'gkvHeilmittelError', 'Bitte Heilmittel auswählen.'); ok = false; }
      else state.behandlungsart = hm;
    }

    const anzahl = document.getElementById('gkvAnzahl').value;
    if (!anzahl || parseInt(anzahl, 10) < 1) { fieldError('gkvAnzahl', 'gkvAnzahlError', 'Bitte Anzahl eingeben.'); ok = false; }
    else state.verordnung_sitzungen = parseInt(anzahl, 10);

    const freq = document.getElementById('gkvFrequenz').value;
    if (!freq) { fieldError('gkvFrequenz', 'gkvFrequenzError', 'Bitte Frequenz wählen.'); ok = false; }
    else state.frequenz = freq;

    const vtRadio = document.querySelector('input[name="verordnungTyp"]:checked');
    if (!vtRadio) { showFieldError('gkvVerordnungTypError', 'Bitte Art der Verordnung wählen.'); document.getElementById('gkvVerordnungTypError').style.display = 'block'; ok = false; }
    else state.verordnung_typ = vtRadio.value;

    state.doppelbehandlung = document.getElementById('gkvDoppelbehandlung').checked;
  }

  if (state.payment_type === 'pkv') {
    state.pkv_versicherung = document.getElementById('pkvVersicherung').value.trim() || null;
    const ueR = document.querySelector('input[name="pkvUeberweisung"]:checked');
    if (!ueR) {
      showFieldError('pkvUeberweisungError', 'Bitte auswählen.');
      document.getElementById('pkvUeberweisungError').style.display = 'block';
      ok = false;
    } else {
      state.arzt_ueberweisung = ueR.value === 'ja';
      if (state.arzt_ueberweisung) {
        const arztName = document.getElementById('pkvArzt').value.trim();
        if (!arztName) { fieldError('pkvArzt', 'pkvArztError', 'Bitte Arztname eingeben.'); ok = false; }
        else state.arzt_ueberweisung_name = arztName;
      }
    }
  }

  if (state.payment_type === 'bg') {
    const ak = document.getElementById('bgAktenzeichen').value.trim();
    if (!ak) { fieldError('bgAktenzeichen', 'bgAktenzeichenError', 'Bitte Aktenzeichen eingeben.'); ok = false; }
    else state.bg_aktenzeichen = ak;

    const bgN = document.getElementById('bgName').value.trim();
    if (!bgN) { fieldError('bgName', 'bgNameError', 'Bitte BG-Name eingeben.'); ok = false; }
    else state.bg_name = bgN;

    const ufd = document.getElementById('bgUnfalldatum').value;
    if (!ufd) { fieldError('bgUnfalldatum', 'bgUnfalldatumError', 'Bitte Unfalldatum eingeben.'); ok = false; }
    else state.unfalldatum = ufd;

    state.durchgangsarzt = document.getElementById('bgDurchgangsarzt').value.trim() || null;
    state.bg_diagnose = document.getElementById('bgDiagnose').value.trim() || null;

    const bgBeh = document.getElementById('bgBehandlungsart').value;
    if (!bgBeh) { fieldError('bgBehandlungsart', 'bgBehandlungsartError', 'Bitte Behandlungsart wählen.'); ok = false; }
    else state.bg_behandlungsart = bgBeh;

    const bgAnz = document.getElementById('bgAnzahl').value;
    if (!bgAnz || parseInt(bgAnz, 10) < 1) { fieldError('bgAnzahl', 'bgAnzahlError', 'Bitte Anzahl eingeben.'); ok = false; }
    else state.bg_anzahl = parseInt(bgAnz, 10);

    const bgFq = document.getElementById('bgFrequenz').value;
    if (!bgFq) { fieldError('bgFrequenz', 'bgFrequenzError', 'Bitte Frequenz wählen.'); ok = false; }
    else state.bg_frequenz = bgFq;
  }

  return ok;
}

// ─── Step 5: Patientendaten ─────────────────────────────────────────────────

function initStep5() {
  const patGeburt = /** @type {HTMLInputElement} */ (document.getElementById('patGeburt'));
  patGeburt.max = heuteIso();
  macheDreiteilig(patGeburt);
  document.getElementById('step5Back').addEventListener('click', prevStep);
  document.getElementById('step5Next').addEventListener('click', nextStep);
}

/** Heutiges Datum (Ortszeit) als JJJJ-MM-TT. */
function heuteIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function validateStep5() {
  let ok = true;

  const vname = document.getElementById('patVorname').value.trim();
  if (!vname) { fieldError('patVorname', 'patVornameError', 'Bitte Vorname eingeben.'); ok = false; }

  const nname = document.getElementById('patNachname').value.trim();
  if (!nname) { fieldError('patNachname', 'patNachnameError', 'Bitte Nachname eingeben.'); ok = false; }

  const geb = document.getElementById('patGeburt').value;
  if (!geb) { fieldError('patGeburt', 'patGeburtError', datumHinweis(/** @type {HTMLInputElement} */ (document.getElementById('patGeburt'))) || 'Bitte Geburtsdatum eingeben.'); ok = false; }
  // Gleiche Grenze wie der Server (widget-guards.js): nicht vor 1900, nicht in der Zukunft.
  else if (geb < '1900-01-01' || geb > heuteIso()) { fieldError('patGeburt', 'patGeburtError', 'Bitte prüfen Sie das Geburtsdatum.'); ok = false; }

  const email = document.getElementById('patEmail').value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fieldError('patEmail', 'patEmailError', 'Bitte gültige E-Mail-Adresse eingeben.');
    ok = false;
  }
  // Ohne E-Mail und Telefon kann die Praxis nicht antworten (Server prüft dasselbe, 10.12.2026).
  if (!email && !document.getElementById('patTelefon').value.trim()) {
    fieldError('patTelefon', 'patTelefonError', 'Bitte geben Sie E-Mail oder Telefon an.');
    document.getElementById('patEmail').classList.add('error');
    ok = false;
  }

  if (ok) {
    state.patient = {
      vorname: vname,
      nachname: nname,
      geburtsdatum: geb,
      email: email || null,
      telefon: document.getElementById('patTelefon').value.trim() || null,
    };
  }

  return ok;
}

// ─── Step 6: Summary + DSGVO + Submit ──────────────────────────────────────

function initStep6() {
  document.getElementById('step6Back').addEventListener('click', prevStep);
  document.getElementById('submitBtn').addEventListener('click', handleSubmit);

  const notizen = document.getElementById('notizen');
  const counter = document.getElementById('notizenCount');
  notizen.addEventListener('input', () => {
    const len = notizen.value.length;
    counter.textContent = len;
    counter.closest('.br-char-count').classList.toggle('warn', len > 450);
    state.notizen = notizen.value;
    const s4 = document.getElementById('step4Notizen');
    const s4c = document.getElementById('step4NotizenCount');
    if (s4 && s4.value !== notizen.value) s4.value = notizen.value;
    if (s4c) {
      s4c.textContent = String(len);
      s4c.closest('.br-char-count')?.classList.toggle('warn', len > 450);
    }
  });
}

function buildSummary() {
  const rows = document.getElementById('summaryRows');
  rows.innerHTML = '';

  const payLabels = { gkv: 'GKV (Kassenpatient)', pkv: 'PKV (Privatpatient)', selbstzahler: 'Selbstzahler', bg: 'BG (Berufsgenossenschaft)' };

  const data = [
    { label: 'Patient', value: state.isNewPatient ? (state.patient.vorname ? `${state.patient.vorname} ${state.patient.nachname}` : 'Neuer Patient') : (state.patient_display || 'Bestehender Patient') },
    ...(state.anliegenAktiv && state.anliegen ? [{ label: 'Anliegen', value: findAnliegen(state.anliegen).titel + (state.hausbesuch ? ' (Hausbesuch)' : '') }] : []),
    { label: 'Zahlungsart', value: payLabels[state.payment_type] || state.payment_type },
    { label: 'Leistung', value: state.service ? state.service.name : (state.leistungOffen ? 'Wählt die Praxis' : '–') },
    { label: 'Sitzungen', value: (state.payment_type === 'gkv' || state.payment_type === 'bg') ? (state.verordnung_sitzungen || state.bg_anzahl || '–') : state.session_count },
    { label: 'Bevorzugte Tage', value: formatWunschTageText() },
    ...(state.preferred_urgency ? [{ label: 'Wie bald', value: state.preferred_urgency }] : []),
    { label: 'Therapeut', value: state.employee_id ? (() => { const m = teamMembers.find(x => (x.id || x.user_id) === state.employee_id); return m?.full_name || m?.name || 'Gewählt'; })() : 'Keine Präferenz' },
  ];

  // Add payment-specific fields
  if (state.payment_type === 'gkv' && state.krankenkasse) {
    data.push({ label: 'Krankenkasse', value: state.krankenkasse });
    if (state.arzt_name) data.push({ label: 'Verordnender Arzt', value: state.arzt_name });
    if (state.diagnosegruppe) data.push({ label: 'Diagnosegruppe', value: state.diagnosegruppe });
  }
  if ((state.payment_type === 'gkv' && state.krankenkasse) || state.payment_type === 'pkv') {
    const ba = behandlungsartAktuell();
    if (ba) data.push({ label: 'Heilmittel', value: ba });
  }
  if (state.payment_type === 'bg' && state.bg_name) {
    data.push({ label: 'Berufsgenossenschaft', value: state.bg_name });
    if (state.bg_aktenzeichen) data.push({ label: 'Aktenzeichen', value: state.bg_aktenzeichen });
    if (state.bg_behandlungsart) data.push({ label: 'Behandlungsart', value: state.bg_behandlungsart });
  }
  if (state.dokument?.filename) {
    data.push({ label: 'Arztmeldung / Verordnung', value: state.dokument.filename });
  }

  data.forEach(row => {
    const div = document.createElement('div');
    div.className = 'br-summary-row';
    div.innerHTML = `<span class="sum-label">${escHtml(row.label)}</span><span class="sum-value">${escHtml(String(row.value))}</span>`;
    rows.appendChild(div);
  });
}

async function handleSubmit() {
  clearAllErrors();
  // Keine Pflicht-Checkboxen mehr (legal-de 09.10.2026): Rechtsgrundlage ist Art. 6(1)(b) /
  // 9(2)(h) + § 22 BDSG, nicht Einwilligung — an ihrer Stelle steht ein Hinweissatz.

  const submitBtn = document.getElementById('submitBtn');
  const submitError = document.getElementById('submitError');
  submitError.style.display = 'none';
  setLoading(submitBtn, true);
  document.getElementById('submitLabel').textContent = 'Wird gesendet…';

  const payload = {
    owner_id: state.owner_id,
    patient_id: state.isNewPatient ? null : state.patient_id,
    patient: state.isNewPatient ? state.patient : undefined,
    payment_type: state.payment_type,
    service_id: state.service_id,
    employee_id: state.employee_id,
    preferred_date: state.preferred_date,
    preferred_time: state.preferred_time,
    session_count: (state.payment_type === 'gkv' || state.payment_type === 'bg')
      ? (state.verordnung_sitzungen || state.bg_anzahl || 1)
      : state.session_count,
    // GKV
    krankenkasse: state.krankenkasse,
    arzt_name: state.arzt_name,
    verordnung_datum: state.verordnung_datum,
    // GKV trägt die Diagnose in icd10_diagnose ein, BG in bg_diagnose — beides landet
    // in derselben Spalte. Stand hier zweimal im Objekt (einmal hier, einmal unten im
    // BG-Block); der zweite Eintrag gewann und lieferte zufällig dasselbe Ergebnis.
    icd10_diagnose: state.icd10_diagnose || state.bg_diagnose,
    diagnosegruppe: state.diagnosegruppe,
    behandlungsart: behandlungsartAktuell() || state.bg_behandlungsart,
    verordnung_sitzungen: state.verordnung_sitzungen || state.bg_anzahl,
    frequenz: state.frequenz || state.bg_frequenz,
    verordnung_typ: state.verordnung_typ,
    doppelbehandlung: state.doppelbehandlung,
    // PKV
    pkv_versicherung: state.pkv_versicherung,
    arzt_ueberweisung: state.arzt_ueberweisung,
    arzt_ueberweisung_name: state.arzt_ueberweisung_name,
    // BG
    bg_aktenzeichen: state.bg_aktenzeichen,
    bg_name: state.bg_name,
    unfalldatum: state.unfalldatum,
    durchgangsarzt: state.durchgangsarzt,
    // common
    // Anliegen (Podologie) steht als erste Zeile in notizen — booking_requests hat
    // keine eigene Spalte; die Praxis sieht die Zeile im Anfragen-Detail.
    notizen: baueZeitwunschNotiz(state.anliegenAktiv ? anliegenNotiz(state.anliegen, { hausbesuch: state.hausbesuch, adresse: state.hausbesuch_adresse, hbAufRezept: state.hb_auf_rezept }, state.notizen) : (state.notizen || '')),
    dokument: state.dokument ? { dataBase64: state.dokument.dataBase64, filename: state.dokument.filename } : undefined,
    // Nur noch für ältere Backends (Pflichtfeld bis K2b.15); das neue Backend ignoriert es
    // und speichert keine Einwilligung mehr (legal-de 09.10.2026). Entfällt mit :stable.
    dsgvo_consent: true,
    website: document.getElementById('requestWebsite')?.value || '',
  };

  try {
    const result = await sendeMitPow(anfragePow, (pow) => apiFetch('/booking-request/create', {
      method: 'POST', body: JSON.stringify(pow ? { ...payload, pow } : payload),
    }));
    showSuccessScreen(!result?.id, Boolean(result?.mail_aktiv));
  } catch (err) {
    submitError.textContent = `Fehler beim Senden: ${err.message}. Bitte erneut versuchen.`;
    submitError.style.display = 'block';
    setLoading(submitBtn, false);
    document.getElementById('submitLabel').textContent = 'Anfrage senden';
  }
}

function showSuccessScreen(neutral = false, mailAktiv = false) {
  hide('step-6');
  document.querySelectorAll('.br-step').forEach(s => s.classList.remove('active'));
  hide('progressBar');

  const successScreen = document.getElementById('successScreen');
  successScreen.classList.add('active');

  const titleEl = document.getElementById('successTitle') || document.querySelector('.br-result-title');
  const bodyEl = document.getElementById('successBody') || document.querySelector('.br-result-body');
  const emailNote = document.getElementById('successEmailNote');
  if (emailNote) hide(emailNote);

  if (neutral) {
    if (titleEl) titleEl.textContent = 'Anfrage verarbeitet';
    if (bodyEl) bodyEl.textContent = 'Vielen Dank.';
    if (emailNote) hide(emailNote);
    return;
  }

  if (titleEl) titleEl.textContent = 'Ihre Anfrage wurde erfolgreich gesendet!';
  if (bodyEl) bodyEl.textContent = 'Die Praxis wird sich baldmöglichst mit Ihnen in Verbindung setzen.';
  const email = state.isNewPatient ? state.patient.email : null;
  if (email && mailAktiv) {
    document.getElementById('successEmailAddr').textContent = email;
    show(emailNote);
  }
}

// ─── Cancel flow (A3: rein lesende Vorschau + Serienauswahl, Mailscanner-sicher) ─

function formatCancelDatum(dateStr) {
  if (!dateStr) return 'Termin';
  const dt = new Date(`${dateStr}T12:00:00`);
  if (Number.isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
}

function cancelSperrLabel(code) {
  if (code === 'past') return 'Vergangen';
  if (code === 'already_cancelled') return 'Bereits storniert';
  return 'Nicht online stornierbar';
}

async function handleCancelFlow(requestId, token) {
  hide('progressBar');
  document.querySelectorAll('.br-step').forEach(s => s.classList.remove('active'));
  document.getElementById('cancelScreen').classList.add('active');

  const bodyEl = document.getElementById('cancelBody');
  const wrapEl = document.getElementById('cancelSeriesWrap');
  const listEl = document.getElementById('cancelSeriesList');
  const selectAllBtn = document.getElementById('cancelSelectAllBtn');
  const btn = document.getElementById('confirmCancelBtn');
  const status = document.getElementById('cancelStatus');

  let serienModus = false;
  let einzelBookingId = null;

  // 1. Rein lesende Vorschau (0 DB-Writes gegen Mailscanner); bei 404 (Übergangsfenster) Fallback auf einfachen Bestätigungs-Button.
  try {
    const res = await fetch(`${API_BASE}/booking-request/cancel-preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ request_id: requestId, token }),
    });
    if (res.status === 404) {
      if (bodyEl) bodyEl.textContent = 'Möchten Sie Ihre Terminanfrage wirklich stornieren?';
      btn.hidden = false;
    } else if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      if (bodyEl) bodyEl.textContent = errJson.error || 'Dieser Storno-Link ist ungültig oder abgelaufen.';
      btn.hidden = true;
      return;
    } else {
      const vorschau = await res.json();
      const praxis = vorschau.business_name ? ` bei ${vorschau.business_name}` : '';
      if (vorschau.request_status === 'cancelled' || vorschau.request_status === 'declined') {
        if (bodyEl) bodyEl.textContent = `Diese Terminanfrage${praxis} wurde bereits storniert.`;
        btn.hidden = true;
        return;
      }
      const termine = Array.isArray(vorschau.bookings) ? vorschau.bookings : [];
      if (!termine.length) {
        if (bodyEl) bodyEl.textContent = `Möchten Sie Ihre offene Terminanfrage${praxis} wirklich stornieren?`;
        btn.hidden = false;
      } else if (termine.length === 1) {
        const t = termine[0];
        if (!t.cancellable) {
          if (bodyEl) bodyEl.textContent = `Ihr Termin am ${formatCancelDatum(t.date)}${t.time ? ` um ${t.time} Uhr` : ''}${praxis} kann nicht mehr online storniert werden (${cancelSperrLabel(t.reason_code)}). Bitte kontaktieren Sie die Praxis telefonisch.`;
          btn.hidden = true;
          return;
        }
        einzelBookingId = t.id;
        if (bodyEl) bodyEl.textContent = `Möchten Sie Ihren Termin am ${formatCancelDatum(t.date)}${t.time ? ` um ${t.time} Uhr` : ''}${praxis} wirklich stornieren?`;
        btn.textContent = 'Ja, Termin stornieren';
        btn.hidden = false;
      } else {
        serienModus = true;
        const stornierbar = termine.filter(t => t.cancellable);
        if (wrapEl && listEl) {
          wrapEl.hidden = false;
          listEl.innerHTML = termine.map((t) => {
            const datumText = `${formatCancelDatum(t.date)}${t.time ? ` · ${t.time} Uhr` : ''}`;
            const leistung = t.service_title ? ` — ${escHtml(t.service_title)}` : '';
            if (t.cancellable) {
              return `<label class="br-cancel-item" style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border,#d8dde6);border-radius:10px;cursor:pointer;background:var(--bg-card-solid,#fff);">
                <input type="checkbox" class="br-cancel-cb" value="${escHtml(t.id)}" />
                <span><strong>${escHtml(datumText)}</strong>${leistung}</span>
              </label>`;
            }
            return `<div class="br-cancel-item br-cancel-item--locked" style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--border,#d8dde6);border-radius:10px;opacity:0.65;">
              <span>${escHtml(datumText)}${leistung}</span>
              <span style="font-size:12px;white-space:nowrap;">${escHtml(cancelSperrLabel(t.reason_code))}</span>
            </div>`;
          }).join('');
        }
        if (!stornierbar.length) {
          if (bodyEl) bodyEl.textContent = `Für Ihre Terminserie${praxis} sind keine zukünftigen Termine mehr online stornierbar. Bitte kontaktieren Sie die Praxis telefonisch.`;
          btn.hidden = true;
          return;
        }
        if (bodyEl) bodyEl.textContent = `Bitte wählen Sie die Termine Ihrer Serie${praxis} aus, die Sie stornieren möchten:`;
        const aktualisiereKnopf = () => {
          const n = listEl ? listEl.querySelectorAll('.br-cancel-cb:checked').length : 0;
          btn.disabled = n === 0;
          btn.textContent = n > 0 ? `${n} Termin${n === 1 ? '' : 'e'} stornieren` : 'Bitte Termine auswählen';
        };
        listEl?.addEventListener('change', aktualisiereKnopf);
        if (selectAllBtn && stornierbar.length > 1) {
          selectAllBtn.hidden = false;
          selectAllBtn.addEventListener('click', () => {
            listEl?.querySelectorAll('.br-cancel-cb').forEach((cb) => { cb.checked = true; });
            aktualisiereKnopf();
          });
        }
        aktualisiereKnopf();
        btn.hidden = false;
      }
    }
  } catch {
    if (bodyEl) bodyEl.textContent = 'Möchten Sie Ihre Terminanfrage wirklich stornieren?';
    btn.hidden = false;
  }

  btn.addEventListener('click', async () => {
    const selectedIds = serienModus
      ? Array.from(listEl?.querySelectorAll('.br-cancel-cb:checked') || []).map(cb => cb.value)
      : (einzelBookingId ? [einzelBookingId] : null);
    if (serienModus && (!selectedIds || !selectedIds.length)) {
      status.textContent = 'Bitte wählen Sie mindestens einen Termin aus.';
      status.style.color = 'var(--error)';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Wird storniert…';
    status.textContent = '';

    try {
      const ergebnis = await apiFetch('/booking-request/cancel', {
        method: 'POST',
        body: JSON.stringify({
          request_id: requestId,
          token,
          ...(selectedIds ? { booking_ids: selectedIds } : {}),
        }),
      });
      btn.style.display = 'none';
      if (selectAllBtn) selectAllBtn.hidden = true;
      listEl?.querySelectorAll('.br-cancel-cb').forEach((cb) => { cb.disabled = true; });
      const n = Number(ergebnis?.cancelled_count || 0);
      const rest = Number(ergebnis?.remaining_active_count || 0);
      if (serienModus && rest > 0) {
        status.textContent = `${n} ausgewählte${n === 1 ? 'r Termin wurde' : ' Termine wurden'} erfolgreich storniert. Weitere Termine Ihrer Serie bleiben bestehen.`;
      } else {
        status.textContent = n > 1 ? `Alle ${n} ausgewählten Termine wurden erfolgreich storniert.` : 'Ihr Termin wurde erfolgreich storniert.';
      }
      status.style.color = 'var(--success)';
    } catch (err) {
      btn.disabled = false;
      btn.textContent = serienModus ? 'Ausgewählte Termine stornieren' : 'Ja, stornieren';
      status.textContent = `Fehler: ${err.message}`;
      status.style.color = 'var(--error)';
    }
  });
}

// ─── Alternativtermin annehmen ────────────────────────────────────────────────
// Der Patient kommt über einen Link aus der Gegenangebots-Mail. Der Termin wird
// erst auf Knopfdruck gebucht — ein Klick auf einen Mail-Link ist noch keine
// bewusste Zusage, und Mailprogramme öffnen Links teilweise selbst vor.

async function handleAcceptFlow(requestId, slot, token) {
  hide('progressBar');
  document.querySelectorAll('.br-step').forEach(s => s.classList.remove('active'));
  document.getElementById('acceptScreen').classList.add('active');

  const body = document.getElementById('acceptBody');
  const btn = document.getElementById('confirmAcceptBtn');
  const status = document.getElementById('acceptStatus');

  body.textContent = 'Bitte bestätigen Sie den vorgeschlagenen Termin.';
  btn.hidden = false;

  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Wird gebucht…';
    status.textContent = '';

    try {
      const res = await apiFetch('/booking-request/accept-offer', {
        method: 'POST',
        body: JSON.stringify({ request_id: requestId, slot, token }),
      });
      btn.style.display = 'none';
      const datum = res?.date ? new Date(`${res.date}T12:00:00`).toLocaleDateString('de-DE') : '';
      body.textContent = datum
        ? `Ihr Termin am ${datum} um ${res.time} Uhr ist bestätigt.`
        : 'Ihr Termin ist bestätigt.';
      status.textContent = 'Wir freuen uns auf Ihren Besuch.';
      status.style.color = 'var(--success)';
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Termin verbindlich annehmen';
      status.textContent = err.message;
      status.style.color = 'var(--error)';
    }
  });
}

// ─── Step entry side-effects ──────────────────────────────────────────────────

function onStepEnter(logicalStep) {
  rebuildStepSequence();

  switch (logicalStep) {
    case 2:
      // Load services if not yet loaded — Podologie jedes Mal (Liste hängt vom Anliegen ab)
      if (state.anliegenAktiv || !document.getElementById('servicesGrid').children.length) {
        loadServices();
      } else if (state.leistungenAlle.length) {
        zeichneLeistungen(); // Zahlungsart kann sich geändert haben: Position der Karte „Praxis wählt“
      }
      // Update session picker max based on payment type
      if (state.service_id || state.leistungOffen) showSessionPicker();
      break;
    case 3:
      loadTeam();
      break;
    case 4:
      showStep4Fields();
      zeigeHeilmittelFrage();
      if (state.payment_type === 'gkv') loadKrankenkassen();
      break;
    case 6:
      buildSummary();
      break;
  }
}

// ─── Validation dispatcher ────────────────────────────────────────────────────

function validateCurrentStep() {
  switch (currentLogicalStep()) {
    case 0: return validateStep0();
    case 1: return validateStep1();
    case 2: return validateStep2();
    case 3: return validateStep3();
    case 4: return validateStep4();
    case 5: return validateStep5();
    case 6: return true; // submit handles its own validation
    default: return true;
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function escHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

async function init() {
  const params = new URLSearchParams(window.location.search);
  const businessId = params.get('business');
  const cancelId = params.get('cancel');
  const cancelToken = params.get('token');
  const acceptId = params.get('accept');
  const acceptSlot = params.get('slot');

  // Alternativtermin aus der Gegenangebots-Mail annehmen
  if (acceptId && acceptSlot !== null && cancelToken) {
    // S-75#4: Token sofort aus der Browser-Adressleiste/History entfernen.
    try { window.history?.replaceState?.(null, '', window.location.pathname); } catch { /* noop */ }
    state.owner_id = businessId || null;
    handleAcceptFlow(acceptId, Number(acceptSlot), cancelToken);
    return;
  }

  // Cancel flow
  if (cancelId && cancelToken) {
    // S-75#4: Token sofort aus der Browser-Adressleiste/History entfernen.
    try { window.history?.replaceState?.(null, '', window.location.pathname); } catch { /* noop */ }
    state.owner_id = businessId || null;
    handleCancelFlow(cancelId, cancelToken);
    return;
  }

  // Zwei Linkschemata, beide gueltig: ?business=<owner_id> und ?u=<slug> (wie booking.html).
  let ownerId = null;
  let recht = null;
  try {
    const sb = await getPublicClient();
    const kn = await ladeKennung(sb, window.location.search);
    ownerId = kn?.ownerId || null;
    // Fachbereich der Praxis: Podologie bekommt die Anliegen-Auswahl.
    if (ownerId) {
      const { data: bereich } = await sb.rpc('public_praxis_sector', { p_owner_id: ownerId });
      state.bereich = bereich || null;
      setzeLeistungsFachbereich(state.bereich);
      passeAnfrageTexteAn(document, state.bereich);
      // K2b.15: Impressum/Datenschutz der Praxis (legal-de 09.10.2026).
      recht = await praxisRechtstexteAnbringen({ sb, ownerId, businessId: kn.businessId, employeeId: kn.employeeId || null, istKutu: IST_KUTU });
    }
  } catch (e) {
    console.error('[booking-request] Praxis-Aufloesung:', e);
  }
  if (!ownerId) {
    document.getElementById('errorScreen').classList.add('active');
    return;
  }
  // Ohne Praxisname + Anschrift kein Formular (kein Verantwortlicher benennbar).
  if (!recht?.vollstaendig) {
    const screen = document.getElementById('errorScreen');
    screen.querySelector('.br-result-title').textContent = 'Noch nicht eingerichtet';
    screen.querySelector('.br-result-body').textContent = NICHT_EINGERICHTET;
    screen.dataset.grund = recht?.grund || 'rpc';
    screen.classList.add('active');
    return;
  }

  state.owner_id = ownerId;
  anfragePow.starte();

  // Show wizard
  show('progressBar');
  buildProgressBar();
  rebuildStepSequence();

  // Init all steps
  initStep0();
  initStep1();
  initAnliegen(state.bereich);
  initStep2();
  initStep3();
  initStep4();
  initStep5();
  initStep6();

  // Show first step
  showStep(currentLogicalStep());
}

// supabase-config.js hat ein Top-Level-await: dieses Modul laeuft ggf. erst NACH
// DOMContentLoaded (canli-test P1 30.09) — daher readyState pruefen wie dashboard.js.
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
