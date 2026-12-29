/**
 * verwerfen-schutz.js — kein stiller Verlust von Eingaben (Ops #419, B-16).
 *
 * Esc, X und „Abbrechen“ schlossen eine halb ausgefüllte Verordnung ohne Rückfrage. Hier sitzt die
 * Rückfrage, und zwar an den BEDIENWEGEN — nicht in `closeModal`: das läuft auch nach erfolgreichem
 * Speichern, dort wäre die Frage falsch.
 *
 * Vergleichsstand der Maske ist der Zustand unmittelbar VOR der ersten Bedienung, nicht der beim
 * Öffnen: Patientenkopf und Praxisdaten füllen sich nach dem Öffnen von selbst, und wer nur
 * hineinschaut, soll nicht gefragt werden.
 */
import { maskenSchnappschuss } from './rezept-speicher-riegel.js?v=20261229e13';

/** @typedef {(optionen: object) => Promise<boolean|'extra'>} Frage */
/** @typedef {{ geaendert: () => boolean, was: string, verwerfen?: () => void }} Waechter */

/**
 * Die eine Rückfrage „Eingaben verwerfen?“. Ohne Dialog gilt: nicht verwerfen.
 * @param {Frage|undefined|null} frage  `showConfirmModal`
 * @param {string} [was]
 * @returns {Promise<boolean>} true = verwerfen
 */
export async function darfVerwerfen(frage, was = 'Die Verordnung') {
  if (typeof frage !== 'function') return false;
  return await frage({
    title: 'Eingaben verwerfen?',
    message: `${was} ist noch nicht gespeichert. Ihre Eingaben gehen verloren.`,
    confirmText: 'Verwerfen', cancelText: 'Weiter bearbeiten', variant: 'danger',
  }) === true;
}

const BEDIENUNG = ['pointerdown', 'keydown', 'beforeinput', 'click'];

/**
 * Beobachtet eine Maske in ihrem Modal.
 * @param {object} o
 * @param {HTMLElement} o.modal
 * @param {() => HTMLElement|null} o.maske    Wurzel der Felder (kann umziehen)
 * @param {() => boolean} [o.immerGeaendert]  z. B. Scan-Ergebnis: gilt ohne Bedienung als Eingabe
 * @param {typeof MutationObserver} [o.Observer]
 * @returns {{ geaendert: () => boolean }}
 */
export function beobachteMaske({ modal, maske, immerGeaendert = () => false, Observer = globalThis.MutationObserver }) {
  /** @type {string|null} */
  let vorher = null;
  const merken = (/** @type {Event} */ e) => {
    if (vorher !== null || modal.hidden) return;
    const wurzel = maske();
    if (wurzel && wurzel.contains(/** @type {Node} */ (e.target))) vorher = maskenSchnappschuss(wurzel);
  };
  for (const art of BEDIENUNG) modal.addEventListener(art, merken, true);
  // Neues Öffnen (und Schließen) beginnt von vorn.
  new Observer(() => { vorher = null; }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });
  return {
    geaendert() {
      if (modal.hidden) return false;
      if (immerGeaendert()) return true;
      const wurzel = maske();
      return vorher !== null && !!wurzel && maskenSchnappschuss(wurzel) !== vorher;
    },
  };
}

/**
 * Schließen mit Rückfrage für alle Bedienwege (Esc, X, „Abbrechen“, „← Zurück“).
 * Ohne Wächter oder ohne Änderung bleibt das Schließen synchron wie bisher.
 *
 * @param {object} o
 * @param {(id: string) => void} o.closeModal
 * @param {Frage} o.frage
 */
export function erstelleVerwerfenSchutz({ closeModal, frage }) {
  /** @type {Map<string, Waechter>} */
  const waechter = new Map();
  return {
    /** @param {string} id @param {Waechter} w */
    schuetze(id, w) { waechter.set(id, w); },
    /** @param {string} id */
    schliesse(id) {
      const w = waechter.get(id);
      if (!w || !w.geaendert()) { closeModal(id); return; }
      return darfVerwerfen(frage, w.was).then((ok) => { if (!ok) return; w.verwerfen?.(); closeModal(id); });
    },
  };
}

/** Fenster mit viel Getipptem: Esc, X und „Abbrechen“ fragen, sobald etwas geändert ist. */
const TIPPFENSTER = /** @type {Array<[string, string]>} */ ([
  ['leadModal', 'Der Patient'],
  ['schnellerfassungModal', 'Der Patient'],
  ['wlModal', 'Der Eintrag für die Warteliste'],
  ['fbFahrtEditModal', 'Die Fahrt'],
  ['b2bModal', 'Der Zuweiser'],
  ['arztQuickModal', 'Die Arztpraxis'],
  ['emailComposeModal', 'Die E-Mail'],
  ['businessModal', 'Der Standort'],
  ['addEmployeeModal', 'Das Teammitglied'],
]);

/**
 * Die geschützten Fenster des Dashboards: Muster-13-Maske, Patientenakte mit offenem Befund und die Tippfenster.
 * @param {object} o
 * @param {(id: string) => void} o.closeModal
 * @param {Frage} o.frage
 * @param {() => boolean} o.istScan
 * @param {Waechter} o.befund
 * @param {Document} [o.doc]
 */
export function montiereVerwerfenSchutz({ closeModal, frage, istScan, befund, doc = document }) {
  const schutz = erstelleVerwerfenSchutz({ closeModal, frage });
  const rezept = doc.getElementById('rezeptModal');
  if (rezept) {
    const wacht = beobachteMaske({ modal: rezept, maske: () => doc.getElementById('rzMaskeWrap'), immerGeaendert: istScan });
    schutz.schuetze('rezeptModal', { geaendert: wacht.geaendert, was: 'Die Verordnung' });
  }
  schutz.schuetze('patientDetailModal', befund);
  for (const [id, was] of TIPPFENSTER) {
    const modal = doc.getElementById(id);
    if (modal) schutz.schuetze(id, { geaendert: beobachteMaske({ modal, maske: () => modal }).geaendert, was });
  }
  return schutz;
}
