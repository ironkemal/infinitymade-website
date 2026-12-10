/**
 * leistungen-einmalig.js — öffentliche Leistungsliste ohne Standort-Doppelungen.
 *
 * Eine Praxis mit zwei Standorten hat jede Leistung je Standort als eigene Zeile in
 * `services`. Die öffentliche Terminanfrage fragt keinen Standort ab, also standen dort
 * alle Leistungen doppelt (Melih, Screenshot 10.12.2026). Gleich ist eine Leistung, wenn
 * Name, Dauer, Position und Kostenträger-Typ übereinstimmen. Es bleibt die erste Zeile, außer
 * eine spätere hat eine eigene Beschreibung für Patient:innen und die erste nicht (die Praxis
 * pflegt den Text oft nur an einem Standort). Weicht etwas anderes ab, bleiben beide sichtbar. Die gewählte `service_id` ändert die Praxis bei der Bestätigung bei Bedarf
 * (module/anfrage-bearbeiten.js), die Zeitsuche nutzt nur die Dauer.
 *
 * Erste Verwendung: api-backend/server.js, `GET /api/services/public`.
 */

/** @param {unknown} w */
const norm = (w) => String(w ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * @template {{ name?: string|null, duration?: number|null, gkv_position_nr?: string|null, kostentraeger_typ?: string|null, description?: string|null }} T
 * @param {T[]} leistungen
 * @returns {T[]}
 */
export function leistungenEinmalig(leistungen) {
  /** @type {Map<string, number>} */
  const platz = new Map();
  /** @type {T[]} */
  const ergebnis = [];
  for (const l of leistungen || []) {
    const schluessel = [l.name, l.duration, l.gkv_position_nr, l.kostentraeger_typ].map(norm).join('\u0001');
    const i = platz.get(schluessel);
    if (i === undefined) { platz.set(schluessel, ergebnis.length); ergebnis.push(l); continue; }
    if (!norm(ergebnis[i].description) && norm(l.description)) ergebnis[i] = l;
  }
  return ergebnis;
}
