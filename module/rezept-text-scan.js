import { alsIsoDatum } from './verordnung-aus-ocr.js?v=20261228m3';
import { podologiePositionFuerText } from './podologie-heilmittel-position.js';
import { BLANKO_TEXT, ergoHeilmittelFinden } from './ergo-heilmittel-finden.js?v=20261231f';
import { ERGO_KATALOG } from './verordnung-regeln-ergo.js?v=20261228m3';
import { ikAufPapier, kurzesDatum, liesPersonalienfeld, passenderOrt } from './rezept-personalienfeld.js?v=20261231f';
import { ikStimmt, abstand, DG, felderAus, vereinige } from './rezept-felder.js?v=20261231f';
import { alsSeite, aufVorlage, baueBogen, FELDER, flecken, legeVorlage } from './rezept-vordruck.js?v=20261231f';
import { kreuzeAuswerten, liesKreuze } from './rezept-kreuze.js?v=20261231f';
import { legeAnLinien } from './rezept-linien.js?v=20261231f';
import { arztAus, fundeAus, liesFeldweise, stempelVon } from './rezept-feldweise.js?v=20261231f';
import { liesBild, liesZeilen } from './rezept-leser.js?v=20261231f';
import { stempelAus } from './arztstempel.js?v=20261231f';
import { orteZu } from './plz.js?v=20260814';

const MAX_OCR_PIXELS = 3_200_000;
const OCR_NICHT_VERFUEGBAR = 'Lokale Texterkennung nicht verfügbar. Bitte ein PDF mit Textschicht wählen oder von Hand erfassen.';
export const RUECKSEITE = 'Das ist die Rückseite der Verordnung. Bitte die Vorderseite mit Diagnose und Heilmittel fotografieren.';
export const KEIN_REZEPTTEXT = 'Die Verordnung war nicht lesbar. Bitte das Papier flach hinlegen, bei gutem Licht das ganze Blatt bildfüllend und ohne Schatten aufnehmen. Fotos vom Bildschirm und Ausdrucke von Fotos sind oft zu unscharf: Haben Sie die Datei, wählen Sie bitte „Datei“.';

// Auf Muster 13 druckt das Arztprogramm TT.MM.JJ. Ohne das zweistellige Jahr blieb jede echte Verordnung ohne Datum.
const DATUM = String.raw`(\d{1,2}\.\s*\d{1,2}\.\s*(?:\d{4}|\d{2})|\d{4}-\d{2}-\d{2})(?![\d.])`;
const ICD = /^[A-Z]\d{2}(?:\.\d{1,2})?$/;
const BEREICHE = [
  ['physio', /\bPhysiotherapie\b/i],
  ['podo', /\bPodologische Therapie\b/i],
  ['stimme', /\bStimm-,?\s*Sprech-,?\s*Sprach-\s+und\s+Schlucktherapie\b/i],
  ['ergo', /\bErgotherapie\b/i],
  ['ernaehrung', /\bErnährungstherapie\b/i],
];

/** Diagnosegruppen gibt es nur in je einem Fachbereich; das Kästchen dafür liest niemand sicher. */
const BEREICH_JE_DG = [['podo', /^(?:DF|NF|QF|UI\d)$/], ['ergo', /^(?:SB|EN|PS)\d$/], ['stimme', /^(?:ST\d|SP\d|RE\d|SC|SF)$/],
  ['ernaehrung', /^(?:SAS|CF)$/], ['physio', /^(?:WS|EX|CS|ZN|PN|AT|GE|LY|SO\d)$/]];
/** Übliche Namen: Ein, zwei falsch gelesene Buchstaben sollen kein neues Heilmittel ergeben. */
const HEILMITTEL = ['Hornhautabtragung', 'Nagelbearbeitung', 'Podologische Komplexbehandlung', 'Nagelspangenbehandlung', 'Krankengymnastik',
  'Krankengymnastik am Gerät', 'Manuelle Therapie', 'Manuelle Lymphdrainage', 'Klassische Massagetherapie', 'Blankoverordnung',
  'Motorisch-funktionelle Behandlung', 'Sensomotorisch-perzeptive Behandlung', 'Psychisch-funktionelle Behandlung', 'Hirnleistungstraining',
  'Stimmtherapie', 'Sprechtherapie', 'Sprachtherapie', 'Schlucktherapie', 'Ernährungstherapie'];
function heilmittelName(roh) {
  const t = roh.toLowerCase();
  const treffer = HEILMITTEL.map(name => ({ name, d: abstand(t, name.toLowerCase()) / name.length })).sort((a, b) => a.d - b.d)[0];
  return treffer.d <= 0.15 ? treffer.name : roh;
}

function eindeutigerWert(text, muster, formatiere = wert => wert) {
  const treffer = new Set(Array.from(text.matchAll(muster), m => formatiere(m[1])).filter(Boolean));
  return treffer.size === 1 ? treffer.values().next().value : undefined;
}

/**
 * Ergotherapie: Position und Schreibweise wie bei der Eingabe von Hand. Der Vordruck nennt den Fachbereich nur als
 * Kästchen, das hier niemand liest; dann verrät ihn die Diagnosegruppe (SB, EN und PS gibt es nur in der Ergotherapie).
 */
function ergoErgaenzt(rezept, blankoZeile) {
  const ergo = rezept.therapiebereich === 'ergo'
    || (!rezept.therapiebereich && Object.hasOwn(ERGO_KATALOG, rezept.diagnosegruppe || ''));
  if (!ergo) return rezept;
  if (blankoZeile && !rezept.heilmittel) return { ...rezept, therapiebereich: 'ergo', heilmittel: BLANKO_TEXT, is_blanko: true };
  const hm = ergoHeilmittelFinden(rezept.heilmittel);
  // null: Ob es eine Blankoverordnung ist, steht nicht im gelesenen Text. Das entscheidet der Mensch.
  return { ...rezept, therapiebereich: 'ergo', heilmittel: hm?.bezeichnung ?? rezept.heilmittel, heilmittel_position: hm?.code, is_blanko: null };
}

function leseDatum(wert) {
  const iso = kurzesDatum(wert) ?? alsIsoDatum(wert.replace(/\s/g, ''));
  const datum = new Date(iso);
  return Number.isFinite(datum.getTime()) && datum.toISOString().slice(0, 10) === iso ? iso : undefined;
}

/** @param {string} text */
const leseFrequenz = text => eindeutigerWert(text, /\b(?:Therapie)?frequenz[: ]+(\d{1,2}(?: *[-–] *\d{1,2})?(?: *(?:x|×|mal)(?![a-wyz])[^\n|;]{0,40})?)(?= *(?:\n|$|\||;))/gi,
    // Mit Einheit bleibt der Wortlaut; die nackte Zahl sagt nicht, ob je Woche.
    wert => /[x×]|mal/i.test(wert) ? wert.trim() : wert.replace(/\s/g, '').replace('–', '-'));

/** Read only values with recognizable labels on a single Muster-13 front page. */
export function parseMuster13Text(rohtext) {
  const text = rohtext.slice(0, 20_000).normalize('NFKC').replace(/[^\S\n]+/g, ' ');
  const kopf = text.slice(0, 1600);
  if ((text.match(/\bHeilmittelverordnung\b/gi) || []).length !== 1
      || !/\bHeilmittelverordnung\b/i.test(kopf)
      || !/\b(?:Muster|Heilmittelverordnung)\W{0,16}13\b/i.test(kopf)
      || !/\bDiagnosegruppe\b/i.test(text) || !/\bHeilmittel\b/i.test(text)) return null;

  const diagnosegruppe = eindeutigerWert(text,
    /\b[Dd]iagnosegruppe[ :]+([A-Z]{1,3}\d{0,2})(?=\s|$|[;|])/g,
    wert => wert === 'ICD' ? undefined : wert);
  const icd10 = eindeutigerWert(text,
    /\bICD[ -]?10(?:[ -]?Code)?\b[: ]*(?:\n *)?([A-Z]\d{2}(?:\.\d{1,2})?)(?![\w.])/gi,
    wert => wert.toUpperCase());
  const ausstellungsdatum = eindeutigerWert(text,
    new RegExp(`\\b(?:Ausstellungsdatum|Ausgestellt am)[ :]*(?:\\n *)?${DATUM}`, 'gi'), leseDatum);

  // Only a named item with its own unit count is transferred. Printed column
  // headings, multiple items and bare numbers are insufficient.
  const positionen = Array.from(text.matchAll(
    /\b(?:verordnetes Heilmittel|Heilmittel nach Maßgabe des Kataloges)[ :]*\n+([^\n]{2,100}?) +(\d{1,2}) +Behandlungseinheiten\b/gi,
  ));
  const position = positionen.length === 1 ? positionen[0] : undefined;
  const heilmittel = position?.[1].replace(/\s*[-·–:;]\s*\d{5}$/, '').trim();
  const anzahl_einheiten = position && Number(position[2]) > 0 ? Number(position[2]) : undefined;
  const fachbereiche = BEREICHE.filter(([, muster]) => muster.test(text));
  const therapiebereich = fachbereiche.length === 1 ? fachbereiche[0][0] : undefined;
  const heilmittel_position = therapiebereich === 'podo' && heilmittel
    ? podologiePositionFuerText(heilmittel) || undefined : undefined;
  const frequenz = leseFrequenz(text);

  const blankoZeile = /^[ "„]*Blankoverordnung["“ .]*$/im.test(text);

  if ([diagnosegruppe, icd10, ausstellungsdatum, heilmittel && anzahl_einheiten].filter(Boolean).length < 2) return null;
  return {
    arzt: { ausstellungsdatum },
    rezept: ergoErgaenzt({ diagnosegruppe, icd10, heilmittel, heilmittel_position, anzahl_einheiten, therapiebereich, frequenz }, blankoZeile),
  };
}

/**
 * Preprinted title and column labels anchor this separate layout. OCR boxes
 * tie units to their row and prevent values from neighbouring fields mixing.
 */
function parseMuster13Vordruck({ text, woerter, width, height }, mindestens = 2) {
  if ((text.match(/\bHeilmittelverordnung\s+1\s*3\b/gi) || []).length !== 1) return null;
  const x = width / 100;
  const y = height / 100;
  const s = woerter.filter(wort => wort.confidence >= 0.78);
  // Beschriftungen stehen im festen Wortlaut da. Wer genau so heißt, ist es auch bei schwacher Schrift.
  const schilder = woerter.filter(wort => wort.confidence >= 0.4);
  const icd = schilder.find(wort => /^ICD-?10$/i.test(wort.text));
  const menge = schilder.find(wort => /^Behandlungseinheiten$/i.test(wort.text));
  const dg = schilder.find(wort => /^Diagnose-?(?:gruppe)?$/i.test(wort.text)
    && wort.rect.top > (icd?.rect.top ?? height) && wort.rect.top < (menge?.rect.top ?? 0));
  if (!icd || !menge) return null;

  function felder(links, oben, rechts, unten) {
    return s.filter(({ rect }) => rect.left >= links && rect.right <= rechts && rect.top >= oben && rect.bottom <= unten);
  }
  function einzelwert(kandidaten, muster) {
    const werte = kandidaten.map(wort => wort.text.replace(/^[_|]+|[_|]+$/g, '')).filter(wert => muster.test(wert));
    return werte.length === 1 ? werte[0] : undefined;
  }
  const ausstellung = s.find(wort => wort.text === 'Datum' && wort.rect.top < icd.rect.top
    && wort.rect.left < width * 0.65);
  const ausstellungsdatum = ausstellung && leseDatum(einzelwert(
    felder(ausstellung.rect.left - x, ausstellung.rect.bottom, ausstellung.rect.left + 18*x, icd.rect.top),
    new RegExp(`^${DATUM}$`),
  ) ?? '');
  const icd10 = einzelwert(felder(
    icd.rect.left - x, icd.rect.bottom, icd.rect.left + 20*x, dg?.rect.top ?? icd.rect.bottom + 6*y,
  ), ICD);
  const diagnosegruppe = dg && einzelwert(felder(
    dg.rect.right, dg.rect.top - y, dg.rect.left + 17*x, dg.rect.bottom + 2*y,
  ), DG);

  const ergaenzend = schilder.find(wort => /^Ergänzendes$/i.test(wort.text) && wort.rect.top > menge.rect.top);
  // Ohne Grenze zum Ergänzungsfeld bleibt nur die erste Zeile eindeutig.
  const unten = ergaenzend?.rect.top ?? menge.rect.bottom + 4*y;
  const mengenWoerter = felder(menge.rect.left - x, menge.rect.bottom, width, unten);
  const anzahl = einzelwert(mengenWoerter, /^[1-9]\d?$/);
  const einheiten = anzahl && mengenWoerter.find(wort => wort.text === anzahl);
  const teile = einheiten
    ? felder(icd.rect.left - x, menge.rect.bottom, menge.rect.left - x, unten)
      // „Heilmittel“ allein ist die Spaltenbeschriftung, kein Eintrag.
      .filter(wort => /\p{L}{2}|\d/u.test(wort.text) && wort.text !== 'Heilmittel' && wort.rect.bottom - wort.rect.top <= 3*y)
    : [];
  const passendeZeile = einheiten ? teile.filter(wort => Math.abs(wort.rect.bottom - einheiten.rect.bottom) <= y) : [];
  const heilmittel = passendeZeile.length === teile.length
    ? passendeZeile.sort((a, b) => a.rect.left - b.rect.left).map(wort => wort.text).join(' ')
    : '';
  const anzahl_einheiten = /\p{L}{2}/u.test(heilmittel) ? Number(anzahl) : undefined;

  if ([diagnosegruppe, icd10, ausstellungsdatum, anzahl_einheiten].filter(Boolean).length < mindestens) return null;
  return { arzt: { ausstellungsdatum }, rezept: ergoErgaenzt({ diagnosegruppe, icd10, heilmittel: anzahl_einheiten ? heilmittel : undefined, anzahl_einheiten, frequenz: leseFrequenz(text) },
    s.some(wort => /^["„]?Blankoverordnung["“]?$/i.test(wort.text))) };
}

/** Keep same-height PDF fragments together so field labels keep their values. */
export function muster13PdfText(items) {
  const zeilen = new Map();
  for (const item of items) {
    if (typeof item.str !== 'string' || !item.str.trim()) continue;
    const y = Math.round(item.transform[5]);
    if (!zeilen.has(y)) zeilen.set(y, []);
    zeilen.get(y).push(item);
  }
  return [...zeilen.entries()].sort(([a], [b]) => b - a)
    .map(([, zeile]) => zeile.sort((a, b) => a.transform[4] - b.transform[4]).map(item => item.str).join(' '))
    .join('\n');
}

export function rezeptOcrFaktor(breite, hoehe) {
  return Math.min(1, Math.sqrt(MAX_OCR_PIXELS / (breite * hoehe)));
}

let ocrDaten;
async function ladeOcrDatei(name) {
  // Only fixed, same-origin assets are fetched. Never request a URL from the document.
  const antwort = await fetch(new URL(`../vendor/rezept-ocr/${name}`, import.meta.url), {
    credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15_000),
  });
  if (!antwort.ok) throw new Error(OCR_NICHT_VERFUEGBAR);
  return antwort.arrayBuffer();
}


const MEDIZIN = ['icd10', 'icd10_2', 'diagnosegruppe', 'heilmittel', 'anzahl_einheiten', 'frequenz'];
const PATIENT = ['krankenkasse', 'last_name', 'first_name', 'geburtsdatum', 'versichertennummer', 'krankenkasse_ik', 'versichertenstatus', 'street', 'plz', 'city'];
const ARZT = ['bsnr', 'lanr', 'ausstellungsdatum'];

/**
 * Lesungen einer Seite auswerten. Jede Angabe zählt für sich: Was nicht lesbar war, bleibt leer und nimmt das übrige nicht mit
 * (vorher ging ohne zwei sichere Verordnungsangaben alles verloren, 30.12.2026).
 * @param {{ text: string, woerter: any[], width: number, height: number }[]} lesungen dieselbe Seite, verschieden aufbereitet
 * @param {import('./rezept-felder.js').Funde[]} [zusatz] Funde aus einem vergrößerten Ausschnitt
 * @param {ReturnType<typeof liesKreuze>} [kreuze] angekreuzte Kästchen
 * @param {boolean} [erkannt] der Vordruck ist an seinen Linien erkannt, seine Wörter braucht es dann nicht
 */
export async function werteSeiteAus(lesungen, zusatz = [], kreuze = {}, erkannt = false) {
  const koepfe = await Promise.all(lesungen.map(l => liesPersonalienfeld(l, orteZu)));
  const felder = lesungen.map((l, i) => {
    const { patient, arzt } = koepfe[i], f = felderAus(l);
    // Das Personalienfeld prüft strenger (Beschriftung, Schriftgüte): Sein Wert geht vor, wo beide etwas haben.
    for (const [k, wert] of Object.entries({ ...patient, ...arzt })) if (!['plz', 'city', 'street'].includes(k)) f[k] = { wert, sicher: 0.95 };
    // Eine Anschrift stammt immer ganz aus einer Lesung, nie halb aus der einen und halb aus der anderen.
    if (patient.plz) f.anschrift = { wert: [patient.street || '', patient.plz, patient.city].join('|'), sicher: patient.street ? 0.95 : 0.8 };
    const alt = parseMuster13Text(l.text) ?? parseMuster13Vordruck(l);
    for (const [k, wert] of Object.entries({ ...alt?.rezept, ...alt?.arzt })) if (wert && !f[k] && (MEDIZIN.includes(k) || ARZT.includes(k))) f[k] = { wert, sicher: 0.8 };
    return f;
  });
  const diagnose = felder.map(f => f._diagnose?.wert).find(Boolean);
  felder.push(...zusatz);
  // Eine Anschrift mit Straße sagt mehr als dieselbe ohne.
  const voll = felder.some(f => f.anschrift && !f.anschrift.wert.startsWith('|'));
  if (voll) felder.forEach(f => { if (f.anschrift?.wert.startsWith('|')) delete f.anschrift; });
  const v = vereinige(felder);
  if (v.anschrift) { const [street, plz, city] = v.anschrift.split('|'); Object.assign(v, { plz, city, ...(street ? { street } : {}) }); }
  // Straße strittig: Ort und Postleitzahl bleiben, wenn sie für sich feststehen.
  else if (v.plzort) { const [plz, city] = v.plzort.split('|'); Object.assign(v, { plz, city }); }
  const nimm = namen => Object.fromEntries(namen.filter(k => v[k]).map(k => [k, v[k]]));
  const kopf = { patient: nimm(PATIENT), arzt: nimm(ARZT) }, rezept = nimm(MEDIZIN);
  // Die Diagnosegruppe steht dicht unter der Diagnose: „UI2“ sieht aus wie der Kode U12, „SB1“ wie S81.
  const wieKode = t => String(t || '').toUpperCase().replace(/I/g, '1').replace(/B/g, '8').replace(/O/g, '0');
  if (rezept.icd10_2 && wieKode(rezept.icd10_2) === wieKode(rezept.diagnosegruppe)) delete rezept.icd10_2;
  // Bei zwei Heilmitteln wäre jede Zuordnung geraten.
  if (v.mehrere) { delete rezept.heilmittel; delete rezept.anzahl_einheiten; }
  if (rezept.heilmittel) rezept.heilmittel = heilmittelName(rezept.heilmittel);
  // Diagnosegruppe und Kreuz stützen sich. Widersprechen sie sich, ist eines falsch gelesen: Dann bleibt der Fachbereich leer.
  const jeDg = BEREICH_JE_DG.find(([, muster]) => muster.test(rezept.diagnosegruppe || ''))?.[0];
  const { therapiebereich: jeKreuz, ...uebrige } = kreuze;
  const bereich = jeDg && jeKreuz && jeDg !== jeKreuz ? undefined : jeDg || jeKreuz;
  if (bereich) rezept.therapiebereich = bereich;
  Object.assign(rezept, uebrige);
  // Der Buchstabe hinter der Diagnosegruppe zählt, wo kein Kreuz gelesen wurde.
  if (v.leitbuchstabe && !rezept.leitsymptomatik) rezept.leitsymptomatik = ['a', 'b', 'c', 'd'].map(b => (b === v.leitbuchstabe ? '1' : '0')).join('');
  if (v.zuzahlung) rezept.zuzahlung_befreit = v.zuzahlung === 'frei';
  // Text ohne Kreuz: „0000“, sonst sähe die Maske darin ein Kreuz bei „patientenindividuell“.
  if (v.pat_leitsymptomatik) { rezept.pat_leitsymptomatik = v.pat_leitsymptomatik; rezept.leitsymptomatik ??= '0000'; }
  const position = (!bereich || bereich === 'podo') && rezept.heilmittel ? podologiePositionFuerText(rezept.heilmittel) : null;
  if (position) rezept.heilmittel_position = position;
  const blanko = rezept.heilmittel === 'Blankoverordnung';
  if (blanko) { rezept.is_blanko = true; delete rezept.anzahl_einheiten; if (bereich === 'ergo') delete rezept.heilmittel; }
  const text = lesungen.map(l => l.text).join('\n');
  const etwas = Object.keys(rezept).length || Object.keys(kopf.patient).length || Object.keys(kopf.arzt).length;
  const parsed = etwas && (erkannt || istVordruck(text)) ? { arzt: kopf.arzt, rezept: ergoErgaenzt(rezept, blanko), ...(Object.keys(kopf.patient).length ? { patient: kopf.patient } : {}) } : null;
  const menge = !v.anzahl_einheiten && !v.mehrere && !blanko ? felder.map(f => f._menge?.wert).find(Boolean) : undefined;
  return { parsed, kopf, ik: ikAufPapier(text), ...(menge ? { menge } : {}), ...(diagnose ? { diagnose } : {}) };
}

/** Die IK unten links, wenn zwei Lesungen des ausgerichteten Vordrucks dieselbe gültige Nummer sehen. Nur zum Vergleich. */
function ikUnten(lesungen) {
  const gesehen = new Map();
  for (const { woerter, width, height } of lesungen) {
    const hier = new Set(woerter.filter(w => w.rect.top / height > 0.93 && w.rect.left / width < 0.35).map(w => w.text.replace(/\D/g, '')).filter(ikStimmt));
    for (const ik of hier) gesehen.set(ik, (gesehen.get(ik) || 0) + 1);
  }
  const gut = [...gesehen].filter(([, n]) => n > 1);
  return gut.length === 1 ? gut[0][0] : '';
}

/** Ein beliebiges Foto ist keine Verordnung: Es müssen mehrere Wörter des Vordrucks da sein. */
const istVordruck = text => vordruckWoerter(text) >= 3;
function vordruckWoerter(text) {
  const woerter = text.toLowerCase();
  return ['heilmittel', 'krankenkasse', 'versicherten', 'kostenträger', 'diagnose', 'leitsymptomatik', 'behandlungseinheiten', 'therapiebericht', 'hausbesuch', 'leistungserbringers', 'verordnung']
    .filter(w => woerter.includes(w)).length;
}

/** Die Rückseite von Muster 13: Unterschriften der Versicherten und Abrechnung, keine Verordnung. @param {string} text */
export function istRueckseite(text) {
  const t = text.toLowerCase().replace(/\s+/g, ' ');
  return /empfangsbest/.test(t) && /rechnung/.test(t) && !/diagnosegruppe|leitsymptomatik|krankenkasse bzw|behandlungseinheiten/.test(t);
}

/** Aufbereitung je Lesung: Breite der Seite in Bildpunkten und Farbkanal (Rot blendet den rötlichen Vordruck aus). */
const LESUNGEN = [{ breite: 1500, kanal: 'grau' }, { breite: 2100, kanal: 'rot' }];
const NACHLESEN = [{ breite: 2100, kanal: 'grau' }, { breite: 1500, kanal: 'rot' }];
const WICHTIG = ['icd10', 'diagnosegruppe', 'heilmittel'];

/** Eine Seite vollständig lesen, samt zweitem Blick auf die Menge. `erkannt` läuft, sobald der Vordruck gefunden ist. */
export async function liesRezeptSeite(canvas, signal, erkannt) {
  const ergebnis = await liesMehrfach(canvas, signal, erkannt);
  if (ergebnis.parsed && ergebnis.menge) {
    const n = await liesMenge(canvas, ergebnis.menge, signal) ?? (ergebnis.menge.sonst && await liesMenge(canvas, ergebnis.menge.sonst, signal));
    if (n) ergebnis.parsed.rezept.anzahl_einheiten = n;
  }
  return ergebnis;
}

/**
 * Die Menge steht als einzelne Ziffer frei im Feld, und einzelne Zeichen übergeht der Leser. Darum wird sie ausgeschnitten und
 * für Tesseract in Schriftgröße zwischen gedruckte Zahlen gesetzt, dann ist es eine gewöhnliche Zeile. Es zählt nur, was zwei Größen gleich lesen.
 */
async function liesMenge(canvas, { x, y, bis = 0.97 }, signal) {
  const b = canvas.width * (bis - x), h = canvas.height * 0.036, f = 144 / h, feld = document.createElement('canvas');
  feld.width = Math.round(b * f); feld.height = 144;
  try {
    const fc = feld.getContext('2d'); fc.imageSmoothingQuality = 'high';
    fc.drawImage(canvas, canvas.width * x, canvas.height * y - h / 2, b, h, 0, 0, feld.width, 144);
    const { pixels, width, height } = bereite(feld, { breite: feld.width, kanal: 'rot' }), d = new Uint8ClampedArray(pixels);
    fc.putImageData(new ImageData(d, width, height), 0, 0);
    // Ziffern sind 5 bis 13 Tausendstel der Seite hoch und höchstens so breit wie hoch; Linien und Ränder fallen heraus.
    const ziffern = flecken(d, width, height).filter(k => { const zh = k.u - k.o + 1, zb = k.r - k.l + 1; return zh >= 20 && zh <= 52 && zb <= zh * 1.05 && k.n > zh * 2 && k.o > 8 && k.u < 136; })
      .sort((p, q) => p.l - q.l);
    if (!ziffern.length || ziffern.length > 2 || ziffern.at(-1).l - ziffern[0].r > 24) return undefined;
    const l = ziffern[0].l - 3, o = Math.min(...ziffern.map(k => k.o)) - 3, zb = ziffern.at(-1).r + 4 - l, zh = Math.max(...ziffern.map(k => k.u)) + 4 - o;
    const gelesen = await Promise.all([31, 34, 38].map(async gross => {
      const zeile = document.createElement('canvas'), m = gross / zh; zeile.width = Math.round(zb * m) + 470; zeile.height = 120;
      try {
        const ctx = zeile.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, zeile.width, 120);
        if (neuerLeser) {
          // Der neue Leser klebt Nachbarn an die Ziffer. Er sieht sie dreimal allein, und dreimal muss dasselbe dastehen.
          zeile.height = Math.round(gross * 1.7); const breit = zb * m, schritt = breit + gross * 2.2; zeile.width = Math.round(schritt * 3);
          ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, zeile.width, zeile.height); ctx.imageSmoothingQuality = 'high';
          for (let k = 0; k < 3; k++) ctx.drawImage(feld, l, o, zb, zh, gross * 1.1 + k * schritt, gross * 0.35, breit, gross);
          const { text } = await liesBild(bereite(zeile, { breite: zeile.width, kanal: 'grau', roh: true }), 0, signal);
          const t = text.replace(/\s/g, '').match(/^([1-9]\d?)\1\1$/);
          return t && t[1].length === ziffern.length ? Number(t[1]) : 0;
        }
        ctx.fillStyle = '#222'; ctx.font = '40px Arial'; ctx.fillText('Anzahl 25', 10, 74); ctx.fillText('34 Einheiten', 216 + zb * m, 74);
        ctx.imageSmoothingQuality = 'high'; ctx.drawImage(feld, l, o, zb, zh, 202, 75 - gross, zb * m, gross);
        const { text } = await leseText(zeile, signal, { breite: zeile.width, kanal: 'grau', roh: true });
        const t = text.match(/25\s*\W{0,3}\s([1-9]\d?)\s\W{0,3}\s*34/);
        return t && t[1].length === ziffern.length ? Number(t[1]) : 0;
      } catch { return 0; } finally { zeile.width = zeile.height = 0; }
    }));
    signal?.throwIfAborted();
    return gelesen.find((wert, i) => wert && gelesen.indexOf(wert) !== i);
  } finally { feld.width = feld.height = 0; }
}

/** Ein schneller Blick auf ein ganzes Bild. */
async function leseGanz(bild, signal) {
  if (neuerLeser) { try { return await liesBild(bereite(bild, { breite: 1100, kanal: 'grau', roh: true }), 960, signal); } catch { signal?.throwIfAborted(); neuerLeser = false; } }
  return leseText(bild, signal, LESUNGEN[0]);
}

/** Um Vierteldrehungen gedreht zeichnen. */
function gedreht(canvas, viertel) {
  const neu = document.createElement('canvas');
  neu.width = viertel % 2 ? canvas.height : canvas.width; neu.height = viertel % 2 ? canvas.width : canvas.height;
  const ctx = neu.getContext('2d');
  ctx.translate(neu.width / 2, neu.height / 2); ctx.rotate(viertel * Math.PI / 2); ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return neu;
}

/**
 * Das Blatt auf einem Foto finden, das sich nach dem Zuschneiden nicht lesen ließ: Der Blattrand kann falsch erkannt sein, dann
 * fehlt ein Teil, oder das Blatt liegt quer. Liefert die Leinwand mit den meisten Wörtern des Vordrucks und den Text darauf.
 * @param {HTMLCanvasElement} seite zugeschnitten @param {HTMLCanvasElement} foto ganzes Bild @param {AbortSignal} [signal] @param {() => void} [erkannt]
 * @returns {Promise<{ parsed: any, ik?: string, bild: HTMLCanvasElement }>} `bild` ist `seite`, `foto` oder eine neue Leinwand (gibt der Aufrufer frei)
 */
export async function liesRezeptFoto(seite, foto, signal, erkannt) {
  const zuerst = await liesRezeptSeite(seite, signal, erkannt);
  if (zuerst.rueckseite) return { ...zuerst, bild: seite };
  // Kreuze zählen nicht mit: Sie sagen nichts darüber, ob der Text gut gelesen wurde.
  const zahl = p => { const f = { ...p?.rezept, ...p?.arzt, ...p?.patient }; return [...MEDIZIN, ...ARZT, ...PATIENT, 'heilmittel_position'].filter(k => f[k]).length; };
  if (zuerst.parsed && (WICHTIG.filter(k => zuerst.parsed.rezept[k]).length >= 2 || zahl(zuerst.parsed) >= 10)) return { ...zuerst, bild: seite };
  // Steht der Vordruck aufrecht da, bringt Drehen nichts. Falsch zugeschnitten kann er trotzdem sein: einmal das ganze Foto.
  if (zuerst.ausgerichtet) {
    if (foto === seite) return { ...zuerst, bild: seite };
    const ganz = await liesRezeptSeite(foto, signal, erkannt);
    return zahl(ganz.parsed) > zahl(zuerst.parsed) ? { ...ganz, bild: foto } : { ...zuerst, bild: seite };
  }
  const wege = [...(foto !== seite ? [foto] : []), gedreht(foto, 1), gedreht(foto, 2), gedreht(foto, 3)];
  const bewertet = [];
  for (let i = 0; i < wege.length; i += 2) {
    bewertet.push(...await Promise.all(wege.slice(i, i + 2).map(async bild => ({ bild, n: vordruckWoerter((await leseGanz(bild, signal)).text) }))));
  }
  const bester = bewertet.sort((a, b) => b.n - a.n)[0];
  let ergebnis = { ...zuerst, bild: seite };
  if (bester.n >= 3) {
    const neu = await liesRezeptSeite(bester.bild, signal, erkannt);
    if (zahl(neu.parsed) > zahl(zuerst.parsed)) ergebnis = { ...neu, bild: bester.bild };
  }
  for (const c of wege) if (c !== foto && c !== ergebnis.bild) c.width = c.height = 0;
  return ergebnis;
}

/**
 * Eine Seite lesen: zweimal verschieden aufbereitet, und noch zweimal, wenn danach etwas Wichtiges fehlt. Kein einzelner
 * Durchgang liest auf Handyfotos alles, zusammen fehlt wenig (30.12.2026 gemessen).
 */
async function liesMehrfach(canvas, signal, erkannt) {
  if (neuerLeser) { try { return await liesNeu(canvas, signal, erkannt); } catch { signal?.throwIfAborted(); neuerLeser = false; } }
  const erste = await Promise.all(LESUNGEN.map(a => leseText(canvas, signal, a)));
  let ergebnis = await werteSeiteAus(erste);
  const { patient } = ergebnis.kopf, rezept = ergebnis.parsed?.rezept || {};
  if (!istVordruck(erste.map(l => l.text).join('\n')) && !ergebnis.parsed) return ergebnis;
  try {
    const bogen = await liesBogen(canvas, erste, signal, erkannt);
    if (bogen) {
      const alle = [...erste, ...bogen.seiten];
      ergebnis = await werteSeiteAus(alle, [], bogen.kreuze);
      // Orte aus dem Bogen gelten für die Vorlage; nachgesehen wird auf dem Foto.
      const zeile = bogen.seiten.map(l => felderAus(l)._menge?.wert).find(Boolean);
      if (ergebnis.menge && zeile) { const p = bogen.lage.bild(0.8, zeile.y), q = bogen.lage.bild(0.955, zeile.y); ergebnis.menge = { x: p.x, y: (p.y + q.y) / 2, bis: q.x, sonst: ergebnis.menge }; }
      if (ergebnis.diagnose) ergebnis.diagnose = { oben: bogen.lage.bild(0.15, 0.246).y, unten: bogen.lage.bild(0.15, 0.48).y };
      const b = ergebnis.parsed?.rezept;
      if (b && ergebnis.diagnose && !(b.icd10 && b.diagnosegruppe)) ergebnis = await werteSeiteAus(alle, await liesDiagnose(canvas, ergebnis.diagnose, erste[0], signal), bogen.kreuze);
      return { ...ergebnis, ik: bogen.ik || ergebnis.ik, ausgerichtet: bogen.lage.treffer };
    }
  } catch (e) { signal?.throwIfAborted(); }
  if (WICHTIG.every(k => rezept[k]) && patient.street && patient.last_name && ergebnis.kopf.arzt.ausstellungsdatum) return ergebnis;
  try {
    const alle = [...erste, ...await Promise.all(NACHLESEN.map(a => leseText(canvas, signal, a)))];
    ergebnis = await werteSeiteAus(alle);
    const r = ergebnis.parsed?.rezept;
    if (r && ergebnis.diagnose && !(r.icd10 && r.diagnosegruppe)) ergebnis = await werteSeiteAus(alle, await liesDiagnose(canvas, ergebnis.diagnose, erste[0], signal));
  } catch (e) {
    signal?.throwIfAborted();   // der zweite Blick ist eine Zugabe, sein Fehler zählt nicht
  }
  return ergebnis;
}

/** Längste Seite beim Suchen der Zeilen. Kleiner wäre schneller, übersieht aber einzelne Ziffern. */
const SUCHE = 1280, SUCHE_BOGEN = 960;
/** Der neue Leser, solange das Gerät ihn starten kann; sonst für diese Sitzung Tesseract. */
let neuerLeser = true;

/** Wo auf Muster 13 etwas steht, das in die Maske gehört, mit reichlich Rand. Nicht dabei: Kästchentexte rechts oben, Freitext, Stempel. */
const ZONEN = [[0, 0, 0.66, 0.39], [0, 0.44, 1, 0.72], [0, 0.92, 0.42, 1]];

/** So viele gedruckte Linien müssen am erwarteten Ort liegen, damit Feld für Feld gelesen wird, und so viele, damit es ohne die Beschriftungen geht. */
const SITZT = 0.6, SITZT_SICHER = 0.93;

/** Wie viele Angaben sind durch Prüfziffer oder Datum bestätigt? Ab drei steht fest, dass Vordruck und Felder richtig getroffen sind. */
function geprueft(funde) { return ['krankenkasse_ik', 'versichertennummer', 'lanr', 'ausstellungsdatum', 'geburtsdatum'].filter(k => funde.some(f => f[k]?.sicher >= 0.8)).length; }
/** Beide Lesungen: Gehen genug Prüfziffern auf, und sind die Felder da, die fast jede Verordnung hat? */
function belegt(funde) {
  const v = vereinige(funde);
  return geprueft(funde) >= 4
    && ['last_name', 'first_name', 'anschrift', 'icd10', 'diagnosegruppe', 'heilmittel', 'anzahl_einheiten', 'frequenz'].every(k => v[k]);
}

/** Fehlt etwas, das fast jede Verordnung hat? */
function fehlt(funde) {
  const v = vereinige(funde);
  return ['krankenkasse_ik', 'versichertennummer', 'bsnr', 'lanr', 'ausstellungsdatum', 'last_name', 'first_name', 'geburtsdatum', 'anschrift', 'icd10', 'diagnosegruppe', 'heilmittel'].some(k => !v[k]);
}

/**
 * Zuerst liegt der Vordruck an seinen Linien, dann wird jedes Feld einzeln gelesen. Reichen die Linien allein nicht (Blattrand falsch
 * erkannt), zeigen die gelesenen Beschriftungen, wo ungefähr der Vordruck liegt, und die Linien besorgen den Rest.
 */
async function liesNeu(canvas, signal, erkannt) {
  let linien = legeAnLinien(canvas), ganz, lage;
  const lies = async () => { const gelesen = await liesFeldweise(canvas, linien, (bild, kaesten) => liesZeilen(bild, kaesten, signal)); return { gelesen, funde: await fundeAus(gelesen, passenderOrt(orteZu)) }; };
  // Mäßig ausgerichtet, aber die Prüfziffern gehen auf und nichts Wichtiges fehlt: Dann saßen die Felder richtig.
  let stand = linien.guete > 0.8 ? await lies() : null;
  if (linien.guete < SITZT_SICHER && !(stand && belegt(stand.funde))) {
    const seite = zonen => liesBild(bereite(canvas, { breite: 2100, kanal: 'grau', roh: true }), SUCHE, signal, zonen);
    ganz = await seite(ZONEN); lage = legeVorlage(ganz);
    // Falsch zugeschnitten oder verrutscht: Dann liegen die Felder woanders, und es zählt die ganze Seite.
    if (!lage && vordruckWoerter(ganz.text) > 0) { ganz = await seite(); lage = legeVorlage(ganz); }
    if (lage) { const zweite = legeAnLinien(canvas, lage.bild); if (zweite.guete > linien.guete) { linien = zweite; stand = null; } }
    if (!lage && istRueckseite(ganz.text)) return { kopf: { patient: {}, arzt: {} }, parsed: null, rueckseite: true };
    if (linien.guete < SITZT || !(lage || linien.guete > 0.8)) {
      // Blasse Linien, aber viele Beschriftungen am richtigen Ort: Feld für Feld versuchen. Ob es sitzt, zeigen die Prüfziffern.
      let bester = 2;
      for (const wo of (lage?.treffer ?? 0) >= 12 ? [...(linien.guete > 0.45 ? [linien] : []), { ...lage, guete: linien.guete }] : []) {
        const vorher = linien; linien = wo; const versuch = await lies(), n = geprueft(versuch.funde);
        if (n > bester) { bester = n; stand = versuch; } else linien = vorher;
        if (bester >= 4) break;
      }
      if (bester < 3) return liesNachSchildern(canvas, ganz, lage, signal, erkannt);
    }
  }
  erkannt?.();
  const { gelesen, funde } = stand ?? await lies();
  // Fehlt eine Angabe, die fast jede Verordnung hat, lag ihre Zeile nicht im erwarteten Feld: Dann hilft die ganze Seite.
  const sucht = !ganz && fehlt(funde);
  if (sucht) ganz = await liesBild(bereite(canvas, { breite: 2100, kanal: 'grau', roh: true }), SUCHE, signal, ZONEN);
  const kreuze = gelesen.kreuze ? kreuzeAuswerten(gelesen.kreuze) : liesKreuze(canvas, linien);
  const { menge: _, ...ergebnis } = await werteSeiteAus(ganz ? [aufVorlage(ganz, linien)] : [], funde, kreuze, true);
  // Die Zahl der Behandlungen zählt nur, wenn das Feld selbst sie zeigt. Eine einzelne Ziffer auf der ganzen Seite ist zu oft falsch.
  const r = ergebnis.parsed?.rezept;
  if (r?.anzahl_einheiten && !funde.some(f => f.anzahl_einheiten)) {
    const zeile = gelesen.farbig || !ganz ? null : felderAus(aufVorlage(ganz, linien))._menge?.wert, p = zeile && linien.bild(0.8, zeile.y), q = zeile && linien.bild(0.955, zeile.y);
    if (!p || await liesMenge(canvas, { x: p.x, y: (p.y + q.y) / 2, bis: q.x }, signal) !== r.anzahl_einheiten) delete r.anzahl_einheiten;
  }
  const stempel = ergebnis.parsed ? await ergaenzeVomStempel(ergebnis.parsed, gelesen.stempel, signal) : '';
  return { ...ergebnis, technik: `${technikAus(gelesen)} ${stempel} Linien ${Math.round(100 * linien.guete)}`, genuegt: !!ergebnis.parsed && geprueft(funde) >= 3, ausgerichtet: Math.round(100 * linien.guete) };
}

/**
 * Name, fehlende Nummern und Kontakt aus dem Arztstempel. Was oben im Personalienfeld steht, geht vor. Gibt Kennzahlen ohne Inhalt zurück.
 */
async function ergaenzeVomStempel(parsed, { width, height, pixels }, signal) {
  const { woerter } = await liesBild({ pixels: pixels.buffer, width, height }, width, signal), zeilen = stempelZeilen(woerter), name = arztAus(zeilen);
  const { lanr, bsnr, ...kontakt } = await stempelAus(zeilen, passenderOrt(orteZu)), da = parsed.arzt || {};
  const arzt = { ...(lanr ? { lanr } : {}), ...(bsnr && bsnr !== da.lanr ? { bsnr } : {}), ...da, ...(name ? { name } : {}), ...(Object.keys(kontakt).length ? { stempel: kontakt } : {}) };
  if (Object.keys(arzt).length) parsed.arzt = arzt;
  return `Stempel ${zeilen.length}/${name ? 'N' : '-'}${lanr ? 'L' : '-'}${bsnr ? 'B' : '-'}${kontakt.telefon ? 'T' : '-'}${kontakt.adresse ? 'A' : '-'}`;
}

/** Wie gut die Felder zu lesen waren, nur Anzahl Ziffern und Kreuze, nie der Inhalt: Damit lässt sich ein Fehlschlag ohne das Foto eingrenzen. */
function technikAus({ zeilen, farbig, kreuze }) {
  const ziffern = feld => zeilen.filter(z => z.feld === feld).map(z => z.lesungen.map(l => l.text.replace(/\D/g, '').length).join('/')).join('+') || '-';
  const abc = kreuze ? ['a', 'b', 'c', 'd'].map(x => ({ true: '1', false: '0' })[String(kreuze.leit?.[x])] ?? '?').join('') : '-';
  return `${farbig ? 'Farbe' : 'Grau'} B${ziffern('bsnr')} L${ziffern('lanr')} Z${ziffern('arztzeile')} D${ziffern('datum')} abc ${abc}`;
}

/** Wörter des Stempels zu Zeilen, von oben nach unten. */
function stempelZeilen(woerter) {
  const reihen = [];
  for (const w of [...woerter].sort((a, b) => a.rect.left - b.rect.left)) {
    const m = (w.rect.top + w.rect.bottom) / 2, h = w.rect.bottom - w.rect.top, r = reihen.find(z => { const l = z.at(-1); return Math.abs((l.rect.top + l.rect.bottom) / 2 - m) < 0.5 * h; });
    if (r) r.push(w); else reihen.push([w]);
  }
  return reihen.sort((a, b) => a[0].rect.top - b[0].rect.top).map(z => ({ text: z.map(w => w.text).join(' '), sicher: Math.min(...z.map(w => w.confidence)) }));
}

/** Ohne brauchbare Linien: Lage nur aus den Beschriftungen, die Felder ausgerichtet ein zweites Mal. Zwei verschiedene Bilder derselben Schrift stützen sich. */
async function liesNachSchildern(canvas, ganz, lage, signal, erkannt) {
  if (!istVordruck(ganz.text)) return werteSeiteAus([ganz]);
  if (!lage) return werteSeiteAus([ganz]);
  erkannt?.();
  const { bogen, stuecke } = baueBogen(canvas, lage, c => bereite(c, { breite: c.width, kanal: 'grau', frei: true }));
  try {
    const felder = alsSeite(await liesBild(bereite(bogen, { breite: bogen.width, kanal: 'grau', roh: true }), SUCHE_BOGEN, signal), stuecke);
    const lesungen = [aufVorlage(ganz, lage), felder], { menge: _, ...ergebnis } = await werteSeiteAus(lesungen, [], liesKreuze(canvas, lage));
    // Eine einzelne Ziffer verwechselt der Leser auch dann, wenn er sich sicher ist (6 und 9): Es müssen zwei Blicke dasselbe sehen.
    const einzeln = lesungen.map(l => felderAus(l)), r = ergebnis.parsed?.rezept, zahlen = einzeln.map(f => f.anzahl_einheiten?.wert).filter(Boolean);
    const zeile = einzeln.map(f => f._menge?.wert).find(Boolean);
    if (r && zeile && !r.is_blanko && !einzeln.some(f => f.mehrere) && !(zahlen.length === 2 && zahlen[0] === zahlen[1])) {
      const p = lage.bild(0.8, zeile.y), q = lage.bild(0.955, zeile.y), n = await liesMenge(canvas, { x: p.x, y: (p.y + q.y) / 2, bis: q.x }, signal);
      if (n && zahlen.every(z => z === n)) r.anzahl_einheiten = n; else delete r.anzahl_einheiten;
    }
    const stempel = ergebnis.parsed ? await ergaenzeVomStempel(ergebnis.parsed, stempelVon(canvas, lage), signal) : '';
    return { ...ergebnis, technik: `Schilder ${lage.treffer} ${stempel}`, ausgerichtet: lage.treffer };
  } finally { bogen.width = bogen.height = 0; }
}

/** Ausrichtung des Vordrucks suchen und nur die Felder lesen, verschieden aufbereitet. `null`: Vordruck nicht sicher erkannt. */
async function liesBogen(canvas, lesungen, signal, erkannt) {
  const [{ width, height }] = lesungen;
  const woerter = lesungen.flatMap(l => l.woerter.map(w => ({ ...w, rect: { left: w.rect.left * width / l.width, right: w.rect.right * width / l.width, top: w.rect.top * height / l.height, bottom: w.rect.bottom * height / l.height } })));
  const lage = legeVorlage({ woerter, width, height });
  if (!lage) return null;
  erkannt?.();
  const seiten = await Promise.all([{ kanal: 'rot', f: 1 }, { kanal: 'grau', f: 1 }, { kanal: 'rot', f: 0.8 }, { kanal: 'rot', f: 1, felder: FELDER.weit },
    { kanal: 'rot', f: 1, felder: FELDER.ik }, { kanal: 'grau', f: 1, felder: FELDER.ik }].map(async ({ kanal, f, felder }) => {
    const { bogen, stuecke } = baueBogen(canvas, lage, c => bereite(c, { breite: c.width, kanal, frei: true }), felder);
    try {
      const g = await leseText(bogen, signal, { breite: Math.round(bogen.width * f), kanal: 'grau', roh: true });
      const m = bogen.width / g.width;
      return alsSeite({ ...g, woerter: g.woerter.map(w => ({ ...w, rect: { left: w.rect.left * m, right: w.rect.right * m, top: w.rect.top * m, bottom: w.rect.bottom * m } })) }, stuecke);
    } finally { bogen.width = bogen.height = 0; }
  }));
  // Die IK steht für sich: Als Teil des Bogens verschöbe sie dessen Zeilen.
  return { seiten: seiten.slice(0, 4), ik: ikUnten(seiten.slice(4)), lage, kreuze: liesKreuze(canvas, lage) };
}

/**
 * Kurze Kodes in sonst leeren Zeilen übergeht der Leser auf der ganzen Seite. Der Streifen mit der Diagnose allein, vergrößert, wird gelesen.
 * Die übrigen Wörter der Seite kommen aus der ersten Lesung dazu, denn die Beschriftungen bestimmen die Lage.
 */
async function liesDiagnose(canvas, { oben, unten }, seite, signal) {
  const breit = 0.62, feld = document.createElement('canvas');
  feld.width = Math.round(canvas.width * breit); feld.height = Math.round(canvas.height * (unten - oben));
  try {
    feld.getContext('2d').drawImage(canvas, 0, canvas.height * oben, feld.width, feld.height, 0, 0, feld.width, feld.height);
    const rest = seite.woerter.map(w => ({ ...w, rect: { left: w.rect.left / seite.width, right: w.rect.right / seite.width, top: w.rect.top / seite.height, bottom: w.rect.bottom / seite.height } }));
    const lesungen = await Promise.all([{ breite: 1500, kanal: 'grau' }, { breite: 1500, kanal: 'rot' }, { breite: 1150, kanal: 'grau' }].map(a => leseText(feld, signal, a)));
    return lesungen.map(l => {
      const innen = l.woerter.map(w => ({ ...w, rect: { left: w.rect.left / l.width * breit, right: w.rect.right / l.width * breit,
        top: oben + w.rect.top / l.height * (unten - oben), bottom: oben + w.rect.bottom / l.height * (unten - oben) } }));
      const f = felderAus({ width: 1, height: 1, woerter: [...innen, ...rest.filter(w => w.rect.top < oben || w.rect.bottom > unten)] });
      return Object.fromEntries(['icd10', 'icd10_2', 'diagnosegruppe'].filter(k => f[k]).map(k => [k, f[k]]));
    });
  } finally { feld.width = feld.height = 0; }
}

/**
 * Seite für die Texterkennung vorbereiten: auf Lesegröße bringen und den Hintergrund ausgleichen. Schatten und der farbige
 * Vordruck lassen die Schrift sonst in ihrer Umgebung verschwinden.
 */
function bereite(canvas, { breite, kanal, roh = false, frei = false }) {
  const f = Math.min(breite / canvas.width, frei ? 1 : Math.sqrt(MAX_OCR_PIXELS * (breite / 1500) / (canvas.width * canvas.height)));
  const bild = document.createElement('canvas');
  const b = bild.width = Math.max(1, Math.floor(canvas.width * f)), h = bild.height = Math.max(1, Math.floor(canvas.height * f));
  try {
    const ctx = bild.getContext('2d', { willReadFrequently: true, alpha: false });
    ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, b, h); ctx.drawImage(canvas, 0, 0, b, h);
    const daten = ctx.getImageData(0, 0, b, h), d = daten.data;
    if (roh) return { pixels: d.buffer, width: b, height: h };
    const grau = new Uint8Array(b * h);
    for (let i = 0, j = 0; j < grau.length; i += 4, j++) grau[j] = kanal === 'rot' ? d[i] : (d[i] + 2 * d[i + 1] + d[i + 2]) >> 2;
    // Mittlere Helligkeit der Umgebung über ein Summenbild; geteilt wird jeder Punkt durch seine Umgebung.
    const r = Math.max(4, Math.round(b / 60)), s = new Uint32Array((b + 1) * (h + 1));
    for (let y = 0; y < h; y++) for (let x = 0, z = 0; x < b; x++) { z += grau[y * b + x]; s[(y + 1) * (b + 1) + x + 1] = s[y * (b + 1) + x + 1] + z; }
    for (let y = 0; y < h; y++) {
      const o = Math.max(0, y - r) * (b + 1), u = Math.min(h, y + r) * (b + 1);
      for (let x = 0; x < b; x++) {
        const x0 = Math.max(0, x - r), x1 = Math.min(b, x + r), mittel = (s[u + x1] - s[o + x1] - s[u + x0] + s[o + x0]) / ((x1 - x0) * (u - o) / (b + 1));
        const i = 4 * (y * b + x);
        d[i] = d[i + 1] = d[i + 2] = Math.min(255, 242 * grau[y * b + x] / (mittel || 1));
      }
    }
    return { pixels: d.buffer, width: b, height: h };
  } finally { bild.width = bild.height = 0; }
}

/** Kleinstes Modul mit den Befehlen der schnellen Fassung (gleiche Probe wie im Paket tesseract-wasm). */
const SCHNELL_PROBE = Uint8Array.from([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]);
/** Die schnelle Fassung des Lesers, wo das Gerät sie kann, sonst die für alle. */
async function ladeLeser() {
  if (WebAssembly.validate(SCHNELL_PROBE)) { try { return await ladeOcrDatei('tesseract-core.wasm'); } catch { /* dann die langsame */ } }
  return ladeOcrDatei('tesseract-core-fallback.wasm');
}

/** Read a raster with a new, bounded worker and release its memory after use. */
async function leseText(canvas, signal, aufbereitung) {
  signal?.throwIfAborted();
  ocrDaten ??= Promise.all([ladeLeser(), ladeOcrDatei('deu.traineddata')])
    .catch(() => { ocrDaten = undefined; throw new Error(OCR_NICHT_VERFUEGBAR); });
  const [wasmOriginal, modelOriginal] = await ocrDaten;
  signal?.throwIfAborted();
  const { pixels, width, height } = bereite(canvas, aufbereitung);
  const wasm = wasmOriginal.slice(0);
  const model = modelOriginal.slice(0);
  const worker = new Worker(new URL('../vendor/rezept-ocr/worker.js?v=20261231f', import.meta.url), { type: 'module' });
  const aufraeumen = new AbortController();
  let timeout;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    timeout = setTimeout(() => reject(new Error('Texterkennung dauert zu lange. Bitte die Vorderseite schärfer aufnehmen oder von Hand erfassen.')), 35_000);
    signal?.addEventListener('abort', abort, { once: true, signal: aufraeumen.signal });
    worker.onmessage = ({ data }) => {
      try {
        if (typeof data?.text !== 'string' || !Array.isArray(data.woerter)) throw new Error(OCR_NICHT_VERFUEGBAR);
        resolve({ text: data.text, woerter: data.woerter, width, height });
      } catch {
        reject(new Error(OCR_NICHT_VERFUEGBAR));
      }
    };
    worker.onerror = event => { event.preventDefault(); reject(new Error(OCR_NICHT_VERFUEGBAR)); };
    worker.postMessage({ wasm, model, pixels, width, height, feld: true }, [wasm, model, pixels]);
  }).finally(() => {
    aufraeumen.abort();
    clearTimeout(timeout);
    worker.terminate();
  });
}
