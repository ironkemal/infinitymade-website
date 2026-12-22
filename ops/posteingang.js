// Praxura Cockpit — Seite „Posteingang“: Nachrichten von praxura.de, Tickets und Entwürfe des KI-Ekips in einer Liste.
// Die Ticketkarte zeichnet tickets.js. Text aus Webformularen ist fremd: immer durch esc().
import { sb, $, esc, fail, fmtDateTime, showView, myRole } from './app.js?v=20261226a';
import { t, extendDict, onLangChange } from './i18n.js?v=20261226a';
import { icon, relTime, fachText, oeffneKontakt, logActivity, onCrmChange } from './crm.js?v=20261226a';
import { ladeKontakte } from './customers.js?v=20261226a';
import { vorschlagHtml, bindeVorschlag } from './kontakte.js?v=20261226a';
import { ladeTickets, zeigeTicket, openNewTicketModal } from './tickets.js?v=20261226a';

extendDict('de', {
  'crm.src.ki': 'ChatGPT & Co.', 'crm.src.social': 'Social Media', 'crm.src.verband': 'Verband',
  'pe.open': 'Offen', 'pe.done': 'Erledigt', 'pe.search': 'Name, Betreff, E-Mail', 'pe.new': 'Neues Ticket', 'pe.empty': 'Alles beantwortet.', 'pe.emptyDone': 'Noch nichts erledigt.', 'pe.pick': 'Links eine Nachricht auswählen.',
  'pe.a.kontakt': 'Nachricht', 'pe.a.vormerkung': 'Vormerkung', 'pe.a.termin': 'Terminbuchung', 'pe.a.konto': 'Neues Konto', 'pe.a.ticket': 'Ticket', 'pe.a.entwurf': 'KI-Entwurf',
  'pe.answer': 'Per E-Mail antworten', 'pe.finish': 'Erledigt', 'pe.reopen': 'Wieder öffnen', 'pe.contact': 'Kontakt', 'pe.noText': 'Ohne Nachricht.', 'pe.when': 'Termin', 'pe.found': 'Aufmerksam geworden', 'pe.page': 'Seite', 'pe.replied': 'Auf Nachricht von praxura.de geantwortet', 'pe.ekip': 'Im KI-Ekip öffnen',
});
extendDict('tr', {
  'crm.src.ki': 'ChatGPT vb.', 'crm.src.social': 'Sosyal medya', 'crm.src.verband': 'Meslek birliği',
  'pe.open': 'Açık', 'pe.done': 'Biten', 'pe.search': 'İsim, konu, e-posta', 'pe.new': 'Yeni ticket', 'pe.empty': 'Hepsi cevaplandı.', 'pe.emptyDone': 'Henüz biten yok.', 'pe.pick': 'Soldan bir mesaj seç.',
  'pe.a.kontakt': 'Mesaj', 'pe.a.vormerkung': 'Ön kayıt', 'pe.a.termin': 'Randevu', 'pe.a.konto': 'Yeni hesap', 'pe.a.ticket': 'Ticket', 'pe.a.entwurf': 'YZ taslağı',
  'pe.answer': 'E-posta ile cevapla', 'pe.finish': 'Bitti', 'pe.reopen': 'Yeniden aç', 'pe.contact': 'Kişi', 'pe.noText': 'Mesaj yazılmamış.', 'pe.when': 'Randevu', 'pe.found': 'Bizi nereden duydu', 'pe.page': 'Sayfa', 'pe.replied': 'praxura.de mesajına cevap verildi', 'pe.ekip': 'KI-Ekip’te aç',
});
extendDict('en', {
  'crm.src.ki': 'ChatGPT etc.', 'crm.src.social': 'Social media', 'crm.src.verband': 'Association',
  'pe.open': 'Open', 'pe.done': 'Done', 'pe.search': 'Name, subject, email', 'pe.new': 'New ticket', 'pe.empty': 'Everything answered.', 'pe.emptyDone': 'Nothing done yet.', 'pe.pick': 'Pick a message on the left.',
  'pe.a.kontakt': 'Message', 'pe.a.vormerkung': 'Waitlist', 'pe.a.termin': 'Booking', 'pe.a.konto': 'New account', 'pe.a.ticket': 'Ticket', 'pe.a.entwurf': 'AI draft',
  'pe.answer': 'Reply by email', 'pe.finish': 'Done', 'pe.reopen': 'Reopen', 'pe.contact': 'Contact', 'pe.noText': 'No message.', 'pe.when': 'Appointment', 'pe.found': 'Heard about us', 'pe.page': 'Page', 'pe.replied': 'Replied to a message from praxura.de', 'pe.ekip': 'Open in AI crew',
});

const EKIP_OFFEN = ['kemalde', 'karantina', 'taslakta', 'hata'];
const ui = { offen: true, suche: '', wahl: null };
let eintraege = [], anfragen = [], bereit = false, geladen = false;
const root = () => $('#view-posteingang');
const karte = () => $('#peKarte');

async function laden() {
  const [a, tickets, ekip] = await Promise.all([
    sb.from('ops_anfragen').select('*').order('created_at', { ascending: false }).limit(300),
    ladeTickets(),
    myRole() === 'founder' ? sb.from('ops_ekip_durum').select('veri').maybeSingle() : { data: null },
    ladeKontakte(),
  ]);
  if (a.error) fail(t('nav.posteingang'), a.error);
  anfragen = a.data || [];
  eintraege = [
    ...anfragen.map((x) => ({ key: `a:${x.id}`, art: x.art, offen: !x.erledigt_at, titel: x.praxis || x.name, text: x.nachricht || x.name, mail: x.email, at: x.created_at, x })),
    ...tickets.map((x) => ({ key: `t:${x.id}`, art: 'ticket', offen: x.status !== 'geloest', dringend: ['kritisch', 'hoch'].includes(x.priority), titel: x.practice_name || x.contact_email || `#${x.ticket_no}`, text: x.subject, mail: x.contact_email, at: x.created_at, x })),
    ...(ekip.data?.veri?.isler || []).filter((x) => EKIP_OFFEN.includes(x.durum)).map((x) => ({ key: `e:${x.id}`, art: 'entwurf', offen: true, dringend: !!x.acil, titel: x.ad, text: x.neden, at: x.at, x })),
  ].sort((p, q) => Number(q.offen && !!q.dringend) - Number(p.offen && !!p.dringend) || String(q.at).localeCompare(String(p.at)));
  geladen = true;
  globalThis.__praxuraNavCounts?.({ posteingang: eintraege.filter((e) => e.offen).length });
}

function zeichneListe() {
  const el = $('#peListe'); if (!el) return;
  root().querySelectorAll('[data-offen-w]').forEach((b) => {
    const o = b.dataset.offenW === '1';
    b.classList.toggle('is-on', o === ui.offen); b.setAttribute('aria-pressed', String(o === ui.offen));
    b.querySelector('.seg-n').textContent = String(eintraege.filter((e) => e.offen === o).length);
  });
  const q = ui.suche.trim().toLocaleLowerCase('de');
  const liste = eintraege.filter((e) => (q ? [e.titel, e.text, e.mail, e.x.name, e.x.ticket_no].join(' ').toLocaleLowerCase('de').includes(q) : e.offen === ui.offen));
  el.innerHTML = liste.length ? liste.map((e) => `<button type="button" class="lk-zeile ${e.key === ui.wahl ? 'is-on' : ''}" data-key="${esc(e.key)}" ${e.key === ui.wahl ? 'aria-current="true"' : ''}>
      <span class="lk-oben"><strong>${esc(e.titel)}</strong><span class="hint">${esc(relTime(e.at))}</span></span>
      <span class="lk-unten"><span>${esc(e.text || '')}</span><span class="lk-stand ${e.dringend && e.offen ? 'txt-red' : ''}">${esc(t('pe.a.' + e.art))}</span></span></button>`).join('')
    : `<p class="empty">${esc(t(q ? 'kt.nohit' : ui.offen ? 'pe.empty' : 'pe.emptyDone'))}</p>`;
}

function zeichneKarte() {
  const el = karte(); if (!el) return;
  el.removeAttribute('data-offen');
  const e = eintraege.find((x) => x.key === ui.wahl);
  root().querySelector('.lk').classList.toggle('hat-wahl', !!e);
  if (!e) { el.innerHTML = `<p class="empty">${esc(t('pe.pick'))}</p>`; return; }
  el.innerHTML = `<button type="button" class="btn btn-ghost btn-sm lk-zurueck" id="peZurueck">${icon('chev', 'i-sm')}${esc(t('kt.back'))}</button><div id="peInhalt"></div>`;
  $('#peZurueck', el).addEventListener('click', () => waehle(null));
  const ziel = $('#peInhalt', el);
  if (e.art === 'ticket') zeigeTicket(ziel, e.x.id, async (weg) => { if (weg) ui.wahl = null; await laden(); zeichneListe(); if (weg) zeichneKarte(); });
  else if (e.art === 'entwurf') zeichneEntwurf(ziel, e.x); else zeichneAnfrage(ziel, e.x);
}

function zeichneEntwurf(el, j) {
  el.innerHTML = `<header class="kt-kopf"><div class="kt-name"><h2>${esc(j.ad)}</h2><div class="hint">${esc(t('pe.a.entwurf'))} · ${esc(fmtDateTime(j.at))}</div></div><div class="kt-tun"><button type="button" class="btn btn-primary" id="peEkip">${esc(t('pe.ekip'))}</button></div></header>${j.neden ? `<p class="pe-text">${esc(j.neden)}</p>` : ''}`;
  $('#peEkip', el).addEventListener('click', () => showView('ekip'));
}

function zeichneAnfrage(el, a) {
  const offen = !a.erledigt_at;
  const daten = [[t('pe.when'), a.termin_am && fmtDateTime(a.termin_am)], [t('crm.f.practice'), a.praxis], [t('crm.f.fach'), fachText(a.fachbereich)], [t('pe.found'), a.gefunden_ueber && t('crm.src.' + a.gefunden_ueber)], [t('pe.page'), [a.seite, a.kampagne].filter(Boolean).join(' · ')]].filter(([, v]) => v);
  const antwort = `mailto:${a.email}?subject=${encodeURIComponent('Ihre Nachricht an Praxura')}`;
  el.innerHTML = `
    <header class="kt-kopf">
      <div class="kt-name"><h2>${esc(a.name)}</h2><div class="hint">${esc(t('pe.a.' + a.art))} · ${esc(fmtDateTime(a.created_at))} · ${esc(a.email)}</div></div>
      <div class="kt-tun">
        <button type="button" class="btn" id="peKontakt">${esc(t('pe.contact'))}</button>
        <button type="button" class="btn" id="peFertig">${esc(t(offen ? 'pe.finish' : 'pe.reopen'))}</button>
        ${offen ? `<a class="btn btn-primary" id="peAntwort" href="${esc(antwort)}">${esc(t('pe.answer'))}</a>` : ''}
      </div>
    </header>
    ${vorschlagHtml(a)}
    <p class="pe-text ${a.nachricht && !a.text_zurueckgehalten ? '' : 'hint'}">${esc(a.text_zurueckgehalten ? t('kt.withheld') : a.nachricht || t('pe.noText'))}</p>
    <dl class="kv">${daten.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`;
  bindeVorschlag(el, anfragen, async () => { await laden(); zeichneListe(); zeichneKarte(); });
  $('#peKontakt', el).addEventListener('click', () => oeffneKontakt(a.customer_id));
  const erledige = async (auf) => {
    const { error } = await sb.rpc('ops_anfrage_erledigt', { p_id: a.id, p_offen: auf });
    if (error) { fail(t('pe.finish'), error); return; }
    if (!auf) ui.wahl = null;
    await laden(); zeichneListe(); zeichneKarte();
  };
  $('#peFertig', el).addEventListener('click', (e) => { e.currentTarget.disabled = true; erledige(!offen); });
  $('#peAntwort', el)?.addEventListener('click', () => { logActivity({ customer_id: a.customer_id, kind: 'email', summary: t('pe.replied') }); });
}

function waehle(key) { ui.wahl = key; zeichneListe(); zeichneKarte(); }

/** Ticket oder Nachricht von außen öffnen (Heute, Aufgaben, Suche). */
globalThis.__praxuraOpenTicket = async (id, art = 't') => {
  ui.wahl = id ? `${art}:${id}` : null; ui.suche = '';
  const war = geladen;
  showView('posteingang');
  if (war) { await laden(); ui.offen = eintraege.find((e) => e.key === ui.wahl)?.offen ?? true; zeichneListe(); zeichneKarte(); }
};

export async function mountPosteingang() {
  const r = root();
  if (!bereit) {
    bereit = true;
    onLangChange(() => { r.innerHTML = ''; if (!r.hidden) mountPosteingang(); });
    onCrmChange(async () => { if (r.hidden || karte()?.hasAttribute('data-offen')) return; await laden(); zeichneListe(); });
  }
  if (!$('#peListe', r)) {
    r.innerHTML = `
      <div class="lk">
        <section class="lk-links">
          <div class="lk-kopf">
            <div class="seg">${[['1', 'pe.open'], ['0', 'pe.done']].map(([w, k]) => `<button type="button" class="seg-btn" data-offen-w="${w}">${esc(t(k))} <span class="seg-n"></span></button>`).join('')}</div>
            <div class="lk-suche"><input type="search" id="peSuche" aria-label="${esc(t('pe.search'))}" placeholder="${esc(t('pe.search'))}" value="${esc(ui.suche)}"><button type="button" class="btn" id="peNeu" title="${esc(t('pe.new'))}" aria-label="${esc(t('pe.new'))}">${icon('plus', 'i-sm')}</button></div>
          </div>
          <div class="lk-liste" id="peListe"><p class="empty">${esc(t('auth.loading'))}</p></div>
        </section>
        <section class="lk-karte" id="peKarte"></section>
      </div>`;
    r.querySelectorAll('[data-offen-w]').forEach((b) => b.addEventListener('click', () => { ui.offen = b.dataset.offenW === '1'; ui.suche = ''; $('#peSuche').value = ''; waehle(null); }));
    $('#peSuche', r).addEventListener('input', (e) => { ui.suche = e.target.value; zeichneListe(); });
    $('#peNeu', r).addEventListener('click', openNewTicketModal);
    $('#peListe', r).addEventListener('click', (e) => { const b = e.target.closest('[data-key]'); if (b) waehle(b.dataset.key); });
    karte().addEventListener('input', () => karte().setAttribute('data-offen', ''));
  }
  if (karte().hasAttribute('data-offen')) return;
  await laden();
  const e = eintraege.find((x) => x.key === ui.wahl); if (e) ui.offen = e.offen;
  zeichneListe(); if (!karte().hasAttribute('data-offen')) zeichneKarte();
}
