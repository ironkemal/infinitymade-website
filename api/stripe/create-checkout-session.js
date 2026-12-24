import { withServerlessTelemetry } from '../_lib/telemetry.js';
// POST /api/stripe/create-checkout-session
// Two flows:
//   1. Authenticated existing user: Authorization: Bearer <jwt>  (no pending_id)
//   2. New user after pending signup:  body.pending_id  (no Authorization header)
// Returns: { url } (Stripe Checkout URL)

import { getAuthedUser, adminFetch, json } from '../_lib/auth.js';
import { stripeRequest, priceIdFor, publicBaseUrl } from '../_lib/stripe.js';
import { bestandsCheckoutErlaubt } from '../_lib/plan-rang.js';
import { neuanmeldungGesperrt } from '../_lib/neuanmeldung.js';

const PUBLIC_URL = publicBaseUrl();

/**
 * @param {import('../_lib/auth.js').VercelRequest} req
 * @param {import('../_lib/auth.js').VercelResponse} res
 */
async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });

  const { pending_id, planSlug, interval, consents, reactivate } = req.body || {};

  if (!['starter', 'professional', 'klinik', 'enterprise'].includes(planSlug)) {
    return json(res, 400, { error: 'Invalid planSlug' });
  }
  if (!['month', 'year'].includes(interval)) {
    return json(res, 400, { error: 'Invalid interval' });
  }

  const priceId = priceIdFor(planSlug, interval);
  if (!priceId) return json(res, 500, { error: `Price ID not configured for ${planSlug}/${interval}` });

  const lineItems = [{ price: priceId, quantity: 1 }];

  // ── Flow 1: Authenticated existing user ──────────────────────────────────
  const rawAuth = req.headers.authorization || req.headers.Authorization;
  const authHeader = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth;
  if (authHeader?.startsWith('Bearer ')) {
    const { user, error: authError } = await getAuthedUser(req);
    if (authError || !user?.id) return json(res, 401, { error: 'Ungültiger Token.' });

    const userId = user.id;

    // Load profile to get email + existing stripe_customer_id (+ Plan/Abo für die Checkout-Regel)
    const { ok: pOk, data: profileRows } = await adminFetch(
      `/profiles?id=eq.${encodeURIComponent(userId)}&select=email,stripe_customer_id,plan,plan_status,stripe_subscription_id`
    );
    if (!pOk || !profileRows?.[0]) return json(res, 404, { error: 'Profil nicht gefunden.' });
    const profile = profileRows[0];

    // Pläne steuert Praxura: kein Zweitabo, kein höherer Plan im Selbstbedienungs-Checkout
    // (api/_lib/plan-rang.js). Reaktivierung auf gleichen/niedrigeren Plan bleibt möglich.
    const regel = bestandsCheckoutErlaubt(profile, planSlug);
    if (!regel.ok) return json(res, 409, { error: regel.text, code: regel.code });

    let customerId = profile.stripe_customer_id || null;

    if (!customerId) {
      // Create a new Stripe customer for this user
      const email = profile.email || user.email;
      const { ok: cOk, data: cData } = await stripeRequest('/customers', {
        method: 'POST',
        body: {
          email,
          metadata: { user_id: userId },
        },
        idempotencyKey: `cust_user_${userId}`,
      });
      if (!cOk) return json(res, 502, { error: 'Stripe customer creation failed', details: cData });
      customerId = cData.id;

      // Persist stripe_customer_id to profile
      await adminFetch(`/profiles?id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ stripe_customer_id: customerId }),
      });
    }

    // Create Checkout Session — no trial on reactivation
    const { ok, data } = await stripeRequest('/checkout/sessions', {
      method: 'POST',
      body: {
        mode: 'subscription',
        customer: customerId,
        line_items: lineItems,
        subscription_data: {
          ...(reactivate ? {} : { trial_period_days: 14 }),
          metadata: { user_id: userId, plan_slug: planSlug, interval },
        },
        success_url: `${PUBLIC_URL}/dashboard.html?welcome=1&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${PUBLIC_URL}/dashboard.html`,
        allow_promotion_codes: true,
        billing_address_collection: 'required',
        automatic_tax: { enabled: false },
        metadata: { user_id: userId, plan_slug: planSlug, interval },
      },
      idempotencyKey: `checkout_user_${userId}_${planSlug}_${interval}${reactivate ? '_reactivate' : ''}`,
    });

    if (!ok) return json(res, 502, { error: 'Checkout session failed', details: data });
    return json(res, 200, { url: data.url, sessionId: data.id });
  }

  // ── Flow 2: New user via pending signup ──────────────────────────────────
  if (neuanmeldungGesperrt(res)) return;
  if (!pending_id) return json(res, 400, { error: 'pending_id fehlt.' });

  // Load pending signup
  const { ok: pOk, data: pendingRows } = await adminFetch(
    `/pending_signups?id=eq.${encodeURIComponent(pending_id)}&select=*`
  );
  if (!pOk || !pendingRows?.[0]) return json(res, 404, { error: 'Pending signup not found' });
  const pending = pendingRows[0];

  // Reject if pending signup is older than 48 hours (expired)
  const createdAt = new Date(pending.created_at);
  if (Date.now() - createdAt.getTime() > 48 * 60 * 60 * 1000) {
    return json(res, 410, { error: 'Anmeldung abgelaufen. Bitte erneut registrieren.' });
  }

  // Reject if a checkout session was already created (replay prevention)
  if (pending.stripe_checkout_session_id) {
    return json(res, 409, { error: 'Checkout bereits gestartet. Bitte E-Mail prüfen.' });
  }

  // Create Stripe customer
  const { ok: cOk, data: cData } = await stripeRequest('/customers', {
    method: 'POST',
    body: {
      email: pending.email,
      name: pending.onboarding_data?.business_name || pending.email,
      metadata: { pending_id },
    },
    idempotencyKey: `cust_pending_${pending_id}`,
  });
  if (!cOk) return json(res, 502, { error: 'Stripe customer creation failed', details: cData });
  const customerId = cData.id;

  // Create Checkout Session with 14-day trial
  const { ok, data } = await stripeRequest('/checkout/sessions', {
    method: 'POST',
    body: {
      mode: 'subscription',
      customer: customerId,
      line_items: lineItems,
      subscription_data: {
        trial_period_days: 14,
        metadata: { pending_id, plan_slug: planSlug, interval },
      },
      success_url: `${PUBLIC_URL}/onboarding-success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${PUBLIC_URL}/onboarding.html?step=plan&canceled=1`,
      allow_promotion_codes: true,
      billing_address_collection: 'required',
      automatic_tax: { enabled: false },
      metadata: { pending_id, plan_slug: planSlug, interval },
    },
    idempotencyKey: `checkout_pending_${pending_id}_${planSlug}_${interval}`,
  });

  if (!ok) return json(res, 502, { error: 'Checkout session failed', details: data });

  // Store checkout session id in pending signup for webhook lookup
  await adminFetch(`/pending_signups?id=eq.${encodeURIComponent(pending_id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ stripe_checkout_session_id: data.id }),
  });

  return json(res, 200, { url: data.url, sessionId: data.id });
}

export default withServerlessTelemetry('stripe/create-checkout-session', handler);
