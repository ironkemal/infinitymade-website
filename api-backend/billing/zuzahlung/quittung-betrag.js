// Was auf der Zuzahlungsquittung als erhalten stehen darf (E6c, B7).
//
// Eine Quittung bestätigt Geld, das angekommen ist. Maßgeblich ist der Saldo im Kassenbuch: eine Teilzahlung
// quittiert nur die Teilzahlung, eine stornierte Zahlung gar nichts. Ohne eine einzige Buchung gilt wie bisher
// der fällige Betrag (die Praxis druckt den Beleg auch vor dem Buchen).

import { SALDO_BELEGARTEN } from './bezahlt.js';

export const KEINE_QUITTUNG = 'Für diese Verordnung ist keine Zuzahlung angefallen oder eingegangen. Eine Quittung über 0,00 € wird nicht erstellt.';

/** @param {number} n */
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * @param {{ soll: number, abzug: number, forderung: number }} zuSoll  aus ermittleZuzahlungSoll
 * @param {Array<{ amount_eur: number | string | null }>} buchungen    Kassenbuch dieser Verordnung
 * @returns {{ erhalten: number, bereitsGezahlt: number, teilzahlung: boolean, ohneBuchung: boolean }}  ohneBuchung: `erhalten` ist errechnet, nicht gebucht
 */
export function erhaltenerBetrag(zuSoll, buchungen) {
  const saldo = r2((buchungen || []).reduce((s, b) => s + Number(b.amount_eur || 0), 0));
  const erhalten = buchungen?.length ? Math.max(0, saldo) : zuSoll.forderung;
  return { erhalten, bereitsGezahlt: zuSoll.abzug, teilzahlung: erhalten < zuSoll.forderung, ohneBuchung: !buchungen?.length };
}

/**
 * @param {import('@supabase/supabase-js').SupabaseClient<any>} supabase
 * @param {{ tenantId: string, rxId: string, zuSoll: { soll: number, abzug: number, forderung: number } }} p
 */
export async function ladeErhaltenenBetrag(supabase, { tenantId, rxId, zuSoll }) {
  const { data, error } = await supabase.from('belegliste').select('amount_eur')
    .eq('owner_id', tenantId).eq('prescription_id', rxId).in('type', SALDO_BELEGARTEN);
  if (error) throw Object.assign(new Error('Kassenbuch konnte nicht geladen werden'), { status: 500 });
  return erhaltenerBetrag(zuSoll, data || []);
}
