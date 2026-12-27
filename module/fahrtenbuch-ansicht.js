/**
 * fahrtenbuch-ansicht.js — Seite „Fahrtenbuch": links Fahrten, Fahrzeuge oder Monate, rechts die Angaben.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Bearbeiten, Löschen und die drei Exporte
 * bleiben in dashboard.js; sie lesen die geladenen Fahrten aus `window._fbFahrtenCache`.
 * Patientennamen stehen hier nirgends (S-35): Zweck und Ziel kommen immer aus `fahrtAnzeigeText`.
 */

'use strict';

import { ladeAlleSeiten } from './alle-seiten.js?v=20261227ef2';
import { fahrtAnzeigeText, fahrtZeilenReferenz } from './fahrtenbuch-regeln.js?v=20261210team1';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { verdrahteStart, zeigeFilter, zeigeStart, zurStartHtml } from './start-ansicht.js?v=20261227st5';
import { eintragHtml, esc, hinweisHtml, knoepfeHtml, markiere, mehrMenue, paareHtml, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';

const ART = /** @type {Record<string, string>} */ ({ gewerblich: 'Gewerblich', privat: 'Privat' });
const REITER = /** @type {Record<string, string>} */ ({ fahrten: 'fbTabFahrten', vehicles: 'fbTabVehicles', reports: 'fbTabReports' });
const LISTE = /** @type {Record<string, string>} */ ({ fahrten: 'fbFahrtenTbody', vehicles: 'fbVehiclesTbody', reports: 'fbReportMonate' });

/**
 * @typedef {{ supabase: any, ownerId: string, uid: string, istInhaber: boolean, bearbeiteFahrt: (f: any) => void,
 *   bearbeiteFahrzeug: (v: any) => void, loescheFahrzeug: (v: any) => void }} Kontext
 */

/** @type {any} */
let ctx = null;
let reiter = 'fahrten', filter = '', fehler = false, laedt = false;
let laeuft = 0;   // nur die jüngste Abfrage darf zeichnen
/** @type {Record<string, any[]>} */
const zeilen = { fahrten: [], vehicles: [], reports: [] };
/** @type {Record<string, string>} */
const gewaehlt = { fahrten: '', vehicles: '', reports: '' };
/** @type {Record<string, string>} */
let namen = {};
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;

const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const aktuell = () => zeilen[reiter].find((z) => z.id === gewaehlt[reiter]);
const km = (/** @type {any} */ n) => `${Number(n || 0).toLocaleString('de-DE', { maximumFractionDigits: 1 })} km`;
const anzahl = (/** @type {number} */ n) => (n === 1 ? '1 Fahrt' : `${n} Fahrten`);
const uhr = (/** @type {any} */ iso, /** @type {any} */ form) => (iso ? new Date(iso).toLocaleString('de-DE', form) : '');
const monatsName = (/** @type {string} */ m) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
const tag = (/** @type {Date} */ d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Zeilen der Startansicht; dieselben Fälle, die in der Liste rot stehen. */
export const FAHRT_LAGEN = /** @type {Record<string, { titel: string, text: string, trifft: (f: any, heute: string) => boolean }>} */ ({
  offen: { titel: 'Fahrt nicht beendet', text: 'Ende und Kilometer nachtragen', trifft: (f, heute) => !f.fahrt_ended_at && !(f.fahrt_started_at && tag(new Date(f.fahrt_started_at)) === heute) },
  km: { titel: 'End-Kilometer fehlen', text: 'Zählt in der Monatssumme nicht mit', trifft: (f) => !!f.fahrt_ended_at && f.end_km == null },
});

/** @param {any} f */
const minuten = (f) => (f.fahrt_started_at && f.fahrt_ended_at ? Math.round((new Date(f.fahrt_ended_at).getTime() - new Date(f.fahrt_started_at).getTime()) / 60000) : null);

/** Anzeigename; nie die E-Mail-Adresse. @param {any} u */
export function personName(u) {
  return [u.owner_first_name, u.owner_last_name].filter(Boolean).join(' ')
    || (u.business_name && !u.business_name.includes('@') ? u.business_name : `Teammitglied ${String(u.id).slice(0, 8)}`);
}

/**
 * Zeilen von `fahrten_monthly_summary` je Monat, darin je Therapeut und je Fahrzeug.
 * @param {any[]} summen @returns {Array<{ id: string, trips: number, km: number, min: number, personen: any[], fahrzeuge: any[] }>}
 */
export function jeMonat(summen) {
  /** @type {Map<string, any>} */
  const monate = new Map();
  const dazu = (/** @type {any} */ z, /** @type {any} */ r) => { z.trips += Number(r.trips || 0); z.km += Number(r.total_km || 0); z.min += Number(r.total_minutes || 0); };
  const leer = (/** @type {any} */ mehrfelder) => ({ ...mehrfelder, trips: 0, km: 0, min: 0 });
  for (const r of summen) {
    const id = String(r.month).slice(0, 7);
    if (!monate.has(id)) monate.set(id, { ...leer({ id }), personen: new Map(), fahrzeuge: new Map() });
    const m = monate.get(id), auto = r.vehicle_id || `snapshot:${r.kennzeichen_snapshot || 'unbekannt'}`;
    if (!m.personen.has(r.user_id)) m.personen.set(r.user_id, leer({ id: r.user_id }));
    if (!m.fahrzeuge.has(auto)) m.fahrzeuge.set(auto, leer({ kennzeichen: r.kennzeichen_snapshot, art: r.kind_snapshot }));
    for (const z of [m, m.personen.get(r.user_id), m.fahrzeuge.get(auto)]) dazu(z, r);
  }
  return [...monate.values()].sort((a, b) => b.id.localeCompare(a.id)).map((m) => ({ ...m, personen: [...m.personen.values()], fahrzeuge: [...m.fahrzeuge.values()] }));
}

/** @param {Kontext} c */
export async function oeffneFahrtenbuch(c) {
  ctx = c;
  if (!el('fahrtenbuchGeteilt')) return;
  verdrahten();
  if (!el('fbFahrtenTo').value) {
    const heute = new Date();
    el('fbFahrtenFrom').value = tag(new Date(heute.getFullYear(), heute.getMonth(), heute.getDate() - 30));
    el('fbFahrtenTo').value = tag(heute);
    el('fbReportMonth').value = tag(heute).slice(0, 7);
  }
  zeigePerson(el('fahrtenbuchGeteilt'), false);
  for (const r of Object.keys(gewaehlt)) gewaehlt[r] = '';
  zeigeReiter('fahrten');
  if (ctx.istInhaber && !el('fbFahrtenUser').dataset.populated) await fuelleTherapeuten();
}

async function fuelleTherapeuten() {
  el('fbFahrtenUserWrap').hidden = false;
  const { data, error } = await ctx.supabase.from('profiles').select('id,owner_first_name,owner_last_name,business_name').or(`id.eq.${ctx.uid},owner_id.eq.${ctx.uid}`);
  if (error) { console.warn('[fahrtenbuch team]', error); return; }
  el('fbFahrtenUser').innerHTML = `<option value="">Alle Therapeuten</option>${(data || []).map((/** @type {any} */ u) => `<option value="${esc(u.id)}">${esc(personName(u))}</option>`).join('')}`;
  el('fbFahrtenUser').dataset.populated = '1';
}

/** @param {string} neu */
function zeigeReiter(neu) {
  reiter = neu;
  filter = '';
  for (const [r, id] of Object.entries(REITER)) el(id).hidden = r !== neu;
  for (const b of /** @type {any} */ (el('fahrtenbuchGeteilt').querySelectorAll('[data-fb-tab]'))) b.setAttribute('aria-pressed', String(b.dataset.fbTab === neu));
  el('fbVehicleAddBtn').hidden = neu !== 'vehicles';
  return ladeFahrtenbuch();
}

/** @param {any[]} ids */
async function ladeNamen(ids) {
  const fehlend = [...new Set(ids.filter((id) => id && !namen[id]))];
  if (!fehlend.length) return;
  const { data } = await ctx.supabase.from('profiles').select('id,owner_first_name,owner_last_name,business_name').in('id', fehlend);
  for (const u of data || []) namen[u.id] = personName(u);
}

const lader = /** @type {Record<string, () => Promise<{ data: any[], error: any }>>} */ ({
  fahrten: () => ladeAlleSeiten((/** @type {number} */ von, /** @type {number} */ bis) => {
    let q = ctx.supabase.from('fahrten')
      .select('id,owner_id,user_id,booking_id,lead_id,vehicle_id,kennzeichen_snapshot,kind_snapshot,start_km,end_km,distance_km,estimated_duration_min,fahrt_started_at,fahrt_arrived_at,fahrt_ended_at,notes,zweck,abfahrtsort,zielort,leads(first_name,last_name,title,street,plz,city),bookings(customer_name)')
      .eq('owner_id', ctx.ownerId);
    if (el('fbFahrtenFrom').value) q = q.gte('fahrt_started_at', `${el('fbFahrtenFrom').value}T00:00:00Z`);
    if (el('fbFahrtenTo').value) q = q.lte('fahrt_started_at', `${el('fbFahrtenTo').value}T23:59:59Z`);
    if (el('fbFahrtenUser').value) q = q.eq('user_id', el('fbFahrtenUser').value);
    return q.order('fahrt_started_at', { ascending: false }).order('id').range(von, bis);
  }),
  vehicles: async () => ctx.supabase.from('vehicles').select('id,owner_id,created_by,kind,kennzeichen,label,is_default,is_active,created_at')
    .eq('owner_id', ctx.ownerId).order('is_active', { ascending: false }).order('created_at', { ascending: false }),
  // Zwölf Monate bis zum gewählten Monat (leer = heute)
  reports: async () => {
    const [j, m] = (el('fbReportMonth').value || tag(new Date())).split('-').map(Number);
    const r = await ctx.supabase.from('fahrten_monthly_summary').select('user_id,vehicle_id,kennzeichen_snapshot,kind_snapshot,trips,total_km,total_minutes,month')
      .gte('month', new Date(Date.UTC(j, m - 12, 1)).toISOString()).lt('month', new Date(Date.UTC(j, m, 1)).toISOString());
    return { data: r.data ? jeMonat(r.data) : [], error: r.error };
  },
});

/** Den offenen Reiter neu laden (auch nach Speichern und Löschen). */
export async function ladeFahrtenbuch() {
  if (!ctx) return;
  const jetzt = ++laeuft, r = reiter, liste = el(LISTE[r]);
  zeilen[r] = [];
  fehler = false; laedt = true;
  if (r === 'fahrten') /** @type {any} */ (window)._fbFahrtenCache = [];   // sonst exportiert ein leerer Zeitraum die Fahrten davor
  if (!liste.firstElementChild) liste.innerHTML = hinweisHtml('Wird geladen …');
  let antwort;
  try {
    antwort = await lader[r]();
    if (antwort.error) throw antwort.error;
    await ladeNamen(r === 'fahrten' ? antwort.data.map((f) => f.user_id) : r === 'reports' ? antwort.data.flatMap((m) => m.personen.map((/** @type {any} */ p) => p.id)) : []);
  } catch (e) {
    if (jetzt !== laeuft) return;
    console.error(`[fahrtenbuch ${r}]`, e);
    fehler = true; laedt = false;
    liste.innerHTML = fehlerHtml('Fahrtenbuch konnte nicht geladen werden. Bitte Verbindung prüfen.');
    zeichneAngaben();
    return;
  }
  if (jetzt !== laeuft) return;
  zeilen[r] = antwort.data || [];
  laedt = false;
  if (r === 'fahrten') /** @type {any} */ (window)._fbFahrtenCache = zeilen.fahrten.map((f) => ({ ...f, _therapist: namen[f.user_id] || '', _zielort: fahrtAnzeigeText(f).zielort }));
  zeichne();
}

/** @param {any} z @returns {[string, string, string, boolean]} Name, rechts, unten, rot */
function satz(z) {
  if (reiter === 'reports') return [monatsName(z.id), km(z.km), anzahl(z.trips), false];
  if (reiter === 'vehicles') return [z.kennzeichen, z.is_default ? 'Standard' : '', [z.label, ART[z.kind], z.is_active ? '' : 'inaktiv'].filter(Boolean).join(', '), false];
  const name = uhr(z.fahrt_started_at, { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) || 'Ohne Datum';
  const heute = z.fahrt_started_at && tag(new Date(z.fahrt_started_at)) === tag(new Date());
  if (!z.fahrt_ended_at) return [name, '', heute ? 'Unterwegs' : 'Fahrt nicht beendet', !heute];
  if (z.end_km == null) return [name, '', 'End-Kilometer fehlen', true];
  return [name, z.distance_km == null ? '' : km(z.distance_km), [ctx.istInhaber && namen[z.user_id], z.kennzeichen_snapshot].filter(Boolean).join(', ') || fahrtAnzeigeText(z).zweck, false];
}

function zeichne() {
  if (!aktuell()) gewaehlt[reiter] = '';
  const heute = tag(new Date()), lage = reiter === 'fahrten' ? FAHRT_LAGEN[filter] : undefined;
  let treffer = lage ? zeilen.fahrten.filter((f) => lage.trifft(f, heute)) : zeilen[reiter];
  if (lage && !treffer.length) { filter = ''; treffer = zeilen.fahrten; }   // die letzte ist erledigt
  zeigeFilter(el('fahrtenbuchGeteilt'), lage && filter ? lage.titel : '', treffer.length);
  const leer = reiter === 'fahrten' ? el('fbFahrtenEmpty') : reiter === 'vehicles' ? el('fbVehiclesEmpty') : el('fbReportEmpty');
  leer.hidden = zeilen[reiter].length > 0;
  el(LISTE[reiter]).innerHTML = treffer.map((z) => {
    const [name, rechts, unten, rot] = satz(z);
    return eintragHtml({ id: z.id, name, rechts, unten, rot, aktiv: z.id === gewaehlt[reiter] });
  }).join('');
  zeichneAngaben();
}

/** Summen statt einer Fahrt, solange nichts gewählt ist. */
function zeichneStart() {
  const huelle = el('fahrtenbuchGeteilt'), z = zeilen[reiter], n = z.length, unter = laedt ? 'Wird geladen …' : fehler ? 'Nicht geladen' : '';
  if (reiter === 'vehicles') {
    const aktive = z.filter((v) => v.is_active).length;
    zeigeStart(huelle, { titel: 'Fahrzeuge', unter: unter || (n ? '' : 'Jede Fahrt gehört zu einem Fahrzeug.'),
      fakten: n ? [['Aktiv', `${aktive} von ${n}`], ['Standard', z.find((v) => v.is_default)?.kennzeichen || 'Keins festgelegt']] : [], aktion: { akt: 'fahrzeug-neu', text: 'Neues Fahrzeug' } });
    return;
  }
  if (reiter === 'reports') {
    const summe = (/** @type {string} */ f) => z.reduce((s, m) => s + Number(m[f] || 0), 0);
    zeigeStart(huelle, { titel: 'Zwölf Monate', unter: unter || (n ? 'Links einen Monat wählen: Summen je Person und Fahrzeug stehen dann hier.' : 'Keine beendeten Fahrten in diesen zwölf Monaten.'),
      fakten: n ? [['Kilometer', km(summe('km'))], ['Fahrten', summe('trips')]] : [], hinweis: n ? 'Fahrten ohne End-Kilometer zählen nicht mit.' : '' });
    return;
  }
  const heute = tag(new Date());
  zeigeStart(huelle, {
    titel: 'Fahrtenbuch', unter: laedt ? unter : fehler ? '' : n ? 'Fahrten im gewählten Zeitraum' : 'Keine Fahrten im gewählten Zeitraum.',
    zeilen: n || fehler ? Object.entries(FAHRT_LAGEN).map(([k, l]) => ({ schluessel: k, titel: l.titel, text: l.text, rot: true, zahl: fehler ? null : z.filter((f) => l.trifft(f, heute)).length })) : [],
    fakten: n ? [['Kilometer', km(z.reduce((s, f) => s + Number(f.distance_km || 0), 0))], ['Fahrten', n]] : [],
    aktiv: filter, ruhig: 'Alle Fahrten sind vollständig.', aktion: n ? { akt: 'export', text: 'Fahrten als CSV' } : null,
    hinweis: 'Änderungsprotokoll und Patientenverzeichnis für das Finanzamt: links unter „Exportieren und aktualisieren“.',
  });
}

/** @param {any} v */
const darfFahrzeug = (v) => ctx.istInhaber || (v.kind === 'privat' && v.created_by === ctx.uid);

function zeichneAngaben() {
  const ziel = el('fbDetail'), z = aktuell(), zurueck = zurStartHtml() + zurueckHtml('Fahrtenbuch');
  ziel.hidden = reiter === 'reports' || !z;
  el('fbMonat').hidden = reiter !== 'reports' || !z;
  if (!z) { ziel.innerHTML = ''; zeigePerson(el('fahrtenbuchGeteilt'), false); zeichneStart(); return; }
  zeigeStart(el('fahrtenbuchGeteilt'), null);
  if (reiter === 'fahrten') {
    const text = fahrtAnzeigeText(z), dauer = minuten(z), zeit = /** @type {const} */ ({ hour: '2-digit', minute: '2-digit' });
    ziel.innerHTML = `${zurueck}<h2>${esc(uhr(z.fahrt_started_at, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) || 'Fahrt ohne Datum')}</h2><p class="ga-unter">${
      esc([z.fahrt_started_at && `${uhr(z.fahrt_started_at, zeit)}${z.fahrt_ended_at ? ` bis ${uhr(z.fahrt_ended_at, zeit)}` : ''} Uhr`, dauer == null ? '' : `${dauer} Min`].filter(Boolean).join(', '))}</p>${
      paareHtml([
        ['Strecke', z.distance_km == null ? null : km(z.distance_km)],
        ['Kilometerstand', z.start_km == null && z.end_km == null ? 'Fehlt' : `${z.start_km ?? 'fehlt'} bis ${z.end_km ?? 'fehlt'}`, z.start_km == null || (z.end_km == null && !!z.fahrt_ended_at)],
        ['Fahrzeug', [z.kennzeichen_snapshot, ART[z.kind_snapshot]].filter(Boolean).join(', ')],
        ['Therapeut', namen[z.user_id]], ['Zweck', text.zweck], ['Abfahrt', z.abfahrtsort], ['Ziel', text.zielort],
        ['Verzeichnis-Nr.', text.zielort.includes('Verzeichnis Nr.') ? '' : fahrtZeilenReferenz(z)], ['Notiz', z.notes],
      ])}${knoepfeHtml({ haupt: { akt: 'fahrt', text: 'Bearbeiten' } })}`;
  } else if (reiter === 'vehicles') {
    ziel.innerHTML = `${zurueck}<h2>${esc(z.kennzeichen)}</h2><p class="ga-unter">${esc([z.label, ART[z.kind]].filter(Boolean).join(', '))}</p>${
      paareHtml([['Status', z.is_active ? 'Aktiv' : 'Inaktiv'], ['Standard', z.is_default ? 'Ja' : 'Nein'], ['Sichtbar für', z.kind === 'gewerblich' ? 'Alle in der Praxis' : 'Nur die anlegende Person']])}${
      darfFahrzeug(z) ? knoepfeHtml({ haupt: { akt: 'fahrzeug', text: 'Bearbeiten' } }) : ''}`;
    if (darfFahrzeug(z)) mehr?.einsetzen(ziel);
  } else {
    const wert = (/** @type {any} */ x) => `${km(x.km)}, ${anzahl(x.trips)}, ${x.min} Min`;
    el('fbMonatName').textContent = monatsName(z.id);
    el('fbMonatSumme').textContent = `${wert(z)}. Fahrten ohne End-Kilometer zählen nicht mit.`;
    el('fbReportByUserTbody').innerHTML = paareHtml(z.personen.map((/** @type {any} */ p) => [namen[p.id] || String(p.id).slice(0, 8), wert(p)]));
    el('fbReportByVehicleTbody').innerHTML = paareHtml(z.fahrzeuge.map((/** @type {any} */ v) => [[v.kennzeichen || 'Ohne Kennzeichen', ART[v.art]].filter(Boolean).join(', '), wert(v)]));
  }
}

function verdrahten() {
  const huelle = el('fahrtenbuchGeteilt');
  if (huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, { waehle: (zeile) => { gewaehlt[reiter] = zeile.dataset.gaId || ''; markiere(huelle, gewaehlt[reiter]); zeichneAngaben(); } });
  el('fbMonat').insertAdjacentHTML('afterbegin', zurStartHtml());
  // Ohne `panel`: Die Auswahl hebt oeffneFahrtenbuch bei jedem Öffnen auf.
  verdrahteStart(huelle, {
    tun: { export: () => el('fbFahrtenExportCsv').click(), 'fahrzeug-neu': () => el('fbVehicleAddBtn').click() },
    filtere: (k) => { filter = k; zeichne(); },
    zurStart: () => { gewaehlt[reiter] = ''; zeichne(); },
  });
  mehr = mehrMenue('fbMehr', () => [{ text: 'Löschen', tun: () => ctx.loescheFahrzeug(aktuell()) }]);
  huelle.addEventListener('click', (/** @type {Event} */ e) => {
    const t = /** @type {HTMLElement} */ (e.target), tab = /** @type {HTMLElement | null} */ (t.closest('[data-fb-tab]'));
    if (tab) zeigeReiter(tab.dataset.fbTab || 'fahrten');
    else if (t.closest('[data-ga-akt="fahrt"]')) ctx.bearbeiteFahrt(aktuell());
    else if (t.closest('[data-ga-akt="fahrzeug"]')) ctx.bearbeiteFahrzeug(aktuell());
    else if (t.closest('#fbFahrtenRefresh, #fbReportRefresh, [data-hw-aktion="neu-laden"]')) ladeFahrtenbuch();
  });
  for (const id of ['fbFahrtenFrom', 'fbFahrtenTo', 'fbFahrtenUser', 'fbReportMonth']) el(id).addEventListener('change', ladeFahrtenbuch);
}
