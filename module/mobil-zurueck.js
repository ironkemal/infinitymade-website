/**
 * mobil-zurueck.js — die Zurück-Taste des Handys schließt zuerst, was offen ist.
 *
 * Vorher wechselte „Zurück“ immer die Seite, auch wenn ein Termin oder ein Formular darüber lag; auf der
 * ersten Seite verließ es sogar die Praxis (die Store-App ruft WebView.goBack()). Erwartet wird am Handy:
 * erst das Blatt, das Menü oder den Dialog schließen, dann eine Seite zurück.
 *
 * So geht es: Öffnet sich etwas, legt dieses Modul EINEN zusätzlichen Verlaufseintrag mit derselben Adresse
 * an (`pxWache`). „Zurück“ landet dann auf dem Eintrag darunter — Zeichen, die oberste Ebene zu schließen.
 * module/panel-verlauf.js merkt davon nichts: Adresse und `pxIdx` sind gleich.
 * Wurde die Ebene schon mit dem Knopf geschlossen, bleibt der Eintrag übrig; er wird beim nächsten Zurück
 * übersprungen, außer ganz am Anfang (dort würde das Überspringen die Praxis verlassen).
 */
import { ermittleZurueckSchritt } from './zurueck-navigation.js?v=20261226ss1';
import { schliesseBlatt, blattOffen } from './mobil-blatt.js?v=20261226tm1';

/**
 * Reine Hilfe (testbar): Was tut „Zurück“ nach dem Sprung von `vorher` auf `jetzt`?
 * @param {{ vorher: any, jetzt: any, gleicheAdresse: boolean, ebene: boolean }} o
 * @returns {'schliessen' | 'weiter' | 'nichts'}
 */
export function zurueckEntscheid({ vorher, jetzt, gleicheAdresse, ebene }) {
  const vomZusatz = !!vorher?.pxWache && !jetzt?.pxWache && gleicheAdresse;
  if (!vomZusatz) return 'nichts';
  if (ebene) return 'schliessen';
  return (jetzt?.pxIdx ?? 0) > 0 ? 'weiter' : 'nichts';
}

const sichtbar = (/** @type {Element | null} */ el) => !!el && !(/** @type {HTMLElement} */ (el).hidden) && el.getClientRects().length > 0;

/** Oberste offene Ebene als Schließ-Funktion, sonst null. */
function obersteEbene() {
  if (blattOffen()) return () => { schliesseBlatt(); };
  const dialoge = [...document.querySelectorAll('dialog[open]')];
  const dialog = /** @type {HTMLDialogElement | undefined} */ (dialoge.at(-1));
  if (dialog) {
    return () => {
      // Wie Escape: Der Dialog darf ablehnen (ungespeicherte Eingaben).
      if (dialog.dispatchEvent(new Event('cancel', { cancelable: true })) && dialog.open) dialog.close();
    };
  }
  const schritt = ermittleZurueckSchritt({ doc: document, win: window });
  if (schritt && (schritt.art === 'modal' || schritt.art === 'drawer')) return () => { void schritt.ausfuehren(); };
  if (document.getElementById('sidebar')?.classList.contains('open')) return () => document.getElementById('sidebarOverlay')?.click();
  if (sichtbar(document.getElementById('calMoveBanner'))) return () => document.getElementById('calMoveCancelBtn')?.click();
  if (schritt?.art === 'detail') return () => { void schritt.ausfuehren(); };
  return null;
}

/** Tablet liegt beim Patienten: Verlauf nicht anfassen (module/kiosk.js regelt das selbst). */
const kioskAn = () => sichtbar(document.getElementById('kioskOverlay'));

let verdrahtet = false;
/** Einmal einhängen. @param {() => boolean} aktiv */
export function verdrahteMobilZurueck(aktiv) {
  if (verdrahtet) return;
  verdrahtet = true;
  let vorher = history.state, adresse = location.href, geplant = false, schliesstBis = 0;

  const pruefe = () => {
    geplant = false;
    if (Date.now() < schliesstBis) return;   // Blatt fährt noch zu: nicht gleich wieder absichern, sonst geht das nächste Zurück ins Leere
    if (aktiv() && !kioskAn() && !history.state?.pxWache && obersteEbene()) {
      history.pushState({ ...(history.state || {}), pxWache: true }, '', location.href);
    }
    vorher = history.state; adresse = location.href;
  };
  const plane = () => { if (!geplant) { geplant = true; requestAnimationFrame(pruefe); } };

  // capture: vor dem Zuhörer aus panel-verlauf.js, damit er beim bloßen Schließen nichts tut.
  window.addEventListener('popstate', (e) => {
    const war = vorher, gleicheAdresse = adresse === location.href;
    vorher = history.state; adresse = location.href;
    if (!aktiv() || kioskAn()) return;
    const schliessen = obersteEbene();
    const was = zurueckEntscheid({ vorher: war, jetzt: history.state, gleicheAdresse, ebene: !!schliessen });
    if (was === 'schliessen') { e.stopImmediatePropagation(); schliesstBis = Date.now() + 240; schliessen?.(); setTimeout(plane, 250); } // offen geblieben (Rückfrage)? Dann wieder absichern.
    else if (was === 'weiter') { e.stopImmediatePropagation(); history.back(); }
  }, true);

  new MutationObserver(plane).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'style', 'class', 'open'] });
  plane();
}
