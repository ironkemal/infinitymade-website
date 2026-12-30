/**
 * Mit der Arztpraxis vereinbarte Änderung der Therapiefrequenz speichern oder entfernen (E18c).
 *
 * Warum: Die Praxis darf nur im Einvernehmen von der verordneten Frequenz abweichen, die Gesamtmenge bleibt gleich
 * (Ergo-Vertrag § 125, Anlage 3 Buchst. i). In die Kassendatei gehört dann die geänderte Frequenz (Anlage 1 TP5 V21,
 * Kap. 5.5.3.3). `frequenz` bleibt wie verordnet, Mengendeckel und Prüfung rechnen weiter mit ihr.
 * Zuerst benutzt: POST /api/rezept/:id/frequenz-aenderung.
 */
import { fachbereichKanon } from '../billing/codes/fachbereich.js';
import { therapiefrequenzAusText } from '../billing/dta/zhe-kennzeichen.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { berlinHeute, istStichtag } from './berlin-tag.js';
import { standVeraltet } from './rezept-felder.js';

/** Logopädie hat dieselbe Regel und braucht hier nur ihren Eintrag, sobald ihre Oberfläche ihn anbietet. */
const BEREICHE = new Set(['ergo']);

const KONFLIKT = { code: 'KONFLIKT_VERALTET', error: 'Diese Verordnung wurde zwischenzeitlich geändert. Bitte neu laden und erneut eintragen.' };

/**
 * Welche Frequenz in die Kassendatei gehört.
 * @param {{ frequenz?: string | null, frequenz_geaendert?: string | null }} rx
 */
export const geltendeFrequenz = (rx) => rx.frequenz_geaendert || rx.frequenz;

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tenantId: string, id: string, frequenz: unknown, am: unknown, erwartetUpdatedAt?: unknown }} p  frequenz und am leer = Eintrag entfernen
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function speichereFrequenzAenderung(supabase, { tenantId, id, frequenz, am, erwartetUpdatedAt = null }) {
  const { data: rx, error } = await supabase.from('prescriptions')
    .select('id, updated_at, therapie_bereich, rezeptart, is_blanko, ausstellungsdatum, frequenz, abrechnung_status, belegnummer, abrechnung_id, extern_abgerechnet_am')
    .eq('id', id).eq('owner_id', tenantId).maybeSingle();
  if (error) return { status: 500, body: { error: 'Die Verordnung konnte nicht gelesen werden.' } };
  if (!rx) return { status: 404, body: { error: 'Verordnung nicht gefunden.' } };
  if (standVeraltet(erwartetUpdatedAt, rx.updated_at)) return { status: 409, body: KONFLIKT };
  if (rx.belegnummer || rx.abrechnung_id || rx.extern_abgerechnet_am || ['abgerechnet', 'storniert', 'archiviert'].includes(String(statusAusAbrechnungStatus(rx.abrechnung_status)))) {
    return { status: 409, body: { error: 'Diese Verordnung ist schon abgerechnet und kann nicht mehr geändert werden.' } };
  }
  if (!BEREICHE.has(String(fachbereichKanon(rx.therapie_bereich))) || (rx.rezeptart || 'kassen') !== 'kassen' || rx.is_blanko) {
    return { status: 422, body: { code: 'NICHT_VORGESEHEN', error: 'Für diese Verordnung lässt sich keine geänderte Frequenz eintragen.' } };
  }

  const text = String(frequenz ?? '').trim(), tag = String(am ?? '').trim();
  if (text || tag) {
    if (!text) return { status: 422, body: { code: 'FREQUENZ_FEHLT', field: 'frequenz', error: 'Bitte die vereinbarte Frequenz eintragen, zum Beispiel „1-2x pro Woche“.' } };
    if (!istStichtag(tag) || tag > berlinHeute() || (rx.ausstellungsdatum && tag < rx.ausstellungsdatum)) {
      return { status: 422, body: { code: 'DATUM_UNGUELTIG', field: 'am', error: 'Das Datum der Absprache muss zwischen Ausstellungsdatum und heute liegen.' } };
    }
    if (text.length > 100) return { status: 422, body: { code: 'FREQUENZ_ZU_LANG', field: 'frequenz', error: 'Die Frequenz darf höchstens 100 Zeichen lang sein.' } };
    // Unlesbares hielte erst die Kassendatei an. Hier sieht es, wer es eingibt.
    try { therapiefrequenzAusText(text); }
    catch (e) { return { status: 422, body: { code: /** @type {any} */ (e).code, field: 'frequenz', error: /** @type {Error} */ (e).message } }; }
    if (text === String(rx.frequenz ?? '').trim()) return { status: 422, body: { code: 'FREQUENZ_GLEICH', field: 'frequenz', error: 'Das ist die verordnete Frequenz, daran ändert sich nichts.' } };
  }

  const { data: upd, error: updErr } = await supabase.from('prescriptions')
    .update({ frequenz_geaendert: text || null, frequenz_geaendert_am: tag || null, updated_at: new Date().toISOString() })
    .eq('id', id).eq('owner_id', tenantId).eq('updated_at', rx.updated_at).select('id, updated_at');
  if (updErr) return { status: 500, body: { error: 'Die Frequenz konnte nicht gespeichert werden.' } };
  if (!upd?.length) return { status: 409, body: KONFLIKT };
  return { status: 200, body: { success: true, prescription_id: id, frequenz_geaendert: text || null, frequenz_geaendert_am: tag || null, updated_at: upd[0].updated_at } };
}
