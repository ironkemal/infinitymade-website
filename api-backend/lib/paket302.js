// Servergate S-80 (Option C, Melih 08.12.2026): Neu-Erstellen und Einreichen einer §302-Abrechnung
// gibt es nur, wenn das Paket der Praxis sie enthaelt (entitlements.abrechnung302).
// Lesen, Download und Export bleiben immer frei ("Daten werden nie gesperrt").
// Box: immer erlaubt (kein SaaS-Plan, Lizenz regelt Behandler/Standorte, nicht §302).
// Eine Paketgrenze, kein Sicherheitsmerkmal (Entscheidung gkv-302 + guvenlik, docs/ENTSCHEIDUNG-S68-S80.md):
//   - ohne/ungueltiges Bearer-Token oder unbekanntes Konto: weiter, die Route antwortet selbst (401/403);
//   - Lesefehler der Datenbank (Konto/Plan nicht ermittelbar): fail-closed, 503 statt stilles Durchlassen;
//   - gekuendigte Praxen werden NICHT gesperrt (9-Monats-Frist fuer Restforderungen).
// Ergaenzt nurInhaber der Routen, ersetzt es nicht.

import { istKutu } from './dagitim.js';
import { entitlementsFuer } from './entitlements.js';
import { ladeUeberschreibung } from './praxis-ueberschreibung.js';

/** POST-Pfade (relativ zu /api/billing), die eine Abrechnung erzeugen oder einreichen. */
const GESPERRTE_POSTS = [
  /^\/abrechnung\/create$/,
  /^\/abrechnung\/create-podologie$/,
  /^\/abrechnung\/korrektur$/,
  /^\/abrechnung\/zeile\/[^/]+\/nachforderung$/,
  /^\/abrechnung\/[^/]+\/upload-signed$/,
  /^\/abrechnung\/[^/]+\/upload-zaa$/,
  /^\/abrechnung\/[^/]+\/mark-sent$/,
  /^\/belegliste$/,
  /^\/abrechnung\/zuzahlungsforderung$/,
];

/**
 * @param {string} method
 * @param {string} pfad
 */
export function istPaket302Pfad(method, pfad) {
  // Express routet ohne Gross-/Kleinschreibung und ohne Beachtung eines Schrägstrichs am Ende
  // (case sensitive/strict routing sind aus): /Abrechnung/CREATE und /abrechnung/create/ erreichen
  // dieselbe Route. Das Gate prüft deshalb den normalisierten Pfad (Audit 09.12.2026).
  const p = String(pfad).toLowerCase().replace(/\/+$/, '');
  return String(method).toUpperCase() === 'POST' && GESPERRTE_POSTS.some((re) => re.test(p));
}

/**
 * @param {object} o
 * @param {any} o.supabase  service_role-Client
 * @param {() => boolean} [o.kutu]
 */
export function createPaket302Gate({ supabase, kutu = istKutu }) {
  return async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    if (!istPaket302Pfad(req.method, req.path) || kutu()) return next();
    try {
      const hdr = String(req.headers.authorization || '');
      const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
      if (!token) return next();
      const { data: u } = await supabase.auth.getUser(token);
      if (!u?.user) return next();
      const { data: me, error: meErr } = await supabase.from('profiles').select('id, role, owner_id').eq('id', u.user.id).maybeSingle();
      if (meErr) return nichtPruefbar(res);
      if (!me) return next();
      const tenantId = me.role === 'employee' && me.owner_id ? me.owner_id : me.id;
      const { data: owner, error: oErr } = await supabase.from('profiles').select('plan, plan_status').eq('id', tenantId).maybeSingle();
      if (oErr) return nichtPruefbar(res);
      if (!owner) return next();
      const ent = entitlementsFuer({
        istKutu: false,
        plan: owner.plan,
        planStatus: owner.plan_status,
        ueberschreibung: await ladeUeberschreibung(supabase, tenantId),
      });
      if (ent.abrechnung302) return next();
      return res.status(403).json({
        error: 'Die §302-Abrechnung ist in Ihrem Paket nicht enthalten. Vorhandene Abrechnungen bleiben les- und exportierbar.',
        code: 'PAKET_302',
      });
    } catch (err) {
      console.warn('[paket302] Gate nicht auswertbar:', /** @type {Error} */ (err)?.message || err);
      return nichtPruefbar(res);
    }
  };
}

/** @param {any} res */
function nichtPruefbar(res) {
  return res.status(503).json({ error: 'Das Paket konnte gerade nicht geprüft werden. Bitte in einem Moment erneut versuchen.', code: 'PAKET_302_PRUEFUNG' });
}
