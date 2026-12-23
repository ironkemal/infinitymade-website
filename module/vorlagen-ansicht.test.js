import test from 'node:test';
import assert from 'node:assert/strict';
import { satzVon, setzeStandard, sortiere } from './vorlagen-ansicht.js';

const v = (/** @type {any} */ o) => ({ id: 'x', name: 'N', vorlage_type: 'a', is_default: false, ...o });

test('Vorlagen: Standardtypen zuerst, je Art der Standard oben, Rest nach Namen', () => {
  const liste = [v({ id: '1', vorlage_type: 'z', name: 'Z' }), v({ id: '2', vorlage_type: 'b' }), v({ id: '3', name: 'Kopie' }), v({ id: '4', is_default: true })];
  assert.deepEqual(sortiere(liste, ['a', 'b']).map((x) => x.id), ['4', '3', '2', '1']);
});

test('Vorlagen: Art steht nur da, wenn der Name sie nicht schon sagt', () => {
  assert.equal(satzVon(v({ name: 'Rechnung BG', vorlage_type: 'bg', is_default: true }), { bg: 'Rechnung BG' }), 'Standard');
  assert.equal(satzVon(v({ name: 'Eigene', vorlage_type: 'bg' }), { bg: 'Rechnung BG' }), 'Rechnung BG, Weitere Fassung');
});

test('Als Standard setzen: erst lösen, dann setzen; bei Fehler kommt der alte Standard zurück', async () => {
  const lauf = async (/** @type {boolean} */ scheitert) => {
    /** @type {any[]} */
    const schritte = [];
    const supabase = { from: () => ({ update: (/** @type {any} */ daten) => {
      const f = /** @type {any} */ ({});
      const q = /** @type {any} */ ({ eq: (/** @type {string} */ k, /** @type {any} */ w) => { f[k] = w; return q; }, select: () => q,
        then: (/** @type {any} */ ok) => { schritte.push([daten.is_default, f.id || 'alle']); ok(!daten.is_default ? { data: [{ id: 'alt' }], error: null } : { error: scheitert && f.id === 'neu' ? { message: 'x' } : null }); } });
      return q;
    } }) };
    return [await setzeStandard(v({ id: 'neu' }), { supabase, ownerId: 'o' }), schritte];
  };
  assert.deepEqual(await lauf(false), [true, [[false, 'alle'], [true, 'neu']]]);
  assert.deepEqual(await lauf(true), [false, [[false, 'alle'], [true, 'neu'], [true, 'alt']]]);
});
