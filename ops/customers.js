// Praxura Cockpit — Reiter der Kontaktkarte (Daten, Einrichtung, Vertrag, Konto) samt Speichern. Liste und Kopf: kontakte.js.
import { sb, state, $, esc, toast, fail, fmtDate, openModal, confirmDialog, myRole } from './app.js?v=20261225a';
import { t, extendDict } from './i18n.js?v=20261225a';
import { SOURCES } from './crm.js?v=20261225a';
import { mountKundenbereich } from './kundenbereich.js?v=20261225a';
import { paketOptionen, paketFeld } from './pakete.js?v=20261225a';
import {
  getCustomers,
  currentMonthUtc,
  createTrialAccount,
  sendPasswordReset,
  extendTrial,
} from './cockpit-api.js?v=20261225a';
import {
  SETUP_VARIANTS,
  STEP_STATUSES,
  resolveSetupVariant,
  getStepsForVariant,
  readGateFieldValue,
  validateStepGate,
  computeFlowProgress,
} from './onboarding-tree.js?v=20261225a';
import {
  openQuoteModal,
  openPriceCatalogModal,
  calcQuotePreview,
} from './quotes.js?v=20261225a';

extendDict('de', { 'kt.tab.setup': 'Einrichtung', 'kt.tab.contract': 'Vertrag', 'kt.tab.quote': 'Angebot', 'kt.tab.data': 'Daten', 'kt.moreMail': 'Weitere E-Mail', 'kt.software': 'Bisheriges Programm', 'kt.dates': 'Fristen', 'kt.tech': 'Technik', 'kt.testkonto': 'Testkonto', 'kt.merge': 'Zusammenführen …' });
extendDict('tr', { 'kt.tab.setup': 'Kurulum', 'kt.tab.contract': 'Sözleşme', 'kt.tab.quote': 'Teklif', 'kt.tab.data': 'Bilgiler', 'kt.moreMail': 'Diğer e-posta', 'kt.software': 'Şimdiki programı', 'kt.dates': 'Tarihler', 'kt.tech': 'Teknik', 'kt.testkonto': 'Test hesabı', 'kt.merge': 'Birleştir …' });
extendDict('en', { 'kt.tab.setup': 'Setup', 'kt.tab.contract': 'Contract', 'kt.tab.quote': 'Quote', 'kt.tab.data': 'Details', 'kt.moreMail': 'Other email', 'kt.software': 'Current software', 'kt.dates': 'Dates', 'kt.tech': 'Technical', 'kt.testkonto': 'Test account', 'kt.merge': 'Merge …' });

const FACHBEREICHE = ['podologie', 'physiotherapie', 'ergotherapie', 'logopaedie', 'interdisziplinaer'];

function normalizeFachbereich(v) {
  if (typeof v !== 'string') return null;
  const key = v.trim().toLowerCase();
  if (!key) return null;
  switch (key) {
    case 'physiotherapy':
    case 'physiotherapie':
      return 'physiotherapie';
    case 'ergotherapy':
    case 'ergotherapie':
      return 'ergotherapie';
    case 'logopaedie':
    case 'logopädie':
    case 'speech':
      return 'logopaedie';
    case 'podologie':
    case 'podiatry':
      return 'podologie';
    case 'interdisziplinaer':
    case 'interdisziplinär':
    case 'praxis':
    case 'massage':
    case 'other':
      return 'interdisziplinaer';
    default:
      return null;
  }
}

const canEditPractice = (role = myRole()) => role === 'founder' || role === 'sales' || role === 'tech';
const MODES = ['saas', 'box', 'hybrid'];
const BILLING_MODES = ['pilot_frei', 'stripe', 'rechnung'];
const BILLING_CYCLES = ['monthly', 'annual'];
const VAT_MODES = ['kleinunternehmer_19', 'ust_19'];
const PAYMENT_STATUSES = ['ok', 'trial', 'past_due', 'paused', 'canceled'];
let crmRows = [];
let billingMap = new Map();
let saasMap = new Map();
let drawerQuotesCache = new Map(); // customer_id -> { items, missing }
let stepGateErrors = new Map(); // stepId -> { missingKeys: Set, labels: string[] }

/** Was nach dem Speichern neu gezeichnet oder geladen wird, sagt die Seite (kontakte.js). */
let ansicht = { zeichnen() {}, laden: async () => {}, zu() {} };
export const bindeAnsicht = (a) => { ansicht = a; };

function isMissingTableError(err) {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || '');
}

function fmtEur(val, digits = 2) {
  if (val === null || val === undefined || val === '') return '—';
  return (Number(val) || 0).toLocaleString('de-DE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }) + ' €';
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(target)) return null;
  const today = new Date().setUTCHours(0, 0, 0, 0);
  return Math.ceil((target - today) / (24 * 60 * 60 * 1000));
}

function addDaysIso(baseDateStr, days) {
  const base = baseDateStr && /^\d{4}-\d{2}-\d{2}/.test(baseDateStr)
    ? new Date(`${String(baseDateStr).slice(0, 10)}T00:00:00Z`)
    : new Date();
  if (Number.isNaN(base.getTime())) return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

/**
 * Entfernt ggf. noch nicht migrierte Spalten (42703/PGRST204) bei `schema-sales.sql`-Übergang.
 */
async function execWithColumnFallback(getPayload, runner) {
  let payload = { ...getPayload() };
  for (let i = 0; i < 8; i++) {
    const res = await runner(payload);
    if (!res.error) return res;
    const msg = String(res.error.message || '');
    const m = msg.match(/'([^']+)'\s+column|column\s+"?([a-zA-Z0-9_]+)"?/i);
    const badCol = m?.[1] || m?.[2];
    if ((res.error.code === 'PGRST204' || res.error.code === '42703') && badCol && badCol in payload) {
      delete payload[badCol];
      continue;
    }
    return res;
  }
  return runner(payload);
}

export async function ladeKontakte() {
  const role = myRole();
  const canSeeBilling = role === 'founder' || role === 'sales';
  const month = currentMonthUtc();

  const [crmRes, bilRes, apiRes] = await Promise.all([
    sb.from('ops_customers').select('*').order('display_name'),
    canSeeBilling
      ? sb.from('ops_customer_billing').select('*')
      : Promise.resolve({ data: [], error: null }),
    getCustomers(month),
  ]);

  if (crmRes.error && !isMissingTableError(crmRes.error)) fail('Kunden laden', crmRes.error);
  if (bilRes.error && !isMissingTableError(bilRes.error)) fail('Vertragsdaten laden', bilRes.error);

  crmRows = crmRes.data || [];
  billingMap = new Map((bilRes.data || []).map((b) => [b.customer_id, b]));
  saasMap = new Map((apiRes.ok ? apiRes.data?.customers || [] : []).map((x) => [x.tenantId, x]));
  return kontaktZeilen();
}

/** Nur eingetragene Kontakte. Konten der Praxissoftware erscheinen erst, wenn sie mit einem Kontakt verbunden sind. */
export function kontaktZeilen() {
  return crmRows.map((c) => ({
    key: c.id, isLinkedCrm: true, crm: c,
    saas: c.tenant_id ? saasMap.get(c.tenant_id) || null : null,
    billing: billingMap.get(c.id) || null,
    displayName: c.display_name,
    fachbereich: normalizeFachbereich(c.fachbereich),
    deploymentMode: c.deployment_mode || 'box',
    lifecycleStage: c.lifecycle_stage || 'lead',
    tenantId: c.tenant_id || null, boxName: c.box_name || null,
  }));
}

async function fetchCustomerQuotes(customerId) {
  const { data, error } = await sb
    .from('ops_customer_quotes')
    .select('*')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      const val = { items: [], missing: true };
      drawerQuotesCache.set(customerId, val);
      return val;
    }
    fail('Angebote laden', error);
    return { items: [], missing: false };
  }
  const val = { items: data || [], missing: false };
  drawerQuotesCache.set(customerId, val);
  return val;
}

function openCreateTrialModal(row) {
  const crm = row.crm;
  const saas = row.saas;
  const defaultPractice = row.displayName || '';
  const defaultEmail = crm?.contact_email || '';
  const defaultContact = crm?.contact_name || '';
  const defaultFach = row.fachbereich || 'podologie';

  openModal({
    title: t('cust.trial.modalTitle'),
    bodyHTML: `
      <label class="fld">
        <span>${esc(t('cust.field.displayName'))}</span>
        <input id="tr_practice" value="${esc(defaultPractice)}" required>
      </label>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.field.contactEmail'))}</span>
          <input type="email" id="tr_email" value="${esc(defaultEmail)}" required>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.contactName'))}</span>
          <input id="tr_contact" value="${esc(defaultContact)}">
        </label>
      </div>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.col.fachbereich'))}</span>
          <select id="tr_fach">
            ${FACHBEREICHE.map((f) => `<option value="${f}" ${f === defaultFach ? 'selected' : ''}>${esc(t('cust.fach.' + f))}</option>`).join('')}
          </select>
        </label>
        <label class="fld">
          <span>${esc(t('cust.trial.days'))}</span>
          <input type="number" id="tr_days" min="1" max="90" value="14">
        </label>
      </div>
      <label class="chk-inline">
        <input type="checkbox" id="tr_send_email" checked>
        <span>${esc(t('cust.trial.sendEmail'))}</span>
      </label>
    `,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('cust.trial.createBtn'),
        kind: 'primary',
        onClick: async () => {
          const email = $('#tr_email')?.value.trim();
          const practiceName = $('#tr_practice')?.value.trim();
          if (!email || !practiceName) {
            toast(t('cust.trial.missingFields'), true);
            return false;
          }
          const payload = {
            email,
            practiceName,
            contactName: $('#tr_contact')?.value.trim() || undefined,
            fachbereich: $('#tr_fach')?.value || 'podologie',
            trialDays: Math.max(1, Number($('#tr_days')?.value) || 14),
            customerId: crm?.id || undefined,
            sendEmail: Boolean($('#tr_send_email')?.checked),
          };
          const res = await createTrialAccount(payload);
          if (!res.ok) {
            toast(res.reason || t('cust.trial.error'), true);
            return false;
          }
          const data = res.data || {};
          if (crm?.id && data.tenantId) {
            const trialDate = data.trialEndsAt ? String(data.trialEndsAt).slice(0, 10) : null;
            await execWithColumnFallback(
              () => ({
                tenant_id: data.tenantId,
                ...(trialDate ? { trial_ends_at: trialDate } : {}),
                ...(crm.contact_email ? {} : { contact_email: email }),
              }),
              (p) => sb.from('ops_customers').update(p).eq('id', crm.id),
            );
          }

          setTimeout(() => {
            openModal({
              title: t('cust.trial.doneTitle'),
              bodyHTML: `
                <div class="ck-banner ${data.emailSent ? 'ck-banner-info' : 'ck-banner-warn'}">
                  ${esc(data.emailSent ? t('cust.trial.emailSentInfo', { email: data.email || email }) : t('cust.trial.noEmailCopyHint'))}
                </div>
                <div class="ck-kv-grid" style="margin-bottom:10px">
                  <div><span>Tenant-ID</span><code>${esc(data.tenantId || '—')}</code></div>
                  <div><span>${esc(t('cust.field.trialEndsAt'))}</span><strong>${data.trialEndsAt ? esc(fmtDate(data.trialEndsAt)) : '—'}</strong></div>
                </div>
                ${data.setupLink ? `
                  <label class="fld">
                    <span>${esc(t('cust.trial.setupLink'))}</span>
                    <div class="quote-copy-row">
                      <input type="text" readonly id="trSetupLinkVal" value="${esc(data.setupLink)}">
                      <button type="button" class="btn btn-primary" id="trCopyLinkBtn">${esc(t('q.copyLink'))}</button>
                    </div>
                  </label>
                ` : ''}
              `,
              onOpen: (el) => {
                $('#trCopyLinkBtn', el)?.addEventListener('click', async () => {
                  try {
                    await navigator.clipboard.writeText(data.setupLink);
                    toast(t('q.linkCopied'));
                  } catch {
                    toast(data.setupLink);
                  }
                });
              },
              actions: [{ label: t('common.close'), kind: 'primary', onClick: () => true }],
            });
          }, 40);

          await ansicht.laden();
          return true;
        },
      },
    ],
  });
}

function openPasswordResetModal(row) {
  const defaultEmail = row.crm?.contact_email || row.saas?.ownerEmail || row.saas?.email || '';
  openModal({
    title: t('cust.reset.modalTitle'),
    bodyHTML: `
      <p class="hint" style="margin:0 0 8px">${esc(t('cust.reset.hint'))}</p>
      <label class="fld">
        <span>${esc(t('cust.field.contactEmail'))}</span>
        <input type="email" id="pr_email" value="${esc(defaultEmail)}" required>
      </label>
    `,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('cust.reset.sendBtn'),
        kind: 'primary',
        onClick: async () => {
          const email = $('#pr_email')?.value.trim();
          if (!email) return false;
          const res = await sendPasswordReset(email);
          if (!res.ok) {
            toast(res.reason || t('cust.reset.error'), true);
            return false;
          }
          const data = res.data || {};
          if (data.resetLink) {
            setTimeout(() => {
              openModal({
                title: t('cust.reset.doneTitle'),
                bodyHTML: `
                  <div class="ck-banner ${data.emailSent ? 'ck-banner-info' : 'ck-banner-warn'}">
                    ${esc(data.emailSent ? t('cust.reset.emailSent', { email }) : t('cust.reset.copyHint'))}
                  </div>
                  <div class="quote-copy-row">
                    <input type="text" readonly value="${esc(data.resetLink)}">
                    <button type="button" class="btn btn-primary" id="prCopyBtn">${esc(t('q.copyLink'))}</button>
                  </div>
                `,
                onOpen: (el) => {
                  $('#prCopyBtn', el)?.addEventListener('click', async () => {
                    try {
                      await navigator.clipboard.writeText(data.resetLink);
                      toast(t('q.linkCopied'));
                    } catch {
                      toast(data.resetLink);
                    }
                  });
                },
                actions: [{ label: t('common.close'), kind: 'primary', onClick: () => true }],
              });
            }, 40);
          } else if (data.emailSent) {
            toast(t('cust.reset.emailSent', { email }));
          } else {
            // Kein Mailversand und kein Link für diese Rolle: nicht fälschlich "gesendet" melden.
            toast(data.hinweis || t('cust.reset.error'), true);
          }
          return true;
        },
      },
    ],
  });
}

function openExtendTrialModal(row) {
  if (!row.tenantId) return;
  const currentEnd = row.crm?.trial_ends_at || (row.saas?.trialEndsAt ? String(row.saas.trialEndsAt).slice(0, 10) : '');
  const suggested = addDaysIso(currentEnd, 14);

  openModal({
    title: t('cust.extend.modalTitle'),
    bodyHTML: `
      <label class="fld">
        <span>${esc(t('cust.field.trialEndsAt'))}</span>
        <input type="date" id="et_date" value="${esc(suggested)}" required>
      </label>
    `,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('cust.extend.saveBtn'),
        kind: 'primary',
        onClick: async () => {
          const val = $('#et_date')?.value;
          if (!val) return false;
          const res = await extendTrial(row.tenantId, val);
          if (!res.ok) {
            toast(res.reason || t('cust.extend.error'), true);
            return false;
          }
          if (row.crm?.id) {
            await execWithColumnFallback(
              () => ({ trial_ends_at: String(res.data?.trialEndsAt || val).slice(0, 10) }),
              (p) => sb.from('ops_customers').update(p).eq('id', row.crm.id),
            );
          }
          toast(t('cust.extend.doneToast'));
          await ansicht.laden();
          return true;
        },
      },
    ],
  });
}

function renderDaten(row, canEdit, isFounder) {
  const crm = row.crm;
  const infra = crm.infra_meta && typeof crm.infra_meta === 'object' ? crm.infra_meta : {};
  const dis = canEdit ? '' : 'disabled';
  const certDays = daysUntil(crm.itsg_cert_expires_at);
  const fld = (id, key, val, attr = '') => `<label class="fld"><span>${esc(t(key))}</span><input id="${id}" value="${esc(val ?? '')}" ${attr} ${dis}></label>`;
  const opt = (list, cur, key) => list.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(t(key + v))}</option>`).join('');
  const members = state.members.filter((m) => m.is_active !== false);
  const ki = row.saas?.ki;
  return `
    <div class="kt-form">
      ${fld('s_name', 'cust.field.displayName', crm.display_name)}
      ${fld('s_cname', 'cust.field.contactName', crm.contact_name)}
      ${fld('s_cphone', 'cust.field.contactPhone', crm.contact_phone, 'type="tel"')}
      ${fld('s_cemail', 'cust.field.contactEmail', crm.contact_email, 'type="email"')}
      ${(crm.weitere_emails || []).length ? `<p class="hint kt-breit">${esc(t('kt.moreMail'))}: ${esc(crm.weitere_emails.join(', '))}</p>` : ''}
      ${fld('s_street', 'cust.field.street', crm.address_street)}
      <div class="kt-plz">${fld('s_zip', 'cust.field.zip', crm.address_zip)}${fld('s_city', 'cust.field.city', crm.address_city)}</div>
      <label class="fld"><span>${esc(t('cust.col.fachbereich'))}</span><select id="s_fach" ${dis}><option value="">—</option>${opt(FACHBEREICHE, normalizeFachbereich(crm.fachbereich), 'cust.fach.')}</select></label>
      ${fld('s_staff', 'cust.field.staffCount', crm.staff_count, 'type="number" min="1"')}
      ${fld('s_software', 'kt.software', crm.bisherige_software)}
      <label class="fld"><span>${esc(t('crm.f.source'))}</span><select id="s_source" ${dis}><option value="">—</option>${opt(SOURCES, crm.lead_source, 'crm.src.')}</select></label>
      <label class="fld"><span>${esc(t('crm.f.owner'))}</span><select id="s_owner" ${dis}><option value="">—</option>
        ${members.map((m) => `<option value="${esc(m.id)}" ${m.id === crm.owner_member_id ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}</select></label>
      ${fld('s_value', 'crm.f.value', crm.deal_value_eur, 'type="number" min="0"')}
      <label class="fld kt-breit"><span>${esc(t('crm.f.notes'))}</span><textarea id="s_notes" rows="3" ${dis}>${esc(crm.notes || '')}</textarea></label>
    </div>

    <details class="kt-mehr"><summary>${esc(t('kt.dates'))}${certDays !== null && certDays <= 60 ? ` <span class="ck-badge sev-${certDays <= 14 ? 'critical' : 'warn'}">ITSG ${esc(certDays < 0 ? t('common.expiredDays', { n: -certDays }) : t('common.daysLeft', { n: certDays }))}</span>` : ''}</summary>
      <div class="kt-form">
        ${fld('s_start_date', 'cust.field.startDate', crm.start_date, 'type="date"')}
        ${fld('s_billing_start', 'cust.field.billingStartDate', crm.billing_start_date, 'type="date"')}
        ${fld('s_itsg_date', 'cust.field.itsgDate', crm.itsg_cert_expires_at, 'type="date"')}
        ${fld('s_avv_date', 'cust.field.avvDate', crm.avv_signed_at, 'type="date"')}
        <label class="chk-inline kt-breit"><input type="checkbox" id="s_avv_signed" ${crm.avv_signed ? 'checked' : ''} ${dis}><span>${esc(t('cust.field.avvSigned'))}</span></label>
        <label class="fld kt-breit"><span>${esc(t('cust.field.specialNotes'))}</span><textarea id="s_special_notes" rows="2" ${dis}>${esc(crm.special_notes || '')}</textarea></label>
      </div>
    </details>

    <details class="kt-mehr"><summary>${esc(t('kt.tech'))}</summary>
      <p class="hint">${esc(t('cust.infra.securityNotice'))}</p>
      <div class="kt-form">
        <label class="fld"><span>${esc(t('cust.col.mode'))}</span><select id="s_mode" ${dis}>${opt(MODES, crm.deployment_mode, 'cust.mode.')}</select></label>
        ${fld('s_box', 'cust.field.boxName', crm.box_name)}
        ${fld('s_locs', 'cust.field.locationCount', crm.location_count ?? 1, 'type="number" min="1"')}
        ${fld('s_tenant', 'cust.field.tenantId', crm.tenant_id)}
        ${fld('s_trial_ends', 'cust.field.trialEndsAt', crm.trial_ends_at, 'type="date"')}
        ${fld('inf_provider', 'ob.field.provider', infra.provider)}
        ${fld('inf_host', 'ob.field.hostOrIp', infra.host_or_ip)}
        ${fld('inf_ssh', 'ob.field.sshUser', infra.ssh_user)}
        ${fld('inf_vault', 'ob.field.vaultRef', infra.vault_ref)}
        ${fld('inf_serial', 'ob.field.hardwareSerial', infra.hardware_serial)}
        ${fld('inf_tracking', 'ob.field.trackingNo', infra.tracking_no)}
        ${fld('inf_os', 'ob.field.osInfo', infra.os_info)}
        ${fld('inf_remote', 'ob.field.remoteToolRef', infra.remote_tool_ref)}
      </div>
      ${ki ? `<p class="hint">KI ${esc(currentMonthUtc())}: ${esc(ki.calls ?? 0)} · ${esc(fmtEur(ki.costEur, 2))}</p>` : ''}
    </details>

    <div class="kt-fuss">
      ${canEdit ? `<button type="button" class="btn btn-primary" id="dSaveStammdatenBtn">${esc(t('common.save'))}</button><button type="button" class="btn btn-ghost" id="dMergeBtn">${esc(t('kt.merge'))}</button>` : ''}
      ${isFounder ? `<button type="button" class="btn btn-ghost txt-red" id="dDeleteBtn">${esc(t('common.delete'))}</button>` : ''}
    </div>
  `;
}

function renderTab2Onboarding(row, canEdit) {
  const crm = row.crm;
  if (!crm) {
    return `<div class="ck-banner ck-banner-info">${esc(t('cust.linkFirstHint'))}</div>`;
  }

  const variant = resolveSetupVariant(crm);
  const steps = getStepsForVariant(variant);
  const flow = crm.onboarding_flow && typeof crm.onboarding_flow === 'object' ? crm.onboarding_flow : {};
  const progress = computeFlowProgress(crm);
  const dis = canEdit ? '' : 'disabled';

  return `
    <section class="ck-drawer-sec">
      <div class="ob-header-grid">
        <label class="fld">
          <span>${esc(t('ob.variantLabel'))}</span>
          <select id="obVariantSelect" ${dis}>
            ${SETUP_VARIANTS.map((v) => `<option value="${v}" ${v === variant ? 'selected' : ''}>${esc(t('ob.variant.' + v))}</option>`).join('')}
          </select>
        </label>
        <div class="ob-progress-card">
          <div class="radar-progress-meta">
            <span>${esc(t('radar.progressLabel'))}</span>
            <strong>${esc(progress.done)}/${esc(progress.total)} (${esc(progress.pct)}%)</strong>
          </div>
          <div class="radar-progress-track">
            <div class="radar-progress-fill ${progress.done === progress.total ? 'is-complete' : ''}" style="width:${progress.pct}%"></div>
          </div>
        </div>
      </div>
    </section>

    <div class="ob-tree">
      ${steps.map((step, idx) => {
        const stepState = flow[step.id] && typeof flow[step.id] === 'object' ? flow[step.id] : {};
        const status = STEP_STATUSES.includes(stepState.status) ? stepState.status : 'offen';
        const dueDate = stepState.due_date || '';
        const errInfo = stepGateErrors.get(step.id);
        const missingSet = errInfo?.missingKeys || new Set();
        const isInfraStep = (step.gateFields || []).some((f) => f.target === 'infra');

        return `
          <details class="kt-schritt status-${esc(status)}" data-ob-step="${esc(step.id)}" ${errInfo || status === 'aktiv' || progress.nextStep?.id === step.id ? 'open' : ''}>
            <summary><span class="ob-step-num">${idx + 1}</span><span>${esc(t(step.titleKey))}</span>${status === 'offen' ? '' : `<span class="ck-badge ob-status-pill status-${esc(status)}">${esc(t('ob.status.' + status))}</span>`}</summary>
            <div class="ob-step-body">
              <div class="ob-step-desc">${esc(t(step.descKey))}</div>

              ${step.infoField === 'trial_ends_at' && crm.trial_ends_at ? `
                <div class="ob-info-chip">${esc(t('cust.field.trialEndsAt'))}: <strong>${esc(fmtDate(crm.trial_ends_at))}</strong></div>
              ` : ''}

              ${isInfraStep ? `
                <div class="ck-banner ck-banner-warn" style="margin:6px 0;padding:6px 10px;font-size:12px">
                  ${esc(t('cust.infra.securityNotice'))}
                </div>
              ` : ''}

              <div class="ob-step-fields">
                <label class="fld ob-fld-inline">
                  <span>${esc(t('ob.dueDate'))}</span>
                  <input type="date" class="ob-due-input" data-step-id="${esc(step.id)}" value="${esc(dueDate)}" ${dis}>
                </label>

                ${(step.gateFields || []).map((field) => {
                  const val = readGateFieldValue(field, crm, stepState);
                  const isMissing = missingSet.has(field.key);
                  if (field.type === 'checkbox') {
                    return `
                      <label class="chk-inline ob-gate-chk ${isMissing ? 'is-missing' : ''}">
                        <input
                          type="checkbox"
                          data-gate-step="${esc(step.id)}"
                          data-gate-target="${esc(field.target)}"
                          data-gate-key="${esc(field.key)}"
                          data-gate-type="checkbox"
                          ${val === true ? 'checked' : ''}
                          ${dis}
                        >
                        <span>${esc(t(field.labelKey))} *</span>
                      </label>
                    `;
                  }
                  return `
                    <label class="fld ob-fld-inline ${isMissing ? 'is-missing' : ''}">
                      <span>${esc(t(field.labelKey))} *</span>
                      <input
                        type="${field.type === 'date' ? 'date' : 'text'}"
                        data-gate-step="${esc(step.id)}"
                        data-gate-target="${esc(field.target)}"
                        data-gate-key="${esc(field.key)}"
                        data-gate-type="${esc(field.type || 'text')}"
                        value="${esc(val || '')}"
                        ${dis}
                      >
                    </label>
                  `;
                }).join('')}
              </div>

              ${errInfo?.labels?.length ? `
                <div class="ob-gate-err">
                  ${esc(t('ob.gateBlocked', { fields: errInfo.labels.join(', ') }))}
                </div>
              ` : ''}

              <div class="ob-step-actions">
                ${(['offen', 'aktiv', 'erledigt']).map((st) => `
                  <button
                    type="button"
                    class="btn btn-ghost ck-btn-sm ob-st-btn ${status === st ? 'is-active' : ''}"
                    data-set-step="${esc(step.id)}"
                    data-set-status="${esc(st)}"
                    ${dis}
                  >${esc(t('ob.status.' + st))}</button>
                `).join('')}
                ${step.optional ? `
                  <button
                    type="button"
                    class="btn btn-ghost ck-btn-sm ob-st-btn ${status === 'uebersprungen' ? 'is-active' : ''}"
                    data-set-step="${esc(step.id)}"
                    data-set-status="uebersprungen"
                    ${dis}
                  >${esc(t('ob.status.uebersprungen'))}</button>
                ` : ''}
              </div>
            </div>
          </details>
        `;
      }).join('')}
    </div>
  `;
}

function renderTab3BillingAndSales(row, role) {
  const canSeeBilling = role === 'founder' || role === 'sales';
  const crm = row.crm;
  const saas = row.saas;
  const bil = row.billing;

  if (!canSeeBilling) {
    // tech / support sehen hier ausschließlich Passwort-Reset falls tenant_id vorhanden
    return `
      <section class="ck-drawer-sec">
        <h4>${esc(t('cust.reset.sectionTitle'))}</h4>
        ${row.tenantId ? `
          <p class="hint" style="margin:0 0 10px">${esc(t('cust.reset.hint'))}</p>
          <button type="button" class="btn btn-primary" id="dPwdResetBtn">${esc(t('cust.reset.btn'))}</button>
        ` : `<p class="hint" style="margin:0">${esc(t('cust.reset.noTenant'))}</p>`}
      </section>
    `;
  }

  const quotesState = crm?.id ? (drawerQuotesCache.get(crm.id) || { items: [], missing: false }) : { items: [], missing: false };

  return `
      <section class="ck-drawer-sec">
        <div class="quote-sec-head" style="margin-bottom:10px">
          <h4 style="margin:0">${esc(t('q.listTitle'))}</h4>
          <span class="spacer"></span>
          ${role === 'founder' ? `<button type="button" class="btn btn-ghost ck-btn-sm" id="dCatalogBtn">${esc(t('q.catalogBtn'))}</button>` : ''}
          <button type="button" class="btn btn-primary ck-btn-sm" id="dNewQuoteBtn">${esc(t('q.newQuoteBtn'))}</button>
        </div>
        ${quotesState.missing
          ? `<div class="ck-banner ck-banner-warn">${esc(t('q.catalog.schemaPending'))}</div>`
          : quotesState.items.length === 0
            ? `<p class="empty">${esc(t('q.emptyList'))}</p>`
            : `<div class="quote-list">
                ${quotesState.items.map((q) => {
                  const p = q.totals?.regular_monthly_net !== undefined ? q.totals : calcQuotePreview(q);
                  return `
                    <article class="quote-card" data-quote-id="${esc(q.id)}">
                      <div class="quote-card-top">
                        <div>
                          <strong>#${esc(q.quote_no || '—')}</strong>
                          <span class="ck-badge">${esc(t('q.status.' + (q.status || 'entwurf')))}</span>
                          <span class="ck-badge">${esc(t('q.pay.' + (q.payment_method || 'rechnung_sepa')))}</span>
                          <span class="ck-badge">${esc(t('q.cycle.' + (q.billing_cycle === 'annual' ? 'annual' : 'monthly')))}</span>
                        </div>
                        <button type="button" class="btn btn-ghost ck-btn-sm" data-edit-quote="${esc(q.id)}">${esc(t('common.edit'))}</button>
                      </div>
                      <div class="quote-card-nums">
                        <span>${esc(t('q.prev.regularMonthly'))}: <strong>${esc(fmtEur(p.regular_monthly_net))}</strong></span>
                        <span>${esc(t('q.prev.onetimeSetup'))}: <strong>${esc(fmtEur(p.onetime_net))}</strong></span>
                        ${q.valid_until ? `<span>${esc(t('q.field.validUntil'))}: ${esc(fmtDate(q.valid_until))}</span>` : ''}
                      </div>
                      <div class="quote-card-badges">
                        ${q.stripe_payment_url ? `
                          <button type="button" class="btn btn-ghost ck-btn-sm" data-copy-quote-stripe="${esc(q.stripe_payment_url)}">
                            ${esc(t('q.copyStripeUrl'))}
                          </button>
                        ` : ''}
                        ${q.emailed_at ? `
                          <span class="ck-badge sev-ok">${esc(t('q.emailedBadge', { dt: fmtDate(q.emailed_at) }))}</span>
                        ` : ''}
                      </div>
                    </article>
                  `;
                }).join('')}
              </div>`}
      </section>
      <details class="kt-mehr" ${bil ? 'open' : ''}><summary>${esc(t('cust.drawer.billing'))}</summary>
        <div class="row-2">
          <label class="fld">
            <span>${esc(t('cust.field.billingMode'))}</span>
            <select id="db_mode">
              ${BILLING_MODES.map((m) => `<option value="${m}" ${m === (bil?.billing_mode || 'pilot_frei') ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.paymentStatus'))}</span>
            <select id="db_status">
              ${PAYMENT_STATUSES.map((s) => `<option value="${s}" ${s === (bil?.payment_status || 'ok') ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="row-2" style="margin-top:8px">
          <label class="fld">
            <span>${esc(t('q.field.billingCycle'))}</span>
            <select id="db_cycle">
              ${BILLING_CYCLES.map((c) => `<option value="${c}" ${c === (bil?.billing_cycle || 'monthly') ? 'selected' : ''}>${esc(t('q.cycle.' + c))}</option>`).join('')}
            </select>
          </label>
          <label class="fld">
            <span>${esc(t('q.field.vatMode'))}</span>
            <select id="db_vat">
              ${VAT_MODES.map((v) => `<option value="${v}" ${v === (bil?.vat_mode || 'kleinunternehmer_19') ? 'selected' : ''}>${esc(v === 'ust_19' ? t('q.vat.ust19') : t('q.vat.kleinunternehmer'))}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="row-2" style="margin-top:8px">
          <label class="fld">
            <span>${esc(t('cust.field.planLabel'))}</span>
            <input id="db_plan" value="${esc(bil?.plan_label || '')}">
          </label>
          <label class="fld">
            <span>Paket</span>
            <select id="db_paket">${paketOptionen(bil?.paket, esc)}</select>
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.monthlyEur'))}</span>
            <input type="number" step="0.01" id="db_monthly" value="${esc(bil?.contract_monthly_eur ?? '')}">
          </label>
        </div>
        <div class="row-2" style="margin-top:8px">
          <label class="fld">
            <span>${esc(t('cust.field.setupEur'))}</span>
            <input type="number" step="0.01" id="db_setup" value="${esc(bil?.setup_fee_eur ?? '')}">
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.stripeId'))}</span>
            <input id="db_stripe" value="${esc(bil?.stripe_customer_id || '')}" placeholder="cus_...">
          </label>
        </div>
        <div class="row-2" style="margin-top:8px">
          <label class="fld">
            <span>${esc(t('cust.field.sepaRef'))}</span>
            <input id="db_sepa_ref" value="${esc(bil?.sepa_mandate_ref || '')}">
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.sepaDate'))}</span>
            <input type="date" id="db_sepa_date" value="${esc(bil?.sepa_mandate_signed_at || '')}">
          </label>
        </div>
        <div style="margin-top:10px">
          <button type="button" class="btn" id="dbSaveBtn">${esc(t('cust.drawer.saveBilling'))}</button>
        </div>
      </details>

      <details class="kt-mehr"><summary>${esc(t('kt.testkonto'))}</summary>
        ${saas ? `<p class="hint">${esc(saas.plan || '—')} (${esc(saas.planStatus || '—')})${saas.trialEndsAt ? ` · ${esc(fmtDate(saas.trialEndsAt))}` : ''}</p>` : ''}
        <div class="ck-drawer-actions" style="flex-wrap:wrap">
          <button type="button" class="btn ck-btn-sm" id="dCreateTrialBtn">${esc(t('cust.trial.btn'))}</button>
          ${row.tenantId ? `<button type="button" class="btn ck-btn-sm" id="dPwdResetBtn">${esc(t('cust.reset.btn'))}</button><button type="button" class="btn ck-btn-sm" id="dExtendTrialBtn">${esc(t('cust.extend.btn'))}</button>` : ''}
        </div>
      </details>
  `;
}

/** Welche Reiter ein Kontakt hat. Interessenten sehen keine Einrichtung, sie beginnt mit dem Vertrag. */
export function reiterFuer(row) {
  const role = myRole();
  const geld = role === 'founder' || role === 'sales';
  const kunde = !['lead', 'demo', 'angebot', 'verloren'].includes(row.lifecycleStage);
  const p = kunde ? computeFlowProgress(row.crm) : null;
  return [
    ...(kunde ? [{ id: 'onboarding', label: `${t('kt.tab.setup')} ${p.done}/${p.total}` }] : []),
    ...(geld || row.tenantId ? [{ id: 'billing', label: t(geld ? (kunde ? 'kt.tab.contract' : 'kt.tab.quote') : 'cust.tab.access') }] : []),
    ...(geld ? [{ id: 'kundenbereich', label: t('cust.tab.kundenbereich') }] : []),
    { id: 'stammdaten', label: t('kt.tab.data') },
  ];
}

export async function zeichneTab(body, row, tab, { zusammenfuehren }) {
  const role = myRole();
  const canEdit = canEditPractice(role);
  const isFounder = role === 'founder';
  const crm = row.crm;
  if (tab === 'kundenbereich') {
    body.innerHTML = '<div id="dKundenbereich"></div>';
    await mountKundenbereich($('#dKundenbereich', body), crm);
    return;
  }
  if (tab === 'billing' && (isFounder || role === 'sales') && !drawerQuotesCache.has(crm.id)) await fetchCustomerQuotes(crm.id);
  body.innerHTML = tab === 'onboarding' ? renderTab2Onboarding(row, canEdit) : tab === 'billing' ? renderTab3BillingAndSales(row, role) : renderDaten(row, canEdit, isFounder);

  // ── Tab 1 Bindings ───────────────────────────────────────────────────────
  $('#dMergeBtn', body)?.addEventListener('click', () => zusammenfuehren(crm));
  $('#dCatalogBtn', body)?.addEventListener('click', () => openPriceCatalogModal());

  $('#dSaveStammdatenBtn', body)?.addEventListener('click', async () => {
    if (!canEdit || !crm) return;
    const displayName = $('#s_name', body)?.value.trim();
    if (!displayName) return;

    const existingInfra = crm.infra_meta && typeof crm.infra_meta === 'object' ? crm.infra_meta : {};
    const nextInfra = {
      ...existingInfra,
      provider: $('#inf_provider', body)?.value.trim() || '',
      host_or_ip: $('#inf_host', body)?.value.trim() || '',
      ssh_user: $('#inf_ssh', body)?.value.trim() || '',
      vault_ref: $('#inf_vault', body)?.value.trim() || '',
      hardware_serial: $('#inf_serial', body)?.value.trim() || '',
      tracking_no: $('#inf_tracking', body)?.value.trim() || '',
      os_info: $('#inf_os', body)?.value.trim() || '',
      remote_tool_ref: $('#inf_remote', body)?.value.trim() || '',
    };

    const staffRaw = $('#s_staff', body)?.value.trim();
    const locRaw = $('#s_locs', body)?.value.trim();

    const payload = {
      display_name: displayName,
      fachbereich: $('#s_fach', body).value || null,
      bisherige_software: $('#s_software', body).value.trim() || null,
      lead_source: $('#s_source', body).value || null,
      owner_member_id: $('#s_owner', body).value || null,
      deal_value_eur: $('#s_value', body).value === '' ? null : Number($('#s_value', body).value),
      notes: $('#s_notes', body).value.trim(),
      deployment_mode: $('#s_mode', body).value,
      tenant_id: $('#s_tenant', body).value.trim() || null,
      box_name: $('#s_box', body).value.trim() || null,
      contact_name: $('#s_cname', body).value.trim() || null,
      contact_phone: $('#s_cphone', body).value.trim() || null,
      contact_email: $('#s_cemail', body).value.trim() || null,
      address_street: $('#s_street', body).value.trim() || null,
      address_zip: $('#s_zip', body).value.trim() || null,
      address_city: $('#s_city', body).value.trim() || null,
      staff_count: staffRaw ? Math.max(1, Number(staffRaw)) : null,
      location_count: locRaw ? Math.max(1, Number(locRaw)) : 1,
      start_date: $('#s_start_date', body).value || null,
      billing_start_date: $('#s_billing_start', body).value || null,
      trial_ends_at: $('#s_trial_ends', body).value || null,
      avv_signed: $('#s_avv_signed', body).checked,
      avv_signed_at: $('#s_avv_date', body).value || null,
      itsg_cert_expires_at: $('#s_itsg_date', body).value || null,
      special_notes: $('#s_special_notes', body).value || '',
      infra_meta: nextInfra,
    };

    const res = await execWithColumnFallback(
      () => payload,
      (p) => sb.from('ops_customers').update(p).eq('id', crm.id),
    );
    if (res.error) return fail('Stammdaten', res.error);
    Object.assign(crm, payload);
    toast(t('cust.saved'));
    ansicht.zeichnen();
  });

  $('#dDeleteBtn', body)?.addEventListener('click', () => {
    confirmDialog(t('cust.drawer.deletePractice'), t('cust.drawer.deleteConfirm'), async () => {
      const { error } = await sb.from('ops_customers').delete().eq('id', crm.id);
      if (error?.code === '23503') { toast(t('cust.deleteLinked'), true); return false; }
      if (error) { fail('Löschen', error); return false; }
      ansicht.zu();
      await ansicht.laden();
      return true;
    });
  });

  // ── Tab 2 Onboarding-Baum Bindings ───────────────────────────────────────
  $('#obVariantSelect', body)?.addEventListener('change', async (e) => {
    if (!canEdit || !crm) return;
    const nextVariant = e.target.value;
    stepGateErrors.clear();
    const res = await execWithColumnFallback(
      () => ({ setup_variant: nextVariant }),
      (p) => sb.from('ops_customers').update(p).eq('id', crm.id),
    );
    if (res.error) return fail('Setup-Variante', res.error);
    crm.setup_variant = nextVariant;
    toast(t('cust.saved'));
    ansicht.zeichnen();
  });

  const syncInlineInputsIntoDraft = (stepEl, stepId) => {
    const flow = { ...(crm.onboarding_flow && typeof crm.onboarding_flow === 'object' ? crm.onboarding_flow : {}) };
    const prevStep = flow[stepId] && typeof flow[stepId] === 'object' ? flow[stepId] : {};
    const stepData = { ...(prevStep.data && typeof prevStep.data === 'object' ? prevStep.data : {}) };
    const dueVal = stepEl?.querySelector('.ob-due-input')?.value || null;
    const custPatch = {};
    const infraPatch = {};

    stepEl?.querySelectorAll('[data-gate-key]').forEach((inp) => {
      const target = inp.getAttribute('data-gate-target');
      const key = inp.getAttribute('data-gate-key');
      const type = inp.getAttribute('data-gate-type');
      const val = type === 'checkbox' ? inp.checked : (inp.value.trim() || null);

      if (target === 'customer') custPatch[key] = val;
      else if (target === 'infra') infraPatch[key] = val || '';
      else stepData[key] = type === 'checkbox' ? Boolean(val) : (val || '');
    });

    const nextInfra = { ...(crm.infra_meta && typeof crm.infra_meta === 'object' ? crm.infra_meta : {}), ...infraPatch };
    flow[stepId] = {
      ...prevStep,
      due_date: dueVal,
      data: stepData,
    };

    const draftCustomer = {
      ...crm,
      ...custPatch,
      infra_meta: nextInfra,
      onboarding_flow: flow,
    };
    return { draftCustomer, flow, custPatch, nextInfra, hasInfra: Object.keys(infraPatch).length > 0 };
  };

  if (canEdit && crm) {
    body.querySelectorAll('.ob-due-input, [data-gate-key]').forEach((inp) => {
      inp.addEventListener('change', async () => {
        const stepEl = inp.closest('[data-ob-step]');
        const stepId = stepEl?.getAttribute('data-ob-step');
        if (!stepId) return;
        stepGateErrors.delete(stepId);

        const { draftCustomer, flow, custPatch, nextInfra, hasInfra } = syncInlineInputsIntoDraft(stepEl, stepId);
        const updatePayload = {
          onboarding_flow: flow,
          ...custPatch,
          ...(hasInfra ? { infra_meta: nextInfra } : {}),
        };

        const res = await execWithColumnFallback(
          () => updatePayload,
          (p) => sb.from('ops_customers').update(p).eq('id', crm.id),
        );
        if (res.error) return fail('Onboarding speichern', res.error);
        Object.assign(crm, draftCustomer);
        toast(t('cust.saved'));
        ansicht.zeichnen();
      });
    });

    body.querySelectorAll('[data-set-step]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const stepId = btn.getAttribute('data-set-step');
        const nextStatus = btn.getAttribute('data-set-status');
        const stepEl = btn.closest('[data-ob-step]');
        const variant = resolveSetupVariant(crm);
        const step = getStepsForVariant(variant).find((s) => s.id === stepId);
        if (!step) return;

        const { draftCustomer, flow, custPatch, nextInfra, hasInfra } = syncInlineInputsIntoDraft(stepEl, stepId);
        const stepState = flow[stepId] || {};

        if (nextStatus === 'erledigt') {
          const check = validateStepGate(step, draftCustomer, stepState);
          if (!check.ok) {
            const labels = check.missing.map((m) => t(m.labelKey));
            stepGateErrors.set(stepId, {
              missingKeys: new Set(check.missing.map((m) => m.key)),
              labels,
            });
            toast(t('ob.gateBlocked', { fields: labels.join(', ') }), true);
            ansicht.zeichnen();
            return;
          }
        }

        stepGateErrors.delete(stepId);
        flow[stepId] = {
          ...stepState,
          status: nextStatus,
          ...(nextStatus === 'erledigt' ? { completed_at: new Date().toISOString() } : {}),
        };

        const updatePayload = {
          onboarding_flow: flow,
          ...custPatch,
          ...(hasInfra ? { infra_meta: nextInfra } : {}),
        };

        const res = await execWithColumnFallback(
          () => updatePayload,
          (p) => sb.from('ops_customers').update(p).eq('id', crm.id),
        );
        if (res.error) return fail('Onboarding-Status', res.error);
        Object.assign(crm, draftCustomer, { onboarding_flow: flow });
        toast(t('cust.saved'));
        ansicht.zeichnen();
      });
    });
  }

  // ── Tab 3 Bindings ───────────────────────────────────────────────────────
  $('#dCreateTrialBtn', body)?.addEventListener('click', () => openCreateTrialModal(row));
  $('#dPwdResetBtn', body)?.addEventListener('click', () => openPasswordResetModal(row));
  $('#dExtendTrialBtn', body)?.addEventListener('click', () => openExtendTrialModal(row));

  $('#dbSaveBtn', body)?.addEventListener('click', async () => {
    const monthlyRaw = $('#db_monthly', body).value.trim();
    const setupRaw = $('#db_setup', body).value.trim();
    const payload = {
      customer_id: crm.id,
      billing_mode: $('#db_mode', body).value,
      payment_status: $('#db_status', body).value,
      billing_cycle: $('#db_cycle', body).value,
      vat_mode: $('#db_vat', body).value,
      plan_label: $('#db_plan', body).value.trim() || null,
      ...paketFeld($('#db_paket', body)?.value),
      contract_monthly_eur: monthlyRaw === '' ? null : Number(monthlyRaw),
      setup_fee_eur: setupRaw === '' ? null : Number(setupRaw),
      stripe_customer_id: $('#db_stripe', body).value.trim() || null,
      sepa_mandate_ref: $('#db_sepa_ref', body).value.trim() || null,
      sepa_mandate_signed_at: $('#db_sepa_date', body).value || null,
    };
    const res = await execWithColumnFallback(
      () => payload,
      (p) => sb.from('ops_customer_billing').upsert(p, { onConflict: 'customer_id' }),
    );
    if (res.error) return fail('Vertragsdaten', res.error);
    billingMap.set(crm.id, payload);
    toast(t('cust.saved'));
    ansicht.zeichnen();
  });

  $('#dNewQuoteBtn', body)?.addEventListener('click', () => {
    openQuoteModal(crm, null, async () => {
      await ladeKontakte();
      if (crm.id) await fetchCustomerQuotes(crm.id);
      ansicht.zeichnen();
    });
  });

  body.querySelectorAll('[data-edit-quote]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qid = btn.getAttribute('data-edit-quote');
      const list = drawerQuotesCache.get(crm.id)?.items || [];
      const found = list.find((q) => q.id === qid);
      if (!found) return;
      openQuoteModal(crm, found, async () => {
        await ladeKontakte();
        if (crm.id) await fetchCustomerQuotes(crm.id);
        ansicht.zeichnen();
      });
    });
  });

  body.querySelectorAll('[data-copy-quote-stripe]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const url = btn.getAttribute('data-copy-quote-stripe');
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        toast(t('q.linkCopied'));
      } catch {
        toast(url);
      }
    });
  });

}
