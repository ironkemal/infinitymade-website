/**
 * warteliste-zusatzfelder.js — Standort, Behandler:in, Dauer, Verordnung und „gültig bis“ in der Wartelisten-Maske (Phase D, 09.12.2026)
 *
 * Warum: Ohne diese Angaben schlug der Abgleich beim Freiwerden eines Termins Menschen vor, die an einen anderen Standort
 * oder zu einer anderen Therapeutin wollen oder deren Behandlung nicht in die Lücke passt; alte Wünsche blieben ewig
 * „wartend“. Die Spalten kommen aus Migration 0167; leer heißt jeweils „egal“.
 *
 * Verordnung (physio 09.12.): Wartende haben meist schon ein Rezept. Ist eins gewählt und „gültig bis“ noch leer, wird
 * das Feld mit der Frist für den Behandlungsbeginn vorbelegt (HeilM-RL § 15, `behandlungsbeginnFrist`).
 *
 * Erste Verwendung: dashboard.js (`openWlEntry`, `openNewWlEntry`, Speichern) über warteliste-ansicht.js.
 */
'use strict';
import { behandlungsbeginnFrist } from './heilmittel-fristen.js?v=20261121f01';

/** @param {any} m */
export const teamName = (m) => [m?.owner_first_name, m?.owner_last_name].filter(Boolean).join(' ')
  || m?.business_name || m?.full_name || m?.email || 'Mitarbeiter';

/** @param {string|null|undefined} iso "YYYY-MM-DD" */
const alsDeDatum = (iso) => (/^\d{4}-\d{2}-\d{2}/.test(iso || '') ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');

/**
 * Formularwerte → Spalten. Leer/ungültig = null (DB-Check 0167: Dauer 5–480).
 * @param {{ standort?: string, behandler?: string, dauer?: string, gueltigBis?: string, verordnung?: string }} w
 */
export function zusatzWerte(w) {
  const d = Number(w?.dauer);
  return {
    business_id: w?.standort || null,
    behandler_id: w?.behandler || null,
    dauer_min: Number.isInteger(d) && d >= 5 && d <= 480 ? d : null,
    gueltig_bis: /^\d{4}-\d{2}-\d{2}$/.test(w?.gueltigBis || '') ? /** @type {string} */ (w.gueltigBis) : null,
    prescription_id: w?.verordnung || null,
  };
}

/** @param {{ ausstellungsdatum?: string|null, is_dringend?: boolean|null }} v */
export function verordnungLabel(v) {
  const datum = alsDeDatum(v?.ausstellungsdatum);
  return `Verordnung${datum ? ` vom ${datum}` : ''}${v?.is_dringend ? ' (dringend)' : ''}`;
}

/**
 * Vorschlag für „gültig bis“ aus der Verordnung: nur solange die Behandlung noch nicht begonnen hat.
 * @param {{ ausstellungsdatum?: string|null, is_dringend?: boolean|null, behandlungsbeginn?: string|null }} v
 */
export function gueltigBisAusVerordnung(v) {
  if (!v || v.behandlungsbeginn) return null;
  return behandlungsbeginnFrist(v.ausstellungsdatum, Boolean(v.is_dringend));
}

/**
 * Abgelaufen = „gültig bis“ liegt vor heute (Berlin). Abgelaufene Einträge bleiben stehen, werden nur markiert.
 * @param {{ gueltig_bis?: string|null }} e
 * @param {string} heute "YYYY-MM-DD"
 */
export const istAbgelaufen = (e, heute) => Boolean(e?.gueltig_bis && e.gueltig_bis < heute);

/**
 * Kurztext für die Listenzeile: „Standort · Behandler:in · 40 Min. · bis 31.01.2027“.
 * Standortname kommt aus dem Join `businesses:business_id(business_name)` der Listenabfrage.
 * @param {any} e
 * @param {{ team?: any[] }} [k]
 */
export function zusatzInfo(e, k = {}) {
  const teile = [];
  if (e?.business_id && e.businesses?.business_name) teile.push(e.businesses.business_name);
  if (e?.behandler_id) {
    const m = (k.team || []).find((t) => t.id === e.behandler_id);
    if (m) teile.push(teamName(m));
  }
  if (e?.dauer_min) teile.push(`${e.dauer_min} Min.`);
  if (e?.gueltig_bis) teile.push(`bis ${alsDeDatum(e.gueltig_bis)}`);
  return teile.join(' · ');
}

/** @param {string} id */
const feld = (id) => /** @type {HTMLInputElement | HTMLSelectElement | null} */ (document.getElementById(id));

/**
 * @param {HTMLSelectElement | null} sel
 * @param {{ value: string, text: string }[]} optionen
 * @param {string} leer
 * @param {string|null|undefined} wert
 */
function fuelleSelect(sel, optionen, leer, wert) {
  if (!sel) return;
  sel.innerHTML = '';
  const erste = document.createElement('option');
  erste.value = ''; erste.textContent = leer;
  sel.appendChild(erste);
  for (const o of optionen) {
    const opt = document.createElement('option');
    opt.value = o.value; opt.textContent = o.text;
    sel.appendChild(opt);
  }
  sel.value = wert && optionen.some((o) => o.value === wert) ? wert : '';
}

/** Standorte der Praxis (ohne archivierte, außer dem schon gewählten). */
async function ladeStandorte(supabase, ownerId, gewaehlt) {
  const { data, error } = await supabase.from('businesses').select('id, business_name, archiviert_am').eq('owner_id', ownerId).order('business_name');
  if (error) return [];
  return (data || []).filter((b) => !b.archiviert_am || b.id === gewaehlt);
}

/**
 * Verordnungen des gewählten Patienten in die Auswahl laden (bei jedem Öffnen der Auswahl, weil der Patient erst
 * in der Maske gewählt wird).
 */
async function ladeVerordnungen(supabase, ownerId, gewaehlt) {
  const sel = /** @type {HTMLSelectElement | null} */ (feld('wlVerordnung'));
  const patientId = feld('wlPatientId')?.value;
  if (!sel) return [];
  if (!patientId) { fuelleSelect(sel, [], '— keine —', null); return []; }
  const { data, error } = await supabase.from('prescriptions')
    .select('id, ausstellungsdatum, is_dringend, behandlungsbeginn')
    .eq('owner_id', ownerId).eq('patient_id', patientId)
    .order('ausstellungsdatum', { ascending: false }).limit(20);
  const liste = error ? [] : (data || []);
  fuelleSelect(sel, liste.map((v) => ({ value: v.id, text: verordnungLabel(v) })), '— keine —', gewaehlt ?? sel.value);
  return liste;
}

/**
 * Füllt die Zusatzfelder beim Öffnen der Maske (neu: eintrag = null).
 * @param {{ supabase: any, ownerId: string, team: any[], eintrag: any }} p
 */
export async function fuelleWartelisteZusatz({ supabase, ownerId, team, eintrag }) {
  const e = eintrag || {};
  const standorte = await ladeStandorte(supabase, ownerId, e.business_id);
  fuelleSelect(/** @type {HTMLSelectElement|null} */ (feld('wlStandort')), standorte.map((b) => ({ value: b.id, text: b.business_name })), '— jeder Standort —', e.business_id);
  const standortGruppe = document.getElementById('wlStandortGruppe');
  if (standortGruppe) standortGruppe.hidden = standorte.length < 2 && !e.business_id;

  const behandler = (team || []).filter((m) => m?.id && m.ist_behandler !== false && m.is_active !== false);
  fuelleSelect(/** @type {HTMLSelectElement|null} */ (feld('wlBehandler')), behandler.map((m) => ({ value: m.id, text: teamName(m) })), '— egal —', e.behandler_id);

  const dauer = feld('wlDauer'); if (dauer) dauer.value = e.dauer_min ? String(e.dauer_min) : '';
  const bis = feld('wlGueltigBis'); if (bis) bis.value = e.gueltig_bis || '';

  /** @type {any[]} */
  let verordnungen = await ladeVerordnungen(supabase, ownerId, e.prescription_id || null);
  const vSel = /** @type {HTMLSelectElement | null} */ (feld('wlVerordnung'));
  if (vSel && !vSel.dataset.wlBound) {
    vSel.dataset.wlBound = '1';
    vSel.addEventListener('focus', async () => { verordnungen = await ladeVerordnungen(supabase, ownerId, null); });
    vSel.addEventListener('change', () => {
      const v = verordnungen.find((x) => x.id === vSel.value);
      const ziel = feld('wlGueltigBis');
      const frist = gueltigBisAusVerordnung(v);
      if (ziel && !ziel.value && frist) ziel.value = frist;
    });
  }
}

/** Werte für das Speichern (an den Payload anhängen). */
export function leseWartelisteZusatz() {
  return zusatzWerte({
    standort: feld('wlStandort')?.value,
    behandler: feld('wlBehandler')?.value,
    dauer: feld('wlDauer')?.value,
    gueltigBis: feld('wlGueltigBis')?.value,
    verordnung: feld('wlVerordnung')?.value,
  });
}
