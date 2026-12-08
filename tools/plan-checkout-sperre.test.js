// Checkout-Regel für Bestandskunden (api/_lib/plan-rang.js, Plan „Pläne extern“ A-3).
import test from 'node:test';
import assert from 'node:assert/strict';
import { bestandsCheckoutErlaubt, PLAN_RANG } from '../api/_lib/plan-rang.js';
import { SAAS_MITARBEITER_LIMITS } from '../api-backend/lib/entitlements.js';

test('Planliste entspricht api-backend/lib/entitlements.js', () => {
  assert.deepEqual(Object.keys(PLAN_RANG).sort(), Object.keys(SAAS_MITARBEITER_LIMITS).sort());
});

test('laufendes Abo: kein zweiter Checkout, auch nicht für denselben Plan', () => {
  for (const status of ['trial', 'active', 'past_due']) {
    const r = bestandsCheckoutErlaubt({ plan: 'klinik', plan_status: status, stripe_subscription_id: 'sub_x' }, 'starter');
    assert.equal(r.ok, false);
    assert.equal(r.ok === false && r.code, 'ABO_LAEUFT');
  }
});

test('höherer Plan als bisher: nur per Anfrage', () => {
  const r = bestandsCheckoutErlaubt({ plan: 'professional', plan_status: 'canceled', stripe_subscription_id: 'sub_alt' }, 'klinik');
  assert.equal(r.ok === false && r.code, 'PLAN_PER_ANFRAGE');
  assert.equal(bestandsCheckoutErlaubt({ plan: null, plan_status: 'trial' }, 'professional').ok, false, 'ohne Plan gilt starter');
  assert.equal(bestandsCheckoutErlaubt({ plan: 'starter' }, 'unbekannt').ok, false);
});

test('Reaktivierung auf gleichen oder niedrigeren Plan bleibt möglich', () => {
  assert.equal(bestandsCheckoutErlaubt({ plan: 'klinik', plan_status: 'canceled', stripe_subscription_id: 'sub_alt' }, 'klinik').ok, true);
  assert.equal(bestandsCheckoutErlaubt({ plan: 'klinik', plan_status: 'expired' }, 'starter').ok, true);
  assert.equal(bestandsCheckoutErlaubt({ plan: 'professional', plan_status: 'trial' }, 'professional').ok, true, 'Ops-Testkonto ohne Stripe zahlt eigenen Plan');
});
