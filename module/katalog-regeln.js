// Reine Regeln ohne Importe: Katalog-Nachschlag, LHB/BVB und Prüfungen je Diagnosegruppe.
//
// module/katalog-regeln.js ist eine erzeugte, bytegleiche Kopie — Backend-Image und
// Browser haben keinen gemeinsamen Pfad. Nur api-backend/ai/validators/katalogRules.js
// ändern, danach `node tools/ergo-regeln-erzeugen.mjs`.

export const BLANKO_LOGO_MELDUNG = 'Für Logopädie gibt es keinen Blankovertrag, bitte eine Verordnung mit Heilmittel und Menge anfordern.';
/** Zugelassene Diagnosegruppen für Ergo-Blankoverordnung (§ 125a Anlage 1, Abschnitt B). */
export const ERGO_BLANKO_DGS = Object.freeze(['SB1', 'PS3', 'PS4']);

/**
 * @typedef {object} Bereichsregeln
 * @property {boolean} mengendeckel      höchstens die zulässige Menge planen und abrechnen
 * @property {boolean} mengeBestaetigen  Klärung zur Menge lässt sich mit „Höchstens X abrechnen“ schließen
 * @property {boolean} pauseNurWarnung   Pause über 14 Tage ohne Kürzel hält die Abrechnung nicht an
 * @property {boolean} gueltigkeitAbAusstellung  7 oder 9 Monate ab Ausstellung statt der 90-Tage-Warnung
 * @property {boolean} vertragsHinweise  Hinweise auf „Kostenerstattung“ und eine zweite Verordnung derselben Gruppe
 */
/** @type {Readonly<Bereichsregeln>} */
const STANDARDREGELN = Object.freeze({ mengendeckel: false, mengeBestaetigen: false, pauseNurWarnung: false, gueltigkeitAbAusstellung: false, vertragsHinweise: false });
/** @type {Readonly<Record<string, Readonly<Bereichsregeln>>>} */
const ABWEICHENDE_REGELN = Object.freeze({
  // Vertrag nach § 125 SGB V Logopädie: § 7 (5), Anlage 3a f) und o).
  logopaedie: Object.freeze({ mengendeckel: true, mengeBestaetigen: true, pauseNurWarnung: true, gueltigkeitAbAusstellung: true, vertragsHinweise: true }),
  // Vertrag nach § 125 SGB V Ergotherapie, Anlage 3 f): Über der Höchstmenge ist nur die zulässige Zahl abrechenbar, die
  // Verordnung bleibt unverändert, die Arztpraxis wird informiert. Für die drei übrigen Schalter gibt es dort keinen Beleg.
  ergotherapie: Object.freeze({ mengendeckel: true, mengeBestaetigen: true, pauseNurWarnung: false, gueltigkeitAbAusstellung: false, vertragsHinweise: false }),
});

/**
 * Der EINE Schalter je Fachbereich. Wer hier nicht steht, verhält sich wie bisher.
 * @param {unknown} sektor  Sektorschlüssel: `FACHBEREICHE[…].sektor` (Server) oder `bereichSchluessel()` (Browser)
 * @returns {Readonly<Bereichsregeln>}
 */
export function bereichsRegeln(sektor) {
  const s = String(sektor ?? '');
  return Object.prototype.hasOwnProperty.call(ABWEICHENDE_REGELN, s) ? ABWEICHENDE_REGELN[s] : STANDARDREGELN;
}

/** Kreuz „LHB / BVB“ ohne Listeneintrag (gkv-302, 25.4). Steht in Prüfung, Speicherweg und Kassendatei. */
export const LHB_NICHT_AUF_LISTE = 'Diese Diagnose steht nicht auf der Liste für LHB/BVB. Bitte die Kennzeichnung entfernen. Mit einer Genehmigung der Krankenkasse '
  + 'bleibt die Verordnung vorerst Entwurf, weil sich die Genehmigung noch nicht erfassen lässt.';
/** Dasselbe für Logopädie: Dort bleibt das Kreuz stehen, bis es mit dem Vordruck verglichen ist. Server und Browser. */
export const LHB_NICHT_AUF_LISTE_LOGO = 'Langfristiger oder besonderer Bedarf ist angekreuzt, die Diagnose steht aber nicht auf der Diagnoseliste. '
  + 'Dafür braucht es eine Genehmigung der Krankenkasse. Bitte das Kreuz mit dem Vordruck vergleichen.';
/** Kreuz „LHB / BVB“ ohne lesbaren ICD-10-Code: Die Liste lässt sich nicht nachschlagen. Gleiche drei Stellen. */
export const LHB_ICD_FEHLT = 'Für LHB/BVB fehlt ein lesbarer ICD-10-Code. Bitte die Diagnose nachtragen oder die Kennzeichnung entfernen.';

/**
 * Die eine Stelle, an der eine gültige Genehmigung der Krankenkasse den Anspruch ohne Listeneintrag gibt.
 * Heute lässt sie sich nicht erfassen, deshalb immer nein.
 * @param {unknown} _verordnung
 * @returns {boolean}
 */
export function hatGueltigeLhbGenehmigung(_verordnung) {
  return false;
}

/**
 * Erster ICD-10-Code in der Schreibweise der Liste: „g350“, „G35.0 G“, „G35.0 – Titel“ -> „G35.0“. Ohne lesbaren Code `null`.
 * @param {unknown} icd
 * @returns {string | null}
 */
export function lhbIcd(icd) {
  const m = String(icd ?? '').trim().toUpperCase().match(/^([A-Z]\d{2})\.?(\d{0,2})(?!\d)(\*?)/);
  return m ? m[1] + (m[2] && `.${m[2]}`) + m[3] : null;
}

const LHB_WOCHEN = 12;

const text = (/** @type {unknown} */ v) => String(v ?? '').trim();

const BLANKO_TEXT_MUSTER = /\bBLANKO(?:[\s-]*(?:VO|VERORD(?:N(?:UNG)?)?))?\.?(?=$|[\s,;:/()\-])/i;

/**
 * Erkennt das Wort „BLANKOVERORDNUNG“ sowie verständliche Abkürzungen (z. B. „Blanko“, „Blanko-VO“,
 * „BlankoVO“, „Blankoverord.“) im Feld Heilmittel (§ 125a Anlage 3 Nr. 1 Abs. 1b, BFAK Nr. 2).
 * @param {...unknown} texte
 */
export function istBlankoText(...texte) {
  // Das volle Wort zählt in jeder Schreibweise („BLANKOVERORDNUNG+Wärme“): Daran hängen auch Geldsperren.
  return texte.some(t => /BLANKOVERORDNUNG/i.test(String(t || '')) || BLANKO_TEXT_MUSTER.test(String(t || '')));
}

/** Normalisiert eine Ergo-Diagnosegruppe (z. B. „SB 1-a“ → „SB1“, „ ps4 - b “ → „PS4“). @param {unknown} dg */
export function normErgoDg(dg) {
  return String(dg ?? '').trim().toUpperCase().replace(/\s+/g, '').replace(/-?[A-D]$/, '');
}

/** Ist die Diagnosegruppe für Ergo-Blankoverordnung (§ 125a) zugelassen (SB1, PS3, PS4)? @param {unknown} dg */
export function istErgoBlankoDg(dg) {
  return ERGO_BLANKO_DGS.includes(normErgoDg(dg));
}

/**
 * Prüft, ob bei einer Ergo-Blankoverordnung trotzdem Angaben zu Anzahl, Heilmittel, ergänzendem Heilmittel
 * oder Frequenz eingetragen sind (§ 125a Anlage 3 Nr. 1 Abs. 2, BFAK Nr. 3).
 * Die Angaben werden nicht gelöscht, sondern mit Hinweis ignoriert.
 * @param {{ heilmittel?: unknown, heilmittel_feld_text?: unknown, heilmittel_position?: unknown, heilmittel_items?: ReadonlyArray<any> | null, ergaenzendes_heilmittel?: unknown, ergaenzend_einheiten?: unknown, anzahl?: unknown, frequenz?: unknown }} p
 */
export function blankoZusatzangabenVorhanden({
  heilmittel, heilmittel_feld_text, heilmittel_position, heilmittel_items,
  ergaenzendes_heilmittel, ergaenzend_einheiten, anzahl, frequenz,
} = {}) {
  const hatAnzahl = anzahl !== null && anzahl !== undefined && String(anzahl).trim() !== '';
  const hatFreq = !!text(frequenz);
  const hatErg = !!text(ergaenzendes_heilmittel) || (ergaenzend_einheiten !== null && ergaenzend_einheiten !== undefined && String(ergaenzend_einheiten).trim() !== '');
  const hatPos = !!text(heilmittel_position);
  const hatItems = Array.isArray(heilmittel_items) && heilmittel_items.some(i => {
    const label = typeof i === 'string' ? i : (i?.bezeichnung || i?.code || '');
    return (text(label) && !istBlankoText(label)) || (i && typeof i === 'object' && i.einheiten != null && String(i.einheiten).trim() !== '');
  });
  const restText = (/** @type {unknown} */ s) => text(s).replace(BLANKO_TEXT_MUSTER, '').replace(/^[\s,;:/()\-–—.]+|[\s,;:/()\-–—.]+$/g, '');
  const hatAnderesHm = (!!text(heilmittel) && !istBlankoText(heilmittel))
    || (!!text(heilmittel) && istBlankoText(heilmittel) && !!restText(heilmittel))
    || (!!text(heilmittel_feld_text) && istBlankoText(heilmittel_feld_text) && !!restText(heilmittel_feld_text));
  return hatAnzahl || hatFreq || hatErg || hatPos || hatItems || hatAnderesHm;
}

/** Einheitliche Klartexte für Ergo-Blankoverordnung (Server und Browser, § 125a Anlage 3). */
export const ERGO_BLANKO_TEXTE = Object.freeze({
  dgNichtZugelassen: (/** @type {string} */ dg) =>
    `Blankoverordnung ist in der Ergotherapie nur für die Diagnosegruppen SB1, PS3 und PS4 zugelassen (hier: ${dg}). `
    + 'Diese Verordnung gilt als normale Verordnung nach § 125 SGB V: Die Arztpraxis muss die fehlenden Angaben (Heilmittel, Anzahl, Frequenz) ergänzen und „BLANKOVERORDNUNG“ streichen — oder eine neue Verordnung ausstellen. '
    + 'Die Diagnosegruppe darf nur die Arztpraxis mit erneuter Unterschrift und Datum vor der Abrechnung ändern.',
  dgFehlt: 'Diagnosegruppe fehlt. Eine Blankoverordnung in der Ergotherapie ist nur für SB1, PS3 und PS4 zulässig. '
    + 'Die Diagnosegruppe muss durch die Arztpraxis mit erneuter Unterschrift und Datum vor der Abrechnung ergänzt werden.',
  hakenOhneText: 'Häkchen „Blankoverordnung“ ist gesetzt, aber im Feld Heilmittel fehlt das Wort „BLANKOVERORDNUNG“. '
    + 'Steht das Wort (oder eine verständliche Abkürzung) auf der Verordnung? Bitte prüfen und im Feld Heilmittel eintragen oder das Häkchen entfernen.',
  textOhneHaken: 'Im Feld Heilmittel steht „BLANKOVERORDNUNG“, aber das Häkchen „Blankoverordnung“ ist nicht gesetzt. '
    + 'Ist es laut Verordnung eine Blankoverordnung? Bitte das Häkchen setzen oder den Text im Feld Heilmittel prüfen.',
  entlassVerboten: 'Blankoverordnung und Entlassmanagement dürfen nicht kombiniert werden (§ 125a SGB V, § 1 Abs. 5). '
    + 'Bitte Entlassmanagement prüfen oder eine reguläre Verordnung von der Arztpraxis anfordern.',
  zusatzIgnoriert: 'Bei einer Blankoverordnung sind Angaben zu Anzahl, Heilmittel, ergänzendem Heilmittel und Frequenz unverbindlich. '
    + 'Die eingetragenen Werte bleiben gespeichert, werden aber nicht berücksichtigt (§ 125a SGB V, Anlage 3 Nr. 1 Abs. 2).',
  wortUndAngabenFehlen: (/** @type {string} */ dg) =>
    `Bei Diagnosegruppe ${dg} fehlen das Wort „BLANKOVERORDNUNG“ und Pflichtangaben (Heilmittel oder Anzahl). `
    + 'Vor Behandlungsbeginn Rücksprache mit der Arztpraxis halten: Für eine Blankoverordnung ergänzt die Arztpraxis „BLANKOVERORDNUNG“ mit Unterschrift und Datum; für eine normale Verordnung (§ 125) ergänzt sie die fehlenden Angaben.',
  normaleVoStattBlanko: (/** @type {string} */ dg) =>
    `Diagnosegruppe ${dg} ohne das Wort „BLANKOVERORDNUNG“, aber mit vollständigen Angaben: Dies ist eine normale Verordnung nach § 125 SGB V und wird regulär behandelt.`,
  abrechnungSperre: 'Abrechnung folgt nach Freischaltung',
});

/**
 * Angekreuzte Leitsymptomatik auf eine Buchstabenliste bringen. Erlaubt sind
 * `['a','c']`, `{a:true,c:true}`, die Bitmaske `'1010'` und `'ac'`.
 * Spiegel von `api-backend/billing/dta/leitsymptomatik.js`.
 * @param {any} roh
 * @returns {string[]}
 */
export function leitsymptomatikListe(roh) {
  if (Array.isArray(roh)) return roh.map(x => String(x).toLowerCase()).filter(x => 'abcd'.includes(x));
  if (roh && typeof roh === 'object') return ['a', 'b', 'c', 'd'].filter(l => roh[l] === true);
  let s = String(roh || '').toLowerCase().trim();
  if (/^[01]{4}$/.test(s)) return ['a', 'b', 'c', 'd'].filter((_, i) => s[i] === '1');
  // „df-c" ist Diagnosegruppe + Buchstabe, keine Leitsymptomatik „d" und „c".
  // Ohne dieses Abschneiden meldete der Motor bei jeder DF-Verordnung eine
  // patientenindividuelle Leitsymptomatik, die niemand angekreuzt hatte —
  // und verlangte dann den Freitext dazu. In der Datenbank standen am
  // 06.09.2026 drei solche Zeilen.
  s = s.replace(/^[a-z]{2}\d?[\s\-–—:.]+/, '');
  return ['a', 'b', 'c', 'd'].filter(l => s.includes(l));
}

/**
 * ICD-10 in einer Katalog-Map nachschlagen: exakter Schlüssel, Stern-Partner
 * (`G73.6` <-> `G73.6*`), `XXX.Y-`, `XXX.-` und der Bereich `C00-C97`.
 * @param {Record<string, any> | null | undefined} entries
 * @param {unknown} icd
 * @returns {any}
 */
export function lookupCatalogEntry(entries, icd) {
  if (!entries || typeof icd !== 'string') return null;
  const raw = icd.trim().toUpperCase().replace(/\s+-$/, '-');
  if (!raw) return null;
  const hat = (/** @type {string} */ key) => Object.prototype.hasOwnProperty.call(entries, key);

  if (hat(raw)) return entries[raw];

  const base = raw.endsWith('*') ? raw.slice(0, -1) : raw;
  if (raw.endsWith('*') && hat(base)) return entries[base];
  if (!raw.endsWith('*') && hat(`${base}*`)) return entries[`${base}*`];

  if (/^[A-Z]\d{2}\.\d/.test(base)) {
    const subKey = `${base.slice(0, 5)}-`;
    if (hat(subKey)) return entries[subKey];
  }

  if (/^[A-Z]\d{2}(?:\.|$)/.test(base)) {
    const catKey = `${base.slice(0, 3)}.-`;
    if (hat(catKey)) return entries[catKey];
  }

  const cRangeMatch = base.match(/^C(\d{2})(?:\.|$)/);
  if (cRangeMatch && hat('C00-C97') && Number(cRangeMatch[1]) <= 97) return entries['C00-C97'];

  return null;
}

/**
 * LHB/BVB-Eintrag zum ICD. Diagnosen aus `lhb_bvb_kuenftig` zählen erst ab dessen
 * Stichtag und gehen dann der bisherigen Liste vor; ohne Ausstellungsdatum gilt nur diese.
 * @param {{ lhb_bvb: Record<string, any>, lhb_bvb_kuenftig?: { gueltig_ab: string, eintraege: Record<string, any> } }} katalog
 * @param {unknown} icd
 * @param {unknown} ausstellungsdatum
 * @returns {any}
 */
export function lhbEintrag(katalog, icd, ausstellungsdatum) {
  const neu = katalog.lhb_bvb_kuenftig;
  const tag = typeof ausstellungsdatum === 'string' ? ausstellungsdatum.slice(0, 10) : '';
  if (neu && /^\d{4}-\d{2}-\d{2}$/.test(tag) && tag >= neu.gueltig_ab) {
    const treffer = lookupCatalogEntry(neu.eintraege, icd);
    if (treffer) return treffer;
  }
  return lookupCatalogEntry(katalog.lhb_bvb, icd);
}

/**
 * @param {string[]} gruppen
 * @param {string} dg
 * @returns {boolean}
 */
export function lhbDgPasst(gruppen, dg) {
  return gruppen.some(g => dg.startsWith(g) || g.startsWith(dg));
}

/** @type {Record<string, number>} */
const ZAHLWORT = { zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, acht: 8, zweite: 2, dritte: 3, vierte: 4 };
const wochen = (/** @type {string} */ w) => ZAHLWORT[w] ?? Number(w);

const MAL = '(\\d+)\\s*(?:(?:-|bis)\\s*(\\d+)\\s*)?(?:x|mal)';
const VORN = '(?:^|[,;(/]\\s*)';
/** Ein Wort wie „täglich“ mit der Anzahl davor oder dahinter, nur am Anfang eines Satzteils. */
const wortMitAnzahl = (/** @type {string} */ wort) => new RegExp(`${VORN}(?:${MAL}\\s*)?${wort}(?![a-zäöü])(?:\\s*${MAL})?`, 'g');
/** „W“, „Wo.“, „Wö“, „Woche“ als ganzes Wort. */
const WOCHE = 'w(?:[oö](?:che)?)?(?![a-zäöü])';
const WOCHEN = 'w(?:[oö](?:chen)?)?(?![a-zäöü])';
// Eine Abkürzung ohne „x“ oder „/“ zählt nicht: „für 12 W“ nennt eine Dauer.
const JE_WOCHE = new RegExp(`(\\d+)\\s*(?:(?:-|bis)\\s*(\\d+))?\\s*(?:(?:x|mal)?\\s*(?:(?:pro|je|in der)\\s+woche|w[oö]chentl|w[oö]ch\\.|wtl|\\/\\s*${WOCHE})|(?:x|mal)\\s*${WOCHE})`, 'g');
const JE_TAGE = new RegExp(`(alle\\s+|jeden\\s+)?(\\d+)\\s*(?:(?:-|bis)\\s*(\\d+))?\\s*tagen?\\s*(?:(?:pro|je|in der)\\s+|\\/\\s*)${WOCHE}`, 'g');
const JE_MONAT = /(\d+)\s*(?:(?:-|bis)\s*(\d+))?\s*(?:x|mal)?\s*(?:pro monat|im monat|monatl(?:ich)?)/g;
const ALLE_WOCHEN = new RegExp(`(?:${MAL}\\s*)?(?:alle\\s+(\\d+|zwei|drei|vier|fünf|sechs|acht)\\s*(?:(?:-|bis)\\s*(\\d+|drei|vier|fünf|sechs|acht)\\s*)?${WOCHEN}|jede\\s+(\\d+(?=\\.)|zweite|dritte|vierte)\\.?\\s*woche(?!n))`, 'g');
const IN_WOCHEN = new RegExp(`${MAL}\\s*in\\s+(\\d+)\\s*(?:(?:-|bis)\\s*\\d+\\s*)?${WOCHEN}`, 'g');
const VIERZEHN_TAGE = new RegExp(`(?:${MAL}\\s*)?(?:14\\s*-?\\s*t[äa]g(?:ig|l(?:ich)?)|alle\\s+14\\s+tage)(?![a-zäöü])`, 'g');
const TAEGLICH = wortMitAnzahl('(?:werk|arbeits)?(?:t[äa]gl(?:iche?)?|tgl)\\.?');
const WOECHENTLICH = wortMitAnzahl('w[oö]chentlich');
const MONATLICH = wortMitAnzahl('monatlich');

/** Länger ist keine Frequenzangabe. Die Grenze hält auch die Laufzeit der Muster klein. */
const MAX_ZEICHEN = 200;
/**
 * Eine ganze Zahl oder Spanne am Anfang oder nach einem Wort. Bleibt danach eine Ziffer übrig, gehörte sie zu
 * einer anderen Schreibweise („1,5x“, „1/2x“, „1.-3x“): Dann gilt nicht der Rest, sondern der Text ist nicht lesbar.
 */
const GANZE_ZAHL = /(?:^|[\p{L})](?:[,.:;/]| ?- ?| ?\/ ?)?) ?\(? ?\d+(?: ?- ?\d+)?/gu;

/**
 * Liest einen Freitext, nur ganze Zahlen. Nennt er mehrere Zeiträume mit verschiedenem Ergebnis („täglich 2x pro Woche“)
 * oder bleibt eine Anzahl ohne Zeitraum übrig, ist er widersprüchlich: `null`.
 * @param {unknown} roh
 * @returns {{ wert: number, taeglich: boolean } | null}  `taeglich`: die Zahl folgt nur aus „täglich“
 */
function leseFrequenz(roh) {
  let t = String(roh || '').normalize('NFC').toLowerCase().replace(/[‐-―−]/g, '-').replace(/×/g, 'x').replace(/\s+/g, ' ').trim();
  if (t.length > MAX_ZEICHEN) return null;
  const flex = /^flex\s*\((\d+)\s*(?:-|bis)\s*\d+\s*wochen\)$/.exec(t);
  if (flex) return Number(flex[1]) > 0 ? { wert: 1 / Number(flex[1]), taeglich: false } : null;

  if (/\d/.test(t.replace(GANZE_ZAHL, ''))) return null;

  /** @type {Record<string, number>} höchster Wert je Zeitraum */
  const werte = {};
  const hoch = (/** @type {(string | undefined)[]} */ ...n) => Math.max(...n.map(x => Number(x) || 0));
  /** @type {(art: string, muster: RegExp, rechne: (m: string[]) => number) => void} */
  const nimm = (art, muster, rechne) => {
    t = t.replace(muster, (...m) => {
      werte[art] = Math.max(werte[art] ?? 0, rechne(m));
      return ' ';
    });
  };
  const anzahl = (/** @type {string[]} */ m) => m[1] && m[3] ? NaN : hoch(m[1], m[2], m[3], m[4]) || (m[1] || m[3] ? NaN : 1);

  nimm('intervall', ALLE_WOCHEN, m => (m[1] ? hoch(m[1], m[2]) : 1) / Math.min(wochen(m[3] ?? m[5]), m[4] ? wochen(m[4]) : Infinity));
  nimm('intervall', VIERZEHN_TAGE, m => (m[1] ? hoch(m[1], m[2]) : 1) / 2);
  nimm('intervall', IN_WOCHEN, m => hoch(m[1], m[2]) / Number(m[3]));
  nimm('tage', JE_TAGE, m => (m[1] || hoch(m[2], m[3]) > 7 ? NaN : hoch(m[2], m[3])));
  nimm('woche', JE_WOCHE, m => hoch(m[1], m[2]));
  nimm('monat', JE_MONAT, m => hoch(m[1], m[2]) / 4);
  const nurWoche = Object.keys(werte).join() === 'woche';
  nimm('tag', TAEGLICH, m => 5 * anzahl(m));
  nimm('woche', WOECHENTLICH, anzahl);
  nimm('monat', MONATLICH, m => anzahl(m) / 4);

  const alle = Object.values(werte);
  const wert = alle[0];
  if (!alle.length || !Number.isFinite(wert) || wert <= 0 || alle.some(w => w !== wert)) return null;
  if (/t[äa]gl|tgl/.test(t) || (!nurWoche && new RegExp(MAL).test(t))) return null;
  return { wert, taeglich: Object.keys(werte).join() === 'tag' };
}

/**
 * Warum das Kreuz „LHB / BVB“ bei Physio und Ergo keinen Anspruch gibt (gkv-302, 25.4), `null` = kein Hindernis.
 * Prüfung (Server und Browser) und Kassendatei fragen hier: Was die Datei anhält, darf die Prüfung nicht bestätigen.
 * Auch ein fehlendes Geburtsdatum oder ein fehlender zweiter ICD-10-Code hält an: Die Liste verlangt beides als Beleg (E6e).
 * @param {Parameters<typeof lhbEintrag>[0]} katalog
 * @param {{ icd10?: unknown, icd10_2?: unknown, diagnosegruppe?: string | null, ausstellungsdatum?: string | null, geburtsdatum?: string | null }} rx
 * @returns {{ code: string, msg: string, field: string, allowed?: string[], alter_erfuellt?: boolean | null, beleg_fehlt?: true } | null}
 */
export function lhbKreuzHindernis(katalog, { icd10, icd10_2, diagnosegruppe, ausstellungsdatum, geburtsdatum }) {
  const icd = lhbIcd(icd10);
  if (!icd) return { code: 'LHB_ICD_FEHLT', msg: LHB_ICD_FEHLT, field: 'icd10' };
  const eintrag = lhbEintrag(katalog, icd, ausstellungsdatum);
  if (!eintrag) return { code: 'NOT_ON_LHB_BVB_LIST', msg: LHB_NICHT_AUF_LISTE, field: 'icd10' };
  const gruppen = eintrag.diagnosegruppen;
  if (diagnosegruppe && !lhbDgPasst(gruppen, diagnosegruppe)) {
    return { code: 'DG_MISMATCH_LHB', field: 'diagnosegruppe', allowed: gruppen,
      msg: `Die Diagnosegruppe ${diagnosegruppe} passt nicht zum Eintrag der Diagnose auf der Liste für LHB/BVB (dort: ${gruppen.join(', ')}). `
        + 'Bitte mit der Verordnung vergleichen. Stimmt sie, bitte die Kennzeichnung entfernen.' };
  }
  const alter = altersgrenze(eintrag.hinweis) ? altersKriteriumErfuellt(eintrag.hinweis, geburtsdatum, ausstellungsdatum) : true;
  if (alter === false) {
    return { code: 'LHB_BVB_HINWEIS', field: 'icd10', alter_erfuellt: false,
      msg: 'Die Altersbedingung der Liste für LHB/BVB war am Ausstellungstag nicht erfüllt. Bitte das Geburtsdatum prüfen. Stimmt es, bitte die Kennzeichnung entfernen.' };
  }
  if (alter === null) {
    return { code: 'LHB_BVB_HINWEIS', field: 'icd10', alter_erfuellt: null, beleg_fehlt: true,
      msg: 'Die Diagnose zählt nur unter einer Altersbedingung als LHB/BVB. Dafür fehlt das Geburtsdatum oder das Ausstellungsdatum. Bitte nachtragen.' };
  }
  if (zweiterIcdFehlt(eintrag, { icd10, icd10_2 })) {
    return { code: 'LHB_BVB_HINWEIS', field: 'icd10', alter_erfuellt: alter, beleg_fehlt: true,
      msg: 'Die Liste für LHB/BVB verlangt bei dieser Diagnose einen zweiten ICD-10-Code. Der zweite ICD-10-Code fehlt oder passt nicht. '
        + 'Bitte mit der Verordnung vergleichen und nachtragen. Steht dort keiner, bitte die Kennzeichnung entfernen.' };
  }
  return null;
}

/**
 * Altersgrenze aus dem Hinweistext der Diagnoseliste gegen den Ausstellungstag.
 * @param {string|null|undefined} hinweis
 * @param {string|null|undefined} geburt  JJJJ-MM-TT
 * @param {string|null|undefined} ausgestellt  JJJJ-MM-TT
 * @returns {boolean|null} `null`: keine Altersgrenze im Text oder Datum fehlt
 */
export function altersKriteriumErfuellt(hinweis, geburt, ausgestellt) {
  const m = altersgrenze(hinweis);
  const g = String(geburt || '').slice(0, 10), a = String(ausgestellt || '').slice(0, 10);
  if (!m || !/^\d{4}-\d\d-\d\d$/.test(g) || !/^\d{4}-\d\d-\d\d$/.test(a)) return null;
  const alter = Number(a.slice(0, 4)) - Number(g.slice(0, 4)) - (a.slice(5) < g.slice(5) ? 1 : 0);
  return m.ab ? alter >= m.jahre : alter < m.jahre;
}

/**
 * @param {string|null|undefined} hinweis
 * @returns {{ ab: boolean, jahre: number } | null}
 */
export function altersgrenze(hinweis) {
  const m = String(hinweis || '').match(/(bis zum|ab) vollendete[nm] (\d+)\. Lebensjahr/i);
  if (m) return { ab: m[1].toLowerCase() === 'ab', jahre: Number(m[2]) };
  return /bei Erwachsenen/.test(String(hinweis || '')) ? { ab: true, jahre: 18 } : null;
}

/**
 * Verlangt die Liste einen zweiten ICD-Code, muss einer davon auf der Verordnung stehen.
 * Verglichen wird der ganze Code ohne Punkt, Leerzeichen, Zusätze und Sicherheitskennzeichen;
 * Freitext wie „ohne G99.2“ zählt nicht.
 * @param {Record<string, any>} entry
 * @param {{ icd10?: unknown, icd10_2?: unknown }} rezept
 * @returns {boolean}
 */
export function zweiterIcdFehlt(entry, rezept) {
  const verlangt = [entry.second_icd, ...(entry.second_icds || [])].filter(c => c);
  if (!verlangt.length) return false;
  const vorhanden = [rezept.icd10, rezept.icd10_2].join(',').toUpperCase().split(/[,;|]/)
    .filter(teil => /^\s*(?:[A-Z]\s?\d{2}\s*\.?\s*\d{0,2}[*†+!\-]*(?:\s*[GVAZ](?![A-Z0-9]))?[*†+!\-]*\s*)+$/.test(teil))
    .join(' ').replace(/([A-Z])\s(?=\d)/g, '$1').replace(/[.*†+!\-]/g, '').replace(/\s+(?=[GVAZ]\b)/g, '')
    .split(/\s+/).map(c => c.replace(/(\d)[GVAZ]$/, '$1'));
  return !verlangt.some(soll => {
    const code = soll.replace(/[.*†+!\-]/g, '');
    return vorhanden.some(ist => soll.includes('-') ? ist.startsWith(code) : ist === code);
  });
}

/**
 * Höchste Frequenz eines Freitextes in Einheiten je Woche („1-3x wöchentlich" → 3,
 * „1x, ggf. 2x wtl." → 2, „alle 2 Wochen" → 0,5, „1x monatlich" → 0,25, „Flex (1–8 Wochen)" → 1).
 * Bei einer Spanne zählt der höchste Wert (HeilM-RL § 7 Abs. 6 S. 4). „Täglich" heißt hier
 * 5 Behandlungstage je Woche, „2x täglich" also 10. `null` heißt nicht lesbar oder widersprüchlich —
 * dann wird nicht geraten.
 * Wochenangaben liest `sitzungenProWoche` in module/frequenz-pruefung.js gleich (ein Test hält beide zusammen).
 * @param {string|null|undefined} text
 * @returns {number|null}
 */
export function hoechsteFrequenzProWoche(text) {
  return leseFrequenz(text)?.wert ?? null;
}

/** Diagnosegruppen der Logopädie, auch der zahnärztlichen Verordnung. */
const LOGO_DG = /^(?:ST\d|SP\d|SPZ|RE\d|SF|SC|SCZ|OFZ)/i;

/** Einheiten in 12 Wochen, aufgerundet; `toFixed` fängt Rundungsreste wie 12 × 5/3 ab. */
const inZwoelfWochen = (/** @type {number} */ jeWoche) => Math.ceil(Number((LHB_WOCHEN * jeWoche).toFixed(6)));

/**
 * Menge je Verordnung bei LHB/BVB: 12 Wochen × höchste VERORDNETE Frequenz (HeilM-RL § 7 Abs. 6 S. 3–4).
 * Ohne Angabe ist die Empfehlung des Katalogs verbindlich (Physio Anl. 3a i, Ergo Anl. 3 i, Logopädie Anl. 3a i).
 * Bei Physio und Ergo gilt mindestens die Regelhöchstmenge („oder“ in beiden Verträgen). Bei Logopädie nicht:
 * Was rechnerisch nicht in 12 Wochen passt, „darf nicht abgegeben werden“ (Anl. 3a f).
 * Nachgefragt statt gerechnet wird über der Regelhöchstmenge, wenn die Angabe nicht lesbar ist, und bei
 * „täglich“ über dem gerechneten Wert, weil offen ist, wie viele Tage je Woche gemeint sind.
 * @param {string | null | undefined} dg
 * @param {Record<string, any> | null | undefined} meta  Katalogeintrag der Diagnosegruppe
 * @param {string | null | undefined} frequenz  der Verordnung
 * @param {number} anzahl  verordnete Einheiten
 * @returns {{ max: number | null, grenze: number | null, ueber: boolean, text: string, feld: 'anzahl_einheiten' | 'frequenz' }}
 *   `max` ist null, wenn nachgefragt wird; `grenze` ist die Zahl, bis zu der ohne Nachfrage abgerechnet werden darf
 */
export function lhbGrenze(dg, meta, frequenz, anzahl) {
  const leer = !text(frequenz);
  const lesung = leseFrequenz(leer ? meta?.frequency_hint : frequenz);
  const regelmenge = meta?.hoechstmenge ?? null;
  const untergrenze = LOGO_DG.test(text(dg)) ? 0 : regelmenge ?? 0;
  const gerechnet = lesung && Math.max(inZwoelfWochen(lesung.wert), untergrenze);
  const grenze = gerechnet ?? regelmenge;
  const ueber = grenze !== null && anzahl > grenze;
  return {
    max: ueber && lesung?.taeglich ? null : gerechnet,
    grenze,
    ueber,
    text: zwoelfWochenText({ anzahl, leer, lesung, gerechnet }),
    feld: lesung && !leer && !lesung.taeglich ? 'anzahl_einheiten' : 'frequenz',
  };
}

/**
 * @param {{ anzahl: number, leer: boolean, lesung: { wert: number, taeglich: boolean } | null, gerechnet: number | null }} p
 * @returns {string}
 */
function zwoelfWochenText({ anzahl, leer, lesung, gerechnet }) {
  const GUELTIG = 'Die Verordnung bleibt gültig.';
  const KATALOG = 'Es ist keine Frequenz angegeben. Dann gilt die Empfehlung des Heilmittelkatalogs.';
  if (!lesung) {
    return `${leer ? 'Es ist keine Frequenz angegeben.' : 'Die angegebene Frequenz ist als Zahl je Woche nicht lesbar.'} Ob alle ${anzahl} verordneten Einheiten in 12 Wochen passen, lässt sich so nicht bestimmen. Bitte Frequenz nachtragen. ${GUELTIG}`;
  }
  if (lesung.taeglich) {
    return `${leer ? `${KATALOG} ` : ''}„Täglich“ legt nicht fest, an wie vielen Tagen je Woche behandelt wird. Sicher zulässig sind ${gerechnet} Einheiten, verordnet sind ${anzahl}. Bitte bei der Arztpraxis nachfragen. ${GUELTIG}`;
  }
  if (leer) return `${KATALOG} Von ${anzahl} verordneten Einheiten sind danach höchstens ${gerechnet} abrechenbar. ${GUELTIG}`;
  const { wert } = lesung;
  const passen = inZwoelfWochen(wert);
  const jeWoche = wert === 1 ? 'einer Behandlung pro Woche' : Number.isInteger(wert) ? `bis zu ${wert} Behandlungen pro Woche` : 'dieser Frequenz';
  return `Von ${anzahl} verordneten Einheiten sind höchstens ${gerechnet} abrechenbar, bei ${jeWoche} passen ${passen} in 12 Wochen.${passen === gerechnet ? '' : ` ${gerechnet} ist die Höchstmenge der Diagnosegruppe.`} ${GUELTIG}`;
}

/**
 * Greift die LHB/BVB-Ausnahme für diese Verordnung? Diagnosegruppe und Alter müssen passen; fehlt ein Beleg
 * (Geburtsdatum, zweiter ICD-10-Code), greift sie über der Regel-Höchstmenge nicht.
 * @param {Record<string, any>} eintrag  der Diagnoseliste
 * @param {{ diagnosegruppe?: string | null, icd10?: unknown, icd10_2?: unknown, patient_geburtsdatum?: string | null, ausstellungsdatum?: string | null }} rezept
 * @param {number | null | undefined} hoechstmenge
 * @param {number} anzahl
 */
export function lhbAnspruch(eintrag, rezept, hoechstmenge, anzahl) {
  const dg = rezept.diagnosegruppe;
  // Untergruppen wie „DF-a“ zählen zur Gruppe der Liste.
  const dgPasst = !dg || eintrag.diagnosegruppen.includes(dg) || lhbDgPasst(eintrag.diagnosegruppen, dg);
  const alterErfuellt = altersgrenze(eintrag.hinweis)
    ? altersKriteriumErfuellt(eintrag.hinweis, rezept.patient_geburtsdatum, rezept.ausstellungsdatum) : true;
  const zweitFehlt = zweiterIcdFehlt(eintrag, rezept);
  const ueberRegelmenge = hoechstmenge != null && anzahl > hoechstmenge;
  const besteht = dgPasst && alterErfuellt !== false && !(ueberRegelmenge && (alterErfuellt === null || zweitFehlt));
  return { dgPasst, alterErfuellt, zweitFehlt, ueberRegelmenge, besteht };
}

/**
 * Verordnete Einheiten je Zeile; ohne Zeilen mit Einheiten die Gesamtzahl.
 * @param {{ anzahl_einheiten?: unknown, heilmittel_items?: any }} rezept
 * @returns {number[]}
 */
export function verordneteZeilen(rezept) {
  const items = Array.isArray(rezept.heilmittel_items) ? rezept.heilmittel_items : [];
  return items.some(it => it?.einheiten != null)
    ? items.map(it => Number(it?.einheiten) || 0)
    : [Number(rezept.anzahl_einheiten) || 0];
}

/** Schienen und Bedarfsanalyse der Ergotherapie, erkannt an der Positionsnummer (Endungen wie in ART_ENDUNGEN). */
const OHNE_HOECHSTMENGE = /^(?:54|X4|64|84)(?:405|406|002)$/;

/**
 * Zählt diese Zeile zur Höchstmenge? Warum: Sonst nähme eine Bedarfsanalyse einer Behandlung den Platz weg.
 * Zuerst benutzt: `zulaessigeMenge` und lib/mengendeckel.js.
 * @param {any} zeile  aus `heilmittel_items`
 * @returns {boolean}
 */
export function zaehltZurHoechstmenge(zeile) {
  return !OHNE_HOECHSTMENGE.test(text(zeile?.code ?? zeile?.position).toUpperCase());
}

/**
 * Verordnete Einheiten, die zur Höchstmenge zählen. Prüfung (Server und Browser) vergleicht damit statt mit der Gesamtzahl.
 * @param {unknown} anzahl  Gesamtzahl der Verordnung
 * @param {unknown} items  `heilmittel_items`
 * @returns {number}
 */
export function mengeFuerHoechstmenge(anzahl, items) {
  const ohne = (Array.isArray(items) ? items : []).filter(it => !zaehltZurHoechstmenge(it)).reduce((a, it) => a + (Number(it?.einheiten) || 0), 0);
  const n = Number(anzahl) || 0;
  return n > ohne ? n - ohne : n;
}

/**
 * Welche Grenze gilt für so viele Einheiten? Einzige Stelle, an der sich entscheidet, ob die Höchstmenge der
 * Diagnosegruppe oder die Menge für 12 Wochen zählt. Das Kreuz allein gibt keinen Anspruch (gkv-302, 25.4). Zuerst benutzt: `zulaessigeMenge` und billing/codes/ergo-hoechstmenge.js.
 * @param {{ diagnosegruppe?: string | null, icd10?: unknown, icd10_2?: unknown, frequenz?: string | null, patient_geburtsdatum?: string | null, ausstellungsdatum?: string | null }} rezept
 * @param {Record<string, any> | null | undefined} gruppe  Katalogeintrag
 * @param {Record<string, any> | null | undefined} eintrag  der Diagnoseliste
 * @param {number} anzahl
 * @returns {{ lhb: boolean, grenze: number | null, max: number | null }}  `max` ist null, wenn nachgefragt wird (siehe `lhbGrenze`)
 */
export function mengenGrenze(rezept, gruppe, eintrag, anzahl) {
  const lhb = !!gruppe && (hatGueltigeLhbGenehmigung(rezept) || (!!eintrag && lhbAnspruch(eintrag, rezept, gruppe.hoechstmenge, anzahl).besteht));
  if (lhb) {
    const { grenze, max } = lhbGrenze(rezept.diagnosegruppe, gruppe, rezept.frequenz, anzahl);
    return { lhb, grenze, max };
  }
  const regelmenge = gruppe?.hoechstmenge ?? null;
  return { lhb, grenze: regelmenge, max: regelmenge };
}

/**
 * Zulässige Menge einer Verordnung: so viele Einheiten dürfen erbracht und abgerechnet werden (Anlage 3a f).
 * EINE Regel für Planung, Serie, Abschluss, Zuzahlung und Kassendatei. Die Verordnung selbst bleibt, wie sie ist.
 * Bei langfristigem oder besonderem Bedarf gilt `lhbGrenze`, sonst die Höchstmenge der Diagnosegruppe.
 * @param {{ diagnosegruppe?: string | null, icd10?: unknown, icd10_2?: unknown, frequenz?: string | null, anzahl_einheiten?: unknown, heilmittel_items?: any, patient_geburtsdatum?: string | null, ausstellungsdatum?: string | null }} rezept
 * @param {Record<string, any> | null | undefined} gruppe  Katalogeintrag; unbekannt heißt: kein geratener Deckel
 * @param {Record<string, any> | null | undefined} eintrag  der Diagnoseliste
 * @returns {{ verordnet: number, zulaessig: number, grenze: number | null, ueber: boolean, lhb: boolean, zeilen: number[] }}
 */
export function zulaessigeMenge(rezept, gruppe, eintrag) {
  const jeZeile = verordneteZeilen(rezept);
  const verordnet = jeZeile.reduce((a, b) => a + b, 0);
  // Was nicht zur Höchstmenge zählt, bleibt je Zeile wie verordnet; verteilt wird nur der Rest.
  const zaehlt = jeZeile.map((_, i) => jeZeile.length < 2 || zaehltZurHoechstmenge(rezept.heilmittel_items[i]));
  const menge = jeZeile.reduce((a, n, i) => a + (zaehlt[i] ? n : 0), 0);
  const { lhb, grenze } = mengenGrenze(rezept, gruppe, eintrag, menge);
  const max = grenze === null ? menge : Math.min(menge, grenze);
  const verteilt = verteileMenge(jeZeile.map((n, i) => (zaehlt[i] ? n : 0)), max);
  return { verordnet, zulaessig: max + verordnet - menge, grenze, ueber: menge > max, lhb, zeilen: jeZeile.map((n, i) => (zaehlt[i] ? verteilt[i] : n)) };
}

/**
 * Meldung über der Höchstmenge, wenn der Deckel gilt (`bereichsRegeln().mengendeckel`). Server und Browser.
 * @param {string} dg @param {number} max @param {number} anzahl
 * @param {string} [grund] warum die LHB/BVB-Ausnahme nicht greift
 */
export function ueberHoechstmengeText(dg, max, anzahl, grund = '') {
  return `Von ${anzahl} verordneten Einheiten sind höchstens ${max} abrechenbar. ${max} ist die Höchstmenge der Diagnosegruppe ${dg}. `
    + `${grund ? `${grund} ` : ''}Die Verordnung bleibt gültig und muss nicht geändert werden. Bitte die Arztpraxis über die Überschreitung informieren.`;
}

/**
 * Menge auf mehrere Zeilen verteilen: Verhältnis der verordneten Mengen abrunden, Rest nach größtem
 * Nachkommaanteil, bei Gleichstand die erste Zeile (plan-gkv302.md 22.2). Für Logopädie nicht belegt, Auslegung
 * nach dem Vorbild von Physio und Ergo.
 * @param {number[]} jeZeile @param {number} max
 * @returns {number[]}
 */
export function verteileMenge(jeZeile, max) {
  const summe = jeZeile.reduce((a, b) => a + b, 0);
  if (summe <= max) return [...jeZeile];
  // Ganzzahlig gerechnet: 6 × 10 / 14 hat den Rest 60 mod 14, ohne Rundungsfehler.
  const ab = jeZeile.map(n => Math.floor((n * max) / summe));
  let rest = max - ab.reduce((a, b) => a + b, 0);
  const reihenfolge = jeZeile.map((n, i) => ({ i, bruch: (n * max) % summe })).sort((a, b) => b.bruch - a.bruch || a.i - b.i);
  for (const { i } of reihenfolge) if (rest > 0) { ab[i]++; rest--; }
  return ab;
}

/**
 * Darf die Praxis so aufteilen? Je Zeile nur ab- oder aufgerundet, Summe genau die zulässige Menge.
 * @param {number[]} jeZeile @param {number} max @param {unknown} wunsch
 * @returns {wunsch is number[]}
 */
export function aufteilungErlaubt(jeZeile, max, wunsch) {
  const summe = jeZeile.reduce((a, b) => a + b, 0);
  if (!Array.isArray(wunsch) || wunsch.length !== jeZeile.length || !wunsch.every(Number.isInteger)) return false;
  const ziel = Math.min(summe, max);
  return wunsch.reduce((a, b) => a + b, 0) === ziel
    && wunsch.every((w, i) => w >= Math.floor((jeZeile[i] * ziel) / summe) && w <= Math.ceil((jeZeile[i] * ziel) / summe));
}

/**
 * Gilt eine gewählte oder gespeicherte Aufteilung für diese Heilmittelzeilen? Was nicht zur Höchstmenge zählt (Bedarfsanalyse,
 * Schiene), behält seine Menge und bleibt beim Anteil außen vor. Warum: Mitgerechnet passten 5 + 5 + 3 Schienen nie zu 10 + 10 + 3
 * und die Planung blieb gesperrt (E6e Korrektur 3). Zuerst benutzt: `wunschGilt` (lib/mengendeckel.js) und `mengeVeraltet` im Browser.
 * @param {any} items  `heilmittel_items` @param {number[]} jeZeile  verordnete Einheiten je Zeile
 * @param {number} max  zulässig über alle Zeilen @param {unknown} wunsch
 * @returns {wunsch is number[]}
 */
export function aufteilungGilt(items, jeZeile, max, wunsch) {
  if (jeZeile.length < 2) return aufteilungErlaubt(jeZeile, max, wunsch);
  if (!Array.isArray(wunsch) || wunsch.length !== jeZeile.length) return false;
  const zaehlt = jeZeile.map((_, i) => zaehltZurHoechstmenge(items[i]));
  const fest = jeZeile.reduce((a, n, i) => a + (zaehlt[i] ? 0 : n), 0);
  return jeZeile.every((n, i) => zaehlt[i] || wunsch[i] === n)
    && aufteilungErlaubt(jeZeile.filter((_, i) => zaehlt[i]), max - fest, wunsch.filter((_, i) => zaehlt[i]));
}

/**
 * Letzter Tag, an dem Leistungen auf diese Verordnung erbracht werden dürfen: 7 Monate ab Ausstellung bis zu zehn
 * verordneten Einheiten, darüber und bei langfristigem oder besonderem Bedarf 9 Monate (Vertrag § 7 (5)).
 * Nur wo `bereichsRegeln().gueltigkeitAbAusstellung` gilt. Im Entlassmanagement gelten eigene Fristen: null.
 * @param {{ ausstellungsdatum?: string | null, anzahl_einheiten?: unknown, heilmittel_items?: any, entlassmanagement?: boolean | null, is_lhb_bvb?: boolean | null }} rezept
 * @param {boolean} [lhb]  Ergebnis von `zulaessigeMenge().lhb`
 * @returns {string | null} JJJJ-MM-TT
 */
export function letzterGueltigerTag(rezept, lhb = false) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(rezept.ausstellungsdatum));
  if (!m || rezept.entlassmanagement === true) return null;
  const summe = verordneteZeilen(rezept).reduce((a, b) => a + b, 0);
  const monate = lhb || rezept.is_lhb_bvb || summe > 10 ? 9 : 7;
  const [jahr, monat, tag] = [Number(m[1]), Number(m[2]) - 1 + monate, Number(m[3])];
  // Gibt es den Tag im Zielmonat nicht, endet die Frist am Monatsletzten (§ 188 Abs. 3 BGB).
  const letzter = new Date(Date.UTC(jahr, monat + 1, 0)).getUTCDate();
  return new Date(Date.UTC(jahr, monat, Math.min(tag, letzter))).toISOString().slice(0, 10);
}

/** @type {Record<string, string>} */
const ART_NAME = {
  MFB: 'Motorisch-funktionelle Behandlung',
  SPB: 'Sensomotorisch-perzeptive Behandlung',
  HLT: 'Hirnleistungstraining',
  PFB: 'Psychisch-funktionelle Behandlung',
  THERMO: 'Thermische Anwendung',
};

// Positionsnummern Ergotherapie: 54xxx bzw. X4xxx, Kinderheim 64xxx, Kurzbehandlung 84xxx.
const ERGO_POSITION = /^(?:54|X4|64|84)(\d{3})$/;

/** @type {Record<string, string[]>} */
const ART_ENDUNGEN = {
  MFB: ['102', '122', '107', '127', '205', '225', '209', '229'],
  SPB: ['103', '123', '108', '128', '206', '226', '210', '230'],
  HLT: ['104', '124', '112', '132', '207', '227', '211', '231'],
  PFB: ['105', '125', '109', '129', '208', '228', '212', '232'],
  THERMO: ['301'],
  SCHIENE: ['405', '406'],
  ANALYSE: ['002'],
};

/** Behandlungen, die es nur bei der Blankoverordnung gibt (§ 125a), jeweils auch telemedizinisch, dazu Thermische Anwendung und Schienen. */
const BLANKO_ENDUNGEN = ['142', '162', '144', '164', '145', '165', '147', '167', '149', '169', '152', '172', '245', '265', '247', '267',
  '248', '268', '249', '269', '251', '271', '252', '272', '341', '445', '446'];

/**
 * @param {unknown} code
 * @param {unknown} bezeichnung
 * @returns {string | null}  Art der Positionsnummer
 */
function positionsEndung(code, bezeichnung) {
  const ausCode = ERGO_POSITION.exec(text(code).toUpperCase());
  if (ausCode) return ausCode[1];
  const ausText = ERGO_POSITION.exec(text(bezeichnung).split(/[\s–—-]/)[0].toUpperCase());
  return ausText ? ausText[1] : null;
}

/**
 * Gespeicherte Nummer, die es in der Ergotherapie nicht gibt (z. B. 24102 oder 21302 aus einer alten Erfassung).
 * @param {unknown} code
 * @param {boolean} [blanko]  Blankoverordnung: Dort gelten die Nummern nach § 125a
 * @returns {string | null}  die Nummer oder null
 */
function fremdePosition(code, blanko = false) {
  const c = text(code).toUpperCase();
  if (!/^(?:\d{5}|X\d{4})$/.test(c)) return null;
  const endung = ERGO_POSITION.exec(c)?.[1];
  if (blanko && endung && BLANKO_ENDUNGEN.includes(endung)) return null;
  return endung && Object.values(ART_ENDUNGEN).some(liste => liste.includes(endung)) ? null : c;
}

/**
 * Heilmittelzeilen einer Verordnung: mehrere Zeilen aus `heilmittelItems`, sonst die eine Angabe.
 * @param {{ heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any }} angaben
 * @returns {{ position: unknown, name: unknown }[]}
 */
function heilmittelZeilen(angaben) {
  const items = Array.isArray(angaben.heilmittelItems) ? angaben.heilmittelItems.filter(Boolean) : [];
  return items.length > 1
    ? items.map(it => ({ position: it.code, name: it.bezeichnung }))
    : [{ position: angaben.heilmittelPosition || items[0]?.code, name: angaben.heilmittel || items[0]?.bezeichnung }];
}

/**
 * Positionsnummern, die es in der Ergotherapie nicht gibt. Das ist kein Kassenrecht: Es gilt für jede
 * Verordnungsart und auch ohne Diagnosegruppe (die Maske blendet sie bei Privat, Selbstzahler und BG aus).
 * Nur für Ergotherapie-Verordnungen aufrufen.
 * @param {{ heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any }} angaben
 * @param {boolean} [blanko]
 * @returns {{code:string, msg:string, field:string}[]}
 */
export function pruefeErgoPositionen(angaben, blanko = false) {
  return heilmittelZeilen(angaben).map(z => fremdePosition(z.position, blanko)).filter(fremd => fremd !== null).map(fremd => ({
    code: 'HM_POSITION_UNGUELTIG',
    msg: `Position ${fremd} gibt es in der Ergotherapie nicht. Heilmittel bitte neu wählen, sonst lässt sich die Verordnung nicht abrechnen.`,
    field: 'heilmittel',
  }));
}

/**
 * Art eines Ergotherapie-Heilmittels aus Positionsnummer oder Text.
 * @param {unknown} code
 * @param {unknown} bezeichnung
 * @returns {string | null}  MFB, SPB, HLT, PFB, THERMO, SCHIENE, ANALYSE oder null (nicht erkannt)
 */
export function heilmittelArt(code, bezeichnung) {
  const endung = positionsEndung(code, bezeichnung);
  const ausCode = endung && Object.keys(ART_ENDUNGEN).find(art => ART_ENDUNGEN[art].includes(endung));
  if (ausCode) return ausCode;
  const t = text(bezeichnung).toLowerCase();
  if (/therm|wärme|kälte/.test(t)) return 'THERMO';
  if (/psychisch.?funktionell|\bpfb\b/.test(t)) return 'PFB';
  if (/sensomotorisch|perzeptiv|\bspb\b/.test(t)) return 'SPB';
  if (/motorisch.?funktionell|\bmfb\b/.test(t)) return 'MFB';
  if (/hirnleistung|neuropsycholog|\bhlt\b/.test(t)) return 'HLT';
  if (/schiene/.test(t)) return 'SCHIENE';
  if (/analyse/.test(t)) return 'ANALYSE';
  return null;
}

/**
 * @param {unknown} geburtsdatum
 * @param {unknown} stichtag
 * @returns {number | null}
 */
function alterAm(geburtsdatum, stichtag) {
  const g = /^(\d{4})-(\d{2}-\d{2})/.exec(text(geburtsdatum));
  const s = /^(\d{4})-(\d{2}-\d{2})/.exec(text(stichtag));
  if (!g || !s) return null;
  return Number(s[1]) - Number(g[1]) - (s[2] < g[2] ? 1 : 0);
}

/**
 * Prüft eine Verordnung gegen den Katalogeintrag ihrer Diagnosegruppe.
 * `leitsymptomatik === undefined` heißt „nicht erhoben“ — dann keine Aussage dazu.
 *
 * @param {string} dg
 * @param {Record<string, any>} gruppe  Eintrag mit `heilmittel_vorrangig` usw.
 * @param {{
 *   leitsymptomatik?: any, leitsymptomatikFreitext?: unknown,
 *   heilmittel?: unknown, heilmittelPosition?: unknown, heilmittelItems?: any,
 *   ergaenzendesHeilmittel?: unknown, ergaenzendPosition?: unknown, ergaenzendEinheiten?: unknown,
 *   anzahl?: unknown, ausstellungsdatum?: unknown, geburtsdatum?: unknown,
 *   frequenz?: unknown, lhb?: boolean
 * }} angaben  `lhb`: LHB/BVB greift für diese Gruppe
 * @returns {{ warnungen: {code:string, msg:string, field:string}[], hinweise: {code:string, msg:string, field:string}[] }}
 */
export function pruefeKatalog(dg, gruppe, angaben) {
  /** @type {{code:string, msg:string, field:string}[]} */
  const warnungen = [];
  /** @type {{code:string, msg:string, field:string}[]} */
  const hinweise = [];
  const warne = (/** @type {string} */ code, /** @type {string} */ msg, /** @type {string} */ field) =>
    warnungen.push({ code, msg, field });
  const notiere = (/** @type {string} */ code, /** @type {string} */ msg, /** @type {string} */ field) =>
    hinweise.push({ code, msg, field });
  const AENDERN = 'Bitte von der Arztpraxis mit Unterschrift und Datum ändern lassen.';
  // Leitsymptomatik: Die Praxis trägt nach Absprache selbst nach (Anlage 3a Logo Buchst. l, FAK Ergo Buchst. l).
  const LS_SELBST = (/** @type {string} */ was) => `Bitte mit der Arztpraxis abstimmen und selbst auf der Verordnung ${was}, `
    + 'mit Ihrer Unterschrift und Datum daneben. Eine neue Arztunterschrift ist nicht nötig.';

  const items = Array.isArray(angaben.heilmittelItems) ? angaben.heilmittelItems.filter(Boolean) : [];
  const zeilen = heilmittelZeilen(angaben);
  // Ohne Heilmittelliste an der Gruppe (Logopädie) bleiben Frequenz, Leitsymptomatik und Menge zu prüfen.
  const mitHeilmitteln = Array.isArray(gruppe.heilmittel_vorrangig);
  if (mitHeilmitteln) warnungen.push(...pruefeErgoPositionen(angaben));

  /** @type {string[]} */
  const erlaubt = gruppe.heilmittel_vorrangig || [];
  const gemeldet = new Set();
  /** @type {(string | null)[]} */
  const arten = [];
  for (const z of mitHeilmitteln ? zeilen : []) {
    if (!text(z.position) && !text(z.name)) continue;
    const art = heilmittelArt(z.position, z.name);
    arten.push(art);
    if (fremdePosition(z.position)) continue; // schon gemeldet
    if (!art) {
      notiere('HM_NICHT_ERKANNT',
        `„${text(z.name) || text(z.position)}“ wurde nicht erkannt und nicht geprüft. Bitte das Heilmittel aus dem Katalog wählen.`,
        'heilmittel');
      continue;
    }
    if (art === 'SCHIENE' || art === 'ANALYSE') continue;
    if (!erlaubt.includes(art) && !gemeldet.has(art)) {
      gemeldet.add(art);
      warne('HM_NICHT_ZULAESSIG',
        `${ART_NAME[art]} ist bei ${dg} nicht als vorrangiges Heilmittel möglich (möglich: ${erlaubt.map(a => ART_NAME[a]).join(', ')}). ${AENDERN}`,
        'heilmittel');
    }
    const gruppenBehandlung = /gruppe|parallel/i.test(text(z.name)) || !!positionsEndung(z.position, z.name)?.startsWith('2');
    if (gruppenBehandlung && /neuropsycholog/i.test(text(z.name))) {
      warne('HM_GRUPPE_NICHT_MOEGLICH',
        `Neuropsychologisch orientierte Behandlung gibt es nur als Einzelbehandlung. ${AENDERN}`,
        'heilmittel');
    }
  }

  // HeilM-RL § 40: Thermotherapie (Abs. 1) und temporäre Schiene (Abs. 2) gehören zur
  // motorisch-funktionellen (§ 36) oder sensomotorisch-perzeptiven Behandlung (§ 37).
  let thermo = false;
  if (mitHeilmitteln && (text(angaben.ergaenzendesHeilmittel) || text(angaben.ergaenzendPosition))) {
    /** @type {string[]} */
    const ergaenzend = gruppe.heilmittel_ergaenzend || [];
    const art = heilmittelArt(angaben.ergaenzendPosition, angaben.ergaenzendesHeilmittel);
    if (!art || !ergaenzend.includes(art)) {
      warne('HM_ERGAENZEND_NICHT_ZULAESSIG', (ergaenzend.length
        ? `Ergänzend ist bei ${dg} nur die thermische Anwendung möglich. `
        : `Bei ${dg} ist kein ergänzendes Heilmittel möglich. `) + AENDERN, 'ergaenzendesHeilmittel');
    } else {
      thermo = art === 'THERMO';
      const vorrangig = items.length > 1
        ? items
          .filter(it => !['SCHIENE', 'ANALYSE'].includes(String(heilmittelArt(it.code, it.bezeichnung))))
          .reduce((summe, it) => summe + (Number(it.einheiten) || 0), 0)
        : Number(angaben.anzahl) || 0;
      const einheiten = Number(angaben.ergaenzendEinheiten) || 0;
      if (vorrangig > 0 && einheiten > vorrangig) {
        warne('HM_ERGAENZEND_ZU_VIEL',
          `${einheiten} ergänzende Einheiten bei ${vorrangig} vorrangigen: Abrechenbar sind höchstens ${vorrangig}. ${AENDERN}`,
          'ergaenzendEinheiten');
      }
    }
  }

  const gebunden = [thermo && 'Thermische Anwendung', arten.includes('SCHIENE') && 'Eine temporäre Schiene']
    .filter(Boolean);
  // Bei einer nicht erkannten Zeile bleibt offen, ob MFB oder SPB dabei ist.
  if (gebunden.length && arten.length && !arten.some(a => a === null || a === 'MFB' || a === 'SPB')) {
    warne('HM_ERGAENZEND_OHNE_MFB_SPB',
      `${gebunden.join(' und ')}: nur zusammen mit motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung möglich. ${AENDERN}`,
      thermo ? 'ergaenzendesHeilmittel' : 'heilmittel');
  }

  if (gruppe.frequency_hint && !text(angaben.frequenz)) {
    notiere('PFLICHT_FREQUENZ',
      `Frequenz fehlt: Es gilt ${gruppe.frequency_hint} laut Heilmittelkatalog. Bitte so vermerken.`,
      'frequenz');
  }

  const leitsymptome = Object.keys(gruppe.leitsymptomatik || {});
  if (leitsymptome.length && angaben.leitsymptomatik !== undefined) {
    const angekreuzt = leitsymptomatikListe(angaben.leitsymptomatik);
    const gewaehlt = angekreuzt.filter(l => l !== 'd');
    const fremd = gewaehlt.filter(l => !leitsymptome.includes(l));
    if (!gewaehlt.length) {
      if (text(angaben.leitsymptomatikFreitext)) {
        notiere('LS_INDIVIDUELL',
          'Patientenindividuelle Leitsymptomatik (Feld d) — kein Abgleich mit dem Heilmittelkatalog.',
          'leitsymptomatik');
      } else {
        warne('LS_FEHLT',
          (angekreuzt.includes('d')
            ? 'Patientenindividuelle Leitsymptomatik (Feld d) ohne Text.'
            : 'Leitsymptomatik fehlt.')
            + ` ${LS_SELBST('nachtragen')}`,
          'leitsymptomatik');
      }
    } else if (fremd.length) {
      warne('LS_UNBEKANNT',
        `Leitsymptomatik ${fremd.map(l => `${l})`).join(', ')} passt nicht zur Diagnosegruppe ${dg} (möglich: ${leitsymptome.map(l => `${l})`).join(', ')}). ${LS_SELBST('berichtigen')}`,
        'leitsymptomatik');
    }
  }

  if (gruppe.orientierende_menge && !angaben.lhb) {
    let menge = `${gruppe.orientierende_menge} Einheiten`;
    if (gruppe.orientierende_menge_bis_18) {
      const alter = alterAm(angaben.geburtsdatum, angaben.ausstellungsdatum);
      if (alter === null) menge += `, bis zum vollendeten 18. Lebensjahr ${gruppe.orientierende_menge_bis_18}`;
      else if (alter < 18) menge = `${gruppe.orientierende_menge_bis_18} Einheiten`;
    }
    notiere('ORIENTIERENDE_MENGE', `Orientierende Menge für ${dg}: ${menge} (Richtwert über alle Verordnungen).`, 'anzahl');
  }

  if (gruppe.eingangsdiagnostik) {
    notiere('EINGANGSDIAGNOSTIK', `Eingangsdiagnostik prüfen: ${gruppe.eingangsdiagnostik}`, 'diagnosegruppe');
  }

  return { warnungen, hinweise };
}
