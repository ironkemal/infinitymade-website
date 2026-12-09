import { withServerlessTelemetry } from '../_lib/telemetry.js';
import { getAuthedUser, adminFetch, adminRpc, isAdmin, json } from '../_lib/auth.js';
import { aiCallCostEUR, planMonthlyEUR, PRICING_META } from '../_lib/pricing.js';

function startOfMonthISO() {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
}
/** @param {number} n */
function inDaysISO(n) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString();
}

// PostgREST counts via Prefer: count=exact + select=id&limit=1.
// Returns the row count from the Content-Range header without fetching rows.
/** @param {string} path */
async function countRows(path) {
  const sep = path.includes('?') ? '&' : '?';
  const url = `${path}${sep}select=id&limit=1`;
  const res = await adminFetch(url, { headers: { Prefer: 'count=exact' } });
  // adminFetch swallows headers — fall back to fetching data and counting client-side.
  // Cheap enough for current scale; revisit if any single tenant's monthly volume passes ~5k rows.
  if (Array.isArray(res.data)) {
    // limit=1 means we don't actually have all rows; do a real fetch for correctness.
    const full = await adminFetch(`${path}${sep}select=id`);
    return Array.isArray(full.data) ? full.data.length : 0;
  }
  return 0;
}

/**
 * @param {import('../_lib/auth.js').VercelRequest} req
 * @param {import('../_lib/auth.js').VercelResponse} res
 */
async function handler(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  const { user, error: authErr } = await getAuthedUser(req);
  if (authErr || !user) return json(res, 401, { error: 'Unauthorized' });
  if (!(await isAdmin(user.id))) return json(res, 403, { error: 'Forbidden' });

  const type = req.query?.type || 'stats';
  const monthStart = startOfMonthISO();

  if (type === 'stats') {
    // Owners with subscription state — used for MRR + status counts
    const owners = await adminFetch('/profiles?select=id,plan,plan_status,trial_ends_at,billing_interval&role=eq.owner');
    /** @type {any[]} */
    const rows = owners.data || [];

    let mrr = 0, trial = 0, trialEndingThisWeek = 0, active = 0, pastDue = 0, canceled = 0;
    const weekFromNow = inDaysISO(7);
    for (const r of rows) {
      const s = r.plan_status;
      if (s === 'active')   { active++;  mrr += planMonthlyEUR(r.plan); }
      if (s === 'trial')    { trial++;   if (r.trial_ends_at && r.trial_ends_at <= weekFromNow) trialEndingThisWeek++; }
      if (s === 'past_due') { pastDue++; }
      if (s === 'canceled') { canceled++; }
    }

    // Month-to-date usage volumes + AI cost
    const ai = await adminFetch(`/ai_audit_log?select=tenant_id,model,prompt_tokens,completion_tokens&created_at=gte.${monthStart}`);
    /** @type {any[]} */
    const aiRows = ai.data || [];
    let aiCost = 0;
    for (const a of aiRows) aiCost += aiCallCostEUR(a.model, a.prompt_tokens, a.completion_tokens);

    const emails = await adminFetch(`/email_logs?select=id&created_at=gte.${monthStart}`);
    // messages table DROPPED 2026-05-22 (WhatsApp shelved)
    /** @type {{ data: any[] }} */
    const msgs   = { data: [] };
    const newBookings = await adminFetch(`/bookings?select=id&status=neq.cancelled&created_at=gte.${monthStart}`);

    // Chatbot widget usage — logged by n8n directly (not via calendar-api router).
    // owner_id is usually null until embedded widgets start passing it.
    const cb = await adminFetch(`/chatbot_usage?select=cost_eur,total_tokens&created_at=gte.${monthStart}`);
    /** @type {any[]} */
    const cbRows = cb.data || [];
    let cbCost = 0, cbTokens = 0;
    for (const c of cbRows) { cbCost += Number(c.cost_eur || 0); cbTokens += Number(c.total_tokens || 0); }

    return json(res, 200, {
      mrr_eur: Number(mrr.toFixed(2)),
      total_owners: rows.length,
      active, trial, past_due: pastDue, canceled,
      trial_ending_this_week: trialEndingThisWeek,
      starter_count:      rows.filter(r => r.plan === 'starter').length,
      professional_count: rows.filter(r => r.plan === 'professional').length,
      klinik_count:       rows.filter(r => r.plan === 'klinik').length,
      enterprise_count:   rows.filter(r => r.plan === 'enterprise').length,
      ai_calls_mtd:       aiRows.length,
      ai_cost_eur_mtd:    Number(aiCost.toFixed(4)),
      chatbot_calls_mtd:  cbRows.length,
      chatbot_tokens_mtd: cbTokens,
      chatbot_cost_eur_mtd: Number(cbCost.toFixed(4)),
      emails_mtd:         (emails.data || []).length,
      whatsapp_mtd:       (msgs.data || []).length,
      new_bookings_mtd:   (newBookings.data || []).length,
    });
  }

  if (type === 'customers') {
    // Pull everything once, then bucket in JS — avoids N+1 queries against tenants.
    const owners = await adminFetch('/profiles?select=id,business_name,email,sector,city,plan,plan_status,trial_ends_at,billing_interval,created_at,whatsapp_phone_number_id,b2b_setup_done,stripe_subscription_id&role=eq.owner&order=created_at.desc');
    /** @type {any[]} */
    const ownerRows = owners.data || [];
    const ownerIds = ownerRows.map(o => o.id);
    if (ownerIds.length === 0) return json(res, 200, { items: [] });

    const ai      = await adminFetch(`/ai_audit_log?select=tenant_id,model,prompt_tokens,completion_tokens&created_at=gte.${monthStart}`);
    const emails  = await adminFetch(`/email_logs?select=owner_id&created_at=gte.${monthStart}`);
    // messages table DROPPED 2026-05-22 (WhatsApp shelved). Stub kept for backward compat.
    /** @type {{ data: any[] }} */
    const msgs    = { data: [] };
    const bk      = await adminFetch(`/bookings?select=owner_id&status=neq.cancelled&created_at=gte.${monthStart}`);
    const cal     = await adminFetch('/calendar_integrations?select=user_id');

    const aiByOwner = new Map();
    for (const a of ai.data || []) {
      const cur = aiByOwner.get(a.tenant_id) || { calls: 0, tokens: 0, cost: 0 };
      cur.calls += 1;
      cur.tokens += (a.prompt_tokens || 0) + (a.completion_tokens || 0);
      cur.cost += aiCallCostEUR(a.model, a.prompt_tokens, a.completion_tokens);
      aiByOwner.set(a.tenant_id, cur);
    }
    /**
     * @param {any[] | null | undefined} arr
     * @param {string} key
     */
    const tally = (arr, key) => {
      const m = new Map();
      for (const r of arr || []) m.set(r[key], (m.get(r[key]) || 0) + 1);
      return m;
    };
    const emailsByOwner = tally(emails.data, 'owner_id');
    const msgsByOwner   = tally(msgs.data,   'business_id');
    const bkByOwner     = tally(bk.data,     'owner_id');
    const calConnected  = new Set((/** @type {any[]} */ (cal.data || [])).map(c => c.user_id));

    const items = ownerRows.map(o => {
      const a = aiByOwner.get(o.id) || { calls: 0, tokens: 0, cost: 0 };
      return {
        id: o.id,
        business_name: o.business_name,
        email: o.email,
        sector: o.sector,
        city: o.city,
        plan: o.plan,
        plan_status: o.plan_status,
        trial_ends_at: o.trial_ends_at,
        billing_interval: o.billing_interval,
        created_at: o.created_at,
        integrations: {
          gmail:    !!o.b2b_setup_done,
          gcal:     calConnected.has(o.id),
          stripe:   !!o.stripe_subscription_id,
        },
        usage_mtd: {
          ai_calls:  a.calls,
          ai_tokens: a.tokens,
          ai_cost_eur: Number(a.cost.toFixed(4)),
          emails:    emailsByOwner.get(o.id) || 0,
          bookings:  bkByOwner.get(o.id) || 0,
        },
      };
    });
    return json(res, 200, { items });
  }

  if (type === 'ai_breakdown') {
    const ownerId = req.query?.owner_id;
    if (!ownerId) return json(res, 400, { error: 'owner_id required' });
    const ai = await adminFetch(`/ai_audit_log?select=task,model,prompt_tokens,completion_tokens,latency_ms,status,error,created_at&tenant_id=eq.${ownerId}&created_at=gte.${monthStart}&order=created_at.desc`);
    /** @type {any[]} */
    const rows = ai.data || [];

    /** @type {Record<string, { calls: number, prompt_tokens: number, completion_tokens: number, cost_eur: number }>} */
    const byModel = {};
    /** @type {Record<string, { calls: number, cost_eur: number }>} */
    const byTask = {};
    let totalCost = 0;
    /** @type {Array<{ created_at: unknown, task: unknown, model: unknown, status: unknown, error: unknown }>} */
    const errors = [];
    for (const r of rows) {
      const cost = aiCallCostEUR(r.model, r.prompt_tokens, r.completion_tokens);
      totalCost += cost;
      const m = byModel[r.model] = byModel[r.model] || { calls: 0, prompt_tokens: 0, completion_tokens: 0, cost_eur: 0 };
      m.calls += 1; m.prompt_tokens += (r.prompt_tokens || 0); m.completion_tokens += (r.completion_tokens || 0); m.cost_eur += cost;
      const t = byTask[r.task] = byTask[r.task] || { calls: 0, cost_eur: 0 };
      t.calls += 1; t.cost_eur += cost;
      if (r.status && r.status !== 'ok' && errors.length < 10) {
        errors.push({ created_at: r.created_at, task: r.task, model: r.model, status: r.status, error: r.error });
      }
    }
    /** @param {number} n */
    const round = (n, d=4) => Number(Number(n).toFixed(d));
    for (const k of Object.keys(byModel)) byModel[k].cost_eur = round(byModel[k].cost_eur);
    for (const k of Object.keys(byTask))  byTask[k].cost_eur  = round(byTask[k].cost_eur);

    return json(res, 200, {
      total_calls: rows.length,
      total_cost_eur: round(totalCost),
      by_model: byModel,
      by_task: byTask,
      recent_errors: errors,
    });
  }

  if (type === 'db_health') {
    const [total, breakdown, topTenants] = await Promise.all([
      adminRpc('admin_db_total_size', {}),
      adminRpc('admin_db_size_breakdown', {}),
      adminRpc('admin_top_tenants_by_rows', {}),
    ]);
    return json(res, 200, {
      total_bytes: total.data ?? 0,
      tables: Array.isArray(breakdown.data) ? breakdown.data.slice(0, 15) : [],
      top_tenants: Array.isArray(topTenants.data) ? topTenants.data : [],
      pricing: PRICING_META,
    });
  }

  if (type === 'praxis_detail') {
    // Nur lesend, feste Spalten, keine Personen/Patienten. Gleiche Regeln wie das Ops-Cockpit
    // (api-backend/routes/cockpit-praxen.js): Bank/Steuer/KIM nur als gesetzt/nicht gesetzt.
    const ownerId = String(req.query?.owner_id || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ownerId)) return json(res, 400, { error: 'owner_id invalid' });
    const cols = 'id,business_name,sector,plan,plan_status,trial_ends_at,billing_interval,current_period_end,created_at,is_active,ist_behandler,avv_accepted_at,agb_accepted_at,deletion_scheduled_at,stripe_subscription_id,has_dta_pro,ik_number,praxis_logo_url,praxis_stempel_path,iban,steuernummer,ust_id,kim_adresse,telematik_id,booking_slug,tablet_kiosk_pin_set,ausfall_enabled,booking_auto_approve,gps_checkin_pruefen';
    const o = await adminFetch(`/profiles?select=${cols}&id=eq.${ownerId}&role=eq.owner&limit=1`);
    const row = Array.isArray(o.data) ? o.data[0] : null;
    if (!row) return json(res, 404, { error: 'not found' });

    // Protokoll zuerst (fail-closed): ohne Eintrag keine Auslieferung.
    const logged = await adminFetch('/data_access_log', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        owner_id: ownerId, method: 'GET', path: '/api/admin/data?type=praxis_detail',
        resource: 'betreiber_praxis', resource_id: ownerId, action: 'read',
        metadata: { admin_user_id: user.id, quelle: 'admin.html' },
      }),
    });
    if (!logged.ok) return json(res, 503, { error: 'access log failed' });

    const emp = await adminFetch(`/profiles?select=is_active,ist_behandler&role=eq.employee&owner_id=eq.${ownerId}`);
    // archiviert_am: SaaS hat 0153 (live); archivierte zählen nicht. Zählregel wie api-backend/lib/praxis-nutzung.js (DB 0147), dort nicht
    // importierbar, weil api-backend/ nicht im Vercel-Build ist.
    const bus = await adminFetch(`/businesses?select=business_name,sector,is_default,archiviert_am&owner_id=eq.${ownerId}`);
    const aktiv = (/** @type {any[]} */ (emp.data || [])).filter(e => e.is_active !== false);
    const set = (/** @type {unknown} */ v) => typeof v === 'string' ? v.trim().length > 0 : v != null;
    return json(res, 200, {
      id: row.id, name: row.business_name, sector: row.sector,
      plan: row.plan, plan_status: row.plan_status, trial_ends_at: row.trial_ends_at,
      billing_interval: row.billing_interval, current_period_end: row.current_period_end,
      created_at: row.created_at, aktiv: row.is_active !== false, loeschung_geplant: row.deletion_scheduled_at,
      stripe_abo: set(row.stripe_subscription_id),
      nutzung: {
        mitarbeiter: aktiv.length,
        behandler: aktiv.filter(e => e.ist_behandler === true).length + (row.ist_behandler === true && row.is_active !== false ? 1 : 0),
        standorte: (/** @type {any[]} */ (bus.data || [])).filter(b => b.archiviert_am == null).length,
      },
      standorte: (/** @type {any[]} */ (bus.data || [])).map(b => ({ name: b.business_name, sector: b.sector, haupt: b.is_default === true })),
      einrichtung: {
        'IK-Nummer': set(row.ik_number), 'Briefkopf/Logo': set(row.praxis_logo_url), 'Stempel': set(row.praxis_stempel_path),
        'Bankverbindung': set(row.iban), 'Steuernummer/USt-ID': set(row.steuernummer) || set(row.ust_id),
        'KIM': set(row.kim_adresse), 'Telematik-ID': set(row.telematik_id), 'Online-Buchung': set(row.booking_slug),
        'Auto-Annahme': row.booking_auto_approve === true, 'Ausfallhonorar': row.ausfall_enabled === true,
        'Kiosk-PIN': row.tablet_kiosk_pin_set === true, 'GPS-Prüfung': row.gps_checkin_pruefen === true,
        'DTA Pro': row.has_dta_pro === true, 'AVV angenommen': set(row.avv_accepted_at), 'AGB angenommen': set(row.agb_accepted_at),
      },
    });
  }

  // type=bookings entfernt 02.10.2026 (Ops #319, KHS K1.5): lieferte 100 Termine
  // aller Praxen mit Patientenbezug an das Admin-Panel, das sie nie anzeigte.
  return json(res, 400, { error: 'Unknown type' });
}

export default withServerlessTelemetry('admin/data', handler);
