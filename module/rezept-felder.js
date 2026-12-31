// @ts-check
/**
 * rezept-felder.js — Muster 13 ohne Barcode: aus gelesenen Wörtern und ihrer Lage die Felder der Verordnung.
 *
 * Bis 30.12.2026 verlangte der Textweg feste Beschriftungen in guter Schrift und mindestens zwei sicher gelesene
 * Angaben. Auf echten Fotos fehlte davon fast immer etwas, dann ging auch alles übrige Gelesene verloren. Hier zählt jede
 * Angabe für sich: Der Vordruck ist immer gleich aufgebaut, also bestimmen Zeile und Spalte das Feld, und die Form
 * des Werts (Prüfziffer, Kode, Datum) entscheidet, ob er übernommen wird. Was nicht passt, bleibt leer.
 *
 * Eine Seite wird mehrfach gelesen (verschieden aufbereitet). `vereinige` nimmt je Feld den Wert mit den meisten Stimmen.
 * Der Mensch vergleicht und bestätigt danach alles in der Maske (Konsey 30.11.2026).
 *
 * @typedef {import('./rezept-personalienfeld.js').Wort} Wort
 * @typedef {{ woerter: Wort[], width: number, height: number }} Seite
 * @typedef {{ wert: any, sicher: number }} Fund
 * @typedef {Record<string, Fund>} Funde
 */
// @ts-ignore TS2307: tsc löst Import mit ?v=-Query nicht auf
import { isValidLanr } from './lanr-pruefung.js?v=20260929r';
import { pruefeKvnr } from './kvnr.js?v=20260814';
// @ts-ignore TS2307
import { kurzesDatum } from './rezept-personalienfeld.js?v=20261231f';

/** Alle Diagnosegruppen des Heilmittelkatalogs. „DE“ für DF ist ein häufiger Lesefehler und darf nicht durchgehen. */
export const DG = /^(?:WS|EX|CS|ZN|PN|AT|GE|LY|SO[1-5]|SB[1-3]|EN[1-4]|PS[1-4]|DF|NF|QF|UI[12]|ST[1-4]|SC|SP[1-6]|RE[12]|SF|SAS|CF)$/;

/** @param {string} t */
const glatt = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/** Abstand zweier Wörter in Zeichen. @param {string} a @param {string} b */
export function abstand(a, b) {
  let reihe = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const neu = [i];
    for (let j = 1; j <= b.length; j++) neu[j] = Math.min(reihe[j] + 1, neu[j - 1] + 1, reihe[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    reihe = neu;
  }
  return reihe[b.length];
}

/** Ziffern, die der Leser gern als Buchstaben liest. @param {string} t */
const alsZiffern = (t) => t.replace(/[OoQD]/g, '0').replace(/[Il|!]/g, '1').replace(/S/g, '5').replace(/B/g, '8').replace(/Z/g, '2');

/** ICD-10 aus einem Wort: erst wörtlich, dann mit den üblichen Verwechslungen im Zahlenteil. @param {string} roh */
export function alsIcd(roh) {
  const t = roh.replace(/^[^A-Za-z]+/, '').replace(/[^\p{L}\d]+$/u, '').replace(',', '.');
  const m = t.match(/^([A-Z])([\dOoIl|SB]{2})(?:\.?([\dOoIl|SB]{1,2}))?$/);
  if (!m) return '';
  const zwei = alsZiffern(m[2]), rest = m[3] ? alsZiffern(m[3]) : '';
  // Ohne eine einzige echte Ziffer ist es ein Wort („SOB“), kein Kode.
  return /\d/.test(t) && /^\d{2}$/.test(zwei) ? m[1] + zwei + (rest ? `.${rest}` : '') : '';
}

/** Prüfziffer eines Institutionskennzeichens (Stellen 3 bis 8, abwechselnd doppelt). @param {string} ik */
export function ikStimmt(ik) {
  if (!/^\d{9}$/.test(ik)) return false;
  let summe = 0;
  for (let i = 2; i < 8; i++) { const n = Number(ik[i]) * (i % 2 ? 1 : 2); summe += n > 9 ? n - 9 : n; }
  return summe % 10 === Number(ik[8]);
}

/** Alle Teilstücke fester Länge: Eine Kästchenlinie neben der Nummer liest sich als zusätzliche 1. @param {string} t @param {number} n */
const stuecke = (t, n) => Array.from({ length: Math.min(4, Math.max(0, t.length - n + 1)) }, (_, i) => t.slice(i, i + n));
/** Welche Buchstaben der Leser am Anfang für eine Ziffer hält. Ohne die 1: Die ist meist eine Linie davor. @type {Record<string, string>} */
const STATT = { 0: 'ODQCU', 2: 'Z', 4: 'A', 5: 'S', 6: 'G', 7: 'TZY', 8: 'BRS', 9: 'PQ' };

/**
 * Versichertennummer aus einem Wort. Die Prüfziffer entscheidet; ein ersetzter Anfangsbuchstabe zählt nur, wenn genau einer passt.
 * Bis 30.12.2026 galt auch eine 1 am Anfang als Buchstabe: Aus der Linie vor der Arzt-Nr. („|987654321“) wurde so in vier von
 * zehn Fällen eine gültige falsche Nummer.
 * @param {string} roh @returns {{ wert: string, sicher: number } | null}
 */
export function alsKvnr(roh) {
  const t = roh.toUpperCase().replace(/[^A-Z0-9]/g, ''), gut = new Set(), ersetzt = new Set();
  if (t.length < 10 || t.length > 13) return null;
  for (const [i, s] of stuecke(t, 10).entries()) {
    const z = alsZiffern(s.slice(1));
    if (!/^\d{9}$/.test(z)) continue;
    if (/[A-Z]/.test(s[0])) { if (pruefeKvnr(s[0] + z).ok) gut.add(s[0] + z); }
    // Nur ganz vorn oder direkt hinter der Linie, nie mitten in einer längeren Zahl.
    else if (i === 0 ? t.length === 10 : i === 1 && /[1IL]/.test(t[0]) && t.length === 11) for (const b of STATT[s[0]] || '') if (pruefeKvnr(b + z).ok) ersetzt.add(b + z);
  }
  if (gut.size === 1) return { wert: [...gut][0], sicher: 1 };
  return !gut.size && ersetzt.size === 1 ? { wert: [...ersetzt][0], sicher: 0.6 } : null;
}

/** Datum aus einem Wort, auch mit Linie davor oder fehlendem Punkt. @param {string} roh @param {Date} heute @returns {{ iso: string, genau: boolean } | null} */
export function alsDatum(roh, heute) {
  const t = roh.replace(/,/g, '.').replace(/[^\d.]/g, '').replace(/\.{2,}/g, '.').replace(/^\.+|\.+$/g, ''), genau = kurzesDatum(t, heute);
  if (genau) return { iso: genau, genau: true };
  for (const s of [t, t.slice(1), t.slice(0, -1)]) {
    const m = s.match(/^(\d{2})\.?(\d{2})\.?(\d{4}|\d{2})$/), iso = m && (s.includes('.') || s.length === 6) && kurzesDatum(`${m[1]}.${m[2]}.${m[3]}`, heute);
    if (iso) return { iso, genau: false };
  }
  return null;
}

/**
 * Therapiefrequenz aus der Zeile neben Hausbesuch. „alle 4-6 Wochen“ und „4-6x wöchentlich“ sind das Gegenteil voneinander:
 * Die Einheit kommt immer mit, und eine Spanne nach „alle“ ohne sie zählt nicht.
 * @param {string} zeile
 */
export function alsFrequenz(zeile) {
  const t = zeile.replace(/\s*[-–]\s*(?=\d)/g, '-').replace(/\s+/g, ' ');
  const alle = t.match(/\balle (\d{1,2}(?:-\d{1,2})?) ?(Wochen?|Wo\.?|Monate?|Tage?)(?![a-zäöü])/i);
  if (alle) return `alle ${alle[1]} ${/^wo\.?$/i.test(alle[2]) ? 'Wochen' : alle[2][0].toUpperCase() + alle[2].slice(1).toLowerCase()}`;
  // „4-6 Wochen“ ohne Mal-Zeichen: Davor stand „alle“ und wurde übersehen. Lieber leer als das Gegenteil.
  if (/\balle\b|\d ?(?:Wochen|Monate|Tage)\b/i.test(t)) return '';
  const m = t.match(/(?:^|\s)([1-7])(?:-([1-7]))? ?(x|×|mal)? ?(w[öo]chentlich|w[öo]ch\.?|wtl\.?|monatlich|mtl\.?|t[äa]glich|tgl\.?|(?:pro|je|\/|in der) ?(?:Woche|Monat|Tag))?(?![\p{L}\d])/iu);
  // Eine einzelne Ziffer ohne Einheit kann auch ein halbes Kästchen sein.
  if (!m || !(m[2] || m[4])) return '';
  const einheit = !m[4] ? '' : /^w|woche/i.test(m[4]) ? 'wöchentlich' : /^m|monat/i.test(m[4]) ? 'monatlich' : 'täglich';
  return `${m[1]}${m[2] ? `-${m[2]}` : ''}${einheit ? `x ${einheit}` : ''}`;
}

/**
 * Felder einer Lesung.
 * @param {Seite} seite @param {Date} [heute]
 * @returns {Funde}
 */
export function felderAus({ woerter, width, height }, heute = new Date()) {
  /** @type {Funde} */ const f = {};
  const w = woerter.filter((x) => /[\p{L}\d]/u.test(x.text)).map((x) => ({
    t: x.text, g: glatt(x.text), s: x.confidence, l: x.rect.left / width, r: x.rect.right / width,
    y: (x.rect.top + x.rect.bottom) / 2 / height, h: (x.rect.bottom - x.rect.top) / height,
  })).filter((x) => x.h < 0.05);
  /** @typedef {typeof w[number]} W */
  /**
   * Beschriftung suchen; je länger das Wort, desto mehr Lesefehler sind erlaubt.
   * @param {string[]} namen @param {(x: W) => boolean} [wo] @returns {W | undefined}
   */
  const schild = (namen, wo = () => true) => w.filter(wo).map((x) => ({ x, d: Math.min(...namen.map((n) => abstand(x.g, n) / n.length)) }))
    .filter((k) => k.d <= 0.2).sort((a, b) => a.d - b.d)[0]?.x;
  const setze = (/** @type {string} */ k, /** @type {any} */ wert, /** @type {number} */ sicher) => {
    if (wert && (!f[k] || f[k].sicher < sicher)) f[k] = { wert, sicher };
  };
  const zeile = (/** @type {W} */ a, tol = 0.011) => w.filter((x) => Math.abs(x.y - a.y) < tol).sort((a1, b1) => a1.l - b1.l);

  // ── Waagerechte Grenzen: Die Abschnitte stehen immer in derselben Reihenfolge ──
  const diagnosen = schild(['behandlungsrelevante', 'diagnosen']) || schild(['icd10']);
  const nachMassgabe = schild(['kataloges', 'massgabe'], (x) => x.y > (diagnosen?.y ?? 0.2) + 0.03);
  const spalteMenge = schild(['behandlungseinheiten']);
  const yHm = nachMassgabe?.y ?? spalteMenge?.y;
  const leit = schild(['leitsymptomatik'], (x) => x.y > (diagnosen?.y ?? 0.15) && x.y < (yHm ?? 0.6));
  const gruppe = schild(['diagnosegruppe', 'gruppe', 'diagnose'], (x) => x.y > (diagnosen?.y ?? 0.15) + 0.02 && x.y < (yHm ?? 0.6) && x.l < 0.3);
  const yUnten = Math.min(...[schild(['erganzendes'], (x) => x.y > (yHm ?? 0.4)), schild(['therapiebericht', 'hausbesuch', 'therapiefrequenz', 'ausstellungsdatum', 'therapieziele'], (x) => x.y > (yHm ?? 0.4) + 0.012)].filter((x) => !!x).map((x) => x.y - 0.006), (yHm ?? 0.45) + 0.16);
  const rand = Math.min(...[diagnosen, nachMassgabe, gruppe, schild(['krankenkasse']), schild(['kostentragerkennung'])].filter((x) => !!x).map((x) => x.l), 0.15);

  // ── Diagnose ──
  // Bleibt hier etwas leer, liest rezept-text-scan.js diesen Streifen noch einmal vergrößert.
  if (diagnosen && yHm != null && yHm > diagnosen.y + 0.05) f._diagnose = { wert: { oben: diagnosen.y - 0.012, unten: yHm + 0.008 }, sicher: 1 };
  const yDg = gruppe?.y ?? leit?.y;
  const kodes = w.filter((x) => x.y > (diagnosen?.y ?? 0.2) && x.y < (yDg ?? yHm ?? 0.45) - 0.004 && x.l < rand + 0.12)
    .map((x) => ({ kode: alsIcd(x.t), x })).filter((k) => k.kode).sort((a, b) => a.x.y - b.x.y);
  if (kodes[0]) setze('icd10', kodes[0].kode, kodes[0].x.s);
  if (kodes[1] && kodes[1].kode !== kodes[0].kode) setze('icd10_2', kodes[1].kode, kodes[1].x.s);

  if (yDg != null) {
    for (const x of w) {
      if (x.y < yDg - 0.02 || x.y > yDg + 0.03 || x.l < rand + 0.03 || x.l > rand + 0.2) continue;
      const t = x.t.replace(/[^\p{L}\d]/gu, ''), wert = DG.test(t) ? t : '';
      if (wert) setze('diagnosegruppe', wert, x.s);
    }
  }

  // ── Heilmittel und Menge: Zeilen zwischen „nach Maßgabe des Kataloges“ und „Ergänzendes Heilmittel“ ──
  if (yHm != null) {
    const zone = w.filter((x) => x.y > yHm + 0.006 && x.y < yUnten && !['heilmittel', 'behandlungseinheiten'].some((n) => abstand(x.g, n) <= n.length * 0.2)
      // Gleich unter der Überschrift steht die Beschriftung „Heilmittel“. Auch stark verlesen ist sie kein zweites Heilmittel.
      && !(x.y < yHm + 0.019 && x.l < rand + 0.05 && abstand(x.g, 'heilmittel') <= 5));
    const spalte = Math.max(0.6, (spalteMenge?.l ?? 0.75) - 0.06);
    const namen = zone.filter((x) => x.l < spalte && /\p{L}{2}/u.test(x.t)), rest = [...namen];
    /** @type {{ text: string, sicher: number, y: number }[]} */ const zeilen = [];
    while (rest.length) {
      const erste = rest.reduce((a, b) => (b.y < a.y ? b : a)), z = rest.filter((x) => Math.abs(x.y - erste.y) < 0.01).sort((a, b) => a.l - b.l);
      z.forEach((x) => rest.splice(rest.indexOf(x), 1));
      const buchstaben = z.filter((x) => /\p{L}{3}|^(?:KG|MT|PB|HLT|MFB|SPB|PFB|MLD)$/u.test(x.t));
      if (!buchstaben.length) continue;
      const text = z.filter((x) => x.s >= 0.35).map((x) => x.t).join(' ').replace(/^[^\p{L}\d]+|[^\p{L}\d).]+$/gu, '').replace(/\s{2,}/g, ' ');
      zeilen.push({ text, sicher: buchstaben.reduce((s, x) => s + x.s, 0) / buchstaben.length, y: erste.y });
    }
    const gut = zeilen.filter((z) => z.sicher >= 0.6 && z.text.length >= 2);
    if (gut.length) {
      // Manche Programme drucken die Menge direkt hinter den Namen statt in die Spalte.
      const dahinter = gut[0].text.match(/^(.*\p{L}.*?) +([1-9]\d?)$/u);
      setze('heilmittel', dahinter ? dahinter[1] : gut[0].text, gut[0].sicher);
      // Zweite Zeile nur melden: Welche Menge zu welchem Heilmittel gehört, entscheidet der Mensch.
      if (gut.filter((z) => z.y - gut[0].y > 0.012).length) setze('mehrere', true, 1);
      const mengen = zone.filter((x) => x.l >= spalte && Math.abs(x.y - gut[0].y) < 0.016).map((x) => ({ n: x.t.replace(/[^\p{L}\d]/gu, ''), s: x.s })).filter((m) => /^[1-9]\d?$/.test(m.n));
      if (!mengen.length && dahinter) setze('anzahl_einheiten', Number(dahinter[2]), gut[0].sicher);
      if (mengen.length === 1) setze('anzahl_einheiten', Number(mengen[0].n), mengen[0].s);
      // Eine einzeln stehende Ziffer übersieht der Leser oft: Ort merken, rezept-text-scan.js schaut dort noch einmal nach.
      f._menge = { wert: { x: spalte, y: gut[0].y }, sicher: gut[0].sicher };
    }
  }

  // ── Therapiefrequenz: rechts neben Hausbesuch ──
  const unten = schild(['therapiefrequenz', 'frequenz'], (x) => x.y > (yHm ?? 0.4)) || schild(['hausbesuch', 'therapiebericht'], (x) => x.y > (yHm ?? 0.4));
  if (unten) {
    const z = w.filter((x) => Math.abs(x.y - unten.y) < 0.022 && x.l > 0.55 && !/frequenz|therapie/i.test(x.t)).sort((a, b) => a.l - b.l);
    const wert = alsFrequenz(z.map((x) => x.t).join(' '));
    if (wert) setze('frequenz', wert, 0.8);
  }

  // ── Personalienfeld oben links: Nummern und Daten ──
  const oben = w.filter((x) => x.y < (diagnosen?.y ?? 0.36) && x.l < 0.62);
  const nummern = oben.map((x) => ({ x, t: x.t.replace(/[^\p{L}\d]/gu, '') }));
  // Die Versichertennummer steht zwischen ihrer Beschriftung und der Zeile mit der Arzt-Nr. Ohne eine der beiden bleibt sie leer.
  const kopfteil = (/** @type {W} */ x) => x.y < (diagnosen?.y ?? 0.36);
  const kasse = schild(['kostentragerkennung', 'versichertennr'], kopfteil), arztZeile = (schild(['arztnr'], kopfteil) ?? schild(['betriebsstattennr', 'betriebsstatten'], kopfteil))?.y;
  for (const { x, t } of nummern) {
    const inZeile = (kasse && x.y > kasse.y - 0.004 && x.y < kasse.y + 0.035) || (!kasse && arztZeile != null && x.y > arztZeile - 0.04);
    const vn = x.l > rand + 0.1 && inZeile && (arztZeile == null || x.y < arztZeile - 0.004) ? alsKvnr(t) : null;
    if (vn) setze('versichertennummer', vn.wert, vn.sicher);
    const ik = x.l < rand + 0.12 ? stuecke(alsZiffern(t), 9).filter((z) => /^10\d{7}$/.test(z) && ikStimmt(z)) : [];
    if (ik.length === 1) setze('krankenkasse_ik', ik[0], 1);
  }
  const untereZeile = arztZeile;
  if (untereZeile != null) {
    const zahlen = nummern.filter(({ x }) => x.y > untereZeile - 0.004 && x.y < untereZeile + 0.035).map(({ x, t }) => ({ x, t: alsZiffern(t) })).filter(({ t }) => /^\d{9,11}$/.test(t));
    const b = zahlen.filter(({ x }) => x.l < rand + 0.09), l = zahlen.filter(({ x }) => x.l >= rand + 0.09 && x.l < rand + 0.3);
    if (b.length === 1) {
      // Die Betriebsstättennummer hat keine Prüfziffer: Eine zehnte Stelle fällt nur weg, wenn sie außen eine 1 ist.
      const t = b[0].t, k = t.length === 9 ? t : t.length === 10 && t[0] === '1' && t[9] !== '1' ? t.slice(1) : t.length === 10 && t[9] === '1' && t[0] !== '1' ? t.slice(0, 9) : '';
      if (k) setze('bsnr', k, t.length === 9 ? b[0].x.s : Math.min(0.6, b[0].x.s));
    }
    if (l.length === 1) {
      const gut = stuecke(l[0].t, 9).filter(isValidLanr);
      if (gut.length === 1) setze('lanr', gut[0], Math.max(0.8, l[0].x.s)); else if (l[0].t.length === 9) setze('lanr', l[0].t, Math.min(0.7, l[0].x.s));
    }
  }
  const status = nummern.map(({ x, t }) => ({ x, t: alsZiffern(t).match(/[135]0[046-9]\d{4}(?=\d?$)|^[135]0[046-9]\d{2}$/)?.[0] || (/^[135]\d{6}$/.test(t) ? t : '') })).filter(({ x, t }) => t && x.l > rand + 0.28 && (!kasse || Math.abs(x.y - kasse.y) < 0.035));
  if (status.length === 1) setze('versichertenstatus', status[0].t[0], Math.max(status[0].x.s, status[0].t.length === 7 ? 0.8 : 0));

  const daten = oben.filter((x) => x.l > rand + 0.25).flatMap((x) => { const d = alsDatum(x.t, heute); return d ? [{ x: { ...x, s: d.genau ? x.s : Math.min(x.s, 0.7) }, iso: d.iso }] : []; });
  const heuteIso = heute.toISOString().slice(0, 10);
  const grenze = untereZeile != null ? untereZeile - 0.006 : null;
  const geb = daten.filter((d) => grenze == null ? false : d.x.y < grenze), aus = daten.filter((d) => grenze == null ? false : d.x.y >= grenze);
  if (geb.length === 1) setze('geburtsdatum', geb[0].iso, geb[0].x.s);
  if (aus.length === 1 && /** @type {string} */ (aus[0].iso) <= heuteIso) setze('ausstellungsdatum', aus[0].iso, aus[0].x.s);
  // Ohne Beschriftung entscheidet die Reihenfolge: oben Geburt, darunter Ausstellung.
  if (grenze == null && daten.length === 2) {
    const [a, b] = [...daten].sort((p, q) => p.x.y - q.x.y);
    if (/** @type {string} */ (a.iso) < /** @type {string} */ (b.iso) && b.x.y - a.x.y > 0.04) { setze('geburtsdatum', a.iso, a.x.s); setze('ausstellungsdatum', b.iso, b.x.s); }
  }

  // ── Name: unter „Name, Vorname des Versicherten“, über der Anschrift ──
  const nameSchild = schild(['versicherten', 'vorname'], (x) => x.y < 0.2 && x.l < 0.45), plz = oben.find((x) => /^\d{5}$/.test(x.t) && x.l < rand + 0.1 && x.y > (nameSchild?.y ?? 0));
  if (nameSchild && plz) {
    /** @type {W[][]} */ const z = [];
    for (const x of oben.filter((o) => o.y > nameSchild.y + 0.007 && o.y < plz.y - 0.007 && o.l < rand + 0.33 && o.l > rand - 0.03 && /\p{L}/u.test(o.t)).sort((a, b) => a.y - b.y)) {
      const letzte = z[z.length - 1];
      if (letzte && Math.abs(letzte[0].y - x.y) < 0.008) letzte.push(x); else z.push([x]);
    }
    const teile = z.map((r0) => {
      // Rechts daneben steht „geb. am“ mit dem Datum: Der Name endet dort oder an einer breiten Lücke.
      const sortiert = r0.sort((a, b) => a.l - b.l), ende = sortiert.findIndex((x, i) => /^(?:geb|am|gebam)$/.test(x.g) || (i > 0 && x.l - sortiert[i - 1].r > 0.05)), r = ende < 0 ? sortiert : sortiert.slice(0, ende);
      return { t: r.map((x) => x.t).join(' ').replace(/^[^\p{L}]+|[^\p{L}.,]+$/gu, ''), s: Math.min(1, ...r.map((x) => x.s)) };
    }).filter((x) => /\p{L}.*\p{L}/u.test(x.t));
    const NAME = /^\p{Lu}[\p{L}'.-]*(?: [\p{L}'.-]+){0,3}$/u;
    const komma = teile[0]?.t.match(/^([^,]{2,45}), ?([^,]{2,45})$/);
    // Mehr als Name, Vorname und Straße: Ein verrutschter Druck schiebt die Kasse mit hinein, dann wäre die oberste Zeile falsch.
    if (teile.length > 3) { /* bleibt leer */ }
    else if (komma && NAME.test(komma[1]) && NAME.test(komma[2])) { setze('last_name', komma[1], teile[0].s); setze('first_name', komma[2], teile[0].s); }
    else if (teile.length === 3) {
      const nach = teile[0].t.replace(/,$/, ''), vor = teile[1].t;
      if (NAME.test(nach) && NAME.test(vor)) { setze('last_name', nach, teile[0].s); setze('first_name', vor, teile[1].s); }
    }
  }
  return f;
}

/** Einzelne Lesungen von Name und Zahlen brauchen gute Schrift, wenn keine zweite Lesung sie bestätigt. */
const ALLEIN = 0.75;
/** Wer der Patient ist und wer verordnet hat: Ein Lesefehler fällt hier niemandem auf. Bei genug Lesungen müssen es zwei gleich sehen. */
const PERSON = ['last_name', 'first_name', 'geburtsdatum', 'versichertennummer', 'bsnr', 'lanr'];
/** @param {any} t */
const zeichen = (t) => (String(t).match(/[^\x00-\x7f]/g) || []).length;

/**
 * Mehrere Lesungen derselben Seite zusammenführen. Gleiche Werte stützen sich; widersprechen sich zwei gleich stark,
 * bleibt das Feld leer.
 * @param {Funde[]} lesungen @returns {Record<string, any>}
 */
export function vereinige(lesungen) {
  /** @type {Record<string, any>} */ const aus = {}, streng = lesungen.filter((l) => Object.keys(l).length > 3).length >= 4;
  for (const k of new Set(lesungen.flatMap((l) => Object.keys(l)))) {
    if (k[0] === '_') continue;   // Lagen, keine Angaben
    /** @type {Map<string, { wert: any, n: number, s: number, mal: number }>} */ const stimmen = new Map();
    for (const l of lesungen) {
      if (!l[k]) continue;
      // Schwach Gelesenes zählt halb: Zwei gleiche Lesefehler überstimmen so keine saubere Lesung.
      // Diagnosegruppen gibt es nur gut 40, da genügt weniger Schriftgüte.
      const key = glatt(String(l[k].wert)), alt = stimmen.get(key), n = l[k].sicher >= (k === 'diagnosegruppe' ? 0.5 : ALLEIN) ? 1 : 0.5;
      if (!alt) stimmen.set(key, { wert: l[k].wert, n, s: l[k].sicher, mal: 1 });
      else {
        alt.n += n; alt.mal++;
        // „Muller“ und „Müller“ sind dieselbe Lesung: Der Leser verliert Punkte und Striche, er erfindet sie nicht.
        const mehr = zeichen(l[k].wert) - zeichen(alt.wert);
        if (mehr > 0 || (mehr === 0 && l[k].sicher > alt.s)) alt.wert = l[k].wert;
        alt.s = Math.max(alt.s, l[k].sicher);
      }
    }
    const [a, b] = [...stimmen.values()].sort((p, q) => q.n - p.n || q.s - p.s);
    // „Zo“ und „Zoë“: Unbekannte Zeichen lässt der Leser am Ende weg, der längere Name ist der gelesene.
    if (b && /_name$/.test(k)) {
      const lang = [a, b].sort((p, q) => String(q.wert).length - String(p.wert).length), [mehr, weniger] = lang.map((x) => glatt(String(x.wert)));
      if (a.n === b.n && mehr.startsWith(weniger) && mehr.length - weniger.length === 1) { aus[k] = lang[/[a-z]$/i.test(String(lang[0].wert)) && lang[1].s >= 0.97 ? 1 : 0].wert; continue; }
    }
    if (b && a.n === b.n && a.s - b.s < 0.1) continue;
    if (a.n < 1 || (streng && a.mal < 2 && PERSON.includes(k))) continue;
    aus[k] = a.wert;
  }
  // Dieselben neun Ziffern wie Arzt- oder Betriebsstättennummer, auch nur in einer Lesung: Das war deren Zeile, nicht die Versichertennummer.
  const vn = aus.versichertennummer;
  if (vn && lesungen.some((l) => [l.lanr, l.bsnr].some((x) => x && String(x.wert) === vn.slice(1)))) delete aus.versichertennummer;
  return aus;
}
