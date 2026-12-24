import test from 'node:test';
import assert from 'node:assert/strict';
import { neuanmeldungOffen } from '../api/_lib/neuanmeldung.js';

/** @param {string} modul @param {any} req */
async function rufe(modul, req) {
  const { default: handler } = await import(modul);
  /** @type {{ status: number, body: any }} */
  const aus = { status: 0, body: null };
  const res = {
    statusCode: 200, writableEnded: false, setHeader() {},
    end(/** @type {string} */ s) { aus.status = this.statusCode; aus.body = JSON.parse(s); this.writableEnded = true; },
  };
  await handler(req, /** @type {any} */ (res));
  return aus;
}

test('Selbstanmeldung: ohne Env geschlossen, nur "an" öffnet', () => {
  assert.equal(neuanmeldungOffen({}), false);
  assert.equal(neuanmeldungOffen({ SAAS_NEUANMELDUNG: '1' }), false);
  assert.equal(neuanmeldungOffen({ SAAS_NEUANMELDUNG: 'an' }), true);
});

test('Geschlossen: alle drei öffentlichen Wege antworten 410 ohne einen einzigen Netzaufruf', async () => {
  const vorher = { fetch: globalThis.fetch, env: process.env.SAAS_NEUANMELDUNG, preis: process.env.STRIPE_PRICE_STARTER_MONTHLY };
  delete process.env.SAAS_NEUANMELDUNG;
  process.env.STRIPE_PRICE_STARTER_MONTHLY = 'price_synthetic';
  let aufrufe = 0;
  globalThis.fetch = /** @type {any} */ (async () => { aufrufe++; throw new Error('kein Netz erlaubt'); });
  try {
    for (const [modul, body] of /** @type {[string, any][]} */ ([
      ['../api/onboarding/check-email.js', { email: 'a@example.invalid' }],
      ['../api/onboarding/pending.js', { email: 'a@example.invalid', password: 'x', onboarding_data: {} }],
      ['../api/stripe/create-checkout-session.js', { planSlug: 'starter', interval: 'month', pending_id: 'p1' }],
    ])) {
      const { status, body: antwort } = await rufe(modul, { method: 'POST', headers: {}, query: {}, body });
      assert.equal(status, 410, modul);
      assert.equal(antwort.code, 'NEUANMELDUNG_GESCHLOSSEN', modul);
    }
    assert.equal(aufrufe, 0);
  } finally {
    globalThis.fetch = vorher.fetch;
    if (vorher.env !== undefined) process.env.SAAS_NEUANMELDUNG = vorher.env;
    if (vorher.preis === undefined) delete process.env.STRIPE_PRICE_STARTER_MONTHLY; else process.env.STRIPE_PRICE_STARTER_MONTHLY = vorher.preis;
  }
});
