/**
 * mobil-lage.js — entscheidet, ob die Handy-Ansicht gilt (Kemal 25.12.2026: Telefon + Tablet hochkant).
 *
 * Eine Stelle für alle: module/mobil-shell.js schreibt das Ergebnis als `data-px-mobil` an <html>,
 * CSS (design/mobil.css) und die übrigen Module lesen nur dieses Attribut.
 * Warum nicht die CSS-Abfrage `orientation`: Auf Android öffnet die Tastatur und macht das Fenster
 * breiter als hoch — ein hochkant gehaltenes Tablet gälte dann als quer und die Leiste spränge weg.
 * Der Bildschirm selbst (screen) ändert sich dabei nicht.
 */

/**
 * Reine Hilfe (testbar).
 * @param {{ breite: number, schirmB: number, schirmH: number, hochkant: boolean }} o
 * @returns {'telefon' | 'tablet' | null}
 */
export function mobilArt({ breite, schirmB, schirmH, hochkant }) {
  const kurz = Math.min(schirmB || breite, schirmH || breite);
  if (breite < 768 || (kurz < 600 && breite <= 1024)) return 'telefon';
  if (breite <= 1024 && hochkant) return 'tablet';
  return null;
}

/** Aktuelle Lage des Geräts. @param {Window} [win] */
export function liesMobilArt(win = window) {
  const typ = win.screen?.orientation?.type;
  const hochkant = typ ? typ.startsWith('portrait') : win.innerHeight >= win.innerWidth;
  return mobilArt({ breite: win.innerWidth, schirmB: win.screen?.width, schirmH: win.screen?.height, hochkant });
}

/** Gilt gerade die Handy-Ansicht? @returns {'telefon' | 'tablet' | null} */
export function mobilJetzt() {
  const wert = document.documentElement.dataset.pxMobil;
  return wert === 'telefon' || wert === 'tablet' ? wert : null;
}
