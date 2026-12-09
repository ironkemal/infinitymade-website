/**
 * standort-regel.js — EINE Regel, welche Zeilen ein Standort zeigt (Ops #411).
 *
 * Vorher galt dieselbe Regel an drei Stellen in drei Fassungen: `bizScope`
 * (dashboard.js, PostgREST), `termineDesStandorts` (standort-plan-laden.js,
 * Kalender) und der Wartelistenfilter (dashboard.js). Die beiden letzten
 * kannten den Teilen-Schalter nicht.
 *
 * Regel (compliance/LEGAL_DECISIONS.md 28.08.2026, Konsey 09.12.2026 #403):
 *   1. Kein aktiver Standort (Einzelpraxis) → kein Filter.
 *   2. Bereich auf „gemeinsam“ (data_sharing_settings) → kein Filter.
 *   3. Sonst: Zeilen des aktiven Standorts UND Zeilen ohne Standort
 *      (business_id NULL bleibt überall sichtbar — ein hartes `.eq()` hat am
 *      12.08.2026 alle NULL-Zeilen ausgeblendet).
 * Der Terminkalender ruft die Regel immer mit `geteilt: false` auf: er zeigt
 * den gewählten Standort, unabhängig von den Schaltern (Konsey #403, Text in
 * den Einstellungen und in der Praxis-Vorlage). Der Hinweis auf ausgeblendete
 * Termine steht in kalender-standort-hinweis.js (#372).
 *
 * Das ist ein Anzeigefilter, kein Zugriffsschutz (Konsey #403).
 * Podologie-Verordnungen ohne eigene Spalte business_id: standort-zuschnitt.js.
 */

'use strict';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * @param {{ business_id?: string | null } | null | undefined} zeile
 * @param {string | null | undefined} aktiverStandort
 * @param {{ geteilt?: boolean }} [opts]
 * @returns {boolean}
 */
export function standortSichtbar(zeile, aktiverStandort, { geteilt = false } = {}) {
  if (!aktiverStandort || geteilt) return true;
  const b = zeile?.business_id;
  return !b || b === aktiverStandort;
}

/**
 * Zeilen-Variante.
 * @template {{ business_id?: string | null }} T
 * @param {T[] | null | undefined} zeilen
 * @param {string | null | undefined} aktiverStandort
 * @param {{ geteilt?: boolean }} [opts]
 * @returns {T[]}
 */
export function nachStandort(zeilen, aktiverStandort, opts = {}) {
  const liste = Array.isArray(zeilen) ? zeilen : [];
  if (!aktiverStandort || opts.geteilt) return liste;
  return liste.filter(z => standortSichtbar(z, aktiverStandort, opts));
}

/**
 * Abfrage-Variante für PostgREST (Spalte `business_id`).
 * Die Id geht in einen `.or()`-Ausdruck — nur als UUID (S-78). Ist sie keine,
 * bleiben nur standortfreie Zeilen (lieber zu wenig als fremde).
 * @template Q
 * @param {Q & { or: (f: string) => Q, is: (k: string, v: null) => Q }} query
 * @param {string | null | undefined} aktiverStandort
 * @param {{ geteilt?: boolean }} [opts]
 * @returns {Q}
 */
export function standortAbfrage(query, aktiverStandort, { geteilt = false } = {}) {
  if (!aktiverStandort || geteilt) return query;
  if (!UUID.test(String(aktiverStandort))) return query.is('business_id', null);
  return query.or(`business_id.eq.${aktiverStandort},business_id.is.null`);
}
