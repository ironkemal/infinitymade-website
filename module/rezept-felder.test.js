import test from 'node:test';
import assert from 'node:assert/strict';
import { alsKvnr, abstand, alsIcd, felderAus, ikStimmt, vereinige } from './rezept-felder.js';

// Alle Angaben erfunden. Seite 1000 × 1414, Lage wie auf Muster 13.
const HEUTE = new Date('2026-12-30T12:00:00Z');
const seite = (zeilen, confidence = 0.9) => ({ width: 1000, height: 1414, woerter: zeilen.flatMap(([links, oben, text]) => {
  let x = links;
  return text.split(' ').map((t) => { const w = { text: t, confidence, rect: { left: x, right: x + t.length * 9, top: oben, bottom: oben + 18 } }; x = w.rect.right + 7; return w; });
}) });
const BLATT = [
  [66, 70, 'Krankenkasse bzw. Kostenträger'], [66, 95, 'Musterkasse'], [66, 121, 'Name, Vorname des Versicherten'], [400, 121, 'geb. am'],
  [66, 147, 'Beispiel'], [66, 171, 'Zoë'], [380, 171, '08.03.75'], [66, 196, 'Musterstr. 12a'], [66, 220, '53721 Siegburg'],
  [66, 252, 'Kostenträgerkennung'], [220, 252, 'Versicherten-Nr.'], [400, 252, 'Status'], [66, 274, '104212059'], [220, 274, 'A123456780'], [400, 274, '1000000'],
  [66, 304, 'Betriebsstätten-Nr.'], [220, 304, 'Arzt-Nr.'], [390, 304, 'Datum'], [66, 326, '123456789'], [220, 326, '987654321'], [390, 326, '07.10.26'],
  [66, 398, 'Behandlungsrelevante Diagnose(n)'], [66, 417, 'ICD-10 - Code'], [66, 447, 'E11.74'],
  [66, 520, 'Diagnosegruppe'], [200, 520, 'DF'], [300, 520, 'Leitsymptomatik'],
  [66, 608, 'Heilmittel nach Maßgabe des Kataloges'], [713, 608, 'Behandlungseinheiten'], [66, 653, 'Hornhautabtragung'], [742, 653, '6'],
  [66, 762, 'Ergänzendes Heilmittel'], [66, 830, 'Therapiebericht'], [600, 830, 'Therapiefrequenz'], [800, 830, '1-2x wöchentlich'],
];
const werte = (zeilen, c) => Object.fromEntries(Object.entries(felderAus(seite(zeilen, c), HEUTE)).filter(([k]) => k[0] !== '_').map(([k, f]) => [k, f.wert]));
const ersetzt = (alt, neu) => BLATT.map(([x, y, t]) => [x, y, t === alt ? neu : t]);

test('Verordnung ohne Barcode: jedes gedruckte Feld kommt an seinen Platz', () => {
  assert.deepEqual(werte(BLATT), {
    icd10: 'E11.74', diagnosegruppe: 'DF', heilmittel: 'Hornhautabtragung', anzahl_einheiten: 6, frequenz: '1-2x wöchentlich',
    versichertennummer: 'A123456780', krankenkasse_ik: '104212059', bsnr: '123456789', lanr: '987654321', versichertenstatus: '1',
    geburtsdatum: '1975-03-08', ausstellungsdatum: '2026-10-07', last_name: 'Beispiel', first_name: 'Zoë',
  });
});

test('Ein unlesbares Feld nimmt die übrigen nicht mit', () => {
  const f = werte(ersetzt('E11.74', '~~').filter(([, , t]) => t !== 'DF' && t !== '6'));
  assert.deepEqual([f.icd10, f.diagnosegruppe, f.anzahl_einheiten, f.heilmittel, f.lanr], [undefined, undefined, undefined, 'Hornhautabtragung', '987654321']);
});

test('Falsche Prüfziffer, unbekannte Diagnosegruppe und Datum in der Zukunft bleiben leer', () => {
  assert.equal(werte(ersetzt('A123456780', 'A123456781')).versichertennummer, undefined);
  assert.equal(werte(ersetzt('104212059', '104212058')).krankenkasse_ik, undefined);
  assert.equal(werte(ersetzt('DF', 'DE')).diagnosegruppe, undefined);
  assert.equal(werte(ersetzt('07.10.26', '07.10.2027')).ausstellungsdatum, undefined);
});

test('Zwei Heilmittelzeilen werden gemeldet, nicht zugeordnet', () => {
  assert.equal(werte([...BLATT, [66, 690, 'Nagelbearbeitung'], [742, 690, '3']]).mehrere, true);
});

test('ICD-10: übliche Verwechslungen im Zahlenteil, aber kein Wort wird zum Kode', () => {
  assert.equal(alsIcd('E11.74'), 'E11.74'); assert.equal(alsIcd('EI1,74'), 'E11.74'); assert.equal(alsIcd('L6O.0'), 'L60.0');
  assert.equal(alsIcd('SOB'), ''); assert.equal(alsIcd('10'), '');
});

test('IK-Prüfziffer und Wortabstand', () => {
  assert.equal(ikStimmt('104212059'), true); assert.equal(ikStimmt('104212050'), false); assert.equal(ikStimmt('12'), false);
  assert.equal(abstand('diagnose', 'dlagnose'), 1); assert.equal(abstand('', 'abc'), 3);
});

test('Mehrere Lesungen: Mehrheit gilt, Umlaute gehen vor, Gleichstand bleibt leer, eine schwache allein zählt nicht', () => {
  const l = (wert, sicher = 0.9) => ({ k: { wert, sicher } });
  assert.equal(vereinige([l('DF'), l('NF'), l('DF')]).k, 'DF');
  assert.equal(vereinige([l('Muller', 0.95), l('Müller', 0.8)]).k, 'Müller');
  assert.equal(vereinige([l('6'), l('8')]).k, undefined);
  assert.equal(vereinige([l('6', 0.5)]).k, undefined);
});

test('Die Linie vor der Arzt-Nr. wird nie zur Versichertennummer', () => {
  // Alle Buchstaben, mit denen die Prüfziffer zufällig aufginge
  const falsch = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((b) => `${b}987654321`).filter((n) => alsKvnr(n));
  assert.ok(falsch.length > 0);
  for (const n of falsch) assert.equal(werte(ersetzt('A123456780', '~~').map(([x, y, t]) => [x, y, t === '987654321' ? n : t])).versichertennummer, undefined, n);
  for (let i = 0; i < 3000; i++) assert.equal(alsKvnr(`1${123456789 + i * 271}`), null);
  // Verrutscht in die richtige Zeile gelesen, aber gleich der Arzt-Nr. einer anderen Lesung
  assert.equal(vereinige([{ versichertennummer: { wert: falsch[0], sicher: 1 } }, { versichertennummer: { wert: falsch[0], sicher: 1 }, lanr: { wert: '987654321', sicher: 0.4 } }]).versichertennummer, undefined);
});

test('Frequenz: „alle 4-6 Wochen“ wird nie zu viermal je Woche', async () => {
  const { alsFrequenz } = await import('./rezept-felder.js');
  for (const [zeile, soll] of [['alle 4-6 Wochen', 'alle 4-6 Wochen'], ['alle 4 – 6 Wochen', 'alle 4-6 Wochen'], ['alle 2 Wo', 'alle 2 Wochen'],
    ['1-2x wöchentlich', '1-2x wöchentlich'], ['1-3', '1-3'], ['2x monatlich', '2x monatlich'], ['1x pro Woche', '1x wöchentlich'], ['1x tgl.', '1x täglich'],
    // Ohne „alle“ oder Einheit ist nicht zu entscheiden, was gemeint war.
    ['4-6 Wochen', ''], ['alle 4-6', ''], ['2', ''], ['nein', '']]) assert.equal(alsFrequenz(zeile), soll, zeile);
});
