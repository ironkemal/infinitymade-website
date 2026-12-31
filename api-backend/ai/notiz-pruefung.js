/**
 * notiz-pruefung.js — prüft ohne KI, ob eine sprachlich überarbeitete Notiz noch dasselbe sagt (27.12.2026).
 *
 * Warum: das Modell könnte links/rechts, eine Verneinung oder eine Zahl ändern (guvenlik S-109 Z6, legal-de).
 * Zwei Prüfungen, beide müssen bestehen — im Zweifel wird der Vorschlag verworfen, nie repariert:
 * 1. Kritische Angaben (Zahl, Einheit, Seite, Lage, Verneinung, Gegensatzpaare) in gleicher Anzahl und Reihenfolge.
 * 2. Kein Inhaltswort neu, keines weg; erlaubt sind nur Rechtschreibung, Beugung, Zusammen-/Getrenntschreibung.
 * Grenze: ähnlich geschriebene Wörter mit anderer Bedeutung können durchrutschen → die Oberfläche markiert jede Änderung.
 */

/** Dürfen ergänzt oder weggelassen werden. Bewusst ohne vor/nach/oder/war/wurde/er/sie: die ändern den Sinn. */
export const FUNKTIONSWOERTER = new Set(('der die das den dem des ein eine einer einem einen eines und ist sind hat haben es sich dass '
  + 'im in am an auf bei beim mit zu zur zum von vom').split(' '));
/** Dürfen nur weggelassen werden (gesprochene Füllwörter). */
export const FUELLWOERTER = new Set('aeh aehm aehh hm hmm also halt sozusagen'.split(' '));

const EINHEITEN = new Map(Object.entries({
  '%': '%', prozent: '%', '°': 'grad', grad: 'grad', mg: 'mg', g: 'g', kg: 'kg', ml: 'ml', l: 'l', mm: 'mm', cm: 'cm', m: 'm',
  min: 'min', minute: 'min', minuten: 'min', std: 'std', stunde: 'std', stunden: 'std', tag: 'tag', tage: 'tag', tagen: 'tag',
  woche: 'woche', wochen: 'woche', monat: 'monat', monate: 'monat', monaten: 'monat', jahr: 'jahr', jahre: 'jahr', jahren: 'jahr',
  sek: 'sek', sekunde: 'sek', sekunden: 'sek', mikrogramm: 'mikrogramm', milligramm: 'mg', gramm: 'g', kilogramm: 'kg',
  milliliter: 'ml', liter: 'l', millimeter: 'mm', zentimeter: 'cm', meter: 'm', kilometer: 'km', km: 'km',
  x: 'mal', mal: 'mal'
}));
/** Ohne Zahl davor zählt auch die Mehrzahl: „seit Wochen“ ist nicht „seit einer Woche“. */
const RE_MEHRZAHL = /(?:en|tage|monate|jahre)$/;
const ZAHL = '(?:ein|eins|zwei|drei|vier|fuenf|sechs|sieben|acht|neun|zehn|elf|zwoelf)';
const RE_ZAHLWORT = new RegExp(`^(?:eins|zwei|drei|vier|fuenf|sechs|sieben|acht|neun|zehn|elf|zwoelf|${ZAHL}mal|(?:drei|vier|fuenf|sech|sieb|acht|neun)zehn|(?:${ZAHL}und)?(?:zwanzig|dreissig|vierzig|fuenfzig|sechzig|siebzig|achtzig|neunzig)|(?:${ZAHL})?(?:hundert|tausend)|halb(?:e|en|er|es)?|doppelt(?:e|en|er|es)?)$`);
const RE_ORDNUNG = /^(erst|zweit|dritt|viert|fuenft|sechst|siebt|acht|neunt|zehnt)(?:e|en|er|es|em)$/;

/** Erstes Muster gewinnt. @type {Array<[string, RegExp]>} */
const MARKEN = [
  ['BEIDSEITS', /^(?:beidseit\w*|beiderseit\w*|bds|bilateral\w*)$/],
  ['LINKS', /^(?:links\w*|linke[nrsm]?|li)$/],
  ['RECHTS', /^(?:rechts\w*|rechte[nrsm]?|re)$/],
  ['NICHT', /^(?:nichts?|kein\w*|ohne|nie|niemals|weder|nirgends|negativ\w*|fehl(?:t|en|end\w*))$/],
  ['FREI', /^\w{3,}(?:frei|los)(?:e|en|er|es|em)?$/],
  ['POSITIV', /^positiv\w*$/],
  ['UN', /^un(?!d$|s$|ser|ter|guis|gef|gue?i|i|ten$)\w{3,}$/],
  ['HYPER', /^hyper/], ['HYPO', /^hypo/], ['ABDUK', /^abdu[kz]/], ['ADDUK', /^addu[kz]/],
  ['FLEX', /flexion|flektier/], ['EXTENS', /extension|extendier/], ['INNEN', /^innen/], ['AUSSEN', /^aussen/],
  ['PRONAT', /^pronat/], ['SUPINAT', /^supinat/], ['MEDIAL', /^medial/], ['LATERAL', /^lateral/], ['PROXIMAL', /^proximal/],
  ['DISTAL', /^distal/], ['PLANTAR', /^plantar/], ['DORSAL', /^dorsal/], ['VENTRAL', /^ventral/], ['KRANIAL', /^[kc]ranial/],
  ['KAUDAL', /^[kc]audal/], ['ANTERIOR', /^anterior/], ['POSTERIOR', /^posterior/], ['OBEN', /^(?:oben|obere\w*)$/], ['UNTEN', /^(?:unten|untere\w*)$/],
  ['SUPRA', /^supra/], ['INFRA', /^infra/], ['INTRA', /^intra/], ['INTER', /^inter/], ['AKUT', /^akut/], ['CHRON', /^chron/],
  ['ZU', /^(?:zunahme|zunehmend\w*|zugenommen|erhoeh\w*|gesteigert\w*|mehr)$/], ['AB', /^(?:abnahme|abnehmend\w*|abgenommen|reduzier\w*|verringer\w*|weniger)$/],
  ['PRAE', /^prae(?:op|the)/], ['POST', /^post(?:op|the)/], ['MAX', /^max/], ['MIN', /^min(?:$|im)/]
];

/** @param {string} s */
export const norm = (s) => s.normalize('NFC').toLowerCase().replace(/ß/g, 'ss').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
  .normalize('NFD').replace(/\p{M}/gu, '');

const RE_TEIL = /\p{L}\d{2}\.\d{1,2}|\d+(?:[.,:/]\d+)*|\p{L}+|%|°/gu;

/** Gesprochener Auftakt („Ja also …“). Nur vor „also“: ein „ja“ im Text kann eine Antwort sein. */
const RE_AUFTAKT = /^\s*(?:na\s+)?ja[\s,]+(?=also(?!\p{L}))/iu;

/** @param {string} text */
const teile = (text) => (norm(text).match(RE_TEIL) || []);
const istZahl = (/** @type {string} */ t) => /\d/.test(t);

/**
 * Kritische Angaben in Lesereihenfolge.
 * @param {string} text
 * @returns {string[]}
 */
export function kritischeAngaben(text) {
  const t = teile(text);
  /** @type {string[]} */
  const liste = [];
  for (let i = 0; i < t.length; i++) {
    const w = t[i];
    const zahl = istZahl(w) ? w : RE_ZAHLWORT.test(w) ? `Z:${w}` : '';
    if (zahl) {
      const einheit = EINHEITEN.get(t[i + 1] || '');
      liste.push(einheit ? `${zahl} ${einheit}` : zahl);
      if (einheit) i++;
      continue;
    }
    // Einheit ohne Zahl („seit einem Jahr“, „pro Woche“). „mal“ allein ist ein Füllwort („schauen wir mal“);
    // „KG“ und „M.“ sind dort Krankengymnastik und Musculus, nicht Kilogramm und Meter.
    const lose = EINHEITEN.get(w);
    if (lose) {
      if (lose !== 'mal') liste.push(w.length <= 2 ? `K:${w}` : `E:${lose}${RE_MEHRZAHL.test(w) ? '+' : ''}`);
      continue;
    }
    const ordnung = RE_ORDNUNG.exec(w);
    if (ordnung) { liste.push(`O:${ordnung[1]}`); continue; }
    const marke = MARKEN.find(([, re]) => re.test(w));
    if (marke) liste.push(marke[0]);
  }
  return liste;
}

/** @param {string} a @param {string} b */
function abstand(a, b) {
  let zeile = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const neu = [i];
    for (let j = 1; j <= b.length; j++) neu[j] = Math.min(zeile[j] + 1, neu[j - 1] + 1, zeile[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    zeile = neu;
  }
  return zeile[b.length];
}

/** Nur Tippfehler oder Beugung? @param {string} a @param {string} b */
export function aehnlich(a, b) {
  if (a === b) return true;
  if (a[0] !== b[0]) return false;
  const len = Math.max(a.length, b.length);
  const grenze = len <= 3 ? 0 : len <= 5 ? 1 : Math.floor(len * 0.34);
  return Math.abs(a.length - b.length) <= grenze && abstand(a, b) <= grenze;
}

/**
 * Hat jedes Inhaltswort aus `von` ein Gegenstück in `nach` (auch zusammen- oder getrennt geschrieben)?
 * Kurze Wörter (bis 3 Zeichen) nur bei genauer Zusammenschreibung: sonst verschwände „ja“ in „Schmerzen ja“.
 * @param {string[]} von @param {string[]} nach @param {(w: string) => boolean} egal
 */
function alleGedeckt(von, nach, egal) {
  const vorrat = new Set(nach);
  const paare = nach.slice(1).map((w, i) => nach[i] + w);
  const vonPaare = von.map((w, i) => [i > 0 ? von[i - 1] + w : '', i + 1 < von.length ? w + von[i + 1] : '']);
  return von.every((w, i) => egal(w) || vorrat.has(w)
    || nach.some((n) => aehnlich(w, n))
    || paare.some((p) => aehnlich(w, p))
    || vonPaare[i].some((p) => p && nach.some((n) => n.length >= 6 && (w.length <= 3 ? p === n : aehnlich(p, n)))));
}

/**
 * @param {string} original
 * @param {string} vorschlag
 * @returns {boolean} true = nur sprachlich geändert
 */
export function inhaltUnveraendert(original, vorschlag) {
  if (typeof original !== 'string' || typeof vorschlag !== 'string' || !vorschlag.trim()) return false;
  if (JSON.stringify(kritischeAngaben(original)) !== JSON.stringify(kritischeAngaben(vorschlag))) return false;
  const inhalt = (/** @type {string} */ s) => teile(s).filter((w) => !istZahl(w) && !EINHEITEN.has(w));
  const a = inhalt(original.replace(RE_AUFTAKT, '')), b = inhalt(vorschlag);
  if (RE_AUFTAKT.test(original) && b[0] === 'ja') b.shift();
  return alleGedeckt(b, a, (w) => FUNKTIONSWOERTER.has(w))
    && alleGedeckt(a, b, (w) => FUNKTIONSWOERTER.has(w) || FUELLWOERTER.has(w));
}

const RE_PLATZHALTER = /⟦[A-Z_]+_[a-f0-9]{32}_[1-9][0-9]*⟧/g;

/** Platzhalter gleich oft und in gleicher Reihenfolge? @param {string} gesendet @param {string} antwort */
export function platzhalterUnveraendert(gesendet, antwort) {
  return JSON.stringify(gesendet.match(RE_PLATZHALTER) || []) === JSON.stringify(antwort.match(RE_PLATZHALTER) || []);
}
