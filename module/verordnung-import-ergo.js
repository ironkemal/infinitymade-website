/**
 * Verordnungs-Import für die Ergotherapie: eigene Vorlage und das Lesen der Ergo-Spalten.
 *
 * Warum eigenes Modul: Ergo bekam bis 26.12.2026 die Vorlage und die Vorgaben der Podologie, fehlende Mengen
 * wurden still ergänzt und begonnene Verordnungen abgelehnt. Patient, Kasse und Arzt liest weiter
 * verordnung-import.js für alle Bereiche; die fachliche Prüfung bleibt bei pruefeVerordnung() — hier steht nur,
 * ob eine Zelle lesbar ist. Zuerst benutzt: verordnung-import.js `zeileZuVerordnung()`.
 */

import { ERGO_VORRANGIG, BLANKO_TEXT, ergoHeilmittelFinden } from './ergo-heilmittel-finden.js?v=20261227e6e';
import { ERGO_KATALOG } from './verordnung-regeln-ergo.js?v=20261225m1';
import { istBlankoText } from './katalog-regeln.js?v=20261227e6e';
import { normDgCode } from '../icd-dg-match.js?v=20261001b';
import { beginnFrist } from './verordnung-gueltigkeit.js?v=20261227e8a';

// ── Spalten und Vorlage ─────────────────────────────────────────────────

/** @type {Record<string, string[]>} */
const ZUSATZ_SPALTEN = {
  leitsymptomatik_text: ['leitsymptomatikfreitext', 'leitsymptomatikd', 'patientenindividuell', 'patientenindividuelleleitsymptomatik'],
  schiene: ['schiene', 'temporaereschiene'],
  hausbesuch_ort: ['hausbesuchort', 'ortdeshausbesuchs', 'ortdeshausbesuches'],
  blanko: ['blanko', 'blankoverordnung', 'blankojanein'],
  lhb: ['lhbbvb', 'lhb', 'bvb', 'langfristigerheilmittelbedarf', 'besondererverordnungsbedarf'],
  entlassmanagement: ['entlassmanagement', 'entlassmanagementjanein'],
  entlassungsdatum: ['entlassungsdatum', 'entlassdatum', 'entlassenam'],
  erbracht1: ['schonerbracht1', 'erbracht1', 'einheitenschonerbracht1'],
  erbracht2: ['schonerbracht2', 'erbracht2', 'einheitenschonerbracht2'],
  erbracht3: ['schonerbracht3', 'erbracht3', 'einheitenschonerbracht3'],
  letzter_tag: ['letzterbehandlungstag', 'letztebehandlung', 'zuletztbehandelt'],
};

/** @type {Record<string, string[]>} */
const MEHR_NAMEN = {
  heilmittel: ['heilmittel1', 'leistung1', 'position1', 'vorrangigesheilmittel1'],
  anzahl: ['einheiten1', 'anzahl1', 'anzahleinheiten1', 'menge1'],
  ergaenzend_anzahl: ['ergaenzendeeinheiten', 'einheitenergaenzendesheilmittel'],
};

/**
 * Gemeinsame Spalten plus die der Ergotherapie.
 * @param {Record<string, string[]>} basis  VO_SPALTEN
 * @returns {Record<string, string[]>}
 */
export function ergoSpalten(basis) {
  const { nagel, wagner_grad, heilmittel4, anzahl4, ...rest } = basis;   // Podologie bzw. auf Muster 13 nicht vorgesehen
  return {
    ...Object.fromEntries(Object.entries(rest).map(([feld, namen]) => [feld, [...namen, ...(MEHR_NAMEN[feld] || [])]])),
    ...ZUSATZ_SPALTEN,
  };
}

/**
 * Beschriftungen für „Spalten zuordnen“.
 * @param {Record<string, string>} basis  VO_FELDER
 * @returns {Record<string, string>}
 */
export function ergoFelder(basis) {
  const { nagel, wagner_grad, ...rest } = basis;
  return {
    ...rest,
    leitsymptomatik: 'Leitsymptomatik (a/b/c/d)', leitsymptomatik_text: 'Leitsymptomatik d) Freitext',
    heilmittel: 'Heilmittel 1', anzahl: 'Einheiten 1', schiene: 'Schiene (ja/nein)',
    hausbesuch_ort: 'Ort des Hausbesuchs', blanko: 'Blankoverordnung (ja/nein)', lhb: 'LHB/BVB angekreuzt (ja/nein)',
    entlassmanagement: 'Entlassmanagement (ja/nein)', entlassungsdatum: 'Entlassungsdatum',
    erbracht: 'Schon erbracht (gesamt)', erbracht1: 'Schon erbracht, Heilmittel 1', erbracht2: 'Schon erbracht, Heilmittel 2',
    erbracht3: 'Schon erbracht, Heilmittel 3', letzter_tag: 'Letzter Behandlungstag',
  };
}

const VORLAGE = [
  ['Nachname', 'Muster'], ['Vorname', 'Erika'], ['Geburtsdatum', '01.02.1950'], ['Versichertennummer', 'A123456780'], ['Versichertenstatus', '10000'],
  ['Krankenkasse', 'AOK Rheinland/Hamburg'], ['IK Krankenkasse', '104212505'], ['Ausstellungsdatum', '15.10.2026'], ['LANR', '123456601'], ['BSNR', '123456700'],
  ['Arzt', 'Dr. Beispiel'], ['Arztstempel/Unterschrift vorhanden', 'ja'], ['Diagnosegruppe', 'SB1'], ['ICD-10', 'M18.1'], ['ICD-10 (2)', ''], ['Diagnose', ''],
  ['Leitsymptomatik', 'a, b'], ['Leitsymptomatik Freitext', ''], ['Heilmittel 1', 'MFB'], ['Einheiten 1', '10'], ['Heilmittel 2', ''], ['Einheiten 2', ''],
  ['Heilmittel 3', ''], ['Einheiten 3', ''], ['Ergänzendes Heilmittel', 'Wärme'], ['Ergänzende Einheiten', '10'], ['Schiene', 'nein'], ['Frequenz', '1-2x wöchentlich'],
  ['Doppelbehandlung', 'nein'], ['Hausbesuch', 'nein'], ['Hausbesuch Ort', ''], ['Therapiebericht', 'nein'], ['Dringlich', 'nein'], ['Blanko', 'nein'], ['LHB/BVB', 'nein'],
  ['Entlassmanagement', 'nein'], ['Entlassungsdatum', ''], ['Zuzahlungsbefreit', 'nein'], ['Schon erbracht 1', '0'], ['Schon erbracht 2', ''], ['Schon erbracht 3', ''],
  ['Erster Behandlungstag', ''], ['Letzter Behandlungstag', ''], ['Zuzahlung bereits kassiert (EUR)', ''], ['Zuzahlung kassiert am', ''], ['Beleg-Nr', ''],
  ['Im Altsystem abgerechnet', 'nein'], ['VO-Nr', '4711'],
];
export const VO_VORLAGE_CSV_ERGO = `\uFEFF${VORLAGE.map(s => s[0]).join(';')}\n${VORLAGE.map(s => s[1]).join(';')}\n`;
export const VORLAGE_DATEI_ERGO = 'praxura-verordnungen-vorlage-ergo.csv';

// ── Zellen lesen ────────────────────────────────────────────────────────

/** Höchster Wert, den der Server je Heilmittel annimmt (heilmittel-items-pruefen.js). */
const MAX_EINHEITEN = 60;

/**
 * Ganze Zahl aus „10“, „10x“ oder „10 Einheiten“. Kommazahlen werden nicht gerundet.
 * @param {string} roh @returns {number | null}
 */
function ganzeZahl(roh) {
  const m = /^(\d{1,3})\s*(?:x|einheiten|einheit|eh|mal)?$/i.exec(roh.trim());
  return m ? Number(m[1]) : null;
}

/**
 * Geldbetrag: 12,50 · 12.50 · 1.234,56 · mit € oder EUR.
 * @param {unknown} roh
 * @returns {number | null}  null = kein eindeutiger Betrag
 */
export function leseBetrag(roh) {
  const s = String(roh ?? '').replace(/€|\beuro?\b/gi, '').trim();
  if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return /^\d+(?:[.,]\d{1,2})?$/.test(s) ? Number(s.replace(',', '.')) : null;
}

/** @type {[RegExp, string][]} Werte wie in der Maske (#rzHbOrt) */
const ORTE = [
  [/^(wohnung|zuhause|zu hause|h(ä|ae)uslich(keit)?|h(ä|ae)usliche umgebung)$/, 'haeuslich'],
  [/^(soziale[_ ]einrichtung|heim|pflegeheim|altenheim|seniorenheim|heim ?\/ ?soziale einrichtung)$/, 'soziale_einrichtung'],
  [/^(tagespflege|kurzzeitpflege|betreutes wohnen|tagespflege_kurzzeit_betreut|tages-? ?\/ ?kurzzeitpflege(, betreutes wohnen)?)$/, 'tagespflege_kurzzeit_betreut'],
];

const deDatum = (/** @type {string} */ iso) => iso.split('-').reverse().join('.');

/** Tabellenprogramme führen solche Zellen aus. „- Text“ oder „-“ als Leerzeichen sind keine Formel. @param {string} s */
const istFormel = (s) => /^[=@]/.test(s) || /^[+-].*[(|!]/.test(s);

/** Zelle für die Fehlerdatei: gequotet, eine Formel am Anfang wird zu Text. @param {unknown} wert */
export function csvZelle(wert) {
  const s = String(wert ?? '');
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}

/**
 * Zeilennummer in der Datei je Datensatz. leseCsv() lässt leere Zeilen weg, danach stimmte die gezeigte Nummer nicht mehr.
 * @param {string} text
 * @returns {number[]}  mit Kopfzeile
 */
export function echteZeilennummern(text) {
  const nummern = [];
  let zeile = 1, start = 1, inText = false, leer = true;
  for (const c of `${String(text ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')}\n`) {
    if (c === '\n') {
      zeile++;
      if (inText) continue;
      if (!leer) nummern.push(start);
      start = zeile; leer = true;
    } else if (c === '"') inText = !inText;
    else if (!/[\s;,]/.test(c)) leer = false;
  }
  return nummern;
}

// ── Zeile ───────────────────────────────────────────────────────────────

/** Alter in vollen Jahren am Stichtag. @param {string | null | undefined} geburt @param {string} tag */
const alterAm = (geburt, tag) => (geburt ? Number(tag.slice(0, 4)) - Number(geburt.slice(0, 4)) - (tag.slice(5) < geburt.slice(5) ? 1 : 0) : null);

/**
 * Die Ergo-Angaben einer Importzeile.
 * @param {{
 *   w: (feld: string) => string, janein: (roh: string) => boolean | null, leseDatum: (roh: string) => string | null,
 *   leitsymptomatik: (roh: string) => string | null, ausstellungsdatum: string | null, geburtsdatum: string | null, heute: string,
 * }} k
 */
export function leseErgoZeile({ w, janein, leseDatum, leitsymptomatik, ausstellungsdatum, geburtsdatum, heute }) {
  /** @type {string[]} */ const fehler = [];
  /** @type {string[]} */ const hinweise = [];
  /** Leer heißt „nicht angekreuzt“, alles Unlesbare ist ein Fehler. @param {string} feld @param {string} name */
  const ja = (feld, name) => {
    const roh = w(feld);
    const wert = roh ? janein(roh) : false;
    if (wert === null) fehler.push(`${name}: „${roh}“ ist weder ja noch nein`);
    return wert === true;
  };
  /** @param {string} feld @param {string} name */
  const datum = (feld, name) => {
    const roh = w(feld), wert = leseDatum(roh);
    if (roh && !wert) fehler.push(`${name} „${roh}“ nicht lesbar oder in der Zukunft`);
    return wert;
  };
  /** @param {string} roh @param {string} name @returns {number | null} */
  const menge = (roh, name) => {
    if (!roh) { fehler.push(`${name}: Einheiten fehlen`); return null; }
    const n = ganzeZahl(roh);
    if (n === null || n < 1 || n > MAX_EINHEITEN) { fehler.push(`${name}: Einheiten „${roh}“ sind keine ganze Zahl von 1 bis ${MAX_EINHEITEN}`); return null; }
    return n;
  };

  for (const [feld, name] of [['diagnose_text', 'Diagnose'], ['leitsymptomatik_text', 'Leitsymptomatik Freitext'], ['frequenz', 'Frequenz'], ['arztname', 'Arzt'],
    ['krankenkasse', 'Krankenkasse'], ['altsystem_vo_nr', 'VO-Nr'], ['zuzahlung_alt_beleg', 'Beleg-Nr'], ['icd10', 'ICD-10'], ['icd10_2', 'ICD-10 (2)']]) {
    if (istFormel(w(feld))) fehler.push(`${name}: Formel in der Zelle, bitte als Text eintragen`);
  }

  // Diagnosegruppe und Leitsymptomatik
  const dg = normDgCode(w('diagnosegruppe'));
  const dgGueltig = Object.hasOwn(ERGO_KATALOG, dg || '');
  if (!dg) fehler.push('Diagnosegruppe fehlt');
  else if (!dgGueltig) fehler.push(`Diagnosegruppe „${w('diagnosegruppe')}“ gibt es in der Ergotherapie nicht (SB1–SB3, EN1–EN3, PS1–PS4)`);
  const freitext = w('leitsymptomatik_text') || null;
  let ls = leitsymptomatik(w('leitsymptomatik'));
  if (freitext) ls = `${(ls || '0000').slice(0, 3)}1`;   // Text im Feld d) heißt: d) ist angekreuzt

  // Blankoverordnung: Heilmittel, Menge und Frequenz bestimmt die Praxis, auf dem Papier steht keine Position.
  const blankoText = istBlankoText(w('heilmittel') || w('heilmittel_position'));
  const blanko = ja('blanko', 'Blanko') || (blankoText && !w('blanko'));
  if (blankoText && !blanko) fehler.push('Heilmittel 1 ist „Blankoverordnung“, die Spalte Blanko sagt nein');
  const doppelbehandlung = ja('doppelbehandlung', 'Doppelbehandlung');

  /** @type {{ code: string, bezeichnung: string, einheiten: number, doppelbehandlung: boolean }[]} */
  const items = [];
  /** @type {(number | null)[]} */ const mengen = [];
  /** @type {string[]} */ const erbrachtRoh = [];
  const zeilen = [1, 2, 3].map(n => ({
    n, hm: n === 1 ? w('heilmittel') || w('heilmittel_position') : w(`heilmittel${n}`), einheiten: w(n === 1 ? 'anzahl' : `anzahl${n}`), erbracht: w(`erbracht${n}`),
  }));
  // Beide Spalten gefüllt: Die Position ist eindeutiger als der Text.
  if (!blankoText && w('heilmittel_position')) zeilen[0].hm = w('heilmittel_position');
  const ergHm = w('ergaenzend_heilmittel'), ergMenge = w('ergaenzend_anzahl');
  let ergaenzend = null, ergaenzendEinheiten = null;

  if (blanko) {
    if (zeilen.some(z => (z.hm && !istBlankoText(z.hm)) || z.einheiten) || ergHm || ergMenge) {
      fehler.push('Blankoverordnung: Heilmittel und Einheiten bitte leer lassen');
    }
  } else {
    for (const z of zeilen) {
      if (!z.hm && !z.einheiten) {
        if (ganzeZahl(z.erbracht) !== 0 && z.erbracht) fehler.push(`Schon erbracht ${z.n} angegeben, aber Heilmittel ${z.n} fehlt`);
        continue;
      }
      const name = `Heilmittel ${z.n}`;
      const einheiten = menge(z.einheiten, name);
      mengen.push(einheiten);
      const treffer = ergoHeilmittelFinden(z.hm);
      if (!z.hm) fehler.push(`${name} fehlt, es sind nur Einheiten angegeben`);
      else if (!treffer) fehler.push(`${name}: „${z.hm}“ ist kein eindeutiges Heilmittel der Ergotherapie (MFB, SPB, HLT oder PFB)`);
      else if (!ERGO_VORRANGIG.includes(treffer.art || '')) fehler.push(`${name}: „${z.hm}“ ist kein vorrangiges Heilmittel`);
      else {
        // Die Liste nimmt höchstens 80 Zeichen je Bezeichnung, die Position steht dort ohnehin daneben.
        items.push({ code: treffer.code, bezeichnung: treffer.bezeichnung.length <= 80 ? treffer.bezeichnung : treffer.titel, einheiten: einheiten ?? 0, doppelbehandlung });
        erbrachtRoh.push(z.erbracht);
      }
    }
    if (!mengen.length) fehler.push('Heilmittel 1 fehlt');
    if (new Set(items.map(i => i.code)).size < items.length) fehler.push('Dasselbe Heilmittel steht zweimal in der Zeile');
    if (ergHm || ergMenge) {
      const treffer = ergoHeilmittelFinden(ergHm);
      ergaenzendEinheiten = menge(ergMenge, 'Ergänzendes Heilmittel');
      if (!ergHm) fehler.push('Ergänzendes Heilmittel fehlt, es sind nur Einheiten angegeben');
      else if (treffer?.art !== 'THERMO') fehler.push(`Ergänzendes Heilmittel „${ergHm}“: möglich ist nur Wärme oder Kälte`);
      else ergaenzend = treffer;
    }
  }
  const vollstaendig = mengen.length > 0 && mengen.length === items.length && mengen.every(m => m !== null);
  const anzahl = vollstaendig ? items.reduce((summe, it) => summe + it.einheiten, 0) : null;

  // Kästchen
  const dringlich = ja('dringlich', 'Dringlich');
  const hausbesuch = ja('hausbesuch', 'Hausbesuch');
  const ortRoh = w('hausbesuch_ort');
  const ort = ORTE.find(([muster]) => muster.test(ortRoh.toLowerCase()))?.[1] ?? null;
  if (ortRoh && !hausbesuch) fehler.push('Ort des Hausbesuchs angegeben, aber Hausbesuch steht auf nein');
  else if (ortRoh && !ort) fehler.push(`Ort des Hausbesuchs „${ortRoh}“ unbekannt (Wohnung, Heim oder Tagespflege)`);
  else if (hausbesuch && !ort) hinweise.push('Ort des Hausbesuchs fehlt, bitte vor der Abrechnung ergänzen');
  const lhb = ja('lhb', 'LHB/BVB');
  const schiene = ja('schiene', 'Schiene');
  if (schiene) hinweise.push('Schiene verordnet: Praxura vermerkt sie in den Hinweisen, die Abrechnung bitte von Hand prüfen');
  // Leer heißt hier „nicht geprüft“ (null), nie „nein“: So hält die Abrechnung an, bis jemand nachgesehen hat (Migration 0112).
  const entlassmanagement = w('entlassmanagement') ? ja('entlassmanagement', 'Entlassmanagement') : null;
  if (entlassmanagement === null && !w('entlassungsdatum')) hinweise.push('Entlassmanagement nicht angegeben, bitte vor der Abrechnung prüfen');
  const entlassungsdatum = datum('entlassungsdatum', 'Entlassungsdatum');
  if (entlassmanagement && !w('entlassungsdatum')) fehler.push('Entlassmanagement: Entlassungsdatum fehlt');
  if (!entlassmanagement && w('entlassungsdatum')) fehler.push('Entlassungsdatum angegeben, aber Entlassmanagement steht nicht auf ja');
  if (entlassmanagement && blanko) fehler.push('Blankoverordnung und Entlassmanagement gehen nicht zusammen');
  const befreit = ja('zuzahlung_befreit', 'Zuzahlungsbefreit');
  ja('bericht', 'Therapiebericht');
  ja('abgerechnet', 'Im Altsystem abgerechnet');

  // Schon im alten System behandelt?
  const { frist } = ausstellungsdatum
    ? beginnFrist({ therapie_bereich: 'ergo', ausstellungsdatum, is_dringend: dringlich, entlassmanagement, entlassungsdatum })
    : { frist: null };
  const ersterTag = datum('erster_tag', 'Erster Behandlungstag');
  const letzterTag = datum('letzter_tag', 'Letzter Behandlungstag');
  const erbrachtJeZeile = leseErbracht({ gesamt: w('erbracht'), jeZeile: blanko ? zeilen.map(z => z.erbracht) : erbrachtRoh, blanko, items, fehler });
  const erbracht = erbrachtJeZeile.reduce((a, b) => a + b, 0);
  const zzRoh = w('zuzahlung_alt');
  const zuzahlungAlt = zzRoh ? leseBetrag(zzRoh) : null;
  if (zzRoh && zuzahlungAlt === null) fehler.push(`Zuzahlung „${zzRoh}“ ist kein Betrag (Beispiel: 12,50)`);

  if (erbracht) {
    if (blanko) fehler.push('Begonnene Blankoverordnung bitte im alten System zu Ende führen');
    else if (erbracht === anzahl) fehler.push('Alle Einheiten sind schon erbracht, bitte im alten System abrechnen');
    if (!w('erster_tag')) fehler.push('Begonnene Verordnung: Erster Behandlungstag fehlt (davon hängen Beginnfrist und Zuzahlung ab)');
    if (ersterTag && ausstellungsdatum && ersterTag < ausstellungsdatum) fehler.push('Erster Behandlungstag liegt vor dem Ausstellungsdatum');
    if (ersterTag && frist && ersterTag > frist) fehler.push(`Erster Behandlungstag liegt nach der Beginnfrist (${deDatum(frist)})`);
    if (ersterTag && letzterTag && letzterTag < ersterTag) fehler.push('Letzter Behandlungstag liegt vor dem ersten');
    const kind = ersterTag !== null && (alterAm(geburtsdatum, ersterTag) ?? 99) < 18;
    if (!zzRoh && !befreit && !kind) fehler.push('Begonnene Verordnung: bereits kassierte Zuzahlung fehlt. Wurde nichts kassiert, bitte 0 eintragen');
    if (befreit && zuzahlungAlt) hinweise.push('Zuzahlung kassiert, obwohl befreit: bitte mit der bisherigen Software klären');
    hinweise.push(`Schon erbracht: ${erbracht} von ${anzahl ?? '?'} Einheiten, geplant wird nur der Rest`);
    hinweise.push('Die Kassendatei hält diese Verordnung an, bis geklärt ist, welches System sie abrechnet');
  } else {
    if (w('letzter_tag') || w('erster_tag')) fehler.push('Behandlungstag angegeben, aber keine schon erbrachten Einheiten');
    if (frist && heute > frist) fehler.push(`Beginnfrist am ${deDatum(frist)} abgelaufen (HeilM-RL § 15)`);
  }

  // Den Wortlaut „Teilweise im Altsystem erbracht: N“ lesen tagesstatus.js (Kassendatei) und sitzung-abgleich.js (Restmenge).
  const vermerk = [
    erbracht ? `Teilweise im Altsystem erbracht: ${erbracht} Einheit(en)${items.length > 1 ? ` (${erbrachtJeZeile.map((n, i) => `Zeile ${i + 1}: ${n}`).join(', ')})` : ''}${letzterTag ? `, zuletzt am ${deDatum(letzterTag)}` : ''}.` : '',
    schiene ? 'Schiene verordnet.' : '',
  ].filter(Boolean).join(' ');

  return {
    fehler, hinweise, dg: dg || null, ls, freitext, blanko, lhb, items: blanko ? [] : items, anzahl, doppelbehandlung,
    heilmittel: blanko ? BLANKO_TEXT : items.length ? items[0].bezeichnung : null,
    ergaenzendesHeilmittel: ergaenzend?.bezeichnung ?? null, ergaenzendPosition: ergaenzend?.code ?? null, ergaenzendEinheiten,
    dringlich, hausbesuchOrt: hausbesuch ? ort : null, entlassmanagement, entlassungsdatum: entlassmanagement ? entlassungsdatum : null,
    ersterTag, erbracht, zuzahlungAlt, vermerk,
  };
}

/**
 * Schon erbrachte Einheiten je Heilmittel. Bei mehreren Heilmitteln reicht eine Gesamtzahl nicht: Sonst wäre
 * geraten, von welchem noch wie viel offen ist.
 * @param {{ gesamt: string, jeZeile: string[], blanko: boolean, items: { einheiten: number }[], fehler: string[] }} k
 * @returns {number[]}
 */
function leseErbracht({ gesamt, jeZeile, blanko, items, fehler }) {
  /** @param {string} roh */
  const zahl = (roh) => {
    if (!roh) return 0;
    const n = ganzeZahl(roh);
    if (n === null) fehler.push(`Schon erbracht: „${roh}“ ist keine ganze Zahl`);
    return n ?? 0;
  };
  const summe = zahl(gesamt);
  let je = jeZeile.map(zahl);
  if (blanko || !items.length) return [summe || je.reduce((a, b) => a + b, 0)];
  if (summe && !je.some(Boolean)) {
    if (items.length > 1) { fehler.push('Schon erbracht: bitte je Heilmittel angeben (Schon erbracht 1, 2, 3)'); return [summe]; }
    je = [summe];
  } else if (summe && summe !== je.reduce((a, b) => a + b, 0)) fehler.push(`Schon erbracht: Gesamtzahl ${summe} passt nicht zu den Einzelangaben`);
  je.forEach((n, i) => { if (items[i].einheiten && n > items[i].einheiten) fehler.push(`Heilmittel ${i + 1}: mehr Einheiten erbracht (${n}) als verordnet (${items[i].einheiten})`); });
  return je;
}
