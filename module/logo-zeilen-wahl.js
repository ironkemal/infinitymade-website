/**
 * logo-zeilen-wahl.js — im Terminfenster wählen, welches Heilmittel der Logopädie-Verordnung der Termin bekommt.
 *
 * Warum: Auf einer Verordnung können „Einzel 30 Min“ und „Einzel 45 Min“ stehen. Vorgegeben ist die Zeile, die zur Leistung
 * passt; hier sieht die Praxis, wie viele Termine je Zeile offen sind, und kann wechseln.
 * Zuerst benutzt: `waehleVerordnung()` in termin-verordnung.js.
 */

/**
 * @param {import('./logo-zeilen-termin.js').LogoTerminZeile[] | null} zeilen  null räumt die Auswahl weg
 * @param {import('./logo-zeilen-termin.js').LogoTerminZeile | null} [gewaehlt]
 * @param {(zeile: import('./logo-zeilen-termin.js').LogoTerminZeile) => void} [aufWahl]
 */
export function zeichneZeilenWahl(zeilen, gewaehlt = null, aufWahl = () => {}) {
  const el = globalThis.document?.getElementById('bkSessionZeilen');
  if (!el) return;
  el.hidden = !zeilen;
  const hatteFokus = el.contains(document.activeElement);
  el.replaceChildren(...(zeilen || []).map((z) => {
    const knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.className = 'bk-zeile';
    knopf.dataset.zeile = String(z.index);
    knopf.setAttribute('aria-pressed', String(z.index === gewaehlt?.index));
    knopf.disabled = !z.offen.length;
    const name = document.createElement('strong');
    name.textContent = z.name;
    const stand = document.createElement('span');
    stand.textContent = `${z.vergeben < z.ziel ? `${z.offen.length} von ${z.ziel} offen` : `alle ${z.ziel} vergeben`}${z.doppelt ? ' · Doppelbehandlung' : ''}`;
    knopf.append(name, stand);
    knopf.addEventListener('click', () => aufWahl(z));
    return knopf;
  }));
  if (hatteFokus) /** @type {HTMLElement | null} */ (el.querySelector('[aria-pressed="true"]'))?.focus();
}
