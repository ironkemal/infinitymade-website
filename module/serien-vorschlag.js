/**
 * serien-vorschlag.js — Folgetermine einer Anfrage aus den Wunschtagen des Patienten vorschlagen.
 *
 * Das Widget speichert „Zeit: Di, Mi, Sa · Nachmittag“ in den Notizen und die Frequenz („2x pro Woche“).
 * Die Maske schlägt daraus Folgetermine vor; die Praxis wählt ab, ändert oder ergänzt sie.
 * Reine Funktionen ohne DOM, damit testbar.
 */
'use strict';

const TAG_NR = { So: 0, Mo: 1, Di: 2, Mi: 3, Do: 4, Fr: 5, Sa: 6 };

/** Wochentage (0 = So … 6 = Sa) aus der Notizzeile „Zeit: Di, Mi · Nachmittag“. „Flexibel“ oder fehlend → []. */
export function wunschTageAus(notizen) {
  const zeile = String(notizen || '').split('\n').find(z => /^Zeit:/.test(z));
  if (!zeile) return [];
  const tage = zeile.replace(/^Zeit:\s*/, '').split('·')[0];
  const nummern = [];
  for (const t of tage.split(',').map(x => x.trim().slice(0, 2))) {
    if (t in TAG_NR && !nummern.includes(TAG_NR[t])) nummern.push(TAG_NR[t]);
  }
  return nummern;
}

/** Termine je Woche aus der Frequenz („2x pro Woche“, „2–3x pro Woche“ → untere Zahl). null = unbekannt. */
export function proWocheAus(frequenz) {
  const f = String(frequenz || '');
  if (/^t(ä|ae|a)glich$/i.test(f.trim())) return 7;
  const m = /(\d+)/.exec(f);
  return m ? Math.min(7, Math.max(1, Number(m[1]))) : null;
}

const tagNr = (/** @type {string} */ iso) => new Date(iso + 'T12:00:00Z').getUTCDay();
const plusTage = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(iso + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10);

/**
 * Nächstes Datum ab `heuteIso` (einschließlich), das auf einen Wunschtag aus `notizen` fällt.
 * Ohne Wunschtage oder bei ungültigem Datum wird `heuteIso` zurückgegeben (Prüfbericht 20.12.2026, Mittel #1).
 * @param {string} heuteIso
 * @param {string | null | undefined} notizen
 * @returns {string}
 */
export function naechsterWunschtag(heuteIso, notizen) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(heuteIso || '')) return heuteIso;
  const tage = wunschTageAus(notizen);
  if (!tage.length) return heuteIso;
  for (let offset = 0; offset < 7; offset++) {
    const datum = plusTage(heuteIso, offset);
    if (tage.includes(tagNr(datum))) return datum;
  }
  return heuteIso;
}

/**
 * Datumsvorschläge für die Folgetermine (ohne den ersten Termin).
 * @param {{ startDatum: string, anzahl: number, wunschTage?: number[], proWoche?: number | null }} o
 * @returns {string[]}
 */
export function schlageFolgetermine({ startDatum, anzahl, wunschTage = [], proWoche = null }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDatum || '')) return [];
  const gesucht = Math.min(98, Math.max(0, Math.floor(anzahl) - 1));
  if (!gesucht) return [];
  const tage = wunschTage.length ? wunschTage : [tagNr(startDatum)];
  // Je Woche höchstens so viele Termine, wie der Patient Tage genannt hat — erfundene Tage gibt es nicht.
  const jeWoche = Math.min(proWoche || tage.length, tage.length);
  // Montag-zuerst-Reihenfolge, damit „Sa“ vor „So“ und Wochenbeginn stimmt.
  const reihe = [...tage].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
  const montag = plusTage(startDatum, -((tagNr(startDatum) + 6) % 7));
  const vorschlaege = [];
  for (let woche = 0; woche < 80 && vorschlaege.length < gesucht; woche++) {
    let genutzt = woche === 0 ? 1 : 0;     // der erste Termin zählt in seiner Woche mit
    for (const tag of reihe) {
      if (vorschlaege.length >= gesucht || genutzt >= jeWoche) break;
      const datum = plusTage(montag, woche * 7 + ((tag + 6) % 7));
      if (datum <= startDatum) continue;
      vorschlaege.push(datum);
      genutzt++;
    }
  }
  return vorschlaege;
}

/**
 * Wunsch-Tageszeit aus der Notizzeile „Zeit: Di, Mi · Nachmittag (12–16)“. null = keine/flexibel.
 * Ausdrückliche Stunden in Klammern gelten; sonst die üblichen Fenster (Nachmittag großzügig 12–19,
 * weil das ältere Formular 15–19 Uhr meint, das Widget 12–16).
 * @returns {{ label: string, fenster: [number, number][] } | null}
 */
export function tageszeitAus(notizen) {
  const zeile = String(notizen || '').split('\n').find(z => /^Zeit:/.test(z));
  const teil = zeile?.split('·').slice(1).join('·').trim();
  if (!teil || /flexibel/i.test(teil)) return null;
  /** @type {[number, number][]} */
  const fenster = [];
  const labels = [];
  for (const stueck of teil.split(/[,/]| oder /)) {
    const s = stueck.trim();
    if (!s) continue;
    const klammer = /(\d{1,2})\s*[–-]\s*(\d{1,2})/.exec(s);
    const ab = /ab\s*(\d{1,2})/.exec(s);
    const spaet = /sp(ä|ae)t/i.test(s);
    let f = null;
    if (klammer) f = [Number(klammer[1]), Number(klammer[2])];
    else if (ab) f = [Number(ab[1]), 20];
    else if (spaet) f = [16, 20];
    else if (/vormittag/i.test(s)) f = [8, 12];
    else if (/nachmittag/i.test(s)) f = [12, 19];
    else if (/mittag/i.test(s)) f = [12, 15];
    if (f) { fenster.push(f); labels.push(s.replace(/\s*\(.*\)/, '').trim()); }
  }
  return fenster.length ? { label: [...new Set(labels)].join(' / '), fenster } : null;
}

/** Text, wenn die Uhrzeit außerhalb der Wunsch-Tageszeit liegt; sonst ''. */
export function zeitwunschHinweis(zeit, wunsch) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(zeit || ''));
  if (!wunsch || !m) return '';
  const minuten = Number(m[1]) * 60 + Number(m[2]);
  if (wunsch.fenster.some(([a, b]) => minuten >= a * 60 && minuten < b * 60)) return '';
  return `Patient wünscht ${wunsch.label}`;
}
