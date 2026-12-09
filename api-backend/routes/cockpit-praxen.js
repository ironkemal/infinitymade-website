/**
 * Praxura Cockpit — Praxis-Verwaltung für den Betreiber (`/api/cockpit/praxen/*`)
 *
 * Läuft nur im SaaS-Backend (über `cockpit.js`, nur wenn `!istKutu()`).
 * Lesen für alle vier Ops-Rollen. Änderungen durch founder.
 *
 * DSGVO / Grenzen:
 * - Feste Spaltenliste (Whitelist), nie `select('*')`.
 * - Keine Patientendaten, keine Mitarbeiter-Personendaten (nur Zahlen).
 * - Bank, Steuer, Tokens, KIM, Telematik: nur "gesetzt / nicht gesetzt", nie der Wert.
 * - Jeder Detailabruf wird in `data_access_log` protokolliert (Wer/Wann/welche Praxis).
 *   Gelingt das Protokoll nicht, wird NICHTS ausgeliefert (fail-closed, 503).
 */

import express, { Router } from 'express';
import { entitlementsFuer } from '../lib/entitlements.js';
import { ladeUeberschreibung } from '../lib/praxis-ueberschreibung.js';
import { alleSeiten, werteNutzungAus, zaehleNutzung, planUeberschreitung } from '../lib/praxis-nutzung.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LISTE_MAX = 1000;
const LESE_ROLLEN = ['founder', 'tech', 'support', 'sales'];
const PLAENE = new Set(['starter', 'professional', 'klinik', 'enterprise']);
/** Status, die der Betreiber setzen darf. 'deleted' nie; 'pending'/'expired' setzt das System. */
const SETZBARE_STATUS = new Set(['trial', 'active', 'past_due', 'canceled']);
const GRUND_MAX = 300;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const STANDORT_FEHLER = new Map([
  ['STANDORT_OPS_INAKTIV', 503],
  ['STANDORT_UNGUELTIG', 400],
  ['TENANT_NOT_FOUND', 404],
  ['STANDORT_NICHT_GEFUNDEN', 404],
  ['STANDORT_LIMIT', 409],
  ['STANDORT_HAUPTSTANDORT', 409],
  ['STANDORT_ZUKUNFTSTERMIN', 409],
  ['STANDORT_FREIGABE_KONFLIKT', 409],
  ['STANDORT_ERSTANLAGE_NOETIG', 409],
]);

/** @param {number} offsetDays */
function utcDatum(offsetDays) {
  return new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);
}

/**
 * Prüft die Eingabe für "Paket setzen". Reine Funktion.
 * @param {any} body
 * @returns {{ ok: true, plan: string, planStatus: string, trialEndsAt: string|null, grund: string, stripeBestaetigt: boolean, ueberschreitungBestaetigt: boolean } | { ok: false, error: string }}
 */
export function pruefePaketEingabe(body) {
  const plan = String(body?.plan || '').toLowerCase();
  const planStatus = String(body?.plan_status || '').toLowerCase();
  const grund = String(body?.grund || '').trim();
  if (!PLAENE.has(plan)) return { ok: false, error: 'INVALID_PLAN' };
  if (!SETZBARE_STATUS.has(planStatus)) return { ok: false, error: 'INVALID_PLAN_STATUS' };
  if (grund.length < 5 || grund.length > GRUND_MAX) return { ok: false, error: 'INVALID_GRUND' };
  let trialEndsAt = null;
  if (planStatus === 'trial') {
    const d = String(body?.trial_ends_at || '');
    if (!DATE_RE.test(d) || d < utcDatum(0) || d > utcDatum(90)) return { ok: false, error: 'INVALID_TRIAL_DATE' };
    trialEndsAt = `${d}T23:59:59Z`;
  }
  return {
    ok: true, plan, planStatus, trialEndsAt, grund,
    stripeBestaetigt: body?.stripe_bestaetigt === true,
    ueberschreitungBestaetigt: body?.ueberschreitung_bestaetigt === true,
  };
}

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
 * @param {import('../lib/entitlements.js').Ueberschreibung|null} [ueberschreibung]
 */
export function baueGrenzen(o, nutzung, ueberschreibung = null) {
  const e = entitlementsFuer({ istKutu: false, plan: o.plan, planStatus: o.plan_status, ueberschreibung });
  return {
    ausnahme: e.ausnahme === true,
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
 * Nutzung vieler Praxen (Betreiber-Liste) nach der Regel aus lib/praxis-nutzung.js: Inhaber:in zählt als Behandler:in,
 * `ist_behandler` nur bei true, seitenweise statt `.limit(20000)` (PostgREST kappt still bei 1000).
 * @param {any} supabase
 * @param {Array<{ id: string, ist_behandler?: boolean|null, is_active?: boolean|null }>} inhaber
 * @param {boolean} standortverwaltung  0153 vorhanden → archivierte Standorte nicht zählen
 */
async function ladeNutzung(supabase, inhaber, standortverwaltung) {
  if (!inhaber.length) return new Map();
  const ids = inhaber.map((o) => o.id);
  const [mit, bus] = await Promise.all([
    alleSeiten((von, bis) => supabase.from('profiles').select('id, owner_id, role, is_active, ist_behandler')
      .eq('role', 'employee').in('owner_id', ids).order('id', { ascending: true }).range(von, bis)),
    alleSeiten((von, bis) => {
      let q = supabase.from('businesses').select('id, owner_id').in('owner_id', ids);
      if (standortverwaltung) q = q.is('archiviert_am', null);
      return q.order('id', { ascending: true }).range(von, bis);
    }),
  ]);
  return werteNutzungAus(inhaber, mit, bus);
}

/**
 * @param {any} supabase
 * @param {string[]} ownerIds
 * @returns {Promise<Map<string, any>>}
 */
async function ladeAlleUeberschreibungen(supabase, ownerIds) {
  const map = new Map();
  if (!ownerIds.length) return map;
  const { data, error } = await supabase
    .from('praxis_ueberschreibung')
    .select('owner_id, max_mitarbeiter, mitarbeiter_unbegrenzt, mehrere_standorte')
    .in('owner_id', ownerIds)
    .limit(LISTE_MAX);
  if (error) { console.warn('[cockpit/praxen] Ausnahmen nicht lesbar, es gilt der Plan:', error.code || error.message); return map; }
  for (const r of data || []) map.set(r.owner_id, r);
  return map;
}

/**
 * Prüft die Eingabe für "Ausnahme setzen". Reine Funktion.
 * @param {any} body
 */
export function pruefeAusnahmeEingabe(body) {
  const grund = String(body?.grund || '').trim();
  if (grund.length < 5 || grund.length > GRUND_MAX) return { ok: false, error: 'INVALID_GRUND' };
  if (body?.zuruecksetzen === true) return { ok: true, zuruecksetzen: true, grund };
  const unbegrenzt = body?.mitarbeiter_unbegrenzt === true;
  const max = body?.max_mitarbeiter;
  if (max !== null && max !== undefined && !(Number.isInteger(max) && max >= 0 && max <= 1000)) return { ok: false, error: 'INVALID_MAX_MITARBEITER' };
  if (unbegrenzt && max != null) return { ok: false, error: 'MAX_UND_UNBEGRENZT' };
  const standorte = body?.mehrere_standorte === true;
  const notiz = body?.notiz == null ? null : String(body.notiz).trim().slice(0, 300) || null;
  if (!unbegrenzt && max == null && !standorte) return { ok: false, error: 'NICHTS_ZU_SETZEN' };
  return { ok: true, zuruecksetzen: false, grund, zeile: { max_mitarbeiter: max ?? null, mitarbeiter_unbegrenzt: unbegrenzt, mehrere_standorte: standorte, notiz } };
}

/** @param {any} supabase */
async function ladeStandortverwaltung(supabase) {
  const { data, error } = await supabase.from('standort_ops_konfiguration')
    .select('aktiv').eq('id', true).maybeSingle();
  // Alte Produktdatenbanken liefern die bisherige Ansicht ohne Standortaktionen.
  if (error?.code === '42P01' || error?.code === 'PGRST205') return false;
  if (error) throw new Error('COCKPIT_STANDORTKONFIG_FAILED');
  return data?.aktiv === true;
}

/**
 * @param {unknown} wert
 * @param {number} min
 * @param {number} max
 * @returns {string|null}
 */
function standortText(wert, min, max) {
  if (typeof wert !== 'string') return null;
  const text = wert.trim();
  if (text.includes('\0')) return null;
  const laenge = Array.from(text).length;
  return laenge >= min && laenge <= max ? text : null;
}

/**
 * Anlage und Audit sowie Statuswechsel und Audit erfolgen jeweils gemeinsam in der Produktdatenbank.
 * @param {any} supabase
 * @param {any} req
 * @param {import('express').Response} res
 */
async function aendereOpsStandort(supabase, req, res) {
  try {
    if (!supabase) return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
    const { ownerId, standortId } = req.params;
    if (!UUID_RE.test(ownerId)) return res.status(400).json({ error: 'INVALID_OWNER_ID' });
    const akteurId = req.cockpitUser?.id;
    if (typeof akteurId !== 'string' || !UUID_RE.test(akteurId)) {
      return res.status(403).json({ error: 'COCKPIT_ACCESS_DENIED' });
    }
    const grund = standortText(req.body?.grund, 5, GRUND_MAX);
    if (!grund) return res.status(400).json({ error: 'INVALID_GRUND' });

    let rpc;
    const args = { p_owner_id: ownerId, p_grund: grund, p_akteur_id: akteurId };
    if (standortId !== undefined) {
      if (!UUID_RE.test(standortId)) return res.status(400).json({ error: 'INVALID_STANDORT_ID' });
      if (typeof req.body?.archivieren !== 'boolean') {
        return res.status(400).json({ error: 'STANDORT_UNGUELTIG' });
      }
      rpc = 'ops_standort_status';
      Object.assign(args, { p_standort_id: standortId, p_archivieren: req.body.archivieren });
    } else {
      const { freigabe_id: freigabeId, rechtsperson_bestaetigt: rechtspersonBestaetigt } = req.body;
      const name = standortText(req.body.name, 2, 120);
      if (typeof freigabeId !== 'string' || !UUID_RE.test(freigabeId) || !name || rechtspersonBestaetigt !== true) {
        return res.status(400).json({ error: 'STANDORT_UNGUELTIG' });
      }
      rpc = 'ops_standort_anlegen';
      Object.assign(args, { p_freigabe_id: freigabeId, p_name: name });
    }

    const { data, error } = await supabase.rpc(rpc, args);
    if (error) {
      const status = STANDORT_FEHLER.get(error.message);
      if (status) return res.status(status).json({ error: error.message });
      // Das Cockpit kann vor der Migration deployt werden.
      if (error.code === 'PGRST202' || error.code === '42883') {
        return res.status(503).json({ error: 'STANDORT_OPS_INAKTIV' });
      }
      throw new Error('COCKPIT_STANDORT_RPC_FAILED');
    }
    if (typeof data?.id !== 'string' || !UUID_RE.test(data.id) || typeof data.business_name !== 'string'
      || (data.archiviert_am != null && typeof data.archiviert_am !== 'string')) {
      throw new Error('COCKPIT_STANDORT_RPC_RESULT_INVALID');
    }
    return res.json({ id: data.id, business_name: data.business_name, archiviert_am: data.archiviert_am ?? null });
  } catch {
    console.error('[cockpit/praxen] COCKPIT_STANDORT_WRITE_FAILED');
    return res.status(500).json({ error: 'COCKPIT_STANDORT_WRITE_FAILED' });
  }
}

/**
 * Protokollzeile schreiben und ihre ID zurückgeben (für die Ergebnis-Markierung danach).
 * Der Eintrag entsteht VOR der Änderung (fail-closed), das Ergebnis steht erst danach fest.
 * @param {any} supabase
 * @param {Record<string, any>} zeile
 * @returns {Promise<{ error: any, id: number|null }>}
 */
async function schreibeProtokoll(supabase, zeile) {
  const { data, error } = await supabase.from('data_access_log').insert(zeile).select('id').maybeSingle();
  return { error, id: data?.id ?? null };
}

/**
 * Ergebnis (HTTP-Status) an die Protokollzeile hängen. Best effort: ein Fehler hier blockiert
 * nichts, die Änderung ist zu diesem Zeitpunkt schon entschieden.
 * @param {any} supabase
 * @param {number|null} id
 * @param {number} status
 */
async function markiereErgebnis(supabase, id, status) {
  if (id == null) return;
  try {
    const { error } = await supabase.from('data_access_log').update({ status_code: status }).eq('id', id);
    if (error) console.error('[cockpit/praxen] log status failed:', error.code || error.message);
  } catch (err) {
    console.error('[cockpit/praxen] log status failed:', /** @type {any} */ (err)?.code || /** @type {any} */ (err)?.message);
  }
}

/**
 * Downgrade-Vorschau (Phase A5): Nutzung heute gegen die Grenzen des Zielplans (inkl. Ausnahme der Praxis).
 * @param {any} supabase
 * @param {string} ownerId
 * @param {string} plan
 * @param {string} planStatus
 */
async function planVorschau(supabase, ownerId, plan, planStatus) {
  const standortverwaltung = await ladeStandortverwaltung(supabase);
  const [nutzung, ueberschreibung] = await Promise.all([
    zaehleNutzung(supabase, ownerId, { archivFilter: standortverwaltung }),
    ladeUeberschreibung(supabase, ownerId),
  ]);
  const e = entitlementsFuer({ istKutu: false, plan, planStatus, ueberschreibung });
  const ziel = { max_mitarbeiter: e.max_mitarbeiter, mehrere_standorte: e.mehrere_standorte };
  return { plan, plan_status: planStatus, nutzung, ziel, ...planUeberschreitung(ziel, nutzung) };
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
        .select('id, business_name, sector, plan, plan_status, trial_ends_at, created_at, is_active, ist_behandler')
        .eq('role', 'owner')
        .order('created_at', { ascending: false })
        .limit(LISTE_MAX);
      if (error) throw error;
      const owners = data || [];
      const ids = owners.map((o) => o.id);
      const standortverwaltung = await ladeStandortverwaltung(supabase);
      const [nutzung, ausnahmen] = await Promise.all([
        ladeNutzung(supabase, owners, standortverwaltung),
        ladeAlleUeberschreibungen(supabase, ids),
      ]);
      const praxen = owners.map((o) => {
        const n = nutzung.get(o.id) || { mitarbeiter: 0, behandler: 0, standorte: 0 };
        const g = baueGrenzen(o, n, ausnahmen.get(o.id) || null);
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
          ausnahme: g.ausnahme,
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

      const standortverwaltung = await ladeStandortverwaltung(supabase);
      const standortSpalten = standortverwaltung
        ? 'id, business_name, sector, is_default, archiviert_am'
        : 'id, business_name, sector, is_default';
      const [nutzung, bus, ausnahme] = await Promise.all([
        zaehleNutzung(supabase, ownerId, { archivFilter: standortverwaltung }),
        supabase.from('businesses').select(standortSpalten).eq('owner_id', ownerId).limit(100),
        ladeUeberschreibung(supabase, ownerId),
      ]);
      if (bus.error) throw bus.error;
      const n = nutzung;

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
        grenzen: baueGrenzen(o, n, ausnahme),
        ausnahme: ausnahme ? { ...ausnahme } : null,
        standortverwaltung,
        standorte: (bus.data || []).map((b) => ({
          id: b.id,
          name: b.business_name || 'Standort',
          fachbereich: fachbereichVon(b.sector),
          hauptstandort: b.is_default === true,
          archiviert_am: b.archiviert_am ?? null,
        })),
        einrichtung: baueEinrichtung(o),
      });
    } catch (err) {
      console.error('[cockpit/praxen] detail failed:', err?.code || err?.message);
      return res.status(500).json({ error: 'COCKPIT_PRAXEN_DETAIL_FAILED' });
    }
  });

  const standortAuth = requireCockpitRole(['founder']);
  const standortBody = express.json({ limit: '8kb' });
  router.post(['/:ownerId/standorte', '/:ownerId/standorte/:standortId/status'], standortAuth, standortBody,
    (req, res) => aendereOpsStandort(supabase, req, res));

  // ── Schritt 3: Paket/Status setzen (nur founder) ────────────────────────────
  // Downgrade-Vorschau: nur Zahlen der Praxis, keine Praxisdaten → wie die Liste ohne Zugriffsprotokoll.
  router.get('/:ownerId/plan-vorschau', auth, async (req, res) => {
    try {
      if (!supabase) return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      const ownerId = String(req.params.ownerId || '');
      if (!UUID_RE.test(ownerId)) return res.status(400).json({ error: 'INVALID_OWNER_ID' });
      const plan = String(req.query?.plan || '').toLowerCase();
      const planStatus = String(req.query?.plan_status || 'active').toLowerCase();
      if (!PLAENE.has(plan)) return res.status(400).json({ error: 'INVALID_PLAN' });
      if (!SETZBARE_STATUS.has(planStatus)) return res.status(400).json({ error: 'INVALID_PLAN_STATUS' });
      const { data: o, error } = await supabase.from('profiles').select('id').eq('id', ownerId).eq('role', 'owner').maybeSingle();
      if (error) throw error;
      if (!o) return res.status(404).json({ error: 'TENANT_NOT_FOUND' });
      return res.json(await planVorschau(supabase, ownerId, plan, planStatus));
    } catch (err) {
      console.error('[cockpit/praxen] plan-vorschau failed:', err?.code || err?.message);
      return res.status(500).json({ error: 'COCKPIT_PRAXEN_VORSCHAU_FAILED' });
    }
  });

  router.post('/:ownerId/plan', express.json({ limit: '8kb' }), requireCockpitRole(['founder']), async (req, res) => {
    try {
      if (!supabase) return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      const ownerId = String(req.params.ownerId || '');
      if (!UUID_RE.test(ownerId)) return res.status(400).json({ error: 'INVALID_OWNER_ID' });
      const eingabe = pruefePaketEingabe(req.body);
      if (!eingabe.ok) return res.status(400).json({ error: eingabe.error });

      const { data: alt, error: selErr } = await supabase
        .from('profiles')
        .select('id, plan, plan_status, trial_ends_at, stripe_subscription_id')
        .eq('id', ownerId)
        .eq('role', 'owner')
        .maybeSingle();
      if (selErr) throw selErr;
      if (!alt) return res.status(404).json({ error: 'TENANT_NOT_FOUND' });
      if (alt.plan_status === 'deleted') return res.status(409).json({ error: 'TENANT_DELETED' });

      // Stripe überschreibt Paket und Status bei jedem Abo-Ereignis (api/stripe/webhook.js).
      const stripeAbo = gesetzt(alt.stripe_subscription_id);
      if (stripeAbo && !eingabe.stripeBestaetigt) {
        return res.status(409).json({
          error: 'STRIPE_ABO_AKTIV',
          hinweis: 'Diese Praxis hat ein Stripe-Abo. Stripe kann die Änderung beim nächsten Ereignis überschreiben. Mit stripe_bestaetigt=true erneut senden.',
        });
      }

      // Downgrade ohne Datenverlust (A5): über der Grenze wird nichts gesperrt oder gelöscht, nur keine Neuanlage.
      // Damit das nicht unbemerkt passiert, braucht es eine ausdrückliche Bestätigung.
      const vorschau = await planVorschau(supabase, ownerId, eingabe.plan, eingabe.planStatus);
      if (vorschau.ueberschreitung && !eingabe.ueberschreitungBestaetigt) {
        return res.status(409).json({
          error: 'PLAN_UEBERSCHREITUNG',
          punkte: vorschau.punkte,
          hinweis: 'Die Praxis liegt mit dem neuen Plan über einer Grenze. Bestand bleibt erhalten, nur Neuanlage ist gesperrt. Mit ueberschreitung_bestaetigt=true erneut senden.',
        });
      }

      const von = { plan: alt.plan, plan_status: alt.plan_status, trial_ends_at: alt.trial_ends_at || null };
      const nach = { plan: eingabe.plan, plan_status: eingabe.planStatus, trial_ends_at: eingabe.trialEndsAt };

      // Protokoll zuerst (fail-closed): ohne Eintrag keine Änderung.
      const { error: logErr, id: logId } = await schreibeProtokoll(supabase, {
        owner_id: ownerId,
        method: 'POST',
        path: '/api/cockpit/praxen/:ownerId/plan',
        resource: 'betreiber_paket',
        resource_id: ownerId,
        action: 'update',
        metadata: { ops_member_id: req.cockpitUser?.id || null, ops_rolle: req.cockpitUser?.role || null, von, nach, grund: eingabe.grund, stripe_abo: stripeAbo, ueberschreitung: vorschau.punkte.map((x) => x.art) },
      });
      if (logErr) {
        console.error('[cockpit/praxen] plan log failed:', logErr.code || logErr.message);
        return res.status(503).json({ error: 'COCKPIT_ACCESS_LOG_FAILED' });
      }

      const patch = { plan: eingabe.plan, plan_status: eingabe.planStatus, ...(eingabe.planStatus === 'trial' ? { trial_ends_at: eingabe.trialEndsAt } : {}) };
      const { error: updErr } = await supabase.from('profiles').update(patch).eq('id', ownerId).eq('role', 'owner');
      if (updErr) { await markiereErgebnis(supabase, logId, 500); throw updErr; }
      await markiereErgebnis(supabase, logId, 200);
      return res.json({ ok: true, von, nach, stripe_abo: stripeAbo });
    } catch (err) {
      console.error('[cockpit/praxen] plan update failed:', err?.code || err?.message);
      return res.status(500).json({ error: 'COCKPIT_PRAXEN_PLAN_FAILED' });
    }
  });

  // ── Schritt 4: Ausnahme je Praxis (Mitarbeitergrenze, Standort-Freigabe), nur founder ──
  router.put('/:ownerId/ausnahme', express.json({ limit: '8kb' }), requireCockpitRole(['founder']), async (req, res) => {
    try {
      if (!supabase) return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      const ownerId = String(req.params.ownerId || '');
      if (!UUID_RE.test(ownerId)) return res.status(400).json({ error: 'INVALID_OWNER_ID' });
      const eingabe = pruefeAusnahmeEingabe(req.body);
      if (!eingabe.ok) return res.status(400).json({ error: eingabe.error });

      const { data: o, error: selErr } = await supabase.from('profiles').select('id, plan_status').eq('id', ownerId).eq('role', 'owner').maybeSingle();
      if (selErr) throw selErr;
      if (!o) return res.status(404).json({ error: 'TENANT_NOT_FOUND' });
      if (o.plan_status === 'deleted') return res.status(409).json({ error: 'TENANT_DELETED' });

      const { data: alt, error: altErr } = await supabase.from('praxis_ueberschreibung')
        .select('max_mitarbeiter, mitarbeiter_unbegrenzt, mehrere_standorte').eq('owner_id', ownerId).maybeSingle();
      if (altErr) {
        console.error('[cockpit/praxen] ausnahme read failed:', altErr.code || altErr.message);
        return res.status(503).json({ error: 'AUSNAHME_TABELLE_NICHT_BEREIT' });
      }

      const von = alt || null;
      const nach = eingabe.zuruecksetzen ? null : eingabe.zeile;
      const { error: logErr, id: logId } = await schreibeProtokoll(supabase, {
        owner_id: ownerId, method: 'PUT', path: '/api/cockpit/praxen/:ownerId/ausnahme',
        resource: 'betreiber_ausnahme', resource_id: ownerId, action: 'update',
        metadata: { ops_member_id: req.cockpitUser?.id || null, ops_rolle: req.cockpitUser?.role || null, von, nach, grund: eingabe.grund },
      });
      if (logErr) {
        console.error('[cockpit/praxen] ausnahme log failed:', logErr.code || logErr.message);
        return res.status(503).json({ error: 'COCKPIT_ACCESS_LOG_FAILED' });
      }

      const q = eingabe.zuruecksetzen
        ? supabase.from('praxis_ueberschreibung').delete().eq('owner_id', ownerId)
        : supabase.from('praxis_ueberschreibung').upsert({ owner_id: ownerId, ...eingabe.zeile, gesetzt_von: req.cockpitUser?.id || null, gesetzt_am: new Date().toISOString() }, { onConflict: 'owner_id' });
      const { error: wErr } = await q;
      if (wErr) { await markiereErgebnis(supabase, logId, 500); throw wErr; }
      await markiereErgebnis(supabase, logId, 200);
      return res.json({ ok: true, von, nach });
    } catch (err) {
      console.error('[cockpit/praxen] ausnahme failed:', err?.code || err?.message);
      return res.status(500).json({ error: 'COCKPIT_PRAXEN_AUSNAHME_FAILED' });
    }
  });

  return router;
}
