// Regression: /api/booking/ai-suggest-series darf entfernte Konten (profiles.is_active=false) nie als Kandidat führen.
// server.js ist nicht importierbar; geprüft wird der Handler-Quelltext (beide Profil-Abfragen tragen den Filter).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const start = src.indexOf("app.post('/api/booking/ai-suggest-series'");
const handler = src.slice(start, src.indexOf("\napp.", start + 10));

test('ai-suggest-series: Team-Rückfall filtert entfernte Konten', () => {
  const m = handler.match(/from\('profiles'\)\.select\('id'\)\.or\([^\n]*/);
  assert.ok(m, 'Team-Abfrage gefunden');
  assert.match(m[0], /\.not\('is_active', 'is', false\)/);
});

test('ai-suggest-series: Kandidatenliste filtert entfernte Konten', () => {
  const m = handler.match(/\.select\('id,business_name,email,anrede'\)[^\n]*/);
  assert.ok(m, 'Kandidaten-Abfrage gefunden');
  assert.match(m[0], /\.not\('is_active', 'is', false\)/);
});
