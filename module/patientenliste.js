/**
 * patientenliste.js — Seite „Patienten": links die Namen, rechts eine Person.
 *
 * Geteilter Aufbau seit 22.12.2026 (module/geteilte-ansicht.js). Vorher eine Tabelle mit Adresse, Geburtsdatum
 * und Status; diese Angaben stehen jetzt rechts unter „Alle Angaben".
 *
 * Auflagen (guvenlik, 22.12.2026) — der Bildschirm am Empfang ist einsehbar:
 *   · Beim Öffnen ist niemand ausgewählt, rechts stehen nur Anzahlen (module/start-ansicht.js); Verordnung und Beträge lädt erst eine bewusste Auswahl.
 *   · Die Notiz wird erst auf „Notiz anzeigen" abgefragt.
 *   · Antworten zu einer inzwischen verlassenen Person werden verworfen.
 * Die Rechte hier steuern nur die Anzeige; Zugriffsschutz sind RLS und Server.
 *
 * Der Status ist kein Feld des Patienten: Er wird aus den Verordnungen abgeleitet (module/abrechnungsstatus.js).
 * Anklickbar ist er trotzdem, damit man ihn richtigstellen kann; geändert wird dann die maßgebende Verordnung.
 */

'use strict';

import { fb } from './fachbereich-begriffe.js?v=20261229e13';
import { statusInfo } from './abrechnungsstatus.js?v=20261229e13';
import { datumDe } from './datum.js?v=20261001a';
import { alsBerlinDatum } from './berlin-datum.js';
import { fmtEur } from './geld.js?v=20260909';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { eintragHtml, esc, istSchmal, kachelnLadenHtml, knoepfeHtml, markiere, mehrMenue, paareHtml, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';
import { verdrahteStart, zeigeFilter, zeigeStart, zurStartHtml } from './start-ansicht.js?v=20261227st5';
import { MONATSTAG, TAG_KURZ, zeitenWahl, zeitText } from './freie-zeiten-wahl.js?v=20261223kd1';
import { ladeOffenePosten } from './offene-posten.js?v=20261226ss1';
import { ladeAktiveVerordnungen, PODO_AKTIV } from './verordnung-uebersicht.js?v=20261230of5';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261230of5';
import { RESERVIERT_TEXT } from './termin-patient-bezug.js?v=20261228rv1';
import { personenBild } from './personen-bild.js?v=20261225dk2';
import { wertBlock, zeilenBlock } from './person-bloecke.js?v=20261225zt1';
import { kurzfassung, ladeDoku } from './behandlungsdoku-daten.js?v=20261230of5';
import { bindeAbmeldeLoeschung, ladeZuletztPatienten, loeseZuletztAuf, merkeZuletztPatient } from './patient-zuletzt.js?v=20261226p1a';
import { istVerstorben, rufnamePasst, rufnameVon, verstorbenText } from './patient-stammdaten.js?v=20261230sd2';

/** @typedef {Record<string, any> & { id: string }} Patient */
/** @typedef {{ status: 'laedt' | 'ok' | 'fehler', liste: any[] }} Verordnungen */

const TITEL = 'Patienten';
const NICHT_GELADEN = 'Konnte nicht geladen werden';
const NOTIZ_ZEICHEN = 300;
/** So viele Zeilen liefert die Datenbank höchstens auf einmal; ab hier wäre jede Anzahl geraten. */
const LISTE_VOLL = 1000;

// ── Rechnung ─────────────────────────────────────────────────────────────

/**
 * Nächster Termin aus den geladenen Terminen (ab vor einer Stunde, wie module/naechste-termine.js).
 * @param {Array<{ start_time?: string, status?: string }> | undefined} termine
 * @param {string | undefined} weiterer  aus der praxisweiten Abfrage
 * @param {Date} [jetzt]
 */
export function naechsterVon(termine, weiterer, jetzt = new Date()) {
  const ab = jetzt.getTime() - 3600000;
  const alle = (termine || []).filter((t) => t.status === 'confirmed' || t.status === 'pending').map((t) => String(t.start_time));
  if (weiterer) alle.push(weiterer);
  return alle.filter((s) => Date.parse(s) >= ab).sort((a, b) => Date.parse(a) - Date.parse(b))[0] || '';
}

/**
 * Ist der nächste Termin nur reserviert? Aus denselben zwei Quellen wie `naechsterVon`.
 * @param {string} start  Ergebnis von naechsterVon
 * @param {Array<{ start_time?: string, status?: string }> | undefined} termine
 * @param {string | undefined} weiterer @param {boolean} [weitererReserviert]
 */
export function nurReserviert(start, termine, weiterer, weitererReserviert = false) {
  if (!start) return false;
  const gleich = (/** @type {string | undefined} */ s) => Date.parse(String(s)) === Date.parse(start);
  const hier = (termine || []).filter((t) => gleich(t.start_time) && (t.status === 'confirmed' || t.status === 'pending'));
  return hier.length ? hier.every((t) => t.status === 'pending') : gleich(weiterer) && weitererReserviert;
}

/** @param {string} iso */
const tagUndZeit = (iso) => ({ datum: alsBerlinDatum(iso) || '', zeit: new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' }) });

/**
 * Laufende Verordnungen, die mit offenen Einheiten zuerst. Podologie liefert in der Akte auch Abgerechnetes mit.
 * @param {any[]} liste
 */
export function laufende(liste) {
  const l = liste.filter((v) => !v.entwurf && (v.quelle !== 'podologie' || PODO_AKTIV.includes(v.status)));
  return l.sort((a, b) => Number(nochOffen(b)) - Number(nochOffen(a)));
}

/** Hat die Verordnung noch Einheiten ohne Termin? Ohne geladene Termine zählt, was nicht erbracht ist. @param {any} v */
export const nochOffen = (v) => (v.offen ?? Number(v.verordnet) - Number(v.erbracht)) > 0;
/** Podologie führt die Behandlung getrennt, der Titel ist dort nur die Diagnosegruppe. @param {any} v */
const heilmittel = (v) => v.behandlung || v.titel;
/** @param {any} v */
const verordnungText = (v) => `${heilmittel(v)}, ${v.erbracht} von ${v.verordnet} Einheiten`;

/**
 * Suche über Name, Geburtsdatum, Telefon (`passt`), dazu Ort, Patientennummer und Abrechnungsstatus —
 * die früheren Status-Knöpfe sind damit als Wort erreichbar („Teilabsetzung").
 * @param {Patient} r @param {string} suche @param {(r: Patient, q: string) => boolean} passt @param {string} [status]
 */
export function trifft(r, suche, passt, status = '') {
  const q = suche.trim().toLowerCase();
  if (!q) return true;
  if (passt(r, q) || String(r.city || '').toLowerCase().includes(q)) return true;
  const nr = String(r.patientennummer ?? '').toLowerCase();
  if (nr && (nr === q || nr.replace(/^\D+/, '') === q)) return true;
  return q.length >= 4 && !!status && statusInfo(status).label.toLowerCase().includes(q);
}

/**
 * Was in der Kartei fehlt, je Zeile der Startansicht. `naechste === null` heißt unbekannt.
 * @type {Record<string, { titel: string, text: string, trifft: (r: Patient, termin: string) => boolean }>}
 */
export const LUECKEN = {
  termin: { titel: 'Ohne nächsten Termin', text: 'Folgetermin vereinbaren', trifft: (r, termin) => !termin && !istVerstorben(r) },
  telefon: { titel: 'Ohne Telefonnummer', text: 'Bei Absagen nicht erreichbar', trifft: (r) => !istVerstorben(r) && ![r.phone, r.handy].some((t) => String(t || '').trim()) },
  email: { titel: 'Ohne E-Mail-Adresse', text: 'Beim nächsten Besuch nachfragen', trifft: (r) => !istVerstorben(r) && !String(r.email || '').trim() },
};

/**
 * Zahlen zur Kartei als Ganzes, ohne Namen. Unbekanntes fällt weg.
 * @param {Patient[]} rows @param {((r: Patient) => string) | null} termin  null: Termine nicht sicher bekannt
 * @param {Date} [jetzt]
 * @returns {Array<[string, string | number]>}
 */
export function karteiZahlen(rows, termin, jetzt = new Date()) {
  const tag = 86400000, heute = jetzt.getTime(), n = (/** @type {(r: Patient) => boolean} */ f) => rows.filter(f).length;
  const neu = n((r) => Date.parse(r.created_at) > heute - 30 * tag);
  const gesetzlich = n((r) => r.insurance_type === 'gkv'), privat = n((r) => ['pkv', 'privat'].includes(r.insurance_type));
  return [
    ...(termin ? /** @type {Array<[string, string | number]>} */ ([['Termin in 7 Tagen', n((r) => { const t = Date.parse(termin(r)); return t < heute + 7 * tag; })]]) : []),
    ['Neu in 30 Tagen', neu],
    ...(gesetzlich + privat ? /** @type {Array<[string, string]>} */ ([['Versicherung', `${gesetzlich} gesetzlich, ${privat} privat`]]) : []),
  ];
}

// ── Zustand ──────────────────────────────────────────────────────────────

/** @type {any} */
let ctx = null;
/** @type {Patient[]} */
let zeilen = [];
/** @type {Map<string, string> | null} null = unbekannt: dann steht nirgends „Kein Termin" */
let naechste = null;
/** @type {Set<string>} Patienten, deren nächster Termin aus der praxisweiten Abfrage nur reserviert ist */
let reserviert = new Set();
let termineFehlen = false;
/** @type {string | null} */
let gewaehlt = null;
let suche = '', lauf = 0;
/** Schlüssel aus LUECKEN oder leer: alle zeigen. */
let filter = '';
/** @type {Map<string, Verordnungen>} */
const verordnungen = new Map();
/** @type {ReturnType<typeof ladeOffenePosten> | null} */
let posten = null;
/** @type {{ status: string, daten?: any } | null} */
let postenStand = null;
/** @type {{ id: string, text: string } | null} */
let notiz = null;
/** @type {ReturnType<typeof setTimeout> | undefined} */
let warten;
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;
/** Bei wem die gezeigten Zeiten frei sind. @type {Map<string, { behandlerId: string, person: string }>} */
const beiWem = new Map();

const el = (/** @type {string} */ id) => document.getElementById(id);
const aktueller = () => zeilen.find((r) => r.id === gewaehlt) || null;
const terminVon = (/** @type {Patient} */ r) => naechsterVon(ctx.daten().meta[r.id]?.bookings, naechste?.get(r.id));
const istReserviert = (/** @type {Patient} */ r) => nurReserviert(terminVon(r), ctx.daten().meta[r.id]?.bookings, naechste?.get(r.id), reserviert.has(r.id));
const sichtbar = () => !!el('panel-kunden')?.classList.contains('active');

const zeiten = zeitenWahl({
  detail: 'patDetail', platz: 'patZeiten', verb: 'Termin buchen',
  frage: (/** @type {any} */ e) => { const p = beiWem.get(e.id)?.person; return `Nächste freie Zeiten${p ? ` bei ${p}` : ''}`; },
  leer: 'In den nächsten zwei Wochen ist nichts Passendes frei.',
  laden: async (/** @type {any} */ e) => {
    const r = await ctx.aktionen.freieZeiten(e);
    beiWem.set(e.id, { behandlerId: r.behandlerId, person: r.person });
    return r.zeiten;
  },
});

/**
 * Nach jedem Laden aufrufen. Die Auswahl bleibt, wenn die Person noch in der Liste steht.
 * @param {object} c
 * @param {() => { rows: any[], meta: Record<string, any>, statusJePatient: Map<string, any>, businesses: any[], fehler?: boolean }} c.daten
 * @param {any} c.helfer    { supabase, apiBase, ownerId, displayName, geburtsdatum, passtZurSuche, naechsteTermine }
 * @param {{ inhaber: boolean, notiz: boolean, verordnung: boolean, termin: boolean, mail?: boolean }} c.rechte
 * @param {any} c.aktionen  { oeffneKarte, bearbeite, aendereStatus, schreibeNotiz, schreibeMail, bucheTermin, leistungFuer, freieZeiten, neuLaden, menue }
 */
export function renderPatientenliste(c) {
  const liste = el('leadTableBody');
  if (!liste) return;
  ctx = c;
  verdrahten();
  bindeAbmeldeLoeschung(c.helfer?.supabase, c.helfer?.ownerId);
  const meiner = ++lauf;
  zeiten.stoppe(true);
  verordnungen.clear(); posten = null; postenStand = null; notiz = null; naechste = null; reserviert = new Set(); termineFehlen = false;
  zeilen = c.daten().rows;
  liste.removeAttribute('aria-busy');
  if (!aktueller()) { gewaehlt = null; zeigePerson(el('patGeteilt'), false); }
  if (filter === 'termin' && typeof c.helfer.naechsteTermine !== 'function') filter = '';
  zeichneZuletzt();
  zeichneListe();
  zeichneDetail();
  // Nur die Inhaberin sieht alle Termine sicher; bei Mitarbeitenden hieße „kein Termin" nur „keiner sichtbar".
  if (typeof c.helfer.naechsteTermine === 'function' && zeilen.length) {
    c.helfer.naechsteTermine(zeilen.map((r) => r.id)).then((/** @type {any} */ r) => {
      if (meiner !== lauf) return;
      if (r.error) throw r.error;
      naechste = r.naechste; reserviert = r.reserviert || new Set();
      zeichneListe();
      zeichneDetail();
    }).catch((/** @type {any} */ e) => {
      console.warn('[patienten] Termine', e?.message);
      if (meiner === lauf) { termineFehlen = true; zeichneStart(); }
    });
  }
}

function markiereZuletzt(huelle, id) {
  huelle?.querySelectorAll('.ga-zuletzt-chip').forEach((c) => {
    c.setAttribute('aria-current', /** @type {HTMLElement} */ (c).dataset.zuletztId === id ? 'true' : 'false');
  });
}

function zeichneZuletzt() {
  const liste = el('leadTableBody');
  const spalte = liste?.parentElement;
  if (!liste || !spalte) return;
  let box = el('patZuletzt');
  if (!box) {
    box = document.createElement('div');
    box.id = 'patZuletzt';
    box.className = 'ga-zuletzt';
    box.setAttribute('aria-label', 'Zuletzt geöffnete Patienten');
    spalte.insertBefore(box, liste);
  }
  const ownerId = ctx?.helfer?.ownerId;
  if (!ownerId || filter || suche.trim() !== '' || ctx?.daten?.()?.fehler) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const eintraege = loeseZuletztAuf(ladeZuletztPatienten(ownerId), zeilen);
  if (!eintraege.length) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const { displayName, geburtsdatum } = ctx.helfer;
  /** @type {Map<string, number>} */
  const wieOft = new Map();
  for (const r of zeilen) wieOft.set(displayName(r), (wieOft.get(displayName(r)) || 0) + 1);
  box.hidden = false;
  box.innerHTML = `<p class="ga-zuletzt-titel">Zuletzt geöffnet</p><div class="ga-zuletzt-liste">${eintraege.map((r) => {
    const name = displayName(r);
    const geboren = Number(wieOft.get(name)) > 1 && geburtsdatum(r) ? ` (${datumDe(geburtsdatum(r))})` : '';
    return `<button type="button" class="ga-zuletzt-chip" data-zuletzt-id="${esc(r.id)}" aria-current="${r.id === gewaehlt ? 'true' : 'false'}">${esc(name + geboren)}</button>`;
  }).join('')}</div>`;
}

function zeichneListe() {
  const liste = el('leadTableBody'), leer = el('leadEmpty');
  if (!liste || !leer) return;
  const { statusJePatient, fehler } = ctx.daten(), { displayName, geburtsdatum, passtZurSuche } = ctx.helfer;
  const luecke = filter === 'termin' && !naechste ? undefined : LUECKEN[filter];   // Termine noch nicht da: alle zeigen statt falsch filtern
  const treffer = zeilen.filter((r) => (!luecke || luecke.trifft(r, terminVon(r))) && trifft(r, suche, passtZurSuche, statusJePatient.get(r.id)?.status));
  /** @type {Map<string, number>} */
  const wieOft = new Map();
  for (const r of zeilen) wieOft.set(displayName(r), (wieOft.get(displayName(r)) || 0) + 1);
  liste.innerHTML = fehler ? fehlerHtml('Die Patienten konnten nicht geladen werden. Bitte Verbindung prüfen.') : treffer.map((r) => {
    const name = displayName(r), start = terminVon(r), tag = start && tagUndZeit(start).datum;
    // Gleicher Name: das Geburtsdatum unterscheidet, sonst öffnet man leicht die falsche Akte.
    const geboren = Number(wieOft.get(name)) > 1 && geburtsdatum(r) ? `geb. ${datumDe(geburtsdatum(r))}` : '';
    const termin = tag ? `Nächster Termin um ${tagUndZeit(start).zeit} Uhr${istReserviert(r) ? ` (${RESERVIERT_TEXT})` : ''}` : naechste && !istVerstorben(r) ? 'Kein Termin' : '';
    return eintragHtml({ id: r.id, name, rechts: tag ? `${TAG_KURZ(tag)} ${MONATSTAG(tag)}` : '', unten: [rufnameVon(r) && `Rufname ${rufnameVon(r)}`, verstorbenText(r), geboren, termin].filter(Boolean).join(', '), aktiv: r.id === gewaehlt, klasse: 'lead-row', daten: { 'lead-id': r.id } }).replace('>', () => `>${personenBild(r, 'klein')}`);   // hinter das öffnende <button>: Attribute sind escaped, das erste > ist seins
  }).join('');
  zeigeFilter(el('patGeteilt'), luecke?.titel || '', treffer.length);
  // „Keine Patienten" und „die Suche passt nicht" sind zwei Dinge; das zweite sah am 15.08. wie Datenverlust aus.
  leer.hidden = fehler || !!treffer.length;
  leer.innerHTML = leer.hidden ? '' : !zeilen.length ? `Noch keine Patienten.${darfAnlegen() ? '<br><button type="button" class="ga-btn" data-ga-akt="anlegen">Neuer Patient</button>' : ''}`
    : luecke && !suche.trim() ? 'Hier fehlt bei niemandem mehr etwas.'
    : 'Niemand passt zur Suche. <button type="button" id="leadFilterReset" class="ga-link">Suche leeren</button>';
}

/** @param {Patient} r */
function alleAngaben(r) {
  const { statusJePatient, businesses, meta } = ctx.daten(), st = statusJePatient.get(r.id), n = sitzungenBisher(meta[r.id]?.bookings);
  const art = r.insurance_type === 'gkv' ? 'gesetzlich' : r.insurance_type === 'pkv' || r.insurance_type === 'privat' ? 'privat' : r.insurance_type || '';
  const text = st?.status ? statusInfo(st.status).label : '';
  const standort = (businesses || []).length > 1 ? businesses.find((/** @type {any} */ b) => b.id === r.business_id)?.business_name : '';
  const statusKnopf = `<button type="button" class="ga-link" data-ga-akt="status" title="Abrechnungsstatus ändern">${esc(text)}</button>`;
  if (neuesDesign()) {
    const mail = r.email ? `<a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : '';
    return `<div class="pk-bloecke">${zeilenBlock('person', 'Person', [['Patienten-Nr.', esc(r.patientennummer ?? '')], ...(standort ? /** @type {Array<[string, string]>} */ ([['Standort', esc(standort)]]) : []), [fb('Sitzungen'), esc(n || '')]])}${
      zeilenBlock('versicherung', 'Versicherung', [['Krankenkasse', esc([...new Set([r.krankenkasse, art].filter(Boolean))].join(', '))], ['Abrechnung', !text ? 'Keine Verordnung' : st.verordnungId ? statusKnopf : esc(text)]])}${
      zeilenBlock('kontakt', 'Kontakt', [['E-Mail', mail], ['Adresse', [r.street, [r.plz, r.city].filter(Boolean).join(' ')].filter(Boolean).map(esc).join('<br>')]])}</div>`;
  }
  return paareHtml([
    ['Patientennummer', r.patientennummer],
    ['Adresse', [r.street, [r.plz, r.city].filter(Boolean).join(' ')].filter(Boolean).join('\n')],
    ['E-Mail', r.email],
    ['Versicherung', [r.krankenkasse, art].filter(Boolean).join(', ')],
    ['Standort', standort],
    [fb('Sitzungen'), n || ''],
    // Physio/Ergo/Logo: nur Anzeige, der Wechsel läuft dort über die Abrechnung.
    ['Abrechnung', !text ? 'Keine Verordnung' : st.verordnungId ? { html: statusKnopf } : text],
  ]);
}

const neuesDesign = () => document.documentElement?.dataset?.design === 'neu';

/**
 * Eckdaten der gewählten Person: im neuen Design je Angabe ein Block wie in der Akte, sonst die bisherige Liste.
 * Adresse, Kasse und Nummer bleiben unter „Alle Angaben“: Der Bildschirm am Empfang ist einsehbar.
 * @param {Array<[string, any, import('./person-bloecke.js').BlockArt]>} angaben
 */
function eckdaten(angaben) {
  if (!neuesDesign()) return paareHtml(angaben.map(([k, w]) => [k, w]));
  return `<div class="pk-bloecke">${angaben.map(([k, w, art]) => wertBlock(art, k === 'Offen' ? 'Offener Betrag' : k, w?.html ?? esc(w || '').replace(/\n/g, '<br>'))).join('')}</div>`;
}

const darfAnlegen = () => { const k = el('leadAddBtn'); return !!k && !k.hidden && k.style.display !== 'none'; };

/** Filter setzen oder aufheben ('') und die Zeile darüber zeichnen. @param {string} neu */
function setzeFilter(neu) {
  filter = neu;
  zeichneZuletzt();
  zeichneListe();
}

/** Anzahlen statt Namen, solange niemand gewählt ist. */
function zeichneStart() {
  const huelle = el('patGeteilt');
  if (aktueller()) { zeigeStart(huelle, null); return; }
  if (ctx.daten().fehler) {
    // Meldung und „Erneut laden“ stehen links; hier nur, was deshalb fehlt. Nie 0 behaupten.
    zeigeStart(huelle, { titel: 'Ihre Patientenkartei', zeilen: Object.entries(LUECKEN).map(([k, l]) => ({ schluessel: k, titel: l.titel, zahl: null })),
      hinweis: 'Sobald die Liste geladen ist, stehen hier offene Angaben und Termine.' });
    return;
  }
  const voll = zeilen.length >= LISTE_VOLL, n = zeilen.length;
  const anlegen = darfAnlegen() ? { akt: 'anlegen', text: 'Neuer Patient' } : null;
  if (!n) {
    zeigeStart(huelle, { titel: 'Ihre Patientenkartei', unter: 'Hier stehen später Termin, Verordnung und Notiz auf einen Blick.',
      schritte: ['Patienten anlegen oder eine Liste importieren', 'Verordnung erfassen', 'Termin buchen'] });
    return;
  }
  const zahl = (/** @type {string} */ k) => (voll ? null : zeilen.filter((r) => LUECKEN[k].trifft(r, terminVon(r))).length);
  // Wer nicht alle Termine sieht, bekommt die Zeile gar nicht: „ohne Termin" wäre dort eine falsche Aussage.
  const schluessel = Object.keys(LUECKEN).filter((k) => k !== 'termin' || typeof ctx.helfer.naechsteTermine === 'function');
  zeigeStart(huelle, {
    titel: 'Ihre Patientenkartei', unter: voll ? 'Mehr als 1.000 Patienten' : n === 1 ? '1 Patient' : `${n} Patienten`,
    zeilen: voll ? [] : schluessel.map((k) => ({ schluessel: k, titel: LUECKEN[k].titel, text: LUECKEN[k].text, zahl: k === 'termin' && !naechste ? (termineFehlen ? null : undefined) : zahl(k) })),
    fakten: voll ? [] : karteiZahlen(zeilen, naechste ? terminVon : null),
    aktiv: filter, ruhig: 'Alle haben einen Termin und sind erreichbar.', aktion: anlegen,
    hinweis: 'Die Suche findet auch Ort, Patientennummer und Stand der Abrechnung, zum Beispiel „Bereit“.',
  });
}

function zeichneDetail() {
  const box = el('patDetail');
  if (!box) return;
  zeichneStart();
  clearTimeout(warten);
  zeiten.stoppe();
  const r = aktueller();
  box.hidden = !r;
  if (!r) { box.innerHTML = ''; return; }
  const { rechte, helfer } = ctx, start = terminVon(r), tot = istVerstorben(r), ohneTermin = !start && !!naechste && !tot;
  const planen = ohneTermin && rechte.termin;   // ohne Kalenderrecht weder Zeiten noch „Termin buchen"
  const nummern = [...new Set([r.phone, r.handy].map((t) => String(t || '').trim()).filter(Boolean))];
  const geboren = helfer.geburtsdatum(r);
  const kopf = [tot && `<b>${esc(verstorbenText(r))}</b>`, rufnameVon(r) && esc(`Rufname ${rufnameVon(r)}`), geboren && esc(`geboren ${datumDe(geboren)}`), ...nummern.map((t) => `<a href="tel:${esc(t.replace(/[^\d+]/g, ''))}">${esc(t)}</a>`)].filter(Boolean).join(', ');
  const vo = verordnungen.get(r.id), l = vo ? laufende(vo.liste) : [];
  const offen = (postenStand?.daten?.posten || []).filter((/** @type {any} */ p) => p.patient_id === r.id).reduce((/** @type {number} */ s, /** @type {any} */ p) => s + Math.round(Number(p.betrag) * 100), 0) / 100;
  const buchen = { akt: 'festlegen', text: 'Termin buchen' }, akte = { akt: 'akte', text: 'Akte öffnen' };
  const mail = !rechte.mail ? [] : [r.email ? { akt: 'mail', text: 'E-Mail schreiben' } : { akt: 'mail-nachtragen', text: 'E-Mail nachtragen' }];
  // Beim Nachladen wird neu gezeichnet: Fokus auf demselben Bedienelement halten (Tastatur, Vorleser).
  const fokus = box.dataset.person === r.id && box.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
  const fokusZiel = !fokus ? '' : fokus.dataset.gaAkt ? `[data-ga-akt="${fokus.dataset.gaAkt}"]` : fokus.matches('[data-ga-zurueck]') ? '[data-ga-zurueck]' : fokus.matches('summary') ? 'summary' : '';
  const warAuf = !!box.querySelector('.ga-alles[open]') && box.dataset.person === r.id;
  box.dataset.person = r.id;
  box.innerHTML = `${zurStartHtml()}${zurueckHtml(TITEL)}${personenBild(r, 'gross')}<h2>${esc(helfer.displayName(r))}</h2><p class="ga-unter">${kopf || 'Kein Geburtsdatum und keine Telefonnummer hinterlegt'}</p>${eckdaten([
    ['Nächster Termin', start ? zeitText(tagUndZeit(start)) + (istReserviert(r) ? `\n${RESERVIERT_TEXT}` : '') : ohneTermin ? 'Keiner' : '', 'termin'],
    ['Verordnung', !rechte.verordnung ? '' : !vo || vo.status === 'laedt' ? 'Lädt …' : vo.status === 'fehler' ? NICHT_GELADEN : l.slice(0, 2).map(verordnungText).join('\n') || 'Keine laufende', 'verordnung'],
    ['Offen', postenStand?.status === 'fehler' ? NICHT_GELADEN : offen > 0 ? fmtEur(offen) : '', 'betrag'],
    ['Notiz', !rechte.notiz ? '' : notiz?.id === r.id ? notiz.text : { html: '<button type="button" class="ga-link" data-ga-akt="notiz-zeigen">Notiz anzeigen</button>' }, 'notiz'],
  ])}<div id="patZeiten"></div>${knoepfeHtml(planen
    ? { haupt: buchen, neben: [akte, ...mail] }
    : { haupt: akte, neben: [...(rechte.termin && !tot ? [buchen] : []), ...(tot ? [] : mail), ...(rechte.notiz ? [{ akt: 'notiz-schreiben', text: 'Notiz schreiben' }] : [])] })}
    <details class="ga-alles"${warAuf ? ' open' : ''}><summary>Alle Angaben</summary>${alleAngaben(r)}</details>`;
  mehr?.einsetzen(box);
  if (fokusZiel) /** @type {HTMLElement | null} */ (box.querySelector(fokusZiel))?.focus({ preventScroll: true });
  if (!sichtbar()) return;
  if (planen && rechte.verordnung && (!vo || vo.status === 'laedt' || l.length)) {
    const platz = el('patZeiten');
    if (platz) platz.innerHTML = kachelnLadenHtml('Freie Zeiten werden gesucht …');   // Platz halten, damit die Knöpfe nicht springen
  }
  if (!vo && rechte.verordnung || !posten) warten = setTimeout(() => ladeZusatz(r), 200);
  else if (vo?.status === 'ok' && planen && l.length) zeigeZeiten(r, l[0]);
}

/** Verordnung und Offene Posten — erst nach kurzer Ruhe, damit Blättern keine Abfragen stapelt. @param {Patient} r */
async function ladeZusatz(r) {
  const meiner = lauf, { supabase, ownerId, apiBase } = ctx.helfer;
  posten ||= ladeOffenePosten({ supabase, apiBase });
  const holeVo = async () => {
    if (!ctx.rechte.verordnung || verordnungen.has(r.id)) return;
    verordnungen.set(r.id, { status: 'laedt', liste: [] });
    const melder = mitFehlerMelder(supabase);
    /** @type {any[]} */
    let liste = [], fehler = false;
    try { liste = await ladeAktiveVerordnungen(melder.client, { ownerId, leadId: r.id, mitTerminen: true }); } catch (e) { fehler = true; console.warn('[patienten] Verordnung', e); }
    if (meiner === lauf) verordnungen.set(r.id, { status: fehler || melder.fehler() ? 'fehler' : 'ok', liste });
  };
  const [stand] = await Promise.all([posten, holeVo()]);
  if (meiner !== lauf) return;
  const neu = !postenStand;
  postenStand = stand;
  if (neu || gewaehlt === r.id) zeichneDetail();   // Beträge gelten für alle: auch zeichnen, wenn inzwischen jemand anderes gewählt ist
}

/** Freie Zeiten nur, wenn die Leistung feststeht — sonst wäre die Dauer geraten. @param {Patient} r @param {any} v */
async function zeigeZeiten(r, v) {
  const meiner = lauf, leistung = await ctx.aktionen.leistungFuer(heilmittel(v)).catch(() => null);
  if (meiner !== lauf || gewaehlt !== r.id) return;
  if (leistung) zeiten.zeige(/** @type {any} */ ({ id: r.id, service_id: leistung.id, services: leistung, business_id: r.business_id || null }));
  else { const platz = el('patZeiten'); if (platz) platz.innerHTML = ''; }
}

/** @param {Patient} r */
async function zeigeNotiz(r) {
  const meiner = lauf, { supabase, ownerId } = ctx.helfer;
  // Physio/Ergo/Logo: zuerst die Zeitleiste (0190), sonst stünde hier „Keine Notiz“, obwohl dokumentiert ist.
  const [{ data, error }, doku] = await Promise.all([
    supabase.from('patient_notes').select('therapist_notes, updated_at').eq('lead_id', r.id).eq('owner_id', ownerId).maybeSingle(),
    ctx.helfer.mitDoku ? ladeDoku(supabase, { ownerId, leadId: r.id }) : null,
  ]);
  if (meiner !== lauf || gewaehlt !== r.id) return;
  const kurz = kurzfassung(doku?.gruppen || []), eintrag = kurz.wichtig[0] || kurz.letzte[0];
  const text = String(eintrag?.text || data?.therapist_notes || '').trim(), stand = eintrag ? eintrag.datum : alsBerlinDatum(data?.updated_at);
  notiz = { id: r.id, text: doku?.fehler || (!eintrag && error) ? NICHT_GELADEN : !text ? 'Keine Notiz vorhanden'
    : `${text.length > NOTIZ_ZEICHEN ? `${text.slice(0, NOTIZ_ZEICHEN).trimEnd()} …` : text}${stand ? `\n${eintrag ? `${eintrag.wichtig ? 'Wichtig, ' : ''}dokumentiert am` : 'Notizen geändert am'} ${datumDe(stand)}` : ''}` };
  const knopf = el('patDetail')?.querySelector('[data-ga-akt="notiz-zeigen"]'), dd = knopf?.closest('dd, .pk-block--wert > p'); // Liste im alten, Block im neuen Design
  if (dd) dd.textContent = notiz.text;   // nur diese Zeile: Kacheln und Auswahl bleiben stehen
}

/** @param {Patient} r @param {{ datum: string, zeit: string } | null} z */
async function buche(r, z) {
  const v = laufende(verordnungen.get(r.id)?.liste || []).find(nochOffen);
  const leistung = v ? await ctx.aktionen.leistungFuer(heilmittel(v)).catch(() => null) : null;
  return ctx.aktionen.bucheTermin({
    patient_id: r.id, patient_name: ctx.helfer.displayName(r), prescription_id: v?.id, heilmittel: v && heilmittel(v), hausbesuch: v?.hausbesuch, service_id: leistung?.id,
    ...(z ? { start: `${z.datum}T${z.zeit}`, employee_id: beiWem.get(r.id)?.behandlerId } : {}),
  });
}

function verdrahten() {
  const huelle = el('patGeteilt');
  if (!huelle || huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, { waehle: (/** @type {HTMLElement} */ z) => {
    gewaehlt = z.dataset.gaId || null;
    notiz = null;
    if (gewaehlt) merkeZuletztPatient(ctx.helfer?.ownerId, gewaehlt);
    markiere(huelle, gewaehlt);
    markiereZuletzt(huelle, gewaehlt);
    zeichneDetail();
  } });
  mehrMenue('patListeMehr', () => ctx.aktionen.menue).einsetzen(huelle.querySelector('.ga-kopf'));
  mehr = mehrMenue('patMehr', () => {
    const r = aktueller();
    if (!r) return [];
    return [{ text: 'Angaben bearbeiten', tun: () => ctx.aktionen.bearbeite(r.id) },
      ...(ctx.rechte.notiz && (ctx.rechte.termin && !terminVon(r) && naechste || ctx.rechte.termin && ctx.rechte.mail) ? [{ text: 'Notiz schreiben', tun: () => ctx.aktionen.schreibeNotiz(r.id) }] : [])];
  });
  const feld = /** @type {HTMLInputElement | null} */ (el('leadSearch'));
  feld?.addEventListener('input', () => { suche = feld.value; if (suche.trim()) filter = ''; zeichneZuletzt(); zeichneListe(); });   // gesucht wird immer in allen
  verdrahteStart(huelle, { panel: 'kunden', tun: { anlegen: () => el('leadAddBtn')?.click() },
    filtere: (k) => { if (feld) feld.value = ''; suche = ''; setzeFilter(k); },
    zurStart: () => { gewaehlt = null; notiz = null; markiere(huelle, null); markiereZuletzt(huelle, null); if (ctx) zeichneDetail(); } });
  huelle.addEventListener('click', (e) => {
    const ziel = /** @type {HTMLElement} */ (e.target);
    if (ziel.closest('[data-hw-aktion="neu-laden"]')) { ctx.aktionen.neuLaden(); return; }
    if (ziel.closest('#leadFilterReset') && feld) { feld.value = ''; suche = ''; zeichneZuletzt(); zeichneListe(); feld.focus(); return; }
    if (ziel.closest('#leadEmpty [data-ga-akt="anlegen"]')) { el('leadAddBtn')?.click(); return; }
    const chip = /** @type {HTMLButtonElement | null} */ (ziel.closest('.ga-zuletzt-chip'));
    if (chip?.dataset.zuletztId) {
      gewaehlt = chip.dataset.zuletztId;
      notiz = null;
      merkeZuletztPatient(ctx.helfer?.ownerId, gewaehlt);
      markiere(huelle, gewaehlt);
      markiereZuletzt(huelle, gewaehlt);
      zeichneDetail();
      zeigePerson(huelle, true);
      return;
    }
    const b = /** @type {HTMLButtonElement | null} */ (ziel.closest('#patDetail :is([data-ga-akt],[data-ga-kachel])')), r = aktueller();
    if (!b || !r) return;
    if (b.dataset.gaKachel !== undefined) { zeiten.waehle(Number(b.dataset.gaKachel)); return; }
    const akt = b.dataset.gaAkt;
    if (akt === 'akte') { merkeZuletztPatient(ctx.helfer?.ownerId, r.id); ctx.aktionen.oeffneKarte(r.id); }
    else if (akt === 'notiz-zeigen') { b.disabled = true; zeigeNotiz(r); }
    else if (akt === 'notiz-schreiben') ctx.aktionen.schreibeNotiz(r.id);
    else if (akt === 'mail') ctx.aktionen.schreibeMail(r.id);
    else if (akt === 'mail-nachtragen') ctx.aktionen.bearbeite(r.id);
    else if (akt === 'status') ctx.aktionen.aendereStatus(ctx.daten().statusJePatient.get(r.id)?.verordnungId);
    else if (akt === 'zeiten-neu') zeiten.erneut();
    else if (akt === 'festlegen') buche(r, null);
    else if (akt === 'einbuchen') buche(r, zeiten.gewaehlt());
  });
}

/**
 * F11 (14.12.2026): wahrgenommene Termine bis jetzt — ohne künftige, abgesagte, nicht erschienene.
 * @param {{ start_time?: string, status?: string }[] | undefined} termine @param {Date} [jetzt]
 */
export function sitzungenBisher(termine, jetzt = new Date()) {
  return (termine || []).filter(t => (t.status === 'completed' || t.status === 'confirmed')
    && Date.parse(String(t.start_time)) <= jetzt.getTime()).length;
}

/**
 * Trifft die Suchanfrage diesen Patienten?
 *
 * Eine Praxis sucht auf drei Wegen, und alle drei müssen dasselbe Feld bedienen:
 * Name, Geburtsdatum (auch deutsch getippt: 12.3.1985) und Telefonnummer.
 *
 * Bei der Nummer zählen Festnetz UND Handy: wer eine Nummer im Kopf hat, weiss
 * nicht, in welchem der beiden Felder sie steht. Und `0170…` muss `+49170…`
 * finden — dieselbe Nummer, zwei Schreibweisen.
 *
 * @param {object} lead
 * @param {string} q
 * @param {{nameMitGeburt:Function, geburtsdatum:Function}} helfer
 */
export function patientPasstZurSuche(lead, q, helfer) {
  const query = (q || '').trim().toLowerCase();
  if (!query) return true;
  if (helfer.nameMitGeburt(lead).toLowerCase().includes(query)) return true;
  if ((lead.title || '').toLowerCase().includes(query)) return true;
  if (rufnamePasst(lead, query)) return true;

  const bd = helfer.geburtsdatum(lead);
  let iso = '', de = '', deKurz = '';
  const m = bd ? String(bd).match(/^(\d{4})-(\d{2})-(\d{2})/) : null;
  if (m) {
    iso = m[0];
    de = `${m[3]}.${m[2]}.${m[1]}`;          // 12.03.1985
    deKurz = `${+m[3]}.${+m[2]}.${m[1]}`;    // 12.3.1985
  } else {
    const mDe = bd ? String(bd).match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/) : null;
    if (mDe) {
      const tag = mDe[1].padStart(2, '0'), monat = mDe[2].padStart(2, '0');
      iso = `${mDe[3]}-${monat}-${tag}`;
      de = `${tag}.${monat}.${mDe[3]}`;
      deKurz = `${+mDe[1]}.${+mDe[2]}.${mDe[3]}`;
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(query)) return iso === query;
  if (de && (de.includes(query) || deKurz.includes(query))) return true;

  const ziffern = query.replace(/\D/g, '');
  if (ziffern.length >= 3) {
    const roh  = [lead.phone, lead.handy].map(v => String(v || '').replace(/\D/g, '')).join(' ');
    const norm = [lead.phone_normalized, lead.handy_normalized].map(v => String(v || '').replace(/\D/g, '')).join(' ');
    if (roh.includes(ziffern) || norm.includes(ziffern)) return true;
    const mitVorwahl = ziffern.startsWith('0') ? '49' + ziffern.slice(1) : null;
    if (mitVorwahl && (roh.includes(mitVorwahl) || norm.includes(mitVorwahl))) return true;
  }
  return false;
}
