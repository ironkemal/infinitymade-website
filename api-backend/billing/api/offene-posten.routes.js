// GET /api/billing/offene-posten — alle offenen Forderungen an Patienten und BG (Ops #419, Restplan Schritt 5). Nur Lesen.
//
// Inhaber: alles. Mitarbeiter: nur mit dem Recht „abrechnung“ und nur die Praxen, für die sie es haben. Posten ohne
// Praxiszuordnung sieht ein Mitarbeiter nur, wenn er das Recht für alle Praxen des Inhabers hat; Rechnungen ohne Praxis
// sieht nur der Inhaber, wie in der Datenbankregel für `invoices` (guvenlik 14.12.2026).

import express from 'express';
import { requireAuth } from '../../ai/auth.js';
import { berlinHeute } from '../../lib/berlin-tag.js';
import { leseBearerToken } from '../../lib/konto-zugang.js';
import { hatAbrechnungsRecht } from '../../lib/modulrecht.js';
import { ladeOffenePosten, offeneSummen } from '../offene-posten/offene-posten.js';

/**
 * @param {{ supabase: any, auth?: any, hatRecht?: typeof hatAbrechnungsRecht, heute?: () => string }} deps
 */
export function createOffenePostenRouter({ supabase, auth = requireAuth, hatRecht = hatAbrechnungsRecht, heute = () => berlinHeute() }) {
  const router = express.Router();

  router.get('/offene-posten', auth, async (/** @type {any} */ req, /** @type {any} */ res) => {
    const { tenantId, userId, role } = req.auth;
    try {
      const alles = role === 'owner' && userId === tenantId;
      /** @type {Set<string>} */
      const erlaubt = new Set();
      let ohneZuordnung = alles;
      const { data: praxen, error } = await supabase.from('businesses').select('id').eq('owner_id', tenantId);
      if (error) throw error;
      if (!alles) {
        const token = leseBearerToken(req);
        const ergebnisse = await Promise.all(
          (praxen || []).map(async (/** @type {any} */ p) => ({
            id: p.id,
            ok: await hatRecht({ auth: { userId, role }, ownerId: tenantId, businessIds: [p.id], token }),
          }))
        );
        for (const e of ergebnisse) if (e.ok) erlaubt.add(e.id);
        if (!erlaubt.size) return res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
        ohneZuordnung = erlaubt.size === (praxen || []).length;
      }
      /** @param {{ business_id: string | null, art?: string }} p */
      const sichtbar = (p) => alles || (p.business_id ? erlaubt.has(p.business_id) : ohneZuordnung && p.art !== 'rechnung');

      const stand = await ladeOffenePosten({ supabase, tenantId, heute: heute() });
      const posten = stand.posten.filter(sichtbar);
      return res.json({
        posten: posten.map(({ business_id: _intern, ...p }) => p),
        summen: offeneSummen(posten),
        ungeklaert: stand.ungeklaert.filter(sichtbar).length,
        zuzahlung_extern: stand.zuzahlungExtern,
        nur_eigene_standorte: !alles && !ohneZuordnung,
        mehrere_standorte: (praxen || []).length > 1,
      });
    } catch (e) {
      console.error('[offene-posten]', /** @type {any} */ (e)?.code || (e instanceof Error ? e.name : 'Fehler'));
      return res.status(500).json({ error: 'Die offenen Posten konnten nicht geladen werden.' });
    }
  });

  return router;
}
