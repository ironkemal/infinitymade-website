// Zulässige Menge je Verordnung (plan-gkv302.md 13.1, 18.1 e, 22.2, 24): eine Funktion für
// Planung, Serie, Abschluss, Zuzahlung und Kassendatei. Gespeichert bleibt, was verordnet ist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { zulaessigeMenge, verteileMenge, aufteilungErlaubt, bereichsRegeln } from '../katalogRules.js';
import { getDiagnosegruppe, lookupLhbBvb, diagnosegruppen } from '../catalog.js';

const AUSGESTELLT = '2026-12-14';
/** @param {Record<string, any>} vo */
const menge = (vo) => zulaessigeMenge(
  /** @type {any} */ ({ ausstellungsdatum: AUSGESTELLT, patient_geburtsdatum: '1960-01-01', icd10: 'R47.8', ...vo }),
  getDiagnosegruppe(vo.diagnosegruppe), lookupLhbBvb(vo.icd10 || 'R47.8', AUSGESTELLT));

// Höchstmengen aus HeilM-RL, Katalog Teil III, abgeschrieben (nicht aus der Datei erzeugt).
const HOECHSTMENGE = { ST1: 10, ST2: 10, ST3: 10, ST4: 10, SP1: 10, SP2: 10, SP3: 10, SP4: 20, SP5: 20, SP6: 20, RE1: 10, RE2: 10, SF: 10, SC: 10 };

test('alle 14 Gruppen sind abgedeckt', () => {
  assert.deepEqual(Object.keys(diagnosegruppen.logo).filter(k => !k.startsWith('_')).sort(), Object.keys(HOECHSTMENGE).sort());
});

for (const [dg, max] of Object.entries(HOECHSTMENGE)) {
  test(`${dg}: ${max - 1}, ${max} und ${max + 1} Einheiten`, () => {
    for (const anzahl of [max - 1, max, max + 1]) {
      const m = menge({ diagnosegruppe: dg, anzahl_einheiten: anzahl, frequenz: '1x wöchentlich' });
      assert.equal(m.verordnet, anzahl);
      assert.equal(m.zulaessig, Math.min(anzahl, max));
      assert.equal(m.ueber, anzahl > max);
      assert.equal(m.lhb, false);
    }
  });
}

/** Listendiagnose I69.3 mit SP5: 12 × höchste verordnete Frequenz, ohne Untergrenze. @type {[string, number, number][]} */
const LHB = [
  ['2x pro Woche', 24, 24], ['2x pro Woche', 25, 24], ['1x pro Woche', 20, 12], ['1-3x wöchentlich', 40, 36],
  ['alle 2 Wochen', 10, 6], ['14-tägig', 10, 6], ['täglich', 60, 60], ['täglich', 61, 60],
  ['', 36, 36], ['', 40, 36], ['nach Bedarf', 20, 20], ['nach Bedarf', 30, 20], ['täglich 2x pro Woche', 30, 20],
];
for (const [frequenz, anzahl, soll] of LHB) {
  test(`I69.3 SP5, ${anzahl} Einheiten, „${frequenz}“ → ${soll}`, () => {
    const m = menge({ icd10: 'I69.3', diagnosegruppe: 'SP5', anzahl_einheiten: anzahl, frequenz });
    assert.equal(m.zulaessig, soll);
    assert.equal(m.ueber, anzahl > soll);
    assert.equal(m.lhb, true);
  });
}

test('Listendiagnose mit fremder Diagnosegruppe: normale Höchstmenge', () => {
  const m = menge({ icd10: 'I69.3', diagnosegruppe: 'SP1', anzahl_einheiten: 24, frequenz: '2x pro Woche' });
  assert.deepEqual([m.zulaessig, m.lhb], [10, false]);
});

test('Doppelbehandlung erhöht die Menge nicht', () => {
  assert.equal(menge({ diagnosegruppe: 'SP1', anzahl_einheiten: 14, doppelbehandlung: true }).zulaessig, 10);
});

test('mehrere Zeilen zählen zusammen', () => {
  const m = menge({ diagnosegruppe: 'SP1', anzahl_einheiten: 6, heilmittel_items: [{ einheiten: 6 }, { einheiten: 8 }] });
  assert.deepEqual([m.verordnet, m.zulaessig, m.zeilen], [14, 10, [4, 6]]);
});

test('unbekannte Diagnosegruppe: kein geratener Deckel', () => {
  const m = menge({ diagnosegruppe: 'XX9', anzahl_einheiten: 14 });
  assert.deepEqual([m.zulaessig, m.ueber, m.grenze], [14, false, null]);
});

test('Aufteilung: abrunden, Rest nach größtem Nachkommaanteil, Gleichstand erste Zeile', () => {
  assert.deepEqual(verteileMenge([6, 8], 10), [4, 6]);
  assert.deepEqual(verteileMenge([7, 7], 9), [5, 4]);
  assert.deepEqual(verteileMenge([10, 10, 10], 20), [7, 7, 6]);
  assert.deepEqual(verteileMenge([1, 13], 10), [1, 9]);
  assert.deepEqual(verteileMenge([6, 4], 10), [6, 4]);
  assert.deepEqual(verteileMenge([3, 2], 10), [3, 2]);
});

test('Aufteilung: nur ab- oder aufgerundet wählbar', () => {
  assert.equal(aufteilungErlaubt([6, 8], 10, [4, 6]), true);
  assert.equal(aufteilungErlaubt([6, 8], 10, [5, 5]), true);
  assert.equal(aufteilungErlaubt([6, 8], 10, [6, 4]), false);
  assert.equal(aufteilungErlaubt([6, 8], 10, [5, 6]), false);
  assert.equal(aufteilungErlaubt([6, 8], 10, [4]), false);
  assert.equal(aufteilungErlaubt([6, 8], 10, ['5', 5]), false);
  assert.equal(aufteilungErlaubt([6, 8], 10, null), false);
});

test('jede Aufteilung: Summe gleich Deckel, je Zeile nie über der Verordnung', () => {
  for (let a = 1; a <= 20; a++) for (let b = 1; b <= 20; b++) for (const max of [6, 10, 20]) {
    const v = verteileMenge([a, b], max);
    assert.equal(v[0] + v[1], Math.min(a + b, max));
    assert.ok(v[0] <= a && v[1] <= b);
    assert.equal(aufteilungErlaubt([a, b], max, v), true);
  }
});

test('Schalter je Fachbereich: Logopädie ganz, Ergotherapie nur Mengendeckel und Bestätigung', () => {
  assert.deepEqual(
    Object.values(bereichsRegeln('logopaedie')), [true, true, true, true, true]);
  assert.deepEqual(Object.values(bereichsRegeln('ergotherapie')), [true, true, false, false, false]);
  for (const sektor of ['physiotherapy', 'podologie', 'praxis', '', null]) {
    const r = bereichsRegeln(sektor);
    assert.deepEqual(Object.values(r), [false, false, false, false, false], String(sektor));
  }
});
