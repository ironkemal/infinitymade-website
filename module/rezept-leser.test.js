import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const lies = (pfad) => readFileSync(new URL(pfad, import.meta.url));

// Browser behalten diese Dateien ein Jahr. Eine neue Datei unter altem Stand käme bei niemandem an.
test('Stand des Lesers gehört zu genau diesen Dateien', () => {
  const summe = createHash('sha256');
  for (const name of ['finden.onnx', 'lesen.onnx', 'ort.wasm', 'zeichen.txt']) summe.update(lies(`../modelle/rezept/${name}`));
  const quelle = lies('./rezept-leser.js').toString(), stand = quelle.match(/const STAND = '(\w+)'/)?.[1], modelle = quelle.match(/const MODELLE = '(\w+)'/)?.[1];
  assert.equal(`${modelle} ${summe.digest('hex').slice(0, 16)}`, '20261230pp1 7edef7ae33718e8b', 'Datei geändert: MODELLE in rezept-leser.js erhöhen, dann diese Zeile anpassen');
  // Alle Teile des Lesers nennen denselben Stand.
  for (const datei of ['../tools/vendor/rezept-text-worker.mjs', '../vendor/rezept-ocr/worker.js']) assert.ok(lies(datei).toString().includes(`leser.js?v=${stand}`), datei);
});

test('Nur die Modelle dürfen ein Jahr liegen bleiben, in der Cloud und in der Box', () => {
  const regeln = JSON.parse(lies('../vercel.json').toString()).headers.filter((r) => r.headers.some((h) => /immutable/.test(h.value) && /rezept/.test(r.source)));
  assert.deepEqual(regeln.map((r) => r.source), ['/modelle/rezept/(.*)']);
  assert.match(lies('../onprem/Caddyfile').toString(), /@rezept_modelle path \/modelle\/rezept\/\*\s+header @rezept_modelle Cache-Control "public, max-age=31536000, immutable"/);
});
