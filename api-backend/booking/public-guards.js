import { istGruppenLeistung, istLogoPraxis, LOGO_GRUPPE_ONLINE_TEXT } from '../lib/logo-gruppe.js';
import { praxisNurLesen } from '../lib/dagitim.js';
/**
 * @param {unknown} website
 */
export function validateHoneypot(website) {
  if (website === undefined || website === null) return { ok: true, trapped: false };
  if (typeof website !== 'string') return { ok: false, status: 400, error: 'Ungültige Anfrage' };
  if (website.trim().length > 0) return { ok: true, trapped: true };
  return { ok: true, trapped: false };
}

/**
 * @param {{ body?: { website?: unknown } } | null | undefined} req
 * @param {{ status: (code: number) => { json: (body: unknown) => unknown } }} res
 */
export function checkHoneypot(req, res) {
  const website = req?.body?.website;
  const result = validateHoneypot(website);
  if (!result.ok) {
    res.status(result.status || 400).json({ error: result.error });
    return true;
  }
  if (result.trapped) {
    res.status(200).json({ success: true });
    return true;
  }
  return false;
}

/**
 * @param {{ owner_id?: string | null, user_id?: string | null } | null | undefined} service
 * @returns {string | null}
 */
export function getCanonicalOwnerId(service) {
  if (!service || typeof service !== 'object') return null;
  return service.owner_id ?? service.user_id ?? null;
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {string | null | undefined} ownerId
 */
export async function validateOwnerProfile(supabase, ownerId) {
  if (!ownerId) return { ok: false, status: 400, error: 'Ungültige Praxis' };
  const { data, error } = await supabase.from('profiles').select('id, role, owner_id, is_active, accepts_bookings, plan_status, email, business_name').eq('id', ownerId).maybeSingle();
  if (error) return { ok: false, status: 500, error: 'Interner Serverfehler' };
  if (!data || data.role !== 'owner' || data.owner_id != null || data.is_active === false) {
    return { ok: false, status: 400, error: 'Ungültige Praxis' };
  }
  // Phase C3 (09.12.2026): Der Schalter „Online-Termine“ galt nur in der Buchungsseite (booking.js); ein direkter
  // Aufruf der öffentlichen Routen kam trotzdem durch. Jetzt auch serverseitig.
  if (data.accepts_bookings === false) {
    return { ok: false, status: 403, error: 'Diese Praxis nimmt derzeit keine Online-Termine an. Bitte rufen Sie die Praxis an.' };
  }
  // Gekündigte Praxis (Nur-Lesen, Melih 08.12.2026): keine neuen Termine oder Anfragen. Box: nie.
  if (praxisNurLesen(data.plan_status)) {
    return { ok: false, status: 400, error: 'Diese Praxis nimmt derzeit keine Online-Termine an.' };
  }
  return { ok: true, profile: data };
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {string | null | undefined} therapistId
 * @param {string | null | undefined} canonicalOwnerId
 */
export async function validateTherapist(supabase, therapistId, canonicalOwnerId) {
  if (!therapistId) return { ok: false, status: 400, error: 'Ungültiger Therapeut' };
  const { data, error } = await supabase.from('profiles').select('id, owner_id, is_active').eq('id', therapistId).maybeSingle();
  if (error) return { ok: false, status: 500, error: 'Interner Serverfehler' };
  if (!data || data.is_active === false) return { ok: false, status: 400, error: 'Therapeut nicht verfügbar' };
  if (data.id !== canonicalOwnerId && data.owner_id !== canonicalOwnerId) return { ok: false, status: 400, error: 'Ungültiger Therapeut' };
  return { ok: true, profile: data };
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {string | null | undefined} serviceId
 * @param {string | null} [expectedOwnerId=null]
 */
export async function validateService(supabase, serviceId, expectedOwnerId = null) {
  if (!serviceId) return { ok: false, status: 400, error: 'Service not found' };
  const service = (/** @type {string} */ spalten) => supabase.from('services').select(spalten).eq('id', serviceId).maybeSingle();
  const mitStandort = await service('*,standort:businesses!services_business_id_fkey(archiviert_am)');
  const { data, error } = mitStandort.error?.code === '42703' ? await service('*') : mitStandort;
  if (error) return { ok: false, status: 500, error: 'Interner Serverfehler' };
  if (!data || data.is_internal === true) return { ok: false, status: 400, error: 'Service nicht verfügbar' };
  // 0178: von der Praxis aus der Online-Anfrage genommen. Nur `=== false`: fehlt die Spalte
  // (ältere DB), ist der Wert undefined und die Leistung bleibt buchbar (onprem B2).
  if (data.online_buchbar === false) return { ok: false, status: 400, error: 'Service nicht verfügbar' };
  const canonicalOwnerId = getCanonicalOwnerId(data);
  if (!canonicalOwnerId || (expectedOwnerId && canonicalOwnerId !== expectedOwnerId)) {
    return { ok: false, status: 400, error: 'Service not found' };
  }
  if (data.standort?.archiviert_am) return { ok: false, status: 409, error: 'Dieser Standort ist nicht mehr verfügbar.' };
  // SG.1: Anfrage und Buchung laufen beide hier durch.
  if (istGruppenLeistung(data)) {
    try {
      if (await istLogoPraxis(supabase, canonicalOwnerId)) return { ok: false, status: 400, error: LOGO_GRUPPE_ONLINE_TEXT };
    } catch {
      return { ok: false, status: 500, error: 'Interner Serverfehler' };
    }
  }
  return { ok: true, service: data, canonicalOwnerId };
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {string | null | undefined} leadId
 * @param {string | null | undefined} canonicalOwnerId
 */
export async function validateLead(supabase, leadId, canonicalOwnerId) {
  if (!leadId) return { ok: true };
  const { data, error } = await supabase.from('leads').select('id, owner_id').eq('id', leadId).maybeSingle();
  if (error) return { ok: false, status: 500, error: 'Interner Serverfehler' };
  if (!data || data.owner_id !== canonicalOwnerId) return { ok: false, status: 400, error: 'Ungültiger Lead' };
  return { ok: true, lead: data };
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {string | null | undefined} patientId
 * @param {string | null | undefined} canonicalOwnerId
 */
export async function validatePatient(supabase, patientId, canonicalOwnerId) {
  if (!patientId) return { ok: true };
  const { data, error } = await supabase.from('patients').select('id, owner_id').eq('id', patientId).maybeSingle();
  if (error) return { ok: false, status: 500, error: 'Interner Serverfehler' };
  if (!data || data.owner_id !== canonicalOwnerId) return { ok: false, status: 400, error: 'Ungültiger Patient' };
  return { ok: true, patient: data };
}

/**
 * Sitzungszahl einer Anfrage: leer oder eine ganze Zahl von 1 bis 99 (wie im Formular
 * und in approve_booking_request_atomic).
 * @param {unknown} wert
 * @returns {boolean}
 */
export function sitzungszahlGueltig(wert) {
  if (wert === undefined || wert === null || wert === '' || wert === 0) return true;
  // Text nur als ein bis zwei Ziffern: Number() würde auch '0x10' und '1e1' annehmen.
  if (typeof wert === 'string' ? !/^\d{1,2}$/.test(wert) : typeof wert !== 'number') return false;
  const n = Number(wert);
  return Number.isInteger(n) && n >= 1 && n <= 99;
}
