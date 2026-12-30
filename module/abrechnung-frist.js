// Zahlungsfrist einer §302-Datei. Eine Rechnung für Liste (abrechnung-verlauf.js) und Datei (abrechnung-detail.js).
//
// Verträge nach § 125 Abs. 1 SGB V, § 18 (Podologie Abs. 14, Physio Abs. 12, Ergo Abs. 12, Logo Abs. 13):
// 21 Kalendertage ab Eingang der vollständigen Unterlagen; fällt das Ende auf Samstag, Sonntag oder einen
// gesetzlichen Feiertag, gilt der nächste Arbeitstag. Der Eingangstag zählt nicht mit (§ 187 Abs. 1 BGB).
// Welches Bundesland für Feiertage zählt, sagen die Verträge nicht: gerechnet wird mit den bundesweiten.
import { alsBerlinDatum } from './berlin-datum.js';
import { BUNDESLAENDER, feiertage } from './feiertage.js';
import { addiereTageIso, tageDifferenzIso } from './ueberblick-listen.js?v=20261230of5';

export const ZAHLUNGSFRIST_TAGE = 21;

/** Gesetzlicher Feiertag in allen 16 Ländern. @param {string} iso */
const istBundesweiterFeiertag = (iso) => Object.keys(BUNDESLAENDER)
  .every((land) => feiertage(Number(iso.slice(0, 4)), land).some((f) => f.datum === iso && !f.optional));

/** @param {string} iso */
const istArbeitstag = (iso) => ![0, 6].includes(new Date(`${iso}T00:00:00Z`).getUTCDay()) && !istBundesweiterFeiertag(iso);

/**
 * Letzter Tag, an dem die Zahlung noch pünktlich ist.
 * @param {string | Date | null | undefined} eingang  Zeitstempel oder `YYYY-MM-DD`
 * @returns {string | null} `YYYY-MM-DD`
 */
export function zahlungFaelligAm(eingang) {
  const tag = alsBerlinDatum(eingang);
  let am = tag ? addiereTageIso(tag, ZAHLUNGSFRIST_TAGE) : null;
  while (am && !istArbeitstag(am)) am = addiereTageIso(am, 1);
  return am;
}

/**
 * @param {string | Date | null | undefined} eingang
 * @param {Date} [heute]
 * @returns {{ am: string, tageRest: number, ueberfaellig: boolean } | null}  überfällig erst am Tag NACH `am`
 */
export function zahlungsfrist(eingang, heute = new Date()) {
  const am = zahlungFaelligAm(eingang);
  const tageRest = am ? tageDifferenzIso(alsBerlinDatum(heute), am) : null;
  return am && tageRest !== null ? { am, tageRest, ueberfaellig: tageRest < 0 } : null;
}

/**
 * Prüft das eingetragene Eingangsdatum. Leerer Text = in Ordnung.
 * @param {string} tag  `YYYY-MM-DD` aus dem Datumsfeld
 * @param {string | null | undefined} erstelltAm
 * @param {Date} [heute]
 */
export function eingangFehler(tag, erstelltAm, heute = new Date()) {
  if (!alsBerlinDatum(tag)) return 'Bitte das Eingangsdatum eintragen.';
  if (tag > alsBerlinDatum(heute)) return 'Das Eingangsdatum liegt in der Zukunft.';
  if (erstelltAm && tag < alsBerlinDatum(erstelltAm)) return 'Das Eingangsdatum liegt vor dem Tag, an dem die Datei erstellt wurde.';
  return '';
}
