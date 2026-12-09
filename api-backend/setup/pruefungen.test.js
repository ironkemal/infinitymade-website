import test from 'node:test';
import assert from 'node:assert/strict';
import { betriebsmarkerTest } from './pruefungen.js';

const client = (/** @type {any} */ antwort) => ({ from: () => ({ select: async () => antwort }) });

test('Betriebsmarker: leere Tabelle ist grün', async () => {
  assert.deepEqual(await betriebsmarkerTest({ adminClient: client({ data: [], error: null }) }), { status: 'ok' });
});

test('Betriebsmarker: Zeile "saas" auf der Box ist rot und nennt die Abhilfe', async () => {
  const r = await betriebsmarkerTest({ adminClient: client({ data: [{ betrieb: 'saas' }], error: null }) });
  assert.equal(r.status, 'kirmizi'); assert.match(String(r.neden), /DELETE FROM praxura_betrieb/);
});

test('Betriebsmarker: Tabelle fehlt (Schema < 0154) → grün; anderer Lesefehler → atlandi, nie still grün', async () => {
  assert.equal((await betriebsmarkerTest({ adminClient: client({ data: null, error: { code: '42P01', message: 'relation "praxura_betrieb" does not exist' } }) })).status, 'ok');
  assert.equal((await betriebsmarkerTest({ adminClient: client({ data: null, error: { code: '500', message: 'boom' } }) })).status, 'atlandi');
  assert.equal((await betriebsmarkerTest({ adminClient: { from: () => { throw new Error('x'); } } })).status, 'atlandi');
});
