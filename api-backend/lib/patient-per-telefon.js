// Findet den Patienten einer Praxis zu einer Telefonnummer (Befund B1, 06.12.2026).
// Vorher: nur die ersten 50 Patienten der Praxis geladen, danach unscharf über die letzten 9 Ziffern
// verglichen. Ab dem 51. Patienten wurde niemand gefunden, und zwei Nummern mit gleichem Ende
// (Festnetz/Handy, andere Vorwahl) konnten verwechselt werden.
// Jetzt: genau der Abgleich, den die Datenbank für Termine nutzt (phone_normalized / handy_normalized).
// Gehören mehrere Patienten zur selben Nummer (Familie), gibt es KEINEN Treffer: lieber nichts
// preisgeben als die Verordnung der falschen Person.
import { normalisiereTelefon } from './telefon.js';

/**
 * @param {any} supabase
 * @param {string} ownerId
 * @param {unknown} telefon
 * @returns {Promise<{ patient: any } | { patient: null, grund: 'ungueltig' | 'nicht_gefunden' | 'mehrdeutig' }>}
 */
export async function findePatientPerTelefon(supabase, ownerId, telefon) {
  const norm = normalisiereTelefon(telefon);
  // Nur Ziffern und ein führendes Plus gelangen in den Filter (keine Filter-Einschleusung).
  if (!norm || !/^\+?\d{6,15}$/.test(norm)) return { patient: null, grund: 'ungueltig' };
  const { data, error } = await supabase
    .from('leads')
    .select('id, first_name, last_name, title')
    .eq('owner_id', ownerId)
    .or(`phone_normalized.eq.${norm},handy_normalized.eq.${norm}`)
    .limit(2);
  if (error) throw error;
  const treffer = data || [];
  if (treffer.length === 0) return { patient: null, grund: 'nicht_gefunden' };
  if (treffer.length > 1) return { patient: null, grund: 'mehrdeutig' };
  return { patient: treffer[0] };
}
