/**
 * notizen-ansicht.js — Seite „Notizen": links die Patienten, rechts die Notizen einer Person.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Laden und Speichern der Notiz bleibt in
 * module/patient-notizen.js (an die Person gebunden, verspätete Antworten werden verworfen).
 *
 * Die Liste fragt nur ab, WANN eine Notiz geändert wurde, nie den Inhalt. Inhalte lädt erst ein Klick;
 * Pfeiltasten bewegen deshalb nur die Markierung des Fokus, sie öffnen niemanden.
 * Neu durch die Liste: Ein Klick auf die nächste Person läge direkt neben dem Textfeld — nicht gespeicherter
 * Text wird darum erst nach Rückfrage verworfen.
 */

'use strict';

import { ladeAlleSeiten } from './alle-seiten.js?v=20261214jz1';
import { alsBerlinDatum } from './berlin-datum.js';
import { datumDe } from './datum.js?v=20261001a';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { eintragHtml, markiere, mehrMenue, verdrahteListe, zeigePerson } from './geteilte-ansicht.js?v=20261223kd1';

/** @type {any} */
let ctx = null;
/** @type {any[]} */
let personen = [];
/** @type {Map<string, string> | null} lead_id → Änderungsdatum; null = unbekannt, dann steht nirgends „Keine Notiz" */
let stand = null;
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;
let suche = '', lauf = 0, fehler = false;

const el = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));
const gewaehlt = () => String(el('notesPatient').value || '');

/** Satz unter dem Namen. @param {string} id @param {Map<string, string> | null} wann */
export function satzVon(id, wann) {
  if (!wann) return '';
  const tag = alsBerlinDatum(wann.get(id));
  return tag ? `Geändert am ${datumDe(tag)}` : wann.has(id) ? 'Notiz vorhanden' : 'Keine Notiz';
}

/**
 * Seite öffnen: Liste laden, ggf. die übergebene Person zeigen.
 * @param {{ supabase: any, ownerId: string, bereich: (q: any) => any, name: (l: any) => string, geburtsdatum: (l: any) => string,
 *   passt: (l: any, q: string) => boolean, notizen: any, frage: (o: any) => Promise<boolean>, vorwahl?: string | null, zurDoku?: ((id: string) => unknown) | null }} c
 */
export async function oeffneNotizen(c) {
  ctx = c;
  verdrahten();
  mehr?.einsetzen(el('notesPatientWrap').querySelector('.ga-kopf'));
  const meiner = ++lauf, sitzung = c.notizen.invalidate();
  el('notesPatient').value = ''; el('notesPatientInput').value = ''; suche = ''; stand = null;
  zeigePerson(el('notesPatientWrap'), false);
  zeichneKopf(null);
  zeigeDokumentation(!c.vorwahl && location.hash === '#notizen/dokumentation');   // Sprung aus den Einstellungen
  if (!personen.length) el('notesPatientList').innerHTML = '<p class="ga-leer">Patienten werden geladen …</p>';
  // `bereich` (bizScope) ist Pflicht — sonst weicht die Liste von der Patientenliste ab.
  const { data, error } = await Promise.resolve(ladeAlleSeiten((von, bis) => c.bereich(c.supabase.from('leads')
    .select('id,title,first_name,last_name,metadata,phone,geburtsdatum').eq('owner_id', c.ownerId).order('title').order('id'), 'patients').range(von, bis)))
    .catch((/** @type {any} */ e) => ({ data: null, error: e }));
  if (meiner !== lauf || !c.notizen.isCurrent(sitzung)) return;
  fehler = !!error;
  personen = data || [];
  zeichneListe();
  const vor = c.vorwahl && personen.find((l) => l.id === c.vorwahl);
  if (vor && ctx.zurDoku) waehle(vor.id);
  else if (vor) {
    waehle(vor.id);
    zeigePerson(el('notesPatientWrap'), true);
    el('notesPatientList').querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' });
  }
  ladeStand(meiner);
}

/** Nur Person und Zeitpunkt, kein Inhalt. @param {number} meiner */
async function ladeStand(meiner) {
  const { data, error } = await Promise.resolve(ladeAlleSeiten((von, bis) => ctx.supabase.from('patient_notes').select('lead_id, updated_at').eq('owner_id', ctx.ownerId).order('id').range(von, bis)))
    .catch((/** @type {any} */ e) => ({ data: null, error: e }));
  if (meiner !== lauf || error || !data) return;
  stand = new Map(data.map((/** @type {any} */ n) => [n.lead_id, n.updated_at || '']));
  zeichneListe();
}

function zeichneListe() {
  const liste = el('notesPatientList'), q = suche.trim().toLowerCase();
  const treffer = q ? personen.filter((l) => ctx.passt(l, q)) : personen;
  /** @type {Map<string, number>} */
  const wieOft = new Map();
  for (const l of personen) wieOft.set(ctx.name(l), (wieOft.get(ctx.name(l)) || 0) + 1);
  liste.innerHTML = fehler ? fehlerHtml('Die Patienten konnten nicht geladen werden. Bitte Verbindung prüfen.')
    : treffer.map((l) => {
      const name = ctx.name(l), geboren = Number(wieOft.get(name)) > 1 && ctx.geburtsdatum(l) ? `geb. ${datumDe(ctx.geburtsdatum(l))}` : '';
      return eintragHtml({ id: l.id, name, unten: [geboren, satzVon(l.id, stand)].filter(Boolean).join(', '), aktiv: l.id === gewaehlt() });
    }).join('') || `<p class="ga-leer">${personen.length ? 'Niemand passt zur Suche.' : 'Noch keine Patienten.'}</p>`;
}

/** @param {any} l */
function zeichneKopf(l) {
  const titel = el('notizenPatientenTitel'), geboren = l && ctx.geburtsdatum(l);
  titel.hidden = el('notesUnter').hidden = !l;
  titel.textContent = l ? ctx.name(l) : '';
  el('notesUnter').textContent = !l ? '' : geboren ? `geboren ${datumDe(geboren)}` : 'Kein Geburtsdatum hinterlegt';
}

/** Praxisweite Formulare und Legende (nur Inhaber; sichtbar schaltet module/formular-editor.js). @param {boolean} auf */
function zeigeDokumentation(auf) {
  const bereich = el('notizenDokumentation'), an = auf && !bereich.hidden;
  el('notesDetail').hidden = an;
  el('notesDokuDetail').hidden = !an;
  if (!an) return;
  bereich.open = true;
  zeigePerson(el('notesPatientWrap'), true);
  bereich.querySelector('summary').focus();
}

/** @param {string} id */
function waehle(id) {
  const l = personen.find((p) => p.id === id);
  if (!l) return;
  // Logopädie: keine Sammelnotiz mehr, die Auswahl führt in die Zeitleiste „Dokumentation“ der Akte (S11).
  if (ctx.zurDoku) { ctx.zurDoku(id); return false; }
  zeigeDokumentation(false);
  el('notesPatient').value = id;
  markiere(el('notesPatientList'), id);
  zeichneKopf(l);
  el('notesBericht').open = false;
  ctx.notizen.load(id);
}

/** Nach dem Speichern: Zeile links nachziehen. */
export function notizGespeichert() {
  if (!stand || !gewaehlt()) return;
  stand.set(gewaehlt(), new Date().toISOString());
  zeichneListe();
}

function verdrahten() {
  const huelle = el('notesPatientWrap');
  if (huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, {
    waehle: async (zeile, tastatur) => {
      const id = zeile.dataset.gaId || '';
      if (tastatur) return false;
      if (id === gewaehlt() && ctx.notizen.ready(id)) { zeigeDokumentation(false); return true; }
      if (ctx.notizen.geaendert() && !await ctx.frage({ title: 'Notiz nicht gespeichert', message: 'Der geänderte Text geht verloren, wenn Sie die Person wechseln.', confirmText: 'Verwerfen', cancelText: 'Zurück zur Notiz', variant: 'danger' })) return false;
      return waehle(id) !== false;
    },
  });
  mehr = mehrMenue('notizenMehr', () => (el('notizenDokumentation').hidden ? [] : [{ text: 'Formulare und Legende', tun: () => zeigeDokumentation(true) }]));
  el('notesDokuZu').addEventListener('click', () => { zeigeDokumentation(false); zeigePerson(huelle, false); });
  el('notesPatientInput').addEventListener('input', () => { suche = el('notesPatientInput').value; zeichneListe(); });
  huelle.addEventListener('click', (/** @type {Event} */ e) => {
    if (/** @type {HTMLElement} */ (e.target).closest('[data-hw-aktion="neu-laden"]')) oeffneNotizen({ ...ctx, vorwahl: null });
  });
}
