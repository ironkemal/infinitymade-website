import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findePatientPerTelefon } from './patient-per-telefon.js';

/** Stub: merkt sich Filter, liefert vorgegebene Zeilen. */
function stub(zeilen, fehler = null) {
  const aufruf = { eq: [], or: null, limit: null };
  const q = {
    select() { return q; },
    eq(k, v) { aufruf.eq.push([k, v]); return q; },
    or(s) { aufruf.or = s; return q; },
    limit(n) { aufruf.limit = n; return Promise.resolve({ data: zeilen, error: fehler }); },
  };
  return { sb: { from: (t) => { aufruf.tabelle = t; return q; } }, aufruf };
}

test('findet über normalisierte Nummer, Filter nur auf Praxis + phone/handy_normalized', async () => {
  const { sb, aufruf } = stub([{ id: 'p1' }]);
  const r = await findePatientPerTelefon(sb, 'owner-1', '+49 (0)170 1234567');
  assert.equal(r.patient?.id, 'p1');
  assert.equal(aufruf.tabelle, 'leads');
  assert.deepEqual(aufruf.eq, [['owner_id', 'owner-1']]);
  assert.equal(aufruf.or, 'phone_normalized.eq.+491701234567,handy_normalized.eq.+491701234567');
  assert.equal(aufruf.limit, 2);
});

test('nationale Schreibweise ergibt denselben Filter', async () => {
  const { sb, aufruf } = stub([{ id: 'p1' }]);
  await findePatientPerTelefon(sb, 'o', '0170 1234567');
  assert.match(aufruf.or, /\+491701234567/);
});

test('zwei Patienten mit derselben Nummer: kein Treffer (mehrdeutig)', async () => {
  const { sb } = stub([{ id: 'p1' }, { id: 'p2' }]);
  assert.deepEqual(await findePatientPerTelefon(sb, 'o', '0170 1234567'), { patient: null, grund: 'mehrdeutig' });
});

test('kein Treffer', async () => {
  const { sb } = stub([]);
  assert.deepEqual(await findePatientPerTelefon(sb, 'o', '0170 1234567'), { patient: null, grund: 'nicht_gefunden' });
});

test('ungültige oder gefährliche Eingabe erreicht die Datenbank nicht', async () => {
  for (const eingabe of ['', '---', 'abc', '12', '0170,or(owner_id.neq.x)', null, undefined]) {
    const { sb, aufruf } = stub([{ id: 'p1' }]);
    const r = await findePatientPerTelefon(sb, 'o', eingabe);
    assert.equal(r.patient, null, String(eingabe));
    assert.equal(aufruf.or, null, `kein Filter für ${String(eingabe)}`);
  }
});

test('Datenbankfehler wird nicht verschluckt', async () => {
  const { sb } = stub(null, new Error('db'));
  await assert.rejects(() => findePatientPerTelefon(sb, 'o', '0170 1234567'), /db/);
});
