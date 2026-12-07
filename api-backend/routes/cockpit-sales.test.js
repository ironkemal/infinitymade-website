import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import { createCockpitRouter } from './cockpit.js';
import { berechneAngebot } from './cockpit-sales.js';

const UUID_CUST = '11111111-1111-4111-8111-111111111111';
const UUID_QUOTE_1 = '22222222-2222-4222-8222-222222222222';
const UUID_QUOTE_2 = '33333333-3333-4333-8333-333333333333';
const UUID_QUOTE_ZERO = '44444444-4444-4444-8444-444444444444';
const UUID_TENANT = '55555555-5555-4555-8555-555555555555';
const UUID_NEW_USER = '66666666-6666-4666-8666-666666666666';

const BASE_AUTH = {
  tokenUsers: {
    'tok-founder': { id: 'u-founder', email: 'founder@example.invalid' },
    'tok-sales': { id: 'u-sales', email: 'sales@example.invalid' },
    'tok-tech': { id: 'u-tech', email: 'tech@example.invalid' },
    'tok-support': { id: 'u-support', email: 'support@example.invalid' },
  },
  members: {
    'u-founder': { id: 'u-founder', email: 'founder@example.invalid', display_name: 'Founder', role: 'founder', is_active: true },
    'u-sales': { id: 'u-sales', email: 'sales@example.invalid', display_name: 'Sales', role: 'sales', is_active: true },
    'u-tech': { id: 'u-tech', email: 'tech@example.invalid', display_name: 'Tech', role: 'tech', is_active: true },
    'u-support': { id: 'u-support', email: 'support@example.invalid', display_name: 'Support', role: 'support', is_active: true },
  },
};

function makeOpsSupabase({
  tokenUsers = BASE_AUTH.tokenUsers,
  members = BASE_AUTH.members,
  customers = [],
  quotes = [],
} = {}) {
  const opsUpdates = [];
  return {
    opsUpdates,
    auth: {
      async getUser(token) {
        const user = tokenUsers[token];
        if (!user) return { data: { user: null }, error: { message: 'invalid jwt' } };
        return { data: { user }, error: null };
      },
    },
    from(table) {
      const filters = {};
      let pendingUpdate = null;
      const builder = {
        select() { return builder; },
        update(patch) {
          pendingUpdate = patch;
          return builder;
        },
        eq(col, val) {
          filters[col] = val;
          return builder;
        },
        async maybeSingle() {
          if (table === 'ops_members') {
            return { data: members[filters.id] || null, error: null };
          }
          if (table === 'ops_customers') {
            return { data: customers.find((c) => c.id === filters.id) || null, error: null };
          }
          if (table === 'ops_customer_quotes') {
            return { data: quotes.find((q) => q.id === filters.id) || null, error: null };
          }
          return { data: null, error: null };
        },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        },
      };

      async function execute() {
        if (pendingUpdate) {
          opsUpdates.push({ table, filters: { ...filters }, patch: pendingUpdate });
          if (table === 'ops_customers') {
            for (const c of customers) {
              if ((!filters.id || c.id === filters.id) && (!filters.tenant_id || c.tenant_id === filters.tenant_id)) {
                Object.assign(c, pendingUpdate);
              }
            }
          }
          if (table === 'ops_customer_quotes') {
            for (const q of quotes) {
              if (!filters.id || q.id === filters.id) {
                Object.assign(q, pendingUpdate);
              }
            }
          }
          return { data: null, error: null };
        }
        return { data: [], error: null };
      }

      return builder;
    },
  };
}

function makeProductSupabase({
  demoBookings = [],
  profiles = [{ id: UUID_TENANT, role: 'owner', plan_status: 'trial', trial_ends_at: '2026-12-10T00:00:00Z' }],
  existingEmails = new Set(['existing@praxis-demo.invalid']),
} = {}) {
  const createdUsers = [];
  const profileUpserts = [];
  const profileUpdates = [];
  const businessInserts = [];
  const generateLinkCalls = [];
  const selectLogs = [];

  return {
    createdUsers,
    profileUpserts,
    profileUpdates,
    businessInserts,
    generateLinkCalls,
    selectLogs,
    auth: {
      admin: {
        async createUser(payload) {
          if (existingEmails.has(payload.email)) {
            return {
              data: { user: null },
              error: { status: 422, code: 'email_exists', message: 'User already registered' },
            };
          }
          existingEmails.add(payload.email);
          createdUsers.push(payload);
          return { data: { user: { id: UUID_NEW_USER, email: payload.email } }, error: null };
        },
        async deleteUser() {
          return { data: {}, error: null };
        },
        async generateLink(opts) {
          generateLinkCalls.push(opts);
          if (!existingEmails.has(opts.email) && opts.email !== 'known@praxis-demo.invalid') {
            return { data: null, error: { status: 404, code: 'user_not_found', message: 'User not found' } };
          }
          return {
            data: { properties: { action_link: `https://auth.example.invalid/recover?email=${encodeURIComponent(opts.email)}` } },
            error: null,
          };
        },
      },
    },
    from(table) {
      let selectedCols = '';
      const filters = {};
      let pendingUpsert = null;
      let pendingInsert = null;
      let pendingUpdate = null;

      const builder = {
        select(cols) {
          selectedCols = cols || '';
          selectLogs.push({ table, selectedCols });
          return builder;
        },
        upsert(row) {
          pendingUpsert = row;
          return builder;
        },
        insert(row) {
          pendingInsert = row;
          return builder;
        },
        update(patch) {
          pendingUpdate = patch;
          return builder;
        },
        eq(col, val) {
          filters[col] = val;
          return builder;
        },
        gte(col, val) {
          filters[`gte:${col}`] = val;
          return builder;
        },
        lte(col, val) {
          filters[`lte:${col}`] = val;
          return builder;
        },
        order() { return builder; },
        limit() { return builder; },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        },
      };

      async function execute() {
        if (table === 'demo_bookings') {
          const fromD = filters['gte:booking_date'];
          const toD = filters['lte:booking_date'];
          const rows = demoBookings.filter((r) =>
            (!fromD || r.booking_date >= fromD) && (!toD || r.booking_date <= toD)
          );
          return { data: rows, error: null };
        }
        if (table === 'profiles') {
          if (pendingUpsert) {
            profileUpserts.push(pendingUpsert);
            profiles.push(pendingUpsert);
            return { data: [pendingUpsert], error: null };
          }
          if (!pendingUpdate && !pendingInsert) {
            const rows = profiles.filter((p) =>
              (!filters.id || p.id === filters.id) && (!filters.role || p.role === filters.role)
            );
            return { data: rows, error: null };
          }
          if (pendingUpdate) {
            profileUpdates.push({ filters: { ...filters }, patch: pendingUpdate });
            const matched = profiles.filter((p) =>
              (!filters.id || p.id === filters.id) && (!filters.role || p.role === filters.role)
            );
            matched.forEach((p) => Object.assign(p, pendingUpdate));
            return { data: matched, error: null };
          }
        }
        if (table === 'businesses' && pendingInsert) {
          businessInserts.push(pendingInsert);
          return { data: [pendingInsert], error: null };
        }
        return { data: [], error: null };
      }

      return builder;
    },
  };
}

async function withServer(router, fn) {
  const app = express();
  app.use('/api/cockpit', router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = /** @type {import('node:net').AddressInfo} */ (server.address());
  const baseUrl = `http://127.0.0.1:${addr.port}/api/cockpit`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

async function reqJson(base, path, { method = 'GET', token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${base}${path}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => null);
  return { status: res.status, json };
}

test('berechneAngebot: monatlich, jährlich -10%, Aktionsphase, Individualrabatt, USt & Clamp', () => {
  // 1. Monatlich + Zusatzstandort + Setup, § 19 UStG
  const m1 = berechneAngebot({
    items: [
      { code: 'praxis', type: 'monthly', qty: 1, unit_eur: 149 },
      { code: 'addon_standort', type: 'monthly', qty: 2, unit_eur: 49 },
      { code: 'setup_praxis', type: 'onetime', qty: 1, unit_eur: 490 },
    ],
    billingCycle: 'monthly',
    vatMode: 'kleinunternehmer_19',
  });
  assert.equal(m1.monthlyBase, 247);
  assert.equal(m1.onetimeBase, 490);
  assert.equal(m1.effectiveMonthly, 247);
  assert.equal(m1.firstInvoiceNet, 737);
  assert.equal(m1.firstInvoiceVat, 0);
  assert.equal(m1.firstInvoiceBrutto, 737);
  assert.equal(m1.year1TotalNet, 247 * 12 + 490);

  // 2. Jährlich -10% + 19% USt
  const a1 = berechneAngebot({
    items: [
      { code: 'praxis', type: 'monthly', qty: 1, unit_eur: 149 },
      { code: 'setup_praxis', type: 'onetime', qty: 1, unit_eur: 490 },
    ],
    billingCycle: 'annual',
    annualDiscountPct: 10,
    vatMode: 'ust_19',
  });
  assert.equal(a1.effectiveMonthly, 134.1);
  assert.equal(a1.firstRecurringNet, 1609.2);
  assert.equal(a1.firstInvoiceNet, 2099.2);
  assert.equal(a1.firstInvoiceVat, 398.85);
  assert.equal(a1.firstInvoiceBrutto, 2498.05);

  // 3. Aktionsphase: 3 Monate 50% Rabatt bei monatlicher Abrechnung
  const p1 = berechneAngebot({
    items: [
      { code: 'praxis', type: 'monthly', qty: 1, unit_eur: 149 },
      { code: 'setup_praxis', type: 'onetime', qty: 1, unit_eur: 490 },
    ],
    billingCycle: 'monthly',
    promoDiscountPct: 50,
    promoDiscountMonths: 3,
  });
  assert.equal(p1.promoMonthly, 74.5);
  assert.equal(p1.firstRecurringNet, 74.5);
  assert.equal(p1.firstInvoiceNet, 564.5);
  assert.equal(p1.year1TotalNet, 3 * 74.5 + 9 * 149 + 490);

  // 4. Aktionsphase: 2 Monate 100% gratis
  const p2 = berechneAngebot({
    items: [{ code: 'solo', type: 'monthly', qty: 1, unit_eur: 59 }],
    billingCycle: 'monthly',
    promoDiscountPct: 100,
    promoDiscountMonths: 2,
  });
  assert.equal(p2.promoMonthly, 0);
  assert.equal(p2.firstInvoiceNet, 0);
  assert.equal(p2.year1TotalNet, 10 * 59);

  // 5. Individualrabatt (% + EUR) vor Jahresrabatt
  const c1 = berechneAngebot({
    items: [{ code: 'team', type: 'monthly', qty: 1, unit_eur: 200 }],
    billingCycle: 'annual',
    annualDiscountPct: 10,
    customDiscountPct: 10,
    customDiscountEur: 30,
  });
  // (200 * 0.9) - 30 = 150 -> * 0.9 = 135
  assert.equal(c1.afterCustomMonthly, 150);
  assert.equal(c1.effectiveMonthly, 135);
  assert.equal(c1.year1TotalNet, 1620);

  // 6. Negative / NaN Werte werden sicher auf 0 geklemmt
  const neg = berechneAngebot({
    items: [
      { type: 'monthly', qty: -3, unit_eur: 100 },
      { type: 'monthly', qty: 1, unit_eur: Number.NaN },
      { type: 'monthly', qty: 1, unit_eur: 50 },
    ],
    customDiscountEur: 999,
    promoDiscountMonths: 99,
    promoDiscountPct: 150,
  });
  assert.equal(neg.monthlyBase, 50);
  assert.equal(neg.afterCustomMonthly, 0);
  assert.equal(neg.effectiveMonthly, 0);
  assert.equal(neg.firstInvoiceNet, 0);
  assert.equal(neg.promoDiscountMonths, 36);
  assert.equal(neg.promoDiscountPct, 100);
});

test('GET /sales/demo-bookings: RBAC und niemals reschedule_token oder google_event_id', async () => {
  const productDb = makeProductSupabase({
    demoBookings: [
      {
        id: 'db-1',
        name: 'Anna Muster',
        email: 'anna@praxis-demo.invalid',
        company: 'Podologie Demo',
        message: 'Rückruf gewünscht',
        booking_date: '2026-12-05',
        booking_time: '10:00',
        created_at: '2026-12-01T08:00:00Z',
        status: 'confirmed',
        reschedule_token: 'SECRET-SHOULD-NEVER-LEAK', // secret-scan: ignore (Testköder: darf nie ausgegeben werden)
        google_event_id: 'gcal-secret-id',
      },
    ],
  });
  const router = createCockpitRouter({
    supabase: productDb,
    opsSupabase: makeOpsSupabase(),
  });

  await withServer(router, async (base) => {
    assert.equal((await reqJson(base, '/sales/demo-bookings')).status, 401);
    assert.equal((await reqJson(base, '/sales/demo-bookings?from=2026-02-31', { token: 'tok-sales' })).status, 400);

    for (const tok of ['tok-founder', 'tok-sales', 'tok-tech', 'tok-support']) {
      const r = await reqJson(base, '/sales/demo-bookings?from=2026-12-01&to=2026-12-31', { token: tok });
      assert.equal(r.status, 200);
      assert.equal(r.json.bookings.length, 1);
      const b = r.json.bookings[0];
      assert.equal(b.id, 'db-1');
      assert.equal('reschedule_token' in b, false);
      assert.equal('google_event_id' in b, false);
    }

    const demoSelect = productDb.selectLogs.find((s) => s.table === 'demo_bookings');
    assert.ok(demoSelect);
    assert.equal(demoSelect.selectedCols.includes('reschedule_token'), false);
    assert.equal(demoSelect.selectedCols.includes('google_event_id'), false);
  });
});

test('POST /sales/trial-account: RBAC, Duplikat 409, Profil/Standort/Ops-Link & E-Mail', async () => {
  const customers = [{ id: UUID_CUST, display_name: 'Praxis Nord', tenant_id: null, trial_ends_at: null }];
  const opsDb = makeOpsSupabase({ customers });
  const productDb = makeProductSupabase();
  const sentMails = [];

  const router = createCockpitRouter({
    supabase: productDb,
    opsSupabase: opsDb,
    salesEnv: { SITE_URL: 'https://app.example.invalid', SMTP_FROM: 'noreply@example.invalid' },
    mailSender: async (opts) => { sentMails.push(opts); },
  });

  await withServer(router, async (base) => {
    // Support und Tech dürfen keine Trial-Accounts anlegen
    for (const tok of ['tok-support', 'tok-tech']) {
      const rForbidden = await reqJson(base, '/sales/trial-account', {
        method: 'POST',
        token: tok,
        body: { email: 'neu@praxis-demo.invalid', practiceName: 'Test', fachbereich: 'podologie' },
      });
      assert.equal(rForbidden.status, 403);
    }

    // Duplikat-Mail -> 409
    const rDup = await reqJson(base, '/sales/trial-account', {
      method: 'POST',
      token: 'tok-sales',
      body: { email: 'existing@praxis-demo.invalid', practiceName: 'Alt', fachbereich: 'podologie' },
    });
    assert.equal(rDup.status, 409);
    assert.equal(rDup.json.error, 'EMAIL_ALREADY_EXISTS');

    // Gültige Anlage über Sales
    const rOk = await reqJson(base, '/sales/trial-account', {
      method: 'POST',
      token: 'tok-sales',
      body: {
        email: 'neu@praxis-demo.invalid',
        practiceName: 'Praxis Nord Podologie',
        fachbereich: 'podologie',
        trialDays: 21,
        contactName: 'Max Muster',
        customerId: UUID_CUST,
      },
    });
    assert.equal(rOk.status, 201);
    assert.equal(rOk.json.ok, true);
    assert.equal(rOk.json.tenantId, UUID_NEW_USER);
    assert.equal(rOk.json.email, 'neu@praxis-demo.invalid');
    assert.match(rOk.json.trialEndsAt, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(rOk.json.setupLink.includes('auth.example.invalid'));
    assert.equal(rOk.json.emailSent, true);

    // Kein Passwort an createUser übergeben
    assert.equal(productDb.createdUsers.length, 1);
    assert.equal('password' in productDb.createdUsers[0], false);
    assert.equal(productDb.createdUsers[0].email_confirm, true);

    // Profil & Standard-Standort (`owner_id`) korrekt
    assert.equal(productDb.profileUpserts[0].plan, 'professional');
    assert.equal(productDb.profileUpserts[0].plan_status, 'trial');
    assert.equal(productDb.profileUpserts[0].sector, 'podologie');
    assert.equal(productDb.businessInserts[0].owner_id, UUID_NEW_USER);
    assert.equal(productDb.businessInserts[0].is_default, true);

    // ops_customers verknüpft
    assert.equal(customers[0].tenant_id, UUID_NEW_USER);
    assert.equal(customers[0].trial_ends_at, rOk.json.trialEndsAt);

    // Willkommensmail gesendet
    assert.equal(sentMails.length, 1);
    assert.equal(sentMails[0].to, 'neu@praxis-demo.invalid');
    assert.ok(sentMails[0].html.includes('Passwort festlegen'));
  });
});

test('POST /sales/password-reset & /sales/trial-extend', async () => {
  const customers = [{ id: UUID_CUST, display_name: 'Praxis Süd', tenant_id: UUID_TENANT, trial_ends_at: '2026-12-10' }];
  const opsDb = makeOpsSupabase({ customers });
  const productDb = makeProductSupabase({ existingEmails: new Set(['known@praxis-demo.invalid']) });
  const inTagen = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

  // Ohne mailSender und ohne SMTP_HOST -> kein Mailversand möglich
  const routerNoSmtp = createCockpitRouter({
    supabase: productDb,
    opsSupabase: opsDb,
    salesEnv: { SITE_URL: 'https://app.example.invalid' },
  });

  await withServer(routerNoSmtp, async (base) => {
    // N1: nur founder und support dürfen einen Reset auslösen; sales und tech nie
    for (const tok of ['tok-sales', 'tok-tech']) {
      const r = await reqJson(base, '/sales/password-reset', {
        method: 'POST', token: tok, body: { email: 'known@praxis-demo.invalid' },
      });
      assert.equal(r.status, 403, `${tok} darf keinen Passwort-Reset auslösen`);
    }
    assert.equal(productDb.generateLinkCalls.length, 0, 'bei verbotener Rolle wird nie ein Link erzeugt');

    const r404 = await reqJson(base, '/sales/password-reset', {
      method: 'POST',
      token: 'tok-support',
      body: { email: 'missing@praxis-demo.invalid' },
    });
    assert.equal(r404.status, 404);

    // support: ohne Mailversand KEIN Link in der Antwort
    const rSupport = await reqJson(base, '/sales/password-reset', {
      method: 'POST',
      token: 'tok-support',
      body: { email: 'known@praxis-demo.invalid' },
    });
    assert.equal(rSupport.status, 200);
    assert.equal(rSupport.json.emailSent, false);
    assert.equal(rSupport.json.resetLink, null);
    assert.ok(rSupport.json.hinweis);
    assert.doesNotMatch(JSON.stringify(rSupport.json), /auth\.example\.invalid|recover/);

    // founder: ersatzweise Link in der Antwort, wenn kein Mailversand möglich ist
    const rFounder = await reqJson(base, '/sales/password-reset', {
      method: 'POST',
      token: 'tok-founder',
      body: { email: 'known@praxis-demo.invalid' },
    });
    assert.equal(rFounder.status, 200);
    assert.equal(rFounder.json.emailSent, false);
    assert.ok(rFounder.json.resetLink.includes('known%40praxis-demo.invalid'));

    // trial-extend: support verboten, sales erlaubt
    const rExtendForb = await reqJson(base, '/sales/trial-extend', {
      method: 'POST',
      token: 'tok-support',
      body: { tenantId: UUID_TENANT, trialEndsAt: inTagen(30) },
    });
    assert.equal(rExtendForb.status, 403);

    const rExtendBadDate = await reqJson(base, '/sales/trial-extend', {
      method: 'POST',
      token: 'tok-sales',
      body: { tenantId: UUID_TENANT, trialEndsAt: '2026-02-30' },
    });
    assert.equal(rExtendBadDate.status, 400);

    // N2: Datum in der Vergangenheit und mehr als 90 Tage voraus werden abgelehnt
    for (const d of [inTagen(-2), inTagen(120)]) {
      const rGrenze = await reqJson(base, '/sales/trial-extend', {
        method: 'POST', token: 'tok-sales', body: { tenantId: UUID_TENANT, trialEndsAt: d },
      });
      assert.equal(rGrenze.status, 400, `Datum ${d} außerhalb der Grenzen`);
    }
    assert.equal(productDb.profileUpdates.length, 0, 'abgelehnte Anfragen schreiben nichts');

    const ziel = inTagen(30);
    const rExtendOk = await reqJson(base, '/sales/trial-extend', {
      method: 'POST',
      token: 'tok-sales',
      body: { tenantId: UUID_TENANT, trialEndsAt: ziel },
    });
    assert.equal(rExtendOk.status, 200);
    assert.equal(rExtendOk.json.trialEndsAt, ziel);
    assert.equal(customers[0].trial_ends_at, ziel);
    assert.equal(productDb.profileUpdates[0].patch.plan_status, 'trial');
  });
});

test('POST /sales/trial-extend setzt gelöschte, gekündigte und zahlende Konten nie auf trial zurück (N2)', async () => {
  const inTagen = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
  for (const status of ['deleted', 'canceled', 'active', 'past_due']) {
    const productDb = makeProductSupabase({
      profiles: [{ id: UUID_TENANT, role: 'owner', plan_status: status, trial_ends_at: null }],
    });
    const router = createCockpitRouter({
      supabase: productDb,
      opsSupabase: makeOpsSupabase({ customers: [] }),
      salesEnv: { SITE_URL: 'https://app.example.invalid' },
    });
    await withServer(router, async (base) => {
      const r = await reqJson(base, '/sales/trial-extend', {
        method: 'POST', token: 'tok-sales', body: { tenantId: UUID_TENANT, trialEndsAt: inTagen(14) },
      });
      assert.equal(r.status, 409, `Status ${status} darf nicht verlängert werden`);
      assert.equal(r.json.error, 'TENANT_NOT_IN_TRIAL');
      assert.equal(productDb.profileUpdates.length, 0, `Status ${status}: nichts geschrieben`);
    });
  }
  // Abgelaufene und ausstehende Konten dürfen verlängert werden
  for (const status of ['expired', 'pending']) {
    const productDb = makeProductSupabase({
      profiles: [{ id: UUID_TENANT, role: 'owner', plan_status: status, trial_ends_at: null }],
    });
    const router = createCockpitRouter({
      supabase: productDb,
      opsSupabase: makeOpsSupabase({ customers: [] }),
      salesEnv: { SITE_URL: 'https://app.example.invalid' },
    });
    await withServer(router, async (base) => {
      const r = await reqJson(base, '/sales/trial-extend', {
        method: 'POST', token: 'tok-sales', body: { tenantId: UUID_TENANT, trialEndsAt: inTagen(14) },
      });
      assert.equal(r.status, 200, `Status ${status} darf verlängert werden`);
    });
  }
});

test('POST /sales/quotes/:id/stripe-link: Fail-Closed 503 und Stripe Coupon + Checkout Session', async () => {
  const customers = [
    { id: UUID_CUST, display_name: 'Praxis Demo', contact_name: 'Erika Demo', contact_email: 'erika@praxis-demo.invalid' },
  ];
  const quotes = [
    {
      id: UUID_QUOTE_1,
      quote_no: 2001,
      customer_id: UUID_CUST,
      status: 'entwurf',
      payment_method: 'stripe_link',
      billing_cycle: 'monthly',
      vat_mode: 'kleinunternehmer_19',
      items: [
        { code: 'praxis', name: 'Praxis (2–5)', type: 'monthly', qty: 1, unit_eur: 149 },
        { code: 'setup_praxis', name: 'Einrichtung Praxis', type: 'onetime', qty: 1, unit_eur: 490 },
      ],
      annual_discount_pct: 10,
      promo_discount_pct: 50,
      promo_discount_months: 3,
      custom_discount_pct: 0,
      custom_discount_eur: 0,
    },
    {
      id: UUID_QUOTE_ZERO,
      quote_no: 2002,
      customer_id: UUID_CUST,
      status: 'entwurf',
      payment_method: 'stripe_link',
      billing_cycle: 'monthly',
      vat_mode: 'kleinunternehmer_19',
      items: [{ code: 'gross', name: 'Groß', type: 'monthly', qty: 1, unit_eur: 0 }],
    },
  ];

  // 1. Fail-Closed 503 ohne STRIPE_SECRET_KEY
  const routerUnconfigured = createCockpitRouter({
    supabase: makeProductSupabase(),
    opsSupabase: makeOpsSupabase({ customers, quotes }),
    salesEnv: { SITE_URL: 'https://app.example.invalid' },
  });
  await withServer(routerUnconfigured, async (base) => {
    const r = await reqJson(base, `/sales/quotes/${UUID_QUOTE_1}/stripe-link`, {
      method: 'POST',
      token: 'tok-founder',
    });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'STRIPE_NOT_CONFIGURED');
  });

  // 2. Erfolgreicher Stripe Coupon (3 Monate) + Checkout Session
  const stripeCalls = [];
  const mockFetch = async (url, init) => {
    stripeCalls.push({ url, method: init.method, body: init.body, headers: init.headers });
    if (url.endsWith('/coupons')) {
      return new Response(JSON.stringify({ id: 'cpn_test_50_3m' }), { status: 200 });
    }
    if (url.endsWith('/checkout/sessions')) {
      return new Response(JSON.stringify({
        id: 'cs_test_123',
        url: 'https://checkout.stripe.com/c/pay/cs_test_123',
      }), { status: 200 });
    }
    return new Response('{}', { status: 404 });
  };

  const routerStripe = createCockpitRouter({
    supabase: makeProductSupabase(),
    opsSupabase: makeOpsSupabase({ customers, quotes }),
    salesEnv: {
      STRIPE_SECRET_KEY: 'sk_test_dummy_key',
      SITE_URL: 'https://app.example.invalid',
    },
    salesFetch: mockFetch,
  });

  await withServer(routerStripe, async (base) => {
    const rZero = await reqJson(base, `/sales/quotes/${UUID_QUOTE_ZERO}/stripe-link`, {
      method: 'POST',
      token: 'tok-sales',
    });
    assert.equal(rZero.status, 400);

    const rOk = await reqJson(base, `/sales/quotes/${UUID_QUOTE_1}/stripe-link`, {
      method: 'POST',
      token: 'tok-sales',
    });
    assert.equal(rOk.status, 200);
    assert.equal(rOk.json.ok, true);
    assert.equal(rOk.json.sessionId, 'cs_test_123');
    assert.equal(rOk.json.url, 'https://checkout.stripe.com/c/pay/cs_test_123');

    assert.equal(stripeCalls.length, 2);
    const couponParams = new URLSearchParams(stripeCalls[0].body);
    assert.equal(couponParams.get('percent_off'), '50');
    assert.equal(couponParams.get('duration'), 'repeating');
    assert.equal(couponParams.get('duration_in_months'), '3');

    const sessionParams = new URLSearchParams(stripeCalls[1].body);
    assert.equal(sessionParams.get('mode'), 'subscription');
    assert.equal(sessionParams.get('payment_method_types[0]'), 'card');
    assert.equal(sessionParams.get('payment_method_types[1]'), 'sepa_debit');
    assert.equal(sessionParams.get('discounts[0][coupon]'), 'cpn_test_50_3m');
    assert.equal(sessionParams.get('metadata[quote_id]'), UUID_QUOTE_1);
    assert.equal(sessionParams.get('line_items[0][price_data][unit_amount]'), '14900');
    assert.equal(sessionParams.get('line_items[1][price_data][unit_amount]'), '49000');

    assert.equal(quotes[0].stripe_session_id, 'cs_test_123');
    assert.equal(quotes[0].stripe_payment_url, 'https://checkout.stripe.com/c/pay/cs_test_123');
  });
});

test('POST /sales/quotes/:id/send-email: rechnung_sepa & stripe_link + emailed_at Update', async () => {
  const customers = [
    { id: UUID_CUST, display_name: 'Praxis Beispiel', contact_name: 'Lena Beispiel', contact_email: 'lena@praxis-demo.invalid' },
  ];
  const quotes = [
    {
      id: UUID_QUOTE_1,
      quote_no: 2001,
      customer_id: UUID_CUST,
      status: 'entwurf',
      payment_method: 'rechnung_sepa',
      billing_cycle: 'monthly',
      vat_mode: 'kleinunternehmer_19',
      items: [{ code: 'praxis', name: 'Praxis (2–5)', type: 'monthly', qty: 1, unit_eur: 149 }],
      annual_discount_pct: 10,
      promo_discount_pct: 0,
      promo_discount_months: 0,
      custom_discount_pct: 0,
      custom_discount_eur: 0,
    },
    {
      id: UUID_QUOTE_2,
      quote_no: 2002,
      customer_id: UUID_CUST,
      status: 'angenommen',
      payment_method: 'stripe_link',
      billing_cycle: 'annual',
      vat_mode: 'ust_19',
      items: [{ code: 'praxis', name: 'Praxis (2–5)', type: 'monthly', qty: 1, unit_eur: 149 }],
      annual_discount_pct: 10,
      promo_discount_pct: 0,
      promo_discount_months: 0,
      custom_discount_pct: 0,
      custom_discount_eur: 0,
      stripe_payment_url: 'https://checkout.stripe.com/c/pay/cs_test_2002',
    },
  ];

  // Ohne SMTP -> 503
  const routerNoSmtp = createCockpitRouter({
    supabase: makeProductSupabase(),
    opsSupabase: makeOpsSupabase({ customers, quotes }),
  });
  await withServer(routerNoSmtp, async (base) => {
    const r = await reqJson(base, `/sales/quotes/${UUID_QUOTE_1}/send-email`, {
      method: 'POST',
      token: 'tok-sales',
      body: {},
    });
    assert.equal(r.status, 503);
    assert.equal(r.json.error, 'SMTP_NOT_CONFIGURED');
  });

  const sentMails = [];
  const routerWithMail = createCockpitRouter({
    supabase: makeProductSupabase(),
    opsSupabase: makeOpsSupabase({ customers, quotes }),
    salesEnv: {
      BILLING_IBAN: 'DE00500105175407324931',
      BILLING_BIC: 'INGDDEFFXXX',
      BILLING_ACCOUNT_HOLDER: 'InfinityMade',
      SMTP_FROM: 'sales@example.invalid',
    },
    mailSender: async (opts) => { sentMails.push(opts); },
  });

  await withServer(routerWithMail, async (base) => {
    // 1. rechnung_sepa -> entwurf -> gesendet
    const r1 = await reqJson(base, `/sales/quotes/${UUID_QUOTE_1}/send-email`, {
      method: 'POST',
      token: 'tok-sales',
      body: {},
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.ok, true);
    assert.equal(r1.json.emailedTo, 'lena@praxis-demo.invalid');
    assert.equal(r1.json.status, 'gesendet');
    assert.equal(quotes[0].status, 'gesendet');
    assert.ok(quotes[0].emailed_at);
    assert.ok(sentMails[0].text.includes('DE00500105175407324931'));
    assert.ok(sentMails[0].text.includes('Praxura Angebot #2001'));
    assert.ok(sentMails[0].text.includes('§ 19 UStG'));

    // 2. stripe_link + 19% USt -> Status 'angenommen' bleibt erhalten
    const r2 = await reqJson(base, `/sales/quotes/${UUID_QUOTE_2}/send-email`, {
      method: 'POST',
      token: 'tok-founder',
      body: { to: 'buchhaltung@praxis-demo.invalid' },
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.json.emailedTo, 'buchhaltung@praxis-demo.invalid');
    assert.equal(r2.json.status, 'angenommen');
    assert.ok(sentMails[1].html.includes('https://checkout.stripe.com/c/pay/cs_test_2002'));
    assert.ok(sentMails[1].text.includes('19 %'));
  });
});
