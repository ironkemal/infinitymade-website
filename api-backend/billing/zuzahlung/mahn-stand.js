/**
 * Mahnstand der Ergo-Verordnungen: gemahnt wird höchstens, was das Soll fordert.
 *
 * Warum: Die Mahnung liest den gespeicherten Betrag (`prescriptions.zuzahlung_eur`). Der kann noch die volle Verordnung
 * meinen, obwohl nur ein Teil erbracht und abgerechnet wurde oder der Rest nach einer Pause oder nach der Entlassung
 * verfallen ist. Zuerst benutzt: billing/api/mahnwesen.routes.js. Physio, Logopädie und Podologie bleiben unberührt.
 */
import { inBloecken } from '../../lib/praxis-nutzung.js';
import { fachbereichDerVerordnung } from '../codes/fachbereich.js';
import { SOLL_FELDER, ermittleZuzahlungSollStapel } from './verordnung-soll.js';

/** @typedef {ReturnType<typeof import('./bezahlt.js').offeneZuzahlung> & { unklar?: boolean }} MahnStand */

/**
 * @param {{ supabase: import('@supabase/supabase-js').SupabaseClient<any>, tenantId: string, sector?: string | null,
 *   rxs: Array<{ id: string, therapie_bereich?: string | null }>, staende: Map<string, MahnStand>, saldoByRx: Map<string, number> }} p
 *   sector: Fachbereich der Praxis, gilt für Verordnungen ohne eigenen
 *   staende: aus `offeneZuzahlung()`; bezahlte bleiben, wie sie sind
 * @returns {Promise<Map<string, MahnStand>>}  neue Map; `unklar`: Betrag nicht bestimmbar, dann keine Mahnung
 */
export async function mahnStaendeNachSoll({ supabase, tenantId, sector = null, rxs, staende, saldoByRx }) {
  const ids = rxs.filter((r) => fachbereichDerVerordnung(r, sector) === 'ergo' && !staende.get(r.id)?.bezahlt).map((r) => r.id);
  if (!ids.length) return staende;
  const voll = await inBloecken(ids, (teil, von, bis) => supabase.from('prescriptions').select(SOLL_FELDER)
    .eq('owner_id', tenantId).in('id', teil).order('id', { ascending: true }).range(von, bis));
  const soll = await ermittleZuzahlungSollStapel({ supabase, rxs: voll, tenantId, sector });
  const neu = new Map(staende);
  for (const id of ids) {
    const alt = /** @type {MahnStand} */ (staende.get(id)), s = soll.get(id);
    if (!s || s.unbekannt) { neu.set(id, { ...alt, unklar: true }); continue; }
    const rest = Math.min(alt.rest, Math.round((s.forderung - (saldoByRx.get(id) || 0)) * 100) / 100);
    neu.set(id, { ...alt, gesamt: Math.min(alt.gesamt, s.soll), rest, bezahlt: rest <= 0.005 });
  }
  return neu;
}
