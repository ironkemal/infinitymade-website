import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { reservierePhysioPublikation, quittierePhysioReadback, finalisierePhysioPublikation, reserviereUndLadeHoch, berechnePhysioPaketHash, abbrechePhysioPublikation } from './artefakt-registry.js';

test('Reserve preserves SQL timestamp/null input and distinguishes worker permission', async () => {
  for (const granted of [true, false]) {
    const expected = { state: 'preparing', abrechnungId: 'ab1', generation: 2, worker_granted: granted,
      input_sha256: 'a'.repeat(64), updated_at: '2026-11-07 12:00:00.123456+00' };
    const db = { async rpc(/** @type {string} */ name, /** @type {any} */ args) {
      assert.equal(name, 'abrechnung_idempotency_reserve');
      assert.deepEqual(args, { p_owner: 'o1', p_key: 'opaque', p_payload: { a: 1 }, p_expected_input: null });
      return { data: expected };
    } };
    assert.deepEqual(await reservierePhysioPublikation({ db, ownerId: 'o1', key: 'opaque', payload: { a: 1 } }), expected);
  }
});

test('Exact SQLSTATE/message allowlist; no DB details or payload leak', async () => {
  const conflictCodes = [
    'PHYSIO_KEY_PAYLOAD_CONFLICT',
    'PHYSIO_INPUT_CHANGED',
    'PHYSIO_SOURCE_SCOPE_OR_CLAIM',
    'PHYSIO_READBACK_INVALID',
    'PHYSIO_BINDING_CONFLICT',
    'PHYSIO_GENERATION_OR_CAS_CONFLICT',
  ];
  /** @type {Array<[string, string, number, string]>} */
  const cases = [
    ...conflictCodes.flatMap(c => /** @type {Array<[string, string, number, string]>} */ ([
      ['40001', c, 409, c],
      ['PT409', c, 409, c],
    ])),
    ['22023', 'PHYSIO_MANIFEST_OR_PACKAGE_INVALID', 422, 'PHYSIO_MANIFEST_OR_PACKAGE_INVALID'],
    ['42501', 'PHYSIO_OWNER_UNAVAILABLE', 403, 'PHYSIO_OWNER_UNAVAILABLE'],
    ['23505', 'PHYSIO_SESSION_CLAIM_CONFLICT', 409, 'PHYSIO_SESSION_CLAIM_CONFLICT'],
    ['40001', 'PHYSIO_INPUT_CHANGED private', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['PT409', 'PHYSIO_INPUT_CHANGED private', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['PT409', 'PHYSIO_DEPENDENCY_OWNER_MISMATCH', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['PT409', 'PHYSIO_SOURCE_OWNER_BUSY', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['PT409', 'PHYSIO_MIXED_CATALOG_TENANT', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['PT409', 'PHYSIO_OWNER_UNAVAILABLE', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['42501', 'PHYSIO_INPUT_CHANGED', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['P0001', 'PHYSIO_INPUT_CHANGED', 500, 'PHYSIO_PUBLIKATION_FEHLER'],
    ['PGRST202', 'private', 503, 'PHYSIO_PUBLIKATION_NICHT_VERFUEGBAR'],
  ];
  for (const [sqlstate, message, status, code] of cases) {
    let calls = 0;
    const db = { rpc: async () => { calls++; return { error: { code: sqlstate, message, details: 'private', hint: 'private' } }; } };
    await assert.rejects(reservierePhysioPublikation(/** @type {any} */ ({ db })), (/** @type {any} */ e) =>
      e.status === status && e.code === code && !e.message.includes('private') && e.details === undefined);
    assert.equal(calls, 1, `genau ein RPC-Aufruf fuer ${sqlstate}:${message}`);
  }
});

test('Missing capability, transport loss and invalid response never succeed', async () => {
  for (const db of [{}, { rpc: async () => { throw new Error('private'); } },
    { rpc: async () => null }, { rpc: async () => ({ data: { state: 'preparing', abrechnungId: 'ab1', generation: 1 } }) }]) {
    await assert.rejects(reservierePhysioPublikation(/** @type {any} */ ({ db })), (/** @type {any} */ e) => e.status === 503 && !e.message.includes('private'));
  }
});

test('Readback false is not a successful receipt', async () => {
  await assert.rejects(quittierePhysioReadback(/** @type {any} */ ({ db: { rpc: async () => ({ data: false }) } })), (/** @type {any} */ e) => e.status === 503);
  assert.equal(await quittierePhysioReadback(/** @type {any} */ ({ db: { rpc: async (/** @type {string} */ name) => {
    assert.equal(name, 'physio_artefakt_readback'); return { data: true };
  } } })), true);
});

test('Supabase returned transport failures and malformed worker grants are unavailable', async () => {
  /** @type {any[]} */
  const responses = [
    { status: 0, error: { code: '', message: 'TypeError: fetch failed private' } },
    { data: { state: 'preparing', abrechnungId: '', generation: 1, worker_granted: true } },
    { data: { state: 'preparing', abrechnungId: 'ab1', generation: 1, worker_granted: true } },
    { data: { state: 'preparing', abrechnungId: 'ab1', generation: 1, worker_granted: true,
      input_sha256: 'a'.repeat(64), updated_at: '' } },
  ];
  for (const response of responses) {
    await assert.rejects(reservierePhysioPublikation(/** @type {any} */ ({ db: { rpc: async () => response } })),
      (/** @type {any} */ e) => e.status === 503 && !e.message.includes('private'));
  }
});

test('Real Supabase client maps a locally rejected fetch to transport 503', async () => {
  let attempts = 0;
  const db = createClient('https://synthetic.invalid', 'synthetic-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: async () => { attempts++; throw new TypeError('synthetic private transport failure'); } },
  });
  await assert.rejects(reservierePhysioPublikation(/** @type {any} */ ({ db })),
    (/** @type {any} */ e) => e.status === 503 && e.code === 'PHYSIO_PUBLIKATION_NICHT_VERFUEGBAR'
      && !e.message.includes('private'));
  assert.ok(attempts > 0);
});

test('Finalization binds full precision CAS and result to original invoice', async () => {
  const timestamp = '2026-11-07 12:00:00.123456+00';
  const db = { async rpc(/** @type {string} */ name, /** @type {any} */ args) {
    assert.equal(name, 'abrechnung_physio_finalize');
    assert.equal(args.p_expected_updated_at, timestamp);
    assert.equal(args.p_generation, 3);
    assert.deepEqual(args.p_manifest, [{ id: 'artifact' }]);
    return { data: { ok: true, state: 'published', abrechnungId: 'ab1' } };
  } };
  const args = /** @type {any} */ ({ db, abrechnungId: 'ab1', generation: 3, expectedUpdatedAt: timestamp, manifest: [{ id: 'artifact' }] });
  assert.equal((await finalisierePhysioPublikation(args)).abrechnungId, 'ab1');
  await assert.rejects(finalisierePhysioPublikation({ ...args, abrechnungId: 'other' }), (/** @type {any} */ e) => e.status === 503);
});

test('Abort adapter binds owner/key/generation and verifies aborted result for same invoice', async () => {
  const db = { async rpc(/** @type {string} */ name, /** @type {any} */ args) {
    assert.equal(name, 'abrechnung_physio_abort');
    assert.deepEqual(args, { p_owner: 'o1', p_abrechnung: 'ab1', p_key: 'k', p_generation: 3, p_grund: 'PHYSIO_X' });
    return { data: { state: 'aborted', abrechnungId: 'ab1' } };
  } };
  const a = { db, ownerId: 'o1', abrechnungId: 'ab1', key: 'k', generation: 3, grund: 'PHYSIO_X' };
  assert.equal((await abbrechePhysioPublikation(a)).state, 'aborted');
  await assert.rejects(abbrechePhysioPublikation({ ...a, abrechnungId: 'other' }), (/** @type {any} */ e) => e.status === 503);
});

test('Physio upload receipts follow byte and format checks; failures never publish or delete', async () => {
  for (const failure of [null, 'hash', 'format', 'receipt']) {
    /** @type {string[]} */
    const calls = [];
    const original = Buffer.from('synthetic payload');
    const db = {
      rpc: async (/** @type {string} */ name, /** @type {any} */ args) => {
        calls.push(name);
        if (name === 'artefakt_reserve') return { data: 'artifact1' };
        if (name === 'physio_artefakt_readback') {
          assert.equal(args.p_generation, 2);
          assert.equal(args.p_bytes, original.length);
          assert.equal(args.p_package_sha256, 'b'.repeat(64));
          assert.equal(calls.at(-2), 'format');
          return { data: failure !== 'receipt' };
        }
        assert.equal(name, 'artefakt_upload_done');
        return { data: true };
      },
      storage: { from: () => ({
        upload: async (/** @type {string} */ path, /** @type {any} */ bytes, /** @type {any} */ options) => {
          calls.push('upload'); assert.equal(options.upsert, false);
          assert.deepEqual(bytes, original); return { data: { path } };
        },
        download: async () => {
          calls.push('download');
          return { data: new Blob([failure === 'hash' ? 'corrupted' : original]) };
        },
        remove: async () => { throw new Error('must never delete'); },
      }) },
    };
    const operation = reserviereUndLadeHoch({ db, ownerId: 'o1', abrechnungId: 'ab1',
      pfad: 'o1/ab1/physio-v1/2/synthetic.dta', kind: 'unsigned', role: 'dta',
      bytes: original, contentType: 'application/octet-stream',
      physio: { generation: 2, packageSha256: 'b'.repeat(64) },
      pruefeReadback: () => {
        calls.push('format');
        if (failure === 'format') throw Object.assign(new Error('invalid syntax'), { status: 422 });
      },
    });
    if (failure) await assert.rejects(operation);
    else assert.equal((await operation).registryId, 'artifact1');
    assert.equal(calls.includes('physio_artefakt_readback'), !['hash', 'format'].includes(failure || ''));
    assert.ok(!calls.includes('artefakt_publish'));
    assert.ok(!calls.includes('abrechnung_physio_finalize'));
  }
});

test('Invalid Physio upload contract fails before registry or storage side effects', async () => {
  for (const extra of /** @type {Array<Record<string, any>>} */ ([
    { physio: { generation: 0, packageSha256: 'b'.repeat(64) }, pruefeReadback: () => {} },
    { physio: { generation: 2, packageSha256: 'bad' }, pruefeReadback: () => {} },
    { physio: { generation: 2, packageSha256: 'b'.repeat(64) } },
  ])) {
    let calls = 0;
    await assert.rejects(reserviereUndLadeHoch(/** @type {any} */ ({ db: { rpc: async () => { calls++; } },
      kind: 'unsigned', role: 'dta', bytes: Buffer.from('synthetic'), ...extra })), (/** @type {any} */ e) => e.status === 422);
    assert.equal(calls, 0);
  }
});

test('Package hash comes from PostgreSQL physio_v1_hash and must be 64 lowercase hex', async () => {
  const paket = { b: 1, a: [2] };
  const hash = 'ab'.repeat(32);
  const db = { async rpc(/** @type {string} */ name, /** @type {any} */ args) {
    assert.equal(name, 'physio_v1_hash');
    assert.deepEqual(args, { p_value: paket });
    return { data: hash };
  } };
  assert.equal(await berechnePhysioPaketHash({ db, paket }), hash);
  for (const data of ['AB'.repeat(32), 'ab'.repeat(31), null, 5]) {
    await assert.rejects(berechnePhysioPaketHash({ db: { rpc: async () => ({ data }) }, paket }),
      (/** @type {any} */ e) => e.status === 503);
  }
});
