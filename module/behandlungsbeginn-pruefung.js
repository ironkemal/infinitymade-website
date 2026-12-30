/**
 * behandlungsbeginn-pruefung.js — erster Behandlungstag für die PRÜFUNG einer Ergo-, Logo- oder Physio-Verordnung.
 *
 * Nicht verwechseln mit behandlungsbeginn.js: jene Datei liest `podologie_behandlungen` und SPEICHERT den
 * Beginn an der Podologie-Verordnung. Diese hier rechnet nur und schreibt nichts.
 *
 * `sitzung_abschliessen` setzt `behandlungsbeginn` nur bei Physio. Eine begonnene Ergo- oder
 * Logo-Verordnung galt deshalb ab Tag 29 als „nicht mehr gültig“. Der Tag wird hier beim Lesen
 * abgeleitet und nie gespeichert: das Zurücknehmen einer Sitzung räumt das Feld nur bei Physio auf.
 * Physio: Der gespeicherte Tag bleibt Sache der Datenbank. Die Maske schickt das Feld leer, deshalb wird auch hier
 * nur für die Prüfung abgeleitet (Scheibe P1).
 * Zählt: Status `done` mit `done_at`, Kalendertag Berlin. Regel: `ersterBehandlungstagDerVerordnung`.
 * Spiegel: api-backend/lib/behandlungsbeginn.js (Parität in behandlungsbeginn-pruefung.test.js).
 */
import { ersterBehandlungstagDerVerordnung, kalendertag } from './zuzahlung-rechnen.js?v=20261230of3';
import { bereichSchluessel } from './verordnung-regeln.js?v=20261230of3';

/** Bereiche, in denen die Datenbank keinen Beginn speichert. @param {unknown} bereich */
export function istErgoOderLogo(bereich) {
  return ['ergotherapie', 'logopaedie'].includes(bereichSchluessel(bereich));
}

/** Podologie hat eine eigene Behandlungstabelle und leitet nicht ab. @param {unknown} bereich */
export function leitetBeginnAb(bereich) {
  return istErgoOderLogo(bereich) || bereichSchluessel(bereich) === 'physiotherapy';
}

/**
 * @param {any} rx  mit `therapie_bereich`, `ausstellungsdatum`, `behandlungsbeginn`
 * @param {any[] | null | undefined} sitzungen  Zeilen mit `status`, `done_at`
 * @param {string} [heute]  JJJJ-MM-TT
 * @returns {string}  '' = nicht begonnen
 */
export function behandlungsbeginnFuerPruefung(rx, sitzungen, heute) {
  const gespeichert = rx?.behandlungsbeginn || rx?.behandlungsstart || '';
  if (!leitetBeginnAb(rx?.therapie_bereich)) return gespeichert;
  const beginn = kalendertag(gespeichert);
  const ausstellung = kalendertag(rx.ausstellungsdatum);
  // Ein gespeicherter Tag vor der Ausstellung ist ein Fehler, den die Prüfung weiter melden soll.
  if (beginn && ausstellung && beginn < ausstellung) return gespeichert;
  const tage = (sitzungen || []).filter(s => s?.status === 'done' && s.done_at).map(s => s.done_at);
  return ersterBehandlungstagDerVerordnung(rx, tage, heute) || gespeichert;
}

/**
 * Beginn für die Prüfung in der Eingabemaske. Neue Verordnungen haben keinen, Podologie
 * bleibt leer. Nur für die Prüfung, nie für die Nutzlast.
 * @param {{ therapieBereich?: string, sitzungen?: any[], altsystemBeginn?: string } | null | undefined} bearbeitung
 * @param {string} ausstellungsdatum  Feldwert der Maske, JJJJ-MM-TT
 * @param {string} [heute]
 */
export function beginnFuerMaske(bearbeitung, ausstellungsdatum, heute) {
  if (!bearbeitung || !leitetBeginnAb(bearbeitung.therapieBereich)) return '';
  return behandlungsbeginnFuerPruefung(
    { therapie_bereich: bearbeitung.therapieBereich, ausstellungsdatum, behandlungsbeginn: bearbeitung.altsystemBeginn || '' },
    bearbeitung.sitzungen, heute);
}
