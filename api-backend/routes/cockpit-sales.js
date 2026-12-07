/**
 * Praxura Cockpit — Sales, Angebotskalkulator, Provisioning & Stripe-Checkout (`/api/cockpit/sales/*`)
 *
 * Läuft ausschließlich im SaaS-Backend (über `cockpit.js`, nur wenn `!istKutu()`).
 * Fail-Closed: Stripe-Links und SMTP-Versand prüfen ihre Konfiguration strikt.
 *
 * DSGVO / G1 / G2:
 * - KEINE Patientendaten (PHI).
 * - NIEMALS `demo_bookings.reschedule_token` oder `google_event_id` ausgeben.
 * - NIEMALS Passwörter generieren, speichern oder versenden (nur Einmal-Recovery-Links).
 */

import express, { Router } from 'express';
import { createSMTPTransport, getMailFrom } from '../lib/mail.js';
import { renderePraxuraMail, baueMailOptionen } from '../lib/mail-vorlage.js';

/** Status, aus denen ein Konto per Cockpit in die Testphase verlängert werden darf. */
const TRIAL_VERLAENGERBAR = new Set(['trial', 'expired', 'pending']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

const STRIPE_API_BASE = 'https://api.stripe.com/v1';
const STRIPE_TIMEOUT_MS = 15_000;

const FACHBEREICH_TO_SECTOR = Object.freeze({
  physiotherapie: 'physiotherapy',
  podologie: 'podologie',
  ergotherapie: 'ergotherapy',
  logopaedie: 'logopaedie',
  interdisziplinaer: 'praxis',
});

/** @param {number} n */
function round2(n) {
  return Math.round((Number(n) + 1e-12) * 100) / 100;
}

/** @param {unknown} v */
function clampNonNeg(v) {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** @param {unknown} v */
function clampPct(v) {
  return Math.min(100, clampNonNeg(v));
}

/**
 * Berechnet Angebots summen (Netto, USt, Brutto, Aktionsphase, Jahr 1) deterministisch.
 *
 * @param {object} [params]
 * @param {Array<{ code?: string, name?: string, type?: 'monthly' | 'onetime', qty?: number, unit_eur?: number }>} [params.items]
 * @param {'monthly' | 'annual'} [params.billingCycle]
 * @param {number} [params.annualDiscountPct]
 * @param {number} [params.promoDiscountPct]
 * @param {number} [params.promoDiscountMonths]
 * @param {number} [params.customDiscountPct]
 * @param {number} [params.customDiscountEur]
 * @param {'kleinunternehmer_19' | 'ust_19'} [params.vatMode]
 */
export function berechneAngebot({
  items = [],
  billingCycle = 'monthly',
  annualDiscountPct = 10,
  promoDiscountPct = 0,
  promoDiscountMonths = 0,
  customDiscountPct = 0,
  customDiscountEur = 0,
  vatMode = 'kleinunternehmer_19',
} = {}) {
  const cycle = billingCycle === 'annual' ? 'annual' : 'monthly';
  const vat = vatMode === 'ust_19' ? 'ust_19' : 'kleinunternehmer_19';
  const annualPct = clampPct(annualDiscountPct);
  const promoPct = clampPct(promoDiscountPct);
  const promoMonths = Math.min(36, Math.max(0, Math.floor(clampNonNeg(promoDiscountMonths))));
  const customPct = clampPct(customDiscountPct);
  const customEur = clampNonNeg(customDiscountEur);

  let rawMonthlyBase = 0;
  let rawOnetimeBase = 0;

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    const qty = clampNonNeg(item.qty);
    const unitEur = clampNonNeg(item.unit_eur);
    const lineSum = qty * unitEur;
    if (item.type === 'monthly') {
      rawMonthlyBase += lineSum;
    } else if (item.type === 'onetime') {
      rawOnetimeBase += lineSum;
    }
  }

  const monthlyBase = round2(rawMonthlyBase);
  const onetimeBase = round2(rawOnetimeBase);

  const afterCustom = Math.max(0, monthlyBase * (1 - customPct / 100) - customEur);
  const effectiveMonthly = cycle === 'annual'
    ? afterCustom * (1 - annualPct / 100)
    : afterCustom;

  const promoActive = promoMonths > 0 && promoPct > 0;
  const promoMonthly = promoActive
    ? effectiveMonthly * (1 - promoPct / 100)
    : effectiveMonthly;

  const promoMonthsYear1 = promoActive ? Math.min(promoMonths, 12) : 0;
  const regularMonthsYear1 = 12 - promoMonthsYear1;

  const firstRecurringNet = cycle === 'annual'
    ? (promoMonthsYear1 * promoMonthly + regularMonthsYear1 * effectiveMonthly)
    : (promoActive ? promoMonthly : effectiveMonthly);

  const firstInvoiceNet = round2(firstRecurringNet + onetimeBase);
  const vatRate = vat === 'ust_19' ? 0.19 : 0;
  const firstInvoiceVat = round2(firstInvoiceNet * vatRate);
  const firstInvoiceBrutto = round2(firstInvoiceNet + firstInvoiceVat);

  const year1RecurringNet = promoMonthsYear1 * promoMonthly + regularMonthsYear1 * effectiveMonthly;
  const year1TotalNet = round2(year1RecurringNet + onetimeBase);
  const year1TotalVat = round2(year1TotalNet * vatRate);
  const year1TotalBrutto = round2(year1TotalNet + year1TotalVat);

  return {
    billingCycle: cycle,
    vatMode: vat,
    monthlyBase,
    onetimeBase,
    afterCustom: round2(afterCustom),
    afterCustomMonthly: round2(afterCustom),
    annualDiscountPct: cycle === 'annual' ? round2(annualPct) : 0,
    effectiveMonthly: round2(effectiveMonthly),
    promoActive,
    promoDiscountPct: promoActive ? round2(promoPct) : 0,
    promoMonths: promoActive ? promoMonths : 0,
    promoDiscountMonths: promoActive ? promoMonths : 0,
    promoMonthly: round2(promoMonthly),
    firstRecurringNet: round2(firstRecurringNet),
    firstInvoiceNet,
    vatRate,
    firstInvoiceVat,
    firstInvoiceBrutto,
    year1TotalNet,
    year1TotalVat,
    year1TotalBrutto,
  };
}

/** @param {unknown} value @param {number} maxLen */
function cleanText(value, maxLen = 200) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen);
}

/** @param {unknown} raw */
function parseEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (!email || email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

/** @param {unknown} raw */
function isValidIsoDate(raw) {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

/** @param {number} offsetDays */
function utcDateOffset(offsetDays) {
  const dt = new Date(Date.now() + offsetDays * 24 * 60 * 60 * 1000);
  return dt.toISOString().slice(0, 10);
}

/**
 * Validiert eine Basis-URL (`SITE_URL` / `NEXT_PUBLIC_URL` / `APP_BASE_URL`).
 * In Produktion ausschließlich `https://`; `http://localhost|127.0.0.1|[::1]` nur außerhalb Produktion.
 *
 * @param {unknown} rawUrl
 * @param {Record<string, string | undefined>} [env]
 * @returns {string | null}
 */
function parseSafeHttpUrl(rawUrl, env = {}) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let u;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }

  if (u.username || u.password || u.search || u.hash) return null;

  const isProd = env?.NODE_ENV === 'production';
  const host = u.hostname.toLowerCase();
  const isHttps = u.protocol === 'https:';
  const isLocalHttp = !isProd && u.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1' || host === '[::1]');

  if (!isHttps && !isLocalHttp) return null;

  const cleanPath = u.pathname.replace(/\/+$/, '');
  return `${u.origin}${cleanPath}`;
}

/** @param {Record<string, string | undefined>} env @param {string} suffix */
function resolveAppRedirectUrl(env, suffix) {
  const base = parseSafeHttpUrl(env?.SITE_URL || env?.NEXT_PUBLIC_URL || env?.APP_BASE_URL, env);
  return base ? `${base}${suffix}` : null;
}

/**
 * Formatiert Euro-Betrag im deutschen Format (`149,00 €`).
 * @param {number} n
 */
function fmtEur(n) {
  return `${round2(n).toFixed(2).replace('.', ',')} €`;
}

/**
 * Flacht verschachtelte Parameter für Stripe `application/x-www-form-urlencoded` ab.
 * @param {Record<string, any>} obj
 * @param {string} [prefix]
 * @param {Record<string, string>} [out]
 */
function flattenStripeParams(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item && typeof item === 'object') {
          flattenStripeParams(item, `${key}[${i}]`, out);
        } else if (item !== null && item !== undefined) {
          out[`${key}[${i}]`] = String(item);
        }
      });
    } else if (typeof v === 'object') {
      flattenStripeParams(v, key, out);
    } else {
      out[key] = String(v);
    }
  }
  return out;
}

/**
 * Sendet einen form-urlencoded POST an die Stripe REST API (ohne Redirects, 15s Timeout).
 * @param {string} path
 * @param {Record<string, any>} params
 * @param {{ stripeKey: string, fetchImpl: typeof globalThis.fetch }} opts
 */
async function stripePost(path, params, { stripeKey, fetchImpl }) {
  const body = new URLSearchParams(flattenStripeParams(params)).toString();
  const res = await fetchImpl(`${STRIPE_API_BASE}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
    redirect: 'error',
    signal: AbortSignal.timeout(STRIPE_TIMEOUT_MS),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  return { ok: res.ok, status: res.status, data };
}

/**
 * Prüft, ob SMTP oder ein injizierter `mailSender` verfügbar ist.
 * @param {{ mailSender?: any, env?: Record<string, string | undefined> }} opts
 */
function isMailAvailable({ mailSender, env }) {
  if (typeof mailSender === 'function') return true;
  if (mailSender && typeof mailSender.sendMail === 'function') return true;
  return Boolean(env?.SMTP_HOST && String(env.SMTP_HOST).trim());
}

/**
 * Sendet eine Mail über `mailSender` oder Env-SMTP (`createSMTPTransport`).
 * @param {{ mailSender?: any, env: Record<string, string | undefined>, mailOptions: any }} opts
 */
async function dispatchMail({ mailSender, env, mailOptions }) {
  if (typeof mailSender === 'function') {
    await mailSender(mailOptions);
    return true;
  }
  if (mailSender && typeof mailSender.sendMail === 'function') {
    await mailSender.sendMail(mailOptions);
    return true;
  }
  if (!env?.SMTP_HOST || !String(env.SMTP_HOST).trim()) {
    return false;
  }
  const port = Number(env.SMTP_PORT) || 587;
  const transport = createSMTPTransport({
    host: env.SMTP_HOST,
    port,
    secure: port === 465,
    user: env.SMTP_USER,
    pass: env.SMTP_PASS,
    requireTLS: true,
  });
  await transport.sendMail(mailOptions);
  return true;
}

/** @param {Record<string, string | undefined>} env */
function resolveFromAddress(env) {
  const custom = cleanText(env?.SALES_FROM_EMAIL || env?.SMTP_FROM, 160);
  if (custom && EMAIL_RE.test(custom)) {
    return `"Praxura" <${custom.replace(/[\r\n<>"]/g, '')}>`;
  }
  return getMailFrom('Praxura');
}

/** @param {string} fullName */
function splitContactName(fullName) {
  const clean = cleanText(fullName, 120);
  if (!clean) return { firstName: '', lastName: '' };
  const idx = clean.indexOf(' ');
  if (idx === -1) return { firstName: clean, lastName: '' };
  return {
    firstName: clean.slice(0, idx).trim(),
    lastName: clean.slice(idx + 1).trim(),
  };
}

/**
 * Erstellt den Express-Router für `/api/cockpit/sales`.
 *
 * @param {object} opts
 * @param {any} opts.supabase Produkt-Supabase-Client (service_role)
 * @param {any | (() => any)} [opts.opsSupabase] Ops-Supabase-Client oder Getter
 * @param {(() => any) | null} [opts.getOpsSupabase] Ops-Supabase-Getter (cockpit.js)
 * @param {(roles: string[]) => import('express').RequestHandler} opts.requireCockpitRole
 * @param {Record<string, string | undefined>} [opts.env]
 * @param {typeof globalThis.fetch} [opts.fetchImpl]
 * @param {any} [opts.mailSender]
 */
export function createCockpitSalesRouter({
  supabase,
  opsSupabase = null,
  getOpsSupabase = null,
  requireCockpitRole,
  env = process.env,
  fetchImpl = globalThis.fetch,
  mailSender = null,
} = {}) {
  if (typeof requireCockpitRole !== 'function') {
    throw new TypeError('requireCockpitRole ist Pflicht');
  }

  const resolveOps = () => {
    if (typeof getOpsSupabase === 'function') return getOpsSupabase();
    return typeof opsSupabase === 'function' ? opsSupabase() : opsSupabase;
  };

  const router = Router();
  router.use(express.json({ limit: '64kb' }));

  const authAll = requireCockpitRole(['founder', 'sales', 'tech', 'support']);
  const authSales = requireCockpitRole(['founder', 'sales']);
  // Passwort-Reset: Der Link erlaubt die Übernahme eines Kontos (auch eines Praxis-Inhabers). Deshalb nur
  // founder und support; sales und tech nie (guvenlik 07.12.2026, N1).
  const authReset = requireCockpitRole(['founder', 'support']);

  // ── GET /api/cockpit/sales/demo-bookings?from=YYYY-MM-DD&to=YYYY-MM-DD ────
  router.get('/demo-bookings', authAll, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!supabase) {
        return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      }

      const rawFrom = typeof req.query?.from === 'string' ? req.query.from.trim() : '';
      const rawTo = typeof req.query?.to === 'string' ? req.query.to.trim() : '';

      if (rawFrom && !isValidIsoDate(rawFrom)) {
        return res.status(400).json({ error: 'INVALID_DATE_RANGE' });
      }
      if (rawTo && !isValidIsoDate(rawTo)) {
        return res.status(400).json({ error: 'INVALID_DATE_RANGE' });
      }

      const fromDate = rawFrom || utcDateOffset(-14);
      const toDate = rawTo || utcDateOffset(90);

      if (fromDate > toDate) {
        return res.status(400).json({ error: 'INVALID_DATE_RANGE' });
      }

      const { data, error } = await supabase
        .from('demo_bookings')
        .select('id, name, email, company, message, booking_date, booking_time, created_at, status')
        .gte('booking_date', fromDate)
        .lte('booking_date', toDate)
        .order('booking_date', { ascending: true })
        .order('booking_time', { ascending: true })
        .limit(200);

      if (error) {
        console.error('[cockpit/sales/demo-bookings] query failed:', error.code || error.message);
        return res.status(500).json({ error: 'DEMO_BOOKINGS_QUERY_FAILED' });
      }

      // Defense-in-depth: NIEMALS reschedule_token oder google_event_id durchlassen
      const bookings = (Array.isArray(data) ? data : []).map((row) => ({
        id: row.id,
        name: row.name,
        email: row.email,
        company: row.company ?? null,
        message: row.message ?? null,
        booking_date: row.booking_date,
        booking_time: row.booking_time,
        created_at: row.created_at ?? null,
        status: row.status,
      }));

      return res.json({ ok: true, from: fromDate, to: toDate, bookings });
    } catch (err) {
      console.error('[cockpit/sales/demo-bookings] error:', err?.message || err);
      return res.status(500).json({ error: 'DEMO_BOOKINGS_QUERY_FAILED' });
    }
  });

  // ── POST /api/cockpit/sales/trial-account ─────────────────────────────────
  router.post('/trial-account', authSales, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!supabase) {
        return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      }

      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const email = parseEmail(body.email);
      if (!email) {
        return res.status(400).json({ error: 'INVALID_EMAIL' });
      }

      const practiceName = cleanText(body.practiceName, 120);
      if (!practiceName) {
        return res.status(400).json({ error: 'INVALID_PRACTICE_NAME' });
      }

      const rawFachbereich = typeof body.fachbereich === 'string' ? body.fachbereich.trim().toLowerCase() : '';
      const sector = Object.hasOwn(FACHBEREICH_TO_SECTOR, rawFachbereich)
        ? FACHBEREICH_TO_SECTOR[/** @type {keyof typeof FACHBEREICH_TO_SECTOR} */ (rawFachbereich)]
        : null;
      if (!sector) {
        return res.status(400).json({ error: 'INVALID_FACHBEREICH' });
      }

      let trialDays = 14;
      if (body.trialDays !== undefined && body.trialDays !== null && body.trialDays !== '') {
        const n = Number(body.trialDays);
        if (!Number.isInteger(n) || n < 1 || n > 90) {
          return res.status(400).json({ error: 'INVALID_TRIAL_DAYS' });
        }
        trialDays = n;
      }

      const contactName = cleanText(body.contactName, 120);
      const rawCustomerId = typeof body.customerId === 'string' ? body.customerId.trim() : '';
      if (rawCustomerId && !UUID_RE.test(rawCustomerId)) {
        return res.status(400).json({ error: 'INVALID_CUSTOMER_ID' });
      }
      const customerId = rawCustomerId || null;
      const sendEmail = body.sendEmail !== false;

      const trialEnd = new Date(Date.now() + trialDays * 24 * 60 * 60 * 1000);
      const trialIso = trialEnd.toISOString();
      const trialDateStr = trialIso.slice(0, 10);

      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email,
        email_confirm: true,
        user_metadata: {
          full_name: contactName || practiceName,
          role: 'owner',
        },
      });

      if (createErr) {
        const msg = String(createErr.message || '');
        const isDuplicate = createErr.status === 422
          || createErr.code === 'email_exists'
          || /already\s*(been\s*)?registered|already\s*exists|duplicate/i.test(msg);
        if (isDuplicate) {
          return res.status(409).json({ error: 'EMAIL_ALREADY_EXISTS' });
        }
        console.error('[cockpit/sales/trial-account] createUser failed:', createErr.code || msg);
        return res.status(500).json({ error: 'TRIAL_ACCOUNT_CREATE_FAILED' });
      }

      const userId = created?.user?.id;
      if (!userId) {
        return res.status(500).json({ error: 'TRIAL_ACCOUNT_CREATE_FAILED' });
      }

      const { firstName, lastName } = splitContactName(contactName);
      const { error: profErr } = await supabase
        .from('profiles')
        .upsert({
          id: userId,
          email,
          business_name: practiceName,
          role: 'owner',
          plan: 'professional',
          plan_status: 'trial',
          trial_ends_at: trialIso,
          sector,
          is_active: true,
          ...(firstName ? { owner_first_name: firstName } : {}),
          ...(lastName ? { owner_last_name: lastName } : {}),
        }, { onConflict: 'id' });

      if (profErr) {
        console.error('[cockpit/sales/trial-account] profiles upsert failed:', profErr.code || profErr.message);
        await supabase.auth.admin.deleteUser(userId).catch(() => {});
        return res.status(500).json({ error: 'TRIAL_PROFILE_UPSERT_FAILED' });
      }

      const { error: bizErr } = await supabase
        .from('businesses')
        .insert({
          owner_id: userId,
          business_name: practiceName,
          sector,
          email,
          is_default: true,
        });

      if (bizErr) {
        console.error('[cockpit/sales/trial-account] businesses insert failed:', bizErr.code || bizErr.message);
        await supabase.auth.admin.deleteUser(userId).catch(() => {});
        return res.status(500).json({ error: 'TRIAL_BUSINESS_CREATE_FAILED' });
      }

      let setupLink = null;
      try {
        const redirectTo = resolveAppRedirectUrl(env, '/login.html');
        const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
          type: 'recovery',
          email,
          ...(redirectTo ? { options: { redirectTo } } : {}),
        });
        if (!linkErr) {
          setupLink = linkData?.properties?.action_link || null;
        }
      } catch (linkEx) {
        console.warn('[cockpit/sales/trial-account] generateLink warning:', linkEx?.message || linkEx);
      }

      const ops = resolveOps();
      if (customerId && ops) {
        try {
          await ops
            .from('ops_customers')
            .update({ tenant_id: userId, trial_ends_at: trialDateStr })
            .eq('id', customerId);
        } catch (opsEx) {
          console.warn('[cockpit/sales/trial-account] ops_customers link warning:', opsEx?.message || opsEx);
        }
      }

      let emailSent = false;
      if (sendEmail && setupLink && isMailAvailable({ mailSender, env })) {
        try {
          const from = resolveFromAddress(env);
          const rendered = renderePraxuraMail({
            praxis: 'Praxura',
            titel: 'Ihr Testzugang ist bereit',
            anrede: contactName ? `Guten Tag ${contactName},` : 'Guten Tag,',
            absaetze: [
              `Ihr Testzugang für „${practiceName}“ wurde eingerichtet und ist ${trialDays} Tage (bis ${trialDateStr}) aktiv.`,
              'Über den folgenden Einmal-Link legen Sie Ihr persönliches Passwort fest und starten direkt in Praxura.',
            ],
            boxZeilen: [
              { label: 'Praxis', wert: practiceName },
              { label: 'Login-E-Mail', wert: email },
              { label: 'Testzeitraum bis', wert: trialDateStr },
            ],
            aktionen: [
              { label: 'Passwort festlegen & anmelden', href: setupLink, stil: 'primary' },
            ],
            hinweis: 'Aus Sicherheitsgründen ist dieser Link zeitlich begrenzt und nur einmal gültig.',
          });
          const mailOptions = baueMailOptionen({
            from,
            to: email,
            subject: `Ihr Praxura-Testzugang für ${practiceName}`,
            html: rendered.html,
            text: rendered.text,
          });
          emailSent = await dispatchMail({ mailSender, env, mailOptions });
        } catch (mailErr) {
          console.warn('[cockpit/sales/trial-account] mail warning:', mailErr?.code || mailErr?.message);
          emailSent = false;
        }
      }

      return res.status(201).json({
        ok: true,
        tenantId: userId,
        email,
        trialEndsAt: trialDateStr,
        setupLink,
        emailSent,
      });
    } catch (err) {
      console.error('[cockpit/sales/trial-account] error:', err?.message || err);
      return res.status(500).json({ error: 'TRIAL_ACCOUNT_CREATE_FAILED' });
    }
  });

  // ── POST /api/cockpit/sales/password-reset ────────────────────────────────
  router.post('/password-reset', authReset, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!supabase) {
        return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      }

      const email = parseEmail(req.body?.email);
      if (!email) {
        return res.status(400).json({ error: 'INVALID_EMAIL' });
      }

      const redirectTo = resolveAppRedirectUrl(env, '/login.html');
      const { data: linkData, error: linkErr } = await supabase.auth.admin.generateLink({
        type: 'recovery',
        email,
        ...(redirectTo ? { options: { redirectTo } } : {}),
      });

      if (linkErr) {
        const msg = String(linkErr.message || '');
        const isNotFound = linkErr.status === 404
          || linkErr.code === 'user_not_found'
          || /user\s*not\s*found|not\s*found|no\s*user/i.test(msg);
        if (isNotFound) {
          return res.status(404).json({ error: 'USER_NOT_FOUND' });
        }
        console.error('[cockpit/sales/password-reset] generateLink failed:', linkErr.code || msg);
        return res.status(500).json({ error: 'PASSWORD_RESET_LINK_FAILED' });
      }

      const resetLink = linkData?.properties?.action_link || null;
      if (!resetLink) {
        return res.status(500).json({ error: 'PASSWORD_RESET_LINK_FAILED' });
      }

      let emailSent = false;
      if (isMailAvailable({ mailSender, env })) {
        try {
          const from = resolveFromAddress(env);
          const rendered = renderePraxuraMail({
            praxis: 'Praxura',
            titel: 'Neues Passwort für Ihren Praxura-Zugang festlegen',
            anrede: 'Guten Tag,',
            absaetze: [
              'über unser Support-Team wurde ein Einmal-Link zum Zurücksetzen Ihres Praxura-Passworts angefordert.',
              'Klicken Sie auf die Schaltfläche, um ein neues Passwort zu vergeben.',
            ],
            aktionen: [
              { label: 'Passwort neu festlegen', href: resetLink, stil: 'primary' },
            ],
            hinweis: 'Dieser Link ist aus Sicherheitsgründen zeitlich begrenzt und nur einmalig verwendbar.',
          });
          const mailOptions = baueMailOptionen({
            from,
            to: email,
            subject: 'Praxura: Passwort neu festlegen',
            html: rendered.html,
            text: rendered.text,
          });
          emailSent = await dispatchMail({ mailSender, env, mailOptions });
        } catch (mailErr) {
          console.warn('[cockpit/sales/password-reset] mail warning:', mailErr?.code || mailErr?.message);
          emailSent = false;
        }
      }

      // Der Einmal-Link ist ein Zugang zum Konto: Er geht per Mail an die Adresse des Kontos. Nur der founder
      // bekommt ihn ersatzweise in der Antwort, wenn kein Mailversand möglich ist; support nie (N1).
      const linkSichtbar = !emailSent && req.cockpitUser?.role === 'founder';
      console.warn('[cockpit/sales/password-reset] audit', JSON.stringify({
        ops_member: req.cockpitUser?.id || null,
        rolle: req.cockpitUser?.role || null,
        email_gesendet: emailSent,
        link_in_antwort: linkSichtbar,
      }));
      return res.json({
        ok: true,
        emailSent,
        resetLink: linkSichtbar ? resetLink : null,
        ...(!emailSent && !linkSichtbar ? { hinweis: 'Mailversand nicht verfügbar. Bitte den founder bitten.' } : {}),
      });
    } catch (err) {
      console.error('[cockpit/sales/password-reset] error:', err?.message || err);
      return res.status(500).json({ error: 'PASSWORD_RESET_LINK_FAILED' });
    }
  });

  // ── POST /api/cockpit/sales/trial-extend ──────────────────────────────────
  router.post('/trial-extend', authSales, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      if (!supabase) {
        return res.status(503).json({ error: 'COCKPIT_PRODUCT_DB_NOT_CONFIGURED' });
      }

      const tenantId = typeof req.body?.tenantId === 'string' ? req.body.tenantId.trim() : '';
      if (!UUID_RE.test(tenantId)) {
        return res.status(400).json({ error: 'INVALID_TENANT_ID' });
      }

      const trialEndsAt = typeof req.body?.trialEndsAt === 'string' ? req.body.trialEndsAt.trim() : '';
      if (!isValidIsoDate(trialEndsAt)) {
        return res.status(400).json({ error: 'INVALID_TRIAL_DATE' });
      }

      // Grenzen: heute bis heute + 90 Tage (N2, guvenlik 07.12.2026).
      if (trialEndsAt < utcDateOffset(0) || trialEndsAt > utcDateOffset(90)) {
        return res.status(400).json({ error: 'INVALID_TRIAL_DATE' });
      }

      // Nur Konten in der Testphase (oder abgelaufen/ausstehend) dürfen verlängert werden. Gelöschte, gekündigte
      // und zahlende Konten setzt dieser Weg nie auf 'trial' zurück.
      const { data: aktuell, error: aktuellErr } = await supabase
        .from('profiles')
        .select('id, plan_status')
        .eq('id', tenantId)
        .eq('role', 'owner');
      if (aktuellErr) {
        console.error('[cockpit/sales/trial-extend] lookup failed:', aktuellErr.code || aktuellErr.message);
        return res.status(500).json({ error: 'TRIAL_EXTEND_FAILED' });
      }
      if (!Array.isArray(aktuell) || aktuell.length === 0) {
        return res.status(404).json({ error: 'TENANT_NOT_FOUND' });
      }
      if (!TRIAL_VERLAENGERBAR.has(String(aktuell[0].plan_status))) {
        return res.status(409).json({ error: 'TENANT_NOT_IN_TRIAL' });
      }

      const trialIso = `${trialEndsAt}T23:59:59.999Z`;
      const { data: updated, error: profErr } = await supabase
        .from('profiles')
        .update({ trial_ends_at: trialIso, plan_status: 'trial' })
        .eq('id', tenantId)
        .eq('role', 'owner')
        .select('id, trial_ends_at, plan_status');

      if (profErr) {
        console.error('[cockpit/sales/trial-extend] update failed:', profErr.code || profErr.message);
        return res.status(500).json({ error: 'TRIAL_EXTEND_FAILED' });
      }

      if (!Array.isArray(updated) || updated.length === 0) {
        return res.status(404).json({ error: 'TENANT_NOT_FOUND' });
      }

      const ops = resolveOps();
      if (ops) {
        try {
          await ops
            .from('ops_customers')
            .update({ trial_ends_at: trialEndsAt })
            .eq('tenant_id', tenantId);
        } catch (opsEx) {
          console.warn('[cockpit/sales/trial-extend] ops_customers sync warning:', opsEx?.message || opsEx);
        }
      }

      return res.json({ ok: true, tenantId, trialEndsAt });
    } catch (err) {
      console.error('[cockpit/sales/trial-extend] error:', err?.message || err);
      return res.status(500).json({ error: 'TRIAL_EXTEND_FAILED' });
    }
  });

  // ── POST /api/cockpit/sales/quotes/:id/stripe-link ────────────────────────
  router.post('/quotes/:id/stripe-link', authSales, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const quoteId = String(req.params?.id || '').trim();
      if (!UUID_RE.test(quoteId)) {
        return res.status(400).json({ error: 'INVALID_QUOTE_ID' });
      }

      const stripeKey = typeof env?.STRIPE_SECRET_KEY === 'string' ? env.STRIPE_SECRET_KEY.trim() : '';
      if (!stripeKey) {
        return res.status(503).json({ error: 'STRIPE_NOT_CONFIGURED' });
      }

      const siteUrl = parseSafeHttpUrl(env?.SITE_URL || env?.NEXT_PUBLIC_URL || env?.APP_BASE_URL, env);
      if (!siteUrl) {
        return res.status(503).json({ error: 'SITE_URL_NOT_CONFIGURED' });
      }

      const ops = resolveOps();
      if (!ops) {
        return res.status(503).json({ error: 'OPS_DB_NOT_CONFIGURED' });
      }

      const { data: quote, error: qErr } = await ops
        .from('ops_customer_quotes')
        .select('*')
        .eq('id', quoteId)
        .maybeSingle();

      if (qErr) {
        console.error('[cockpit/sales/stripe-link] quote lookup failed:', qErr.code || qErr.message);
        return res.status(500).json({ error: 'QUOTE_LOOKUP_FAILED' });
      }
      if (!quote) {
        return res.status(404).json({ error: 'QUOTE_NOT_FOUND' });
      }

      const { data: customer, error: cErr } = await ops
        .from('ops_customers')
        .select('id, display_name, contact_email')
        .eq('id', quote.customer_id)
        .maybeSingle();

      if (cErr) {
        console.error('[cockpit/sales/stripe-link] customer lookup failed:', cErr.code || cErr.message);
        return res.status(500).json({ error: 'CUSTOMER_LOOKUP_FAILED' });
      }
      if (!customer) {
        return res.status(404).json({ error: 'CUSTOMER_NOT_FOUND' });
      }

      const items = Array.isArray(quote.items) ? quote.items : [];
      const calc = berechneAngebot({
        items,
        billingCycle: quote.billing_cycle,
        annualDiscountPct: quote.annual_discount_pct,
        promoDiscountPct: quote.promo_discount_pct,
        promoDiscountMonths: quote.promo_discount_months,
        customDiscountPct: quote.custom_discount_pct,
        customDiscountEur: quote.custom_discount_eur,
        vatMode: quote.vat_mode,
      });

      const vatFactor = 1 + calc.vatRate;
      /** @type {any[]} */
      const lineItems = [];

      if (calc.effectiveMonthly > 0) {
        const monthlyNames = items
          .filter((it) => it && it.type === 'monthly' && clampNonNeg(it.qty) > 0 && clampNonNeg(it.unit_eur) > 0)
          .map((it) => cleanText(it.name || it.code, 50))
          .filter(Boolean)
          .join(' + ');

        const recurringCents = calc.billingCycle === 'annual'
          ? Math.round(calc.effectiveMonthly * 12 * vatFactor * 100)
          : Math.round(calc.effectiveMonthly * vatFactor * 100);

        if (recurringCents > 0) {
          lineItems.push({
            price_data: {
              currency: 'eur',
              product_data: {
                name: (monthlyNames || `Praxura Lizenz (${calc.billingCycle === 'annual' ? 'Jährlich' : 'Monatlich'})`).slice(0, 120),
              },
              recurring: {
                interval: calc.billingCycle === 'annual' ? 'year' : 'month',
              },
              unit_amount: recurringCents,
            },
            quantity: 1,
          });
        }
      }

      for (const item of items) {
        if (!item || item.type !== 'onetime') continue;
        const qty = clampNonNeg(item.qty);
        const unitEur = clampNonNeg(item.unit_eur);
        if (qty <= 0 || unitEur <= 0) continue;

        if (Number.isInteger(qty)) {
          const unitCents = Math.round(unitEur * vatFactor * 100);
          if (unitCents > 0) {
            lineItems.push({
              price_data: {
                currency: 'eur',
                product_data: {
                  name: cleanText(item.name || item.code || 'Einrichtung / Leistung', 120) || 'Einrichtung / Leistung',
                },
                unit_amount: unitCents,
              },
              quantity: qty,
            });
          }
        } else {
          const totalCents = Math.round(qty * unitEur * vatFactor * 100);
          if (totalCents > 0) {
            lineItems.push({
              price_data: {
                currency: 'eur',
                product_data: {
                  name: cleanText(item.name || item.code || 'Einrichtung / Leistung', 120) || 'Einrichtung / Leistung',
                },
                unit_amount: totalCents,
              },
              quantity: 1,
            });
          }
        }
      }

      if (lineItems.length === 0) {
        return res.status(400).json({ error: 'QUOTE_AMOUNT_ZERO' });
      }

      const hasRecurring = lineItems.some((li) => Boolean(li.price_data?.recurring));
      const mode = hasRecurring ? 'subscription' : 'payment';

      let couponId = null;
      if (mode === 'subscription' && calc.billingCycle === 'monthly' && calc.promoActive) {
        const couponRes = await stripePost('/coupons', {
          percent_off: calc.promoDiscountPct,
          duration: 'repeating',
          duration_in_months: calc.promoMonths,
          name: `Praxura Promo ${calc.promoDiscountPct}% (${calc.promoMonths}M)`,
        }, { stripeKey, fetchImpl });

        if (!couponRes.ok || !couponRes.data?.id) {
          console.error('[cockpit/sales/stripe-link] coupon failed:', couponRes.status, couponRes.data?.error?.message);
          return res.status(502).json({ error: 'STRIPE_COUPON_FAILED' });
        }
        couponId = couponRes.data.id;
      }

      const customerEmail = parseEmail(customer.contact_email);
      /** @type {Record<string, any>} */
      const sessionParams = {
        mode,
        payment_method_types: ['card', 'sepa_debit'],
        line_items: lineItems,
        ...(couponId ? { discounts: [{ coupon: couponId }] } : {}),
        ...(customerEmail ? { customer_email: customerEmail } : {}),
        metadata: {
          quote_id: quote.id,
          customer_id: quote.customer_id,
          ...(quote.quote_no ? { quote_no: String(quote.quote_no) } : {}),
        },
        success_url: `${siteUrl}/?checkout=success&quote_id=${encodeURIComponent(quote.id)}`,
        cancel_url: `${siteUrl}/?checkout=cancel&quote_id=${encodeURIComponent(quote.id)}`,
      };

      const sessionRes = await stripePost('/checkout/sessions', sessionParams, { stripeKey, fetchImpl });
      if (!sessionRes.ok || !sessionRes.data?.id || !sessionRes.data?.url) {
        console.error('[cockpit/sales/stripe-link] session failed:', sessionRes.status, sessionRes.data?.error?.message);
        return res.status(502).json({ error: 'STRIPE_SESSION_FAILED' });
      }

      const sessionId = String(sessionRes.data.id);
      const url = String(sessionRes.data.url);

      const { error: updErr } = await ops
        .from('ops_customer_quotes')
        .update({
          stripe_session_id: sessionId,
          stripe_payment_url: url,
        })
        .eq('id', quote.id);

      if (updErr) {
        console.error('[cockpit/sales/stripe-link] quote update failed:', updErr.code || updErr.message);
        return res.status(500).json({ error: 'QUOTE_UPDATE_FAILED' });
      }

      return res.json({ ok: true, sessionId, url });
    } catch (err) {
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      console.error('[cockpit/sales/stripe-link] error:', err?.message || err);
      return res.status(isTimeout ? 504 : 502).json({
        error: isTimeout ? 'STRIPE_TIMEOUT' : 'STRIPE_REQUEST_FAILED',
      });
    }
  });

  // ── POST /api/cockpit/sales/quotes/:id/send-email ─────────────────────────
  router.post('/quotes/:id/send-email', authSales, async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const quoteId = String(req.params?.id || '').trim();
      if (!UUID_RE.test(quoteId)) {
        return res.status(400).json({ error: 'INVALID_QUOTE_ID' });
      }

      if (!isMailAvailable({ mailSender, env })) {
        return res.status(503).json({ error: 'SMTP_NOT_CONFIGURED' });
      }

      const ops = resolveOps();
      if (!ops) {
        return res.status(503).json({ error: 'OPS_DB_NOT_CONFIGURED' });
      }

      const { data: quote, error: qErr } = await ops
        .from('ops_customer_quotes')
        .select('*')
        .eq('id', quoteId)
        .maybeSingle();

      if (qErr) {
        console.error('[cockpit/sales/send-email] quote lookup failed:', qErr.code || qErr.message);
        return res.status(500).json({ error: 'QUOTE_LOOKUP_FAILED' });
      }
      if (!quote) {
        return res.status(404).json({ error: 'QUOTE_NOT_FOUND' });
      }

      const { data: customer, error: cErr } = await ops
        .from('ops_customers')
        .select('id, display_name, contact_name, contact_email')
        .eq('id', quote.customer_id)
        .maybeSingle();

      if (cErr) {
        console.error('[cockpit/sales/send-email] customer lookup failed:', cErr.code || cErr.message);
        return res.status(500).json({ error: 'CUSTOMER_LOOKUP_FAILED' });
      }
      if (!customer) {
        return res.status(404).json({ error: 'CUSTOMER_NOT_FOUND' });
      }

      const toEmail = parseEmail(req.body?.to || customer.contact_email);
      if (!toEmail) {
        return res.status(400).json({ error: 'INVALID_RECIPIENT_EMAIL' });
      }

      const items = Array.isArray(quote.items) ? quote.items : [];
      const calc = berechneAngebot({
        items,
        billingCycle: quote.billing_cycle,
        annualDiscountPct: quote.annual_discount_pct,
        promoDiscountPct: quote.promo_discount_pct,
        promoDiscountMonths: quote.promo_discount_months,
        customDiscountPct: quote.custom_discount_pct,
        customDiscountEur: quote.custom_discount_eur,
        vatMode: quote.vat_mode,
      });

      const lineDescriptions = items
        .filter((it) => it && clampNonNeg(it.qty) > 0)
        .map((it) => {
          const qty = clampNonNeg(it.qty);
          const unitEur = clampNonNeg(it.unit_eur);
          const kind = it.type === 'monthly' ? 'monatlich' : 'einmalig';
          const name = cleanText(it.name || it.code || 'Position', 120) || 'Position';
          return `• ${qty}× ${name} (${kind}): ${fmtEur(qty * unitEur)}`;
        });

      /** @type {string[]} */
      const absaetze = [
        `vielen Dank für unser Gespräch. Gerne senden wir Ihnen hiermit das individuelle Praxura-Angebot #${quote.quote_no} für „${customer.display_name}“.`,
      ];

      if (lineDescriptions.length > 0) {
        absaetze.push(`Enthaltene Positionen (Netto-Basis):\n${lineDescriptions.join('\n')}`);
      }

      /** @type {string[]} */
      const discountNotes = [];
      if (clampPct(quote.custom_discount_pct) > 0) {
        discountNotes.push(`${clampPct(quote.custom_discount_pct)} % individueller Rabatt`);
      }
      if (clampNonNeg(quote.custom_discount_eur) > 0) {
        discountNotes.push(`${fmtEur(clampNonNeg(quote.custom_discount_eur))} / Monat Nachlass`);
      }
      if (calc.billingCycle === 'annual' && calc.annualDiscountPct > 0) {
        discountNotes.push(`${calc.annualDiscountPct} % Jahresrabatt`);
      }
      if (calc.promoActive) {
        discountNotes.push(`${calc.promoDiscountPct} % Aktionsrabatt für ${calc.promoMonths} Monate (${fmtEur(calc.promoMonthly)} / Monat netto)`);
      }
      if (discountNotes.length > 0) {
        absaetze.push(`Berücksichtigte Konditionen: ${discountNotes.join(' · ')}.`);
      }

      absaetze.push(
        calc.vatMode === 'ust_19'
          ? 'Hinweis zur Umsatzsteuer: Alle genannten Endbeträge verstehen sich zzgl. 19 % gesetzlicher Umsatzsteuer.'
          : 'Hinweis zur Umsatzsteuer: Gemäß § 19 UStG wird keine Umsatzsteuer berechnet (Kleinunternehmerregelung).'
      );

      /** @type {Array<{ label: string, wert: string }>} */
      const boxZeilen = [
        { label: 'Angebotsnummer', wert: `#${quote.quote_no}` },
        { label: 'Abrechnungszyklus', wert: calc.billingCycle === 'annual' ? 'Jährlich' : 'Monatlich' },
        { label: 'Monatlich (regulär netto)', wert: fmtEur(calc.effectiveMonthly) },
      ];
      if (calc.promoActive) {
        boxZeilen.push({
          label: `Aktionsphase (${calc.promoMonths} Monate)`,
          wert: `${fmtEur(calc.promoMonthly)} / Monat netto`,
        });
      }
      if (calc.onetimeBase > 0) {
        boxZeilen.push({ label: 'Einmalige Einrichtung / Zusatzleistungen (netto)', wert: fmtEur(calc.onetimeBase) });
      }
      boxZeilen.push({
        label: calc.vatMode === 'ust_19' ? 'Erste Rechnung (Brutto inkl. 19 % USt)' : 'Erste Rechnung (Netto gem. § 19 UStG)',
        wert: fmtEur(calc.firstInvoiceBrutto),
      });
      if (quote.payment_start_date) {
        boxZeilen.push({ label: 'Zahlungsbeginn', wert: String(quote.payment_start_date) });
      }
      if (quote.valid_until) {
        boxZeilen.push({ label: 'Angebot gültig bis', wert: String(quote.valid_until) });
      }

      /** @type {Array<{ label: string, href: string, stil?: 'primary' | 'link' }>} */
      const aktionen = [];

      if (quote.payment_method === 'stripe_link') {
        if (quote.stripe_payment_url) {
          absaetze.push('Sie können dieses Angebot bequem online per Karte oder SEPA-Lastschrift über den folgenden Button annehmen und bezahlen:');
          aktionen.push({ label: 'Angebot online annehmen & bezahlen', href: quote.stripe_payment_url, stil: 'primary' });
        } else {
          absaetze.push('Die Zahlung erfolgt bequem online per Stripe-Checkout-Link (Karte oder SEPA-Lastschrift).');
        }
      } else if (quote.payment_method === 'sepa_lastschrift') {
        absaetze.push('Die Zahlung erfolgt per SEPA-Basislastschrift gemäß separatem SEPA-Lastschriftmandat zum vereinbarten Zahlungsbeginn.');
      } else {
        const iban = cleanText(env?.BILLING_IBAN, 64);
        const bic = cleanText(env?.BILLING_BIC, 32);
        const holder = cleanText(env?.BILLING_ACCOUNT_HOLDER, 120);
        const ref = `Praxura Angebot #${quote.quote_no}`;
        absaetze.push(`Die Zahlung erfolgt per Überweisung / Rechnung. Bitte geben Sie bei der Überweisung unbedingt den Verwendungszweck „${ref}“ an.`);
        if (holder) boxZeilen.push({ label: 'Kontoinhaber', wert: holder });
        if (iban) boxZeilen.push({ label: 'IBAN', wert: iban });
        if (bic) boxZeilen.push({ label: 'BIC', wert: bic });
        boxZeilen.push({ label: 'Verwendungszweck', wert: ref });
      }

      const from = resolveFromAddress(env);
      const rendered = renderePraxuraMail({
        praxis: 'Praxura',
        titel: `Ihr Praxura-Angebot #${quote.quote_no}`,
        anrede: customer.contact_name ? `Guten Tag ${customer.contact_name},` : 'Guten Tag,',
        absaetze,
        boxZeilen,
        aktionen,
        hinweis: 'Bei Rückfragen zu diesem Angebot antworten Sie einfach auf diese E-Mail.',
      });

      const mailOptions = baueMailOptionen({
        from,
        to: toEmail,
        subject: `Ihr Praxura-Angebot #${quote.quote_no} — ${customer.display_name}`,
        html: rendered.html,
        text: rendered.text,
      });

      const sent = await dispatchMail({ mailSender, env, mailOptions });
      if (!sent) {
        return res.status(503).json({ error: 'SMTP_NOT_CONFIGURED' });
      }

      const nowIso = new Date().toISOString();
      const nextStatus = quote.status === 'entwurf' ? 'gesendet' : quote.status;
      const { error: updErr } = await ops
        .from('ops_customer_quotes')
        .update({
          emailed_at: nowIso,
          emailed_to: toEmail,
          status: nextStatus,
        })
        .eq('id', quote.id);

      if (updErr) {
        console.error('[cockpit/sales/send-email] quote update failed:', updErr.code || updErr.message);
        return res.status(500).json({ error: 'QUOTE_UPDATE_FAILED' });
      }

      return res.json({
        ok: true,
        emailedTo: toEmail,
        emailedAt: nowIso,
        status: nextStatus,
      });
    } catch (err) {
      console.error('[cockpit/sales/send-email] error:', err?.message || err);
      return res.status(500).json({ error: 'QUOTE_EMAIL_FAILED' });
    }
  });

  return router;
}
