// Praxura Cockpit — Seite „Kontakte“: eine Liste für alle Personen und Praxen, rechts die Karte mit allem dazu.
// Reiter der Karte (Daten, Vertrag, Einrichtung, Konto) zeichnet customers.js; hier liegen Liste, Kopf, Verlauf und Zusammenführen.
import { sb, $, esc, toast, fail, fmtDate, openModal, showView, memberById } from './app.js?v=20261226a';
import { t, extendDict, onLangChange } from './i18n.js?v=20261226a';
import {
  ALL_STAGES, ACT_ICON, icon, relDay, relTime, followupState, todayIso, addDays, activityText, fachText,
  loadActivities, logActivity, updateCustomer, setStage, openLeadModal, openLogModal, openLostModal, onCrmChange, emitCrmChange,
} from './crm.js?v=20261226a';
import { bindeAnsicht, ladeKontakte, kontaktZeilen, reiterFuer, zeichneTab } from './customers.js?v=20261226a';

extendDict('de', {
  'kt.konto': 'Konto',
  'kt.s.interessenten': 'Interessenten', 'kt.s.kunden': 'Kunden', 'kt.s.ehemalige': 'Ehemalige', 'kt.search': 'Name, Ort, E-Mail', 'kt.new': 'Neuer Kontakt',
  'kt.none.interessenten': 'Noch keine Interessenten. Wer auf praxura.de schreibt oder einen Termin bucht, steht hier von selbst.', 'kt.none.kunden': 'Noch keine Kunden.', 'kt.none.ehemalige': 'Niemand.', 'kt.nohit': 'Kein Treffer.', 'kt.pick': 'Links jemanden auswählen.',
  'kt.back': 'Liste', 'kt.tab.log': 'Verlauf', 'kt.next': 'Nächster Schritt', 'kt.next.none': 'Nichts geplant', 'kt.done': 'Erledigt', 'kt.stage': 'Stand', 'kt.accept': 'Vertrag angenommen', 'kt.log': 'Kontakt eintragen',
  'kt.same': 'Dieselbe Person?', 'kt.same.yes': 'Ja, zusammenführen', 'kt.same.no': 'Nein', 'kt.merged': 'Zusammengeführt', 'kt.err.vertrag': 'Beide haben schon Verträge oder Zugänge. Das bitte von Hand klären.', 'kt.err.weg': 'Diesen Kontakt gibt es nicht mehr.',
  'kt.merge.title': 'Mit wem ist {name} dieselbe Person?', 'kt.merge.hint': 'Verlauf und Nachrichten wandern zum ausgewählten Kontakt. Das lässt sich nicht rückgängig machen.', 'kt.merge.go': 'Zusammenführen', 'kt.withheld': 'Text mit Gesundheitsangaben: steht nur in der E-Mail.', 'kt.origin': 'Herkunft',
});
extendDict('tr', {
  'kt.konto': 'Hesap',
  'kt.s.interessenten': 'İlgilenenler', 'kt.s.kunden': 'Müşteriler', 'kt.s.ehemalige': 'Eskiler', 'kt.search': 'İsim, şehir, e-posta', 'kt.new': 'Yeni kişi',
  'kt.none.interessenten': 'Henüz kimse yok. praxura.de’den yazan ya da randevu alan herkes buraya kendiliğinden düşer.', 'kt.none.kunden': 'Henüz müşteri yok.', 'kt.none.ehemalige': 'Kimse yok.', 'kt.nohit': 'Sonuç yok.', 'kt.pick': 'Soldan birini seç.',
  'kt.back': 'Liste', 'kt.tab.log': 'Geçmiş', 'kt.next': 'Sıradaki adım', 'kt.next.none': 'Planlı bir şey yok', 'kt.done': 'Tamam', 'kt.stage': 'Durum', 'kt.accept': 'Sözleşme kabul edildi', 'kt.log': 'Görüşme ekle',
  'kt.same': 'Aynı kişi mi?', 'kt.same.yes': 'Evet, birleştir', 'kt.same.no': 'Hayır', 'kt.merged': 'Birleştirildi', 'kt.err.vertrag': 'İkisinin de sözleşmesi ya da hesabı var. Elle bakılması gerekiyor.', 'kt.err.weg': 'Bu kişi artık yok.',
  'kt.merge.title': '{name} kiminle aynı kişi?', 'kt.merge.hint': 'Geçmiş ve mesajlar seçilen kişiye taşınır. Geri alınamaz.', 'kt.merge.go': 'Birleştir', 'kt.withheld': 'Sağlık bilgisi içeren metin yalnız e-postada duruyor.', 'kt.origin': 'Nereden geldi',
});
extendDict('en', {
  'kt.konto': 'Account',
  'kt.s.interessenten': 'Leads', 'kt.s.kunden': 'Customers', 'kt.s.ehemalige': 'Former', 'kt.search': 'Name, city, email', 'kt.new': 'New contact',
  'kt.none.interessenten': 'No leads yet. Anyone who writes or books on praxura.de appears here automatically.', 'kt.none.kunden': 'No customers yet.', 'kt.none.ehemalige': 'Nobody.', 'kt.nohit': 'No match.', 'kt.pick': 'Pick someone on the left.',
  'kt.back': 'List', 'kt.tab.log': 'History', 'kt.next': 'Next step', 'kt.next.none': 'Nothing planned', 'kt.done': 'Done', 'kt.stage': 'Status', 'kt.accept': 'Contract accepted', 'kt.log': 'Log contact',
  'kt.same': 'Same person?', 'kt.same.yes': 'Yes, merge', 'kt.same.no': 'No', 'kt.merged': 'Merged', 'kt.err.vertrag': 'Both already have contracts or accounts. Please sort this out by hand.', 'kt.err.weg': 'This contact no longer exists.',
  'kt.merge.title': 'Who is the same person as {name}?', 'kt.merge.hint': 'History and messages move to the selected contact. This cannot be undone.', 'kt.merge.go': 'Merge', 'kt.withheld': 'Text with health details: only in the email.', 'kt.origin': 'Origin',
});

const SICHTEN = { interessenten: ['lead', 'demo', 'angebot'], kunden: ['onboarding', 'aktiv', 'risiko'], ehemalige: ['gekuendigt', 'verloren'] };
const sichtVon = (stage) => Object.keys(SICHTEN).find((k) => SICHTEN[k].includes(stage)) || 'interessenten';
const ui = { sicht: 'interessenten', suche: '', wahl: null, tab: 'log' };
let anfragen = [], bereit = false, geladen = false, lauf = 0;

const findeZeile = (id) => kontaktZeilen().find((r) => r.key === id);
const klein = (x) => String(x || '').toLocaleLowerCase('de');

// ── Zusammenführen (auch im Posteingang) ───────────────────────────────────
/** Offene Frage „Dieselbe Person?“ zu einer Nachricht, sonst leer. */
export function vorschlagHtml(a, zeilen = kontaktZeilen()) {
  const alt = a?.vorschlag_customer_id && zeilen.find((r) => r.key === a.vorschlag_customer_id);
  if (!alt || alt.key === a.customer_id) return '';
  return `<div class="kt-frage" data-vorschlag="${esc(a.id)}"><div><strong>${esc(t('kt.same'))}</strong> <button type="button" class="kt-link" data-alt="${esc(alt.key)}">${esc(alt.displayName)}</button>
      <div class="hint">${esc([alt.crm.contact_name, alt.crm.contact_email, alt.crm.address_city].filter(Boolean).join(' · '))}</div></div>
    <div class="kt-frage-btn"><button type="button" class="btn btn-sm" data-nein>${esc(t('kt.same.no'))}</button><button type="button" class="btn btn-sm btn-primary" data-ja>${esc(t('kt.same.yes'))}</button></div></div>`;
}
async function fuehreZusammen(ziel, quelle) {
  let { error } = await sb.rpc('ops_kontakte_zusammenfuehren', { p_ziel: ziel, p_quelle: quelle });
  // Hat der neue Kontakt schon einen Vertrag, bleibt er bestehen und der alte geht in ihm auf.
  if (/QUELLE_HAT_VERTRAG/.test(error?.message || '')) { [ziel, quelle] = [quelle, ziel]; ({ error } = await sb.rpc('ops_kontakte_zusammenfuehren', { p_ziel: ziel, p_quelle: quelle })); }
  if (error) {
    const m = error.message || '';
    if (/QUELLE_HAT_VERTRAG/.test(m)) toast(t('kt.err.vertrag'), true); else if (/NICHT_GEFUNDEN/.test(m)) toast(t('kt.err.weg'), true); else fail(t('kt.merge.go'), error);
    return null;
  }
  toast(t('kt.merged'));
  return ziel;
}
/** @param {HTMLElement} root @param {any[]} liste @param {(id: string | null) => void} nach */
export function bindeVorschlag(root, liste, nach) {
  root.querySelectorAll('[data-vorschlag]').forEach((el) => {
    const a = liste.find((x) => x.id === el.dataset.vorschlag);
    el.querySelector('[data-alt]').addEventListener('click', (e) => oeffne(e.currentTarget.dataset.alt));
    const sperre = async (fn) => { el.querySelectorAll('button').forEach((b) => { b.disabled = true; }); if (!(await fn())) el.querySelectorAll('button').forEach((b) => { b.disabled = false; }); };
    el.querySelector('[data-ja]').addEventListener('click', () => sperre(async () => { const id = await fuehreZusammen(a.vorschlag_customer_id, a.customer_id); if (id) nach(id); return id; }));
    el.querySelector('[data-nein]').addEventListener('click', () => sperre(async () => {
      const { error } = await sb.rpc('ops_anfrage_vorschlag_verwerfen', { p_id: a.id });
      if (error) { fail(t('kt.same'), error); return false; }
      nach(null); return true;
    }));
  });
}
function waehleZusammen(crm) {
  const andere = kontaktZeilen().filter((r) => r.key !== crm.id).sort((a, b) => a.displayName.localeCompare(b.displayName, 'de'));
  openModal({
    title: t('kt.merge.title', { name: crm.display_name }),
    bodyHTML: `<select id="ktZiel"><option value="">—</option>${andere.map((r) => `<option value="${esc(r.key)}">${esc([r.displayName, r.crm.contact_name, r.crm.contact_email].filter(Boolean).join(' · '))}</option>`).join('')}</select><p class="hint">${esc(t('kt.merge.hint'))}</p>`,
    actions: [{ label: t('common.cancel'), onClick: () => true }, { label: t('kt.merge.go'), kind: 'primary', onClick: async () => {
      const ziel = $('#ktZiel').value;
      if (!ziel) return false;
      const id = await fuehreZusammen(ziel, crm.id);
      if (id) { ui.wahl = id; await laden(); }
      return !!id;
    } }],
  });
}

// ── Daten ──────────────────────────────────────────────────────────────────
/** @param {boolean} [leise] selbsttätiges Auffrischen: was inzwischen getippt wurde, bleibt stehen */
async function laden(leise = false) {
  const [, a] = await Promise.all([ladeKontakte(), sb.from('ops_anfragen').select('*').order('created_at', { ascending: false }).limit(500)]);
  if (a.error) fail(t('nav.kontakte'), a.error);
  anfragen = a.data || [];
  geladen = true;
  if (leise && karte()?.hasAttribute('data-offen')) zeichneListe(); else zeichnen();
}

// ── Liste ──────────────────────────────────────────────────────────────────
function gefiltert() {
  const q = klein(ui.suche.trim());
  const alle = kontaktZeilen();
  // Suche geht über alle drei Gruppen, sonst sucht man an der falschen Stelle.
  const liste = q
    ? alle.filter((r) => klein([r.displayName, r.crm.contact_name, r.crm.contact_email, ...(r.crm.weitere_emails || []), r.crm.contact_phone, r.crm.address_city, r.boxName].join(' ')).includes(q))
    : alle.filter((r) => sichtVon(r.lifecycleStage) === ui.sicht);
  return liste.sort((a, b) => String(a.crm.next_followup_at || '9999').localeCompare(String(b.crm.next_followup_at || '9999')) || a.displayName.localeCompare(b.displayName, 'de'));
}
function zeichneListe() {
  const el = $('#ktListe'); if (!el) return;
  const liste = gefiltert();
  el.innerHTML = liste.length ? liste.map((r) => {
    const fu = followupState(r.crm);
    const konto = anfragen.some((a) => a.customer_id === r.key && a.art === 'konto');
    const frage = anfragen.some((a) => a.customer_id === r.key && a.vorschlag_customer_id);
    return `<button type="button" class="lk-zeile ${r.key === ui.wahl ? 'is-on' : ''}" data-id="${esc(r.key)}" ${r.key === ui.wahl ? 'aria-current="true"' : ''}>
      <span class="lk-oben"><strong>${esc(r.displayName)}</strong>${fu ? `<span class="fu-chip fu-${fu}">${esc(relDay(r.crm.next_followup_at))}</span>` : ''}</span>
      <span class="lk-unten"><span>${esc([r.crm.contact_name, r.crm.address_city].filter(Boolean).join(' · ') || r.crm.contact_email || '')}</span>${frage ? `<span class="fu-chip fu-today">${esc(t('kt.same'))}</span>` : `<span class="lk-stand"><i class="dot st-${esc(r.lifecycleStage)}"></i>${esc(t('cust.stage.' + r.lifecycleStage))}${konto ? ` · ${esc(t('kt.konto'))}` : ''}</span>`}</span></button>`;
  }).join('') : `<p class="empty">${esc(ui.suche.trim() ? t('kt.nohit') : t('kt.none.' + ui.sicht))}</p>`;
}

// ── Karte ──────────────────────────────────────────────────────────────────
async function zeichneKarte() {
  const el = $('#ktKarte'); if (!el) return;
  const mein = ++lauf;
  const row = ui.wahl && findeZeile(ui.wahl);
  $('#view-kontakte .lk')?.classList.toggle('hat-wahl', !!row);
  if (!row) { el.innerHTML = `<p class="empty">${esc(t('kt.pick'))}</p>`; return; }
  const c = row.crm, tel = String(c.contact_phone || '').replace(/[^\d+]/g, '');
  const reiter = [{ id: 'log', label: t('kt.tab.log') }, ...reiterFuer(row)];
  if (!reiter.some((r) => r.id === ui.tab)) ui.tab = 'log';
  const annehmen = c.lifecycle_stage === 'angebot';
  el.innerHTML = `
    <header class="kt-kopf">
      <button type="button" class="btn btn-ghost btn-sm lk-zurueck" id="ktZurueck">${icon('chev', 'i-sm')}${esc(t('kt.back'))}</button>
      <div class="kt-name"><h2>${esc(row.displayName)}</h2><div class="hint">${esc([c.contact_name, fachText(row.fachbereich), c.address_city].filter(Boolean).join(' · '))}</div></div>
      <div class="kt-tun">
        <select id="ktStand" class="kt-stand" aria-label="${esc(t('kt.stage'))}">${ALL_STAGES.map((s) => `<option value="${s}" ${s === c.lifecycle_stage ? 'selected' : ''}>${esc(t('cust.stage.' + s))}</option>`).join('')}</select>
        ${annehmen ? `<button type="button" class="btn" data-tun="log">${esc(t('kt.log'))}</button><button type="button" class="btn btn-primary" data-tun="annehmen">${esc(t('kt.accept'))}</button>` : `<button type="button" class="btn btn-primary" data-tun="log">${esc(t('kt.log'))}</button>`}
      </div>
    </header>
    ${tel || c.contact_email ? `<div class="kt-wege">${tel ? `<a href="tel:${esc(tel)}">${icon('phone', 'i-sm')}${esc(c.contact_phone)}</a>` : ''}${c.contact_email ? `<a href="mailto:${esc(c.contact_email)}">${icon('mail', 'i-sm')}${esc(c.contact_email)}</a>` : ''}</div>` : ''}
    <div class="kt-reiter" role="tablist">${reiter.map((r) => `<button type="button" role="tab" aria-selected="${r.id === ui.tab}" class="${r.id === ui.tab ? 'is-on' : ''}" data-tab="${r.id}">${esc(r.label)}</button>`).join('')}</div>
    <div class="kt-inhalt" id="ktInhalt"></div>`;
  $('#ktZurueck', el).addEventListener('click', () => waehle(null));
  $('#ktStand', el).addEventListener('change', async (e) => {
    const s = e.target.value;
    if (s === 'verloren') { e.target.value = c.lifecycle_stage; openLostModal(c, nachStand); return; }
    if (await setStage(c, s)) nachStand(); else e.target.value = c.lifecycle_stage;
  });
  el.querySelector('[data-tun="log"]').addEventListener('click', () => openLogModal(c, 'anruf'));
  el.querySelector('[data-tun="annehmen"]')?.addEventListener('click', async () => { if (await setStage(c, 'onboarding')) { ui.tab = 'onboarding'; nachStand(); } });
  el.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { ui.tab = b.dataset.tab; zeichneKarte(); }));
  const inhalt = $('#ktInhalt', el);
  if (ui.tab !== 'log') { await zeichneTab(inhalt, row, ui.tab, { zusammenfuehren: waehleZusammen }); return; }
  const acts = await loadActivities(c.id);
  if (mein === lauf) zeichneVerlauf(inhalt, c, acts);
}
/** Wechselt jemand die Gruppe (Interessent → Kunde), geht die Liste mit. */
async function nachStand() { await laden(); const r = findeZeile(ui.wahl); if (r) { ui.sicht = sichtVon(r.lifecycleStage); zeichnen(); } }

function zeichneVerlauf(el, c, acts) {
  const fu = followupState(c);
  const seine = anfragen.filter((a) => a.customer_id === c.id);
  const zuWeb = new Map(seine.map((a) => [`web:${a.id}`, a]));
  const herkunft = [c.lead_source && t('crm.src.' + c.lead_source), c.herkunft].filter(Boolean).join(' · ');
  el.innerHTML = `
    ${seine.map((a) => vorschlagHtml(a)).join('')}
    ${c.lifecycle_stage === 'verloren' && c.lost_reason ? `<p class="hint">${esc(t('crm.lost.banner'))}: ${esc(c.lost_reason)}</p>` : ''}
    <div class="kt-schritt-n ${fu ? 'fu-' + fu : ''}">
      <div><span class="hint">${esc(t('kt.next'))}</span><strong>${c.next_followup_at ? `${esc(relDay(c.next_followup_at))}, ${esc(fmtDate(c.next_followup_at))}` : esc(t('kt.next.none'))}</strong></div>
      <div class="kt-tage">${[1, 3, 7].map((n) => `<button type="button" class="btn btn-sm" data-fu="${n}">+${n} ${esc(t('crm.d'))}</button>`).join('')}<input type="date" id="ktDatum" aria-label="${esc(t('kt.next'))}" value="${esc(String(c.next_followup_at || '').slice(0, 10))}">${c.next_followup_at ? `<button type="button" class="btn btn-sm btn-ghost" data-fu="0">${esc(t('kt.done'))}</button>` : ''}</div>
    </div>
    ${c.notes ? `<p class="kt-notiz">${esc(c.notes)}</p>` : ''}
    <form class="crm-quicklog" id="ktSchnell"><input type="text" id="ktNotiz" maxlength="2000" placeholder="${esc(t('crm.quick.ph'))}"><button class="btn btn-sm">${esc(t('crm.quick.add'))}</button></form>
    <ol class="timeline-list">${acts.map((a) => {
      const web = zuWeb.get(a.extern_ref), text = web ? (web.text_zurueckgehalten ? t('kt.withheld') : web.nachricht) : a.body;
      return `<li class="tl-item tl-${esc(a.kind)}"><span class="tl-ico">${icon(ACT_ICON[a.kind] || 'pen', 'i-sm')}</span><div class="tl-main">
        <div class="tl-sum">${esc(activityText(a))}</div>${text ? `<div class="tl-body">${esc(text)}</div>` : ''}
        <div class="hint">${esc(relTime(a.occurred_at))}${memberById(a.created_by) ? ' · ' + esc(memberById(a.created_by).display_name) : ''}</div></div></li>`;
    }).join('') || `<li class="empty">${esc(t('crm.timeline.empty'))}</li>`}</ol>
    ${herkunft ? `<p class="hint">${esc(t('kt.origin'))}: ${esc(herkunft)}</p>` : ''}`;
  bindeVorschlag(el, seine, (id) => { if (id) ui.wahl = id; laden(); });
  const setze = async (v) => { if (await updateCustomer(c.id, { next_followup_at: v })) { fertig(); emitCrmChange(); } };
  el.querySelectorAll('[data-fu]').forEach((b) => b.addEventListener('click', () => { const n = Number(b.dataset.fu); setze(n ? addDays(todayIso(), n) : null); }));
  $('#ktDatum', el).addEventListener('change', (e) => setze(e.target.value || null));
  $('#ktSchnell', el).addEventListener('submit', async (e) => {
    e.preventDefault();
    const inp = $('#ktNotiz', el), v = inp.value.trim();
    if (!v) return;
    inp.disabled = true;
    if (await logActivity({ customer_id: c.id, kind: 'notiz', summary: v.slice(0, 300), body: v.length > 300 ? v : null })) { fertig(); emitCrmChange(); } else inp.disabled = false;
  });
}

// ── Seite ──────────────────────────────────────────────────────────────────
const karte = () => $('#ktKarte');
/** Halb Getipptes in der Karte schützt data-offen vor jedem selbsttätigen Neuzeichnen (auch in app.js). */
const fertig = () => karte()?.removeAttribute('data-offen');
function zeichnen() {
  const zeilen = kontaktZeilen();
  document.querySelectorAll('#view-kontakte [data-sicht]').forEach((b) => {
    b.classList.toggle('is-on', b.dataset.sicht === ui.sicht);
    b.setAttribute('aria-pressed', String(b.dataset.sicht === ui.sicht));
    b.querySelector('.seg-n').textContent = String(zeilen.filter((r) => sichtVon(r.lifecycleStage) === b.dataset.sicht).length);
  });
  zeichneListe();
  fertig();
  zeichneKarte();
}
function waehle(id) {
  if (id !== ui.wahl) ui.tab = 'log';
  ui.wahl = id;
  fertig(); zeichneListe(); zeichneKarte();
  if (!id) $('#ktListe .lk-zeile')?.focus?.({ preventScroll: true });
}
async function oeffne(id, { tab } = {}) {
  if (!id) return;
  ui.wahl = id; ui.tab = tab || 'log'; ui.suche = '';
  const s = $('#ktSuche'); if (s) s.value = '';
  const war = geladen;
  showView('kontakte');
  if (war && !findeZeile(id)) await laden();
  const r = findeZeile(id);
  if (r) { ui.sicht = sichtVon(r.lifecycleStage); zeichnen(); }
}
globalThis.__praxuraOpenCustomer = oeffne;

export async function mountKontakte() {
  const root = $('#view-kontakte');
  if (!bereit) {
    bereit = true;
    bindeAnsicht({ zeichnen, laden: () => laden(), zu: () => waehle(null) });
    onLangChange(() => { root.innerHTML = ''; if (!root.hidden) mountKontakte(); });
    onCrmChange(() => { if (!root.hidden && !karte()?.hasAttribute('data-offen')) laden(true); });
  }
  if (!$('#ktListe', root)) {
    root.innerHTML = `
      <div class="lk">
        <section class="lk-links">
          <div class="lk-kopf">
            <div class="seg">${Object.keys(SICHTEN).map((k) => `<button type="button" class="seg-btn" data-sicht="${k}">${esc(t('kt.s.' + k))} <span class="seg-n"></span></button>`).join('')}</div>
            <div class="lk-suche"><input type="search" id="ktSuche" aria-label="${esc(t('kt.search'))}" placeholder="${esc(t('kt.search'))}" value="${esc(ui.suche)}"><button type="button" class="btn" id="ktNeu" title="${esc(t('kt.new'))}" aria-label="${esc(t('kt.new'))}">${icon('user-plus', 'i-sm')}</button></div>
          </div>
          <div class="lk-liste" id="ktListe"><p class="empty">${esc(t('auth.loading'))}</p></div>
        </section>
        <section class="lk-karte" id="ktKarte"></section>
      </div>`;
    root.querySelectorAll('[data-sicht]').forEach((b) => b.addEventListener('click', () => { ui.sicht = b.dataset.sicht; ui.suche = ''; $('#ktSuche').value = ''; ui.wahl = null; zeichnen(); }));
    $('#ktSuche', root).addEventListener('input', (e) => { ui.suche = e.target.value; zeichneListe(); });
    $('#ktNeu', root).addEventListener('click', () => openLeadModal());
    $('#ktListe', root).addEventListener('click', (e) => { const b = e.target.closest('[data-id]'); if (b) waehle(b.dataset.id); });
    $('#ktKarte', root).addEventListener('input', () => karte().setAttribute('data-offen', ''));
  }
  if (karte()?.hasAttribute('data-offen')) return;
  await laden(true);
}
