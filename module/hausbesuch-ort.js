/**
 * Ort des Hausbesuchs in der Verordnungsmaske (`#rzHbOrt`).
 *
 * Der leere Eintrag heißt „Wohnung“ und wird als `haeuslich` gespeichert. In der Ergotherapie entscheidet
 * der Ort über die Position (X9952 Wohnung, X9953 soziale Einrichtung, Anlage 2 zum Vertrag § 125); in
 * der Logopädie ändert er den Preis nicht. Fehlt er
 * an einer Verordnung mit Hausbesuch, zeigt die Maske deshalb „Ort wählen …“ statt „Wohnung“ —
 * sonst würde ein unbeteiligtes Speichern den Ort still festlegen.
 */

import { normalizeBereich } from './heilmittel-zeilen.js?v=20261227s7';

const OFFEN = 'offen';

/**
 * @param {any} rx  geladene Verordnung
 * @param {string|null|undefined} [praxisBereich]  gilt für alte Verordnungen ohne eigenen Bereich
 * @param {any} [feld]
 */
export function markiereOffenenOrt(rx, praxisBereich = null, feld = globalThis.document?.getElementById('rzHbOrt')) {
  if (!feld) return;
  feld.querySelector?.(`option[value="${OFFEN}"]`)?.remove();
  if (!rx || !['ergo', 'logo'].includes(normalizeBereich(rx.therapie_bereich || praxisBereich)) || !rx.hausbesuch || rx.hausbesuch_ort) return;
  const option = feld.ownerDocument.createElement('option');
  option.value = OFFEN;
  option.textContent = 'Ort wählen …';
  feld.prepend(option);
  feld.value = OFFEN;
}

/**
 * @param {string} wert  Feldwert
 * @returns {string|null}  Wert für `prescriptions.hausbesuch_ort`; null = noch nicht gewählt
 */
export function hausbesuchOrtAusFeld(wert) {
  return wert === OFFEN ? null : (wert || 'haeuslich');
}
