import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { datumDe } from './datum.js?v=20261001a';
import { heilmittelText } from './heilmittel-anzeige.js?v=20261228m3';
/**
 * rechnung-ansicht.js — Rechnungsliste + Druckansicht, und der Umschalter
 * zwischen Liste / Editor / Ansicht.
 *
 * Warum es das gibt
 * ─────────────────
 * `dashboard.js` wächst nicht mehr (Konsey 2026-08-13, tools/check-dashboard-size.sh).
 * `renderInvList()`, `openInvView()`, `closeInvView()` und `renderRezeptBadges()`
 * waren reiner Rechnungen-Code ohne externe Aufrufer (kein `window.*`, kein
 * `onclick=` im HTML) — mechanischer Umzug, Verhalten unverändert.
 *
 * Dabei gleich behoben: der Liste/Editor/Ansicht-Umschalter stand an fünf
 * Stellen von Hand da (openInvView-Ende, closeInvView, openInvEditor-Anfang,
 * closeInvEditor, und ein Flicken im invvEditBtn-Handler, der `invView.hidden`
 * allein setzte, weil openInvEditor es nicht tat). Die fünfte Stelle war ein
 * Symptom: `openInvEditor` fasste `#invView` nie an, also blieb es sichtbar,
 * wenn man während einer offenen Ansicht auf ein anderes Panel und über eine
 * Brücke (z. B. Podologie → „Rechnung erstellen") zurück in den Editor kam —
 * Ansicht und Editor lagen dann übereinander. `zeigeRechnungsModus()` setzt
 * jetzt immer alle vier Elemente, der Flicken fällt weg und der Überlapp kann
 * nicht mehr auftreten.
 *
 * Erste Verwendung: dashboard.js, Rechnungen-Panel (`#panel-rechnungen`).
 */

import { bgEmpfaengerBlock, bgAusZeile, mitKassenfeldern } from './bg-angaben.js?v=20261229m5';
import { brandingAus, ausstellerSnapshot } from './branding.js?v=20261214c1';
import { setzeDmrzKnopf, dmrzKennungZeigen } from './rechnung-dmrz.js?v=20261231f';
import { typKennzeichen } from './rechnung-summen.js?v=20261214f1';
import { ladeStempelDataUrl } from './stempel.js?v=20261123sp1';
import { belegDruckUrl } from './beleg-druck.js?v=20261231f';
import { mountRechnungMail, merkeRechnungFuerMail } from './rechnung-mail.js?v=20261231ak2';
import { schliesseRechnungAb, storniereRechnung, istAltentwurfOhneSitzungen } from './rechnung-zahlung.js?v=20261231f';

/** Pflichthinweis im Storno-Dialog (Schritt 8, Selbstprüfung legal-de: § 14c UStG / GoBD). */
export const PARAGRAPH_14C_HINWEIS =
  'Hinweis (§ 14c UStG): Falls die Originalrechnung dem Empfänger bereits zugestellt wurde, '
  + 'senden Sie bitte auch den Stornobeleg zu — sonst kann ein unberechtigter Steuerausweis '
  + 'oder eine offene Forderung beim Empfänger bestehen bleiben.';
import { leerHtml, fehlerHtml, chipsHtml, sucheHtml, trefferText, istAltDesign } from './liste-werkzeug.js?v=20261225bt2';
import { suchePasst } from './ueberblick-listen.js?v=20261231f';

let d = null;

/** Muss vor jedem Aufruf einmal gesetzt sein — siehe dashboard.js. */
export function mountRechnungsansicht(deps) {
  d = deps;
  mountRechnungMail(deps);   // „Per E-Mail senden" in der Ansicht (K9)
}

/**
 * Die Regel allein — ohne DOM, damit sie prüfbar bleibt.
 * @param {'liste'|'editor'|'ansicht'} modus
 * @returns {{invListWrap:boolean, offenePosten:boolean, invEditor:boolean, invView:boolean, invNewBtn:boolean}} .hidden-Werte
 */
export function rechnungsModus(modus) {
  return {
    invListWrap: modus !== 'liste',
    offenePosten: modus !== 'liste',
    invEditor:   modus !== 'editor',
    invView:     modus !== 'ansicht',
    invNewBtn:   modus !== 'liste',
  };
}

let letzterModus = 'liste';
let listenStand = 0;

/** Wendet rechnungsModus() auf die DOM-Elemente an. Eine geöffnete Rechnung beginnt oben, die Liste dort, wo man war. */
export function zeigeRechnungsModus(modus) {
  const rolle = document.getElementById('mainArea');
  const wechsel = modus !== letzterModus;
  if (wechsel && letzterModus === 'liste') listenStand = rolle?.scrollTop || 0;
  letzterModus = modus;
  const hidden = rechnungsModus(modus);
  for (const id in hidden) {
    const el = document.getElementById(id);
    if (el) el.hidden = hidden[id];
  }
  if (wechsel) rolle?.scrollTo?.({ top: modus === 'liste' ? listenStand : 0 });
}

export function renderRezeptBadges(inv) {
  const rx = inv.prescriptions;
  if (!rx) return '<span class="badge badge-gray" title="' + fb('Kein verknüpftes Rezept') + '">—</span>';
  const typLabel = { standard: 'Std', blanko: 'Blanko', lhb_bvb: 'LHB' }[rx.rezept_typ] || rx.rezept_typ;
  const typCls = { standard: 'badge-gray', blanko: 'badge-blue', lhb_bvb: 'badge-blue' }[rx.rezept_typ] || 'badge-gray';
  const typBadge = `<span class="badge ${typCls}" title="${d.escapeHtml(heilmittelText(rx.heilmittel))}">${typLabel}</span>`;
  const dmrzBadge = rx.dmrz_exported_at
    ? `<span class="badge badge-green" title="${fb('DMRZ exportiert am ')}${new Date(rx.dmrz_exported_at).toLocaleString('de-DE')}">${fb('DMRZ ✓')}</span>`
    : `<span class="badge badge-gray" title="Noch nicht exportiert">${fb('DMRZ offen')}</span>`;
  // Nur wo der DMRZ-Export möglich ist (nicht ZU, Privat/Selbstzahler/BG, Gegenbeleg) — sonst nur der Rezepttyp.
  return `<div style="display:flex;gap:4px;flex-wrap:wrap;">${typBadge}${dmrzKennungZeigen(inv) ? dmrzBadge : ''}</div>`;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Seiten-Feinschliff 06.12.2026 (altes Design): EIN Status je Rechnung,
   Summenleiste, Suche und Status-Chips. Vorbild Stripe/Lexware „Offene
   Posten": oben, was offen ist; darunter die Liste, nach Status filterbar.
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * „Zahlung“-Knopf in der Rechnungsliste: nur für ausgestellte, nicht bezahlte Forderungen.
 * Keine Zuzahlungsbelege (eigener Kassierweg), keine Entwürfe/Stornierten und keine
 * Gegenbelege (`storno_von` oder negativer Betrag) — F16, Abnahme 14.12.2026.
 * @param {{status?:string|null, payment_status?:string|null, invoice_type?:string|null, storno_von?:string|null, total_patient?:number|string|null}} inv
 * @returns {boolean}
 */
export function zahlungsknopfZeigen(inv) {
  const st = inv?.status || 'draft';
  if (inv?.invoice_type === 'zuzahlung' || st === 'cancelled' || st === 'draft' || inv?.payment_status === 'paid') return false;
  return !inv?.storno_von && !(Number(inv?.total_patient) < 0);
}

/**
 * B3: Eindeutige Sitzungs-IDs aus den Positionen eines Entwurfs für die Vorabprüfung vor dem Abschließen.
 * @param {{line_items?: Array<{sitzung_ids?: string[]}>}|null|undefined} inv
 * @returns {string[]}
 */
export function entwurfSitzungIds(inv) {
  const ids = new Set();
  for (const item of Array.isArray(inv?.line_items) ? inv.line_items : []) {
    if (Array.isArray(item?.sitzung_ids)) {
      for (const id of item.sitzung_ids) if (id) ids.add(String(id));
    }
  }
  return [...ids];
}

/**
 * Ein abgeleiteter Zustand aus Belegstatus (`status`) und Zahlstatus
 * (`payment_status`) — vorher standen zwei Pillen („Gesendet" + „Offen") für
 * eine Aussage. Die Regel „offen" ist dieselbe wie bisher in der Liste
 * (canli-test 10.10.2026): Stornierte Belege und Gegenbelege (Verweis
 * `storno_von` oder negativer Betrag) sind keine offene Forderung.
 * Kein „überfällig": `invoices` hat kein Fälligkeitsdatum — nichts erfinden.
 *
 * @param {{status?:string|null, payment_status?:string|null, storno_von?:string|null, total_patient?:number|string|null}} inv
 * @returns {{ key: 'entwurf'|'offen'|'teilbezahlt'|'bezahlt'|'ausgestellt'|'storniert'|'gegenbeleg', label: string, ton: string }}
 */
export function rechnungsStatus(inv) {
  const st = inv?.status || 'draft';
  if (inv?.storno_von || Number(inv?.total_patient) < 0) return { key: 'gegenbeleg', label: 'Storno-Beleg', ton: '' };
  if (st === 'cancelled') return { key: 'storniert', label: 'Storniert', ton: '' };
  if (st === 'paid' || inv?.payment_status === 'paid') return { key: 'bezahlt', label: 'Bezahlt', ton: 'gruen' };
  if (st === 'draft') return { key: 'entwurf', label: 'Entwurf', ton: '' };
  if (inv?.payment_status === 'partial') return { key: 'teilbezahlt', label: 'Teilweise bezahlt', ton: 'bernstein' };
  // „Offen" nur mit Zahlstatus `pending` — dieselbe Bedingung wie die alte Offen-Pille.
  if (inv?.payment_status === 'pending') return { key: 'offen', label: 'Offen', ton: 'blau' };
  return { key: 'ausgestellt', label: 'Ausgestellt', ton: '' };
}

/**
 * Kennzahlen über der Liste. „Offen" = ausgestellt und nicht (voll) bezahlt;
 * der Restbetrag kommt aus den offenen Posten (`reste`, Ops #419). Solange die nicht
 * geladen sind, zählt eine teilweise bezahlte Rechnung mit vollem Betrag.
 * Zuzahlungsrechnungen zu einer Verordnung stehen nicht in `reste`: der Betrag gehört
 * zur Verordnung und wird unter „Offene Posten" als Zuzahlung gezählt.
 *
 * @param {Array<object>} liste
 * @param {Date} [jetzt]
 * @param {Map<string, number>|null} [reste]
 */
export function rechnungsSummen(liste, jetzt = new Date(), reste = null) {
  const cent = (v) => Math.round((Number(v) || 0) * 100);
  const monat = `${jetzt.getFullYear()}-${String(jetzt.getMonth() + 1).padStart(2, '0')}`;
  let offenCent = 0, offen = 0, teil = 0, bezahltCent = 0, bezahlt = 0, entwuerfe = 0;
  for (const inv of liste || []) {
    const s = rechnungsStatus(inv);
    if (s.key === 'offen' || s.key === 'teilbezahlt') {
      if (reste && !reste.has(inv.id)) continue;
      offenCent += cent(reste ? reste.get(inv.id) : inv.total_patient);
      offen++;
      if (s.key === 'teilbezahlt') teil++;
    } else if (s.key === 'bezahlt' && String(inv.paid_at || '').slice(0, 7) === monat) {
      bezahltCent += cent(inv.total_patient);
      bezahlt++;
    } else if (s.key === 'entwurf') {
      entwuerfe++;
    }
  }
  return { offenBetrag: offenCent / 100, offen, teilbezahlt: teil, bezahltMonat: bezahltCent / 100, bezahlt, entwuerfe };
}

let _invSuche = '';
let _invChip = 'alle';

const INV_CHIPS = [
  { schluessel: 'alle', label: 'Alle' },
  { schluessel: 'offen', label: 'Offen' },
  { schluessel: 'bezahlt', label: 'Bezahlt' },
  { schluessel: 'entwurf', label: 'Entwürfe' },
  { schluessel: 'storniert', label: 'Storniert' },
];
/** Chip → welche Statusschlüssel er zeigt. */
function chipPasst(chip, key) {
  if (chip === 'alle') return true;
  if (chip === 'offen') return key === 'offen' || key === 'teilbezahlt';
  if (chip === 'storniert') return key === 'storniert' || key === 'gegenbeleg';
  return chip === key;
}

/** Kopf über der Liste (Summen + Werkzeugleiste); nur Listenmodus, nur Alt-Design. */
function invKopf() {
  let kopf = document.getElementById('invListKopf');
  if (kopf) return kopf;
  const wrap = document.getElementById('invListWrap');
  if (!wrap || typeof document.createElement !== 'function') return null;
  kopf = document.createElement('div');
  kopf.id = 'invListKopf';
  kopf.className = 'inv-liste-kopf';
  kopf.innerHTML = '<div class="hw-summen" id="invSummen"></div>'
    + '<div class="hw-toolbar">'
    + sucheHtml({ id: 'invSuche', platzhalter: 'Rechnungsnr. oder Patient', label: 'Rechnungen durchsuchen', wert: _invSuche })
    + '<div class="hw-chips" id="invChips" role="group" aria-label="Nach Status filtern"></div>'
    + '<span id="invTreffer" class="hw-treffer" aria-live="polite"></span></div>';
  wrap.before(kopf);
  const feld = /** @type {HTMLInputElement} */ (kopf.querySelector('#invSuche'));
  feld.addEventListener('input', () => { _invSuche = feld.value; invFilterAnwenden(); });
  kopf.querySelector('#invChips')?.addEventListener('click', (e) => {
    const chip = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-chip]'));
    if (!chip) return;
    _invChip = chip.dataset.chip || 'alle';
    kopf.querySelectorAll('[data-chip]').forEach(c => c.setAttribute('aria-pressed', String(c === chip)));
    invFilterAnwenden();
  });
  return kopf;
}

function invFilterAnwenden() {
  const tbody = document.getElementById('invListBody');
  if (!tbody) return;
  const zeilen = tbody.querySelectorAll('tr[data-status]');
  let sichtbar = 0;
  for (const tr of zeilen) {
    const el = /** @type {HTMLElement} */ (tr);
    const passt = chipPasst(_invChip, el.dataset.status || '') && suchePasst(_invSuche, [el.dataset.suche]);
    el.hidden = !passt;
    if (passt) sichtbar++;
  }
  const info = document.getElementById('invTreffer');
  if (info) info.textContent = trefferText(sichtbar, zeilen.length, 'Rechnungen');
}

function summenHtml(liste) {
  const s = rechnungsSummen(liste, new Date(), d.offeneReste?.() ?? null);
  const eur = (n) => d.formatEur(n);
  const zusatzOffen = s.offen
    ? `${s.offen} ${s.offen === 1 ? 'Rechnung' : 'Rechnungen'}${s.teilbezahlt ? ` · ${s.teilbezahlt} teilweise bezahlt` : ''}`
    : 'Nichts offen';
  return `<div class="hw-summe"><span class="hw-summe-label">Rechnungen offen</span><span class="hw-summe-wert">${eur(s.offenBetrag)}</span><span class="hw-summe-zusatz">${zusatzOffen}</span></div>`
    + `<div class="hw-summe"><span class="hw-summe-label">Bezahlt diesen Monat</span><span class="hw-summe-wert">${eur(s.bezahltMonat)}</span><span class="hw-summe-zusatz">${s.bezahlt} ${s.bezahlt === 1 ? 'Rechnung' : 'Rechnungen'}</span></div>`
    + `<div class="hw-summe"><span class="hw-summe-label">Entwürfe</span><span class="hw-summe-wert">${s.entwuerfe}</span><span class="hw-summe-zusatz">${s.entwuerfe ? 'noch nicht ausgestellt' : 'keine'}</span></div>`;
}

/** Liste, bei der das Laden scheiterte: Neuzeichnen (z. B. nach „Offene Posten“) darf den Fehler nicht mit „leer“ überschreiben.  @type {any} */
let fehlerListe = null;

/**
 * Ladefehler sichtbar machen statt einer still leeren Liste. Aufruf aus
 * `loadRechnungen()` in dashboard.js; „Erneut laden" nutzt `d.neuLaden`.
 */
export function zeigeInvLadefehler() {
  const tbody = document.getElementById('invListBody');
  const empty = document.getElementById('invListEmpty');
  if (!tbody || !empty) return;
  fehlerListe = d?.liste?.() ?? null;
  tbody.innerHTML = '';
  const tabelle = tbody.closest?.('table');
  if (tabelle) tabelle.hidden = true;
  document.getElementById('invListKopf')?.setAttribute('hidden', '');
  empty.innerHTML = fehlerHtml('Rechnungen konnten nicht geladen werden. Bitte Verbindung prüfen.');
  empty.hidden = false;
  empty.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => d?.neuLaden?.());
}

function renderInvListAlt(tbody, empty, liste) {
  const tabelle = tbody.closest?.('table');
  const kopf = invKopf();
  if (!liste.length) {
    tbody.innerHTML = '';
    if (tabelle) tabelle.hidden = true;
    if (kopf) kopf.hidden = true;
    empty.innerHTML = leerHtml({ text: 'Noch keine Rechnungen erstellt.', symbol: 'rechnung',
      aktion: { schluessel: 'neu', label: 'Erste Rechnung erstellen' } });
    empty.querySelector('[data-hw-aktion="neu"]')?.addEventListener('click', () => document.getElementById('invNewBtn')?.click());
    empty.hidden = false;
    return;
  }
  if (tabelle) tabelle.hidden = false;
  verordnungsspalte(tabelle, liste);
  empty.hidden = true;
  if (kopf) {
    kopf.hidden = false;
    const summen = kopf.querySelector('#invSummen');
    if (summen) summen.innerHTML = summenHtml(liste);
    const gezaehlt = INV_CHIPS.map(c => ({ ...c, anzahl: liste.filter(inv => chipPasst(c.schluessel, rechnungsStatus(inv).key)).length }))
      .filter(c => c.schluessel === 'alle' || c.anzahl > 0);
    if (!gezaehlt.some(c => c.schluessel === _invChip)) _invChip = 'alle';
    const chips = kopf.querySelector('#invChips');
    if (chips) chips.innerHTML = chipsHtml(gezaehlt, _invChip);
  }
  const esc = d.escapeHtml;
  tbody.innerHTML = liste.map(inv => {
    const s = rechnungsStatus(inv);
    const nr = inv.invoice_number || '—';
    const typ = inv.invoice_type ? `<span class="hw-kennung">${esc(typKennzeichen(inv.invoice_type))}</span>` : '';
    // Regel für den Knopf: zahlungsknopfZeigen (nicht aus dem Anzeigestatus abgeleitet).
    const zahlung = zahlungsknopfZeigen(inv)
      ? `<button class="btn-ghost-sm inv-pay-btn" data-id="${esc(inv.id)}" title="Zahlungseingang verbuchen">Zahlung buchen</button>`
      : '';
    return `<tr data-status="${s.key}" data-suche="${esc(`${nr} ${inv.patient_name || ''} ${dritterName(inv)}`)}">
      <td>${inv.invoice_number ? `<span class="inv-nr">${esc(nr)}</span>` : '<span class="inv-nr hw-leise">ohne Nr.</span>'}${typ}</td>
      <td>${esc(inv.patient_name || '')}${anHtml(inv)}</td>
      <td class="hw-zahl-links">${datumDe(inv.issued_at || inv.created_at)}</td>
      <td class="hw-zahl">${betragZelleHtml(inv, d.formatEur)}</td>
      <td><span class="hw-pille${s.ton ? ' hw-pille-' + s.ton : ''}"${inv.payment_method && s.key === 'bezahlt' ? ` title="${esc(inv.payment_method)}"` : ''}>${s.label}</span></td>
      <td>${rezeptKennungen(inv)}</td>
      <td class="inv-aktionen"><button class="btn-ghost-sm inv-view-btn" data-id="${esc(inv.id)}">Ansehen</button>${zahlung}</td>
    </tr>`;
  }).join('');
  invFilterAnwenden();
}

/** „an Muster GmbH“ unter dem Patientennamen: Auf dem Kontoauszug steht der Empfänger, nicht der Patient. */
const anHtml = (inv) => (dritterName(inv) ? `<div style="font-size:11px;color:var(--text-muted);">an ${d.escapeHtml(dritterName(inv))}</div>` : '');

/** Rechnung aus Akte oder Verordnung öffnen: Entwürfe zum Bearbeiten, ausgestellte in der Ansicht (dort sind Druck, E-Mail, Zahlung, Storno). */
export async function oeffneRechnung(id, bearbeite) {
  const finde = () => d.liste().find(i => i.id === id);
  if (!finde()) await d.neuLaden?.();
  return (finde()?.status || 'draft') === 'draft' ? bearbeite(id) : openInvView(id);
}

/** Gesamtbetrag und ggf. abweichenden Patientenanteil gemeinsam darstellen (Prüfbericht 20.12.2026, Mittel #4). */
export function betragZelleHtml(inv, formatEur) {
  const pat = Number(inv?.total_patient ?? 0);
  const rohGesamt = inv?.brutto_gesamt ?? inv?.subtotal;
  const gesamt = rohGesamt != null ? Number(rohGesamt) : pat;
  if (Number.isFinite(gesamt) && Math.abs(gesamt - pat) >= 0.005) {
    return `${formatEur(gesamt)}<div class="hw-leise" style="font-size:11px;font-weight:400;">Patient: ${formatEur(pat)}</div>`;
  }
  return formatEur(pat);
}

/** Spalte „Verordnung“ nur, wenn mindestens eine Rechnung eine hat (reine Privatpraxis: sonst nur Striche). */
function verordnungsspalte(tabelle, liste) {
  tabelle?.classList?.toggle('inv-ohne-vo', !liste.some(inv => inv.prescriptions));
}

/** Rezeptbezug als ruhige Kennzeichen statt Farbflecken (Alt-Design). */
function rezeptKennungen(inv) {
  const rx = inv.prescriptions;
  if (!rx) return '<span class="hw-leise" title="' + fb('Kein verknüpftes Rezept') + '">—</span>';
  const esc = d.escapeHtml;
  const typ = { standard: 'Standard', blanko: 'Blanko', lhb_bvb: 'LHB' }[rx.rezept_typ] || rx.rezept_typ || '';
  const dmrz = !dmrzKennungZeigen(inv) ? ''
    : (rx.dmrz_exported_at
      ? `<span class="hw-kennung" title="${fb('DMRZ exportiert am ')}${esc(new Date(rx.dmrz_exported_at).toLocaleString('de-DE'))}">${fb('DMRZ exportiert')}</span>`
      : '<span class="hw-kennung" title="' + fb('Noch nicht an das DMRZ exportiert') + '">' + fb('DMRZ offen') + '</span>');
  return `<span class="hw-kennungen">${typ ? `<span class="hw-kennung" title="${esc(heilmittelText(rx.heilmittel))}">${esc(typ)}</span>` : ''}${dmrz}</span>`;
}

export function renderInvList() {
  const tbody = document.getElementById('invListBody');
  const empty = document.getElementById('invListEmpty');
  if (!tbody) return;
  const invListCache = d.liste();
  if (fehlerListe && invListCache === fehlerListe) return;
  fehlerListe = null;
  if (istAltDesign() && typeof document.createElement === 'function') {
    renderInvListAlt(tbody, empty, invListCache);
    knoepfeVerdrahten(tbody);
    return;
  }
  const tabelle = tbody.closest?.('table');
  if (tabelle) tabelle.hidden = false;   // zeigeInvLadefehler() blendet sie aus
  if (invListCache.length === 0) {
    tbody.innerHTML = '';
    empty.textContent = 'Noch keine Rechnungen vorhanden.';
    empty.hidden = false;
    return;
  }
  empty.hidden = true;
  const tonCls = { gruen: 'badge-green', blau: 'badge-blue', bernstein: 'badge-yellow' };
  verordnungsspalte(tabelle, invListCache);
  tbody.innerHTML = invListCache.map(inv => {
    const date = datumDe(inv.issued_at || inv.created_at);
    const total = betragZelleHtml(inv, d.formatEur);
    // EIN Status je Rechnung, wie im bisherigen Design (vorher „Entwurf“ + „Offen“ nebeneinander).
    const st = rechnungsStatus(inv);
    const invTypeBadgeHtml = inv.invoice_type
      ? `<span style="font-size:10px;font-weight:600;padding:1px 5px;border-radius:8px;margin-left:5px;${inv.invoice_type==='gkv' ? 'background:rgba(59,130,246,0.15);color:var(--info);' : 'background:rgba(177,137,27,0.15);color:var(--bronze);'}">${typKennzeichen(inv.invoice_type)}</span>`
      : '';
    return `<tr>
      <td><strong>${d.escapeHtml(inv.invoice_number || 'ohne Nr.')}</strong>${invTypeBadgeHtml}</td>
      <td>${d.escapeHtml(inv.patient_name || '')}${anHtml(inv)}</td>
      <td>${date}</td>
      <td style="white-space:nowrap;">${total}</td>
      <td><span class="badge ${tonCls[st.ton] || 'badge-gray'}"${inv.payment_method && st.key === 'bezahlt' ? ` title="${d.escapeHtml(inv.payment_method)}"` : ''}>${st.label}</span></td>
      <td>${renderRezeptBadges(inv)}</td>
      <td><button class="btn-ghost-sm inv-view-btn" data-id="${inv.id}">Ansehen</button>${
        zahlungsknopfZeigen(inv)
          ? `<button class="btn-ghost-sm inv-pay-btn" data-id="${inv.id}" title="Zahlungseingang verbuchen">Zahlung buchen</button>`
          : ''}</td>
    </tr>`;
  }).join('');
  knoepfeVerdrahten(tbody);
}

/** Ansehen/Zahlung je Zeile — gemeinsam für beide Darstellungen. */
function knoepfeVerdrahten(tbody) {
  tbody.querySelectorAll('.inv-view-btn').forEach(btn => {
    btn.onclick = async () => {
      const inv = (d.liste?.() || []).find(i => i.id === btn.dataset.id);
      if (inv?.invoice_type === 'zuzahlung' && inv?.prescription_id && d.apiBasis) {
        try {
          const tk = typeof d.token === 'function' ? await d.token() : (d.token || '');
          const url = belegDruckUrl({ api: d.apiBasis, rxId: inv.prescription_id, typ: 'quittung_zuzahlung', token: tk });
          window.open(url, '_blank');
          return;
        } catch (e) {
          console.error('[rechnung-ansicht/zu-druck]', e);
        }
      }
      openInvView(btn.dataset.id);
    };
  });
  tbody.querySelectorAll('.inv-pay-btn').forEach(btn => {
    btn.onclick = async () => {
      const gebucht = await d.starteZahlungseingang({
        invoiceId: btn.dataset.id, apiBasis: d.apiBasis, profile: d.profile(), showToast: d.showToast,
        token: d.token,
      });
      if (gebucht) await d.neuLaden();
    };
  });
}

import { zeigeRechnungsPraxisHinweis } from './rechnung-snapshot.js?v=20261231ak2';
import { druckfassung, monate, pruefeDritten, dritterName, empfaengerNachAkte } from './rechnungsempfaenger.js?v=20261231ak2';

export async function openInvView(invoiceId) {
  if (!invoiceId) return;
  const invListCache = d.liste();
  const inv = invListCache.find(i => i.id === invoiceId);
  if (!inv) { d.showToast('Rechnung nicht gefunden.', 'error'); return; }
  const currentProfile = d.profile();
  const escapeHtml = d.escapeHtml;

  // rezeptId: prescription_id (Physio/Ergo/Logo) ODER verordnung_id (Podologie)
  // — CHECK invoices_ein_verordnungsbezug erlaubt nur eines von beiden, beide
  // zeigen auf dieselbe prescriptions-Zeile. Ohne den Fallback blieb der
  // Rezept-Block bei Podologie-Rechnungen leer.
  const rezeptId = inv.prescription_id || inv.verordnung_id;
  // Resolve patient, prescription (with arzt), and booking range
  const [{ data: patient }, prescriptionRes, bookingsRes] = await Promise.all([
    d.supabase.from('leads')
      .select('first_name,last_name,title,geburtsdatum,street,plz,city,versichertennummer,krankenkasse,phone,email')
      .eq('id', inv.patient_id).maybeSingle(),
    rezeptId
      ? d.supabase.from('prescriptions')
        .select('rezept_typ,status,rezeptart,bg_traeger_name,bg_traeger_anschrift,bg_unfalltag,bg_aktenzeichen,heilmittel,icd10,diagnosegruppe,anzahl_einheiten,frequenz,ausstellungsdatum,gueltig_bis,dmrz_exported_at, aerzte ( arzt_name, lanr, bsnr )')
        .eq('id', rezeptId).maybeSingle()
      : Promise.resolve({ data: null }),
    // Buchungstermine für den Leistungszeitraum-Fallback gibt es nur für den
    // Physio-Weg (prescription_sessions) — Podologie führt Termine über
    // bookings.verordnung_id / podologie_behandlungen, eine andere Abfrage,
    // hier bewusst nicht mitgezogen. Nur erbrachte Sitzungen: geplante Termine gehören in keinen Leistungszeitraum.
    inv.prescription_id
      ? d.supabase.from('prescription_sessions')
        .select('bookings ( start_time )').eq('prescription_id', inv.prescription_id).in('status', ['done', 'completed'])
      : Promise.resolve({ data: null })
  ]);
  const rx = prescriptionRes.data;
  const arzt = rx?.aerzte;

  // Issuer (top-left)
  // Praxis logo (Madde 8)
  const invvLogo = document.getElementById('invvLogoImg');
  if (invvLogo) {
    const logoUrl = brandingAus(currentProfile).logoUrl;   // nur https (S-49)
    if (logoUrl) { invvLogo.src = logoUrl; invvLogo.hidden = false; }
    else invvLogo.hidden = true;
  }
  // Aussteller wie beim Speichern eingefroren (0075, § 147 Abs. 2 Nr. 1 AO); Altbelege ohne Snapshot live —
  // über dieselbe Normalisierung (PLZ aus plz|zip, Hausnummer, E-Mail der PRAXIS statt fünf eigener Blöcke).
  const aus = inv.aussteller_snapshot || ausstellerSnapshot(currentProfile);
  zeigeRechnungsPraxisHinweis('invViewPraxisHinweis', currentProfile, inv);
  document.getElementById('invvBizName').textContent = aus.name || '—';
  const bizMeta = [];
  if (aus.inhaber && aus.inhaber !== aus.name) bizMeta.push('Inhaber/in: ' + aus.inhaber);
  if (aus.strasse) bizMeta.push(aus.strasse);
  if (aus.plzOrt) bizMeta.push(aus.plzOrt);
  if (aus.telefon) bizMeta.push('Tel: ' + aus.telefon);
  if (aus.email) bizMeta.push(aus.email);
  if (aus.ik) bizMeta.push('IK: ' + aus.ik);
  document.getElementById('invvBizMeta').textContent = bizMeta.join('\n');
  // Praxisstempel (M2.4): aus dem PRIVATEN Bucket, als Data-URL eingebettet — nie als URL im Beleg.
  const stempelEl = document.getElementById('invvStempel');
  if (stempelEl) {
    stempelEl.hidden = true; stempelEl.removeAttribute('src');
    const pfad = brandingAus(currentProfile).stempelPfad;
    if (pfad) {
      const url = await ladeStempelDataUrl(d.supabase, pfad);
      if (url) { stempelEl.src = url; stempelEl.hidden = false; }
    }
  }
  const footerEl = document.getElementById('invvFooterText');
  if (footerEl) footerEl.textContent = currentProfile.invoice_footer_text || '';

  // Meta (top-right)
  // #419 B-08/B-10 (legal-de 13.12.2026): Ein Entwurf ist keine Rechnung — Aufdruck und keine Nummer (E6).
  const istEntwurfDruck = (inv.status || 'draft') === 'draft';
  const entwurfEl = document.getElementById('invvEntwurfHinweis');
  if (entwurfEl) entwurfEl.hidden = !istEntwurfDruck;
  document.getElementById('invvNumber').textContent = inv.invoice_number
    || (istEntwurfDruck ? 'wird beim Abschluss vergeben' : '—');
  document.getElementById('invvDate').textContent = datumDe(inv.issued_at || inv.created_at);
  const istGegenbeleg = Boolean(inv.storno_von);
  // Der Stornobeleg nennt immer selbst, welche Rechnung er aufhebt (§ 31 Abs. 5 UStDV): Freitext entfällt bei Firmen.
  const artEl = document.getElementById('invvDoctype');
  if (artEl) artEl.textContent = istGegenbeleg ? 'Stornorechnung' : 'Rechnung';
  const zuEl = document.getElementById('invvStornoZu');
  if (zuEl) {
    zuEl.hidden = !istGegenbeleg;
    const original = !istGegenbeleg ? null : invListCache.find(i => i.id === inv.storno_von)
      || (await d.supabase.from('invoices').select('invoice_number, issued_at').eq('id', inv.storno_von).maybeSingle()).data;
    zuEl.textContent = original?.invoice_number ? `zu Rechnung Nr. ${original.invoice_number}${original.issued_at ? ` vom ${datumDe(original.issued_at)}` : ''}` : '';
  }
  const zahlung = document.getElementById('invvPaymentTerms');
  if (zahlung) zahlung.textContent = istGegenbeleg
    ? 'Stornobeleg — kein Zahlungsziel. Hebt die zugehörige Originalrechnung auf.'
    : (inv.status === 'paid' || inv.payment_status === 'paid'
      ? (inv.paid_at ? 'Bezahlt am ' + new Date(inv.paid_at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Berlin' }) : 'Bezahlt · Zahldatum nicht hinterlegt')
      // 0194: gespeichertes Zahlungsziel. Altbelege und BG behalten den Satz, mit dem sie ausgestellt wurden.
      : inv.faellig_am ? `Zahlbar ohne Abzug bis zum ${datumDe(inv.faellig_am)} unter Angabe der Rechnungsnummer.`
        : 'Zahlbar binnen 14 Tagen ohne Abzug unter Angabe der Rechnungsnummer.');
  if (!inv.invoice_type && !rezeptId) d.showToast('Belegart nicht hinterlegt; ' + fb('kein Rezept zugeordnet') + '. Angezeigt werden gespeicherte Rechnungswerte.', 'warning');
  if (!aus.strasse || /^\d+\w*$/.test(aus.strasse.trim())) d.showToast('Praxisanschrift unvollständig: Straße in Einstellungen ergänzen; ausgestellten Beleg prüfen.', 'warning');
  // Dieselbe Regel wie die Liste (Klicktest 14.12.2026): „sent" heißt abgeschlossen, nicht versendet.
  document.getElementById('invvStatus').textContent = (istGegenbeleg ? 'Stornobeleg' : rechnungsStatus(inv).label)
    + (inv.aussteller_snapshot ? '' : ' · Altbeleg ohne Snapshot');

  // Leistungszeitraum (§ 14 Abs. 4 Nr. 6 UStG). Zuerst das eingefrorene Feld
  // der Rechnung, sonst die Zeilen, erst zuletzt die verknüpften Termine.
  // Die alte Reihenfolge kannte nur die Termine — und weil die am Podologie-Topf
  // gar nicht hängen, blieb die Zeile dort immer leer.
  const zr = d.leistungszeitraum(inv.line_items || []);
  const fmt = date => datumDe(date);
  let von = inv.leistung_von || zr.von, bis = inv.leistung_bis || zr.bis;
  if (!von) {
    const bd = (bookingsRes.data || []).map(r => r.bookings?.start_time).filter(Boolean).sort();
    if (bd.length) { von = bd[0]; bis = bd[bd.length - 1]; }
  }
  // Firma als Empfänger (0211): nur der Monat, keine Behandlungstage.
  const firmaBeleg = inv.empfaenger_snapshot?.art === 'dritter' && !!inv.empfaenger_snapshot.leistung;
  document.getElementById('invvLeistungszeitraumRow').hidden = !von;
  if (von) {
    document.getElementById('invvLeistungszeitraum').textContent =
      firmaBeleg ? monate(von, bis) : (!bis || fmt(von) === fmt(bis)) ? fmt(von) : `${fmt(von)} – ${fmt(bis)}`;
  }

  // Recipient (DIN 5008)
  //
  // Der Name kommt ausschliesslich aus der Patientenakte, nie aus dem
  // Freitextfeld invoices.patient_name. Das Feld ist eine Kopie vom Zeitpunkt
  // der Rechnungserstellung — nach einer Namenskorrektur (Heirat, Schreibfehler,
  // Namensangleichung) stuende dort weiter der alte Name, und die Rechnung waere
  // auf eine Person ausgestellt, die es so nicht gibt.
  const patientLines = [];
  const fullName = patient
    ? ([patient.first_name, patient.last_name].filter(Boolean).join(' ') || patient.title || '')
    : '';
  if (fullName) {
    patientLines.push(`<strong>${escapeHtml(fullName)}</strong>`);
    if (patient.street) patientLines.push(escapeHtml(patient.street));
    const pc = [patient.plz, patient.city].filter(Boolean).join(' ');
    if (pc) patientLines.push(escapeHtml(pc));
    if (patient.geburtsdatum) patientLines.push('Geboren: ' + datumDe(patient.geburtsdatum));
    if (patient.krankenkasse && mitKassenfeldern(inv.invoice_type)) patientLines.push('Krankenkasse: ' + escapeHtml(patient.krankenkasse));
    if (patient.versichertennummer && mitKassenfeldern(inv.invoice_type)) patientLines.push('Versichertennr.: ' + escapeHtml(patient.versichertennummer));
  } else {
    // Kein verknuepfter Patient → lieber sichtbar unvollstaendig als mit einem
    // veralteten Namen gedruckt.
    patientLines.push('<strong style="color:var(--danger);">Kein Patient verknüpft</strong>');
    patientLines.push('<span style="color:var(--text-muted);">Bitte die Rechnung einem Patienten zuordnen — der Name wird immer aus der Patientenakte übernommen.</span>');
  }
  // BG (KHS M2.2, PE-006 B): Rechnungsempfänger ist der UV-Träger, die versicherte Person steht
  // im Bezug — und KEINE Diagnose auf der Rechnung (legal-de 05.10.2026).
  const istBg = inv.invoice_type === 'bg' && rx?.rezeptart === 'bg' && !!rx.bg_traeger_name;
  if (istBg) {
    const blk = bgEmpfaengerBlock(bgAusZeile(rx), { patientName: fullName, geburtsdatum: patient?.geburtsdatum || null });
    patientLines.length = 0;
    blk.empfaenger.forEach((z, i) => patientLines.push(i === 0 ? `<strong>${escapeHtml(z)}</strong>` : escapeHtml(z)));
    blk.bezug.forEach((z, i) => patientLines.push(i === 0 ? `<span style="display:block;margin-top:6px;">${escapeHtml(z)}</span>` : escapeHtml(z)));
  }
  // Empfänger wie beim Speichern eingefroren (0075) — hat Vorrang vor der Akte: nach Umzug, Namenskorrektur
  // oder DSGVO-Anonymisierung muss die ausgestellte Rechnung unverändert bleiben (§ 147 Abs. 2 Nr. 1 AO).
  const emp = inv.empfaenger_snapshot;
  const dritter = emp?.art === 'dritter' ? emp : null;
  if (emp?.art === 'bg' || dritter) {
    patientLines.length = 0;
    (dritter ? [emp.name, emp.strasse, emp.plzOrt] : emp.empfaenger || []).forEach((z, i) => patientLines.push(i === 0 ? `<strong>${escapeHtml(z)}</strong>` : escapeHtml(z)));
    (emp.bezug || []).forEach((z, i) => patientLines.push(i === 0 ? `<span style="display:block;margin-top:6px;">${escapeHtml(z)}</span>` : escapeHtml(z)));
  } else if (emp?.art === 'patient' && emp.name) {
    patientLines.length = 0;
    patientLines.push(`<strong>${escapeHtml(emp.name)}</strong>`);
    if (emp.strasse) patientLines.push(escapeHtml(emp.strasse));
    if (emp.plzOrt) patientLines.push(escapeHtml(emp.plzOrt));
    if (emp.geburtsdatum) patientLines.push('Geboren: ' + datumDe(emp.geburtsdatum));
    if (emp.krankenkasse) patientLines.push('Krankenkasse: ' + escapeHtml(emp.krankenkasse));
    if (emp.versichertennummer) patientLines.push('Versichertennr.: ' + escapeHtml(emp.versichertennummer));
  } else if (emp?.art && emp.art !== 'patient') {
    // Unbekannte Empfängerart (Beleg aus neuerer Version): nie still auf den Patienten ausweichen.
    patientLines.length = 0;
    patientLines.push('<strong style="color:var(--danger);">Empfänger kann nicht angezeigt werden. Bitte Praxura aktualisieren.</strong>');
  }
  document.getElementById('invvPatient').innerHTML = patientLines.join('<br>');

  // Dritte (0211): Firma ohne Verordnungsblock; Personen nur Heilmittel, Diagnose nur bei Vertretung/Betreuung/Vollmacht.
  if (rx && dritter) {
    document.getElementById('invvRxBlock').hidden = !!dritter.leistung;
    document.getElementById('invvRx').innerHTML = dritter.leistung ? '' : `<div>Heilmittel: <strong>${escapeHtml(heilmittelText(rx.heilmittel) || '—')}</strong></div>`
      + (rx.icd10 && dritter.diagnose === true ? `<div>ICD-10: ${escapeHtml(rx.icd10)}${rx.diagnosegruppe ? ' · Diagnosegruppe ' + escapeHtml(rx.diagnosegruppe) : ''}</div>` : '');
  } else if (rx) {
    document.getElementById('invvRxBlock').hidden = false;
    document.getElementById('invvRx').innerHTML = [
      `<div>Heilmittel: <strong>${escapeHtml(heilmittelText(rx.heilmittel) || '—')}</strong></div>`,
      rx.icd10 && !istBg && emp?.art !== 'bg' ? `<div>ICD-10: ${escapeHtml(rx.icd10)}${rx.diagnosegruppe ? ' · Diagnosegruppe ' + escapeHtml(rx.diagnosegruppe) : ''}</div>` : '',
      rx.ausstellungsdatum ? `<div>Ausgestellt: ${datumDe(rx.ausstellungsdatum)}${rx.gueltig_bis ? ' · Gültig bis: ' + datumDe(rx.gueltig_bis) : ''}</div>` : '',
      rx.frequenz ? `<div>Frequenz: ${escapeHtml(rx.frequenz)}</div>` : '',
      arzt?.arzt_name
        ? `<div>Verordnender Arzt: ${escapeHtml(arzt.arzt_name)}${arzt.lanr ? ' · LANR ' + escapeHtml(arzt.lanr) : ''}${arzt.bsnr ? ' · BSNR ' + escapeHtml(arzt.bsnr) : ''}</div>`
        : ''
    ].filter(Boolean).join('');
  } else {
    document.getElementById('invvRxBlock').hidden = true;
  }

  // Positionen + Summen: Kassenanteil bleibt vom Patientenbeleg fern.
  // Regel und Begründung in module/rechnung-druck.js.
  const druck = druckfassung(inv);
  d.fuelleBelegPositionen(druck, { formatEur: d.formatEur, escapeHtml, aggregateInvLines: d.aggregateInvLines });

  const freitext = [druck.notes, dritter?.hinweis].filter(Boolean).join('\n\n');
  document.getElementById('invvNotes').textContent = freitext;
  if (freitext) {
    document.getElementById('invvNotesWrap').hidden = false;
  } else {
    document.getElementById('invvNotesWrap').hidden = true;
  }

  // Steuerhinweis (§ 14 Abs. 4 Nr. 8 UStG). Der mit der Rechnung eingefrorene
  // Wortlaut hat Vorrang vor dem Profil: wer den Text in den Einstellungen
  // ändert, darf damit keine Rechnung aus dem Vorjahr rückwirkend anders
  // drucken (§ 146 Abs. 4 AO). Für Altrechnungen bleibt das Profil der Fallback.
  const taxNoteEl = document.getElementById('invvTaxExemptNote');
  const hinweis = inv.steuerhinweis_text ?? currentProfile.tax_exempt_note;
  taxNoteEl.textContent = hinweis || '';
  taxNoteEl.style.display = hinweis ? '' : 'none';

  // Footer: contact / bank / tax IDs
  const contact = [
    aus.name,
    [aus.strasse, aus.plzOrt].filter(Boolean).join(', '),
    aus.telefon ? 'Tel: ' + aus.telefon : '',
    aus.email
  ].filter(Boolean).join('\n');
  document.getElementById('invvFooterContact').textContent = contact || '—';

  const bank = [
    aus.bank?.name,
    aus.bank?.iban ? 'IBAN: ' + aus.bank.iban : '',
    aus.bank?.bic ? 'BIC: ' + aus.bank.bic : ''
  ].filter(Boolean).join('\n');
  const bankEl = document.getElementById('invvFooterBank');
  bankEl.textContent = bank;
  if (bankEl.parentElement) bankEl.parentElement.style.display = bank ? '' : 'none';

  // Ebenfalls Snapshot mit Profil-Fallback: die Steuernummer der Praxis kann
  // sich ändern, die einmal gedruckte Rechnung nicht (§ 14 Abs. 4 Nr. 2 UStG).
  const stNr  = inv.steuernummer_snapshot ?? currentProfile.steuernummer;
  const ustId = inv.ust_id_snapshot ?? currentProfile.ust_id;
  const tax = [
    stNr ? 'Steuernr.: ' + stNr : '',
    ustId ? 'USt-IdNr.: ' + ustId : ''
  ].filter(Boolean).join('\n');
  const taxEl = document.getElementById('invvFooterTax');
  taxEl.textContent = tax;
  if (taxEl.parentElement) taxEl.parentElement.style.display = tax ? '' : 'none';

  // Ohne gültige Einwilligung kein Ausdruck an Dritte (0211); PDF und E-Mail prüft der Server selbst.
  const druckBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('invvPrintBtn'));
  const sperre = dritter ? await pruefeDritten(d.supabase, inv.patient_id, dritter, (inv.status || 'draft') === 'draft') : '';
  if (druckBtn) { druckBtn.disabled = !!sperre; druckBtn.title = sperre; }
  if (sperre) {
    d.showToast(`${sperre} Diese Rechnung kann so nicht gedruckt oder versendet werden. ${(inv.status || 'draft') === 'draft'
      ? 'Bitte „Bearbeiten“ und neu speichern.' : 'Nächster Schritt: stornieren und „Als neuen Entwurf kopieren“ oder die Einwilligung in der Akte erfassen.'}`, 'error');
  }

  setzeDmrzKnopf(document.getElementById('invvDmrzBtn'), inv);
  // F-01 / K-2 (#419, Konsey 13.12.2026): Entwürfe direkt abschließbar (draft -> sent);
  // festgeschriebene Rechnungen sind nicht mehr editierbar (GoBD 0075).
  const istEntwurf = (inv.status || 'draft') === 'draft';
  const editBtn = document.getElementById('invvEditBtn');
  if (editBtn) editBtn.hidden = !istEntwurf;
  const finBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('invvFinalizeBtn'));
  if (finBtn) {
    finBtn.hidden = !istEntwurf;
    finBtn.disabled = false;
    finBtn.onclick = istEntwurf ? async () => {
      // B3: Zurückgenommene Sitzungen vor dem Bestätigungsdialog erkennen (DB-Sperre 0183 bleibt Autorität).
      const sitzungIds = entwurfSitzungIds(inv);
      if (sitzungIds.length && d.supabase?.from) {
        try {
          const { data: sitz, error: sitzErr } = await d.supabase
            .from('prescription_sessions').select('id, status').in('id', sitzungIds);
          if (!sitzErr && Array.isArray(sitz)) {
            const okIds = new Set(sitz.filter(s => s.status === 'done' || s.status === 'completed').map(s => s.id));
            if (sitzungIds.some(id => !okIds.has(id))) {
              d.showToast?.(fb('Mindestens eine aufgeführte Sitzung wurde zurückgenommen oder ist nicht mehr abgeschlossen.') + ' Bitte den Entwurf prüfen oder neu erstellen.', 'error');
              return;
            }
          }
        } catch { /* Fallback: Server/DB prüft verbindlich */ }
      }
      const altHinweis = istAltentwurfOhneSitzungen(inv)
        ? '\n\nHinweis: ' + fb('Dieser ältere Entwurf enthält keine Sitzungsverknüpfung') + ' — bitte vor dem Abschließen prüfen, ob alle Leistungen tatsächlich erbracht wurden.'
        : '';
      // Empfänger vor dem Festschreiben nennen; Akte und Entwurf können auseinanderlaufen (Empfänger erst nach dem Speichern eingetragen).
      const akte = dritter || !d.supabase?.from ? null : await empfaengerNachAkte(d.supabase, { patientId: inv.patient_id, invoiceType: inv.invoice_type }).catch(() => null);
      const anWen = dritter ? `Rechnungsempfänger: ${dritter.name}\n\n`
        : akte?.name ? `Achtung: Diese Rechnung geht an die Patientin bzw. den Patienten. In der Akte ist ${akte.name} als Rechnungsempfänger eingetragen. Zum Ändern abbrechen, „Bearbeiten“ und speichern.\n\n` : '';
      const ok = await d.bestaetige?.({
        title: 'Rechnung abschließen?',
        message: anWen + 'Die Rechnung erhält jetzt ihre Rechnungsnummer und das heutige Datum. Danach ist sie festgeschrieben (GoBD): nicht mehr änderbar, nur noch stornierbar.' + altHinweis,
        confirmText: 'Abschließen',
      });
      if (ok !== true) return;
      finBtn.disabled = true;
      const erg = await schliesseRechnungAb(d.supabase, inv.id, { apiBasis: d.apiBasis, token: d.token });
      if (!erg.ok) {
        finBtn.disabled = false;
        d.showToast?.(erg.meldung || 'Rechnung konnte nicht abgeschlossen werden.', 'error');
        return;
      }
      if (erg.daten?.invoice_number) inv.invoice_number = erg.daten.invoice_number;
      if (erg.daten?.issued_at) inv.issued_at = erg.daten.issued_at;
      d.showToast?.(`Rechnung ${inv.invoice_number || ''} abgeschlossen ✓`.replace('  ', ' '), 'success');
      inv.status = 'sent';
      inv.payment_status = inv.payment_status || 'pending';
      finBtn.hidden = true;
      if (editBtn) editBtn.hidden = true;
      merkeRechnungFuerMail(inv);
      await d.neuLaden?.();
      // Review 13.12.: Ansicht frisch aus der Liste neu zeichnen (Nummer, Datum, Status, ENTWURF-Stempel weg,
      // Zahlung/Storno sichtbar) — sonst druckt „Drucken“ direkt danach den alten Entwurfsstand.
      await openInvView(inv.id);
    } : null;
  }

  // K-1 & K-3 & Schritt 8 (#419, 0183): Festgeschriebene Rechnungen (sent/paid, kein ZU/Gegenbeleg)
  // erhalten Zugang zu Zahlungen/Erstattung/Fehlbuchung sowie GoBD-Rechnungsstorno nur bei Saldo 0.
  const kannStornieren = ['sent', 'paid'].includes(inv.status) && !inv.storno_von && inv.invoice_type !== 'zuzahlung';
  const oeffneZahlungen = async () => {
    if (typeof d.starteZahlungseingang !== 'function') return;
    const geaendert = await d.starteZahlungseingang({
      invoiceId: inv.id,
      apiBasis: d.apiBasis,
      token: d.token,
      profile: d.profile?.(),
      showToast: d.showToast,
    });
    if (geaendert) {
      await d.neuLaden?.();
      await openInvView(inv.id);
    }
  };
  const payBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('invvPaymentsBtn'));
  if (payBtn) {
    payBtn.hidden = !(kannStornieren && typeof d.starteZahlungseingang === 'function');
    payBtn.onclick = kannStornieren && typeof d.starteZahlungseingang === 'function' ? oeffneZahlungen : null;
  }
  const stornoBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('invvStornoBtn'));
  if (stornoBtn) {
    stornoBtn.hidden = !kannStornieren;
    stornoBtn.disabled = false;
    stornoBtn.onclick = kannStornieren ? async () => {
      const hatZahlungen = inv.status === 'paid' || inv.payment_status === 'paid' || inv.payment_status === 'partial';
      if (hatZahlungen) {
        const zuZahlungen = await d.bestaetige?.({
          title: 'Storno erst bei Zahlungssaldo 0',
          message: 'Erst Zahlungen stornieren oder erstatten.\n\nAuf dieser Rechnung sind noch Zahlungen verbucht. Bitte stornieren (Fehlbuchung) oder erstatten Sie diese zuerst über „Zahlungen“, bevor Sie die Rechnung stornieren.',
          confirmText: typeof d.starteZahlungseingang === 'function' ? 'Zahlungen öffnen' : 'Verstanden',
          cancelText: 'Schließen',
        });
        if (zuZahlungen === true && typeof d.starteZahlungseingang === 'function') {
          await oeffneZahlungen();
        }
        return;
      }
      if (typeof d.frageGrund !== 'function') {
        d.showToast?.('Storno-Dialog nicht verfügbar — bitte Seite neu laden.', 'error');
        return;
      }
      const roh = await d.frageGrund({
        title: `Rechnung ${inv.invoice_number || ''} stornieren?`.replace('  ', ' '),
        message: 'Es wird ein unveränderlicher GoBD-Gegenbeleg mit eigener Rechnungsnummer erstellt.\n\n'
          + PARAGRAPH_14C_HINWEIS
          + '\n\nBitte geben Sie den Stornogrund an (Pflicht):',
        inputPlaceholder: 'Stornogrund (Pflicht, mind. 3 Zeichen)',
        confirmText: 'Gegenbeleg erstellen',
        variant: 'danger',
      });
      if (roh == null) return;
      const grund = String(roh).trim().slice(0, 500);
      if (grund.length < 3) {
        d.showToast?.('Bitte einen Stornogrund angeben (mindestens 3 Zeichen).', 'error');
        return;
      }
      stornoBtn.disabled = true;
      const erg = await storniereRechnung(d.supabase, inv.id, { grund, apiBasis: d.apiBasis, token: d.token });
      if (!erg.ok) {
        stornoBtn.disabled = false;
        d.showToast?.(erg.meldung || 'Rechnung konnte nicht storniert werden.', 'error');
        return;
      }
      const nr = erg.daten?.gegenbeleg_nummer ? ` · Gegenbeleg ${erg.daten.gegenbeleg_nummer}` : '';
      d.showToast?.(`Rechnung storniert${nr} ✓`, 'success');
      inv.status = 'cancelled';
      stornoBtn.hidden = true;
      if (payBtn) payBtn.hidden = true;
      merkeRechnungFuerMail(inv);
      await d.neuLaden?.();
      await openInvView(inv.id);
      // Nach dem Storno folgt fast immer die richtige Rechnung: den nächsten Schritt anbieten statt suchen lassen.
      if (typeof d.alsEntwurfKopieren === 'function' && await d.bestaetige?.({
        title: 'Neue Rechnung vorbereiten?',
        message: 'Die Rechnung ist storniert. Sie können die Positionen jetzt in einen neuen Entwurf übernehmen. Anschrift und Rechnungsempfänger kommen aus der Patientenakte.',
        confirmText: 'Neuen Entwurf öffnen', cancelText: 'Nein',
      }) === true) await d.alsEntwurfKopieren(inv.id);
    } : null;
  }
  // Schritt 8 (#419 Phase 3): „Als neuen Entwurf kopieren“ für abgeschlossene oder stornierte Rechnungen.
  const kannKopieren = ['sent', 'paid', 'cancelled'].includes(inv.status)
    && !inv.storno_von
    && inv.invoice_type !== 'zuzahlung'
    && typeof d.alsEntwurfKopieren === 'function';
  const copyBtn = /** @type {HTMLButtonElement | null} */ (document.getElementById('invvCopyDraftBtn'));
  if (copyBtn) {
    copyBtn.hidden = !kannKopieren;
    copyBtn.onclick = kannKopieren ? async () => {
      // Zwei gültige Rechnungen für dieselbe Leistung vermeiden (§ 14c UStG).
      if (inv.status !== 'cancelled' && await d.bestaetige?.({
        title: 'Rechnung ist noch gültig',
        message: 'Soll der neue Entwurf diese Rechnung ersetzen, stornieren Sie sie bitte zuerst. Sonst gibt es zwei Rechnungen für dieselbe Leistung.',
        confirmText: 'Trotzdem kopieren', cancelText: 'Abbrechen', variant: 'warning',
      }) !== true) return;
      return d.alsEntwurfKopieren(inv.id);
    } : null;
  }
  d.merkeRechnung(inv.id);
  merkeRechnungFuerMail(inv);
  zeigeRechnungsModus('ansicht');
}

export function closeInvView() {
  zeigeRechnungsModus('liste');
}
