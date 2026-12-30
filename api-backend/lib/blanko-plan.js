/**
 * Therapieplan einer Ergo-Blankoverordnung und voraussichtliche Zuzahlung (E9b, Teil 2).
 *
 * Warum: Die Praxis dokumentiert Auswahl, Frequenz, Dauer und Anzahl der Termine (Vertrag § 125a, § 6) und nennt der
 * versicherten Person vorher schriftlich die voraussichtliche Zuzahlung (§ 3 Abs. 2). Der Plan ist nie eine Abrechnungsmenge.
 * Alles gibt die Praxis ein, nichts wird vorgeschlagen. Eigener Weg, weil PATCH /api/rezept/:id fehlende Felder leert.
 * Zuerst benutzt: GET und POST /api/rezept/:id/therapieplan.
 */
import { blankoPlanZeilen } from '../billing/codes/ergo-blanko-zeilen.js';
import { fachbereichKanon } from '../billing/codes/fachbereich.js';
import { statusAusAbrechnungStatus } from '../billing/utils/einreichbar.js';
import { haengeBefreiungenAn } from '../billing/zuzahlung/tagesstatus.js';
import { rechneLeistungszeilen } from '../billing/zuzahlung/verordnung-soll.js';
import { berlinHeute } from './berlin-tag.js';
import { pruefeTherapieplan } from './blanko-plan-pruefung.js';
import { hatGesetzlicheZuzahlung, standVeraltet } from './rezept-felder.js';

const FELDER = 'id, owner_id, patient_id, updated_at, therapie_bereich, rezeptart, is_blanko, diagnosegruppe, status, abrechnung_status, belegnummer, abrechnung_id, '
  + 'extern_abgerechnet_am, ausstellungsdatum, behandlungsbeginn, hausbesuch, hausbesuch_ort, zuzahlung_befreit, heilmittel_items, therapieplan, leads:patient_id (geburtsdatum), prescription_sessions (status, done_at)';
const KONFLIKT = { code: 'KONFLIKT_VERALTET', error: 'Diese Verordnung wurde zwischenzeitlich geändert. Bitte neu laden und erneut eintragen.' };

/**
 * Voraussichtliche Zuzahlung nach dem Therapieplan: dieselben Zeilen und derselbe Rechner wie das Soll, damit der gedruckte
 * Betrag und die Forderung gleich sind.
 * @param {any} rx  mit `befreiungen` (haengeBefreiungenAn) @param {string} [heute] JJJJ-MM-TT
 * @returns {{ betrag: number | null, grund: 'befreit' | 'kein_plan' | 'angabe_fehlt' | 'ohne_preis' | 'keine_gesetzliche' | null, blatt: number, anteil: number, hinweis?: string }}
 */
export function voraussichtlicheZuzahlung(rx, heute = berlinHeute()) {
  const leer = { betrag: null, blatt: 0, anteil: 0 };
  if (!hatGesetzlicheZuzahlung(rx)) return { ...leer, betrag: 0, grund: 'keine_gesetzliche' };
  const tag = (rx.prescription_sessions || []).filter((/** @type {any} */ s) => s.status === 'done' && s.done_at)
    .map((/** @type {any} */ s) => berlinHeute(new Date(s.done_at))).sort()[0] || heute;
  try {
    const sitzungen = blankoPlanZeilen(rx, tag);
    if (!sitzungen) return { ...leer, grund: 'kein_plan' };
    const { zeilen, live } = rechneLeistungszeilen({ rx, erbracht: { podo: false, sitzungen }, sector: 'ergotherapie', heute });
    if (zeilen.some((z) => !z.gefunden)) return { ...leer, grund: 'ohne_preis' };
    return { betrag: live.gesZuzahlung, grund: live.befreiungsgrund ? 'befreit' : null, blatt: live.pauschZuzahlung, anteil: live.prozZuzahlung };
  } catch (e) {
    if (/** @type {any} */ (e)?.status !== 422) throw e;
    return { ...leer, grund: 'angabe_fehlt', hinweis: /** @type {Error} */ (e).message };
  }
}

/** @param {{ from: (table: string) => any }} supabase @param {string} tenantId @param {string} id */
async function lade(supabase, tenantId, id) {
  const { data: rx, error } = await supabase.from('prescriptions').select(FELDER).eq('id', id).eq('owner_id', tenantId).maybeSingle();
  if (error && (['42703', 'PGRST204'].includes(error.code))) return { fehler: { status: 409, body: { code: 'UPDATE_NOETIG', error: 'Für den Therapieplan ist zuerst das Datenbank-Update nötig.' } } };
  if (error) return { fehler: { status: 500, body: { error: 'Die Verordnung konnte nicht gelesen werden.' } } };
  if (!rx) return { fehler: { status: 404, body: { error: 'Verordnung nicht gefunden.' } } };
  if (fachbereichKanon(rx.therapie_bereich) !== 'ergo' || !rx.is_blanko) {
    return { fehler: { status: 422, body: { code: 'NICHT_VORGESEHEN', error: 'Den Therapieplan gibt es nur für Blankoverordnungen in der Ergotherapie.' } } };
  }
  await haengeBefreiungenAn(/** @type {any} */ (supabase), tenantId, [rx]);
  return { rx };
}

/** @param {{ from: (table: string) => any }} supabase @param {{ tenantId: string, id: string }} p @returns {Promise<{ status: number, body: any }>} */
export async function leseTherapieplan(supabase, { tenantId, id }) {
  const { rx, fehler } = await lade(supabase, tenantId, id);
  return fehler || { status: 200, body: { therapieplan: rx.therapieplan ?? null, zuzahlung: voraussichtlicheZuzahlung(rx) } };
}

/**
 * @param {{ from: (table: string) => any }} supabase
 * @param {{ tenantId: string, id: string, plan: unknown, erwartetUpdatedAt?: unknown }} p
 * @returns {Promise<{ status: number, body: any }>}
 */
export async function speichereTherapieplan(supabase, { tenantId, id, plan, erwartetUpdatedAt = null }) {
  const { rx, fehler } = await lade(supabase, tenantId, id);
  if (fehler) return fehler;
  if (standVeraltet(erwartetUpdatedAt, rx.updated_at)) return { status: 409, body: KONFLIKT };
  if (rx.belegnummer || rx.abrechnung_id || rx.extern_abgerechnet_am || ['abgerechnet', 'storniert', 'archiviert'].includes(String(statusAusAbrechnungStatus(rx.abrechnung_status)))) {
    return { status: 409, body: { error: 'Diese Verordnung ist schon abgerechnet und kann nicht mehr geändert werden.' } };
  }
  const pruefung = pruefeTherapieplan(plan, rx.heilmittel_items);
  if (!pruefung.ok) return { status: pruefung.status, body: { error: pruefung.error, field: 'therapieplan' } };
  const therapieplan = { am: berlinHeute(), ...pruefung.plan };
  const schreiben = supabase.from('prescriptions').update({ therapieplan, updated_at: new Date().toISOString() }).eq('id', id).eq('owner_id', tenantId);
  const { data: upd, error } = await (rx.updated_at ? schreiben.eq('updated_at', rx.updated_at) : schreiben.is('updated_at', null)).select('id, updated_at');
  if (error) return { status: 500, body: { error: 'Der Therapieplan konnte nicht gespeichert werden.' } };
  if (!upd?.length) return { status: 409, body: KONFLIKT };
  return { status: 200, body: { success: true, therapieplan, zuzahlung: voraussichtlicheZuzahlung({ ...rx, therapieplan }), updated_at: upd[0].updated_at } };
}
