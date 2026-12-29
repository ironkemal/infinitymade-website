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

const JE_TAG = '(?:t[äa]gl(?:ich|\\.)?|tgl\\.?|(?:(?:am|pro|je)\\s+|/\\s*)Tag)';
const MEHRMALS = '(?:(?:[1-9]\\s*(?:x|×|mal)?\\s*(?:[-–]|bis)\\s*)?[2-9]\\s*(?:x|×|mal)|(?:zwei|drei|vier|mehr)mals?|mehrfach)';
/** Ganzer Text wie „2x täglich“, „täglich 2x“, „mehrmals am Tag“ oder „täglich, bis zu mehreren Einheiten pro Tag“ (Katalog, ST3). */
const MEHRMALS_TAEGLICH = new RegExp(`^(?:${MEHRMALS}\\s*${JE_TAG}|t[äa]glich,?\\s*${MEHRMALS}|(?:t[äa]glich,?\\s*)?(?:bis zu\\s+)?mehreren?\\s+Einheiten\\s+${JE_TAG})$`, 'i');

/**
 * Hält an, wenn die Verordnung mehrere Behandlungen am Tag nennt (Physio, Ergo und Logo).
 *
 * Warum: „2x täglich“ ging bis 26.12.2026 als „9“ in die Kassendatei. Das Feld hat eine Stelle, gemeint sind 10 bis 14 je
 * Woche, und ein Schlüssel dafür ist nicht belegt (gkv-302, E53). Der Text sagt der Praxis, wen sie fragt. Er fordert
 * nicht zum Umschreiben der Frequenz auf, anders als THERAPIEFREQUENZ_UNLESBAR.
 * Zuerst benutzt: therapiefrequenzAusText(), dazu die Zuzahlungsforderung, die Feld 17 aus der Ursprungsdatei übernimmt.
 *
 * @param {string | null | undefined} freq
 */
export function haltBeiMehrmalsTaeglich(freq) {
  const text = String(freq ?? '').trim();
  if (!MEHRMALS_TAEGLICH.test(text)) return;
  throw Object.assign(
    new Error(`Für ‚${text}‘ ist in der Kassendatei kein Wert festgelegt. Die Behandlung kann weitergehen, die Abrechnung wartet. Bitte den Wert bei der Datenannahmestelle der Krankenkasse erfragen.`),
    { status: 422, code: 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH' },
  );
}

/**
 * Therapiefrequenz (ZHE Feld 17, n1) für Physio, Ergo und Logo aus dem Freitext der Verordnung.
 *
 * Anlage 1 TP5 V21 und V22, Kap. 5.5.3.3: bei einer Spanne der höchste Wert („1-3x“ = 3), ohne
 * Frequenzangabe „0“. Für „1x alle N Wochen“, „Flex (1–8 Wochen)“ und „monatlich“ nennt die Anlage keinen Wert; dort bleibt
 * es bei „1“ (Annahme). Was sich nicht lesen lässt, hält an: eine geratene Zahl nimmt
 * die Kasse an, und niemand merkt den Fehler. „Täglich“ als „7“ ist eine Annahme, bis der GKV-Spitzenverband antwortet (E53).
 *
 * Bis 27.12.2026 las die Physio lockerer: „1x alle 4–6 Wochen“ ging als „6“ hinaus, Unlesbares still als „1“ (gkv-302).
 * Podologie braucht sie nicht, dort steht immer „0“ (therapiefrequenzFuer).
 *
 * @param {string | null | undefined} freq
 * @returns {string} '0' bis '9'
 */
export function therapiefrequenzAusText(freq) {
  const text = String(freq ?? '').trim();
  if (!text) return '0';
  if (/^\d$/.test(text)) return text;
  const mal = '(?:x|mal\\b)';
  const bis = '\\s*(?:[-–]|bis)\\s*';
  const einmal = `(?:1\\s*${mal}\\s*)?`;

  // Jedes Muster muss den ganzen Text erklären (^…$): „14-tägig oder 2x pro Woche“ oder „nicht 2x täglich“ hält an.
  haltBeiMehrmalsTaeglich(text);
  if (new RegExp(`^${einmal}t[äa]gl(?:ich|\\.)?$`, 'i').test(text)) return '7';

  // Abstand zwischen den Behandlungen, keine Anzahl je Woche. „Flex (1–8 Wochen)“ ist auch ein Abstand (Entscheidung
  // E13, wie module/frequenz-pruefung.js). Unter 7 Tagen wären es mehrere Behandlungen je Woche: nicht raten.
  const abstand = text.match(new RegExp(`^${einmal}(?:alle|in)\\s*(\\d+)(?:${bis}(\\d+))?\\s*(Wochen?|Tagen?)$`, 'i'))
    || text.match(new RegExp(`^Flex\\s*\\(\\s*(\\d+)${bis}(\\d+)\\s*(Wochen)\\s*\\)$`, 'i'))
    || text.match(new RegExp(`^${einmal}(\\d+)()\\s*-?\\s*(t[äa]g(?:ig|\\.))$`, 'i'));
  if (abstand) {
    const [, von, nach, einheit] = abstand;
    const tage = Number(von) * (/^Woche/i.test(einheit) ? 7 : 1);
    if (tage >= 7 && Number(nach || von) >= Number(von)) return '1';
  }
  if (new RegExp(`^${einmal}(?:pro Monat|im Monat|monatlich)$`, 'i').test(text)) return '1';
  if (/^(?:einmal\s+)?(?:w[öo]chentlich|pro Woche)$/i.test(text)) return '1';

  // „3x“, „1-3“, „1-3x pro Woche“, „2x/Wo.“. Ohne „x“ nur allein oder mit „pro“ bzw. „/“: „2-wöchentlich“ heisst alle zwei Wochen.
  const jeWoche = '(?:Woche|Wo\\.?|w[öo]chentlich|wtl\\.?)';
  const anzahl = text.match(new RegExp(`^(?:([1-9])\\s*${mal}?${bis})?([1-9])\\s*(?:${mal}\\s*(?:(?:pro|je|in der|die|/)?\\s*${jeWoche})?|(?:(?:pro|je|/)\\s*${jeWoche})?)$`, 'i'));
  if (anzahl && Number(anzahl[1] || 0) <= Number(anzahl[2])) return anzahl[2];
  throw Object.assign(
    new Error(`Die Therapiefrequenz „${text}“ ist für die Abrechnung nicht lesbar. Bitte in der Verordnung als Anzahl je Woche eintragen, zum Beispiel „1-3x pro Woche“.`),
    { status: 422, code: 'THERAPIEFREQUENZ_UNLESBAR' },
  );
}

/**
 * Nur fuer Tests und Aufrufer, die den Klartext anzeigen wollen.
 * @param {string} schluessel
 * @returns {string | null}
 */
export function verordnungsartText(schluessel) {
  return /** @type {Record<string, string>} */ (VERORDNUNGSART_HEILMITTEL)[schluessel] || null;
}
