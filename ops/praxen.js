// Praxura Cockpit — Praxen (Betreiber-Ansicht, nur lesend): Plan, Grenzen, Einrichtungsstand.
// Datenquelle: GET /api/cockpit/praxen und /praxen/:ownerId (Whitelist, keine Personen/Patienten).
import { $, esc, toast, openModal, myRole } from './app.js?v=20261204b';
import { t, onLangChange, extendDict } from './i18n.js?v=20261204b';
import { cockpitFetch } from './cockpit-api.js?v=20261204b';

const DE = {
  'prx.title': 'Praxen', 'prx.subtitle': 'Plan, Grenzen und Einrichtungsstand jeder Praxis. Nur lesend; jeder Detailabruf wird protokolliert.',
  'prx.search': 'Praxis suchen …', 'prx.all': 'Alle', 'prx.f.fach': 'Fachbereich', 'prx.f.plan': 'Paket', 'prx.f.status': 'Status',
  'prx.col.name': 'Praxis', 'prx.col.fach': 'Fachbereich', 'prx.col.plan': 'Paket', 'prx.col.status': 'Status', 'prx.col.staff': 'Mitarbeitende', 'prx.col.sites': 'Standorte', 'prx.col.trial': 'Test bis',
  'prx.empty': 'Keine Praxis gefunden.', 'prx.truncated': 'Liste abgeschnitten (max. 1000).', 'prx.count': '{n} Praxen',
  'prx.detail.close': 'Schließen', 'prx.detail.loading': 'Lade Praxis …', 'prx.detail.err': 'Praxis konnte nicht geladen werden ({reason}).',
  'prx.sec.paket': 'Paket', 'prx.sec.grenzen': 'Grenzen & Nutzung', 'prx.sec.sites': 'Standorte', 'prx.sec.setup': 'Einrichtungsstand', 'prx.sec.konto': 'Konto',
  'prx.k.plan': 'Paket', 'prx.k.status': 'Status', 'prx.k.trial': 'Test bis', 'prx.k.interval': 'Abrechnung', 'prx.k.period': 'Periode bis', 'prx.k.stripe': 'Stripe-Abo',
  'prx.k.maxStaff': 'Mitarbeitende (Grenze)', 'prx.k.staffUsed': 'Mitarbeitende (aktiv)', 'prx.k.behandler': 'Behandler:innen (aktiv)', 'prx.k.sitesUsed': 'Standorte', 'prx.k.multi': 'Mehrere Standorte erlaubt',
  'prx.k.active': 'Konto aktiv', 'prx.k.created': 'Erstellt', 'prx.k.deletion': 'Löschung geplant', 'prx.k.main': 'Hauptstandort',
  'prx.unlimited': 'unbegrenzt', 'prx.yes': 'Ja', 'prx.no': 'Nein', 'prx.full': 'voll',
  'prx.s.ik_nummer': 'IK-Nummer', 'prx.s.briefkopf_logo': 'Briefkopf/Logo', 'prx.s.stempel': 'Stempel', 'prx.s.bankverbindung': 'Bankverbindung',
  'prx.s.steuernummer_oder_ust': 'Steuernummer/USt-ID', 'prx.s.kim': 'KIM-Adresse', 'prx.s.telematik_id': 'Telematik-ID',
  'prx.s.online_buchung_adresse': 'Online-Buchung: Adresse', 'prx.s.online_buchung_link_aktiv': 'Online-Buchung: Link aktiv', 'prx.s.auto_annahme': 'Auto-Annahme',
  'prx.s.ausfallhonorar': 'Ausfallhonorar', 'prx.s.kiosk_pin': 'Kiosk-PIN', 'prx.s.gps_pruefung': 'GPS-Prüfung', 'prx.s.datev': 'DATEV',
  'prx.s.dta_pro': 'DTA Pro', 'prx.s.avv_angenommen': 'AVV angenommen', 'prx.s.agb_angenommen': 'AGB angenommen',
  'prx.note': 'Bank, Steuer, KIM und Zugangsdaten werden nie als Wert angezeigt, nur ob sie gesetzt sind.',
  'prx.edit': 'Paket ändern', 'prx.edit.title': 'Paket ändern: {name}', 'prx.edit.plan': 'Paket', 'prx.edit.status': 'Status', 'prx.edit.trial': 'Test bis',
  'prx.edit.grund': 'Grund (Pflicht, wird protokolliert, keine Patientendaten)', 'prx.edit.stripe': 'Diese Praxis hat ein Stripe-Abo. Stripe kann die Änderung beim nächsten Ereignis überschreiben. Ich weiß das.',
  'prx.edit.warn': 'Achtung: "canceled" und "past_due" können den Zugang der Praxis einschränken.', 'prx.edit.save': 'Speichern',
  'prx.edit.ok': 'Gespeichert: {plan} / {status}', 'prx.edit.err': 'Nicht gespeichert ({reason})',
  'prx.ex': 'Ausnahme', 'prx.ex.title': 'Ausnahme: {name}', 'prx.ex.max': 'Mitarbeitergrenze (leer = Plan)', 'prx.ex.unl': 'Mitarbeiter unbegrenzt', 'prx.ex.sites': 'Mehrere Standorte freigeben',
  'prx.ex.reset': 'Ausnahme entfernen (zurück zum Plan)', 'prx.ex.active': 'Ausnahme aktiv', 'prx.ex.none': 'keine', 'prx.ex.ok': 'Ausnahme gespeichert', 'prx.ex.removed': 'Ausnahme entfernt',
  'prx.fach.physiotherapie': 'Physiotherapie', 'prx.fach.ergotherapie': 'Ergotherapie', 'prx.fach.logopaedie': 'Logopädie', 'prx.fach.podologie': 'Podologie',
  'prx.fach.interdisziplinaer': 'Interdisziplinär', 'prx.fach.unbekannt': 'Unbekannt',
};
const EN = {
  'prx.title': 'Practices', 'prx.subtitle': 'Plan, limits and setup status of every practice. Read-only; every detail view is logged.',
  'prx.search': 'Search practice …', 'prx.all': 'All', 'prx.f.fach': 'Specialty', 'prx.f.plan': 'Plan', 'prx.f.status': 'Status',
  'prx.col.name': 'Practice', 'prx.col.fach': 'Specialty', 'prx.col.plan': 'Plan', 'prx.col.status': 'Status', 'prx.col.staff': 'Staff', 'prx.col.sites': 'Sites', 'prx.col.trial': 'Trial until',
  'prx.empty': 'No practice found.', 'prx.truncated': 'List truncated (max. 1000).', 'prx.count': '{n} practices',
  'prx.detail.close': 'Close', 'prx.detail.loading': 'Loading practice …', 'prx.detail.err': 'Could not load practice ({reason}).',
  'prx.sec.paket': 'Plan', 'prx.sec.grenzen': 'Limits & usage', 'prx.sec.sites': 'Sites', 'prx.sec.setup': 'Setup status', 'prx.sec.konto': 'Account',
  'prx.k.plan': 'Plan', 'prx.k.status': 'Status', 'prx.k.trial': 'Trial until', 'prx.k.interval': 'Billing', 'prx.k.period': 'Period until', 'prx.k.stripe': 'Stripe subscription',
  'prx.k.maxStaff': 'Staff (limit)', 'prx.k.staffUsed': 'Staff (active)', 'prx.k.behandler': 'Practitioners (active)', 'prx.k.sitesUsed': 'Sites', 'prx.k.multi': 'Multiple sites allowed',
  'prx.k.active': 'Account active', 'prx.k.created': 'Created', 'prx.k.deletion': 'Deletion scheduled', 'prx.k.main': 'Main site',
  'prx.unlimited': 'unlimited', 'prx.yes': 'Yes', 'prx.no': 'No', 'prx.full': 'full',
  'prx.note': 'Bank, tax, KIM and credentials are never shown as values, only whether they are set.',
};
Object.assign(EN, {
  'prx.ex': 'Exception', 'prx.ex.title': 'Exception: {name}', 'prx.ex.max': 'Staff limit (empty = plan)', 'prx.ex.unl': 'Unlimited staff', 'prx.ex.sites': 'Allow multiple sites',
  'prx.ex.reset': 'Remove exception (back to plan)', 'prx.ex.active': 'Exception active', 'prx.ex.none': 'none', 'prx.ex.ok': 'Exception saved', 'prx.ex.removed': 'Exception removed',
  'prx.edit': 'Change plan', 'prx.edit.title': 'Change plan: {name}', 'prx.edit.plan': 'Plan', 'prx.edit.status': 'Status', 'prx.edit.trial': 'Trial until',
  'prx.edit.grund': 'Reason (required, logged, no patient data)', 'prx.edit.stripe': 'This practice has a Stripe subscription. Stripe may overwrite the change on its next event. I understand.',
  'prx.edit.warn': 'Note: "canceled" and "past_due" can restrict the practice\'s access.', 'prx.edit.save': 'Save',
  'prx.edit.ok': 'Saved: {plan} / {status}', 'prx.edit.err': 'Not saved ({reason})',
});
const TR = { ...EN, 'prx.title': 'Pratikler', 'prx.empty': 'Pratik bulunamadı.', 'prx.yes': 'Evet', 'prx.no': 'Hayır' };
extendDict('de', DE); extendDict('en', EN); extendDict('tr', TR);

const STATUS_SEV = { active: 'ok', trial: 'info', past_due: 'warn', pending: 'info', canceled: 'warn', expired: 'warn', deleted: 'critical' };

let state = { res: null, q: '', fach: '', plan: '', status: '', openId: null, detail: null, detailErr: null };
let unsubLang = null;

const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('de-DE') : '—');
const jn = (b) => esc(t(b ? 'prx.yes' : 'prx.no'));
const fachName = (f) => t(`prx.fach.${f}`) === `prx.fach.${f}` ? f : t(`prx.fach.${f}`);
const badge = (s) => `<span class="ck-badge sev-${STATUS_SEV[s] || 'info'}">${esc(s || '—')}</span>`;

function filtered(praxen) {
  const q = state.q.trim().toLowerCase();
  return praxen.filter((p) =>
    (!q || String(p.name).toLowerCase().includes(q))
    && (!state.fach || p.fachbereich === state.fach)
    && (!state.plan || p.plan === state.plan)
    && (!state.status || p.plan_status === state.status));
}

function opts(values, current) {
  return `<option value="">${esc(t('prx.all'))}</option>${values.map((v) => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v)}</option>`).join('')}`;
}

function kv(rows) {
  return `<dl class="ck-kv" style="display:grid;grid-template-columns:minmax(160px,auto) 1fr;gap:6px 16px;margin:0">${rows.map(([k, v]) => `<dt class="hint">${esc(k)}</dt><dd style="margin:0">${v}</dd>`).join('')}</dl>`;
}

function renderDetail() {
  if (!state.openId) return '';
  if (state.detailErr) return `<section class="ck-panel"><div class="ck-banner ck-banner-warn">${esc(t('prx.detail.err', { reason: state.detailErr }))}</div></section>`;
  const d = state.detail;
  if (!d) return `<section class="ck-panel"><p class="empty">${esc(t('prx.detail.loading'))}</p></section>`;
  const g = d.grenzen || {};
  const setup = Object.entries(d.einrichtung || {}).map(([k, v]) => [t(`prx.s.${k}`), `<span class="ck-badge sev-${v ? 'ok' : 'info'}">${jn(v)}</span>`]);
  return `
    <section class="ck-panel" id="prxDetail">
      <div class="ck-panel-head"><h3>${esc(d.name)} · ${esc(fachName(d.fachbereich))}${d.ort ? ` · ${esc(d.ort)}` : ''}</h3>
        ${myRole() === 'founder' ? `<button class="btn" id="prxEx">${esc(t('prx.ex'))}</button><button class="btn" id="prxEdit">${esc(t('prx.edit'))}</button>` : ''}
        <button class="btn btn-ghost" id="prxClose">${esc(t('prx.detail.close'))}</button></div>
      <div class="ck-two-col">
        <div>
          <h4>${esc(t('prx.sec.paket'))}</h4>
          ${kv([
            [t('prx.k.plan'), esc(d.paket.plan)], [t('prx.k.status'), badge(d.paket.plan_status)], [t('prx.k.trial'), esc(fmtDate(d.paket.trial_ends_at))],
            [t('prx.k.interval'), esc(d.paket.abrechnung_intervall || '—')], [t('prx.k.period'), esc(fmtDate(d.paket.periode_ende))], [t('prx.k.stripe'), jn(d.paket.stripe_abo)],
          ])}
          <h4>${esc(t('prx.sec.grenzen'))}</h4>
          ${kv([
            [t('prx.k.maxStaff'), g.max_mitarbeiter == null ? esc(t('prx.unlimited')) : esc(g.max_mitarbeiter)],
            [t('prx.k.staffUsed'), `${esc(g.mitarbeiter_genutzt)}${g.mitarbeiter_voll ? ` <span class="ck-badge sev-warn">${esc(t('prx.full'))}</span>` : ''}`],
            [t('prx.ex.active'), g.ausnahme ? `<span class="ck-badge sev-warn">${esc(t('prx.yes'))}</span>` : esc(t('prx.ex.none'))],
            [t('prx.k.behandler'), esc(g.behandler_genutzt)], [t('prx.k.sitesUsed'), esc(g.standorte_genutzt)], [t('prx.k.multi'), jn(g.mehrere_standorte_erlaubt)],
          ])}
          <h4>${esc(t('prx.sec.konto'))}</h4>
          ${kv([[t('prx.k.active'), jn(d.konto.aktiv)], [t('prx.k.created'), esc(fmtDate(d.konto.erstellt_am))], [t('prx.k.deletion'), esc(fmtDate(d.konto.loeschung_geplant))]])}
        </div>
        <div>
          <h4>${esc(t('prx.sec.setup'))}</h4>
          ${kv(setup)}
          <p class="hint">${esc(t('prx.note'))}</p>
          <h4>${esc(t('prx.sec.sites'))}</h4>
          ${(d.standorte || []).length ? `<ul>${d.standorte.map((s) => `<li>${esc(s.name)} · ${esc(fachName(s.fachbereich))}${s.hauptstandort ? ` · ${esc(t('prx.k.main'))}` : ''}</li>`).join('')}</ul>` : '<p class="hint">—</p>'}
        </div>
      </div>
    </section>`;
}

function render() {
  const root = $('#view-praxen');
  if (!root || !state.res) return;
  const res = state.res;
  if (!res.ok) {
    const msg = res.reason === 'NOT_CONFIGURED' ? t('common.apiNotConfigured') : t('common.apiOffline', { reason: res.reason || 'offline' });
    root.innerHTML = `<div class="ck-head"><div><h2 class="ck-title">${esc(t('prx.title'))}</h2></div></div><div class="ck-banner ck-banner-info">${esc(msg)}</div>`;
    return;
  }
  const all = res.data?.praxen || [];
  const rows = filtered(all);
  const uniq = (k) => [...new Set(all.map((p) => p[k]).filter(Boolean))].sort();
  root.innerHTML = `
    <div class="ck-head"><div><h2 class="ck-title">${esc(t('prx.title'))}</h2><p class="ck-sub">${esc(t('prx.subtitle'))}</p></div>
      <div class="ck-head-actions"><span class="ck-badge">${esc(t('prx.count', { n: rows.length }))}</span>
        <button class="btn btn-ghost" id="prxRefresh">${esc(t('common.refresh'))}</button></div></div>
    ${res.data?.abgeschnitten ? `<div class="ck-banner ck-banner-warn">${esc(t('prx.truncated'))}</div>` : ''}
    <div class="ck-head-actions" style="margin:12px 0;gap:8px;flex-wrap:wrap">
      <input type="search" id="prxQ" placeholder="${esc(t('prx.search'))}" value="${esc(state.q)}">
      <label>${esc(t('prx.f.fach'))} <select id="prxFach">${opts(uniq('fachbereich'), state.fach)}</select></label>
      <label>${esc(t('prx.f.plan'))} <select id="prxPlan">${opts(uniq('plan'), state.plan)}</select></label>
      <label>${esc(t('prx.f.status'))} <select id="prxStatus">${opts(uniq('plan_status'), state.status)}</select></label>
    </div>
    <section class="ck-panel"><div class="ck-table-wrap" style="overflow:auto"><table class="ck-table"><thead><tr>
      <th>${esc(t('prx.col.name'))}</th><th>${esc(t('prx.col.fach'))}</th><th>${esc(t('prx.col.plan'))}</th><th>${esc(t('prx.col.status'))}</th>
      <th>${esc(t('prx.col.staff'))}</th><th>${esc(t('prx.col.sites'))}</th><th>${esc(t('prx.col.trial'))}</th></tr></thead><tbody>
      ${rows.length ? rows.map((p) => `<tr data-id="${esc(p.id)}" tabindex="0" style="cursor:pointer"${p.id === state.openId ? ' class="is-active"' : ''}>
        <td>${esc(p.name)}${p.aktiv ? '' : ' <span class="ck-badge sev-warn">inaktiv</span>'}</td><td>${esc(fachName(p.fachbereich))}</td><td>${esc(p.plan)}</td><td>${badge(p.plan_status)}</td>
        <td>${esc(p.mitarbeiter)} / ${p.max_mitarbeiter == null ? '∞' : esc(p.max_mitarbeiter)}</td><td>${esc(p.standorte)}</td><td>${esc(fmtDate(p.trial_ends_at))}</td></tr>`).join('')
        : `<tr><td colspan="7" class="empty">${esc(t('prx.empty'))}</td></tr>`}
    </tbody></table></div></section>
    ${renderDetail()}`;

  $('#prxRefresh', root)?.addEventListener('click', () => mountPraxen());
  const bind = (id, key) => $(id, root)?.addEventListener('change', (e) => { state[key] = e.target.value; render(); });
  bind('#prxFach', 'fach'); bind('#prxPlan', 'plan'); bind('#prxStatus', 'status');
  const q = $('#prxQ', root);
  q?.addEventListener('input', (e) => { state.q = e.target.value; const pos = e.target.selectionStart; render(); const n = $('#prxQ'); n?.focus(); n?.setSelectionRange(pos, pos); });
  root.querySelectorAll('tbody tr[data-id]').forEach((tr) => {
    const open = () => openDetail(tr.getAttribute('data-id'));
    tr.addEventListener('click', open);
    tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  });
  $('#prxEdit', root)?.addEventListener('click', () => openEdit());
  $('#prxEx', root)?.addEventListener('click', () => openAusnahme());
  $('#prxClose', root)?.addEventListener('click', () => { state.openId = null; state.detail = null; render(); });
}

const PLAENE = ['starter', 'professional', 'klinik', 'enterprise'];
const STATI = ['trial', 'active', 'past_due', 'canceled'];
const sel = (id, vals, cur) => `<select id="${id}">${vals.map((v) => `<option value="${v}"${v === cur ? ' selected' : ''}>${v}</option>`).join('')}</select>`;

function openEdit() {
  const d = state.detail;
  if (!d || myRole() !== 'founder') return;
  const plan = d.paket.plan;
  const status = STATI.includes(d.paket.plan_status) ? d.paket.plan_status : 'trial';
  const inDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  openModal({
    title: t('prx.edit.title', { name: d.name }),
    bodyHTML: `<div style="display:grid;gap:10px">
      <label>${esc(t('prx.edit.plan'))} ${sel('prxEPlan', PLAENE, plan)}</label>
      <label>${esc(t('prx.edit.status'))} ${sel('prxEStatus', STATI, status)}</label>
      <label id="prxETrialWrap">${esc(t('prx.edit.trial'))} <input type="date" id="prxETrial" min="${inDays(0)}" max="${inDays(90)}" value="${inDays(14)}"></label>
      <label>${esc(t('prx.edit.grund'))} <textarea id="prxEGrund" rows="3" maxlength="300"></textarea></label>
      ${d.paket.stripe_abo ? `<label><input type="checkbox" id="prxEStripe"> ${esc(t('prx.edit.stripe'))}</label>` : ''}
      <p class="hint">${esc(t('prx.edit.warn'))}</p></div>`,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      { label: t('prx.edit.save'), kind: 'primary', onClick: async () => {
        const status = $('#prxEStatus').value;
        const body = {
          plan: $('#prxEPlan').value, plan_status: status, grund: $('#prxEGrund').value.trim(),
          ...(status === 'trial' ? { trial_ends_at: $('#prxETrial').value } : {}),
          ...(d.paket.stripe_abo ? { stripe_bestaetigt: $('#prxEStripe')?.checked === true } : {}),
        };
        const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(state.openId)}/plan`, { method: 'POST', body });
        if (!res.ok) { toast(t('prx.edit.err', { reason: res.data?.hinweis || res.reason || 'error' }), true); return false; }
        toast(t('prx.edit.ok', { plan: res.data.nach.plan, status: res.data.nach.plan_status }));
        await mountPraxen();
        await openDetail(state.openId);
        return true;
      } },
    ],
    onOpen: (body) => {
      const wrap = body.querySelector('#prxETrialWrap');
      const st = body.querySelector('#prxEStatus');
      const upd = () => { wrap.hidden = st.value !== 'trial'; };
      st.addEventListener('change', upd); upd();
    },
  });
}

function openAusnahme() {
  const d = state.detail;
  if (!d || myRole() !== 'founder') return;
  const a = d.ausnahme || {};
  openModal({
    title: t('prx.ex.title', { name: d.name }),
    bodyHTML: `<div style="display:grid;gap:10px">
      <label>${esc(t('prx.ex.max'))} <input type="number" id="prxXMax" min="0" max="1000" value="${a.max_mitarbeiter ?? ''}"></label>
      <label><input type="checkbox" id="prxXUnl"${a.mitarbeiter_unbegrenzt ? ' checked' : ''}> ${esc(t('prx.ex.unl'))}</label>
      <label><input type="checkbox" id="prxXSites"${a.mehrere_standorte ? ' checked' : ''}> ${esc(t('prx.ex.sites'))}</label>
      <label>${esc(t('prx.edit.grund'))} <textarea id="prxXGrund" rows="3" maxlength="300"></textarea></label>
      ${d.ausnahme ? `<label><input type="checkbox" id="prxXReset"> ${esc(t('prx.ex.reset'))}</label>` : ''}</div>`,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      { label: t('prx.edit.save'), kind: 'primary', onClick: async () => {
        const reset = $('#prxXReset')?.checked === true;
        const maxRaw = $('#prxXMax').value.trim();
        const body = reset
          ? { zuruecksetzen: true, grund: $('#prxXGrund').value.trim() }
          : { max_mitarbeiter: maxRaw === '' ? null : Number(maxRaw), mitarbeiter_unbegrenzt: $('#prxXUnl').checked, mehrere_standorte: $('#prxXSites').checked, grund: $('#prxXGrund').value.trim() };
        const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(state.openId)}/ausnahme`, { method: 'PUT', body });
        if (!res.ok) { toast(t('prx.edit.err', { reason: res.reason || 'error' }), true); return false; }
        toast(t(reset ? 'prx.ex.removed' : 'prx.ex.ok'));
        await mountPraxen();
        await openDetail(state.openId);
        return true;
      } },
    ],
  });
}

async function openDetail(id) {
  state.openId = id; state.detail = null; state.detailErr = null; render();
  const res = await cockpitFetch(`/api/cockpit/praxen/${encodeURIComponent(id)}`);
  if (state.openId !== id) return;
  if (res.ok) state.detail = res.data; else state.detailErr = res.reason || 'error';
  render();
  $('#prxDetail')?.scrollIntoView?.({ block: 'nearest' });
}

export async function mountPraxen() {
  if (!unsubLang) {
    unsubLang = onLangChange(() => { const el = $('#view-praxen'); if (el && !el.hidden) render(); });
  }
  const root = $('#view-praxen');
  if (root && !state.res) root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  state.res = await cockpitFetch('/api/cockpit/praxen');
  render();
}
