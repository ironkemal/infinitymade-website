// Praxura Cockpit — Plan-Anfragen im Ticket-Drawer (Melih 07.12.2026, Plan „Pläne extern“ A-2).
// Die Praxis fragt im Dashboard „Plan erweitern“ an (module/plan-anfrage.js); das Ticket trägt den
// Marker tech_context.panel = 'plan-anfrage' und mode = 'plan=<wunsch>'. Hier setzt founder den Plan
// über die vorhandene Route POST /api/cockpit/praxen/:ownerId/plan (Protokoll + Stripe-Schutz dort).
// Box-Tickets: Plan = Lizenz → nur Hinweis, keine Schreibaktion.
import { $, esc, toast, openModal, myRole } from './app.js?v=20261204b';
import { t, extendDict } from './i18n.js?v=20261204b';
import { cockpitFetch } from './cockpit-api.js?v=20261204b';

export const PLAN_ANFRAGE_PANEL = 'plan-anfrage';
const PLAENE = ['starter', 'professional', 'klinik', 'enterprise'];
const STATI = ['active', 'trial'];

const DE = {
  'pa.badge': 'Plan-Anfrage', 'pa.wunsch': 'Gewünschtes Paket', 'pa.btn': 'Plan freigeben',
  'pa.box': 'Box-Kunde: Paket = Lizenz. Bitte im Box-Bereich die Lizenz anpassen.',
  'pa.ohneTenant': 'Ticket ohne Praxis-Zuordnung — Plan bitte unter Praxen setzen.',
  'pa.nurFounder': 'Freigabe nur durch founder.',
  'pa.title': 'Plan freigeben (Ticket #{no})', 'pa.plan': 'Paket', 'pa.status': 'Status', 'pa.trial': 'Test bis',
  'pa.grund': 'Grund', 'pa.stripe': 'Stripe-Abo vorhanden: Änderung trotzdem setzen (Stripe kann sie beim nächsten Abo-Ereignis überschreiben)',
  'pa.save': 'Freigeben', 'pa.ok': 'Freigegeben: {plan} / {status}. Bitte Praxis im Ticket informieren.',
  'pa.err': 'Nicht gespeichert ({reason})', 'pa.stripeHint': 'Stripe-Abo aktiv — bitte bestätigen und erneut freigeben.',
};
const EN = {
  'pa.badge': 'Plan request', 'pa.wunsch': 'Requested plan', 'pa.btn': 'Grant plan',
  'pa.box': 'Box customer: plan = licence. Please adjust the licence in the Box area.',
  'pa.ohneTenant': 'Ticket without practice link — please set the plan under Practices.',
  'pa.nurFounder': 'Only founder can grant.',
  'pa.title': 'Grant plan (ticket #{no})', 'pa.plan': 'Plan', 'pa.status': 'Status', 'pa.trial': 'Trial until',
  'pa.grund': 'Reason', 'pa.stripe': 'Stripe subscription exists: set anyway (Stripe may overwrite it on the next subscription event)',
  'pa.save': 'Grant', 'pa.ok': 'Granted: {plan} / {status}. Please inform the practice in the ticket.',
  'pa.err': 'Not saved ({reason})', 'pa.stripeHint': 'Stripe subscription active — please confirm and grant again.',
};
extendDict('de', DE); extendDict('en', EN); extendDict('tr', EN);

/** @param {any} tkt */
export function istPlanAnfrage(tkt) {
  return tkt?.tech_context?.panel === PLAN_ANFRAGE_PANEL;
}

/** @param {any} tkt @returns {string|null} */
export function wunschplanAus(tkt) {
  const m = /^plan=([a-z]+)$/.exec(String(tkt?.tech_context?.mode || ''));
  return m ? m[1] : null;
}

/**
 * Abschnitt für den Drawer. Leer, wenn das Ticket keine Plan-Anfrage ist.
 * @param {any} tkt
 * @param {string} [role]
 */
export function planAnfrageHtml(tkt, role = myRole()) {
  if (!istPlanAnfrage(tkt)) return '';
  const wunsch = wunschplanAus(tkt);
  let aktion;
  if (tkt.source === 'box') aktion = `<p class="hint" style="margin:0;">${esc(t('pa.box'))}</p>`;
  else if (!tkt.tenant_id) aktion = `<p class="hint" style="margin:0;">${esc(t('pa.ohneTenant'))}</p>`;
  else if (role !== 'founder') aktion = `<p class="hint" style="margin:0;">${esc(t('pa.nurFounder'))}</p>`;
  else aktion = `<button type="button" class="btn btn-primary ck-btn-sm" id="tktPlanFreigeben">${esc(t('pa.btn'))}</button>`;
  return `
    <div class="ck-banner ck-banner-info" style="display:flex;gap:12px;align-items:center;flex-wrap:wrap;margin-bottom:12px;">
      <span class="ck-badge sev-info">${esc(t('pa.badge'))}</span>
      <span>${esc(t('pa.wunsch'))}: <strong>${esc(wunsch || '—')}</strong></span>
      <span style="flex:1"></span>
      ${aktion}
    </div>`;
}

/**
 * Knopf verdrahten. Öffnet den Freigabe-Dialog und ruft die Cockpit-Route.
 * @param {ParentNode} root
 * @param {any} tkt
 * @param {{ nachFreigabe?: () => void | Promise<void>, fetchImpl?: typeof cockpitFetch }} [o]
 */
export function bindePlanAnfrage(root, tkt, { nachFreigabe, fetchImpl = cockpitFetch } = {}) {
  const knopf = $('#tktPlanFreigeben', root);
  if (!knopf) return;
  knopf.addEventListener('click', () => {
    const wunsch = wunschplanAus(tkt);
    const inDays = (/** @type {number} */ n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    const sel = (/** @type {string} */ id, /** @type {string[]} */ werte, /** @type {string|null} */ wert) =>
      `<select id="${id}">${werte.map((w) => `<option value="${esc(w)}"${w === wert ? ' selected' : ''}>${esc(w)}</option>`).join('')}</select>`;
    let stripeNoetig = false;
    openModal({
      title: t('pa.title', { no: tkt.ticket_no }),
      bodyHTML: `<div style="display:grid;gap:10px">
        <label>${esc(t('pa.plan'))} ${sel('paPlan', PLAENE, PLAENE.includes(wunsch || '') ? wunsch : null)}</label>
        <label>${esc(t('pa.status'))} ${sel('paStatus', STATI, 'active')}</label>
        <label id="paTrialWrap" hidden>${esc(t('pa.trial'))} <input type="date" id="paTrial" min="${inDays(0)}" max="${inDays(90)}" value="${inDays(14)}"></label>
        <label>${esc(t('pa.grund'))} <textarea id="paGrund" rows="2" maxlength="300">${esc(`Plan-Anfrage Ticket #${tkt.ticket_no}`)}</textarea></label>
        <label id="paStripeWrap" hidden><input type="checkbox" id="paStripe"> ${esc(t('pa.stripe'))}</label>
      </div>`,
      actions: [
        { label: t('common.cancel'), onClick: () => true },
        { label: t('pa.save'), kind: 'primary', onClick: async () => {
          const status = /** @type {HTMLSelectElement} */ ($('#paStatus')).value;
          const body = {
            plan: /** @type {HTMLSelectElement} */ ($('#paPlan')).value,
            plan_status: status,
            grund: /** @type {HTMLTextAreaElement} */ ($('#paGrund')).value.trim(),
            ...(status === 'trial' ? { trial_ends_at: /** @type {HTMLInputElement} */ ($('#paTrial')).value } : {}),
            ...(stripeNoetig ? { stripe_bestaetigt: /** @type {HTMLInputElement} */ ($('#paStripe')).checked === true } : {}),
          };
          const res = await fetchImpl(`/api/cockpit/praxen/${encodeURIComponent(tkt.tenant_id)}/plan`, { method: 'POST', body });
          if (!res.ok && res.status === 409 && res.reason === 'STRIPE_ABO_AKTIV') {
            stripeNoetig = true;
            const w = $('#paStripeWrap'); if (w) w.hidden = false;
            toast(t('pa.stripeHint'), true);
            return false;
          }
          if (!res.ok) { toast(t('pa.err', { reason: res.data?.hinweis || res.reason || 'error' }), true); return false; }
          toast(t('pa.ok', { plan: res.data?.nach?.plan, status: res.data?.nach?.plan_status }));
          await nachFreigabe?.();
          return true;
        } },
      ],
      onOpen: (/** @type {HTMLElement} */ body) => {
        const wrap = /** @type {HTMLElement} */ (body.querySelector('#paTrialWrap'));
        const st = /** @type {HTMLSelectElement} */ (body.querySelector('#paStatus'));
        const upd = () => { wrap.hidden = st.value !== 'trial'; };
        st.addEventListener('change', upd); upd();
      },
    });
  });
}
