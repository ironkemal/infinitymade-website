// ZXing-C++ (WASM) nur für PDF417. Läuft im Worker aus rezept-text-worker.mjs, ohne Netzzugriff.
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

export function bereite(wasm) {
  return prepareZXingModule({ overrides: { wasmBinary: wasm, locateFile: (name) => name }, fireImmediately: true });
}
/** @returns {Promise<Uint8Array[]>} Rohbytes je Barcode; den Zeichensatz (KBV: ISO 8859-15) legt der Aufrufer fest. */
export async function lies(pixels, width, height) {
  const treffer = await readBarcodes(new ImageData(new Uint8ClampedArray(pixels), width, height), {
    formats: ['PDF417'], tryHarder: true, tryRotate: true, tryInvert: false, maxNumberOfSymbols: 3,
  });
  return treffer.filter((t) => t.isValid).map((t) => t.bytes);
}
