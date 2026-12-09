// GET /api/entitlements — Paket, Grenzen und aktuelle Nutzung der eigenen Praxis.
// Eine Quelle fuer die Oberflaeche (ersetzt PLAN_EMPLOYEE_LIMITS/ENTERPRISE_PLANS in dashboard.js).
// Jede angemeldete Person darf lesen (Inhaber:in und Mitarbeiter:in sehen dieselben Grenzen);
// es gibt keine Schreibwirkung. Der Server bleibt die einzige Stelle, die Grenzen durchsetzt.

import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../ai/auth.js';
import { istKutu } from '../lib/dagitim.js';
import { entitlementsFuer, vertretungStand } from '../lib/entitlements.js';
import { ladeUeberschreibung } from '../lib/praxis-ueberschreibung.js';
import { zaehleNutzung } from '../lib/praxis-nutzung.js';

/**
 * @param {object} o
 * @param {any} o.supabase  service_role-Client
 * @param {any} [o.auth]    Ersatz fuer requireAuth (Tests)
 * @param {() => boolean} [o.kutu] Ersatz fuer istKutu (Tests)
 * @param {() => any} [o.lizenz]   liefert die verifizierte Lizenz oder null (Schritt 4)
 * @param {() => any} [o.lizenzZustand] Anzeigezustand (Laufzeit, Hinweis) fuer "Paket & Abo"; nur Box
 */
export function createEntitlementsRouter({ supabase, auth = requireAuth, kutu = istKutu, lizenz = () => null, lizenzZustand = () => null }) {
  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Zu viele Anfragen. Bitte warten Sie eine Minute.' },
  });

  const router = Router();
  router.get('/entitlements', limiter, auth, async (/** @type {any} */ req, /** @type {any} */ res) => {
    try {
      const tenantId = req.auth.tenantId;
      const { data: owner, error: oErr } = await supabase
        .from('profiles')
        .select('id, plan, plan_status')
        .eq('id', tenantId)
        .maybeSingle();
      if (oErr || !owner) return res.status(404).json({ error: 'Praxis nicht gefunden.' });

      const ent = entitlementsFuer({ istKutu: kutu(), plan: owner.plan, planStatus: owner.plan_status, lizenz: lizenz(), ueberschreibung: kutu() ? null : await ladeUeberschreibung(supabase, tenantId) });

      // Eine Zählregel für Kunde und Betreiber (lib/praxis-nutzung.js, Regel der DB 0147). Box zählt wie ihr
      // Standort-Trigger alle Standorte, SaaS nur nicht archivierte (0153).
      let nutzung;
      try {
        nutzung = await zaehleNutzung(supabase, tenantId, { archivFilter: !kutu() });
      } catch {
        return res.status(500).json({ error: 'Nutzung konnte nicht ermittelt werden.' });
      }

      // Vertretung (0176): nur Box. Ohne Zeile oder Spalten bleibt das Feld null.
      let vertretung = null;
      if (kutu()) {
        const { data: zeile, error: vErr } = await supabase.from('box_lizenz_status')
          .select('paket, modus, uhr_stand, vertretung_bis, vertretung_jahr, vertretung_anzahl').maybeSingle();
        if (!vErr && zeile) vertretung = vertretungStand(zeile);
      }

      res.set('Cache-Control', 'no-store');
      return res.json({
        ...ent,
        nutzung,
        lizenz: kutu() ? lizenzZustand() : null,
        vertretung,
      });
    } catch (err) {
      console.error('[entitlements] fehlgeschlagen:', /** @type {Error} */ (err)?.message || err);
      return res.status(500).json({ error: 'Berechtigungen konnten nicht ermittelt werden.' });
    }
  });
  return router;
}
