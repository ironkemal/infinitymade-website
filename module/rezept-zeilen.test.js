import test from 'node:test';
import assert from 'node:assert/strict';
import { ERLAUBT, ZEILENHOEHE, alsZeilentext, kaesten, woerterAus, zeileAlsEingabe } from './rezept-zeilen.js';

/** Karte mit gefüllten Flächen: [links, oben, rechts, unten, Wert]. */
function karte(b, h, flaechen) {
  const k = new Float32Array(b * h);
  for (const [l, o, r, u, w] of flaechen) for (let y = o; y <= u; y++) for (let x = l; x <= r; x++) k[y * b + x] = w;
  return k;
}

test('Zwei Textflächen ergeben zwei Kästen, ein Fleck und eine schwache Fläche keinen', () => {
  const aus = kaesten(karte(100, 60, [[10, 10, 49, 17, 0.9], [60, 40, 89, 47, 0.9], [2, 2, 3, 3, 0.9], [10, 40, 40, 47, 0.3]]), 100, 60);
  assert.equal(aus.length, 2);
  assert.ok(Math.abs(aus[0].cx - 30) < 1 && Math.abs(aus[0].cy - 14) < 1 && Math.abs(aus[0].w) < 0.01);
  // Das Netz sieht nur den Kern der Schrift: Der Kasten ist größer als die Fläche.
  assert.ok(aus[0].b > 40 && aus[0].h > 8);
});

test('Eine schräge Zeile behält ihren Winkel, eine einzelne Ziffer liegt waagerecht', () => {
  const k = new Float32Array(200 * 100);
  for (let x = 20; x < 180; x++) for (let d = 0; d < 8; d++) k[(20 + Math.round(x * 0.2) + d) * 200 + x] = 0.9;
  const [schraeg] = kaesten(k, 200, 100);
  assert.ok(Math.abs(schraeg.w - Math.atan(0.2)) < 0.02);
  assert.equal(kaesten(karte(40, 40, [[10, 10, 18, 21, 0.9]]), 40, 40)[0].w, 0);
});

test('Ausschnitt einer Zeile: feste Höhe, Weiß wird 1 und Schwarz -1', () => {
  const rgba = new Uint8ClampedArray(4 * 96 * 48).fill(255);
  for (let y = 0; y < 48; y++) for (let x = 48; x < 96; x++) rgba.fill(0, 4 * (y * 96 + x), 4 * (y * 96 + x) + 3);
  const { daten, breite } = zeileAlsEingabe(rgba, 96, 48, { cx: 48, cy: 24, b: 96, h: 48, w: 0 });
  assert.equal(breite, 96);
  assert.equal(daten.length, 3 * ZEILENHOEHE * 96);
  assert.ok(Math.abs(daten[24 * 96 + 10] - 1) < 1e-6 && Math.abs(daten[24 * 96 + 85] + 1) < 1e-6);
});

test('Wiederholte Zeichen zählen einmal, ein Leerschritt trennt Doppelbuchstaben, Leerzeichen trennt Wörter', () => {
  const alphabet = [{ i: 1, z: 'A' }, { i: 2, z: 'l' }, { i: 3, z: ' ' }], folge = [1, 1, 0, 2, 0, 2, 3, 1], p = new Float32Array(folge.length * 5);
  folge.forEach((i, t) => { p[t * 5 + i] = 0.9; });
  p[4] = 0.95; // Klasse 4 ist nicht erlaubt (etwa ein chinesisches Zeichen) und darf nicht gewinnen.
  const w = woerterAus(p, folge.length, 5, alphabet, { cx: 100, cy: 20, b: 160, h: 30, w: 0 });
  assert.deepEqual(w.map((x) => x.text), ['All', 'A']);
  assert.ok(w[0].rect.right < w[1].rect.left && w[0].rect.left >= 20 && w[1].rect.right <= 180);
});

test('Zeilentext ordnet nach Höhe und dann von links', () => {
  const w = (text, left, top) => ({ text, confidence: 1, rect: { left, top, right: left + 10, bottom: top + 10 } });
  assert.equal(alsZeilentext([w('c', 0, 40), w('b', 50, 2), w('a', 0, 0)]), 'a b\nc');
});

test('Deutsche Schrift ist erlaubt, fremde nicht', () => {
  assert.ok([...'Äöüß é-9/§€'].every((z) => ERLAUBT.test(z)));
  assert.ok(![...'医あЖ'].some((z) => ERLAUBT.test(z)));
});
