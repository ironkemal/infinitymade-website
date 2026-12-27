/**
 * Korrekturrechnung nach Teilabsetzung (VKZ 04, SK1): Welche Positionen der Originaldatei gehen erneut hinaus?
 *
 * Die Anfrage nennt nur Zeilennummer und Menge. Positionen, Preise, Zuzahlung und Abrechnungscode stammen aus der
 * Originaldatei; ein höherer Preis (Umsetzungsempfehlungen Nr. 23) nur aus der berichtigten Verordnung.
 * Gefordert wird genau, was die Kasse abgesetzt hat (Anlage 1 TP5 V21 §7.4.3, plan-gkv302 18.6).
 */
import { calcSessionZuzahlung } from '../zuzahlung/calculator.js';
import { centAus } from './absetzung-sperre.js';

const euro = (c) => (c / 100).toFixed(2).replace('.', ',') + ' €';
/** @param {number} status @param {string} code @param {string} text @param {any} [mehr] */
const halt = (status, code, text, mehr = {}) => Object.assign(new Error(text), { status, code, ...mehr });
/** Was die Kasse für EINE Einheit zahlt, in Cent. */
const nettoCent = (p) => Math.round(p.einzelbetrag * 100) - Math.round(p.zuzahlung * 100);

/** Lässt sich der Betrag aus ganzen Einheiten bilden? @param {any[]} positionen @param {number} ziel Cent */
function ausGanzenPositionen(positionen, ziel) {
  let summen = new Set([0]);
  for (const p of positionen) {
    for (let k = 0; k < Math.ceil(p.anzahl); k++) {
      const neu = new Set(summen);
      for (const s of summen) if (s + nettoCent(p) <= ziel) neu.add(s + nettoCent(p));
      summen = neu;
    }
  }
  return summen.has(ziel);
}

/**
 * @param {any[]} positionen aus `leseUrsprungBeleg` @param {unknown} wahl `[{ i, anzahl }]` @param {string} name
 */
function gewaehlt(positionen, wahl, name) {
  if (!Array.isArray(wahl) || !wahl.length) {
    throw halt(422, 'AUSWAHL_FEHLT', `${name}: Die Kasse hat nur einen Teil abgesetzt. Bitte wählen Sie die gekürzten Termine.`);
  }
  const gesehen = new Set();
  return wahl.map((w) => {
    const p = positionen[w?.i];
    const anzahl = w?.anzahl ?? p?.anzahl;
    if (!p || gesehen.has(w.i) || !(anzahl === p.anzahl || (Number.isInteger(anzahl) && anzahl > 0 && anzahl < p.anzahl))) {
      throw halt(422, 'AUSWAHL_UNGUELTIG', `${name}: Die Auswahl passt nicht zur eingereichten Datei. Bitte neu laden.`);
    }
    gesehen.add(w.i);
    return { ...p, anzahl };
  }).sort((a, b) => a.i - b.i);
}

/**
 * Nr. 23: Die berichtigte Verordnung ergibt am selben Tag einen höheren Preis. Nur eindeutige Paare: dieselbe Position
 * teurer, oder genau eine neue Position für genau eine gewählte.
 */
function mitHoeheremPreis(auswahl, alle, live) {
  return auswahl.map((p) => {
    const amTag = live.filter(s => String(s.datumLeistung).slice(0, 10) === p.datum);
    const bisher = new Set(alle.filter(a => a.datum === p.datum).map(a => a.positionsnummer));
    const gleich = amTag.filter(s => s.positionsnummer === p.positionsnummer);
    const neue = amTag.filter(s => !bisher.has(s.positionsnummer));
    const nur = gleich.length ? gleich[0]
      : neue.length === 1 && auswahl.filter(a => a.datum === p.datum).length === 1 ? neue[0] : null;
    if (!nur || !(Number(nur.einzelbetrag) > p.einzelbetrag)) return p;
    const zuzahlung = p.zuzahlung > 0 ? calcSessionZuzahlung({
      preis_eur: Number(nur.einzelbetrag), zuzahlung_eur_position: nur.zuzahlungProPos, position_frei: nur.position_frei === true,
    }) : 0;
    return { ...p, positionsnummer: nur.positionsnummer, einzelbetrag: Number(nur.einzelbetrag), zuzahlung,
      ...(nur.positionsnummer === p.positionsnummer ? {} : { statt: p.positionsnummer }) };
  });
}

/**
 * Setzt die DTA-Form `p` (aus der lebenden Verordnung) auf die erneut geforderten Positionen der Originaldatei.
 * Kopfangaben (Diagnose, Verordnung, Person) bleiben die berichtigten.
 *
 * @param {any} p DTA-Form, wird verändert
 * @param {{ zeile: any, ursprung: any, wahl: unknown, teil: boolean, hoehererPreis: boolean, restBestaetigt: boolean }} o
 */
export function setzeUrsprungsPositionen(p, { zeile, ursprung, wahl, teil, hoehererPreis, restBestaetigt }) {
  const name = `Beleg ${zeile.belegnummer}`;
  if (ursprung.mitSteuer) throw halt(422, 'URSPRUNG_NICHT_LESBAR', `${name}: Positionen mit Mehrwertsteuer kann Praxura nicht erneut einreichen.`);
  let auswahl = teil ? gewaehlt(ursprung.positionen, wahl, name) : ursprung.positionen;
  if (centAus(ursprung.brutto) !== centAus(zeile.brutto_eur) || centAus(ursprung.zuzahlung) !== centAus(zeile.zuzahlung_eur)) {
    throw halt(422, 'URSPRUNG_ABWEICHUNG', `${name}: Originaldatei und gespeicherter Beleg nennen verschiedene Beträge. Es wurde nichts eingereicht.`);
  }

  if (teil) {
    // Die Summenregeln gelten immer für die ursprünglich berechneten Preise: Gewählt wird genau das Gekürzte. Ein höherer
    // Preis (Nr. 23) ändert erst danach den Betrag, sonst ließe sich mit ihm Bezahltes mitfordern.
    const abgesetzt = centAus(zeile.absetzung_eur);
    const summe = auswahl.reduce((a, s) => a + Math.round(nettoCent(s) * s.anzahl), 0);
    if (!ausGanzenPositionen(ursprung.positionen, abgesetzt)) {
      throw halt(422, 'TEILPREIS_GEKUERZT', `${name}: Der abgesetzte Betrag (${euro(abgesetzt)}) passt zu keiner Auswahl ganzer Positionen. `
        + 'Offenbar wurde nur ein Teil eines Preises gekürzt. Bitte bei der Kasse nachfragen. '
        + 'Eine Nachforderung des Unterschieds erstellt Praxura noch nicht.');
    }
    if (summe > abgesetzt) {
      throw halt(422, 'AUSWAHL_UEBER_ABSETZUNG', `${name}: Die Auswahl ergibt ${euro(summe)}, abgesetzt wurden ${euro(abgesetzt)}. `
        + 'So würde schon Bezahltes erneut gefordert.');
    }
    if (summe < abgesetzt && restBestaetigt !== true) {
      throw halt(428, 'AUSWAHL_UNTER_ABSETZUNG', `${name}: Die Auswahl ergibt ${euro(summe)}, abgesetzt wurden ${euro(abgesetzt)}. `
        + 'Die Korrektur geht nur einmal: Den Rest können Sie danach nicht mehr fordern. Trotzdem erstellen?', { bestaetigungErforderlich: true });
    }
    if (hoehererPreis) {
      const hoeher = mitHoeheremPreis(auswahl, ursprung.positionen, p.sessions);
      if (hoeher.every((s, k) => s.einzelbetrag === auswahl[k].einzelbetrag)) {
        throw halt(422, 'KEIN_HOEHERER_PREIS', `${name}: Die Verordnung ergibt an den gewählten Tagen keinen höheren Preis. `
          + 'Berichtigen Sie zuerst die Verordnung oder entfernen Sie den Haken beim höheren Preis.');
      }
      auswahl = hoeher;
    }
  }

  const [erste] = auswahl;
  if (auswahl.some(s => s.abrechnungscode !== erste.abrechnungscode || s.tarifkennzeichen !== erste.tarifkennzeichen)) {
    throw halt(422, 'URSPRUNG_NICHT_LESBAR', `${name}: Die gewählten Positionen haben verschiedene Tarife. Es wurde nichts eingereicht.`);
  }
  p.tarif = { ...p.tarif, abrechnungscode: erste.abrechnungscode, tarifkennzeichen: erste.tarifkennzeichen };
  p.sessions = auswahl.map(s => ({
    positionsnummer: s.positionsnummer, anzahl: s.anzahl, einzelbetrag: s.einzelbetrag, datumLeistung: s.datum,
    zuzahlungProPos: s.zuzahlung, ...(s.kilometer ? { kilometer: s.kilometer } : {}), ...(s.text ? { text: s.text } : {}),
    ...(s.statt ? { statt: s.statt } : {}),
  }));
  // Die Verordnungsgebühr ist bei einer Teilabsetzung schon abgezogen; bei voller Absetzung zählt die ursprüngliche.
  p.verordnung = { ...p.verordnung, zuzahlungskennzeichen: ursprung.kennzeichen,
    pauschaleFrei: teil || !(ursprung.pauschale > 0), pauschZuzahlung: teil ? 0 : ursprung.pauschale };
}
