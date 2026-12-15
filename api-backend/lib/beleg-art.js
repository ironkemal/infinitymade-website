// Belegart für Anzeige und Auswertung (Gesamttest 14.12.2026, F-J1).
//
// `rechnung_zahlung_buchen` (0179/0180/0183) legt jede Rechnungszahlung mit Verordnung als
// belegliste.type='zuzahlung' an — auch die einer Privat-, Selbstzahler- oder BG-Rechnung. Gespeicherte
// Belege bleiben unverändert (GoBD); Journal, CSV, Typfilter, Statistik und DATEV leiten die Art aus der
// Rechnungsart ab. Den gespeicherten Typ umzustellen hätte Nebenwirkungen auf Erstattung und Storno
// (db-ustasi 14.12.2026).

import { inBloecken } from './praxis-nutzung.js';

/** Rechnungsarten mit eigenem Erlöskonto: deren Zahlungen sind keine Zuzahlung. */
export const RECHNUNGSARTEN = ['privat', 'selbstzahler', 'bg'];

/**
 * @param {string} type  gespeicherter belegliste.type
 * @param {string | null | undefined} rechnungsart  invoices.invoice_type der verknüpften Rechnung
 * @returns {string}
 */
export function belegArtFuerAnzeige(type, rechnungsart) {
  return type === 'zuzahlung' && !!rechnungsart && RECHNUNGSARTEN.includes(rechnungsart) ? 'rechnung' : type;
}

/**
 * IDs der Rechnungen (aus `ids`) mit Rechnungsart privat/selbstzahler/bg. Wirft beim Lesefehler.
 * @param {any} supabase @param {string} tenantId @param {Array<string | null | undefined>} ids
 * @returns {Promise<Set<string>>}
 */
export async function rechnungsartRechnungen(supabase, tenantId, ids) {
  const eindeutig = [...new Set(ids.filter(Boolean).map(String))];
  if (!eindeutig.length) return new Set();
  const zeilen = await inBloecken(eindeutig, (teil, von, bis) => supabase.from('invoices').select('id, invoice_type')
    .eq('owner_id', tenantId).in('id', teil).order('id', { ascending: true }).range(von, bis));
  return new Set(zeilen.filter(i => RECHNUNGSARTEN.includes(i.invoice_type)).map(i => String(i.id)));
}
