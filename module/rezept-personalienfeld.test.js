import test from 'node:test';
import assert from 'node:assert/strict';
import { ikAufPapier, kurzesDatum, liesPersonalienfeld } from './rezept-personalienfeld.js';
import { parseMuster13Text, werteSeiteAus } from './rezept-text-scan.js';

// Alle Angaben erfunden. Seite 1000 × 1400, Zeilenhöhe 20; Lage wie auf Muster 13.
const HEUTE = new Date('2026-12-30T12:00:00Z');
const orteZu = async (plz) => ({ 53721: ['Siegburg'], 50667: ['Köln'], 14467: ['Potsdam'] })[plz] || [];
/** @param {[number, number, string][]} zeilen links, oben, Text */
const woerter = (zeilen, confidence = 0.95) => zeilen.flatMap(([links, oben, text]) => {
  let x = links;
  return text.split(' ').map((t) => {
    const w = { text: t, confidence, rect: { left: x, right: x + t.length * 11, top: oben, bottom: oben + 20 } };
    x = w.rect.right + 8; return w;
  });
});
const FELD = [
  [60, 60, 'Krankenkasse bzw. Kostenträger'], [60, 85, 'Musterkasse'],
  [60, 120, 'Name, Vorname des Versicherten'], [480, 120, 'geb. am'],
  [60, 145, 'Beispiel'], [60, 170, 'Zoë'], [480, 170, '08.03.75'],
  [60, 195, 'Musterstr. 12a'], [60, 220, '53721 Siegburg'],
  [60, 260, 'Kostenträgerkennung'], [270, 260, 'Versicherten-Nr.'], [480, 260, 'Status'],
  [60, 285, '104212505'], [270, 285, 'A123456780'], [480, 285, '1000000'],
  [60, 325, 'Betriebsstätten-Nr.'], [270, 325, 'Arzt-Nr.'], [480, 325, 'Datum'],
  [60, 350, '123456789'], [270, 350, '987654321'], [480, 350, '07.10.26'],
];
const seite = (zeilen = FELD, confidence) => ({ woerter: woerter(zeilen, confidence), width: 1000, height: 1400 });
const ersetzt = (alt, neu) => FELD.map(([x, y, t]) => [x, y, t === alt ? neu : t]);
const lies = (zeilen, confidence) => liesPersonalienfeld(seite(zeilen, confidence), orteZu, HEUTE);

test('Anschrift, Name und Nummern aus dem Feld oben links', async () => {
  const { patient, arzt } = await lies(FELD);
  assert.deepEqual(patient, {
    plz: '53721', city: 'Siegburg', street: 'Musterstr. 12a', first_name: 'Zoë', last_name: 'Beispiel',
    versichertennummer: 'A123456780', krankenkasse_ik: '104212505', versichertenstatus: '1', geburtsdatum: '1975-03-08',
  });
  assert.deepEqual(arzt, { bsnr: '123456789', lanr: '987654321', ausstellungsdatum: '2026-10-07' });
});

test('Landeskennzeichen und ein Lesefehler im Ort: Der amtliche Name zählt', async () => {
  assert.equal((await lies(ersetzt('53721 Siegburg', 'D 53721 Siegburg'))).patient.city, 'Siegburg');
  assert.equal((await lies(ersetzt('53721 Siegburg', '53721 Slegburg'))).patient.city, 'Siegburg');
});

test('Lieber leer als falsch: unpassender Ort, unbekannte PLZ, falsche Prüfziffer, unsichere Schrift', async () => {
  for (const ort of ['53721 Hamburg', '99999 Siegburg']) {
    const { patient } = await lies(ersetzt('53721 Siegburg', ort));
    assert.equal(patient.plz, undefined); assert.equal(patient.street, undefined);
  }
  assert.equal((await lies(ersetzt('A123456780', 'A123456781'))).patient.versichertennummer, undefined);
  assert.deepEqual(await lies(FELD, 0.4), { patient: {}, arzt: {} });
  assert.equal((await lies(FELD, 0.7)).patient.first_name, undefined, 'Namen nur bei sicherer Schrift');
});

test('Der Arztstempel unten rechts ist keine Patientenanschrift', async () => {
  const stempel = [[600, 1100, 'Dr. Muster'], [600, 1125, 'Domweg 1'], [600, 1150, '50667 Köln']];
  assert.equal((await lies([...FELD, ...stempel])).patient.city, 'Siegburg');
  assert.equal((await lies(stempel)).patient.city, undefined);
});

test('Zwei Anschriften im Feld: keine wird geraten', async () => {
  assert.equal((await lies([...FELD, [60, 400, '14467 Potsdam']])).patient.plz, undefined);
});

test('Zu lange Straße bleibt leer, der Ort kommt trotzdem', async () => {
  const { patient } = await lies(ersetzt('Musterstr. 12a', 'Sehr-Lange-Beispielstraße-Nord 123'));
  assert.equal(patient.street, undefined); assert.equal(patient.city, 'Siegburg');
});

test('Zweistelliges Jahr: nie in der Zukunft', () => {
  assert.equal(kurzesDatum('07.10.26', HEUTE), '2026-10-07');
  assert.equal(kurzesDatum('08.03.75', HEUTE), '1975-03-08');
  assert.equal(kurzesDatum('08.03.1975', HEUTE), '1975-03-08');
  assert.equal(kurzesDatum('31.02.26', HEUTE), undefined);
});

test('Muster 13 mit TT.MM.JJ: Vor dem 30.12.2026 blieb das Datum leer', () => {
  const p = parseMuster13Text('Heilmittelverordnung · Muster 13\nVerordnetes Heilmittel\nDiagnosegruppe DF ICD-10 E11.74\nAusgestellt am 07.10.26');
  assert.equal(p.arzt.ausstellungsdatum, '2026-10-07');
});

test('Unlesbare Verordnung: Das Personalienfeld kommt trotzdem, die Verordnung bleibt null', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ orte: { 53721: 'Siegburg', 50667: 'Köln' } }));
  const { parsed, kopf } = await werteSeiteAus({ ...seite(), text: 'Heilmittelverordnung 13' });
  assert.equal(parsed, null); assert.equal(kopf.patient.city, 'Siegburg');
});

test('IK auf dem Papier nur mit Beschriftung und genau neun Ziffern', () => {
  assert.equal(ikAufPapier('IK des Leistungserbringers\n590000000'), '590000000');
  assert.equal(ikAufPapier('IK des Leistungserbringers\n5900000001'), '');
  assert.equal(ikAufPapier('Kostenträgerkennung 104212505'), '');
});

test('Randtext „Zuzahlungsfrei“ auf gleicher Höhe stört die Anschrift nicht', async () => {
  // So steht es auf dem echten Vordruck. Vorher begann die Zeile mit „pflicht“ und die Anschrift blieb leer.
  const rand = [[2, 197, 'frei'], [2, 222, 'pflicht']];
  const { patient } = await lies([...FELD, ...rand]);
  assert.equal(patient.street, 'Musterstr. 12a'); assert.equal(patient.city, 'Siegburg');
});

test('Nahaufnahme: Die Anschrift stammt ganz aus einer Lesung', async () => {
  const genau = { patient: { plz: '50667', city: 'Köln', street: 'Domweg 1' }, arzt: { lanr: '111111111' } };
  const { kopf } = await werteSeiteAus({ ...seite(ersetzt('Musterstr. 12a', '~~')), text: '' }, genau);
  assert.deepEqual([kopf.patient.plz, kopf.patient.city, kopf.patient.street], ['50667', 'Köln', 'Domweg 1']);
  assert.equal(kopf.arzt.lanr, '987654321');
});
