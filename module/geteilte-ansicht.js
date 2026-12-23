/**
 * geteilte-ansicht.js — der gemeinsame Aufbau „links Liste, rechts eine Person".
 *
 * Warum (Entwurf von Melih angenommen, 21.12.2026): Termin-Anfragen und Verordnungen (und die
 * folgenden Seiten) zeigen links nur Name, eine Zahl und einen Satz; rechts stehen wenige Angaben
 * und genau EIN Hauptknopf. Damit jede Seite gleich aussieht und gleich bedient wird, stehen
 * Zeichnung und Bedienung hier einmal. Aussehen: geteilte-ansicht.css (Klassen `ga-*`).
 *
 * Was hier NICHT steht: Laden, Schreiben, Fachregeln. Das bleibt in den Modulen der Seiten.
 *
 * Handy (bis 768 px): erst die Liste, nach dem Tippen die Person (`ga--auf` auf der Hülle),
 * oben ein Knopf zurück.
 */
import { kopfMenue } from './kopf-menue.js?v=20261110p01shell3';

/** @param {unknown} s */
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c));
}

const SYM = (/** @type {string} */ p) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const ZURUECK = SYM('<path d="m14 6-6 6 6 6"/>');

/**
 * Eine Zeile der Liste. Alle Texte werden hier escaped.
 * @param {{ id: string, name: string, rechts?: string, unten?: string, rot?: boolean, aktiv?: boolean, klasse?: string, daten?: Record<string, string> }} e
 */
export function eintragHtml({ id, name, rechts = '', unten = '', rot = false, aktiv = false, klasse = '', daten = {} }) {
  const attr = Object.entries(daten).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
  return `<button type="button" class="ga-e${klasse ? ` ${klasse}` : ''}" data-ga-id="${esc(id)}"${attr} aria-current="${aktiv ? 'true' : 'false'}">`
    + `<span class="ga-e-name">${esc(name)}</span><span class="ga-e-rechts">${esc(rechts)}</span>`
    + `<span class="ga-e-unten${rot ? ' ga-rot' : ''}">${esc(unten)}</span></button>`;
}

/**
 * Angaben als Paar-Liste. Ein Wert ist Text (wird escaped) oder `{ html }` (fertiges, sicheres Markup).
 * Leere Werte fallen weg — kein „—" als Platzhalter.
 * @param {Array<[string, string | number | null | undefined | { html: string }, boolean?]>} paare  drittes Feld: rot
 */
export function paareHtml(paare) {
  const zeilen = paare.filter(([, w]) => w !== null && w !== undefined && w !== '' && !(typeof w === 'object' && !w.html));
  if (!zeilen.length) return '';
  return `<dl class="ga-paare">${zeilen.map(([k, w, rot]) => `<dt>${esc(k)}</dt><dd${rot ? ' class="ga-rot"' : ''}>${
    typeof w === 'object' && w !== null ? w.html : esc(w)}</dd>`).join('')}</dl>`;
}

/**
 * Auswahl als Kacheln (z. B. freie Zeiten). `aktiv` = Index der gedrückten Kachel oder -1.
 * @param {string} frage
 * @param {Array<[string, string]>} kacheln  [fette Zeile, graue Zeile]
 * @param {number} aktiv
 */
export function kachelnHtml(frage, kacheln, aktiv) {
  return `<p class="ga-frage" id="gaFrage">${esc(frage)}</p><div class="ga-kacheln" role="group" aria-labelledby="gaFrage">${
    kacheln.map(([a, b], i) => `<button type="button" data-ga-kachel="${i}" aria-pressed="${i === aktiv}"><b>${esc(a)}</b><span>${esc(b)}</span></button>`).join('')}</div>`;
}

/** Drei leere Kacheln in derselben Größe, damit beim Nachladen nichts springt. @param {string} text */
export function kachelnLadenHtml(text) {
  return `<p class="ga-frage" role="status">${esc(text)}</p><div class="ga-kacheln ga-kacheln-laden" aria-hidden="true"><i></i><i></i><i></i></div>`;
}

/**
 * Knopfleiste: ein Hauptknopf, dahinter höchstens zwei leise. `data-ga-akt` trägt den Schlüssel.
 * @param {{ haupt?: { akt: string, text: string } | null, neben?: Array<{ akt: string, text: string }> }} k
 */
export function knoepfeHtml({ haupt = null, neben = [] }) {
  return `<div class="ga-knoepfe">${haupt ? `<button type="button" class="ga-btn ga-btn-haupt" data-ga-akt="${esc(haupt.akt)}">${esc(haupt.text)}</button>` : ''}${
    neben.slice(0, 2).map((n) => `<button type="button" class="ga-btn" data-ga-akt="${esc(n.akt)}">${esc(n.text)}</button>`).join('')}<span data-ga-mehr></span></div>`;
}

/** Zurück-Knopf (nur auf dem Handy sichtbar). @param {string} titel */
export function zurueckHtml(titel) {
  return `<button type="button" class="ga-zurueck" data-ga-zurueck>${ZURUECK}${esc(titel)}</button>`;
}

/** Leerer rechter Bereich bzw. leere Liste: ein Satz, sonst nichts. @param {string} text */
export function hinweisHtml(text) {
  return `<p class="ga-leer">${esc(text)}</p>`;
}

/**
 * Menü „Mehr" für Seltenes. EINMAL je Seite erzeugen (kopf-menue.js hängt Zuhörer an `document`)
 * und nach jedem Zeichnen mit `einsetzen` in die Knopfleiste stellen.
 * @param {string} id
 * @param {() => Array<{ text: string, tun: () => void }>} eintraege  wird bei jedem Öffnen frisch gelesen
 */
export function mehrMenue(id, eintraege) {
  const m = kopfMenue({ klasse: 'ga-mehr', id, fuellen: ({ menue, eintrag }) => {
    for (const e of eintraege()) menue.append(eintrag(e.text, '', () => e.tun()));
  } });
  m.knopf.classList.add('ga-btn');
  m.knopf.textContent = 'Mehr';
  return {
    /** @param {Element | null} wurzel */
    einsetzen(wurzel) {
      m.schliesse();
      const platz = wurzel?.querySelector('[data-ga-mehr]');
      if (platz && eintraege().length) platz.replaceWith(m.wrap);
    },
  };
}

/** Ist gerade die Handy-Fassung aktiv (Liste und Person nacheinander)? Muss zu geteilte-ansicht.css passen. */
export function istSchmal() {
  return typeof matchMedia === 'function' && matchMedia('(max-width: 768px)').matches;
}

/** Scrollstand der Liste je Hülle, solange die Person offen ist (Handy). @type {WeakMap<Element, number>} */
const listenStand = new WeakMap();

/**
 * Person zeigen (Handy) bzw. zurück zur Liste.
 * @param {Element | null} huelle  Element mit Klasse `ga`
 * @param {boolean} auf
 */
export function zeigePerson(huelle, auf) {
  if (!huelle || huelle.classList.contains('ga--auf') === auf) return;
  const flaeche = document.getElementById('mainArea');
  if (auf && flaeche) listenStand.set(huelle, flaeche.scrollTop);
  huelle.classList.toggle('ga--auf', auf);
  if (!istSchmal()) return;
  if (auf) {
    flaeche?.scrollTo(0, 0);
    /** @type {HTMLElement | null} */ (huelle.querySelector('.ga-detail:not([hidden]) [data-ga-zurueck]'))?.focus({ preventScroll: true });
  } else {
    const zeile = /** @type {HTMLElement | null} */ (huelle.querySelector('.ga-e:is([aria-current="true"], [aria-pressed="true"])'));
    flaeche?.scrollTo(0, listenStand.get(huelle) || 0);   // dorthin zurück, wo man in der Liste war
    zeile?.focus({ preventScroll: true });
    zeile?.scrollIntoView({ block: 'nearest' });
  }
}

/** Markierung der gewählten Zeile. @param {Element | null} liste @param {string | null} id */
export function markiere(liste, id) {
  liste?.querySelectorAll('.ga-e').forEach((z) => z.setAttribute('aria-current', String(/** @type {HTMLElement} */ (z).dataset.gaId === id)));
}

/**
 * Bedienung der Liste, einmal je Hülle: Klick wählt, Pfeile/Pos1/Ende wandern und wählen.
 * `waehle` darf `false` liefern (z. B. „Änderung behalten") — dann bleibt alles, wie es ist.
 * @param {HTMLElement | null} huelle
 * @param {{ waehle: (zeile: HTMLElement, tastatur?: boolean) => (unknown | Promise<unknown>), zurueck?: () => void }} o
 */
export function verdrahteListe(huelle, { waehle, zurueck }) {
  if (!huelle || huelle.dataset.gaVerdrahtet) return;
  huelle.dataset.gaVerdrahtet = '1';
  huelle.addEventListener('click', async (e) => {
    const ziel = /** @type {HTMLElement} */ (e.target);
    if (ziel.closest('[data-ga-zurueck]')) { if (zurueck) zurueck(); else zeigePerson(huelle, false); return; }
    const zeile = /** @type {HTMLElement | null} */ (ziel.closest('.ga-e'));
    if (!zeile) return;
    if (await waehle(zeile) !== false) zeigePerson(huelle, true);
  });
  huelle.addEventListener('keydown', async (e) => {
    const jetzt = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('.ga-e'));
    if (!jetzt || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const zeilen = /** @type {HTMLElement[]} */ ([...huelle.querySelectorAll('.ga-e:not([hidden])')]);
    const i = zeilen.indexOf(jetzt);
    const n = e.key === 'Home' ? 0 : e.key === 'End' ? zeilen.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    const neu = zeilen[n];   // am Anfang und Ende bleibt die Auswahl stehen, kein Rundlauf
    if (!neu || neu === jetzt) return;
    neu.focus();
    if (!istSchmal()) await waehle(neu, true);
  });
}
