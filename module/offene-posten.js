/**
 * offene-posten.js — Liste „Offene Posten“ im Panel Rechnungen (Ops #419, Restplan Schritt 5).
 *
 * Zahlen kommen nur aus GET /billing/offene-posten (api-backend/billing/offene-posten/offene-posten.js) — dieselbe
 * Quelle wie Überblick-Kachel und Auswertung. Hier wird nichts nachgerechnet. Gebucht wird über die vorhandenen Wege:
 * Rechnung → Zahlungseingang, Zuzahlung → Kassieren, Ausfallrechnung → Kassieren + Status (nur Inhaber).
 */

import { datumDe } from './datum.js?v=20261001a';
import { fmtEur } from './geld.js?v=20260909';
import { chipsHtml, fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';

/**
 * @typedef {{ art: 'rechnung'|'ausfall'|'zuzahlung', id: string, bezeichnung: string, nummer: string|null, patient_id: string|null, patient: string,
 *   datum: string|null, tage: number|null, gesamt: number, bezahlt: number, betrag: number, nachkassieren?: boolean, empfaenger?: string, kosten_dritter?: boolean }} Posten
 * @typedef {{ anzahl: number, summe: number }} Summe
 * @typedef {{ posten: Posten[], summen: { gesamt: Summe, rechnung: Summe, ausfall: Summe, zuzahlung: Summe }, ungeklaert: number,
 *   zuzahlung_extern: boolean, nur_eigene_standorte: boolean, mehrere_standorte: boolean }} OffeneDaten
 */

const SEITE = 25;

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (/** @type {Record<string, string>} */ ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }))[c]);

/**
 * Wirft nie. `status: 'kein_recht'` = Mitarbeiter ohne Abrechnungsrecht, dann bleibt die Karte weg.
 * @param {{ supabase: any, apiBase: string, fetchFn?: typeof fetch }} p
 * @returns {Promise<{ status: 'ok', daten: OffeneDaten } | { status: 'fehler' | 'kein_recht' }>}
 */
export async function ladeOffenePosten({ supabase, apiBase, fetchFn = globalThis.fetch }) {
  try {
    const { data } = await supabase.auth.getSession();
    const res = await fetchFn(`${apiBase}/billing/offene-posten`, { headers: { Authorization: `Bearer ${data?.session?.access_token || ''}` } });
    if (res.status === 403) return { status: 'kein_recht' };
    const daten = res.ok ? await res.json() : null;
    if (!Array.isArray(daten?.posten) || !Number.isFinite(daten?.summen?.gesamt?.summe)) {
      console.warn('[offene-posten]', res.status);
      return { status: 'fehler' };
    }
    return { status: 'ok', daten };
  } catch (e) {
    console.warn('[offene-posten]', /** @type {any} */ (e)?.name || 'Fehler');
    return { status: 'fehler' };
  }
}

/** @param {number|null} tage */
export function alterText(tage) {
  if (tage == null) return '—';
  return tage === 0 ? 'heute' : tage === 1 ? '1 Tag' : `${tage} Tage`;
}

/** Aufschlüsselung unter der Summe in der Auswertung. @param {any} d Antwort von GET /billing/statistik */
export function offeneTeileText(d) {
  if (d?.offen_gesamt_summe == null) return 'nicht verfügbar';
  /** @param {number|null|undefined} n @param {string} ein @param {string} mehr */
  const teil = (n, ein, mehr) => (n ? `${n} ${n === 1 ? ein : mehr}` : '');
  return [teil(d.offene_rechnungen, 'Rechnung', 'Rechnungen'), teil(d.offene_zuzahlungen, 'Zuzahlung', 'Zuzahlungen'),
    teil(d.ausfallrechnungen?.offen, 'Ausfallrechnung', 'Ausfallrechnungen'), teil(d.zuzahlungen_ungeklaert, 'nicht berechenbar', 'nicht berechenbar')]
    .filter(Boolean).join(' · ') || 'Nichts offen';
}

/** @param {OffeneDaten} d */
export function hinweiseAus(d) {
  const h = [];
  if (d.zuzahlung_extern) h.push('Zuzahlungen werden laut Praxiseinstellung in einem anderen System kassiert und fehlen hier.');
  if (d.ungeklaert > 0) {
    h.push(d.ungeklaert === 1
      ? 'Bei 1 Verordnung lässt sich die Zuzahlung nicht berechnen. Sie ist in der Summe nicht enthalten.'
      : `Bei ${d.ungeklaert} Verordnungen lässt sich die Zuzahlung nicht berechnen. Sie sind in der Summe nicht enthalten.`);
  }
  if (d.nur_eigene_standorte) h.push('Nur Posten Ihrer Standorte.');
  else if (d.mehrere_standorte) h.push('Posten aller Standorte.');
  return h;
}

/** @param {Posten} p @param {boolean} istInhaber */
function zeileHtml(p, istInhaber) {
  const teil = p.bezahlt > 0 ? `<div style="font-size:11px;color:var(--text-muted);">${esc(fmtEur(p.bezahlt))} von ${esc(fmtEur(p.gesamt))} bezahlt</div>` : '';
  const darf = p.art !== 'ausfall' || istInhaber;
  return `<tr>
    <td>${esc(p.patient)}${p.empfaenger ? `<div style="font-size:11px;color:var(--text-muted);">an ${esc(p.empfaenger)}${p.kosten_dritter ? '. Kosten übernommen, bitte dort nachfragen' : ''}</div>` : ''}</td>
    <td>${esc(p.bezeichnung)}${p.nummer ? `<div style="font-size:11px;color:var(--text-muted);">${esc(p.nummer)}</div>` : ''}</td>
    <td style="white-space:nowrap;">${esc(alterText(p.tage))}<div style="font-size:11px;color:var(--text-muted);">seit ${esc(datumDe(p.datum, '—'))}</div></td>
    <td style="text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums;"><strong>${esc(fmtEur(p.betrag))}</strong>${teil}</td>
    <td style="text-align:right;">${darf ? `<button type="button" class="btn-ghost-sm" data-op-zahlung="${esc(p.art)}:${esc(p.id)}" aria-label="Zahlung buchen: ${esc(p.patient)}, ${esc(fmtEur(p.betrag))}">Zahlung buchen</button>` : ''}</td>
  </tr>`;
}

/**
 * @param {OffeneDaten} d
 * @param {{ filter?: string, alle?: boolean, istInhaber?: boolean }} [ansicht]
 */
export function offenePostenHtml(d, { filter = 'alle', alle = false, istInhaber = true } = {}) {
  const s = d.summen;
  const hinweise = hinweiseAus(d).map((t) => `<p class="form-hint" style="margin:8px 0 0;">${esc(t)}</p>`).join('');
  const kopf = `<div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap;">
      <h3 style="margin:0;font-size:15px;">Offene Posten</h3>
      <div><strong style="font-size:20px;font-variant-numeric:tabular-nums;">${esc(fmtEur(s.gesamt.summe))}</strong>
        <span style="font-size:12px;color:var(--text-muted);">${s.gesamt.anzahl} Posten</span></div>
    </div>
    <p class="form-hint op-erklaerung" style="margin:4px 0 0;">Alles, was Patienten noch zahlen müssen. Unter „Mahnwesen“ steht nur, was schon gemahnt werden kann: Rechnungen und Ausfallrechnungen nach Ablauf der Zahlungsfrist und Zuzahlungen nach der Kassenabrechnung. Ältere Rechnungen ohne gespeicherte Frist stehen nur hier.</p>`;
  if (!d.posten.length) return `${kopf}<p class="form-hint" style="margin:8px 0 0;">Nichts offen.</p>${hinweise}`;

  const chips = [
    { schluessel: 'alle', label: 'Alle', anzahl: s.gesamt.anzahl },
    { schluessel: 'rechnung', label: 'Rechnungen', anzahl: s.rechnung.anzahl },
    { schluessel: 'zuzahlung', label: 'Zuzahlungen', anzahl: s.zuzahlung.anzahl },
    { schluessel: 'ausfall', label: 'Ausfallrechnungen', anzahl: s.ausfall.anzahl },
  ].filter((c) => c.schluessel === 'alle' || c.anzahl > 0);
  const aktiv = chips.some((c) => c.schluessel === filter) ? filter : 'alle';
  const treffer = d.posten.filter((p) => aktiv === 'alle' || p.art === aktiv);
  const sichtbar = alle ? treffer : treffer.slice(0, SEITE);
  const teilsumme = aktiv === 'alle' ? '' : `<p style="margin:0 0 8px;font-size:13px;">Summe dieser Auswahl: <strong>${esc(fmtEur(/** @type {any} */ (s)[aktiv].summe))}</strong></p>`;
  return `${kopf}
    <div class="hw-chips" role="group" aria-label="Nach Art filtern" style="margin:10px 0;">${chipsHtml(chips, aktiv)}</div>${teilsumme}
    <div class="table-wrap"><table class="data-table op-tabelle">
      <thead><tr><th>Patient</th><th>Art</th><th>Offen</th><th style="text-align:right;">Betrag</th><th></th></tr></thead>
      <tbody>${sichtbar.map((p) => zeileHtml(p, istInhaber)).join('')}</tbody>
    </table></div>
    ${treffer.length > sichtbar.length ? `<button type="button" class="btn-ghost btn-sm" data-op-alle style="margin-top:8px;">Alle ${treffer.length} anzeigen</button>` : ''}${hinweise}`;
}

/**
 * @param {Posten} p
 * @param {any} deps siehe montiereOffenePosten
 * @returns {Promise<boolean>} gebucht?
 */
export async function bucheZahlung(p, deps) {
  if (p.art === 'rechnung') {
    return !!await deps.starteZahlungseingang({ invoiceId: p.id, apiBasis: deps.apiBase, token: deps.token, profile: deps.profile(), showToast: deps.showToast });
  }
  if (p.art === 'zuzahlung') {
    return !!await deps.kassiereZuzahlung({ rxId: p.id, patientId: p.patient_id, patientName: p.patient, betragEur: p.betrag, rest: !!p.nachkassieren });
  }
  return !!await deps.kassiereAusfall({ id: p.id, betragEur: p.betrag, patientName: p.patient });
}

/** @type {any} */
let deps = null;
let lauf = 0;
let bucht = false;
const ansicht = { filter: 'alle', alle: false };
/** @type {OffeneDaten | null} */
let letzte = null;

/** Offener Rest je Rechnung für die Kennzahl über der Rechnungsliste; null = noch nicht geladen. @returns {Map<string, number> | null} */
export function offeneRechnungsReste() {
  return letzte ? new Map(letzte.posten.filter((p) => p.art === 'rechnung').map((p) => [p.id, p.betrag])) : null;
}

/**
 * @param {{ supabase: any, apiBase: string, token: () => Promise<string>, profile: () => any, istInhaber: () => boolean, showToast: Function,
 *   starteZahlungseingang: Function, kassiereZuzahlung: Function, kassiereAusfall: Function, neuLaden: () => Promise<any>, nachLaden?: () => void }} d
 */
export function montiereOffenePosten(d) {
  deps = d;
  const karte = document.getElementById('offenePosten');
  karte?.addEventListener('click', async (ev) => {
    const el = /** @type {HTMLElement} */ (ev.target);
    if (el.closest('[data-hw-aktion="neu-laden"]')) { zeigeOffenePosten(); return; }
    const chip = /** @type {HTMLElement | null} */ (el.closest('[data-chip]'));
    if (chip) { ansicht.filter = chip.dataset.chip || 'alle'; ansicht.alle = false; zeichne(); return; }
    if (el.closest('[data-op-alle]')) { ansicht.alle = true; zeichne(); return; }
    const knopf = /** @type {HTMLButtonElement | null} */ (el.closest('[data-op-zahlung]'));
    if (!knopf || bucht) return;
    const [art, id] = String(knopf.dataset.opZahlung).split(':');
    const p = letzte?.posten.find((x) => x.art === art && x.id === id);
    if (!p) return;
    bucht = true;
    try {
      if (await bucheZahlung(p, deps)) {
        // B4: Sofortiges visuelles Feedback + paralleles Nachladen der OP-Liste (kein ~3 s Stehenbleiben).
        knopf.disabled = true;
        knopf.textContent = 'Aktualisiert …';
        const zeile = /** @type {HTMLElement | null} */ (knopf.closest('tr, .op-row, .op-item'));
        if (zeile) zeile.style.opacity = '0.45';
        await Promise.all([zeigeOffenePosten(), deps.neuLaden()]);
      }
    } catch (e) {
      deps.showToast(/** @type {any} */ (e)?.message || 'Die Zahlung konnte nicht gebucht werden.', 'error');
    } finally { bucht = false; }
  });
}

function zeichne() {
  const karte = document.getElementById('offenePostenInhalt');
  if (karte && letzte) karte.innerHTML = offenePostenHtml(letzte, { ...ansicht, istInhaber: deps.istInhaber() });
}

/** Lädt und zeichnet die Karte; nur wenn das Panel offen ist (die Rechnungen werden auch im Hintergrund geladen). */
export async function zeigeOffenePosten() {
  const karte = document.getElementById('offenePosten');
  const inhalt = document.getElementById('offenePostenInhalt');
  if (!deps || !karte || !inhalt || !document.getElementById('panel-rechnungen')?.classList.contains('active')) return;
  const meiner = ++lauf;
  if (!letzte) inhalt.innerHTML = '<p class="form-hint" style="margin:0;">Offene Posten werden geladen …</p>';
  const r = await ladeOffenePosten({ supabase: deps.supabase, apiBase: deps.apiBase });
  if (meiner !== lauf) return;
  letzte = r.status === 'ok' ? r.daten : null;
  karte.style.display = r.status === 'kein_recht' ? 'none' : '';
  if (r.status === 'ok') zeichne();
  else inhalt.innerHTML = fehlerHtml('Offene Posten konnten nicht geladen werden.');
  deps.nachLaden?.();
}
