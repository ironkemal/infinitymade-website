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
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf (Cache-Busting, siehe CLAUDE.md)
import { leistungInfo } from './leistung-info.js?v=20261210li1';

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

/**
 * Baut das Feld ein (einmal je Formular) und setzt den gespeicherten Wert.
 * @param {HTMLElement | null | undefined} form
 * @param {string | null | undefined} beschreibung
 */
export function oeffneLeistungsBeschreibung(form, beschreibung) {
  if (!form || typeof document === 'undefined') return;
  let feld = /** @type {HTMLElement|null} */ (form.querySelector('.leistung-beschreibung'));
  if (!feld) {
    const id = `${form.id || 'leistung'}-beschreibung`;
    feld = document.createElement('div');
    feld.className = 'form-group leistung-beschreibung';
    feld.innerHTML = `<label class="form-label" for="${id}">Beschreibung für Patient:innen <span class="form-hint" style="font-weight:400;">(Online-Terminanfrage)</span></label>`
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
