import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ladeAlleSeiten } from './alle-seiten.js';

/** Wie PostgREST: höchstens 1000 Zeilen je Antwort. @param {number} n @param {(von: number) => any} [fehler] */
const quelle = (n, fehler) => {
  const zeilen = Array.from({ length: n }, (_, i) => ({ id: i }));
  return (/** @type {number} */ von, /** @type {number} */ bis) => {
    const error = fehler?.(von) || null;
    return Promise.resolve({ data: error ? null : zeilen.slice(von, Math.min(bis + 1, von + 1000)), error });
  };
};

test('ladeAlleSeiten: 0, 1000, 1001 und 2500 Zeilen vollständig und in Reihenfolge', async () => {
  for (const n of [0, 1000, 1001, 2500]) {
    const { data, error } = await ladeAlleSeiten(quelle(n));
    assert.equal(error, null);
    assert.equal(data.length, n);
    assert.ok(data.every((r, i) => r.id === i));
  }
});

test('ladeAlleSeiten: Lesefehler auf Seite 2 liefert keine halbe Liste', async () => {
  const { data, error } = await ladeAlleSeiten(quelle(1500, von => (von === 1000 ? { message: 'kaputt' } : null)));
  assert.deepEqual(data, []);
  assert.equal(error.message, 'kaputt');
});
