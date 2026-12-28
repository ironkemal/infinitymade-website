/**
 * Liest EINEN Beleg aus der gespeicherten, hashgeprüften Originaldatei (Korrekturrechnung VKZ 04, SK1).
 *
 * Die Korrektur nimmt Ursprungsangaben (URI), Positionen, Preise, Zuzahlung und Abrechnungscode von hier, nie aus
 * der lebenden Verordnung, dem Abrechnungskopf oder der Anfrage. Bei einer 04-Datei kommt die URI aus deren URI-Segment. Ein leeres Zuzahlungsfeld im EHE-Segment ist 0
 * (Kannfeld, E55.5). Der strengere Leser der Zuzahlungsforderung (VKZ 03) bleibt unverändert.
 */
import { segmenteTrennen, felderTrennen } from './preflight.js';
import { jeVerordnung, komponentenTrennen, unescapeEdifact, parseGermanAmount, toIsoDate } from './zuzahlungsforderung-ursprung.js';

const feld = (seg, i) => unescapeEdifact(seg?.fields[i] || '').trim();
const cent = (n) => Math.round(Number(n) * 100);
/** @param {string} text @param {string} [code] */
const halt = (text, code = 'URSPRUNG_NICHT_LESBAR') => Object.assign(new Error(text), { status: 422, code });
/** @param {string} roh */
const betrag = (roh) => (roh === '' ? 0 : parseGermanAmount(roh));

/**
 * @param {{ dtaText: string, sammel: string, einzel: string, belegnummer: string }} p
 */
export function leseUrsprungBeleg({ dtaText, sammel, einzel, belegnummer }) {
  /** @type {any[]} */ const nachrichten = [];
  /** @type {any} */ let offen = null;
  for (const raw of segmenteTrennen(dtaText)) {
    const fields = felderTrennen(raw);
    if (fields[0] === 'UNH') offen = { type: komponentenTrennen(fields[2] || '')[0], segments: [] };
    else if (fields[0] === 'UNT') { if (offen) nachrichten.push(offen); offen = null; }
    else if (offen) offen.segments.push({ raw, tag: fields[0], fields });
  }

  const treffer = nachrichten.filter(m => m.type === 'SLLA').flatMap(jeVerordnung).filter((m) => {
    const rec = komponentenTrennen(m.segments.find(s => s.tag === 'REC')?.fields[1] || '').map(unescapeEdifact);
    return rec[0]?.trim() === String(sammel) && (rec[1] ?? '0').trim() === String(einzel)
      && feld(m.segments.find(s => s.tag === 'INV'), 4) === String(belegnummer);
  });
  if (treffer.length !== 1) {
    throw halt(`Beleg ${belegnummer}: In der gespeicherten Originaldatei ${treffer.length ? 'mehrfach' : 'nicht'} gefunden. Es wurde nichts eingereicht.`);
  }

  const segs = treffer[0].segments;
  const eins = (tag) => segs.find(s => s.tag === tag);
  const fkt = eins('FKT'), rec = eins('REC'), zhe = eins('ZHE'), bes = eins('BES');
  const vkz = feld(fkt, 1), ik = feld(fkt, 3);
  const datum = toIsoDate(feld(rec, 2));
  // Eine 04 verweist schon auf die Rechnung, in der die Position zuerst stand: Diese Angaben gehen unverändert weiter.
  let uri = null;
  if (vkz === '04') {
    const seg = eins('URI');
    const [s, e] = komponentenTrennen(seg?.fields[2] || '').map(x => unescapeEdifact(x).trim());
    uri = { ikLeistungserbringer: feld(seg, 1), sammelRechnungsnummer: s, einzelRechnungsnummer: e, rechnungsdatum: toIsoDate(feld(seg, 3)), belegnummer: feld(seg, 4) };
    if (!/^\d{9}$/.test(uri.ikLeistungserbringer) || !s || !e || !uri.rechnungsdatum || !uri.belegnummer) {
      throw halt(`Beleg ${belegnummer}: In der gespeicherten Korrekturdatei fehlen die Angaben zur ersten Rechnung. Es wurde nichts eingereicht.`);
    }
  }

  /** @type {any[]} */ const positionen = [];
  let mitSteuer = false;
  for (const s of segs) {
    if (s.tag === 'TXT' && positionen.length) positionen.at(-1).text = feld(s, 1);
    if (s.tag === 'MWS') mitSteuer = true;
    if (s.tag !== 'EHE') continue;
    const [abrechnungscode, tarifkennzeichen] = komponentenTrennen(s.fields[1] || '').map(unescapeEdifact);
    positionen.push({
      i: positionen.length, abrechnungscode, tarifkennzeichen, positionsnummer: feld(s, 2),
      anzahl: betrag(feld(s, 3)), einzelbetrag: betrag(feld(s, 4)), datum: toIsoDate(feld(s, 5)),
      zuzahlung: betrag(feld(s, 6)), kilometer: feld(s, 7), text: '',
    });
  }

  // Ganz wie teilweise: Kilometer gingen sonst bei der ganzen Korrektur still verloren oder bei der Auswahl falsch hinaus.
  if (positionen.some(p => p.kilometer || !Number.isInteger(p.anzahl))) {
    throw halt(`Beleg ${belegnummer}: Die eingereichte Datei enthält Kilometer oder gebrochene Mengen. Kilometer kann Praxura noch nicht erneut einreichen. Es wurde nichts eingereicht.`, 'URSPRUNG_KILOMETER');
  }

  const brutto = betrag(feld(bes, 1)), zuzahlung = betrag(feld(bes, 2)), pauschale = betrag(feld(bes, 4));
  const vollstaendig = /^\d{9}$/.test(ik) && datum && zhe && bes && vkz !== '03' && positionen.length
    && positionen.every(p => p.abrechnungscode && p.tarifkennzeichen && p.positionsnummer && p.datum
      && p.anzahl > 0 && p.einzelbetrag >= 0 && p.zuzahlung >= 0);
  const stimmig = vollstaendig
    // Erst summieren, dann runden: so rechnet auch die Datei.
    && cent(positionen.reduce((a, p) => a + p.einzelbetrag * p.anzahl, 0)) === cent(brutto)
    && cent(positionen.reduce((a, p) => a + p.zuzahlung * p.anzahl, 0)) + cent(pauschale) === cent(zuzahlung);
  if (!stimmig) throw halt(`Beleg ${belegnummer}: Die Angaben in der gespeicherten Originaldatei sind unvollständig oder nicht stimmig. Es wurde nichts eingereicht.`);

  return { ik, datum, uri, vkz, kennzeichen: feld(zhe, 4), pauschale, brutto, zuzahlung, positionen, mitSteuer };
}
