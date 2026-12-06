/**
 * ki-zeitcheck.js — prüft einen KI-Entwurf auf Uhrzeiten und Daten, die nicht aus geprüften Quellen stammen.
 *
 * Nur ein Hinweis in der Prüfansicht (Regel: warnen, nicht blockieren). Erlaubt sind Zeiten/Daten aus
 * den geprüften freien Terminen, aus der Anweisung der Mitarbeitenden und aus den Angaben der Anfrage
 * (Wunschzeit, Wunschdatum). Reine Funktionen, testbar.
 */
'use strict';

/** @param {string} h @param {string} [m] */
const zeitNorm = (h, m = '00') => `${h.padStart(2, '0')}:${m}`;

/**
 * Uhrzeiten („09:30“, „9.30 Uhr“, „10 Uhr“) und Daten („08.12.“, „08.12.2026“) aus einem Text.
 * @param {string} text
 * @returns {{ zeiten: Set<string>, daten: Set<string> }}
 */
export function extrahiereZeiten(text) {
  const t = String(text || '');
  const zeiten = new Set();
  const daten = new Set();
  for (const m of t.matchAll(/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{2,4})?(?![\d])/g)) {
    if (Number(m[1]) <= 31 && Number(m[2]) <= 12) daten.add(`${m[1].padStart(2, '0')}.${m[2].padStart(2, '0')}.`);
  }
  for (const m of t.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)) zeiten.add(zeitNorm(m[1], m[2]));
  for (const m of t.matchAll(/\b([01]?\d|2[0-3])[.:]([0-5]\d)\s*Uhr\b/g)) zeiten.add(zeitNorm(m[1], m[2]));
  for (const m of t.matchAll(/(?<![\d.:])([01]?\d|2[0-3])\s*Uhr\b/g)) zeiten.add(zeitNorm(m[1]));
  return { zeiten, daten };
}

/**
 * @param {{ text: string, erlaubteQuellen?: Array<string | null | undefined> }} o
 *   erlaubteQuellen: Texte, aus denen Zeiten/Daten als bekannt gelten (Slot-Labels, Anweisung, Wunschzeit …)
 * @returns {string[]} nicht belegte Zeiten/Daten in Reihenfolge, z. B. ['09:30', '08.12.']
 */
export function pruefeGenannteZeiten({ text, erlaubteQuellen = [] }) {
  const erlaubt = { zeiten: new Set(), daten: new Set() };
  for (const q of erlaubteQuellen) {
    const e = extrahiereZeiten(String(q || ''));
    e.zeiten.forEach(z => erlaubt.zeiten.add(z));
    e.daten.forEach(d => erlaubt.daten.add(d));
  }
  const genannt = extrahiereZeiten(text);
  return [
    ...[...genannt.daten].filter(d => !erlaubt.daten.has(d)),
    ...[...genannt.zeiten].filter(z => !erlaubt.zeiten.has(z)),
  ];
}
