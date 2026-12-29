import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  NEUIGKEITEN,
  NEUIGKEITEN_SPEICHER,
  filtereNeuigkeiten,
  formatiereDatumDe,
  leseGelesenId,
  neuigkeitenHtml,
  speichereGelesenId,
  zaehleUngelesene,
} from './neuigkeiten.js';

function speicherMock(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (/** @type {string} */ k) => (m.has(k) ? m.get(k) : null),
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { m.set(k, String(v)); },
    dump: () => Object.fromEntries(m.entries()),
  };
}

test('NEUIGKEITEN: valide Struktur, eindeutige IDs, keine leeren Texte', () => {
  assert.ok(NEUIGKEITEN.length >= 6);
  const ids = new Set();
  for (const e of NEUIGKEITEN) {
    assert.ok(e.id && !ids.has(e.id), `eindeutige ID: ${e.id}`);
    ids.add(e.id);
    assert.match(e.datum, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(e.titel.trim().length >= 5);
    assert.ok(e.text.trim().length >= 15);
  }
});

test('zaehleUngelesene: leer, unbekannt, Mitte, aktuell', () => {
  /** @type {import('./neuigkeiten.js').Neuigkeit[]} */
  const liste = [
    { id: 'c', datum: '2026-12-28', kategorie: 'kalender', titel: 'C', text: 'Text C' },
    { id: 'b', datum: '2026-12-27', kategorie: 'praxis', titel: 'B', text: 'Text B' },
    { id: 'a', datum: '2026-12-26', kategorie: 'berichte', titel: 'A', text: 'Text A' },
  ];
  assert.equal(zaehleUngelesene(liste, ''), 3);
  assert.equal(zaehleUngelesene(liste, 'unbekannt'), 3);
  assert.equal(zaehleUngelesene(liste, 'b'), 1);
  assert.equal(zaehleUngelesene(liste, 'c'), 0);
  assert.equal(zaehleUngelesene([], 'c'), 0);
});

test('leseGelesenId / speichereGelesenId: speichert nur die Release-ID und fängt Fehler ab', () => {
  const s = speicherMock();
  assert.equal(leseGelesenId(s), '');
  assert.equal(speichereGelesenId('2026-12-28-test', s), true);
  assert.equal(leseGelesenId(s), '2026-12-28-test');
  assert.deepEqual(s.dump(), { [NEUIGKEITEN_SPEICHER]: '2026-12-28-test' });
  const kaputt = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  assert.equal(leseGelesenId(kaputt), '');
  assert.equal(speichereGelesenId('x', kaputt), false);
});

test('filtereNeuigkeiten und formatiereDatumDe', () => {
  const kal = filtereNeuigkeiten(NEUIGKEITEN, 'kalender');
  assert.ok(kal.length >= 2);
  assert.ok(kal.every((e) => e.kategorie === 'kalender'));
  assert.equal(filtereNeuigkeiten(NEUIGKEITEN, 'alle').length, NEUIGKEITEN.length);
  assert.equal(formatiereDatumDe('2026-12-28'), '28.12.2026');
});

test('neuigkeitenHtml: maskiert HTML und blendet Gelesen-Knopf bei 0 ungelesen aus', () => {
  /** @type {import('./neuigkeiten.js').Neuigkeit[]} */
  const boese = [{ id: 'x1', datum: '2026-12-28', kategorie: 'praxis', titel: '<img src=x>', text: '<b>y</b>' }];
  const htmlOffen = neuigkeitenHtml(boese, { gelesenId: '' });
  assert.doesNotMatch(htmlOffen, /<img src=x>/);
  assert.match(htmlOffen, /&lt;img src=x&gt;/);
  assert.match(htmlOffen, /neuAlleGelesenBtn/);
  assert.match(htmlOffen, /class="neu-badge">Neu</);

  const htmlGelesen = neuigkeitenHtml(boese, { gelesenId: 'x1' });
  assert.doesNotMatch(htmlGelesen, /neuAlleGelesenBtn/);
  assert.doesNotMatch(htmlGelesen, /class="neu-badge">Neu</);
});
