// Liest die Betreiber-Ausnahme einer SaaS-Praxis (Tabelle praxis_ueberschreibung, Migration 0152).
// Fehlt die Tabelle (Migration noch nicht angewandt) oder schlägt die Abfrage fehl, gilt NUR der Plan:
// die Ausnahme ist ein Zusatz, nie die Voraussetzung für Anlegen oder Anmelden.

/** @typedef {import('./entitlements.js').Ueberschreibung} Ueberschreibung */

/**
 * @param {any} supabase
 * @param {string} ownerId
 * @returns {Promise<Ueberschreibung|null>}
 */
export async function ladeUeberschreibung(supabase, ownerId) {
  if (!supabase || !ownerId) return null;
  try {
    const { data, error } = await supabase
      .from('praxis_ueberschreibung')
      .select('max_mitarbeiter, mitarbeiter_unbegrenzt, mehrere_standorte')
      .eq('owner_id', ownerId)
      .maybeSingle();
    if (error) {
      console.warn('[ueberschreibung] nicht lesbar, es gilt der Plan:', error.code || error.message);
      return null;
    }
    return data || null;
  } catch (err) {
    console.warn('[ueberschreibung] Fehler, es gilt der Plan:', /** @type {Error} */ (err)?.message || err);
    return null;
  }
}
