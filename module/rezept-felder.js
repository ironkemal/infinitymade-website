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
import { pruefeKvnr } from './kvnr.js?v=20260814';
// @ts-ignore TS2307
import { kurzesDatum } from './rezept-personalienfeld.js?v=20261230of2';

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
    const zone = w.filter((x) => x.y > yHm + 0.006 && x.y < yUnten && !['heilmittel', 'behandlungseinheiten'].some((n) => abstand(x.g, n) <= n.length * 0.2));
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
    const m = z.map((x) => x.t).join(' ').match(/(?:^|\s)([1-7])\s?(?:([-–])\s?([1-7]))?\s?(?:x|×|mal)?(?=\s|$|w|p)\s*(?:(?:x|×|mal)\s*)?(w[öo]chentlich|pro Woche|(?:je|\/) ?Woche)?/i);
    // Eine einzelne Ziffer ohne Einheit kann auch ein halbes Kästchen sein.
    if (m && (m[3] || m[4])) setze('frequenz', `${m[1]}${m[3] ? `-${m[3]}` : ''}${m[4] ? 'x wöchentlich' : ''}`, 0.8);
  }

  // ── Personalienfeld oben links: Nummern und Daten ──
  const oben = w.filter((x) => x.y < (diagnosen?.y ?? 0.36) && x.l < 0.62);
  const nummern = oben.map((x) => ({ x, t: x.t.replace(/[^\p{L}\d]/gu, '') }));
  for (const { x, t } of nummern) {
    const vn = t.toUpperCase();
    if (/^[A-Z].{9}$/.test(vn)) { const k = vn[0] + alsZiffern(vn.slice(1)); if (pruefeKvnr(k).ok) setze('versichertennummer', k, 1); }
    const z = alsZiffern(t);
    if (/^10\d{7}$/.test(z) && ikStimmt(z) && x.l < rand + 0.12) setze('krankenkasse_ik', z, 1);
  }
  const lanrSchild = schild(['arztnr'], (x) => x.y < (diagnosen?.y ?? 0.36)), bsnrSchild = schild(['betriebsstattennr', 'betriebsstatten'], (x) => x.y < (diagnosen?.y ?? 0.36));
  const untereZeile = (lanrSchild ?? bsnrSchild)?.y;
  if (untereZeile != null) {
    const neun = nummern.filter(({ x, t }) => /^\d{9}$/.test(t) && x.y > untereZeile - 0.004 && x.y < untereZeile + 0.035);
    const b = neun.filter(({ x }) => x.l < rand + 0.09), l = neun.filter(({ x }) => x.l >= rand + 0.09 && x.l < rand + 0.3);
    if (b.length === 1) setze('bsnr', b[0].t, b[0].x.s);
    if (l.length === 1) setze('lanr', l[0].t, l[0].x.s);
  }
  const kasse = schild(['kostentragerkennung', 'versichertennr'], (x) => x.y < (diagnosen?.y ?? 0.36)), status = nummern.filter(({ x, t }) => /^[135]\d{6}$/.test(t) && x.l > rand + 0.28 && (!kasse || Math.abs(x.y - kasse.y) < 0.035));
  if (status.length === 1) setze('versichertenstatus', status[0].t[0], status[0].x.s);

  const daten = oben.map((x) => ({ x, iso: kurzesDatum(x.t.replace(/[^\d.,]/g, '').replace(/,/g, '.').replace(/^\.+|\.+$/g, ''), heute) })).filter((d) => d.iso && d.x.l > rand + 0.25);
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
    }).filter((x) => x.t);
    const NAME = /^\p{Lu}[\p{L}'.-]*(?: [\p{L}'.-]+){0,3}$/u;
    const komma = teile[0]?.t.match(/^([^,]{2,45}), ?([^,]{2,45})$/);
    if (komma && NAME.test(komma[1]) && NAME.test(komma[2])) { setze('last_name', komma[1], teile[0].s); setze('first_name', komma[2], teile[0].s); }
    else if (teile.length >= 3) {
      const nach = teile[0].t.replace(/,$/, ''), vor = teile[1].t;
      if (NAME.test(nach) && NAME.test(vor)) { setze('last_name', nach, teile[0].s); setze('first_name', vor, teile[1].s); }
    }
  }
  return f;
}

/** Einzelne Lesungen von Name und Zahlen brauchen gute Schrift, wenn keine zweite Lesung sie bestätigt. */
const ALLEIN = 0.75;
/** @param {any} t */
const zeichen = (t) => (String(t).match(/[^\x00-\x7f]/g) || []).length;

/**
 * Mehrere Lesungen derselben Seite zusammenführen. Gleiche Werte stützen sich; widersprechen sich zwei gleich stark,
 * bleibt das Feld leer.
 * @param {Funde[]} lesungen @returns {Record<string, any>}
 */
export function vereinige(lesungen) {
  /** @type {Record<string, any>} */ const aus = {};
  for (const k of new Set(lesungen.flatMap((l) => Object.keys(l)))) {
    if (k[0] === '_') continue;   // Lagen, keine Angaben
    /** @type {Map<string, { wert: any, n: number, s: number }>} */ const stimmen = new Map();
    for (const l of lesungen) {
      if (!l[k]) continue;
      const key = glatt(String(l[k].wert)), alt = stimmen.get(key);
      if (!alt) stimmen.set(key, { wert: l[k].wert, n: 1, s: l[k].sicher });
      else {
        alt.n++;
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
      if (mehr.startsWith(weniger) && mehr.length - weniger.length === 1) { aus[k] = lang[0].wert; continue; }
    }
    if (b && a.n === b.n && a.s - b.s < 0.1) continue;
    if (a.n === 1 && a.s < ALLEIN) continue;
    aus[k] = a.wert;
  }
  return aus;
}
