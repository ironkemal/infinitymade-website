/**
 * zhe-kennzeichen.js — zwei ZHE-Felder, die aus unseren Spalten abgeleitet
 * werden statt gespeichert zu sein.
 *
 * Beide standen bisher an je zwei Stellen in `abrechnung.routes.js` fest
 * verdrahtet, und beide waren an beiden Stellen falsch. Ein fester Wert im
 * Rumpf einer Zuordnungsfunktion sieht harmlos aus — genau deshalb hat ihn
 * niemand gegen die Schluesseltabelle gehalten.
 */

import { fachbereichAusSektor } from '../codes/fachbereich.js';
import { VERORDNUNGSART_HEILMITTEL, VERORDNUNGSBESONDERHEITEN } from '../codes/anlage3_v22.js';

const ENTLASSMANAGEMENT = '4';
if (!VERORDNUNGSBESONDERHEITEN[ENTLASSMANAGEMENT]?.includes('Entlassmanagement')) {
  throw new Error('Anlage 3 §8.1.11: Schlüssel 4 ist nicht mehr Entlassmanagement — zhe-kennzeichen.js prüfen');
}

/**
 * Kennzeichen Verordnungsbesonderheiten (ZHE Feld 7) — Anlage 3 TP5 V21, § 8.1.11:
 * „4 = Verordnung im Rahmen des Entlassmanagements". Anlage 1 V21 (ZHE, S. 70):
 * zu übermitteln, wenn der Fall vorliegt.
 *
 * Bis 19.11.2026 setzte kein Mapper dieses Feld: eine Entlass-Verordnung ging
 * als normale Verordnung an die Kasse (gkv-302-Fund). Nur ein ausdrückliches
 * `true` aus der geprüften Spalte zählt — `null` (Merkmal ungeklärt) sperrt
 * `validatePhysioAbrechnung` vorher ohnehin. Zahnarzt (1) und Schwangerschaft (2)
 * führen wir nicht als Spalte, sie bleiben leer.
 *
 * @param {{ entlassmanagement?: boolean | null } | null | undefined} rx
 * @returns {'' | '4'}
 */
export function verordnungsbesonderheitFuer(rx) {
  return rx?.entlassmanagement === true ? ENTLASSMANAGEMENT : '';
}

/**
 * Kennzeichen Verordnungsart bei Heilmitteln — Anlage 3 TP5 V21, § 8.1.12.
 *
 * Die Schluesseltabelle sagt woertlich: „01 = nicht belegt", „02 = nicht
 * belegt", „10 = nicht belegt", „11 = nicht belegt". Belegt sind nur
 *
 *   03  § 7 Abs. 1-5 HeilM-RL — orientierende Behandlungsmenge (Regelfall)
 *   04  § 7 Abs. 6 HeilM-RL   — besonderer Verordnungsbedarf / langfristiger
 *                               Heilmittelbedarf bis zu 12 Wochen
 *   05  § 13a HeilM-RL        — Blankoverordnung
 *
 * Was vorher hier stand, hatte zwei verschieden schlimme Folgen:
 *
 *   '01' / '02'  Der Preflight (V:01004) laesst sie nicht durch, die Datei
 *                wird gar nicht erst erzeugt. Laut, aber ehrlich — und der
 *                Grund, warum die Podologie ueberhaupt nicht abrechnen konnte
 *                (dort stand '01' fest im Rumpf).
 *   Blanko '04'  Kommt durch den Preflight, behauptet der Kasse gegenueber
 *                aber „langfristiger Heilmittelbedarf" statt
 *                „Blankoverordnung". Ein stiller Falschwert, die gefaehrlichere
 *                Sorte: die Datei wird angenommen und ist trotzdem unwahr.
 *
 * Reihenfolge ist Absicht: eine Blankoverordnung ist zuerst eine
 * Blankoverordnung. Waeren beide Haken gesetzt, gewinnt § 13a.
 *
 * @param {{is_blanko?:boolean, is_lhb_bvb?:boolean} | null | undefined} rx
 * @returns {'03'|'04'|'05'}
 */
export function verordnungsartFuer(rx) {
  if (rx?.is_blanko)  return '05';
  if (rx?.is_lhb_bvb) return '04';
  return '03';
}

/**
 * Heilmittel-Bereich im ZHE-Segment — Anlage 1 TP5 V21, Kap. 5.5.3.3, S. 71.
 *
 *   1 = Physiotherapie
 *   2 = Podologische Therapie
 *   3 = Stimm-, Sprech-, Sprach- und Schlucktherapie
 *   4 = Ergotherapie
 *   5 = Ernaehrungstherapie
 *
 * Die Podologie schickte bisher '5' — das ist Ernaehrungstherapie. Und der
 * gemeinsame Mapper schrieb fuer JEDEN Fachbereich '1', also auch fuer Ergo
 * und Logo, obwohl er den Sektor als Parameter schon bekam.
 *
 * Ernaehrungstherapie hat bei uns keinen Schluessel, weil wir sie nicht
 * anbieten (CLAUDE.md: Physio · Ergo · Logo · Podo). Taucht sie eines Tages
 * auf, faellt sie hier auf und nicht erst bei der Kasse.
 *
 * @param {string | null | undefined} sector  Sektor oder Bereich, jede Schreibweise aus codes/fachbereich.js
 * @returns {'1'|'2'|'3'|'4'}
 */
export function heilmittelBereichFuer(sector) {
  // Dieselbe Zuordnung wie `legsFuerSector()`, sonst passen Abrechnungscode und
  // Heilmittel-Bereich in derselben Datei nicht zusammen. Leer und Alt-Sektoren sind
  // Physio, ein unbekannter Wert wirft 422 (bis 23.12.2026 still '1').
  /** @type {Record<import('../codes/fachbereich.js').Fachbereich, '1'|'2'|'3'|'4'>} */
  const schluessel = { physio: '1', podo: '2', logo: '3', ergo: '4' };
  return schluessel[fachbereichAusSektor(sector)];
}

/**
 * Therapiefrequenz im ZHE-Segment (Feld 17, n1) — Anlage 1 TP5 V21,
 * Kap. 5.5.3.3, S. 72: „Bei Podologie ... ist 0 anzugeben".
 *
 * Die Podologie kennt keine woechentliche Behandlungsfrequenz im Sinne der
 * Heilmittel-Richtlinie; das Feld bleibt dort fachlich leer und wird mit '0'
 * belegt. Bis zum 19.09.2026 schickte der podologische Mapper die aus dem
 * Freitext abgeleitete echte Frequenz ('1'..'9'). Das weist keine Kasse ab —
 * die Datei wird angenommen und enthaelt eine Angabe, die es fachlich nicht
 * gibt. Die stille Sorte Fehler also, und ein Absetzungsgrund bei Pruefung.
 *
 * Steht hier und nicht in `abrechnung.routes.js`, weil es dieselbe Art Regel
 * ist wie `heilmittelBereichFuer()` direkt darueber: eine Festlegung der
 * Spezifikation je Fachbereich, die an zwei Mapper-Stellen gebraucht wird und
 * an keiner von beiden fest verdrahtet gehoert.
 *
 * @param {string} sector     Wert aus `profiles.sector`
 * @param {string} frequenz   die sonst ermittelte Frequenz (n1)
 * @returns {string}
 */
export function therapiefrequenzFuer(sector, frequenz) {
  if (heilmittelBereichFuer(sector) === '2') return '0';   // Podologie
  return frequenz;
}

/**
 * Nur fuer Tests und Aufrufer, die den Klartext anzeigen wollen.
 * @param {string} schluessel
 * @returns {string | null}
 */
export function verordnungsartText(schluessel) {
  return /** @type {Record<string, string>} */ (VERORDNUNGSART_HEILMITTEL)[schluessel] || null;
}
