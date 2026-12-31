/**
 * behandlungsdoku.js — Behandlungsdokumentation: Zeitleiste in der Akte, Karte im Termin-Panel, Eintrags- und Abschlussfenster.
 *
 * Warum (24.12.2026): Im Vergleich mit einem Mitbewerber fehlte genau das, was Behandelnde zwischen zwei Patienten brauchen —
 * „Was war beim letzten Mal?“ ohne Sucherei und „schnell etwas dazuschreiben“ ohne Umweg über den Sitzungsabschluss.
 * Daten, Regeln und Speichern: behandlungsdoku-daten.js. Für Physio, Ergo und Logo; die Podologie dokumentiert im
 * Fußbefund und in der Tagesdokumentation und behält ihre Notizen.
 *
 * Eigene Fenster (Klassen aus dashboard.css), damit dashboard.html und dashboard.js nicht wachsen. Kein Schließen per Klick
 * daneben (Kundenwunsch); ✕, „Abbrechen“ und Esc fragen, sobald etwas eingetippt ist.
 * Erste Verwendung: dashboard.js (Patientenakte, Termin-Panel, handleTerminStarten).
 */
'use strict';

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import {
  KATEGORIEN, MAX_TEXT, WIRKUNG_OPTIONEN, darfAendern, dokuTabelleDa, ergoVerlaufStatus, filtere, formatiereErgoNotiz, formatiereLogoNotiz, heuteBerlin, kurzfassung, ladeDoku, leistungVorschlagFuerTermin, massnahmenAusNotiz, mitLeerenTerminen, speichereEintrag, stornoAbfrage,
} from './behandlungsdoku-daten.js?v=20261231k3';
import { alsBerlinDatum } from './berlin-datum.js';
import { alsVorlage, kategorienImText, leisteHtml, textHtml, verdrahteAbschnitte } from './doku-abschnitte.js?v=20261231k3';
import { aufnahmeHtml, ladeAufnahme } from './doku-aufnahme.js?v=20261231k';
import { verdrahteNotizDiktat } from './diktat.js?v=20261231k2';
import { fokusHinein } from './fokus-falle.js?v=20261225bt4';
import { aendereMitGrund } from './loeschen-geprueft.js?v=20261229e13';
import { escapeHtml, formatiereGroesse, ladeDateiHoch, oeffneDatei, pruefeDatei } from './patient-dokumente.js?v=20261231k3';
import { emit } from './signal.js?v=20260813';
import { darfVerwerfen } from './verwerfen-schutz.js?v=20261229e13';
import { analyseHtml, ladeAnalyseStand, leseAnalyse } from './ergo-analyse.js?v=20261231e';
import { baueBlankoAbschlussBlock, findeErgoBlankoRx, ladeBlankoLeistungen, verdrahteBlankoAbschluss } from './ergo-blanko-behandlung.js?v=20261231e';

/** @typedef {import('./behandlungsdoku-daten.js').Eintrag} Eintrag */
/** @typedef {import('./behandlungsdoku-daten.js').Gruppe} Gruppe */
/**
 * @typedef {{ supabase: any, getOwnerId: () => string, userId: () => string|null, getBusinessId: () => string|null,
 *   showToast: (text: string, art?: string) => void, frage: any, frageGrund: any, darf: () => boolean, sektor?: () => string, profil?: () => any }} Ctx
 */

const GRUPPEN_JE_SEITE = 30;
/** Eintrag neu, korrigiert oder storniert: „Dokumentation offen“ (Startseite, Überblick) zieht sofort nach. */
const meldeAenderung = () => emit('behandlungsnotizen:changed');
const LADEFEHLER = 'Dokumentation konnte nicht geladen werden.';
const LEER = 'Noch nichts dokumentiert. Einträge entstehen beim Abschließen einer Sitzung oder über „+ Eintrag“.';

const tag = (/** @type {string|null|undefined} */ datum) => String(datum || '').split('-').reverse().join('.');
const tagVon = (/** @type {string|null} */ iso) => tag(iso ? alsBerlinDatum(iso) : '');
const uhr = (/** @type {string} */ iso) => new Date(iso).toLocaleTimeString('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit' });
const wochentag = (/** @type {string} */ datum) => (datum ? new Date(`${datum}T12:00:00Z`).toLocaleDateString('de-DE', { timeZone: 'UTC', weekday: 'long' }) : '');
const katName = (/** @type {string} */ k) => /** @type {Record<string, string>} */ (KATEGORIEN)[k] || k;

/* ── Zeichnen ─────────────────────────────────────────────────────────────── */

/**
 * Ein Eintrag als HTML. Alles aus der Datenbank läuft durch escapeHtml.
 * @param {Eintrag} e
 * @param {{ namen: Record<string, string>, datum: string, aendern?: boolean, knapp?: boolean, zusatz?: string }} o  zusatz: Hinweis neben der Kategorie
 */
export function eintragHtml(e, { namen, datum, aendern = false, knapp = false, zusatz = '' }) {
  const wer = (/** @type {string|null} */ id) => escapeHtml((id && namen[id]) || 'unbekannt');
  const meta = [];
  if (e.alt) meta.push(fb('Sitzungsnotiz (früher erfasst, ohne Verfasser)'));
  else {
    meta.push(wer(e.verfasser));
    if (alsBerlinDatum(e.angelegt) !== datum) meta.push(`nachgetragen am ${tagVon(e.angelegt)}`);
    if (e.geaendertAm) meta.push(`korrigiert am ${tagVon(e.geaendertAm)}${e.geaendertVon !== e.verfasser ? ` von ${wer(e.geaendertVon)}` : ''}`);
  }
  const id = escapeHtml(e.eintragId);
  const kopf = knapp || e.kategorie !== 'behandlung' || e.wichtig || !!zusatz;
  const anhaenge = knapp ? (e.anhaenge.length ? `<span class="doku-meta">${e.anhaenge.length === 1 ? '1 Anhang' : `${e.anhaenge.length} Anhänge`}</span>` : '')
    : e.anhaenge.map((d) => `<button type="button" class="btn-ghost btn-sm doku-anhang" data-doku="anhang" data-id="${escapeHtml(d.id)}">${d.mime_type === 'application/pdf' ? 'PDF' : 'Foto'}: ${escapeHtml(d.dateiname)}</button>`).join('');
  const frueher = !knapp && e.fassungen.length
    ? `<details class="doku-frueher"><summary>Frühere Fassungen (${e.fassungen.length})</summary>${e.fassungen.map((f) => `
        <div class="doku-fassung"><span class="doku-meta">${tagVon(f.am)}, ${uhr(f.am)} Uhr · ${wer(f.von)} · ${escapeHtml(katName(f.kategorie))}</span><p class="doku-text">${escapeHtml(f.text)}</p></div>`).join('')}</details>` : '';
  const knoepfe = aendern ? `<span class="doku-aktionen"><button type="button" class="btn-ghost btn-sm" data-doku="korrigieren" data-id="${id}">Korrigieren</button><button type="button" class="btn-ghost btn-sm" data-doku="stornieren" data-id="${id}">Stornieren</button></span>` : '';
  return `<article class="doku-eintrag${e.wichtig && !e.storno ? ' ist-wichtig' : ''}${e.storno ? ' ist-storniert' : ''}">
    ${kopf ? `<div class="doku-zeile">${knapp || e.kategorie !== 'behandlung' ? `<span class="doku-kat">${escapeHtml(katName(e.kategorie))}</span>` : ''}${e.wichtig ? '<span class="doku-kat doku-kat-wichtig">Wichtig</span>' : ''}${zusatz ? `<span class="doku-meta">${escapeHtml(zusatz)}</span>` : ''}${knapp ? `<span class="doku-meta">${tag(datum) || 'ohne Datum'}</span><span class="doku-meta">${meta.join(' · ')}</span>` : ''}</div>` : ''}
    ${knapp ? `<p class="doku-text">${escapeHtml(e.text)}</p>` : textHtml(e.text)}
    ${e.storno ? `<p class="doku-meta doku-storno">storniert am ${tagVon(e.storno.am)} von ${wer(e.storno.von)} · Grund: ${escapeHtml(e.storno.grund)}</p>` : ''}
    ${anhaenge}${frueher}${knapp ? '' : `<div class="doku-fuss"><span class="doku-meta">${meta.join(' · ')}</span>${knoepfe}</div>`}</article>`;
}

/** Filterknöpfe: nur, was es bei diesem Patienten auch gibt. @param {Gruppe[]} gruppen */
export function filterAuswahl(gruppen) {
  const alle = gruppen.flatMap((g) => g.eintraege);
  const wahl = [
    ...(alle.some((e) => e.wichtig && !e.storno) ? [['wichtig', 'Wichtig']] : []),
    ...Object.entries(KATEGORIEN).filter(([k]) => alle.some((e) => e.kategorie === k || kategorienImText(e.text).has(k))),
    ...(alle.some((e) => e.anhaenge.length) ? [['anhang', 'Mit Anhang']] : []),
  ];
  return wahl.length > 1 ? [['alle', 'Alle'], ...wahl] : [];
}

/* ── Zeitleiste in der Akte ───────────────────────────────────────────────── */

/** @type {{ leadId: string|null, daten: Awaited<ReturnType<typeof ladeDoku>>|null, aufnahme: Awaited<ReturnType<typeof ladeAufnahme>>|null, filter: string, suche: string, grenze: number, lauf: number }} */
const akte = { leadId: null, daten: null, aufnahme: null, filter: 'alle', suche: '', grenze: GRUPPEN_JE_SEITE, lauf: 0 };

/** Von der Aufnahme an abwärts lesen (Vorgabe) oder das Neueste zuerst. Gilt bis zum Neuladen: Dieses Modul legt nichts im Browser ab. */
let neuesteZuerst = false;

/** @typedef {Gruppe & { ausfall?: boolean, befund?: string }} Punkt */

/** Kopf eines Termins. @param {Punkt} g @param {string} heute @param {string} rechts */
const punktKopf = (g, heute, rechts = '') => `<div class="doku-punkt-kopf"><h4><span class="doku-tag">${tag(g.datum)}</span><span class="doku-wochentag"> ${wochentag(g.datum)}${g.datum === heute ? ', heute' : ''}</span><span class="doku-titel"> · ${escapeHtml(g.titel)}</span></h4>${rechts}</div>`;

/**
 * Ablauf als HTML. Mehrere Termine ohne Eintrag hintereinander werden eine Zeile, damit Lücken nicht den Verlauf zudecken.
 * @param {Punkt[]} punkte
 * @param {{ namen: Record<string, string>, wer: { userId: string|null, ownerId: string|null }, heute: string }} o
 */
export function ablaufHtml(punkte, { namen, wer, heute }) {
  const dazu = (/** @type {Punkt} */ g, /** @type {string} */ text, klasse = '') => (g.bookingId ? `<button type="button" class="btn-ghost btn-sm ${klasse}" data-doku="neu" data-id="${escapeHtml(g.bookingId)}" aria-label="${text} zum ${tag(g.datum)}">${text}</button>` : '');
  const leer = (/** @type {Punkt} */ g) => `<section class="doku-gruppe ist-leer">${punktKopf(g, heute, g.ausfall ? '<span class="doku-meta">Nicht erschienen</span>' : `<span class="doku-meta">Noch nicht dokumentiert</span>${dazu(g, 'Nachtragen')}`)}</section>`;
  const offen = (/** @type {Punkt|undefined} */ g) => !!g && !g.eintraege.length && !g.befund && !g.ausfall;
  const teile = [];
  for (let i = 0; i < punkte.length; i++) {
    const g = punkte[i];
    if (g.befund) {
      teile.push(`<section class="doku-gruppe ist-befund">${punktKopf(g, heute, '<button type="button" class="btn-ghost btn-sm" data-doku="reiter" data-id="befund">Öffnen</button>')}<p class="doku-text">${escapeHtml(g.befund)}</p></section>`);
    } else if (g.eintraege.length) {
      teile.push(`<section class="doku-gruppe${g.datum === heute ? ' ist-heute' : ''}">${punktKopf(g, heute, dazu(g, '+ Ergänzen', 'doku-ergaenzen'))}
        ${g.eintraege.map((e) => eintragHtml(e, { namen, datum: g.datum, aendern: darfAendern(e, wer) })).join('')}</section>`);
    } else {
      let bis = i;
      while (offen(g) && offen(punkte[bis + 1])) bis++;
      const reihe = punkte.slice(i, bis + 1);
      teile.push(reihe.length > 3 ? `<details class="doku-gruppe ist-leer doku-luecke"><summary>${reihe.length} Termine ohne Dokumentation</summary>${reihe.map(leer).join('')}</details>` : reihe.map(leer).join(''));
      i = bis;
    }
  }
  return teile.join('');
}

/** @param {HTMLElement} host @param {Ctx} ctx */
function zeichneListe(host, ctx) {
  const liste = host.querySelector('[data-doku-liste]');
  const { daten } = akte;
  if (!liste || !daten) return;
  // Beim Suchen und Filtern zählen nur Einträge; sonst gehören auch leere Termine und spätere Befunde in den Ablauf.
  const alles = akte.filter === 'alle' && !akte.suche.trim();
  /** @type {Punkt[]} */
  const punkte = !alles ? filtere(daten.gruppen, akte) : [...mitLeerenTerminen(daten),
    ...(akte.aufnahme?.punkte || []).map((p) => ({ schluessel: `befund:${p.datum}:${p.titel}`, datum: p.datum, beginn: null, titel: p.titel, bookingId: null, eintraege: [], befund: p.text }))]
    .sort((a, b) => b.datum.localeCompare(a.datum) || String(b.beginn || '').localeCompare(String(a.beginn || '')));
  const wer = { userId: ctx.userId(), ownerId: ctx.getOwnerId() }, neu = neuesteZuerst;
  const sichtbar = punkte.slice(0, akte.grenze);
  if (!neu) sichtbar.reverse();
  const mehr = punkte.length > akte.grenze ? '<button type="button" class="btn-ghost doku-mehr" data-doku="mehr">Ältere Einträge anzeigen</button>' : '';
  const html = ablaufHtml(sichtbar, { namen: daten.namen, wer, heute: heuteBerlin() });
  const kopf = host.querySelector('[data-doku-aufnahme]');
  if (kopf) kopf.innerHTML = alles ? aufnahmeHtml(akte.aufnahme) : '';
  liste.innerHTML = punkte.length ? (neu ? html + mehr : mehr + html)
    : `<div class="pd-empty">${daten.gruppen.length ? 'Kein Eintrag passt zu Filter oder Suche.' : fb(LEER)}</div>`;
  host.querySelectorAll('[data-doku="filter"]').forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset.id === akte.filter)));
}

/** @param {HTMLElement} host @param {Ctx} ctx */
function zeichneAkte(host, ctx) {
  const daten = akte.daten;
  if (!daten) return;
  const wahl = filterAuswahl(daten.gruppen);
  if (!wahl.some(([k]) => k === akte.filter)) akte.filter = 'alle';
  host.innerHTML = `
    <div class="doku-kopf"><button type="button" class="btn-primary" data-doku="neu">+ Eintrag</button>
      ${daten.gruppen.length ? `<input type="search" class="form-input" data-doku-suche placeholder="In der Dokumentation suchen" aria-label="In der Dokumentation suchen" value="${escapeHtml(akte.suche)}">` : ''}<button type="button" class="btn-ghost" data-doku="reihenfolge">${neuesteZuerst ? 'Älteste zuerst' : 'Neueste zuerst'}</button></div>
    ${wahl.length ? `<div class="doku-filter" role="group" aria-label="Einträge filtern">${wahl.map(([k, l]) => `<button type="button" class="doku-chip" data-doku="filter" data-id="${k}">${escapeHtml(l)}</button>`).join('')}</div>` : ''}
    ${daten.anhangFehler ? '<p class="doku-meta">Fotos und PDFs konnten nicht geladen werden.</p>' : ''}
    <div data-doku-aufnahme></div>
    <div data-doku-liste></div>`;
  zeichneListe(host, ctx);
}

/** Alte Sammelnotizen darunter: zugeklappt, sobald die Zeitleiste steht; sonst offen wie früher. @param {boolean} zeitleiste */
function stelleAltnotizen(zeitleiste) {
  const alt = /** @type {HTMLDetailsElement|null} */ (document.getElementById('pdNotesAlt'));
  if (!alt) return;
  alt.open = !zeitleiste;
  const kopf = alt.querySelector('summary');
  if (kopf) kopf.hidden = !zeitleiste;
}

/** @param {Ctx} ctx @param {string|null} leadId */
async function ladeAkte(ctx, leadId) {
  const host = document.getElementById('pdDokuHost');
  if (!host || !leadId) return;
  if (akte.leadId !== leadId) Object.assign(akte, { leadId, daten: null, aufnahme: null, filter: 'alle', suche: '', grenze: GRUPPEN_JE_SEITE });
  const lauf = ++akte.lauf;
  host.hidden = false;
  if (!akte.daten) host.innerHTML = '<div class="pd-loading"><div class="spinner-sm"></div></div>';
  const [daten, aufnahme] = await Promise.all([
    ladeDoku(ctx.supabase, { ownerId: ctx.getOwnerId(), leadId }),
    ladeAufnahme(ctx.supabase, { ownerId: ctx.getOwnerId(), leadId, sektor: ctx.sektor?.(), profil: ctx.profil?.() }),
  ]);
  if (lauf !== akte.lauf) return;   // inzwischen ein anderer Patient
  stelleAltnotizen(daten.verfuegbar);
  if (!daten.verfuegbar) { host.hidden = true; host.innerHTML = ''; return; }
  if (daten.fehler) {
    akte.daten = null;
    host.innerHTML = `<div class="pd-empty">${LADEFEHLER}<br><button type="button" class="btn-ghost" data-doku="laden">Erneut versuchen</button></div>`;
    return;
  }
  akte.daten = daten;
  akte.aufnahme = aufnahme;
  zeichneAkte(host, ctx);
}

/** @param {string} eintragId */
const findeEintrag = (eintragId) => akte.daten?.gruppen.flatMap((g) => g.eintraege).find((e) => e.eintragId === eintragId) || null;

/** @param {Ctx} ctx @param {any} anhang */
async function zeigeAnhang(ctx, anhang) {
  try { await oeffneDatei(ctx.supabase, anhang.storage_path); }
  catch { ctx.showToast('Die Datei konnte nicht geöffnet werden. Bitte erneut versuchen.', 'error'); }
}

/**
 * Reiter „Dokumentation“ der Akte verdrahten (einmal, beim Start). Geladen wird erst beim Klick auf den Reiter.
 * @param {Ctx & { getLeadId: () => string|null, aktiv: () => boolean }} ctx  aktiv: Fachbereich mit Zeitleiste (nicht Podologie)
 */
export function verdrahteBehandlungsdoku(ctx) {
  const reiter = document.querySelector('.pd-tab[data-tab="notes"]');
  const host = document.getElementById('pdDokuHost');
  if (!reiter || !host) return;
  const lade = () => ladeAkte(ctx, ctx.getLeadId());
  reiter.addEventListener('click', () => {
    if (ctx.aktiv() && ctx.darf()) return lade();
    host.hidden = true; host.innerHTML = ''; stelleAltnotizen(false);
  });
  host.addEventListener('input', (e) => {
    const feld = /** @type {HTMLInputElement} */ (e.target);
    if (!feld.matches('[data-doku-suche]')) return;
    akte.suche = feld.value; akte.grenze = GRUPPEN_JE_SEITE;
    zeichneListe(host, ctx);
  });
  host.addEventListener('click', async (e) => {
    const knopf = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-doku]'));
    if (!knopf) return;
    const { doku, id = '' } = knopf.dataset;
    if (doku === 'laden') return lade();
    if (doku === 'mehr') { akte.grenze += GRUPPEN_JE_SEITE; return zeichneListe(host, ctx); }
    if (doku === 'filter') { akte.filter = id; akte.grenze = GRUPPEN_JE_SEITE; return zeichneListe(host, ctx); }
    if (doku === 'reiter') { /** @type {HTMLElement|null} */ (document.querySelector(`.pd-tab[data-tab="${CSS.escape(id)}"]`))?.click(); return; }
    if (doku === 'reihenfolge') { neuesteZuerst = !neuesteZuerst; zeichneAkte(host, ctx); /** @type {HTMLElement|null} */ (host.querySelector('[data-doku="reihenfolge"]'))?.focus(); return; }
    const leadId = akte.leadId, termine = akte.daten?.termine || [];
    if (!leadId) return;
    if (doku === 'neu') return oeffneEintrag(ctx, { leadId, termine, bookingId: id || laufenderTermin(termine), nachher: lade });
    if (doku === 'anhang') {
      const anhang = akte.daten?.gruppen.flatMap((g) => g.eintraege).flatMap((x) => x.anhaenge).find((d) => d.id === id);
      return anhang && zeigeAnhang(ctx, anhang);
    }
    const eintrag = findeEintrag(id);
    if (!eintrag) return;
    if (doku === 'korrigieren') return oeffneEintrag(ctx, { leadId, termine, basis: eintrag, nachher: lade });
    if (doku === 'stornieren' && await aendereMitGrund({
      frageGrund: ctx.frageGrund, titel: 'Eintrag stornieren', showToast: ctx.showToast, erfolg: 'Eintrag storniert.',
      text: 'Der Eintrag wird durchgestrichen und bleibt in der Akte sichtbar. Bitte den Grund angeben, z. B. „falscher Patient“.',
      abfrage: stornoAbfrage(ctx.supabase, eintrag),
    })) { meldeAenderung(); return lade(); }
  });
}

/** Heutiger, schon begonnener Termin als Vorgabe. Mehrere: der zuletzt begonnene. @param {any[]} termine */
export function laufenderTermin(termine) {
  const heute = heuteBerlin();
  return termine.find((t) => t.status !== 'no_show' && alsBerlinDatum(t.start_time) === heute && Date.parse(t.start_time) <= Date.now())?.id || null;
}

/* ── Karte im Termin-Panel ────────────────────────────────────────────────── */

let kartenLauf = 0;

/**
 * „Was war beim letzten Mal?“ — Wichtiges zuerst, dann die zwei neuesten Einträge.
 * @param {Ctx} ctx
 * @param {{ karte: HTMLElement, inhalt: HTMLElement, leadId: string, booking: any, zeichneAlt: () => void, aufAlle: () => void }} o
 *   zeichneAlt: bisherige Notizen-Karte (Tabelle fehlt, Podologie oder kein Recht)
 */
export async function zeichneDokuKarte(ctx, { karte, inhalt, leadId, booking, zeichneAlt, aufAlle }) {
  const lauf = ++kartenLauf;
  const titel = document.getElementById('bkPatNotesTitel');
  const beschrifte = (/** @type {string} */ t) => { if (titel) titel.textContent = t; karte.classList.toggle('ist-doku', t === 'Dokumentation'); };
  if (!ctx.darf()) { beschrifte('Notizen'); zeichneAlt(); return; }
  beschrifte('Dokumentation');
  inhalt.innerHTML = '<span class="doku-meta">Wird geladen …</span>';
  karte.hidden = false;
  const neu = () => zeichneDokuKarte(ctx, { karte, inhalt, leadId, booking, zeichneAlt, aufAlle });
  const daten = await ladeDoku(ctx.supabase, { ownerId: ctx.getOwnerId(), leadId });
  if (lauf !== kartenLauf) return;
  if (!daten.verfuegbar) { beschrifte('Notizen'); zeichneAlt(); return; }
  if (daten.fehler) {
    inhalt.innerHTML = `<span>${LADEFEHLER}</span><button type="button" class="btn-ghost btn-sm" data-doku="laden">Erneut versuchen</button>`;
  } else {
    const { wichtig, letzte, gesamt } = kurzfassung(daten.gruppen);
    inhalt.innerHTML = `${[...wichtig, ...letzte].map((e) => eintragHtml(e, { namen: daten.namen, datum: e.datum, knapp: true })).join('') || '<span class="doku-meta">Noch nichts dokumentiert.</span>'}
      <span class="doku-aktionen"><button type="button" class="btn-primary btn-sm" data-doku="neu">+ Eintrag</button><button type="button" class="btn-ghost btn-sm" data-doku="alle">${gesamt ? `Alle anzeigen (${gesamt})` : 'Akte öffnen'}</button></span>`;
  }
  inhalt.onclick = (e) => {
    const doku = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-doku]'))?.dataset.doku;
    if (doku === 'laden') neu();
    else if (doku === 'alle') aufAlle();
    else if (doku === 'neu') {
      const passt = booking?.id && booking.status !== 'cancelled' && alsBerlinDatum(booking.start_time) <= heuteBerlin();
      const termine = passt && !daten.termine.some((t) => t.id === booking.id) ? [booking, ...daten.termine] : daten.termine;
      oeffneEintrag(ctx, { leadId, termine, bookingId: passt ? booking.id : laufenderTermin(termine), nachher: neu });
    }
  };
}

/* ── Fenster ──────────────────────────────────────────────────────────────── */

/** Aufnahme oder Umschrift läuft: Speichern und Schließen dürfen das Gesprochene nicht still verlieren. @param {HTMLElement} ov */
const diktatLaeuft = (ov) => !!ov.querySelector('.diktat-btn.is-recording, .diktat-btn.is-processing');
const DIKTAT_LAEUFT = 'Das Diktat läuft noch. Bitte beenden Sie es und prüfen Sie den Text.';

/** Mikrofon aus, Mikrofon- und KI-Knopf weg, keine Zuhörer übrig. @param {HTMLElement} ov */
function loeseDiktat(ov) {
  ov.querySelectorAll('textarea').forEach((/** @type {any} */ f) => { f._diktatController?.dispose(); f._notizKi?.dispose(); });
}

/**
 * @param {{ titel: string, inhalt: string, fuss: string, was: string, geaendert: () => boolean, frage: any, zu?: () => void }} o
 */
function baueFenster({ titel, inhalt, fuss, was, geaendert, frage, zu }) {
  const ov = document.createElement('div');
  ov.className = 'modal-overlay';
  ov.id = 'dokuFenster';
  ov.innerHTML = `<div class="modal doku-fenster"><div class="modal-header"><span class="modal-title">${escapeHtml(titel)}</span><button type="button" class="modal-close" data-zu aria-label="Schließen">✕</button></div>
    <div class="modal-body">${inhalt}<p class="doku-fehler" data-fehler role="alert" hidden></p></div>
    <div class="modal-footer"><button type="button" class="btn-ghost" data-zu>Abbrechen</button>${fuss}</div></div>`;
  let gesperrt = false, fragt = false;
  /** @type {any[]} */
  let vonUnsGesperrt = [];   // was schon vorher gesperrt war (z. B. Mikrofon fehlt), bleibt es danach auch
  const schliesse = () => { document.removeEventListener('keydown', taste); loeseDiktat(ov); ov.hidden = true; ov.remove(); zu?.(); };
  const versuche = async () => {
    if (gesperrt || fragt) return;
    fragt = true;
    try { if (!(geaendert() || diktatLaeuft(ov)) || await darfVerwerfen(frage, was)) schliesse(); } finally { fragt = false; }
  };
  const taste = (/** @type {KeyboardEvent} */ e) => { if (e.key === 'Escape' && !fragt) { e.preventDefault(); versuche(); } };
  document.addEventListener('keydown', taste);
  ov.querySelectorAll('[data-zu]').forEach((b) => b.addEventListener('click', versuche));
  document.body.appendChild(ov);
  fokusHinein(ov);
  return {
    ov, schliesse,
    fehler: (/** @type {string} */ text) => { const f = /** @type {HTMLElement} */ (ov.querySelector('[data-fehler]')); f.textContent = text; f.hidden = !text; if (text) f.scrollIntoView?.({ block: 'nearest' }); },
    sperre: (/** @type {boolean} */ an) => {
      gesperrt = an;
      if (an) vonUnsGesperrt = [...ov.querySelectorAll('button, textarea, select, input')].filter((/** @type {any} */ b) => !b.disabled);
      vonUnsGesperrt.forEach((b) => { b.disabled = an; });
    },
  };
}

/** @param {any} t */
const terminText = (t) => `${tagVon(t.start_time)}, ${uhr(t.start_time)} Uhr${t.services?.title ? ` · ${t.services.title}` : ''}`;

/**
 * Neuer Eintrag oder Korrektur. Der Text bleibt bei jedem Fehler stehen; Anhänge werden erst nach dem Eintrag hochgeladen
 * und lassen sich einzeln wiederholen.
 * @param {Ctx} ctx
 * @param {{ leadId: string, termine: any[], bookingId?: string|null, basis?: Eintrag|null, nachher: () => any }} o
 */
export function oeffneEintrag(ctx, { leadId, termine, bookingId = null, basis = null, nachher }) {
  if (document.getElementById('dokuFenster')) return;
  const heute = heuteBerlin();
  const id = crypto.randomUUID();
  /** @type {File[]} */
  let dateien = [];
  let notizId = '';   // gesetzt, sobald der Eintrag steht und nur noch Anhänge fehlen
  const start = { text: basis?.text || '', kategorie: basis?.kategorie || 'behandlung', wichtig: !!basis?.wichtig };
  const { ov, schliesse, fehler, sperre } = baueFenster({
    titel: basis ? 'Eintrag korrigieren' : 'Neuer Eintrag', was: 'Der Eintrag', frage: ctx.frage,
    inhalt: `${basis ? '<p class="doku-meta">Die bisherige Fassung bleibt erhalten und ist weiter einsehbar.</p>' : `
        <div class="doku-felder"><label>Termin<select class="form-input" data-termin>${termine.map((t) => `<option value="${escapeHtml(t.id)}"${t.id === bookingId ? ' selected' : ''}>${escapeHtml(terminText(t))}</option>`).join('')}<option value=""${bookingId ? '' : ' selected'}>Ohne Termin</option></select></label>
        <label data-datumfeld>Datum<input type="date" class="form-input" data-datum max="${heute}" value="${heute}"></label></div>`}
      <div class="doku-textfeld"><label for="dokuEintragText">Eintrag</label>${leisteHtml()}<textarea id="dokuEintragText" class="form-input" data-text rows="6" maxlength="${MAX_TEXT}" placeholder="Was wurde gemacht, wie hat der Patient reagiert?">${escapeHtml(start.text)}</textarea></div>
      <details class="doku-kategorie"${start.kategorie === 'behandlung' ? '' : ' open'}><summary>Ganzer Eintrag als Befund, Absprache … ablegen</summary>
        <fieldset class="doku-filter"><legend>Kategorie</legend>${Object.entries(KATEGORIEN).map(([k, l]) => `<label class="doku-chip"><input type="radio" name="dokuKategorie" value="${k}"${k === start.kategorie ? ' checked' : ''}>${l}</label>`).join('')}</fieldset></details>
      <label class="doku-haken"><input type="checkbox" data-wichtig${start.wichtig ? ' checked' : ''}> Als wichtig markieren</label>
      <label class="doku-datei">Foto oder PDF anhängen<input type="file" data-datei multiple accept=".pdf,.png,.jpg,.jpeg,.webp,application/pdf,image/png,image/jpeg,image/webp"></label>
      <ul class="doku-dateien" data-dateien></ul>`,
    fuss: `<button type="button" class="btn-primary" data-speichern>${basis ? 'Korrektur speichern' : 'Speichern'}</button>`,
    geaendert: () => dateien.length > 0 || (!notizId && textAnders()),
    zu: () => { if (notizId) nachher(); },
  });
  const feld = (/** @type {string} */ s) => /** @type {any} */ (ov.querySelector(s));
  const stand = () => ({ text: feld('[data-text]').value, kategorie: feld('[name="dokuKategorie"]:checked').value, wichtig: feld('[data-wichtig]').checked });
  const textAnders = () => { const s = stand(); return s.text.trim() !== start.text.trim() || s.kategorie !== start.kategorie || s.wichtig !== start.wichtig; };
  const zeigeDatum = () => { if (feld('[data-datumfeld]')) feld('[data-datumfeld]').hidden = !!feld('[data-termin]').value; };
  const zeigeDateien = () => {
    feld('[data-dateien]').innerHTML = dateien.map((d, i) => `<li>${escapeHtml(d.name)} (${formatiereGroesse(d.size)}) <button type="button" class="btn-ghost btn-sm" data-weg="${i}">Entfernen</button></li>`).join('');
  };
  verdrahteAbschnitte(feld('[data-text]'), ov);
  verdrahteNotizDiktat('dokuEintragText', () => String(leadId || ''));
  zeigeDatum();
  feld('[data-termin]')?.addEventListener('change', zeigeDatum);
  feld('[data-datei]').addEventListener('change', (/** @type {any} */ e) => {
    const abgelehnt = [];
    for (const d of e.target.files) {
      const p = pruefeDatei(d);
      if (p.ok) dateien.push(d); else abgelehnt.push(`${d.name}: ${p.fehler}`);
    }
    e.target.value = '';
    fehler(abgelehnt.join(' '));
    zeigeDateien();
  });
  feld('[data-dateien]').addEventListener('click', (/** @type {any} */ e) => {
    const i = e.target.closest('[data-weg]')?.dataset.weg;
    if (i !== undefined) { dateien.splice(Number(i), 1); zeigeDateien(); }
  });
  feld('[data-speichern]').addEventListener('click', async () => {
    fehler('');
    if (diktatLaeuft(ov)) { fehler(DIKTAT_LAEUFT); return; }
    const s = stand(), ownerId = ctx.getOwnerId(), termin = feld('[data-termin]')?.value || null;
    sperre(true);
    try {
      if (!notizId) {
        if (basis && !textAnders()) {
          if (!dateien.length) { fehler('Es wurde nichts geändert.'); return; }
          notizId = basis.id;   // nur ein Anhang dazu: keine neue Fassung mit gleichem Text
        } else {
          const datum = basis ? basis.datum : feld('[data-datum]').value || heute;
          const r = await speichereEintrag(ctx.supabase, { ...s, id, ownerId, leadId, businessId: ctx.getBusinessId(), bookingId: termin, datum, basis });
          if (!r.ok) { fehler(r.error); return; }
          notizId = id;
          meldeAenderung();
        }
      }
      const offen = [];
      for (const datei of dateien) {
        try {
          await ladeDateiHoch({ supabase: ctx.supabase, ownerId, leadId, datei, kategorie: datei.type === 'application/pdf' ? 'sonstiges' : 'foto', userId: ctx.userId(), notizId });
        } catch { offen.push(datei); }
      }
      dateien = offen;
      if (offen.length) {
        zeigeDateien();
        fehler(`Der Eintrag ist gespeichert, aber ${offen.length === 1 ? 'eine Datei wurde' : `${offen.length} Dateien wurden`} nicht hochgeladen. Bitte erneut versuchen.`);
        feld('[data-speichern]').textContent = 'Anhang erneut hochladen';
        return;
      }
      ctx.showToast(basis ? 'Korrektur gespeichert.' : 'Eintrag gespeichert.');
      schliesse();
    } finally {
      sperre(false);
      // Der Eintrag steht schon: Nur noch die Anhänge sind offen.
      if (notizId) {
        loeseDiktat(ov);
        ov.querySelectorAll('[data-text], [data-termin], [data-datum], [data-wichtig], [name="dokuKategorie"]').forEach((f) => { /** @type {any} */ (f).disabled = true; });
      }
    }
  });
  setTimeout(() => feld('[data-text]')?.focus(), 50);
}

/** Neuester Behandlungseintrag eines anderen Termins, als Vorlage beim Abschließen. @param {Gruppe[]} gruppen @param {string} bookingId */
export function letzterEintrag(gruppen, bookingId) {
  for (const g of gruppen) {
    if (g.bookingId === bookingId) continue;
    const e = [...g.eintraege].reverse().find((x) => !x.storno && x.kategorie === 'behandlung');
    if (e) return { datum: g.datum, text: e.text };
  }
  return null;
}

/**
 * Erkennt Logopädie-Termine nach E51: Bereich der verknüpften Verordnung (`stimme`) vor Praxis-Sektor (`logopaedie`).
 * @param {any} booking
 * @param {string|null|undefined} sektor
 */
export function terminIstLogo(booking, sektor) {
  const bereiche = (booking?.prescription_sessions || [])
    .map((/** @type {any} */ s) => s?.prescriptions?.therapie_bereich)
    .filter(Boolean);
  if (bereiche.length) return bereiche.some((/** @type {string} */ b) => b === 'stimme');
  return sektor === 'logopaedie';
}

/**
 * Erkennt Ergotherapie-Termine: Bereich der verknüpften Verordnung (`ergo`) vor Praxis-Sektor (`ergotherapie`).
 * @param {any} booking
 * @param {string|null|undefined} sektor
 */
export function terminIstErgo(booking, sektor) {
  const bereiche = (booking?.prescription_sessions || [])
    .map((/** @type {any} */ s) => s?.prescriptions?.therapie_bereich)
    .filter(Boolean);
  if (bereiche.length) return bereiche.some((/** @type {string} */ b) => b === 'ergo');
  return sektor === 'ergotherapie';
}

let abschlussWirdGeoeffnet = false;

/**
 * „Sitzung abschließen“ mit mehrzeiligem Dokumentationsfeld. Bei Logopädie und Ergotherapie (und aktiver 0190 + Recht „Notizen“)
 * fachspezifische Verlaufsfelder; Wirkung wird nie vom Vortermin vorbelegt.
 * Bleibt bei jedem Fehler offen, damit kein Text verloren geht.
 * @param {Ctx} ctx
 * @param {{ booking: any, apiBase: string, findeLead: () => Promise<string|null> }} o
 * @returns {Promise<{ prescriptionIds: string[], notiz: string } | null>}  null = abgebrochen
 */
export async function schliesseSitzungAb(ctx, { booking, apiBase, findeLead }) {
  if (document.getElementById('dokuFenster') || abschlussWirdGeoeffnet) return null;
  const mitNotiz = ctx.darf();
  const istLogo = mitNotiz && terminIstLogo(booking, ctx.sektor?.());
  const istErgo = mitNotiz && !istLogo && terminIstErgo(booking, ctx.sektor?.());
  const blankoRx = findeErgoBlankoRx(booking);
  let logoModus = false;
  let ergoModus = false;
  let blankoStand = { verfuegbar: true, spalteFehlt: false, sitzungen: /** @type {any[] | null} */ ([]) };
  /** @type {any} */ let analyse = null;
  if (istLogo || istErgo || blankoRx || terminIstErgo(booking, ctx.sektor?.())) {
    abschlussWirdGeoeffnet = true;
    try {
      const [da, bl, an] = await Promise.all([
        (istLogo || istErgo) ? dokuTabelleDa(ctx.supabase, ctx.getOwnerId()) : Promise.resolve(false),
        blankoRx ? ladeBlankoLeistungen(ctx.supabase, blankoRx.id) : Promise.resolve(blankoStand),
        ladeAnalyseStand({ supabase: ctx.supabase, apiBase, bookingId: booking.id, istErgo: !!blankoRx || terminIstErgo(booking, ctx.sektor?.()) }),
      ]);
      analyse = an;
      logoModus = istLogo && da;
      ergoModus = istErgo && da;
      blankoStand = bl;
    } finally { abschlussWirdGeoeffnet = false; }
  }
  if (document.getElementById('dokuFenster')) return null;

  const blankoHtml = blankoRx
    ? baueBlankoAbschlussBlock({ rx: blankoRx, sitzungen: blankoStand.sitzungen, spalteFehlt: blankoStand.spalteFehlt, bookingId: booking.id })
    : '';

  const strukturModus = logoModus || ergoModus;
  const leistungStart = ergoModus ? leistungVorschlagFuerTermin(booking) : '';
  let speichert = false;
  let geschlossen = false;

  const logoInhalt = `
    <label>Maßnahmen (optional)<textarea class="form-input" data-text rows="4" maxlength="${MAX_TEXT}" placeholder="Welche Übungen oder Maßnahmen wurden durchgeführt?"></textarea></label>
    <fieldset class="doku-filter doku-wirkung"><legend>Wirkung (optional)</legend>${WIRKUNG_OPTIONEN.map(([k, l]) => `<label class="doku-chip"><input type="radio" name="dokuWirkung" value="${k}">${escapeHtml(l)}</label>`).join('')}</fieldset>
    <label>Ergänzung zur Wirkung (optional)<input type="text" class="form-input" data-wirkung-text maxlength="500" placeholder="Kurze Beobachtung zur Wirkung"></label>
    <label>Besonderheiten (optional)<textarea class="form-input" data-besonderheit rows="2" maxlength="${MAX_TEXT}" placeholder="${fb('z. B. Tagesform, Hinweise für die nächste Sitzung')}"></textarea><span class="doku-meta doku-feld-hinweis">Nur Behandlungsrelevantes, möglichst ohne Namen Dritter. Erscheint nicht im Arztbericht, gehört aber zur Akte.</span></label>
    <label>Übung für zu Hause (optional)<textarea class="form-input" data-eigenuebung rows="2" maxlength="${MAX_TEXT}" placeholder="Welche Übung wurde mitgegeben?"></textarea></label>
    <p class="doku-meta doku-hinweis-leer" data-doku-leer-hinweis>Ohne Eintrag unter Maßnahmen oder Wirkung fehlt die Dokumentation noch und erscheint unter „Dokumentation offen“. Abschließen bleibt möglich.</p>
    <div data-letzter hidden></div>`;

  const ergoInhalt = `
    <label>Erbrachte Leistung<textarea class="form-input" data-text rows="3" maxlength="${MAX_TEXT}" placeholder="Welche Leistung wurde erbracht?">${escapeHtml(leistungStart)}</textarea></label>
    <fieldset class="doku-filter doku-wirkung"><legend>Wirkung</legend>${WIRKUNG_OPTIONEN.map(([k, l]) => `<label class="doku-chip"><input type="radio" name="dokuWirkung" value="${k}">${escapeHtml(l)}</label>`).join('')}</fieldset>
    <div class="doku-textfeld"><label for="dokuErgoWirkung">Wirkung auf Schädigung, Aktivität/Teilhabe und Umfeld</label><textarea id="dokuErgoWirkung" class="form-input" data-wirkung-text rows="2" maxlength="1000" placeholder="Kurze Beobachtung zur therapeutischen Wirkung"></textarea></div>
    <label>Besonderheiten (optional)<textarea class="form-input" data-besonderheit rows="2" maxlength="${MAX_TEXT}" placeholder="z. B. Tagesform, Schmerz, Abbruch"></textarea><span class="doku-meta doku-feld-hinweis">Nur Behandlungsrelevantes, möglichst ohne Namen Dritter. Erscheint nicht im Arztbericht, gehört aber zur Akte.</span></label>
    <label>Gespräch mit dem Umfeld (optional)<textarea class="form-input" data-umfeld rows="2" maxlength="${MAX_TEXT}" placeholder="z. B. Eltern, Angehörige, Kita, Schule, Pflege"></textarea><span class="doku-meta doku-feld-hinweis">Nur Behandlungsrelevantes, möglichst ohne Namen Dritter. Erscheint nicht im Arztbericht, gehört aber zur Akte.</span></label>
    <label>Eigenübung (optional)<textarea class="form-input" data-eigenuebung rows="2" maxlength="${MAX_TEXT}" placeholder="Welche Eigenübung wurde mitgegeben?"></textarea></label>
    <p class="doku-meta doku-hinweis-leer" data-doku-leer-hinweis></p>
    <div data-letzter hidden></div>`;

  const formularInhalt = logoModus ? logoInhalt : ergoModus ? ergoInhalt
    : `<div class="doku-textfeld"><label for="dokuAbschlussText">Dokumentation (optional)</label>${leisteHtml()}<textarea id="dokuAbschlussText" class="form-input" data-text rows="6" maxlength="${MAX_TEXT}" placeholder="Was wurde gemacht, wie hat der Patient reagiert?"></textarea></div>
        <div data-letzter hidden></div>`;

  return new Promise((fertig) => {
    /** @type {{ prescriptionIds: string[], notiz: string } | null} */
    let ergebnis = null;
    /** @type {ReturnType<typeof verdrahteBlankoAbschluss> | null} */
    let blankoCtrl = null;
    const { ov, schliesse, fehler, sperre } = baueFenster({
      titel: fb('Sitzung abschließen'), was: 'Die Dokumentation', frage: ctx.frage,
      inhalt: `${analyseHtml(analyse)}${blankoHtml}${mitNotiz ? formularInhalt : ''}<p class="doku-meta">Die zugeordnete Einheit wird als erbracht gezählt.</p>`,
      fuss: '<button type="button" class="btn-primary" data-abschliessen>Abschließen</button>',
      geaendert: () => !!blankoCtrl?.hatAenderung() || (leseAnalyse(ov, analyse).analyse ?? false) !== !!analyse?.gesetzt || (ergoModus
        ? text() !== leistungStart || !!wirkungWert() || !!wirkungFreitext() || !!besonderheitText() || !!umfeldText() || !!uebungText()
        : !!text() || (logoModus && (!!wirkungWert() || !!wirkungFreitext() || !!besonderheitText() || !!uebungText()))),
      zu: () => { geschlossen = true; fertig(ergebnis); },
    });
    if (blankoRx) {
      blankoCtrl = verdrahteBlankoAbschluss(ov, { rx: blankoRx, sitzungen: blankoStand.sitzungen, spalteFehlt: blankoStand.spalteFehlt, bookingId: booking.id, startzeit: booking.start_time });
    }
    const feld = /** @type {HTMLTextAreaElement|null} */ (ov.querySelector('[data-text]'));
    const wirkungFeld = /** @type {HTMLInputElement|HTMLTextAreaElement|null} */ (ov.querySelector('[data-wirkung-text]'));
    const besFeld = /** @type {HTMLTextAreaElement|null} */ (ov.querySelector('[data-besonderheit]'));
    const umfeldFeld = /** @type {HTMLTextAreaElement|null} */ (ov.querySelector('[data-umfeld]'));
    const uebFeld = /** @type {HTMLTextAreaElement|null} */ (ov.querySelector('[data-eigenuebung]'));
    const leerHinweis = /** @type {HTMLElement|null} */ (ov.querySelector('[data-doku-leer-hinweis]'));
    const text = () => feld?.value.trim() || '';
    const wirkungWert = () => /** @type {HTMLInputElement|null} */ (ov.querySelector('[name="dokuWirkung"]:checked'))?.value || '';
    const wirkungFreitext = () => wirkungFeld?.value.trim() || '';
    const besonderheitText = () => besFeld?.value.trim() || '';
    const umfeldText = () => umfeldFeld?.value.trim() || '';
    const uebungText = () => uebFeld?.value.trim() || '';
    const notizFuerServer = () => (logoModus
      ? formatiereLogoNotiz({ massnahmen: text(), wirkung: wirkungWert(), wirkungText: wirkungFreitext() })
      : ergoModus
        ? formatiereErgoNotiz({ leistung: text(), wirkung: wirkungWert(), wirkungText: wirkungFreitext() })
        : text());
    const aktualisiereLeerHinweis = () => {
      if (!leerHinweis) return;
      if (ergoModus) {
        const st = ergoVerlaufStatus({ leistung: text(), wirkung: wirkungWert(), wirkungText: wirkungFreitext() });
        leerHinweis.hidden = !st.unvollstaendig;
        if (st.unvollstaendig) {
          leerHinweis.textContent = st.fehlt.length === 2
            ? 'Unvollständig (Leistung und Wirkung fehlen). Der Termin erscheint unter „Dokumentation offen“. Abschließen bleibt möglich.'
            : `Unvollständig (${st.fehlt[0] === 'Leistung' ? 'erbrachte Leistung' : 'Wirkung'} fehlt). Abschließen bleibt möglich.`;
        }
        return;
      }
      leerHinweis.hidden = !!notizFuerServer();
    };
    if (strukturModus) {
      ov.addEventListener('input', aktualisiereLeerHinweis);
      ov.addEventListener('change', aktualisiereLeerHinweis);
      aktualisiereLeerHinweis();
    }

    const knopf = /** @type {HTMLButtonElement} */ (ov.querySelector('[data-abschliessen]'));
    // Eigene Einträge neben der Sitzungsnotiz. Die ID bleibt über Wiederholungen gleich. Sobald ein Text gespeichert ist
    // (oder sein kann), ist das Feld gesperrt: Eine Änderung danach käme nicht mehr an und ginge still verloren.
    const zusatz = [
      { kategorie: 'besonderheit', name: 'Besonderheiten', feld: besFeld, id: crypto.randomUUID(), gespeichert: false },
      ...(ergoModus ? [{ kategorie: 'absprache', name: 'Gespräch mit dem Umfeld', feld: umfeldFeld, id: crypto.randomUUID(), gespeichert: false }] : []),
      { kategorie: 'eigenuebung', name: ergoModus ? 'Eigenübung' : 'Übung für zu Hause', feld: uebFeld, id: crypto.randomUUID(), gespeichert: false },
    ];
    const zusatzHinweis = () => {
      const fertige = zusatz.filter((z) => z.gespeichert).map((z) => `„${z.name}“`);
      return fertige.length ? ` Bereits gespeichert: ${fertige.join(' und ')}. Ändern geht danach in der Akte.` : '';
    };
    if (mitNotiz && !strukturModus) verdrahteAbschnitte(feld, ov);
    if (mitNotiz && !strukturModus) verdrahteNotizDiktat('dokuAbschlussText', () => String(booking.id || ''));
    if (mitNotiz && ergoModus) verdrahteNotizDiktat('dokuErgoWirkung', () => String(booking.id || ''));
    knopf.addEventListener('click', async () => {
      if (speichert) return;
      if (diktatLaeuft(ov)) { fehler(DIKTAT_LAEUFT); return; }   // vor `speichert`, sonst bliebe der Knopf gesperrt
      speichert = true;
      fehler('');
      if (blankoCtrl) {
        const blankoPruefung = blankoCtrl.pruefe();
        if (!blankoPruefung.ok) {
          speichert = false;
          fehler(blankoPruefung.error);
          return;
        }
      }
      const notiz = notizFuerServer();
      if (strukturModus && notiz.length > MAX_TEXT) {
        speichert = false;
        fehler(`${ergoModus ? 'Leistung' : 'Maßnahmen'} und Wirkung sind zusammen zu lang (${notiz.length} von ${MAX_TEXT} Zeichen). Es wurde nichts gespeichert. Bitte kürzen.`);
        return;
      }
      sperre(true);
      try {
        const offen = strukturModus ? zusatz.filter((z) => !z.gespeichert && z.feld?.value.trim()) : [];
        const leadId = offen.length ? await findeLead() : null;
        if (offen.length && !leadId) {
          fehler(fb('Der Patient konnte nicht eindeutig zugeordnet werden. Zusatzangaben wurden nicht gespeichert und die Sitzung wurde nicht abgeschlossen.'));
          return;
        }
        for (const z of offen) {
          const feldZ = /** @type {HTMLTextAreaElement} */ (z.feld);
          const r = await speichereEintrag(ctx.supabase, {
            id: z.id, ownerId: ctx.getOwnerId(), leadId: /** @type {string} */ (leadId), businessId: ctx.getBusinessId(), bookingId: booking.id,
            datum: alsBerlinDatum(booking.start_time) || heuteBerlin(), kategorie: z.kategorie, text: feldZ.value, wichtig: false,
          });
          if (r.ok) z.gespeichert = true;
          feldZ.readOnly = r.ok || !!r.unklar;
          if (!r.ok) { fehler(`„${z.name}“: ${r.error}${zusatzHinweis()}`); return; }
        }
        const { data: { session } } = await ctx.supabase.auth.getSession();
        if (!session?.access_token) { fehler(`Bitte erneut anmelden.${zusatzHinweis()}`); return; }
        const payload = blankoCtrl
          ? { startzeit: booking.start_time, notiz, leistungen: blankoCtrl.leseLeistungen(), ...leseAnalyse(ov, analyse) }
          : { startzeit: booking.start_time, notiz, ...leseAnalyse(ov, analyse) };
        const res = await fetch(`${apiBase}/booking/${encodeURIComponent(booking.id)}/sitzung-abschliessen`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(30000),   // wiederholen ist gefahrlos: Die Datenbank erkennt den zweiten Versuch
        });
        const antwort = await res.json().catch(() => null);
        if (!res.ok || !Array.isArray(antwort?.prescriptionIds)) {
          fehler(`${fb(antwort?.error || '') || fb('Der Sitzungsabschluss konnte nicht bestätigt werden. Bitte erneut versuchen.')}${zusatzHinweis()}`);
          return;
        }
        if (antwort.warnung) ctx.showToast(antwort.warnung, 'error');
        ergebnis = { prescriptionIds: antwort.prescriptionIds, notiz };
        schliesse();
      } catch {
        fehler(`${fb('Der Sitzungsabschluss konnte nicht bestätigt werden. Ihr Text ist noch da, bitte erneut versuchen.')}${zusatzHinweis()}`);
      } finally {
        speichert = false;
        sperre(false);
      }
    });
    setTimeout(() => (ergoModus && wirkungFeld ? wirkungFeld : (feld || knopf)).focus(), 50);
    if (mitNotiz) zeigeLetzten().catch(() => {});

    async function zeigeLetzten() {
      const leadId = await findeLead();
      if (!leadId || geschlossen || !ov.isConnected) return;
      const daten = await ladeDoku(ctx.supabase, { ownerId: ctx.getOwnerId(), leadId });
      if (geschlossen || !ov.isConnected) return;
      const letzter = letzterEintrag(daten.gruppen, booking.id);
      const platz = /** @type {HTMLElement|null} */ (ov.querySelector('[data-letzter]'));
      if (!letzter || !platz || !feld) return;
      const uebernahme = strukturModus ? massnahmenAusNotiz(letzter.text) : alsVorlage(letzter.text);
      if (!uebernahme) return;
      platz.className = 'doku-letzter';
      platz.innerHTML = `<span class="doku-meta">Letzter Eintrag vom ${tag(letzter.datum)}:</span><p class="doku-text">${escapeHtml(letzter.text)}</p><button type="button" class="btn-ghost btn-sm">${ergoModus ? 'Leistung übernehmen' : uebernahme === letzter.text || strukturModus ? 'Letzten Eintrag übernehmen' : 'Ohne Reaktion und Besonderheiten übernehmen'}</button>`;
      platz.hidden = false;
      /** @type {HTMLButtonElement} */ (platz.querySelector('button')).onclick = () => {
        const aktuell = feld.value.trim();
        feld.value = (aktuell && aktuell !== uebernahme ? `${aktuell}\n${uebernahme}` : uebernahme).slice(0, MAX_TEXT);
        if (strukturModus) aktualisiereLeerHinweis();
        feld.focus();
      };
    }
  });
}
