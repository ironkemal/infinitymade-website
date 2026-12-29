import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ladeAlleSeiten, ladeInBloecken } from './alle-seiten.js';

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

test('ladeInBloecken: 250 IDs in drei Blöcken, je Block über 1000 Zeilen', async () => {
  const ids = Array.from({ length: 250 }, (_, i) => `d${i}`);
  /** @type {Set<number>} */
  const groessen = new Set();
  const { data, error } = await ladeInBloecken(ids, (teil, von, bis) => {
    groessen.add(teil.length);
    const zeilen = teil.flatMap((id) => Array.from({ length: 12 }, () => ({ id })));
    return Promise.resolve({ data: zeilen.slice(von, Math.min(bis + 1, von + 1000)), error: null });
  });
  assert.equal(error, null);
  assert.equal(data.length, 3000);
  assert.deepEqual([...groessen].sort(), [100, 50]);
});

test('ladeInBloecken: keine IDs heißt keine Abfrage; ein Fehler liefert keine halbe Liste', async () => {
  assert.deepEqual(await ladeInBloecken([], () => assert.fail('keine Abfrage')), { data: [], error: null });
  const ids = Array.from({ length: 150 }, (_, i) => `d${i}`);
  const { data, error } = await ladeInBloecken(ids, (teil, von) => Promise.resolve(teil.length === 50
    ? { data: null, error: { message: 'kaputt' } } : { data: von ? [] : [{ id: 1 }], error: null }));
  assert.deepEqual(data, []);
  assert.equal(error.message, 'kaputt');
});
