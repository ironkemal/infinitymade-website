// Privatrechnungen im Mahnwesen (0194, Freigabe Kemal 25.12.2026; Regeln legal-de/db-ustasi 25.12.2026).
//
// Mahnbar ist nur, was ein gespeichertes Zahlungsziel hat (`invoices.faellig_am`, setzt die Datenbank beim Abschluss),
// dessen Tag vorbei ist und wo nach allen Zahlungen, Erstattungen und Ausbuchungen noch etwas offen ist.
// Positivliste: BG-Rechnungen schuldet der Unfallversicherungsträger, Zuzahlungen mahnt der Weg über die Verordnung.

import { inBloecken } from '../../lib/praxis-nutzung.js';
import { ausfallIstFaellig } from '../ausfall/faelligkeit.js';

export const MAHNBARE_RECHNUNGSARTEN = ['privat', 'selbstzahler'];

export const RECHNUNG_FELDER = 'id, owner_id, business_id, invoice_number, invoice_type, issued_at, faellig_am, total_patient, status, payment_status, storno_von, patient_name, lead_id, patient_id, empfaenger_snapshot';

/** @param {unknown} v */
const cent = (v) => Math.round((Number(v) || 0) * 100);

/**
 * Warum diese Rechnung nicht gemahnt werden darf; null = darf (der offene Rest wird getrennt geprüft).
 * @param {any} inv @param {Date} [jetzt] @returns {string | null}
 */
export function mahnHindernis(inv, jetzt = new Date()) {
  if (!MAHNBARE_RECHNUNGSARTEN.includes(inv?.invoice_type)) return 'Diese Rechnungsart wird nicht über das Mahnwesen gemahnt.';
  if (inv.storno_von || inv.status !== 'sent' || inv.payment_status === 'paid') return 'Diese Rechnung ist nicht mehr offen.';
  if (inv.empfaenger_snapshot?.art === 'dritter' && inv.empfaenger_snapshot.kostenuebernahme_am) return 'Die Kosten hat ein Dritter übernommen. Bitte klären Sie die offene Zahlung direkt mit dem Rechnungsempfänger.';
  if (!inv.faellig_am) return 'Zu dieser Rechnung ist kein Zahlungsziel gespeichert. Sie kann hier nicht gemahnt werden.';
  if (!ausfallIstFaellig(inv, jetzt)) return 'Diese Rechnung ist noch nicht überfällig.';
  return null;
}

/**
 * Summe der Zahlungen je Rechnung in Cent. Ein Lesefehler wirft: Ohne Zahlungen sähe jede Rechnung unbezahlt aus.
 * @param {any} supabase @param {string} tenantId @param {string[]} ids @returns {Promise<Map<string, number>>}
 */
export async function gezahltJeRechnung(supabase, tenantId, ids) {
  const zeilen = await inBloecken(ids, (teil, von, bis) => supabase.from('rechnung_zahlungen')
    .select('id, invoice_id, betrag_eur').eq('owner_id', tenantId).in('invoice_id', teil)
    .order('id', { ascending: true }).range(von, bis));
  /** @type {Map<string, number>} */
  const summe = new Map();
  for (const z of zeilen) summe.set(z.invoice_id, (summe.get(z.invoice_id) || 0) + cent(z.betrag_eur));
  return summe;
}

/**
 * Beträge in Euro. Ein negativer Zahlungssaldo erhöht die Forderung nicht (wie in den Offenen Posten).
 * @param {any} inv @param {number} [gezahltCent]
 */
export function rechnungsRest(inv, gezahltCent = 0) {
  const gesamt = cent(inv.total_patient), gezahlt = Math.max(0, gezahltCent);
  return { gesamt: gesamt / 100, gezahlt: gezahlt / 100, rest: Math.max(0, gesamt - gezahlt) / 100 };
}

/**
 * Unter 18 am heutigen Berliner Tag: Der Brief geht an die gesetzliche Vertretung (§§ 107, 108 BGB).
 * @param {string | null | undefined} geburtsdatum JJJJ-MM-TT @param {string} heute JJJJ-MM-TT
 */
export function istMinderjaehrig(geburtsdatum, heute) {
  const m = /^(\d{4})(-\d{2}-\d{2})/.exec(String(geburtsdatum || ''));
  return !!m && `${Number(m[1]) + 18}${m[2]}` > heute;
}
