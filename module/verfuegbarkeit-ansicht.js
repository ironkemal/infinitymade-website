/**
 * verfuegbarkeit-ansicht.js — Seite „Verfügbarkeit": links wer oder was, rechts genau eine Sache.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Links stehen die Personen, darunter für die
 * Praxis: Öffnungstage (Enterprise), Sondertage und Räume. Rechts die Woche einer Person, ein Tag = eine Zeile
 * samt Pausen.
 *
 * Sondertage (Kalender, Liste, Formular) zeichnet weiter dashboard.js; Räume montiert module/planung-bruecke.js.
 * Die gewählte Person steht im versteckten #hoursEmpSelect, den auch der Kalender liest.
 */

'use strict';

import { schuetzeBereich } from './bereich-verlassen.js?v=20261225bt4';
import { wochenStundenZusammenfassung } from './arbeitszeiten-kalender.js?v=20261127tpk1';
import { datumDe } from './datum.js?v=20261001a';
import { eintragHtml, esc, markiere, verdrahteListe, zeigePerson } from './geteilte-ansicht.js?v=20261223kd1';

const MO_BIS_SO = [1, 2, 3, 4, 5, 6, 0];
const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const OEFFNUNG = 'praxis:oeffnung', SONDERTAGE = 'praxis:sondertage', RAEUME = 'praxis:raeume';
const ANSICHT = { [OEFFNUNG]: 'hoursStandortSection', [SONDERTAGE]: 'hoursSondertage', [RAEUME]: 'hoursRaeume' };

/** @typedef {{ day_of_week: number, start_time: string, end_time: string, is_active: boolean, user_id?: string }} Tag */

/** @type {any} */
let ctx = null;
/** @type {Array<{ id: string, business_name?: string, email?: string }>} */
let personen = [];
/** @type {Map<string, Tag[]> | null} null = unbekannt: dann keine Aussage in der Liste */
let zeiten = null;
/** @type {Array<{ date: string, type: string }> | null} */
let sondertage = null;
let gewaehlt = '', lauf = 0, grundlage = '';

const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const nameVon = (/** @type {any} */ p) => p.business_name || p.email?.split('@')[0] || 'Ohne Name';
const hhmm = (/** @type {string} */ t) => String(t).slice(0, 5);
const TYP = /** @type {Record<string, string>} */ ({ closed: 'geschlossen', holiday: 'Feiertag', special: 'Sondertermin' });

/** Satz unter einer Person. @param {Tag[] | undefined} tage @returns {{ text: string, rot: boolean }} */
export function wochenSatz(tage) {
  if (!tage?.length) return { text: 'Noch keine Zeiten gespeichert', rot: true };
  return { text: wochenStundenZusammenfassung(tage).text.replace(' · ', ', ').replace('Keine regulären Arbeitszeiten hinterlegt', 'Kein Arbeitstag'), rot: false };
}

/** Der nächste Sondertag ab heute. @param {Array<{ date: string, type: string }>} liste @param {string} heute */
export function naechsterSondertag(liste, heute) {
  const n = liste.filter((d) => d.date >= heute).sort((a, b) => a.date.localeCompare(b.date))[0];
  return n ? `Nächster: ${datumDe(n.date)}, ${TYP[n.type] || n.type}` : 'Keine eingetragen';
}

/** Wochentage, an denen alle übergebenen Standorte geschlossen sind. @param {any[]} standorte */
export function gemeinsamGeschlossen(standorte) {
  return new Set(standorte.length ? MO_BIS_SO.filter((i) => standorte.every((b) => (b.closed_days || []).map(Number).includes(i))) : []);
}

/**
 * Seite öffnen.
 * @param {{ supabase: any, ownerId: string, ich: { id: string, name: string, email: string }, inhaber: boolean, enterprise: boolean,
 *   standorte: () => any[], aktuellerStandort: () => string | undefined, tage: string[], showToast: (t: string, art?: string) => void, frage: (o: any) => Promise<boolean>,
 *   loesche: (q: any) => Promise<boolean>, pruefe: (tage: Tag[], namen: string[]) => string, zeichneKalender: () => any, nachOeffnungstagen: () => any }} c
 */
export async function oeffneVerfuegbarkeit(c) {
  ctx = c;
  verdrahten();
  const meiner = ++lauf;
  const ich = { id: c.ich.id, business_name: c.ich.name, email: c.ich.email };
  let team = [], teamFehler = null;
  if (c.inhaber) ({ data: team, error: teamFehler } = await c.supabase.from('profiles').select('id,business_name,email').eq('owner_id', c.ownerId).not('is_active', 'is', false));
  if (meiner !== lauf) return;
  if (teamFehler) c.showToast('Das Team konnte nicht geladen werden. Angezeigt werden nur Ihre eigenen Zeiten.', 'error');
  personen = [ich, ...(team || []).filter((/** @type {any} */ p) => p.id !== ich.id)];
  el('hoursEmpSelect').innerHTML = personen.map((p) => `<option value="${esc(p.id)}">${esc(nameVon(p))}</option>`).join('');
  zeigePerson(el('hoursGeteilt'), false);
  zeiten = null; sondertage = null;
  await waehle(ich.id);
  const { data, error } = await c.supabase.from('working_hours').select('user_id,day_of_week,is_active,start_time,end_time').in('user_id', personen.map((p) => p.id));
  if (meiner !== lauf) return;
  if (!error) {
    zeiten = new Map(personen.map((p) => [p.id, []]));
    for (const z of data || []) zeiten.get(z.user_id)?.push(z);
  }
  if (c.inhaber) await c.zeichneKalender();
  zeichneListe();
}

/** Aus dashboard.js nach jedem Laden der Sondertage. @param {any[]} liste */
export function sondertageGeladen(liste) { sondertage = liste; zeichneListe(); }

const offeneStandorte = () => ctx.standorte().filter((/** @type {any} */ b) => !b.archiviert_am);

function zeichneListe() {
  if (!ctx) return;
  const zeile = (/** @type {string} */ id, /** @type {string} */ name, unten = '', rot = false) => eintragHtml({ id, name, unten, rot, aktiv: id === gewaehlt });
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  const zu = [...gemeinsamGeschlossen(offeneStandorte())].map((i) => WOCHENTAG[Number(i)].slice(0, 2)).join(', ');
  el('hoursListe').innerHTML = personen.map((p) => {
    const s = zeiten ? wochenSatz(zeiten.get(p.id)) : { text: '', rot: false };
    return zeile(p.id, nameVon(p), s.text, s.rot);
  }).join('') + '<p class="ga-info ga-info--trenner">Für die ganze Praxis</p>'
    + (ctx.inhaber && ctx.enterprise && offeneStandorte().length ? zeile(OEFFNUNG, 'Öffnungstage', zu ? `Geschlossen: ${zu}` : 'Alle Tage geöffnet') : '')
    + (ctx.inhaber ? zeile(SONDERTAGE, 'Sondertage', sondertage ? naechsterSondertag(sondertage, heute) : '') : '')
    + zeile(RAEUME, 'Räume');
}

/** @param {string} id */
async function waehle(id) {
  gewaehlt = id;
  markiere(el('hoursListe'), id);
  const ansicht = /** @type {Record<string, string>} */ (ANSICHT)[id] || 'hoursWoche';
  for (const a of ['hoursWoche', ...Object.values(ANSICHT)]) el(a).hidden = a !== ansicht;
  grundlage = '';
  if (id === OEFFNUNG) zeichneOeffnungstage();
  else if (id === SONDERTAGE) await ctx.zeichneKalender();   // Kalender zeigt die Arbeitstage der zuletzt gewählten Person
  else if (id !== RAEUME) {
    el('hoursEmpSelect').value = id;
    const p = personen.find((x) => x.id === id);
    el('hoursName').textContent = p ? nameVon(p) : '';
    el('hoursGrid').innerHTML = '';
    await ladeWoche();
  }
}

// ── Woche einer Person ───────────────────────────────────────────────────

const eingaben = () => MO_BIS_SO.map((i) => ({
  day_of_week: i, start_time: `${el(`wh-start-${i}`).value}:00`, end_time: `${el(`wh-end-${i}`).value}:00`, is_active: el(`wh-active-${i}`).checked,
}));
const geaendert = () => !!grundlage && !!el('wh-start-1') && JSON.stringify(eingaben()) !== grundlage;

/** @param {Tag[]} [behalten]  noch nicht gespeicherte Eingaben, die ein Neuzeichnen (Pause) überleben */
async function ladeWoche(behalten) {
  const id = gewaehlt;
  const [h, b] = await Promise.all([ctx.supabase.from('working_hours').select('*').eq('user_id', id), ctx.supabase.from('breaks').select('*').eq('user_id', id)]);
  if (id !== gewaehlt) return;
  if (h.error || b.error) {
    el('hoursUnter').textContent = 'Die Arbeitszeiten konnten nicht geladen werden. Bitte Seite neu öffnen.';
    el('hoursUnter').classList.add('ga-rot'); el('hoursGrid').innerHTML = ''; el('hoursSaveBtn').disabled = true;
    return;
  }
  el('hoursSaveBtn').disabled = false;
  const gespeichert = !!h.data?.length;
  el('hoursUnter').classList.toggle('ga-rot', !gespeichert);
  el('hoursUnter').textContent = gespeichert ? wochenSatz(h.data).text : 'Noch nicht gespeichert, das ist nur ein Vorschlag. Bitte speichern, damit Kalender und Online-Buchung diese Zeiten kennen.';
  const von = (/** @type {number} */ i) => (behalten || h.data || []).find((/** @type {any} */ x) => x.day_of_week === i) || { start_time: '09:00:00', end_time: '17:00:00', is_active: i > 0 && i < 6 };
  el('hoursGrid').innerHTML = MO_BIS_SO.map((i) => tagHtml(i, von(i), (b.data || []).filter((/** @type {any} */ p) => p.day_of_week === i))).join('');
  if (!behalten) grundlage = JSON.stringify(eingaben());
}

/** @param {number} i @param {Tag} h @param {any[]} pausen */
function tagHtml(i, h, pausen) {
  const tag = WOCHENTAG[i];
  return `<div class="wz-tag${h.is_active ? '' : ' wz-frei'}" data-wz-tag="${i}">
    <label class="wz-name"><span class="toggle-switch"><input type="checkbox" id="wh-active-${i}"${h.is_active ? ' checked' : ''}><span class="toggle-slider"></span></span>${tag}</label>
    <span class="wz-leer">frei</span>
    <span class="wz-zeit"><input type="time" id="wh-start-${i}" value="${hhmm(h.start_time)}" aria-label="${tag} von"><span aria-hidden="true">bis</span><input type="time" id="wh-end-${i}" value="${hhmm(h.end_time)}" aria-label="${tag} bis"></span>
    <span class="wz-pausen">${[...pausen].sort((a, b) => a.start_time.localeCompare(b.start_time)).map((p) => `<span class="wz-pause">Pause ${hhmm(p.start_time)} bis ${hhmm(p.end_time)}<button type="button" data-wz-weg="${esc(p.id)}" aria-label="Pause ${hhmm(p.start_time)} am ${tag} entfernen">×</button></span>`).join('')}<button type="button" class="ga-link" data-wz-neu="${i}" aria-expanded="false" aria-controls="break-form-${i}">Pause hinzufügen</button></span>
    <span class="wz-form" id="break-form-${i}" hidden><input type="time" id="break-start-${i}" aria-label="Pause ${tag} von"><span aria-hidden="true">bis</span><input type="time" id="break-end-${i}" aria-label="Pause ${tag} bis"><button type="button" class="ga-btn" data-wz-ok="${i}">Übernehmen</button></span>
  </div>`;
}

async function speichere() {
  const id = gewaehlt, tage = eingaben(), stand = JSON.stringify(tage);
  const meldung = ctx.pruefe(tage, ctx.tage);   // gleiche Regel wie Team → Verfügbarkeit
  if (meldung) { ctx.showToast(meldung, 'error'); return; }
  const { error } = await ctx.supabase.from('working_hours').upsert(tage.map((t) => ({ user_id: id, ...t })), { onConflict: 'user_id,day_of_week' });
  if (error) { ctx.showToast('Die Arbeitszeiten konnten nicht gespeichert werden.', 'error'); return; }
  ctx.showToast('Arbeitszeiten gespeichert!');
  zeiten?.set(id, tage);
  zeichneListe();
  if (id !== gewaehlt) return;
  grundlage = stand;
  el('hoursUnter').classList.remove('ga-rot');
  el('hoursUnter').textContent = wochenSatz(tage).text;
}

/** @param {number} tag */
async function neuePause(tag) {
  const von = el(`break-start-${tag}`).value, bis = el(`break-end-${tag}`).value;
  if (!von || !bis) { ctx.showToast('Zeiten auswählen', 'error'); return; }
  if (von >= bis) { ctx.showToast('Ende muss nach Start liegen', 'error'); return; }
  const { error } = await ctx.supabase.from('breaks').insert({ user_id: gewaehlt, day_of_week: tag, start_time: `${von}:00`, end_time: `${bis}:00` });
  if (error) { ctx.showToast('Die Pause konnte nicht gespeichert werden.', 'error'); return; }
  await ladeWoche(eingaben());
}

// ── Öffnungstage der Standorte (closed_days) ─────────────────────────────

/** @type {string | null} 'all' oder Standort-ID */
let standortId = null;

function zeichneOeffnungstage() {
  const liste = offeneStandorte(), auswahl = el('hoursStandortSelect'), mehrere = liste.length > 1;
  if (!((mehrere && standortId === 'all') || liste.some((/** @type {any} */ b) => b.id === standortId))) {
    standortId = (liste.find((/** @type {any} */ b) => b.id === ctx.aktuellerStandort()) || liste[0])?.id || null;
  }
  auswahl.innerHTML = (mehrere ? '<option value="all">Alle Standorte</option>' : '')
    + liste.map((/** @type {any} */ b) => `<option value="${esc(b.id)}">${esc(b.business_name)}${b.is_default ? ' (Standard)' : ''}</option>`).join('');
  auswahl.value = standortId;
  auswahl.closest('.ga-feld').hidden = !mehrere;
  const zu = gemeinsamGeschlossen(standortId === 'all' ? liste : liste.filter((/** @type {any} */ b) => b.id === standortId));
  el('hoursStandortDays').innerHTML = MO_BIS_SO.map((i) => `<label class="wz-name"><span class="toggle-switch"><input type="checkbox" data-wz-offen="${i}"${zu.has(i) ? '' : ' checked'}><span class="toggle-slider"></span></span>${WOCHENTAG[i]}</label>`).join('');
}

/** Setzt den Tag an allen gewählten Standorten auf denselben Stand. @param {number} tag @param {boolean} offen */
async function setzeOeffnungstag(tag, offen) {
  const ziele = offeneStandorte().filter((/** @type {any} */ b) => standortId === 'all' || b.id === standortId);
  for (const b of ziele) {
    const neu = new Set((b.closed_days || []).map(Number));
    if (offen) neu.delete(tag); else neu.add(tag);
    const closed_days = [...neu].sort((x, y) => x - y);
    const { error } = await ctx.supabase.from('businesses').update({ closed_days }).eq('id', b.id);
    if (error) { console.error('[closed_days]', error); ctx.showToast('Der Öffnungstag konnte nicht gespeichert werden.', 'error'); zeichneOeffnungstage(); return; }
    b.closed_days = closed_days;
  }
  ctx.showToast('Öffnungstage aktualisiert');
  zeichneListe();
  await ctx.nachOeffnungstagen();
}

function verdrahten() {
  const huelle = el('hoursGeteilt');
  if (huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, {
    waehle: async (zeile) => {
      const id = zeile.dataset.gaId || '';
      if (id === gewaehlt) return true;
      if (geaendert() && !await ctx.frage({ title: 'Zeiten nicht gespeichert', message: 'Die geänderten Arbeitszeiten gehen verloren, wenn Sie wechseln.', confirmText: 'Verwerfen', cancelText: 'Zurück zu den Zeiten', variant: 'danger' })) return false;
      await waehle(id);
      return true;
    },
  });
  el('hoursSaveBtn').addEventListener('click', speichere);
  schuetzeBereich('hours', { geaendert: () => !el('hoursWoche').hidden && geaendert(), was: 'Die Änderung an den Arbeitszeiten', verworfen: () => { grundlage = ''; } });
  el('hoursStandortSelect').addEventListener('change', () => { standortId = el('hoursStandortSelect').value; zeichneOeffnungstage(); });
  el('hoursStandortDays').addEventListener('change', (/** @type {any} */ e) => { if (e.target.dataset.wzOffen) setzeOeffnungstag(Number(e.target.dataset.wzOffen), e.target.checked); });
  const raster = el('hoursGrid');
  raster.addEventListener('change', (/** @type {any} */ e) => { if (/^wh-active-/.test(e.target.id)) e.target.closest('.wz-tag').classList.toggle('wz-frei', !e.target.checked); });
  raster.addEventListener('click', async (/** @type {any} */ e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.wzNeu) {
      const form = el(`break-form-${b.dataset.wzNeu}`);
      form.hidden = !form.hidden; b.setAttribute('aria-expanded', String(!form.hidden));
      if (!form.hidden) form.querySelector('input').focus();
    } else if (b.dataset.wzOk) await neuePause(Number(b.dataset.wzOk));
    else if (b.dataset.wzWeg && await ctx.loesche(ctx.supabase.from('breaks').delete().eq('id', b.dataset.wzWeg))) await ladeWoche(eingaben());
  });
}
