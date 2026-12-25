// Praxura Cockpit — Vertriebskern: Leads, Kontaktverlauf, Stufen, Wiedervorlage.
// Genutzt von kontakte.js, posteingang.js, cockpit-home.js (Heute), cmdk.js (Schnellerfassung).
// Daten: ops_customers (+ Vertriebsfelder) und ops_activities — schema-crm.sql.
import { sb, state, $, esc, toast, fail, openModal, memberById } from './app.js?v=20261225b';
import { t, getLang } from './i18n.js?v=20261225b';

export const PIPE_STAGES = ['lead', 'demo', 'angebot', 'onboarding', 'aktiv'];
export const ALL_STAGES = ['lead', 'demo', 'angebot', 'onboarding', 'aktiv', 'risiko', 'gekuendigt', 'verloren'];
export const SOURCES = ['website', 'empfehlung', 'kaltakquise', 'messe', 'linkedin', 'instagram', 'google', 'sonstiges'];
export const ACT_KINDS = ['anruf', 'email', 'termin', 'demo', 'angebot', 'notiz'];
export const FACH = ['podologie', 'physiotherapie', 'ergotherapie', 'logopaedie', 'interdisziplinaer'];
export const ACT_ICON = { anruf: 'phone', email: 'mail', termin: 'calendar', demo: 'video', angebot: 'euro', notiz: 'pen', stufe: 'chev' };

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

// ── Kontakt anlegen ────────────────────────────────────────────────────────
/** Karte eines Kontakts öffnen (Seite „Kontakte“), egal von wo. */
export const oeffneKontakt = (id, tab) => globalThis.__praxuraOpenCustomer?.(id, { tab });
export const fachText = (f) => (f ? t('cust.fach.' + f) : '');

/** Nur das Nötigste. Der Rest wird in der Karte ergänzt. Dieselbe E-Mail öffnet den vorhandenen Kontakt. */
export function openLeadModal() {
  const opt = (list, key) => list.map((v) => `<option value="${v}">${esc(t(key + v))}</option>`).join('');
  openModal({
    title: t('crm.lead.new'),
    bodyHTML: `
      <label class="fld"><span>${esc(t('crm.f.practice'))} *</span><input id="l_name" required></label>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.contact'))}</span><input id="l_contact"></label>
        <label class="fld"><span>${esc(t('crm.f.phone'))}</span><input id="l_phone" type="tel"></label>
      </div>
      <label class="fld"><span>${esc(t('crm.f.email'))}</span><input id="l_email" type="email"></label>
      <div class="row-2">
        <label class="fld"><span>${esc(t('crm.f.fach'))}</span><select id="l_fach"><option value="">—</option>${opt(FACH, 'cust.fach.')}</select></label>
        <label class="fld"><span>${esc(t('crm.f.source'))}</span><select id="l_source"><option value="">—</option>${opt(SOURCES, 'crm.src.')}</select></label>
      </div>
      <label class="fld"><span>${esc(t('crm.f.notes'))}</span><textarea id="l_notes" rows="2"></textarea></label>`,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('crm.lead.create'), kind: 'primary',
        onClick: async () => {
          const name = $('#l_name').value.trim();
          if (!name) { toast(t('crm.err.name'), true); return false; }
          const mail = $('#l_email').value.trim().toLowerCase();
          if (mail) {
            const da = (await loadCustomers()).find((c) => String(c.contact_email || '').trim().toLowerCase() === mail || (c.weitere_emails || []).includes(mail));
            if (da) { toast(t('crm.toast.exists', { name: da.display_name })); oeffneKontakt(da.id); return true; }
          }
          const { data, error } = await sb.from('ops_customers').insert({
            display_name: name,
            contact_name: $('#l_contact').value.trim() || null,
            contact_phone: $('#l_phone').value.trim() || null,
            contact_email: mail || null,
            fachbereich: $('#l_fach').value || null,
            lead_source: $('#l_source').value || null,
            notes: $('#l_notes').value.trim(),
            lifecycle_stage: 'lead',
            owner_member_id: state.me?.id || null,
            next_followup_at: addDays(todayIso(), 2),
            deployment_mode: 'box', setup_variant: 'kutu_cloud',
          }).select().maybeSingle();
          if (error || !data) { fail(t('crm.err.save'), error); return false; }
          await logActivity({ customer_id: data.id, kind: 'notiz', summary: '#lead_created' });
          toast(t('crm.toast.created', { name }));
          emitCrmChange();
          oeffneKontakt(data.id);
          return true;
        },
      },
    ],
  });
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
