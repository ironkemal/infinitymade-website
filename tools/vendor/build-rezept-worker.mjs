// Nur beim Versionswechsel von Hand: node tools/vendor/build-rezept-worker.mjs <tesseract-wasm/package> <zxing-wasm/package> <onnxruntime-web/package>
// Die Ordner stammen aus `npm pack tesseract-wasm@0.11.0`, `zxing-wasm@3.1.9` und `onnxruntime-web@1.31.1` (entpackt).
import { build } from 'esbuild';
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [tesseract, zxing, onnx] = process.argv.slice(2).map((p) => resolve(p));
if (!tesseract || !zxing || !onnx) throw new Error('Drei Paketordner angeben.');
const root = fileURLToPath(new URL('../../', import.meta.url)), ziel = join(root, 'vendor/rezept-ocr');
const gemeinsam = { absWorkingDir: root, bundle: true, format: 'esm', minify: true };
await build({ ...gemeinsam, entryPoints: ['tools/vendor/rezept-text-worker.mjs'], outfile: join(ziel, 'worker.js'),
  alias: { 'tesseract-wasm': join(tesseract, 'dist/lib.js') } });
await build({ ...gemeinsam, entryPoints: ['tools/vendor/rezept-barcode-leser.mjs'], outfile: join(ziel, 'barcode.js'), target: 'es2020',
  alias: { 'zxing-wasm/reader': join(zxing, 'dist/es/reader/index.js') },
  banner: { js: '/*! zxing-wasm 3.1.9 (MIT, Ze-Zheng Wu), ZXing-C++ (Apache-2.0). Lizenztexte im selben Ordner. */' } });
await build({ ...gemeinsam, entryPoints: ['tools/vendor/rezept-leser-worker.mjs'], outfile: join(ziel, 'leser.js'), target: 'es2022',
  alias: { 'onnxruntime-web/wasm': join(onnx, 'dist/ort.wasm.bundle.min.mjs') }, external: ['module', 'worker_threads', 'fs', 'path', 'url', 'os', 'node:*'],
  banner: { js: '/*! onnxruntime-web 1.31.1 (MIT, Microsoft). Lizenztext im selben Ordner. */' } });
await copyFile(join(onnx, 'dist/ort-wasm-simd-threaded.wasm'), join(root, 'modelle/rezept/ort.wasm'));
// Die Bibliothek kennt eine CDN-Adresse als Voreinstellung. Benutzt wird sie nie; sie soll auch nicht im Code stehen.
const datei = join(ziel, 'barcode.js'), code = await readFile(datei, 'utf8');
const ohne = code.replaceAll('https://fastly.jsdelivr.net/npm/', './');
if (/https?:\/\/[^\s"'`]*(jsdelivr|unpkg|esm\.sh)/.test(ohne)) throw new Error('CDN-Adresse im Bündel');
await writeFile(datei, ohne);
await copyFile(join(zxing, 'dist/reader/zxing_reader.wasm'), join(ziel, 'zxing-reader.wasm'));
await copyFile(join(zxing, 'LICENSE'), join(ziel, 'LICENSE-zxing-wasm.txt'));
