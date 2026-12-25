// Praxura Cockpit — Heute: eine einzige Liste mit dem, was ansteht. Dringendes oben, je Zeile ein Knopf.
import { sb, state, $, esc, toast, fail, fmtDate, showView, myRole } from './app.js?v=20261225b';
import { t, extendDict, onLangChange, getLang } from './i18n.js?v=20261225b';
import { getOverview, getDemoBookings, currentMonthUtc } from './cockpit-api.js?v=20261225b';
import { icon, relDay, followupState, todayIso, addDays, openLogModal, oeffneKontakt, onCrmChange } from './crm.js?v=20261225b';

extendDict('de', { 'hm.now': 'Jetzt', 'hm.soon': 'Demnächst', 'hm.calmT': 'Nichts offen', 'hm.calm': 'Neue Nachrichten und Termine erscheinen hier von selbst.', 'hm.open': 'Öffnen', 'hm.answer': 'Antworten', 'hm.done': 'Erledigt',
  'hm.msg': 'Nachricht von {name}', 'hm.vormerkung': '{name} hat sich vorgemerkt', 'hm.termin': '{name} hat einen Termin gebucht', 'hm.konto': '{name} hat ein Konto angelegt', 'hm.demo': 'Demo mit {name}', 'hm.call': '{name} melden', 'hm.avv': 'AVV fehlt: {name}', 'hm.gkv': 'Neue §302-Fassung gilt ab 01.02.2027 (TP5, V22)', 'hm.offline': 'Der Server antwortet nicht. Termine und KI-Angaben fehlen hier.' });
extendDict('tr', { 'hm.now': 'Şimdi', 'hm.soon': 'Yakında', 'hm.calmT': 'Açık iş yok', 'hm.calm': 'Yeni mesajlar ve randevular buraya kendiliğinden düşer.', 'hm.open': 'Aç', 'hm.answer': 'Cevapla', 'hm.done': 'Tamam',
  'hm.msg': '{name} yazdı', 'hm.vormerkung': '{name} ön kayıt yaptı', 'hm.termin': '{name} randevu aldı', 'hm.konto': '{name} hesap açtı', 'hm.demo': '{name} ile demo', 'hm.call': '{name} ile görüş', 'hm.avv': 'AVV eksik: {name}', 'hm.gkv': 'Yeni §302 sürümü 01.02.2027’de başlıyor (TP5, V22)', 'hm.offline': 'Sunucu cevap vermiyor. Randevular ve YZ bilgileri burada eksik.' });
extendDict('en', { 'hm.now': 'Now', 'hm.soon': 'Coming up', 'hm.calmT': 'Nothing open', 'hm.calm': 'New messages and bookings appear here automatically.', 'hm.open': 'Open', 'hm.answer': 'Reply', 'hm.done': 'Done',
  'hm.msg': 'Message from {name}', 'hm.vormerkung': '{name} joined the waitlist', 'hm.termin': '{name} booked an appointment', 'hm.konto': '{name} opened an account', 'hm.demo': 'Demo with {name}', 'hm.call': 'Contact {name}', 'hm.avv': 'DPA missing: {name}', 'hm.gkv': 'New §302 version applies from 01.02.2027 (TP5, V22)', 'hm.offline': 'The server is not responding. Appointments and AI data are missing here.' });

const GKV_WECHSEL = '2027-02-01';
let daten = null, bereit = false;

const fehlt = (err) => !!err && (err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || ''));
const euro = (cent) => (cent / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
const tageBis = (d) => (d ? Math.round((new Date(`${String(d).slice(0, 10)}T00:00:00Z`).getTime() - new Date(`${todayIso()}T00:00:00Z`).getTime()) / 864e5) : null);
const locale = () => ({ de: 'de-DE', tr: 'tr-TR', en: 'en-GB' }[getLang()] || 'de-DE');

async function lade() {
  const role = myRole();
  const geld = ['founder', 'sales'].includes(role), technik = ['founder', 'tech'].includes(role);
  const heute = todayIso();
  const leer = Promise.resolve({ data: [] });
  const sicher = (p) => Promise.resolve(p).catch((e) => ({ data: null, error: e }));
  const [kunden, anfragen, tickets, alerts, kuend, faellig, todos, content, api, demos] = await Promise.all([
    sicher(sb.from('ops_customers').select('id, display_name, lifecycle_stage, itsg_cert_expires_at, avv_signed, next_followup_at, contact_name, contact_phone, contact_email, vertrag_uebergabe_am')),
    sicher(sb.from('ops_anfragen').select('id, customer_id, art, name, email, praxis, nachricht, termin_am, created_at').is('erledigt_at', null).order('created_at')),
    sicher(sb.from('ops_tickets').select('id, ticket_no, subject, practice_name, priority, status, source, created_at').neq('status', 'geloest').order('created_at')),
    role === 'sales' ? leer : sicher(sb.from('ops_alerts').select('*').is('resolved_at', null).order('created_at', { ascending: false })),
    // Feste Spalten, der Kündigungsgrund bleibt in der Karte. Lesen dürfen nur founder und sales (RLS).
    geld ? sicher(sb.from('ops_kunden_kuendigungen').select('id, customer_id, art, eingegangen_at, berechnetes_ende').eq('status', 'eingegangen').order('eingegangen_at')) : leer,
    geld ? sicher(sb.from('ops_kunden_rechnungen').select('id, customer_id, rechnungs_nr, betrag_cent, faellig_am').eq('art', 'rechnung').eq('status', 'offen').is('ausgeblendet_am', null).lt('faellig_am', heute).order('faellig_am')) : leer,
    sicher(sb.from('ops_todos').select('id, seq_no, title, category').eq('done', false).is('parent_id', null).eq('priority', 'hoch').eq('assignee', state.me?.id || '00000000-0000-0000-0000-000000000000').order('sort_order', { ascending: true }).limit(5)),
    sicher(sb.from('ops_content').select('id, title, channel, status, publish_at').in('status', ['idee', 'in_arbeit', 'geplant']).gte('publish_at', heute).lte('publish_at', addDays(heute, 7)).order('publish_at')),
    technik ? getOverview(currentMonthUtc()).catch(() => ({ ok: false })) : { ok: true, data: null },
    getDemoBookings(heute, addDays(heute, 14)).catch(() => ({ ok: false })),
  ]);
  for (const [was, r] of [['Kontakte', kunden], ['Nachrichten', anfragen], ['Tickets', tickets], ['Alerts', alerts], ['Kündigungen', kuend], ['Rechnungen', faellig]]) if (r?.error && !fehlt(r.error)) fail('Heute · ' + was, r.error);
  return {
    role, technik, geld, kunden: kunden.data || [], anfragen: anfragen.data || [], tickets: tickets.data || [], alerts: alerts.data || [], kuend: kuend.data || [], faellig: faellig.data || [],
    kundenFehler: Boolean(kuend.error || faellig.error), todos: todos.data || [], content: content.data || [], api, offline: !api?.ok || !demos?.ok,
    demos: demos?.ok && Array.isArray(demos.data?.bookings) ? demos.data.bookings : [],
  };
}

/** Alles, was ansteht, als gleichförmige Zeilen: { rang, farbe, titel, neben, wann, knopf, tun }. Rang 0 bis 2 = jetzt, 3 = demnächst. */
function zeilen(d) {
  const out = [], heute = todayIso(), morgen = addDays(heute, 1);
  const name = (id) => d.kunden.find((c) => c.id === id)?.display_name || '—';
  const zu = (id, tab) => () => oeffneKontakt(id, tab);
  const neu = (z) => out.push(z);
  if (d.kundenFehler) neu({ rang: 0, farbe: 'amber', titel: t('home.action.kundenFehler') });
  for (const k of d.kuend) {
    const frist = k.art === 'geld_zurueck' && t('home.action.refund', { d: fmtDate(addDays(new Date(k.eingegangen_at).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' }), 14)) });
    neu({ rang: 0, farbe: 'red', titel: t('home.action.kuendigung', { name: name(k.customer_id) }), neben: [t(`kb.kart.${k.art}`), frist, k.berechnetes_ende && `${t('kb.end')} ${fmtDate(k.berechnetes_ende)}`].filter(Boolean).join(' · '), knopf: t('hm.open'), tun: zu(k.customer_id, 'kundenbereich') });
  }
  for (const a of d.anfragen) neu({ rang: 0, farbe: 'blue', titel: t(a.art === 'kontakt' ? 'hm.msg' : `hm.${a.art}`, { name: a.praxis || a.name }), neben: a.termin_am ? new Date(a.termin_am).toLocaleString(locale(), { weekday: 'short', day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : a.nachricht || a.name, knopf: t(a.art === 'kontakt' ? 'hm.answer' : 'hm.open'), tun: () => globalThis.__praxuraOpenTicket(a.id, 'a') });
  const alarmTickets = new Set(d.alerts.filter((a) => a.kind === 'ticket_urgent').map((a) => a.details?.ticket_id));
  for (const x of d.tickets) {
    const eilig = ['kritisch', 'hoch'].includes(x.priority) || alarmTickets.has(x.id);
    if (!eilig && (x.source !== 'portal' || x.status === 'wartet')) continue;
    neu({ rang: eilig ? 0 : 1, farbe: eilig ? 'red' : 'blue', titel: x.subject, neben: [`#${x.ticket_no}`, x.practice_name].filter(Boolean).join(' · '), knopf: t('hm.answer'), tun: () => globalThis.__praxuraOpenTicket(x.id) });
  }
  for (const a of d.alerts) if (a.kind !== 'ticket_urgent') neu({ rang: a.severity === 'critical' ? 0 : 2, farbe: a.severity === 'critical' ? 'red' : 'amber', titel: a.title, neben: fmtDate(a.created_at), knopf: t('hm.done'), tun: () => alarmWeg(a.id) });
  const gebucht = new Set(d.anfragen.filter((a) => a.art === 'termin').map((a) => a.email)); // steht oben als neue Buchung
  for (const b of d.demos) {
    if (gebucht.has(String(b.email || '').toLowerCase())) continue;
    const bald = b.booking_date <= morgen;
    neu({ rang: bald ? 1 : 3, farbe: 'violet', titel: t('hm.demo', { name: b.company || b.name || b.email || '—' }), neben: b.name || '', wann: `${relDay(b.booking_date)} ${String(b.booking_time || '').slice(0, 5)}`, tag: b.booking_date, knopf: t('hm.open'), tun: () => showView('calendar') });
  }
  const mitNachricht = new Set(d.anfragen.map((a) => a.customer_id)); // steht schon oben, nicht doppelt
  for (const c of d.kunden) {
    const weg = ['verloren', 'gekuendigt'].includes(c.lifecycle_stage), fu = followupState(c);
    if (weg) continue;
    if (fu && !mitNachricht.has(c.id) && (fu !== 'later' || String(c.next_followup_at) <= addDays(heute, 7))) neu({ rang: fu === 'later' ? 3 : 1, farbe: fu === 'overdue' ? 'red' : 'green', titel: t('hm.call', { name: c.display_name }), neben: [c.contact_name, c.contact_phone || c.contact_email].filter(Boolean).join(' · '), wann: relDay(c.next_followup_at), tag: c.next_followup_at, knopf: t('hm.done'), tun: () => openLogModal(c, 'anruf'), auf: zu(c.id) });
    // Ohne Übergabetag laufen weder 60-Tage-Regel noch Mindestlaufzeit; ändern dürfen ihn nur founder und sales.
    if (d.geld && c.lifecycle_stage === 'aktiv' && !c.vertrag_uebergabe_am) neu({ rang: 2, farbe: 'amber', titel: t('home.action.noHandover', { name: c.display_name }), neben: t('home.action.noHandoverHint'), knopf: t('hm.open'), tun: zu(c.id, 'kundenbereich') });
    if (['aktiv', 'onboarding'].includes(c.lifecycle_stage) && !c.avv_signed) neu({ rang: 2, farbe: c.lifecycle_stage === 'aktiv' ? 'red' : 'amber', titel: t('hm.avv', { name: c.display_name }), knopf: t('hm.open'), tun: zu(c.id, 'stammdaten') });
    const zert = tageBis(c.itsg_cert_expires_at);
    if (zert !== null && zert <= 60) neu({ rang: zert <= 14 ? 1 : 2, farbe: zert <= 14 ? 'red' : 'amber', titel: t('home.action.certExpiry', { name: c.display_name }), wann: relDay(c.itsg_cert_expires_at), knopf: t('hm.open'), tun: zu(c.id, 'stammdaten') });
  }
  for (const r of d.faellig) neu({ rang: 2, farbe: 'amber', titel: t('home.action.faellig', { nr: r.rechnungs_nr, name: name(r.customer_id) }), neben: `${euro(r.betrag_cent)} · ${t('home.action.faelligSeit', { d: fmtDate(r.faellig_am) })}`, knopf: t('hm.open'), tun: zu(r.customer_id, 'kundenbereich') });
  for (const x of d.todos) neu({ rang: 2, farbe: 'grau', titel: x.title, neben: `#${x.seq_no ?? ''}`, knopf: t('hm.open'), tun: () => showView('todo') });
  if (d.technik) for (const r of d.api?.data?.ki?.retirements || []) if (r.daysRemaining <= 60) neu({ rang: r.daysRemaining <= 14 ? 1 : 3, farbe: 'amber', titel: t('home.action.modelRetire', { model: r.model, resource: r.resource }), wann: relDay(r.retiresOn), tag: r.retiresOn, knopf: t('hm.open'), tun: () => showView('ki-costs') });
  const gkv = tageBis(GKV_WECHSEL);
  if (d.technik && gkv >= 0 && gkv <= 60) neu({ rang: 3, farbe: 'amber', titel: t('hm.gkv'), wann: relDay(GKV_WECHSEL), tag: GKV_WECHSEL });
  for (const c of d.content) neu({ rang: 3, farbe: 'grau', titel: c.title, neben: t('gr.ch.' + c.channel), wann: relDay(c.publish_at), tag: c.publish_at, knopf: t('hm.open'), tun: () => showView('growth') });
  return out.sort((a, b) => a.rang - b.rang || (a.rang === 3 ? String(a.tag || '').localeCompare(String(b.tag || '')) : 0));
}

async function alarmWeg(id) {
  const { error } = await sb.from('ops_alerts').update({ resolved_at: new Date().toISOString(), resolved_by: state.me?.id || null }).eq('id', id);
  if (error) return fail('Alert', error);
  toast(t('home.action.resolvedToast'));
  mountCockpit();
}

function zeichne() {
  const root = $('#view-cockpit');
  if (!root || !daten) return;
  const alle = zeilen(daten), jetzt = alle.filter((z) => z.rang < 3), bald = alle.filter((z) => z.rang === 3);
  const h = new Date().getHours();
  const zeile = (z) => `<li class="hm-zeile"><span class="dot ${z.farbe}"></span>
    <div class="hm-text">${z.auf ? `<button type="button" class="kt-link hm-t" data-auf="${alle.indexOf(z)}">${esc(z.titel)}</button>` : `<div class="hm-t">${esc(z.titel)}</div>`}${z.neben ? `<div class="hint">${esc(z.neben)}</div>` : ''}</div>
    <span class="hm-wann ${z.farbe === 'red' ? 'txt-red' : ''}">${esc(z.wann || '')}</span>${z.tun ? `<button type="button" class="btn btn-sm" data-tun="${alle.indexOf(z)}">${esc(z.knopf)}</button>` : ''}</li>`;
  root.innerHTML = `
    <div class="hm">
      <header class="hm-kopf"><h2>${esc(t(h < 11 ? 'home.hi.morning' : h < 18 ? 'home.hi.day' : 'home.hi.evening', { name: state.me?.display_name || '' }))}</h2><span class="hint">${esc(new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' }))}</span></header>
      ${daten.offline ? `<p class="hint">${esc(t('hm.offline'))}</p>` : ''}
      ${jetzt.length ? `<h3>${esc(t('hm.now'))}</h3><ul class="hm-liste">${jetzt.map(zeile).join('')}</ul>` : `<div class="hm-ruhe">${icon('check')}<div><strong>${esc(t('hm.calmT'))}</strong><div class="hint">${esc(t('hm.calm'))}</div></div></div>`}
      ${bald.length ? `<h3>${esc(t('hm.soon'))}</h3><ul class="hm-liste">${bald.map(zeile).join('')}</ul>` : ''}
    </div>`;
  root.querySelectorAll('[data-tun]').forEach((b) => b.addEventListener('click', () => alle[Number(b.dataset.tun)].tun()));
  root.querySelectorAll('[data-auf]').forEach((b) => b.addEventListener('click', () => alle[Number(b.dataset.auf)].auf()));
  globalThis.__praxuraNavCounts?.({ today: jetzt.length, posteingang: daten.anfragen.length + daten.tickets.length });
}

export async function mountCockpit() {
  const root = $('#view-cockpit');
  if (!bereit) {
    bereit = true;
    onLangChange(() => { if (!root.hidden) zeichne(); });
    onCrmChange(() => { if (!root.hidden) mountCockpit(); });
  }
  if (!daten) root.innerHTML = `<p class="empty">${esc(t('auth.loading'))}</p>`;
  daten = await lade();
  zeichne();
}
