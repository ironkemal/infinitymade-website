// Selbstanmeldung zum alten Cloud-Abo (SaaS): seit 23.12.2026 geschlossen.
//
// Verkauft wird nur die Box (K1); das SaaS dient Demo und Test. Bis dahin konnte jeder Fremde über
// app.praxura.de/onboarding.html ein echtes Stripe-Abo starten. Gesperrt ist NUR der Weg ohne Konto
// (check-email, pending, Checkout mit `pending_id`); bestehende Konten (Checkout mit JWT, Portal,
// Webhook) laufen unverändert weiter.
//
// Wieder öffnen: Vercel-Env `SAAS_NEUANMELDUNG=an` (Default ohne Env = geschlossen).

import { json } from './auth.js';

export const NEUANMELDUNG_GESCHLOSSEN = Object.freeze({
  code: 'NEUANMELDUNG_GESCHLOSSEN',
  error: 'Eine Online-Registrierung gibt es derzeit nicht. Schreiben Sie uns gern an kontakt@praxura.de.',
});

/** @param {Record<string, string | undefined>} [env] */
export function neuanmeldungOffen(env = process.env) {
  return String(env.SAAS_NEUANMELDUNG || '').trim() === 'an';
}

/**
 * Antwortet mit 410, wenn die Selbstanmeldung geschlossen ist.
 * @param {import('./auth.js').VercelResponse} res
 * @returns {boolean} true = Antwort ist raus, Handler muss enden
 */
export function neuanmeldungGesperrt(res) {
  if (neuanmeldungOffen()) return false;
  json(res, 410, { ...NEUANMELDUNG_GESCHLOSSEN });
  return true;
}
