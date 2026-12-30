import test from 'node:test';
import assert from 'node:assert/strict';
import { alsSeite, FELDER, flecken, legeVorlage, SCHILDER, verbinde } from './rezept-vordruck.js';
import { alsDatum, alsKvnr, felderAus, vereinige } from './rezept-felder.js';

const wort = (text, left, top, right, bottom, confidence = 0.95) => ({ text, confidence, rect: { left, top, right, bottom } });
/** Foto eines schief liegenden Blatts: Beschriftungen an ihrem Platz, um `m` verschoben, gestreckt und gedreht. */
const foto = (m, wahl = () => true) => ({ width: 1500, height: 2100, woerter: SCHILDER.filter(wahl).map(([, text, x, y]) => {
  const u = (m[0][0] * x + m[0][1] * y + m[0][2]) * 1500, v = (m[1][0] * x + m[1][1] * y + m[1][2]) * 2100;
  return wort(text, u, v - 9, u + text.length * 9, v + 9);
}) });

test('Vorlage: findet den Vordruck auch schief und verschoben', () => {
  const m = [[0.9, 0.03, 0.04], [-0.02, 0.88, 0.06]], lage = legeVorlage(foto(m));
  assert.ok(lage && lage.treffer >= 20);
  const p = lage.bild(0.3, 0.2);
  assert.ok(Math.abs(p.x - (0.27 + 0.006 + 0.04)) < 0.004 && Math.abs(p.y - (-0.006 + 0.176 + 0.06)) < 0.004, JSON.stringify(p));
});

test('Vorlage: zu wenig oder nur oben Erkanntes ist kein Vordruck', () => {
  const m = [[1, 0, 0], [0, 1, 0]];
  assert.equal(legeVorlage(foto(m, (_, i) => i < 4)), null);
  assert.equal(legeVorlage(foto(m, ([, , , y]) => y < 0.18)), null);
  assert.equal(legeVorlage({ woerter: [], width: 1500, height: 2100 }), null);
});

test('Zerrissene Nummern werden verbunden, getrennte Felder nicht', () => {
  assert.deepEqual(verbinde([wort('3.75', 153, 0, 210, 30), wort('08.0', 90, 0, 150, 30)]).map((w) => w.text), ['08.03.75']);
  assert.equal(verbinde([wort('104212059', 0, 0, 200, 30), wort('A123456780', 260, 0, 460, 30)]).length, 2);
  assert.equal(verbinde([wort('12', 0, 0, 30, 30), wort('34', 0, 40, 30, 70)]).length, 2);
});

test('An der Schnittkante zählt eine Nummer nur schwach, ein Name voll', () => {
  const stuecke = [{ x: 0.05, y: 0.274, b: 360, h: 150, o: 26 }];
  const { woerter } = alsSeite({ woerter: [wort('F11.74', 27, 60, 120, 90), wort('Müller', 27, 60, 120, 90), wort('E11.74', 60, 100, 160, 130)], width: 412, height: 202, text: '' }, stuecke);
  const s = Object.fromEntries(woerter.map((w) => [w.text, w.confidence]));
  assert.equal(s['F11.74'], 0.4); assert.equal(s['Müller'], 0.95); assert.equal(s['E11.74'], 0.95);
});

test('Flecken: zusammenhängend und mit Maß', () => {
  const b = 10, h = 6, d = new Uint8ClampedArray(b * h * 4).fill(255);
  for (const [x, y] of [[1, 1], [2, 1], [2, 2], [7, 4]]) d[4 * (y * b + x)] = 0;
  assert.deepEqual(flecken(d, b, h), [{ l: 1, r: 2, o: 1, u: 2, n: 3 }, { l: 7, r: 7, o: 4, u: 4, n: 1 }]);
});

test('Prüfziffern: Linie neben der Nummer fällt weg, Falsches bleibt leer', () => {
  assert.equal(alsKvnr('A123456780')?.wert, 'A123456780');
  assert.equal(alsKvnr('|A1234567801')?.wert, 'A123456780');
  assert.equal(alsKvnr('A123456781'), null);
  assert.equal(alsKvnr('123456780'), null);
});

test('Datum: mit Strich davor oder fehlendem Punkt, sonst nichts', () => {
  const heute = new Date('2026-12-30T12:00:00');
  assert.deepEqual(alsDatum('07.10.26', heute), { iso: '2026-10-07', genau: true });
  assert.equal(alsDatum('|0710.26', heute)?.iso, '2026-10-07');
  assert.equal(alsDatum('123456', heute), null);
  assert.equal(alsDatum('99.99.26', heute), null);
});

test('Ausschnitte liegen im Blatt; der leere Vordruck liefert keine Angaben', () => {
  for (const [l, o, r, u] of [...FELDER.eng, ...FELDER.weit, ...FELDER.ik]) assert.ok(l >= 0 && r <= 1 && o >= 0 && u <= 1 && l < r && o < u);
  const f = felderAus(alsSeite({ woerter: [], width: 1, height: 1, text: '' }, []));
  assert.deepEqual(Object.keys(f).filter((k) => !k.startsWith('_')), []);
});

test('Name und Nummern: bei vielen Lesungen müssen es zwei gleich sehen', () => {
  const rest = { plz: { wert: '53721', sicher: 0.9 }, city: { wert: 'Siegburg', sicher: 0.9 }, icd10: { wert: 'E11.74', sicher: 0.9 } };
  const einer = [{ ...rest, last_name: { wert: 'Mulier', sicher: 0.95 } }, { ...rest, bsnr: { wert: '1', sicher: 0.9 } }, { ...rest, bsnr: { wert: '1', sicher: 0.9 } }, { ...rest, lanr: { wert: '2', sicher: 0.9 } }];
  const v = vereinige(einer);
  assert.equal(v.last_name, undefined); assert.equal(v.lanr, undefined); assert.equal(v.bsnr, '1'); assert.equal(v.icd10, 'E11.74');
  assert.equal(vereinige(einer.slice(0, 2)).last_name, 'Mulier');
});

test('aufVorlage: Wörter landen auf dem Platz der Vorlage, Beschriftungen stehen auch ungelesen da', async () => {
  const { aufVorlage } = await import('./rezept-vordruck.js');
  // Blatt um 5 % verschoben und leicht gedreht aufgenommen.
  const linear = [[0.9, 0.02], [-0.02, 0.9]], bild = (x, y) => ({ x: 0.05 + 0.9 * x + 0.02 * y, y: 0.06 - 0.02 * x + 0.9 * y });
  const p = bild(0.2, 0.3), q = bild(0.3, 0.3), B = 1000, H = 1400;
  const wort = { text: 'E11.74', confidence: 0.9, rect: { left: p.x * B, right: q.x * B, top: p.y * H - 10, bottom: p.y * H + 10 } };
  const s = aufVorlage({ text: 'E11.74', woerter: [wort], width: B, height: H }, { linear, bild });
  const da = s.woerter.find((w) => w.text === 'E11.74');
  assert.ok(Math.abs(da.rect.left / s.width - 0.2) < 0.01 && Math.abs((da.rect.top + da.rect.bottom) / 2 / s.height - 0.3) < 0.01);
  assert.ok(s.woerter.length > 20);
});
