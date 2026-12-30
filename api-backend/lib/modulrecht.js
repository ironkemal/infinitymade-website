// Modulrechte ('abrechnung', 'notes') im BACKEND prüfen (Spiegel von get_my_permissions und der Datenbank-Funktion abrechnungszugriff_erlaubt, 0121).
// Das Backend arbeitet mit service_role und umgeht RLS — ohne diese Prüfung bleibt jeder Backend-Weg für jeden Angestellten offen
// (guvenlik S-65: PATCH /verordnung/:id/abrechnungsstatus; dokument-mail: POST /dokument/rechnung).
// Inhaber: immer. Mitarbeiter: nur mit dem Recht für mindestens eine der übergebenen Praxen. Fehlendes Token, keine Praxis, Abfragefehler
// oder Ausnahme: nein (fail closed). get_my_permissions wertet auth.uid() aus und braucht deshalb das JWT des Nutzers.
import { createClient } from '@supabase/supabase-js';

/**
 * @param {string} token
 * @param {string} businessId
 */
export function rechteAbfrage(token, businessId) {
  const userClient = createClient(
    /** @type {string} */ (process.env.SUPABASE_URL),
    /** @type {string} */ (process.env.SUPABASE_SERVICE_ROLE_KEY),
    {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    },
  );
  return userClient.rpc('get_my_permissions', { p_business_id: businessId });
}

/**
 * Recht für ein beliebiges Modul. Warum: Der Bericht der Logopädie braucht dieselbe Prüfung für 'notes'.
 * Zuerst benutzt: hatAbrechnungsRecht() und routes/dokument-mail.js (Bericht v:2).
 * @param {{modul:string, auth:{userId:string, role:string}|undefined, ownerId:string, businessIds:string[], token:string|null,
 *          rpc?:(token:string, businessId:string)=>PromiseLike<{data:unknown,error:unknown}>}} p
 * @returns {Promise<boolean>}
 */
export async function hatModulRecht({ modul, auth, ownerId, businessIds, token, rpc = rechteAbfrage }) {
  if (auth?.role === 'owner' && auth.userId === ownerId) return true;
  if (auth?.role !== 'employee' || !token) return false;
  const praxen = [...new Set((businessIds || []).filter(Boolean))];
  for (const businessId of praxen) {
    try {
      const { data, error } = await rpc(token, businessId);
      if (!error && Array.isArray(data) && data.some(p => p?.module === modul && p.has_access === true)) return true;
    } catch { /* fail closed: nächste Praxis, am Ende nein */ }
  }
  return false;
}

/** @param {Omit<Parameters<typeof hatModulRecht>[0], 'modul'>} p @returns {Promise<boolean>} */
export const hatAbrechnungsRecht = (p) => hatModulRecht({ ...p, modul: 'abrechnung' });

export const KEIN_ABRECHNUNGSRECHT = { code: 'KEINE_BERECHTIGUNG', error: 'Für die Abrechnung fehlt die Berechtigung „Abrechnung“. Bitte die Praxisinhaberin oder den Praxisinhaber fragen.' };

/**
 * Recht „Abrechnung“ an JEDER der übergebenen Praxen. Warum: hatAbrechnungsRecht() ist schon mit einer passenden Praxis
 * zufrieden, wer nur Standort A abrechnen darf, hätte sonst auch Standort B abgerechnet. Die Praxen kommen aus der Datenbank,
 * nie aus der Anfrage. Ohne Praxis (NULL) ist offen, wessen Vorgang es ist: dann zählen alle Praxen des Inhabers
 * (wie GET /offene-posten). Keine Praxis oder Lesefehler: nein.
 * Zuerst benutzt: POST /abrechnung/create.
 * @param {Omit<Parameters<typeof hatAbrechnungsRecht>[0], 'businessIds'> & { db: any, businessIds: Array<string | null | undefined> }} p
 * @returns {Promise<boolean>}
 */
export async function hatAbrechnungsRechtUeberall({ db, businessIds, ...p }) {
  if (p.auth?.role === 'owner' && p.auth.userId === p.ownerId) return true;
  const praxen = new Set(businessIds.filter((id) => typeof id === 'string' && id));
  if (businessIds.some((id) => !id)) {
    try {
      const { data, error } = await db.from('businesses').select('id').eq('owner_id', p.ownerId);
      if (error || !data?.length) return false;
      for (const b of data) praxen.add(b.id);
    } catch { return false; }
  }
  if (!praxen.size) return false;
  for (const id of praxen) if (!(await hatAbrechnungsRecht({ ...p, businessIds: [/** @type {string} */ (id)] }))) return false;
  return true;
}
