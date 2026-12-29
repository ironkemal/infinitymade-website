/**
 * vorlagen-ansicht.js — Seite „Dokument-Vorlagen": links die Vorlagen, rechts Vorschau und Knöpfe.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Formular, große Vorschau und das Ändern
 * direkt im Dokument bleiben in dashboard.js; hier stehen Liste, Vorschau, Kopieren und „Als Standard".
 */

'use strict';

import { verdrahteStart, zeigeFilter, zeigeStart, zurStartHtml } from './start-ansicht.js?v=20261228zm';
import { esc, eintragHtml, knoepfeHtml, markiere, mehrMenue, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { logoContent } from './vorlagen-logo.js?v=20261227s11';

/** @typedef {{ id: string, name: string, vorlage_type: string, is_default: boolean, content_json?: any }} Vorlage */

/** @type {any} */
let ctx = null;
/** @type {Vorlage[]} */
let vorlagen = [];
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;
let gewaehlt = '', lauf = 0, filter = '';

const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));

/** Reihenfolge der Standardtypen, danach nach Namen. @param {Vorlage[]} liste @param {string[]} typen */
export function sortiere(liste, typen) {
  const rang = (/** @type {Vorlage} */ v) => { const i = typen.indexOf(v.vorlage_type); return i < 0 ? typen.length : i; };
  return [...liste].sort((a, b) => rang(a) - rang(b) || Number(b.is_default) - Number(a.is_default) || a.name.localeCompare(b.name, 'de'));
}

/** Vorlagen, deren Art keinen Standard hat; dort nimmt der Druck eine beliebige Fassung. @param {Vorlage[]} liste */
export const ohneStandard = (liste) => liste.filter((v) => !liste.some((x) => x.vorlage_type === v.vorlage_type && x.is_default));

/** Graue Zeile: Art nur, wenn der Name sie nicht schon sagt. @param {Vorlage} v @param {Record<string, string>} namen */
export function satzVon(v, namen) {
  const art = namen[v.vorlage_type] || v.vorlage_type;
  return [art === v.name ? '' : art, v.is_default ? 'Standard' : 'Weitere Fassung'].filter(Boolean).join(', ');
}

/**
 * Seite öffnen bzw. nach einer Änderung auffrischen; die Auswahl bleibt.
 * @param {{ supabase: any, ownerId: string, typen: string[], namen: Record<string, string>, ergaenze: (typen: string[]) => Promise<unknown>,
 *   dokumentHtml: (v: Vorlage) => string, neu: () => void, bearbeite: (id: string) => void, ansicht: (id: string, liste: Vorlage[]) => void,
 *   loesche: (id: string) => void, showToast: (t: string, art?: string) => void, sektor?: string }} c
 */
export async function oeffneVorlagen(c) {
  ctx = c;
  verdrahten();
  const meiner = ++lauf;
  const lade = () => c.supabase.from('document_vorlagen').select('*').eq('owner_id', c.ownerId).order('created_at', { ascending: true });
  let { data, error } = await lade();
  // Neue Konten bekommen alle Standardvorlagen, ältere die inzwischen dazugekommenen.
  const fehlend = error ? [] : c.typen.filter((t) => !(data || []).some((/** @type {Vorlage} */ v) => v.vorlage_type === t));
  if (fehlend.length && meiner === lauf) { await c.ergaenze(fehlend); ({ data, error } = await lade()); }
  if (meiner !== lauf) return;
  if (error) { vorlagen = []; el('vorlagenPanelGrid').innerHTML = fehlerHtml('Die Vorlagen konnten nicht geladen werden. Bitte Verbindung prüfen.'); zeigeStart(el('vorlagenGeteilt'), { titel: 'Dokument-Vorlagen', unter: 'Nicht geladen' }); el('vorlagenDetail').innerHTML = ''; return; }
  vorlagen = sortiere(data || [], c.typen).map((v) => ({ ...v, content_json: logoContent(v.vorlage_type, v.content_json, c.sektor) }));
  if (!vorlagen.some((v) => v.id === gewaehlt)) { gewaehlt = ''; zeigePerson(el('vorlagenGeteilt'), false); }
  zeichneListe();
  zeichneDetail();
}

function zeichneListe() {
  const c = ctx, offen = ohneStandard(vorlagen);
  if (!offen.length) filter = '';
  zeigeFilter(el('vorlagenGeteilt'), filter ? 'Ohne Standardvorlage' : '', offen.length);
  el('vorlagenPanelGrid').innerHTML = (filter ? offen : vorlagen).map((v) => eintragHtml({ id: v.id, name: v.name, unten: satzVon(v, c.namen), aktiv: v.id === gewaehlt })).join('')
    || '<p class="ga-leer">Noch keine Vorlagen.</p>';
}

/** Anzahlen, solange keine Vorlage gewählt ist. */
function zeichneStart() {
  const n = vorlagen.length, offen = ohneStandard(vorlagen);
  zeigeStart(el('vorlagenGeteilt'), {
    titel: 'Dokument-Vorlagen', unter: 'Links eine Vorlage wählen: Vorschau und Bearbeiten stehen dann hier.',
    zeilen: n ? [{ schluessel: 'standard', titel: 'Ohne Standardvorlage', text: 'Unter „Mehr“ als Standard setzen', zahl: offen.length }] : [],
    fakten: n ? [['Vorlagen', n], ['Dokumentarten', new Set(vorlagen.map((v) => v.vorlage_type)).size]] : [],
    aktiv: filter, ruhig: 'Jede Dokumentart hat eine Standardvorlage.', aktion: { akt: 'neu', text: 'Neue Vorlage' },
    hinweis: 'Bankdaten, Logo und Steuerangaben kommen aus Ihrem Profil und gelten für alle Vorlagen.',
  });
}

function zeichneDetail() {
  const ziel = el('vorlagenDetail'), v = vorlagen.find((x) => x.id === gewaehlt);
  ziel.hidden = !v;
  if (!v) { ziel.innerHTML = ''; zeichneStart(); return; }
  zeigeStart(el('vorlagenGeteilt'), null);
  ziel.innerHTML = zurStartHtml() + zurueckHtml('Vorlagen') + `<h2>${esc(v.name)}</h2><p class="ga-unter ga-abstand">${esc(satzVon(v, ctx.namen))}</p>`
    + knoepfeHtml({ haupt: { akt: 'bearbeiten', text: 'Bearbeiten' }, neben: [{ akt: 'dokument', text: 'Im Dokument ändern' }, { akt: 'kopieren', text: 'Kopieren' }] })
    + '<div class="va-vorschau" data-ga-akt="gross"><iframe title="Vorschau der Vorlage" tabindex="-1"></iframe></div>'
    + '<p class="ga-block-text">Beispiel. Der Druck kann abweichen: Bankdaten, Logo und Steuerangaben kommen aus Ihrem Profil.</p>';
  mehr?.einsetzen(ziel);
  ziel.querySelector('iframe').srcdoc = ctx.dokumentHtml(v);
  passeVorschauAn();
}

/** A4 (595 × 842) auf die Breite der Spalte. */
function passeVorschauAn() {
  const rahmen = /** @type {HTMLElement | null} */ (document.querySelector('.va-vorschau'));
  if (rahmen?.clientWidth) rahmen.style.setProperty('--va-mass', String((rahmen.clientWidth - 2 * parseFloat(getComputedStyle(rahmen).paddingLeft)) / 595));
}

/** @param {Vorlage} v */
async function kopiere(v) {
  const { data, error } = await ctx.supabase.from('document_vorlagen')
    .insert({ owner_id: ctx.ownerId, name: `${v.name} (1)`, vorlage_type: v.vorlage_type, is_default: false, content_json: v.content_json || {} }).select('id').single();
  if (error) { ctx.showToast('Die Vorlage konnte nicht kopiert werden.', 'error'); return; }
  ctx.showToast('Vorlage kopiert', 'success');
  gewaehlt = data?.id || gewaehlt;
  await oeffneVorlagen(ctx);
}

/**
 * Je Art gibt es höchstens einen Standard (Index uniq_default_vorlage), darum erst lösen, dann setzen.
 * Scheitert das Setzen, bekommt die bisherige Vorlage ihren Haken zurück.
 * @param {Vorlage} v @param {{ supabase: any, ownerId: string }} c @returns {Promise<boolean>}
 */
export async function setzeStandard(v, { supabase, ownerId }) {
  const tabelle = () => supabase.from('document_vorlagen');
  const geloest = await tabelle().update({ is_default: false }).eq('owner_id', ownerId).eq('vorlage_type', v.vorlage_type).eq('is_default', true).select('id');
  if (geloest.error) return false;
  const { error } = await tabelle().update({ is_default: true }).eq('id', v.id);
  if (!error) return true;
  const vorher = geloest.data?.[0]?.id;
  if (vorher) await tabelle().update({ is_default: true }).eq('id', vorher);
  return false;
}

function verdrahten() {
  const huelle = el('vorlagenGeteilt');
  if (huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, { waehle: (zeile) => { gewaehlt = zeile.dataset.gaId || ''; markiere(el('vorlagenPanelGrid'), gewaehlt); zeichneDetail(); requestAnimationFrame(passeVorschauAn); } });
  verdrahteStart(huelle, { panel: 'vorlagen', tun: { neu: () => ctx.neu() },
    filtere: (k) => { filter = k; zeichneListe(); zeichneDetail(); },
    zurStart: () => { gewaehlt = ''; filter = ''; if (vorlagen.length) { zeichneListe(); zeichneDetail(); } } });
  const v = () => /** @type {Vorlage} */ (vorlagen.find((x) => x.id === gewaehlt));
  mehr = mehrMenue('vorlagenMehr', () => [
    ...(v()?.is_default ? [] : [{ text: 'Als Standard setzen', tun: async () => {
      const ok = await setzeStandard(v(), ctx);
      ctx.showToast(ok ? 'Als Standard gesetzt' : 'Der Standard konnte nicht geändert werden.', ok ? 'success' : 'error');
      await oeffneVorlagen(ctx);
    } }]),
    { text: 'Große Vorschau', tun: () => ctx.ansicht(gewaehlt, vorlagen) },
    { text: 'Löschen', tun: () => ctx.loesche(gewaehlt) },
  ]);
  el('vorlagenPanelNewBtn').addEventListener('click', () => ctx.neu());
  window.addEventListener('resize', passeVorschauAn);
  huelle.addEventListener('click', (/** @type {Event} */ e) => {
    const ziel = /** @type {HTMLElement} */ (e.target);
    if (ziel.closest('[data-hw-aktion="neu-laden"]')) { oeffneVorlagen(ctx); return; }
    const akt = /** @type {HTMLElement | null} */ (ziel.closest('[data-ga-akt]'))?.dataset.gaAkt;
    if (akt === 'bearbeiten') ctx.bearbeite(gewaehlt);
    else if (akt === 'gross') ctx.ansicht(gewaehlt, vorlagen);
    else if (akt === 'dokument') { ctx.ansicht(gewaehlt, vorlagen); el('vorlagenAnsichtAnpassenBtn').click(); }
    else if (akt === 'kopieren') kopiere(v());
  });
}
