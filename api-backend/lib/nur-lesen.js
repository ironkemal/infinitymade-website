// Nur-Lesen gekündigter Praxen (Melih 08.12.2026: "gekündigte Praxen sollen gar nichts machen können
// ausser ihre Daten sehen"). Gegenstück zum Datenbank-Trigger nur_lesen_sperre (0170): das Backend
// schreibt per service_role, dort greift RLS nicht. Deshalb hier ein Tor vor allen /api-Routen.
//  - nur schreibende Methoden (alles ausser GET/HEAD/OPTIONS); Lesen und Export (GET) bleiben frei
//  - ohne/ungültiges Bearer-Token oder unbekanntes Konto: weiter, die Route antwortet selbst
//  - Box: nie (praxisNurLesen, lib/dagitim.js)
//  - Lesefehler der Datenbank: fail-closed, 503
//  - offen bleiben: Support-Tickets (Kontakt zu Praxura), Ops-Cockpit, Box-Relay, Setup, Lizenz, DSGVO-Löschantrag
import { praxisNurLesen, istKutu } from './dagitim.js';

const LESEND = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Pfade relativ zu /api, die auch eine gekündigte Praxis schreibend aufrufen darf. */
const OFFEN = [
  /^\/support\/tickets(\/[^/]+\/messages)?$/,
  /^\/support\/(box|cockpit)\//,
  /^\/cockpit(\/|$)/,
  /^\/setup(\/|$)/,
  /^\/lizenz(\/|$)/,
  /^\/dsgvo\/loeschen$/,   // Kontolöschung/Löschantrag bleibt möglich (Löschpflicht am Vertragsende, legal-de prüft)
];

/** @param {string} method @param {string} pfad */
export function nurLesenBetroffen(method, pfad) {
  return !LESEND.has(String(method).toUpperCase()) && !OFFEN.some((re) => re.test(pfad));
}

/**
 * Plan-Status der Praxis (Inhaber:in) eines Kontos. null = Konto unbekannt.
 * @param {any} supabase service_role-Client
 * @param {string} userId
 * @returns {Promise<{ fehler: true } | { fehler: false, planStatus: string | null } | null>}
 */
export async function ladePraxisStatus(supabase, userId) {
  const { data: me, error: meErr } = await supabase.from('profiles').select('id, role, owner_id, plan_status').eq('id', userId).maybeSingle();
  if (meErr) return { fehler: true };
  if (!me) return null;
  if (me.role !== 'employee' || !me.owner_id) return { fehler: false, planStatus: me.plan_status ?? null };
  const { data: owner, error: oErr } = await supabase.from('profiles').select('plan_status').eq('id', me.owner_id).maybeSingle();
  if (oErr) return { fehler: true };
  return { fehler: false, planStatus: owner?.plan_status ?? null };
}

export const NUR_LESEN_ANTWORT = Object.freeze({
  error: 'Ihre Praxis ist gekündigt. Daten können Sie weiter ansehen und exportieren, aber nicht mehr ändern. Zum Reaktivieren: Einstellungen › Abonnement.',
  code: 'PRAXIS_NUR_LESEN',
});

/**
 * @param {object} o
 * @param {any} o.supabase  service_role-Client
 * @param {(s: unknown) => boolean} [o.nurLesen]
 */
export function createNurLesenGate({ supabase, nurLesen = praxisNurLesen }) {
  return async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    if (!nurLesenBetroffen(req.method, req.path)) return next();
    if (!nurLesen('canceled')) return next();   // Box: Tor aus, keine Datenbankabfrage
    try {
      const hdr = String(req.headers.authorization || '');
      const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
      if (!token) return next();
      const { data: u } = await supabase.auth.getUser(token);
      if (!u?.user) return next();
      const st = await ladePraxisStatus(supabase, u.user.id);
      if (!st) return next();
      if (st.fehler) return nichtPruefbar(res);
      if (!nurLesen(st.planStatus)) return next();
      return res.status(403).json(NUR_LESEN_ANTWORT);
    } catch (err) {
      console.warn('[nur-lesen] Tor nicht auswertbar:', /** @type {Error} */ (err)?.message || err);
      return nichtPruefbar(res);
    }
  };
}

/** @param {any} res */
function nichtPruefbar(res) {
  return res.status(503).json({ error: 'Der Kontostatus konnte gerade nicht geprüft werden. Bitte in einem Moment erneut versuchen.', code: 'PRAXIS_STATUS_PRUEFUNG' });
}

// ───────────────────────── Box: Lesemodus nach Vertragsende ─────────────────────────
// Konsey 21.12.2026 (Kutu Vertragsende): Auf der Box setzt der Lizenzdienst box_lizenz_status.modus auf
// 'nur_lesen' (Vertrag beendet oder gueltig_bis vorbei). Bisher sperrte das nur neue Behandler/Standorte;
// dieses Tor weist ALLE schreibenden /api-Anfragen ab. Offen bleiben Lesen, Export (GET), DSGVO-Auskunft/
// Löschantrag, Lizenz, Setup, Support und rein lesende POST-Abfragen.
// Der Modus steht nur dann auf 'nur_lesen', wenn SPERREN_SCHARF=true ist (lizenz-schluessel.js) — bis dahin
// bleibt das Tor wirkungslos ('voll'), das ist beabsichtigt.
// Grenze: Das Tor schützt den Express-Weg. Direkte PostgREST-Schreibzugriffe der Oberfläche sind damit
// NICHT gesperrt (SaaS hat dafür den DB-Trigger 0170) — offener Punkt vor SPERREN_SCHARF=true.

export const LIZENZ_NUR_LESEN_ANTWORT = Object.freeze({
  error: 'Der Vertrag ist beendet. Ihre Daten bleiben les- und exportierbar, Änderungen sind nicht mehr möglich. Bitte wenden Sie sich an Praxura.',
  code: 'LIZENZ_NUR_LESEN',
});

/** Zusätzlich zu OFFEN: rein lesende POST-Abfragen und DSGVO-Auskunft. Pfade relativ zu /api. */
const KUTU_OFFEN_LESEND = [
  /^\/dsgvo(\/|$)/,
  /^\/booking\/(get-slots|get-slots-praxis|termin-pruefen)$/,
  /^\/patients\/lookup$/,
  /^\/prescription\/lookup-by-phone$/,
  /^\/kiosk\/pin\/verify$/,
  /^\/booking-request\/cancel-preview$/,
];

/** @param {string} method @param {string} pfad */
export function kutuNurLesenBetroffen(method, pfad) {
  return nurLesenBetroffen(method, pfad) && !KUTU_OFFEN_LESEND.some((re) => re.test(pfad));
}

/**
 * @param {object} o
 * @param {any} o.supabase  service_role-Client (liest box_lizenz_status)
 * @param {() => boolean} [o.istKutuFn]
 * @param {() => number} [o.jetzt]
 * @param {number} [o.ttlMs]  Zwischenspeicher für den Modus (Standard 30 s)
 */
export function createKutuNurLesenGate({ supabase, istKutuFn = istKutu, jetzt = Date.now, ttlMs = 30_000 }) {
  /** @type {{ modus: string | null, bis: number }} */
  let cache = { modus: null, bis: 0 };
  async function modus() {
    if (jetzt() < cache.bis) return cache.modus;
    const { data, error } = await supabase.from('box_lizenz_status').select('modus').eq('id', true).maybeSingle();
    // Lesefehler/keine Zeile: fail-open. Eine kaputte Lizenzabfrage darf die Praxis nie von ihren Daten trennen.
    const m = error ? null : (data?.modus ?? null);
    cache = { modus: m, bis: jetzt() + (error ? 5_000 : ttlMs) };
    return m;
  }
  return async (/** @type {any} */ req, /** @type {any} */ res, /** @type {any} */ next) => {
    if (!istKutuFn()) return next();
    if (!kutuNurLesenBetroffen(req.method, req.path)) return next();
    try {
      if ((await modus()) === 'nur_lesen') return res.status(403).json(LIZENZ_NUR_LESEN_ANTWORT);
    } catch (err) {
      console.warn('[nur-lesen/kutu] Modus nicht lesbar, Tor offen:', /** @type {Error} */ (err)?.message || err);
    }
    return next();
  };
}
