import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { baueMatrix } from './plan-matrix.mjs';

test('docs/PLAN-MATRIX.md ist aktuell (node tools/plan-matrix.mjs)', () => {
  const alt = readFileSync(new URL('../docs/PLAN-MATRIX.md', import.meta.url), 'utf8');
  assert.equal(alt, baueMatrix());
});

test('Matrix: nur enterprise hat mehrere Standorte (kein Widerspruch zu den Plan-Karten)', () => {
  const m = baueMatrix();
  assert.match(m, /\| klinik \| 15 \| nie/);
  assert.match(m, /\| enterprise \| unbegrenzt \| trial, active, past_due \|/);
  const dash = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const klinik = dash.match(/klinik: \{\s*de: \[([^\]]*)\]/)?.[1] || '';
  assert.doesNotMatch(klinik, /Standorte/);
});
