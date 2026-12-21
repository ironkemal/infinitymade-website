/**
 * anfragen-ansicht.js — Seite „Termin-Anfragen": links die Anfragen, rechts eine Anfrage.
 *
 * Zeichnet nur. Laden und Zähler bleiben in dashboard.js (`loadAnfragen`), Bestätigen, Ablehnen
 * und Nachricht laufen über die bestehenden Dialoge (module/anfrage-bearbeiten.js,
 * module/anfrage-nachricht.js). Eine gewählte freie Zeit wird dort nur vorbelegt — gebucht wird
 * erst in der Maske, weil sie Leistung, Folgetermine und Konflikte prüft und der Patient danach
 * eine E-Mail bekommt.
 *
 * Sicherheit: ALLES aus einer Anfrage kommt aus dem ÖFFENTLICHEN Formular und wird unverändert
 * gespeichert. Jeder Wert läuft durch `esc()` bzw. die Bausteine aus geteilte-ansicht.js, sonst
 * könnte ein Patient Markup in das Dashboard des Praxisinhabers schreiben.
 */
import { esc, eintragHtml, paareHtml, kachelnHtml, kachelnLadenHtml, knoepfeHtml, zurueckHtml, hinweisHtml, mehrMenue, verdrahteListe, zeigePerson, markiere } from './geteilte-ansicht.js?v=20261222ga5';
import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { anfrageLeistungText } from './ueberblick-listen.js?v=20261214c1';
import { istDoppelteAnfrage } from './anfrage-bearbeiten.js?v=20261222ga5';
import { ladeFreieZeiten, heuteBerlin } from './anfrage-slots.js?v=20261222ga5';
import { fehlerHtml } from './liste-werkzeug.js?v=20261206lw1';

const TITEL = 'Termin-Anfragen';
const KASSE = { gkv: 'Krankenkasse', pkv: 'Privat versichert', selbstzahler: 'Selbstzahler', bg: 'Berufsgenossenschaft' };
const MONATSTAG = (/** @type {string} */ iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const TAG_KURZ = (/** @type {string} */ iso) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'UTC' }).replace('.', '');

/** @typedef {Record<string, any>} Anfrage */
/** @typedef {{ datum: string, zeit: string, passt?: boolean }} FreieZeit */

/** @param {Anfrage} req */
export function anfrageName(req) {
  return [req?.patients?.vorname, req?.patients?.nachname].filter(Boolean).join(' ').trim() || 'Ohne Namen';
}

/** Offenes Gegenangebot. Neues Dashboard + altes Backend (Box-Update): ohne das Feld gilt weiter der Zeitstempel. @param {Anfrage} req */
export const angebotOffen = (req) => ((req.angebot_offen ?? req.alternativ_angeboten_at) ? true : false);

/** „vor 20 Min.", „vor 2 Std.", „gestern", sonst das Datum. @param {string | null | undefined} iso */
export function eingangText(iso, jetzt = new Date()) {
  const t = Date.parse(String(iso || ''));
  if (Number.isNaN(t)) return '';
  const min = Math.floor((jetzt.getTime() - t) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return `vor ${min} Min.`;
  const tag = alsBerlinDatum(iso), heute = heuteBerlin(jetzt);
  if (tag === heute) return `vor ${Math.floor(min / 60)} Std.`;
  const gestern = new Date(Date.parse(`${heute}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
  return tag === gestern ? 'gestern' : MONATSTAG(tag);
}

/** Wunschzeit in einem Satz: festes Datum vor den Angaben aus dem Formular. @param {Anfrage} req */
export function wunschText(req) {
  if (req.preferred_date) {
    const tag = String(req.preferred_date).slice(0, 10);
    const zeit = req.preferred_time ? `, ${String(req.preferred_time).slice(0, 5)} Uhr` : '';
    return `${TAG_KURZ(tag)} ${MONATSTAG(tag)}${zeit}`;
  }
  return formularZeile(req, 'Zeit');
}

/** Zeile, die das Anfrageformular den Notizen voranstellt („Zeit: …", „Wie bald: …"). @param {Anfrage} req @param {string} name */
function formularZeile(req, name) {
  const zeile = String(req.notizen || '').split('\n').find((z) => z.startsWith(`${name}:`));
  return zeile ? zeile.slice(name.length + 1).trim() : '';
}

/**
 * Nachricht ohne die zwei Zeilen, die schon unter „Wunschzeit" stehen. „Anliegen: …" bleibt stehen —
 * dort stehen Hausbesuch, Adresse und Wunden-Hinweis (module/anfrage-anliegen.js).
 * @param {Anfrage} req
 */
export function nachrichtText(req) {
  return String(req.notizen || '').split('\n').filter((z) => !/^(Zeit|Wie bald):/.test(z)).join('\n').trim();
}

/**
 * Höchstens drei Kacheln: die beste Zeit zuerst, danach möglichst verschiedene Tage.
 * @param {FreieZeit[]} zeiten
 * @returns {FreieZeit[]}
 */
export function dreiZeiten(zeiten) {
  const wahl = zeiten.slice(0, 1);
  for (const z of zeiten) if (wahl.length < 3 && !wahl.some((w) => w.datum === z.datum)) wahl.push(z);
  for (const z of zeiten) if (wahl.length < 3 && !wahl.includes(z)) wahl.push(z);
  const [erste, ...rest] = wahl;
  return erste ? [erste, ...rest.sort((a, b) => `${a.datum}${a.zeit}`.localeCompare(`${b.datum}${b.zeit}`))] : [];
}

/** Behauptet nur dann „passt zum Wunsch", wenn es für jede Kachel stimmt. @param {Anfrage} req @param {FreieZeit[]} zeiten */
export function zeitenFrage(req, zeiten) {
  const hatWunsch = !!wunschText(req);
  const passt = zeiten.every((z) => (req.preferred_date
    ? z.datum === String(req.preferred_date).slice(0, 10) && (!req.preferred_time || z.zeit === String(req.preferred_time).slice(0, 5))
    : z.passt !== false));
  return hatWunsch && passt ? 'Freie Zeiten, die zum Wunsch passen' : 'Nächste freie Zeiten';
}

const zeitText = (/** @type {FreieZeit} */ z) => `${TAG_KURZ(z.datum)} ${MONATSTAG(z.datum)}, ${z.zeit} Uhr`;

/** Alles, was die Anfrage sonst noch enthält — Reihenfolge und Bedingungen wie im früheren Detail-Dialog. @param {Anfrage} req */
export function weitereAngaben(req) {
  /** @type {Array<[string, any]>} */
  const p = [['E-Mail', req.patients?.email]];
  if (req.payment_type === 'gkv') {
    p.push(['Krankenkasse', req.krankenkasse], ['Arzt', req.arzt_name], ['Verordnungsdatum', req.verordnung_datum && datumDe(req.verordnung_datum)],
      ['Behandlungsart', req.behandlungsart], ['Verordnete Sitzungen', req.verordnung_sitzungen], ['Frequenz', req.frequenz],
      ['Verordnungsart', req.verordnung_typ && (req.verordnung_typ === 'erst' ? 'Erstverordnung' : 'Folgeverordnung')],
      ['Doppelbehandlung', req.doppelbehandlung ? 'Ja' : null], ['ICD-10', req.icd10_diagnose], ['Diagnosegruppe', req.diagnosegruppe]);
  } else if (req.payment_type === 'pkv') {
    p.push(['Versicherung', req.pkv_versicherung], ['Ärztliche Überweisung', req.arzt_ueberweisung ? (req.arzt_ueberweisung_name || 'Ja') : null]);
  } else if (req.payment_type === 'bg') {
    p.push(['Aktenzeichen', req.bg_aktenzeichen], ['Berufsgenossenschaft', req.bg_name], ['Unfalldatum', req.unfalldatum && datumDe(req.unfalldatum)],
      ['Durchgangsarzt', req.durchgangsarzt], ['Behandlungsart', req.behandlungsart]);
  }
  p.push(['Wunschtermin', req.preferred_date ? [datumDe(req.preferred_date), req.preferred_time && `${String(req.preferred_time).slice(0, 5)} Uhr`].filter(Boolean).join(', ') : null], ['Notizen', req.notizen], ['Eingegangen', req.created_at && datumDe(alsBerlinDatum(req.created_at))]);
  return p.filter(([, w]) => w !== null && w !== undefined && w !== '' && w !== false);
}

// ── Zustand der einen Seite ────────────────────────────────────────────────
/** @type {{ API: string, tl: Record<string, string>, bestaetigen: (id: string, vorgabe?: FreieZeit | null) => void, ablehnen: (id: string) => void, nachricht: (id: string) => void, neuLaden: () => void } | null} */
let ctx = null;
/** @type {Anfrage[]} */
let anfragen = [];
/** @type {string | null} */
let gewaehlt = null;
/** @type {Map<string, FreieZeit[]>} */
const zeitenCache = new Map();
let zeitenLauf = 0;
let kachel = 0;
let laedt = false;
/** Sprung vom Überblick, bevor die Liste da war. */
let oeffnenNachLaden = false;
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let warten;

const el = (/** @type {string} */ id) => document.getElementById(id);
const aktuelle = () => anfragen.find((r) => r.id === gewaehlt) || null;

/** Einmal je Sitzung verdrahten; `c` wird bei jedem Panelwechsel aufgefrischt. @param {NonNullable<typeof ctx>} c */
export function montiereAnfragenAnsicht(c) {
  ctx = c;
  const huelle = el('anfragenGeteilt');
  if (!huelle || huelle.dataset.gaVerdrahtet) { einstellungenZeigen(false); return; }
  verdrahteListe(huelle, { waehle: (z) => { waehle(z.dataset.gaId || null); } });
  mehr = mehrMenue('anfragenMehr', () => (aktuelle()?.patients?.email ? [{ text: 'Nachricht schreiben', tun: () => ctx?.nachricht(String(gewaehlt)) }] : []));
  el('anfragenDetail')?.addEventListener('click', (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-ga-akt],[data-ga-kachel]'));
    const req = aktuelle();
    if (!b || !req || !ctx) return;
    if (b.dataset.gaKachel !== undefined) { kachel = Number(b.dataset.gaKachel); kachelGewaehlt(req); return; }
    const akt = b.dataset.gaAkt;
    if (akt === 'einbuchen') ctx.bestaetigen(req.id, dreiZeiten(zeitenCache.get(req.id) || [])[kachel] || null);
    else if (akt === 'zeiten-neu') zeitenLaden(req);
    else if (akt === 'festlegen') ctx.bestaetigen(req.id, null);
    else if (akt === 'ablehnen') ctx.ablehnen(req.id);
    else if (akt === 'nachricht') ctx.nachricht(req.id);
    else if (akt === 'dokument') /** @type {any} */ (window).oeffneAnfrageDokument?.(req.id);
  });
  el('anfragenEinstBtn')?.addEventListener('click', () => einstellungenZeigen(true));
  el('anfragenEinstZu')?.addEventListener('click', () => { einstellungenZeigen(false); el('anfragenEinstBtn')?.focus(); });
}

/** Rechts statt der Anfrage die seltenen Einstellungen zeigen. @param {boolean} an */
function einstellungenZeigen(an) {
  const box = el('anfragenEinst'), detail = el('anfragenDetail');
  if (!box || !detail || box.hidden === !an) return;
  box.hidden = !an;
  detail.hidden = an;
  zeigePerson(el('anfragenGeteilt'), an);
  if (an) el('anfragenEinstZu')?.focus({ preventScroll: true });
}

/**
 * Liste und rechte Seite zeichnen. `requests = null`: Laden (ohne `fehler`) oder Ladefehler.
 * @param {Anfrage[] | null} requests
 * @param {string} [fehler]
 */
export function zeichneAnfragen(requests, fehler = '') {
  const liste = el('anfragenList');
  if (!liste) return;
  clearTimeout(warten);
  zeitenCache.clear();
  laedt = !requests && !fehler;
  if (!requests) {
    anfragen = [];
    const detail = el('anfragenDetail');
    if (detail) detail.innerHTML = '';
    if (!fehler) return;   // Lade-Anzeige setzt loadAnfragen selbst
    liste.innerHTML = fehlerHtml(fehler);
    liste.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => ctx?.neuLaden());
    zeigePerson(el('anfragenGeteilt'), !el('anfragenEinst')?.hidden);
    return;
  }
  anfragen = requests;
  const nochDa = anfragen.some((r) => r.id === gewaehlt);
  if (!nochDa) {
    gewaehlt = anfragen[0]?.id || null;
    // Handy: Die gezeigte Anfrage ist erledigt oder gehört zum anderen Reiter — zurück zur Liste.
    if (el('anfragenEinst')?.hidden !== false) zeigePerson(el('anfragenGeteilt'), false);
  }
  liste.innerHTML = anfragen.map((r) => eintragHtml({
    id: r.id, name: anfrageName(r), rechts: eingangText(r.created_at),
    unten: angebotOffen(r) ? (ctx?.tl.anfragen_alt_offen || '') : istDoppelteAnfrage(/** @type {any} */ (r), /** @type {any} */ (anfragen)) ? (ctx?.tl.anfragen_doppelt || '') : [String(r.services?.title || r.behandlungsart || '').trim(), wunschText(r)].filter(Boolean).join(', '),
    aktiv: r.id === gewaehlt,
  })).join('') || hinweisHtml(ctx?.tl.anfragen_empty || 'Keine Anfragen.');
  zeichneDetail();
  if (oeffnenNachLaden && nochDa) zeigePerson(el('anfragenGeteilt'), true);
  oeffnenNachLaden = false;
}

/** @param {string | null} id */
function waehle(id) {
  einstellungenZeigen(false);
  gewaehlt = id;
  markiere(el('anfragenList'), id);
  zeichneDetail();
}

/** Eine bestimmte Anfrage aufschlagen (Sprung vom Überblick). @param {string} id @returns {boolean} */
export function zeigeAnfrage(id) {
  if (laedt) { gewaehlt = id; oeffnenNachLaden = true; return true; }
  if (!anfragen.some((r) => r.id === id)) return false;
  waehle(id);
  zeigePerson(el('anfragenGeteilt'), true);
  return true;
}

function zeichneDetail() {
  const box = el('anfragenDetail');
  if (!box) return;
  clearTimeout(warten); zeitenLauf++;
  const req = aktuelle();
  if (!req) { box.innerHTML = zurueckHtml(TITEL) + (anfragen.length ? '' : hinweisHtml('Wenn jemand online anfragt, erscheint die Anfrage hier.')); return; }
  kachel = 0;
  const p = req.patients || {};
  const offen = req.status === 'pending';
  const tel = String(p.telefon || '').trim();
  const unter = [p.geburtsdatum ? `geboren ${esc(datumDe(p.geburtsdatum))}` : '',
    tel ? `Telefon <a href="tel:${esc(tel.replace(/[^\d+]/g, ''))}">${esc(tel)}</a>` : ''].filter(Boolean).join(', ');
  const kasse = KASSE[/** @type {keyof typeof KASSE} */ (req.payment_type)] || req.payment_type;
  const hinweise = [istDoppelteAnfrage(/** @type {any} */ (req), /** @type {any} */ (anfragen)) ? ctx?.tl.anfragen_doppelt : '', angebotOffen(req) ? ctx?.tl.anfragen_alt_offen : ''].filter(Boolean).join('\n');
  box.innerHTML = `${zurueckHtml(TITEL)}<h2>${esc(anfrageName(req))}</h2>${unter ? `<p class="ga-unter">${unter}</p>` : ''}${paareHtml([
    ['Leistung', anfrageLeistungText(/** @type {any} */ (req))],
    ['Abrechnung', [kasse, req.krankenkasse || req.pkv_versicherung || req.bg_name].filter(Boolean).join(', ')],
    ['Wunschzeit', [wunschText(req), formularZeile(req, 'Wie bald')].filter(Boolean).join('\n') || 'keine Angabe'],
    ['Nachricht', nachrichtText(req)],
    ['Verordnung', req.dokument_pfad ? { html: `<button type="button" class="ga-link" data-ga-akt="dokument">${esc(req.dokument_name || 'Arztmeldung')} ansehen</button>` } : ''],
    ['Hinweis', hinweise],
  ])}<div id="anfragenZeiten"></div>${offen
    ? knoepfeHtml({ haupt: { akt: 'festlegen', text: 'Termin festlegen' }, neben: [{ akt: 'ablehnen', text: 'Ablehnen' }] })
    : p.email ? knoepfeHtml({ neben: [{ akt: 'nachricht', text: 'Nachricht schreiben' }] }) : ''}
    <details class="ga-alles"><summary>Alle Angaben</summary>${paareHtml(weitereAngaben(req))}</details>`;
  if (!offen) return;
  mehr?.einsetzen(box);
  zeitenLaden(req);
}

/** Freie Zeiten holen; erst nach kurzer Ruhe, damit Blättern mit den Pfeiltasten keine Abfragen stapelt. @param {Anfrage} req */
function zeitenLaden(req) {
  const platz = el('anfragenZeiten');
  if (!platz || !req.employee_id || !ctx?.API) return;
  if (zeitenCache.has(req.id)) { zeitenZeichnen(req); return; }
  platz.innerHTML = kachelnLadenHtml('Freie Zeiten werden gesucht …');
  const API = ctx.API, lauf = ++zeitenLauf;
  warten = setTimeout(async () => {
    /** @type {FreieZeit[]} */
    let zeiten = [], fehler = false;
    try { zeiten = await ladeFreieZeiten({ req, API, wunschZuerst: true, fehlerMelden: true }); } catch (e) { fehler = true; console.warn('[anfragen] freie Zeiten', e); }
    // Auch bei A → B → A nur die letzte Suche zeichnen, sonst stehen die Knöpfe doppelt da.
    if (lauf !== zeitenLauf || gewaehlt !== req.id || !anfragen.includes(req)) return;
    if (fehler) {
      const jetzt = el('anfragenZeiten');
      if (jetzt) jetzt.innerHTML = '<p class="ga-unter" style="margin-bottom:20px">Freie Zeiten konnten nicht geladen werden. <button type="button" class="ga-link" data-ga-akt="zeiten-neu">Erneut versuchen</button></p>';
      return;
    }
    zeitenCache.set(req.id, zeiten);
    zeitenZeichnen(req);
  }, 200);
}

/** @param {Anfrage} req */
function zeitenZeichnen(req) {
  const platz = el('anfragenZeiten');
  if (!platz) return;
  const drei = dreiZeiten(zeitenCache.get(req.id) || []);
  if (!drei.length) { platz.innerHTML = '<p class="ga-unter" style="margin-bottom:20px">Keine freie Zeit gefunden. Den Termin legen Sie im nächsten Schritt fest.</p>'; return; }
  platz.innerHTML = kachelnHtml(zeitenFrage(req, drei), drei.map((z) => [`${z.zeit} Uhr`, `${TAG_KURZ(z.datum)} ${MONATSTAG(z.datum)}`]), kachel);
  const haupt = /** @type {HTMLElement | null} */ (el('anfragenDetail')?.querySelector('.ga-btn-haupt'));
  if (!haupt) return;
  haupt.dataset.gaAkt = 'einbuchen';
  const andere = document.createElement('button');
  andere.type = 'button';
  andere.className = 'ga-btn';
  andere.dataset.gaAkt = 'festlegen';
  andere.textContent = 'Andere Zeit';
  haupt.after(andere);
  kachelGewaehlt(req);
}

/** @param {Anfrage} req */
function kachelGewaehlt(req) {
  const box = el('anfragenDetail');
  const z = dreiZeiten(zeitenCache.get(req.id) || [])[kachel];
  const haupt = box?.querySelector('.ga-btn-haupt');
  if (!z || !haupt) return;
  haupt.textContent = `Einbuchen: ${zeitText(z)}`;
  box?.querySelectorAll('[data-ga-kachel]').forEach((k, i) => k.setAttribute('aria-pressed', String(i === kachel)));
}
