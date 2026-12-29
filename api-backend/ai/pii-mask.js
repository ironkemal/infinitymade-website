// PII masking utility for AI calls (M4.1 / M4.3 / K4 safety).
//
// DSGVO Art. 32 + DSFA R3: minimize personal data sent to external AI models.
// Features:
// - Per-call cryptographic nonce (e.g. ⟦NAME_a1b2_1⟧) to prevent token collisions and nonce-crossing
// - Anti-injection: early neutralization of <<...>> and ⟦...⟧ in input
// - Context and pattern detection: KVNR, IBAN, Email, Phone, LANR/BSNR/IK, Address, DOB
// - Protected clinical terms: ICD-10 codes, diagnoses, medications, Wagner grades, health insurances
// - Strict unmasking: blocks unknown placeholders or foreign-nonce tokens in model responses
// - Residual scanner (scanneReste): detects remaining unmasked sensitive entities
// - Output scanning: prevents PII leakage and validates placeholder integrity
// - Unmasks parsed values only, never object keys (unmaskValues)
// - Prototype-pollution-proof maps (Object.create(null) / Map)

import crypto from 'node:crypto';

// Stop words that cannot match in isolation as a name part
const NAME_STOP_WORDS = new Set([
  'herr', 'herrn', 'frau', 'fräulein', 'hr', 'fr', 'dr', 'med', 'prof', 'dres',
  'doktor', 'schwester', 'von', 'und', 'der', 'die', 'das', 'den', 'dem', 'des',
  'am', 'im', 'in', 'an', 'zu', 'zum', 'zur', 'mit', 'fuer', 'für', 'bei'
]);

// Common German surnames that are also normal everyday words
const COMMON_WORD_SURNAMES = new Set([
  'koch', 'fuchs', 'weber', 'klein', 'bach', 'wagner', 'bauer', 'sommer',
  'vogel', 'berg', 'kraft', 'könig', 'koenig', 'engel', 'sauer', 'franke',
  'mai', 'wolf', 'braun', 'schwarz', 'weiß', 'weiss', 'groß', 'gross',
  'lang', 'jung', 'busch', 'stein', 'schneider', 'richter', 'schulz'
]);

// Two-letter capitalised words that are far more often ordinary words or weekday
// abbreviations than a name. A patient called "Do" is only masked with an Anrede.
const KURZWORT_KEIN_NAME = new Set([
  'an', 'am', 'im', 'in', 'zu', 'da', 'so', 'ja', 'ob', 'um', 'es', 'er', 'du', 'wo',
  'ab', 'ok', 'je', 'mo', 'di', 'mi', 'do', 'fr', 'sa', 'nr', 'dr', 'hr', 'st', 'kg'
]);

// Capitalised words that follow "Am/Im/Zum …" or "Hausbesuch" without being a street or place.
// "in Kürze", "in Absprache": feste Wendungen, keine Orte. Gilt nur nach "in" und in genau dieser Schreibweise.
// Erweitern nur nach neuem Befund und Rückfrage bei guvenlik (28.12.2026).
const IN_WENDUNG_KEIN_ORT = new Set([
  'Kürze', 'Absprache', 'Rücksprache', 'Behandlung', 'Ordnung', 'Zukunft', 'Verbindung', 'Kontakt', 'Anspruch', 'Bearbeitung'
]);

const KALENDER_WORTE = new Set([
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonnabend', 'sonntag',
  'januar', 'februar', 'märz', 'maerz', 'april', 'mai', 'juni', 'juli', 'august', 'september',
  'oktober', 'november', 'dezember', 'vormittag', 'nachmittag', 'mittag', 'abend', 'morgen',
  'wochenende', 'anfang', 'ende', 'termin', 'tag', 'datum', 'rezept', 'herr', 'herrn', 'frau',
  'heute', 'dr', 'prof', 'familie'
]);

// German words ending in -s that open a sentence/clause without being a genitive name ("Falls Sie …").
const GENITIV_KEIN_NAME = new Set([
  'aus', 'als', 'bis', 'dies', 'das', 'falls', 'alles', 'etwas', 'nichts', 'uns', 'es', 'was',
  'ins', 'ans', 'ums', 'aufs', 'fürs', 'fuers', 'übers', 'uebers', 'unters', 'vors',
  'eines', 'jedes', 'manches', 'welches', 'solches', 'meins', 'deins', 'seins', 'ihres', 'unseres',
  'anders', 'besonders', 'bereits', 'damals', 'deshalb', 'ebenfalls', 'gleichfalls',
  'jedenfalls', 'keinesfalls', 'notfalls', 'spätestens', 'spaetestens', 'frühestens', 'fruehestens',
  'mindestens', 'höchstens', 'hoechstens', 'meistens', 'übrigens', 'uebrigens',
  'mittels', 'namens', 'seitens', 'mangels', 'angesichts', 'zwecks', 'abseits', 'unterwegs',
  'rings', 'links', 'rechts', 'nachts', 'morgens', 'mittags', 'abends', 'tags', 'werktags',
  'montags', 'dienstags', 'mittwochs', 'donnerstags', 'freitags', 'samstags', 'sonntags',
  'teils', 'anfangs', 'eingangs', 'erstmals', 'nochmals', 'mehrmals', 'oftmals',
  'niemals', 'jemals', 'stets', 'durchaus', 'hinaus', 'voraus', 'heraus', 'indes'
]);

const GENITIV_FOLGE_PRONOMEN = new Set([
  'sie', 'ihr', 'ihre', 'ihnen', 'ihrer', 'ihrem', 'ihren', 'wir', 'uns', 'es'
]);

// Words that are never personal names in greetings, self-introductions, or generic practice signatures.
const KEIN_PERSONENNAME_WORT = new Set([
  'team', 'praxisteam', 'praxis', 'physiotherapie', 'podologie', 'ergotherapie', 'logopädie', 'logopaedie',
  'empfang', 'empfangsteam', 'rezeption', 'verwaltung', 'praxisverwaltung', 'sekretariat', 'praxisleitung',
  'behandlungsteam', 'therapieteam', 'therapiezentrum', 'gesundheitszentrum', 'fachpraxis', 'heilmittelpraxis',
  'podologiepraxis', 'physiotherapiepraxis', 'ergotherapiepraxis', 'logopädiepraxis', 'logopaediepraxis',
  'kundenservice', 'service', 'support', 'ihr', 'ihre', 'ihren', 'ihrem', 'ihrer', 'euer', 'eure', 'unser', 'unsere',
  'das', 'die', 'der', 'den', 'dem', 'des', 'ein', 'eine', 'einen', 'einem', 'einer',
  'damen', 'herren', 'zusammen', 'alle', 'miteinander',
  'patient', 'patientin', 'patienten', 'patientinnen', 'kunde', 'kundin', 'kunden', 'kundinnen',
  'neupatient', 'neupatientin', 'privatpatient', 'privatpatientin', 'kassenpatient', 'kassenpatientin',
  'kollegen', 'kolleginnen', 'kollege', 'kollegin',
  'herr', 'herrn', 'frau', 'fräulein', 'fraeulein', 'dr', 'prof', 'familie',
  'sehr', 'geehrte', 'geehrter', 'geehrtes', 'guten', 'hallo', 'viele', 'liebe', 'lieber', 'liebes', 'beste', 'mit',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonnabend', 'sonntag',
  'morgen', 'heute', 'gestern', 'termin', 'termine', 'rezept', 'anfrage', 'rückruf', 'rueckruf',
  'absage', 'zusage', 'hinweis', 'antwort', 'nachricht', 'urlaub', 'krank', 'verhindert', 'abwesend',
  'krankenhaus', 'arbeit', 'hause', 'unterwegs', 'leider', 'gerne', 'bereits', 'wieder', 'noch', 'auch',
  'hier', 'dort', 'schon', 'wichtig', 'dringend', 'danke', 'vielen', 'bitte', 'grüße', 'gruesse', 'gruß', 'gruss',
  'ich', 'wir', 'sie', 'es', 'mein', 'meine', 'unsere', 'falls', 'sofern', 'wegen'
]);

// Ordinary German/practice words that must not trigger a 1-edit FUZZY_NAME_REST (exact matches dist===0 still trigger!).
const ALLTAGSWORT_KEIN_FUZZY_REST = new Set([
  'kunde', 'kunden', 'kundin', 'kundinnen', 'termin', 'termine', 'termins', 'terminen',
  'praxis', 'praxen', 'rezept', 'rezepte', 'rezepts', 'rezepten',
  'patient', 'patienten', 'patientin', 'patientinnen',
  'behandlung', 'behandlungen', 'therapie', 'therapien', 'kontakt', 'kontakte',
  'nachricht', 'nachrichten', 'anfrage', 'anfragen', 'rechnung', 'rechnungen',
  'leistung', 'leistungen', 'absage', 'absagen', 'zusage', 'zusagen', 'hinweis', 'hinweise',
  'grüße', 'gruesse', 'grüßen', 'gruessen', 'freundlichen', 'freundliche', 'freundlicher',
  'geehrte', 'geehrter', 'geehrtes', 'bitte', 'bitten', 'danke', 'danken', 'vielen', 'viele',
  'dieser', 'diese', 'dieses', 'diesem', 'diesen', 'ihren', 'ihrer', 'ihrem', 'ihres',
  'unser', 'unsere', 'unseren', 'unserer', 'unserem', 'unseres',
  'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag', 'sonntag',
  'morgen', 'heute', 'gestern', 'woche', 'wochen', 'monat', 'monate', 'stunde', 'stunden',
  'minute', 'minuten', 'frage', 'fragen', 'antwort', 'antworten', 'telefon', 'nummer', 'nummern',
  'adresse', 'datum', 'uhrzeit', 'befund', 'befunde', 'bericht', 'berichte', 'kasse', 'kassen',
  'privat', 'versichert', 'verordnung', 'verordnungen', 'einheiten', 'unterlagen', 'mitbringen',
  'bestätigt', 'bestaetigt', 'bestätigen', 'bestaetigen', 'verschoben', 'verschieben',
  'abgesagt', 'vereinbart', 'vereinbaren', 'verfügbar', 'verfuegbar', 'möglich', 'moeglich',
  'gerne', 'leider', 'liebe', 'lieber', 'beste', 'besten', 'herzlich', 'herzliche', 'herzlichen',
  'schöne', 'schoene', 'schönen', 'schoenen', 'guten', 'hallo', 'falls', 'sofern', 'weiter',
  'weitere', 'weiterhin', 'nochmals', 'bereits', 'einen', 'einem', 'einer', 'eines',
  'keine', 'keinen', 'keiner', 'keinem', 'können', 'koennen', 'möchten', 'moechten',
  'würden', 'wuerden', 'sollten', 'haben', 'werden', 'wurde', 'wurden', 'wünsche', 'wuensche',
  'kosten', 'zeiten', 'räume', 'raeume', 'karten', 'karte', 'kinder', 'eltern',
  'pflege', 'hilfe', 'mittel', 'stelle', 'stellen', 'daten', 'schutz', 'brief', 'email'
]);

const NAME_WORT_RE = /^\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?$/u;

/**
 * Extrahiert ReDoS-frei den gültigen Personennamen-Präfix aus einer Begrüßungs-/Signatur-Phrase.
 * Stoppt vor dem ersten Stoppwort (z. B. "Mehmet Demirci Patient" -> "Mehmet Demirci"),
 * und verwirft generische Praxis-Signaturen ("Ihr Praxisteam" -> null).
 * @param {string} phrase
 * @param {number} [minWords=1]
 * @returns {string | null}
 */
function extrahierePersonennamePraefix(phrase, minWords = 1) {
  const words = phrase.trim().split(/[ \t]+/).filter(Boolean);
  /** @type {string[]} */
  const kept = [];
  for (const w of words) {
    if (kept.length >= 3) break;
    if (!NAME_WORT_RE.test(w)) break;
    const low = w.toLowerCase();
    if (KEIN_PERSONENNAME_WORT.has(low)) break;
    if (w.includes('-') && w.split('-').some(part => KEIN_PERSONENNAME_WORT.has(part.toLowerCase()))) break;
    kept.push(w);
  }
  if (kept.length < minWords) return null;
  return kept.join(' ');
}

/**
 * @typedef {{ value: string, type: string }} PiiEntity
 * @typedef {{ start: number, end: number, type: string, isExplicit?: boolean, isContextual?: boolean }} PiiSpan
 * @typedef {{ start: number, end: number, isProtected?: boolean, trusted?: boolean }} ProtectedSpan
 * @typedef {{ art: string, text: string, ausschnitt: string, genau?: boolean }} ResteBefund
 * @typedef {{
 *   ctx?: MaskingContext,
 *   nonce?: string,
 *   strict?: boolean,
 *   entities?: PiiEntity[],
 *   mandantNamen?: string[],
 *   dictionary?: string[],
 *   preserveAppointments?: boolean,
 *   strengeDaten?: boolean,
 *   ignoreProtected?: boolean,
 *   maskDiagnoseUndKasse?: boolean
 * }} MaskOptions
 * @typedef {{
 *   exactTwoLetter: Set<string>,
 *   lowerSet: Set<string>,
 *   maxTokens: number,
 *   specialVariants: string[]
 * }} NameIndex
 * @typedef {{
 *   allocate: (type: string, original: string) => string,
 *   map: Record<string, string>,
 *   nonce: string,
 *   clear: () => void,
 *   unmask: (s: string, unmaskOpts?: { strict?: boolean }) => string,
 *   unmaskStreng: (s: string) => string,
 *   entities: PiiEntity[],
 *   mandantNamen: string[],
 *   dictionary: string[],
 *   preserveAppointments: boolean,
 *   maskDiagnoseUndKasse: boolean,
 *   getNameIndex?: () => NameIndex
 * }} MaskingContext
 */

// Invisible characters split a name for a regex but not for a reader or a model:
// "Yil<U+200B>maz" would pass every name rule. Detection therefore runs on a copy without them.
const UNSICHTBAR_RE = /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/g;
/**
 * @param {string} text
 * @returns {string}
 */
export function bereinigeUnsichtbares(text) {
  if (typeof text !== 'string' || !text) return text;
  return text.replace(UNSICHTBAR_RE, '');
}

// Detection copy plus a way back: spans found in the copy are cut out of the ORIGINAL text, so an
// invisible character inside a name disappears into the token and unmasking restores the input exactly.
/**
 * @param {string} text
 * @returns {{ sicht: string, zurueck: (span: PiiSpan) => PiiSpan }}
 */
function erkennungsSicht(text) {
  UNSICHTBAR_RE.lastIndex = 0;
  if (!UNSICHTBAR_RE.test(text)) return { sicht: text, zurueck: span => span };
  /** @type {number[]} */
  const pos = [];
  let sicht = '';
  for (let i = 0; i < text.length; i++) {
    UNSICHTBAR_RE.lastIndex = 0;
    if (UNSICHTBAR_RE.test(text[i])) continue;
    pos.push(i);
    sicht += text[i];
  }
  return { sicht, zurueck: span => ({ ...span, start: pos[span.start], end: pos[span.end - 1] + 1 }) };
}

// One pass for both entry points: find spans in the detection copy, replace them in the original.
/**
 * @param {string} text
 * @param {{
 *   allocate: (type: string, original: string) => string,
 *   map: Record<string, string>,
 *   entities: PiiEntity[],
 *   namen: string[],
 *   preserveAppointments: boolean,
 *   strengeDaten: boolean,
 *   ignoreProtected: boolean,
 *   maskDiagnoseUndKasse?: boolean,
 *   nameIndex?: NameIndex | null
 * }} opts
 * @returns {string}
 */
function maskiereText(text, { allocate, map, entities, namen, preserveAppointments, strengeDaten, ignoreProtected, maskDiagnoseUndKasse = false, nameIndex = null }) {
  const { sicht, zurueck } = erkennungsSicht(text);
  const protectedSpans = ignoreProtected ? [] : findProtectedSpans(sicht, { protectDiagnoseUndKasse: !maskDiagnoseUndKasse });
  for (const key of Object.keys(map)) { let at = sicht.indexOf(key); while (at >= 0) { protectedSpans.push({ start: at, end: at + key.length, trusted: true }); at = sicht.indexOf(key, at + key.length); } }
  const rawSpans = findPiiSpans(sicht, entities, namen, preserveAppointments, map, strengeDaten, maskDiagnoseUndKasse, nameIndex);
  let masked = '';
  let cursor = 0;
  for (const span of resolveSpans(rawSpans, protectedSpans).map(zurueck)) {
    masked += text.slice(cursor, span.start);
    masked += allocate(span.type, text.slice(span.start, span.end));
    cursor = span.end;
  }
  return masked + text.slice(cursor);
}

// A full calendar date strictly before today. Today and later always stay readable (appointments).
// Ten or more years back: always hidden (DOB). Younger than that it may be the birth date of a child
// or an ordinary past appointment — the corpus gate (m4-corpus.test.js) requires past appointments to
// stay readable, so it is hidden only where the words before it speak of a child or a birth
// (kontext = true). Structured prompt pass and answer scan never pass kontext.
const GEBURTS_KONTEXT_RE = /(?:\b(?:Kind|Kindes|Säugling|Baby|Frühchen|Junge|Mädchen|Sohn|Tochter|Enkel|Enkelin|Zwilling|Geburt|Geburtstag|geboren|geb|Alter|Jahre\s+alt|Monate\s+alt|Wochen\s+alt)\b|jährige[rns]?\b)[^.!?\n]{0,40}$/iu;
/**
 * @param {number} tag
 * @param {number} monat
 * @param {number} jahr
 * @param {number} currentYear
 * @param {boolean} kontext
 * @returns {'DOB' | 'DATE' | null}
 */
function vergangenesDatum(tag, monat, jahr, currentYear, kontext) {
  let y = jahr;
  if (y < 100) y = (2000 + y <= currentYear + 5) ? 2000 + y : 1900 + y;
  if (y < 1900 || y > 2100 || monat < 1 || monat > 12 || tag < 1 || tag > 31) return null;
  const heute = new Date();
  const d = new Date(y, monat - 1, tag);
  const start = new Date(heute.getFullYear(), heute.getMonth(), heute.getDate());
  if (d >= start) return null;
  if (y <= currentYear - 10) return 'DOB';
  return kontext ? 'DATE' : null;
}

const MONATE = '(?:Januar|Februar|März|Maerz|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember)';

// Umlaut transliteration (ä↔ae, ö↔oe, ü↔ue, ß↔ss)
/**
 * @param {string} str
 * @returns {string[]}
 */
function getUmlautVariants(str) {
  const variants = new Set([str]);
  variants.add(str.replace(/ä/g, 'ae').replace(/Ä/g, 'Ae')
    .replace(/ö/g, 'oe').replace(/Ö/g, 'Oe')
    .replace(/ü/g, 'ue').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss'));
  variants.add(str.replace(/ae/g, 'ä').replace(/Ae/g, 'Ä')
    .replace(/oe/g, 'ö').replace(/Oe/g, 'Ö')
    .replace(/ue/g, 'ü').replace(/Ue/g, 'Ü').replace(/ss/g, 'ß'));
  return Array.from(variants);
}

// Levenshtein distance for fuzzy name matching (length >= 5, max dist <= 1)
/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshteinDist(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  if (a === b) return 0;
  let edits = 0, i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] !== b[j]) {
      if (++edits > 1) return 2;
      if (a.length > b.length) i++;
      else if (a.length < b.length) j++;
      else { i++; j++; }
    } else { i++; j++; }
  }
  if (i < a.length || j < b.length) edits++;
  return edits;
}

/**
 * @param {unknown} s
 * @returns {string}
 */
function maskSnippet(s) {
  const str = String(s || '').trim();
  if (str.length <= 4) return '*'.repeat(str.length);
  return str.slice(0, 2) + '*'.repeat(Math.min(str.length - 3, 6)) + str.slice(-1);
}

// Generate variants for known names (full name, parts >= 3 chars, genitive)
/**
 * @param {ReadonlyArray<unknown>} namesList
 * @returns {string[]}
 */
function buildNameVariants(namesList) {
  const variants = [];
  for (const rawName of namesList) {
    if (!rawName || typeof rawName !== 'string') continue;
    const clean = bereinigeUnsichtbares(rawName).trim();
    if (clean.length < 2) continue;
    // The same name may be stored composed and typed decomposed ("Zoë"), or the other way round.
    const formen = new Set([clean, clean.normalize('NFC'), clean.normalize('NFD')]);

    const parts = clean.split(/[\s\-_/.,;:!?()]+/)
      .map(p => p.trim())
      .filter(p => p.length >= 3 && !NAME_STOP_WORDS.has(p.toLowerCase()));

    for (const cand of [...formen, ...parts, ...parts.map(p => p.normalize('NFC')), ...parts.map(p => p.normalize('NFD'))]) {
      for (const uVar of getUmlautVariants(cand)) {
        variants.push(uVar);
        if (uVar.length >= 3 && !uVar.endsWith('s') && !uVar.endsWith('ß')) variants.push(uVar + 's');
      }
    }
  }
  // Two-letter entries survive only as a whole dictionary entry ("Li", "Wu"); see the case-sensitive rule in findPiiSpans.
  return Array.from(new Set(variants)).filter(v => v.length >= 2).sort((a, b) => b.length - a.length);
}

const SIMPLE_NAME_VARIANT_RE = /^[\p{L}\p{M}\p{N}]+(?:[\s-]+[\p{L}\p{M}\p{N}]+)*$/u;

/**
 * Baut einen O(1)-Lookup-Index für große Mandanten-Wörterbücher (20.000+ Namen inkl. NFC/NFD-Umlauten ohne Regex-Schleife).
 * @param {ReadonlyArray<unknown>} namesList
 * @returns {NameIndex}
 */
function buildNameIndex(namesList) {
  /** @type {Set<string>} */
  const exactTwoLetter = new Set();
  /** @type {Set<string>} */
  const lowerSet = new Set();
  /** @type {string[]} */
  const specialVariants = [];
  let maxTokens = 1;

  for (const variant of buildNameVariants(namesList)) {
    const nfc = variant.normalize('NFC');
    if (nfc.length === 2) {
      if (/^[A-ZÄÖÜ][a-zäöüß]$/.test(nfc) && !KURZWORT_KEIN_NAME.has(nfc.toLowerCase())) {
        exactTwoLetter.add(nfc);
        exactTwoLetter.add(nfc.normalize('NFD'));
      }
      continue;
    }
    if (SIMPLE_NAME_VARIANT_RE.test(variant)) {
      const normalized = variant.replace(/\s+/g, ' ').toLowerCase();
      const tokCount = normalized.split(/[\s-]+/).length;
      if (tokCount <= 4) {
        lowerSet.add(normalized);
        if (tokCount > maxTokens) maxTokens = tokCount;
        continue;
      }
    }
    specialVariants.push(variant);
  }
  return { exactTwoLetter, lowerSet, maxTokens, specialVariants };
}

// Protected clinical terms that must never be masked
/**
 * @param {string} text
 * @param {{ protectDiagnoseUndKasse?: boolean }} [opts]
 * @returns {ProtectedSpan[]}
 */
function findProtectedSpans(text, { protectDiagnoseUndKasse = true } = {}) {
  /** @type {ProtectedSpan[]} */
  const spans = [];
  const protectedPatterns = [
    /\bWagner(?:-Grad|-Stadium|-Armstrong)?\s*[0-5][A-Za-z]?\b/gi,
    /\b(?:Dig\.|D)\s*[1-5](?:\s+(?:links|rechts|bds\.|lateral|medial|plantar))?\b/gi,
    /\bMFK[-\s]*(?:I{1,3}|IV|V|[1-5])\b/gi,
    /\b(?:Hallux(?:\s+valgus)?|Clavus(?:\s+neurovasculare)?|Hyperkeratosen|Nagelmykose|Unguis\s+incarnatus|Onychogrypose|Rhagaden|Polyneuropathie|pAVK|VHF|DFS)\b/gi,
    /\bDiabetes(?:\s+mellitus(?:\s+Typ\s+[12])?)?\b/gi,
    ...(protectDiagnoseUndKasse ? [/\b[A-Z]\d{2}(?:\.\d{1,2}[A-Z*]?)?\b/g] : []), // ICD-Codes (in Mail-KI nicht geschützt)
    /\b(?:Marcumar|Eliquis|Phenprocoumon|Copoline|Ringerlösung|Alginat|Propolisbalsam)\b/gi,
    /\b(?:INR(?:\s+aktuell)?\s+\d+(?:[.,]\d+)?|Quick\s+\d+%)\b/gi,
    /\b(?:Ross\s+Fraser|nach\s+Fontaine)\b/gi,
    ...(protectDiagnoseUndKasse ? [/\b(?:AOK(?:\s+Rheinland(?:\/Hamburg)?)?|Barmer|Techniker(?:\s+Krankenkasse)?|DAK|IKK|TK|BKK)\b/gi] : [])
  ];

  for (const re of protectedPatterns) {
    let m;
    while ((m = re.exec(text)) !== null) {
      spans.push({ start: m.index, end: m.index + m[0].length, isProtected: true });
    }
  }
  return spans;
}

// Find PII spans in text
/**
 * @param {string} text
 * @param {PiiEntity[]} [entities=[]]
 * @param {string[]} [mandantNamen=[]]
 * @param {boolean} [preserveAppointments=true]
 * @param {Record<string, string> | null} [map=null]
 * @param {boolean} [strengeDaten=false]
 * @param {boolean} [maskDiagnoseUndKasse=false]
 * @param {NameIndex | null} [precomputedNameIndex=null]
 * @returns {PiiSpan[]}
 */
function findPiiSpans(text, entities = [], mandantNamen = [], preserveAppointments = true, map = null, strengeDaten = false, maskDiagnoseUndKasse = false, precomputedNameIndex = null) {
  /** @type {PiiSpan[]} */
  const spans = [];
  const currentYear = new Date().getFullYear();

  /**
   * @param {RegExp} re
   * @param {string | null} type
   * @param {((m: RegExpExecArray) => PiiSpan | null) | null} [fn=null]
   */
  const add = (re, type, fn = null) => {
    let m;
    while ((m = re.exec(text)) !== null) {
      const res = fn ? fn(m) : { start: m.index, end: m.index + m[0].length, type: /** @type {string} */ (type) };
      if (res) spans.push(res);
    }
  };

  // 1. Anti-injection: neutralize preexisting tokens <<...>> and ⟦...⟧
  add(/(?:<<[^>\r\n]+>>|⟦[^⟧\r\n]+⟧)/g, 'INJECTION', (m) => {
    if (map && map[m[0]] !== undefined) return null;
    return { start: m.index, end: m.index + m[0].length, type: 'INJECTION' };
  });

  // 2. KVNR (1 letter + 9 digits)
  add(/\b[A-Za-z]\d{9}\b/g, 'KVNR');

  // 3. IBAN
  add(/\b[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]){11,30}\b/g, 'IBAN');

  // 4. Email
  add(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, 'EMAIL');

  // 5. Phone numbers (German formats with +49, 0049, local area codes, min 7 digits)
  add(/(?:\+\d{1,3}|\b00\d{2,3}|\(0\d{2,5}\)|\b0\d{2,5})[\s/()-]*\d[\s/()-]*\d[\s/()-]*\d[\s/()-]*\d(?:[\s/()-]*\d)*/g, 'PHONE', (m) => {
    return m[0].replace(/\D/g, '').length >= 7 ? { start: m.index, end: m.index + m[0].length, type: 'PHONE' } : null;
  });

  // 5b. Labelled numbers without a leading 0 ("Handy: 171 234 56 78")
  add(/\b(?:Handy|Mobil|Mobilnummer|Tel\.?|Telefon|Telefonnummer|Fon|Fax|Rückruf|Rückrufnummer)\s*(?:nummer|nr\.?)?\s*:?\s*(\d[\d\s/()-]{5,}\d)/gi, null, (m) => {
    if (m[1].replace(/\D/g, '').length < 7) return null;
    const idx = m.index + m[0].lastIndexOf(m[1]);
    return { start: idx, end: idx + m[1].length, type: 'PHONE' };
  });

  // 5c. Grouped digit runs (insurance / customer / phone numbers written with separators).
  // The residual scanner only sees 7+ contiguous digits, so "123 456 789" needs its own rule.
  add(/\b\d{2,}(?:[ /-]\d{2,}){2,}\b/g, null, (m) => {
    if (m[0].replace(/\D/g, '').length < 8) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(m[0]) || /^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(m[0])) return null; // dates: rule 9
    return { start: m.index, end: m.index + m[0].length, type: 'NUMBER' };
  });

  // 6. LANR / BSNR / IK
  add(/\b(?:LANR|BSNR|Betriebsstätte|Betriebsstättennummer|Arztnummer|IK(?:\s+der\s+Kasse)?)(?:\s*:?|\s+)\s*(\d{9})\b/gi, null, (m) => {
    const digits = m[1];
    const idx = m.index + m[0].lastIndexOf(digits);
    const up = m[0].toUpperCase();
    const type = (up.includes('BSNR') || up.includes('BETRIEB')) ? 'BSNR' : (up.includes('IK') ? 'IK' : 'LANR');
    return { start: idx, end: idx + digits.length, type };
  });

  // 7. Organizations / Facilities
  add(/\b(Pflegeheim|Altenzentrum|Seniorenresidenz|Seniorenheim|Wohnstift|Caritas-Haus|Caritas|Pflegedienst|Klinik|Klinikum|Krankenhaus|Gemeinschaftspraxis|Arztpraxis|MVZ|Kita|Kindergarten|Grundschule|Realschule|Gymnasium|Schule|Firma|Taxi)\s+(?:(?:am|an|der|die|das|im|in|zum|zur|St\.|Sankt)\s+)?(?:[A-ZÄÖÜ][A-Za-zÄÖÜäöüß0-9\-\.]*(?:\s+(?:am|an|der|die|das|im|in|zum|zur|St\.|Sankt)\b|\s+[A-ZÄÖÜ][A-Za-zÄÖÜäöüß0-9\-\.]*)*)\b/gu, 'ORGANIZATION');

  // 7b. Employer ("arbeitet bei Zurich Versicherung")
  add(/\b(?:arbeitet|beschäftigt|angestellt|tätig)\s+(?:bei(?:\s+der|\s+dem)?|beim|in\s+der|im)\s+([A-ZÄÖÜ][\p{L}0-9&-]*(?:\s+[A-ZÄÖÜ][\p{L}0-9&-]*){0,2})/gu, null, (m) => {
    const idx = m.index + m[0].lastIndexOf(m[1]);
    return { start: idx, end: idx + m[1].length, type: 'ORGANIZATION' };
  });

  // 8. Addresses: Street + Number
  add(/\b(?:(?:(?:[A-ZÄÖÜ][a-zäöüß]+-)*[A-ZÄÖÜ][a-zäöüß]+(?:str\.?|straße|strasse|weg|allee|platz|ring|gasse|damm|kamp|chaussee|ufer)|(?:[A-ZÄÖÜ][a-zäöüß]+-)*[A-ZÄÖÜ][a-zäöüß]+[\s-]+(?:Str\.?|Straße|Strasse|Weg|Allee|Platz|Ring|Gasse)|Markt)\s+\d{1,4}(?:\s?[a-zA-Z]\b)?(?:[-/]\d{1,4}(?:\s?[a-zA-Z]\b)?)?)(?:,?\s*\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+(?:\s+[A-ZÄÖÜ][a-zäöüß]+)?)?\b/gu, 'ADDRESS');
  add(/\b\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+(?:\s+[A-ZÄÖÜ][a-zäöüß]+)?\b/gu, 'ADDRESS');

  // 8b. Streets named with a preposition ("Am Turm 4b", "Zur Mühle 12"). The house number must end
  // the phrase, so "Am Montag 3 Termine" or "Im Rezept 6 KG" are not addresses.
  add(/\b(?:Am|An\s+der|Im|In\s+der|Zum|Zur|Auf\s+dem|Auf\s+der|Unter\s+den)\s+([A-ZÄÖÜ][a-zäöüß]+)(?:\s+[A-ZÄÖÜ][a-zäöüß]+)?\s+\d{1,4}\s?[a-zA-Z]?(?=\s*(?:$|[,;!?)\n]|\.(?!\d)|\d{5}\b|in\s|bei\s|Klingel\b))/gu, null, (m) => {
    if (KALENDER_WORTE.has(m[1].toLowerCase())) return null;
    return { start: m.index, end: m.index + m[0].length, type: 'ADDRESS' };
  });

  // 9. DOB (Date of birth) — only if explicitly labeled, or year is well in the past (>= 10 yrs ago)
  // NEVER mask current/future dates or times when preserving appointments!
  add(/\b(?:Jg\.|Jahrgang)\s*\d{2,4}\b/gi, 'DOB');
  // Labelled birth date in any notation, also "geb. am …" and "*12.03.1959".
  add(new RegExp(`(?<=(?:\\b(?:geb\\.?|geboren|Geburtsdatum|Geburtstag)\\s*:?\\s*(?:am\\s+)?|\\*\\s?))(\\d{1,2}[./-]\\d{1,2}[./-](?:\\d{4}|\\d{2})|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}\\.\\s*${MONATE}\\s+\\d{2,4})(?!\\d)`, 'gi'), 'DOB');

  {
    // Unlabelled full dates: everything before today is hidden, today and later stay (appointments).
    add(new RegExp(`\\b(\\d{1,2})\\.\\s*(${MONATE})\\s+(\\d{4}|\\d{2})\\b`, 'gui'), null, (m) => {
      const namen = ['januar', 'februar', 'märz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember'];
      const monat = namen.indexOf(m[2].toLowerCase().replace('maerz', 'märz')) + 1;
      const type = vergangenesDatum(parseInt(m[1], 10), monat, parseInt(m[3], 10), currentYear, strengeDaten && GEBURTS_KONTEXT_RE.test(text.slice(Math.max(0, m.index - 60), m.index)));
      return type ? { start: m.index, end: m.index + m[0].length, type } : null;
    });

    // 12.03.1959 · 12.03.59 · 12/03/1959 · 12-03-1959 (two-digit year only with dots)
    add(/\b(0?[1-9]|[12]\d|3[01])([./-])(0?[1-9]|1[0-2])\2(\d{4}|\d{2})\b(?!\.\d)/g, null, (m) => {
      if (m[4].length === 2 && m[2] !== '.') return null;
      const type = vergangenesDatum(parseInt(m[1], 10), parseInt(m[3], 10), parseInt(m[4], 10), currentYear, strengeDaten && GEBURTS_KONTEXT_RE.test(text.slice(Math.max(0, m.index - 60), m.index)));
      return type ? { start: m.index, end: m.index + m[0].length, type } : null;
    });

    // 1959-03-12
    add(/\b(19\d\d|20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/g, null, (m) => {
      const type = vergangenesDatum(parseInt(m[3], 10), parseInt(m[2], 10), parseInt(m[1], 10), currentYear, strengeDaten && GEBURTS_KONTEXT_RE.test(text.slice(Math.max(0, m.index - 60), m.index)));
      return type ? { start: m.index, end: m.index + m[0].length, type } : null;
    });
  }

  // 10. Known names from entities + dictionary / mandantNamen (O(1) token lookup, skaliert auf 20.000+ Namen)
  const nameIdx = precomputedNameIndex || buildNameIndex([
    ...entities.filter(e => e && e.type === 'NAME').map(e => e.value),
    ...mandantNamen
  ]);
  if (nameIdx.exactTwoLetter.size > 0 || nameIdx.lowerSet.size > 0) {
    /** @type {Array<{ raw: string, start: number, end: number }>} */
    const tokens = [];
    const tokRe = /[\p{L}\p{M}\p{N}]+/gu;
    let tm;
    while ((tm = tokRe.exec(text)) !== null) {
      tokens.push({ raw: tm[0], start: tm.index, end: tm.index + tm[0].length });
    }
    const maxK = Math.min(4, nameIdx.maxTokens);
    for (let i = 0; i < tokens.length; i++) {
      // 10a. Exact 2-letter names ("Li", "Wu", auch NFD)
      if (nameIdx.exactTwoLetter.has(tokens[i].raw)) {
        spans.push({ start: tokens[i].start, end: tokens[i].end, type: 'NAME', isExplicit: true });
      }
      // 10b. 1..maxK adjacent tokens separated only by whitespace/hyphen
      for (let k = 1; k <= maxK && i + k <= tokens.length; k++) {
        let validSep = true;
        for (let j = i; j < i + k - 1; j++) {
          const between = text.slice(tokens[j].end, tokens[j + 1].start);
          if (!/^[\s-]+$/.test(between)) { validSep = false; break; }
        }
        if (!validSep) break;
        const start = tokens[i].start;
        const end = tokens[i + k - 1].end;
        const rawSlice = text.slice(start, end);
        const normLower = rawSlice.replace(/\s+/g, ' ').toLowerCase();
        if (!nameIdx.lowerSet.has(normLower)) continue;
        if (COMMON_WORD_SURNAMES.has(normLower.normalize('NFC'))) {
          const isUpper = /^[A-ZÄÖÜ]/.test(rawSlice.normalize('NFC'));
          const prefix = text.slice(Math.max(0, start - 20), start);
          const hasAnrede = /\b(?:herr|herrn|frau|fräulein|dr|med|prof|dres)\b[.\s]*$/i.test(prefix);
          // Sloppy typing: "koch hat abgesagt." — a lower-case common-word surname opening a sentence is a name.
          const satzAnfang = /(?:^|[.!?\n])\s*$/.test(text.slice(0, start));
          if (!(isUpper || hasAnrede || satzAnfang)) continue;
        }
        spans.push({ start, end, type: 'NAME', isExplicit: true });
      }
    }
  }
  for (const variant of nameIdx.specialVariants) {
    const isCommon = COMMON_WORD_SURNAMES.has(variant.normalize('NFC').toLowerCase());
    const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const varRe = new RegExp(`(?<=^|[^\\p{L}\\p{M}\\p{N}])${escaped}(?=[^\\p{L}\\p{M}\\p{N}]|$)`, 'gui');
    add(varRe, null, (m) => {
      if (isCommon) {
        const isUpper = /^[A-ZÄÖÜ]/.test(m[0]);
        const prefix = text.slice(Math.max(0, m.index - 20), m.index);
        const hasAnrede = /\b(?:herr|herrn|frau|fräulein|dr|med|prof|dres)\b[.\s]*$/i.test(prefix);
        const satzAnfang = /(?:^|[.!?\n])\s*$/.test(text.slice(0, m.index));
        return (isUpper || hasAnrede || satzAnfang) ? { start: m.index, end: m.index + m[0].length, type: 'NAME', isExplicit: true } : null;
      }
      return { start: m.index, end: m.index + m[0].length, type: 'NAME', isExplicit: true };
    });
  }

  // 11. Contextual names: Anrede / Titel + Name
  add(/\b(Herr|Herrn|Frau|Fräulein|Hr\.|Fr\.|Dr\.? med\.?|Dr\.?|Prof\.? Dr\.?|Prof\.?|Dres\.?|Schwester)\s+(\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?(?:\s+\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?)*(?:\s*(?:&|und)\s*(?:\p{Lu}[\p{Ll}\p{M}]+(?:\s+(?:Partner|Kollegen)\b)?|Partner\b|Kollegen\b))?)/gu, 'NAME', (m) => {
    const nameStart = m.index + m[0].indexOf(m[2]);
    return { start: nameStart, end: m.index + m[0].length, type: 'NAME', isContextual: true };
  });

  // Verwandtschaft / Rolle + Name
  add(/\b(?:Tochter|Sohn|Ehemann|Ehefrau|Gatte|Gattin|Mutter|Vater|Bruder|Tante|Onkel|Cousine|Cousin|Schwager|Schwägerin|Nichte|Neffe|Großmutter|Großvater|Oma|Opa|Enkel|Enkelin|Lebensgefährte|Lebensgefährtin|Nachbar|Nachbarin|Pfleger|Pflegerin|Pflegekraft|Schwiegersohn|Schwiegertochter|Betreuer|Betreuerin|Therapeut|Therapeutin|Behandler|Behandlerin|Kollege|Kollegin|Fahrer|Fahrerin|Hausarzt|Hausärztin|Facharzt|Fachärztin|Patient|Patientin|Bewohner|Bewohnerin)\s+(?:(?:Herr|Herrn|Frau|Dr\.|Dr\. med\.)\s+)?(\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)?)\b/gu, null, (m) => {
    const namePart = m[1];
    const idx = m.index + m[0].lastIndexOf(namePart);
    return { start: idx, end: idx + namePart.length, type: 'NAME', isContextual: true };
  });

  // Klingel / c/o + Name
  add(/(?:\bKlingel|\bc\/o|\bz\.\s?Hd\.)\s+(\p{Lu}[\p{Ll}\p{M}]+(?:\s+\p{Lu}[\p{Ll}\p{M}]+)?)/gu, null, (m) => {
    const idx = m.index + m[0].lastIndexOf(m[1]);
    return { start: idx, end: idx + m[1].length, type: 'NAME', isContextual: true };
  });

  // Hausbesuch + place ("Hausbesuch Siegburg Kaldauen")
  add(/\bHausbesuch(?:\s+in)?\s+([A-ZÄÖÜ][\p{L}]+(?:-[A-ZÄÖÜ][\p{L}]+)*)(\s+[A-ZÄÖÜ][\p{L}]+)?/gu, null, (m) => {
    if (KALENDER_WORTE.has(m[1].toLowerCase())) return null;
    const second = m[2] && !KALENDER_WORTE.has(m[2].trim().toLowerCase()) ? m[2] : '';
    const idx = m.index + m[0].indexOf(m[1]);
    return { start: idx, end: idx + m[1].length + second.length, type: 'LOCATION' };
  });

  // Familie + Name
  add(/\bFamilie\s+(\p{Lu}[\p{Ll}\p{M}]+)\b/gu, null, (m) => {
    const fName = m[1];
    const idx = m.index + m[0].lastIndexOf(fName);
    return { start: idx, end: idx + fName.length, type: 'NAME', isContextual: true };
  });

  // Genitiv-Name ohne Artikel (ohne Funktionswörter wie "Falls Sie", "Bereits am", "Montags Vormittag")
  add(/(?<=^|[.!?]\s+|[;:,]\s+)([A-ZÄÖÜ][a-zäöüß]+)s\s+([A-ZÄÖÜ][a-zäöüß]+)/gu, null, (m) => {
    const genName = m[1] + 's';
    if (GENITIV_KEIN_NAME.has(genName.toLowerCase())) return null;
    if (GENITIV_FOLGE_PRONOMEN.has(m[2].toLowerCase())) return null;
    return { start: m.index, end: m.index + genName.length, type: 'NAME', isContextual: true };
  });

  // 11b. Selbstvorstellungen, Grußformel-Signaturen und persönliche Anreden (B2, ReDoS-frei, strikt einzeilig [ \t]+)
  // Schneidet gültigen Namenspräfix vor Stoppwörtern ab; schützt generische Praxis-Signaturen ("Ihr Praxisteam", "Empfangsteam").
  add(/\b(?:[Ii]ch[ \t]+(?:heiße|heisse)|[Mm]ein[ \t]+[Nn]ame[ \t]+ist|[Hh]ier[ \t]+(?:spricht|schreibt)|[Ee]s[ \t]+schreibt)[ \t]+(?:(?:Herr|Frau|Dr\.?(?:[ \t]+med\.?)?|Prof\.?)[ \t]+)?(\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?(?:[ \t]+\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?){0,2})/gu, null, (m) => {
    const kept = extrahierePersonennamePraefix(m[1], 1);
    if (!kept) return null;
    const idx = m.index + m[0].indexOf(m[1]);
    return { start: idx, end: idx + kept.length, type: 'NAME', isContextual: true };
  });

  add(/\b[Ii]ch[ \t]+bin[ \t]+(?:(?:Herr|Frau|Dr\.?(?:[ \t]+med\.?)?|Prof\.?)[ \t]+)?(\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?[ \t]+\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?(?:[ \t]+\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?)?)/gu, null, (m) => {
    const kept = extrahierePersonennamePraefix(m[1], 2);
    if (!kept) return null;
    const idx = m.index + m[0].indexOf(m[1]);
    return { start: idx, end: idx + kept.length, type: 'NAME', isContextual: true };
  });

  add(/(?:Mit[ \t]+freundlichen[ \t]+(?:Grüßen|Gruessen)|Freundliche[ \t]+(?:Grüße|Gruesse)|Viele[ \t]+(?:Grüße|Gruesse)|Liebe[ \t]+(?:Grüße|Gruesse)|Herzliche[ \t]+(?:Grüße|Gruesse)|Beste[ \t]+(?:Grüße|Gruesse)|Schöne[ \t]+(?:Grüße|Gruesse)|Schoene[ \t]+(?:Grüße|Gruesse)|Freundlichen[ \t]+(?:Gruß|Gruss)|Mit[ \t]+besten[ \t]+(?:Grüßen|Gruessen)|Mit[ \t]+herzlichen[ \t]+(?:Grüßen|Gruessen)|Mit[ \t]+lieben[ \t]+(?:Grüßen|Gruessen)|Danke[ \t]+und[ \t]+(?:Grüße|Gruesse)|Vielen[ \t]+Dank[ \t]+und[ \t]+(?:Grüße|Gruesse)|\bLG|\bVG|\bMFG|\bMfG|\bGrüße|\bGruesse|\bGruß|\bGruss)[,!]?[ \t]*(?:\r?\n[ \t]*){1,2}(?:(?:Herr|Frau|Dr\.?(?:[ \t]+med\.?)?|Prof\.?)[ \t]+)?(\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?(?:[ \t]+\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?){0,2})(?=[ \t]*(?:\r?\n|$|[,;()]))/gu, null, (m) => {
    const kept = extrahierePersonennamePraefix(m[1], 1);
    if (!kept) return null;
    const idx = m.index + m[0].indexOf(m[1]);
    return { start: idx, end: idx + kept.length, type: 'NAME', isContextual: true };
  });

  add(/(?:^|\n)[ \t]*(?:Hallo|Hi|Guten[ \t]+(?:Tag|Morgen|Abend)|Liebe[rn]?|Moin)[ \t]+(\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?(?:[ \t]+\p{Lu}[\p{Ll}\p{M}]+(?:-\p{Lu}[\p{Ll}\p{M}]+)?)?)(?=[ \t]*[,!])/gu, null, (m) => {
    const kept = extrahierePersonennamePraefix(m[1], 1);
    if (!kept) return null;
    const idx = m.index + m[0].indexOf(m[1]);
    return { start: idx, end: idx + kept.length, type: 'NAME', isContextual: true };
  });

  // 11c. ICD-10-Codes (inkl. Kapitel U: U07.1, U09.9, U50.x, U80.0 und doppelter Zusatzkennzeichen) und Krankenkassen (GKV + PKV)
  if (maskDiagnoseUndKasse) {
    // ICD-10-GM mit Dezimalstelle (z. B. M54.5, E11.90G, L60.0 G R, U07.1)
    add(/\b[A-Z]\d{2}\.\d{1,2}(?:[ \t]*[GLRBVZA]){0,2}\b/g, 'ICD');
    // 3-stellige ICD-10-GM-Codes mit explizitem Diagnose-/ICD-Kontext (z. B. "ICD-10: I10", "ICD-10: U07", "Diagnose M54 G")
    add(/\b(?:ICD(?:-?10)?(?:-GM)?|Diagnose|Diagnosen|Befund|V\.?\s?a\.?|Z\.?\s?n\.?)[ \t]*:?[ \t]*([A-Z]\d{2}(?:[ \t]*[GLRBVZA]){0,2})\b/gi, null, (m) => {
      const code = m[1];
      if (!/^[A-Z]\d{2}(?:[ \t]*[GLRBVZA]){0,2}$/.test(code)) return null;
      const idx = m.index + m[0].lastIndexOf(code);
      return { start: idx, end: idx + code.length, type: 'ICD' };
    });

    // GKV + PKV (ausgeschriebene Namen, case-insensitive)
    add(/\b(?:AOK(?:\s+(?:Rheinland\/Hamburg|Rheinland-Pfalz\/Saarland|Baden-Württemberg|Bremen\/Bremerhaven|Sachsen-Anhalt|Niedersachsen|NordWest|Nordost|Bayern|Hessen|Plus|Rheinland|Die\s+Gesundheitskasse))?|Barmer(?:\s+GEK)?|Techniker\s+Krankenkasse|DAK-Gesundheit|IKK\s+(?:classic|gesund\s+plus|Südwest|Brandenburg\s+und\s+Berlin)|Knappschaft(?:-Bahn-See)?|Viactiv|Pronova\s+BKK|Audi\s+BKK|Bahn-BKK|Mobil\s+Krankenkasse|BIG\s+direkt\s+gesund|Bergische\s+Krankenkasse|Heimat\s+Krankenkasse|Handelskrankenkasse|Hanseatische\s+Krankenkasse|Siemens-Betriebskrankenkasse|Debeka|Allianz(?:\s+Private\s+Krankenversicherung)?|Signal\s+Iduna|Barmenia|HUK-COBURG|Continentale|Hallesche|Gothaer|Generali|HanseMerkur|Landeskrankenhilfe|Süddeutsche\s+Krankenversicherung|Universa|Nürnberger\s+Krankenversicherung|Postbeamtenkrankenkasse|Beihilfe|Heilfürsorge|Berufsgenossenschaft|Unfallkasse)\b/gi, 'INSURER');

    // GKV + PKV (Kurzkürzel, streng case-sensitive gegen Treffer auf normale Kleinwörter)
    add(/\b(?:TK|DAK|IKK|BKK(?:\s+(?:VBU|Mobil|mkk|Firmus|ProVita|Linde|Gildemeister|VerbundPlus|24))?|KKH|hkk|HEK|SBK|SVLFG|DKV|AXA|HUK|LVM|LKH|SDK|ARAG|PBeaKK|KVB|VBG|BGW|BG\s+Bau)\b/g, 'INSURER');
  }

  // Locality only with explicit identity/ residence context, never arbitrary capitalized nouns.
  add(/\b(?:aus|in|wohnhaft\s+in|Wohnort\s*:)\s+([A-ZÄÖÜ][\p{L}]+(?:-[A-ZÄÖÜ][\p{L}]+)*)/gu, null, (m) => {
    const prefix = text.slice(Math.max(0, m.index - 100), m.index);
    if (/^(?:aus|in)\s/.test(m[0]) && !/(?:\bDr\.|\b(?:Herr|Herrn|Frau|Hausarzt|Hausärztin|Facharzt|Fachärztin|Patient|Patientin|Bewohner|Bewohnerin|Ehefrau|Ehemann|wohnt|Wohnung|Hausbesuch|Adresse|Anschrift)\b|(?:[Ss]tr\.?|[Ss]tra(?:ß|ss)e|weg|platz|allee|gasse|ring)\s+\d)/.test(prefix)) return null;
    const location = m[1];
    if (/^in\s/.test(m[0]) && IN_WENDUNG_KEIN_ORT.has(location)) return null;
    if (/^(?:Ihr|Ihre|Ihrer|Ihrem|Ihren|Unser|Unsere|Unserer|Unserem|Unseren|Der|Die|Das|Den|Dem|Ein|Eine|Einer|Einem|Einen)$/i.test(location)) return null;
    return { start: m.index + m[0].lastIndexOf(location), end: m.index + m[0].length, type: 'LOCATION' };
  });

  // 12. Other explicit entities (non-NAME)
  for (const ent of entities) {
    if (!ent || !ent.value || ent.type === 'NAME') continue;
    const vStr = String(ent.value).trim();
    if (vStr.length < 2) continue;
    add(new RegExp(vStr.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (ent.type || 'PII').toUpperCase(), (m) => {
      return { start: m.index, end: m.index + m[0].length, type: (ent.type || 'PII').toUpperCase(), isExplicit: true };
    });
  }

  return spans;
}

/**
 * @param {PiiSpan[]} spans
 * @param {ProtectedSpan[]} protectedSpans
 * @returns {PiiSpan[]}
 */
function resolveSpans(spans, protectedSpans) {
  // Explicit local identity wins over clinical heuristics; trusted generated tokens remain opaque.
  /** @param {number} s @param {number} e */
  const isProtected = (s, e) => protectedSpans.some(p => Math.max(s, p.start) < Math.min(e, p.end));

  const valid = spans.filter(s => !protectedSpans.some(p => p.trusted && Math.max(s.start, p.start) < Math.min(s.end, p.end)) && (s.isExplicit || !isProtected(s.start, s.end)));

  // Sort: explicit entities first if overlapping, then start position, then length
  valid.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.isExplicit && !b.isExplicit) return -1;
    if (!a.isExplicit && b.isExplicit) return 1;
    return (b.end - b.start) - (a.end - a.start);
  });

  // Keep previously unknown name parts when a contextual full name overlaps known surname.
  const explicitSpans = valid.filter(s => s.isExplicit);
  const nonOverlapping = valid.flatMap(s => {
    if (s.isExplicit || !s.isContextual) return [s];
    let pieces = [{ ...s }];
    for (const exp of explicitSpans) {
      pieces = pieces.flatMap(piece => {
        if (Math.max(piece.start, exp.start) >= Math.min(piece.end, exp.end)) return [piece];
        const out = [];
        if (piece.start < exp.start) out.push({ ...piece, end: exp.start });
        if (piece.end > exp.end) out.push({ ...piece, start: exp.end });
        return out;
      });
    }
    return pieces;
  }).sort((a, b) => a.start - b.start || Number(b.isExplicit) - Number(a.isExplicit) || (b.end - b.start) - (a.end - a.start));

  const resolved = [];
  let lastEnd = 0;
  for (const span of nonOverlapping) {
    if (span.start >= lastEnd) {
      resolved.push(span);
      lastEnd = span.end;
    } else if (span.end > lastEnd) {
      // A longer finding that starts inside an earlier one keeps its tail:
      // "Gemeinschaftspraxis Dres. Meurer" must not leave "& Schultze" readable.
      resolved.push({ ...span, start: lastEnd });
      lastEnd = span.end;
    }
  }
  return resolved;
}

/**
 * Residual scanner (scanneReste) according to v2 rules.
 * Scans masked text for unmasked sensitive fragments.
 * @param {string} maskedText
 * @param {string[]} [mandantNamen=[]]
 * @returns {ResteBefund[]}
 */
export function scanneReste(maskedText, mandantNamen = []) {
  if (!maskedText || typeof maskedText !== 'string') return [];
  maskedText = bereinigeUnsichtbares(maskedText); // "1234<U+200B>5678" is still an eight-digit run
  /** @type {ResteBefund[]} */
  const befunde = [];
  const clean = maskedText.replace(/⟦[A-Za-z0-9_]+⟧|<<[A-Za-z0-9_]+>>/g, ' ');

  const anredeRestRe = /\b(?:Herr|Herrn|Frau|Fräulein|Dr\.?|Dr\.? med\.?|Prof\.?|Dres\.?)\s+([A-ZÄÖÜ][a-zäöüß]+)/gu;
  let am;
  while ((am = anredeRestRe.exec(maskedText)) !== null) {
    befunde.push({ art: 'ANREDE_REST', text: am[0], ausschnitt: maskSnippet(am[0]) });
  }

  const digitRe = /\b\d{7,}\b/g;
  let dm;
  while ((dm = digitRe.exec(clean)) !== null) {
    befunde.push({ art: 'ZIFFERNFOLGE', text: dm[0], ausschnitt: maskSnippet(dm[0]) });
  }

  if (/@/.test(clean)) {
    const at = clean.match(/\S+@\S+/);
    befunde.push({ art: 'EMAIL_REST', text: at ? at[0] : '@', ausschnitt: maskSnippet(at ? at[0] : '@') });
  }

  const plzRe = /\b\d{5}\s+[A-ZÄÖÜ][a-zäöüß]+/gu;
  let pm;
  while ((pm = plzRe.exec(clean)) !== null) {
    befunde.push({ art: 'PLZ_REST', text: pm[0], ausschnitt: maskSnippet(pm[0]) });
  }

  const rareAgeContext = /\b(?:9\d|1\d{2})[-\s]*(?:jährige[rns]?|Jahre\s+alt)\b/iu;
  if (rareAgeContext.test(clean) && /\b(?:Patient|Patientin|Bewohner|Bewohnerin)\b/iu.test(clean) && /\b(?:aus|wohnhaft|Wohnort)\b/iu.test(clean)) {
    befunde.push({ art: 'QUASI_REIDENTIFIKATION', text: '', ausschnitt: '[REDACTED]' });
  }

  const tokens = clean.split(/[^\p{L}\p{N}]+/u).filter(t => t.length >= 5);
  /** @type {Set<string>} */
  const exactNameParts = new Set();
  /** @type {Map<string, string[]>} */
  const byPrefix2 = new Map();
  /** @type {Map<string, string[]>} */
  const bySuffix2 = new Map();

  for (const n of mandantNamen) {
    if (!n) continue;
    for (const p of n.split(/[\s\-_/.]+/)) {
      const low = p.toLowerCase();
      if (low.length >= 5 && !NAME_STOP_WORDS.has(low) && !exactNameParts.has(low)) {
        exactNameParts.add(low);
        const p2 = low.slice(0, 2);
        const s2 = low.slice(-2);
        let pArr = byPrefix2.get(p2);
        if (!pArr) { pArr = []; byPrefix2.set(p2, pArr); }
        pArr.push(low);
        let sArr = bySuffix2.get(s2);
        if (!sArr) { sArr = []; bySuffix2.set(s2, sArr); }
        sArr.push(low);
      }
    }
  }

  for (const tok of tokens) {
    const tokLower = tok.toLowerCase();
    // Exakter Mandantenname (dist === 0) wird IMMER gemeldet (auch wenn er wie "Kunde" im Alltag vorkommt).
    if (exactNameParts.has(tokLower)) {
      befunde.push({ art: 'FUZZY_NAME_REST', text: tok, ausschnitt: maskSnippet(tok), genau: true });
      continue;
    }
    // Unscharfe 1-Edit-Treffer (dist === 1) werden auf normalem Praxisvokabular ("Kunden", "dieser", "Termine") nicht ausgelöst.
    if (ALLTAGSWORT_KEIN_FUZZY_REST.has(tokLower)) continue;
    // Mathematisch exakte Reduktion für len >= 5 und Levenshtein <= 1:
    // Mindestens die ersten 2 ODER die letzten 2 Zeichen müssen identisch sein.
    const candidatesP = byPrefix2.get(tokLower.slice(0, 2)) || [];
    const candidatesS = bySuffix2.get(tokLower.slice(-2)) || [];
    let matched = false;
    for (let i = 0; i < candidatesP.length; i++) {
      if (levenshteinDist(tokLower, candidatesP[i]) <= 1) { matched = true; break; }
    }
    if (!matched) {
      for (let i = 0; i < candidatesS.length; i++) {
        if (levenshteinDist(tokLower, candidatesS[i]) <= 1) { matched = true; break; }
      }
    }
    if (matched) {
      befunde.push({ art: 'FUZZY_NAME_REST', text: tok, ausschnitt: maskSnippet(tok) });
    }
  }

  return befunde;
}

/**
 * @param {string} text
 * @param {Map<string, string> | Record<string, string>} knownMap
 * @returns {string}
 */
export function unmaskStreng(text, knownMap) {
  if (typeof text !== 'string' || !text) return text;
  const isMap = knownMap instanceof Map;
  /** @param {string} k */
  const has = (k) => isMap ? knownMap.has(k) : Object.prototype.hasOwnProperty.call(knownMap, k);
  /** @param {string} k */
  const get = (k) => /** @type {string} */ (isMap ? knownMap.get(k) : knownMap[k]);

  const matches = text.match(/⟦[A-Za-z0-9_]+⟧|<<[A-Za-z0-9_]+>>/g) || [];
  for (const m of matches) {
    if (!has(m)) {
      /** @type {Error & { code?: string, status?: number }} */
      const err = new Error(`Unbekannter oder ungültiger Platzhalter in Modellantwort entdeckt: ${m}`);
      err.code = 'KI_UNBEKANNTER_PLATZHALTER';
      err.status = 502;
      throw err;
    }
  }

  return text.replace(/⟦[A-Za-z0-9_]+⟧|<<[A-Za-z0-9_]+>>/g, (m) => has(m) ? get(m) : m);
}

/**
 * @template T
 * @param {T} val
 * @param {(s: string) => string} unmaskFn
 * @returns {T}
 */
export function unmaskValues(val, unmaskFn) {
  if (typeof val === 'string') {
    return /** @type {T} */ (/** @type {unknown} */ (unmaskFn(val)));
  }
  if (Array.isArray(val)) {
    return /** @type {T} */ (/** @type {unknown} */ (val.map(item => unmaskValues(item, unmaskFn))));
  }
  if (val !== null && typeof val === 'object') {
    const out = Object.create(null);
    const obj = /** @type {Record<string, unknown>} */ (val);
    for (const k of Object.keys(obj)) {
      out[k] = unmaskValues(obj[k], unmaskFn);
    }
    return out;
  }
  return val;
}

/** Regel -> Kurzname fürs Protokoll. Unbekanntes heißt KONTAKT. @type {Record<string, string>} */
const SCAN_ART = Object.freeze({
  EMAIL: 'EMAIL', EMAIL_REST: 'EMAIL',
  PHONE: 'NUMMER', NUMBER: 'NUMMER', ZIFFERNFOLGE: 'NUMMER',
  ADDRESS: 'ADRESSE', LOCATION: 'ADRESSE', PLZ_REST: 'ADRESSE',
  ANREDE_REST: 'ANREDE'
});

/**
 * @param {string} text
 * @param {Map<string, string> | Record<string, string>} [knownMap=new Map()]
 * @param {{ dictionary?: string[], nameIndex?: NameIndex | null }} [opts={}]
 * @returns {{ safe: boolean, violations: string[], arten: string[] }} arten: welche Regel anschlug (EMAIL, NUMMER, ADRESSE, KONTAKT, NAME, ANREDE, AEHNLICH), nie der Text
 */
export function scanOutputPII(text, knownMap = new Map(), { dictionary = [], nameIndex = null } = {}) {
  /** @type {string[]} */
  const violations = [];
  /** @type {string[]} */
  const arten = [];
  if (typeof text !== 'string') return { safe: true, violations, arten };
  const entries = knownMap instanceof Map ? [...knownMap.entries()] : Object.entries(knownMap);
  /** @param {string} key */
  const has = key => knownMap instanceof Map ? knownMap.has(key) : Object.hasOwn(knownMap, key);
  const tokens = text.match(/⟦[^⟧\r\n]*⟧|<<[^>\r\n]*>>/g) || [];
  for (const token of tokens) if (!/^⟦[A-Z_]+_[a-f0-9]{32}_[1-9][0-9]*⟧$/.test(token) || !has(token)) violations.push('Unbekannter Platzhalter');
  const clean = text.replace(/⟦[^⟧\r\n]*⟧|<<[^>\r\n]*>>/g, ' ');
  if (/\b[A-Za-z]\d{9}\b/.test(clean)) { violations.push('KVNR'); arten.push('KONTAKT'); }
  if (/[⟦⟧]|<<|>>/.test(clean)) violations.push('MALFORMED_PLACEHOLDER');
  const stellen = findPiiSpans(clean, [], dictionary, true, null, false, false, nameIndex);
  const reste = scanneReste(clean, dictionary);
  if (stellen.length > 0 || reste.length > 0) violations.push('RAW_PII');
  for (const s of stellen) arten.push(s.type !== 'NAME' ? SCAN_ART[s.type] || 'KONTAKT' : s.isContextual ? 'ANREDE' : 'NAME');
  for (const b of reste) arten.push(b.art === 'FUZZY_NAME_REST' ? (b.genau ? 'NAME' : 'AEHNLICH') : SCAN_ART[b.art] || 'KONTAKT');

  // O(1)-Lookup für einfache Wörterbuchwerte (skaliert auf 20.000+ Namen) + Regex-Fallback für Sonderzeichenwerte (E-Mail, Telefon etc.)
  /** @type {Set<string>} */
  const simpleKnownLower = new Set();
  /** @type {string[]} */
  const specialKnown = [];
  let maxKnownToks = 1;
  for (const value of [...dictionary, ...entries.map(([, v]) => v)]) {
    if (typeof value !== 'string' || value.length < 2) continue;
    if (SIMPLE_NAME_VARIANT_RE.test(value)) {
      const norm = value.replace(/\s+/g, ' ').toLowerCase();
      const tc = norm.split(/[\s-]+/).length;
      if (tc <= 4) {
        simpleKnownLower.add(norm);
        simpleKnownLower.add(norm.normalize('NFC'));
        simpleKnownLower.add(norm.normalize('NFD'));
        if (tc > maxKnownToks) maxKnownToks = tc;
        continue;
      }
    }
    specialKnown.push(value);
  }
  if (simpleKnownLower.size > 0) {
    /** @type {Array<{ start: number, end: number }>} */
    const cleanToks = [];
    const tokRe = /[\p{L}\p{M}\p{N}]+/gu;
    let m;
    while ((m = tokRe.exec(clean)) !== null) {
      cleanToks.push({ start: m.index, end: m.index + m[0].length });
    }
    let hitKnown = false;
    for (let i = 0; i < cleanToks.length && !hitKnown; i++) {
      for (let k = 1; k <= maxKnownToks && i + k <= cleanToks.length; k++) {
        let validSep = true;
        for (let j = i; j < i + k - 1; j++) {
          if (!/^[\s-]+$/.test(clean.slice(cleanToks[j].end, cleanToks[j + 1].start))) { validSep = false; break; }
        }
        if (!validSep) break;
        const sliceLower = clean.slice(cleanToks[i].start, cleanToks[i + k - 1].end).replace(/\s+/g, ' ').toLowerCase();
        if (simpleKnownLower.has(sliceLower)) {
          violations.push('RAW_KNOWN_VALUE');
          arten.push('NAME');
          hitKnown = true;
          break;
        }
      }
    }
  }
  for (const value of specialKnown) {
    const escape = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp('(?<![\\p{L}\\p{M}\\p{N}])' + escape + '(?![\\p{L}\\p{M}\\p{N}])', 'iu').test(clean)) {
      violations.push('RAW_KNOWN_VALUE');
      arten.push('NAME');
      break;
    }
  }
  return { safe: violations.length === 0, violations: [...new Set(violations)], arten: [...new Set(arten)] };
}

// Unify context
/**
 * @param {MaskOptions} [opts={}]
 * @returns {MaskingContext}
 */
export function createMaskingContext(opts = {}) {
  const nonce = opts.nonce || crypto.randomBytes(16).toString('hex');
  /** @type {Record<string, string>} */
  const sharedMap = Object.create(null);
  /** @type {Record<string, string>} */
  const sharedReverse = Object.create(null);
  /** @type {Record<string, number>} */
  const counters = Object.create(null);

  /**
   * @param {string} type
   * @param {string} original
   * @returns {string}
   */
  const allocate = (type, original) => {
    if (sharedReverse[original]) return sharedReverse[original];
    counters[type] = (counters[type] || 0) + 1;
    const placeholder = `⟦${type}_${nonce}_${counters[type]}⟧`;
    sharedMap[placeholder] = original;
    sharedReverse[original] = placeholder;
    return placeholder;
  };

  const entities = opts.entities || [];
  const mandantNamen = opts.mandantNamen || [];
  const dictionary = opts.dictionary || [];
  const maskDiagnoseUndKasse = opts.maskDiagnoseUndKasse === true;

  /** @type {NameIndex | null} */
  let cachedNameIndex = null;
  let cachedEntityCount = -1;
  let cachedDictCount = -1;
  const getNameIndex = () => {
    const curDict = mandantNamen.length + dictionary.length;
    if (!cachedNameIndex || cachedEntityCount !== entities.length || cachedDictCount !== curDict) {
      cachedNameIndex = buildNameIndex([
        ...entities.filter(e => e && e.type === 'NAME').map(e => e.value),
        ...mandantNamen,
        ...dictionary
      ]);
      cachedEntityCount = entities.length;
      cachedDictCount = curDict;
    }
    return cachedNameIndex;
  };

  const clear = () => {
    for (const key in sharedMap) delete sharedMap[key];
    for (const key in sharedReverse) delete sharedReverse[key];
    for (const key in counters) delete counters[key];
    cachedNameIndex = null;
  };

  /** @param {string} s */
  const unmaskStrengFn = (s) => unmaskStreng(s, sharedMap);
  /**
   * @param {string} s
   * @param {{ strict?: boolean }} [unmaskOpts={}]
   * @returns {string}
   */
  const unmask = (s, unmaskOpts = {}) => {
    if (typeof s !== 'string' || !s) return s;
    if (opts.strict || unmaskOpts?.strict) {
      return unmaskStreng(s, sharedMap);
    }
    let out = s;
    const placeholders = Object.keys(sharedMap).sort((a, b) => b.length - a.length);
    for (const p of placeholders) {
      out = out.split(p).join(sharedMap[p]);
    }
    return out;
  };

  return { allocate, map: sharedMap, nonce, clear, unmask, unmaskStreng: unmaskStrengFn, entities, mandantNamen, dictionary, preserveAppointments: opts.preserveAppointments !== false, maskDiagnoseUndKasse, getNameIndex };
}

/**
 * @param {string} text
 * @param {MaskOptions} [opts={}]
 */
export function maskPII(text, opts = {}) {
  const ctx = opts.ctx || createMaskingContext(opts);
  const { allocate, map, nonce, unmask, unmaskStreng, entities, mandantNamen, dictionary, preserveAppointments } = ctx;
  const maskDiagnoseUndKasse = opts.maskDiagnoseUndKasse !== undefined ? !!opts.maskDiagnoseUndKasse : !!ctx.maskDiagnoseUndKasse;
  if (typeof text !== 'string' || !text) {
    return { masked: text || '', map, unmask, unmaskStreng, nonce, befunde: /** @type {ResteBefund[]} */ ([]) };
  }

  const allMandantNamen = [...mandantNamen, ...dictionary];
  const nameIndex = ctx.getNameIndex ? ctx.getNameIndex() : null;
  const masked = maskiereText(text, { allocate, map, entities, namen: allMandantNamen, preserveAppointments, strengeDaten: opts.strengeDaten !== false, ignoreProtected: !!opts.ignoreProtected, maskDiagnoseUndKasse, nameIndex });

  const allNames = [
    ...entities.filter(e => e && e.type === 'NAME').map(e => e.value),
    ...allMandantNamen
  ];
  const befunde = scanneReste(masked, allNames);

  return { masked, map, unmask, unmaskStreng, nonce, befunde };
}

/**
 * @template {Array<{ role?: string, content?: unknown }>} T
 * @param {T} messages
 * @param {MaskOptions} [opts={}]
 */
export function maskMessages(messages, opts = {}) {
  const ctx = opts.ctx || createMaskingContext(opts);
  const { allocate, map: sharedMap, nonce, unmask, unmaskStreng, entities, mandantNamen, dictionary, preserveAppointments } = ctx;
  const maskDiagnoseUndKasse = opts.maskDiagnoseUndKasse !== undefined ? !!opts.maskDiagnoseUndKasse : !!ctx.maskDiagnoseUndKasse;
  if (!Array.isArray(messages)) {
    return { messages, map: sharedMap, unmask, unmaskStreng, nonce, befunde: /** @type {ResteBefund[]} */ ([]) };
  }

  const allMandantNamen = [...mandantNamen, ...dictionary];
  const nameIndex = ctx.getNameIndex ? ctx.getNameIndex() : null;

  /** @param {string} text */
  const maskOneText = (text) => {
    if (typeof text !== 'string' || !text) return text;
    // Structured prompt pass: recent past dates stay (see vergangenesDatum).
    return maskiereText(text, { allocate, map: sharedMap, entities, namen: allMandantNamen, preserveAppointments, strengeDaten: false, ignoreProtected: false, maskDiagnoseUndKasse, nameIndex });
  };

  const maskedMessages = /** @type {T} */ (messages.map(m => {
    if (!m || typeof m !== 'object') return m;
    if (typeof m.content === 'string') {
      return { ...m, content: maskOneText(m.content) };
    }
    if (Array.isArray(m.content)) {
      return {
        ...m,
        content: m.content.map((/** @type {{ type?: string, text?: unknown }} */ part) =>
          part && part.type === 'text' && typeof part.text === 'string'
            ? { ...part, text: maskOneText(part.text) }
            : part
        )
      };
    }
    return m;
  }));

  const allNames = [
    ...entities.filter(e => e && e.type === 'NAME').map(e => e.value),
    ...allMandantNamen
  ];
  const allMaskedText = maskedMessages
    .map(m => typeof m.content === 'string' ? m.content : '')
    .join('\\n');
  const befunde = scanneReste(allMaskedText, allNames);

  return { messages: maskedMessages, map: sharedMap, unmask, unmaskStreng, nonce, befunde };
}

/**
 * @param {Array<{
 *   name?: string,
 *   contact_name?: string,
 *   first_name?: string,
 *   last_name?: string,
 *   email?: string,
 *   phone?: string,
 *   geburtsdatum?: string,
 *   kvnr?: string,
 *   company?: string
 * }>} [contacts=[]]
 * @returns {PiiEntity[]}
 */
export function entitiesFromContacts(contacts = []) {
  const out = [];
  for (const c of contacts || []) {
    if (!c || typeof c !== 'object') continue;
    const fullName = c.name || c.contact_name ||
      [c.first_name, c.last_name].filter(Boolean).join(' ').trim();
    if (fullName && fullName.length >= 2) out.push({ value: fullName, type: 'NAME' });
    if (c.email) out.push({ value: String(c.email).trim(), type: 'EMAIL' });
    if (c.phone) out.push({ value: String(c.phone).trim(), type: 'PHONE' });
    if (c.geburtsdatum) out.push({ value: String(c.geburtsdatum).trim(), type: 'DOB' });
    if (c.kvnr) out.push({ value: String(c.kvnr).trim(), type: 'KVNR' });
    if (c.company) out.push({ value: String(c.company).trim(), type: 'ORGANIZATION' });
  }
  return out;
}
