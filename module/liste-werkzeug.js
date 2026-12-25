/**
 * liste-werkzeug.js — gemeinsame Bausteine für Listen im alten Design.
 *
 * Warum (Seiten-Feinschliff 06.12.2026): Verordnungen, Rechnungen, Leistungen
 * und Notizen hatten je eigene, meist fehlende Leer- und Fehlerzustände
 * („Keine Rechnungen vorhanden." ohne nächsten Schritt; ein Ladefehler sah aus
 * wie eine leere Liste). fonksiyon-ustasi: dafür gab es keinen gemeinsamen
 * Helfer. Diese Datei liefert genau EIN Muster je Zustand, damit jede Seite
 * gleich spricht (redesign/HANDWERK-LOGIK.md, Regel 7).
 *
 * Nur Zeichenketten und reine Funktionen — kein Laden, kein Zustand. Die
 * Optik steht in praxura-handwerk.css (Klassen `hw-*`). Suche selbst bleibt
 * bei `suchePasst` (module/ueberblick-listen.js); hier wird nur gezählt.
 */

/** @param {unknown} s */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

/** Linien-Symbole (currentColor), keine Emojis — Regel 4. */
export const SYMBOL = {
  suche: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  dokument: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>',
  rechnung: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  notiz: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  paket: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z"/><path d="m4 7.5 8 4.5 8-4.5M12 12v9"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
  warnung: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.5 20h19z"/><path d="M12 10v4M12 17.5v.01"/></svg>',
  fehler: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5M12 16.5v.01"/></svg>',
};

/**
 * Leerzustand: Symbol, ein Satz, höchstens eine Aktion.
 * Die Aktion ist ein Knopf mit `data-hw-aktion="<schluessel>"`; die Seite
 * verdrahtet ihn selbst (meist: denselben Knopf wie im Seitenkopf auslösen).
 *
 * @param {{ text: string, symbol?: keyof typeof SYMBOL, aktion?: { schluessel: string, label: string } }} opt
 * @returns {string}
 */
export function leerHtml({ text, symbol = 'dokument', aktion }) {
  const knopf = aktion
    ? `<button type="button" class="btn-secondary" data-hw-aktion="${esc(aktion.schluessel)}">${esc(aktion.label)}</button>`
    : '';
  return `<div class="hw-leer">${SYMBOL[symbol] || SYMBOL.dokument}<p>${esc(text)}</p>${knopf}</div>`;
}

/**
 * Fehlerzeile: sagt, DASS etwas nicht geladen wurde, und bietet „Erneut laden".
 * Kein Server-Rohtext — der steht in der Konsole.
 *
 * @param {string} text
 * @returns {string}
 */
export function fehlerHtml(text) {
  return `<div class="hw-fehler" role="alert"><span>${SYMBOL.fehler}${esc(text)}</span>`
    + '<button type="button" class="btn-secondary" data-hw-aktion="neu-laden">Erneut laden</button></div>';
}

/**
 * Setzt die Fehlerzeile in einen Behälter und verdrahtet „Erneut laden".
 *
 * @param {HTMLElement | null | undefined} el
 * @param {string} text
 * @param {() => unknown} neuLaden
 */
export function zeigeFehler(el, text, neuLaden) {
  if (!el) return;
  el.innerHTML = fehlerHtml(text);
  el.hidden = false;
  el.querySelector?.('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => { neuLaden(); });
}

/**
 * Zählt Einträge je Gruppe, in der Reihenfolge des ersten Auftretens.
 *
 * @template T
 * @param {T[] | null | undefined} liste
 * @param {(eintrag: T) => (string|null|undefined)} gruppeVon  `null`/leer = zählt nur zu „Alle"
 * @returns {{ schluessel: string, anzahl: number }[]}
 */
export function zaehleGruppen(liste, gruppeVon) {
  /** @type {Map<string, number>} */
  const zaehler = new Map();
  for (const e of liste || []) {
    const g = gruppeVon(e);
    if (!g) continue;
    zaehler.set(g, (zaehler.get(g) || 0) + 1);
  }
  return [...zaehler].map(([schluessel, anzahl]) => ({ schluessel, anzahl }));
}

/**
 * Filter-Chips mit Zähler. Genau einer ist gedrückt (`aria-pressed="true"`).
 *
 * @param {{ schluessel: string, label: string, anzahl: number, warn?: boolean }[]} chips
 * @param {string} aktiv  Schlüssel des gedrückten Chips
 * @returns {string}
 */
export function chipsHtml(chips, aktiv) {
  return chips.map((c) => {
    const an = c.schluessel === aktiv;
    return `<button type="button" class="hw-chip${c.warn ? ' hw-chip-warn' : ''}" data-chip="${esc(c.schluessel)}" aria-pressed="${an ? 'true' : 'false'}">`
      + `${esc(c.label)}<span class="hw-chip-zahl">${Number(c.anzahl) || 0}</span></button>`;
  }).join('');
}

/**
 * Suchfeld im einheitlichen Aussehen (Lupe links).
 *
 * @param {{ id: string, platzhalter: string, label: string, wert?: string }} opt
 * @returns {string}
 */
export function sucheHtml({ id, platzhalter, label, wert = '' }) {
  return `<label class="hw-suche">${SYMBOL.suche}<input type="search" id="${esc(id)}" placeholder="${esc(platzhalter)}"`
    + ` aria-label="${esc(label)}" autocomplete="off" value="${esc(wert)}"></label>`;
}

/**
 * Trefferzeile für die Werkzeugleiste.
 *
 * @param {number} sichtbar
 * @param {number} gesamt
 * @param {string} einheit  Mehrzahl, z. B. „Verordnungen"
 * @returns {string}
 */
export function trefferText(sichtbar, gesamt, einheit) {
  if (!gesamt) return '';
  if (sichtbar === gesamt) return `${gesamt} ${einheit}`;
  if (!sichtbar) return 'Keine Treffer';
  return `${sichtbar} von ${gesamt} ${einheit}`;
}

/**
 * Einheiten-Balken „erbracht / verordnet".
 *
 * @param {number} erbracht
 * @param {number} verordnet
 * @returns {string}
 */
export function balkenHtml(erbracht, verordnet) {
  const e = Math.max(0, Number(erbracht) || 0);
  const v = Math.max(0, Number(verordnet) || 0);
  if (!v) return '<span class="hw-leise">—</span>';
  const pct = Math.min(100, Math.round((e / v) * 100));
  const art = e > v ? ' hw-balken-zuviel' : (e === v ? ' hw-balken-voll' : '');
  const hinweis = e > v ? 'Mehr Einheiten erbracht als verordnet' : `${e} von ${v} Einheiten erbracht`;
  return `<span class="hw-balken${art}" title="${hinweis}"><span>${e} / ${v}</span>`
    + `<span class="hw-balken-spur"><span class="hw-balken-fuell" style="width:${pct}%"></span></span></span>`;
}

/** @returns {boolean} true im alten Design (das alle Kunden sehen). */
export function istAltDesign() {
  // Ohne DOM (Tests mit Teil-Attrappe) gilt Alt — das ist der Normalfall für Kunden.
  if (typeof document === 'undefined' || !document?.documentElement?.dataset) return true;
  return document.documentElement.dataset.design !== 'neu';
}
