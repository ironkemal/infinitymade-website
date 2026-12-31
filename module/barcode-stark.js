// @ts-check
/**
 * barcode-stark.js — PDF417 von einem Foto lesen, wenn der Barcode klein, schräg oder leicht unscharf ist.
 *
 * Gelesen wird mit ZXing-C++ im Worker (vendor/rezept-ocr/), ohne Netzzugriff. Ob ein kleiner Barcode lesbar ist,
 * hängt daran, wie seine Striche auf die Bildpunkte fallen. Darum mehrere leicht verschiedene Drehungen und Größen
 * desselben Ausschnitts statt eines einzigen Versuchs. 30.12.2026 gemessen (Foto vom Ausdruck, Nachbau): 15 von 21
 * Aufnahmen, vorher 7. Zu grobe oder unscharfe Bilder bleiben unlesbar; dafür gibt es keinen Rechenweg.
 *
 * ⚠ Auf schlechten Bildern liefert der Leser vereinzelt falsche Zeichen, obwohl er „gültig“ meldet (Fehlerkorrektur
 * greift daneben, 30.12.2026 belegt). Deshalb zählt ein Inhalt erst, wenn zwei verschiedene Versuche ihn Zeichen für
 * Zeichen gleich lesen und er den Aufbau eines Muster-13-Barcodes hat. Diese Regel nicht lockern.
 */

/** @typedef {{ x: number, y: number }} Punkt */

/** Je Versuch: Drehung in Grad, Vergrößerung, Schärfen. Reihenfolge nach Trefferzahl der Messung. */
export const VERSUCHE = Object.freeze((() => {
  /** @type {[number, number, boolean][]} */ const liste = [];
  for (const scharf of [false, true]) for (const s of [1.3, 1, 1.6, 2, 2.5]) for (const grad of [0, 2.3, -2.3, 1.1]) liste.push([grad, s, scharf]);
  return liste;
})());
/** 33 Felder, Formularcode 13. Die inhaltliche Prüfung macht module/rezept-barcode.js. @param {string} t */
export const hatAufbau = (t) => t.startsWith('13\t') && t.split('\t').length === 33;
/**
 * Stimmen zählen: gibt den Inhalt zurück, sobald ihn ein zweiter Versuch bestätigt.
 * @param {Map<string, number>} stimmen @param {string[]} gelesen Inhalte eines Versuchs
 */
export function bestaetigt(stimmen, gelesen) {
  const neu = [];
  for (const t of new Set(gelesen.filter(hatAufbau))) {
    const n = (stimmen.get(t) || 0) + 1;
    stimmen.set(t, n);
    if (n === 2) neu.push(t);
  }
  return neu;
}
/** Nach so vielen Versuchen am wahrscheinlichsten Feld ist ein lesbarer Barcode fast immer gelesen. */
const GENUEGT = 20;
export const FRIST = 9000;
const JE_BILD = 4000, MAX_BREITE = 2600;

/** Kanten anheben, ohne Rauschen stark zu verstärken. @param {ImageData} bild */
function schaerfe(bild) {
  const { data, width: b, height: h } = bild, grau = new Int16Array(b * h);
  for (let i = 0, j = 0; j < grau.length; i += 4, j++) grau[j] = (data[i] + 2 * data[i + 1] + data[i + 2]) >> 2;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < b; x++) {
      const p = y * b + x, v = grau[p] + 1.2 * (grau[p] - (grau[p - Math.min(x, 2)] + grau[p + Math.min(b - 1 - x, 2)]) / 2);
      data[p * 4] = data[p * 4 + 1] = data[p * 4 + 2] = v;
    }
  }
}

/** @type {Promise<ArrayBuffer> | null} */
let wasm = null;
async function ladeWasm() {
  wasm ??= fetch(new URL('../vendor/rezept-ocr/zxing-reader.wasm?v=20261230bc2', import.meta.url), { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(15_000) })
    .then((a) => { if (!a.ok) throw new Error('Barcode-Leser nicht verfügbar'); return a.arrayBuffer(); })
    .catch((e) => { wasm = null; throw e; });
  return wasm;
}

/** Ein Leser für ein Foto: Worker auf, mehrere Bilder nacheinander, wieder zu. */
async function oeffneLeser() {
  const bytes = (await ladeWasm()).slice(0);
  const worker = new Worker(new URL('../vendor/rezept-ocr/worker.js?v=20261231c', import.meta.url), { type: 'module' });
  let nr = 0, erstes = true;
  return {
    /** @param {ImageData} bild @returns {Promise<Uint8Array[]>} */
    lies(bild) {
      const meine = ++nr;
      return new Promise((ok, schlecht) => {
        const uhr = setTimeout(() => schlecht(new Error('Zeit')), erstes ? JE_BILD * 2 : JE_BILD);
        worker.onmessage = ({ data }) => { if (data?.nr !== meine) return; clearTimeout(uhr); data.error ? schlecht(new Error('Leser')) : ok(data.inhalte); };
        worker.onerror = (e) => { e.preventDefault(); clearTimeout(uhr); schlecht(new Error('Leser')); };
        const pixels = bild.data.buffer;
        worker.postMessage({ art: 'barcode', nr: meine, ladeWasm: erstes ? bytes : undefined, pixels, width: bild.width, height: bild.height }, erstes ? [pixels, bytes] : [pixels]);
        erstes = false;
      });
    },
    schliesse() { worker.terminate(); },
  };
}

/**
 * @param {HTMLCanvasElement} foto
 * @param {[Punkt, Punkt, Punkt, Punkt][]} felder Lage im Foto, erste Kante entlang der Leserichtung, wahrscheinlichstes zuerst
 * @param {(bytes: Uint8Array) => string} alsText
 * @param {AbortSignal} [signal]
 * @param {() => boolean} [genug] Liegt die Verordnung schon aus dem Text vor? Dann genügen die aussichtsreichsten Versuche.
 * @param {number} [ende] Zeitpunkt (performance.now), zu dem die Suche aufhört; mehrere Durchgänge teilen sich eine Frist
 * @returns {Promise<Set<string>>} leer, wenn nichts lesbar oder der Leser nicht verfügbar ist
 */
export async function liesBarcodeStark(foto, felder, alsText, signal, genug, ende = performance.now() + FRIST) {
  /** @type {Set<string>} */ const texte = new Set();
  if (!felder.length) return texte;
  let leser, versuche = 0;
  try { leser = await oeffneLeser(); } catch { signal?.throwIfAborted(); return texte; }
  const ausschnitt = document.createElement('canvas'), bild = document.createElement('canvas');
  try {
    for (const [i, q] of felder.entries()) {
      const mx = q.reduce((s, p) => s + p.x, 0) / 4, my = q.reduce((s, p) => s + p.y, 0) / 4;
      const breit = Math.hypot(q[1].x - q[0].x, q[1].y - q[0].y), tief = Math.hypot(q[3].x - q[0].x, q[3].y - q[0].y);
      const lage = Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x);
      // Ausschnitt einmal kopieren: Jeder Versuch zeichnet dann aus dem kleinen Bild statt aus dem ganzen Foto.
      const halb = Math.ceil(Math.hypot(breit, tief) / 2 + 20), x0 = Math.round(mx - halb), y0 = Math.round(my - halb);
      ausschnitt.width = ausschnitt.height = 2 * halb;
      const aus = /** @type {CanvasRenderingContext2D} */ (ausschnitt.getContext('2d'));
      aus.fillStyle = '#fff'; aus.fillRect(0, 0, 2 * halb, 2 * halb); aus.drawImage(foto, -x0, -y0);
      // Das erste Feld ist fast immer das richtige. Die übrigen und ein möglicher zweiter Barcode bekommen einen kurzen Blick.
      /** @type {Map<string, number>} */ const stimmen = new Map();
      for (const [grad, stufe, scharf] of i || texte.size ? VERSUCHE.slice(0, 5) : VERSUCHE) {
        signal?.throwIfAborted();
        if (performance.now() > ende || (versuche++ >= GENUEGT && genug?.())) return texte;
        const s = Math.min(stufe, MAX_BREITE / (breit * 1.1));
        bild.width = Math.max(1, Math.round(breit * 1.1 * s)); bild.height = Math.max(1, Math.round(tief * 1.4 * s));
        const ctx = /** @type {CanvasRenderingContext2D} */ (bild.getContext('2d', { willReadFrequently: true }));
        ctx.imageSmoothingQuality = 'high'; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, bild.width, bild.height);
        ctx.translate(bild.width / 2, bild.height / 2); ctx.scale(s, s); ctx.rotate(grad * Math.PI / 180 - lage); ctx.translate(x0 - mx, y0 - my);
        ctx.drawImage(ausschnitt, 0, 0);
        const daten = ctx.getImageData(0, 0, bild.width, bild.height);
        if (scharf) schaerfe(daten);
        const sicher = bestaetigt(stimmen, (await leser.lies(daten)).map(alsText));
        sicher.forEach((t) => texte.add(t));
        if (sicher.length) break;
      }
    }
  } catch { signal?.throwIfAborted(); /* Leser ausgefallen: der bisherige Weg läuft weiter. */ } finally {
    leser.schliesse(); ausschnitt.width = ausschnitt.height = bild.width = bild.height = 0;
  }
  return texte;
}
