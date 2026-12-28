// S8.4: Speichern schreibt nur Unterschiede. Erst einfügen, dann abwählen; nie pauschal löschen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speichereZertifikate } from './zertifikate-speichern.js';

const MASKE = ['MT', 'MLD', 'KGG'];
function attrappe(vorhanden, { fehler = {} } = {}) {
  const db = new Set(vorhanden), aufrufe = [];
  const supabase = { from: () => ({
    select: () => ({ eq: async () => (fehler.lesen ? { error: { message: 'lesen' } } : { data: [...db].map(certificate => ({ certificate })) }) }),
    insert: async (zeilen) => { aufrufe.push(['insert', zeilen.map(z => z.certificate)]); if (fehler.insert) return { error: { message: 'insert' } }; zeilen.forEach(z => db.add(z.certificate)); return {}; },
    delete: () => ({ eq: () => ({ in: async (_s, werte) => { aufrufe.push(['delete', werte]); if (fehler.delete) return { error: { message: 'delete' } }; werte.forEach(w => db.delete(w)); return {}; } }) }),
  }) };
  return { supabase, db, aufrufe };
}
const speichere = (a, gewaehlt) => speichereZertifikate(a.supabase, { empId: 'e', ownerId: 'o', gewaehlt, maske: MASKE });

test('nur Unterschiede: erst einfügen, dann abwählen; Werte außerhalb der Maske bleiben', async () => {
  const a = attrappe(['MT', 'MLD', 'ALT-X']);
  await speichere(a, ['MT', 'KGG']);
  assert.deepEqual(a.aufrufe, [['insert', ['KGG']], ['delete', ['MLD']]]);
  assert.deepEqual([...a.db].sort(), ['ALT-X', 'KGG', 'MT']);
});
test('unverändert: nichts wird geschrieben', async () => {
  const a = attrappe(['MT']);
  await speichere(a, ['MT']);
  assert.deepEqual(a.aufrufe, []);
});
test('Einfügen oder Lesen scheitert: nichts geht verloren', async () => {
  for (const fehler of [{ insert: true }, { lesen: true }]) {
    const a = attrappe(['MT'], { fehler });
    await assert.rejects(speichere(a, ['KGG']), (/** @type {any} */ e) => e.message === (fehler.insert ? 'insert' : 'lesen'));
    assert.deepEqual([...a.db], ['MT']);
    assert.ok(a.aufrufe.every(([art]) => art !== 'delete'));
  }
});
test('Abwählen scheitert: Fehler wird gemeldet', async () => {
  await assert.rejects(speichere(attrappe(['MT'], { fehler: { delete: true } }), []), { message: 'delete' });
});
