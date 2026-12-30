import test from 'node:test';
import assert from 'node:assert/strict';

// Das Modul legt beim Laden einen Supabase-Zugang an; hier wird er nie benutzt.
process.env.SUPABASE_URL ||= 'http://localhost:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetisch';
const { fehlendeVerordnungsangaben } = await import('./verordnung-status.routes.js');

const fehltLs = (/** @type {any} */ v) => fehlendeVerordnungsangaben({ diagnosegruppe: 'DF', ...v }).some((/** @type {string} */ t) => t.includes('Leitsymptomatik fehlt'));

test('Freigabe: Text ohne Kreuz („0000“) genügt als Leitsymptomatik, ganz leer nicht', () => {
  assert.equal(fehltLs({ leitsymptomatik: '0000', pat_leitsymptomatik: 'Druckschmerz' }), false);
  assert.equal(fehltLs({ leitsymptomatik: '1000' }), false);
  assert.equal(fehltLs({ leitsymptomatik: '0000', pat_leitsymptomatik: ' ' }), true);
  assert.equal(fehltLs({}), true);
});
