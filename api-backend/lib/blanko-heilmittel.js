/**
 * Heilmittelauswahl einer Ergo-Blankoverordnung speichern (E9b).
 *
 * Warum ein eigener Weg: PATCH /api/rezept/:id ersetzt die ganze Verordnung, ein fehlendes Feld wird dort geleert.
 * Hier ändert sich nur `heilmittel_items`. Verwendete Einträge dürfen weder wegfallen noch rücken, weil die Termine
 * über die Position in der Liste auf sie zeigen (Migration 0208 sichert dasselbe in der Datenbank).
 * Zuerst benutzt: POST /api/rezept/:id/blanko-heilmittel.
 */
import { fachbereichKanon } from '../billing/codes/fachbereich.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { pruefeBlankoHeilmittelAuswahl } from './ergo-blanko-behandlung.js';
import { standVeraltet } from './rezept-felder.js';

const KONFLIKT = { code: 'KONFLIKT_VERALTET', error: 'Diese Verordnung wurde zwischenzeitlich geändert. Bitte neu laden und erneut auswählen.' };
const IN_VERWENDUNG = { code: 'HEILMITTEL_IN_VERWENDUNG', error: 'Ein bereits bei einem Termin verwendetes Heilmittel darf nicht entfernt oder verschoben werden.' };

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tenantId: string, id: string, items: unknown, erwartetUpdatedAt?: unknown }} p
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function speichereBlankoHeilmittel(supabase, { tenantId, id, items, erwartetUpdatedAt = null }) {
  const { data: rx, error } = await supabase.from('prescriptions')
    .select('id, updated_at, therapie_bereich, is_blanko, diagnosegruppe, status, abrechnung_status, belegnummer, abrechnung_id, extern_abgerechnet_am')
    .eq('id', id).eq('owner_id', tenantId).maybeSingle();
  if (error) return { status: 500, body: { error: 'Die Verordnung konnte nicht gelesen werden.' } };
  if (!rx) return { status: 404, body: { error: 'Verordnung nicht gefunden.' } };
  if (standVeraltet(erwartetUpdatedAt, rx.updated_at)) return { status: 409, body: KONFLIKT };
  if (rx.belegnummer || rx.abrechnung_id || rx.extern_abgerechnet_am || ['abgerechnet', 'storniert', 'archiviert'].includes(String(statusAusAbrechnungStatus(rx.abrechnung_status)))) {
    return { status: 409, body: { error: 'Diese Verordnung ist schon abgerechnet und kann nicht mehr geändert werden.' } };
  }
  if (fachbereichKanon(rx.therapie_bereich) !== 'ergo' || !rx.is_blanko) {
    return { status: 422, body: { code: 'NICHT_VORGESEHEN', error: 'Die Auswahl gibt es nur für Blankoverordnungen in der Ergotherapie.' } };
  }
  const pruefung = pruefeBlankoHeilmittelAuswahl(items, { diagnosegruppe: rx.diagnosegruppe });
  if (!pruefung.ok) return { status: pruefung.status, body: { error: pruefung.error, field: 'heilmittel_items' } };

  const schreiben = supabase.from('prescriptions')
    .update({ heilmittel_items: pruefung.items, updated_at: new Date().toISOString() })
    .eq('id', id).eq('owner_id', tenantId);
  const { data: upd, error: updErr } = await (rx.updated_at ? schreiben.eq('updated_at', rx.updated_at) : schreiben.is('updated_at', null)).select('id, updated_at');
  if (updErr?.message === 'HEILMITTEL_IN_VERWENDUNG') return { status: 409, body: IN_VERWENDUNG };
  if (updErr) return { status: 500, body: { error: 'Die Heilmittel konnten nicht gespeichert werden.' } };
  if (!upd?.length) return { status: 409, body: KONFLIKT };
  return { status: 200, body: { success: true, prescription_id: id, heilmittel_items: pruefung.items, updated_at: upd[0].updated_at } };
}
