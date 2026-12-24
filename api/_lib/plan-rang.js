// Plan-Rangfolge und Checkout-Regel für Bestandskunden (Melih 07.12.2026, Plan „Pläne extern“ A-3).
//
// Pläne und Module steuert Praxura (Ops). Ein Bestandskunde darf über den Stripe-Checkout
// keinen höheren Plan selbst buchen und kein zweites Abo neben dem laufenden anlegen
// (create-checkout-session legte bisher ein neues Abo an, das alte lief weiter).
// Höherer Plan = Anfrage im Dashboard („Plan erweitern anfragen“) → Ops gibt frei.
//
// Erlaubt bleiben: Neuanmeldung (Flow 2, eigener Weg; seit 23.12.2026 zu, siehe neuanmeldung.js) und die Reaktivierung eines beendeten
// Kontos auf denselben oder einen niedrigeren Plan.
//
// Spiegel der Planliste in api-backend/lib/entitlements.js (SAAS_MITARBEITER_LIMITS); die
// Vercel-Funktionen können api-backend nicht importieren.

/** Rang je Plan: höher = mehr Leistung. */
export const PLAN_RANG = Object.freeze({ starter: 1, professional: 2, klinik: 3, enterprise: 4 });

/** Status, bei denen ein Abo läuft (Stripe zieht ab). */
const LAUFENDE_STATUS = new Set(['trial', 'active', 'past_due']);

export const PLAN_PER_ANFRAGE_TEXT =
  'Einen höheren Plan schaltet Praxura für Sie frei. Bitte nutzen Sie im Dashboard unter Einstellungen → Abonnement „Plan erweitern anfragen“.';
export const ABO_LAEUFT_TEXT =
  'Ihr Abonnement läuft bereits. Zahlungsdaten ändern Sie unter „Abonnement verwalten“; einen anderen Plan schaltet Praxura auf Anfrage frei.';

/**
 * Darf ein angemeldeter Bestandskunde einen Checkout für `planSlug` starten?
 * @param {{ plan?: string|null, plan_status?: string|null, stripe_subscription_id?: string|null } | null | undefined} profil
 * @param {string} planSlug  bereits gegen die Planliste geprüft
 * @returns {{ ok: true } | { ok: false, code: 'ABO_LAEUFT' | 'PLAN_PER_ANFRAGE', text: string }}
 */
export function bestandsCheckoutErlaubt(profil, planSlug) {
  const status = String(profil?.plan_status || '').toLowerCase();
  if (profil?.stripe_subscription_id && LAUFENDE_STATUS.has(status)) {
    return { ok: false, code: 'ABO_LAEUFT', text: ABO_LAEUFT_TEXT };
  }
  const bisher = /** @type {Record<string, number>} */ (PLAN_RANG)[String(profil?.plan || 'starter').toLowerCase()] ?? PLAN_RANG.starter;
  const gewuenscht = /** @type {Record<string, number>} */ (PLAN_RANG)[String(planSlug || '').toLowerCase()];
  if (!gewuenscht || gewuenscht > bisher) {
    return { ok: false, code: 'PLAN_PER_ANFRAGE', text: PLAN_PER_ANFRAGE_TEXT };
  }
  return { ok: true };
}
