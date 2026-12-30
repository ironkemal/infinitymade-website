// @ts-nocheck
import test from 'node:test';
import assert from 'node:assert/strict';
import { istKreuz, KAESTCHEN, kreuzeAuswerten, messeKaestchen, N } from './rezept-kreuze.js';

/** Kästchen malen: Rahmen (Kante 40), Kreuz in Prozent der Kante, Lage und Kippung. */
function male({ kreuz = false, dx = 0, dy = 0, k = 0, papier = 200, tinte = 90, rahmen = true, nachbar = false } = {}) {
  const g = new Float32Array(N * N).fill(papier), s = 40, x0 = 16 + dx, y0 = 16 + dy;
  const punkt = (x, y) => { for (const a of [0, 1]) for (const b of [0, 1]) { const i = Math.round(x) + a, j = Math.round(y) + b; if (i >= 0 && j >= 0 && i < N && j < N) g[j * N + i] = tinte; } };
  for (let i = 0; i <= s; i += 0.5) {
    const n = (k * i) / s;
    if (rahmen) { punkt(x0 + i, y0 + n); punkt(x0 + i - k, y0 + s + n); punkt(x0 - n, y0 + i); punkt(x0 + s - n, y0 + i + k); }
    if (kreuz && i > 9 && i < 31) { punkt(x0 + i, y0 + i); punkt(x0 + s - i, y0 + i); }
    if (nachbar) punkt(x0 + i, y0 + s + 12);
  }
  return g;
}

test('Kreuz und leeres Kästchen, auch verschoben, gekippt und blass', () => {
  for (const lage of [{}, { dx: 6, dy: -7 }, { k: 4 }, { tinte: 150 }, { nachbar: true }]) {
    assert.equal(istKreuz(messeKaestchen(male({ ...lage, kreuz: true }))), true, JSON.stringify(lage));
    assert.equal(istKreuz(messeKaestchen(male(lage))), false, JSON.stringify(lage));
  }
});

test('Ohne Rahmen ist nichts gesagt, auch nicht „leer“', () => {
  assert.equal(istKreuz(messeKaestchen(male({ rahmen: false }))), null);
  assert.equal(istKreuz(messeKaestchen(male({ rahmen: false, kreuz: true }))), null);
});

const leer = (gruppe) => Object.fromEntries(Object.keys(KAESTCHEN[gruppe]).map((n) => [n, false]));
test('Eine Gruppe zählt nur ganz: unklar oder doppelt bleibt leer', () => {
  assert.deepEqual(kreuzeAuswerten({ bereich: { ...leer('bereich'), podo: true }, leit: { ...leer('leit'), a: true, c: true }, hausbesuch: { ja: false, nein: true } }),
    { therapiebereich: 'podo', leitsymptomatik: '1010', hausbesuch: false });
  assert.deepEqual(kreuzeAuswerten({ bereich: { ...leer('bereich'), podo: true, ergo: null }, leit: { ...leer('leit'), a: true, b: null }, hausbesuch: { ja: true, nein: true } }), {});
  assert.deepEqual(kreuzeAuswerten({ bereich: { ...leer('bereich'), podo: true, ergo: true }, leit: leer('leit') }), {});
  assert.deepEqual(kreuzeAuswerten({ leit: { ...leer('leit'), c: true, d: null } }), { leitsymptomatik: '0010' });
  assert.deepEqual(kreuzeAuswerten({ leit: { ...leer('leit'), d: null } }), {});
});
