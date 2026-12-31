/** Read PDF417 and, on explicit capture, printed Muster-13 text locally.
 * Only committed same-origin libraries are loaded. Files stay in the browser.
 */
import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { parseMuster13Barcode } from './rezept-barcode.js?v=20261231f';
import { belegAusLeinwand } from './rezept-beleg.js?v=20261231f';
import { abbildung, richteGerade, sucheInQuelle } from './blatt-erkennung.js?v=20261231f';
import { findeBarcodeFelder } from './barcode-feld.js?v=20261226rx1';
import { FRIST, liesBarcodeStark } from './barcode-stark.js?v=20261231f';

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 12_000_000;
const PDF_MIME = 'application/pdf';
const BILD_MIME = /^image\/(?:png|jpeg|webp|bmp|gif)$/;
// Testbox 23.11.2026: Musterbilder aus dem Internet und handschriftliche Verordnungen haben KEINEN Barcode —
// nur vom Arztprogramm gedruckte Muster 13 tragen den 2D-Barcode (PDF417). Das muss die Meldung sagen.
const KEIN_BARCODE = 'Auf dem Bild wurde kein Muster-13-Barcode gefunden. Nur vom Arztprogramm gedruckte Verordnungen tragen diesen Barcode — handschriftliche Verordnungen und Musterbilder nicht. Ist er vorhanden, bitte schärfer und näher fotografieren; sonst von Hand erfassen.';
const PDF_KEIN_BARCODE = 'Im PDF wurde kein lesbarer Muster-13-Barcode (PDF417) gefunden. Falls ein Barcode sichtbar ist, bitte schärfer einscannen. Sonst von Hand erfassen.';
const PDF_UNGUELTIG = 'Die Datei ist kein gültiges PDF oder ist beschädigt. Bitte das PDF erneut exportieren oder von Hand erfassen.';
let libs;
let pdfLib;

export function decodeLatin15(bytes) {
  const ersetzt = { 164:'€',166:'Š',168:'š',180:'Ž',184:'ž',188:'Œ',189:'œ',190:'Ÿ' };
  let text = '';
  for (const byte of bytes) text += ersetzt[byte] || String.fromCharCode(byte);
  return text;
}

export function pruefeScanDatei(datei) {
  if (!datei || !datei.size || datei.size > MAX_BYTES) {
    throw new Error('Bitte ein Bild oder PDF bis 20 MB auswählen.');
  }
  // Manche Dateianbieter liefern für gültige PDFs keinen oder einen generischen MIME-Typ.
  // Der Dateiname bestimmt nur den Leseweg. Vor dem Rendern wird der PDF-Kopf geprüft.
  if (datei.type === PDF_MIME || /\.pdf$/i.test(datei.name || '')) return PDF_MIME;
  if (BILD_MIME.test(datei.type)) return datei.type;
  throw new Error('Bitte ein Bild oder PDF bis 20 MB auswählen.');
}

function scanBytes(dataUri) {
  if (typeof dataUri !== 'string' || dataUri.length > Math.ceil(MAX_BYTES * 4 / 3) + 100) {
    throw new Error('Bitte ein Bild oder PDF bis 20 MB auswählen.');
  }
  const match = /^data:(image\/(?:png|jpeg|webp|bmp|gif)|application\/pdf);base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUri);
  if (!match || match[2].length % 4) throw new Error('Ungültige Bild- oder PDF-Datei.');
  let raw;
  try { raw = atob(match[2]); } catch { throw new Error('Ungültige Bild- oder PDF-Datei.'); }
  if (!raw.length || raw.length > MAX_BYTES) throw new Error('Bitte ein Bild oder PDF bis 20 MB auswählen.');
  return { mime:match[1], bytes:match[1]===PDF_MIME ? Uint8Array.from(raw, c=>c.charCodeAt(0)) : null };
}

async function zxing() {
  if (!libs) libs = import('../vendor/zxing.js?v=20261007m3').then(lib => {
    // PDF417 without ECI defaults to Latin-1 in ZXing. KBV defines Latin-15.
    // Keep other explicitly tagged encodings intact; do not recode Unicode.
    lib.StringEncoding.customDecoder = (bytes, encoding) =>
      /^(ISO-8859-(1|15)|ISO8859_(1|15))$/i.test(encoding)
        ? decodeLatin15(bytes) : new TextDecoder(encoding, { fatal:true }).decode(bytes);
    return lib;
  }).catch(() => { libs = null; throw new Error('Lokaler Barcode-Leser nicht verfügbar. Bitte von Hand erfassen.'); });
  return libs;
}

function neueLeinwand(width, height) {
  width=Math.floor(width);height=Math.floor(height);
  if (!width || !height || width * height > MAX_PIXELS) throw new Error('Bild zu groß. Bitte ein kleineres Bild auswählen.');
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  return canvas;
}

/**
 * Box-Test 22.11.2026 (Pflichtpunkt 4, „PDF-Scan scheitert“): Renderstufen für PDF-Seiten.
 * Vorher fest höchstens Faktor 3 (≈ 216 dpi bei A4) — ein Scanner-PDF mit 300 dpi verlor dabei
 * Auflösung, kleinere Barcodes (≈ 40 mm) wurden als Bild erkannt, als PDF nicht (belegt mit
 * synthetischem Scan). Jetzt erst die schnelle Stufe 3, dann die größte, die MAX_PIXELS erlaubt.
 * @param {number} breite @param {number} hoehe  Seitengröße bei Faktor 1 (pt)
 * @returns {number[]}
 */
export function pdfStufen(breite, hoehe) {
  const max = Math.sqrt(MAX_PIXELS / (breite * hoehe));
  const schnell = Math.min(3, max);
  return max > schnell * 1.15 ? [schnell, max] : [schnell];
}

/**
 * Große Fotos (z. B. 48 MP) werden auf MAX_PIXELS verkleinert statt abgelehnt. Vorher warf
 * neueLeinwand „Bild zu groß“, und der Bildzweig schrieb daraus „Kein unterstützter
 * Muster-13-Barcode erkannt“ — die eigentliche Ursache war für den Nutzer unsichtbar.
 * @param {number} breite @param {number} hoehe @returns {{ breite: number, hoehe: number }}
 */
export function bildMass(breite, hoehe) {
  const f = Math.min(1, Math.sqrt(MAX_PIXELS / (breite * hoehe)));
  return { breite: Math.floor(breite * f), hoehe: Math.floor(hoehe * f) };
}

/** Ganzes Bild als Blatt, wenn kein Rand zu erkennen ist (Scan, enger Ausschnitt). */
const ganzesBild=(b,h)=>[{x:0,y:0},{x:b,y:0},{x:b,y:h},{x:0,y:h}];

function abbrechen(signal) {
  if (signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
}

async function leseLeinwand(canvas, signal) {
  const lib = await zxing();
  const gefunden = new Set();
  const hints = new Map([[lib.DecodeHintType.TRY_HARDER,true]]);
  for (let turn=0;turn<4;turn++) {
    abbrechen(signal);
    const rotated = neueLeinwand(turn%2 ? canvas.height:canvas.width, turn%2 ? canvas.width:canvas.height);
    try {
      const ctx=rotated.getContext('2d',{willReadFrequently:true});
      ctx.translate(rotated.width/2,rotated.height/2); ctx.rotate(turn*Math.PI/2);
      ctx.drawImage(canvas,-canvas.width/2,-canvas.height/2);
      const rgba=ctx.getImageData(0,0,rotated.width,rotated.height).data;
      const grey=new Uint8ClampedArray(rotated.width*rotated.height);
      for(let i=0,j=0;i<rgba.length;i+=4,j++) grey[j]=(rgba[i]+2*rgba[i+1]+rgba[i+2])/4;
      const bitmap=new lib.BinaryBitmap(new lib.HybridBinarizer(new lib.RGBLuminanceSource(grey,rotated.width,rotated.height)));
      try {
        for(const result of new lib.PDF417Reader().decodeMultiple(bitmap,hints) || []) gefunden.add(result.getText());
      } catch { /* No valid PDF417 at this orientation; never log image or exception. */ }
    } finally { rotated.width=rotated.height=0; }
    // Let close/cancel events run between CPU-bound decoder passes.
    await new Promise(resolve=>setTimeout(resolve,0));
  }
  return gefunden;
}

/** Ein Graubild einmal lesen. `scharf` hebt waagerechte Kanten an: ein kleiner, leicht unscharfer Barcode wird so erst lesbar. */
function liesGrau(lib, canvas, scharf) {
  const b=canvas.width, h=canvas.height;
  const rgba=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,b,h).data;
  const grau=new Uint8ClampedArray(b*h);
  for(let i=0,j=0;i<rgba.length;i+=4,j++) grau[j]=(rgba[i]+2*rgba[i+1]+rgba[i+2])/4;
  let bild=grau;
  if(scharf) {
    bild=new Uint8ClampedArray(b*h);
    for(let y=0;y<h;y++) for(let x=0;x<b;x++) {
      const p=y*b+x;
      bild[p]=grau[p]+1.6*(grau[p]-(grau[p-Math.min(x,scharf)]+grau[p+Math.min(b-1-x,scharf)])/2);
    }
  }
  try {
    const bitmap=new lib.BinaryBitmap(new lib.HybridBinarizer(new lib.RGBLuminanceSource(bild,b,h)));
    return (new lib.PDF417Reader().decodeMultiple(bitmap,new Map([[lib.DecodeHintType.TRY_HARDER,true]])) || []).map(r=>r.getText());
  } catch { return []; /* Nichts gefunden; Bild und Fehler nie protokollieren. */ }
}

/**
 * Barcode auf dem Foto eines ganzen Blatts: Feld suchen, aus dem ORIGINALFOTO vergrößert ausschneiden, dann lesen.
 * @param {HTMLCanvasElement} foto @param {HTMLCanvasElement} seite begradigte Seite
 * @param {import('./blatt-erkennung.js').Ecken} ecken Lage der Seite im Foto @param {AbortSignal} [signal]
 * @param {boolean} [ganzesFoto] zweiter Durchgang ohne Blattrand
 * @param {{ fertig: boolean, ergebnis: Promise<any> } | null} [text] das Lesen des Texts nebenher; steht das Wichtige fest, entfallen die letzten, seltenen Versuche
 * @param {number} [ende] gemeinsame Frist beider Durchgänge
 */
async function leseBarcodeFelder(foto, seite, ecken, signal, ganzesFoto=false, text=null, ende=performance.now()+FRIST) {
  const texte=new Set();
  const f=Math.min(1,1400/Math.max(seite.width,seite.height)), klein=neueLeinwand(seite.width*f,seite.height*f);
  let felder;
  try {
    const ctx=klein.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingQuality='high';ctx.drawImage(seite,0,0,klein.width,klein.height);
    felder=findeBarcodeFelder(ctx.getImageData(0,0,klein.width,klein.height).data,klein.width,klein.height);
  } finally { klein.width=klein.height=0; }
  const m=abbildung(ecken), punkt=(u,v)=>{const w=m.g*u+m.h*v+1;return {x:(m.a*u+m.b*v+m.c)/w,y:(m.d*u+m.e*v+m.f)/w};};
  const lagen=felder.map(({x,y,b,h,hoch})=>{
    const q=[punkt(x,y),punkt(x+b,y),punkt(x+b,y+h),punkt(x,y+h)];
    return hoch ? [q[3],q[0],q[1],q[2]] : q;
  });
  const stark=await liesBarcodeStark(foto,lagen,decodeLatin15,signal,() => !!text?.fertig,ende);
  if(stark.size) return stark;
  // Ein harter Schatten kann das Blatt zu klein erkennen lassen, dann liegt der Barcode außerhalb: noch einmal im ganzen Foto suchen.
  if(seite!==foto && !ganzesFoto && !text?.fertig) {
    const alles=await leseBarcodeFelder(foto,foto,ganzesBild(foto.width,foto.height),signal,true,text,ende);
    if(alles.size) return alles;
  }
  // Der langsame Leser im Hauptfaden (mehrere Sekunden am Telefon) lohnt nur, wenn auch der Text nichts hergab.
  if(ganzesFoto) return texte;
  const gelesen=await text?.ergebnis;
  if(gelesen?.parsed || gelesen?.rueckseite) return texte;
  const lib=await zxing();
  for(const q of lagen) {
    const breit=Math.hypot(q[1].x-q[0].x,q[1].y-q[0].y), tief=Math.hypot(q[3].x-q[0].x,q[3].y-q[0].y);
    // Reihenfolge nach Messung vom 26.12.2026. Ist schon einer gelesen, genügt für die übrigen Felder ein kurzer Blick (zweites Rezept im Bild?).
    for(const [stufe,scharf] of texte.size ? [[2,3]] : [[2,3],[1.5,2],[3,4],[1.5,0],[3,0]]) {
      abbrechen(signal);
      const s=Math.min(stufe,3600/breit,Math.sqrt(MAX_PIXELS/(breit*tief)));
      const aus=await richteGerade(foto,q,{signal,mass:{breite:Math.max(1,Math.round(breit*s)),hoehe:Math.max(1,Math.round(tief*s))}});
      const gelesen=liesGrau(lib,aus,scharf);
      aus.width=aus.height=0;
      gelesen.forEach(t=>texte.add(t));
      if(gelesen.length) break;
    }
  }
  return texte;
}

/** Den einen gelesenen Barcode auswerten. `null`: keiner da oder nicht auswertbar, dann wird der Text gelesen. */
function ausBarcode(texte) {
  if(texte.size!==1) return null;
  try {return {...parseMuster13Barcode([...texte][0]),storage_path:null,ocr_confidence:null};}
  catch {return null;}
}

/**
 * Das eine Foto vom Handy (module/verordnung-kamera.js): Barcode suchen, sonst den gedruckten Text lesen.
 * Der Vergleich Barcode ↔ Text läuft danach wie bei jeder Datei neben der Maske (module/rezept-abgleich.js).
 * @param {HTMLCanvasElement} foto @param {HTMLCanvasElement} seite begradigte Seite; sie wird der Beleg
 * @param {import('./blatt-erkennung.js').Ecken} ecken
 * @param {{ signal?: AbortSignal, festerRand?: boolean, melde?: (schritt: 'felder') => void }} [o] `festerRand`: Der Mensch hat den
 *   Rand gesetzt, außerhalb wird nicht gesucht. `melde`: für die Anzeige, was gerade geschieht
 */
export async function liesBlattfoto(foto, seite, ecken, { signal, festerRand = false, melde } = {}) {
  // Barcode und Text zugleich: Die Barcodesuche rechnet in einem eigenen Worker, nacheinander dauerte es auf dem Telefon doppelt so lang.
  // Wird der Barcode gelesen, gilt er allein, und das Lesen des Texts hört sofort auf.
  const nurText=new AbortController(), weiter=() => nurText.abort(signal?.reason);
  if(signal?.aborted) weiter(); else signal?.addEventListener('abort',weiter,{once:true});
  let textScan;
  const lesen=(async () => {
    textScan=await import('./rezept-text-scan.js?v=20261231f');
    return textScan.liesRezeptFoto(seite,festerRand ? seite : foto,nurText.signal,() => melde?.('felder'));
  })();
  const text={fertig:false,ergebnis:lesen.catch(() => null)};
  void text.ergebnis.then(t => {text.fertig=!!(t?.genuegt || t?.rueckseite);});
  let ergebnis=null, bild=seite, gelesen=null;
  try {
    let texte=await leseBarcodeFelder(foto,seite,ecken,signal,false,text);
    const vorab=texte.size ? null : await text.ergebnis;
    if(!texte.size && !vorab?.parsed && !vorab?.rueckseite) texte=await leseLeinwand(seite,signal);
    if(texte.size>1) throw new Error(fb('Mehrere unterschiedliche Barcodes erkannt. Bitte nur ein Rezept fotografieren.'));
    abbrechen(signal);
    ergebnis=ausBarcode(texte);
    // Kein Barcode, oder keiner, den wir auswerten können (andere Formularversion): Dann zählt der gedruckte Text.
    if(!ergebnis) gelesen=await lesen;
  } finally { nurText.abort(); signal?.removeEventListener('abort',weiter); }
  if(!ergebnis) {
    if(!gelesen.parsed) throw new Error(gelesen.rueckseite ? textScan.RUECKSEITE : textScan.KEIN_REZEPTTEXT);
    ergebnis={parsed:gelesen.parsed,quelle:'lokaltext',...(gelesen.ik ? {ikPapier:gelesen.ik} : {}),...(gelesen.technik ? {technik:gelesen.technik} : {})};bild=gelesen.bild;
  }
  try {
    const beleg=await belegAusLeinwand(bild);
    abbrechen(signal);
    return {...ergebnis,dataUri:bild.toDataURL('image/jpeg',0.85),beleg};
  } finally {if(bild!==seite && bild!==foto) bild.width=bild.height=0;}
}

/** PDF lokal öffnen. `stop` räumt auf und gehört in `finally`; ein Abbruch räumt selbst auf. */
async function oeffnePdf(datei, bytes, signal) {
  const daten=datei ? new Uint8Array(await datei.arrayBuffer().catch(()=>{
    abbrechen(signal);
    throw new Error('Die Datei konnte nicht geöffnet werden. Bitte erneut auswählen oder von Hand erfassen.');
  })) : bytes;
  abbrechen(signal);
  if(!/%PDF-\d\.\d/.test(new TextDecoder().decode(daten.subarray(0,1024)))) throw new Error(PDF_UNGUELTIG);
  if(!pdfLib) pdfLib=import('../vendor/pdfjs/pdf.mjs').catch(()=>{pdfLib=null;throw new Error('Lokaler PDF-Leser nicht verfügbar.');});
  const pdf=await pdfLib;
  abbrechen(signal);
  pdf.GlobalWorkerOptions.workerSrc=new URL('../vendor/pdfjs/pdf.worker.mjs',import.meta.url).href;
  const task=pdf.getDocument({data:daten,isEvalSupported:false,useSystemFonts:false,disableFontFace:true,disableAutoFetch:true,
    standardFontDataUrl:new URL('../vendor/pdfjs/standard_fonts/',import.meta.url).href});
  const pdfFehler=error=>{
    abbrechen(signal);
    if(error.name==='PasswordException') throw new Error('Das PDF ist passwortgeschützt. Bitte eine ungeschützte Kopie auswählen oder von Hand erfassen.');
    if(error.name==='InvalidPDFException') throw new Error(PDF_UNGUELTIG);
    throw new Error('Das PDF konnte nicht gelesen werden. Bitte das PDF erneut exportieren oder von Hand erfassen.');
  };
  let teardown;
  const stop=()=>teardown ??= task.destroy().catch(()=>{ /* PDF-Aufräumen ist nach einem Abbruch best effort. */ });
  signal?.addEventListener('abort',stop,{once:true});
  return {task,pdfFehler,stop:async()=>{signal?.removeEventListener('abort',stop);await stop();}};
}

/** Bild auf eine Leinwand zeichnen (höchstens MAX_PIXELS). Der Aufrufer gibt sie frei. */
async function bildAlsLeinwand(quelle, signal) {
  const objectUrl=quelle instanceof Blob ? URL.createObjectURL(quelle) : null;
  const image=new Image();
  try {
    image.src=objectUrl || quelle;
    await image.decode().catch(() => {
      abbrechen(signal);
      throw new Error('Das Bild konnte nicht geöffnet werden. Bitte erneut auswählen oder von Hand erfassen.');
    });
    abbrechen(signal);
    const mass=bildMass(image.naturalWidth,image.naturalHeight);
    const canvas=neueLeinwand(mass.breite,mass.hoehe);
    canvas.getContext('2d').drawImage(image,0,0,mass.breite,mass.hoehe);
    return canvas;
  } finally {
    image.removeAttribute('src');
    if(objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Eine Datei als Seite zeichnen, ohne sie zu lesen — für den nachgereichten Scan (module/verordnung-belege.js).
 * Ein PDF darf nur eine Seite haben: Bei einem Stapel-Scan wüsste niemand, welche Seite in die Akte gehört.
 * @param {File} datei @returns {Promise<HTMLCanvasElement>} Der Aufrufer gibt die Leinwand frei.
 */
export async function seiteAlsLeinwand(datei) {
  if(pruefeScanDatei(datei)!==PDF_MIME) return bildAlsLeinwand(datei);
  const {task,pdfFehler,stop}=await oeffnePdf(datei,null);
  try {
    const doc=await task.promise.catch(pdfFehler);
    if(doc.numPages!==1) throw new Error('Bitte ein PDF mit genau einer Seite auswählen.');
    const page=await doc.getPage(1).catch(pdfFehler);
    const base=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:pdfStufen(base.width,base.height)[0]});
    const canvas=neueLeinwand(viewport.width,viewport.height);
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise.catch(pdfFehler);
    return canvas;
  } finally {await stop();}
}

/**
 * Nicht lesbar heißt nicht verloren: das Blatt als Bild für die Akte, ohne Angaben daraus.
 * @param {string|File} quelle @returns {Promise<{ dataUri: string, beleg: import('./rezept-beleg.js').Beleg | null } | null>}
 */
export async function nurScanAus(quelle) {
  let bild=null, seite=null;
  try {
    bild=quelle instanceof Blob ? await seiteAlsLeinwand(quelle) : await bildAlsLeinwand(quelle);
    const ecken=sucheInQuelle(bild,bild.width,bild.height);
    seite=ecken ? await richteGerade(bild,ecken) : bild;
    return {dataUri:seite.toDataURL('image/jpeg',0.85),beleg:await belegAusLeinwand(seite)};
  } catch {return null;}
  finally {for(const c of [bild,seite]) if(c) c.width=c.height=0;}
}

const FEST=['icd10','diagnosegruppe','heilmittel'];
/** Wie viel von einer Verordnung steht auf der Seite? Die Rückseite von Muster 13 trägt dieselben Wörter, aber keine Angaben. */
const gehalt=p=>FEST.filter(k=>p?.rezept?.[k]).length + (p?.arzt?.ausstellungsdatum ? 1:0) + (p?.patient?.versichertennummer ? 1:0);
/** Die Textschicht eines PDFs ist genau, das gelesene Bild ergänzt, was darin fehlt. */
function ergaenzt(genau, gelesen) {
  if(!genau || !gelesen) return genau || gelesen;
  const voll=o=>Object.fromEntries(Object.entries(o || {}).filter(([,w])=>w!=null && w!==''));
  return {...gelesen,...genau,arzt:{...gelesen.arzt,...voll(genau.arzt)},rezept:{...gelesen.rezept,...voll(genau.rezept)}};
}

/**
 * @param {string|File} quelle
 * @param {{ signal?: AbortSignal, textFallback?: boolean, mitBeleg?: boolean }} [optionen]
 *   `mitBeleg`: die gelesene Seite zusätzlich als `beleg` liefern (Kopie für die Akte, module/rezept-beleg.js).
 */
export async function scanneRezeptLokal(quelle, { signal, textFallback = false, mitBeleg = false } = {}) {
  abbrechen(signal);
  const datei=quelle instanceof Blob ? quelle : null;
  const { mime,bytes }=datei ? {mime:pruefeScanDatei(datei),bytes:null} : scanBytes(quelle);
  const gefunden=new Map();
  let textErgebnis;
  let beleg=null;
  // `ecken`: gründlich lesen, wie beim Foto am Handy. Nur für PDF-Seiten; Bilder gehen über liesBlattfoto.
  async function lesen(canvas, seite=null, ecken=null) {
    const texte=seite ? await leseBarcodeFelder(canvas,seite,ecken,signal) : await leseLeinwand(canvas,signal);
    for(const text of texte) {
      if(gefunden.has(text)) continue;
      gefunden.set(text,canvas.toDataURL('image/png'));
      if(mitBeleg) beleg=await belegAusLeinwand(seite || canvas);
    }
    if(gefunden.size>1) throw new Error(fb('Mehrere unterschiedliche Barcodes erkannt. Bitte nur ein Rezept auswählen.'));
  }
  const auswertbar=()=>!!ausBarcode(new Set(gefunden.keys()));
  if(mime===PDF_MIME) {
    const {task,pdfFehler,stop}=await oeffnePdf(datei,bytes,signal);
    try {
      const doc=await task.promise.catch(pdfFehler);
      if(doc.numPages>5) throw new Error('Bitte ein PDF mit höchstens fünf Seiten auswählen.');
      for(let i=1;i<=doc.numPages;i++) {
        abbrechen(signal);
        const page=await doc.getPage(i).catch(pdfFehler);
        const base=page.getViewport({scale:1});
        try {
          for(const scale of pdfStufen(base.width,base.height)) {
            abbrechen(signal);
            const viewport=page.getViewport({scale});
            const canvas=neueLeinwand(viewport.width,viewport.height);
            const vorher=gefunden.size;
            try { await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise.catch(pdfFehler); await lesen(canvas); }
            finally { canvas.width=canvas.height=0; }
            if(gefunden.size>vorher) break; // auf dieser Seite gefunden → keine teurere Stufe
          }
        } finally { page.cleanup(); }
      }
      if(textFallback && !auswertbar()) {
        const textScan=await import('./rezept-text-scan.js?v=20261231f');
        let bisher=0, hinten=false;
        for(let i=1;i<=doc.numPages;i++) {
          abbrechen(signal);
          const page=await doc.getPage(i).catch(pdfFehler);
          const items=(await page.getTextContent().catch(pdfFehler)).items;
          let parsed=textScan.parseMuster13Text(textScan.muster13PdfText(items));
          const base=page.getViewport({scale:1});
          const scale=3.7*textScan.rezeptOcrFaktor(base.width*3.7,base.height*3.7);
          const viewport=page.getViewport({scale});
          const canvas=neueLeinwand(viewport.width,viewport.height);
          try {
            await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise.catch(pdfFehler);
            await lesen(canvas,canvas,ganzesBild(canvas.width,canvas.height));
            if(auswertbar()) continue;
            const gelesen=await textScan.liesRezeptFoto(canvas,canvas,signal), bild=gelesen.bild;hinten ||= !!gelesen.rueckseite;
            try {
              parsed=ergaenzt(parsed,gelesen.parsed);
              const n=gehalt(parsed);
              if(!parsed || (textErgebnis && !n)) continue;
              if(bisher>=2 && n>=2) throw new Error('Mehrere Verordnungen erkannt. Bitte je Datei eine Verordnung auswählen.');
              if(textErgebnis && n<=bisher) continue;
              bisher=n;
              textErgebnis={parsed,dataUri:bild.toDataURL('image/jpeg',0.85),quelle:'lokaltext',...(gelesen.ik ? {ikPapier:gelesen.ik} : {}),...(gelesen.technik ? {technik:gelesen.technik} : {})};
              if(mitBeleg) beleg=await belegAusLeinwand(bild);
            } finally {if(bild!==canvas) bild.width=bild.height=0;}
          } finally { canvas.width=canvas.height=0;page.cleanup(); }
        }
        if(auswertbar()) textErgebnis=null;
        else if(!textErgebnis) throw new Error(hinten ? textScan.RUECKSEITE : textScan.KEIN_REZEPTTEXT);
      }
    } finally { await stop(); }
  } else {
    const canvas=await bildAlsLeinwand(datei || quelle,signal);
    try {
      await lesen(canvas);
      if(textFallback && !auswertbar()) {
        // Ein hochgeladenes Handyfoto ist so schräg wie eines aus der Kamera: gleiches Vorgehen (30.12.2026).
        const ecken=sucheInQuelle(canvas,canvas.width,canvas.height);
        const seite=ecken ? await richteGerade(canvas,ecken,{signal}) : canvas;
        try {
          const {beleg:kopie,...ergebnis}=await liesBlattfoto(canvas,seite,ecken || ganzesBild(canvas.width,canvas.height),{signal});
          return mitBeleg ? {...ergebnis,beleg:kopie} : ergebnis;
        } finally {if(seite!==canvas) seite.width=seite.height=0;}
      }
    } finally {canvas.width=canvas.height=0;}
  }
  abbrechen(signal);
  if(textErgebnis) return mitBeleg ? {...textErgebnis,beleg} : textErgebnis;
  if(gefunden.size!==1) throw new Error(mime===PDF_MIME ? PDF_KEIN_BARCODE : KEIN_BARCODE);
  const [text,preview]=gefunden.entries().next().value;
  return {...parseMuster13Barcode(text),dataUri:preview,storage_path:null,ocr_confidence:null,...(mitBeleg ? {beleg} : {})};
}

// Only numeric aggregates, local to this browser. No identities or raw input.
const counters={barcode_ok:0,fallback_manuell:0};
function ladeZaehler() {
  try {
    const saved=JSON.parse(localStorage.getItem('praxura_barcode_zaehler') || '{}');
    for(const key of Object.keys(counters)) counters[key]=Number.isSafeInteger(saved?.[key]) && saved[key]>=0 ? saved[key]:0;
  } catch { /* Storage may be disabled; retain in-memory numeric counts. */ }
}
export function zaehleBarcode(name) {
  if(!Object.hasOwn(counters,name)) return;
  ladeZaehler();
  counters[name]=Math.min(Number.MAX_SAFE_INTEGER,counters[name]+1);
  try {
    localStorage.setItem('praxura_barcode_zaehler',JSON.stringify(counters));
  } catch { /* In-memory counts still work when storage is blocked. */ }
}
export function leseBarcodeZaehler() {ladeZaehler();return {...counters};}
