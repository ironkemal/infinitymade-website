/**
 * start-ansicht.js — was eine geteilte Seite zeigt, solange niemand gewählt ist.
 *
 * Warum (Melih, 27.12.2026): Beim Öffnen soll keine Person vorgeschlagen werden, die Fläche aber auch nicht leer
 * sein. Hier steht, was auf der Seite ansteht: höchstens drei Zeilen aus Zahl und Satz, eine Aktion, ein Hinweis.
 * Nur Anzahlen, nie Namen: Der Bildschirm am Empfang ist einsehbar (guvenlik, 22.12.2026).
 *
 * Unbekannt ist nicht 0: `null` = Laden fehlgeschlagen (wird benannt), `undefined` = lädt noch (steht noch nicht da).
 * Laden und Fachregeln bleiben in den Modulen der Seiten. Aussehen: geteilte-ansicht.css (`ga-start*`).
 * Erste Verwendung: module/patientenliste.js.
 */
import { esc, istSchmal, paareHtml, zeigePerson } from './geteilte-ansicht.js?v=20261223kd1';

/**
 * @typedef {{ schluessel: string, zahl: number | null | undefined, titel: string, text?: string, rot?: boolean }} StartZeile
 * @typedef {{ titel: string, unter?: string, zeilen?: StartZeile[], fakten?: Array<[string, string | number | null | undefined]>, faktenTitel?: string, schritte?: string[], aktiv?: string, ruhig?: string, aktion?: { akt: string, text: string } | null, hinweis?: string }} Start
 */

const PFEIL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>';

/**
 * Reine Hilfe (testbar): was gezeigt wird. Nullen fallen weg, Unbekanntes wird beim Namen genannt.
 * @param {StartZeile[]} zeilen
 */
export function ordneZeilen(zeilen) {
  return {
    offen: zeilen.filter((z) => Number(z.zahl) > 0).slice(0, 3),
    unbekannt: zeilen.filter((z) => z.zahl === null).map((z) => z.titel),
    laedt: zeilen.some((z) => z.zahl === undefined),
  };
}

/** Eine Zeile „Zahl, Satz, Pfeil“; Klick filtert die Liste. @param {StartZeile} z @param {string} [aktiv] */
export const startZeileHtml = (z, aktiv = '') => `<button type="button" class="ga-start-zeile" data-ga-filter="${esc(z.schluessel)}" aria-pressed="${z.schluessel === aktiv}"><span class="ga-start-zahl${z.rot ? ' ga-rot' : ''}">${z.zahl}</span>`
  + `<span class="ga-start-text"><b>${esc(z.titel)}</b>${z.text ? `<span>${esc(z.text)}</span>` : ''}</span>${PFEIL}</button>`;

/** @param {Start} s */
export function startHtml({ titel, unter = '', zeilen = [], fakten = [], faktenTitel = 'Auf einen Blick', schritte = [], aktiv = '', ruhig = 'Gerade steht nichts an.', aktion = null, hinweis = '' }) {
  const { offen, unbekannt, laedt } = ordneZeilen(zeilen);
  const liste = offen.map((z) => startZeileHtml(z, aktiv)).join('');
  const angaben = paareHtml(fakten);
  return `<h2 tabindex="-1">${esc(titel)}</h2>${unter ? `<p class="ga-unter">${esc(unter)}</p>` : ''}`
    + (offen.length ? `<h3 class="ga-frage">Was ansteht</h3><div class="ga-start-liste">${liste}</div>` : '')
    + (zeilen.length && !offen.length && !unbekannt.length && !laedt ? `<p class="ga-start-ruhig">${esc(ruhig)}</p>` : '')
    + (unbekannt.length ? `<p class="ga-start-ruhig">Nicht geladen: ${esc(unbekannt.join(', '))}</p>` : '')
    + (angaben ? `<h3 class="ga-frage">${esc(faktenTitel)}</h3>${angaben}` : '')
    + (schritte.length ? `<h3 class="ga-frage">So geht es los</h3><ol class="ga-start-schritte">${schritte.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : '')
    + (aktion ? `<div class="ga-knoepfe"><button type="button" class="ga-btn ga-btn-haupt" data-ga-akt="${esc(aktion.akt)}">${esc(aktion.text)}</button></div>` : '')
    + (hinweis ? `<p class="ga-start-hinweis">${esc(hinweis)}</p>` : '');
}

/** Knopf zurück zur Startansicht, über der gewählten Person (am Handy übernimmt „Zurück“). */
export const zurStartHtml = () => '<button type="button" class="ga-zur-start" data-ga-start>Übersicht</button>';

/** Zeile über der Liste, solange sie gefiltert ist. @param {string} titel @param {number} anzahl */
export const filterHtml = (titel, anzahl) => `<span>${esc(titel)} (${anzahl})</span><button type="button" class="ga-link" data-ga-filter-aus>Alle zeigen</button>`;

/** Letzter Inhalt je Hülle, damit ein Wechsel der Fensterbreite ihn an den richtigen Platz setzt. @type {Map<HTMLElement, string>} */
const inhalte = new Map();
let beobachtet = false;

/** @param {HTMLElement} huelle */
function setze(huelle) {
  const html = inhalte.get(huelle) || '', oben = huelle.querySelector('.ga-links > .ga-oben'), rechts = huelle.querySelector('.ga-rechts');
  let box = /** @type {HTMLElement | null} */ (huelle.querySelector('.ga-start'));
  huelle.classList.toggle('ga--start', !!html);
  if (!html) { box?.remove(); return; }
  if (!box) { box = document.createElement('div'); box.className = 'ga-start'; }
  // Handy zeigt zuerst die Liste: Dort steht die Startansicht kurz zwischen Suche und Namen.
  if (istSchmal() && oben) { if (oben.nextElementSibling !== box) oben.after(box); }
  else if (rechts && box.parentElement !== rechts) rechts.prepend(box);
  if (box.dataset.stand === html) return;   // Nachladen ohne Änderung: Fokus und Vorleser nicht stören
  const fokus = /** @type {HTMLElement | null} */ (box.contains(document.activeElement) ? document.activeElement : null), schluessel = fokus?.dataset.gaFilter;
  box.innerHTML = html;
  box.dataset.stand = html;
  if (schluessel) /** @type {HTMLElement | null} */ (box.querySelector(`[data-ga-filter="${CSS.escape(schluessel)}"]`))?.focus({ preventScroll: true });
}

/**
 * Startansicht zeigen (`s`) oder wegnehmen (`null`), sobald jemand gewählt ist.
 * @param {HTMLElement | null} huelle  Element mit Klasse `ga`
 * @param {Start | null} s
 */
export function zeigeStart(huelle, s) {
  if (!huelle) return;
  inhalte.set(huelle, s ? startHtml(s) : '');
  setze(huelle);
  if (beobachtet || typeof matchMedia !== 'function') return;
  beobachtet = true;
  matchMedia('(max-width: 768px)').addEventListener?.('change', () => inhalte.forEach((_, h) => setze(h)));
}

/**
 * Zeile „gefiltert nach … · Alle zeigen“ über der Liste setzen oder wegnehmen (`titel` leer).
 * @param {HTMLElement | null} huelle @param {string} titel @param {number} [anzahl]
 */
export function zeigeFilter(huelle, titel, anzahl = 0) {
  let zeile = /** @type {HTMLElement | null} */ (huelle?.querySelector('.ga-links > .ga-filter') || null);
  if (!titel || !huelle) { zeile?.remove(); return; }
  if (!zeile) {
    zeile = document.createElement('p');
    zeile.className = 'ga-filter';
    zeile.setAttribute('role', 'status');
    (huelle.querySelector('.ga-links > .ga-start') || huelle.querySelector('.ga-links > .ga-oben'))?.after(zeile);
  }
  const html = filterHtml(titel, anzahl);
  if (zeile.dataset.stand !== html) { zeile.innerHTML = html; zeile.dataset.stand = html; }
}

/**
 * Bedienung der Startansicht, einmal je Seite.
 * `zurStart` hebt die Auswahl auf und zeichnet neu; `false` = bleibt (z. B. ungespeicherte Eingaben).
 * Ein Klick auf die Seite in der Menüleiste führt ebenfalls zur Startansicht: Öffnen schlägt niemanden vor.
 * @param {HTMLElement | null} huelle
 * @param {{ filtere?: (schluessel: string) => void, zurStart: (ausMenue?: boolean) => unknown, tun?: Record<string, (knopf: HTMLElement) => void>, panel?: string }} o
 */
export function verdrahteStart(huelle, { filtere, zurStart, tun = {}, panel = '' }) {
  if (!huelle || huelle.dataset.gaStartVerdrahtet) return;
  huelle.dataset.gaStartVerdrahtet = '1';
  huelle.addEventListener('click', async (e) => {
    const ziel = /** @type {HTMLElement} */ (e.target);
    const zeile = /** @type {HTMLElement | null} */ (ziel.closest('[data-ga-filter]'));
    if (zeile) {
      filtere?.(zeile.dataset.gaFilter || '');
      /** @type {HTMLElement | null} */ (huelle.querySelector('.ga-liste .ga-e'))?.focus({ preventScroll: true });
      if (istSchmal()) huelle.querySelector('.ga-filter')?.scrollIntoView({ block: 'nearest' });
    } else if (ziel.closest('[data-ga-filter-aus]')) {
      filtere?.('');
      /** @type {HTMLElement | null} */ (huelle.querySelector('.ga-suche, .ga-liste .ga-e'))?.focus({ preventScroll: true });
    } else if (ziel.closest('[data-ga-start]')) {
      if (await zurStart() === false) return;
      zeigePerson(huelle, false);
      /** @type {HTMLElement | null} */ (huelle.querySelector('.ga-start h2'))?.focus({ preventScroll: true });
    } else {
      const knopf = /** @type {HTMLElement | null} */ (ziel.closest('.ga-start [data-ga-akt]'));
      if (knopf) tun[knopf.dataset.gaAkt || '']?.(knopf);
    }
  });
  // Vor dem Seitenwechsel: Ein Sprung aus Überblick, Suche oder Kalender setzt seine Auswahl erst danach.
  if (panel) document.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest?.(`.sidebar-item[data-panel="${panel}"]`)) zurStart(true); }, true);
}
