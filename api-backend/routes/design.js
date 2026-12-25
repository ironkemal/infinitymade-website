// Design-Entscheidung — GET /api/design/entscheidung (Aktivierungsvertrag 10.11.2026, für alle seit 25.12.2026).
//
//   Limiter → requireAuth → Entscheidung aus Env
//
// Antwort: { neu: boolean }, `Cache-Control: private, no-store`. Keine Tenant-ID, kein Grund (A19/A20).
// Das neue Design ist Standard für alle Mandanten und Rollen, SaaS und Box (Kemal, 25.12.2026, O-245).
// Die Pilotliste (DESIGN_NEU_PILOT_TENANTS / _ROLLEN) wird nicht mehr gelesen.
// Das Design erteilt keine Rechte: Rollen-, Standort- und Finanzprüfungen bleiben unverändert.
//
// Env (optional): DESIGN_NEU_AUS=1 schaltet für alle zurück auf das bisherige Aussehen (Notschalter).

import { createHash } from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../ai/auth.js';

/**
 * Rein, testbar: Neu für jede angemeldete Praxisrolle, außer der Notschalter ist gesetzt.
 * @param {{ tenantId?: string | null, role?: string | null } | null | undefined} auth
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function designNeuErlaubt(auth, env = process.env) {
  try {
    // Notschalter: jeder nicht-leere Wert außer ausdrücklich „aus" (0/false/no/off) schaltet ab.
    const aus = String(env.DESIGN_NEU_AUS || '').trim().toLowerCase();
    if (aus && !['0', 'false', 'no', 'off'].includes(aus)) return false;
    return Boolean(auth?.tenantId) && ['owner', 'employee'].includes(/** @type {string} */ (auth?.role));
  } catch { return false; }
}

/** @param {object} [o] @param {function} [o.auth] Ersatz für requireAuth (Tests) @param {Record<string, string | undefined>} [o.env] */
export function createDesignRouter({ auth = requireAuth, env = process.env } = {}) {
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    // Je Sitzung statt je IP: Mitarbeitende hinter einer Praxis-NAT teilen sich sonst das Limit und fielen bei 429 still auf Alt.
    keyGenerator: (req) => 'd:' + createHash('sha256').update(String(req.headers.authorization || '')).digest('hex').slice(0, 32),
    message: { error: 'Zu viele Anfragen. Bitte warten Sie eine Minute.' },
  });
  const router = Router();
  router.get('/design/entscheidung', limiter, auth, (/** @type {{ auth?: { tenantId?: string | null, role?: string | null } }} */ req, /** @type {{ set: (k: string, v: string) => void, json: (b: unknown) => void }} */ res) => {
    res.set('Cache-Control', 'private, no-store');
    res.json({ neu: designNeuErlaubt(req.auth, env) });
  });
  return router;
}
