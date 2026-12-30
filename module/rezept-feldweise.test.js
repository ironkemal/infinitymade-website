// @ts-nocheck
import test from 'node:test';
import assert from 'node:assert/strict';
import { arztAus, BREITE, fundeAus, kreuzeIn } from './rezept-feldweise.js';
import { vereinige } from './rezept-felder.js';

const orte = async (plz, ort) => ({ 53721: 'Siegburg', 73560: 'Böbingen an der Rems' })[plz] || '';
const z = (feld, y, text, zwei = text, sicher = 0.99) => ({ feld, y, x: 35, h: 9, lesungen: [{ text, sicher, woerter: [] }, { text: zwei, sicher, woerter: [] }] });
const m = (y, a, b = a) => ({ y, lesungen: [{ text: a, sicher: 1 }, { text: b, sicher: 1 }] });
const KOPF = [z('kopf', 32, 'Muster Krankenkasse'), z('kopf', 67, 'Beispiel'), z('kopf', 85, 'Erika'), z('kopf', 102, 'Musterweg 7 a'), z('kopf', 120, 'D 53721 Siegburg'), z('geb', 85, '04.05.61')];
const heute = new Date('2026-12-31');
const lies = async (zeilen, mengen = [], farbig = true) => vereinige(await fundeAus({ zeilen, mengen, farbig }, orte, heute));

test('Kasse, Name und Anschrift zählen von der Postleitzahl nach oben', async () => {
  const v = await lies(KOPF);
  assert.equal(v.krankenkasse, 'Muster Krankenkasse');
  assert.equal(v.last_name, 'Beispiel'); assert.equal(v.first_name, 'Erika');
  assert.equal(v.anschrift, 'Musterweg 7a|53721|Siegburg');
  assert.equal(v.geburtsdatum, '1961-05-04');
});

test('Name in einer Zeile, und ein kleines l am Anfang ist ein großes I', async () => {
  const v = await lies([z('kopf', 32, 'BKK Muster'), z('kopf', 70, 'Beispiel, lise'), z('kopf', 84, 'Musterweg 7'), z('kopf', 100, '53721 Siegburg')]);
  assert.equal(v.last_name, 'Beispiel'); assert.equal(v.first_name, 'Ilse');
});

test('Schwarzweißkopie: Beschriftungen und der Rahmen links sind keine Angaben', async () => {
  const v = await lies([z('kopf', 19, 'Krankenkasse bzw. Kostenträger'), z('kopf', 36, 'll Muster Kasse'), z('kopf', 60, 'Name, Vorname des Versicherten'), z('kopf', 83, 'lll Beispiel, Erika'),
    z('kopf', 102, 'Musterweg 7'), z('kopf', 120, 'll 53721 Siegburg')], [], false);
  assert.equal(v.krankenkasse, 'Muster Kasse'); assert.equal(v.last_name, 'Beispiel'); assert.equal(v.anschrift, 'Musterweg 7|53721|Siegburg');
});

test('Die Menge zählt nur, wenn beide Größen dreimal dieselbe Zahl zeigen', async () => {
  const hm = z('heilmittel', 446, 'Podologische Behandlung');
  assert.equal((await lies([hm], [m(446, '6 6 6', '666')])).anzahl_einheiten, 6);
  assert.equal((await lies([hm], [m(446, '12 12 12')])).anzahl_einheiten, 12);
  for (const [a, b] of [['6 6 6', '9 9 9'], ['6 6', '6 6'], ['668', '666']]) assert.equal((await lies([hm], [m(446, a, b)])).anzahl_einheiten, undefined, a);
  // Schmutz in einer anderen Zeile gehört nicht zum Heilmittel.
  assert.equal((await lies([hm], [m(446, '666'), m(488, '222')])).anzahl_einheiten, 6);
  assert.equal((await lies([hm], [m(488, '222')])).anzahl_einheiten, undefined);
  assert.equal((await lies([hm, z('heilmittel', 474, 'Zweites Heilmittel')], [m(446, '666'), m(474, '444')])).mehrere, true);
});

test('Arztname nur, wenn der Stempel genau einen nennt', () => {
  const s = (...t) => arztAus(t.map((text) => ({ text, sicher: 0.95 })));
  assert.equal(s('Dr. med. Eva Beispiel', 'Fachärztin für Orthopädie', 'Musterweg 1', '53721 Siegburg'), 'Dr. med. Eva Beispiel');
  assert.equal(s('Dr.med.Eva Beispiel', 'Tel. 02241 1'), 'Dr. med. Eva Beispiel');
  assert.equal(s('Eva Beispiel', 'Fachärztin für Innere Medizin'), 'Eva Beispiel');
  assert.equal(s('Dr. med. Eva Beispiel', 'Dr. med. Max Muster'), '');
  assert.equal(s('Praxis am Markt', 'Facharzt für Chirurgie'), '');
  assert.equal(s('Vertragsarztstempel / Unterschrift des Arztes'), '');
  assert.equal(arztAus([{ text: 'Dr. med. Eva Beispiel', sicher: 0.5 }]), '');
});

test('Kästchen werden auch um eine ganze Kästchenbreite verrutscht gefunden', () => {
  const F = BREITE / 631.5, H = Math.round(BREITE * 883.6 / 631.5);
  const alle = [[393, 54], [393, 82], [393, 109], [393, 136], [393, 163], [305, 299], [349, 299], [393, 299], [578, 299], [262, 571], [316.5, 571], [33, 607], [33, 571]];
  for (const dx of [0, -21]) {
    const druck = new Float32Array(BREITE * H), k = new Float32Array(BREITE * H);
    const pixel = (feld, x, y, wert) => { const i = Math.round((x + 5.5) * F), j = Math.round((y + 5.3) * F); for (const a of [0, 1, 2]) for (const b of [0, 1, 2]) feld[(j + b) * BREITE + i + a] = wert; };
    for (const [x0, y] of alle) { const x = y === 299 && x0 < 500 ? x0 + dx : x0; for (let i = 0; i <= 22; i += 0.3) { if (i <= 21) { pixel(druck, x + i, y, 0.4); pixel(druck, x + i, y + 22, 0.4); } pixel(druck, x, y + i, 0.4); pixel(druck, x + 21, y + i, 0.4); } }
    for (let i = 0; i <= 10; i += 0.2) { pixel(k, 349 + dx + 5 + i, 299 + 6 + i, 0.8); pixel(k, 349 + dx + 15 - i, 299 + 6 + i, 0.8); }
    assert.deepEqual(kreuzeIn(k, BREITE, druck).leit, { a: false, b: true, c: false, d: false }, `dx ${dx}`);
  }
  assert.equal(kreuzeIn(new Float32Array(BREITE * H), BREITE, new Float32Array(BREITE * H)).leit.a, null);
});
