/**
 * leistungen-ansicht.js — Seite „Leistungen": links eigene und GKV-Leistungen, rechts eine davon.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Laden, Katalog-Abgleich, Formulare und
 * Speichern bleiben in dashboard.js; das Formular öffnet rechts an derselben Stelle wie die Angaben.
 *
 * Bewusst eine eigene Datei: `leistungen-liste.js` hängt über `anfrage-anliegen.js` an der öffentlichen
 * Buchungsseite, eine neue Cache-Nummer dort zöge eine Kette über die Patientenseite.
 */

'use strict';

import { kostentraegerTyp, istOhneKasse } from './leistungen-liste.js?v=20261228zm';
import { verdrahteStart, zeigeFilter, zeigeStart, zurStartHtml } from './start-ansicht.js?v=20261228zm';
import { pruefLagen, SRV_LAGEN } from './leistungen-lagen.js?v=20261228zm';
import { esc, eintragHtml, knoepfeHtml, markiere, mehrMenue, paareHtml, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';

const ART = /** @type {Record<string, string>} */ ({ gkv: 'GKV', privat: 'Privat', selbstzahler: 'Selbstzahler', bg: 'BG', intern: 'Intern' });
const KATALOG = 'katalog:';   // Zeile einer GKV-Position, die (noch) nicht eingerichtet ist

/** @typedef {{ id: string, name: string, art: string, l: any, k: any, dauern: Array<{ min: number | string, preis: any }> }} Zeile */

/** Aktive Dauern mit Preis; `price_config.durations` ist die Quelle, sonst der Altbestand. @param {any} l */
export function dauernVon(l) {
  const cfg = l?.price_config?.durations;
  if (cfg) return Object.entries(cfg).filter(([, v]) => v?.active).map(([k, v]) => ({ min: parseInt(k, 10), preis: v.price })).sort((a, b) => a.min - b.min);
  return l?.duration_minutes || l?.price != null ? [{ min: l.duration_minutes || 0, preis: l.price }] : [];
}

/**
 * Alle Zeilen der Liste: eigene Leistungen, danach GKV — auch Katalogpositionen, die noch fehlen,
 * und GKV-Leistungen, deren Nummer nicht im Katalog steht (die standen vorher nirgends).
 * @param {any[]} leistungen @param {any[]} katalog @returns {{ eigene: Zeile[], gkv: Zeile[] }}
 */
export function zeilenVon(leistungen, katalog) {
  const zeile = (/** @type {any} */ l) => ({ id: String(l.id), name: l.title || 'Ohne Namen', art: kostentraegerTyp(l), l, k: katalog.find((x) => x.code === l.gkv_position_nr) || null, dauern: dauernVon(l) });
  const nachName = (/** @type {Zeile} */ a, /** @type {Zeile} */ b) => a.name.localeCompare(b.name, 'de');
  const alle = leistungen.map(zeile);
  const fehlend = katalog.filter((k) => !leistungen.some((l) => l.gkv_position_nr === k.code))
    .map((k) => ({ id: KATALOG + k.code, name: k.title, art: 'gkv', l: null, k, dauern: [] }));
  return { eigene: alle.filter((z) => z.art !== 'gkv').sort(nachName), gkv: [...alle.filter((z) => z.art === 'gkv'), ...fehlend].sort(nachName) };
}

/** Passt die Zeile zur Suche? Auch die Abrechnungsart zählt („BG", „Selbstzahler"). @param {Zeile} z @param {string} q */
export function passt(z, q) {
  return [z.name, z.l?.code || z.k?.kuerzel, z.l?.gkv_position_nr || z.k?.code, ART[z.art]].some((f) => String(f || '').toLowerCase().includes(q));
}

/** @type {any} */
let ctx = null;
/** @type {Zeile[]} */
let zeilen = [];
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;
let gewaehlt = '', suche = '', filter = '';
/** @type {{ form: any, neu: boolean, vorher: string } | null} */
let offen = null;

const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const aktuell = () => zeilen.find((z) => z.id === gewaehlt);

/** @param {Zeile} z @returns {[string, string, boolean]} rechts, unten, rot */
function satz(z) {
  const code = z.l?.gkv_position_nr || z.k?.code;
  if (!z.l) return [ctx.formatEur(z.k.price), `${code}, nicht eingerichtet`, false];
  const preise = z.dauern.map((d) => d.preis).filter((p) => p != null && p !== '').map(Number);
  const kleinster = preise.length ? Math.min(...preise) : null;
  const rechts = kleinster == null ? '' : `${new Set(preise).size > 1 ? 'ab ' : ''}${ctx.formatEur(kleinster)}`;
  if (!z.dauern.length) return [rechts, 'Keine Dauer aktiv', true];
  const zeit = z.k?.duration_label && z.dauern.length === 1 ? z.k.duration_label : z.dauern.map((d) => d.min).filter(Boolean).join(', ');
  return [rechts, [z.art === 'gkv' ? code : ART[z.art], zeit && `${zeit} Min`].filter(Boolean).join(', '), false];
}

/**
 * Liste und Angaben zeichnen (nach jedem Laden).
 * @param {{ leistungen: any[], katalog: any[], team: any[], formatEur: (v: any) => string, neu: () => void, bearbeiteGkv: (code: string) => void,
 *   bearbeite: (id: string) => void, loesche: (id: string) => void, frage: (o: any) => Promise<boolean> }} c
 */
export function zeichneLeistungen(c) {
  ctx = c;
  if (!el('leistungenGeteilt')) return;
  verdrahten();
  const { eigene, gkv } = zeilenVon(c.leistungen, c.katalog);
  zeilen = [...eigene, ...gkv];
  if (offen?.form.hidden) { if (offen.neu) zeigePerson(el('leistungenGeteilt'), false); offen = null; }   // gespeichert
  if (!aktuell()) gewaehlt = '';
  const q = suche.trim().toLowerCase();
  if (filter && !zeilen.some((z) => pruefLagen(z.l).includes(filter))) filter = '';   // die letzte ist erledigt
  const inLage = (/** @type {Zeile} */ z) => !filter || !!q || pruefLagen(z.l).includes(filter);
  zeigeFilter(el('leistungenGeteilt'), filter && !q ? SRV_LAGEN[filter].titel : '', zeilen.filter(inLage).length);
  const html = (/** @type {Zeile[]} */ liste) => liste.filter((z) => inLage(z) && (!q || passt(z, q))).map((z) => {
    const [rechts, unten, rot] = satz(z);
    return eintragHtml({ id: z.id, name: z.name, rechts, unten, rot, aktiv: z.id === gewaehlt });
  }).join('');
  const eigeneHtml = html(eigene), gkvHtml = html(gkv);
  el('servicesGrid').innerHTML = eigeneHtml || (q || filter ? '' : '<p class="ga-info">Noch keine eigenen Leistungen.</p>');
  el('gkvCatalogSection').innerHTML = gkvHtml;
  el('privatSrvDivider').hidden = !gkvHtml;
  el('leistungenLeer').hidden = !q || !!eigeneHtml || !!gkvHtml;
  zeichneAngaben();
}

/** Anzahlen, solange keine Leistung gewählt und kein Formular offen ist. */
function zeichneStart() {
  const eigene = zeilen.filter((z) => z.l), gkv = zeilen.filter((z) => z.art === 'gkv' && z.k);
  zeigeStart(el('leistungenGeteilt'), {
    titel: 'Leistungen', unter: !eigene.length ? 'Aus den Leistungen entstehen Termine, Online-Anfragen und Rechnungen.' : eigene.length === 1 ? '1 eingerichtet' : `${eigene.length} eingerichtet`,
    zeilen: eigene.length ? Object.entries(SRV_LAGEN).map(([k, s]) => ({ schluessel: k, titel: s.titel, text: s.text, rot: s.rot, zahl: eigene.filter((z) => pruefLagen(z.l).includes(k)).length })) : [],
    fakten: gkv.length ? [['GKV-Leistungen', `${gkv.filter((z) => z.l).length} von ${gkv.length} eingerichtet`]] : [],
    aktiv: filter, ruhig: 'Alle Leistungen haben Dauer und Preis.', aktion: { akt: 'neu', text: 'Neue Leistung' },
  });
}

function zeichneAngaben() {
  const ziel = el('leistungDetail'), z = aktuell();
  if (!z) { ziel.innerHTML = ''; if (offen && !offen.form.hidden) zeigeStart(el('leistungenGeteilt'), null); else zeichneStart(); return; }
  zeigeStart(el('leistungenGeteilt'), null);
  const { l, k } = z, code = l?.gkv_position_nr || k?.code, namen = (l?.employee_services || [])
    .map((/** @type {any} */ e) => ctx.team.find((/** @type {any} */ m) => m.id === e.employee_id)).filter(Boolean).map((/** @type {any} */ m) => m.business_name || m.email?.split('@')[0]);
  const zeit = k ? (k.duration == null ? null : `${k.duration_label || k.duration} Min${k.therapiezeit ? `, davon ${k.therapiezeit} Min am Patienten` : ''}`) : null;
  const preis = k && z.art === 'gkv' ? `${ctx.formatEur(l ? parseFloat(l.price || k.price) : k.price)}${k.price_min === k.price_max ? ', bundesweit gleich' : ''}` : null;
  const eigen = z.art === 'gkv' && k ? null : z.dauern.map((d) => `${d.min || '–'} Min${d.preis != null && d.preis !== '' ? `, ${ctx.formatEur(d.preis)}` : ''}`).join('\n') || 'Keine Dauer aktiv';
  ziel.innerHTML = `${zurStartHtml()}${zurueckHtml('Leistungen')}<h2>${esc(z.name)}</h2><p class="ga-unter">${esc([ART[z.art], code && !istOhneKasse(z.art) && `Position ${code}`, l?.code || k?.kuerzel].filter(Boolean).join(', '))}</p>`
    + paareHtml([
      ['Dauer', zeit], ['Vergütung', preis], ['Dauer und Preis', eigen, eigen === 'Keine Dauer aktiv'],
      ['Mitarbeiter', l ? namen.join(', ') || 'Alle' : null],
      ['Raum braucht', (l?.raum_ausstattung || []).join(', ')],
      ['Online-Anfrage', l?.online_buchbar === false ? 'Wird nicht angezeigt' : null],
      ['Beschreibung', l?.description],
      ['Farbe im Kalender', l?.color ? { html: `<span class="srv-farbpunkt" style="background:${esc(l.color)}" role="img" aria-label="${esc(l.color)}"></span>` } : null],
      ['Regel', k?.hinweis],   // Höchstmengen und Ausschlüsse gelten auch nach dem Einrichten
    ])
    + knoepfeHtml({ haupt: { akt: 'bearbeiten', text: l ? 'Bearbeiten' : 'Einrichten' } });
  if (l && z.art !== 'gkv') mehr?.einsetzen(ziel);
}

/**
 * Formular rechts öffnen (die Angaben blendet geteilte-ansicht.css aus, solange es offen ist).
 * @param {HTMLElement} form
 */
export function zeigeFormular(form) {
  for (const f of [el('gkvServiceForm'), el('addServiceForm')]) f.hidden = f !== form;
  const neu = form.id === 'addServiceForm' && form.dataset.mode === 'add';
  offen = { form, neu, vorher: '' };
  zeigeStart(el('leistungenGeteilt'), null);
  zeigePerson(el('leistungenGeteilt'), true);
  el('leistungenGeteilt').querySelector('.ga-rechts').scrollTo(0, 0);
  offen.vorher = werte(form);
}

/** Eingaben als Vergleichswert; nachgeladene Raumfelder zählen nicht. @param {any} form */
const werte = (form) => JSON.stringify([...form.querySelectorAll('input[id], select, textarea, .srv-dur-card input, .emp-checkbox-item input')].map((i) => (i.type === 'checkbox' ? i.checked : i.value)));

/** Formular schließen; geänderte Eingaben nur nach Rückfrage verwerfen. @returns {Promise<boolean>} */
async function schliesse() {
  if (!offen || offen.form.hidden) return true;
  if (werte(offen.form) !== offen.vorher && !await ctx.frage({ title: 'Leistung nicht gespeichert', message: 'Die Eingaben gehen verloren.', confirmText: 'Verwerfen', cancelText: 'Zurück zum Formular', variant: 'danger' })) return false;
  offen.form.hidden = true;
  if (offen.neu) zeigePerson(el('leistungenGeteilt'), false);
  offen = null;
  zeichneAngaben();
  return true;
}

function verdrahten() {
  const huelle = el('leistungenGeteilt');
  if (huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, {
    waehle: async (zeile) => {
      if (!await schliesse()) return false;
      gewaehlt = zeile.dataset.gaId || '';
      markiere(huelle, gewaehlt);
      zeichneAngaben();
      return true;
    },
    zurueck: async () => { if (offen && !offen.form.hidden) await schliesse(); else zeigePerson(huelle, false); },
  });
  verdrahteStart(huelle, { panel: 'services', tun: { neu: () => ctx.neu() },
    filtere: (k) => { filter = k; suche = ''; el('leistungenSuche').value = ''; zeichneLeistungen(ctx); },
    zurStart: async (ausMenue) => {
      if (ausMenue ? offen && !offen.form.hidden : !await schliesse()) return false;
      gewaehlt = ''; filter = '';
      if (ctx) zeichneLeistungen(ctx);
      return true;
    } });
  mehr = mehrMenue('leistungenMehr', () => [{ text: 'Löschen', tun: () => ctx.loesche(gewaehlt) }]);
  huelle.addEventListener('click', (/** @type {Event} */ e) => {
    const z = aktuell();
    if (!z || !(/** @type {HTMLElement} */ (e.target)).closest('[data-ga-akt="bearbeiten"]')) return;
    // Das GKV-Formular findet die Leistung über die Position, also nur die erste mit dieser Nummer.
    const erste = !z.l || ctx.leistungen.find((/** @type {any} */ x) => x.gkv_position_nr === z.k?.code) === z.l;
    if (z.art === 'gkv' && z.k && erste) ctx.bearbeiteGkv(z.k.code); else ctx.bearbeite(z.id);
  });
  el('leistungenSuche').addEventListener('input', () => { suche = el('leistungenSuche').value; zeichneLeistungen(ctx); });
  el('panelServicesNeuBtn').addEventListener('click', async () => { if (await schliesse()) ctx.neu(); });
  for (const id of ['gkvFormCancel', 'srvCancelBtn']) el(id).addEventListener('click', schliesse);
}
