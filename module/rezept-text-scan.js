import { alsIsoDatum } from './verordnung-aus-ocr.js?v=20261226e11';
import { podologiePositionFuerText } from './podologie-heilmittel-position.js';
import { BLANKO_TEXT, ergoHeilmittelFinden } from './ergo-heilmittel-finden.js?v=20261227e6e';
import { ERGO_KATALOG } from './verordnung-regeln-ergo.js?v=20261225m1';

const MAX_OCR_PIXELS = 3_200_000;
const OCR_NICHT_VERFUEGBAR = 'Lokale Texterkennung nicht verfügbar. Bitte ein PDF mit Textschicht wählen oder von Hand erfassen.';
export const KEIN_REZEPTTEXT = 'Keine Verordnungsangaben zuverlässig erkannt. Bitte die ganze Vorderseite schärfer aufnehmen oder von Hand erfassen.';

const DATUM = String.raw`(\d{1,2}\.\s*\d{1,2}\.\s*\d{4}|\d{4}-\d{2}-\d{2})(?!\d)`;
const ICD = /^[A-Z]\d{2}(?:\.\d{1,2})?$/;
const DG = /^[A-Z]{1,3}\d{0,2}$/;
const BEREICHE = [
  ['physio', /\bPhysiotherapie\b/i],
  ['podo', /\bPodologische Therapie\b/i],
  ['stimme', /\bStimm-,?\s*Sprech-,?\s*Sprach-\s+und\s+Schlucktherapie\b/i],
  ['ergo', /\bErgotherapie\b/i],
  ['ernaehrung', /\bErnährungstherapie\b/i],
];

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
  const iso = alsIsoDatum(wert.replace(/\s/g, ''));
  const datum = new Date(iso);
  return Number.isFinite(datum.getTime()) && datum.toISOString().slice(0, 10) === iso ? iso : undefined;
}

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
  const frequenz = eindeutigerWert(text, /\b(?:Therapie)?frequenz[: ]+(\d{1,2}(?: *[-–] *\d{1,2})?(?: *(?:x|×|mal)(?![a-wyz])[^\n|;]{0,40})?)(?= *(?:\n|$|\||;))/gi,
    // Mit Einheit bleibt der Wortlaut; die nackte Zahl sagt nicht, ob je Woche.
    wert => /[x×]|mal/i.test(wert) ? wert.trim() : wert.replace(/\s/g, '').replace('–', '-'));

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
function parseMuster13Vordruck({ text, woerter, width, height }) {
  if ((text.match(/\bHeilmittelverordnung\s+1\s*3\b/gi) || []).length !== 1) return null;
  const x = width / 100;
  const y = height / 100;
  const s = woerter.filter(wort => wort.confidence >= 0.78);
  const icd = s.find(wort => /^ICD-?10$/i.test(wort.text));
  const menge = s.find(wort => /^Behandlungseinheiten$/i.test(wort.text));
  const dg = s.find(wort => /^Diagnose-?(?:gruppe)?$/i.test(wort.text)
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

  const ergaenzend = s.find(wort => /^Ergänzendes$/i.test(wort.text) && wort.rect.top > menge.rect.top);
  // Ohne Grenze zum Ergänzungsfeld bleibt nur die erste Zeile eindeutig.
  const unten = ergaenzend?.rect.top ?? menge.rect.bottom + 4*y;
  const mengenWoerter = felder(menge.rect.left - x, menge.rect.bottom, width, unten);
  const anzahl = einzelwert(mengenWoerter, /^[1-9]\d?$/);
  const einheiten = anzahl && mengenWoerter.find(wort => wort.text === anzahl);
  const teile = einheiten
    ? felder(icd.rect.left - x, menge.rect.bottom, menge.rect.left - x, unten)
      .filter(wort => /\p{L}{2}|\d/u.test(wort.text) && wort.rect.bottom - wort.rect.top <= 3*y)
    : [];
  const passendeZeile = einheiten ? teile.filter(wort => Math.abs(wort.rect.bottom - einheiten.rect.bottom) <= y) : [];
  const heilmittel = passendeZeile.length === teile.length
    ? passendeZeile.sort((a, b) => a.rect.left - b.rect.left).map(wort => wort.text).join(' ')
    : '';
  const anzahl_einheiten = /\p{L}{2}/u.test(heilmittel) ? Number(anzahl) : undefined;

  if ([diagnosegruppe, icd10, ausstellungsdatum, anzahl_einheiten].filter(Boolean).length < 2) return null;
  return { arzt: { ausstellungsdatum }, rezept: ergoErgaenzt({ diagnosegruppe, icd10, heilmittel: anzahl_einheiten ? heilmittel : undefined, anzahl_einheiten },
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

/** Read a raster with a new, bounded worker and release its memory after use. */
export async function liesRezeptBildtext(canvas, signal) {
  signal?.throwIfAborted();
  ocrDaten ??= Promise.all([ladeOcrDatei('tesseract-core-fallback.wasm'), ladeOcrDatei('deu.traineddata')])
    .catch(() => { ocrDaten = undefined; throw new Error(OCR_NICHT_VERFUEGBAR); });
  const [wasmOriginal, modelOriginal] = await ocrDaten;
  signal?.throwIfAborted();

  const bild = document.createElement('canvas');
  const f = rezeptOcrFaktor(canvas.width, canvas.height);
  bild.width = Math.max(1, Math.floor(canvas.width * f));
  bild.height = Math.max(1, Math.floor(canvas.height * f));
  const { width, height } = bild;
  let pixels;
  try {
    const ctx = bild.getContext('2d', { willReadFrequently: true, alpha: false });
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(canvas, 0, 0, width, height);
    pixels = ctx.getImageData(0, 0, width, height).data.buffer;
  } finally {
    bild.width = bild.height = 0;
  }
  const wasm = wasmOriginal.slice(0);
  const model = modelOriginal.slice(0);
  const worker = new Worker(new URL('../vendor/rezept-ocr/worker.js?v=20261130tx1', import.meta.url), { type: 'module' });
  const aufraeumen = new AbortController();
  let timeout;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    timeout = setTimeout(() => reject(new Error('Texterkennung dauert zu lange. Bitte die Vorderseite schärfer aufnehmen oder von Hand erfassen.')), 35_000);
    signal?.addEventListener('abort', abort, { once: true, signal: aufraeumen.signal });
    worker.onmessage = ({ data }) => {
      try {
        if (typeof data?.text !== 'string' || !Array.isArray(data.woerter)) throw new Error(OCR_NICHT_VERFUEGBAR);
        resolve(parseMuster13Text(data.text) ?? parseMuster13Vordruck({ ...data, width, height }));
      } catch {
        reject(new Error(OCR_NICHT_VERFUEGBAR));
      }
    };
    worker.onerror = event => { event.preventDefault(); reject(new Error(OCR_NICHT_VERFUEGBAR)); };
    worker.postMessage({ wasm, model, pixels, width, height }, [wasm, model, pixels]);
  }).finally(() => {
    aufraeumen.abort();
    clearTimeout(timeout);
    worker.terminate();
  });
}
