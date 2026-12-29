/**
 * kalender-luecke-warteliste.js — freie Lücke im Kalender → passende Wartende direkt in der Terminmaske (Ops #395).
 *
 * Warum es das gibt
 * ─────────────────
 * Der Warteliste-Abgleich lief bisher nur beim Absagen (Nachrücker). Wer eine freie Stelle im Kalender anklickt, um
 * dort jemanden einzutragen, sah nicht, dass auf der Warteliste schon jemand genau auf so einen Platz wartet.
 *
 * Ablauf
 * ──────
 * Neuer Termin aus der Tages-/Wochenansicht (Startzeit und Person stehen in der Maske) → `POST /api/warteliste/match`
 * mit `{ luecke }`. Der Server prüft je Wartendem die benötigte Dauer (Wunsch → Leistung → 30 Min.) mit derselben
 * Verfügbarkeitsregel wie die Terminmaske (Termine, Arbeitszeit, Pause, Abwesenheit, Standortplan, Raum). Ist die
 * Lücke kürzer, kommt kein Vorschlag. Treffer stehen als Hinweis oben in der Maske; „Anzeigen“ öffnet den bekannten
 * Nachrücker-Dialog, „Diesen Termin geben“ bucht über den vorhandenen atomaren Weg (`uebernimmSlot`: erst Eintrag
 * beanspruchen, dann Termin anlegen). Zeiten in Europe/Berlin; Standort ist der aktive Standort der Maske.
 * „Nachricht mit KI“ kommt als `nachrueckerKi` von dashboard.js (derselbe Knopf wie nach einer Absage).
 *
 * Erste Verwendung: module/planung-bruecke.js (`planungVerdrahten`). Auslöser: `change` an #bkEmployee/#bkStart —
 * die Kalenderklicks in dashboard.js setzen die Person und lösen `change` aus.
 */
import { zeigeNachrueckerModal, uebernimmSlot, vermerkeKontakt } from './warteliste-nachruecker.js?v=20261212tc1';
import { berlinZuIso } from './anfrage-pruefung.js?v=20261210b02';
import { emit } from './signal.js?v=20260813';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Lücke aus den Werten der Terminmaske. `null`, wenn es kein neuer Termin mit Startzeit und eindeutiger Person ist.
 * @param {{ id?: string|null, start?: string|null, empId?: string|null, businessId?: string|null }} werte
 * @returns {{ start_time: string, user_id: string, business_id: string|null } | null}
 */
export function lueckeAusMaske({ id, start, empId, businessId }) {
  if (id) return null;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(String(start || ''));
  if (!m || !UUID.test(String(empId || ''))) return null;
  const startIso = berlinZuIso(m[1], m[2]);
  if (!startIso) return null;
  return { start_time: startIso, user_id: String(empId), business_id: UUID.test(String(businessId || '')) ? String(businessId) : null };
}

/** @param {number} n */
export function lueckenHinweisText(n) {
  return n === 1
    ? '1 Person auf der Warteliste passt in diese Lücke.'
    : `${n} Personen auf der Warteliste passen in diese Lücke.`;
}

/**
 * @param {{ apiBase: string, token: string, luecke: object, fetchFn?: typeof fetch }} opts
 * @returns {Promise<{ candidates: any[], total: number }>}
 */
export async function holeLueckenWartende({ apiBase, token, luecke, fetchFn = fetch }) {
  const res = await fetchFn(`${apiBase}/warteliste/match`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ luecke }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { candidates = [], total = 0 } = await res.json();
  return { candidates, total };
}

/**
 * Terminfenster für einen Wartenden: ab Lückenstart für seine benötigte Dauer (vom Server geprüft).
 * @param {{ start_time: string, user_id: string, business_id: string|null }} luecke
 * @param {{ benoetigt_min?: number, service_id?: string|null }} eintrag
 */
export function slotFuerEintrag(luecke, eintrag) {
  const dauer = Number(eintrag?.benoetigt_min) || 30;
  return {
    user_id: luecke.user_id,
    business_id: luecke.business_id,
    service_id: eintrag?.service_id || null,
    start_time: luecke.start_time,
    end_time: new Date(Date.parse(luecke.start_time) + dauer * 60000).toISOString(),
  };
}

/** @param {{ code?: string, message?: string } | null | undefined} error */
export function terminFehlerText(error) {
  const m = String(error?.message || '');
  if (error?.code === '23P01' || m.includes('no_overlapping_bookings') || m.toLowerCase().includes('overlap')) {
    return 'Dieser Zeitraum ist inzwischen belegt. Bitte die Lücke neu anklicken.';
  }
  return m || 'Termin konnte nicht angelegt werden.';
}

/** @param {string} iso */
const lueckeText = (iso) => 'Freie Lücke: ' + new Date(iso).toLocaleString('de-DE', {
  timeZone: 'Europe/Berlin', weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
}) + ' Uhr';

/**
 * Einmal beim Start (planung-bruecke.js).
 * @param {{ supabase: any, apiBase: string, getToken: () => Promise<string|undefined>, getOwnerId: () => string,
 *   getBusinessId?: () => string|null, showToast?: (text: string, art?: string) => void,
 *   nachrueckerKi?: (candidates: any[], slot: { start_time: string }) => void }} deps
 */
export function mountLueckeWarteliste(deps) {
  const feld = (/** @type {string} */ id) => document.getElementById(id);
  const modal = feld('bookingModal');
  const hinweis = feld('bkLueckeHinweis');
  const text = feld('bkLueckeText');
  const knopf = feld('bkLueckeBtn');
  if (!modal || !hinweis || !text || !knopf) return;

  let version = 0;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  /** @type {{ luecke: NonNullable<ReturnType<typeof lueckeAusMaske>>, candidates: any[] } | null} */
  let stand = null;
  const maske = () => lueckeAusMaske({
    id: /** @type {HTMLInputElement|null} */ (feld('bk-id'))?.value,
    start: /** @type {HTMLInputElement|null} */ (feld('bkStart'))?.value,
    empId: /** @type {HTMLSelectElement|null} */ (feld('bkEmployee'))?.value,
    businessId: deps.getBusinessId?.() ?? null,
  });
  const verbergen = () => { hinweis.hidden = true; stand = null; };

  const pruefen = () => {
    const v = ++version;
    clearTimeout(timer);
    verbergen();
    if (modal.hidden) return;
    const luecke = maske();
    if (!luecke) return;
    timer = setTimeout(async () => {
      try {
        const token = await deps.getToken();
        if (!token) return;
        const { candidates, total } = await holeLueckenWartende({ apiBase: deps.apiBase, token, luecke });
        // Nur zeigen, was noch zur Maske passt: Person/Zeit können sich während der Anfrage geändert haben.
        if (v !== version || modal.hidden || JSON.stringify(maske()) !== JSON.stringify(luecke) || !total) return;
        stand = { luecke, candidates };
        text.textContent = lueckenHinweisText(total);
        hinweis.hidden = false;
      } catch (e) {
        // Zusatzhilfe: ein Fehler hier hält die Terminmaske nicht auf.
        console.warn('[luecke-warteliste]', e);
      }
    }, 250);
  };

  for (const id of ['bkStart', 'bkEmployee']) feld(id)?.addEventListener('change', pruefen);
  feld('bkStart')?.addEventListener('input', pruefen);
  new MutationObserver(() => {
    if (!modal.hidden) return;
    version++;
    clearTimeout(timer);
    verbergen();
  }).observe(modal, { attributes: true, attributeFilter: ['hidden'] });

  knopf.addEventListener('click', () => {
    if (!stand) return;
    const { luecke, candidates } = stand;
    zeigeNachrueckerModal({
      candidates,
      slot: { start_time: luecke.start_time },
      aufKontakt: async (e) => vermerkeKontakt({ apiBase: deps.apiBase, token: await deps.getToken(), eintragId: String(e.id) }),
      uebernehmen: async (eintrag) => {
        const token = await deps.getToken();
        if (!token) return;
        const r = await uebernimmSlot({
          supabase: deps.supabase, apiBase: deps.apiBase, token, eintrag,
          slot: slotFuerEintrag(luecke, /** @type {any} */ (eintrag)), ownerId: deps.getOwnerId(),
        });
        if (!r.ok) { deps.showToast?.(terminFehlerText(/** @type {any} */ (r.error)), 'error'); return; }
        if (r.warnung) console.warn('[luecke-warteliste] Eintrag nicht abgehakt:', r.warnung);
        const wl = feld('wlMatchModal');
        if (wl) wl.hidden = true;
        modal.hidden = true;
        const name = `${eintrag.leads?.first_name || ''} ${eintrag.leads?.last_name || ''}`.trim();
        deps.showToast?.(`Termin an ${name || 'die wartende Person'} vergeben.`, 'success');
        emit('bookings:changed', { id: r.bookingId, quelle: 'warteliste' });
      },
    });
    const zeile = feld('wlMatchSlot');
    if (zeile) zeile.textContent = lueckeText(luecke.start_time);
    deps.nachrueckerKi?.(candidates, { start_time: luecke.start_time });
  });
}
