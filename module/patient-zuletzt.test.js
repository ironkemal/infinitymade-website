// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_ZULETZT,
  speicherSchluessel,
  ladeZuletztPatienten,
  merkeZuletztPatient,
  loescheZuletztPatienten,
  loeseZuletztAuf,
  bindeAbmeldeLoeschung,
} from './patient-zuletzt.js';

function memSpeicher() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    /** @param {string} k */
    getItem: (k) => map.get(k) ?? null,
    /** @param {string} k @param {string} v */
    setItem: (k, v) => { map.set(k, String(v)); },
    /** @param {string} k */
    removeItem: (k) => { map.delete(k); },
    _raw: map,
  };
}

test('leerer, kaputter oder fehlender Speicher liefert leeres Array', () => {
  const s = memSpeicher();
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), []);
  assert.deepEqual(ladeZuletztPatienten('', s), []);
  assert.deepEqual(ladeZuletztPatienten('owner-a', null), []);

  s.setItem(speicherSchluessel('owner-a'), '{kaputt');
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), []);

  s.setItem(speicherSchluessel('owner-a'), JSON.stringify('kein-array'));
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), []);

  s.setItem(speicherSchluessel('owner-a'), JSON.stringify([123, '', null, 'p1', 'p1', 'p2']));
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), ['p1', 'p2']);
});

test('Reihenfolge, Deduplizierung und Limit 5 werden eingehalten', () => {
  const s = memSpeicher();
  for (const id of ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']) {
    merkeZuletztPatient('owner-a', id, s);
  }
  assert.equal(MAX_ZULETZT, 5);
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), ['p6', 'p5', 'p4', 'p3', 'p2']);

  // Erneutes Öffnen zieht bestehenden Eintrag nach vorne ohne Duplikat
  merkeZuletztPatient('owner-a', 'p3', s);
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), ['p3', 'p6', 'p5', 'p4', 'p2']);
});

test('Mandantentrennung über ownerId und gezieltes Löschen', () => {
  const s = memSpeicher();
  merkeZuletztPatient('owner-a', 'pa-1', s);
  merkeZuletztPatient('owner-b', 'pb-1', s);

  assert.deepEqual(ladeZuletztPatienten('owner-a', s), ['pa-1']);
  assert.deepEqual(ladeZuletztPatienten('owner-b', s), ['pb-1']);

  loescheZuletztPatienten('owner-a', s);
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), []);
  assert.deepEqual(ladeZuletztPatienten('owner-b', s), ['pb-1']);
});

test('loeseZuletztAuf erhält Reihenfolge und filtert gelöschte oder fremde IDs', () => {
  const zeilen = [
    { id: 'p2', name: 'Zwei' },
    { id: 'p4', name: 'Vier' },
    { id: 'p1', name: 'Eins' },
  ];
  assert.deepEqual(
    loeseZuletztAuf(['p4', 'fremd', 'p1', 'geloescht'], zeilen).map((z) => z.id),
    ['p4', 'p1'],
  );
  assert.deepEqual(loeseZuletztAuf([], zeilen), []);
  assert.deepEqual(loeseZuletztAuf(['p1'], []), []);
});

test('bindeAbmeldeLoeschung löscht bei SIGNED_OUT, ignoriert TOKEN_REFRESHED und ist idempotent', () => {
  const s = memSpeicher();
  merkeZuletztPatient('owner-a', 'p1', s);
  merkeZuletztPatient('owner-a', 'p2', s);

  /** @type {Array<(event: string) => void>} */
  const listener = [];
  const supabase = {
    auth: {
      /** @param {(event: string) => void} cb */
      onAuthStateChange(cb) { listener.push(cb); return { data: { subscription: { unsubscribe() {} } } }; },
    },
  };

  bindeAbmeldeLoeschung(supabase, 'owner-a', s);
  bindeAbmeldeLoeschung(supabase, 'owner-a', s);
  assert.equal(listener.length, 1);

  listener[0]('TOKEN_REFRESHED');
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), ['p2', 'p1']);

  listener[0]('SIGNED_OUT');
  assert.deepEqual(ladeZuletztPatienten('owner-a', s), []);
});
