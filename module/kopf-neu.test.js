import test from 'node:test';
import assert from 'node:assert/strict';
import { neuEintraege } from './kopf-neu.js';

const alles = { kalender: true, patienten: true, verordnungen: true, rechnungen: true, scan: true, oeffneTermin: () => {}, oeffneVerordnung: () => {}, leadKnopf: {}, rechnungKnopf: {} };

test('„+ Neu“: alle Einträge in fester Reihenfolge', () => {
  assert.deepEqual(neuEintraege(alles), ['termin', 'patient', 'verordnung', 'rechnung']);
});
test('„+ Neu“: Verordnung ist ein einziger Eintrag, auch wenn nur der Scan oder nur die Maske frei ist', () => {
  for (const o of [{ scan: false }, { verordnungen: false }]) assert.equal(neuEintraege({ ...alles, ...o }).filter((e) => e === 'verordnung').length, 1);
  assert.ok(!neuEintraege({ ...alles, scan: false, verordnungen: false }).includes('verordnung'));
});
test('„+ Neu“: Rechnung nur, wenn der Bereich in der Leiste steht', () => {
  assert.ok(!neuEintraege({ ...alles, rechnungen: false }).includes('rechnung'));
  assert.ok(!neuEintraege({ ...alles, rechnungKnopf: null }).includes('rechnung'));
});
