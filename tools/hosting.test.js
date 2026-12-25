import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { caddyfile, dateien, muster, opsDateien } from '../hosting/erzeuge.mjs';
import { erzeugeServer, WEGE } from '../hosting/web-api.mjs';
import { createMailRateLimiter } from '../api/_lib/mail-rate-limit.js';

const lade = (/** @type {string} */ p) => JSON.parse(readFileSync(new URL('../' + p, import.meta.url), 'utf8'));
const v = lade('vercel.json'), ops = lade('ops/vercel.json');

/** @param {import('node:test').TestContext} t @param {any} [wege] */
async function start(t, wege) {
  const s = erzeugeServer(wege);
  await new Promise((r) => s.listen(0, '127.0.0.1', () => r(null)));
  t.after(() => s.close());
  return `http://127.0.0.1:${/** @type {any} */ (s.address()).port}`;
}

test('jede Funktion aus api/ ist angeschlossen, keine zusätzliche', () => {
  const da = execFileSync('git', ['ls-files', 'api/*.js'], { encoding: 'utf8' }).trim().split('\n')
    .filter((d) => !d.startsWith('api/_lib/')).map((d) => d.slice(4, -3)).sort();
  assert.deepEqual(Object.keys(WEGE).sort(), da);
});

test('Auslieferung: Seiten ja, Interna nein', () => {
  const www = dateien(), o = opsDateien();
  for (const d of ['index.html', 'dashboard.html', '404.html', 'robots.txt', 'kundenbereich/kunden.js']) assert.ok(www.includes(d), d);
  for (const d of www) assert.doesNotMatch(d, /^(api|api-backend|hosting|ops|db|tools|onprem|guvenlik|\.)|\.(sql|md|py)$|^package/, d);
  assert.ok(o.includes('ops/index.html'));
  for (const d of o) assert.doesNotMatch(d, /\.(sql|md|json|mjs)$|ingest\/|tools\//, d);
});

test('Caddyfile trägt jede Regel aus vercel.json', () => {
  const c = caddyfile(v, ops);
  for (const r of v.redirects) assert.ok(c.includes(' ' + r.destination.replace(':bereich', '{re.r0.1}') + '{?query}' + (r.permanent ? ' 308' : ' 307')), r.source);
  for (const r of [...v.headers, ...ops.headers]) for (const h of r.headers) if (!h.key.startsWith('x-vercel')) assert.ok(c.includes(h.value.replace(/"/g, '\\"')), h.key);
  assert.throws(() => muster('/(?<!x)y'));
  assert.throws(() => muster('/a/:neu'));
  assert.ok(new RegExp(/** @type {string} */ (muster('/ops/:path*').re)).test('/ops/a/b'));
  assert.ok(!new RegExp(/** @type {string} */ (muster('/(dashboard|dashboard\\.html|dashboard/)').re)).test('/dashboardx'));
});

test('web-api: Wege, Abfrage, Körper, Grenzen, IP', async (t) => {
  /** @type {any} */ let sah;
  const b = await start(t, { echo: async () => ({ default: (/** @type {any} */ q, /** @type {any} */ s) => { sah = { q: q.query, b: q.body, f: q.headers['x-forwarded-for'], u: q.url }; s.status(201).json({ ok: 1 }); } }),
    kaputt: async () => ({ default: () => { throw new Error('geheim@example.de'); } }) });
  const post = (/** @type {string} */ body, h = {}) => fetch(b + '/web/echo?a=1&a=2&c=3', { method: 'POST', body, headers: { 'content-type': 'application/json', ...h } });
  const r = await post('{"x":"ü"}', { 'x-forwarded-for': '6.6.6.6', 'x-praxura-client-ip': '192.0.2.7' });
  assert.equal(r.status, 201);
  assert.deepEqual(sah, { q: { a: ['1', '2'], c: '3' }, b: { x: 'ü' }, f: '192.0.2.7', u: '/api/echo?a=1&a=2&c=3' });
  await post('{}', { 'x-forwarded-for': '6.6.6.6' });
  assert.equal(sah.f, undefined);
  assert.equal((await post('{kaputt')).status, 400);
  assert.equal((await post('"' + 'a'.repeat(1100000) + '"')).status, 413);
  assert.equal((await fetch(b + '/web/constructor')).status, 404);
  assert.equal((await fetch(b + '/echo')).status, 404);
  const k = await fetch(b + '/web/kaputt');
  assert.equal(k.status, 500);
  assert.doesNotMatch(await k.text(), /geheim/);
});

test('web-api: Stripe-Webhook erhält die unveränderten Bytes', async (t) => {
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_probe';
  const b = await start(t);
  const roh = '{ "type":"probe.unbekannt",  "data": {"object":{"n":"Müller"}} }', ts = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', 'whsec_probe').update(`${ts}.${roh}`).digest('hex');
  const sende = (/** @type {string} */ s) => fetch(b + '/web/stripe/webhook', { method: 'POST', body: roh, headers: { 'content-type': 'application/json', 'stripe-signature': `t=${ts},v1=${s}` } });
  assert.equal((await sende(sig)).status, 200);
  assert.equal((await sende('0'.repeat(64))).status, 400);
});

test('web-api: Kalender-Einrichtung bleibt zu', async (t) => {
  const b = await start(t);
  for (const q of ['action=setup-calendar&secret=x', 'action=calendar-callback&code=x', 'action=x&action=calendar-callback']) assert.equal((await fetch(b + '/web/demo-booking?' + q)).status, 404, q);
});

test('Mailbremse auf eigenem Server zählt je Besucher', () => {
  const l = createMailRateLimiter({ limit: 1, isVercel: () => false, istEigenerServer: () => true });
  const q = (/** @type {string|undefined} */ ip) => /** @type {any} */ ({ headers: { 'x-praxura-client-ip': ip }, socket: { remoteAddress: '10.0.0.1' } });
  assert.equal(l(q('192.0.2.1'), 'contact').allowed, true);
  assert.equal(l(q('192.0.2.2'), 'contact').allowed, true);
  assert.equal(l(q('192.0.2.1'), 'contact').allowed, false);
  assert.equal(l(q(undefined), 'contact').allowed, true);
  assert.equal(l(q('unsinn'), 'contact').allowed, false);
});
