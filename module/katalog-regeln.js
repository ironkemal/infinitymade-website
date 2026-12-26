// Reine Regeln ohne Importe: Katalog-Nachschlag, LHB/BVB und Prüfungen je Diagnosegruppe.
//
// module/katalog-regeln.js ist eine erzeugte, bytegleiche Kopie — Backend-Image und
// Browser haben keinen gemeinsamen Pfad. Nur api-backend/ai/validators/katalogRules.js
// ändern, danach `node tools/ergo-regeln-erzeugen.mjs`.

export const BLANKO_ERGO_MELDUNG = 'Blankoverordnung Ergotherapie kann noch nicht abgerechnet werden.';

/** Kreuz „LHB / BVB“ ohne Listeneintrag (gkv-302, 25.4). Steht in Prüfung, Speicherweg und Kassendatei. */
export const LHB_NICHT_AUF_LISTE = 'Diese Diagnose steht nicht auf der Liste für LHB/BVB. Bitte die Kennzeichnung entfernen. Mit einer Genehmigung der Krankenkasse '
  + 'bleibt die Verordnung vorerst Entwurf, weil sich die Genehmigung noch nicht erfassen lässt.';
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

/** @param {...unknown} texte */
export function istBlankoText(...texte) {
  return texte.some(t => String(t || '').toUpperCase().includes('BLANKOVERORDNUNG'));
}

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
 * Fehlt nur das Geburtsdatum oder der zweite ICD-10-Code, ist das kein Hindernis, sondern eine Rückfrage der Prüfung.
 * @param {Parameters<typeof lhbEintrag>[0]} katalog
 * @param {{ icd10?: unknown, diagnosegruppe?: string | null, ausstellungsdatum?: string | null, geburtsdatum?: string | null }} rx
 * @returns {{ code: string, msg: string, field: string, allowed?: string[], alter_erfuellt?: false } | null}
 */
export function lhbKreuzHindernis(katalog, { icd10, diagnosegruppe, ausstellungsdatum, geburtsdatum }) {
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
  if (altersKriteriumErfuellt(eintrag.hinweis, geburtsdatum, ausstellungsdatum) === false) {
    return { code: 'LHB_BVB_HINWEIS', field: 'icd10', alter_erfuellt: false,
      msg: 'Die Altersbedingung der Liste für LHB/BVB war am Ausstellungstag nicht erfüllt. Bitte das Geburtsdatum prüfen. Stimmt es, bitte die Kennzeichnung entfernen.' };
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
 * @returns {{ max: number | null, ueber: boolean, text: string, feld: 'anzahl_einheiten' | 'frequenz' }}  `max` ist null, wenn nachgefragt wird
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
 * @returns {string | null}  die Nummer oder null
 */
function fremdePosition(code) {
  const c = text(code).toUpperCase();
  if (!/^(?:\d{5}|X\d{4})$/.test(c)) return null;
  const endung = ERGO_POSITION.exec(c)?.[1];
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
 * @returns {{code:string, msg:string, field:string}[]}
 */
export function pruefeErgoPositionen(angaben) {
  return heilmittelZeilen(angaben).map(z => fremdePosition(z.position)).filter(fremd => fremd !== null).map(fremd => ({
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

  const items = Array.isArray(angaben.heilmittelItems) ? angaben.heilmittelItems.filter(Boolean) : [];
  const zeilen = heilmittelZeilen(angaben);
  warnungen.push(...pruefeErgoPositionen(angaben));

  /** @type {string[]} */
  const erlaubt = gruppe.heilmittel_vorrangig || [];
  const gemeldet = new Set();
  /** @type {(string | null)[]} */
  const arten = [];
  for (const z of zeilen) {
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
  if (text(angaben.ergaenzendesHeilmittel) || text(angaben.ergaenzendPosition)) {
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
            : 'Keine Leitsymptomatik angegeben.')
            + ' Bitte von der Arztpraxis mit Unterschrift und Datum ergänzen lassen.',
          'leitsymptomatik');
      }
    } else if (fremd.length) {
      warne('LS_UNBEKANNT',
        `${dg} kennt nur die Leitsymptomatik ${leitsymptome.map(l => `${l})`).join(', ')}; ${fremd.map(l => `${l})`).join(', ')} gibt es hier nicht. ${AENDERN}`,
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
