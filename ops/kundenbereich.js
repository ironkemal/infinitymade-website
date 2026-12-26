// Praxura Cockpit — Tab „Kundenbereich“ in der Praxis-Schublade (founder, sales).
// Zugänge einladen/sperren, Rechnungen und Dokumente ablegen, Kündigungen bearbeiten.
// Alles über /api/cockpit/kunden/* (api-backend/kundenbereich/betreiber.js), nie direkt auf die Tabellen.
import { sb, $, esc, toast, fail, fmtDate, fmtDateTime, myRole, openModal, showView } from './app.js?v=20261226a';
import { t } from './i18n.js?v=20261226a';
import { cockpitFetch } from './cockpit-api.js?v=20261226a';

const MAX_PDF = 5 * 1024 * 1024;
const euro = (cent) => new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(cent / 100);
const fehlertext = (r) => { const k = `kb.err.${r.reason}`; const s = t(k); return s === k ? `${t('kb.err')} (${r.reason})` : s; };

/** "1.234,50" oder "1234.50" → Cent; ungültig → null. */
export function betragZuCent(text) {
  const s = String(text || '').trim().replace(/\s|€/g, '');
  const norm = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  return /^\d{1,7}(\.\d{1,2})?$/.test(norm) ? Math.round(Number(norm) * 100) : null;
}
async function pdfBase64(input) {
  const f = input?.files?.[0];
  if (!f || f.size > MAX_PDF) return null;
  const bytes = new Uint8Array(await f.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

const fld = (id, label, attr = '') => `<label class="fld"><span>${esc(label)}</span><input id="${id}" ${attr}></label>`;
const btn = (akt, id, label, kind = '') => `<button type="button" class="btn ${kind}" data-kb="${akt}" data-id="${esc(id)}">${esc(label)}</button>`;
const zeile = (haupt, neben, knoepfe = '') => `<div class="ck-mini-row" style="flex-wrap:wrap;gap:8px"><span style="flex:1 1 220px;overflow-wrap:anywhere"><strong>${esc(haupt)}</strong><br><small>${esc(neben)}</small></span><span style="display:flex;gap:6px;flex-wrap:wrap">${knoepfe}</span></div>`;
const kopf = (titel, neu = '') => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><h4 style="margin:0">${esc(titel)}</h4>${neu}</div>`;
const block = (titel, zeilen, leer, neu = '') => `<section class="ck-drawer-sec">${kopf(titel, neu)}${zeilen.length ? `<div class="ck-mini-box">${zeilen.join('')}</div>` : `<p class="hint">${esc(leer)}</p>`}</section>`;
/** Je Zeile höchstens ein sichtbarer Knopf, der Rest steht hinter „Mehr“. */
const mehr = (knoepfe) => `<details class="kb-mehr"><summary class="btn btn-ghost">${esc(t('kb.more'))}</summary><div>${knoepfe}</div></details>`;

/** Einmal-Link von Hand weitergeben: steht nur in diesem Fenster (closeModal leert es), nie in Toast, Adresse oder Speicher. @param {{ link: string, linkFuer: string, linkStunden: number }} d */
function zeigeLink(d) {
  const dauer = d.linkStunden >= 48 ? t('kb.link.days', { n: Math.round(d.linkStunden / 24) }) : t('kb.link.hours', { n: d.linkStunden });
  openModal({ title: t('kb.link.title'),
    bodyHTML: `<p style="margin:0 0 10px">${esc(t('kb.link.hint'))}</p><p style="margin:0 0 10px"><small>${esc(t('kb.link.to'))}</small><br><strong style="overflow-wrap:anywhere">${esc(d.linkFuer)}</strong></p>
      <input id="kbLink" readonly value="${esc(d.link)}" aria-label="Link" style="width:100%"><p class="hint">${esc(t('kb.link.valid', { n: dauer }))}</p>`,
    actions: [{ label: t('kb.link.done'), onClick: () => true }, { label: t('kb.link.copy'), kind: 'primary', onClick: async () => {
      $('#kbLink').select();
      try { await navigator.clipboard.writeText(d.link); toast(t('kb.link.copied')); } catch { toast(t('kb.link.copyFail'), true); }
      return false;
    } }] });
}

let lauf = 0;   // nur der jüngste Ladevorgang darf zeichnen
/** @param {HTMLElement} el @param {any} crm Zeile aus ops_customers */
export async function mountKundenbereich(el, crm) {
  const mein = ++lauf;
  el.dataset.kunde = crm.id;
  el.innerHTML = `<p class="hint">${esc(t('kb.loading'))}</p>`;
  const basis = `/api/cockpit/kunden/${crm.id}`;
  const r = await cockpitFetch(basis);
  if (!el.isConnected || mein !== lauf) return;
  if (!r.ok) { el.innerHTML = `<section class="ck-drawer-sec"><p class="hint">${esc(fehlertext(r))}</p></section>`; return; }
  const { zugaenge, rechnungen, dokumente, kuendigungen } = r.data;
  // Wurde der Tab inzwischen neu gezeichnet, gehört das Ergebnis in das neue Element, sonst fehlt der frische Eintrag.
  const neuLaden = async () => { const ziel = el.isConnected ? el : document.querySelector(`#dKundenbereich[data-kunde="${crm.id}"]`); if (ziel) await mountKundenbereich(ziel, crm); };
  const sende = async (weg, method, body, ok = 'cust.saved') => {
    const a = await cockpitFetch(`${basis}${weg}`, { method, body: body ?? {} });
    if (!a.ok) { toast(fehlertext(a), true); return false; }
    const d = a.data || {};
    if (!d.link) toast(d.gesendet === false ? t('kb.mailFailed') : t(ok), d.gesendet === false);
    await neuLaden();
    if (d.link) zeigeLink(d);
    return true;
  };

  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  const kuendigungsZeile = (k) => zeile(`${t(`kb.kart.${k.art}`)} · ${t(`kb.kst.${k.status}`)}`,
    [`${t('kb.received')} ${fmtDateTime(k.eingegangen_at)} (${k.absender_name}, ${k.absender_email})`, `${t('kb.end')} ${k.berechnetes_ende ? fmtDate(k.berechnetes_ende) : t('kb.endOpen')}`, k.mail_gesendet_at ? '' : t('kb.noConfirm'), k.grund ? `${t('kb.reason')}: ${k.grund}` : ''].filter(Boolean).join(' · '),
    k.status === 'eingegangen' ? btn('k-fertig', k.id, t('kb.markDone'), 'btn-primary') + btn('k-weiter', k.id, t('kb.continued')) : '');
  const gruender = myRole() === 'founder';
  const zugangsZeile = (z) => zeile(`${z.name} · ${z.email}`, [t(`kb.st.${z.status}`), z.selbst_registriert_at && t('kb.self'), z.vertrag_frei ? '' : t('kb.noContract'), z.letzter_login_at && `${t('kb.lastLogin')} ${fmtDateTime(z.letzter_login_at)}`, z.passwort_at && `${t('kb.pwSet')} ${fmtDateTime(z.passwort_at)}`].filter(Boolean).join(' · '),
    z.status === 'gesperrt' ? btn('z-frei', z.id, t('kb.unlock')) : (z.status === 'eingeladen' ? btn('z-einladen', z.id, t('kb.reinvite')) : gruender && !z.vertrag_frei ? btn('z-vertrag', z.id, t('kb.release')) : '')
      + mehr((z.status === 'eingeladen' && gruender && !z.vertrag_frei ? btn('z-vertrag', z.id, t('kb.release')) : '') + (gruender && z.vertrag_frei ? btn('z-vertrag-zu', z.id, t('kb.unrelease')) : '') + (z.status === 'aktiv' && gruender ? btn('z-link', z.id, t('kb.resetLink')) : '') + btn('z-sperren', z.id, t('kb.lock'), 'btn-danger')));
  const rechnungsZeile = (x) => {
    const storno = x.art === 'storno', offen = !storno && x.status === 'offen';
    const zu = storno && rechnungen.find((r) => r.id === x.storno_zu);
    const lage = storno ? (zu ? t('kb.stornoFor', { nr: zu.rechnungs_nr }) : '') : x.status === 'bezahlt' ? `${t(`kb.ist.${x.status}`)} ${fmtDate(x.bezahlt_am)}` : offen && x.faellig_am ? `${t(x.faellig_am < heute ? 'kb.overdue' : 'kb.dueOn')} ${fmtDate(x.faellig_am)}` : t(`kb.ist.${x.status}`);
    return zeile(`${storno ? `${t('kb.stornoDoc')} ` : ''}${x.rechnungs_nr} · ${euro(storno ? -x.betrag_cent : x.betrag_cent)}`, [fmtDate(x.rechnungsdatum), lage, x.ausgeblendet_am && t('kb.hidden')].filter(Boolean).join(' · '),
      (offen ? btn('r-bezahlt', x.id, t('kb.markPaid')) : '') + mehr((!storno && x.status === 'bezahlt' ? btn('r-offen', x.id, t('kb.markOpen')) : '') + (!storno && x.status !== 'storniert' ? btn('r-storno', x.id, t('kb.addStorno')) : '') + btn(x.ausgeblendet_am ? 'r-zeigen' : 'r-aus', x.id, t(x.ausgeblendet_am ? 'kb.show' : 'kb.hide'))));
  };
  const neu = (akt, label, kind = '') => `<button type="button" class="btn ${kind}" data-kb="${akt}">${esc(label)}</button>`;

  // Der Kopf der Schublade zeigt sonst weiter nur „Aktiv“, obwohl gekündigt ist.
  const gekuendigt = kuendigungen.find((k) => k.status !== 'einvernehmlich_fortgesetzt');
  document.getElementById('kbBadge')?.remove();
  if (gekuendigt) document.querySelector('#ktKarte .kt-name')?.insertAdjacentHTML('beforeend', `<span class="ck-badge is-amber" id="kbBadge">${esc(gekuendigt.berechnetes_ende ? t('kb.badge', { d: fmtDate(gekuendigt.berechnetes_ende) }) : t('kb.badgeOpen'))}</span>`);
  el.innerHTML = `
    ${kuendigungen.length ? block(t('kb.cancellations'), kuendigungen.map(kuendigungsZeile), '') : ''}
    <section class="ck-drawer-sec"><div id="kbUeb" ${crm.vertrag_uebergabe_am ? '' : 'hidden'} style="display:flex;gap:8px;align-items:center;justify-content:space-between"><span>${esc(t('kb.handover'))} <strong>${crm.vertrag_uebergabe_am ? esc(fmtDate(crm.vertrag_uebergabe_am)) : ''}</strong></span>${neu('ueb-auf', t('kb.change'), 'btn-ghost')}</div>
      <div id="kbUebForm" ${crm.vertrag_uebergabe_am ? 'hidden' : ''}><div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">${fld('kbUebergabe', t('kb.handover'), `type="date" value="${esc(crm.vertrag_uebergabe_am || '')}"`)}<button type="button" class="btn" data-kb="uebergabe">${esc(t('kb.save'))}</button></div><p class="hint">${esc(t('kb.handoverHint'))}</p></div></section>
    ${block(t('kb.invoices'), rechnungen.map(rechnungsZeile), t('kb.noInvoices'), neu('r-neu', t('kb.addInvoice')))}
    ${block(t('kb.access'), zugaenge.map(zugangsZeile), t('kb.noAccess'), neu('z-neu', t('kb.invite'), zugaenge.length ? '' : 'btn-primary'))}
    ${block(t('kb.documents'), dokumente.map((x) => zeile(x.titel, `${t(`kb.dart.${x.art}`)} · ${fmtDate(x.created_at)}${x.ausgeblendet_am ? ` · ${t('kb.hidden')}` : ''}`, mehr(btn(x.ausgeblendet_am ? 'd-zeigen' : 'd-aus', x.id, t(x.ausgeblendet_am ? 'kb.show' : 'kb.hide'))))), t('kb.noDocuments'), neu('d-neu', t('kb.addDocument')))}`;

  const dialog = (titel, html, knopf, senden, kind = 'primary') => openModal({ title: titel, bodyHTML: html, actions: [{ label: t('common.cancel'), onClick: () => true }, { label: knopf, kind, onClick: senden }] });
  const rechnungDialog = (storno) => dialog(storno ? t('kb.stornoFor', { nr: storno.rechnungs_nr }) : t('kb.addInvoice'),
    `${fld('kbPdf', 'PDF (max. 5 MB)', 'type="file" accept="application/pdf"')}${fld('kbNr', t('kb.f.nr'), 'maxlength="60"')}${fld('kbDat', t('kb.f.date'), `type="date" value="${heute}"`)}${storno ? `<p class="hint">${esc(t('kb.stornoHint'))}</p>` : `${fld('kbFaellig', t('kb.f.due'), 'type="date"')}<p class="hint">${esc(t('kb.dueHint'))}</p>`}${fld('kbBetrag', t('kb.f.amount'), `inputmode="decimal" value="${storno ? (storno.betrag_cent / 100).toFixed(2).replace('.', ',') : ''}"`)}${storno ? '' : fld('kbZeitraum', t('kb.f.period'), 'maxlength="120"')}<p class="hint">${esc(t('kb.invoiceHint'))}</p>`,
    t('kb.publish'), async () => {
      const betragCent = betragZuCent($('#kbBetrag').value), pdf = await pdfBase64($('#kbPdf'));
      if (betragCent === null) { toast(t('kb.err.BETRAG_UNGUELTIG'), true); return false; }
      if (!pdf) { toast(t('kb.err.KEIN_GUELTIGES_PDF'), true); return false; }
      return sende('/rechnungen', 'POST', { art: storno ? 'storno' : 'rechnung', stornoZu: storno?.id, nummer: $('#kbNr').value, datum: $('#kbDat').value, faellig: $('#kbFaellig')?.value || null, betragCent, zeitraum: $('#kbZeitraum')?.value || null, pdf });
    });

  const person = (id) => zugaenge.find((z) => z.id === id) || { name: '', email: '' };
  const AKTION = {
    'ueb-auf': () => { $('#kbUeb', el).hidden = true; $('#kbUebForm', el).hidden = false; $('#kbUebergabe', el).focus(); },
    'uebergabe': async () => { const w = $('#kbUebergabe', el).value || null; const { error } = await sb.from('ops_customers').update({ vertrag_uebergabe_am: w }).eq('id', crm.id); if (error) return fail(t('kb.handover'), error); crm.vertrag_uebergabe_am = w; toast(t('cust.saved')); await neuLaden(); },
    'z-neu': () => dialog(t('kb.invite'), `${fld('kbName', t('kb.f.name'), `maxlength="120" value="${esc(crm.contact_name || '')}"`)}${fld('kbMail', t('kb.f.email'), `type="email" value="${esc(crm.contact_email || '')}"`)}<p class="hint">${esc(t('kb.inviteHint'))}</p>`, t('kb.sendInvite'), () => sende('/zugaenge', 'POST', { name: $('#kbName').value, email: $('#kbMail').value }, 'kb.invited')),
    'z-einladen': (id) => sende(`/zugaenge/${id}/erneut-einladen`, 'POST', {}, 'kb.invited'),
    'z-frei': (id) => sende(`/zugaenge/${id}/freigeben`, 'POST'),
    'z-sperren': (id) => dialog(t('kb.lockTitle', { name: person(id).name }), `<p>${esc(t('kb.lockHint'))}</p>`, t('kb.lock'), () => sende(`/zugaenge/${id}/sperren`, 'POST'), 'danger'),
    'z-vertrag': (id) => dialog(t('kb.release'), `<p>${esc(t('kb.releaseHint', person(id)))}</p>`, t('kb.release'), () => sende(`/zugaenge/${id}/vertrag-freigeben`, 'POST')),
    'z-vertrag-zu': (id) => sende(`/zugaenge/${id}/vertrag-zuruecknehmen`, 'POST'),
    'z-link': (id) => dialog(t('kb.resetLink'), `<p>${esc(t('kb.resetHint', person(id)))}</p>`, t('kb.resetGo'), () => sende(`/zugaenge/${id}/passwort-link`, 'POST', {}, 'kb.resetSent')),
    'r-neu': () => rechnungDialog(null),
    'r-storno': (id) => rechnungDialog(rechnungen.find((x) => x.id === id)),
    'r-bezahlt': (id) => dialog(t('kb.markPaid'), fld('kbBez', t('kb.f.paidOn'), `type="date" value="${heute}"`), t('kb.save'), () => sende(`/rechnungen/${id}`, 'PATCH', { status: 'bezahlt', bezahltAm: $('#kbBez').value })),
    'r-offen': (id) => sende(`/rechnungen/${id}`, 'PATCH', { status: 'offen' }),
    'r-aus': (id) => sende(`/rechnungen/${id}`, 'PATCH', { ausgeblendet: true }),
    'r-zeigen': (id) => sende(`/rechnungen/${id}`, 'PATCH', { ausgeblendet: false }),
    'd-neu': () => dialog(t('kb.addDocument'), `<label class="fld"><span>${esc(t('kb.f.type'))}</span><select id="kbArt">${['avv', 'vertrag', 'sonstiges'].map((a) => `<option value="${a}">${esc(t(`kb.dart.${a}`))}</option>`).join('')}</select></label>${fld('kbTitel', t('kb.f.title'), 'maxlength="160"')}${fld('kbPdf', 'PDF (max. 5 MB)', 'type="file" accept="application/pdf"')}<p class="hint">${esc(t('kb.documentHint'))}</p>`, t('kb.save'), async () => {
      const pdf = await pdfBase64($('#kbPdf'));
      if (!pdf) { toast(t('kb.err.KEIN_GUELTIGES_PDF'), true); return false; }
      return sende('/dokumente', 'POST', { art: $('#kbArt').value, titel: $('#kbTitel').value, pdf });
    }),
    'd-aus': (id) => sende(`/dokumente/${id}`, 'PATCH', { ausgeblendet: true }),
    'd-zeigen': (id) => sende(`/dokumente/${id}`, 'PATCH', { ausgeblendet: false }),
    'k-fertig': (id) => {
      const k = kuendigungen.find((x) => x.id === id);
      const schritte = [t('kb.doneStep1', { d: k.berechnetes_ende ? fmtDate(k.berechnetes_ende) : t('kb.endOpen') }), t('kb.doneStep2'), t(k.mail_gesendet_at ? 'kb.doneStep3' : 'kb.doneStep3b', { email: k.absender_email }), ...(k.art === 'geld_zurueck' ? [t('kb.doneStep4')] : []), t('kb.doneStep5')];
      openModal({ title: t('kb.doneTitle'), bodyHTML: `<ol style="margin:0 0 10px;padding-left:20px;display:grid;gap:6px">${schritte.map((x) => `<li>${esc(x)}</li>`).join('')}</ol><p class="hint">${esc(t('kb.doneHint'))}</p>`,
        actions: [{ label: t('common.cancel'), onClick: () => true }, { label: t('kb.toPraxen'), onClick: () => { showView('praxen'); return true; } }, { label: t('kb.markDone'), kind: 'primary', onClick: () => sende(`/kuendigungen/${id}`, 'PATCH', { status: 'bearbeitet' }) }] });
    },
    'k-weiter': (id) => dialog(t('kb.contTitle'), `<p>${esc(t('kb.contHint'))}</p>`, t('kb.continued'), () => sende(`/kuendigungen/${id}`, 'PATCH', { status: 'einvernehmlich_fortgesetzt' })),
  };
  el.querySelectorAll('[data-kb]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await AKTION[b.dataset.kb](b.dataset.id); } finally { b.disabled = false; } }));
}
