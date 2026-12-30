// PP-OCRv6 (klein) auf ONNX Runtime Web. worker.js lädt diese Datei nach; so gilt dessen CSP, die jede Verbindung sperrt.
import * as ort from 'onnxruntime-web/wasm';
import { ERLAUBT, ZEILENHOEHE, kaesten, woerterAus, zeileAlsEingabe } from '../../module/rezept-zeilen.js';

let netze, bild, breit, hoch;
async function lade({ wasm, finden, lesen, zeichen }) {
  ort.env.wasm.wasmBinary = wasm; ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.logLevel = 'error';
  const wahl = { executionProviders: ['wasm'], graphOptimizationLevel: 'all', enableCpuMemArena: false, enableMemPattern: false };
  const alphabet = [...Array.from(zeichen), ' '].map((z, n) => ({ i: n + 1, z })).filter((c) => ERLAUBT.test(c.z));
  // Der zweite Worker hilft nur beim Lesen und bekommt das Netz zum Finden nicht.
  return { finden: finden && await ort.InferenceSession.create(new Uint8Array(finden), wahl), lesen: await ort.InferenceSession.create(new Uint8Array(lesen), wahl), alphabet };
}

/** Textzeilen im Bild suchen: Kästen in Bildpunkten. */
async function finde(seite) {
  const { finden } = await netze;
  const f = Math.min(1, seite / Math.max(breit, hoch)), b = Math.max(32, Math.round(breit * f / 32) * 32), h = Math.max(32, Math.round(hoch * f / 32) * 32);
  // Verkleinern in einem Schritt mit Mittelung über die Fläche.
  const x = new Float32Array(3 * b * h), sx = breit / b, sy = hoch / h, M = [0.485, 0.456, 0.406], S = [0.229, 0.224, 0.225];
  for (let j = 0; j < h; j++) for (let i = 0; i < b; i++) {
    const x0 = Math.floor(i * sx), x1 = Math.max(x0 + 1, Math.min(breit, Math.floor((i + 1) * sx))), y0 = Math.floor(j * sy), y1 = Math.max(y0 + 1, Math.min(hoch, Math.floor((j + 1) * sy)));
    let r = 0, g = 0, bl = 0, n = 0;
    for (let q = y0; q < y1; q++) for (let p = x0; p < x1; p++) { const k = 4 * (q * breit + p); r += bild[k]; g += bild[k + 1]; bl += bild[k + 2]; n++; }
    const k = j * b + i;
    x[k] = (bl / n / 255 - M[0]) / S[0]; x[b * h + k] = (g / n / 255 - M[1]) / S[1]; x[2 * b * h + k] = (r / n / 255 - M[2]) / S[2];
  }
  const karte = Object.values(await finden.run({ [finden.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, h, b]) }))[0];
  // Die Achsen skalieren nur um den Rundungsrest verschieden, der Winkel bleibt.
  const aus = kaesten(karte.data, b, h).map((k) => ({ cx: k.cx * sx, cy: k.cy * sy, b: k.b * sx, h: k.h * sy, w: k.w }));
  karte.dispose();
  return aus;
}

async function lies(liste) {
  const { lesen, alphabet } = await netze, woerter = [];
  for (const [nr, k] of liste.entries()) {
    const { daten, breite } = zeileAlsEingabe(bild, breit, hoch, k);
    const aus = Object.values(await lesen.run({ [lesen.inputNames[0]]: new ort.Tensor('float32', daten, [1, 3, ZEILENHOEHE, breite]) }))[0];
    // Steht fest, was in einem Feld stehen darf (nur Ziffern), entscheidet das Netz auch nur zwischen diesen Zeichen.
    const erlaubt = k.nur ? alphabet.filter((c) => c.z === ' ' || new RegExp(k.nur).test(c.z)) : alphabet;
    woerter.push(...woerterAus(aus.data, aus.dims[1], aus.dims[2], erlaubt, k).map((w) => ({ ...w, zeile: k.nr ?? nr })));
    aus.dispose();
  }
  return woerter;
}

let reihe = Promise.resolve();
/** Eine Nachricht aus module/rezept-leser.js: `laden`, dann je Auftrag ein Bild mit `finden` (längste Seite) oder `lesen` (Kästen). */
export function nachricht({ nr, laden, pixels, width, height, finden, lesen }) {
  if (laden) { netze = lade(laden); netze.then(() => self.postMessage({ bereit: true }), () => self.postMessage({ fehler: true })); return; }
  reihe = reihe.then(async () => {
    try {
      if (pixels) { bild = new Uint8ClampedArray(pixels); breit = width; hoch = height; }
      self.postMessage({ nr, ergebnis: finden ? await finde(finden) : await lies(lesen) });
    } catch { self.postMessage({ nr, fehler: true }); }
  });
}
