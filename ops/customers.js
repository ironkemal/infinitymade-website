// Praxura Cockpit — Kunden 360° (SaaS + On-Prem Boxen, 5A/5B/5C/5D)
import { sb, $, esc, toast, fail, fmtDate, openModal, confirmDialog, showView, myRole } from './app.js?v=20261204b';
import { t, onLangChange } from './i18n.js?v=20261221a';
import { mountKundenbereich } from './kundenbereich.js?v=20261223a';
import { paketOptionen, paketFeld, paketKurzname } from './pakete.js?v=20261208p1';
import {
  getCustomers,
  getKiUsage,
  currentMonthUtc,
  createTrialAccount,
  sendPasswordReset,
  extendTrial,
} from './cockpit-api.js?v=20261204b';
import {
  SETUP_VARIANTS,
  STEP_STATUSES,
  resolveSetupVariant,
  getStepsForVariant,
  readGateFieldValue,
  validateStepGate,
  computeFlowProgress,
} from './onboarding-tree.js?v=20261204b';
import {
  openQuoteModal,
  openPriceCatalogModal,
  calcQuotePreview,
} from './quotes.js?v=20261204b';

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
const STAGES = ['lead', 'demo', 'onboarding', 'aktiv', 'risiko', 'gekuendigt'];
const BILLING_MODES = ['pilot_frei', 'stripe', 'rechnung'];
const BILLING_CYCLES = ['monthly', 'annual'];
const VAT_MODES = ['kleinunternehmer_19', 'ust_19'];
const PAYMENT_STATUSES = ['ok', 'trial', 'past_due', 'paused', 'canceled'];
const DRAWER_TABS = ['stammdaten', 'onboarding', 'billing', 'ki_notes'];

let crmRows = [];
let billingMap = new Map();
let saasMap = new Map();
let saasList = [];
let apiStatus = null;
let schemaMissing = false;
let hasLoadedOnce = false;

let filterQuery = '';
let filterFach = 'all';
let filterMode = 'all';
let filterStage = 'all';

let selectedCustomerKey = null; // crm id oder `saas:<tenantId>`
let activeDrawerTab = 'stammdaten';
let pendingOpenCustomerId = null;
let pendingOpenTab = null;
let drawerQuotesCache = new Map(); // customer_id -> { items, missing }
let stepGateErrors = new Map(); // stepId -> { missingKeys: Set, labels: string[] }

let drawerEscHandler = null;
let unsubLang = null;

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

function fmtInt(val) {
  return Math.round(Number(val) || 0).toLocaleString('de-DE');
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

async function loadCustomersData() {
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

  schemaMissing = isMissingTableError(crmRes.error) || isMissingTableError(bilRes.error);
  if (crmRes.error && !isMissingTableError(crmRes.error)) fail('Kunden laden', crmRes.error);
  if (bilRes.error && !isMissingTableError(bilRes.error)) fail('Vertragsdaten laden', bilRes.error);

  crmRows = crmRes.data || [];
  billingMap = new Map((bilRes.data || []).map((b) => [b.customer_id, b]));
  apiStatus = apiRes;
  saasList = apiRes.ok ? (apiRes.data?.customers || []) : [];
  saasMap = new Map(saasList.map((s) => [s.tenantId, s]));
  hasLoadedOnce = true;
}

function buildMergedRows() {
  const linkedTenants = new Set();
  const merged = [];

  for (const c of crmRows) {
    if (c.tenant_id) linkedTenants.add(c.tenant_id);
    const saas = c.tenant_id ? saasMap.get(c.tenant_id) || null : null;
    const billing = billingMap.get(c.id) || null;
    merged.push({
      key: c.id,
      isLinkedCrm: true,
      crm: c,
      saas,
      billing,
      displayName: c.display_name,
      fachbereich: normalizeFachbereich(c.fachbereich) || normalizeFachbereich(saas?.fachbereich) || 'podologie',
      deploymentMode: c.deployment_mode || 'saas',
      lifecycleStage: c.lifecycle_stage || 'lead',
      tenantId: c.tenant_id || null,
      boxName: c.box_name || null,
    });
  }

  for (const s of saasList) {
    if (linkedTenants.has(s.tenantId)) continue;
    merged.push({
      key: `saas:${s.tenantId}`,
      isLinkedCrm: false,
      crm: null,
      saas: s,
      billing: null,
      displayName: s.name || s.tenantId,
      fachbereich: normalizeFachbereich(s.fachbereich) || 'podologie',
      deploymentMode: 'saas',
      lifecycleStage: s.planStatus === 'past_due' ? 'risiko' : (s.isActive ? 'aktiv' : 'onboarding'),
      tenantId: s.tenantId,
      boxName: null,
    });
  }

  return merged;
}

function resolvePendingCustomer(allRows) {
  if (!pendingOpenCustomerId) return false;
  const target = String(pendingOpenCustomerId);
  const found = allRows.find((r) =>
    String(r.key) === target ||
    String(r.crm?.id || '') === target ||
    String(r.tenantId || '') === target
  );
  if (!found) return false;
  selectedCustomerKey = found.key;
  if (pendingOpenTab && DRAWER_TABS.includes(pendingOpenTab)) {
    activeDrawerTab = pendingOpenTab;
  }
  pendingOpenCustomerId = null;
  pendingOpenTab = null;
  return true;
}

/**
 * Öffnet den Kunden-360°-Drawer per ID (mit Pending-Queue für Deep-Links aus Kalender/Radar).
 * @param {string} customerId
 * @param {{ tab?: string }} [opts]
 */
export async function openCustomerById(customerId, opts = {}) {
  if (!customerId) return;
  pendingOpenCustomerId = customerId;
  pendingOpenTab = opts?.tab || null;
  stepGateErrors.clear();
  showView('customers');

  if (!hasLoadedOnce) return;

  let allRows = buildMergedRows();
  let matched = resolvePendingCustomer(allRows);
  if (!matched) {
    await loadCustomersData();
    allRows = buildMergedRows();
    matched = resolvePendingCustomer(allRows);
  }
  if (matched) {
    renderCustomers();
  } else {
    pendingOpenCustomerId = null;
    pendingOpenTab = null;
  }
}

window.__praxuraOpenCustomer = openCustomerById;

function unlinkedSaasCount() {
  const linked = new Set(crmRows.map((c) => c.tenant_id).filter(Boolean));
  return saasList.filter((s) => !linked.has(s.tenantId)).length;
}

async function syncUnlinkedSaas() {
  if (!canEditPractice()) return;
  const linked = new Set(crmRows.map((c) => c.tenant_id).filter(Boolean));
  const missing = saasList.filter((s) => !linked.has(s.tenantId));
  if (!missing.length) return;

  const payload = missing.map((s) => ({
    display_name: s.name || 'Praxis',
    tenant_id: s.tenantId,
    deployment_mode: 'saas',
    setup_variant: 'saas',
    fachbereich: normalizeFachbereich(s.fachbereich) || 'podologie',
    lifecycle_stage: s.planStatus === 'past_due' ? 'risiko' : (s.isActive ? 'aktiv' : 'onboarding'),
    avv_signed: Boolean(s.avvAcceptedAt),
    avv_signed_at: s.avvAcceptedAt ? String(s.avvAcceptedAt).slice(0, 10) : null,
  }));

  const { error } = await sb.from('ops_customers').insert(payload);
  if (error) return fail('SaaS-Sync', error);
  toast(t('cust.syncDone', { n: payload.length }));
  await mountCustomers();
}

function openPracticeModal(existingRow = null, prefillSaas = null) {
  const role = myRole();
  if (!canEditPractice(role)) return;
  const canSeeBilling = role === 'founder' || role === 'sales';
  const crm = existingRow?.crm || null;
  const bil = existingRow?.billing || null;

  const name = crm?.display_name || prefillSaas?.name || '';
  const tenantId = crm?.tenant_id || prefillSaas?.tenantId || '';
  const boxName = crm?.box_name || '';
  const mode = crm?.deployment_mode || 'saas';
  const variant = crm?.setup_variant || (mode === 'saas' ? 'saas' : 'kutu_cloud');
  const fach = normalizeFachbereich(crm?.fachbereich) || normalizeFachbereich(prefillSaas?.fachbereich) || 'podologie';
  const stage = crm?.lifecycle_stage || (prefillSaas ? 'aktiv' : 'lead');
  const contactName = crm?.contact_name || '';
  const contactEmail = crm?.contact_email || '';
  const contactPhone = crm?.contact_phone || '';
  const avvSigned = crm ? Boolean(crm.avv_signed) : Boolean(prefillSaas?.avvAcceptedAt);
  const avvDate = crm?.avv_signed_at || (prefillSaas?.avvAcceptedAt ? String(prefillSaas.avvAcceptedAt).slice(0, 10) : '');
  const itsgDate = crm?.itsg_cert_expires_at || '';

  openModal({
    title: crm ? `${t('common.edit')}: ${crm.display_name}` : t('cust.newBtn'),
    bodyHTML: `
      <label class="fld">
        <span>${esc(t('cust.field.displayName'))}</span>
        <input id="c_name" value="${esc(name)}" required>
      </label>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.col.fachbereich'))}</span>
          <select id="c_fach">
            ${FACHBEREICHE.map((f) => `<option value="${f}" ${f === fach ? 'selected' : ''}>${esc(t('cust.fach.' + f))}</option>`).join('')}
          </select>
        </label>
        <label class="fld">
          <span>${esc(t('cust.col.mode'))}</span>
          <select id="c_mode">
            ${MODES.map((m) => `<option value="${m}" ${m === mode ? 'selected' : ''}>${esc(t('cust.mode.' + m))}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('ob.variantLabel'))}</span>
          <select id="c_variant">
            ${SETUP_VARIANTS.map((v) => `<option value="${v}" ${v === variant ? 'selected' : ''}>${esc(t('ob.variant.' + v))}</option>`).join('')}
          </select>
        </label>
        <label class="fld">
          <span>${esc(t('cust.col.stage'))}</span>
          <select id="c_stage">
            ${STAGES.map((s) => `<option value="${s}" ${s === stage ? 'selected' : ''}>${esc(t('cust.stage.' + s))}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.field.boxName'))}</span>
          <input id="c_box" value="${esc(boxName)}" placeholder="praxis-box-01">
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.tenantId'))}</span>
          <input id="c_tenant" value="${esc(tenantId)}" placeholder="uuid">
        </label>
      </div>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.field.contactName'))}</span>
          <input id="c_cname" value="${esc(contactName)}">
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.contactPhone'))}</span>
          <input id="c_cphone" value="${esc(contactPhone)}">
        </label>
      </div>
      <label class="fld">
        <span>${esc(t('cust.field.contactEmail'))}</span>
        <input type="email" id="c_cemail" value="${esc(contactEmail)}">
      </label>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.field.avvDate'))}</span>
          <input type="date" id="c_avv_date" value="${esc(avvDate)}">
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.itsgDate'))}</span>
          <input type="date" id="c_itsg_date" value="${esc(itsgDate)}">
        </label>
      </div>
      <label class="chk-inline">
        <input type="checkbox" id="c_avv" ${avvSigned ? 'checked' : ''}>
        <span>${esc(t('cust.field.avvSigned'))}</span>
      </label>
      ${canSeeBilling ? `
        <hr class="ck-hr">
        <div class="row-2">
          <label class="fld">
            <span>${esc(t('cust.field.billingMode'))}</span>
            <select id="cb_mode">
              ${BILLING_MODES.map((m) => `<option value="${m}" ${m === (bil?.billing_mode || 'pilot_frei') ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.paymentStatus'))}</span>
            <select id="cb_status">
              ${PAYMENT_STATUSES.map((s) => `<option value="${s}" ${s === (bil?.payment_status || 'ok') ? 'selected' : ''}>${esc(s)}</option>`).join('')}
            </select>
          </label>
        </div>
        <div class="row-2">
          <label class="fld">
            <span>${esc(t('cust.field.planLabel'))}</span>
            <input id="cb_plan" value="${esc(bil?.plan_label || '')}" placeholder="Pilot / Solo / Praxis / Team">
          </label>
          <label class="fld">
            <span>Paket</span>
            <select id="cb_paket">${paketOptionen(bil?.paket, esc)}</select>
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.monthlyEur'))}</span>
            <input type="number" step="0.01" id="cb_monthly" value="${esc(bil?.contract_monthly_eur ?? '')}">
          </label>
        </div>
      ` : ''}
    `,
    actions: [
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('common.save'),
        kind: 'primary',
        onClick: async () => {
          const displayName = $('#c_name')?.value.trim();
          if (!displayName) return false;

          const row = {
            display_name: displayName,
            fachbereich: $('#c_fach').value,
            deployment_mode: $('#c_mode').value,
            setup_variant: $('#c_variant').value,
            lifecycle_stage: $('#c_stage').value,
            tenant_id: $('#c_tenant')?.value.trim() || null,
            box_name: $('#c_box')?.value.trim() || null,
            contact_name: $('#c_cname').value.trim() || null,
            contact_email: $('#c_cemail').value.trim() || null,
            contact_phone: $('#c_cphone').value.trim() || null,
            avv_signed: $('#c_avv').checked,
            avv_signed_at: $('#c_avv_date').value || null,
            itsg_cert_expires_at: $('#c_itsg_date').value || null,
          };

          let savedId = crm?.id || null;
          if (crm) {
            const res = await execWithColumnFallback(
              () => row,
              (p) => sb.from('ops_customers').update(p).eq('id', crm.id),
            );
            if (res.error) { fail('Praxis speichern', res.error); return false; }
          } else {
            const res = await execWithColumnFallback(
              () => row,
              (p) => sb.from('ops_customers').insert(p).select('id').single(),
            );
            if (res.error) { fail('Praxis anlegen', res.error); return false; }
            savedId = res.data.id;
          }

          if (canSeeBilling && savedId) {
            const monthlyRaw = $('#cb_monthly')?.value.trim();
            const bilRow = {
              customer_id: savedId,
              billing_mode: $('#cb_mode').value,
              payment_status: $('#cb_status').value,
              plan_label: $('#cb_plan').value.trim() || null,
              ...paketFeld($('#cb_paket')?.value),
              contract_monthly_eur: monthlyRaw === '' ? null : Number(monthlyRaw),
            };
            const { error: bilErr } = await sb.from('ops_customer_billing').upsert(bilRow, { onConflict: 'customer_id' });
            if (bilErr) { fail('Vertragsdaten', bilErr); return false; }
          }

          toast(t('cust.saved'));
          selectedCustomerKey = savedId;
          await mountCustomers();
          return true;
        },
      },
    ],
  });
}

function closeDrawer() {
  selectedCustomerKey = null;
  stepGateErrors.clear();
  const back = $('#ckDrawerBack');
  if (back) back.hidden = true;
  if (drawerEscHandler) {
    document.removeEventListener('keydown', drawerEscHandler);
    drawerEscHandler = null;
  }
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

          await mountCustomers();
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
          await mountCustomers();
          return true;
        },
      },
    ],
  });
}

function renderTab1Stammdaten(row, canEdit, isFounder) {
  const crm = row.crm;
  if (!crm) {
    return `
      <section class="ck-drawer-sec">
        <h4>${esc(t('cust.drawer.profile'))}</h4>
        <div class="ck-kv-grid">
          <div><span>Tenant-ID</span><code>${esc(row.tenantId || '—')}</code></div>
          <div><span>${esc(t('cust.col.fachbereich'))}</span><strong>${esc(t('cust.fach.' + row.fachbereich))}</strong></div>
        </div>
        ${canEdit ? `<div style="margin-top:12px"><button type="button" class="btn btn-primary" id="dLinkBtn">${esc(t('cust.newBtn'))}</button></div>` : ''}
      </section>
    `;
  }

  const infra = crm.infra_meta && typeof crm.infra_meta === 'object' ? crm.infra_meta : {};
  const dis = canEdit ? '' : 'disabled';
  const certDays = daysUntil(crm.itsg_cert_expires_at);

  return `
    ${!canEdit ? `<div class="ck-banner ck-banner-info">${esc(t('cust.readOnlySupport'))}</div>` : ''}

    <section class="ck-drawer-sec">
      <h4>${esc(t('cust.drawer.profile'))}</h4>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('cust.field.displayName'))}</span>
          <input id="s_name" value="${esc(crm.display_name || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.col.stage'))}</span>
          <select id="s_stage" ${dis}>
            ${STAGES.map((s) => `<option value="${s}" ${crm.lifecycle_stage === s ? 'selected' : ''}>${esc(t('cust.stage.' + s))}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.col.fachbereich'))}</span>
          <select id="s_fach" ${dis}>
            ${FACHBEREICHE.map((f) => `<option value="${f}" ${normalizeFachbereich(crm.fachbereich) === f ? 'selected' : ''}>${esc(t('cust.fach.' + f))}</option>`).join('')}
          </select>
        </label>
        <label class="fld">
          <span>${esc(t('cust.col.mode'))}</span>
          <select id="s_mode" ${dis}>
            ${MODES.map((m) => `<option value="${m}" ${crm.deployment_mode === m ? 'selected' : ''}>${esc(t('cust.mode.' + m))}</option>`).join('')}
          </select>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.tenantId'))}</span>
          <input id="s_tenant" value="${esc(crm.tenant_id || '')}" placeholder="uuid" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.boxName'))}</span>
          <input id="s_box" value="${esc(crm.box_name || '')}" placeholder="praxis-box-01" ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.contactName'))}</span>
          <input id="s_cname" value="${esc(crm.contact_name || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.contactPhone'))}</span>
          <input id="s_cphone" value="${esc(crm.contact_phone || '')}" ${dis}>
        </label>
      </div>
      <label class="fld" style="margin-top:8px">
        <span>${esc(t('cust.field.contactEmail'))}</span>
        <input type="email" id="s_cemail" value="${esc(crm.contact_email || '')}" ${dis}>
      </label>
    </section>

    <section class="ck-drawer-sec">
      <h4>${esc(t('cust.drawer.addressAndDates'))}</h4>
      <label class="fld">
        <span>${esc(t('cust.field.street'))}</span>
        <input id="s_street" value="${esc(crm.address_street || '')}" ${dis}>
      </label>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.zip'))}</span>
          <input id="s_zip" value="${esc(crm.address_zip || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.city'))}</span>
          <input id="s_city" value="${esc(crm.address_city || '')}" ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.state'))}</span>
          <input id="s_state" value="${esc(crm.address_state || '')}" ${dis}>
        </label>
        <div class="row-2">
          <label class="fld">
            <span>${esc(t('cust.field.staffCount'))}</span>
            <input type="number" min="1" id="s_staff" value="${esc(crm.staff_count ?? '')}" ${dis}>
          </label>
          <label class="fld">
            <span>${esc(t('cust.field.locationCount'))}</span>
            <input type="number" min="1" id="s_locs" value="${esc(crm.location_count ?? 1)}" ${dis}>
          </label>
        </div>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.startDate'))}</span>
          <input type="date" id="s_start_date" value="${esc(crm.start_date || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.billingStartDate'))}</span>
          <input type="date" id="s_billing_start" value="${esc(crm.billing_start_date || '')}" ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.trialEndsAt'))}</span>
          <input type="date" id="s_trial_ends" value="${esc(crm.trial_ends_at || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.nextFollowup'))}</span>
          <input type="date" id="s_followup" value="${esc(crm.next_followup_at || '')}" ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('cust.field.avvDate'))}</span>
          <input type="date" id="s_avv_date" value="${esc(crm.avv_signed_at || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('cust.field.itsgDate'))} ${certDays !== null && certDays <= 60 ? `<span class="ck-badge sev-${certDays <= 14 ? 'critical' : 'warn'}">${esc(certDays < 0 ? t('common.expiredDays', { n: Math.abs(certDays) }) : t('common.daysLeft', { n: certDays }))}</span>` : ''}</span>
          <input type="date" id="s_itsg_date" value="${esc(crm.itsg_cert_expires_at || '')}" ${dis}>
        </label>
      </div>
      <label class="chk-inline" style="margin-top:8px">
        <input type="checkbox" id="s_avv_signed" ${crm.avv_signed ? 'checked' : ''} ${dis}>
        <span>${esc(t('cust.field.avvSigned'))}</span>
      </label>
      <label class="fld" style="margin-top:8px">
        <span>${esc(t('cust.field.specialNotes'))}</span>
        <textarea id="s_special_notes" rows="2" ${dis}>${esc(crm.special_notes || '')}</textarea>
      </label>
    </section>

    <section class="ck-drawer-sec">
      <h4>${esc(t('cust.drawer.infra'))}</h4>
      <div class="ck-banner ck-banner-warn" style="margin-bottom:10px">
        ${esc(t('cust.infra.securityNotice'))}
      </div>
      <div class="row-2">
        <label class="fld">
          <span>${esc(t('ob.field.provider'))}</span>
          <input id="inf_provider" value="${esc(infra.provider || '')}" placeholder="Hetzner / IONOS" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('ob.field.hostOrIp'))}</span>
          <input id="inf_host" value="${esc(infra.host_or_ip || '')}" placeholder="10.x.x.x / host" ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('ob.field.sshUser'))}</span>
          <input id="inf_ssh" value="${esc(infra.ssh_user || '')}" placeholder="opsadmin" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('ob.field.vaultRef'))}</span>
          <input id="inf_vault" value="${esc(infra.vault_ref || '')}" placeholder="Bitwarden: ..." ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('ob.field.hardwareSerial'))}</span>
          <input id="inf_serial" value="${esc(infra.hardware_serial || '')}" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('ob.field.trackingNo'))}</span>
          <input id="inf_tracking" value="${esc(infra.tracking_no || '')}" ${dis}>
        </label>
      </div>
      <div class="row-2" style="margin-top:8px">
        <label class="fld">
          <span>${esc(t('ob.field.osInfo'))}</span>
          <input id="inf_os" value="${esc(infra.os_info || '')}" placeholder="Ubuntu 24.04 / Win 11" ${dis}>
        </label>
        <label class="fld">
          <span>${esc(t('ob.field.remoteToolRef'))}</span>
          <input id="inf_remote" value="${esc(infra.remote_tool_ref || '')}" placeholder="Tailscale / RustDesk ID" ${dis}>
        </label>
      </div>
    </section>

    <div class="ck-drawer-bottom-bar">
      ${canEdit ? `<button type="button" class="btn btn-primary" id="dSaveStammdatenBtn">${esc(t('common.save'))}</button>` : ''}
      ${isFounder ? `<button type="button" class="btn btn-danger" id="dDeleteBtn">${esc(t('cust.drawer.deletePractice'))}</button>` : ''}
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
    ${!canEdit ? `<div class="ck-banner ck-banner-info">${esc(t('radar.readOnlyHint'))}</div>` : ''}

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
          <div class="hint" style="margin-top:4px">
            ${progress.nextStep
              ? `${esc(t('ob.nextStep'))}: <strong>${esc(t(progress.nextStep.titleKey))}</strong>`
              : esc(t('ob.allDone'))}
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
          <div class="ob-step status-${esc(status)}" data-ob-step="${esc(step.id)}">
            <div class="ob-step-rail">
              <span class="ob-step-num">${idx + 1}</span>
            </div>
            <div class="ob-step-body">
              <div class="ob-step-head">
                <div>
                  <div class="ob-step-title">
                    <span>${esc(t(step.titleKey))}</span>
                    ${step.optional ? `<span class="ck-badge">${esc(t('ob.optional'))}</span>` : ''}
                  </div>
                  <div class="ob-step-desc">${esc(t(step.descKey))}</div>
                </div>
                <span class="ck-badge ob-status-pill status-${esc(status)}">${esc(t('ob.status.' + status))}</span>
              </div>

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
          </div>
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
          <button type="button" class="btn btn-primary" id="dPwdResetBtn">🔑 ${esc(t('cust.reset.btn'))}</button>
        ` : `<p class="hint" style="margin:0">${esc(t('cust.reset.noTenant'))}</p>`}
      </section>
    `;
  }

  const quotesState = crm?.id ? (drawerQuotesCache.get(crm.id) || { items: [], missing: false }) : { items: [], missing: false };

  return `
    <section class="ck-drawer-sec">
      <h4>${esc(t('cust.sales.quickTitle'))}</h4>
      <div class="ck-drawer-actions" style="flex-wrap:wrap">
        <button type="button" class="btn btn-primary ck-btn-sm" id="dCreateTrialBtn">⚡ ${esc(t('cust.trial.btn'))}</button>
        ${row.tenantId ? `<button type="button" class="btn ck-btn-sm" id="dPwdResetBtn">🔑 ${esc(t('cust.reset.btn'))}</button>` : ''}
        ${row.tenantId ? `<button type="button" class="btn ck-btn-sm" id="dExtendTrialBtn">📅 ${esc(t('cust.extend.btn'))}</button>` : ''}
      </div>
      ${saas ? `
        <div class="ck-kv-grid" style="margin-top:10px">
          <div><span>SaaS Plan</span><strong>${esc(saas.plan || '—')} (${esc(saas.planStatus || '—')})</strong></div>
          <div><span>Trial Ends</span><strong>${saas.trialEndsAt ? esc(fmtDate(saas.trialEndsAt)) : (crm?.trial_ends_at ? esc(fmtDate(crm.trial_ends_at)) : '—')}</strong></div>
        </div>
      ` : crm?.trial_ends_at ? `
        <div class="ck-kv-grid" style="margin-top:10px">
          <div><span>${esc(t('cust.field.trialEndsAt'))}</span><strong>${esc(fmtDate(crm.trial_ends_at))}</strong></div>
        </div>
      ` : ''}
    </section>

    ${row.isLinkedCrm ? `
      <section class="ck-drawer-sec">
        <h4>${esc(t('cust.drawer.billing'))}</h4>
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
          <button type="button" class="btn btn-primary" id="dbSaveBtn">${esc(t('cust.drawer.saveBilling'))}</button>
        </div>
      </section>

      <section class="ck-drawer-sec">
        <div class="quote-sec-head" style="margin-bottom:10px">
          <h4 style="margin:0">${esc(t('q.listTitle'))}</h4>
          <button type="button" class="btn btn-primary ck-btn-sm" id="dNewQuoteBtn">+ ${esc(t('q.newQuoteBtn'))}</button>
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
                            🔗 ${esc(t('q.copyStripeUrl'))}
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
    ` : ''}
  `;
}

function renderTab4KiNotes(row, canSeeKiCosts, month) {
  const crm = row.crm;
  const ki = row.saas?.ki || null;
  return `
    <section class="ck-drawer-sec">
      <h4>${esc(t('cust.drawer.ki', { month }))}</h4>
      ${ki ? `
        <div class="ck-kv-grid">
          <div><span>${esc(t('ki.col.calls'))}</span><strong>${esc(fmtInt(ki.calls))}</strong></div>
          ${canSeeKiCosts ? `<div><span>${esc(t('ki.col.costEur'))}</span><strong>${esc(fmtEur(ki.costEur, 4))}</strong></div>` : ''}
          <div><span>DE Text Tokens</span><strong>${esc(fmtInt(ki.byResource?.['de-text']?.totalTokens))}</strong></div>
          <div><span>Reasoning Tokens</span><strong>${esc(fmtInt(ki.reasoningTokens))}</strong></div>
          <div><span>SE Audio</span><strong>${esc(((Number(ki.audioSeconds) || 0) / 60).toFixed(1))} min</strong></div>
        </div>
        <div id="dKiDetail" style="margin-top:8px"></div>
      ` : `<p class="hint">${esc(t('cust.noKiData'))}</p>`}
    </section>

    ${row.isLinkedCrm ? `
      <section class="ck-drawer-sec">
        <h4>${esc(t('cust.drawer.notes'))}</h4>
        <label class="fld">
          <textarea id="dNotes" rows="5">${esc(crm.notes || '')}</textarea>
        </label>
        <div style="display:flex;gap:8px;margin-top:8px">
          <button type="button" class="btn btn-primary" id="dSaveNotesBtn">${esc(t('cust.drawer.saveNotes'))}</button>
        </div>
      </section>
    ` : ''}
  `;
}

async function renderDrawer(row) {
  const back = $('#ckDrawerBack');
  const body = $('#ckDrawerBody');
  const titleEl = $('#ckDrawerTitle');
  if (!back || !body || !titleEl) return;

  const role = myRole();
  const canEdit = canEditPractice(role);
  const canSeeBilling = role === 'founder' || role === 'sales';
  const canSeeKiCosts = role === 'founder' || role === 'tech';
  const isFounder = role === 'founder';
  const month = currentMonthUtc();
  const crm = row.crm;
  const saas = row.saas;

  const showBillingTab = canSeeBilling || Boolean(row.tenantId);
  if (activeDrawerTab === 'billing' && !showBillingTab) {
    activeDrawerTab = 'stammdaten';
  }

  const showKundenTab = canSeeBilling && Boolean(crm?.id);
  if (activeDrawerTab === 'kundenbereich' && !showKundenTab) activeDrawerTab = 'stammdaten';

  // Bei Bedarf Angebote laden, bevor Tab 3 gerendert wird
  if (activeDrawerTab === 'billing' && canSeeBilling && crm?.id && !drawerQuotesCache.has(crm.id)) {
    await fetchCustomerQuotes(crm.id);
  }

  titleEl.textContent = row.displayName;
  back.hidden = false;
  const verlaufBtn = $('#ckDrawerVerlauf');
  if (verlaufBtn) { verlaufBtn.hidden = !row.crm?.id; verlaufBtn.dataset.id = row.crm?.id || ''; }

  if (!drawerEscHandler) {
    drawerEscHandler = (e) => { if (e.key === 'Escape') closeDrawer(); };
    document.addEventListener('keydown', drawerEscHandler);
  }

  const flowProg = crm ? computeFlowProgress(crm) : null;

  const visibleTabs = [
    { id: 'stammdaten', label: t('cust.tab.stammdaten') },
    { id: 'onboarding', label: `${t('cust.tab.onboarding')}${flowProg ? ` (${flowProg.done}/${flowProg.total})` : ''}` },
    ...(showBillingTab
      ? [{ id: 'billing', label: canSeeBilling ? t('cust.tab.billing') : t('cust.tab.access') }]
      : []),
    ...(showKundenTab ? [{ id: 'kundenbereich', label: t('cust.tab.kundenbereich') }] : []),
    { id: 'ki_notes', label: t('cust.tab.kiNotes') },
  ];

  let tabHtml = '';
  if (activeDrawerTab === 'stammdaten') tabHtml = renderTab1Stammdaten(row, canEdit, isFounder);
  else if (activeDrawerTab === 'onboarding') tabHtml = renderTab2Onboarding(row, canEdit);
  else if (activeDrawerTab === 'billing') tabHtml = renderTab3BillingAndSales(row, role);
  else if (activeDrawerTab === 'kundenbereich') tabHtml = '<div id="dKundenbereich"></div>';
  else tabHtml = renderTab4KiNotes(row, canSeeKiCosts, month);

  body.innerHTML = `
    <div class="ck-drawer-top-badges">
      <span class="ck-badge">${esc(t('cust.fach.' + row.fachbereich))}</span>
      <span class="ck-badge">${esc(t('cust.mode.' + row.deploymentMode))}</span>
      <span class="ck-badge stage-${esc(row.lifecycleStage)}">${esc(t('cust.stage.' + row.lifecycleStage))}</span>
      ${!row.isLinkedCrm ? `<span class="ck-badge sev-warn">${esc(t('cust.unlinkedBadge'))}</span>` : ''}
    </div>

    <div class="drawer-tabs" role="tablist">
      ${visibleTabs.map((tb) => `
        <button type="button" class="drawer-tab ${activeDrawerTab === tb.id ? 'is-active' : ''}" data-drawer-tab="${esc(tb.id)}" role="tab">
          ${esc(tb.label)}
        </button>
      `).join('')}
    </div>

    ${tabHtml}
  `;

  body.querySelectorAll('[data-drawer-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeDrawerTab = btn.getAttribute('data-drawer-tab') || 'stammdaten';
      renderDrawer(row);
    });
  });

  if (activeDrawerTab === 'kundenbereich') { await mountKundenbereich($('#dKundenbereich', body), crm); return; }

  // ── Tab 1 Bindings ───────────────────────────────────────────────────────
  $('#dLinkBtn', body)?.addEventListener('click', () => openPracticeModal(null, saas));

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
      lifecycle_stage: $('#s_stage', body).value,
      fachbereich: $('#s_fach', body).value,
      deployment_mode: $('#s_mode', body).value,
      tenant_id: $('#s_tenant', body).value.trim() || null,
      box_name: $('#s_box', body).value.trim() || null,
      contact_name: $('#s_cname', body).value.trim() || null,
      contact_phone: $('#s_cphone', body).value.trim() || null,
      contact_email: $('#s_cemail', body).value.trim() || null,
      address_street: $('#s_street', body).value.trim() || null,
      address_zip: $('#s_zip', body).value.trim() || null,
      address_city: $('#s_city', body).value.trim() || null,
      address_state: $('#s_state', body).value.trim() || null,
      staff_count: staffRaw ? Math.max(1, Number(staffRaw)) : null,
      location_count: locRaw ? Math.max(1, Number(locRaw)) : 1,
      start_date: $('#s_start_date', body).value || null,
      billing_start_date: $('#s_billing_start', body).value || null,
      trial_ends_at: $('#s_trial_ends', body).value || null,
      next_followup_at: $('#s_followup', body).value || null,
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
    renderCustomers();
  });

  $('#dDeleteBtn', body)?.addEventListener('click', () => {
    confirmDialog(t('cust.drawer.deletePractice'), t('cust.drawer.deleteConfirm'), async () => {
      const { error } = await sb.from('ops_customers').delete().eq('id', crm.id);
      if (error?.code === '23503') { toast(t('cust.deleteLinked'), true); return false; }
      if (error) { fail('Löschen', error); return false; }
      closeDrawer();
      await mountCustomers();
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
    renderDrawer(row);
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
        renderDrawer(row);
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
            renderDrawer(row);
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
        renderDrawer(row);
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
    renderCustomers();
  });

  $('#dNewQuoteBtn', body)?.addEventListener('click', () => {
    openQuoteModal(crm, null, async () => {
      await loadCustomersData();
      if (crm.id) await fetchCustomerQuotes(crm.id);
      renderCustomers();
    });
  });

  body.querySelectorAll('[data-edit-quote]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const qid = btn.getAttribute('data-edit-quote');
      const list = drawerQuotesCache.get(crm.id)?.items || [];
      const found = list.find((q) => q.id === qid);
      if (!found) return;
      openQuoteModal(crm, found, async () => {
        await loadCustomersData();
        if (crm.id) await fetchCustomerQuotes(crm.id);
        renderCustomers();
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

  // ── Tab 4 Bindings ───────────────────────────────────────────────────────
  $('#dSaveNotesBtn', body)?.addEventListener('click', async () => {
    const notes = $('#dNotes', body).value;
    const { error } = await sb.from('ops_customers').update({ notes }).eq('id', crm.id);
    if (error) return fail('Notizen', error);
    crm.notes = notes;
    toast(t('cust.saved'));
  });

  if (activeDrawerTab === 'ki_notes' && row.tenantId && (role === 'founder' || role === 'tech' || role === 'support')) {
    const det = await getKiUsage(month, row.tenantId);
    const detEl = $('#dKiDetail', body);
    if (detEl && det.ok && Array.isArray(det.data?.byTask) && det.data.byTask.length) {
      detEl.innerHTML = `<div class="ck-mini-box">${det.data.byTask.map((tk) => `
        <div class="ck-mini-row">
          <span><code>${esc(tk.task)}</code> (${esc(fmtInt(tk.calls))})</span>
          <strong>${canSeeKiCosts ? esc(fmtEur(tk.costEur, 4)) : esc(fmtInt(tk.totalTokens) + ' tok')}</strong>
        </div>
      `).join('')}</div>`;
    }
  }
}

function renderCustomers() {
  const root = $('#view-customers');
  if (!root) return;

  const role = myRole();
  const canEdit = canEditPractice(role);
  const canSeeBilling = role === 'founder' || role === 'sales';
  const canSeeKiCosts = role === 'founder' || role === 'tech';
  const isFounder = role === 'founder';
  const allRows = buildMergedRows();

  resolvePendingCustomer(allRows);

  const q = filterQuery.trim().toLowerCase();
  const filtered = allRows.filter((r) => {
    if (filterFach !== 'all' && r.fachbereich !== filterFach) return false;
    if (filterMode !== 'all' && r.deploymentMode !== filterMode) return false;
    if (filterStage !== 'all' && r.lifecycleStage !== filterStage) return false;
    if (q) {
      const hay = `${r.displayName} ${r.boxName || ''} ${r.tenantId || ''} ${r.crm?.contact_name || ''} ${r.crm?.contact_email || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const unlinked = unlinkedSaasCount();

  let banner = '';
  if (schemaMissing) {
    banner += `<div class="ck-banner ck-banner-warn">${esc(t('common.schemaPending'))}</div>`;
  }
  if (apiStatus && !apiStatus.ok) {
    const msg = apiStatus.reason === 'NOT_CONFIGURED'
      ? t('common.apiNotConfigured')
      : t('common.apiOffline', { reason: apiStatus.reason || 'offline' });
    banner += `<div class="ck-banner ck-banner-info">${esc(msg)}</div>`;
  }

  root.innerHTML = `
    <div class="ck-head">
      <div>
        <h2 class="ck-title">${esc(t('cust.title'))}</h2>
        <p class="ck-sub">${esc(t('cust.subtitle'))}</p>
      </div>
      <div class="ck-head-actions">
        ${isFounder ? `<button class="btn btn-ghost" id="cCatalogBtn">💶 ${esc(t('q.catalogBtn'))}</button>` : ''}
        ${canEdit && unlinked > 0 ? `<button class="btn" id="cSyncBtn">${esc(t('cust.syncBtn', { n: unlinked }))}</button>` : ''}
        ${canEdit ? `<button class="btn btn-primary" id="cNewBtn">${esc(t('cust.newBtn'))}</button>` : ''}
      </div>
    </div>

    ${banner}

    <div class="view-bar">
      <input class="search" id="cSearch" type="search" value="${esc(filterQuery)}" placeholder="${esc(t('cust.searchPh'))}">
      <select class="search f-filter-select" id="cFachFilter" style="max-width:190px">
        <option value="all">${esc(t('cust.filter.fachbereich'))}</option>
        ${FACHBEREICHE.map((f) => `<option value="${f}" ${filterFach === f ? 'selected' : ''}>${esc(t('cust.fach.' + f))}</option>`).join('')}
      </select>
      <select class="search f-filter-select" id="cModeFilter" style="max-width:170px">
        <option value="all">${esc(t('cust.filter.mode'))}</option>
        ${MODES.map((m) => `<option value="${m}" ${filterMode === m ? 'selected' : ''}>${esc(t('cust.mode.' + m))}</option>`).join('')}
      </select>
      <select class="search f-filter-select" id="cStageFilter" style="max-width:170px">
        <option value="all">${esc(t('cust.filter.stage'))}</option>
        ${STAGES.map((s) => `<option value="${s}" ${filterStage === s ? 'selected' : ''}>${esc(t('cust.stage.' + s))}</option>`).join('')}
      </select>
      <div class="spacer"></div>
      <span class="hint">${esc(filtered.length)} / ${esc(allRows.length)}</span>
    </div>

    <div class="ck-table-wrap">
      <table class="ck-table">
        <thead>
          <tr>
            <th>${esc(t('cust.col.practice'))}</th>
            <th>${esc(t('cust.col.fachbereich'))}</th>
            <th>${esc(t('cust.col.mode'))}</th>
            <th>${esc(t('cust.col.stage'))}</th>
            <th>${esc(t('cust.col.compliance'))}</th>
            ${canSeeBilling ? `<th>${esc(t('cust.col.billing'))}</th>` : ''}
            <th>${esc(t('cust.col.ki'))}</th>
          </tr>
        </thead>
        <tbody>
          ${filtered.length === 0
            ? `<tr><td colspan="${canSeeBilling ? 7 : 6}"><p class="empty">${esc(t('cust.empty'))}</p></td></tr>`
            : filtered.map((r) => {
                const avvOk = Boolean(r.crm?.avv_signed || r.saas?.avvAcceptedAt);
                const certDays = daysUntil(r.crm?.itsg_cert_expires_at);
                const bilLabel = paketKurzname(r.billing?.paket) || r.billing?.plan_label || r.saas?.plan || '—';
                const bilStatus = r.billing?.payment_status || r.saas?.planStatus || '';
                const ki = r.saas?.ki;
                return `
                  <tr class="ck-row ${selectedCustomerKey === r.key ? 'is-selected' : ''}" data-cust-key="${esc(r.key)}">
                    <td>
                      <div class="ck-cell-main">${esc(r.displayName)}</div>
                      <div class="ck-cell-sub">
                        ${r.boxName ? `<code>${esc(r.boxName)}</code>` : ''}
                        ${!r.isLinkedCrm ? `<span class="ck-badge sev-warn">${esc(t('cust.unlinkedBadge'))}</span>` : ''}
                      </div>
                    </td>
                    <td>${esc(t('cust.fach.' + r.fachbereich))}</td>
                    <td><span class="ck-badge">${esc(t('cust.mode.' + r.deploymentMode))}</span></td>
                    <td><span class="ck-badge stage-${esc(r.lifecycleStage)}">${esc(t('cust.stage.' + r.lifecycleStage))}</span></td>
                    <td>
                      <span class="ck-badge ${avvOk ? 'sev-ok' : 'sev-warn'}">${esc(avvOk ? t('cust.avvOk') : t('cust.avvMissing'))}</span>
                      ${certDays !== null && certDays <= 60 ? `<span class="ck-badge sev-${certDays <= 14 ? 'critical' : 'warn'}">ITSG ${esc(certDays)}d</span>` : ''}
                    </td>
                    ${canSeeBilling ? `
                      <td>
                        <div>${esc(bilLabel)}</div>
                        ${bilStatus ? `<div class="ck-cell-sub">${esc(bilStatus)}${r.billing?.contract_monthly_eur != null ? ` · ${esc(fmtEur(r.billing.contract_monthly_eur))}` : ''}</div>` : ''}
                      </td>
                    ` : ''}
                    <td>
                      ${ki ? `
                        <div>${esc(fmtInt(ki.calls))} · ${esc(fmtInt(ki.totalTokens))} tok</div>
                        ${canSeeKiCosts ? `<div class="ck-cell-sub">${esc(fmtEur(ki.costEur, 4))}</div>` : ''}
                      ` : '<span class="hint">—</span>'}
                    </td>
                  </tr>
                `;
              }).join('')}
        </tbody>
      </table>
    </div>

    <div class="ck-drawer-back" id="ckDrawerBack" hidden>
      <aside class="ck-drawer ck-drawer-wide" role="dialog" aria-modal="true">
        <header class="ck-drawer-head">
          <h3 id="ckDrawerTitle"></h3>
          <button class="btn btn-sm" id="ckDrawerVerlauf" hidden><svg class="i i-sm"><use href="#i-chat"/></svg>${esc(t('crm.sec.timeline'))}</button>
          <button class="btn btn-ghost btn-icon" id="ckDrawerClose" aria-label="${esc(t('common.close'))}"><svg class="i"><use href="#i-x"/></svg></button>
        </header>
        <div class="ck-drawer-body" id="ckDrawerBody"></div>
      </aside>
    </div>
  `;

  $('#cCatalogBtn', root)?.addEventListener('click', () => openPriceCatalogModal());
  $('#ckDrawerVerlauf', root)?.addEventListener('click', async (e) => {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    closeDrawer();
    const crm = await import('./crm.js?v=20261204b');
    crm.openLeadDrawer(id);
  });
  $('#cNewBtn', root)?.addEventListener('click', () => openPracticeModal(null));
  $('#cSyncBtn', root)?.addEventListener('click', syncUnlinkedSaas);
  $('#cSearch', root)?.addEventListener('input', (e) => { filterQuery = e.target.value; renderCustomers(); });
  $('#cFachFilter', root)?.addEventListener('change', (e) => { filterFach = e.target.value; renderCustomers(); });
  $('#cModeFilter', root)?.addEventListener('change', (e) => { filterMode = e.target.value; renderCustomers(); });
  $('#cStageFilter', root)?.addEventListener('change', (e) => { filterStage = e.target.value; renderCustomers(); });

  $('#ckDrawerClose', root)?.addEventListener('click', closeDrawer);
  $('#ckDrawerBack', root)?.addEventListener('click', (e) => {
    if (e.target.id === 'ckDrawerBack') closeDrawer();
  });

  root.querySelectorAll('tr[data-cust-key]').forEach((tr) => {
    tr.addEventListener('click', () => {
      const key = tr.getAttribute('data-cust-key');
      const found = allRows.find((r) => r.key === key);
      if (found) {
        selectedCustomerKey = key;
        stepGateErrors.clear();
        renderDrawer(found);
      }
    });
  });

  if (selectedCustomerKey) {
    const found = allRows.find((r) => r.key === selectedCustomerKey);
    if (found) renderDrawer(found);
    else closeDrawer();
  }
}

export async function mountCustomers() {
  if (!unsubLang) {
    unsubLang = onLangChange(() => {
      const el = $('#view-customers');
      if (el && !el.hidden) renderCustomers();
    });
  }
  window.__praxuraOpenNewPractice = () => {
    if (canEditPractice()) openPracticeModal(null);
  };
  window.__praxuraOpenCustomer = openCustomerById;

  const root = $('#view-customers');
  if (root && crmRows.length === 0 && !apiStatus) {
    root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  }
  await loadCustomersData();
  renderCustomers();
}
