/**
 * kalender-standort-hinweis.js — „N Termine an anderen Standorten“ (Ops #372).
 *
 * Der Kalender zeigt immer den gewählten Standort (Konsey 09.12.2026 #403).
 * Bei Praxen mit mehreren Standorten war er dann leer, ohne Grund zu nennen
 * (Live-Test 06.12.2026). Tag, Woche und Monat melden hier, wie viele der
 * geladenen Termine der Standortfilter ausgeblendet hat.
 */

'use strict';

import { zeigeFehler } from './liste-werkzeug.js?v=20261225bt2';

/**
 * @param {number} anzahl ausgeblendete Termine
 * @returns {string} leer, wenn nichts ausgeblendet ist
 */
export function standortHinweisText(anzahl) {
  const n = Math.max(0, Math.floor(Number(anzahl) || 0));
  if (!n) return '';
  const was = n === 1 ? '1 Termin in diesem Zeitraum liegt an einem anderen Standort' : `${n} Termine in diesem Zeitraum liegen an anderen Standorten`;
  return `${was}. Zum Anzeigen oben den Standort wechseln.`;
}

/**
 * @param {unknown[] | null | undefined} geladen  alle geladenen Termine
 * @param {unknown[] | null | undefined} sichtbar nach dem Standortfilter
 * @param {Document} [doc]
 */
export function zeigeStandortHinweis(geladen, sichtbar, doc = globalThis.document) {
  const el = doc?.getElementById?.('calStandortHinweis');
  if (!el) return;
  const text = standortHinweisText((geladen?.length || 0) - (sichtbar?.length || 0));
  el.textContent = text;
  el.hidden = !text;
}

/**
 * Termine nicht geladen: sagen statt ein leeres Raster zeigen — ein leerer Tag
 * liest sich als „heute kommt niemand" (PR-02). Der nächste gelungene Aufbau
 * räumt die Zeile über `zeigeStandortHinweis` wieder weg.
 *
 * @param {() => unknown} neuLaden
 * @param {Document} [doc]
 */
export function zeigeKalenderFehler(neuLaden, doc = globalThis.document) {
  zeigeFehler(doc?.getElementById?.('calStandortHinweis'), 'Termine konnten nicht geladen werden. Der Kalender bleibt so lange leer.', neuLaden);
}
