// Dedicated same-origin worker. All inputs arrive via transferable buffers.
import { createOCREngine } from 'tesseract-wasm';

self.onmessage = async ({ data: { wasm, model, pixels, width, height } }) => {
  let engine;
  try {
    engine = await createOCREngine({ wasmBinary: wasm });
    engine.loadModel(model);
    engine.loadImage(new ImageData(new Uint8ClampedArray(pixels), width, height));
    const text = engine.getText();
    const woerter = /\bHeilmittelverordnung\s+1\s*3\b/i.test(text)
      && /\bBehandlungseinheiten\b/i.test(text) ? engine.getTextBoxes('word') : [];
    self.postMessage({ text, woerter });
  } catch {
    self.postMessage({ error: true });
  } finally {
    engine?.destroy();
  }
};
