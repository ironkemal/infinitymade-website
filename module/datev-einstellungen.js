/**
 * datev-einstellungen.js — DATEV-Angaben der Praxis + der Export-Knopf im Zahlungsjournal.
 *
 * Herkunft: Kemal 22.10.2026 (Interessenten-Anfrage „Schnittstellen, insbesondere
 * DATEV"). Gespeichert in `profiles.datev_einstellungen` (Migration 0088, db-ustasi:
 * eine jsonb-Spalte, Owner-Einstellung → profiles). Die Vorschlagswerte und die
 * Prüfung stehen im Backend (api-backend/lib/datev.js) — hier nur Eingabe.
 *
 * Kontenvorschläge sind KEINE Steuerberatung (§ 5 StBerG): der Text sagt das, und
 * die Felder zeigen den Vorschlag nur als Platzhalter.
 *
 * Kostenstelle je Standort (Ops #410, P1-Zusage 30.10.2026): `kostenstellen` =
 * { businesses.id: KOST1 }. Das Backend setzt KOST1 aus dem Standort der Rechnung
 * bzw. Verordnung; ohne Eintrag bleibt das Feld leer.
 */
import { API_BASE } from '../supabase-config.js';

'use strict';

const ERLOES = [
  ['gkv', 'Krankenkassen (GKV)'],
  ['zuzahlung', 'Zuzahlungen'],
  ['privat', 'Privatrechnungen'],
  ['selbstzahler', 'Selbstzahler'],
  ['bg', 'Berufsgenossenschaft'],
  ['ausfall', 'Ausfallhonorar'],
  ['verkauf', 'Verkauf'],
];
const VORSCHLAG = {
  SKR03: { kasse: '1000', bank: '1200', erloes: '8100' },
  SKR04: { kasse: '1600', bank: '1800', erloes: '4100' },
};

/** @param {any} s */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => (/** @type {Record<string, string>} */ ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c] ?? c));

/** DATEV KOST1 (Buchungsstapel #37): Buchstaben, Ziffern, _ und Leerzeichen, max. 36. */
export const KOST1_MUSTER = /^[A-Za-z0-9_ ]{0,36}$/;

/**
 * Formularwerte → gespeichertes Objekt (leere Felder fallen weg = Vorschlag gilt).
 * @param {(name: string) => any} get
 * @param {string[]} [standortIds]  businesses.id der Praxis (Feldname 'k_' + id)
 */
export function ausFormular(get, standortIds = []) {
  /** @param {any} w */
  const nur = (w) => String(w ?? '').replace(/\D/g, '');
  /** @type {{ beraternummer: string, mandantennummer: string, wj_beginn?: string, sachkontenlaenge: number, kontenrahmen: string, geldkonten: Record<string, string>, erloeskonten: Record<string, string> }} */
  const obj = {
    beraternummer: nur(get('beraternummer')),
    mandantennummer: nur(get('mandantennummer')),
    wj_beginn: String(get('wj_beginn') || '').trim(),
    sachkontenlaenge: Number(get('sachkontenlaenge')) || 4,
    kontenrahmen: get('kontenrahmen') === 'SKR04' ? 'SKR04' : 'SKR03',
    geldkonten: { kasse: nur(get('kasse')), bank: nur(get('bank')) },
    erloeskonten: Object.fromEntries(ERLOES.map(([k]) => [k, nur(get('e_' + k))])),
  };
  for (const g of [obj.geldkonten, obj.erloeskonten]) for (const k of Object.keys(g)) if (!g[k]) delete g[k];
  if (!obj.wj_beginn) delete obj.wj_beginn;
  /** @type {Record<string, string>} */
  const kst = {};
  for (const id of standortIds) { const w = String(get('k_' + id) ?? '').trim(); if (w) kst[id] = w; }
  if (Object.keys(kst).length) /** @type {any} */ (obj).kostenstellen = kst;
  return obj;
}

/**
 * Kostenstellen-Block: ein Feld je Standort. Ohne Standorte (Einzelpraxis) leer.
 * @param {{ id: string, business_name?: string | null, archiviert_am?: string | null }[]} standorte
 * @param {Record<string, string>} [werte]
 */
export function kostenstellenHtml(standorte, werte = {}) {
  if (!standorte.length) return '';
  return `
    <div class="form-label" style="font-size:12px;margin-bottom:6px;">Kostenstelle je Standort (KOST1)</div>
    <p class="form-hint" style="margin-bottom:8px;">
      Optional. Steht dann bei jeder Buchung, deren Rechnung oder Verordnung zu diesem Standort gehört
      (Buchungen ohne Standort bleiben ohne Kostenstelle). Nummer und Länge legt Ihr Steuerberater fest;
      erlaubt sind Buchstaben, Ziffern, Unterstrich und Leerzeichen, höchstens 36 Zeichen.
    </p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:12px;">
      ${standorte.map(b => `
      <label style="font-size:12px;color:var(--text-muted);display:block;">${esc(b.business_name || 'Standort')}${b.archiviert_am ? ' (archiviert)' : ''}
        <input class="form-input" data-datev="k_${esc(b.id)}" value="${esc(werte[b.id] ?? '')}" placeholder="z. B. 100" maxlength="36"
               style="display:block;width:100%;margin-top:2px;">
      </label>`).join('')}
    </div>`;
}

/** @param {{ profile?: { role?: string } | null, ownerId: () => string, supabase: any, showToast: (msg: string, type?: string) => void }} deps */
export async function renderDatevSettings(deps) {
  const section = document.getElementById('settingsDatevSection');
  if (!section) return;
  const zeigen = deps.profile?.role === 'owner';
  section.hidden = !zeigen;
  if (!zeigen) return;

  const ownerId = deps.ownerId();
  const [{ data }, standortR] = await Promise.all([
    deps.supabase.from('profiles').select('datev_einstellungen').eq('id', ownerId).maybeSingle(),
    deps.supabase.from('businesses').select('id, business_name, archiviert_am').eq('owner_id', ownerId).order('business_name'),
  ]);
  /** @type {{ id: string, business_name?: string | null, archiviert_am?: string | null }[]} */
  const standorte = standortR?.data || [];
  const d = data?.datev_einstellungen || {};
  const skr = d.kontenrahmen === 'SKR04' ? 'SKR04' : 'SKR03';
  const v = VORSCHLAG[skr];
  /** @param {string} name @param {string} label @param {any} wert @param {string} ph @param {string} [extra] */
  const feld = (name, label, wert, ph, extra = '') => `
    <label style="font-size:12px;color:var(--text-muted);display:block;">${esc(label)}
      <input class="form-input" data-datev="${name}" value="${esc(wert ?? '')}" placeholder="${esc(ph)}" ${extra}
             style="display:block;width:100%;margin-top:2px;">
    </label>`;

  const bodyEl = section.querySelector('.settings-section-body');
  if (!bodyEl) return;
  bodyEl.innerHTML = `
    <p class="form-hint" style="margin-bottom:12px;">
      Für den Export an Ihren Steuerberater (DATEV-Buchungsstapel). Berater- und Mandantennummer
      erhalten Sie von Ihrem Steuerberater. Die Konten sind <strong>Vorschläge</strong>
      (steuerfreie Heilbehandlung) — bitte mit dem Steuerberater abstimmen; leere Felder nutzen den Vorschlag.
      Exportiert werden die Geldeingänge (Zahlungsjournal und Kassenzahlungen), nicht die offenen Rechnungen. Es zählt der Tag des
      Zahlungseingangs. Buchen Sie eine Zahlung nachträglich mit früherem Datum, exportieren Sie den früheren Zeitraum bitte erneut.
    </p>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:12px;">
      ${feld('beraternummer', 'Beraternummer', d.beraternummer, 'z. B. 1234567', 'inputmode="numeric" maxlength="7"')}
      ${feld('mandantennummer', 'Mandantennummer', d.mandantennummer, 'z. B. 10001', 'inputmode="numeric" maxlength="5"')}
      ${feld('wj_beginn', 'Beginn Wirtschaftsjahr (MM-TT)', d.wj_beginn, '01-01', 'maxlength="5"')}
      <label style="font-size:12px;color:var(--text-muted);display:block;">Kontenrahmen
        <select class="form-select" data-datev="kontenrahmen" style="display:block;width:100%;margin-top:2px;">
          <option value="SKR03" ${skr === 'SKR03' ? 'selected' : ''}>SKR03</option>
          <option value="SKR04" ${skr === 'SKR04' ? 'selected' : ''}>SKR04</option>
        </select>
      </label>
      ${feld('sachkontenlaenge', 'Sachkontenlänge', d.sachkontenlaenge || '', '4', 'inputmode="numeric" maxlength="1"')}
      ${feld('kasse', 'Geldkonto Kasse (bar)', d.geldkonten?.kasse, v.kasse, 'inputmode="numeric"')}
      ${feld('bank', 'Geldkonto Bank (Karte, Überweisung, Kassen)', d.geldkonten?.bank, v.bank, 'inputmode="numeric"')}
    </div>
    <div class="form-label" style="font-size:12px;margin-bottom:6px;">Erlöskonten</div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin-bottom:12px;">
      ${ERLOES.map(([k, l]) => feld('e_' + k, l, d.erloeskonten?.[k], v.erloes, 'inputmode="numeric"')).join('')}
    </div>
    ${kostenstellenHtml(standorte, d.kostenstellen || {})}
    <button class="btn-primary" type="button" data-datev-speichern>Speichern</button>`;

  section.querySelector('[data-datev-speichern]')?.addEventListener('click', async () => {
    /** @param {string} n */
    const get = (n) => (/** @type {HTMLInputElement | HTMLSelectElement | null} */ (section.querySelector(`[data-datev="${n}"]`)))?.value;
    const wert = ausFormular(get, standorte.map(b => b.id));
    if (Object.values(/** @type {any} */ (wert).kostenstellen || {}).some(k => !KOST1_MUSTER.test(String(k)))) {
      deps.showToast('Kostenstelle bitte nur mit Buchstaben, Ziffern, _ oder Leerzeichen (höchstens 36 Zeichen).', 'error');
      return;
    }
    if (wert.wj_beginn && !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(wert.wj_beginn)) {
      deps.showToast('Beginn des Wirtschaftsjahres bitte als MM-TT, z. B. 01-01.', 'error');
      return;
    }
    const { error } = await deps.supabase.from('profiles').update({ datev_einstellungen: wert }).eq('id', ownerId);
    if (error) { deps.showToast('DATEV-Angaben konnten nicht gespeichert werden.', 'error'); return; }
    deps.showToast('DATEV-Angaben gespeichert.');
  });
}

/**
 * Knopf „DATEV-Export" im Zahlungsjournal: gleicher Zeitraum wie der Bildschirm.
 * @param {{ supabase: any, showToast: (msg: string, type?: string) => void }} deps
 */
export function verdrahteDatevExport({ supabase, showToast }) {
  const knopf = /** @type {HTMLButtonElement | null} */ (document.getElementById('blDatevExportBtn'));
  if (!knopf || knopf.dataset.wired) return;
  knopf.dataset.wired = '1';
  knopf.addEventListener('click', async () => {
    const von = (/** @type {HTMLInputElement | null} */ (document.getElementById('blFilterFrom')))?.value || '';
    const bis = (/** @type {HTMLInputElement | null} */ (document.getElementById('blFilterTo')))?.value || '';
    if (!von || !bis) { showToast('Bitte zuerst einen Zeitraum (von/bis) wählen.', 'error'); return; }
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) { showToast('Bitte erneut anmelden.', 'error'); return; }
    knopf.disabled = true;
    try {
      const url = `${API_BASE.replace(/\/+$/, '')}/billing/datev/export?from=${encodeURIComponent(von)}&to=${encodeURIComponent(bis)}`;
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        showToast(j.error || 'DATEV-Export fehlgeschlagen.', 'error');
        return;
      }
      const blob = await res.blob();
      const name = /filename="?([^";]+)"?/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'EXTF_Buchungsstapel.csv';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
    } catch (e) {
      showToast('DATEV-Export fehlgeschlagen.', 'error');
    } finally {
      knopf.disabled = false;
    }
  });
}
