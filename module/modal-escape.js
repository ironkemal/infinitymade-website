import { liegtOben } from './oberste-ebene.js?v=20261214b1';
/**
 * Shared dashboard Escape behavior; cleanup remains in each modal's close path.
 *
 * Esc schließt nur die oberste Ebene (Ops #419, B-16/M-35): Ein Menü oder Eingabefeld, das Esc selbst
 * verarbeitet (`preventDefault`), behält die Taste. Deshalb hört der Schließer am Fenster, also NACH
 * allen Zuhörern im Dokument. Ob das Modal oben liegt, wird VOR ihnen gemessen — danach hat sich ein
 * darüberliegender Dialog schon selbst entfernt.
 *
 * @param {object} options
 * @param {Document|HTMLElement} [options.root]
 * @param {(modalId: string) => unknown} options.closeModal
 * @param {() => boolean} [options.istSeitenpanelOffen]
 * @returns {() => void}
 */
export function installiereModalEscape({ root = document, closeModal, istSeitenpanelOffen = () => false }) {
  const ziel = /** @type {any} */ (root).defaultView || root;
  const oberstes = () => {
    // Dialogs sit above the appointment panel. Close only the last visible one.
    const open = /** @type {HTMLElement[]} */ (Array.from(root.querySelectorAll('.modal-overlay'))).filter(modal => !modal.hidden);
    return open[open.length - 1] || null;
  };
  /** @type {{ event: Event, modal: HTMLElement|null, panel: boolean, frei: boolean }|null} */
  let vorab = null;
  /** @param {KeyboardEvent} event */
  const messen = (event) => {
    if (event.key !== 'Escape') return;
    const modal = oberstes();
    vorab = { event, modal, panel: !modal && istSeitenpanelOffen(), frei: !modal || liegtOben(modal, root) };
  };
  /** @param {KeyboardEvent} event */
  const onKeydown = (event) => {
    if (event.key !== 'Escape') return;
    if (vorab?.event !== event) messen(event);
    const { modal, panel, frei } = /** @type {NonNullable<typeof vorab>} */ (vorab);
    vorab = null;
    if (event.defaultPrevented || !frei) return;
    if (modal) { if (!modal.hidden) closeModal(modal.id); return; }
    if (panel) closeModal('bkActionModal');
  };
  if (ziel !== root) ziel.addEventListener('keydown', messen, true);
  ziel.addEventListener('keydown', onKeydown);
  return () => {
    if (ziel !== root) ziel.removeEventListener('keydown', messen, true);
    ziel.removeEventListener('keydown', onKeydown);
  };
}
