/**
 * plan-anfrage.js — „Plan erweitern anfragen“ (Melih 07.12.2026, Plan „Pläne extern“ A-1).
 *
 * Pläne, Standorte und Module schaltet Praxura frei (Ops), nicht die Praxis selbst.
 * Statt Stripe-Checkout schickt die Praxis eine Anfrage; sie läuft als Support-Ticket über den
 * bestehenden Weg `POST ${API_BASE}/support/tickets` (SaaS → Ops-Datenbank, Box → signiertes
 * Relay an Praxura). Ops erkennt die Anfrage am Marker `techContext.panel = 'plan-anfrage'`
 * (ops/plan-anfrage.js) und setzt den Plan per Knopf. Keine neue Tabelle, kein neuer Endpunkt.
 *
 * Inhalt: nur Plan, Anzahlen und eine freie Nachricht. Keine Patientendaten (Hinweis im Dialog).
 */
import { API_BASE, IST_KUTU } from '../supabase-config.js';
import { readSupabaseAccessToken, SUPPORT_ADRESSE, phiMeldung } from './support-kontakt.js?v=20261209phi1';
import { entitlements } from './entitlements.js?v=20261208s80';

export const PLAN_ANFRAGE_PANEL = 'plan-anfrage';
const NACHRICHT_MAX = 1500;
const ANZAHL_MAX = 50;

/** SaaS-Pläne (Spiegel von api-backend/lib/entitlements.js). */
export const PLAENE_SAAS = Object.freeze([
  { wert: 'starter', name: 'Starter' },
  { wert: 'professional', name: 'Professional' },
  { wert: 'klinik', name: 'Klinik' },
  { wert: 'enterprise', name: 'Enterprise' },
]);
/** Box-Pakete (Lizenzvertrag: solo | praxis | team). */
export const PAKETE_BOX = Object.freeze([
  { wert: 'solo', name: 'Solo' },
  { wert: 'praxis', name: 'Praxis' },
  { wert: 'team', name: 'Team' },
]);

/** @param {unknown} v */
function anzahl(v) {
  const n = Number(v === '' || v === null || v === undefined ? 0 : v);
  return Number.isInteger(n) && n >= 0 && n <= ANZAHL_MAX ? n : null;
}

/**
 * Baut die Ticket-Nutzlast. Rein, damit prüfbar.
 * @param {{ istKutu: boolean, aktuellerPlan?: string|null, wunsch: string, standorte?: unknown, mitarbeiter?: unknown, nachricht?: string }} p
 * @returns {{ ok: true, payload: { subject: string, body: string, category: string, priority: string, techContext: { panel: string, mode: string } } } | { ok: false, fehler: string }}
 */
export function baueAnfrage({ istKutu, aktuellerPlan = null, wunsch, standorte, mitarbeiter, nachricht = '' }) {
  const liste = istKutu ? PAKETE_BOX : PLAENE_SAAS;
  const ziel = liste.find(p => p.wert === wunsch);
  if (!ziel) return { ok: false, fehler: 'Bitte wählen Sie ein Paket.' };
  const s = anzahl(standorte);
  const m = anzahl(mitarbeiter);
  if (s === null || m === null) return { ok: false, fehler: `Anzahlen bitte als ganze Zahl zwischen 0 und ${ANZAHL_MAX}.` };
  const text = String(nachricht || '').trim().slice(0, NACHRICHT_MAX);
  const aktuell = liste.find(p => p.wert === aktuellerPlan);
  if (aktuell && aktuell.wert === ziel.wert && !s && !m && !text) {
    return { ok: false, fehler: 'Bitte nennen Sie, was erweitert werden soll (anderes Paket, Standorte, Mitarbeitende oder Nachricht).' };
  }
  const zeilen = [
    'Anfrage: Plan erweitern',
    `Aktuelles Paket: ${aktuell ? aktuell.name : (aktuellerPlan ? String(aktuellerPlan).slice(0, 40) : 'unbekannt')}`,
    `Gewünschtes Paket: ${ziel.name}`,
  ];
  if (s) zeilen.push(`Zusätzliche Standorte: ${s}`);
  if (m) zeilen.push(`Zusätzliche ${istKutu ? 'Behandler:innen' : 'Mitarbeitende'}: ${m}`);
  if (text) zeilen.push('', 'Nachricht:', text);
  return {
    ok: true,
    payload: {
      subject: `Plan-Anfrage: ${ziel.name}`,
      body: zeilen.join('\n'),
      category: 'sonstiges',
      priority: 'normal',
      techContext: { panel: PLAN_ANFRAGE_PANEL, mode: `plan=${ziel.wert}` },
    },
  };
}

/**
 * Schickt die Anfrage als Support-Ticket.
 * @param {object} payload  aus baueAnfrage
 * @param {{ apiBase?: string, token?: string|null, fetchImpl?: typeof fetch }} [o]
 * @returns {Promise<{ ok: true, ticketNr: string|null } | { ok: false, offline: boolean, fehler: string }>}
 */
export async function sendePlanAnfrage(payload, { apiBase = API_BASE, token = readSupabaseAccessToken(), fetchImpl = fetch } = {}) {
  const offline = { ok: /** @type {false} */ (false), offline: true, fehler: `Die Anfrage konnte gerade nicht übermittelt werden. Bitte schreiben Sie an ${SUPPORT_ADRESSE}.` };
  if (!token) return { ok: false, offline: false, fehler: 'Ihre Anmeldung ist abgelaufen. Bitte neu anmelden.' };
  try {
    const r = await fetchImpl(`${apiBase}/support/tickets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
    const d = await r.json().catch(() => null);
    const phiText = phiMeldung(d);   // B-06/S-87: nicht gesendet, kein Mail-Ausweg
    if (phiText) return { ok: false, offline: false, fehler: phiText };
    if (r.status === 503) return offline;
    if (!r.ok) return { ok: false, offline: false, fehler: r.status === 429 ? 'Zu viele Anfragen. Bitte später erneut versuchen.' : 'Die Anfrage wurde nicht angenommen. Bitte erneut versuchen.' };
    const nr = d?.ticket?.ticket_no;
    return { ok: true, ticketNr: nr === undefined || nr === null ? null : String(nr) };
  } catch {
    return offline;
  }
}

/** @param {unknown} s */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => /** @type {Record<string,string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
}

/**
 * Öffnet den Dialog. Nutzt die Dashboard-Klassen (modal-overlay, form-input …), keine festen Farben.
 * @param {{ doc?: Document, istKutu?: boolean, aktuellerPlan?: string|null, senden?: typeof sendePlanAnfrage }} [o]
 */
export function oeffnePlanAnfrageDialog({ doc = document, istKutu = IST_KUTU, aktuellerPlan, senden = sendePlanAnfrage } = {}) {
  const plan = aktuellerPlan !== undefined ? aktuellerPlan : (entitlements()?.paket ?? null);
  const liste = istKutu ? PAKETE_BOX : PLAENE_SAAS;
  doc.getElementById('planAnfrageModal')?.remove();
  const ov = doc.createElement('div');
  ov.className = 'modal-overlay';
  ov.id = 'planAnfrageModal';
  ov.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" aria-labelledby="planAnfrageTitel">
      <div class="modal-header">
        <span class="modal-title" id="planAnfrageTitel">Plan erweitern anfragen</span>
        <button class="modal-close" type="button" data-pa-zu>✕</button>
      </div>
      <div class="modal-body">
        <p style="font-size:14px;color:var(--text-muted);margin:0 0 12px;line-height:1.5;">
          Pakete, Standorte und Zusatzfunktionen schaltet Praxura für Sie frei. Wir melden uns nach Ihrer Anfrage; die Freischaltung gilt danach sofort. Bitte keine Patientendaten angeben.
        </p>
        <div class="form-group">
          <label class="form-label" for="paWunsch">Gewünschtes Paket</label>
          <select class="form-input" id="paWunsch">${liste.map(p => `<option value="${esc(p.wert)}"${p.wert === plan ? ' selected' : ''}>${esc(p.name)}${p.wert === plan ? ' (aktuell)' : ''}</option>`).join('')}</select>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label" for="paStandorte">Zusätzliche Standorte</label>
            <input class="form-input" id="paStandorte" type="number" min="0" max="${ANZAHL_MAX}" step="1" value="0" />
          </div>
          <div class="form-group">
            <label class="form-label" for="paMitarbeiter">Zusätzliche ${istKutu ? 'Behandler:innen' : 'Mitarbeitende'}</label>
            <input class="form-input" id="paMitarbeiter" type="number" min="0" max="${ANZAHL_MAX}" step="1" value="0" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="paNachricht">Nachricht (optional)</label>
          <textarea class="form-input" id="paNachricht" rows="3" maxlength="${NACHRICHT_MAX}"></textarea>
        </div>
        <p id="paMeldung" role="status" style="font-size:14px;margin:8px 0 0;" hidden></p>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:12px;">
          <button class="btn-ghost" type="button" data-pa-zu>Abbrechen</button>
          <button class="btn-primary" type="button" id="paSenden">Anfrage senden</button>
        </div>
      </div>
    </div>`;
  doc.body.append(ov);
  const zu = () => ov.remove();
  ov.querySelectorAll('[data-pa-zu]').forEach(b => b.addEventListener('click', zu));
  ov.addEventListener('click', e => { if (e.target === ov) zu(); });
  const meldung = /** @type {HTMLElement} */ (ov.querySelector('#paMeldung'));
  const knopf = /** @type {HTMLButtonElement} */ (ov.querySelector('#paSenden'));
  /** @param {string} text @param {boolean} fehler */
  const zeige = (text, fehler) => { meldung.hidden = false; meldung.textContent = text; meldung.style.color = fehler ? 'var(--danger, var(--text-main))' : 'var(--text-main)'; };
  knopf.addEventListener('click', async () => {
    const wert = (/** @type {string} */ id) => /** @type {HTMLInputElement} */ (ov.querySelector(id)).value;
    const a = baueAnfrage({ istKutu, aktuellerPlan: plan, wunsch: wert('#paWunsch'), standorte: wert('#paStandorte'), mitarbeiter: wert('#paMitarbeiter'), nachricht: wert('#paNachricht') });
    if (!a.ok) { zeige(a.fehler, true); return; }
    knopf.disabled = true;
    const r = await senden(a.payload);
    if (!r.ok) { knopf.disabled = false; zeige(r.fehler, true); return; }
    zeige(`Danke, Ihre Anfrage ist eingegangen${r.ticketNr ? ` (Nr. ${r.ticketNr})` : ''}. Den Stand sehen Sie unter Support.`, false);
    knopf.hidden = true;
  });
  return ov;
}
