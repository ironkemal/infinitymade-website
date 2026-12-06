// Reine, nebenwirkungsfreie Kontozugangs-Prüfung für Authentifizierungs-Router
// (api-backend/ai/auth.js und api-backend/billing/api/*.routes.js).
// Kein Top-Level-createClient, damit Router-Unit-Tests ohne SUPABASE_URL importierbar bleiben.

/**
 * Pflichtspalten auf `public.profiles` für die Kontozugangs-Prüfung.
 * Immer im `.select(...)` laden, damit `is_active` und `plan_status` nicht fehlen.
 */
export const KONTO_ZUGANG_FELDER = 'id, role, owner_id, is_active, plan_status';

const BASIS_FELDER = ['id', 'role', 'owner_id', 'is_active', 'plan_status'];

/**
 * Verbindet die Pflichtspalten mit optionalen Zusatzspalten für `.select(...)`
 * ohne doppelte Spaltennamen.
 *
 * @template {string} [T='']
 * @param {T} [extraFelder]
 * @returns {T extends '' ? typeof KONTO_ZUGANG_FELDER : `${typeof KONTO_ZUGANG_FELDER}, ${T}`}
 */
export function kontoZugangSelect(extraFelder) {
  if (!extraFelder || typeof extraFelder !== 'string') {
    return /** @type {any} */ (KONTO_ZUGANG_FELDER);
  }
  const gesehen = new Set(BASIS_FELDER);
  const zusatz = [];
  for (const teil of extraFelder.split(',')) {
    const spalte = teil.trim();
    if (!spalte || gesehen.has(spalte)) continue;
    gesehen.add(spalte);
    zusatz.push(spalte);
  }
  return /** @type {any} */ (zusatz.length ? `${KONTO_ZUGANG_FELDER}, ${zusatz.join(', ')}` : KONTO_ZUGANG_FELDER);
}

/**
 * Extrahiert das Bearer-Token streng aus dem `Authorization`-Header.
 * Lehnt fehlende Header oder fremde Schemata ab.
 *
 * @param {{ headers?: { authorization?: unknown } } | null | undefined} req
 * @returns {string | null}
 */
export function leseBearerToken(req) {
  const hdr = typeof req?.headers?.authorization === 'string' ? req.headers.authorization : '';
  if (!hdr.startsWith('Bearer ')) return null;
  const token = hdr.slice(7);
  return token ? token : null;
}

/**
 * @typedef {{
 *   id?: string | null,
 *   role?: string | null,
 *   owner_id?: string | null,
 *   is_active?: boolean | null,
 *   plan_status?: string | null,
 * }} KontoProfil
 *
 * @typedef {{ ok: true, tenantId: string, role: 'owner' | 'employee' } | { ok: false, status: 403, error: string }} KontoZugangErgebnis
 */

/**
 * Prüft ein geladenes `profiles`-Objekt fail-closed und löst den Mandanten auf.
 *
 * Regeln (guvenlik S-38 / S-65 / S-67, onprem G5):
 * - fehlendes Profil → 403 Profile not found
 * - `expectedUserId` weicht von `profile.id` ab → 403 Forbidden
 * - `plan_status === 'deleted'` → 403 Konto gelöscht (Inhaber & Mitarbeitende)
 * - `owner`: `tenantId` ist immer `profile.id` (abweichende `owner_id` biegt den Mandanten nie um);
 *   `is_active === false` bleibt für Inhaber bewusst zulässig (Stripe-Kündigung darf GoBD-/Lesezugriff nicht sperren)
 * - `employee`: strikt `is_active === true` (fail closed bei `false`/`null`/`undefined`)
 *   und gültige `owner_id !== profile.id` (kein Rückfall auf eigene ID)
 * - unbekannte Rolle → 403 Forbidden
 *
 * @param {KontoProfil | null | undefined} profile
 * @param {string} [expectedUserId]
 * @returns {KontoZugangErgebnis}
 */
export function pruefeKontoZugang(profile, expectedUserId) {
  if (!profile || typeof profile !== 'object') {
    return { ok: false, status: 403, error: 'Profile not found' };
  }
  if (expectedUserId && profile.id !== expectedUserId) {
    return { ok: false, status: 403, error: 'Forbidden' };
  }
  if (profile.plan_status === 'deleted') {
    return { ok: false, status: 403, error: 'Konto gelöscht' };
  }
  if (profile.role === 'owner') {
    if (!profile.id || typeof profile.id !== 'string') {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    return { ok: true, tenantId: profile.id, role: 'owner' };
  }
  if (profile.role === 'employee') {
    if (profile.is_active !== true) {
      return { ok: false, status: 403, error: 'Zugang deaktiviert' };
    }
    if (!profile.owner_id || typeof profile.owner_id !== 'string' || profile.owner_id === profile.id) {
      return { ok: false, status: 403, error: 'Forbidden' };
    }
    return { ok: true, tenantId: profile.owner_id, role: 'employee' };
  }
  return { ok: false, status: 403, error: 'Forbidden' };
}
