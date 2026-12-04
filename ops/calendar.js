// Praxura Cockpit — Kalender & Website-Termine (Faz 5E)
import { sb, $, esc, toast, fail, fmtDate, myRole } from './app.js?v=20261204b';
import { t, getLang, onLangChange } from './i18n.js?v=20261204b';
import { getDemoBookings } from './cockpit-api.js?v=20261204b';
import { getStepsForVariant, resolveSetupVariant } from './onboarding-tree.js?v=20261204b';

const CATEGORIES = ['demos', 'trials', 'followups', 'onboarding', 'itsg'];
const canCreateCustomer = (role = myRole()) => role === 'founder' || role === 'sales' || role === 'tech';

let viewYear = new Date().getUTCFullYear();
let viewMonth = new Date().getUTCMonth(); // 0..11
let selectedDate = null; // 'YYYY-MM-DD' | null
let activeFilters = new Set(CATEGORIES);

let customers = [];
let bookings = [];
let bookingsApiRes = null;
let schemaMissing = false;
let unsubLang = null;

function isMissingTableError(err) {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || '');
}

function isoDate(y, m, d) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(baseStr, days) {
  const dt = new Date(`${baseStr}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function monthRange(y, m) {
  const first = isoDate(y, m, 1);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const last = isoDate(y, m, lastDay);
  return { first, last, lastDay };
}

function monthTitle(y, m) {
  const loc = getLang() === 'tr' ? 'tr-TR' : (getLang() === 'en' ? 'en-US' : 'de-DE');
  return new Date(Date.UTC(y, m, 1)).toLocaleDateString(loc, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function weekdayHeaders() {
  const loc = getLang() === 'tr' ? 'tr-TR' : (getLang() === 'en' ? 'en-US' : 'de-DE');
  // 2026-11-30 ist Montag
  const out = [];
  for (let i = 0; i < 7; i++) {
    const dt = new Date(Date.UTC(2026, 10, 30 + i));
    out.push(dt.toLocaleDateString(loc, { weekday: 'short', timeZone: 'UTC' }));
  }
  return out;
}

async function fetchCalendarData() {
  const { first, last } = monthRange(viewYear, viewMonth);
  const today = todayIso();
  const from = first < today ? first : today;
  const futureEnd = addDaysIso(today, 45);
  const to = last > futureEnd ? last : futureEnd;

  const [custRes, demoRes] = await Promise.all([
    sb.from('ops_customers')
      .select('id, display_name, contact_name, contact_email, lifecycle_stage, deployment_mode, setup_variant, trial_ends_at, next_followup_at, billing_start_date, itsg_cert_expires_at, onboarding_flow, demo_booking_id')
      .order('display_name'),
    getDemoBookings(from, to),
  ]);

  schemaMissing = isMissingTableError(custRes.error);
  if (custRes.error && !isMissingTableError(custRes.error)) fail('Kalender Kunden', custRes.error);

  customers = custRes.data || [];
  bookingsApiRes = demoRes;
  bookings = demoRes.ok && Array.isArray(demoRes.data?.bookings) ? demoRes.data.bookings : [];
}

function buildEvents() {
  const events = [];
  const linkedByDemoId = new Map();
  for (const c of customers) {
    if (c.demo_booking_id) linkedByDemoId.set(String(c.demo_booking_id), c);
  }

  // 1. Website Demo-Buchungen
  for (const b of bookings) {
    const date = String(b.booking_date || '').slice(0, 10);
    if (!date) continue;
    const linked = linkedByDemoId.get(String(b.id)) || null;
    events.push({
      id: `demo:${b.id}`,
      category: 'demos',
      date,
      time: b.booking_time || '',
      title: b.company || b.name || b.email || 'Demo',
      subtitle: [b.name, b.email, b.status].filter(Boolean).join(' · '),
      message: b.message || '',
      booking: b,
      linkedCustomer: linked,
      customerId: linked?.id || null,
    });
  }

  // 2. Kunden-Termine & Fristen
  for (const c of customers) {
    if (c.trial_ends_at) {
      events.push({
        id: `trial:${c.id}`,
        category: 'trials',
        date: String(c.trial_ends_at).slice(0, 10),
        time: '',
        title: `${c.display_name} — ${t('cal.ev.trialEnds')}`,
        subtitle: t(`cust.stage.${c.lifecycle_stage || 'lead'}`),
        customerId: c.id,
        openTab: 'billing',
      });
    }
    if (c.next_followup_at) {
      events.push({
        id: `followup:${c.id}`,
        category: 'followups',
        date: String(c.next_followup_at).slice(0, 10),
        time: '',
        title: `${c.display_name} — ${t('cal.ev.followup')}`,
        subtitle: c.contact_name || t(`cust.stage.${c.lifecycle_stage || 'lead'}`),
        customerId: c.id,
        openTab: 'stammdaten',
      });
    }
    if (c.billing_start_date) {
      events.push({
        id: `billstart:${c.id}`,
        category: 'onboarding',
        date: String(c.billing_start_date).slice(0, 10),
        time: '',
        title: `${c.display_name} — ${t('cal.ev.billingStart')}`,
        subtitle: t(`cust.stage.${c.lifecycle_stage || 'lead'}`),
        customerId: c.id,
        openTab: 'billing',
      });
    }
    if (c.itsg_cert_expires_at && c.lifecycle_stage !== 'gekuendigt') {
      events.push({
        id: `itsg:${c.id}`,
        category: 'itsg',
        date: String(c.itsg_cert_expires_at).slice(0, 10),
        time: '',
        title: `${c.display_name} — ${t('cal.ev.itsg')}`,
        subtitle: t(`cust.stage.${c.lifecycle_stage || 'lead'}`),
        customerId: c.id,
        openTab: 'stammdaten',
      });
    }

    const flow = c.onboarding_flow && typeof c.onboarding_flow === 'object' ? c.onboarding_flow : {};
    const steps = getStepsForVariant(resolveSetupVariant(c));
    for (const step of steps) {
      const st = flow[step.id];
      if (!st?.due_date) continue;
      if (st.status === 'erledigt' || st.status === 'uebersprungen') continue;
      events.push({
        id: `ob:${c.id}:${step.id}`,
        category: 'onboarding',
        date: String(st.due_date).slice(0, 10),
        time: '',
        title: `${c.display_name} — ${t(step.titleKey)}`,
        subtitle: t(`ob.status.${st.status || 'offen'}`),
        customerId: c.id,
        openTab: 'onboarding',
      });
    }
  }

  events.sort((a, b) => {
    const dc = a.date.localeCompare(b.date);
    if (dc !== 0) return dc;
    return String(a.time || '').localeCompare(String(b.time || ''));
  });
  return events;
}

async function createPracticeFromBooking(booking) {
  if (!canCreateCustomer() || !booking) return;

  const displayName = (booking.company || booking.name || 'Demo-Praxis').trim();
  const dateStr = booking.booking_date ? String(booking.booking_date).slice(0, 10) : null;

  const payload = {
    display_name: displayName,
    contact_name: booking.name || null,
    contact_email: booking.email || null,
    lifecycle_stage: 'demo',
    deployment_mode: 'saas',
    setup_variant: 'saas',
    demo_booking_id: booking.id,
    onboarding_flow: {
      erstgespraech: {
        status: 'aktiv',
        due_date: dateStr,
        data: { meeting_date: dateStr || '' },
      },
    },
    notes: booking.message
      ? `Website-Demo (${dateStr || ''} ${booking.booking_time || ''}): ${booking.message}`.trim()
      : '',
  };

  let res = await sb.from('ops_customers').insert(payload).select('*').single();
  if (res.error && (res.error.code === 'PGRST204' || res.error.code === '42703')) {
    const minimal = {
      display_name: displayName,
      contact_name: booking.name || null,
      contact_email: booking.email || null,
      lifecycle_stage: 'demo',
      deployment_mode: 'saas',
      notes: payload.notes,
    };
    res = await sb.from('ops_customers').insert(minimal).select('*').single();
  }

  if (res.error) return fail('Praxis aus Demo anlegen', res.error);
  toast(t('cal.createdFromDemoToast', { name: displayName }));
  await fetchCalendarData();
  renderCalendar();
  if (res.data?.id && window.__praxuraOpenCustomer) {
    window.__praxuraOpenCustomer(res.data.id);
  }
}

function renderCalendar() {
  const root = $('#view-calendar');
  if (!root) return;

  const role = myRole();
  const canCreate = canCreateCustomer(role);
  const allEvents = buildEvents();
  const filtered = allEvents.filter((ev) => activeFilters.has(ev.category));

  const byDate = new Map();
  for (const ev of filtered) {
    if (!byDate.has(ev.date)) byDate.set(ev.date, []);
    byDate.get(ev.date).push(ev);
  }

  const { lastDay } = monthRange(viewYear, viewMonth);
  const firstWeekday = (new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay() + 6) % 7; // Mo=0..So=6
  const today = todayIso();

  const cells = [];
  for (let i = 0; i < firstWeekday; i++) {
    cells.push({ empty: true });
  }
  for (let d = 1; d <= lastDay; d++) {
    const dt = isoDate(viewYear, viewMonth, d);
    cells.push({ empty: false, day: d, date: dt, events: byDate.get(dt) || [] });
  }
  while (cells.length % 7 !== 0) {
    cells.push({ empty: true });
  }

  const agendaEvents = selectedDate
    ? filtered.filter((ev) => ev.date === selectedDate)
    : filtered.filter((ev) => ev.date >= today);

  let banner = '';
  if (schemaMissing) {
    banner += `<div class="ck-banner ck-banner-warn">${esc(t('common.schemaPending'))}</div>`;
  }
  if (bookingsApiRes && !bookingsApiRes.ok) {
    const msg = bookingsApiRes.reason === 'NOT_CONFIGURED'
      ? t('common.apiNotConfigured')
      : t('cal.demosOffline', { reason: bookingsApiRes.reason || 'offline' });
    banner += `<div class="ck-banner ck-banner-info">${esc(msg)}</div>`;
  }

  const counts = Object.fromEntries(CATEGORIES.map((c) => [c, allEvents.filter((e) => e.category === c).length]));

  root.innerHTML = `
    <div class="ck-head">
      <div>
        <div class="ck-eyebrow">${esc(t('cal.eyebrow'))}</div>
        <h2 class="ck-title">${esc(t('cal.title'))}</h2>
        <p class="ck-sub">${esc(t('cal.subtitle'))}</p>
      </div>
      <div class="ck-head-actions">
        <button type="button" class="btn btn-ghost" id="calPrevBtn">‹</button>
        <button type="button" class="btn btn-ghost" id="calTodayBtn">${esc(t('cal.today'))}</button>
        <strong class="cal-month-title">${esc(monthTitle(viewYear, viewMonth))}</strong>
        <button type="button" class="btn btn-ghost" id="calNextBtn">›</button>
        <button type="button" class="btn btn-ghost" id="calRefreshBtn">${esc(t('common.refresh'))}</button>
      </div>
    </div>

    ${banner}

    <div class="cal-filter-bar">
      ${CATEGORIES.map((cat) => {
        const on = activeFilters.has(cat);
        return `
          <button type="button" class="cal-chip cat-${esc(cat)} ${on ? 'is-on' : ''}" data-cal-chip="${esc(cat)}">
            <span>${esc(t('cal.chip.' + cat))}</span>
            <span class="ck-badge">${esc(counts[cat])}</span>
          </button>
        `;
      }).join('')}
      ${selectedDate ? `
        <button type="button" class="btn btn-ghost ck-btn-sm" id="calClearDateBtn">
          ${esc(fmtDate(selectedDate))} ×
        </button>
      ` : ''}
    </div>

    <div class="cal-layout">
      <section class="ck-panel cal-grid-panel">
        <div class="cal-weekdays">
          ${weekdayHeaders().map((w) => `<div>${esc(w)}</div>`).join('')}
        </div>
        <div class="cal-grid">
          ${cells.map((cell) => {
            if (cell.empty) return `<div class="cal-cell is-empty"></div>`;
            const isToday = cell.date === today;
            const isSel = cell.date === selectedDate;
            const visibleEvs = cell.events.slice(0, 3);
            const more = cell.events.length - visibleEvs.length;
            return `
              <div class="cal-cell ${isToday ? 'is-today' : ''} ${isSel ? 'is-selected' : ''}" data-cal-date="${esc(cell.date)}">
                <div class="cal-day-num">${esc(cell.day)}</div>
                <div class="cal-day-events">
                  ${visibleEvs.map((ev) => `
                    <button type="button"
                      class="cal-ev-pill cat-${esc(ev.category)}"
                      data-ev-id="${esc(ev.id)}"
                      title="${esc(ev.title)}">
                      ${ev.time ? `<span>${esc(ev.time.slice(0, 5))}</span> ` : ''}${esc(ev.title)}
                    </button>
                  `).join('')}
                  ${more > 0 ? `<div class="cal-more">+${esc(more)}</div>` : ''}
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <aside class="ck-panel cal-agenda-panel">
        <div class="ck-panel-head">
          <h3>${selectedDate ? esc(t('cal.agendaDay', { dt: fmtDate(selectedDate) })) : esc(t('cal.agendaUpcoming'))}</h3>
          <span class="ck-badge">${esc(agendaEvents.length)}</span>
        </div>

        <div class="cal-agenda-list">
          ${agendaEvents.length === 0
            ? `<p class="empty">${esc(t('cal.agendaEmpty'))}</p>`
            : agendaEvents.map((ev) => `
                <article class="cal-agenda-item cat-${esc(ev.category)}">
                  <div class="cal-agenda-top">
                    <span class="ck-badge cal-cat-badge cat-${esc(ev.category)}">${esc(t('cal.chip.' + ev.category))}</span>
                    <span class="hint">${esc(fmtDate(ev.date))}${ev.time ? ` · ${esc(ev.time.slice(0, 5))}` : ''}</span>
                  </div>
                  <div class="cal-agenda-title">${esc(ev.title)}</div>
                  ${ev.subtitle ? `<div class="cal-agenda-sub">${esc(ev.subtitle)}</div>` : ''}
                  ${ev.message ? `<div class="cal-agenda-msg">${esc(ev.message)}</div>` : ''}
                  <div class="cal-agenda-actions">
                    ${ev.category === 'demos' ? (
                      ev.linkedCustomer
                        ? `<button type="button" class="btn btn-ghost ck-btn-sm" data-open-cust="${esc(ev.linkedCustomer.id)}">✓ ${esc(t('cal.linkedOpen'))}</button>`
                        : (canCreate
                            ? `<button type="button" class="btn btn-primary ck-btn-sm" data-create-from-demo="${esc(ev.booking.id)}">→ ${esc(t('cal.createPractice'))}</button>`
                            : '')
                    ) : (
                      ev.customerId
                        ? `<button type="button" class="btn btn-ghost ck-btn-sm" data-open-cust="${esc(ev.customerId)}" data-open-tab="${esc(ev.openTab || 'stammdaten')}">${esc(t('radar.openCustomer'))} →</button>`
                        : ''
                    )}
                  </div>
                </article>
              `).join('')}
        </div>
      </aside>
    </div>
  `;

  $('#calPrevBtn', root)?.addEventListener('click', async () => {
    if (viewMonth === 0) { viewYear -= 1; viewMonth = 11; } else { viewMonth -= 1; }
    selectedDate = null;
    await fetchCalendarData();
    renderCalendar();
  });

  $('#calNextBtn', root)?.addEventListener('click', async () => {
    if (viewMonth === 11) { viewYear += 1; viewMonth = 0; } else { viewMonth += 1; }
    selectedDate = null;
    await fetchCalendarData();
    renderCalendar();
  });

  $('#calTodayBtn', root)?.addEventListener('click', async () => {
    const now = new Date();
    viewYear = now.getUTCFullYear();
    viewMonth = now.getUTCMonth();
    selectedDate = todayIso();
    await fetchCalendarData();
    renderCalendar();
  });

  $('#calRefreshBtn', root)?.addEventListener('click', () => mountCalendar());
  $('#calClearDateBtn', root)?.addEventListener('click', () => {
    selectedDate = null;
    renderCalendar();
  });

  root.querySelectorAll('[data-cal-chip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.getAttribute('data-cal-chip');
      if (activeFilters.has(cat)) activeFilters.delete(cat);
      else activeFilters.add(cat);
      renderCalendar();
    });
  });

  root.querySelectorAll('[data-cal-date]').forEach((cell) => {
    cell.addEventListener('click', (e) => {
      if (e.target.closest('[data-ev-id]')) return;
      const dt = cell.getAttribute('data-cal-date');
      selectedDate = selectedDate === dt ? null : dt;
      renderCalendar();
    });
  });

  root.querySelectorAll('[data-ev-id]').forEach((pill) => {
    pill.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = pill.getAttribute('data-ev-id');
      const ev = filtered.find((x) => x.id === id);
      if (!ev) return;
      if (ev.customerId && window.__praxuraOpenCustomer) {
        window.__praxuraOpenCustomer(ev.customerId, { tab: ev.openTab || 'stammdaten' });
      } else {
        selectedDate = ev.date;
        renderCalendar();
      }
    });
  });

  root.querySelectorAll('[data-open-cust]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-open-cust');
      const tab = btn.getAttribute('data-open-tab') || 'stammdaten';
      window.__praxuraOpenCustomer?.(id, { tab });
    });
  });

  root.querySelectorAll('[data-create-from-demo]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const demoId = btn.getAttribute('data-create-from-demo');
      const booking = bookings.find((b) => String(b.id) === String(demoId));
      if (!booking) return;
      btn.disabled = true;
      await createPracticeFromBooking(booking);
    });
  });
}

export async function mountCalendar() {
  if (!unsubLang) {
    unsubLang = onLangChange(() => {
      const el = $('#view-calendar');
      if (el && !el.hidden) renderCalendar();
    });
  }
  const root = $('#view-calendar');
  if (root && !customers.length && !bookingsApiRes) {
    root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  }
  await fetchCalendarData();
  renderCalendar();
}
