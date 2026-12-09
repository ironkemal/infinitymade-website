import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anwesenheitZiel, darfFremdStempeln } from './anwesenheit-ziel.js';

const OWNER = '11111111-1111-4111-8111-111111111111';
const MA = '22222222-2222-4222-8222-222222222222';
const inhaber = { userId: OWNER, tenantId: OWNER, role: 'owner' };
const aktiv = { id: MA, owner_id: OWNER, role: 'employee', is_active: true, plan_status: null };
const sb = (zeile, error = null) => ({ from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: zeile, error }) }) }) }) });
const nieGefragt = { from: () => { throw new Error('keine Abfrage erwartet'); } };

test('ohne employee_id und mit der eigenen: für sich selbst, ohne Abfrage', async () => {
  const auth = { userId: MA, tenantId: OWNER, role: 'employee' };
  for (const zielId of [undefined, null, MA]) {
    assert.deepEqual(await anwesenheitZiel(nieGefragt, { auth, zielId }), { userId: MA, fremd: false });
  }
});

test('Mitarbeitende dürfen niemanden sonst stempeln', async () => {
  const r = await anwesenheitZiel(nieGefragt, { auth: { userId: MA, tenantId: OWNER, role: 'employee' }, zielId: OWNER });
  assert.equal(r.status, 403);
});

test('Inhaber:in stempelt ein aktives Konto der eigenen Praxis', async () => {
  assert.deepEqual(await anwesenheitZiel(sb(aktiv), { auth: inhaber, zielId: MA }), { userId: MA, fremd: true });
});

test('fremde Praxis, entfernt, gelöscht, Inhaberkonto, unbekannt: gleiche 404', async () => {
  const faelle = [null, { ...aktiv, owner_id: MA }, { ...aktiv, is_active: false }, { ...aktiv, is_active: null }, { ...aktiv, plan_status: 'deleted' }, { ...aktiv, role: 'owner' }, { ...aktiv, id: OWNER }];
  for (const zeile of faelle) assert.equal((await anwesenheitZiel(sb(zeile), { auth: inhaber, zielId: MA })).status, 404);
  assert.equal((await anwesenheitZiel(nieGefragt, { auth: inhaber, zielId: 'x),or(1' })).status, 404);
});

test('darfFremdStempeln: nur Inhaber:in im eigenen Mandanten', () => {
  assert.equal(darfFremdStempeln(inhaber), true);
  assert.equal(darfFremdStempeln({ userId: MA, tenantId: OWNER, role: 'employee' }), false);
  assert.equal(darfFremdStempeln({ userId: MA, tenantId: OWNER, role: 'owner' }), false);
  assert.equal(darfFremdStempeln(null), false);
});

test('Lesefehler ist 500, nicht erlaubt', async () => {
  assert.equal((await anwesenheitZiel(sb(null, { message: 'x' }), { auth: inhaber, zielId: MA })).status, 500);
});
