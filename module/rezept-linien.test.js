// @ts-nocheck
import test from 'node:test';
import assert from 'node:assert/strict';
import { anLinien, ANTEIL, STUECKE } from './rezept-linien.js';

const B = 900, H = 1260;
/** Nur die Linien des Vordrucks zeichnen, so verformt wie `f` sie verschiebt. Anteile der Seite hinein und heraus. */
function male(f) {
  const d = new Float32Array(B * H);
  for (const t of STUECKE) for (let m = -1; m <= 1; m += 0.004) {
    const [x, y] = f(t.x + (t.quer ? m * t.l : 0), t.y + (t.quer ? 0 : m * t.l)), i = Math.round(x * B), j = Math.round(y * H);
    for (const o of [0, 1]) { const u = t.quer ? i : i + o, v = t.quer ? j + o : j; if (u >= 0 && v >= 0 && u < B && v < H) d[v * B + u] = 0.6; }
  }
  return d;
}
/** Größter Fehler in Einheiten der Vorlage an Ecken und Mitte der Felder. */
const fehler = (bild, f) => Math.max(...[[33, 12], [376, 212], [305, 299], [578, 299], [501, 457], [33, 571], [600, 694]].map(([x, y]) => {
  const [a, b] = ANTEIL(x, y), p = bild(a, b), [u, v] = f(a, b); return Math.hypot((p.x - u) * 631.5, (p.y - v) * 883.6);
}));

test('Die Seite rastet an den Linien ein: verschoben, kleiner, schräg und gewölbt', () => {
  const lagen = {
    gerade: (x, y) => [x, y],
    verschoben: (x, y) => [0.03 + 0.93 * x, 0.02 + 0.95 * y],
    schraeg: (x, y) => [0.02 + 0.95 * x + 0.012 * (y - 0.5), 0.02 + 0.95 * y + 0.015 * (x - 0.5)],
    gewoelbt: (x, y) => [0.02 + 0.95 * x + 0.004 * Math.sin(3 * y), 0.03 + 0.94 * y + 0.006 * Math.sin(3 * x)],
  };
  for (const [name, f] of Object.entries(lagen)) {
    const l = anLinien(male(f), B, H);
    assert.ok(l.guete > 0.93, `${name}: ${l.guete.toFixed(2)}`);
    assert.ok(fehler(l.bild, f) < 2.5, `${name}: ${fehler(l.bild, f).toFixed(1)} Einheiten daneben`);
  }
});

test('Ein anderes Blatt gilt nicht als Vordruck', () => {
  const d = new Float32Array(B * H); let z = 7;
  for (let n = 0; n < 60; n++) { z = (z * 16807) % 2147483647; const y = z % H; z = (z * 16807) % 2147483647; const x = z % 500; for (let i = 0; i < 300; i++) d[y * B + x + i] = 0.6; }
  assert.ok(anLinien(d, B, H).guete < 0.6);
  assert.ok(anLinien(new Float32Array(B * H), B, H).guete < 0.3);
});
