/**
 * warteliste-ansicht.js — Seite „Warteliste": links die Wartenden, rechts eine Person.
 *
 * Warum es das gibt
 * ─────────────────
 * Die Warteliste zeigte bis zum 03.09.2026 ausschliesslich `status = 'waiting'`.
 * Das war richtig, solange niemand vermittelt wurde. Seit ein abgesagter Termin
 * per Klick an einen Nachrücker gehen kann (`module/warteliste-nachruecker.js`),
 * ist es ein Loch: in dem Moment, in dem jemand den Platz annimmt, wird sein
 * Eintrag `matched` — und verschwindet vom Bildschirm.
 *
 * Menschen sagen aber danach ab. Der Nachrücker meldet sich nicht, kann doch
 * nicht, wird wieder krank. Bisher gab es dann keinen Weg zurück: der Wartende
 * war unsichtbar und musste neu eingetragen werden — mit neuem Datum, also
 * hinten in der Reihe, obwohl er in Wahrheit am längsten wartet.
 *
 * Deshalb zwei Ansichten auf dieselbe Liste, umschaltbar, und in der zweiten
 * ein Weg zurück. Die Umschaltung ist bewusst kein Filterfeld: es gibt genau
 * zwei Zustände, die jemanden interessieren, und ein Reiterpaar zeigt beide,
 * ohne dass man erst etwas eintippen muss.
 *
 * (`cancelled` fehlt absichtlich. Ein abgesagter Wartelisten-Eintrag ist
 * erledigt; ihn zu zeigen hiesse, den Bildschirm mit Vergangenheit zu füllen.)
 *
 * Seit 22.12.2026 im geteilten Aufbau (module/geteilte-ansicht.js): rechts stehen freie Zeiten, die zum
 * Wunsch passen. Gebucht wird weiter im Dialog (module/warteliste-einbuchen.js), hier nur vorbelegt.
 */

import { istAbgelaufen, teamName } from './warteliste-zusatzfelder.js?v=20261209d1';
import { eintragHtml, esc, hinweisHtml, knoepfeHtml, markiere, mehrMenue, paareHtml, verdrahteListe, zeigePerson, zurueckHtml } from './geteilte-ansicht.js?v=20261223kd1';
import { verdrahteStart, zeigeFilter, zeigeStart, zurStartHtml } from './start-ansicht.js?v=20261227st5';
import { zeitenWahl } from './freie-zeiten-wahl.js?v=20261223kd1';
import { alsBerlinDatum } from './berlin-datum.js';
import { datumDe } from './datum.js?v=20261001a';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
export { fuelleWartelisteZusatz, leseWartelisteZusatz } from './warteliste-zusatzfelder.js?v=20261209d1';

/** @typedef {Record<string, any>} Eintrag */
/** @typedef {import('./freie-zeiten-wahl.js').FreieZeit} FreieZeit */

const TITEL = 'Warteliste';
const el = (/** @type {string} */ id) => document.getElementById(id);
const heuteBerlin = () => alsBerlinDatum(new Date().toISOString());
const uhr = (/** @type {any} */ z) => (z ? String(z).slice(0, 5) : '');

// ── Texte (reine Rechnung) ───────────────────────────────────────────────

/** @param {Eintrag} e */
export function patientName(e) {
  const l = e.leads;
  return (l && (`${l.first_name || ''} ${l.last_name || ''}`.trim() || l.title)) || 'Ohne Namen';
}

/** „heute", „1 Tag", „9 Tage", „5 Wochen", „3 Monate". @param {string | null | undefined} iso @param {string} [heute] */
export function wartezeit(iso, heute = heuteBerlin()) {
  if (!iso) return '';
  const tage = Math.round((Date.parse(`${heute}T12:00:00Z`) - Date.parse(`${alsBerlinDatum(iso)}T12:00:00Z`)) / 86400000);
  if (tage <= 0) return 'heute';
  if (tage < 14) return tage === 1 ? '1 Tag' : `${tage} Tage`;
  if (tage < 70) return `${Math.floor(tage / 7)} Wochen`;
  return `${Math.floor(tage / 30.4)} Monate`;
}

/** „Mo", „Mo oder Mi", „Mo, Mi oder Fr"; leer = jeder Tag. @param {Eintrag} e */
export function tageText(e) {
  const t = Array.isArray(e.preferred_days) ? e.preferred_days.map(String) : [];
  return t.length < 2 ? t.join('') : `${t.slice(0, -1).join(', ')} oder ${t[t.length - 1]}`;
}

/** Uhrzeitwunsch; das vorbelegte 08–18 Uhr der Maske ist kein Wunsch. @param {Eintrag} e @param {boolean} [kurz] */
export function uhrzeitText(e, kurz = false) {
  const von = uhr(e.preferred_time_from), bis = uhr(e.preferred_time_to);
  if (von && bis && von <= '08:00' && bis >= '18:00') return '';
  if (kurz && bis && bis <= '12:30') return 'vormittags';
  if (kurz && von >= '12:00' && (!bis || bis >= '16:00')) return 'nachmittags';
  if (von && bis) return `${von} bis ${bis} Uhr`;
  return von ? `ab ${von} Uhr` : bis ? `bis ${bis} Uhr` : '';
}

/** Der eine Satz unter dem Namen. Rot nur, wenn es eilt oder der Wunsch abgelaufen ist. @param {Eintrag} e @param {string} [heute] */
export function satzVon(e, heute = heuteBerlin()) {
  if (e.status !== 'matched' && istAbgelaufen(e, heute)) return { text: `Wunsch abgelaufen am ${datumDe(e.gueltig_bis)}`, rot: true };
  // Zeit zuerst: Bei langen Leistungsnamen schneidet die Zeile hinten ab.
  const wunsch = [tageText(e), uhrzeitText(e, true), e.services?.title].filter(Boolean);
  const dringend = e.status !== 'matched' && Number(e.priority) === 3;
  return { text: [dringend && 'Dringend', ...(wunsch.length ? wunsch : ['Jede Zeit passt'])].filter(Boolean).join(', '), rot: dringend };
}

/** Zeilen der Startansicht: wen kann man anrufen? Abgelaufenes ist Aufräumen und zählt nur dort (physio, 27.12.2026). */
export const WARTE_LAGEN = /** @type {Record<string, { titel: string, text: string, trifft: (e: Eintrag, heute: string) => boolean }>} */ ({
  dringend: { titel: 'Dringend', text: 'Zuerst anrufen, wenn etwas frei wird', trifft: (e, heute) => Number(e.priority) === 3 && !istAbgelaufen(e, heute) },
  flexibel: { titel: 'Zeitlich flexibel', text: 'Ohne Wunschzeit, passt in jede Lücke', trifft: (e, heute) => !tageText(e) && !uhrzeitText(e) && !istAbgelaufen(e, heute) },
  abgelaufen: { titel: 'Wunschzeitraum vorbei', text: 'Nachfragen oder von der Liste nehmen', trifft: (e, heute) => !!istAbgelaufen(e, heute) },
});

/** Behauptet nur dann „passt zum Wunsch", wenn es einen Wunsch gibt und jede Kachel ihn trifft. @param {Eintrag} e @param {FreieZeit[]} drei @param {string} person */
export function zeitenFrage(e, drei, person) {
  const bei = person ? ` bei ${person}` : '';
  const wunsch = tageText(e) || uhrzeitText(e);
  return wunsch && drei.every((z) => z.passt !== false) ? `Freie Zeiten${bei}, die zum Wunsch passen` : `Nächste freie Zeiten${bei}`;
}

const zeitpunkt = (/** @type {string} */ iso) => new Date(iso).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** @param {Eintrag} e @param {any[]} team @param {string} heute @returns {Array<[string, any, boolean?]>} */
function angaben(e, team, heute) {
  const vermittelt = e.status === 'matched';
  const wer = e.behandler_id ? team.find((m) => m.id === e.behandler_id) : null;
  const prio = Number(e.priority) || 1;
  return [
    ['Dringlichkeit', vermittelt || prio === 1 ? '' : prio === 3 ? 'Dringend' : 'Hoch', prio === 3],
    ['Leistung', [e.services?.title, e.dauer_min && `${e.dauer_min} Min.`].filter(Boolean).join(', ')],
    ['Wunschzeit', [tageText(e), uhrzeitText(e)].filter(Boolean).join(', ') || 'Jede Zeit passt'],
    ['Möchte zu', wer ? teamName(wer) : ''],
    ['Standort', e.businesses?.business_name],
    ['Wartet seit', e.created_at && datumDe(alsBerlinDatum(e.created_at))],
    ['Gültig bis', e.gueltig_bis && datumDe(e.gueltig_bis), !vermittelt && istAbgelaufen(e, heute)],
    [vermittelt ? 'Vermittelt' : 'Kontaktiert', e.notified_at && `${zeitpunkt(e.notified_at)} Uhr`],
    ['Notiz', e.notes],
  ];
}

// ── Zustand und Zeichnung ────────────────────────────────────────────────

/**
 * @typedef {object} Weg
 * @property {(eintrag: any, vorgabe: { datum: string, zeit: string, behandlerId?: string } | null) => any} [aufEinbuchen]
 * @property {(id?: string) => any} [aufZurueck]
 * @property {(id: string) => any} [aufBearbeiten]
 * @property {(id: string) => any} [aufEntfernen]
 * @property {() => any} [aufNeuLaden]
 * @property {(eintrag: any) => Promise<{ zeiten: FreieZeit[], behandlerId: string, person: string }>} [freieZeiten]
 */

/** @type {Weg} */
let weg = {};
/** @type {Eintrag[]} */
let zeilen = [];
/** @type {any[]} */
let teamListe = [];
/** @type {string | null} */
let gewaehlt = null;
let filter = '', fehlt = false;
/** @type {ReturnType<typeof mehrMenue> | null} */
let mehr = null;
/** Bei wem die gezeigten Zeiten frei sind. @type {Map<string, { behandlerId: string, person: string }>} */
const beiWem = new Map();

const zeiten = zeitenWahl({
  detail: 'wlDetail', platz: 'wlZeiten',
  frage: (/** @type {Eintrag & { id: string }} */ e, /** @type {FreieZeit[]} */ drei) => zeitenFrage(e, drei, beiWem.get(e.id)?.person || ''),
  leer: 'In den nächsten zwei Wochen ist nichts Passendes frei.',
  laden: async (/** @type {Eintrag & { id: string }} */ e) => {
    const r = await weg.freieZeiten?.(e);
    if (r) beiWem.set(e.id, { behandlerId: r.behandlerId, person: r.person });
    return r?.zeiten || [];
  },
});

const aktueller = () => zeilen.find((e) => e.id === gewaehlt) || null;

/** Welcher Reiter ist gewählt? Steht im DOM, damit niemand den Zustand doppelt hält. */
export function wartelisteStatus() {
  const aktiv = /** @type {HTMLElement | null} */ (document.querySelector('#wlStatusTabs [data-wl-status][aria-pressed="true"]'));
  return aktiv?.dataset.wlStatus === 'matched' ? 'matched' : 'waiting';
}

/** Reiter setzen und die Liste leeren, bis die passende Antwort da ist. @param {string} status */
export function setzeWartelisteStatus(status) {
  document.querySelectorAll('#wlStatusTabs [data-wl-status]').forEach((b) => b.setAttribute('aria-pressed', String(/** @type {HTMLElement} */ (b).dataset.wlStatus === status)));
  zeiten.stoppe(true);
  zeilen = []; gewaehlt = null; filter = '';
  const liste = el('wlTableBody'), detail = el('wlDetail');
  if (liste) liste.innerHTML = hinweisHtml('Lädt …');
  if (detail) detail.innerHTML = '';
  zeigeFilter(el('wlGeteilt'), '');
  zeigeStart(el('wlGeteilt'), { titel: status === 'matched' ? 'Vermittelt' : TITEL, unter: 'Wird geladen …' });
  meldung('', '');
}

/** Satz über der Liste (Anzahl) und Satz statt der Liste (leer). @param {string} anzahl @param {string} leer */
function meldung(anzahl, leer) {
  const summe = el('wlSummary'), kasten = el('wlEmpty'), text = el('wlEmptyText');
  if (summe) { summe.textContent = anzahl; summe.hidden = !anzahl; }
  if (text) text.textContent = leer;
  if (kasten) kasten.hidden = !leer;
}

function verdrahten() {
  const huelle = el('wlGeteilt');
  if (!huelle || huelle.dataset.gaVerdrahtet) return;
  verdrahteListe(huelle, { waehle: (/** @type {HTMLElement} */ z) => { gewaehlt = z.dataset.gaId || null; markiere(el('wlTableBody'), gewaehlt); zeichneDetail(); } });
  verdrahteStart(huelle, { panel: 'warteliste', tun: { neu: () => el('wlAddBtn')?.click() },
    filtere: (/** @type {string} */ k) => { filter = k; zeichneListe(); zeichneDetail(); },
    zurStart: () => { gewaehlt = null; filter = ''; zeichneListe(); zeichneDetail(); } });
  mehr = mehrMenue('wlMehr', () => {
    const e = aktueller();
    return e && weg.aufEntfernen ? [{ text: 'Von der Warteliste entfernen', tun: () => weg.aufEntfernen?.(e.id) }] : [];
  });
  el('wlTableBody')?.addEventListener('click', (ev) => { if (/** @type {HTMLElement} */ (ev.target).closest('[data-hw-aktion="neu-laden"]')) weg.aufNeuLaden?.(); });
  el('wlDetail')?.addEventListener('click', async (ev) => {
    const b = /** @type {HTMLButtonElement | null} */ (/** @type {HTMLElement} */ (ev.target).closest('[data-ga-akt],[data-ga-kachel]'));
    const e = aktueller();
    if (!b || !e) return;
    if (b.dataset.gaKachel !== undefined) { zeiten.waehle(Number(b.dataset.gaKachel)); return; }
    const akt = b.dataset.gaAkt;
    if (akt === 'zeiten-neu') zeiten.erneut();
    else if (akt === 'bearbeiten') weg.aufBearbeiten?.(e.id);
    else if (akt === 'festlegen') weg.aufEinbuchen?.(e, null);
    else if (akt === 'einbuchen') {
      const z = zeiten.gewaehlt();
      weg.aufEinbuchen?.(e, z && { datum: z.datum, zeit: z.zeit, behandlerId: beiWem.get(e.id)?.behandlerId });
    } else if (akt === 'zurueck') {
      b.disabled = true;
      try { await weg.aufZurueck?.(e.id); } finally { b.disabled = false; }
    }
  });
}

/**
 * Liste und rechte Seite für den gewählten Reiter zeichnen. Die Auswahl bleibt über das Neuladen erhalten.
 * @param {{ rows?: any[], status?: string, team?: any[], fehler?: boolean } & Weg} [o]
 */
export function rendereWarteliste({ rows = [], status = 'waiting', team = [], fehler = false, ...wege } = {}) {
  const liste = el('wlTableBody');
  if (!liste) return;
  // Späte Antwort für den ANDEREN Reiter verwerfen. Beim Öffnen lädt das Panel
  // „Wartend"; wer sofort auf „Vermittelt" klickt, bekam dessen (leere) Antwort
  // zuerst — und danach überschrieb die langsamere „Wartend"-Antwort die Liste,
  // während der Reiter auf „Vermittelt" stand (QA 26.09.2026: „Tabs filtern nicht").
  if (document.querySelector('#wlStatusTabs [data-wl-status]') && status !== wartelisteStatus()) return;
  weg = wege; teamListe = team;
  verdrahten();
  zeiten.stoppe(true);
  fehlt = fehler;
  zeilen = fehler ? [] : rows.map((r) => ({ ...r, status: r.status || status }));
  if (!aktueller()) { gewaehlt = null; if (el('wlGeteilt')?.classList.contains('ga--auf')) zeigePerson(el('wlGeteilt'), false); }
  zeichneListe();
  zeichneDetail();
}

function zeichneListe() {
  const liste = el('wlTableBody');
  if (!liste) return;
  const vermittelt = wartelisteStatus() === 'matched', heute = heuteBerlin(), lage = vermittelt ? undefined : WARTE_LAGEN[filter];
  let treffer = lage ? zeilen.filter((e) => lage.trifft(e, heute)) : zeilen;
  if (lage && !treffer.length) { filter = ''; treffer = zeilen; }   // der letzte ist erledigt
  zeigeFilter(el('wlGeteilt'), lage && filter ? lage.titel : '', treffer.length);
  liste.innerHTML = fehlt ? fehlerHtml('Die Warteliste konnte nicht geladen werden. Bitte Verbindung prüfen.')
    : treffer.map((e) => {
      const satz = satzVon(e, heute);
      // Vermittelt: es zählt, WANN vermittelt wurde, nicht wann eingetragen.
      const rechts = vermittelt ? datumDe(alsBerlinDatum(e.notified_at || e.created_at)) : wartezeit(e.created_at, heute);
      return eintragHtml({ id: e.id, name: patientName(e), rechts, unten: satz.text, rot: satz.rot, aktiv: e.id === gewaehlt });
    }).join('');
  const n = zeilen.length;
  meldung(n > 1 && !(lage && filter) ? (vermittelt ? `${n} vermittelt` : `${n} Personen warten`) : '',
    n || fehlt ? '' : vermittelt ? 'Noch niemand aus der Warteliste vermittelt.' : 'Niemand wartet auf einen Termin.');
}

/** Anzahlen statt Namen, solange niemand gewählt ist. */
function zeichneStart() {
  const huelle = el('wlGeteilt'), n = zeilen.length, heute = heuteBerlin();
  if (wartelisteStatus() === 'matched') {
    zeigeStart(huelle, { titel: 'Vermittelt', unter: fehlt ? 'Nicht geladen' : n === 1 ? '1 Person' : `${n} Personen`, hinweis: 'Sagt jemand wieder ab, setzen Sie die Person hier zurück auf die Warteliste.' });
    return;
  }
  const seit = zeilen.map((e) => String(e.created_at || '')).filter(Boolean).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  zeigeStart(huelle, {
    titel: TITEL, unter: fehlt ? '' : !n ? 'Wer früher kommen möchte, steht hier, bis ein Termin frei wird.' : n === 1 ? '1 Person wartet' : `${n} Personen warten`,
    zeilen: !n && !fehlt ? [] : Object.entries(WARTE_LAGEN).map(([k, l]) => ({ schluessel: k, titel: l.titel, text: l.text, rot: k === 'dringend', zahl: fehlt ? null : zeilen.filter((e) => l.trifft(e, heute)).length })),
    fakten: n ? [['Längste Wartezeit', wartezeit(seit, heute)]] : [],
    aktiv: filter, ruhig: 'Niemand ist dringend, alle haben eine Wunschzeit.', aktion: { akt: 'neu', text: 'Auf die Warteliste setzen' },
    hinweis: 'Wenn Sie eine Person wählen, stehen rechts die freien Zeiten, die zum Wunsch passen.',
  });
}

function zeichneDetail() {
  const box = el('wlDetail');
  if (!box) return;
  zeiten.stoppe();
  const e = aktueller();
  box.hidden = !e;
  if (!e) { box.innerHTML = ''; zeichneStart(); return; }
  zeigeStart(el('wlGeteilt'), null);
  const vermittelt = e.status === 'matched', heute = heuteBerlin();
  const tel = String(e.leads?.phone || '').trim();
  const kopf = [tel && `<a href="tel:${esc(tel.replace(/[^\d+]/g, ''))}">${esc(tel)}</a>`, esc(e.leads?.email)].filter(Boolean).join(', ');
  box.innerHTML = `${zurStartHtml()}${zurueckHtml(TITEL)}<h2>${esc(patientName(e))}</h2><p class="ga-unter">${kopf || 'Keine Kontaktdaten hinterlegt'}</p>${
    paareHtml(angaben(e, teamListe, heute))}<div id="wlZeiten"></div>${knoepfeHtml(vermittelt
    ? { haupt: weg.aufZurueck ? { akt: 'zurueck', text: 'Zurück auf die Warteliste' } : null }
    : { haupt: weg.aufEinbuchen ? { akt: 'festlegen', text: 'Termin festlegen' } : null, neben: [{ akt: 'bearbeiten', text: 'Bearbeiten' }] })}`;
  if (vermittelt) return;
  mehr?.einsetzen(box);
  if (weg.freieZeiten && weg.aufEinbuchen) zeiten.zeige(/** @type {any} */ (e));
}

/**
 * Setzt die Leistung im Warteliste-Formular. Die Auswahlliste zeigt nur Leistungen des Standorts aus der
 * Kopfzeile; gehört die gespeicherte Leistung zu einem anderen Standort, blieb das Feld leer und beim
 * Speichern wurde leicht die falsche Standort-Variante gewählt (09.12.2026). Dann als eigene Option ergänzen.
 * @param {HTMLSelectElement | null} sel
 * @param {string | null | undefined} serviceId
 * @param {string | null | undefined} titel
 */
export function setzeWartelisteLeistung(sel, serviceId, titel) {
  if (!sel) return;
  const id = serviceId ? String(serviceId) : '';
  if (id && !Array.from(sel.options).some((o) => o.value === id)) {
    const opt = (sel.ownerDocument || document).createElement('option');
    opt.value = id;
    opt.textContent = `${titel || 'Leistung'} (anderer Standort)`;
    sel.appendChild(opt);
  }
  sel.value = id;
}
