/**
 * fokus-falle.js — Dialoge sind per Tastatur bedienbar (Ops #419, B-17).
 *
 * Bisher blieb der Fokus beim Öffnen auf dem auslösenden Knopf, und Tab lief durch Kalender,
 * Seitenleiste und „Abmelden“ HINTER dem Dialog. Jetzt: Rolle „dialog“, Fokus hinein, Tab bleibt im
 * Fenster, beim Schließen geht der Fokus zurück.
 *
 * Eingehängt in `openModal` (dashboard.js). Etliche Wege setzen `hidden` direkt (Warteliste,
 * Schnellerfassung, Scan): die fängt `beobachteAlleDialoge` am Attribut ab, ebenso jedes Schließen.
 * Im Code gebaute Dialoge (Absage, Kassieren, Abwesenheit …) hängen erst beim Öffnen am `body` und
 * verschwinden beim Schließen wieder; dieselbe Beobachtung fängt auch sie. Esc drückt dort „Abbrechen“,
 * falls der Dialog die Taste nicht selbst verarbeitet.
 */
import { naechsterIndex } from './kopf-menue.js?v=20261110p01shell3';
import { liegtOben } from './oberste-ebene.js?v=20261214b1';

const FOKUSSIERBAR = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/** Sichtbare Tab-Stationen; gesperrte Bereiche (`inert`) zählen nicht. @param {Element} wurzel */
const stationen = (wurzel) => /** @type {HTMLElement[]} */ ([...wurzel.querySelectorAll(FOKUSSIERBAR)])
  .filter((el) => el.tabIndex >= 0 && el.getClientRects().length > 0 && !el.closest('[inert]'));

/** Offene Dialoge, zuletzt geöffneter hinten. @type {{ modal: HTMLElement, zurueck: HTMLElement|null }[]} */
const stapel = [];
const verdrahtet = new WeakSet();
let tabWacht = false;

/** @param {HTMLElement} modal */
function beschrifte(modal) {
  const fenster = /** @type {HTMLElement} */ (modal.querySelector('.modal, [role="dialog"], [role="alertdialog"]') || modal);
  if (!fenster.hasAttribute('role')) fenster.setAttribute('role', 'dialog');
  fenster.setAttribute('aria-modal', 'true');
  fenster.tabIndex = -1;
  fenster.style.outline = 'none';
  const titel = fenster.querySelector('.modal-title, h2, h3');
  if (titel && !fenster.hasAttribute('aria-labelledby') && !fenster.hasAttribute('aria-label')) {
    if (!titel.id) titel.id = `${modal.id}Titel`;
    fenster.setAttribute('aria-labelledby', titel.id);
  }
  return fenster;
}

/** @param {HTMLElement} modal */
function geschlossen(modal) {
  const i = stapel.findIndex((e) => e.modal === modal);
  if (i === -1) return;
  const [{ zurueck }] = stapel.splice(i, 1);
  const doc = modal.ownerDocument;
  const jetzt = doc.activeElement;
  // Hat schon jemand den Fokus weitergegeben (Folgedialog, Fehlerfeld), bleibt er dort.
  if (jetzt && jetzt !== doc.body && !modal.contains(jetzt)) return;
  if (zurueck?.isConnected && zurueck.getClientRects().length > 0) zurueck.focus({ preventScroll: true });
}

/** @param {KeyboardEvent} e */
function onTab(e) {
  if (e.key !== 'Tab' || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
  const oben = stapel.filter((x) => !x.modal.hidden).pop();
  if (!oben || !liegtOben(oben.modal, oben.modal.ownerDocument)) return;
  const kette = stationen(oben.modal);
  if (!kette.length) { e.preventDefault(); return; }
  const aktiv = /** @type {HTMLElement} */ (oben.modal.ownerDocument.activeElement);
  const i = kette.indexOf(aktiv);
  const schritt = e.shiftKey ? -1 : 1;
  // Innerhalb des Fensters wandert der Browser selbst; nur Rand und „draußen“ werden umgelenkt.
  if (oben.modal.contains(aktiv)) {
    const amRand = schritt > 0 ? i === kette.length - 1 : (i === 0 || aktiv.tabIndex < 0);
    if (!amRand) return;
  }
  e.preventDefault();
  kette[naechsterIndex(i, schritt, kette.length)].focus();
}

/** @param {HTMLElement} modal @param {typeof MutationObserver} Observer */
function beobachte(modal, Observer) {
  if (verdrahtet.has(modal)) return;
  verdrahtet.add(modal);
  new Observer(() => {
    if (modal.hidden) geschlossen(modal);
    else if (!stapel.some((e) => e.modal === modal)) fokusHinein(modal, Observer);
  }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
}

/** Einmal beim Start: auch Dialoge, die ohne `openModal` aufgehen. @param {Document} [doc] */
export function beobachteAlleDialoge(doc = document) {
  doc.querySelectorAll('.modal-overlay').forEach((m) => beobachte(/** @type {HTMLElement} */ (m), globalThis.MutationObserver));
  new MutationObserver((eintraege) => {
    for (const e of eintraege) {
      e.removedNodes.forEach((n) => { if (!n.isConnected) geschlossen(/** @type {HTMLElement} */ (n)); });
      e.addedNodes.forEach((n) => {
        if (!n.isConnected || !(n instanceof HTMLElement)) return;
        if (n.classList.contains('modal-overlay')) { beobachte(n, MutationObserver); if (!n.hidden) fokusHinein(n); }
        else if (istGebauterDialog(n)) fokusHinein(n);
      });
    }
  }).observe(doc.body, { childList: true });
  doc.defaultView?.addEventListener('keydown', onEscape);
}

/** Bildschirmfüllende feste Ebene mit Knöpfen, direkt am `body`. @param {HTMLElement} n */
function istGebauterDialog(n) {
  if (n.hidden || getComputedStyle(n).position !== 'fixed' || !n.querySelector('button')) return false;
  const r = n.getBoundingClientRect();
  return r.width >= innerWidth - 1 && r.height >= innerHeight - 1;
}

/** Liegt ein im Code gebauter Dialog offen? Dann gehört Esc ihm, nicht dem Terminfenster darunter. */
export function gebauterDialogOffen() {
  return stapel.some(({ modal }) => modal.isConnected && !modal.hidden && !modal.classList.contains('modal-overlay'));
}

/** Esc im gebauten Dialog = „Abbrechen“. Läuft nach den eigenen Zuhörern der Dialoge. @param {KeyboardEvent} e */
function onEscape(e) {
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  const oben = stapel[stapel.length - 1]?.modal;
  if (!oben?.isConnected || oben.hidden || oben.classList.contains('modal-overlay') || !liegtOben(oben, oben.ownerDocument)) return;
  const zu = [...oben.querySelectorAll('button')].filter((b) => !b.disabled && b.getClientRects().length > 0)
    .find((b) => /^(Abbrechen|Schließen|Zurück|✕|×)$/.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
  if (zu) { e.preventDefault(); zu.click(); }
}

/**
 * Nach dem Sichtbarmachen eines Dialogs aufrufen.
 * @param {HTMLElement|null} modal
 * @param {typeof MutationObserver} [Observer]
 */
export function fokusHinein(modal, Observer = globalThis.MutationObserver) {
  if (!modal?.classList || !(modal.classList.contains('modal-overlay') || istGebauterDialog(modal))) return;
  const doc = modal.ownerDocument;
  const fenster = beschrifte(modal);
  if (!tabWacht) { tabWacht = true; doc.addEventListener('keydown', onTab); }
  beobachte(modal, Observer);
  const aktiv = /** @type {HTMLElement|null} */ (doc.activeElement);
  const alt = stapel.findIndex((e) => e.modal === modal);
  // Geht ein Dialog in den nächsten über, zählt der Auslöser des ersten.
  const vorgaenger = stapel.find((e) => e.modal !== modal && e.modal.hidden && e.modal.contains(aktiv));
  const zurueck = alt !== -1 ? stapel.splice(alt, 1)[0].zurueck
    : vorgaenger ? vorgaenger.zurueck
      : (aktiv && aktiv !== doc.body && !modal.contains(aktiv) ? aktiv : null);
  stapel.push({ modal, zurueck });
  // Auf das Fenster selbst, nicht auf das erste Feld: keine Bildschirmtastatur, kein versehentliches
  // Enter. Wer gezielt ein Feld ansteuert, tut das danach weiterhin selbst.
  if (!modal.contains(aktiv)) fenster.focus({ preventScroll: true });
}
