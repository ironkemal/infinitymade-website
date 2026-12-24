// Ops lädt ES-Module direkt im Browser. Zwei verschiedene ?v= für dieselbe Datei sind für ihn zwei Module:
// am 24.12.2026 lief app.js deshalb doppelt (jede Abfrage zweimal, zwei Anmeldungen, zwei Live-Verbindungen).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const ORDNER = new URL('../ops/', import.meta.url);

test('Ops: alle ?v= sind gleich, kein eigener Import ohne Version', () => {
  const versionen = new Map();
  for (const f of readdirSync(ORDNER).filter((n) => /\.js$/.test(n) || n === 'index.html')) {
    const text = readFileSync(new URL(f, ORDNER), 'utf8');
    for (const [, v] of text.matchAll(/\?v=(\w+)/g)) versionen.set(v, f);
    for (const [, ziel] of text.matchAll(/(?:from\s+|import\(\s*|import\s+)'(\.\/[^']+\.js[^']*)'/g)) assert.match(ziel, /\?v=\w+$/, `${f}: ${ziel}`);
  }
  assert.equal(versionen.size, 1, JSON.stringify([...versionen]));
});
