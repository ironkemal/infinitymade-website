// Phase E (09.12.2026): POST /api/kiosk/pin/reset — echte Route aus server.js im vm-Kontext (guvenlik W-E-KIOSK-1).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { anmeldungFrisch, REAUTH_MINUTEN } from './lib/frische-anmeldung.js';

const source = readFileSync(new URL('./server.js', import.meta.url), 'utf8');
const route = source.slice(source.indexOf('const kioskPinResetLimiter = rateLimit({'), source.indexOf('// POST /api/kiosk/audit'));
const UUID = '11111111-1111-4111-8111-111111111111';
const tok = (minAlt) => `x.${Buffer.from(JSON.stringify({ amr: [{ method: 'password', timestamp: Math.floor((Date.now() - minAlt * 60_000) / 1000) }] })).toString('base64url')}.y`;

async function run({ auth, body, token = tok(1), profiles = [] }) {
  let handler; const writes = []; const audits = [];
  const tabelle = (name) => {
    let rows = name === 'profiles' ? profiles.slice() : [];
    const q = {
      select() { return q; },
      eq(k, v) { rows = rows.filter((r) => r[k] === v); q._f = { ...(q._f || {}), [k]: v }; return q; },
      maybeSingle: async () => ({ data: rows[0] || null, error: null }),
      delete() { writes.push({ name, art: 'delete' }); return q; },
      update(v) { writes.push({ name, art: 'update', v }); return q; },
      upsert: async (v) => { writes.push({ name, art: 'upsert', v }); return { error: null }; },
      then(res) { return Promise.resolve({ error: null }).then(res); },
    };
    return q;
  };
  vm.runInNewContext(route, {
    rateLimit: () => 'limiter', requireAuthAI: 'auth', UUID_RE: /^[0-9a-f-]{36}$/i, KIOSK_WEAK_PINS: new Set(['1234']),
    kioskHashPin: async (p) => 'hash:' + p, anmeldungFrisch, REAUTH_MINUTEN, console,
    kioskAudit: (_req, action, meta) => audits.push({ action, meta }),
    supabase: { from: tabelle },
    app: { post: (_p, _a, _l, fn) => { handler = fn; } },
  });
  let status = 200, result;
  const res = { status(n) { status = n; return this; }, json(v) { result = v; return this; } };
  await handler({ auth, body, headers: { authorization: 'Bearer ' + token } }, res);
  return { status, result, writes, audits };
}

const owner = { userId: 'owner', tenantId: 'owner', role: 'owner' };
const team = { userId: 'emp', tenantId: 'owner', role: 'employee' };

test('eigene PIN: nur mit frischer Anmeldung, neue PIN im selben Aufruf', async () => {
  const alt = await run({ auth: team, body: { pin: '4826' }, token: tok(REAUTH_MINUTEN + 5) });
  assert.equal(alt.status, 401); assert.equal(alt.result.error, 'REAUTH_NOETIG'); assert.equal(alt.writes.length, 0);
  assert.equal(alt.audits[0].action, 'kiosk_pin_reset_denied');
  const frisch = await run({ auth: team, body: { pin: '4826' } });
  assert.equal(frisch.status, 200);
  assert.deepEqual(frisch.writes.find((w) => w.art === 'upsert').v.pin_hash, 'hash:4826');
  assert.equal(frisch.audits[0].action, 'kiosk_pin_reset');
  assert.equal((await run({ auth: team, body: { pin: '1234' } })).status, 400);
  assert.equal((await run({ auth: team, body: { pin: '12a4' } })).status, 400);
});

test('Inhaber:in löscht nur PINs eigener Angestellter, sonst 403/404', async () => {
  const profiles = [{ id: UUID, role: 'employee', owner_id: 'owner' }, { id: '22222222-2222-4222-8222-222222222222', role: 'employee', owner_id: 'fremd' }];
  assert.equal((await run({ auth: team, body: { mitarbeiter_id: UUID }, profiles })).status, 403);
  assert.equal((await run({ auth: { ...owner, tenantId: 'x' }, body: { mitarbeiter_id: UUID }, profiles })).status, 403);
  const fremd = await run({ auth: owner, body: { mitarbeiter_id: '22222222-2222-4222-8222-222222222222' }, profiles });
  const unbekannt = await run({ auth: owner, body: { mitarbeiter_id: '33333333-3333-4333-8333-333333333333' }, profiles });
  const kaputt = await run({ auth: owner, body: { mitarbeiter_id: 'x' }, profiles });
  for (const r of [fremd, unbekannt, kaputt]) { assert.equal(r.status, 404); assert.equal(r.writes.length, 0); }
  assert.equal(JSON.stringify(fremd.result), JSON.stringify(unbekannt.result));   // vm-Objekte: über JSON vergleichen
  const ok = await run({ auth: owner, body: { mitarbeiter_id: UUID, pin: '4826' }, profiles, token: tok(500) });
  assert.equal(ok.status, 200);
  assert.ok(ok.writes.some((w) => w.name === 'kiosk_pins' && w.art === 'delete'));
  assert.ok(!ok.writes.some((w) => w.art === 'upsert'), 'nie eine fremde PIN setzen');
  assert.equal(JSON.stringify(ok.audits[0]), JSON.stringify({ action: "kiosk_pin_reset_mitarbeiter", meta: { ziel: UUID } }));
});
