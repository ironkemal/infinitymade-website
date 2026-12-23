import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/** @param {string} f */
const lies = (f) => readFileSync(new URL(`../ops/${f}`, import.meta.url), 'utf8');
const ekip = lies('ekip.js');
const ajan = lies('ekip-ajan.js');
const sql = lies('schema-ekip.sql');

test('KI-Ekip: Texte in drei Sprachen vollständig', () => {
  /** @param {string} l @param {string} [datei] */
  const keys = (l, datei = ekip) => [...(datei.match(new RegExp(`extendDict\\('${l}', \\{([\\s\\S]*?)\\n\\}\\);`))?.[1] ?? '').matchAll(/(?:^|[\s,])'(e[ak]\.[\w.-]+)':/g)].map((m) => m[1]).sort();
  const de = [...keys('de'), ...keys('de', ajan)];
  assert.ok(de.length > 200);
  for (const datei of [ekip, ajan]) for (const l of ['tr', 'en']) assert.deepEqual(keys(l, datei), keys('de', datei));
  for (const datei of [ekip, ajan]) for (const [, k] of datei.matchAll(/[( ]t\('(e[ak]\.[\w.]+)'/g)) assert.ok(de.includes(k), k);
  const komutlar = [...(sql.match(/check \(komut in \(([^)]+)\)/)?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]);
  assert.equal(komutlar.length, 8);
  for (const k of komutlar) assert.ok(de.includes(`ek.cmd.${k}`), k);
});

test('KI-Ekip: nur founder, Schreiben nur über die RPC', () => {
  assert.match(lies('app.js'), /ekip:\s+\['founder'\]/);
  assert.doesNotMatch(ekip + ajan, /\.(insert|update|upsert|delete)\(\s*[{[)]/);
  assert.doesNotMatch(sql, /grant\s+(all|insert|update|delete)/i);
  assert.doesNotMatch(sql, /to\s+(anon|service_role)\b/i);
  assert.equal((sql.match(/ops_has_role\(array\['founder'\]\)/g) || []).length, 4);
});

test('KI-Ekip: Vergleich zeigt beide Fassungen vollständig', async () => {
  const quelle = ajan.match(/export function vergleich[\s\S]*?\n\}\n/)?.[0] ?? '';
  const { vergleich } = await import(`data:text/javascript,${encodeURIComponent(quelle)}`);
  const alt = 'Guten Tag,\n\nam besten zeige ich Ihnen das kurz online.\n\nGruß'; const neu = 'Guten Tag Frau Linde,\n\ngern rufe ich Sie an.\n\nGruß';
  const teile = vergleich(alt, neu); const ohne = (/** @type {string} */ a) => teile.filter((/** @type {string[]} */ [x]) => x !== a).map((/** @type {string[]} */ [, x]) => x).join('');
  assert.equal(ohne('ins'), alt);
  assert.equal(ohne('del'), neu);
  assert.deepEqual(vergleich('gleich', 'gleich'), [['', 'gleich']]);
});
