import test from 'node:test';
import assert from 'node:assert/strict';
import { einKlick } from './rechnung-speichern.js';

test('zweiter Klick während des Speicherns wird verworfen, danach geht es wieder', async () => {
  let n = 0, fertig = () => {};
  const h = einKlick(async () => { n++; await new Promise((r) => { fertig = () => r(undefined); }); });
  const a = h(); h(); h();
  assert.equal(n, 1);
  fertig(); await a;
  const b = h(); assert.equal(n, 2); fertig(); await b;
});
test('der Knopf ist währenddessen gesperrt und auch nach einem Fehler wieder frei', async () => {
  const knopf = { disabled: false };
  const h = einKlick(async () => { assert.equal(knopf.disabled, true); throw new Error('x'); });
  await assert.rejects(h({ currentTarget: knopf }), /x/);
  assert.equal(knopf.disabled, false);
  await assert.rejects(h({ currentTarget: knopf }), /x/);
});
