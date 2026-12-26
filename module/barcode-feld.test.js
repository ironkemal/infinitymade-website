import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findeBarcodeFelder } from './barcode-feld.js';

const B = 480, H = 680;
/** Weiße Seite mit Textzeilen; optional ein dichtes Strichfeld. */
function seite(feld) {
  const d = new Uint8ClampedArray(B * H * 4).fill(255);
  const setze = (x, y, v) => { const i = (y * B + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; };
  for (let y = 40; y < 420; y++) for (let x = 40; x < 300; x++) if (y % 16 < 6 && (x * 7 + y) % 11 < 4) setze(x, y, 60);
  if (feld) for (let y = feld.y; y < feld.y + feld.h; y++) for (let x = feld.x; x < feld.x + feld.b; x++) {
    const laengs = feld.hoch ? y : x, reihe = Math.floor((feld.hoch ? x : y) / 3);
    if ((laengs * 5 + reihe * 3) % 7 < 3) setze(x, y, 0);
  }
  return d;
}
const enthaelt = (f, s) => f.x * B <= s.x && f.y * H <= s.y && (f.x + f.b) * B >= s.x + s.b && (f.y + f.h) * H >= s.y + s.h;

test('Barcode unten rechts wird vor den Textzeilen gefunden, samt Rand', () => {
  const s = { x: 290, y: 580, b: 140, h: 36 };
  const [erster] = findeBarcodeFelder(seite(s), B, H);
  assert.ok(enthaelt(erster, s), JSON.stringify(erster)); assert.equal(erster.hoch, false);
});
test('hochkant stehender Barcode wird als solcher gemeldet', () => {
  const s = { x: 400, y: 460, b: 36, h: 140, hoch: true };
  assert.ok(findeBarcodeFelder(seite(s), B, H).some((f) => f.hoch && enthaelt(f, s)));
});
test('leere Seite: keine Stelle', () => {
  assert.deepEqual(findeBarcodeFelder(new Uint8ClampedArray(B * H * 4).fill(255), B, H), []);
});
