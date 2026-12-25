/**
 * einstellungen-wache.js — Einstellungen verwerfen Getipptes nicht mehr still (canli-test/PRUEFREGELN.md, PR-04).
 *
 * Jeder Abschnitt hat seinen eigenen „Speichern“-Knopf und lädt beim nächsten Öffnen neu. Gemerkt wird je
 * Abschnitt, ob jemand getippt hat; sein „Speichern“ löscht die Marke. Felder ohne Speichern-Knopf in ihrem
 * Abschnitt speichern sich selbst und zählen nicht.
 */
import { schuetzeBereich } from './bereich-verlassen.js?v=20261225bt4';

/** @param {Element} el */
const abschnittVon = (el) => el.closest('.settings-section, .einst-abschnitt, section, form, .card');
/** @param {Element|null|undefined} a */
const speichernKnopf = (a) => [...(a?.querySelectorAll('button') || [])].find((b) => /speichern/i.test(b.textContent || ''));

/** @param {HTMLElement|null} panel  #panel-settings */
export function bewacheEinstellungen(panel) {
  if (!panel) return;
  /** @type {Set<Element>} */
  const offen = new Set();
  panel.addEventListener('input', (e) => {
    const feld = /** @type {HTMLInputElement} */ (e.target);
    if (!feld.matches('textarea, input:not([type]), input:is([type="text"], [type="email"], [type="tel"], [type="number"], [type="url"])')) return;
    if (feld.closest('.modal-overlay')) return;
    const a = abschnittVon(feld);
    if (a && speichernKnopf(a)) offen.add(a);
  });
  panel.addEventListener('click', (e) => {
    const knopf = /** @type {Element} */ (e.target).closest('button');
    const a = knopf && abschnittVon(knopf);
    if (a && knopf === speichernKnopf(a)) offen.delete(a);
  });
  schuetzeBereich('settings', { geaendert: () => [...offen].some((a) => a.isConnected), was: 'Die Änderung in den Einstellungen', verworfen: () => offen.clear() });
}
