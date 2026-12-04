// Praxura Cockpit — Wachstum/Marketing: Inhalte planen, Kampagnen messen,
// Kanäle im Blick (Website, GEO-Datenseiten, Suchkonsolen, Social).
import { sb, state, $, esc, toast, fail, fmtDate, openModal, confirmDialog } from './app.js?v=20261204a';
import { t, onLangChange } from './i18n.js?v=20261204a';
import { GITHUB_REPO } from './config.js?v=20261204a';
import { icon, fmtEur0, relDay, memberChip, todayIso, addDays, SOURCES } from './crm.js?v=20261204a';

const KINDS = ['beitrag', 'video', 'artikel', 'kampagne', 'newsletter', 'sonstiges'];
const CHANNELS = ['linkedin', 'instagram', 'facebook', 'youtube', 'tiktok', 'blog', 'geo', 'google_ads', 'meta_ads', 'newsletter', 'sonstiges'];
const STATUSES = ['idee', 'in_arbeit', 'geplant', 'live', 'beendet'];
const BOARD = ['idee', 'in_arbeit', 'geplant', 'live'];

const LINKS = [
  { k: 'site', url: 'https://praxura.de', ico: 'globe' },
  { k: 'insights', url: 'https://praxura.de/blog/', ico: 'book' },
  { k: 'daten', url: 'https://praxura.de/daten/', ico: 'doc' },
  { k: 'gsc', url: 'https://search.google.com/search-console', ico: 'search' },
  { k: 'bing', url: 'https://www.bing.com/webmasters', ico: 'search' },
  { k: 'gads', url: 'https://ads.google.com', ico: 'megaphone' },
  { k: 'meta', url: 'https://business.facebook.com', ico: 'megaphone' },
  { k: 'linkedin', url: 'https://www.linkedin.com/feed/', ico: 'users' },
];

const ui = (globalThis.__praxuraGrowthUi ??= { tab: 'plan' });
let items = [];
let leads = [];
let geo = null;
let wired = false;

const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const monthStart = () => todayIso().slice(0, 8) + '01';

function cardHtml(it) {
  const late = it.publish_at && it.publish_at < todayIso() && ['idee', 'in_arbeit', 'geplant'].includes(it.status);
  return `
    <article class="deal" draggable="true" data-id="${esc(it.id)}" tabindex="0">
      <div class="deal-top">
        <span class="ch-tag ch-${esc(it.channel)}">${esc(t('gr.ch.' + it.channel))}</span>
        ${memberChip(it.owner_member_id)}
      </div>
      <div class="deal-name">${esc(it.title)}</div>
      <div class="deal-foot">
        <span class="hint">${esc(t('gr.kind.' + it.kind))}</span>
        ${it.publish_at ? `<span class="fu-chip ${late ? 'fu-overdue' : 'fu-later'}">${icon('calendar', 'i-sm')}${esc(relDay(it.publish_at))}</span>` : ''}
      </div>
    </article>`;
}

function renderPlan() {
  return `<div class="pboard pboard-4">${BOARD.map((s) => {
    const list = items.filter((i) => i.status === s && i.kind !== 'kampagne')
      .sort((a, b) => String(a.publish_at || '9999').localeCompare(String(b.publish_at || '9999')));
    return `<section class="pcol" data-stage="${s}">
      <header class="pcol-head"><span class="dot ${{ idee: 'violet', in_arbeit: 'amber', geplant: 'blue', live: 'green' }[s]}"></span>
        <span class="pcol-name">${esc(t('gr.st.' + s))}</span><span class="pcol-count">${list.length}</span></header>
      <div class="pcol-body" data-drop="${s}">
        ${list.map(cardHtml).join('') || `<div class="pcol-empty">—</div>`}
        ${s === 'idee' ? `<button class="pcol-add" data-add="beitrag">${icon('plus', 'i-sm')}${esc(t('gr.newIdea'))}</button>` : ''}
      </div></section>`;
  }).join('')}</div>`;
}

function renderCampaigns() {
  const list = items.filter((i) => i.kind === 'kampagne');
  if (!list.length) return `<div class="hero-empty"><div class="hero-empty-ico">${icon('megaphone', 'i-lg')}</div><h3>${esc(t('gr.camp.emptyT'))}</h3><p>${esc(t('gr.camp.empty'))}</p><button class="btn btn-primary" data-add="kampagne">${icon('plus', 'i-sm')}${esc(t('gr.newCampaign'))}</button></div>`;
  const tot = list.reduce((a, i) => ({ spend: a.spend + (Number(i.spend_eur) || 0), leads: a.leads + (Number(i.leads) || 0), clicks: a.clicks + (Number(i.clicks) || 0) }), { spend: 0, leads: 0, clicks: 0 });
  return `
    <div class="ck-table-wrap"><table class="ck-table">
      <thead><tr><th>${esc(t('gr.f.title'))}</th><th>${esc(t('gr.f.channel'))}</th><th>${esc(t('gr.f.status'))}</th><th>${esc(t('gr.f.period'))}</th>
        <th class="num-r">${esc(t('gr.f.budget'))}</th><th class="num-r">${esc(t('gr.f.spend'))}</th><th class="num-r">${esc(t('gr.f.clicks'))}</th><th class="num-r">CTR</th><th class="num-r">${esc(t('gr.f.leads'))}</th><th class="num-r">${esc(t('gr.cpl'))}</th></tr></thead>
      <tbody>${list.map((i) => {
        const ctr = i.impressions ? (100 * (i.clicks || 0) / i.impressions).toFixed(1) + ' %' : '—';
        const cpl = i.leads ? fmtEur0((Number(i.spend_eur) || 0) / i.leads) : '—';
        const pct = i.budget_eur ? Math.min(100, Math.round(100 * (Number(i.spend_eur) || 0) / i.budget_eur)) : null;
        return `<tr class="is-click" data-id="${esc(i.id)}">
          <td><div class="ck-cell-main">${esc(i.title)}</div>${i.url ? `<div class="ck-cell-sub">${esc(i.url.replace(/^https?:\/\//, '').slice(0, 40))}</div>` : ''}</td>
          <td><span class="ch-tag ch-${esc(i.channel)}">${esc(t('gr.ch.' + i.channel))}</span></td>
          <td><span class="ck-badge ${{ live: 'is-green', geplant: 'is-blue', beendet: '' }[i.status] || 'is-violet'}">${esc(t('gr.st.' + i.status))}</span></td>
          <td class="hint">${esc(fmtDate(i.publish_at) || '—')}${i.end_at ? ' – ' + esc(fmtDate(i.end_at)) : ''}</td>
          <td class="num-r">${esc(fmtEur0(i.budget_eur))}</td>
          <td class="num-r">${esc(fmtEur0(i.spend_eur))}${pct !== null ? `<div class="meter"><span style="width:${pct}%"></span></div>` : ''}</td>
          <td class="num-r">${esc(i.clicks ?? '—')}</td><td class="num-r">${esc(ctr)}</td>
          <td class="num-r">${esc(i.leads ?? '—')}</td><td class="num-r"><strong>${esc(cpl)}</strong></td>
        </tr>`;
      }).join('')}</tbody>
      <tfoot><tr><td colspan="5">${esc(t('gr.total'))}</td><td class="num-r">${esc(fmtEur0(tot.spend))}</td><td class="num-r">${tot.clicks}</td><td></td><td class="num-r">${tot.leads}</td><td class="num-r"><strong>${tot.leads ? esc(fmtEur0(tot.spend / tot.leads)) : '—'}</strong></td></tr></tfoot>
    </table></div>`;
}

function renderChannels() {
  const bySrc = new Map();
  for (const l of leads) { const k = l.lead_source || 'sonstiges'; bySrc.set(k, (bySrc.get(k) || 0) + 1); }
  const max = Math.max(1, ...bySrc.values());
  const srcRows = [...bySrc.entries()].sort((a, b) => b[1] - a[1]);
  return `
    <div class="grid-2">
      <section class="ck-panel">
        <div class="ck-panel-head"><h3>${esc(t('gr.src.title'))}</h3><span class="hint">${esc(t('gr.src.sub'))}</span></div>
        ${srcRows.length ? `<div class="bars">${srcRows.map(([k, n]) => `
          <div class="bar-row"><span class="bar-label">${esc(t('crm.src.' + k))}</span>
            <span class="bar-track"><span class="bar-fill" style="width:${Math.round(100 * n / max)}%"></span></span><span class="bar-n">${n}</span></div>`).join('')}</div>`
          : `<p class="empty">${esc(t('gr.src.empty'))}</p>`}
      </section>
      <section class="ck-panel">
        <div class="ck-panel-head"><h3>${esc(t('gr.geo.title'))}</h3><a class="btn btn-ghost btn-sm" href="https://praxura.de/daten/" target="_blank" rel="noopener">${icon('ext', 'i-sm')}</a></div>
        ${geo === null ? `<p class="empty">${esc(t('auth.loading'))}</p>` : geo.length ? `<ol class="feed">${geo.map((g) => `
          <li><span class="dot ${g.ok ? 'green' : 'amber'}"></span><div><div class="feed-t">${esc(g.msg)}</div><div class="hint">${esc(fmtDate(g.date))} · ${esc(relDay(g.date))}</div></div></li>`).join('')}</ol>`
          : `<p class="empty">${esc(t('gr.geo.none'))}</p>`}
      </section>
    </div>
    <section class="ck-panel" style="margin-top:16px">
      <div class="ck-panel-head"><h3>${esc(t('gr.links.title'))}</h3></div>
      <div class="link-grid">${LINKS.map((l) => `
        <a class="link-tile" href="${l.url}" target="_blank" rel="noopener">${icon(l.ico)}<div><div class="link-t">${esc(t('gr.link.' + l.k))}</div><div class="hint">${esc(l.url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</div></div>${icon('ext', 'i-sm link-ext')}</a>`).join('')}</div>
    </section>`;
}

function render() {
  const root = $('#view-growth');
  if (!root) return;
  const ms = monthStart();
  const in14 = addDays(todayIso(), 14);
  const liveMonth = items.filter((i) => i.status === 'live' && i.kind !== 'kampagne' && (i.publish_at || '') >= ms).length;
  const planned = items.filter((i) => ['geplant', 'in_arbeit'].includes(i.status) && i.publish_at && i.publish_at <= in14).length;
  const camps = items.filter((i) => i.kind === 'kampagne');
  const spend = camps.reduce((n, i) => n + (Number(i.spend_eur) || 0), 0);
  const cLeads = camps.reduce((n, i) => n + (Number(i.leads) || 0), 0);
  const leadsMonth = leads.filter((l) => (l.created_at || '') >= ms).length;

  root.innerHTML = `
    <div class="ck-head">
      <div><h2 class="ck-title">${esc(t('gr.title'))}</h2><p class="ck-sub">${esc(t('gr.sub'))}</p></div>
      <div class="ck-head-actions">
        <button class="btn" data-add="kampagne">${icon('megaphone', 'i-sm')}${esc(t('gr.newCampaign'))}</button>
        <button class="btn btn-primary" data-add="beitrag">${icon('plus', 'i-sm')}${esc(t('gr.newContent'))}</button>
      </div>
    </div>
    <div class="ck-kpi-grid">
      <div class="ck-kpi"><div class="ck-kpi-label">${esc(t('gr.kpi.leads'))}</div><div class="ck-kpi-val">${leadsMonth}</div><div class="ck-kpi-sub">${esc(t('gr.kpi.leadsSub'))}</div></div>
      <div class="ck-kpi"><div class="ck-kpi-label">${esc(t('gr.kpi.live'))}</div><div class="ck-kpi-val">${liveMonth}</div><div class="ck-kpi-sub">${esc(t('gr.kpi.liveSub'))}</div></div>
      <div class="ck-kpi"><div class="ck-kpi-label">${esc(t('gr.kpi.planned'))}</div><div class="ck-kpi-val">${planned}</div><div class="ck-kpi-sub">${esc(t('gr.kpi.plannedSub'))}</div></div>
      <div class="ck-kpi"><div class="ck-kpi-label">${esc(t('gr.kpi.spend'))}</div><div class="ck-kpi-val">${esc(fmtEur0(spend))}</div><div class="ck-kpi-sub">${esc(cLeads ? t('gr.kpi.cpl', { v: fmtEur0(spend / cLeads) }) : t('gr.kpi.noLeads'))}</div></div>
    </div>
    <div class="view-bar">
      <div class="seg">${['plan', 'kampagnen', 'kanaele'].map((k) => `<button class="seg-btn ${ui.tab === k ? 'is-on' : ''}" data-tab="${k}">${esc(t('gr.tab.' + k))}</button>`).join('')}</div>
    </div>
    ${ui.tab === 'plan' ? renderPlan() : ui.tab === 'kampagnen' ? renderCampaigns() : renderChannels()}`;

  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; render(); }));
  root.querySelectorAll('[data-add]').forEach((b) => b.addEventListener('click', () => openItemModal(null, b.dataset.add)));
  root.querySelectorAll('.deal, tr[data-id]').forEach((el) => el.addEventListener('click', () => openItemModal(items.find((i) => i.id === el.dataset.id))));

  let dragId = null;
  root.querySelectorAll('.deal').forEach((d) => {
    d.addEventListener('dragstart', (e) => { dragId = d.dataset.id; e.dataTransfer.setData('text/plain', dragId); d.classList.add('is-drag'); });
    d.addEventListener('dragend', () => { d.classList.remove('is-drag'); root.querySelectorAll('.is-over').forEach((x) => x.classList.remove('is-over')); });
  });
  root.querySelectorAll('[data-drop]').forEach((z) => {
    z.addEventListener('dragover', (e) => { e.preventDefault(); z.classList.add('is-over'); });
    z.addEventListener('dragleave', (e) => { if (!z.contains(e.relatedTarget)) z.classList.remove('is-over'); });
    z.addEventListener('drop', async (e) => {
      e.preventDefault(); z.classList.remove('is-over');
      const it = items.find((i) => i.id === (e.dataTransfer.getData('text/plain') || dragId));
      if (!it || it.status === z.dataset.drop) return;
      it.status = z.dataset.drop; render();
      const { error } = await sb.from('ops_content').update({ status: it.status }).eq('id', it.id);
      if (error) { fail(t('crm.err.save'), error); reload(); }
    });
  });
}

function openItemModal(existing = null, kind = 'beitrag') {
  const it = existing || { kind, channel: kind === 'kampagne' ? 'google_ads' : 'linkedin', status: 'idee', owner_member_id: state.me?.id };
  const sel = (list, cur, key) => list.map((v) => `<option value="${v}" ${v === cur ? 'selected' : ''}>${esc(t(key + v))}</option>`).join('');
  const isCamp = () => $('#g_kind')?.value === 'kampagne';
  openModal({
    title: existing ? it.title : t(kind === 'kampagne' ? 'gr.newCampaign' : 'gr.newContent'),
    bodyHTML: `
      <label class="fld"><span>${esc(t('gr.f.title'))} *</span><input id="g_title" value="${esc(it.title || '')}" maxlength="200"></label>
      <div class="row-2">
        <label class="fld"><span>${esc(t('gr.f.kind'))}</span><select id="g_kind">${sel(KINDS, it.kind, 'gr.kind.')}</select></label>
        <label class="fld"><span>${esc(t('gr.f.channel'))}</span><select id="g_ch">${sel(CHANNELS, it.channel, 'gr.ch.')}</select></label>
      </div>
      <div class="row-2">
        <label class="fld"><span>${esc(t('gr.f.status'))}</span><select id="g_st">${sel(STATUSES, it.status, 'gr.st.')}</select></label>
        <label class="fld"><span>${esc(t('crm.f.owner'))}</span><select id="g_owner"><option value="">—</option>${state.members.map((m) => `<option value="${m.id}" ${m.id === it.owner_member_id ? 'selected' : ''}>${esc(m.display_name)}</option>`).join('')}</select></label>
      </div>
      <div class="row-2">
        <label class="fld"><span>${esc(t('gr.f.date'))}</span><input id="g_date" type="date" value="${esc(it.publish_at || '')}"></label>
        <label class="fld g-camp"><span>${esc(t('gr.f.end'))}</span><input id="g_end" type="date" value="${esc(it.end_at || '')}"></label>
      </div>
      <label class="fld"><span>${esc(t('gr.f.url'))}</span><input id="g_url" type="url" value="${esc(it.url || '')}" placeholder="https://"></label>
      <div class="g-camp form-grid-3">
        <label class="fld"><span>${esc(t('gr.f.budget'))} (€)</span><input id="g_budget" type="number" min="0" value="${esc(it.budget_eur ?? '')}"></label>
        <label class="fld"><span>${esc(t('gr.f.spend'))} (€)</span><input id="g_spend" type="number" min="0" value="${esc(it.spend_eur ?? '')}"></label>
        <label class="fld"><span>${esc(t('gr.f.impr'))}</span><input id="g_impr" type="number" min="0" value="${esc(it.impressions ?? '')}"></label>
        <label class="fld"><span>${esc(t('gr.f.clicks'))}</span><input id="g_clicks" type="number" min="0" value="${esc(it.clicks ?? '')}"></label>
        <label class="fld"><span>${esc(t('gr.f.leads'))}</span><input id="g_leads" type="number" min="0" value="${esc(it.leads ?? '')}"></label>
      </div>
      <label class="fld"><span>${esc(t('gr.f.notes'))}</span><textarea id="g_notes" rows="4" placeholder="${esc(t('gr.f.notesPh'))}">${esc(it.notes || '')}</textarea></label>`,
    onOpen: (body) => {
      const sync = () => body.querySelectorAll('.g-camp').forEach((el) => { el.hidden = !isCamp(); });
      $('#g_kind', body).addEventListener('change', sync); sync();
    },
    actions: [
      ...(existing ? [{ label: t('common.delete'), kind: 'danger', onClick: () => { setTimeout(() => confirmDialog(t('common.delete'), it.title, async () => {
        const { error } = await sb.from('ops_content').delete().eq('id', it.id);
        if (error) { fail(t('crm.err.save'), error); return false; }
        toast(t('gr.deleted')); reload(); return true;
      }), 0); return true; } }] : []),
      { label: t('common.cancel'), onClick: () => true },
      {
        label: t('common.save'), kind: 'primary',
        onClick: async () => {
          const title = $('#g_title').value.trim();
          if (!title) { toast(t('crm.err.name'), true); return false; }
          const camp = isCamp();
          const row = {
            title, kind: $('#g_kind').value, channel: $('#g_ch').value, status: $('#g_st').value,
            owner_member_id: $('#g_owner').value || null,
            publish_at: $('#g_date').value || null, end_at: camp ? ($('#g_end').value || null) : null,
            url: $('#g_url').value.trim() || null, notes: $('#g_notes').value || null,
            budget_eur: camp ? num($('#g_budget').value) : null, spend_eur: camp ? num($('#g_spend').value) : null,
            impressions: camp ? num($('#g_impr').value) : null, clicks: camp ? num($('#g_clicks').value) : null, leads: camp ? num($('#g_leads').value) : null,
          };
          const { error } = existing
            ? await sb.from('ops_content').update(row).eq('id', existing.id)
            : await sb.from('ops_content').insert({ ...row, created_by: state.me?.id || null });
          if (error) { fail(t('crm.err.save'), error); return false; }
          toast(t('crm.toast.saved'));
          reload();
          return true;
        },
      },
    ],
  });
}

async function loadGeo() {
  try {
    const r = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits?path=daten&per_page=8`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error(String(r.status));
    const list = await r.json();
    geo = list.map((c) => ({ msg: c.commit.message.split('\n')[0].replace(/^chore\(daten\):\s*/, ''), date: c.commit.author.date, ok: /Tagesfreigabe/i.test(c.commit.message) }));
  } catch (e) { console.warn('[growth] GitHub', e); geo = []; }
  if (ui.tab === 'kanaele' && !$('#view-growth')?.hidden) render();
}

async function reload() {
  const [c, l] = await Promise.all([
    sb.from('ops_content').select('*').order('publish_at', { ascending: true, nullsFirst: false }),
    sb.from('ops_customers').select('id, lead_source, created_at, lifecycle_stage').gte('created_at', addDays(todayIso(), -90)),
  ]);
  if (c.error) fail(t('crm.err.load'), c.error);
  items = c.data || [];
  leads = l.data || [];
  render();
}

export async function mountGrowth() {
  if (!wired) {
    wired = true;
    onLangChange(() => { if (!$('#view-growth')?.hidden) render(); });
  }
  const root = $('#view-growth');
  if (root && !items.length) root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  if (geo === null) loadGeo();
  await reload();
}
