import { test } from 'node:test';
import assert from 'node:assert/strict';
import { abbildung, findeBlatt, flaeche, ordneEcken, seitenMass } from './blatt-erkennung.js';

const B = 270, H = 360;
const innen = (e, x, y) => e.every((p, i) => { const q = e[(i + 1) % 4]; return (q.x - p.x) * (y - p.y) - (q.y - p.y) * (x - p.x) >= 0; });
/** Bild mit Blatt: Tischfarbe, Papierfarbe, optional Zusatz je Punkt. */
function bild(ecken, { tisch = [120, 85, 60], papier = [244, 226, 222], extra } = {}) {
  const d = new Uint8ClampedArray(B * H * 4);
  let zufall = 7;
  for (let y = 0; y < H; y++) for (let x = 0; x < B; x++) {
    const i = (y * B + x) * 4;
    zufall = (zufall * 16807) % 2147483647;
    const rausch = zufall % 13 - 6;
    let f = ecken && innen(ecken, x + 0.5, y + 0.5) ? papier : tisch;
    f = extra?.(x, y, f) || f;
    for (let k = 0; k < 3; k++) d[i + k] = f[k] + rausch;
    d[i + 3] = 255;
  }
  return d;
}
const SCHRAEG = [{ x: 45, y: 40 }, { x: 215, y: 30 }, { x: 240, y: 310 }, { x: 28, y: 322 }];
const nah = (e, soll, tol = 4) => e && e.every((p, i) => Math.hypot(p.x - soll[i].x, p.y - soll[i].y) <= tol);

test('findet ein schräg liegendes Blatt auf Holz', () => {
  const e = findeBlatt(bild(SCHRAEG), B, H);
  assert.ok(nah(e, SCHRAEG), JSON.stringify(e));
});
test('Druck, Schrift und Schatten auf dem Blatt schneiden nichts ab', () => {
  const extra = (x, y, f) => {
    if (f[0] < 200) return null;
    if (x > 70 && x < 200 && y > 60 && y < 300 && y % 14 < 4 && x % 7 < 4) return [40, 40, 45];
    return y > 190 ? f.map((v) => v * 0.72) : null;
  };
  const e = findeBlatt(bild(SCHRAEG, { extra }), B, H);
  assert.ok(nah(e, SCHRAEG, 5), JSON.stringify(e));
});
test('umgeknickte Ecke wird ergänzt', () => {
  const e = findeBlatt(bild(SCHRAEG, { extra: (x, y, f) => (x + y > 520 ? [120, 85, 60] : f) }), B, H);
  assert.ok(nah(e, SCHRAEG, 8), JSON.stringify(e));
});
test('weißer Tisch, leeres Bild und kleiner Zettel: kein Blatt, statt falsch zuzuschneiden', () => {
  assert.equal(findeBlatt(bild(SCHRAEG, { tisch: [243, 226, 222] }), B, H), null);
  assert.equal(findeBlatt(bild(null), B, H), null);
  assert.equal(findeBlatt(bild([{ x: 100, y: 100 }, { x: 150, y: 100 }, { x: 150, y: 170 }, { x: 100, y: 170 }]), B, H), null);
});
test('rundes helles Ding ist kein Blatt', () => {
  assert.equal(findeBlatt(bild(null, { extra: (x, y) => (Math.hypot(x - 135, y - 180) < 110 ? [240, 240, 240] : null) }), B, H), null);
});
test('Ecken beginnen oben links und laufen im Uhrzeigersinn', () => {
  assert.deepEqual(ordneEcken([SCHRAEG[2], SCHRAEG[0], SCHRAEG[3], SCHRAEG[1]]), SCHRAEG);
  assert.equal(flaeche([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }]), 12);
});
test('Seitenmaß: fast DIN wird DIN, lange Kante höchstens 3000', () => {
  const m = seitenMass([{ x: 0, y: 0 }, { x: 2900, y: 0 }, { x: 2900, y: 4300 }, { x: 0, y: 4300 }]);
  assert.equal(m.hoehe, 3000);
  assert.equal(m.breite, Math.round(3000 / Math.SQRT2));
});
test('Abbildung trifft alle vier Ecken', () => {
  const m = abbildung(SCHRAEG);
  [[0, 0], [1, 0], [1, 1], [0, 1]].forEach(([u, v], i) => {
    const w = m.g * u + m.h * v + 1;
    assert.ok(Math.abs((m.a * u + m.b * v + m.c) / w - SCHRAEG[i].x) < 1e-6);
    assert.ok(Math.abs((m.d * u + m.e * v + m.f) / w - SCHRAEG[i].y) < 1e-6);
  });
});

test('Tisch fast so hell wie das Blatt an einer Seite: Der Rand läuft nicht auf den Tisch aus', () => {
  // Licht von oben: Dort ist der Tisch so hell wie weiter unten das Papier.
  const extra = (x, y, f) => f.map((v) => v * (1.05 - 0.55 * y / H));
  const e = findeBlatt(bild(SCHRAEG, { tisch: [172, 150, 142], extra }), B, H);
  assert.ok(nah(e, SCHRAEG, 6), JSON.stringify(e));
});
