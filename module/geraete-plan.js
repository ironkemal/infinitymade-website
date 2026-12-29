// @ts-check
/**
 * geraete-plan.js — Geräteplan auf Basis der vorhandenen Raumausstattung (Phase 3c), ohne DOM und ohne Datenbank.
 *
 * Ein Gerät ist ein Ausstattungspunkt eines Raums (`rooms.ausstattung`), keine eigene Tabelle. Frei ist ein Gerät
 * deshalb genau dann, wenn sein Raum frei ist; die Belegungsregel kommt unverändert aus raum-plan.js.
 * Groß-/Kleinschreibung zählt nur beim Zusammenfassen und Filtern nicht. Die Pflichtausstattung einer Leistung
 * vergleicht weiter exakt (raum-auswahl.js und die Datenbank).
 */
import { belegungen, raeumeDesStandorts } from './raum-plan.js?v=20261120raum1';

/**
 * @typedef {{ id: string, name: string, business_id?: string | null, aktiv?: boolean, ausstattung?: string[] | null }} Raum
 * @typedef {{ start: number, ende: number }} Fenster
 * @typedef {{ raum: Raum, belegt: Fenster[], frei: Fenster[] }} RaumFenster
 */

/** Ein-Klick-Vorschläge in der Raumverwaltung. */
export const GERAETE_VORSCHLAEGE = Object.freeze([
  'Ultraschall', 'Schlingentisch', 'Elektrotherapie', 'Fango / Wärme', 'Kältetherapie', 'Behandlungsstuhl',
]);

/** Kürzere Lücken sind keine buchbare Zeit. */
const MIN_FENSTER_MINUTEN = 10;

/** Vergleichsform eines Gerätenamens. @param {unknown} text */
export function geraetSchluessel(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('de');
}

/** Alle Geräte der Räume, jedes einmal, alphabetisch. @param {Raum[] | null | undefined} raeume @returns {string[]} */
export function geraeteListe(raeume) {
  /** @type {Map<string, string>} */
  const gefunden = new Map();
  for (const raum of raeume || []) {
    for (const text of raum.ausstattung || []) {
      const schluessel = geraetSchluessel(text);
      if (schluessel && !gefunden.has(schluessel)) gefunden.set(schluessel, String(text).trim().replace(/\s+/g, ' '));
    }
  }
  return [...gefunden.values()].sort((a, b) => a.localeCompare(b, 'de'));
}

/** Geräte der aktiven Räume eines Standorts. @param {Raum[]} raeume @param {string | null} [businessId] */
export function geraeteDesStandorts(raeume, businessId = null) {
  return geraeteListe(raeumeDesStandorts(raeume, businessId));
}

/** @param {Raum} raum @param {string} geraet */
export function hatGeraet(raum, geraet) {
  const gesucht = geraetSchluessel(geraet);
  return (raum.ausstattung || []).some(text => geraetSchluessel(text) === gesucht);
}

/** Ohne Gerät alle Räume. @param {Raum[]} raeume @param {string | null} [geraet] @returns {Raum[]} */
export function raeumeMitGeraet(raeume, geraet) {
  return geraet ? (raeume || []).filter(raum => hatGeraet(raum, geraet)) : [...(raeume || [])];
}

/** Kurzform für Auswahllisten: „Fango, Ultraschall +2“. @param {Raum} raum */
export function geraeteKurz(raum, hoechstens = 2) {
  const alle = geraeteListe([raum]);
  const rest = alle.length - hoechstens;
  return alle.slice(0, hoechstens).join(', ') + (rest > 0 ? ` +${rest}` : '');
}

/**
 * Belegte und freie Zeitfenster eines Raums in [von, bis). Überlappende Termine verschmelzen.
 * @param {Raum} raum
 * @param {any[]} termine
 * @param {number} von  Millisekunden
 * @param {number} bis  Millisekunden
 * @returns {RaumFenster}
 */
export function raumFenster(raum, termine, von, bis, { minMinuten = MIN_FENSTER_MINUTEN } = {}) {
  /** @type {Fenster[]} */ const belegt = [];
  /** @type {Fenster[]} */ const frei = [];
  if (!(bis > von)) return { raum, belegt, frei };
  const zeiten = belegungen(raum.id, termine, von, bis)
    .map((/** @type {any} */ t) => ({ start: Math.max(von, new Date(t.start_time).getTime()), ende: Math.min(bis, new Date(t.end_time).getTime()) }))
    .sort((/** @type {Fenster} */ a, /** @type {Fenster} */ b) => a.start - b.start);
  for (const zeit of zeiten) {
    const letzte = belegt.at(-1);
    if (letzte && zeit.start <= letzte.ende) letzte.ende = Math.max(letzte.ende, zeit.ende);
    else belegt.push({ ...zeit });
  }
  let ab = von;
  for (const { start, ende } of [...belegt, { start: bis, ende: bis }]) {
    if (start - ab >= minMinuten * 60000) frei.push({ start: ab, ende: start });
    ab = ende;
  }
  return { raum, belegt, frei };
}

/**
 * Belegung aller Räume mit diesem Gerät.
 * @param {Raum[]} raeume @param {string} geraet @param {any[]} termine @param {number} von @param {number} bis
 */
export function geraetBelegung(raeume, geraet, termine, von, bis) {
  return raeumeMitGeraet(raeume, geraet).map(raum => raumFenster(raum, termine, von, bis));
}

/** @param {number} zeit */
const uhrzeit = zeit => {
  const d = new Date(zeit);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/** Satz unter den Gerätechips der Raum-Tagesansicht. @param {string} geraet @param {RaumFenster[]} belegung */
export function geraetHinweis(geraet, belegung) {
  if (!belegung.length) return `Kein Raum mit „${geraet}“ vorhanden.`;
  if (belegung.every(b => !b.frei.length)) return `Kein Raum mit „${geraet}“ ist im angezeigten Zeitraum frei.`;
  return `Frei laut Kalender: ${belegung.map(b => `${b.raum.name} ${b.frei.length
    ? b.frei.map(f => `${uhrzeit(f.start)}–${uhrzeit(f.ende)}`).join(', ') : 'belegt'}`).join(' · ')}`;
}
