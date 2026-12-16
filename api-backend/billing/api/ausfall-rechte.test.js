// R2 Option B (16.12.2026): Ausfallrechnung (create, list, print) erfordert Modulrecht 'abrechnung'
// bei Mitarbeitenden; Inhaber darf immer, PATCH /status bleibt exklusiv Inhaber.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const source = fs.readFileSync(new URL('./ausfall.routes.js', import.meta.url), 'utf8');

test('ausfall.routes.js: R2 Option B schützt create, list und print mit darfAusfallAbrechnung (hatAbrechnungsRecht)', () => {
  assert.match(source, /import \{ hatAbrechnungsRecht \} from '\.\.\/\.\.\/lib\/modulrecht\.js'/);
  assert.match(source, /import \{ praxenFuerPruefung \} from '\.\/verordnung-status\.routes\.js'/);
  assert.match(source, /async function darfAusfallAbrechnung\(auth, businessId = null\)/);

  const createBlock = source.slice(source.indexOf("router.post('/ausfall/create'"), source.indexOf("router.get('/ausfall/list'"));
  const listBlock = source.slice(source.indexOf("router.get('/ausfall/list'"), source.indexOf("router.get('/ausfall/:id/print'"));
  const printBlock = source.slice(source.indexOf("router.get('/ausfall/:id/print'"), source.indexOf("router.patch('/ausfall/:id/status'"));
  const statusBlock = source.slice(source.indexOf("router.patch('/ausfall/:id/status'"));

  assert.match(createBlock, /darfAusfallAbrechnung\(auth\)/, 'POST /ausfall/create prüft Abrechnungsrecht');
  assert.match(listBlock, /darfAusfallAbrechnung\(auth\)/, 'GET /ausfall/list prüft Abrechnungsrecht');
  assert.match(printBlock, /darfAusfallAbrechnung\(auth, row\.business_id \|\| null\)/, 'GET /ausfall/:id/print prüft Abrechnungsrecht standortbezogen');
  assert.match(statusBlock, /profile\.role !== 'owner'/, 'PATCH /ausfall/:id/status bleibt Inhaber-only');
});
