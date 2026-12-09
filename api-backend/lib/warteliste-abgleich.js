/**
 * warteliste-abgleich.js — passt ein Wartelisten-Wunsch auf einen frei gewordenen Termin? (Phase D, 09.12.2026)
 *
 * Warum eigene Datei: Der Abgleich stand als Filter mitten in `POST /api/warteliste/match` und kannte nur Leistung,
 * Wochentag und Uhrzeit. Seit 0167 kommen Standort, Behandler:in, Dauer und Ablaufdatum dazu — als reine Funktion
 * ist jede Regel einzeln prüfbar. NULL bzw. leer heißt bei jedem Kriterium „egal“.
 *
 * Erste Verwendung: api-backend/billing/api/warteliste.routes.js (`/match`).
 */

const WOCHENTAG = /** @type {Record<string, string>} */ ({ Mon: 'Mo', Tue: 'Di', Wed: 'Mi', Thu: 'Do', Fri: 'Fr', Sat: 'Sa', Sun: 'So' });

/** @param {string|null|undefined} t  "HH:MM[:SS]" */
export function minutenAus(t) {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return Number.isFinite(h) ? h * 60 + (m || 0) : null;
}

/**
 * Freier Termin aus einer `bookings`-Zeile, in Berliner Ortszeit.
 * @param {{ start_time: string, end_time?: string|null, service_id?: string|null, user_id?: string|null, business_id?: string|null }} b
 */
export function slotAusTermin(b) {
  const start = new Date(b.start_time);
  const teile = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Berlin', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(start).reduce((o, t) => ({ ...o, [t.type]: t.value }), /** @type {Record<string,string>} */ ({}));
  const ende = b.end_time ? new Date(b.end_time) : null;
  const dauer = ende && Number.isFinite(ende.getTime()) ? Math.round((ende.getTime() - start.getTime()) / 60000) : null;
  return {
    datum: `${teile.year}-${teile.month}-${teile.day}`,
    wochentag: WOCHENTAG[teile.weekday] || teile.weekday,
    zeit: `${teile.hour}:${teile.minute}`,
    minuten: Number(teile.hour) * 60 + Number(teile.minute),
    dauer,
    service_id: b.service_id || null,
    behandler_id: b.user_id || null,
    business_id: b.business_id || null,
  };
}

/**
 * Gibt den ersten Grund zurück, warum der Eintrag NICHT passt, sonst null.
 * @param {{ service_id?: string|null, preferred_days?: unknown, preferred_time_from?: string|null, preferred_time_to?: string|null,
 *   business_id?: string|null, behandler_id?: string|null, dauer_min?: number|null, gueltig_bis?: string|null }} e
 * @param {ReturnType<typeof slotAusTermin>} slot
 * @returns {null | 'leistung' | 'tag' | 'uhrzeit' | 'standort' | 'behandler' | 'dauer' | 'abgelaufen'}
 */
export function warumNichtPassend(e, slot) {
  if (e.gueltig_bis && slot.datum > e.gueltig_bis) return 'abgelaufen';
  if (e.business_id && slot.business_id && e.business_id !== slot.business_id) return 'standort';
  if (e.behandler_id && slot.behandler_id && e.behandler_id !== slot.behandler_id) return 'behandler';
  if (e.service_id && slot.service_id && e.service_id !== slot.service_id) return 'leistung';
  if (Array.isArray(e.preferred_days) && e.preferred_days.length > 0 && !e.preferred_days.includes(slot.wochentag)) return 'tag';
  const von = minutenAus(e.preferred_time_from);
  const bis = minutenAus(e.preferred_time_to);
  if (von !== null && slot.minuten < von) return 'uhrzeit';
  if (bis !== null && slot.minuten > bis) return 'uhrzeit';
  if (e.dauer_min && slot.dauer != null && e.dauer_min > slot.dauer) return 'dauer';
  return null;
}

/** @param {Parameters<typeof warumNichtPassend>[0]} e @param {ReturnType<typeof slotAusTermin>} slot */
export const passtZumSlot = (e, slot) => warumNichtPassend(e, slot) === null;

/**
 * Prüft die Phase-D-Felder einer Eingabe (POST/PATCH). Rein. Referenzen (gehört Standort/Behandler:in zur Praxis?)
 * prüft der DB-Trigger 0167.
 * @param {any} body
 * @returns {{ ok: true, felder: Record<string, unknown> } | { ok: false, error: string }}
 */
export function pruefeZusatzfelder(body) {
  /** @type {Record<string, unknown>} */
  const felder = {};
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  for (const k of ['business_id', 'behandler_id', 'prescription_id']) {
    if (body?.[k] === undefined) continue;
    if (body[k] === null || body[k] === '') { felder[k] = null; continue; }
    if (typeof body[k] !== 'string' || !UUID.test(body[k])) return { ok: false, error: `Ungültige Referenz: ${k}` };
    felder[k] = body[k];
  }
  if (body?.dauer_min !== undefined) {
    const d = body.dauer_min === null || body.dauer_min === '' ? null : Number(body.dauer_min);
    if (d !== null && !(Number.isInteger(d) && d >= 5 && d <= 480)) return { ok: false, error: 'Dauer muss zwischen 5 und 480 Minuten liegen.' };
    felder.dauer_min = d;
  }
  if (body?.gueltig_bis !== undefined) {
    const g = body.gueltig_bis === null || body.gueltig_bis === '' ? null : String(body.gueltig_bis);
    if (g !== null && !/^\d{4}-\d{2}-\d{2}$/.test(g)) return { ok: false, error: 'Ungültiges Datum für „gültig bis“.' };
    felder.gueltig_bis = g;
  }
  return { ok: true, felder };
}
