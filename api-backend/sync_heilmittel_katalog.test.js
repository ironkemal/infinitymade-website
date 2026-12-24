// Beschluss E12: Die § 125a-Positionen stehen nicht in heilmittel_katalog. Die Suche (search_heilmittel) kennt
// keinen Vertrag und würde sie sonst neben den § 125-Positionen anbieten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ERGO_POSITIONS_2026 } from './billing/codes/ergo_positions.js';
import { ERGO_125A_POSITIONS_2026 } from './billing/codes/ergo-125a.js';

test('sync_heilmittel_katalog --sql enthält alle § 125-, aber keine § 125a-Positionen', () => {
  const lauf = spawnSync(process.execPath, [fileURLToPath(new URL('sync_heilmittel_katalog.js', import.meta.url)), '--sql'], { encoding: 'utf8' });
  assert.equal(lauf.status, 0, lauf.stderr);
  const ergo = new Set([...lauf.stdout.matchAll(/'(\w{5})'\s*,\s*'ergotherapie'/g)].map((m) => m[1]));
  assert.equal(ergo.size, ERGO_POSITIONS_2026.length);
  for (const p of ERGO_125A_POSITIONS_2026) {
    assert.equal(lauf.stdout.includes(`'${p.hpnr}'`), false, p.hpnr);
  }
});
