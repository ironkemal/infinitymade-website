// Praxura Cockpit — Befehlspalette (Strg/⌘ K): springen, Praxis finden, Aktion starten.
import { sb, $, esc, showView, canAccessView } from './app.js?v=20261204b';
import { t, setLang } from './i18n.js?v=20261221a';
import { icon, openLeadModal, openLeadDrawer, openLogModal } from './crm.js?v=20261204b';

const NAV = [
  ['cockpit', 'home', 'nav.today'], ['pipeline', 'pipeline', 'nav.pipeline'], ['calendar', 'calendar', 'nav.calendar'],
  ['customers', 'users', 'nav.customers'], ['praxen', 'shield', 'nav.praxen'], ['tickets', 'inbox', 'nav.tickets'], ['radar', 'flag', 'nav.radar'],
  ['boxes', 'box', 'nav.boxes'], ['growth', 'trend', 'nav.growth'], ['todo', 'tasks', 'nav.todo'],
  ['ausgaben', 'wallet', 'nav.ausgaben'], ['ki-costs', 'zap', 'nav.kiCosts'], ['ekip', 'bot', 'nav.ekip'], ['meetings', 'doc', 'nav.meetings'],
  ['decisions', 'scale', 'nav.decisions'], ['wissen', 'book', 'nav.wissen'], ['files', 'folder', 'nav.files'],
  ['fahrtenbuch', 'car', 'nav.fahrtenbuch'], ['team', 'shield', 'nav.team'],
];

function actions() {
  return [
    { ico: 'user-plus', label: t('crm.lead.new'), run: () => openLeadModal(null, (c) => openLeadDrawer(c.id)), kw: 'lead praxis kunde neu new yeni' },
    { ico: 'phone', label: t('cmdk.logContact'), run: () => open('', 'log'), kw: 'anruf call arama kontakt log' },
    { ico: 'megaphone', label: t('gr.newContent'), run: async () => { showView('growth'); }, kw: 'post beitrag content marketing içerik' },
    { ico: 'tasks', label: t('cmdk.newTask'), run: () => { showView('todo'); setTimeout(() => $('#addTodoBtn')?.click(), 120); }, kw: 'aufgabe task görev todo' },
    { ico: 'euro', label: t('cmdk.newExpense'), run: () => { showView('ausgaben'); setTimeout(() => $('#addExpenseBtn')?.click(), 160); }, kw: 'ausgabe beleg rechnung expense gider', view: 'ausgaben' },
    { ico: document.documentElement.dataset.theme === 'dark' ? 'sun' : 'moon', label: t('cmdk.theme'), run: () => globalThis.__praxuraToggleTheme?.(), kw: 'dark light hell dunkel tema theme' },
    { ico: 'globe', label: 'Deutsch', run: () => setLang('de'), kw: 'sprache language dil de' },
    { ico: 'globe', label: 'Türkçe', run: () => setLang('tr'), kw: 'sprache language dil tr' },
    { ico: 'globe', label: 'English', run: () => setLang('en'), kw: 'sprache language dil en' },
  ].filter((a) => !a.view || canAccessView(a.view));
}

let back = null, sel = 0, items = [], mode = 'all', searchSeq = 0, custCache = null;

function build() {
  back = document.createElement('div');
  back.className = 'cmdk-back';
  back.hidden = true;
  back.innerHTML = `
    <div class="cmdk" role="dialog" aria-modal="true" aria-label="${esc(t('shell.search'))}">
      <div class="cmdk-in">${icon('search')}<input id="cmdkInput" autocomplete="off" spellcheck="false"></div>
      <div class="cmdk-list" id="cmdkList"></div>
      <div class="cmdk-foot"><span><kbd>↑</kbd><kbd>↓</kbd> ${esc(t('cmdk.move'))}</span><span><kbd>↵</kbd> ${esc(t('cmdk.open'))}</span><span><kbd>Esc</kbd> ${esc(t('cmdk.close'))}</span></div>
    </div>`;
  document.body.appendChild(back);
  back.addEventListener('mousedown', (e) => { if (e.target === back) close(); });
  const inp = $('#cmdkInput', back);
  inp.addEventListener('input', () => refresh(inp.value));
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); items[sel]?.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); close(); }
  });
}

function move(d) {
  if (!items.length) return;
  sel = (sel + d + items.length) % items.length;
  paint();
  $('#cmdkList .is-sel')?.scrollIntoView({ block: 'nearest' });
}

const norm = (s) => String(s || '').toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');

async function customers() {
  if (custCache && Date.now() - custCache.at < 30000) return custCache.list;
  const { data } = await sb.from('ops_customers').select('id, display_name, address_city, lifecycle_stage, contact_name, contact_phone, contact_email, next_followup_at').order('display_name').limit(500);
  custCache = { at: Date.now(), list: data || [] };
  return custCache.list;
}

async function refresh(q) {
  const my = ++searchSeq;
  const nq = norm(q);
  const out = [];
  const cust = await customers();
  if (my !== searchSeq) return;
  const custHits = cust.filter((c) => !nq || norm([c.display_name, c.address_city, c.contact_name].join(' ')).includes(nq)).slice(0, nq ? 8 : 5);

  if (mode === 'log') {
    out.push({ sec: t('cmdk.pickPractice') });
    for (const c of (nq ? custHits : cust.slice(0, 8))) out.push({ ico: 'phone', label: c.display_name, meta: c.address_city || '', run: () => { close(); openLogModal(c, 'anruf'); } });
  } else {
    const acts = actions().filter((a) => !nq || norm(a.label + ' ' + a.kw).includes(nq));
    const nav = NAV.filter(([v]) => canAccessView(v)).filter(([v, , k]) => !nq || norm(t(k) + ' ' + v).includes(nq));
    if (mode === 'new') {
      out.push({ sec: t('cmdk.actions') }, ...acts.slice(0, 5).map((a) => ({ ...a, run: () => { close(); a.run(); } })));
    } else {
      if (custHits.length) {
        out.push({ sec: t('cmdk.practices') });
        for (const c of custHits) out.push({ ico: 'users', label: c.display_name, meta: [c.address_city, t('cust.stage.' + c.lifecycle_stage)].filter(Boolean).join(' · '), run: () => { close(); openLeadDrawer(c.id); } });
      }
      if (acts.length) { out.push({ sec: t('cmdk.actions') }); out.push(...acts.map((a) => ({ ...a, run: () => { close(); a.run(); } }))); }
      if (nav.length) { out.push({ sec: t('cmdk.goto') }); out.push(...nav.map(([v, ico, k]) => ({ ico, label: t(k), run: () => { close(); showView(v); } }))); }
    }
  }
  items = out.filter((x) => !x.sec);
  render(out);
  sel = 0; paint();
}

function render(out) {
  const list = $('#cmdkList', back);
  if (!items.length) { list.innerHTML = `<div class="cmdk-empty">${esc(t('cmdk.none'))}</div>`; return; }
  let i = 0;
  list.innerHTML = out.map((x) => x.sec
    ? `<div class="cmdk-sec">${esc(x.sec)}</div>`
    : `<div class="cmdk-item" data-i="${i++}">${icon(x.ico)}<span>${esc(x.label)}</span>${x.meta ? `<span class="cmdk-meta">${esc(x.meta)}</span>` : ''}</div>`).join('');
  list.querySelectorAll('.cmdk-item').forEach((el) => {
    el.addEventListener('mousemove', () => { const n = Number(el.dataset.i); if (n !== sel) { sel = n; paint(); } });
    el.addEventListener('click', () => items[Number(el.dataset.i)]?.run());
  });
}
function paint() { back.querySelectorAll('.cmdk-item').forEach((el) => el.classList.toggle('is-sel', Number(el.dataset.i) === sel)); }

export function open(q = '', m = 'all') {
  if (!back) build();
  mode = m;
  custCache = null;
  back.hidden = false;
  const inp = $('#cmdkInput', back);
  inp.value = q;
  inp.placeholder = t(m === 'log' ? 'cmdk.phLog' : m === 'new' ? 'cmdk.phNew' : 'cmdk.ph');
  refresh(q);
  setTimeout(() => inp.focus(), 10);
}
export function close() { if (back) back.hidden = true; }

export function initCmdk() {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  const key = $('#cmdkKey'); if (key) key.textContent = mac ? '⌘K' : 'Strg K';
  $('#cmdkOpen')?.addEventListener('click', () => open());
  $('#quickAdd')?.addEventListener('click', () => open('', 'new'));
  $('#quickLead')?.addEventListener('click', () => openLeadModal(null, (c) => openLeadDrawer(c.id)));
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); back && !back.hidden ? close() : open(); }
  });
}
