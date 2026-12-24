// Fachbereich: EINE Zuordnung für alle Schreibweisen, dazu Abrechnungscode, erste Ziffer der
// Positionsnummer und Positionsliste je Bereich.
//
// Warum es diese Datei gibt: Derselbe Fachbereich heisst an drei Stellen der Datenbank anders.
//   profiles.sector                physiotherapy | ergotherapie | logopaedie | podologie
//                                  (dazu 'praxis' und Altwerte aus der Zeit vor den Heilmittelpraxen)
//   prescriptions.therapie_bereich physio | ergo | stimme | podo
//   anamnese.fachbereich           physio | ergo | logo | podo
// Jeder Aufrufer verglich selbst und behandelte alles, was nicht Podologie war, als Physio. Ergo-
// und Logo-Leistungen wurden dadurch in der Physio-Liste gesucht und nie gefunden.
//
// Regeln: Der Bereich der Verordnung geht vor, fehlt er, gilt der Sektor der Praxis. Leer oder
// Alt-Sektor bedeutet Physio. Ein unbekannter, nicht leerer Wert ist ein Fehler, nie still Physio.
//
// Erste Ziffer der Positionsnummer: Anlage 2 der §125-Verträge.
//   Physio  21 → 1, 22 → 2, 27 → 6, 28 → 8  (physio_positions.js, unverändert)
//   Ergo    26 → 5, 27 → 6, 28 → 8          (Abschnitt A, Seite 2)
//   SSSST   23/24/25 → 3, 27 → 6, 28 → 8    (Abschnitte 4 und 5)

import { PHYSIO_PREISFENSTER, findPosition, resolvePositionsnummer } from './physio_positions.js';
import { ERGO_PREISFENSTER } from './ergo_positions.js';
import { ERGO_125A_PREISFENSTER } from './ergo-125a.js';
import { LOGO_PREISFENSTER } from './logo_positions.js';
import { legsFuer, abrechnungscodeAusLegs } from './legs.js';
import { berlinHeute } from '../../lib/berlin-tag.js';

/** @typedef {'physio' | 'ergo' | 'logo' | 'podo'} Fachbereich */

/** `sektor` ist zugleich der Wert in `heilmittel_katalog.bereich` und der Schlüssel in legs.js. */
export const FACHBEREICHE = Object.freeze({
  physio: Object.freeze({ sektor: 'physiotherapy', therapieBereich: 'physio', anamnese: 'physio' }),
  ergo:   Object.freeze({ sektor: 'ergotherapie',  therapieBereich: 'ergo',   anamnese: 'ergo' }),
  logo:   Object.freeze({ sektor: 'logopaedie',    therapieBereich: 'stimme', anamnese: 'logo' }),
  podo:   Object.freeze({ sektor: 'podologie',     therapieBereich: 'podo',   anamnese: 'podo' }),
});

/** Werte, die `profiles_sector_check` ausser den vier Fachbereichen noch erlaubt. */
const ALT_SEKTOREN = new Set(['praxis', 'other', 'massage', 'spa', 'gym', 'beauty', 'barber', 'nails', 'tattoo']);

/** @type {Record<'ergo' | 'logo', Record<string, string>>} */
const ERSTE_ZIFFER = {
  ergo: { 26: '5', 27: '6', 28: '8' },
  logo: { 23: '3', 24: '3', 25: '3', 27: '6', 28: '8' },
};

/**
 * @param {string} meldung
 * @param {string} code
 */
function fehler422(meldung, code) {
  return Object.assign(new Error(meldung), { status: 422, code });
}

/**
 * Schreibweise vereinheitlichen. Unbekanntes kommt klein geschrieben zurück.
 * @param {unknown} bereich
 * @returns {string}
 */
export function normalizeBereich(bereich) {
  const b = String(bereich || '').trim().toLowerCase();
  if (['physio', 'physiotherapie', 'physiotherapy'].includes(b)) return 'physio';
  if (['ergo', 'ergotherapie', 'ergotherapy'].includes(b)) return 'ergo';
  if (['podo', 'podologie', 'podiatry'].includes(b)) return 'podo';
  if (['stimme', 'logo', 'logopaedie', 'logopädie', 'logotherapy', 'speech therapy', 'speech-therapy', 'speech'].includes(b)) return 'logo';
  if (['ernaehrung', 'ernährung', 'ernaehrungstherapie', 'ernährungstherapie'].includes(b)) return 'ernaehrung';
  return b;
}

/**
 * Fachbereich zu einer beliebigen Schreibweise, sonst null (leer, Alt-Sektor, unbekannt).
 * @param {unknown} wert
 * @returns {Fachbereich | null}
 */
export function fachbereichKanon(wert) {
  const b = normalizeBereich(wert);
  return Object.hasOwn(FACHBEREICHE, b) ? /** @type {Fachbereich} */ (b) : null;
}

/**
 * Fachbereich der Praxis. Leer und Alt-Sektoren sind Physio, Unbekanntes wirft 422.
 * @param {unknown} sector  `profiles.sector`
 * @returns {Fachbereich}
 */
export function fachbereichAusSektor(sector) {
  const kanon = fachbereichKanon(sector);
  if (kanon) return kanon;
  const roh = normalizeBereich(sector);
  if (!roh || ALT_SEKTOREN.has(roh)) return 'physio';
  throw fehler422(`Fachbereich „${roh}“ ist nicht bekannt. Die Verordnung kann so nicht berechnet werden.`, 'FACHBEREICH_UNBEKANNT');
}

/**
 * Fachbereich einer Verordnung: ihr eigener Bereich, sonst der Sektor der Praxis.
 * @param {{ therapie_bereich?: unknown } | null | undefined} rx
 * @param {unknown} [sector]
 * @returns {Fachbereich}
 */
export function fachbereichDerVerordnung(rx, sector) {
  const eigener = String(rx?.therapie_bereich ?? '').trim();
  return fachbereichAusSektor(eigener || sector);
}

/**
 * Sektor, mit dem eine Verordnung abgerechnet wird. Passt der Sektor der Praxis schon, kommt er
 * unverändert zurück ('praxis' bleibt 'praxis'), sonst der Sektor zum Bereich der Verordnung.
 * @template T
 * @param {{ therapie_bereich?: unknown } | null | undefined} rx
 * @param {T} sector
 * @returns {T | string}
 */
export function sektorDerVerordnung(rx, sector) {
  const kanon = fachbereichDerVerordnung(rx, sector);
  // Die Verordnung sagt es selbst: ein unbekannter Praxis-Sektor stört dann nicht.
  if (kanon === fachbereichKanon(sector)) return sector;
  const roh = normalizeBereich(sector);
  if (kanon === 'physio' && (!roh || ALT_SEKTOREN.has(roh))) return sector;
  return FACHBEREICHE[kanon].sektor;
}

/**
 * Wert für `prescriptions.therapie_bereich`.
 * @param {unknown} sector
 */
export function therapieBereichFuer(sector) {
  return FACHBEREICHE[fachbereichAusSektor(sector)].therapieBereich;
}

/**
 * Abrechnungscode (Stelle 1–2 des LEGS). Ohne Angabe der Regelfall: 22 / 26 / 23 / 71.
 * @param {Fachbereich} bereich
 * @param {{ status?: string, qualifikation?: string }} [opts]
 */
export function abrechnungscodeFuerBereich(bereich, opts = {}) {
  return abrechnungscodeAusLegs(legsFuer(FACHBEREICHE[bereich].sektor, opts));
}

/**
 * Fachbereich zu einem Abrechnungscode aus einer Datei. 27/28 (Krankenhaus, Kur) sagen nichts über
 * den Fachbereich → null. '41' und '31' standen bis 23.12.2026 fälschlich für Ergo und Logo in
 * api/zuzahlungsforderung.routes.js; gespeicherte Werte bleiben so lesbar.
 * @param {unknown} code
 * @returns {Fachbereich | null}
 */
export function fachbereichAusAbrechnungscode(code) {
  /** @type {Record<string, Fachbereich>} */
  const bereiche = { 22: 'physio', 23: 'logo', 24: 'logo', 25: 'logo', 26: 'ergo', 71: 'podo', 72: 'podo', 31: 'logo', 41: 'ergo' };
  return bereiche[String(code ?? '').trim()] || null;
}

/**
 * Ein Sektor für alle Verordnungen einer Abrechnung. Verschiedene Fachbereiche haben verschiedene
 * Abrechnungscodes und Annahmestellen, sie gehören nicht in eine Datei → 400.
 * @template T
 * @param {Array<{ therapie_bereich?: unknown }>} verordnungen
 * @param {T} sector  Sektor der Praxis
 * @returns {T | string}
 */
export function gemeinsamerSektor(verordnungen, sector) {
  const sektoren = new Set(verordnungen.map((rx) => sektorDerVerordnung(rx, sector)));
  if (sektoren.size > 1) {
    throw Object.assign(new Error('Eine Abrechnung kann nur Verordnungen eines Fachbereichs enthalten. Bitte getrennt abrechnen.'),
      { status: 400, code: 'FACHBEREICH_GEMISCHT' });
  }
  return sektoren.size ? [...sektoren][0] : sector;
}

/**
 * Positionsnummer für die Abrechnung ('X4102' + '26' → '54102'). Podologie rechnet über podo_positionsnummer.js.
 * @param {'physio' | 'ergo' | 'logo'} bereich
 * @param {string} code
 * @param {string | null} [abrechnungscode]
 * @returns {string}
 */
export function positionsnummerFuer(bereich, code, abrechnungscode) {
  if (bereich === 'physio') return resolvePositionsnummer(code, abrechnungscode ?? undefined);
  const ac = String(abrechnungscode ?? abrechnungscodeFuerBereich(bereich));
  const ziffer = ERSTE_ZIFFER[bereich][ac];
  if (!ziffer) throw fehler422(`Abrechnungscode ${ac} gehört nicht zum Fachbereich der Verordnung.`, 'ABRECHNUNGSCODE_FALSCHER_BEREICH');
  if (/^\d{5}$/.test(code)) return code;
  if (/^X\d{4}$/.test(code)) return ziffer + code.slice(1);
  throw fehler422(`Positionsnummer „${code}“ hat kein gültiges Format.`, 'POSITIONSNUMMER_UNGUELTIG');
}

/**
 * Text ohne vorangestellten Platzhalter, wenn der Bereich nicht bekannt ist (Rechnungszeile). X3… und X4… gibt es nur
 * in der Logopädie und der Ergotherapie; gleiche Regel wie heilmittelText() in module/ergo-logo-gkv-katalog.js.
 * @param {unknown} text
 */
export const heilmittelText = (text) => String(text ?? '').replace(/\bX[34]\d{3}\s*[–—-]\s*/g, '');

/**
 * Für Menschen: die echte Nummer statt der Vorlage („X4102“ → „54102“) und der Text ohne vorangestellten Code
 * („X4102 – Motorisch-…“ → „Motorisch-…“). Nur Ergo und Logo, alles andere kommt unverändert zurück.
 * Reine Anzeige: gespeicherte Werte bleiben, wie sie sind.
 * @param {unknown} bereich  jede Schreibweise
 * @param {{ position?: unknown, text?: unknown }} werte
 * @returns {{ position: string, text: string }}
 */
export function leistungFuerMenschen(bereich, { position, text }) {
  const kanon = fachbereichKanon(bereich);
  const nummer = String(position ?? '');
  const roh = String(text ?? '');
  if (kanon !== 'ergo' && kanon !== 'logo') return { position: nummer, text: roh };
  return {
    position: /^X\d{4}$/.test(nummer) ? positionsnummerFuer(kanon, nummer) : nummer,
    text: roh.replace(/^\s*X\d{4}\s*[–—-]\s*/, ''),
  };
}

/**
 * Preisfenster eines Bereichs (Podologie hat eine eigene Datei mit eigener Suche).
 * @param {'physio' | 'ergo' | 'logo'} bereich
 */
export function preisfensterFuer(bereich) {
  return { physio: PHYSIO_PREISFENSTER, ergo: ERGO_PREISFENSTER, logo: LOGO_PREISFENSTER }[bereich];
}

/**
 * Position aus der Liste des eigenen Bereichs, als X-Code oder als Nummer. Eine Nummer mit fremder
 * erster Ziffer ('24102' in der Ergotherapie) wird nicht umgedeutet, sondern nicht gefunden.
 * Ohne Datum gilt das heute (Europe/Berlin) gültige Preisfenster.
 *
 * @param {'physio' | 'ergo' | 'logo'} bereich
 * @param {string} code
 * @param {string | null} [abrechnungscode]
 * @param {string | null} [datum]
 */
export function findeBereichPosition(bereich, code, abrechnungscode, datum = null) {
  if (bereich === 'physio') return findPosition(code, abrechnungscode ?? undefined, datum);
  const roh = String(code ?? '');
  const eigeneNummer = /^\d{5}$/.test(roh) && Object.values(ERSTE_ZIFFER[bereich]).includes(roh[0]);
  const vorlage = eigeneNummer ? 'X' + roh.slice(1) : roh;

  const tag = String(datum || berlinHeute()).slice(0, 10);
  // Der Ergo-Vertrag nach § 125a gilt nur für Leistungserbringer nach § 124 Abs. 1 (erste Ziffer 5).
  // Ob seine Positionen auf die Verordnung passen, entscheidet ergoSperre().
  const mit125a = bereich === 'ergo' && ['', '26'].includes(String(abrechnungscode ?? '')) && !(eigeneNummer && roh[0] !== '5');
  let position, treffer, fenster;
  for (const liste of [preisfensterFuer(bereich), ...(mit125a ? [ERGO_125A_PREISFENSTER] : [])]) {
    treffer = liste.find((f) => f.gueltig_ab <= tag && f.gueltig_bis >= tag);
    fenster = treffer || (tag < liste[0].gueltig_ab ? liste[0] : liste[liste.length - 1]);
    position = fenster.positionen.find((/** @type {{ x: string }} */ p) => p.x === vorlage);
    if (position) break;
  }
  if (!position || !fenster) return null;
  return {
    ...position,
    positionsnummer: positionsnummerFuer(bereich, position.x, abrechnungscode),
    gueltig_ab: fenster.gueltig_ab,
    gueltig_bis: fenster.gueltig_bis,
    ausserhalb_preisfenster: !treffer,
  };
}
