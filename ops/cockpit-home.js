// Praxura Cockpit — Heute: Was steht an? Wen anrufen, welche Demo, was brennt.
import { sb, state, $, esc, toast, fail, fmtDate, showView, myRole, memberById } from './app.js?v=20261224b';
import { t, onLangChange, getLang } from './i18n.js?v=20261224b';
import { getOverview, getDemoBookings, currentMonthUtc } from './cockpit-api.js?v=20261224b';
import {
  PIPE_STAGES, icon, fmtEur0, relDay, relTime, followupState, todayIso, addDays,
  openLeadDrawer, openLogModal, openLeadModal, onCrmChange, activityText,
} from './crm.js?v=20261224b';

let lastData = null;
let wired = false;

const isMissing = (err) => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || ''));
const fmtEur2 = (v) => (Number(v) || 0).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(target)) return null;
  return Math.ceil((target - new Date().setUTCHours(0, 0, 0, 0)) / 86400000);
}
const locale = () => ({ de: 'de-DE', tr: 'tr-TR', en: 'en-GB' }[getLang()] || 'de-DE');

async function fetchHomeData() {
  const role = myRole();
  const month = currentMonthUtc();
  const canSeeBilling = role === 'founder' || role === 'sales';
  const canSeeAlerts = role === 'founder' || role === 'tech' || role === 'support';
  const from = todayIso();
  const to = addDays(from, 14);
  const safe = (p) => Promise.resolve(p).catch((e) => ({ data: null, error: e }));

  const [cust, alerts, tickets, api, demo, acts, content, todos, kuend, faellig] = await Promise.all([
    safe(sb.from('ops_customers').select('id, display_name, lifecycle_stage, deployment_mode, itsg_cert_expires_at, avv_signed, next_followup_at, contact_name, contact_phone, contact_email, deal_value_eur, owner_member_id, fachbereich, address_city, vertrag_uebergabe_am')),
    canSeeAlerts ? safe(sb.from('ops_alerts').select('*').is('resolved_at', null).order('created_at', { ascending: false })) : { data: [] },
    safe(sb.from('ops_tickets').select('id, ticket_no, subject, practice_name, priority, status, source, created_at').neq('status', 'geloest').order('created_at', { ascending: false })),
    getOverview(month).catch(() => ({ ok: false, reason: 'offline' })),
    getDemoBookings(from, to).catch(() => ({ ok: false })),
    safe(sb.from('ops_activities').select('id, customer_id, kind, summary, occurred_at, created_by').neq('kind', 'stufe').order('occurred_at', { ascending: false }).limit(8)),
    safe(sb.from('ops_content').select('id, title, channel, status, publish_at, kind').gte('publish_at', addDays(from, -1)).lte('publish_at', addDays(from, 7)).order('publish_at')),
    safe(sb.from('ops_todos').select('id, seq_no, title, priority, category, assignee, done, parent_id').eq('done', false).is('parent_id', null).eq('assignee', state.me?.id || '00000000-0000-0000-0000-000000000000').order('sort_order', { ascending: true }).limit(40)),
    // Kundenbereich: feste Spalten, der Kündigungsgrund bleibt in der Schublade. Lesen dürfen nur founder und sales (RLS).
    canSeeBilling ? safe(sb.from('ops_kunden_kuendigungen').select('id, customer_id, art, eingegangen_at, berechnetes_ende').eq('status', 'eingegangen').order('eingegangen_at')) : { data: [] },
    canSeeBilling ? safe(sb.from('ops_kunden_rechnungen').select('id, customer_id, rechnungs_nr, betrag_cent, faellig_am').eq('art', 'rechnung').eq('status', 'offen').is('ausgeblendet_am', null).lt('faellig_am', from).order('faellig_am')) : { data: [] },
  ]);

  for (const [label, r] of [['Kunden', cust], ['Alerts', alerts], ['Tickets', tickets], ['Kündigungen', kuend], ['Rechnungen', faellig]]) {
    if (r?.error && !isMissing(r.error)) fail('Heute · ' + label, r.error);
  }
  return {
    role, month,
    customers: cust.data || [],
    kuendigungen: kuend.data || [],
    faellig: faellig.data || [],
    kundenFehler: Boolean(kuend.error || faellig.error),
    alerts: alerts.data || [],
    openTickets: tickets.data || [],
    api,
    demos: demo?.ok && Array.isArray(demo.data?.bookings) ? demo.data.bookings : [],
    acts: acts.data || [],
    content: content.data || [],
    todos: (todos.data || []).filter((x) => x.priority === 'hoch').slice(0, 5),
    todosAll: (todos.data || []).length,
  };
}

function greeting() {
  const h = new Date().getHours();
  return t(h < 11 ? 'home.hi.morning' : h < 18 ? 'home.hi.day' : 'home.hi.evening', { name: state.me?.display_name || '' });
}

function renderHome() {
  const root = $('#view-cockpit');
  if (!root || !lastData) return;
  const d = lastData;
  const role = d.role;
  const canSeeKi = role === 'founder' || role === 'tech';
  const overview = d.api?.ok ? d.api.data : null;
  const today = todayIso();
  const byId = new Map(d.customers.map((c) => [c.id, c]));

  // Agenda: fällige Wiedervorlagen + Demos heute/morgen
  const followups = d.customers
    .filter((c) => ['overdue', 'today'].includes(followupState(c)) && !['verloren', 'gekuendigt'].includes(c.lifecycle_stage))
    .sort((a, b) => String(a.next_followup_at).localeCompare(String(b.next_followup_at)));
  const demosSoon = d.demos.filter((b) => b.booking_date <= addDays(today, 1));
  const demosLater = d.demos.filter((b) => b.booking_date > addDays(today, 1));

  // Aktion nötig
  const sevRank = { critical: 0, warn: 1, info: 2 };
  const alerts = [...d.alerts].sort((a, b) => (sevRank[a.severity] ?? 9) - (sevRank[b.severity] ?? 9));
  const alertTicketIds = new Set(alerts.filter((a) => a.kind === 'ticket_urgent' && a.details?.ticket_id).map((a) => a.details.ticket_id));
  const urgentTickets = d.openTickets.filter((x) => ['kritisch', 'hoch'].includes(x.priority) && !alertTicketIds.has(x.id));
  // Anfragen aus dem Kundenbereich haben immer Priorität „normal“; ohne diese Zeile bliebe eine neue Anfrage hier unsichtbar.
  const neueAnfragen = d.openTickets.filter((x) => x.source === 'portal' && x.status !== 'wartet' && !urgentTickets.includes(x) && !alertTicketIds.has(x.id));
  const certs = d.customers.map((c) => ({ ...c, days: daysUntil(c.itsg_cert_expires_at) })).filter((c) => c.days !== null && c.days <= 60).sort((a, b) => a.days - b.days);
  const retirements = canSeeKi && Array.isArray(overview?.ki?.retirements) ? overview.ki.retirements.filter((r) => r.daysRemaining <= 180) : [];
  // Ohne Übergabetag laufen weder 60-Tage-Regel noch Mindestlaufzeit; ändern dürfen ihn nur founder und sales.
  const ohneUebergabe = ['founder', 'sales'].includes(role) ? d.customers.filter((c) => c.lifecycle_stage === 'aktiv' && !c.vertrag_uebergabe_am) : [];
  const actionCount = ohneUebergabe.length + d.kuendigungen.length + d.faellig.length + alerts.length + urgentTickets.length + neueAnfragen.length + certs.length + retirements.length;
  const praxis = (id) => byId.get(id)?.display_name || '—';
  const zeile = (farbe, titel, neben, knopf) => `<li class="aitem"><span class="dot ${farbe}"></span><div class="aitem-main"><div class="aitem-t">${esc(titel)}</div><div class="hint">${esc(neben)}</div></div>${knopf}</li>`;
  const zumKunden = (id) => `<button class="btn btn-sm" data-kunde="${esc(id)}">${esc(t('home.action.open'))}</button>`;

  // Pipeline
  const open = d.customers.filter((c) => ['lead', 'demo', 'angebot'].includes(c.lifecycle_stage));
  const openSum = open.reduce((n, c) => n + (Number(c.deal_value_eur) || 0), 0);
  const activeCrm = d.customers.filter((c) => c.lifecycle_stage === 'aktiv').length;
  const stageCounts = PIPE_STAGES.map((s) => [s, d.customers.filter((c) => c.lifecycle_stage === s).length]);
  const maxStage = Math.max(1, ...stageCounts.map(([, n]) => n));

  const summaryBits = [
    followups.length ? t('home.sum.follow', { n: followups.length }) : null,
    demosSoon.length ? t('home.sum.demos', { n: demosSoon.length }) : null,
    d.openTickets.length ? t('home.sum.tickets', { n: d.openTickets.length }) : null,
  ].filter(Boolean);

  const banner = !d.api?.ok
    ? `<div class="ck-banner ck-banner-info">${icon('alert', 'i-sm')}<span>${esc(d.api?.reason === 'NOT_CONFIGURED' ? t('common.apiNotConfigured') : t('common.apiOffline', { reason: d.api?.reason || 'offline' }))}</span></div>` : '';

  root.innerHTML = `
    <div class="today-head">
      <div>
        <h2 class="ck-title">${esc(greeting())}</h2>
        <p class="ck-sub">${esc(new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))}${summaryBits.length ? ' · ' + esc(summaryBits.join(' · ')) : ' · ' + esc(t('home.sum.calm'))}</p>
      </div>
      <div class="ck-head-actions">
        <button class="btn btn-ghost btn-icon" id="ckRefreshBtn" title="${esc(t('common.refresh'))}">${icon('refresh')}</button>
      </div>
    </div>
    ${banner}

    <div class="ck-kpi-grid">
      <button class="ck-kpi" data-goto="pipeline"><div class="ck-kpi-label">${esc(t('home.k.pipeline'))}</div><div class="ck-kpi-val">${open.length}</div><div class="ck-kpi-sub">${esc(openSum ? t('home.k.pipelineSub', { v: fmtEur0(openSum) }) : t('home.k.pipelineNone'))}</div></button>
      <button class="ck-kpi" data-goto="customers"><div class="ck-kpi-label">${esc(t('home.k.customers'))}</div><div class="ck-kpi-val">${activeCrm}</div><div class="ck-kpi-sub">${esc(t('home.k.customersSub', { saas: overview?.customers?.totalOwners ?? '—' }))}</div></button>
      <button class="ck-kpi" data-goto="calendar"><div class="ck-kpi-label">${esc(t('home.k.demos'))}</div><div class="ck-kpi-val">${d.demos.length}</div><div class="ck-kpi-sub">${esc(d.demos[0] ? t('home.kpi.demosNext', { dt: fmtDate(d.demos[0].booking_date), name: d.demos[0].company || d.demos[0].name || '' }) : t('home.kpi.demosNone'))}</div></button>
      <button class="ck-kpi ${urgentTickets.length ? 'is-alert' : ''}" data-goto="tickets"><div class="ck-kpi-label">${esc(t('home.kpi.openTickets'))}</div><div class="ck-kpi-val">${d.openTickets.length}</div><div class="ck-kpi-sub">${esc(t('home.kpi.openTicketsSub', { neu: d.openTickets.filter((x) => x.status === 'neu').length, urgent: d.openTickets.filter((x) => ['kritisch', 'hoch'].includes(x.priority)).length }))}</div></button>
      ${canSeeKi ? `<button class="ck-kpi" data-goto="ki-costs"><div class="ck-kpi-label">${esc(t('home.kpi.kiMonth', { month: d.month }))}</div><div class="ck-kpi-val">${overview ? esc(fmtEur2(overview.ki.totalCostEur)) : '—'}</div><div class="ck-kpi-sub">${overview ? esc(t('home.kpi.kiSub', { calls: overview.ki.calls, tokens: Number(overview.ki.totalTokens || 0).toLocaleString('de-DE') })) : esc(t('cust.noKiData'))}</div></button>` : ''}
    </div>

    <div class="today-grid">
      <div class="today-main">
        <section class="ck-panel">
          <div class="ck-panel-head"><h3>${esc(t('home.agenda.title'))}</h3><span class="ck-badge">${followups.length + demosSoon.length}</span>
            <button class="btn btn-sm" id="hNewLead">${icon('user-plus', 'i-sm')}${esc(t('shell.newLead'))}</button></div>
          <ul class="agenda">
            ${demosSoon.map((b) => `
              <li class="ag-item">
                <span class="ag-time">${esc(b.booking_date === today ? (b.booking_time || '').slice(0, 5) || t('crm.rel.today') : t('crm.rel.tomorrow') + ' ' + (b.booking_time || '').slice(0, 5))}</span>
                <span class="ag-ico ag-demo">${icon('video', 'i-sm')}</span>
                <div class="ag-main"><div class="ag-t">${esc(t('home.agenda.demo', { name: b.company || b.name || '—' }))}</div><div class="hint">${esc([b.name, b.email].filter(Boolean).join(' · '))}</div></div>
                <button class="btn btn-sm btn-ghost" data-goto="calendar">${esc(t('nav.calendar'))}</button>
              </li>`).join('')}
            ${followups.map((c) => {
              const tel = c.contact_phone ? c.contact_phone.replace(/[^\d+]/g, '') : '';
              const st = followupState(c);
              return `
              <li class="ag-item" data-lead="${esc(c.id)}">
                <span class="ag-time ${st === 'overdue' ? 'txt-red' : ''}">${esc(relDay(c.next_followup_at))}</span>
                <span class="ag-ico">${icon('phone', 'i-sm')}</span>
                <div class="ag-main"><div class="ag-t">${esc(c.display_name)} <span class="ck-badge stage-${esc(c.lifecycle_stage)}">${esc(t('cust.stage.' + c.lifecycle_stage))}</span></div>
                  <div class="hint">${esc([c.contact_name, c.contact_phone || c.contact_email].filter(Boolean).join(' · ') || t('home.agenda.noContact'))}</div></div>
                <div class="ag-btns">
                  ${tel ? `<a class="btn btn-sm" href="tel:${esc(tel)}" data-call="${esc(c.id)}" title="${esc(t('crm.do.call'))}">${icon('phone', 'i-sm')}</a>` : ''}
                  <button class="btn btn-sm" data-log="${esc(c.id)}">${esc(t('home.agenda.done'))}</button>
                </div>
              </li>`;
            }).join('')}
            ${!followups.length && !demosSoon.length ? `<li class="ag-empty">${icon('check')}<div><strong>${esc(t('home.agenda.emptyT'))}</strong><div class="hint">${esc(t('home.agenda.empty'))}</div></div></li>` : ''}
          </ul>
          ${demosLater.length ? `<div class="ag-later">${esc(t('home.agenda.later', { n: demosLater.length }))} <button class="btn btn-sm btn-ghost" data-goto="calendar">${esc(t('nav.calendar'))} ${icon('chev', 'i-sm')}</button></div>` : ''}
        </section>

        <section class="ck-panel">
          <div class="ck-panel-head"><h3>${esc(t('home.action.title'))}</h3>${actionCount || d.kundenFehler ? `<span class="ck-badge is-red">${actionCount || '!'}</span>` : `<span class="ck-badge is-green">${icon('check', 'i-sm')} OK</span>`}
            <button class="btn btn-sm btn-ghost" data-goto="radar">${esc(t('home.action.openRadar'))} ${icon('chev', 'i-sm')}</button></div>
          <ul class="alist">
            ${d.kundenFehler ? zeile('amber', t('home.action.kundenFehler'), '', '') : !actionCount ? `<li class="empty">${esc(t('home.action.empty'))}</li>` : ''}
            ${d.kuendigungen.map((k) => zeile('red', t('home.action.kuendigung', { name: praxis(k.customer_id) }), [t(`kb.kart.${k.art}`), k.art === 'geld_zurueck' && t('home.action.refund', { d: fmtDate(addDays(new Date(k.eingegangen_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }), 14)) }), t('home.action.eingang', { d: fmtDate(k.eingegangen_at) }), k.berechnetes_ende ? t('home.action.ende', { d: fmtDate(k.berechnetes_ende) }) : t('home.action.endeOffen')].filter(Boolean).join(' · '), zumKunden(k.customer_id))).join('')}
            ${d.faellig.map((r) => zeile('amber', t('home.action.faellig', { nr: r.rechnungs_nr, name: praxis(r.customer_id) }), `${fmtEur2(r.betrag_cent / 100)} · ${t('home.action.faelligSeit', { d: fmtDate(r.faellig_am) })}`, zumKunden(r.customer_id))).join('')}
            ${ohneUebergabe.map((c) => zeile('amber', t('home.action.noHandover', { name: c.display_name }), t('home.action.noHandoverHint'), zumKunden(c.id))).join('')}
            ${neueAnfragen.map((x) => zeile('blue', t('home.action.anfrage', { no: x.ticket_no, subject: x.subject }), [x.practice_name || '—', fmtDate(x.created_at)].join(' · '), `<button class="btn btn-sm" data-open-ticket-id="${esc(x.id)}">${esc(t('home.action.answer'))}</button>`)).join('')}
            ${alerts.map((a) => `<li class="aitem sev-${esc(a.severity)}"><span class="dot ${a.severity === 'critical' ? 'red' : a.severity === 'warn' ? 'amber' : 'blue'}"></span>
              <div class="aitem-main"><div class="aitem-t">${esc(a.title)}</div><div class="hint">${esc(a.kind)} · ${esc(fmtDate(a.created_at))}</div></div>
              <button class="btn btn-sm" data-resolve-alert="${esc(a.id)}">${esc(t('home.action.resolve'))}</button></li>`).join('')}
            ${urgentTickets.map((x) => `<li class="aitem"><span class="dot ${x.priority === 'kritisch' ? 'red' : 'amber'}"></span>
              <div class="aitem-main"><div class="aitem-t">${esc(t('home.action.ticketUrgent', { no: x.ticket_no, subject: x.subject, practice: x.practice_name || '—' }))}</div><div class="hint">${esc(fmtDate(x.created_at))}</div></div>
              <button class="btn btn-sm" data-open-ticket-id="${esc(x.id)}">${esc(t('nav.tickets'))}</button></li>`).join('')}
            ${certs.map((c) => `<li class="aitem"><span class="dot ${c.days <= 14 ? 'red' : 'amber'}"></span>
              <div class="aitem-main"><div class="aitem-t">${esc(t('home.action.certExpiry', { name: c.display_name }))}</div><div class="hint">ITSG · ${esc(fmtDate(c.itsg_cert_expires_at))} · ${esc(c.days < 0 ? t('common.expiredDays', { n: -c.days }) : t('common.daysLeft', { n: c.days }))}</div></div>
              <button class="btn btn-sm" data-goto="customers">${esc(t('nav.customers'))}</button></li>`).join('')}
            ${retirements.map((r) => `<li class="aitem"><span class="dot ${r.daysRemaining <= 45 ? 'red' : 'amber'}"></span>
              <div class="aitem-main"><div class="aitem-t">${esc(t('home.action.modelRetire', { model: r.model, resource: r.resource }))}</div><div class="hint">Azure · ${esc(r.retiresOn)} · ${esc(t('common.daysLeft', { n: r.daysRemaining }))}</div></div>
              <button class="btn btn-sm" data-goto="ki-costs">${esc(t('nav.kiCosts'))}</button></li>`).join('')}
          </ul>
        </section>

        ${d.todos.length ? `<section class="ck-panel">
          <div class="ck-panel-head"><h3>${esc(t('home.todos.title'))}</h3><span class="ck-badge">${d.todosAll}</span>
            <button class="btn btn-sm btn-ghost" data-goto="todo">${esc(t('nav.todo'))} ${icon('chev', 'i-sm')}</button></div>
          <ul class="alist">${d.todos.map((x) => `<li class="aitem"><span class="dot red"></span><div class="aitem-main"><div class="aitem-t"><span class="hint mono">#${esc(x.seq_no ?? '')}</span> ${esc(x.title)}</div><div class="hint">${esc(x.category || '')}</div></div></li>`).join('')}</ul>
        </section>` : ''}
      </div>

      <aside class="today-side">
        <section class="ck-panel">
          <div class="ck-panel-head"><h3>${esc(t('nav.pipeline'))}</h3><button class="btn btn-sm btn-ghost" data-goto="pipeline">${icon('chev', 'i-sm')}</button></div>
          <div class="bars">${stageCounts.map(([s, n]) => `
            <button class="bar-row is-click" data-goto="pipeline"><span class="bar-label">${esc(t('cust.stage.' + s))}</span>
              <span class="bar-track"><span class="bar-fill st-${s}" style="width:${n ? Math.max(6, Math.round(100 * n / maxStage)) : 0}%"></span></span><span class="bar-n">${n}</span></button>`).join('')}
          </div>
        </section>

        <section class="ck-panel">
          <div class="ck-panel-head"><h3>${esc(t('home.mkt.title'))}</h3><button class="btn btn-sm btn-ghost" data-goto="growth">${icon('chev', 'i-sm')}</button></div>
          ${d.content.length ? `<ul class="feed">${d.content.map((c) => `<li><span class="ch-tag ch-${esc(c.channel)}">${esc(t('gr.ch.' + c.channel))}</span><div><div class="feed-t">${esc(c.title)}</div><div class="hint">${esc(relDay(c.publish_at))} · ${esc(t('gr.st.' + c.status))}</div></div></li>`).join('')}</ul>`
            : `<p class="empty">${esc(t('home.mkt.empty'))}<br><button class="btn btn-sm" data-goto="growth" style="margin-top:10px">${esc(t('gr.newContent'))}</button></p>`}
        </section>

        <section class="ck-panel">
          <div class="ck-panel-head"><h3>${esc(t('home.feed.title'))}</h3></div>
          ${d.acts.length ? `<ul class="feed">${d.acts.map((a) => `<li class="is-click" data-lead="${esc(a.customer_id)}">
              <span class="avatar avatar-xs" style="background:${esc(memberById(a.created_by)?.color || 'var(--accent)')}">${esc((memberById(a.created_by)?.display_name || '?')[0])}</span>
              <div><div class="feed-t">${esc(byId.get(a.customer_id)?.display_name || '—')}: ${esc(activityText(a))}</div><div class="hint">${esc(t('crm.kind.' + a.kind))} · ${esc(relTime(a.occurred_at))}</div></div></li>`).join('')}</ul>`
            : `<p class="empty">${esc(t('home.feed.empty'))}</p>`}
        </section>
      </aside>
    </div>`;

  wire(root);
}

function wire(root) {
  $('#ckRefreshBtn', root)?.addEventListener('click', () => mountCockpit());
  $('#hNewLead', root)?.addEventListener('click', () => openLeadModal(null, (c) => openLeadDrawer(c.id)));
  root.querySelectorAll('[data-goto]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); showView(b.dataset.goto); }));
  root.querySelectorAll('[data-lead]').forEach((el) => el.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) return;
    openLeadDrawer(el.dataset.lead);
  }));
  const byId = (id) => lastData.customers.find((c) => c.id === id);
  root.querySelectorAll('[data-log]').forEach((b) => b.addEventListener('click', () => { const c = byId(b.dataset.log); if (c) openLogModal(c, 'anruf'); }));
  root.querySelectorAll('[data-call]').forEach((a) => a.addEventListener('click', () => { const c = byId(a.dataset.call); if (c) setTimeout(() => openLogModal(c, 'anruf'), 500); }));
  root.querySelectorAll('[data-kunde]').forEach((b) => b.addEventListener('click', async () => { (await import('./customers.js?v=20261224b')).openCustomerById(b.dataset.kunde, { tab: 'kundenbereich' }); }));
  root.querySelectorAll('[data-open-ticket-id]').forEach((b) => b.addEventListener('click', () => {
    if (window.__praxuraOpenTicket) window.__praxuraOpenTicket(b.dataset.openTicketId); else showView('tickets');
  }));
  root.querySelectorAll('[data-resolve-alert]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    const { error } = await sb.from('ops_alerts').update({ resolved_at: new Date().toISOString(), resolved_by: state.me?.id || null }).eq('id', b.dataset.resolveAlert);
    if (error) { b.disabled = false; return fail('Alert', error); }
    toast(t('home.action.resolvedToast'));
    mountCockpit();
  }));
}

export async function mountCockpit() {
  if (!wired) {
    wired = true;
    onLangChange(() => { if (!$('#view-cockpit')?.hidden) renderHome(); });
    onCrmChange(() => { if (!$('#view-cockpit')?.hidden) mountCockpit(); });
  }
  const root = $('#view-cockpit');
  if (root && !lastData) root.innerHTML = `<div class="skeleton-page"><div class="sk sk-h"></div><div class="sk sk-strip"></div><div class="sk sk-block"></div></div>`;
  lastData = await fetchHomeData();
  renderHome();
  globalThis.__praxuraNavCounts?.({ today: lastData.customers.filter((c) => ['overdue', 'today'].includes(followupState(c)) && !['verloren', 'gekuendigt'].includes(c.lifecycle_stage)).length, tickets: lastData.openTickets.length });
}
