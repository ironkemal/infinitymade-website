/**
 * schublade-neu.js — Menü-Schublade unter 1025 px im neuen Design (PLAN-V2 V2.11).
 *
 * Nur im neuen Design (geladen über module/shell-neu.js). Öffnen/Schließen bleibt bei dashboard.js
 * (openSidebar/closeSidebar schalten #sidebar.open und #sidebarOverlay.visible, switchPanel schließt).
 * Dieses Modul beobachtet nur die Klasse und legt das Bedienverhalten darüber:
 *  - offen: Inhalt (#mainArea) `inert`, Fokus auf den aktiven bzw. ersten Eintrag, Tab bleibt
 *    zwischen Menüknopf und Leiste, Escape schließt und gibt den Fokus an den Menüknopf zurück;
 *  - geschlossen: Leiste `inert` (sie liegt außerhalb des Bildes und war bisher per Tab erreichbar);
 *  - Menüknopf mit aria-expanded/aria-controls.
 * R-01 (Leiste bleibt bei „Bewegung reduzieren“ offen) löst design/shell.css über `translate`.
 * Ab 1025 px greift nichts davon (Leiste ist dort fester Teil der Hülle).
 */

import { naechsterIndex } from './kopf-menue.js?v=20261110p01shell3';

const SCHMAL = '(max-width: 1024px)';

/** Reine Hilfe (testbar): Zustand der Schublade aus Breite und Klasse. */
export function schubladenZustand(schmal, offen) {
  if (!schmal) return { leisteInert: false, inhaltInert: false, expanded: null };
  return { leisteInert: !offen, inhaltInert: offen, expanded: offen ? 'true' : 'false' };
}

const fokussierbar = (wurzel) => [...wurzel.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')]
  .filter((el) => !el.hidden && el.offsetParent !== null);

const KOPF_BEREICHE = '.topbar-right, .topbar .px-suche, .topbar .px-suche-knopf, .topbar .biz-switcher';
const kopfInert = new WeakMap();
/** Kopfleiste (außer Menüknopf/Marke) hinter der offenen Schublade sperren; Ursprungswert bleibt erhalten. */
function setzeKopfInert(an) {
  for (const el of document.querySelectorAll(KOPF_BEREICHE)) {
    if (an) { if (!kopfInert.has(el)) kopfInert.set(el, el.inert); el.inert = true; }
    else if (kopfInert.has(el)) { el.inert = kopfInert.get(el); kopfInert.delete(el); }
  }
}

/** Handy-Ansicht: dort öffnet „Menü“ in der unteren Leiste, #hamburger ist ausgeblendet (module/mobil-shell.js). */
const istMobil = () => !!document.documentElement.dataset.pxMobil;
const menueKnopf = () => (istMobil() && document.getElementById('pxMobilMenue')) || document.getElementById('hamburger');

let warOffen = false;
let aktiv = () => false;
let ursprung = null;

function anwenden() {
  const leiste = document.getElementById('sidebar');
  const inhalt = document.getElementById('mainArea');
  const knopf = menueKnopf();
  if (!leiste || !inhalt) return;
  if (!aktiv()) {
    leiste.inert = ursprung?.leisteInert || false;
    inhalt.inert = ursprung?.inhaltInert || false;
    for (const name of ['aria-expanded', 'aria-controls']) {
      if (ursprung?.[name] === null) knopf?.removeAttribute(name);
      else if (ursprung?.[name] !== undefined) knopf?.setAttribute(name, ursprung[name]);
    }
    setzeKopfInert(false);
    warOffen = false;
    return;
  }
  const schmal = window.matchMedia(SCHMAL).matches;
  const offen = leiste.classList.contains('open');
  const z = schubladenZustand(schmal, offen);
  leiste.inert = ursprung.leisteInert || z.leisteInert;
  inhalt.inert = ursprung.inhaltInert || z.inhaltInert;
  if (knopf) {
    if (z.expanded === null) { knopf.removeAttribute('aria-expanded'); knopf.removeAttribute('aria-controls'); }
    else { knopf.setAttribute('aria-expanded', z.expanded); knopf.setAttribute('aria-controls', 'sidebar'); }
  }
  const jetztOffen = schmal && offen;
  setzeKopfInert(jetztOffen && !istMobil());   // dort liegt das Menü unter dem Kopf, Suche und Profil bleiben bedienbar
  if (jetztOffen && !warOffen) {
    // Nach dem Einblenden: aktiver Eintrag, sonst der erste.
    requestAnimationFrame(() => {
      const ziel = leiste.querySelector('.sidebar-item.active:not([hidden])') || fokussierbar(leiste)[0];
      ziel?.focus({ preventScroll: true });
      ziel?.scrollIntoView?.({ block: 'nearest' });
    });
  } else if (!jetztOffen && warOffen && (leiste.contains(document.activeElement) || !document.activeElement || document.activeElement === document.body || !document.activeElement.isConnected)) {
    knopf?.focus({ preventScroll: true });
  }
  warOffen = jetztOffen;
}

let verdrahtet = false;
/** Einmal verdrahten (shell-neu.js start). */
export function verdrahteSchublade(istAktiv = () => true) {
  if (verdrahtet) return;
  const leiste = document.getElementById('sidebar');
  if (!leiste) return;
  aktiv = istAktiv;
  const inhalt = document.getElementById('mainArea'), knopf = document.getElementById('hamburger');
  ursprung = { leisteInert: leiste.inert, inhaltInert: !!inhalt?.inert,
    'aria-expanded': knopf?.getAttribute('aria-expanded') ?? null,
    'aria-controls': knopf?.getAttribute('aria-controls') ?? null };
  verdrahtet = true;
  new MutationObserver(anwenden).observe(leiste, { attributes: true, attributeFilter: ['class'] });
  window.matchMedia(SCHMAL).addEventListener('change', anwenden);

  document.addEventListener('keydown', (e) => {
    if (!warOffen) return;
    if (document.querySelector('dialog[open]')) return;   // Blatt darüber (module/mobil-blatt.js) ist zuerst dran
    const knopf = menueKnopf();
    if (e.key === 'Escape') {
      e.preventDefault();
      document.getElementById('sidebarOverlay')?.click();   // closeSidebar() in dashboard.js
      knopf?.focus({ preventScroll: true });
    } else if (e.key === 'Tab') {
      // Fokus bleibt in Menüknopf + Leiste (Inhalt ist inert, dahinter käme die Browserleiste).
      const kette = [knopf, ...fokussierbar(leiste)].filter(Boolean);
      const i = kette.indexOf(document.activeElement);
      if (i === -1) return;
      // Immer selbst weiterreichen: nach dem Menüknopf stünde im DOM erst die Kopfleiste.
      e.preventDefault();
      kette[naechsterIndex(i, e.shiftKey ? -1 : 1, kette.length)].focus({ preventScroll: true });
    }
  });
  anwenden();
  return { aktualisieren: anwenden };
}
