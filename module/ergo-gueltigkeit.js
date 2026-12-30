/**
 * Welche Termine einer Ergo-Verordnung zahlt die Kasse? Pausen, Ende nach Entlassung, Beginn einer Folgeverordnung.
 *
 * EINE Regelquelle für Server und Browser: `module/ergo-gueltigkeit.js` ist eine erzeugte, bytegleiche Kopie
 * (tools/ergo-regeln-erzeugen.mjs). Deshalb hier keine Importe und nur Kalendertage JJJJ-MM-TT. „Heute“ wird nie
 * gelesen: Wer Geld fordert, gibt den Berliner Tag als `heute` mit. Dann zählt Ausstehendes nicht mehr, sobald es niemand mehr
 * rechtzeitig erbringen kann. Planung und Kassendatei lassen `heute` weg, dort entscheiden nur erbrachte Termine.
 *
 * Quelle: Ergo-Vertrag nach § 125 SGB V, § 7:
 *   • Abs. 3a: Pause = Datum des nächsten Termins minus Datum des letzten. Bis 14 Tage ohne Folge. Länger nur mit Grund
 *     T, K, F oder U auf der Verordnung; diese Pausen zusammen höchstens 70 Tage. Sonst verlieren nur die restlichen
 *     Einheiten ihre Gültigkeit, die Termine davor bleiben abrechenbar.
 *   • Abs. 4: Entlassmanagement, Beginn bis 7, Ende bis 12 Kalendertage nach der Entlassung. Zu später Beginn: Die ganze
 *     Verordnung ist ungültig. Nach dem 12. Tag verfällt der Rest.
 *   • Abs. 5: Eine Folgeverordnung bleibt gültig, wenn sie binnen 28 Tagen nach dem letzten Termin der vorherigen beginnt.
 *   • Verordnungsfall: Heilmittel-Richtlinie § 7 Abs. 1 und 3, § 16a Abs. 5.
 *   • Blankoverordnung (Vertrag nach § 125a): keine Pausengrenze (§ 2 Abs. 6) und keine Folgeverordnung nach Abs. 5 (§ 2 Abs. 7).
 *
 * `unterbrechungen` kommt aus `prescription_unterbrechungen`, eingetragen im Verordnungsdetail (module/ergo-pausengrund.js).
 * Wer Ergo-Verordnungen lädt, muss sie mitladen, sonst bleibt trotz Grund alles gesperrt (Wächter: module/ergo-pausengrund.test.js).
 */

export const PAUSE_OHNE_GRUND = 14;
export const PAUSEN_SUMME = 70;
export const ENTLASS_BEGINN = 7;
export const ENTLASS_ENDE = 12;
export const FOLGE_BEGINN = 28;
export const VERORDNUNGSFALL_MONATE = 6;
export const BLANKO_WOCHEN = 16;
export const BLANKO_TAGE = 112;
const GRUENDE = ['T', 'K', 'F', 'U'];
const MS_TAG = 86400000;

/** @typedef {{ von: string, bis: string, grund: string }} Unterbrechung  von = letzter Termin davor, bis = erster Termin danach */
/** @typedef {{ von: string, bis: string, tage: number, grund: string | null }} Pause */
/**
 * @typedef {object} Sperre  Warum ab einem Termin nichts mehr zählt
 * @property {'pause' | 'pausensumme' | 'entlassung' | 'entlassbeginn' | 'blankoende'} grund  entlassbeginn: ganze Verordnung ungültig; blankoende: 16 Wochen vorbei
 * @property {string} von   letzter Termin davor; bei der Entlassung ihr Tag
 * @property {string} bis   erster Termin, der nicht mehr zählt; mit `laufend` der erste Tag, an dem keiner mehr zählen würde
 * @property {number} tage  Länge der Pause; bei der Entlassung Tage seitdem
 * @property {number} summe begründete Pausentage bis dahin, die letzte eingeschlossen
 * @property {true} [laufend]  nur wegen `heute`: Es ist kein Termin verfallen, es kann nur keiner mehr dazukommen
 */

/** @param {unknown} s */
const istTag = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** Kalendertage von a bis b. @param {string} a @param {string} b */
export const tageZwischen = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_TAG);
/** @param {string} tag @param {number} n */
export const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * MS_TAG).toISOString().slice(0, 10);
/** @param {string} tag */
const de = (tag) => tag.split('-').reverse().join('.');

/**
 * Trennt die erbrachten Termine in abrechenbare und verfallene. Ein Termin ohne lesbares Datum bleibt stehen: Den
 * meldet die Vorprüfung, hier wird nichts geraten.
 * @template {{ tag: string | null }} T
 * @param {object} p
 * @param {T[]} p.termine
 * @param {Unterbrechung[] | null} [p.unterbrechungen]
 * @param {boolean} [p.blanko]
 * @param {string | null} [p.letzterTagDavor]  letzter Termin im alten Programm, zählt für die erste Pause
 * @param {string | null} [p.ersterTagDavor]   erster Termin im alten Programm; '' = dort begonnen, Tag unbekannt
 * @param {string | null} [p.entlassung]       Tag der Entlassung, nur beim Entlassmanagement
 * @param {string | null} [p.gueltigBis]       letzter Gültigkeitstag, nur Blankoverordnung (16 Wochen)
 * @param {string | null} [p.heute]            nur für Forderungen, siehe oben
 * @returns {{ abrechenbar: T[], gesperrt: T[], sperre: Sperre | null, pausen: Pause[], summe: number }}
 *   pausen: nur über 14 Tage und nur bis zur Sperre; summe: begründete Pausentage
 */
export function teileErgoTermine({ termine, unterbrechungen = [], blanko = false, letzterTagDavor = null, ersterTagDavor = null, entlassung = null, gueltigBis = null, heute = null }) {
  /** @type {T[]} */ const abrechenbar = [];
  /** @type {T[]} */ const gesperrt = [];
  /** @type {Pause[]} */ const pausen = [];
  /** @type {Sperre | null} */ let sperre = null;
  let summe = 0;
  let vorher = istTag(letzterTagDavor) ? /** @type {string} */ (letzterTagDavor) : null;
  const sortiert = [...termine].sort((a, b) => String(a.tag ?? '').localeCompare(String(b.tag ?? '')));
  const ohneDatum = sortiert.some((t) => !istTag(t.tag));
  const entlasstag = istTag(entlassung) ? /** @type {string} */ (entlassung) : null;
  const stichtag = istTag(heute) ? /** @type {string} */ (heute) : null;
  // null = noch nicht begonnen, '' = begonnen, aber der Tag fehlt: Dann wird nichts geraten.
  const beginn = ersterTagDavor ?? (vorher ? '' : sortiert.find((t) => istTag(t.tag))?.tag ?? (ohneDatum ? '' : null));
  const beginnSpaetestens = entlasstag ? tagPlus(entlasstag, ENTLASS_BEGINN) : null;
  if (entlasstag && beginnSpaetestens) {
    if (istTag(beginn) && /** @type {string} */ (beginn) > beginnSpaetestens) {
      sperre = { grund: 'entlassbeginn', von: entlasstag, bis: /** @type {string} */ (beginn), tage: tageZwischen(entlasstag, /** @type {string} */ (beginn)), summe };
    } else if (beginn === null && stichtag && stichtag > beginnSpaetestens) {
      sperre = { grund: 'entlassbeginn', von: entlasstag, bis: tagPlus(beginnSpaetestens, 1), tage: ENTLASS_BEGINN + 1, summe, laufend: true };
    }
    if (sperre) return { abrechenbar, gesperrt: sortiert, sperre, pausen, summe };
  }
  for (const t of sortiert) {
    if (!istTag(t.tag)) { abrechenbar.push(t); continue; }
    const tag = /** @type {string} */ (t.tag);
    const pause = vorher ? tageZwischen(vorher, tag) : 0;
    if (!sperre && !blanko && vorher && pause > PAUSE_OHNE_GRUND) {
      const von = vorher;
      const eintrag = (unterbrechungen || []).find((u) => u?.von === von && u.bis === tag && GRUENDE.includes(u.grund));
      if (eintrag) summe += pause;
      if (!eintrag) sperre = { grund: 'pause', von, bis: tag, tage: pause, summe };
      else if (summe > PAUSEN_SUMME) sperre = { grund: 'pausensumme', von, bis: tag, tage: pause, summe };
      pausen.push({ von, bis: tag, tage: pause, grund: eintrag?.grund ?? null });
    }
    if (!sperre && entlasstag) {
      const seit = tageZwischen(entlasstag, tag);
      if (seit > ENTLASS_ENDE) sperre = { grund: 'entlassung', von: entlasstag, bis: tag, tage: seit, summe };
    }
    if (!sperre && gueltigBis && tag > gueltigBis) sperre = { grund: 'blankoende', von: gueltigBis, bis: tag, tage: tageZwischen(gueltigBis, tag), summe };
    (sperre ? gesperrt : abrechenbar).push(t);
    vorher = tag;
  }
  if (!sperre && stichtag && gueltigBis && stichtag > gueltigBis) sperre = { grund: 'blankoende', von: gueltigBis, bis: tagPlus(gueltigBis, 1), tage: 1, summe, laufend: true };
  if (!sperre && stichtag) sperre = laufendeSperre({ stichtag, entlasstag, letzter: blanko || ohneDatum ? null : vorher, summe });
  return { abrechenbar, gesperrt, sperre, pausen, summe };
}

/**
 * Kann nach dem letzten Termin noch einer dazukommen, den die Kasse zahlt? Eine Pause kann bis 70 Tage noch einen Grund
 * bekommen, danach hilft auch der nicht mehr. Zuerst benutzt: `teileErgoTermine()`.
 * @param {{ stichtag: string, entlasstag: string | null, letzter: string | null, summe: number }} p
 *   letzter: letzter Termin, null = keine Pausengrenze oder Tag unbekannt; summe: schon begründete Pausentage
 * @returns {Sperre | null}
 */
function laufendeSperre({ stichtag, entlasstag, letzter, summe }) {
  if (entlasstag && stichtag > tagPlus(entlasstag, ENTLASS_ENDE)) {
    return { grund: 'entlassung', von: entlasstag, bis: tagPlus(entlasstag, ENTLASS_ENDE + 1), tage: ENTLASS_ENDE + 1, summe, laufend: true };
  }
  if (!letzter) return null;
  const tage = Math.max(PAUSE_OHNE_GRUND, PAUSEN_SUMME - summe) + 1;   // erster Tag, an dem kein Termin mehr zählen würde
  return tageZwischen(letzter, stichtag) >= tage ? { grund: 'pausensumme', von: letzter, bis: tagPlus(letzter, tage), tage, summe, laufend: true } : null;
}

/** Rechnet diese Verordnung mit der Krankenkasse ab? Ohne Angabe ja, wie in der Datenbank. @param {any} rx */
export const istKassenVerordnung = (rx) => !rx?.rezeptart || ['kassen', 'gkv'].includes(String(rx.rezeptart).trim().toLowerCase());

/** Letzter Tag, den die Kasse beim Entlassmanagement zahlt, sonst null. @param {any} rx  rezeptart, entlassmanagement, entlassungsdatum */
export function entlassEnde(rx) {
  const tag = String(rx?.entlassungsdatum ?? '').slice(0, 10);
  return rx?.entlassmanagement === true && istTag(tag) && istKassenVerordnung(rx) ? tagPlus(tag, ENTLASS_ENDE) : null;
}

/**
 * Dasselbe für eine Zeile aus `prescriptions` und ihre erbrachten Sitzungen. Privat- und BG-Verordnungen sind nie
 * gesperrt, die Regeln gelten nur gegenüber der Krankenkasse. Der Aufrufer stellt sicher, dass es Ergotherapie ist.
 * @template {{ done_at?: string | null }} S
 * @param {any} rx  is_blanko, rezeptart, entlassmanagement, entlassungsdatum, unterbrechungen
 * @param {S[]} erbracht
 * @param {{ tagVon: (zeitpunkt: string) => string | null, letzterTagDavor?: string | null, ersterTagDavor?: string | null, heute?: string | null }} p
 *   tagVon: Berliner Kalendertag; der Rest wie bei `teileErgoTermine()`
 * @returns {{ abrechenbar: S[], gesperrt: S[], sperre: Sperre | null, pausen: Pause[] }}
 */
export function teileErbrachte(rx, erbracht, { tagVon, letzterTagDavor = null, ersterTagDavor = null, heute = null }) {
  if (!istKassenVerordnung(rx)) {
    return { abrechenbar: erbracht, gesperrt: [], sperre: null, pausen: [] };
  }
  const { gesperrt, sperre, pausen } = teileErgoTermine({
    termine: erbracht.map((s) => ({ s, tag: s.done_at ? tagVon(s.done_at) : null })),
    unterbrechungen: Array.isArray(rx?.unterbrechungen) ? rx.unterbrechungen : [],
    blanko: rx?.is_blanko === true,
    letzterTagDavor, ersterTagDavor, heute,
    gueltigBis: rx?.is_blanko === true ? blankoGueltigBis(rx.ausstellungsdatum) : null,
    entlassung: rx?.entlassmanagement === true ? String(rx.entlassungsdatum ?? '').slice(0, 10) : null,
  });
  // Reihenfolge des Aufrufers behalten.
  const zu = new Set(gesperrt.map((t) => t.s));
  return { abrechenbar: erbracht.filter((s) => !zu.has(s)), gesperrt: erbracht.filter((s) => zu.has(s)), sperre, pausen };
}

const NACHTRAGEN = 'Fehlt ein erbrachter Termin, bitte nachtragen. Sonst eine neue Verordnung anfordern.';

/**
 * Was die Praxis dazu liest: Datum, Tage, nächster Schritt.
 * @param {Sperre} s
 */
export function sperrSatz(s) {
  if (s.grund === 'entlassbeginn') {
    return `Entlassmanagement: Der erste Termin muss spätestens am ${ENTLASS_BEGINN}. Tag nach der Entlassung stattfinden, hier am ${de(tagPlus(s.von, ENTLASS_BEGINN))}. `
      + `Die Verordnung ist nicht mehr gültig, die Kasse zahlt keinen Termin. ${s.laufend ? NACHTRAGEN : 'Bitte eine neue Verordnung anfordern.'}`;
  }
  if (s.grund === 'entlassung') {
    return `Entlassmanagement: Die Kasse zahlt Termine bis zum ${ENTLASS_ENDE}. Tag nach der Entlassung, hier bis ${de(tagPlus(s.von, ENTLASS_ENDE))}. `
      + `Termine ab dem ${de(s.bis)} zählen nicht mehr. ${s.laufend ? NACHTRAGEN : 'Bitte eine neue Verordnung anfordern.'}`;
  }
  if (s.grund === 'blankoende') {
    return `Die Blankoverordnung galt 16 Wochen, bis zum ${de(s.von)}. Termine ab dem ${de(s.bis)} zahlt die Kasse nicht. ${s.laufend ? 'Bitte fehlende Termine nachtragen und die Behandlung beenden, dann kann abgerechnet werden. ' : ''}Für weitere Termine eine neue Verordnung anfordern.`;
  }
  if (s.laufend) {
    return `Seit dem letzten Termin am ${de(s.von)} ist die Pause zu lang. Auch mit Grund (T, K, F oder U) dürfen Pausen über ${PAUSE_OHNE_GRUND} Tage zusammen höchstens ${PAUSEN_SUMME} Tage dauern. `
      + `Termine ab dem ${de(s.bis)} zahlt die Kasse nicht mehr. ${NACHTRAGEN}`;
  }
  if (s.grund === 'pausensumme') {
    return `Die begründeten Pausen ergeben bis zum ${de(s.bis)} zusammen ${s.summe} Tage, erlaubt sind ${PAUSEN_SUMME}. `
      + `Termine ab dem ${de(s.bis)} zahlt die Kasse nicht mehr. Bitte eine neue Verordnung anfordern.`;
  }
  return `${s.tage} Tage Pause vom ${de(s.von)} bis ${de(s.bis)}: Über ${PAUSE_OHNE_GRUND} Tage braucht es einen Grund (T, K, F oder U) auf der Verordnung. `
    + `Ohne Grund zahlt die Kasse Termine ab dem ${de(s.bis)} nicht. `
    + 'Steht er auf der Verordnung, bitte in der Verordnung unter „Termine“ eintragen. Sonst eine neue Verordnung anfordern.';
}

/**
 * Kurzform für enge Stellen (Seitenbereich, Terminfenster, Meldung am Rand); der ganze Satz steht in Akte und Abrechnung.
 * @param {Sperre} s
 */
export const sperrKurz = (s) => (s.grund === 'entlassbeginn' ? 'Erster Termin zu spät nach der Entlassung: Die Verordnung ist nicht mehr gültig.'
  : `${s.grund === 'entlassung' ? 'Frist nach der Entlassung vorbei' : s.grund === 'blankoende' ? 'Blankoverordnung abgelaufen' : 'Pause zu lang'}: Termine ab dem ${de(s.bis)} zahlt die Kasse nicht.`)
  + ' Näheres steht in der Verordnung.';

/**
 * Laufende Pause ohne weiteren Termin: noch ist nichts verfallen.
 * @param {string} letzterTag @param {string} naechsterTag  nächster gebuchter Termin oder heute
 * @param {boolean} gebucht
 */
export function pausenHinweis(letzterTag, naechsterTag, gebucht) {
  const tage = tageZwischen(letzterTag, naechsterTag);
  if (tage <= PAUSE_OHNE_GRUND) return null;
  return gebucht
    ? `Der nächste Termin am ${de(naechsterTag)} liegt ${tage} Tage nach dem letzten. Über ${PAUSE_OHNE_GRUND} Tage braucht es einen Grund (T, K, F oder U) auf der Verordnung. Bitte dort eintragen oder den Termin vorziehen.`
    : `Letzter Termin am ${de(letzterTag)}, seitdem ${tage} Tage Pause. Vor dem nächsten Termin den Grund (T, K, F oder U) auf der Verordnung eintragen.`;
}

/**
 * Folgeverordnung nach § 7 Abs. 5: gültig, wenn sie höchstens 28 Tage nach dem letzten Termin der vorherigen beginnt.
 * @param {string | null | undefined} beginn @param {string | null | undefined} letzterTermin  der vorherigen Verordnung
 */
export function folgeBeginnGilt(beginn, letzterTermin) {
  if (!istTag(beginn) || !istTag(letzterTermin)) return false;
  const tage = tageZwischen(/** @type {string} */ (letzterTermin), /** @type {string} */ (beginn));
  return tage >= 0 && tage <= FOLGE_BEGINN;
}

/**
 * Was bei einem zu späten Beginn noch hilft. Die Vereinbarung mit der Arztpraxis lässt der Vertrag nur bei einer dringlichen
 * Folgeverordnung zu (§ 6 Abs. 6 mit Abs. 4 Satz 2), sie muss begründet auf dem Verordnungsblatt stehen. Für Blankoverordnungen
 * schließt der Vertrag nach § 125a beides aus (§ 2 Abs. 7).
 * @param {boolean} blanko
 */
export const beginnAuswege = (blanko) => (blanko ? 'Bitte Datum und „dringlich“ prüfen. Sonst eine neue Verordnung anfordern.'
  : `Bitte Datum und „dringlich“ prüfen. Gültig bleibt sie als Folgeverordnung, wenn der erste Termin höchstens ${FOLGE_BEGINN} Tage `
  + 'nach dem letzten der vorherigen Verordnung liegt. Bei einer dringlichen Folgeverordnung ist auch eine Absprache mit der Arztpraxis möglich: '
  + 'Absprache und Grund müssen auf der Verordnung stehen. Sonst eine neue Verordnung anfordern.');

/** @param {unknown} icd */
const icdKern = (icd) => String(icd ?? '').toUpperCase().replace(/[^A-Z0-9.]/g, '');
/** @param {any} rx */
const diagnosen = (rx) => [rx?.icd10, rx?.icd10_2].map(icdKern).filter(Boolean);
/** @param {any} rx */
const gruppe = (rx) => String(rx?.diagnosegruppe ?? '').trim().toUpperCase();

/**
 * Derselbe Verordnungsfall, soweit Praxura ihn kennt: gleiche Diagnosegruppe und gleiche erste drei Stellen des ICD-10
 * (HeilM-RL § 7 Abs. 1). Ob derselbe Arzt verordnet hat, prüft der Aufrufer nicht: § 7 Abs. 5 verlangt es nicht.
 * @param {any} a @param {any} b
 */
export function gleicherFall(a, b) {
  if (!gruppe(a) || gruppe(a) !== gruppe(b)) return false;
  const kern = diagnosen(a).map((i) => i.slice(0, 3));
  return diagnosen(b).some((i) => kern.includes(i.slice(0, 3)));
}

/**
 * Letzter Gültigkeitstag einer Blankoverordnung (§ 125a § 2 Abs. 2, BFAK Nr. 5):
 * 16 Wochen (= 112 Kalendertage), gezählt ab dem Tag nach der Ausstellung (Tag 112 ja, Tag 113 nein).
 * @param {string | null | undefined} ausstellungsdatum
 * @returns {string | null}
 */
export function blankoGueltigBis(ausstellungsdatum) {
  const tag = String(ausstellungsdatum ?? '').slice(0, 10);
  return istTag(tag) ? tagPlus(tag, BLANKO_TAGE) : null;
}

/**
 * Liegt ein Behandlungstag innerhalb der 16-Wochen-Gültigkeit einer Blankoverordnung?
 * Ausstellungstag (Tag 0) bis Tag 112 = ja, ab Tag 113 = nein.
 * @param {string | null | undefined} ausstellungsdatum
 * @param {string | null | undefined} datum
 * @returns {boolean}
 */
export function istInBlankoGueltigkeit(ausstellungsdatum, datum) {
  const aus = String(ausstellungsdatum ?? '').slice(0, 10);
  const tag = String(datum ?? '').slice(0, 10);
  if (!istTag(aus) || !istTag(tag)) return false;
  const bis = tagPlus(aus, BLANKO_TAGE);
  return tag >= aus && tag <= bis;
}

/** Doppelte Verordnung: gleiche Diagnosegruppe und derselbe endstellige ICD-10. @param {any} a @param {any} b */
export function gleicheDiagnose(a, b) {
  return !!gruppe(a) && gruppe(a) === gruppe(b) && diagnosen(a).some((i) => diagnosen(b).includes(i));
}

/**
 * Parallele Blankoverordnung (§ 125a § 2 Abs. 4, BFAK Nr. 6): gleiche Diagnosegruppe und gleicher
 * zweistelliger ICD-10 (z. B. F3, F6, F7, M1).
 * @param {any} a @param {any} b
 */
export function gleicheBlankoDiagnose(a, b) {
  if (!gruppe(a) || gruppe(a) !== gruppe(b)) return false;
  const zwei = diagnosen(a).map((i) => i.slice(0, 2)).filter((k) => k.length === 2);
  return diagnosen(b).some((i) => i.length >= 2 && zwei.includes(i.slice(0, 2)));
}

/** Entwürfe und stornierte Verordnungen zählen nicht als vorherige oder weitere Verordnung. @param {any} a  status */
export const istAusgestellt = (a) => !['parsed', 'cancelled'].includes(a?.status);

/** Verordnung nach dem Vertrag § 125, also Kasse und nicht Blanko. Nur für sie gilt § 7 Abs. 5. @param {any} rx  is_blanko, rezeptart */
export const mitFolgeregel = (rx) => rx?.is_blanko !== true && istKassenVerordnung(rx);

/**
 * Letzter erbrachter Termin der vorherigen Verordnung im selben Fall. Spätere Termine als der eigene Beginn zählen nicht.
 * Ist die eigene Verordnung Blanko, gilt der Ausweg nicht (Vertrag § 125a § 2 Abs. 7). Ob eine vorherige Blankoverordnung ihn
 * eröffnet, regelt kein Vertrag (§ 125a § 1 Abs. 1 gilt nur für die Blankoverordnung selbst): Hier zählt sie nicht, die
 * Fristwarnung bleibt also stehen.
 * @param {any} rx  eigene Verordnung: id, icd10, icd10_2, diagnosegruppe, ausstellungsdatum, is_blanko, rezeptart
 * @param {Array<any>} andere  Ergo-Verordnungen desselben Patienten, dazu `status`; `tage` = erbrachte Kalendertage
 * @param {string | null | undefined} beginn  erster Termin der eigenen Verordnung
 * @returns {string | null}
 */
export function letzterTerminDerVorherigen(rx, andere, beginn) {
  let letzter = null;
  if (!mitFolgeregel(rx)) return null;
  for (const a of andere || []) {
    if (!a || a.id === rx?.id || !istAusgestellt(a) || !mitFolgeregel(a) || !gleicherFall(rx, a)) continue;
    if (!istTag(a.ausstellungsdatum) || !istTag(rx?.ausstellungsdatum) || a.ausstellungsdatum >= rx.ausstellungsdatum) continue;
    for (const t of a.tage || []) if (istTag(t) && (!istTag(beginn) || t <= /** @type {string} */ (beginn)) && (!letzter || t > letzter)) letzter = t;
  }
  return letzter;
}

/** Derselbe Tag `n` Monate später, am Monatsende der letzte vorhandene Tag. @param {string} tag @param {number} n */
function monatePlus(tag, n) {
  const [jahr, monat, t] = tag.split('-').map(Number);
  const letzter = new Date(Date.UTC(jahr, monat - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(jahr, monat - 1 + n, Math.min(t, letzter))).toISOString().slice(0, 10);
}

/**
 * Die wievielte Verordnung in welchem Verordnungsfall? Ein neuer Fall beginnt, wenn seit der letzten Verordnung
 * sechs Monate vergangen sind (HeilM-RL § 7, KBV: „vor sechs Monaten oder länger“); er gilt je Verordner. Entlassverordnungen zählen nicht mit. Nur Auskunft: Es folgt daraus
 * weder eine Sperre noch eine Empfehlung zur Menge.
 * Zuerst benutzt: module/verordnung-klaerung.js `verordnungsfallSaetze()`.
 * @param {any} rx  id, ausstellungsdatum, icd10, icd10_2, diagnosegruppe, arzt_id, entlassmanagement
 * @param {Array<any>} andere  Ergo-Verordnungen desselben Patienten, dazu `status`
 * @returns {{ seit: string, nummer: number, unklar: number } | null}  unklar: passende Verordnungen ohne Arzt, nicht mitgezählt;
 *   null = nicht berechenbar
 */
export function verordnungsfall(rx, andere) {
  if (!gruppe(rx) || !diagnosen(rx).length || !istTag(rx?.ausstellungsdatum) || rx.entlassmanagement === true) return null;
  let seit = /** @type {string} */ (rx.ausstellungsdatum), nummer = 1, unklar = 0;
  const frueher = (andere || []).filter((a) => a && a.id !== rx.id && istAusgestellt(a) && a.entlassmanagement !== true && istTag(a.ausstellungsdatum) && a.ausstellungsdatum <= rx.ausstellungsdatum && gleicherFall(rx, a))
    .sort((a, b) => b.ausstellungsdatum.localeCompare(a.ausstellungsdatum));
  for (const a of frueher) {
    if (monatePlus(a.ausstellungsdatum, VERORDNUNGSFALL_MONATE) <= seit) break;
    if (!a.arzt_id || !rx.arzt_id) { unklar += 1; continue; }
    if (a.arzt_id !== rx.arzt_id) continue;
    seit = a.ausstellungsdatum; nummer += 1;
  }
  return { seit, nummer, unklar };
}

/** Diagnosegruppen der Ergotherapie (HeilM-RL, Heilmittelkatalog Teil IV). ergo-pflichtangaben.test.js vergleicht sie mit dem Katalog. */
export const ERGO_GRUPPEN = ['SB1', 'SB2', 'SB3', 'EN1', 'EN2', 'EN3', 'PS1', 'PS2', 'PS3', 'PS4'];

const NACH_EINREICHUNG = 'Nach der Einreichung geht das nicht mehr.';
const ARZT_ERGAENZT = 'ergänzt die Arztpraxis die Angabe mit Unterschrift und Datum.';

/**
 * Was fehlt der Verordnung, bevor sie zur Kasse geht, und wer darf es nachtragen (Vertrag § 125, Anlage 3)? Personalien,
 * Diagnose und Unterschrift sind nach der Einreichung nicht mehr heilbar. Freiwilliges (Therapieziele, weitere Befunde) und
 * das Praxis-IK stehen hier nie. Was nicht geladen ist (undefined), gilt nicht als fehlend.
 * Zuerst benutzt: billing/dta/ergo-pruefung.js `haltBeiErgo()` und die Auswahlliste der Abrechnung.
 * @param {any} rx  Zeile aus `prescriptions`; der Aufrufer stellt sicher, dass es Ergotherapie ist
 * @param {{ geburtsdatum?: string | null, versichertennummer?: string | null } | null | undefined} patient
 * @param {string | null} [ersterTag]  erster erbrachter Termin, JJJJ-MM-TT
 * @returns {{ code: string, field: string, art: 'stop' | 'warn', text: string }[]}  stop: Die Kassendatei hält an
 */
export function fehlendeAngaben(rx, patient, ersterTag = null) {
  if (!istKassenVerordnung(rx)) return [];
  const leer = (/** @type {unknown} */ w) => !String(w ?? '').trim();
  /** @type {{ code: string, field: string, art: 'stop' | 'warn', text: string }[]} */
  const liste = [];
  const melde = (/** @type {string} */ code, /** @type {string} */ field, /** @type {string} */ text, /** @type {'stop' | 'warn'} */ art = 'stop') =>
    liste.push({ code, field, art, text });

  if (patient && patient.geburtsdatum !== undefined && leer(patient.geburtsdatum)) {
    melde('ERGO_GEBURTSDATUM_FEHLT', 'patient_geburtsdatum', 'Geburtsdatum fehlt in der Patientenakte. Bitte von der Versichertenkarte übernehmen. '
      + `Fehlt es auch auf der Verordnung, ${ARZT_ERGAENZT} ${NACH_EINREICHUNG}`);
  }
  if (patient && patient.versichertennummer !== undefined && leer(patient.versichertennummer)) {
    melde('ERGO_VERSICHERTENNUMMER_FEHLT', 'versichertennummer', 'Versichertennummer fehlt in der Patientenakte. Bitte von der Versichertenkarte übernehmen.');
  }
  const diagnose = [rx.icd10, rx.icd10_2, rx.diagnose_freitext];
  if (diagnose.every((w) => w !== undefined && leer(w))) {
    melde('ERGO_DIAGNOSE_FEHLT', 'icd10', 'Diagnose fehlt, weder ICD-10-Code noch Text ist eingetragen. Bitte von der Verordnung übernehmen. '
      + `Fehlt sie dort, ${ARZT_ERGAENZT} ${NACH_EINREICHUNG}`);
  }
  if ([rx.icd10, rx.icd10_2].every((w) => w !== undefined && leer(w)) && !leer(rx.diagnose_freitext)) {
    melde('ERGO_ICD_FEHLT', 'icd10', 'Kein ICD-10-Code eingetragen, nur Text. Bitte prüfen, ob auf der Verordnung ein Code steht.', 'warn');
  }
  const gruppe = String(rx.diagnosegruppe ?? '').replace(/\s/g, '').replace(/-[abc]$/i, '').toUpperCase();
  if (rx.diagnosegruppe !== undefined && !ERGO_GRUPPEN.includes(gruppe)) {
    melde('ERGO_DIAGNOSEGRUPPE', 'diagnosegruppe', gruppe
      ? `Die Diagnosegruppe ${gruppe} gibt es in der Ergotherapie nicht. Bitte mit der Verordnung vergleichen. Steht sie dort so, ändert sie die Arztpraxis mit Unterschrift und Datum.`
      : `Diagnosegruppe fehlt. Bitte von der Verordnung übernehmen. Fehlt sie dort, ${ARZT_ERGAENZT}`);
  }
  // Blankoverordnungen haben keine Anzahl.
  if (rx.is_blanko !== true && rx.anzahl_einheiten !== undefined && !(Number(rx.anzahl_einheiten) > 0)) {
    melde('ERGO_ANZAHL_FEHLT', 'anzahl_einheiten', `Anzahl der Behandlungen fehlt. Bitte von der Verordnung übernehmen. Fehlt sie dort, ${ARZT_ERGAENZT}`);
  }
  if (rx.unterschrift_vorhanden === false) {
    melde('ERGO_ARZTUNTERSCHRIFT_FEHLT', 'unterschrift_vorhanden', 'Die Unterschrift der Arztpraxis ist nicht bestätigt. Ist sie auf der Verordnung, bitte in der Verordnung anhaken. '
      + `Sonst in der Arztpraxis nachholen lassen. ${NACH_EINREICHUNG}`);
  }
  // Nur ein Hinweis: Ob eine Folgeverordnung oder Absprache vorliegt, steht nicht in dieser Zeile. Entlassmanagement hat eine eigene Frist.
  const ausgestellt = String(rx.ausstellungsdatum ?? '').slice(0, 10);
  if (istTag(ersterTag) && istTag(ausgestellt) && rx.entlassmanagement !== true) {
    const frist = tagPlus(ausgestellt, rx.is_dringend ? 14 : 28);
    if (/** @type {string} */ (ersterTag) > frist) {
      melde('ERGO_BEGINN_SPAET', 'behandlungsbeginn', `Die erste Behandlung (${de(/** @type {string} */ (ersterTag))}) liegt nach der Frist (${de(frist)}). ${beginnAuswege(rx.is_blanko === true)}`, 'warn');
    }
  }
  return liste;
}
