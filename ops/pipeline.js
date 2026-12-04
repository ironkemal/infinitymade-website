// Praxura Cockpit — Pipeline: vom ersten Kontakt bis zum aktiven Kunden.
// Board (Ziehen = Stufe wechseln), Liste (nach Wiedervorlage) und Angebote.
import { sb, state, $, esc, toast, fail, fmtDate } from './app.js?v=20261204b';
import { t, onLangChange } from './i18n.js?v=20261204b';
import {
  PIPE_STAGES, SOURCES, FACH, icon, fmtEur0, relDay, relTime, followupState, memberChip,
  loadCustomers, loadActivities, setStage, openLeadModal, openLeadDrawer, openLostModal, onCrmChange,
} from './crm.js?v=20261204b';

const ui = (globalThis.__praxuraPipeUi ??= {
  tab: 'board', q: '', owner: 'all', fach: 'all', showLost: false, sort: 'follow',
});
let customers = [];
let lastAct = new Map();
let quotes = [];
let wired = false;

function filtered() {
  const q = ui.q.trim().toLowerCase();
  return customers.filter((c) => {
    if (ui.owner === 'me' && c.owner_member_id !== state.me?.id) return false;
    if (ui.owner !== 'all' && ui.owner !== 'me' && c.owner_member_id !== ui.owner) return false;
    if (ui.fach !== 'all' && c.fachbereich !== ui.fach) return false;
    if (q && ![c.display_name, c.contact_name, c.address_city, c.contact_email].some((v) => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  });
}

function fuChip(c) {
  const st = followupState(c);
  if (!st) return `<span class="fu-chip fu-none">${icon('clock', 'i-sm')}${esc(t('pipe.noFollow'))}</span>`;
  return `<span class="fu-chip fu-${st}">${icon('clock', 'i-sm')}${esc(relDay(c.next_followup_at))}</span>`;
}

function card(c) {
  const la = lastAct.get(c.id);
  return `
    <article class="deal" draggable="true" data-id="${esc(c.id)}" tabindex="0">
      <div class="deal-top">
        <div class="deal-name">${esc(c.display_name)}</div>
        ${memberChip(c.owner_member_id)}
      </div>
      <div class="deal-meta">${esc(t('cust.fach.' + c.fachbereich))}${c.address_city ? ' · ' + esc(c.address_city) : ''}${c.staff_count ? ' · ' + esc(t('pipe.staffN', { n: c.staff_count })) : ''}</div>
      <div class="deal-foot">
        ${fuChip(c)}
        ${c.deal_value_eur ? `<span class="deal-val">${esc(fmtEur0(c.deal_value_eur))}</span>` : ''}
      </div>
      ${la ? `<div class="deal-last">${esc(t('crm.kind.' + la.kind))} · ${esc(relTime(la.occurred_at))}</div>` : ''}
    </article>`;
}

function renderBoard(list) {
  const lost = list.filter((c) => c.lifecycle_stage === 'verloren');
  const cols = PIPE_STAGES.map((s) => {
    const items = list.filter((c) => c.lifecycle_stage === s)
      .sort((a, b) => String(a.next_followup_at || '9999').localeCompare(String(b.next_followup_at || '9999')));
    const sum = items.reduce((n, c) => n + (Number(c.deal_value_eur) || 0), 0);
    return `
      <section class="pcol" data-stage="${s}">
        <header class="pcol-head">
          <span class="dot ${{ lead: 'violet', demo: 'amber', angebot: 'blue', onboarding: 'blue', aktiv: 'green' }[s]}"></span>
          <span class="pcol-name">${esc(t('cust.stage.' + s))}</span>
          <span class="pcol-count">${items.length}</span>
          <span class="pcol-sum">${sum ? esc(fmtEur0(sum)) : ''}</span>
        </header>
        <div class="pcol-body" data-drop="${s}">
          ${items.map(card).join('') || `<div class="pcol-empty">${esc(t(s === 'lead' ? 'pipe.emptyLead' : 'pipe.emptyCol'))}</div>`}
          ${s === 'lead' ? `<button class="pcol-add" data-add>${icon('plus', 'i-sm')}${esc(t('crm.lead.new'))}</button>` : ''}
        </div>
      </section>`;
  }).join('');
  return `
    <div class="pboard">${cols}</div>
    <div class="pdrop-lost" data-drop="verloren">${icon('x', 'i-sm')} ${esc(t('pipe.dropLost'))}</div>
    ${ui.showLost && lost.length ? `
      <section class="ck-panel" style="margin-top:16px">
        <div class="ck-panel-head"><h3>${esc(t('cust.stage.verloren'))}</h3><span class="ck-badge">${lost.length}</span></div>
        ${renderTable(lost)}
      </section>` : ''}`;
}

function renderTable(list) {
  const rows = [...list].sort((a, b) => {
    if (ui.sort === 'value') return (Number(b.deal_value_eur) || 0) - (Number(a.deal_value_eur) || 0);
    if (ui.sort === 'name') return a.display_name.localeCompare(b.display_name);
    return String(a.next_followup_at || '9999').localeCompare(String(b.next_followup_at || '9999'));
  });
  if (!rows.length) return `<p class="empty">${esc(t('pipe.none'))}</p>`;
  return `
    <div class="ck-table-wrap"><table class="ck-table">
      <thead><tr>
        <th class="ck-sort" data-sort="name">${esc(t('crm.f.practice'))}</th>
        <th>${esc(t('crm.f.stage'))}</th>
        <th>${esc(t('crm.f.contact'))}</th>
        <th class="ck-sort" data-sort="follow">${esc(t('crm.f.followup'))}</th>
        <th>${esc(t('pipe.lastContact'))}</th>
        <th class="ck-sort num-r" data-sort="value">${esc(t('crm.f.value'))}</th>
        <th>${esc(t('crm.f.owner'))}</th>
      </tr></thead>
      <tbody>${rows.map((c) => {
        const la = lastAct.get(c.id);
        return `<tr class="is-click" data-id="${esc(c.id)}">
          <td><div class="ck-cell-main">${esc(c.display_name)}</div><div class="ck-cell-sub">${esc(t('cust.fach.' + c.fachbereich))}${c.address_city ? ' · ' + esc(c.address_city) : ''}</div></td>
          <td><span class="ck-badge stage-${esc(c.lifecycle_stage)}">${esc(t('cust.stage.' + c.lifecycle_stage))}</span></td>
          <td><div>${esc(c.contact_name || '—')}</div><div class="ck-cell-sub">${esc(c.contact_phone || c.contact_email || '')}</div></td>
          <td>${fuChip(c)}</td>
          <td class="hint">${la ? `${esc(t('crm.kind.' + la.kind))} · ${esc(relTime(la.occurred_at))}` : '—'}</td>
          <td class="num-r">${esc(fmtEur0(c.deal_value_eur))}</td>
          <td>${memberChip(c.owner_member_id) || '—'}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
}

function renderQuotes() {
  if (!quotes.length) return `<div class="ck-panel"><p class="empty">${esc(t('pipe.quotesEmpty'))}</p></div>`;
  const byId = new Map(customers.map((c) => [c.id, c]));
  const stCls = { entwurf: '', gesendet: 'is-blue', angenommen: 'is-green', bezahlt: 'is-green', abgelehnt: 'is-red', verfallen: 'is-amber' };
  return `
    <div class="ck-table-wrap"><table class="ck-table">
      <thead><tr>
        <th>${esc(t('pipe.q.no'))}</th><th>${esc(t('crm.f.practice'))}</th><th>${esc(t('pipe.q.status'))}</th>
        <th class="num-r">${esc(t('pipe.q.monthly'))}</th><th class="num-r">${esc(t('pipe.q.onetime'))}</th>
        <th>${esc(t('pipe.q.valid'))}</th><th>${esc(t('pipe.q.created'))}</th>
      </tr></thead>
      <tbody>${quotes.map((q) => {
        const c = byId.get(q.customer_id);
        const tot = q.totals || {};
        const exp = q.valid_until && q.valid_until < new Date().toISOString().slice(0, 10) && ['entwurf', 'gesendet'].includes(q.status);
        return `<tr class="is-click" data-id="${esc(q.customer_id)}">
          <td class="mono">${esc(q.quote_no || '—')}</td>
          <td><div class="ck-cell-main">${esc(c?.display_name || '—')}</div></td>
          <td><span class="ck-badge ${stCls[q.status] || ''}">${esc(t('pipe.q.st.' + q.status))}</span></td>
          <td class="num-r">${esc(fmtEur0(tot.regular_monthly_net ?? tot.monthly_base_eur))}</td>
          <td class="num-r">${esc(fmtEur0(tot.onetime_eur))}</td>
          <td class="${exp ? 'txt-red' : ''}">${esc(fmtDate(q.valid_until) || '—')}</td>
          <td class="hint">${esc(fmtDate(q.created_at))}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;
}

function render() {
  const root = $('#view-pipeline');
  if (!root) return;
  const list = filtered();
  const open = list.filter((c) => ['lead', 'demo', 'angebot'].includes(c.lifecycle_stage));
  const openSum = open.reduce((n, c) => n + (Number(c.deal_value_eur) || 0), 0);
  const due = list.filter((c) => ['overdue', 'today'].includes(followupState(c)) && !['verloren', 'gekuendigt'].includes(c.lifecycle_stage)).length;
  const won30 = list.filter((c) => c.lifecycle_stage === 'aktiv' && c.stage_changed_at && (Date.now() - new Date(c.stage_changed_at)) < 30 * 86400000).length;
  const boardList = list.filter((c) => PIPE_STAGES.includes(c.lifecycle_stage) || c.lifecycle_stage === 'verloren');

  root.innerHTML = `
    <div class="ck-head">
      <div>
        <h2 class="ck-title">${esc(t('pipe.title'))}</h2>
        <p class="ck-sub">${esc(t('pipe.sub', { n: open.length, sum: fmtEur0(openSum) }))}${due ? ` · <span class="txt-amber">${esc(t('pipe.dueN', { n: due }))}</span>` : ''}${won30 ? ` · ${esc(t('pipe.won30', { n: won30 }))}` : ''}</p>
      </div>
      <div class="ck-head-actions">
        <button class="btn btn-primary" data-add>${icon('plus', 'i-sm')}${esc(t('crm.lead.new'))}</button>
      </div>
    </div>

    <div class="view-bar">
      <div class="seg">
        ${['board', 'list', 'quotes'].map((k) => `<button class="seg-btn ${ui.tab === k ? 'is-on' : ''}" data-tab="${k}">${esc(t('pipe.tab.' + k))}${k === 'quotes' && quotes.length ? ` <span class="seg-n">${quotes.length}</span>` : ''}</button>`).join('')}
      </div>
      <div class="search-wrap">${icon('search', 'i-sm')}<input class="search" id="pipeQ" type="search" placeholder="${esc(t('pipe.searchPh'))}" value="${esc(ui.q)}"></div>
      <select class="search" id="pipeOwner" style="max-width:150px">
        <option value="all">${esc(t('pipe.owner.all'))}</option>
        <option value="me" ${ui.owner === 'me' ? 'selected' : ''}>${esc(t('pipe.owner.me'))}</option>
        ${state.members.map((m) => `<option value="${m.id}" ${ui.owner === m.id ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}
      </select>
      <select class="search" id="pipeFach" style="max-width:170px">
        <option value="all">${esc(t('pipe.fach.all'))}</option>
        ${FACH.map((f) => `<option value="${f}" ${ui.fach === f ? 'selected' : ''}>${esc(t('cust.fach.' + f))}</option>`).join('')}
      </select>
      ${ui.tab !== 'quotes' ? `<label class="chk-inline"><input type="checkbox" id="pipeLost" ${ui.showLost ? 'checked' : ''}><span>${esc(t('pipe.showLost'))}</span></label>` : ''}
    </div>

    ${customers.length === 0 && ui.tab !== 'quotes' ? `
      <div class="hero-empty">
        <div class="hero-empty-ico">${icon('target', 'i-lg')}</div>
        <h3>${esc(t('pipe.first.title'))}</h3>
        <p>${esc(t('pipe.first.text'))}</p>
        <button class="btn btn-primary" data-add>${icon('plus', 'i-sm')}${esc(t('crm.lead.new'))}</button>
      </div>` :
      ui.tab === 'board' ? renderBoard(boardList)
      : ui.tab === 'list' ? `<div>${renderTable(list.filter((c) => ui.showLost || c.lifecycle_stage !== 'verloren'))}</div>`
      : renderQuotes()}
  `;
  wire(root);
}

function wire(root) {
  root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => openLeadModal(null, (c) => openLeadDrawer(c.id))));
  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); }));
  root.querySelectorAll('[data-sort]').forEach((b) => b.addEventListener('click', () => { ui.sort = b.dataset.sort; render(); }));
  const q = $('#pipeQ', root);
  q?.addEventListener('input', () => { ui.q = q.value; clearTimeout(q._t); q._t = setTimeout(() => { render(); const n = $('#pipeQ'); n?.focus(); n?.setSelectionRange(n.value.length, n.value.length); }, 180); });
  $('#pipeOwner', root)?.addEventListener('change', (e) => { ui.owner = e.target.value; render(); });
  $('#pipeFach', root)?.addEventListener('change', (e) => { ui.fach = e.target.value; render(); });
  $('#pipeLost', root)?.addEventListener('change', (e) => { ui.showLost = e.target.checked; render(); });

  root.querySelectorAll('.deal, tr[data-id]').forEach((el) => {
    el.addEventListener('click', () => openLeadDrawer(el.dataset.id));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') openLeadDrawer(el.dataset.id); });
  });

  // Ziehen & Ablegen: Stufe wechseln
  let dragId = null;
  root.querySelectorAll('.deal').forEach((d) => {
    d.addEventListener('dragstart', (e) => {
      dragId = d.dataset.id; d.classList.add('is-drag');
      e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId);
      root.classList.add('is-dragging');
    });
    d.addEventListener('dragend', () => { d.classList.remove('is-drag'); root.classList.remove('is-dragging'); root.querySelectorAll('.is-over').forEach((x) => x.classList.remove('is-over')); });
  });
  root.querySelectorAll('[data-drop]').forEach((z) => {
    z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('is-over'); });
    z.addEventListener('dragleave', (e) => { if (!z.contains(e.relatedTarget)) z.classList.remove('is-over'); });
    z.addEventListener('drop', async (e) => {
      e.preventDefault(); z.classList.remove('is-over');
      const id = e.dataTransfer.getData('text/plain') || dragId;
      const c = customers.find((x) => x.id === id);
      const stage = z.dataset.drop;
      if (!c || c.lifecycle_stage === stage) return;
      if (stage === 'verloren') { openLostModal(c, () => reload()); return; }
      const before = { ...c };
      c.lifecycle_stage = stage; render(); // sofortige Rückmeldung, Speichern danach
      if (!(await setStage(before, stage, { silent: true }))) reload();
    });
  });
}

async function reload() {
  const [cust, acts, qRes] = await Promise.all([
    loadCustomers(),
    loadActivities(null, 400),
    sb.from('ops_customer_quotes').select('id, quote_no, customer_id, status, totals, valid_until, created_at').order('created_at', { ascending: false }),
  ]);
  customers = cust;
  lastAct = new Map();
  for (const a of acts) if (a.kind !== 'stufe' && !lastAct.has(a.customer_id)) lastAct.set(a.customer_id, a);
  quotes = qRes.error ? [] : (qRes.data || []);
  render();
}

export async function mountPipeline() {
  if (!wired) {
    wired = true;
    onCrmChange(() => { if (!$('#view-pipeline')?.hidden) reload(); });
    onLangChange(() => { if (!$('#view-pipeline')?.hidden) render(); });
  }
  const root = $('#view-pipeline');
  if (root && !customers.length) root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  await reload();
}
