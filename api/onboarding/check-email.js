import { withServerlessTelemetry } from '../_lib/telemetry.js';
// POST /api/onboarding/check-email (P5: E-Mail im JSON-Body statt GET-URL;
// GET bleibt vorerst als Übergangs-Fallback für gecachte Onboarding-Tabs).
// Returns { exists: true/false } — used by onboarding to block duplicate registrations.
// Uses service-role to query profiles.email (avoids leaking auth internals).

import { adminFetch, json } from '../_lib/auth.js';
import { neuanmeldungGesperrt } from '../_lib/neuanmeldung.js';

/**
 * @param {import('../_lib/auth.js').VercelRequest} req
 * @param {import('../_lib/auth.js').VercelResponse} res
 */
async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });

  // Ohne offene Anmeldung verrät dieser Weg nur, ob eine Adresse bei uns registriert ist.
  if (neuanmeldungGesperrt(res)) return;

  const rawEmail = req.method === 'POST' ? req.body?.email : req.query?.email;
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return json(res, 400, { error: 'Ungültige E-Mail-Adresse.' });
  }

  const { ok, data } = await adminFetch(
    `/profiles?email=eq.${encodeURIComponent(email)}&select=id&limit=1`
  );

  if (!ok) return json(res, 502, { error: 'Datenbankfehler' });

  return json(res, 200, { exists: Array.isArray(data) && data.length > 0 });
}

export default withServerlessTelemetry('onboarding/check-email', handler);
