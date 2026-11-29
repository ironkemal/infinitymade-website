/**
 * API-Eingaben bleiben begrenzt; die DB prüft zusätzlich Mandant und Standort.
 * @param {unknown} ids
 */
export function raumLeistungenFelder(ids) {
  if (ids === undefined) return { ok: true, felder: {} };
  if (!Array.isArray(ids) || ids.length > 30 || ids.some(id => typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))) {
    return { ok: false, error: 'Für die Raumzuordnung sind höchstens 30 gültige Leistungen erlaubt.' };
  }
  return { ok: true, felder: { raum_service_ids: [...new Set(ids)] } };
}

/**
 * @param {unknown} error
 * @returns {string | null}
 */
export function raumBuchungsFehler(error) {
  const err = error && typeof error === 'object'
    ? /** @type {{ code?: unknown, message?: unknown }} */ (error)
    : null;
  if (err?.code === 'P0001' && String(err.message).startsWith('Kein freier Raum mit der benötigten Ausstattung')) {
    return 'Kein freier Raum mit der benötigten Ausstattung am Terminstandort verfügbar. Bitte Zeit oder Raumwahl prüfen.';
  }
  // 0106: Sondertag sperrt neue Termine in der DB (fn_check_booking_closed_day).
  if (err?.code === 'P0001' && String(err.message).startsWith('Praxis geschlossen (Sondertag)')) {
    return 'Praxis an diesem Tag geschlossen (Sondertag)';
  }
  if (err?.code === 'P0001' && String(err.message).startsWith('Geschäft ist an diesem Tag geschlossen')) {
    return 'Dieser Standort ist an diesem Wochentag geschlossen.';
  }
  if (err?.code === '23514' && String(err.message) === 'Leistung gehört nicht zu diesem Mandanten oder Standort.') {
    return 'Die gewählte Leistung gehört nicht zum Standort dieses Therapeuten. Bitte passende Leistung oder Standort-Freigabe prüfen.';
  }
  return null;
}

/**
 * Öffentliche Bestätigung: nur Name des bereits zugeordneten Mandantenraums.
 * @param {import('@supabase/supabase-js').SupabaseClient} supabase
 * @param {{ room_id?: string | null, business_id?: string | null } | null | undefined} booking
 * @param {string | null | undefined} ownerId
 * @returns {Promise<string | null>}
 */
export async function raumNameFuerBuchung(supabase, booking, ownerId) {
  if (!booking?.room_id || !ownerId) return null;
  try {
    let query = supabase.from('rooms').select('name').eq('id', booking.room_id).eq('owner_id', ownerId);
    query = booking.business_id == null ? query.is('business_id', null) : query.eq('business_id', booking.business_id);
    const { data, error } = await query.maybeSingle();
    return error ? null : data?.name || null;
  } catch { return null; } // Der Termin ist schon gebucht; Lesefehler darf keinen Fehlversuch vortäuschen.
}
