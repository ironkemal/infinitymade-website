/**
 * oberste-ebene.js — liegt dieses Fenster gerade wirklich oben?
 *
 * Manche Dialoge entstehen im Code und hängen außerhalb von `.modal-overlay` am `body`. Esc und die
 * Fokusfalle dürfen dann nicht am Fenster DARUNTER wirken. Gefragt wird der Browser: ein Overlay
 * deckt den ganzen Bildschirm ab, also gehört der Punkt in der Bildmitte dem obersten.
 *
 * Verneint wird nur, wenn dort nachweislich eine ANDERE feste Ebene liegt. Im Zweifel ist das
 * Fenster oben — sonst ließe es sich mit Esc gar nicht mehr schließen.
 *
 * @param {Element} fenster
 * @param {Document|any} [doc]
 * @returns {boolean}
 */
export function liegtOben(fenster, doc = globalThis.document) {
  const win = doc?.defaultView;
  if (!win || typeof doc.elementFromPoint !== 'function') return true;
  for (let el = doc.elementFromPoint(win.innerWidth / 2, win.innerHeight / 2); el; el = el.parentElement) {
    if (el === fenster || el.contains(fenster)) return true;
    if (win.getComputedStyle(el).position === 'fixed' && !fenster.contains(el)) return false;
  }
  return true;
}
