// GET /api/praxis-export — Gesamtexport der Praxisdaten als ein ZIP (Konsey 21.12.2026, Kutu Vertragsende).
// Nur der Inhaber (requireOwner: Rolle owner und userId = tenantId), nur die eigene Praxis. Als GET bleibt der
// Export im Lesemodus (Vertragsende) offen. Der Browser lädt per fetch mit Authorization-Header als Blob
// (nie ?token=, wie dsgvo-client.js).
import express from 'express';
import rateLimit from 'express-rate-limit';
import { createClient } from '@supabase/supabase-js';
import { requireAuth, requireOwner } from '../ai/auth.js';
import { logAccess } from '../_lib/access-log.js';
import { praxisExportSchreiben } from '../lib/praxis-export.js';
import { istKutu as defaultIstKutu } from '../lib/dagitim.js';

/**
 * @param {{ supabase?: any, istKutu?: () => boolean, requireAuth?: any, requireOwner?: any, skipRateLimit?: boolean, jetzt?: () => Date }} [options]
 */
export function createPraxisExportRouter(options = {}) {
  const router = express.Router();
  let supabase = options.supabase || null;
  const db = () => supabase || (supabase = createClient(/** @type {string} */ (process.env.SUPABASE_URL), /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY), { auth: { persistSession: false } }));
  const kutu = options.istKutu || defaultIstKutu;
  const auth = options.requireAuth || requireAuth;
  const owner = options.requireOwner || requireOwner;
  const jetzt = options.jetzt || (() => new Date());
  const keinLimit = (/** @type {any} */ _q, /** @type {any} */ _r, /** @type {any} */ n) => n();
  // Ein großer Export belastet die Datenbank: 3 je Stunde und Inhaber, nur einer gleichzeitig.
  const limiter = options.skipRateLimit ? keinLimit : rateLimit({
    windowMs: 60 * 60 * 1000, limit: 3, standardHeaders: 'draft-7', legacyHeaders: false,
    keyGenerator: (/** @type {any} */ req) => String(req.auth?.userId || req.ip),
    message: { error: 'Zu viele Export-Anfragen. Bitte warten Sie eine Stunde.' },
  });
  /** @type {Set<string>} */
  const laufend = new Set();

  router.get('/praxis-export', auth, owner, limiter, async (/** @type {any} */ req, /** @type {any} */ res) => {
    const ownerId = String(req.auth.tenantId);
    if (laufend.has(ownerId)) return res.status(409).json({ error: 'Ein Export läuft bereits. Bitte warten.' });
    laufend.add(ownerId);
    const client = db();
    const t = jetzt();
    try {
      res.status(200);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', `attachment; filename="praxura-praxisexport-${t.toISOString().slice(0, 10)}.zip"`);
      res.setHeader('Cache-Control', 'no-store');
      const manifest = await praxisExportSchreiben(client, {
        ownerId, istKutu: kutu(), jetzt: t,
        schreibe: (/** @type {Buffer} */ b) => new Promise((ok, fehl) => { res.write(b, (e) => (e ? fehl(e) : ok(undefined))); }),
      });
      await logAccess(client, {
        userId: req.auth.userId, ownerId, method: 'GET', path: req.path, resource: 'praxis', resourceId: ownerId,
        action: 'praxis_export', ip: req.ip, statusCode: 200,
        metadata: { tabellen: manifest.tabellen.length, dokumente: manifest.dokumente.length, vollstaendig: manifest.vollstaendig },
      });
      return res.end();
    } catch (err) {
      console.error('[praxis-export] Fehler:', /** @type {Error} */ (err)?.message || err);
      // Ein halbes ZIP darf nie wie ein fertiges aussehen: Verbindung abbrechen statt sauber beenden.
      if (res.headersSent) return res.destroy();
      return res.status(500).json({ error: 'Export konnte nicht erstellt werden' });
    } finally {
      laufend.delete(ownerId);
    }
  });

  return router;
}

export default createPraxisExportRouter();
