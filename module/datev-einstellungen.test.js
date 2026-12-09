import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ausFormular, kostenstellenHtml, KOST1_MUSTER } from './datev-einstellungen.js';

const S1 = '11111111-1111-4111-8111-111111111111';
const S2 = '22222222-2222-4222-8222-222222222222';

test('ausFormular: Kostenstellen je Standort, leere fallen weg, ohne Standorte kein Schlüssel', () => {
  /** @type {Record<string, string>} */
  const felder = { beraternummer: '1234567', mandantennummer: '10001', ['k_' + S1]: ' 100 ', ['k_' + S2]: '' };
  const get = (/** @type {string} */ n) => felder[n];
  const mit = /** @type {any} */ (ausFormular(get, [S1, S2]));
  assert.deepEqual(mit.kostenstellen, { [S1]: '100' });
  assert.equal(/** @type {any} */ (ausFormular(get)).kostenstellen, undefined);
  assert.equal(/** @type {any} */ (ausFormular(get, [S2])).kostenstellen, undefined);
});

test('kostenstellenHtml: ein Feld je Standort, archiviert markiert, Name escaped, Einzelpraxis leer', () => {
  assert.equal(kostenstellenHtml([]), '');
  const html = kostenstellenHtml([
    { id: S1, business_name: 'Nord <b>' },
    { id: S2, business_name: 'Süd', archiviert_am: '2026-11-01T00:00:00Z' },
  ], { [S1]: '100' });
  assert.equal((html.match(/data-datev="k_/g) || []).length, 2);
  assert.ok(html.includes('Nord &lt;b&gt;'));
  assert.ok(!html.includes('<b>'));
  assert.ok(html.includes('Süd (archiviert)'));
  assert.ok(html.includes('value="100"'));
});

test('KOST1_MUSTER entspricht DATEV #37 (ASCII-Wortzeichen + Leerzeichen, max. 36)', () => {
  assert.ok(KOST1_MUSTER.test('Standort_1 Nord'));
  assert.ok(!KOST1_MUSTER.test('a;b'));
  assert.ok(!KOST1_MUSTER.test('ä'));
  assert.ok(!KOST1_MUSTER.test('x'.repeat(37)));
});
