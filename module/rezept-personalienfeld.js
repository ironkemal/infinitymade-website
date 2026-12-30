// @ts-check
/**
 * rezept-personalienfeld.js — das Feld oben links auf Muster 13, aus dem gelesenen Text der Seite.
 *
 * Der Barcode trägt weder Anschrift noch „IK des Leistungserbringers“ (KBV-BFB 4.80 § 3.11.1, 33 Felder). Beides
 * steht nur gedruckt auf dem Papier. Dieses Modul holt die Anschrift, und ohne Barcode auch die übrigen Angaben.
 *
 * Grundsatz: lieber leer als falsch. Übernommen wird nur, was sich selbst prüfen lässt (Prüfziffer der
 * Versichertennummer, Postleitzahl mit passendem Ort) oder an einem festen Platz steht. Der Mensch bestätigt alles.
 *
 * @typedef {{ text: string, confidence: number, rect: { left: number, top: number, right: number, bottom: number } }} Wort
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { pruefeKvnr } from './kvnr.js?v=20260814';

/** Höchstlängen der Kassendatei (NAD): längere Werte wies die Prüfung später ohnehin ab. */
const MAX_STRASSE = 30, MAX_ORT = 25;

/** @param {Wort} w */
const mitte = (w) => (w.rect.top + w.rect.bottom) / 2;

/** Wörter zu Zeilen ordnen; ein breiter Zwischenraum trennt Nachbarfelder. @param {Wort[]} woerter @returns {Wort[][]} */
function zeilenAus(woerter) {
  /** @type {Wort[][]} */ const zeilen = [];
  for (const w of [...woerter].sort((a, b) => mitte(a) - mitte(b))) {
    const z = zeilen.find((r) => Math.abs(mitte(r[r.length - 1]) - mitte(w)) < 0.5 * (w.rect.bottom - w.rect.top));
    if (z) z.push(w); else zeilen.push([w]);
  }
  return zeilen.flatMap((z) => {
    z.sort((a, b) => a.rect.left - b.rect.left);
    /** @type {Wort[][]} */ const teile = [[z[0]]];
    for (const w of z.slice(1)) {
      const letzte = teile[teile.length - 1], vor = letzte[letzte.length - 1];
      if (w.rect.left - vor.rect.right > 2.2 * (w.rect.bottom - w.rect.top)) teile.push([w]); else letzte.push(w);
    }
    return teile;
  });
}
const alsText = (/** @type {Wort[]} */ z) => z.map((w) => w.text).join(' ').replace(/^[|_[\]\s]+|[|_[\]\s]+$/g, '').trim();

/** Kleinbuchstaben ohne Zeichen, zum Vergleich mit dem amtlichen Ortsnamen. @param {string} t */
const glatt = (t) => t.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');

/** Lesefehler im Ort erlauben: höchstens jeder fünfte Buchstabe daneben. @param {string} a @param {string} b */
function aehnlich(a, b) {
  if (!a || !b) return false;
  let reihe = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const neu = [i];
    for (let j = 1; j <= b.length; j++) neu[j] = Math.min(reihe[j] + 1, neu[j - 1] + 1, reihe[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    reihe = neu;
  }
  return reihe[b.length] <= Math.floor(Math.max(a.length, b.length) / 5);
}

/**
 * Den gelesenen Ort am amtlichen prüfen. @param {(plz: string) => Promise<string[]>} orteZu
 * @returns {(plz: string, ort: string) => Promise<string>} amtlicher Name, oder '' wenn keiner passt
 */
export const passenderOrt = (orteZu) => async (plz, ort) => {
  const amtlich = await orteZu(plz), g = glatt(ort);
  // Auf unscharfen Fotos fehlen die Punkte: „Bobingen“ ist Böbingen.
  const ohne = (/** @type {string} */ t) => t.toLowerCase().normalize('NFD').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');
  return (amtlich.find((o) => glatt(o) === g || ohne(o) === ohne(ort)) ?? amtlich.find((o) => aehnlich(glatt(o), g) || (g.length > 3 && glatt(o).startsWith(g)))) || '';
};

/** 08.03.75 oder 08.03.1975 als ISO. Zweistellig: nie in der Zukunft. @param {string} t @param {Date} [heute] */
export function kurzesDatum(t, heute = new Date()) {
  const m = t.replace(/\s/g, '').match(/^(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})$/);
  if (!m) return undefined;
  let jahr = Number(m[3]);
  if (m[3].length === 2) { jahr += 2000; if (jahr > heute.getFullYear()) jahr -= 100; }
  const iso = `${jahr}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`, d = new Date(iso);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : undefined;
}

/**
 * @param {{ woerter: Wort[], width: number, height: number }} seite
 * @param {(plz: string) => Promise<string[]>} orteZu amtliche Orte zu einer Postleitzahl
 * @param {Date} [heute]
 * @returns {Promise<{ patient: Record<string, string>, arzt: Record<string, string> }>} nur gefundene Angaben
 */
export async function liesPersonalienfeld({ woerter, width, height }, orteZu, heute = new Date()) {
  /** @type {Record<string, string>} */ const patient = {};
  /** @type {Record<string, string>} */ const arzt = {};
  // Nur oben links: Unten rechts steht der Arztstempel, auch er hat eine Postleitzahl.
  const links = Math.max(0, Math.min(...woerter.filter((w) => w.confidence > 0.5).map((w) => w.rect.left)));
  const feld = woerter.filter((w) => w.confidence >= 0.5 && w.rect.top < height * 0.42 && w.rect.right < links + (width - links) * 0.6 && /[\p{L}\d]/u.test(w.text));
  const zeilen = zeilenAus(feld);

  const adressen = [];
  for (const zeile of zeilen) {
    // Links am Rand stehen „Zuzahlungsfrei“, „Unfallfolgen“ und Kästchen auf gleicher Höhe. Gezählt wird ab der Postleitzahl.
    const ab = zeile.findIndex((w, k) => /^(?:D[-–]?)?\d{5}$/.test(w.text) && /^\p{L}/u.test(zeile[k + 1]?.text || ''));
    const z = ab < 0 ? zeile : zeile.slice(ab);
    const m = alsText(z).match(/^(?:D[-–\s]?)?(\d{5})\s+(\p{L}[\p{L} .()/-]+)$/u);
    if (!m) continue;
    const ort = await passenderOrt(orteZu)(m[1], m[2]);
    if (!ort || ort.length > MAX_ORT) continue;
    adressen.push({ z, plz: m[1], ort });
  }
  if (adressen.length === 1) {
    const { z, plz, ort } = adressen[0], hoch = z[0].rect.bottom - z[0].rect.top;
    patient.plz = plz; patient.city = ort;
    /** Die Zeile über `unter`, linksbündig und ohne Lücke. @param {Wort[]} unter */
    const darueber = (unter) => zeilen.map((r) => r.slice(Math.max(0, r.findIndex((w) => w.rect.left > unter[0].rect.left - 1.2 * hoch)))).filter((r) => Math.abs(r[0].rect.left - unter[0].rect.left) < 2.5 * hoch
      && mitte(unter[0]) - mitte(r[0]) > 0.6 * hoch && mitte(unter[0]) - mitte(r[0]) < 3.2 * hoch).sort((a, b) => mitte(b[0]) - mitte(a[0]))[0];
    const strasse = darueber(z), text = strasse ? alsText(strasse) : '';
    const sicher = strasse?.every((w) => w.confidence >= 0.6);
    if (sicher && text.length <= MAX_STRASSE && /^\p{L}[\p{L}\d .'/-]*\s\d{1,4}\s?[a-z]?(?:\s?[-/]\s?\d{1,4}\s?[a-z]?)?$/iu.test(text)) {
      patient.street = text;
      // Darüber stehen Vorname und Nachname je in einer Zeile. Namen lassen sich nicht nachrechnen: nur sicher Gelesenes.
      const name = (/** @type {Wort[] | undefined} */ r) => (r && r.every((w) => w.confidence >= 0.8) && /^\p{Lu}[\p{L} '.-]{1,44}$/u.test(alsText(r)) ? alsText(r) : '');
      const vor = darueber(strasse), nach = vor && darueber(vor);
      if (name(vor) && name(nach)) { patient.first_name = name(vor); patient.last_name = name(nach); }
    }
  }

  // Nicht aus der Zeile der Arzt-Nr.: Eine Linie davor liest sich als Buchstabe, und die Prüfziffer geht in einem von zehn Fällen auf.
  const arztZeile = feld.find((w) => /^(?:Arzt-?Nr|Betriebsst[äa]tten)/i.test(w.text));
  const kvnr = [...new Set(feld.filter((w) => !arztZeile || w.rect.bottom < arztZeile.rect.bottom).map((w) => w.text.replace(/[^A-Z0-9]/gi, '').toUpperCase()).filter((t) => /^[A-Z]\d{9}$/.test(t) && pruefeKvnr(t).ok))];
  if (kvnr.length === 1) patient.versichertennummer = kvnr[0];

  /** Der Wert unter einer Beschriftung. @param {RegExp} name @param {RegExp} muster */
  const unter = (name, muster) => {
    const schild = feld.find((w) => name.test(w.text));
    if (!schild) return undefined;
    const h = schild.rect.bottom - schild.rect.top;
    const treffer = feld.filter((w) => w.confidence >= 0.8 && muster.test(w.text) && w.rect.top >= schild.rect.bottom - 0.5 * h
      && w.rect.top < schild.rect.bottom + 0.03 * height && Math.abs(w.rect.left - schild.rect.left) < 0.06 * width);
    return treffer.length === 1 ? treffer[0].text : undefined;
  };
  const set = (/** @type {Record<string, string>} */ ziel, /** @type {string} */ k, /** @type {string | undefined} */ wert) => { if (wert) ziel[k] = wert; };
  set(patient, 'krankenkasse_ik', unter(/^Kostentr[äa]gerkennung$/i, /^10\d{7}$/));
  set(patient, 'versichertenstatus', unter(/^Status$/i, /^[135]\d{6}$/)?.[0]);
  set(arzt, 'bsnr', unter(/^Betriebsst[äa]tten/i, /^\d{9}$/));
  set(arzt, 'lanr', unter(/^Arzt-?Nr/i, /^\d{9}$/));

  // Beide Daten stehen im Feld: Das Ausstellungsdatum liegt unter „Datum“, das andere ist das Geburtsdatum.
  const datum = unter(/^Datum$/i, /^\d{1,2}\.\d{1,2}\.(\d{4}|\d{2})$/);
  const iso = datum && kurzesDatum(datum, heute);
  if (iso) arzt.ausstellungsdatum = iso;
  const geboren = feld.filter((w) => w.confidence >= 0.8 && /^\d{1,2}\.\d{1,2}\.(\d{4}|\d{2})$/.test(w.text) && w.text !== datum);
  if (iso && geboren.length === 1) set(patient, 'geburtsdatum', kurzesDatum(geboren[0].text, heute));
  return { patient, arzt };
}

/** Die IK unten links, falls gedruckt: nur zum Vergleich mit der eigenen IK, nie zum Übernehmen (gkv-302, 30.12.2026). @param {string} text */
export function ikAufPapier(text) {
  const m = text.match(/IK des Leistungserbringers\D{0,40}?(\d{9})(?!\d)/i);
  return m ? m[1] : '';
}
