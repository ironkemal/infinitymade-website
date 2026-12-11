/**
 * leistung-beschreibung.js — Feld „Beschreibung für Patient:innen“ in beiden Leistungsformularen
 * (freie Leistung #addServiceForm, GKV-Leistung #gkvServiceForm).
 *
 * legal-de 10.12.2026: Die öffentliche Terminanfrage zeigt unter jeder Leistung einen allgemeinen
 * Text von Praxura (module/leistung-info.js). Die Seite gehört der Praxis, also muss sie sehen,
 * welcher Text erscheint, und ihn durch einen eigenen ersetzen können. Gespeichert wird in der
 * vorhandenen Spalte `services.description` (keine Migration). Leer = Standardtext.
 *
 * Eingehängt über module/leistungs-raum.js (oeffneLeistungsRaum / leistungsRaumPayload), damit
 * dashboard.js nicht wächst. Erste Verwendung: Einstellungen → Leistungen.
 *
 * 11.12.2026 (Vorschlag 2): Schalter „In der Online-Terminanfrage anzeigen“ → services.online_buchbar
 * (Migration 0178). Fehlt die Spalte (ältere DB), bleibt der Schalter verborgen und wird nicht
 * gespeichert; sonst bräche das ganze Speichern mit 42703 ab (onprem B3).
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { leistungInfo } from './leistung-info.js?v=20261211gr1';

export const BESCHREIBUNG_MAX = 500;

/**
 * Hinweistext unter dem Feld: was Patient:innen ohne eigene Beschreibung sehen.
 * @param {string} name
 */
export function standardHinweis(name) {
  const info = name.trim() ? leistungInfo({ name }) : null;
  return info
    ? `Leer lassen: In der Online-Terminanfrage steht der allgemeine Text „${info.kurz}“`
    : 'Leer lassen: In der Online-Terminanfrage steht nur der Name der Leistung.';
}

/** Name der Leistung aus dem jeweiligen Formular. @param {HTMLElement} form */
function nameAus(form) {
  const frei = /** @type {HTMLInputElement|null} */ (form.querySelector('#srvTitle'));
  if (frei) return String(frei.value ?? '');
  return String(form.querySelector('#gkvFormName')?.textContent ?? '');
}

/** @type {WeakMap<HTMLElement, Promise<boolean>>} */
const onlineBereit = new WeakMap();
/** @type {Promise<boolean> | null} */
let spaltePruefung = null;

/**
 * Gibt es services.online_buchbar? Einmal je Sitzung gefragt; nur 42703/PGRST204 heißt sicher
 * „nein“, andere Fehler werden beim nächsten Öffnen neu versucht.
 * @param {any} supabase
 * @returns {Promise<boolean>}
 */
export function onlineSpalteVorhanden(supabase) {
  if (!supabase) return Promise.resolve(false);
  spaltePruefung ??= Promise.resolve(supabase.from('services').select('online_buchbar').limit(1))
    .then((/** @type {any} */ r) => {
      if (!r?.error) return true;
      if (!['42703', 'PGRST204'].includes(String(r.error.code))) spaltePruefung = null;
      return false;
    })
    .catch(() => { spaltePruefung = null; return false; });
  return spaltePruefung;
}

/**
 * Baut das Feld ein (einmal je Formular) und setzt die gespeicherten Werte.
 * @param {HTMLElement | null | undefined} form
 * @param {string | null | undefined} beschreibung
 * @param {{ online?: boolean | null, supabase?: any }} [opt] online: services.online_buchbar der Leistung (undefined = neu)
 */
export function oeffneLeistungsBeschreibung(form, beschreibung, opt = {}) {
  if (!form || typeof document === 'undefined') return;
  let feld = /** @type {HTMLElement|null} */ (form.querySelector('.leistung-beschreibung'));
  if (!feld) {
    const id = `${form.id || 'leistung'}-beschreibung`;
    feld = document.createElement('div');
    feld.className = 'form-group leistung-beschreibung';
    feld.innerHTML = `<div class="leistung-online" hidden style="margin-bottom:12px;">`
      + `<label style="display:flex;gap:8px;align-items:center;font-weight:600;"><input type="checkbox" id="${id}-online"> In der Online-Terminanfrage anzeigen</label>`
      + '<p class="form-hint" style="margin:4px 0 0;">Ausschalten für Abrechnungspositionen wie Zuschläge, Wegegeld oder Berichte, die Patient:innen nicht selbst anfragen.</p></div>'
      + `<label class="form-label" for="${id}">Beschreibung für Patient:innen <span class="form-hint" style="font-weight:400;">(Online-Terminanfrage)</span></label>`
      + `<textarea class="form-input" id="${id}" rows="3" maxlength="${BESCHREIBUNG_MAX}" placeholder="Eigener Text, z. B. was Patient:innen mitbringen sollen"></textarea>`
      + '<p class="form-hint leistung-beschreibung-hinweis" role="status"></p>';
    const knopfZeile = form.querySelector('#srvSaveBtn, #gkvFormSave')?.parentElement;
    if (knopfZeile?.parentNode === form) form.insertBefore(feld, knopfZeile);
    else if (knopfZeile?.parentElement) knopfZeile.parentElement.insertBefore(feld, knopfZeile);
    else form.append(feld);
    form.querySelector('#srvTitle')?.addEventListener('input', () => aktualisiereHinweis(form));
  }
  /** @type {HTMLTextAreaElement} */ (feld.querySelector('textarea')).value = beschreibung || '';
  aktualisiereHinweis(form);
  const onlineZeile = /** @type {HTMLElement} */ (feld.querySelector('.leistung-online'));
  /** @type {HTMLInputElement} */ (onlineZeile.querySelector('input')).checked = opt.online !== false;
  onlineZeile.hidden = true;
  const bereit = onlineSpalteVorhanden(opt.supabase).then((da) => {
    if (onlineBereit.get(form) === bereit) onlineZeile.hidden = !da;
    return da;
  });
  onlineBereit.set(form, bereit);
}

/**
 * Wert für `services.online_buchbar`; leer, wenn die Spalte fehlt oder das Formular nicht offen ist.
 * @param {HTMLElement} form
 * @returns {Promise<{ online_buchbar?: boolean }>}
 */
export async function leistungsOnlineFelder(form) {
  const bereit = onlineBereit.get(form);
  if (!bereit || !(await bereit)) return {};
  const box = /** @type {HTMLInputElement|null} */ (form.querySelector('.leistung-online input[type="checkbox"]'));
  return box ? { online_buchbar: box.checked } : {};
}

/** @param {HTMLElement} form */
function aktualisiereHinweis(form) {
  const hinweis = form.querySelector('.leistung-beschreibung-hinweis');
  if (hinweis) hinweis.textContent = standardHinweis(nameAus(form));
}

/**
 * Wert für `services.description`. Ohne Feld (Formular nicht geöffnet) kein Eintrag,
 * damit nichts Gespeichertes überschrieben wird.
 * @param {HTMLElement} form
 * @returns {{ description?: string|null }}
 */
export function leistungsBeschreibungFelder(form) {
  const ta = /** @type {HTMLTextAreaElement|null} */ (form?.querySelector('.leistung-beschreibung textarea'));
  if (!ta) return {};
  const text = String(ta.value ?? '').trim().slice(0, BESCHREIBUNG_MAX);
  return { description: text || null };
}
