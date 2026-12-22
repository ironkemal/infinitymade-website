/**
 * anamnese-abschnitte.js — Sprungliste des Physio-Bogens in der linken Spalte (beide Designs).
 * Die anderen Fachbereiche haben ihre Sprungmarken im Bogen selbst (module/anamnese.js, anam-jump-pills).
 * Erste Verwendung: module/anamnese.js `aktualisiereAnsicht()`.
 */
import { eintragHtml } from './geteilte-ansicht.js?v=20261222hi3';

const karten = () => /** @type {HTMLElement[]} */ ([...document.querySelectorAll('#anamPhysioForm:not([hidden]) > .card:not([hidden])')]);

/** @param {boolean} an  nur solange der Bogen in der Praxis offen ist */
export function zeichneAbschnitte(an) {
  const ziel = document.getElementById('anamAbschnitte');
  if (!ziel) return;
  ziel.innerHTML = an ? karten().map((k, i) => eintragHtml({ id: `anam-abschnitt-${i}`, name: k.querySelector('h3')?.textContent?.replace(/ — .*/, '') || '', daten: { 'anam-abschnitt': i } })).join('') : '';
  ziel.hidden = !ziel.innerHTML;
}

/** @param {string} nr */
export function springeZu(nr) {
  const titel = karten()[Number(nr)]?.querySelector('h3');
  if (!titel) return;
  titel.tabIndex = -1;
  titel.focus({ preventScroll: true });
  titel.scrollIntoView({ block: 'start' });
}
