import { test } from 'node:test';
import assert from 'node:assert/strict';
import { centAus, pruefeErneuteEinreichung, pruefeVolleAbsetzung, sperreSchonNeuEingereicht, vkz01Grund } from './absetzung-sperre.js';

test('centAus: Zahl und Postgres-Text exakt, sonst null statt gerundet', () => {
  /** @type {Array<[unknown, number | null]>} */
  const faelle = [[70.01, 7001], ['70.01', 7001], ['0.00', 0], [0, 0], [1.1, 110], [8.29, 829], [99999999.99, 9999999999],
    [null, null], [undefined, null], ['', null], ['  ', null], ['abc', null], ['70,01', null], [-1, null], ['1e2', null], ['0x10', null], [' 5.00 ', 500], [26.675, null], [NaN, null], [Infinity, null], [true, null], [[5], null]];
  for (const [wert, cent] of faelle) assert.equal(centAus(wert), cent, String(wert));
});

test('pruefeVolleAbsetzung: allein der Betrag entscheidet, auf den Cent', () => {
  /** @param {unknown} absetzung_eur @param {unknown} [netto_eur] */
  const code = (absetzung_eur, netto_eur = '70.01') => pruefeVolleAbsetzung({ id: 'z', belegnummer: 'B1', netto_eur, absetzung_eur })?.code ?? null;
  assert.equal(code('70.01'), null);
  assert.equal(code(70.01), null);
  assert.equal(code('70.00'), 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
  assert.equal(code('26.67'), 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
  assert.equal(code('70.02'), 'ABSETZUNG_BETRAG_ZU_HOCH');
  for (const fehlt of [0, '0.00', null, undefined, 'abc', -5]) assert.equal(code(fehlt), 'ABSETZUNG_BETRAG_FEHLT', String(fehlt));
  assert.equal(code('5.00', '0.00'), 'KEIN_KASSENANTEIL', 'nichts, was die Kasse nachzahlen könnte');
  assert.equal(code('5.00', null), 'ABSETZUNG_BETRAG_FEHLT', 'ohne Kassenanteil kein Vergleich');
  // Datenfehler, „abgesetzt" oder Fehlertext ändern nichts
  assert.equal(pruefeVolleAbsetzung(/** @type {any} */ ({ netto_eur: 10, absetzung_eur: 0, status: 'abgesetzt', absetzung_grund: 'Datenfehler Nr. 20' }))?.status, 422);
});

test('vkz01Grund: nur die zwei Ausnahmen, auch keine Namen aus Object.prototype', () => {
  assert.match(String(vkz01Grund('urbelege_fehlten')), /Nr\. 21/);
  assert.match(String(vkz01Grund('datei_abgewiesen')), /Nr\. 22/);
  for (const g of ['', null, undefined, 'Urbelege fehlten', 'toString', '__proto__', {}]) assert.equal(vkz01Grund(g), null);
});

test('Lesefehler sperrt auf beiden Wegen', async () => {
  const kette = { select: () => kette, eq: () => kette, in: () => kette, order: () => kette, range: () => kette, then: (/** @type {any} */ r) => r({ data: null, error: { message: 'weg' } }) };
  const { sperre, paare, alteBelege } = await pruefeErneuteEinreichung({ from: () => kette }, { ownerId: 'o', verordnungen: [{ id: 'v1' }] });
  assert.equal(sperre?.status, 500);
  assert.deepEqual([paare, alteBelege], [[], []]);
  assert.equal((await sperreSchonNeuEingereicht({ from: () => kette }, { ownerId: 'o', paare: [{ rx: { id: 'v1' }, zeile: { id: 'z' } }] }))?.status, 500);
});
