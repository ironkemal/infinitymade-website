// Phase C5 (09.12.2026): Anteil einer Adresse am Tagesdeckel je Praxis. Quelltextprüfung, weil server.js als Ganzes startet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const server = readFileSync(new URL('../server.js', import.meta.url), 'utf8');

test('C5: Anfrage-Erstellung hat einen Tageslimiter je Adresse und Praxis unter dem Praxis-Tagesdeckel', () => {
  const je = Number(/const ANFRAGEN_JE_ADRESSE_UND_PRAXIS = (\d+);/.exec(server)?.[1]);
  const deckel = Number(/const ANFRAGEN_TAGESDECKEL = (\d+);/.exec(server)?.[1]);
  assert.ok(je >= 3 && je * 10 <= deckel, `je Adresse ${je}, Deckel ${deckel}`);
  assert.match(server, /windowMs: 24 \* 60 \* 60 \* 1000,\n  limit: ANFRAGEN_JE_ADRESSE_UND_PRAXIS/);
  assert.match(server, /keyGenerator: \(\/\*\* @type \{any\} \*\/ req\) => `\$\{req\.ip\}\|\$\{String\(req\.body\?\.owner_id \|\| ''\)\.slice\(0, 64\)\}`/);
  assert.match(server, /app\.post\('\/api\/booking-request\/create', bookingRequestLimiter, bookingRequestAdresseLimiter, async/);
});
