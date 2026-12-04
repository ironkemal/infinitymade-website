// Praxura Cockpit — Angebots- & Zahlungskonfigurator + Preiskatalog (5D)
import { sb, $, esc, toast, fail, fmtDate, openModal, myRole } from './app.js?v=20261204b';
import { t } from './i18n.js?v=20261204b';
import { createQuoteStripeLink, sendQuoteEmail } from './cockpit-api.js?v=20261204b';

const CATALOG_GROUPS = ['Solo', 'Praxis', 'Team', 'Groß', 'Einrichtung', 'Add-ons'];
const CATALOG_CATEGORIES = ['licence', 'setup', 'addon'];
const PAYMENT_METHODS = ['rechnung_sepa', 'sepa_lastschrift', 'stripe_link'];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function clamp(n, min, max) {
  const v = Number(n);
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function isMissingTableError(err) {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /does not exist|could not find the table/i.test(err.message || '');
}

function fmtEur(val, digits = 2) {
  return (Number(val) || 0).toLocaleString('de-DE', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }) + ' €';
}

function normalizeCycle(c) {
  return c === 'annual' || c === 'yearly' ? 'annual' : 'monthly';
}

function normalizeVatMode(v) {
  return v === 'ust_19' || v === '19' ? 'ust_19' : 'kleinunternehmer_19';
}

function normalizePaymentMethod(pm) {
  if (pm === 'rechnung') return 'rechnung_sepa';
  return PAYMENT_METHODS.includes(pm) ? pm : 'rechnung_sepa';
}

function normalizeCatalogRow(r) {
  const monthlyEur = Number(r.monthly_eur ?? 0);
  const onetimeEur = Number(r.onetime_eur ?? 0);
  let type = 'monthly';
  let unitEur = monthlyEur;
  if (onetimeEur > 0 && monthlyEur === 0) {
    type = 'onetime';
    unitEur = onetimeEur;
  } else if (monthlyEur === 0 && onetimeEur === 0) {
    type = r.category === 'setup' ? 'onetime' : 'monthly';
    unitEur = Number(r.unit_eur ?? r.price_eur ?? 0);
  }
  return {
    id: r.id,
    code: r.code || '',
    category: r.category || 'addon',
    name: r.name || '',
    description: r.description || '',
    type,
    unit_eur: unitEur,
    monthly_eur: monthlyEur,
    onetime_eur: onetimeEur,
    annual_discount_pct: Number(r.annual_discount_pct ?? 10),
    is_active: r.is_active !== false,
    sort_order: Number(r.sort_order ?? 100),
    _raw: r,
  };
}

/**
 * Reine Kalkulationsfunktion für Angebote (spiegelt Backend-Mathematik).
 * Keine hartcodierten Produktpreise — arbeitet ausschließlich auf Eingabepositionen.
 * @param {object} input
 */
export function calcQuotePreview(input = {}) {
  const items = Array.isArray(input.items) ? input.items : [];
  const billing_cycle = normalizeCycle(input.billing_cycle);
  const annual_discount_pct = clamp(input.annual_discount_pct ?? 10, 0, 100);
  const custom_discount_pct = clamp(input.custom_discount_pct ?? 0, 0, 100);
  const custom_discount_eur = Math.max(0, Number(input.custom_discount_eur) || 0);
  const promo_discount_months = Math.round(clamp(input.promo_discount_months ?? 0, 0, 36));
  const promo_discount_pct = clamp(input.promo_discount_pct ?? 0, 0, 100);
  const vat_mode = normalizeVatMode(input.vat_mode);
  const vat_rate = vat_mode === 'ust_19' ? 0.19 : 0;

  let monthly_base_eur = 0;
  let onetime_eur = 0;
  for (const it of items) {
    const qty = Math.max(0, Number(it?.qty) || 0);
    const unit = Math.max(0, Number(it?.unit_eur) || 0);
    const line = qty * unit;
    if (it?.type === 'onetime') onetime_eur += line;
    else monthly_base_eur += line;
  }
  monthly_base_eur = round2(monthly_base_eur);
  onetime_eur = round2(onetime_eur);

  // Dauerhafter Rabatt (% vor €) + ggf. Jahresrabatt
  const afterCustomPct = monthly_base_eur * (1 - custom_discount_pct / 100);
  const afterCustom = Math.max(0, afterCustomPct - custom_discount_eur);
  const afterCycle = billing_cycle === 'annual'
    ? Math.max(0, afterCustom * (1 - annual_discount_pct / 100))
    : afterCustom;
  const regular_monthly_net = round2(afterCycle);

  // Aktionsrabatt auf die ersten X Monate
  const promo_monthly_net = promo_discount_months > 0
    ? round2(Math.max(0, regular_monthly_net * (1 - promo_discount_pct / 100)))
    : regular_monthly_net;

  // Jahr-1-Gesamtbetrag (12 Monate + Einrichtung)
  const promoInYear1 = Math.min(12, promo_discount_months);
  const regularInYear1 = 12 - promoInYear1;
  const year1_recurring_net = round2(promoInYear1 * promo_monthly_net + regularInYear1 * regular_monthly_net);
  const year1_total_net = round2(year1_recurring_net + onetime_eur);
  const year1_total_brutto = round2(year1_total_net * (1 + vat_rate));

  // Erste Zahlung (bei Jahresabrechnung: Jahr 1; bei Monatsabrechnung: Monat 1 + Einrichtung)
  const first_recurring_net = billing_cycle === 'annual'
    ? year1_recurring_net
    : (promo_discount_months > 0 ? promo_monthly_net : regular_monthly_net);
  const first_payment_net = round2(first_recurring_net + onetime_eur);
  const first_payment_vat = round2(first_payment_net * vat_rate);
  const first_payment_brutto = round2(first_payment_net + first_payment_vat);

  return {
    monthly_base_eur,
    onetime_eur,
    setup_fee_eur: onetime_eur,
    regular_monthly_net,
    effective_monthly_eur: regular_monthly_net,
    promo_monthly_net,
    promo_months: promo_discount_months,
    promo_pct: promo_discount_pct,
    billing_cycle,
    annual_discount_pct,
    custom_discount_pct,
    custom_discount_eur,
    vat_mode,
    vat_rate,
    first_payment_net,
    first_payment_vat,
    first_payment_brutto,
    year1_recurring_net,
    year1_total_net,
    year1_total_brutto,
  };
}

function matchCatalogGroup(item) {
  const hay = `${item.code} ${item.name}`.toLowerCase();
  if (hay.includes('solo')) return 'Solo';
  if (hay.includes('praxis')) return 'Praxis';
  if (hay.includes('team')) return 'Team';
  if (hay.includes('groß') || hay.includes('gross')) return 'Groß';
  if (item.category === 'setup' || hay.includes('einricht') || hay.includes('setup')) return 'Einrichtung';
  return 'Add-ons';
}

/**
 * Öffnet den Angebots- & Zahlungskonfigurator für einen Kunden (`founder` & `sales`).
 */
export async function openQuoteModal(customer, existingQuote = null, onSaved = null) {
  const role = myRole();
  if (role !== 'founder' && role !== 'sales') {
    toast(t('q.roleDenied'), true);
    return;
  }
  if (!customer?.id) return;

  // Aktiven Katalog aus Supabase laden (kein Fallback mit hartcodierten Preisen!)
  const { data: catRaw, error: catErr } = await sb
    .from('ops_price_catalog')
    .select('*')
    .order('sort_order', { ascending: true });

  const catalogMissing = isMissingTableError(catErr);
  if (catErr && !catalogMissing) {
    fail('Preiskatalog', catErr);
  }
  const catalogItems = (catRaw || []).map(normalizeCatalogRow).filter((c) => c.is_active);

  // Bearbeitungszustand
  let savedQuoteId = existingQuote?.id || null;
  let items = Array.isArray(existingQuote?.items) && existingQuote.items.length
    ? existingQuote.items.map((it) => ({
        name: String(it.name || ''),
        type: it.type === 'onetime' ? 'onetime' : 'monthly',
        qty: Number(it.qty ?? 1),
        unit_eur: Number(it.unit_eur ?? 0),
      }))
    : [];

  let billing_cycle = normalizeCycle(existingQuote?.billing_cycle);
  let annual_discount_pct = Number(existingQuote?.annual_discount_pct ?? 10);
  let promo_discount_months = Number(existingQuote?.promo_discount_months ?? 0);
  let promo_discount_pct = Number(existingQuote?.promo_discount_pct ?? 0);
  let custom_discount_pct = Number(existingQuote?.custom_discount_pct ?? 0);
  let custom_discount_eur = Number(existingQuote?.custom_discount_eur ?? 0);
  let vat_mode = normalizeVatMode(existingQuote?.vat_mode);
  let payment_method = normalizePaymentMethod(existingQuote?.payment_method);
  let payment_start_date = existingQuote?.payment_start_date || customer.billing_start_date || '';
  let valid_until = existingQuote?.valid_until || '';
  let notes = existingQuote?.notes || '';
  let stripeUrl = existingQuote?.stripe_payment_url || existingQuote?.stripe_checkout_url || existingQuote?.stripe_url || '';
  let emailedInfo = existingQuote?.emailed_at
    ? `${existingQuote.emailed_to || customer.contact_email || ''} (${fmtDate(existingQuote.emailed_at)})`
    : '';

  const buildPayload = () => {
    const cleanItems = items
      .map((it) => ({
        name: String(it.name || '').trim(),
        type: it.type === 'onetime' ? 'onetime' : 'monthly',
        qty: Math.max(0, Number(it.qty) || 0),
        unit_eur: Math.max(0, Number(it.unit_eur) || 0),
      }))
      .filter((it) => it.name.length > 0);
    const preview = calcQuotePreview({
      items: cleanItems,
      billing_cycle,
      annual_discount_pct,
      promo_discount_months,
      promo_discount_pct,
      custom_discount_pct,
      custom_discount_eur,
      vat_mode,
    });
    return {
      cleanItems,
      preview,
      row: {
        customer_id: customer.id,
        items: cleanItems,
        billing_cycle,
        annual_discount_pct,
        promo_discount_months,
        promo_discount_pct,
        custom_discount_pct,
        custom_discount_eur,
        vat_mode,
        payment_method,
        payment_start_date: payment_start_date || null,
        valid_until: valid_until || null,
        notes,
        totals: preview,
      },
    };
  };

  const saveQuote = async ({ silent = false } = {}) => {
    const { cleanItems, preview, row } = buildPayload();
    if (!cleanItems.length) {
      toast(t('q.errNoItems'), true);
      return null;
    }

    const res = savedQuoteId
      ? await sb.from('ops_customer_quotes').update(row).eq('id', savedQuoteId).select('*').single()
      : await sb.from('ops_customer_quotes').insert(row).select('*').single();

    if (res.error) {
      if (isMissingTableError(res.error)) toast(t('q.schemaPending'), true);
      else fail('Angebot speichern', res.error);
      return null;
    }
    savedQuoteId = res.data.id;
    if (!silent) toast(t('q.savedToast'));
    if (onSaved) await onSaved(res.data, preview);
    return { quote: res.data, preview };
  };

  let bodyRef = null;

  const renderPreviewOnly = () => {
    if (!bodyRef) return;
    const prevEl = $('#qPreviewBox', bodyRef);
    if (!prevEl) return;
    const p = calcQuotePreview({
      items,
      billing_cycle,
      annual_discount_pct,
      promo_discount_months,
      promo_discount_pct,
      custom_discount_pct,
      custom_discount_eur,
      vat_mode,
    });
    prevEl.innerHTML = `
      <div class="quote-preview-grid">
        <div>
          <span>${esc(t('q.prev.regularMonthly'))}</span>
          <strong>${esc(fmtEur(p.regular_monthly_net))}</strong>
          <small>${esc(t('q.prev.baseHint', { base: fmtEur(p.monthly_base_eur) }))}</small>
        </div>
        <div>
          <span>${esc(t('q.prev.promoMonthly'))}</span>
          <strong>${p.promo_months > 0 ? `${esc(fmtEur(p.promo_monthly_net))} × ${esc(p.promo_months)} ${esc(t('q.monthsShort'))}` : '—'}</strong>
          <small>${p.promo_months > 0 ? esc(`-${p.promo_pct} %`) : esc(t('q.prev.noPromo'))}</small>
        </div>
        <div>
          <span>${esc(t('q.prev.onetime'))}</span>
          <strong>${esc(fmtEur(p.onetime_eur))}</strong>
          <small>${esc(t('q.prev.setupLabel'))}</small>
        </div>
        <div>
          <span>${esc(t('q.prev.firstPayment'))}</span>
          <strong>${esc(fmtEur(p.first_payment_net))} ${esc(t('q.net'))}</strong>
          <small>${esc(fmtEur(p.first_payment_brutto))} ${esc(t('q.brutto'))} (${p.vat_mode === 'ust_19' ? '19 % USt' : '§ 19 UStG 0 %'})</small>
        </div>
        <div>
          <span>${esc(t('q.prev.year1Net'))}</span>
          <strong>${esc(fmtEur(p.year1_total_net))}</strong>
          <small>${esc(fmtEur(p.year1_total_brutto))} ${esc(t('q.brutto'))}</small>
        </div>
      </div>
    `;
  };

  const renderModalBody = () => {
    if (!bodyRef) return;
    const grouped = new Map(CATALOG_GROUPS.map((g) => [g, []]));
    for (const item of catalogItems) {
      const grp = matchCatalogGroup(item);
      grouped.get(grp).push(item);
    }

    bodyRef.innerHTML = `
      <div class="quote-modal-wrap">
        <div class="quote-sec">
          <div class="quote-sec-head">
            <h4>${esc(t('q.catalogPresets'))}</h4>
            ${role === 'founder'
              ? `<button type="button" class="btn btn-ghost ck-btn-sm" id="qOpenCatalogBtn">${esc(t('q.openCatalogBtn'))}</button>`
              : ''}
          </div>
          ${catalogMissing
            ? `<div class="ck-banner ck-banner-warn">${esc(t('q.schemaPending'))}</div>`
            : catalogItems.length === 0
              ? `<div class="ck-banner ck-banner-info">${esc(t('q.catalogEmptyHint'))}</div>`
              : `<div class="quote-presets">
                  ${CATALOG_GROUPS.map((grp) => {
                    const list = grouped.get(grp) || [];
                    if (!list.length) return '';
                    return `
                      <div class="quote-preset-group">
                        <span class="quote-preset-label">${esc(grp)}</span>
                        <div class="quote-preset-btns">
                          ${list.map((c) => `
                            <button type="button" class="btn btn-ghost ck-btn-sm" data-cat-add="${esc(c.id)}">
                              + ${esc(c.name)} (${esc(fmtEur(c.unit_eur))}${c.type === 'monthly' ? '/mtl.' : ''})
                            </button>
                          `).join('')}
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>`}
        </div>

        <div class="quote-sec">
          <div class="quote-sec-head">
            <h4>${esc(t('q.itemsTitle'))}</h4>
            <button type="button" class="btn btn-ghost ck-btn-sm" id="qAddRowBtn">+ ${esc(t('q.addPosition'))}</button>
          </div>
          <div class="quote-items-wrap">
            <table class="ck-table quote-items-table">
              <thead>
                <tr>
                  <th>${esc(t('q.col.name'))}</th>
                  <th>${esc(t('q.col.type'))}</th>
                  <th style="width:76px">${esc(t('q.col.qty'))}</th>
                  <th style="width:110px">${esc(t('q.col.unitEur'))}</th>
                  <th style="width:92px">${esc(t('q.col.lineTotal'))}</th>
                  <th style="width:40px"></th>
                </tr>
              </thead>
              <tbody id="qItemsBody">
                ${items.length === 0
                  ? `<tr><td colspan="6"><p class="empty">${esc(t('q.noItemsYet'))}</p></td></tr>`
                  : items.map((it, idx) => {
                      const lineTotal = (Number(it.qty) || 0) * (Number(it.unit_eur) || 0);
                      return `
                        <tr data-item-idx="${idx}">
                          <td><input class="q-in" data-field="name" value="${esc(it.name)}" placeholder="${esc(t('q.col.name'))}"></td>
                          <td>
                            <select class="q-in" data-field="type">
                              <option value="monthly" ${it.type === 'monthly' ? 'selected' : ''}>${esc(t('q.type.monthly'))}</option>
                              <option value="onetime" ${it.type === 'onetime' ? 'selected' : ''}>${esc(t('q.type.onetime'))}</option>
                            </select>
                          </td>
                          <td><input class="q-in" type="number" min="0" step="1" data-field="qty" value="${esc(it.qty)}"></td>
                          <td><input class="q-in" type="number" min="0" step="0.01" data-field="unit_eur" value="${esc(it.unit_eur)}" placeholder="0.00"></td>
                          <td class="quote-line-total" data-line-total="${idx}">${esc(fmtEur(lineTotal))}</td>
                          <td><button type="button" class="btn btn-icon btn-danger" data-del-idx="${idx}" title="${esc(t('common.delete'))}">×</button></td>
                        </tr>
                      `;
                    }).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <div class="quote-sec">
          <h4>${esc(t('q.discountsTitle'))}</h4>
          <div class="quote-grid-3">
            <label class="fld">
              <span>${esc(t('q.field.billingCycle'))}</span>
              <select id="qCycle">
                <option value="monthly" ${billing_cycle === 'monthly' ? 'selected' : ''}>${esc(t('q.cycle.monthly'))}</option>
                <option value="annual" ${billing_cycle === 'annual' ? 'selected' : ''}>${esc(t('q.cycle.yearly'))}</option>
              </select>
            </label>
            <label class="fld">
              <span>${esc(t('q.field.annualDiscountPct'))}</span>
              <input type="number" min="0" max="100" step="0.5" id="qAnnualPct" value="${esc(annual_discount_pct)}">
            </label>
            <label class="fld">
              <span>${esc(t('q.field.vatMode'))}</span>
              <select id="qVatMode">
                <option value="kleinunternehmer_19" ${vat_mode === 'kleinunternehmer_19' ? 'selected' : ''}>${esc(t('q.vat.kleinunternehmer'))}</option>
                <option value="ust_19" ${vat_mode === 'ust_19' ? 'selected' : ''}>${esc(t('q.vat.ust19'))}</option>
              </select>
            </label>
          </div>

          <div class="quote-grid-4" style="margin-top:10px">
            <label class="fld">
              <span>${esc(t('q.field.promoMonths'))}</span>
              <input type="number" min="0" max="36" step="1" id="qPromoMonths" value="${esc(promo_discount_months)}">
            </label>
            <label class="fld">
              <span>${esc(t('q.field.promoPct'))}</span>
              <input type="number" min="0" max="100" step="1" id="qPromoPct" value="${esc(promo_discount_pct)}">
            </label>
            <label class="fld">
              <span>${esc(t('q.field.customPct'))}</span>
              <input type="number" min="0" max="100" step="0.5" id="qCustomPct" value="${esc(custom_discount_pct)}">
            </label>
            <label class="fld">
              <span>${esc(t('q.field.customEur'))}</span>
              <input type="number" min="0" step="0.01" id="qCustomEur" value="${esc(custom_discount_eur)}">
            </label>
          </div>

          <div class="quote-grid-3" style="margin-top:10px">
            <label class="fld">
              <span>${esc(t('q.field.paymentMethod'))}</span>
              <select id="qPayMethod">
                ${PAYMENT_METHODS.map((pm) => `<option value="${pm}" ${payment_method === pm ? 'selected' : ''}>${esc(t(`q.pay.${pm}`))}</option>`).join('')}
              </select>
            </label>
            <label class="fld">
              <span>${esc(t('q.field.paymentStart'))}</span>
              <input type="date" id="qPayStart" value="${esc(payment_start_date)}">
            </label>
            <label class="fld">
              <span>${esc(t('q.field.validUntil'))}</span>
              <input type="date" id="qValidUntil" value="${esc(valid_until)}">
            </label>
          </div>

          <label class="fld" style="margin-top:10px">
            <span>${esc(t('q.field.notes'))}</span>
            <textarea id="qNotes" style="min-height:60px">${esc(notes)}</textarea>
          </label>
        </div>

        <div class="quote-sec quote-preview-card">
          <h4>${esc(t('q.previewTitle'))}</h4>
          <div id="qPreviewBox"></div>
        </div>

        <div id="qStripeBox" ${stripeUrl ? '' : 'hidden'} class="quote-sec">
          <h4>${esc(t('q.stripeLinkTitle'))}</h4>
          <div class="quote-copy-row">
            <input type="text" readonly id="qStripeUrlInput" value="${esc(stripeUrl)}">
            <button type="button" class="btn btn-ghost" id="qCopyStripeBtn">${esc(t('q.copy'))}</button>
          </div>
        </div>

        <div class="quote-sec">
          <div class="quote-grid-2">
            <label class="fld">
              <span>${esc(t('q.field.emailTo'))}</span>
              <input type="email" id="qEmailTo" value="${esc(customer.contact_email || '')}" placeholder="praxis@beispiel.de">
            </label>
            <div class="fld">
              <span>${esc(t('q.emailStatus'))}</span>
              <div class="quote-status-val" id="qEmailStatus">${esc(emailedInfo || t('q.notEmailedYet'))}</div>
            </div>
          </div>
        </div>
      </div>
    `;

    renderPreviewOnly();

    $('#qOpenCatalogBtn', bodyRef)?.addEventListener('click', () => {
      openPriceCatalogModal(() => openQuoteModal(customer, existingQuote, onSaved));
    });

    bodyRef.querySelectorAll('[data-cat-add]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.getAttribute('data-cat-add');
        const found = catalogItems.find((c) => String(c.id) === String(id));
        if (!found) return;
        if (found.monthly_eur > 0 && found.onetime_eur > 0) {
          items.push({ name: found.name, type: 'monthly', qty: 1, unit_eur: found.monthly_eur });
          items.push({ name: `${found.name} (Einrichtung)`, type: 'onetime', qty: 1, unit_eur: found.onetime_eur });
        } else {
          items.push({
            name: found.name,
            type: found.type,
            qty: 1,
            unit_eur: found.unit_eur,
          });
        }
        renderModalBody();
      });
    });

    $('#qAddRowBtn', bodyRef)?.addEventListener('click', () => {
      items.push({ name: '', type: 'monthly', qty: 1, unit_eur: 0 });
      renderModalBody();
    });

    bodyRef.querySelectorAll('[data-del-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-del-idx'));
        items.splice(idx, 1);
        renderModalBody();
      });
    });

    bodyRef.querySelectorAll('#qItemsBody [data-item-idx]').forEach((tr) => {
      const idx = Number(tr.getAttribute('data-item-idx'));
      tr.querySelectorAll('[data-field]').forEach((el) => {
        const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
        el.addEventListener(eventName, () => {
          const field = el.getAttribute('data-field');
          if (!items[idx]) return;
          if (field === 'qty' || field === 'unit_eur') items[idx][field] = Number(el.value) || 0;
          else items[idx][field] = el.value;
          const lt = (Number(items[idx].qty) || 0) * (Number(items[idx].unit_eur) || 0);
          const cell = $(`[data-line-total="${idx}"]`, bodyRef);
          if (cell) cell.textContent = fmtEur(lt);
          renderPreviewOnly();
        });
      });
    });

    const bindNum = (sel, setter) => {
      $(sel, bodyRef)?.addEventListener('input', (e) => {
        setter(Number(e.target.value) || 0);
        renderPreviewOnly();
      });
    };
    $('#qCycle', bodyRef)?.addEventListener('change', (e) => { billing_cycle = e.target.value; renderPreviewOnly(); });
    $('#qVatMode', bodyRef)?.addEventListener('change', (e) => { vat_mode = e.target.value; renderPreviewOnly(); });
    $('#qPayMethod', bodyRef)?.addEventListener('change', (e) => { payment_method = e.target.value; });
    $('#qPayStart', bodyRef)?.addEventListener('change', (e) => { payment_start_date = e.target.value; });
    $('#qValidUntil', bodyRef)?.addEventListener('change', (e) => { valid_until = e.target.value; });
    $('#qNotes', bodyRef)?.addEventListener('input', (e) => { notes = e.target.value; });
    bindNum('#qAnnualPct', (v) => { annual_discount_pct = v; });
    bindNum('#qPromoMonths', (v) => { promo_discount_months = v; });
    bindNum('#qPromoPct', (v) => { promo_discount_pct = v; });
    bindNum('#qCustomPct', (v) => { custom_discount_pct = v; });
    bindNum('#qCustomEur', (v) => { custom_discount_eur = v; });

    $('#qCopyStripeBtn', bodyRef)?.addEventListener('click', async () => {
      const inp = $('#qStripeUrlInput', bodyRef);
      if (!inp?.value) return;
      try {
        await navigator.clipboard.writeText(inp.value);
        toast(t('q.copiedToast'));
      } catch {
        inp.select();
        document.execCommand('copy');
        toast(t('q.copiedToast'));
      }
    });
  };

  openModal({
    title: existingQuote
      ? `${t('q.editTitle')}: ${customer.display_name}`
      : `${t('q.newTitle')}: ${customer.display_name}`,
    bodyHTML: '<div id="qRoot"></div>',
    onOpen: (body) => {
      bodyRef = body;
      body.closest('.modal')?.classList.add('is-wide');
      renderModalBody();
    },
    actions: [
      {
        label: t('common.cancel'),
        onClick: () => {
          bodyRef?.closest('.modal')?.classList.remove('is-wide');
          return true;
        },
      },
      {
        label: t('q.btn.stripeLink'),
        onClick: async () => {
          const saved = await saveQuote({ silent: true });
          if (!saved) return false;
          const res = await createQuoteStripeLink(saved.quote.id);
          if (!res.ok) {
            if (res.status === 503 || res.reason === 'STRIPE_NOT_CONFIGURED') {
              toast(t('q.stripeNotConfigured'), true);
            } else {
              toast(res.reason || t('q.stripeError'), true);
            }
            return false;
          }
          stripeUrl = res.data?.url || '';
          const box = $('#qStripeBox', bodyRef);
          const inp = $('#qStripeUrlInput', bodyRef);
          if (box && inp && stripeUrl) {
            inp.value = stripeUrl;
            box.hidden = false;
          }
          toast(t('q.stripeCreatedToast'));
          if (onSaved) await onSaved(saved.quote, saved.preview);
          return false;
        },
      },
      {
        label: t('q.btn.sendEmail'),
        onClick: async () => {
          const to = $('#qEmailTo', bodyRef)?.value.trim() || customer.contact_email || '';
          if (!to) {
            toast(t('q.errNoEmail'), true);
            return false;
          }
          const saved = await saveQuote({ silent: true });
          if (!saved) return false;
          const res = await sendQuoteEmail(saved.quote.id, { to });
          if (!res.ok) {
            if (res.status === 503 || res.reason === 'SMTP_NOT_CONFIGURED') {
              toast(t('q.smtpNotConfigured'), true);
            } else {
              toast(res.reason || t('q.emailError'), true);
            }
            return false;
          }
          emailedInfo = `${res.data?.emailedTo || to} (${fmtDate(res.data?.emailedAt || new Date().toISOString())})`;
          const stEl = $('#qEmailStatus', bodyRef);
          if (stEl) stEl.textContent = emailedInfo;
          toast(t('q.emailSentToast', { to: res.data?.emailedTo || to }));
          if (onSaved) await onSaved(saved.quote, saved.preview);
          return false;
        },
      },
      {
        label: t('q.btn.applyContract'),
        onClick: async () => {
          const saved = await saveQuote({ silent: true });
          if (!saved) return false;
          const { preview } = saved;

          const bilPayload = {
            customer_id: customer.id,
            billing_mode: payment_method === 'stripe_link' ? 'stripe' : 'rechnung',
            billing_cycle: preview.billing_cycle,
            vat_mode: preview.vat_mode,
            contract_monthly_eur: preview.effective_monthly_eur,
            setup_fee_eur: preview.setup_fee_eur,
            payment_status: 'ok',
          };

          const { error: bilErr } = await sb
            .from('ops_customer_billing')
            .upsert(bilPayload, { onConflict: 'customer_id' });
          if (bilErr) {
            fail('Vertrag übernehmen', bilErr);
            return false;
          }

          if (payment_start_date) {
            await sb.from('ops_customers').update({ billing_start_date: payment_start_date }).eq('id', customer.id);
          }

          toast(t('q.appliedContractToast'));
          bodyRef?.closest('.modal')?.classList.remove('is-wide');
          if (onSaved) await onSaved(saved.quote, preview, { appliedContract: true });
          return true;
        },
      },
      {
        label: t('common.save'),
        kind: 'primary',
        onClick: async () => {
          const saved = await saveQuote();
          if (!saved) return false;
          bodyRef?.closest('.modal')?.classList.remove('is-wide');
          return true;
        },
      },
    ],
  });
}

/**
 * Founder-only Preiskatalog-CRUD-Modal (`ops_price_catalog`).
 */
export async function openPriceCatalogModal(onUpdated = null) {
  if (myRole() !== 'founder') {
    toast(t('team.founderOnly'), true);
    return;
  }

  let rows = [];
  let schemaMissing = false;

  async function reloadRows() {
    const { data, error } = await sb
      .from('ops_price_catalog')
      .select('*')
      .order('sort_order', { ascending: true });
    if (error) {
      if (isMissingTableError(error)) {
        schemaMissing = true;
        rows = [];
        return;
      }
      fail('Preiskatalog', error);
      return;
    }
    schemaMissing = false;
    rows = (data || []).map(normalizeCatalogRow);
  }

  await reloadRows();

  let bodyRef = null;

  const renderCatalogBody = () => {
    if (!bodyRef) return;
    bodyRef.innerHTML = `
      <div class="quote-modal-wrap">
        ${schemaMissing
          ? `<div class="ck-banner ck-banner-warn">${esc(t('q.schemaPending'))}</div>`
          : ''}
        <p class="hint" style="margin:0">${esc(t('q.cat.subtitle'))}</p>

        <div class="quote-items-wrap">
          <table class="ck-table">
            <thead>
              <tr>
                <th>${esc(t('q.cat.col.code'))}</th>
                <th>${esc(t('q.cat.col.category'))}</th>
                <th>${esc(t('q.col.name'))}</th>
                <th style="width:105px">${esc(t('q.cat.col.monthlyEur'))}</th>
                <th style="width:105px">${esc(t('q.cat.col.onetimeEur'))}</th>
                <th style="width:66px">${esc(t('q.cat.col.active'))}</th>
                <th style="width:80px"></th>
              </tr>
            </thead>
            <tbody>
              ${rows.length === 0
                ? `<tr><td colspan="7"><p class="empty">${esc(t('q.cat.empty'))}</p></td></tr>`
                : rows.map((r) => `
                    <tr data-cat-row="${esc(r.id)}">
                      <td><input class="q-in" data-cf="code" value="${esc(r.code)}"></td>
                      <td>
                        <select class="q-in" data-cf="category">
                          ${CATALOG_CATEGORIES.map((c) => `<option value="${c}" ${r.category === c ? 'selected' : ''}>${esc(t(`q.cat.kind.${c}`))}</option>`).join('')}
                        </select>
                      </td>
                      <td><input class="q-in" data-cf="name" value="${esc(r.name)}"></td>
                      <td><input class="q-in" type="number" min="0" step="0.01" data-cf="monthly_eur" value="${esc(r.monthly_eur)}"></td>
                      <td><input class="q-in" type="number" min="0" step="0.01" data-cf="onetime_eur" value="${esc(r.onetime_eur)}"></td>
                      <td style="text-align:center"><input type="checkbox" data-cf="is_active" ${r.is_active ? 'checked' : ''}></td>
                      <td><button type="button" class="btn btn-ghost ck-btn-sm" data-cat-save="${esc(r.id)}">${esc(t('common.save'))}</button></td>
                    </tr>
                  `).join('')}
            </tbody>
          </table>
        </div>

        <div class="quote-sec">
          <h4>${esc(t('q.cat.addTitle'))}</h4>
          <div class="quote-grid-3">
            <label class="fld">
              <span>${esc(t('q.cat.col.code'))}</span>
              <input id="catNewCode" placeholder="solo_plan">
            </label>
            <label class="fld">
              <span>${esc(t('q.cat.col.category'))}</span>
              <select id="catNewCat">
                ${CATALOG_CATEGORIES.map((g) => `<option value="${esc(g)}">${esc(t(`q.cat.kind.${g}`))}</option>`).join('')}
              </select>
            </label>
            <label class="fld">
              <span>${esc(t('q.col.name'))}</span>
              <input id="catNewName" placeholder="${esc(t('q.col.name'))}">
            </label>
          </div>
          <div class="quote-grid-4" style="margin-top:8px;align-items:end">
            <label class="fld">
              <span>${esc(t('q.cat.col.monthlyEur'))}</span>
              <input type="number" min="0" step="0.01" id="catNewMonthly" placeholder="0.00" value="0">
            </label>
            <label class="fld">
              <span>${esc(t('q.cat.col.onetimeEur'))}</span>
              <input type="number" min="0" step="0.01" id="catNewOnetime" placeholder="0.00" value="0">
            </label>
            <label class="fld">
              <span>${esc(t('q.cat.col.sort'))}</span>
              <input type="number" step="1" id="catNewSort" value="${esc((rows.length + 1) * 10)}">
            </label>
            <button type="button" class="btn btn-primary" id="catAddSubmitBtn">+ ${esc(t('q.cat.addBtn'))}</button>
          </div>
        </div>
      </div>
    `;

    bodyRef.querySelectorAll('[data-cat-save]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.getAttribute('data-cat-save');
        const tr = bodyRef.querySelector(`tr[data-cat-row="${CSS.escape(id)}"]`);
        if (!tr) return;
        const updateObj = {
          code: $('[data-cf="code"]', tr).value.trim(),
          category: $('[data-cf="category"]', tr).value,
          name: $('[data-cf="name"]', tr).value.trim(),
          monthly_eur: Math.max(0, Number($('[data-cf="monthly_eur"]', tr).value) || 0),
          onetime_eur: Math.max(0, Number($('[data-cf="onetime_eur"]', tr).value) || 0),
          is_active: $('[data-cf="is_active"]', tr).checked,
        };
        if (!updateObj.name || !updateObj.code) return;

        const { error } = await sb.from('ops_price_catalog').update(updateObj).eq('id', id);
        if (error) return fail('Katalog speichern', error);
        toast(t('cust.saved'));
        await reloadRows();
        renderCatalogBody();
        if (onUpdated) onUpdated();
      });
    });

    $('#catAddSubmitBtn', bodyRef)?.addEventListener('click', async () => {
      const name = $('#catNewName', bodyRef).value.trim();
      if (!name) return;
      const code = $('#catNewCode', bodyRef).value.trim()
        || name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
        || `pos_${Date.now()}`;

      const insertObj = {
        code,
        category: $('#catNewCat', bodyRef).value,
        name,
        monthly_eur: Math.max(0, Number($('#catNewMonthly', bodyRef).value) || 0),
        onetime_eur: Math.max(0, Number($('#catNewOnetime', bodyRef).value) || 0),
        sort_order: Number($('#catNewSort', bodyRef).value) || 100,
        is_active: true,
      };

      const { error } = await sb.from('ops_price_catalog').insert(insertObj);
      if (error) {
        if (isMissingTableError(error)) toast(t('q.schemaPending'), true);
        else fail('Katalog anlegen', error);
        return;
      }
      toast(t('cust.saved'));
      await reloadRows();
      renderCatalogBody();
      if (onUpdated) onUpdated();
    });
  };

  openModal({
    title: t('q.cat.modalTitle'),
    bodyHTML: '<div id="qCatRoot"></div>',
    onOpen: (body) => {
      bodyRef = body;
      body.closest('.modal')?.classList.add('is-wide');
      renderCatalogBody();
    },
    actions: [
      {
        label: t('common.close'),
        kind: 'primary',
        onClick: () => {
          bodyRef?.closest('.modal')?.classList.remove('is-wide');
          return true;
        },
      },
    ],
  });
}
