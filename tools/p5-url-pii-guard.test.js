// P5-Regressionswächter (02.12.2026):
// Verhindert, dass personenbezogene Patienten- oder Kontodaten wieder als Filter
// in PostgREST-GET-URLs (.eq/.ilike/.in/.or) oder eigenen GET-Query-Strings landen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Sammelt alle produktiven Frontend-JS-Dateien (ohne Tests und ohne reine B2B-Suche auf scraper_data).
 * @returns {string[]}
 */
function sammleFrontendDateien() {
  const ergebnis = ['dashboard.js', 'booking-request.js', 'onboarding.js', 'booking.js']
    .filter((f) => fs.existsSync(path.join(ROOT, f)));

  for (const ordner of ['module', 'widget']) {
    const voll = path.join(ROOT, ordner);
    if (!fs.existsSync(voll)) continue;
    for (const eintrag of fs.readdirSync(voll)) {
      if (!eintrag.endsWith('.js') || eintrag.endsWith('.test.js')) continue;
      const rel = `${ordner}/${eintrag}`;
      // B2B-Akquise sucht öffentliche Firmen/Ärzte in scraper_data (keine Patientendaten, auf Box entfernt).
      if (rel === 'module/lead-suche.js') continue;
      ergebnis.push(rel);
    }
  }
  return ergebnis;
}

const VERBOTENE_POSTGREST_SPALTEN = [
  'customer_phone',
  'customer_phone_normalized',
  'customer_name',
  'customer_email',
  'phone',
  'phone_normalized',
  'first_name',
  'last_name',
  'geburtsdatum',
  'to_email',
  'patient_name',
  'versichertennummer',
  'email',
];

const RE_DIREKT_FILTER = new RegExp(
  `\\.(?:eq|neq|ilike|like|in)\\(\\s*['"](?:${VERBOTENE_POSTGREST_SPALTEN.join('|')})['"]`,
  'i'
);

const RE_OR_PII = new RegExp(
  `\\b(?:${VERBOTENE_POSTGREST_SPALTEN.join('|')})\\.(?:eq|ilike|like|in)\\.`,
  'i'
);

test('P5: Keine personenbezogenen Filter in PostgREST-GET-URLs im Frontend', () => {
  /** @type {string[]} */
  const funde = [];

  for (const rel of sammleFrontendDateien()) {
    const zeilen = fs.readFileSync(path.join(ROOT, rel), 'utf8').split(/\r?\n/);
    for (let i = 0; i < zeilen.length; i += 1) {
      const z = zeilen[i];
      if (/^\s*(\/\/|\*)/.test(z)) continue;
      if (RE_DIREKT_FILTER.test(z)) {
        funde.push(`${rel}:${i + 1} -> ${z.trim()}`);
      } else if (RE_OR_PII.test(z) && !/^\s*['"]/.test(z.trim())) {
        funde.push(`${rel}:${i + 1} -> ${z.trim()}`);
      }
    }
  }

  assert.deepEqual(funde, [], `P5-Verstöße (PII in PostgREST-GET-Filter):\n${funde.join('\n')}`);
});

test('P5: Schnellerfassung in dashboard.js filtert leads nicht per ilike(title, Name)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'dashboard.js'), 'utf8');
  assert.doesNotMatch(src, /\.ilike\(\s*['"]title['"]/);
});

test('P5: /patients/lookup und /api/onboarding/check-email senden PII per POST-Body statt GET-Query', () => {
  const br = fs.readFileSync(path.join(ROOT, 'booking-request.js'), 'utf8');
  assert.doesNotMatch(br, /\/patients\/lookup\?/);
  assert.match(br, /apiFetch\('\/patients\/lookup',\s*\{\s*method:\s*'POST'/);

  const ob = fs.readFileSync(path.join(ROOT, 'onboarding.js'), 'utf8');
  assert.doesNotMatch(ob, /\/api\/onboarding\/check-email\?/);
  assert.match(ob, /fetch\('\/api\/onboarding\/check-email',\s*\{\s*method:\s*'POST'/s);
});

test('P5: api/onboarding/check-email.js akzeptiert POST mit JSON-Body { email }', async () => {
  const origFetch = globalThis.fetch;
  const origUrl = process.env.SUPABASE_URL;
  const origKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = 'https://synthetic.supabase.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
  process.env.SAAS_NEUANMELDUNG = 'an'; // Default ist geschlossen (api/_lib/neuanmeldung.js)

  /** @type {string[]} */
  const upstreamUrls = [];
  globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ url) => {
    upstreamUrls.push(String(url));
    return new Response(JSON.stringify([{ id: 'u-1' }]), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    const mod = await import('../api/onboarding/check-email.js');
    const handler = mod.default;

    /** @param {any} req */
    const call = async (req) => {
      /** @type {{ statusCode: number, body: any }} */
      const out = { statusCode: 200, body: null };
      const res = {
        statusCode: 200,
        setHeader() {},
        status(/** @type {number} */ code) { this.statusCode = code; out.statusCode = code; return this; },
        json(/** @type {any} */ data) { out.statusCode = this.statusCode; out.body = data; return this; },
        end(/** @type {any} */ chunk) {
          out.statusCode = this.statusCode;
          if (typeof chunk === 'string' && chunk) out.body = JSON.parse(chunk);
          return this;
        },
      };
      await handler(req, /** @type {any} */ (res));
      return out;
    };

    const okRes = await call({ method: 'POST', body: { email: '  Test@Example.Invalid ' }, query: {} });
    assert.equal(okRes.statusCode, 200);
    assert.deepEqual(okRes.body, { exists: true });
    assert.equal(upstreamUrls.length, 1);

    const badRes = await call({ method: 'POST', body: { email: 'keine-mail' }, query: {} });
    assert.equal(badRes.statusCode, 400);

    const wrongMethod = await call({ method: 'DELETE', body: {}, query: {} });
    assert.equal(wrongMethod.statusCode, 405);
  } finally {
    delete process.env.SAAS_NEUANMELDUNG;
    globalThis.fetch = origFetch;
    if (origUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = origUrl;
    if (origKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = origKey;
  }
});
