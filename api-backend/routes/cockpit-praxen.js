/**
 * Praxura Cockpit — Praxis-Verwaltung für den Betreiber (`/api/cockpit/praxen/*`)
 *
 * Läuft nur im SaaS-Backend (über `cockpit.js`, nur wenn `!istKutu()`).
 * Schritt 1 des Plans "Betreiber-Verwaltung": nur LESEN.
 *
 * DSGVO / Grenzen:
 * - Feste Spaltenliste (Whitelist), nie `select('*')`.
 * - Keine Patientendaten, keine Mitarbeiter-Personendaten (nur Zahlen).
 * - Bank, Steuer, Tokens, KIM, Telematik: nur "gesetzt / nicht gesetzt", nie der Wert.
 * - Jeder Detailabruf wird in `data_access_log` protokolliert (Wer/Wann/welche Praxis).
 *   Gelingt das Protokoll nicht, wird NICHTS ausgeliefert (fail-closed, 503).
 */

import { Router } from 'express';
import { entitlementsFuer } from '../lib/entitlements.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LISTE_MAX = 1000;
const LESE_ROLLEN = ['founder', 'tech', 'support', 'sales'];

/** Feste Spalten der Inhaber-Zeile (Whitelist). Werte nur dort, wo unkritisch. */
export const OWNER_SPALTEN = Object.freeze([
  'id', 'business_name', 'sector', 'plan', 'plan_status', 'trial_ends_at', 'billing_interval',
  'current_period_end', 'created_at', 'is_active', 'avv_accepted_at', 'agb_accepted_at',
  'deletion_scheduled_at', 'stripe_subscription_id', 'has_dta_pro', 'city', 'country',
  // nur für "gesetzt"-Flags, werden in baueEinrichtung() nie ausgegeben:
  'ik_number', 'praxis_logo_url', 'praxis_stempel_path', 'iban', 'steuernummer', 'ust_id',
  'kim_adresse', 'telematik_id', 'booking_slug', 'tablet_kiosk_pin_set',
  'ausfall_enabled', 'booking_auto_approve', 'booking_request_link_enabled',
  'gps_checkin_pruefen', 'datev_einstellungen',
].join(','));

const FACHBEREICH = Object.freeze({
  physiotherapy: 'physiotherapie',
  physiotherapie: 'physiotherapie',
  ergotherapy: 'ergotherapie',
  ergotherapie: 'ergotherapie',
  logopaedie: 'logopaedie',
  logopaedics: 'logopaedie',
  podologie: 'podologie',
  podology: 'podologie',
  praxis: 'interdisziplinaer',
});

/** @param {unknown} sector */
export function fachbereichVon(sector) {
  const s = String(sector || '').toLowerCase().trim();
  return /** @type {Record<string,string>} */ (FACHBEREICH)[s] || (s ? s : 'unbekannt');
}

/** @param {unknown} v */
const gesetzt = (v) => typeof v === 'string' ? v.trim().length > 0 : v != null;

/**
 * Einrichtungsstand als Ja/Nein, nie die Werte selbst.
 * @param {Record<string, any>} o
 */
export function baueEinrichtung(o) {
  const datev = o.datev_einstellungen && typeof o.datev_einstellungen === 'object'
    ? Object.keys(o.datev_einstellungen).length > 0 : false;
  return {
    ik_nummer: gesetzt(o.ik_number),
    briefkopf_logo: gesetzt(o.praxis_logo_url),
    stempel: gesetzt(o.praxis_stempel_path),
    bankverbindung: gesetzt(o.iban),
    steuernummer_oder_ust: gesetzt(o.steuernummer) || gesetzt(o.ust_id),
    kim: gesetzt(o.kim_adresse),
    telematik_id: gesetzt(o.telematik_id),
    online_buchung_adresse: gesetzt(o.booking_slug),
    online_buchung_link_aktiv: o.booking_request_link_enabled !== false,
    auto_annahme: o.booking_auto_approve === true,
    ausfallhonorar: o.ausfall_enabled === true,
    kiosk_pin: o.tablet_kiosk_pin_set === true,
    gps_pruefung: o.gps_checkin_pruefen === true,
    datev: datev,
    dta_pro: o.has_dta_pro === true,
    avv_angenommen: gesetzt(o.avv_accepted_at),
    agb_angenommen: gesetzt(o.agb_accepted_at),
  };
}

/**
 * @param {Record<string, any>} o  Inhaber-Zeile
 * @param {{ mitarbeiter: number, behandler: number, standorte: number }} nutzung
 */
export function baueGrenzen(o, nutzung) {
  const e = entitlementsFuer({ istKutu: false, plan: o.plan, planStatus: o.plan_status });
  return {
    max_mitarbeiter: e.max_mitarbeiter,
    mitarbeiter_genutzt: nutzung.mitarbeiter,
    mitarbeiter_voll: e.max_mitarbeiter != null && nutzung.mitarbeiter >= e.max_mitarbeiter,
    mehrere_standorte_erlaubt: e.mehrere_standorte,
    standorte_genutzt: nutzung.standorte,
    behandler_genutzt: nutzung.behandler,
    quelle: e.quelle,
  };
}

/**
 * @param {any} supabase
 * @param {string[]} ownerIds
 * @returns {Promise<Map<string, { mitarbeiter: number, behandler: number, standorte: number }>>}
 */
async function ladeNutzung(supabase, ownerIds) {
  const map = new Map();
  for (const id of ownerIds) map.set(id, { mitarbeiter: 0, behandler: 0, standorte: 0 });
  if (!ownerIds.length) return map;

  const [mit, bus] = await Promise.all([
    supabase.from('profiles').select('owner_id, is_active, ist_behandler').eq('role', 'employee').in('owner_id', ownerIds).limit(20000),
    supabase.from('businesses').select('owner_id').in('owner_id', ownerIds).limit(20000),
  ]);
  if (mit.error) throw mit.error;
  if (bus.error) throw bus.error;
  for (const r of mit.data || []) {
    const n = map.get(r.owner_id);
    if (!n) continue;
    if (r.is_active !== false) {
      n.mitarbeiter += 1;
      if (r.ist_behandler !== false) n.behandler += 1;
    }
  }
  for (const r of bus.data || []) {
    const n = map.get(r.owner_id);
    if (n) n.standorte += 1;
  }
  return map;
}

/**
 * @param {{ supabase: any, requireCockpitRole: (roles: string[]) => any }} deps
 */
export function createCockpitPraxenRouter({ supabase, requireCockpitRole }) {
  const router = Router();
  const auth = requireCockpitRole(LESE_ROLLEN);

  router.get('/', auth, async (req, res) => {
    try {
      if (!supabase) return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      const { data, error } = await supabase
        .from('profiles')
        .select('id, business_name, sector, plan, plan_status, trial_ends_at, created_at, is_active')
        .eq('role', 'owner')
        .order('created_at', { ascending: false })
        .limit(LISTE_MAX);
      if (error) throw error;
      const owners = data || [];
      const nutzung = await ladeNutzung(supabase, owners.map((o) => o.id));
      const praxen = owners.map((o) => {
        const n = nutzung.get(o.id) || { mitarbeiter: 0, behandler: 0, standorte: 0 };
        const g = baueGrenzen(o, n);
        return {
          id: o.id,
          name: o.business_name || 'Praxis',
          fachbereich: fachbereichVon(o.sector),
          plan: o.plan || 'starter',
          plan_status: o.plan_status,
          trial_ends_at: o.trial_ends_at || null,
          erstellt_am: o.created_at || null,
          aktiv: o.is_active !== false,
          mitarbeiter: n.mitarbeiter,
          max_mitarbeiter: g.max_mitarbeiter,
          standorte: n.standorte,
        };
      });
      return res.json({ praxen, abgeschnitten: owners.length >= LISTE_MAX });
    } catch (err) {
      console.error('[cockpit/praxen] list failed:', err?.code || err?.message);
      return res.status(500).json({ error: 'COCKPIT_PRAXEN_LIST_FAILED' });
    }
  });

  router.get('/:ownerId', auth, async (req, res) => {
    try {
      if (!supabase) return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      const ownerId = String(req.params.ownerId || '');
      if (!UUID_RE.test(ownerId)) return res.status(400).json({ error: 'INVALID_OWNER_ID' });

      const { data: o, error } = await supabase
        .from('profiles')
        .select(OWNER_SPALTEN)
        .eq('id', ownerId)
        .eq('role', 'owner')
        .maybeSingle();
      if (error) throw error;
      if (!o) return res.status(404).json({ error: 'TENANT_NOT_FOUND' });

      // Protokoll zuerst: ohne Eintrag keine Auslieferung. Bestehende Tabelle data_access_log
      // (Art. 32, 12 Monate Rotation); die Praxis sieht den Betreiberzugriff in ihrer Auskunft.
      // metadata: nur Betreiber-Kennung und Rolle, nie Praxisdaten.
      const { error: logErr } = await supabase.from('data_access_log').insert({
        owner_id: ownerId,
        method: 'GET',
        path: '/api/cockpit/praxen/:ownerId',
        resource: 'betreiber_praxis',
        resource_id: ownerId,
        action: 'read',
        metadata: { ops_member_id: req.cockpitUser?.id || null, ops_rolle: req.cockpitUser?.role || null },
      });
      if (logErr) {
        console.error('[cockpit/praxen] access log failed:', logErr.code || logErr.message);
        return res.status(503).json({ error: 'COCKPIT_ACCESS_LOG_FAILED' });
      }

      const [nutzung, bus] = await Promise.all([
        ladeNutzung(supabase, [ownerId]),
        supabase.from('businesses').select('id, business_name, sector, is_default').eq('owner_id', ownerId).limit(100),
      ]);
      if (bus.error) throw bus.error;
      const n = nutzung.get(ownerId) || { mitarbeiter: 0, behandler: 0, standorte: 0 };

      return res.json({
        id: o.id,
        name: o.business_name || 'Praxis',
        fachbereich: fachbereichVon(o.sector),
        ort: o.city || null,
        konto: {
          aktiv: o.is_active !== false,
          erstellt_am: o.created_at || null,
          loeschung_geplant: o.deletion_scheduled_at || null,
        },
        paket: {
          plan: o.plan || 'starter',
          plan_status: o.plan_status,
          trial_ends_at: o.trial_ends_at || null,
          abrechnung_intervall: o.billing_interval || null,
          periode_ende: o.current_period_end || null,
          stripe_abo: gesetzt(o.stripe_subscription_id),
        },
        grenzen: baueGrenzen(o, n),
        standorte: (bus.data || []).map((b) => ({
          name: b.business_name || 'Standort',
          fachbereich: fachbereichVon(b.sector),
          hauptstandort: b.is_default === true,
        })),
        einrichtung: baueEinrichtung(o),
      });
    } catch (err) {
      console.error('[cockpit/praxen] detail failed:', err?.code || err?.message);
      return res.status(500).json({ error: 'COCKPIT_PRAXEN_DETAIL_FAILED' });
    }
  });

  return router;
}
