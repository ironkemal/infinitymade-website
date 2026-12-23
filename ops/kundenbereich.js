// Praxura Cockpit — Tab „Kundenbereich“ in der Praxis-Schublade (founder, sales).
// Zugänge einladen/sperren, Rechnungen und Dokumente ablegen, Kündigungen bearbeiten.
// Alles über /api/cockpit/kunden/* (api-backend/kundenbereich/betreiber.js), nie direkt auf die Tabellen.
import { sb, $, esc, toast, fail, fmtDate, fmtDateTime, openModal } from './app.js?v=20261204b';
import { t } from './i18n.js?v=20261221a';
import { cockpitFetch } from './cockpit-api.js?v=20261204b';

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
const block = (titel, zeilen, leer, neu = '') => `<section class="ck-drawer-sec"><h4>${esc(titel)}</h4>${zeilen.length ? `<div class="ck-mini-box">${zeilen.join('')}</div>` : `<p class="hint">${esc(leer)}</p>`}${neu ? `<div style="margin-top:8px">${neu}</div>` : ''}</section>`;

/** @param {HTMLElement} el @param {any} crm Zeile aus ops_customers */
export async function mountKundenbereich(el, crm) {
  el.innerHTML = `<p class="hint">${esc(t('kb.loading'))}</p>`;
  const basis = `/api/cockpit/kunden/${crm.id}`;
  const r = await cockpitFetch(basis);
  if (!el.isConnected) return;
  if (!r.ok) { el.innerHTML = `<section class="ck-drawer-sec"><p class="hint">${esc(fehlertext(r))}</p></section>`; return; }
  const { zugaenge, rechnungen, dokumente, kuendigungen } = r.data;
  const neuLaden = () => mountKundenbereich(el, crm);
  const sende = async (weg, method, body, ok = 'cust.saved') => {
    const a = await cockpitFetch(`${basis}${weg}`, { method, body: body ?? {} });
    if (!a.ok) { toast(fehlertext(a), true); return false; }
    toast(a.data?.gesendet === false ? t('kb.mailFailed') : t(ok), a.data?.gesendet === false);
    await neuLaden();
    return true;
  };

  el.innerHTML = `
    ${kuendigungen.length ? block(t('kb.cancellations'), kuendigungen.map((k) => zeile(`${t(`kb.kart.${k.art}`)} · ${t(`kb.kst.${k.status}`)}`,
      [`${t('kb.received')} ${fmtDateTime(k.eingegangen_at)} (${k.absender_name}, ${k.absender_email})`, `${t('kb.end')} ${k.berechnetes_ende ? fmtDate(k.berechnetes_ende) : t('kb.endOpen')}`, k.mail_gesendet_at ? '' : t('kb.noConfirm'), k.grund ? `${t('kb.reason')}: ${k.grund}` : ''].filter(Boolean).join(' · '),
      k.status === 'eingegangen' ? btn('k-fertig', k.id, t('kb.markDone')) + btn('k-weiter', k.id, t('kb.continued')) : '')), '') : ''}
    <section class="ck-drawer-sec"><h4>${esc(t('kb.handover'))}</h4><p class="hint">${esc(t('kb.handoverHint'))}</p>
      <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">${fld('kbUebergabe', t('kb.handover'), `type="date" value="${esc(crm.vertrag_uebergabe_am || '')}"`)}<button type="button" class="btn" data-kb="uebergabe">${esc(t('kb.save'))}</button></div></section>
    ${block(t('kb.access'), zugaenge.map((z) => zeile(`${z.name} · ${z.email}`, `${t(`kb.st.${z.status}`)}${z.letzter_login_at ? ` · ${t('kb.lastLogin')} ${fmtDateTime(z.letzter_login_at)}` : ''}`,
      (z.status === 'eingeladen' ? btn('z-einladen', z.id, t('kb.reinvite')) : '') + (z.status === 'gesperrt' ? btn('z-frei', z.id, t('kb.unlock')) : btn('z-sperren', z.id, t('kb.lock'), 'btn-danger')))), t('kb.noAccess'), `<button type="button" class="btn btn-primary" data-kb="z-neu">${esc(t('kb.invite'))}</button>`)}
    ${block(t('kb.invoices'), rechnungen.map((x) => zeile(`${x.art === 'storno' ? `${t('kb.storno')} ` : ''}${x.rechnungs_nr} · ${euro(x.betrag_cent)}`, `${fmtDate(x.rechnungsdatum)} · ${t(`kb.ist.${x.status}`)}${x.bezahlt_am ? ` ${fmtDate(x.bezahlt_am)}` : ''}${x.ausgeblendet_am ? ` · ${t('kb.hidden')}` : ''}`,
      (x.art === 'rechnung' && x.status === 'offen' ? btn('r-bezahlt', x.id, t('kb.markPaid')) : '') + (x.art === 'rechnung' && x.status === 'bezahlt' ? btn('r-offen', x.id, t('kb.markOpen')) : '') + (x.art === 'rechnung' && x.status !== 'storniert' ? btn('r-storno', x.id, t('kb.storno')) : '') + btn(x.ausgeblendet_am ? 'r-zeigen' : 'r-aus', x.id, t(x.ausgeblendet_am ? 'kb.show' : 'kb.hide')))), t('kb.noInvoices'), `<button type="button" class="btn" data-kb="r-neu">${esc(t('kb.addInvoice'))}</button>`)}
    ${block(t('kb.documents'), dokumente.map((x) => zeile(x.titel, `${t(`kb.dart.${x.art}`)} · ${fmtDate(x.created_at)}${x.ausgeblendet_am ? ` · ${t('kb.hidden')}` : ''}`, btn(x.ausgeblendet_am ? 'd-zeigen' : 'd-aus', x.id, t(x.ausgeblendet_am ? 'kb.show' : 'kb.hide')))), t('kb.noDocuments'), `<button type="button" class="btn" data-kb="d-neu">${esc(t('kb.addDocument'))}</button>`)}`;

  const dialog = (titel, html, knopf, senden) => openModal({ title: titel, bodyHTML: html, actions: [{ label: t('common.cancel'), onClick: () => true }, { label: knopf, kind: 'primary', onClick: senden }] });
  const heute = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
  const rechnungDialog = (storno) => dialog(storno ? `${t('kb.storno')}: ${storno.rechnungs_nr}` : t('kb.addInvoice'),
    `${fld('kbNr', t('kb.f.nr'), 'maxlength="60"')}${fld('kbDat', t('kb.f.date'), `type="date" value="${heute}"`)}${storno ? '' : fld('kbFaellig', t('kb.f.due'), 'type="date"')}${fld('kbBetrag', t('kb.f.amount'), `inputmode="decimal" value="${storno ? (storno.betrag_cent / 100).toFixed(2).replace('.', ',') : ''}"`)}${storno ? '' : fld('kbZeitraum', t('kb.f.period'), 'maxlength="120"')}${fld('kbPdf', 'PDF (max. 5 MB)', 'type="file" accept="application/pdf"')}<p class="hint">${esc(t('kb.invoiceHint'))}</p>`,
    t('kb.save'), async () => {
      const betragCent = betragZuCent($('#kbBetrag').value), pdf = await pdfBase64($('#kbPdf'));
      if (betragCent === null) { toast(t('kb.err.BETRAG_UNGUELTIG'), true); return false; }
      if (!pdf) { toast(t('kb.err.KEIN_GUELTIGES_PDF'), true); return false; }
      return sende('/rechnungen', 'POST', { art: storno ? 'storno' : 'rechnung', stornoZu: storno?.id, nummer: $('#kbNr').value, datum: $('#kbDat').value, faellig: $('#kbFaellig')?.value || null, betragCent, zeitraum: $('#kbZeitraum')?.value || null, pdf });
    });

  const AKTION = {
    'uebergabe': async () => { const w = $('#kbUebergabe', el).value || null; const { error } = await sb.from('ops_customers').update({ vertrag_uebergabe_am: w }).eq('id', crm.id); if (error) return fail(t('kb.handover'), error); crm.vertrag_uebergabe_am = w; toast(t('cust.saved')); },
    'z-neu': () => dialog(t('kb.invite'), `${fld('kbName', t('kb.f.name'), `maxlength="120" value="${esc(crm.contact_name || '')}"`)}${fld('kbMail', t('kb.f.email'), `type="email" value="${esc(crm.contact_email || '')}"`)}<p class="hint">${esc(t('kb.inviteHint'))}</p>`, t('kb.sendInvite'), () => sende('/zugaenge', 'POST', { name: $('#kbName').value, email: $('#kbMail').value }, 'kb.invited')),
    'z-einladen': (id) => sende(`/zugaenge/${id}/erneut-einladen`, 'POST', {}, 'kb.invited'),
    'z-frei': (id) => sende(`/zugaenge/${id}/freigeben`, 'POST'),
    'z-sperren': (id) => dialog(t('kb.lock'), `<p>${esc(t('kb.lockHint'))}</p>`, t('kb.lock'), () => sende(`/zugaenge/${id}/sperren`, 'POST')),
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
    'k-fertig': (id) => sende(`/kuendigungen/${id}`, 'PATCH', { status: 'bearbeitet' }),
    'k-weiter': (id) => sende(`/kuendigungen/${id}`, 'PATCH', { status: 'einvernehmlich_fortgesetzt' }),
  };
  el.querySelectorAll('[data-kb]').forEach((b) => b.addEventListener('click', async () => { b.disabled = true; try { await AKTION[b.dataset.kb](b.dataset.id); } finally { b.disabled = false; } }));
}
