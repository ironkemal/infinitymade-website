// Dedicated same-origin worker. All inputs arrive via transferable buffers.
import { createOCREngine } from 'tesseract-wasm';

/** PDF417 mit ZXing-C++ lesen. Der Worker bleibt dafür offen, `ladeWasm` kommt nur beim ersten Bild mit. */
let leser;
async function liesBarcode({ nr, ladeWasm, pixels, width, height }) {
  try {
    // Eigene Datei, damit die Texterkennung nicht wartet. Der Pfad ist fest, kein Bündeln.
    const pfad = './barcode.js?v=20261230bc2';
    leser ??= import(pfad).then(async (m) => { await m.bereite(ladeWasm); return m; });
    self.postMessage({ nr, inhalte: await (await leser).lies(pixels, width, height) });
  } catch {
    self.postMessage({ nr, error: true });
  }
}

/** Der neue Leser (PP-OCRv6), ebenfalls eigene Datei. */
let zeilenleser;
async function liesZeilen(data) {
  try {
    const pfad = './leser.js?v=20261230pp1';
    zeilenleser ??= import(pfad);
    (await zeilenleser).nachricht(data);
  } catch {
    self.postMessage({ nr: data.nr, fehler: true });
  }
}

self.onmessage = async ({ data }) => {
  if (data.art === 'zeilen') return liesZeilen(data);
  if (data.art === 'barcode') return liesBarcode(data);
  const { wasm, model, pixels, width, height, feld } = data;
  let engine;
  try {
    engine = await createOCREngine({ wasmBinary: wasm });
    engine.loadModel(model);
    engine.loadImage(new ImageData(new Uint8ClampedArray(pixels), width, height));
    const text = engine.getText();
    // Die Kästen je Wort braucht auch die Anschrift, und die steht auf jeder Verordnung.
    self.postMessage({ text, woerter: feld || /\bHeilmittel/i.test(text) ? engine.getTextBoxes('word') : [] });
  } catch {
    self.postMessage({ error: true });
  } finally {
    engine?.destroy();
  }
};
