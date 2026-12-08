// Praxura Cockpit — Vertriebskern: Leads, Kontaktverlauf, Stufen, Wiedervorlage.
// Genutzt von pipeline.js, cockpit-home.js (Heute), cmdk.js (Schnellerfassung).
// Daten: ops_customers (+ Vertriebsfelder) und ops_activities — schema-crm.sql.
import { sb, state, $, esc, toast, fail, fmtDate, openModal, showView, memberById } from './app.js?v=20261204b';
import { t, getLang } from './i18n.js?v=20261204b';

export const PIPE_STAGES = ['lead', 'demo', 'angebot', 'onboarding', 'aktiv'];
export const ALL_STAGES = ['lead', 'demo', 'angebot', 'onboarding', 'aktiv', 'risiko', 'gekuendigt', 'verloren'];
export const SOURCES = ['website', 'empfehlung', 'kaltakquise', 'messe', 'linkedin', 'instagram', 'google', 'sonstiges'];
export const ACT_KINDS = ['anruf', 'email', 'termin', 'demo', 'angebot', 'notiz'];
export const FACH = ['podologie', 'physiotherapie', 'ergotherapie', 'logopaedie', 'interdisziplinaer'];
const ACT_ICON = { anruf: 'phone', email: 'mail', termin: 'calendar', demo: 'video', angebot: 'euro', notiz: 'pen', stufe: 'chev' };

// Paket steht in ops_customer_billing (RLS: nur Founder & Sales) — andere Rollen sehen das Feld nicht.
const canSeePlan = () => ['founder', 'sales'].includes(state.me?.role);
async function loadPlanLabel(customerId) {
  if (!customerId || !canSeePlan()) return null;
  const { data } = await sb.from('ops_customer_billing').select('plan_label').eq('customer_id', customerId).maybeSingle();
  return data?.plan_label || null;
}
async function savePlanLabel(customerId, label) {
  const { error } = await sb.from('ops_customer_billing').upsert({ customer_id: customerId, plan_label: label || null }, { onConflict: 'customer_id' });
  if (error) { fail(t('crm.err.save'), error); return false; }
  return true;
}

const listeners = new Set();
export function onCrmChange(fn) { listeners.add(fn); startRealtime(); return () => listeners.delete(fn); }
export function emitCrmChange() { for (const fn of listeners) { try { fn(); } catch (e) { console.error(e); } } }

// Änderungen des anderen Gründers live übernehmen (gebündelt, keine Lawine bei Serien-Updates)
let rtStarted = false, rtTimer = null;
function startRealtime() {
  if (rtStarted) return;
  rtStarted = true;
  const bump = (payload) => {
    if (payload?.new?.created_by && payload.new.created_by === state.me?.id && payload.table === 'ops_activities') return;
    clearTimeout(rtTimer);
    rtTimer = setTimeout(() => { if (!document.hidden) emitCrmChange(); }, 1200);
  };
  try {
    sb.channel('ops-crm')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ops_customers' }, bump)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ops_activities' }, bump)
      .subscribe();
  } catch (e) { console.warn('[crm] realtime', e); }
}

export const icon = (name, cls = '') => `<svg class="i ${cls}"><use href="#i-${name}"/></svg>`;

const locale = () => ({ de: 'de-DE', tr: 'tr-TR', en: 'en-GB' }[getLang()] || 'de-DE');
export function fmtEur0(v) {
  if (v === null || v === undefined || v === '') return '—';
  return Number(v).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' €';
}
export function todayIso() {
  const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 10);
}
export function addDays(iso, n) {
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}
export function relDay(dateLike) {
  if (!dateLike) return '';
  const d = new Date(dateLike); d.setHours(0, 0, 0, 0);
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const diff = Math.round((d - now) / 86400000);
  if (diff === 0) return t('crm.rel.today');
  if (diff === 1) return t('crm.rel.tomorrow');
  if (diff === -1) return t('crm.rel.yesterday');
  if (diff < 0) return t('crm.rel.ago', { n: -diff });
  if (diff < 7) return new Date(dateLike).toLocaleDateString(locale(), { weekday: 'long' });
  return t('crm.rel.in', { n: diff });
}
export function relTime(ts) {
  if (!ts) return '';
  const s = Math.round((Date.now() - new Date(ts).getTime()) / 1000);
  if (s < 60) return t('crm.rel.now');
  if (s < 3600) return t('crm.rel.min', { n: Math.round(s / 60) });
  if (s < 86400) return t('crm.rel.hours', { n: Math.round(s / 3600) });
  return relDay(ts);
}
// 'lead → demo · Grund' (vom DB-Trigger) in Klartext der aktuellen Sprache
export function activityText(a) {
  if (a.summary === '#lead_created') return t('crm.act.created');
  if (a.kind !== 'stufe') return a.summary;
  return String(a.summary || '').replace(/^([a-z]+) → ([a-z]+)/, (m, x, y) => `${t('cust.stage.' + x)} → ${t('cust.stage.' + y)}`);
}
export function initials(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((p) => p[0] || '').join('').toUpperCase() || '?';
}
export function memberChip(id) {
  const m = memberById(id);
  if (!m) return '';
  return `<span class="avatar avatar-xs" style="background:${esc(m.color || 'var(--accent)')}" title="${esc(m.display_name)}">${esc(initials(m.display_name))}</span>`;
}
export function followupState(c) {
  if (!c.next_followup_at) return null;
  const due = String(c.next_followup_at).slice(0, 10);
  const today = todayIso();
  if (due < today) return 'overdue';
  if (due === today) return 'today';
  return 'later';
}

// ── Daten ──────────────────────────────────────────────────────────────────
export async function loadCustomers() {
  const { data, error } = await sb.from('ops_customers').select('*').order('updated_at', { ascending: false });
  if (error) { fail(t('crm.err.load'), error); return []; }
  return data || [];
}
export async function loadActivities(customerId, limit = 100) {
  let q = sb.from('ops_activities').select('*').order('occurred_at', { ascending: false }).limit(limit);
  if (customerId) q = q.eq('customer_id', customerId);
  const { data, error } = await q;
  if (error) { fail(t('crm.err.load'), error); return []; }
  return data || [];
}
export async function logActivity(row) {
  const { error } = await sb.from('ops_activities').insert({ ...row, created_by: state.me?.id || null });
  if (error) { fail(t('crm.err.save'), error); return false; }
  return true;
}
export async function updateCustomer(id, patch) {
  const { data, error } = await sb.from('ops_customers').update(patch).eq('id', id).select().maybeSingle();
  if (error) { fail(t('crm.err.save'), error); return null; }
  return data;
}
export async function setStage(c, stage, { lostReason = null, silent = false } = {}) {
  if (c.lifecycle_stage === stage) return c;
  const patch = { lifecycle_stage: stage };
  if (stage === 'verloren') patch.lost_reason = lostReason || c.lost_reason || null;
  const upd = await updateCustomer(c.id, patch); // Verlaufseintrag schreibt der DB-Trigger
  if (!upd) return null;
  if (!silent) toast(t('crm.toast.stage', { name: c.display_name, stage: t('cust.stage.' + stage) }));
  emitCrmChange();
  return upd;
}

// ── Lead anlegen / bearbeiten ──────────────────────────────────────────────
export function openLeadModal(existing = null, onSaved = null) {
  const c = existing || {};
  const members = state.members.filter((m) => m.is_active !== false);
  const opt = (list, cur, key) => list.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(t(key + v))}</option>`).join('');
  openModal({
    title: existing ? t('crm.lead.edit') : t('crm.lead.new'),
    bodyHTML: `
      <label class="fld"><span>${esc(t('crm.f.practice'))} *</span>
        <input id="l_name" value="${esc(c.display_name || '')}" placeholder="${esc(t('crm.f.practicePh'))}" required></label>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.fach'))}</span><select id="l_fach">${opt(FACH, c.fachbereich || 'podologie', 'cust.fach.')}</select></label>
        <label class="fld"><span>${esc(t('crm.f.city'))}</span><input id="l_city" value="${esc(c.address_city || '')}"></label>
      </div>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.contact'))}</span><input id="l_contact" value="${esc(c.contact_name || '')}"></label>
        <label class="fld"><span>${esc(t('crm.f.phone'))}</span><input id="l_phone" type="tel" value="${esc(c.contact_phone || '')}"></label>
      </div>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.email'))}</span><input id="l_email" type="email" value="${esc(c.contact_email || '')}"></label>
        <label class="fld"><span>${esc(t('crm.f.staff'))}</span><input id="l_staff" type="number" min="1" value="${esc(c.staff_count ?? '')}"></label>
      </div>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.source'))}</span><select id="l_source"><option value="">—</option>${opt(SOURCES, c.lead_source, 'crm.src.')}</select></label>
        <label class="fld"><span>${esc(t('crm.f.value'))}</span><input id="l_value" type="number" min="0" step="1" value="${esc(c.deal_value_eur ?? '')}" placeholder="${esc(t('crm.f.valuePh'))}"></label>
      </div>
      ${canSeePlan() ? `<label class="fld"><span>${esc(t('crm.f.plan'))}</span><input id="l_plan" placeholder="${esc(t('crm.f.planPh'))}"></label>` : ''}
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.stage'))}</span><select id="l_stage">${opt(ALL_STAGES, c.lifecycle_stage || 'lead', 'cust.stage.')}</select></label>
        <label class="fld"><span>${esc(t('crm.f.owner'))}</span><select id="l_owner">
          <option value="">—</option>
          ${members.map((m) => `<option value="${m.id}" ${m.id === (c.owner_member_id || (!existing ? state.me?.id : '')) ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}
        </select></label>
      </div>
      <label class="fld"><span>${esc(t('crm.f.followup'))}</span>
        <input id="l_follow" type="date" value="${esc(String(c.next_followup_at || (!existing ? addDays(todayIso(), 2) : '')).slice(0, 10))}"></label>
      <label class="fld"><span>${esc(t('crm.f.notes'))}</span><textarea id="l_notes" rows="3">${esc(c.notes || '')}</textarea></label>`,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: existing ? t('common.save') : t('crm.lead.create'), kind: 'primary',
        onClick: async () => {
          const name = $('#l_name').value.trim();
          if (!name) { toast(t('crm.err.name'), true); return false; }
          const num = (v) => (v === '' || v === null ? null : Number(v));
          const payload = {
            display_name: name,
            fachbereich: $('#l_fach').value,
            address_city: $('#l_city').value.trim() || null,
            contact_name: $('#l_contact').value.trim() || null,
            contact_phone: $('#l_phone').value.trim() || null,
            contact_email: $('#l_email').value.trim() || null,
            staff_count: num($('#l_staff').value),
            lead_source: $('#l_source').value || null,
            deal_value_eur: num($('#l_value').value),
            lifecycle_stage: $('#l_stage').value,
            owner_member_id: $('#l_owner').value || null,
            next_followup_at: $('#l_follow').value || null,
            notes: $('#l_notes').value,
          };
          let saved;
          if (existing) {
            saved = await updateCustomer(existing.id, payload);
          } else {
            const { data, error } = await sb.from('ops_customers')
              .insert({ ...payload, deployment_mode: 'box', setup_variant: 'kutu_cloud' })
              .select().maybeSingle();
            if (error) { fail(t('crm.err.save'), error); return false; }
            saved = data;
            await logActivity({ customer_id: data.id, kind: 'notiz', summary: '#lead_created' });
          }
          if (!saved) return false;
          const planEl = $('#l_plan');
          if (planEl && planEl.dataset.orig !== planEl.value.trim()) {
            if (!(await savePlanLabel(saved.id, planEl.value.trim()))) return false;
          }
          toast(existing ? t('crm.toast.saved') : t('crm.toast.created', { name }));
          emitCrmChange();
          onSaved?.(saved);
          return true;
        },
      },
    ],
  });
  const planEl = $('#l_plan');
  if (planEl) {
    planEl.dataset.orig = '';
    if (existing) {
      const fill = (v) => { if (!planEl.value) { planEl.value = v || ''; planEl.dataset.orig = v || ''; } };
      if ('_plan' in c) fill(c._plan); else loadPlanLabel(c.id).then(fill);
    }
  }
}

// ── Kontakt erfassen ───────────────────────────────────────────────────────
export function openLogModal(c, kind = 'anruf', onSaved = null) {
  openModal({
    title: t('crm.log.title', { name: c.display_name }),
    bodyHTML: `
      <div class="seg" id="lg_kind" role="radiogroup">
        ${ACT_KINDS.map((k) => `<button type="button" class="seg-btn ${k === kind ? 'is-on' : ''}" data-k="${k}">${icon(ACT_ICON[k], 'i-sm')}${esc(t('crm.kind.' + k))}</button>`).join('')}
      </div>
      <label class="fld"><span>${esc(t('crm.log.summary'))} *</span>
        <input id="lg_sum" maxlength="300" placeholder="${esc(t('crm.log.summaryPh'))}"></label>
      <label class="fld"><span>${esc(t('crm.log.body'))}</span><textarea id="lg_body" rows="4"></textarea></label>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.log.when'))}</span><input id="lg_when" type="datetime-local"></label>
        <label class="fld"><span>${esc(t('crm.f.followup'))}</span><input id="lg_follow" type="date" value="${esc(String(c.next_followup_at || '').slice(0, 10))}"></label>
      </div>
      <div class="chips" id="lg_quick">
        <span class="hint">${esc(t('crm.log.next'))}</span>
        ${[1, 3, 7, 14].map((n) => `<button type="button" class="chip" data-d="${n}">+${n} ${esc(t('crm.days'))}</button>`).join('')}
        <button type="button" class="chip" data-d="0">${esc(t('crm.log.noFollow'))}</button>
      </div>`,
    onOpen: (body) => {
      const now = new Date(); now.setMinutes(now.getMinutes() - now.getTimezoneOffset());
      $('#lg_when', body).value = now.toISOString().slice(0, 16);
      $('#lg_when', body).dataset.initial = $('#lg_when', body).value;
      body.querySelectorAll('#lg_kind .seg-btn').forEach((b) => b.addEventListener('click', () => {
        body.querySelectorAll('#lg_kind .seg-btn').forEach((x) => x.classList.toggle('is-on', x === b));
      }));
      body.querySelectorAll('#lg_quick .chip').forEach((b) => b.addEventListener('click', () => {
        const d = Number(b.dataset.d);
        $('#lg_follow', body).value = d ? addDays(todayIso(), d) : '';
      }));
    },
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('crm.log.save'), kind: 'primary',
        onClick: async () => {
          const summary = $('#lg_sum').value.trim();
          if (!summary) { toast(t('crm.err.summary'), true); return false; }
          const k = $('#lg_kind .seg-btn.is-on')?.dataset.k || kind;
          const whenEl = $('#lg_when');
          const when = whenEl.value && whenEl.value !== whenEl.dataset.initial ? new Date(whenEl.value).toISOString() : new Date().toISOString();
          const ok = await logActivity({ customer_id: c.id, kind: k, summary, body: $('#lg_body').value.trim() || null, occurred_at: when });
          if (!ok) return false;
          const follow = $('#lg_follow').value || null;
          if (follow !== (c.next_followup_at ? String(c.next_followup_at).slice(0, 10) : null)) {
            await updateCustomer(c.id, { next_followup_at: follow });
          } else {
            await updateCustomer(c.id, { updated_at: new Date().toISOString() });
          }
          toast(t('crm.toast.logged'));
          emitCrmChange();
          onSaved?.();
          return true;
        },
      },
    ],
  });
}

export function openLostModal(c, onDone) {
  openModal({
    title: t('crm.lost.title', { name: c.display_name }),
    bodyHTML: `
      <label class="fld"><span>${esc(t('crm.lost.reason'))}</span>
        <select id="lo_reason">
          ${['preis', 'konkurrenz', 'kein_bedarf', 'zeitpunkt', 'keine_antwort', 'sonstiges'].map((r) => `<option value="${esc(t('crm.lost.r.' + r))}">${esc(t('crm.lost.r.' + r))}</option>`).join('')}
        </select></label>
      <label class="fld"><span>${esc(t('crm.lost.note'))}</span><input id="lo_note"></label>`,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('crm.lost.confirm'), kind: 'primary',
        onClick: async () => {
          const reason = [$('#lo_reason').value, $('#lo_note').value.trim()].filter(Boolean).join(' — ');
          const r = await setStage(c, 'verloren', { lostReason: reason });
          if (r) onDone?.(r);
          return !!r;
        },
      },
    ],
  });
}

// ── Verkaufs-Schublade ─────────────────────────────────────────────────────
let drawerEsc = null;
function ensureDrawer() {
  let back = $('#crmDrawerBack');
  if (back) return back;
  back = document.createElement('div');
  back.id = 'crmDrawerBack';
  back.className = 'ck-drawer-back';
  back.hidden = true;
  back.innerHTML = `
    <aside class="ck-drawer crm-drawer" role="dialog" aria-modal="true">
      <header class="ck-drawer-head">
        <div class="crm-dh-main"><h3 id="crmDrawerTitle"></h3><div class="crm-dh-sub" id="crmDrawerSub"></div></div>
        <button class="btn btn-ghost btn-icon" id="crmDrawerClose" aria-label="×">${icon('x')}</button>
      </header>
      <div class="ck-drawer-body" id="crmDrawerBody"></div>
    </aside>`;
  document.body.appendChild(back);
  back.addEventListener('mousedown', (e) => { if (e.target === back) closeLeadDrawer(); });
  $('#crmDrawerClose', back).addEventListener('click', closeLeadDrawer);
  return back;
}
export function closeLeadDrawer() {
  const back = $('#crmDrawerBack');
  if (back) back.hidden = true;
  if (drawerEsc) { document.removeEventListener('keydown', drawerEsc); drawerEsc = null; }
}

export async function openLeadDrawer(customerId) {
  const back = ensureDrawer();
  back.hidden = false;
  if (!drawerEsc) {
    drawerEsc = (e) => { if (e.key === 'Escape' && $('#modalBack').hidden) closeLeadDrawer(); };
    document.addEventListener('keydown', drawerEsc);
  }
  const body = $('#crmDrawerBody');
  body.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  const [{ data: c, error }, acts, plan] = await Promise.all([
    sb.from('ops_customers').select('*').eq('id', customerId).maybeSingle(),
    loadActivities(customerId),
    loadPlanLabel(customerId),
  ]);
  if (error || !c) { body.innerHTML = `<p class="empty">${esc(t('crm.err.notFound'))}</p>`; return; }
  c._plan = plan;
  renderDrawer(c, acts);
}

function renderDrawer(c, acts) {
  const body = $('#crmDrawerBody');
  $('#crmDrawerTitle').textContent = c.display_name;
  $('#crmDrawerSub').innerHTML = [
    `<span class="ck-badge stage-${esc(c.lifecycle_stage)}">${esc(t('cust.stage.' + c.lifecycle_stage))}</span>`,
    `<span class="ck-badge">${esc(t('cust.fach.' + c.fachbereich))}</span>`,
    c.address_city ? `<span class="hint">${esc(c.address_city)}</span>` : '',
  ].join('');

  const fu = followupState(c);
  const stageIdx = PIPE_STAGES.indexOf(c.lifecycle_stage);
  const nextStage = stageIdx >= 0 && stageIdx < PIPE_STAGES.length - 1 ? PIPE_STAGES[stageIdx + 1] : null;
  const tel = c.contact_phone ? c.contact_phone.replace(/[^\d+]/g, '') : '';

  body.innerHTML = `
    <div class="crm-actions">
      ${tel ? `<a class="btn" href="tel:${esc(tel)}" data-log="anruf">${icon('phone', 'i-sm')}${esc(t('crm.do.call'))}</a>` : ''}
      ${c.contact_email ? `<a class="btn" href="mailto:${esc(c.contact_email)}" data-log="email">${icon('mail', 'i-sm')}${esc(t('crm.do.mail'))}</a>` : ''}
      <button class="btn btn-primary" data-act="log">${icon('pen', 'i-sm')}${esc(t('crm.do.log'))}</button>
      <button class="btn" data-act="edit">${icon('pen', 'i-sm')}${esc(t('common.edit'))}</button>
    </div>

    <div class="crm-stage-track">
      ${PIPE_STAGES.map((s, i) => `<button type="button" class="crm-step ${i < stageIdx ? 'is-done' : ''} ${s === c.lifecycle_stage ? 'is-cur' : ''}" data-stage="${s}">${esc(t('cust.stage.' + s))}</button>`).join('')}
    </div>
    ${c.lifecycle_stage === 'verloren' ? `<div class="ck-banner ck-banner-warn">${esc(t('crm.lost.banner'))}${c.lost_reason ? ': ' + esc(c.lost_reason) : ''}</div>` : ''}

    <div class="crm-next ${fu ? 'fu-' + fu : ''}">
      <div>
        <div class="crm-next-label">${icon('clock', 'i-sm')} ${esc(t('crm.next.label'))}</div>
        <div class="crm-next-val">${c.next_followup_at ? `${esc(fmtDate(c.next_followup_at))} · ${esc(relDay(c.next_followup_at))}` : esc(t('crm.next.none'))}</div>
      </div>
      <div class="crm-next-btns">
        ${[1, 3, 7].map((n) => `<button class="btn btn-sm" data-fu="${n}">+${n}${esc(t('crm.d'))}</button>`).join('')}
        ${c.next_followup_at ? `<button class="btn btn-sm btn-ghost" data-fu="0" title="${esc(t('crm.next.clear'))}">${icon('x', 'i-sm')}</button>` : ''}
      </div>
    </div>

    <section class="ck-drawer-sec">
      <h4>${esc(t('crm.sec.contact'))}</h4>
      <dl class="kv">
        <dt>${esc(t('crm.f.contact'))}</dt><dd>${esc(c.contact_name || '—')}</dd>
        <dt>${esc(t('crm.f.phone'))}</dt><dd>${tel ? `<a href="tel:${esc(tel)}">${esc(c.contact_phone)}</a>` : '—'}</dd>
        <dt>${esc(t('crm.f.email'))}</dt><dd>${c.contact_email ? `<a href="mailto:${esc(c.contact_email)}">${esc(c.contact_email)}</a>` : '—'}</dd>
        <dt>${esc(t('crm.f.staff'))}</dt><dd>${esc(c.staff_count ?? '—')}</dd>
        <dt>${esc(t('crm.f.source'))}</dt><dd>${c.lead_source ? esc(t('crm.src.' + c.lead_source)) : '—'}</dd>
        ${canSeePlan() ? `<dt>${esc(t('crm.f.plan'))}</dt><dd>${esc(c._plan || '—')}</dd>` : ''}
        <dt>${esc(t('crm.f.value'))}</dt><dd>${esc(fmtEur0(c.deal_value_eur))}${c.deal_value_eur ? ` <span class="hint">/ ${esc(t('crm.month'))}</span>` : ''}</dd>
        <dt>${esc(t('crm.f.owner'))}</dt><dd>${memberById(c.owner_member_id)?.display_name ? esc(memberById(c.owner_member_id).display_name) : '—'}</dd>
      </dl>
      ${c.notes ? `<div class="crm-notes">${esc(c.notes)}</div>` : ''}
    </section>

    <section class="ck-drawer-sec">
      <h4>${esc(t('crm.sec.timeline'))} <span class="hint">${acts.length}</span></h4>
      <div class="crm-quicklog">
        <input id="crmQuickNote" placeholder="${esc(t('crm.quick.ph'))}">
        <button class="btn btn-sm" id="crmQuickBtn">${esc(t('crm.quick.add'))}</button>
      </div>
      <ol class="timeline-list">
        ${acts.length ? acts.map((a) => `
          <li class="tl-item tl-${esc(a.kind)}">
            <span class="tl-ico">${icon(ACT_ICON[a.kind] || 'pen', 'i-sm')}</span>
            <div class="tl-main">
              <div class="tl-top"><strong>${esc(t('crm.kind.' + a.kind))}</strong><span class="hint">${esc(relTime(a.occurred_at))}${memberById(a.created_by) ? ' · ' + esc(memberById(a.created_by).display_name) : ''}</span></div>
              <div class="tl-sum">${esc(activityText(a))}</div>
              ${a.body ? `<div class="tl-body">${esc(a.body)}</div>` : ''}
            </div>
          </li>`).join('') : `<li class="empty">${esc(t('crm.timeline.empty'))}</li>`}
      </ol>
    </section>

    <div class="crm-foot">
      ${nextStage ? `<button class="btn" data-stage="${nextStage}">${esc(t('crm.do.advance', { stage: t('cust.stage.' + nextStage) }))} ${icon('chev', 'i-sm')}</button>` : ''}
      ${c.lifecycle_stage !== 'verloren' && c.lifecycle_stage !== 'aktiv' ? `<button class="btn btn-ghost" data-act="lost">${esc(t('crm.do.lost'))}</button>` : ''}
      ${c.lifecycle_stage === 'verloren' ? `<button class="btn" data-stage="lead">${esc(t('crm.do.reopen'))}</button>` : ''}
      <span class="spacer"></span>
      <button class="btn btn-ghost" data-act="quote">${icon('euro', 'i-sm')}${esc(t('crm.do.quote'))}</button>
      <button class="btn btn-ghost" data-act="open360">${esc(t('crm.do.open360'))}</button>
    </div>`;

  const reload = () => openLeadDrawer(c.id);

  body.querySelectorAll('[data-log]').forEach((a) => a.addEventListener('click', () => {
    setTimeout(() => openLogModal(c, a.dataset.log, reload), 400);
  }));
  body.querySelector('[data-act="log"]')?.addEventListener('click', () => openLogModal(c, 'anruf', reload));
  body.querySelector('[data-act="edit"]')?.addEventListener('click', () => openLeadModal(c, reload));
  body.querySelector('[data-act="lost"]')?.addEventListener('click', () => openLostModal(c, reload));
  body.querySelector('[data-act="open360"]')?.addEventListener('click', async () => {
    closeLeadDrawer();
    showView('customers');
    const mod = await import('./customers.js?v=20261208p1');
    setTimeout(() => mod.openCustomerById?.(c.id), 80);
  });
  body.querySelector('[data-act="quote"]')?.addEventListener('click', async () => {
    const mod = await import('./quotes.js?v=20261204b');
    mod.openQuoteModal?.(c, null, async () => {
      if (PIPE_STAGES.indexOf(c.lifecycle_stage) < PIPE_STAGES.indexOf('angebot')) await setStage(c, 'angebot');
      reload();
    });
  });
  body.querySelectorAll('[data-stage]').forEach((b) => b.addEventListener('click', async () => {
    const s = b.dataset.stage;
    if (s === c.lifecycle_stage) return;
    if (await setStage(c, s)) reload();
  }));
  body.querySelectorAll('[data-fu]').forEach((b) => b.addEventListener('click', async () => {
    const n = Number(b.dataset.fu);
    const v = n ? addDays(todayIso(), n) : null;
    if (await updateCustomer(c.id, { next_followup_at: v })) { emitCrmChange(); reload(); }
  }));
  const quick = async () => {
    const inp = $('#crmQuickNote');
    const v = inp.value.trim();
    if (!v) return;
    inp.disabled = true;
    if (await logActivity({ customer_id: c.id, kind: 'notiz', summary: v.slice(0, 300), body: v.length > 300 ? v : null })) {
      emitCrmChange(); reload();
    } else inp.disabled = false;
  };
  $('#crmQuickBtn')?.addEventListener('click', quick);
  $('#crmQuickNote')?.addEventListener('keydown', (e) => { if (e.key === 'Enter') quick(); });
}
