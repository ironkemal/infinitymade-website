/**
 * Nachforderung (VKZ 02): Was ist erbracht, aber noch nicht gefordert? Reine Rechnung, Beträge in Cent.
 *
 * Gefordert ist: die Originaldatei (01), ergänzt um frühere Korrekturen (04) und Nachforderungen (02). Nur die Differenz zur
 * heutigen Verordnung geht hinaus. Im Zweifel wird ein Posten gesperrt: Eine doppelte Forderung wiegt schwerer als eine fehlende.
 */
import { calcSessionZuzahlung } from '../zuzahlung/calculator.js';
import { centAus } from './absetzung-sperre.js';

const c = (/** @type {any} */ eur) => Math.round(Number(eur) * 100);
/** Hausbesuch, Wegegeld und Pauschalen (X99…, X97…, X19…) werden nie gegen eine Behandlung aufgerechnet. */
const zusatz = (/** @type {string} */ pos) => /^.(99|97|19)/.test(String(pos));

export const SPERRTEXTE = Object.freeze({
  NACH_RECHNUNG: 'Nach dem Rechnungsdatum behandelt. Das ist keine Nachforderung.',
  GEKUERZT: 'Die Kasse hat diesen Termin gekürzt. Das geht nur als Korrekturrechnung (VKZ 04).',
  ERST_KORREKTUR: 'Der Beleg ist ganz abgesetzt. Bitte zuerst die Korrekturrechnung (VKZ 04) erstellen. '
    + 'Fehlten der Kasse nur Verordnung oder Datensatz, gilt eine neue Erstrechnung (VKZ 01).',
  KUERZUNG_UNBEKANNT: 'Der Beleg ist gekürzt und es ist nicht sicher, welche Termine betroffen sind. Bitte bei der Kasse erfragen; gekürzte Termine gehen als Korrekturrechnung (VKZ 04).',
  UNKLAR: 'Berechnete und heutige Leistungen passen nicht eindeutig zusammen (zum Beispiel verschobener Termin oder mehrere Wechsel). Praxura fordert das nicht nach.',
  ZUZAHLUNG_UNKLAR: 'Die Zuzahlungspflicht an diesem Tag hat sich seit der Rechnung geändert. Praxura fordert das nicht nach.',
});

/** @param {Array<any>} liste @param {(u: any) => boolean} passt @param {number} anzahl */
function nimm(liste, passt, anzahl) {
  const raus = [];
  for (let i = 0; i < liste.length && raus.length < anzahl; i++) if (passt(liste[i])) { raus.push(liste.splice(i, 1)[0]); i--; }
  return raus;
}

/**
 * Was schon gefordert ist, eine Einheit je Eintrag, dazu die per 04 erneut geforderten (= gekürzten) Positionen.
 * @param {any[]} original `positionen` aus der Originaldatei @param {any[][]} korrekturen `leistungen` je 04 @param {any[][]} nachforderungen je 02
 */
export function gefordert(original, korrekturen, nachforderungen) {
  /** @type {Array<{ datum: string, pos: string, preis: number }>} */ const einheiten = [];
  const lege = (/** @type {string} */ datum, /** @type {string} */ pos, /** @type {number} */ preis, /** @type {number} */ n) => {
    for (let k = 0; k < n; k++) einheiten.push({ datum, pos, preis });
  };
  for (const p of original) lege(p.datum, p.positionsnummer, c(p.einzelbetrag), p.anzahl);
  const gekuerzt = new Set();
  for (const leistungen of korrekturen) {
    const je = new Map();
    for (const l of leistungen) {
      const datum = String(l.datum).slice(0, 10), von = l.statt || l.positionsnummer;
      gekuerzt.add(`${datum}|${von}`);
      const k = `${datum}|${l.positionsnummer}|${l.statt || ''}|${c(l.einzelbetrag)}`;
      je.set(k, { datum, pos: l.positionsnummer, statt: l.statt, preis: c(l.einzelbetrag), n: (je.get(k)?.n || 0) + Number(l.anzahl || 1) });
    }
    for (const l of je.values()) {
      if (l.statt) nimm(einheiten, u => u.datum === l.datum && u.pos === l.statt, l.n);
      const da = einheiten.filter(u => u.datum === l.datum && u.pos === l.pos);
      for (const u of da.slice(0, l.n)) u.preis = Math.max(u.preis, l.preis);
      lege(l.datum, l.pos, l.preis, l.n - Math.min(l.n, da.length));
    }
  }
  for (const leistungen of nachforderungen) {
    for (const l of leistungen) {
      const datum = String(l.datum).slice(0, 10), n = Number(l.anzahl || 1);
      if (!l.statt) { lege(datum, l.positionsnummer, c(l.einzelbetrag), n); continue; }
      for (const u of nimm(einheiten, x => x.datum === datum && x.pos === l.statt, n)) {
        einheiten.push({ datum, pos: l.positionsnummer, preis: u.preis + c(l.einzelbetrag) });
      }
    }
  }
  return { einheiten, gekuerzt };
}

/**
 * Wie steht die Kasse zu den schon eingereichten Belegen dieser Verordnung?
 * @param {Array<{ status: string, netto_eur: unknown, absetzung_eur: unknown, vkz: string }>} kette 01 und 04, ohne Testdateien
 * @returns {'frei' | 'ganz_offen' | 'unbekannt'}
 */
export function absetzungsStand(kette) {
  const offen = kette.filter(z => z.status === 'abgesetzt' || z.status === 'teilabgesetzt');
  if (offen.some(z => (centAus(z.absetzung_eur) || 0) >= (centAus(z.netto_eur) || 0) && (centAus(z.netto_eur) || 0) > 0)) return 'ganz_offen';
  if (offen.length) return 'unbekannt';
  // Ablesbar ist die Kürzung nur, wenn die Korrektur genau den abgesetzten Betrag erneut gefordert hat.
  const abgesetzt = kette.filter(z => z.status === 'nachgereicht').reduce((a, z) => a + (centAus(z.absetzung_eur) || 0), 0);
  const korrigiert = kette.filter(z => z.vkz === '04').reduce((a, z) => a + (centAus(z.netto_eur) || 0), 0);
  return !abgesetzt || abgesetzt === korrigiert ? 'frei' : 'unbekannt';
}

/**
 * @param {{ original: any[], korrekturen: any[][], nachforderungen: any[][], kette: any[], live: any[], rechnungsdatum: string }} p
 * @returns {{ posten: any[], zuViel: any[] }}
 */
export function differenz({ original, korrekturen, nachforderungen, kette, live, rechnungsdatum }) {
  const { einheiten, gekuerzt } = gefordert(original, korrekturen, nachforderungen);
  const berechnet = new Set([...einheiten.map(u => `${u.datum}|${u.pos}`), ...original.map(p => `${p.datum}|${p.positionsnummer}`)]);
  const heute = live.flatMap(s => Array.from({ length: Number(s.anzahl || 1) }, () => ({
    datum: String(s.datumLeistung || '').slice(0, 10), pos: String(s.positionsnummer), preis: c(s.einzelbetrag), zz: c(s.zuzahlungProPos || 0),
  })));
  /** @type {any[]} */ const roh = [];
  /** @type {any[]} */ const zuViel = [];
  const offenerRest = new Set();
  for (const datum of new Set([...heute, ...einheiten].map(u => u.datum))) {
    const neu = heute.filter(u => u.datum === datum).sort((a, b) => a.preis - b.preis);
    const alt = einheiten.filter(u => u.datum === datum).sort((a, b) => a.preis - b.preis);
    const paare = [];
    for (let i = 0; i < neu.length; i++) {
      const [gleich] = nimm(alt, u => u.pos === neu[i].pos, 1);
      if (gleich) { paare.push([neu[i], gleich]); neu.splice(i--, 1); }
    }
    // Andere Position am selben Tag (30 statt 45 Minuten): nur paaren, wenn genau eine entfällt und eine dazukommt.
    const a = alt.filter(u => !zusatz(u.pos)), n = neu.filter(u => !zusatz(u.pos));
    if (a.length && a.length === n.length && new Set(a.map(u => u.pos)).size === 1 && new Set(n.map(u => u.pos)).size === 1) {
      n.forEach((u, i) => { paare.push([u, a[i]]); neu.splice(neu.indexOf(u), 1); alt.splice(alt.indexOf(a[i]), 1); });
    }
    for (const [u, vorher] of paare) {
      if (u.preis > vorher.preis) roh.push({ ...u, preis: u.preis - vorher.preis, statt: vorher.pos, live: u });
      else if (u.preis < vorher.preis) zuViel.push({ datum, positionsnummer: vorher.pos });
    }
    for (const u of alt) { zuViel.push({ datum, positionsnummer: u.pos }); offenerRest.add(zusatz(u.pos)); }
    for (const u of neu) roh.push({ ...u, statt: null, live: u });
  }

  const stand = absetzungsStand(kette);
  const origTag = (/** @type {string} */ datum) => original.filter(p => p.datum === datum);
  const posten = new Map();
  for (const u of roh) {
    const von = u.statt || u.pos;
    const schonBerechnet = berechnet.has(`${u.datum}|${von}`);
    const amTag = origTag(u.datum);
    // Zuzahlungspflichtig ist, wer es am Leistungstag war: für berechnete Tage sagt das die Originaldatei.
    // Ist die Position heute frei (z. B. Podologie 78220), zahlt niemand, wenn am Tag sonst Pflichtiges steht; sonst unklar.
    let zz = 0, gesperrt = null;
    const pflichtig = amTag.length ? amTag.some(p => p.zuzahlung > 0) : u.live.zz > 0;
    if (!pflichtig) {
      // Am Tag war alles frei, heute ist es das nicht: nie still ohne Zuzahlung fordern.
      if (u.live.zz > 0) gesperrt = 'ZUZAHLUNG_UNKLAR';
    } else if (u.live.zz > 0) zz = u.statt ? c(calcSessionZuzahlung({ preis_eur: u.preis / 100 })) : u.live.zz;
    else if (!heute.some(x => x.datum === u.datum && x.zz > 0)) gesperrt = 'ZUZAHLUNG_UNKLAR';
    gesperrt = u.datum > rechnungsdatum ? 'NACH_RECHNUNG'
      : gekuerzt.has(`${u.datum}|${von}`) ? 'GEKUERZT'
        : stand === 'ganz_offen' ? 'ERST_KORREKTUR'
          : stand === 'unbekannt' && schonBerechnet ? 'KUERZUNG_UNBEKANNT'
            : !u.statt && offenerRest.has(zusatz(u.pos)) ? 'UNKLAR' : gesperrt;
    const key = [u.datum, u.pos, u.statt || '', u.preis, zz].join('|');
    const p = posten.get(key) || { key, datum: u.datum, positionsnummer: u.pos, statt: u.statt, anzahl: 0, einzelbetrag: u.preis / 100, zuzahlung: zz / 100, gesperrt };
    p.anzahl++;
    posten.set(key, p);
  }
  return { posten: [...posten.values()].sort((a, b) => a.key.localeCompare(b.key)), zuViel };
}
