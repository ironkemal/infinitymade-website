/**
 * kalender-monat.js — die Monatsübersicht des Terminkalenders.
 *
 * Warum es das gibt
 * ─────────────────
 * Die Monatsansicht konnte bis zum 22.08.2026 genau eines: auf einen Tag
 * klicken und in die Tagesansicht springen. Anlegen ging nicht, und die
 * Termin-Pillen waren nicht anklickbar — man sah, dass etwas da ist, kam aber
 * nicht heran.
 *
 * Zwei Gesten auf derselben Kachel
 * ────────────────────────────────
 * Einfachklick springt in den Tag (so war es immer, das sitzt in den Fingern),
 * Doppelklick legt einen Termin an. Beides auf demselben Element geht nur mit
 * einer kleinen Verzögerung: ohne sie wäre die Monatsansicht beim Doppelklick
 * schon weg, bevor der zweite Klick ankommt. Der Timer lebt hier im Modul und
 * nicht als globale Variable in `dashboard.js` — er gehört niemandem sonst.
 *
 * Der Monat kennt keine Uhrzeit. Der Doppelklick setzt deshalb 09:00 als
 * sichtbaren Startwert, den man ändert — geraten wird nichts.
 *
 * Konsey 2026-08-13: neuer Code kommt in ein eigenes Modul.
 */

import { mitarbeiterKuerzel } from './raum-streifen.js?v=20261214e1';
import { aufLangenDruck } from './langer-druck.js?v=20260822';
import { alsISODatum } from './datum.js?v=20261001a';
import { ladeAbwesenheiten, abwesendeMitarbeiterIds } from './abwesenheit.js?v=20261228m3';
import { ganzZu, ladeVerfuegbarkeit, zeigeLegende } from './kalender-verfuegbarkeit.js?v=20261230of5';
import { alsBerlinDatum } from './berlin-datum.js';
import { blockerKlasse, blockerTitel, istInternerBlocker } from './kalender-blocker-regel.js?v=20261228bi1';
import { anzeigeName } from './kalender-block.js?v=20261230of5';
import { parseNameMitGeburt } from './termin-patient-bezug.js?v=20261228rv1';
import { termineDesStandorts } from './standort-plan-laden.js?v=20261209sr1';
import { zeigeStandortHinweis, zeigeKalenderFehler } from './kalender-standort-hinweis.js?v=20261225bt2';

const MONATE_DE = [
  'Januar', 'Februar', 'März', 'April', 'Mai', 'Juni',
  'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember',
];
const WOCHENTAGE = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

/** Wie viele Termine je Kachel gezeigt werden, bevor „+N" erscheint. */
const MAX_PILLEN = 3;

/** Wartezeit, in der ein zweiter Klick den Sprung noch abfangen kann. */
export const SPRUNG_VERZOEGERUNG_MS = 250;

/**
 * Die Kacheln eines Monats, Montag zuerst, vorne und hinten mit den Tagen der
 * Nachbarmonate aufgefüllt, bis volle Wochen entstehen.
 *
 * Ausgelagert und exportiert, weil hier die Fehler sitzen, die man im
 * Bildschirmfoto nicht sieht: der Sonntag als Wochenstart, der 1. eines
 * Monats, der auf einen Sonntag fällt, und die sechste Zeile im März.
 */
export function monatsKacheln(year, month) {
  const ersterTag = new Date(year, month, 1);
  // getDay(): 0 = Sonntag. Umrechnen auf Montag = 0.
  const startVersatz = (ersterTag.getDay() + 6) % 7;

  const tageImMonat = new Date(year, month + 1, 0).getDate();
  const tageVormonat = new Date(year, month, 0).getDate();

  const kacheln = [];
  for (let i = 0; i < startVersatz; i++) {
    kacheln.push({
      date: new Date(year, month - 1, tageVormonat - startVersatz + i + 1),
      otherMonth: true,
    });
  }
  for (let d = 1; d <= tageImMonat; d++) {
    kacheln.push({ date: new Date(year, month, d), otherMonth: false });
  }
  while (kacheln.length % 7 !== 0) {
    kacheln.push({
      date: new Date(year, month + 1, kacheln.length - tageImMonat - startVersatz + 1),
      otherMonth: true,
    });
  }
  return kacheln;
}

let sprungTimer = null;
let langdruckVerdrahtet = false;
let letzterStand = { onTagDoppelklick: null };
let laufendeAbfrage = 0;

/** Bricht einen wartenden Sprung ab — der Doppelklick hat gewonnen. */
function sprungAbbrechen() {
  if (sprungTimer) { clearTimeout(sprungTimer); sprungTimer = null; }
}

/**
 * Zeichnet die Monatsansicht neu.
 *
 * @param {object} o
 * @param {object}   o.supabase
 * @param {number}   o.year
 * @param {number}   o.month           0-basiert, wie bei Date
 * @param {string}   o.ownerId
 * @param {string|null} [o.businessId] Gespeicherter Terminstandort; null erhält die Praxisansicht.
 * @param {Array<number|string>} [o.geschlosseneTage]  businesses.closed_days des Standorts (0 = Sonntag)
 * @param {Array}    o.teamMembers
 * @param {string}   o.calEmpFilter
 * @param {function} o.farbeFuer       (booking) => { flaeche, rand }
 * @param {function} o.onTagEinfachklick (date) => void
 * @param {function} o.onTagDoppelklick  ({ dateStr, date }) => void
 * @param {function} o.onTerminKlick     (booking) => void
 * @param {function} [o.setzeDatumsLabel] (text) => void
 * @param {function} [o.neuLaden]         () => void, „Erneut laden" nach einem Ladefehler
 */
export async function renderMonat({
  supabase,
  year,
  month,
  ownerId,
  businessId = null,
  geschlosseneTage = [],
  teamMembers = [],
  calEmpFilter = 'all',
  farbeFuer,
  onTagEinfachklick,
  onTagDoppelklick,
  onTerminKlick,
  setzeDatumsLabel,
  neuLaden = () => {},
}) {
  const meins = ++laufendeAbfrage;
  const header = document.getElementById('monthGridHeader');
  const grid = document.getElementById('monthGrid');
  if (!header || !grid) return;

  header.innerHTML = WOCHENTAGE.map(d => `<div>${d}</div>`).join('');

  // Auf dem Tablet gibt es keinen Doppelklick. Der Zuhörer hängt am Raster,
  // das über das Neuzeichnen hinweg bestehen bleibt.
  letzterStand = { onTagDoppelklick };
  if (!langdruckVerdrahtet) {
    langdruckVerdrahtet = true;
    aufLangenDruck(grid, '.month-cell', (zelle, ev) => {
      // Auf einer Pille gehört der lange Druck dem Kontextmenü.
      if (ev.target?.closest?.('.month-event-pill')) return;
      sprungAbbrechen();
      const rueckruf = letzterStand.onTagDoppelklick;
      if (rueckruf && zelle.dataset.datum) {
        rueckruf({ dateStr: zelle.dataset.datum, date: new Date(zelle.dataset.datum + 'T12:00:00') });
      }
    });
  }

  const kacheln = monatsKacheln(year, month);
  const heute = alsISODatum(new Date());

  const mitarbeiter = calEmpFilter === 'all'
    ? teamMembers
    : teamMembers.filter(e => e.id === calEmpFilter);
  const empIds = mitarbeiter.map(e => e.id);

  const { data: geladeneTermine, error } = await supabase.from('bookings')
    .select('id,user_id,business_id,service_id,start_time,customer_name,status,is_group,group_parent_id,services(title,color,code,is_internal)')
    .eq('owner_id', ownerId)
    .gte('start_time', new Date(year, month, 1).toISOString())
    .lte('start_time', new Date(year, month + 1, 0, 23, 59, 59).toISOString())
    // Leere Liste würde zu einem ungültigen in.() werden.
    .in('user_id', empIds.length ? empIds : ['none'])
    .neq('status', 'cancelled');
  if (meins !== laufendeAbfrage) return;
  if (error) { grid.innerHTML = ''; if (setzeDatumsLabel) setzeDatumsLabel(`${MONATE_DE[month]} ${year}`); zeigeKalenderFehler(() => neuLaden()); return; }
  const bookings = termineDesStandorts(geladeneTermine || [], businessId);
  zeigeStandortHinweis(geladeneTermine, bookings);  // #372: ausgeblendete Termine nennen

  const monatsStart = new Date(year, month, 1);
  const monatsEnd = new Date(year, month + 1, 0, 23, 59, 59);
  const [abwesenheiten, plan] = await Promise.all([
    ladeAbwesenheiten(supabase, { empIds, vonISO: monatsStart.toISOString(), bisISO: monatsEnd.toISOString() }),
    ladeVerfuegbarkeit(supabase, { ownerId, empIds, von: alsISODatum(monatsStart), bis: alsISODatum(monatsEnd), geschlossen: geschlosseneTage }),
  ]);
  if (meins !== laufendeAbfrage) return;
  zeigeLegende(plan, { monat: true });

  if (setzeDatumsLabel) setzeDatumsLabel(`${MONATE_DE[month]} ${year}`);

  grid.innerHTML = '';

  kacheln.forEach(({ date, otherMonth }) => {
    const ds = alsISODatum(date);

    const zelle = document.createElement('div');
    zelle.className = 'month-cell'
      + (otherMonth ? ' month-cell--other-month' : '')
      + (ds === heute ? ' month-cell--today' : '');
    zelle.dataset.datum = ds;
    if (!otherMonth && ganzZu(plan, { empIds, datum: ds })) {
      zelle.classList.add('kv-tag-zu');
      zelle.title = 'Nicht verfügbar';
    }

    const tagesZahl = document.createElement('div');
    tagesZahl.className = 'month-cell-day';
    tagesZahl.textContent = String(date.getDate());
    zelle.appendChild(tagesZahl);

    // Abwesenheit (Urlaub/Krank/Frei/Elternzeit, `time_offs`). Die Kachel ist
    // zu knapp für einen Namen pro Mitarbeiter — ein kurzes Badge, der volle
    // Name steht im title-Tooltip.
    const abwesendeIds = abwesendeMitarbeiterIds(abwesenheiten, ds);
    if (abwesendeIds.length) {
      const namen = mitarbeiter
        .filter(e => abwesendeIds.includes(e.id))
        .map(e => e.business_name || e.email?.split('@')[0] || '—');
      const badge = document.createElement('div');
      badge.className = 'month-absent-badge';
      badge.textContent = namen.length === 1 ? `Abwesend: ${namen[0]}` : `Abwesend (${namen.length})`;
      badge.title = namen.join(', ');
      zelle.appendChild(badge);
    }

    const wrap = document.createElement('div');
    wrap.className = 'month-cell-events';

    // Berliner Tag, nicht der UTC-Präfix: ein Termin um 00:30 lag sonst am Vortag.
    const tagesTermine = (bookings || []).filter(b => b.start_time && alsBerlinDatum(new Date(b.start_time)) === ds);

    tagesTermine.slice(0, MAX_PILLEN).forEach(b => {
      const farben = farbeFuer ? farbeFuer(b) : {};
      const pille = document.createElement('div');
      pille.className = 'month-event-pill' + blockerKlasse(b);
      // Das Kontextmenü liest den Termin vom Element.
      pille._termin = b;
      pille.style.backgroundColor = farben.flaeche || 'var(--primary)';
      pille.style.setProperty?.('--kalender-termin-farbe', farben.flaeche || 'var(--primary)');   // neues Design mischt daraus eine helle Fläche
      pille.style.borderLeft = `4px solid ${farben.rand || farben.flaeche || 'var(--primary)'}`;
      // Uhrzeit + Patient statt nur der Leistung — in der Monatsansicht war nicht
      // zu erkennen, wer wann kommt (canli-test 20.10.2026). Leistung im Tooltip.
      const uhr = (d) => new Date(d).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
      const wer = istInternerBlocker(b) ? blockerTitel(b) : anzeigeName(parseNameMitGeburt(b.customer_name).name || b.customer_name) || b.services?.title || 'Termin';
      pille.textContent = `${uhr(b.start_time)} ${wer}`;
      const person = mitarbeiter.length > 1 ? mitarbeiter.find((e) => e.id === b.user_id)?.business_name || '' : '';
      if (person) { const k = document.createElement('span'); k.className = 'kal-wer'; k.textContent = mitarbeiterKuerzel(person); pille.append(k); }
      // `wer` statt `customer_name`: dort hängt das ISO-Geburtsdatum am Namen (canli-test Regression 3).
      pille.title = [b.end_time ? `${uhr(b.start_time)}–${uhr(b.end_time)}` : uhr(b.start_time), wer, b.services?.title, b.status === 'pending' && 'Reserviert', person].filter(Boolean).join(' · ');
      // Die Pille zeigt einen konkreten Termin — dann soll sie ihn auch öffnen,
      // statt nur in den Tag zu springen.
      pille.addEventListener('click', (ev) => {
        ev.stopPropagation();
        sprungAbbrechen();
        if (onTerminKlick) onTerminKlick(b);
      });
      pille.addEventListener('dblclick', (ev) => ev.stopPropagation());
      wrap.appendChild(pille);
    });

    if (tagesTermine.length > MAX_PILLEN) {
      const mehr = document.createElement('div');
      mehr.className = 'month-cell-more';
      mehr.textContent = `+${tagesTermine.length - MAX_PILLEN}`;
      wrap.appendChild(mehr);
    }

    zelle.appendChild(wrap);

    zelle.addEventListener('click', () => {
      sprungAbbrechen();
      sprungTimer = setTimeout(() => {
        sprungTimer = null;
        if (onTagEinfachklick) onTagEinfachklick(date);
      }, SPRUNG_VERZOEGERUNG_MS);
    });

    zelle.addEventListener('dblclick', () => {
      sprungAbbrechen();
      if (onTagDoppelklick) onTagDoppelklick({ dateStr: ds, date });
    });

    grid.appendChild(zelle);
  });
}
