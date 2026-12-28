// SN-Nacharbeit B2: Zuzahlung je Posten. Fachabnahme review/SN/abnahme-gkv302.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { differenz } from './nachforderung-differenz.js';

const T = '2026-10-05';
const orig = (positionsnummer, einzelbetrag, zuzahlung) => ({ datum: T, positionsnummer, anzahl: 1, einzelbetrag, zuzahlung });
const heute = (positionsnummer, einzelbetrag, zz) => ({ datumLeistung: T, positionsnummer, anzahl: 1, einzelbetrag, zuzahlungProPos: zz });
const rechne = (original, live) => differenz({ original, korrekturen: [], nachforderungen: [], kette: [], live, rechnungsdatum: '2026-12-01' })
  .posten.map(p => [p.positionsnummer, p.zuzahlung, p.gesperrt]);

test('B2: neue Position zuzahlungsfrei (Podologie 78220), andere am Tag pflichtig: Differenz ohne Zuzahlung', () => {
  assert.deepEqual(rechne([orig('78210', 20, 2), orig('78040', 10, 1)], [heute('78220', 30, 0), heute('78040', 10, 1)]), [['78220', 0, null]]);
});
test('B2: neue Position zuzahlungsfrei und sonst nichts Pflichtiges am Tag: unklar', () => {
  assert.deepEqual(rechne([orig('78210', 20, 2)], [heute('78220', 30, 0)]), [['78220', 0, 'ZUZAHLUNG_UNKLAR']]);
});
test('B2: am Tag nur eine freie Position berechnet, pflichtige vergessen: unklar, nie still 0', () => {
  assert.deepEqual(rechne([orig('78220', 30, 0)], [heute('78220', 30, 0), heute('78040', 10, 1)]), [['78040', 0, 'ZUZAHLUNG_UNKLAR']]);
  assert.deepEqual(rechne([orig('78220', 30, 0)], [heute('78230', 40, 4)]), [['78230', 0, 'ZUZAHLUNG_UNKLAR']]);
});
test('B2: Kinder und Befreite bleiben bei 0 € ohne Sperre', () => {
  assert.deepEqual(rechne([orig('33102', 57.06, 0)], [heute('33103', 76.06, 0), heute('39901', 23.06, 0)]), [['33103', 0, null], ['39901', 0, null]]);
});
