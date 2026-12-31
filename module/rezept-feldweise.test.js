// @ts-nocheck
import test from 'node:test';
import assert from 'node:assert/strict';
import { arztAus, arztzeileAus, BREITE, leitzeile, mitLuecken, ohneStrich, fundeAus, kreuzeIn, schriftOhneVordruck, woerterIn, zeilenIn, zuzahlungAus } from './rezept-feldweise.js';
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
  assert.equal(s('Dr. Eva Beispiel u', 'Tel. 02241 1'), 'Dr. Eva Beispiel');
  assert.equal(s('Dr. Eva Beispiel wlm', 'Musterweg 1'), 'Dr. Eva Beispiel', 'Rest der Unterschrift');
  assert.equal(s('MVZ-MUSTER am Markt', 'Eva Beispiel', 'FA für Allgemeinmedizin'), 'Eva Beispiel');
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

/** Seite mit Kästchenrahmen; `kreuz` und `balken` malen in Einheiten der Vorlage. */
function seite() {
  const F = BREITE / 631.5, n = BREITE * Math.round(BREITE * 883.6 / 631.5), k = new Float32Array(n), druck = new Float32Array(n);
  const pixel = (feld, x, y, wert) => { const i = Math.round((x + 5.5) * F), j = Math.round((y + 5.3) * F); for (const a of [0, 1, 2]) for (const b of [0, 1, 2]) feld[(j + b) * BREITE + i + a] = wert; };
  for (const [x, y] of [[393, 54], [393, 82], [393, 109], [393, 136], [393, 163], [305, 299], [349, 299], [393, 299], [578, 299], [262, 571], [316.5, 571], [33, 607], [33, 571]]) {
    for (let i = 0; i <= 22; i += 0.3) { if (i <= 21) { pixel(druck, x + i, y, 0.4); pixel(druck, x + i, y + 22, 0.4); } pixel(druck, x, y + i, 0.4); pixel(druck, x + 21, y + i, 0.4); }
  }
  const kreuz = (mx, my) => { for (let i = -5; i <= 5; i += 0.2) { pixel(k, mx + i, my + i, 0.8); pixel(k, mx - i, my + i, 0.8); } };
  const balken = (x, y) => { for (let i = 0; i <= 9; i += 0.3) pixel(k, x, y - i, 0.8); for (let i = 0; i <= 5; i += 0.3) { pixel(k, x + i, y, 0.8); pixel(k, x + i, y - 9, 0.8); } };
  return { k, druck, kreuz, balken };
}

test('Verrutschter Druck: Kreuze neben der Mitte gehören zum richtigen Kästchen', () => {
  for (const [dx, dy] of [[0, 0], [11, 6], [-12, -8], [9, 11]]) {
    const s = seite(); for (const [x, y] of [[403.5, 93], [359.5, 310], [327, 582], [43.5, 582]]) s.kreuz(x + dx, y + dy);
    const r = kreuzeIn(s.k, BREITE, s.druck);
    assert.deepEqual(r.bereich, { physio: false, podo: true, stimme: false, ergo: false, ernaehrung: false }, `${dx},${dy}`);
    assert.deepEqual(r.leit, { a: false, b: true, c: false, d: false }); assert.deepEqual(r.hausbesuch, { ja: false, nein: true }); assert.equal(r.bericht.ja, true); assert.equal(r.dringend.ja, false);
  }
});

test('Ein einzelnes Kreuz genau zwischen zwei Kästchen gehört keinem', () => {
  const s = seite(); s.kreuz(403.5, 79);
  const { physio, podo } = kreuzeIn(s.k, BREITE, s.druck).bereich;
  assert.ok(physio !== true && podo !== true);
});

test('Das Kreuz bei der Zuzahlung wird nicht Teil des Namens', () => {
  const zeilen = [37, 76, 90, 104, 118], schreibe = (s) => { for (const y of zeilen) for (let i = 0; i < 7; i++) s.balken(38 + i * 8, y); };
  for (const [y, name] of [[26.5, 'frei'], [70, 'pflicht']]) {
    const s = seite(); schreibe(s); const ohne = s.k.slice(); s.kreuz(24, y);
    assert.deepEqual(zuzahlungAus(s.k, BREITE), { [name]: true }); assert.deepEqual(s.k, ohne, 'nur das Kreuz ist weg');
  }
  const leer = seite(); schreibe(leer); assert.deepEqual(zuzahlungAus(leer.k, BREITE), {});
});

test('Zuzahlung und Text der Leitsymptomatik', async () => {
  const v = async (zeilen, zuzahlung) => vereinige(await fundeAus({ zeilen, mengen: [], farbig: true, zuzahlung }, orte, heute));
  assert.equal((await v([], { pflicht: true })).zuzahlung, 'pflicht'); assert.equal((await v([], { frei: true })).zuzahlung, 'frei');
  assert.equal((await v([], { frei: true, pflicht: true })).zuzahlung, undefined);
  assert.equal((await v([z('leit', 354, 'Schädigung der Bewegungs-'), z('leit', 366, 'segmentfunktionen')])).pat_leitsymptomatik, 'Schädigung der Bewegungssegmentfunktionen');
  assert.equal((await v([z('leit', 354, 'Schmerzen', 'Schmerzcn', 0.6)])).pat_leitsymptomatik, undefined, 'Halbgelesenes bleibt weg');
  assert.equal((await v([z('leit', 344, 'Leitsymptomatik (als Freitext angeben)')])).pat_leitsymptomatik, undefined, 'Beschriftung');
});

/** Buchstaben als Balken. @param {[number, number][]} orte x und y in Einheiten */
function balken(orte) {
  const F = BREITE / 631.5, k = new Float32Array(BREITE * Math.round(BREITE * 883.6 / 631.5));
  for (const [x, y] of orte) for (let j = Math.round((y + 5.3) * F); j < (y + 14.3) * F; j++) for (let i = Math.round((x + 5.5) * F); i < (x + 10) * F; i++) k[j * BREITE + i] = 0.9;
  return k;
}

test('Eine gewölbte Zeile wird nur einmal ausgeschnitten, zwei Zeilen bleiben zwei', () => {
  // Vorn und hinten auf einer Höhe, dazwischen abwechselnd um fast eine halbe Schrifthöhe versetzt.
  const eine = Array.from({ length: 24 }, (_, i) => [30 + 6 * i, 350 + (i % 2 ? 4.6 : 0)]);
  assert.equal(zeilenIn(balken(eine), BREITE, [3, 332, 606, 408]).length, 1);
  const zwei = [0, 15].flatMap((d) => Array.from({ length: 24 }, (_, i) => [30 + 6 * i, 350 + d]));
  assert.equal(zeilenIn(balken(zwei), BREITE, [3, 332, 606, 408]).length, 2);
});

test('Wörter trennt der größere Abstand, auch wenn der Leser die Leerzeichen übergeht', () => {
  let x = 30; const orte = []; for (const n of [12, 10, 3, 7]) { for (let i = 0; i < n; i++, x += 5.6) orte.push([x, 350]); x += 3.4; }
  const [zeile] = zeilenIn(balken(orte), BREITE, [3, 332, 606, 408]);
  assert.equal(woerterIn(zeile).length, 4);
});

test('Farbsaum neben roten Linien ist keine Schrift', () => {
  const b = 400, h = 400, d = new Uint8ClampedArray(4 * b * h).fill(235);
  const setze = (x, f) => { for (let y = 100; y < 300; y++) for (let i = x; i < x + 3; i++) d.set(f, 4 * (y * b + i)); };
  setze(100, [150, 228, 228]); setze(200, [40, 40, 45]);
  const { k } = schriftOhneVordruck(d, b, h);
  // Ohne erkannten roten Vordruck gilt die Dunkelheit selbst: Der Saum ist auch dann blass, die Schrift voll.
  assert.ok(k[200 * b + 101] < 0.2); assert.ok(k[200 * b + 201] > 0.6);
});

test('Widersprechen sich zwei Lesungen des Namens, entscheidet die dritte', async () => {
  const strittig = z('kopf', 67, 'Beispiel', 'Bcispicl'), zeilen = KOPF.map((x) => (x.y === 67 ? strittig : x));
  assert.equal((await lies(zeilen)).last_name, undefined);
  strittig.lesungen.push({ text: 'Beispiel', sicher: 0.95, woerter: [] });
  assert.equal((await lies(zeilen)).last_name, 'Beispiel');
  // Ein Rest der Beschriftung hängt sich als Buchstabe an: Die saubere Lesung gilt.
  assert.equal((await lies(KOPF.map((x) => (x.y === 67 ? z('kopf', 67, 'Beispiel', 'Beispiela') : x)))).last_name, 'Beispiel');
});

test('Buchstabe hinter der Diagnosegruppe gehört zur Leitsymptomatik', async () => {
  const lies = async (text) => (await fundeAus({ farbig: true, mengen: [], zeilen: [{ feld: 'dg', y: 312, x: 90, h: 9, lesungen: [{ text, sicher: 0.95 }, { text, sicher: 0.95 }] }] }, async () => ''))[0];
  for (const [text, gruppe, buchstabe] of [['WSa', 'WS', 'a'], ['EX b', 'EX', 'b'], ['SO3c', 'SO3', 'c'], ['WS', 'WS', undefined], ['SAS', 'SAS', undefined], ['WS1', undefined, undefined]]) {
    const f = await lies(text); assert.equal(f.diagnosegruppe?.wert, gruppe, text); assert.equal(f.leitbuchstabe?.wert, buchstabe, text);
  }
});

test('Prüfzeichen steht auch im mehrzeiligen Feld nur einmal', async () => {
  const { readFileSync } = await import('node:fs'), css = readFileSync(new URL('../design/formulare.css', import.meta.url), 'utf8');
  assert.match(css, /:is\(input, select, textarea\)\[data-rz-marke\] \{\s*background-repeat: no-repeat/);
});

test('Arztzeile: mitgelesene Spaltenstriche und fehlende Lücken', async () => {
  const L = '123456601';   // Prüfziffer an siebter Stelle stimmt
  assert.deepEqual(arztzeileAus(`271234500 ${L} 30.12.26`, heute), { bsnr: '271234500', lanr: L });
  assert.deepEqual(arztzeileAus(`271234500${L}30.12.26`, heute), { bsnr: '271234500', lanr: L });
  assert.deepEqual(arztzeileAus(`271234500|1${L} 30.12.2026`, heute), { bsnr: '271234500', lanr: L });
  assert.equal(arztzeileAus('271234500 123456701 30.12.26', heute), null, 'Prüfziffer falsch');
  assert.equal(arztzeileAus(`27123450 ${L} 30.12.26`, heute), null, 'eine Ziffer fehlt');
  assert.equal(ohneStrich('1271234500'), '271234500'); assert.equal(ohneStrich('1271234501'), '', 'Strich an beiden Enden möglich'); assert.equal(ohneStrich('2712345003'), '');
  const f = await lies([z('bsnr', 195, '2712345001'), z('lanr', 195, `1${L}`), z('datum', 195, '30.12.26')]);
  assert.equal(f.bsnr, '271234500'); assert.equal(f.lanr, L);
  const g = await lies([{ ...z('arztzeile', 195, ''), lesungen: [{ text: '', sicher: 0 }, { text: `271234500${L}30.12.26`, sicher: 1 }] }]);
  assert.equal(g.bsnr, '271234500'); assert.equal(g.lanr, L);
});

test('Leitsymptomatik: Wortlücken und erster Buchstabe aus der anderen Lesung', () => {
  assert.equal(mitLuecken('Schmerzenbeim Gehen', 'Schmerzen beim Gehen'), 'Schmerzen beim Gehen');
  assert.equal(mitLuecken('chmerzenbeimGehen', 'Schmerzcn beim Gehen'), 'chmerzen beim Gehen');
  assert.equal(mitLuecken('Schmerzen mit', 'Schmerzen m it'), 'Schmerzen mit', 'einzelner Buchstabe ist kein Wort');
  assert.equal(mitLuecken('Schmerzen beim Gehen', 'ganz anderer Text hier unten'), 'Schmerzen beim Gehen');
  const l = (a, b, luecken) => leitzeile({ lesungen: [{ text: a, sicher: 0.98 }, { text: b, sicher: 0.9 }], luecken }).text;
  assert.equal(l('chmerzenbeimGehen', 'chmerzenbeimGehen', 'chmerzen beim Gehen'), 'Schmerzen beim Gehen');
  assert.equal(l('luskelverkürzung', 'Muskelverkürzung'), 'luskelverkürzung', 'kein verlorener, sondern ein falscher Buchstabe');
  assert.equal(l('uskelverkürzung', 'Muskelverkürzung'), 'Muskelverkürzung');
});
