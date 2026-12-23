import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'https://db.example';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test';
const { default: handler } = await import('../api/demo-booking.js');

/** @param {() => Promise<Response>} antwort */
async function frage(antwort) {
  const echt = globalThis.fetch;
  globalThis.fetch = /** @type {typeof fetch} */ (antwort);
  let body = '';
  /** @type {any} */
  const res = { statusCode: 200, setHeader() {}, getHeader() {}, status(/** @type {number} */ s) { res.statusCode = s; return res; }, json(/** @type {any} */ b) { body = JSON.stringify(b); }, send(/** @type {string} */ b) { body = b; }, end(/** @type {string} */ b) { if (b) body = b; }, on() {}, once() {} };
  try { await handler(/** @type {any} */ ({ method: 'GET', url: '/api/demo-booking', headers: {}, query: { action: 'availability', date: '2027-01-12' } }), res); } finally { globalThis.fetch = echt; }
  return { status: res.statusCode, body: JSON.parse(body) };
}

test('Freie Zeiten: ok nur bei echtem Datenbankergebnis, Fehler sieht nicht wie „alles frei“ aus', async () => {
  const gut = await frage(async () => new Response(JSON.stringify([{ booking_time: '10:00' }]), { status: 200 }));
  assert.deepEqual(gut, { status: 200, body: { ok: true, bookedTimes: ['10:00'] } });
  for (const kaputt of [async () => new Response('{"message":"x"}', { status: 500 }), async () => { throw new Error('netz'); }]) {
    assert.deepEqual(await frage(kaputt), { status: 200, body: { bookedTimes: [] } });
  }
});
