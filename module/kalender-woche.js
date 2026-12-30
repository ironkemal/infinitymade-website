/**
 * kalender-woche.js — die Wochenansicht des Terminkalenders.
 *
 * Warum es das gibt
 * ─────────────────
 * Die Wochenansicht war bis zum 22.08.2026 eine reine Anzeige: sie zeichnete
 * Terminblöcke auf eine leere Fläche. Man konnte darin nichts anlegen, nichts
 * öffnen und nichts verschieben — für all das musste man erst in die
 * Tagesansicht wechseln. Die Rückmeldung aus der Beta-Praxis war entsprechend:
 * „Termine müssen per Doppelklick direkt auf einzelnen Tagen/Uhrzeiten in der
 * Wochenübersicht angelegt werden können."
 *
 * Dazu kam ein Fehler, der zuerst weg musste: die Zeitleiste am linken Rand
 * erbte die Zeilenhöhe der Tagesansicht (56 px), die Tagesspalten rechneten
 * aber mit 28 px. Die angezeigte Uhrzeit gehörte zu keinem Terminblock. Ein
 * Doppelklick auf eine Uhrzeit wäre damit sinnlos gewesen. Die Höhe steht
 * jetzt als `WV_SLOT_PX` in `kalender-raster.js` und als Gegenstück in
 * `dashboard.css` (`.week-view-grid .dv-slot`).
 *
 * Was dieses Modul kann und die alte Fassung nicht konnte
 * ──────────────────────────────────────────────────────
 *   1. Rasterfelder statt leerer Fläche — ein Klick legt einen Termin an
 *      (bis 18.09.2026 brauchte es einen Doppelklick — unnötig umständlich,
 *      siehe Parameter `onSlotDoppelklick` unten: der Name blieb, der Auslöser
 *      ist jetzt der einfache Klick).
 *   2. Klick auf einen Terminblock öffnet den Seitenbereich. Die Blöcke hatten
 *      vorher `cursor:pointer`, aber keinen Zuhörer; ein Klick tat nichts.
 *   3. Verschieben funktioniert in der Woche. Bisher zwang `startMoveBooking`
 *      in die Tagesansicht, weil es dort die einzigen anklickbaren Felder gab.
 *
 * Das Modul kennt weder `supabase` noch den Zustand des Kalenders — beides
 * kommt als Argument herein. So bleibt es prüfbar und `dashboard.js` wächst
 * nicht (Konsey 2026-08-13).
 */

import { blockerKlasse, istInternerBlocker } from './kalender-blocker-regel.js?v=20261228bi1';
import { WV_SLOT_PX, rasterStunden } from './kalender-raster.js?v=20261021p';
import { alsISODatum } from './datum.js?v=20261001a';
import { aufLangenDruck } from './langer-druck.js?v=20260822';
import { mitDeckkraft } from './kalender-farben.js?v=20261228rv1';
import { ladeAbwesenheiten, istAbwesend, abwesendeMitarbeiterIds, abwesenheitsGrund } from './abwesenheit.js?v=20261228m3';
import { ladeVerfuegbarkeit, zeichneBaender, zeigeLegende } from './kalender-verfuegbarkeit.js?v=20261230pp1';
import { termineDesStandorts } from './standort-plan-laden.js?v=20261209sr1';
import { zeigeStandortHinweis, zeigeKalenderFehler } from './kalender-standort-hinweis.js?v=20261225bt2';
import { kuerzelAusKatalog } from './heilmittel-kuerzel.js?v=20261230pp1';
import { parseNameMitGeburt } from './termin-patient-bezug.js?v=20261228rv1';
import { zeigeAbsagen } from './kalender-status.js?v=20261230pp1';
import { mitarbeiterKuerzel } from './raum-streifen.js?v=20261214e1';
import { statusTriggerHtml } from './kalender-block.js?v=20261230pp1';

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

/** Rasteranfang, solange kein Termin der Woche früher liegt (`rasterStunden`, wie in der Tagesansicht). */
const START_STUNDE = 8;
const DAY_NAMES = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
export const WOCHEN_UMFANG_SPEICHER = 'praxura_kalender_wochentage';

// Schnelles Blättern: nur der neueste Zeichenlauf darf nach einer Antwort
// Spalten einfügen (F8). Gilt auch für Filterwechsel innerhalb derselben Woche.
let laufendeAbfrage = 0;
let letzterNeuLaden = null;
let umfangVerdrahtet = false;

/** Liest den gewünschten Wochenumfang (5 = Mo–Fr, sonst 7 = Mo–So). */
export function leseWochenUmfang(speicher) {
  const s = speicher === undefined ? (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })() : speicher;
  try { return s?.getItem(WOCHEN_UMFANG_SPEICHER) === '5' ? 5 : 7; } catch { return 7; }
}

/** Speichert den gewünschten Wochenumfang ('5' oder '7'). */
export function speichereWochenUmfang(anzahl, speicher) {
  const wert = anzahl === 5 ? '5' : '7';
  const s = speicher === undefined ? (() => { try { return globalThis.localStorage ?? null; } catch { return null; } })() : speicher;
  try { s?.setItem(WOCHEN_UMFANG_SPEICHER, wert); } catch { /* privater Modus */ }
  return wert === '5' ? 5 : 7;
}

/** Zählt nicht abgesagte Termine am Samstag oder Sonntag der Woche ab `montagDate`. */
export function zaehleWochenendTermine(termine, montagDate) {
  if (!Array.isArray(termine) || !termine.length || !(montagDate instanceof Date)) return 0;
  const sa = new Date(montagDate); sa.setDate(montagDate.getDate() + 5);
  const so = new Date(montagDate); so.setDate(montagDate.getDate() + 6);
  const wochenende = new Set([alsISODatum(sa), alsISODatum(so)]);
  return termine.filter((b) => b && b.status !== 'cancelled' && b.start_time && wochenende.has(alsISODatum(new Date(b.start_time)))).length;
}

/** Hängt einmalig den Umschalter „Mo–Fr | Mo–So“ in die Kalender-Werkzeugleiste und aktualisiert den Zustand. */
function zeigeUmfangUmschalter({ umfang, weAnzahl, neuLaden }) {
  if (typeof neuLaden === 'function') letzterNeuLaden = neuLaden;
  if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
  let toggle = document.getElementById('wvUmfangToggle');
  if (!toggle) {
    const toolbar = document.querySelector('#panel-calendar .cal-view-toolbar') || document.querySelector('.cal-view-toolbar');
    const ansichtToggle = toolbar?.querySelector?.('.cal-view-toggle');
    if (!toolbar || !ansichtToggle || typeof document.createElement !== 'function') return;
    toggle = document.createElement('div');
    toggle.id = 'wvUmfangToggle';
    toggle.className = 'wv-umfang-toggle';
    toggle.setAttribute('role', 'group');
    toggle.setAttribute('aria-label', 'Wochentage');
    toggle.innerHTML = '<button type="button" class="wv-umfang-btn" data-umfang="5">Mo–Fr</button>'
      + '<button type="button" class="wv-umfang-btn" data-umfang="7">Mo–So</button>';
    ansichtToggle.after(toggle);
    if (!umfangVerdrahtet) {
      umfangVerdrahtet = true;
      toggle.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('[data-umfang]') : null;
        if (!btn) return;
        const ziel = Number(btn.getAttribute('data-umfang')) === 5 ? 5 : 7;
        if (ziel === leseWochenUmfang()) return;
        speichereWochenUmfang(ziel);
        if (typeof letzterNeuLaden === 'function') letzterNeuLaden();
      });
      ansichtToggle.addEventListener('click', (ev) => {
        const btn = ev.target instanceof Element ? ev.target.closest('.cal-view-btn') : null;
        if (!btn) return;
        const el = document.getElementById('wvUmfangToggle');
        if (el) el.hidden = btn.getAttribute('data-view') !== 'week';
      });
    }
  }
  toggle.hidden = false;
  const btn5 = toggle.querySelector('[data-umfang="5"]');
  const btn7 = toggle.querySelector('[data-umfang="7"]');
  if (btn5) btn5.setAttribute('aria-pressed', String(umfang === 5));
  if (btn7) {
    btn7.setAttribute('aria-pressed', String(umfang === 7));
    if (umfang === 5 && weAnzahl > 0) {
      const wort = weAnzahl === 1 ? 'Termin' : 'Termine';
      btn7.innerHTML = `Mo–So <span class="wv-we-hinweis" aria-hidden="true">${weAnzahl}</span>`;
      btn7.setAttribute('title', `${weAnzahl} ${wort} am Wochenende anzeigen`);
      btn7.setAttribute('aria-label', `Mo–So (${weAnzahl} ${wort} am Wochenende)`);
    } else {
      btn7.textContent = 'Mo–So';
      btn7.removeAttribute('title');
      btn7.removeAttribute('aria-label');
    }
  }
}

/** Zweistellig — fuer die Uhrzeit-Beschriftung der Rasterfelder. */
const zwei = (n) => String(n).padStart(2, '0');

/**
 * Der Langdruck-Zuhörer hängt am Behälter, der über das Neuzeichnen hinweg
 * stehen bleibt — er darf deshalb nur einmal gesetzt werden. Was er beim
 * Auslösen tun soll, ändert sich aber mit jedem Zeichnen (anderer Rückruf,
 * anderer Verschieben-Zustand). Deshalb liest er hier den jeweils letzten
 * Stand, statt selbst neu verdrahtet zu werden.
 */
let langdruckVerdrahtet = false;
let letzterStand = { onSlotDoppelklick: null, moveAktiv: false };

/**
 * Montag der Woche, in der `dateStr` liegt.
 *
 * Mittags (T12:00) angesetzt und nicht um Mitternacht: an den beiden
 * Umstellungstagen der Sommerzeit kann 00:00 lokal auf den Vortag rutschen,
 * und dann zeigt die Woche einen Tag zu früh.
 */
export function montagDerWoche(dateStr) {
  const basis = new Date(dateStr + 'T12:00:00');
  const wochentag = basis.getDay(); // 0 = Sonntag
  const versatz = wochentag === 0 ? -6 : 1 - wochentag;
  const montag = new Date(basis);
  montag.setDate(basis.getDate() + versatz);
  return montag;
}

/** Die Tage der Woche (5 = Mo–Fr, sonst 7 = Mo–So), Montag zuerst. */
export function wochenTage(dateStr, anzahlTage = 7) {
  const anzahl = anzahlTage === 5 ? 5 : 7;
  const montag = montagDerWoche(dateStr);
  return Array.from({ length: anzahl }, (_, i) => {
    const d = new Date(montag);
    d.setDate(montag.getDate() + i);
    return d;
  });
}

/** Pixelabstand vom oberen Rand für einen Zeitpunkt innerhalb des Rasters. */
export function pixelFuerMinute(minuteDesTages, vonStunde = START_STUNDE) {
  return ((minuteDesTages - vonStunde * 60) / 30) * WV_SLOT_PX;
}

/**
 * Gruppiert Karten, die sich auf dem Bildschirm berühren würden. Auch zwei
 * aufeinanderfolgende Kurztermine können sich durch die Mindesthöhe überdecken.
 * Zeitposition und Buchungsdauer bleiben gleich.
 * @param {object[]} termine
 */
export function verteileWochenkarten(termine, vonStunde = START_STUNDE) {
  const positionen = termine.map(b => {
    const start = new Date(b.start_time);
    const ende = new Date(b.end_time || b.start_time);
    const startMin = start.getHours() * 60 + start.getMinutes();
    const endeMin = ende.getHours() * 60 + ende.getMinutes();
    const oben = pixelFuerMinute(startMin, vonStunde);
    const hoehe = Math.max(((endeMin - startMin) / 30) * WV_SLOT_PX, WV_SLOT_PX);
    return { b, start, oben, hoehe };
  }).sort((a, b) => a.oben - b.oben);

  let gruppe = { ende: -Infinity, spuren: [] };
  const zugeordnet = positionen.map(karte => {
    if (karte.oben >= gruppe.ende) gruppe = { ende: -Infinity, spuren: [] };
    const frei = gruppe.spuren.findIndex(ende => ende <= karte.oben);
    const spur = frei < 0 ? gruppe.spuren.length : frei;
    gruppe.spuren[spur] = karte.oben + karte.hoehe;
    gruppe.ende = Math.max(gruppe.ende, gruppe.spuren[spur]);
    return { karte, gruppe, spur };
  });
  return zugeordnet.map(({ karte, gruppe, spur }) => ({ ...karte, spur, spuren: gruppe.spuren.length }));
}

/**
 * Zeichnet die Wochenansicht neu.
 *
 * @param {object} o
 * @param {object}   o.supabase
 * @param {string}   o.dateStr        Irgendein Tag der gewünschten Woche
 * @param {string}   o.ownerId
 * @param {string|null} [o.businessId] Gespeicherter Terminstandort; null erhält die Praxisansicht.
 * @param {Array<number|string>} [o.geschlosseneTage]  businesses.closed_days des Standorts (0 = Sonntag)
 * @param {Array}    o.teamMembers
 * @param {string}   o.calEmpFilter   Mitarbeiter-Id oder 'all'
 * @param {function} o.farbeFuer      (booking) => { flaeche, rand }
 * @param {boolean}  o.moveAktiv      Verschieben-Modus läuft
 * @param {function} o.onSlotDoppelklick ({ dateStr, timeStr, empId }) => void — trotz des
 *   Namens seit 18.09.2026 der Auslöser für den einfachen Klick auf ein leeres
 *   Rasterfeld (legt einen Termin an); der Name blieb wegen `letzterStand`/
 *   Langdruck-Verdrahtung unten unverändert.
 * @param {function} o.onSlotKlick       ({ timeStr, empId, slotEl, ev }) => void
 * @param {function} o.onTerminKlick     (booking) => void
 * @param {function} [o.setzeDatumsLabel] (text) => void
 * @param {function} [o.neuLaden]         () => void, „Erneut laden" nach einem Ladefehler
 * @param {number}   [o.anzahlTage]       5 (Mo–Fr) oder 7 (Mo–So); Standard aus localStorage
 */
export async function renderWoche({
  supabase,
  dateStr,
  ownerId,
  businessId = null,
  geschlosseneTage = [],
  teamMembers = [],
  calEmpFilter = 'all',
  farbeFuer,
  moveAktiv = false,
  onSlotDoppelklick,
  onSlotKlick,
  onTerminKlick,
  setzeDatumsLabel,
  neuLaden = () => {},
  anzahlTage = leseWochenUmfang(),
  sektor = null,
}) {
  const meins = ++laufendeAbfrage;
  const tageAlle = wochenTage(dateStr, 7);
  const umfang = anzahlTage === 5 ? 5 : 7;
  const tage = tageAlle.slice(0, umfang);

  const kurz = (d) => d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  if (setzeDatumsLabel) setzeDatumsLabel(`${kurz(tage[0])} – ${kurz(tage[tage.length - 1])}`);
  zeigeUmfangUmschalter({ umfang, weAnzahl: 0, neuLaden });

  const timeCol = document.getElementById('wvTimeCol');
  const colsWrap = document.getElementById('wvColsWrap');
  if (!timeCol || !colsWrap) return;
  timeCol.innerHTML = '';
  colsWrap.innerHTML = '';

  // Auf dem Tablet gibt es keinen Doppelklick — langes Drücken tut dasselbe.
  letzterStand = { onSlotDoppelklick, moveAktiv };
  if (!langdruckVerdrahtet) {
    langdruckVerdrahtet = true;
    aufLangenDruck(colsWrap, '.dv-slot', (feld) => {
      const { onSlotDoppelklick: rueckruf, moveAktiv: verschiebt } = letzterStand;
      if (verschiebt || !rueckruf || !feld.dataset.time) return;
      rueckruf({
        dateStr: feld.dataset.time.slice(0, 10),
        timeStr: feld.dataset.time,
        empId: feld.dataset.empId || null,
      });
    });
  }

  const jetzt = new Date();
  const heuteISO = alsISODatum(jetzt);
  const jetztMinute = jetzt.getHours() * 60 + jetzt.getMinutes();

  // ── Termine der Woche laden (immer Mo–So, damit Wochenend-Hinweis bei Mo–Fr stimmt) ──
  const vonDatum = new Date(tageAlle[0]);
  vonDatum.setHours(0, 0, 0, 0);
  const bisDatum = new Date(tageAlle[6]);
  bisDatum.setHours(23, 59, 59, 999);

  const mitarbeiter = calEmpFilter === 'all'
    ? teamMembers
    : teamMembers.filter(e => e.id === calEmpFilter);
  const empIds = mitarbeiter.map(e => e.id);

  const { data: geladeneTermine, error } = await supabase.from('bookings')
    .select('id,user_id,business_id,service_id,start_time,end_time,customer_name,status,is_group,group_parent_id,services(title,color,code,is_internal)')
    .eq('owner_id', ownerId)
    .gte('start_time', vonDatum.toISOString())
    .lte('start_time', bisDatum.toISOString())
    // Leere Liste würde zu einem ungültigen in.() werden.
    .in('user_id', empIds.length ? empIds : ['none'])
    .neq('status', 'cancelled');
  if (meins !== laufendeAbfrage) return;
  if (error) { zeigeKalenderFehler(() => neuLaden()); return; }
  const bookings = termineDesStandorts(geladeneTermine || [], businessId);
  zeigeStandortHinweis(geladeneTermine, bookings);  // #372: ausgeblendete Termine nennen
  const weAnzahl = zaehleWochenendTermine(bookings, tageAlle[0]);
  zeigeUmfangUmschalter({ umfang, weAnzahl, neuLaden });
  const sichtbareTage = new Set(tage.map(alsISODatum));
  const sichtbareTermine = bookings.filter((b) => b.start_time && sichtbareTage.has(alsISODatum(new Date(b.start_time))));

  // Bei genau einem gewählten Mitarbeiter ist die Zuordnung eindeutig und der
  // Doppelklick kann ihn vorbelegen. Bei „Alle" bleibt das Feld in der Maske
  // leer — lieber ein Klick mehr als ein Termin still beim Falschen.
  const eindeutigerEmp = calEmpFilter !== 'all' ? calEmpFilter : null;

  const [abwesenheiten, plan] = await Promise.all([
    ladeAbwesenheiten(supabase, { empIds, vonISO: vonDatum.toISOString(), bisISO: new Date(`${alsISODatum(tage[tage.length - 1])}T23:59:59.999`).toISOString() }),
    ladeVerfuegbarkeit(supabase, { ownerId, empIds, von: alsISODatum(tage[0]), bis: alsISODatum(tage[tage.length - 1]), geschlossen: geschlosseneTage }),
  ]);
  if (meins !== laufendeAbfrage) return;
  zeigeLegende(plan);

  // ── Zeitleiste links ─────────────────────────────────────────────────────
  // Erst nach dem Laden: ein Termin um 07:00 lag sonst über dem Rasteranfang
  // und verschwand hinter dem Spaltenkopf (24.12.2026).
  const { von, bis } = rasterStunden(sichtbareTermine);
  for (let h = von; h < bis; h++) {
    for (let m = 0; m < 60; m += 30) {
      const feld = document.createElement('div');
      feld.className = 'dv-slot';
      const label = document.createElement('div');
      label.className = 'dv-time-label';
      label.textContent = `${zwei(h)}:${zwei(m)}`;
      feld.appendChild(label);
      timeCol.appendChild(feld);
    }
  }

  // ── Sieben Tagesspalten ──────────────────────────────────────────────────
  tage.forEach(tag => {
    const tagISO = alsISODatum(tag);
    const istHeute = tagISO === heuteISO;
    const istVergangen = tagISO < heuteISO;

    const spalte = document.createElement('div');
    spalte.className = 'dv-col';

    const kopf = document.createElement('div');
    kopf.className = 'dv-col-header';
    kopf.style.cssText = `font-size:12px;font-weight:${istHeute ? '700' : '500'};`
      + `color:${istHeute ? 'var(--primary)' : 'var(--text-muted)'};`;
    kopf.textContent = `${DAY_NAMES[tag.getDay()]} ${tag.getDate()}.${tag.getMonth() + 1}.`;
    kopf.dataset.datum = tagISO; // Andockpunkt für das Sondertag-Etikett (module/sondertag.js)
    spalte.appendChild(kopf);

    // Abwesenheit (Urlaub/Krank/Frei/Elternzeit aus dem Mitarbeiter-Bereich,
    // `time_offs`). Bei genau einem gewählten Mitarbeiter deckt die Spalte
    // ohnehin nur ihn ab — dort reicht derselbe Vollflächen-Balken wie in der
    // Tagesansicht (`.dv-absent`). Bei „Alle" zeigt eine Spalte mehrere
    // Mitarbeiter gemischt; ein Vollflächen-Balken würde dann auch die
    // Termine der anwesenden Kollegen verdecken — dort nur eine kurze
    // zweite Zeile im Spaltenkopf (feste Höhe, das Raster verschiebt sich nicht).
    let tagesAbwesenheitEmp = null;
    let tagesAbwesenheitHinweis = null;
    if (eindeutigerEmp) {
      if (istAbwesend(abwesenheiten, eindeutigerEmp, tagISO)) tagesAbwesenheitEmp = eindeutigerEmp;
    } else {
      const abwesendeIds = abwesendeMitarbeiterIds(abwesenheiten, tagISO);
      if (abwesendeIds.length) {
        const namen = mitarbeiter
          .filter(e => abwesendeIds.includes(e.id))
          .map(e => e.business_name || e.email?.split('@')[0] || '—');
        tagesAbwesenheitHinweis = `Abwesend: ${namen.join(', ')}`;
      }
    }

    const inner = document.createElement('div');
    inner.className = 'wv-col-slots';

    // Im Spaltenkopf, nicht im Raster: dort lag der Hinweis über dem Namen des ersten Termins.
    if (tagesAbwesenheitHinweis) {
      const hinweis = document.createElement('div');
      hinweis.className = 'wv-kopf-abwesend';
      hinweis.textContent = tagesAbwesenheitHinweis;
      hinweis.title = tagesAbwesenheitHinweis;
      kopf.appendChild(hinweis);
    }

    // Rasterfelder. Sie liegen im normalen Fluss, die Terminblöcke schweben
    // absolut darüber — deshalb werden die Blöcke danach angehängt.
    for (let h = von; h < bis; h++) {
      for (let m = 0; m < 60; m += 30) {
        const feld = document.createElement('div');
        feld.className = 'dv-slot';
        if (istVergangen || (istHeute && (h * 60 + m + 30) <= jetztMinute)) {
          feld.classList.add('dv-slot--past');
        }
        const timeStr = `${tagISO}T${zwei(h)}:${zwei(m)}`;
        feld.dataset.time = timeStr;
        if (eindeutigerEmp) feld.dataset.empId = eindeutigerEmp;

        // Ein Klick reicht (Rückmeldung 18.09.2026 — Doppelklick war unnötig
        // umständlich). Im Verschieben-Modus gehört der Klick weiter dem
        // Verschieben; ausserhalb davon legt er direkt einen Termin an. Der
        // frühere Doppelklick-Zuhörer entfaellt — er würde nach dem Anlegen
        // durch den ersten Klick nur ein zweites Mal dieselbe Maske öffnen.
        feld.addEventListener('click', (ev) => {
          if (moveAktiv) {
            if (onSlotKlick) onSlotKlick({ timeStr, empId: eindeutigerEmp, slotEl: feld, ev });
            return;
          }
          if (onSlotDoppelklick) onSlotDoppelklick({ dateStr: tagISO, timeStr, empId: eindeutigerEmp });
        });

        inner.appendChild(feld);
      }
    }

    zeichneBaender(inner, plan, { empIds, datum: tagISO, vonStunde: von, bisStunde: bis, slotPx: WV_SLOT_PX });

    if (tagesAbwesenheitEmp) {
      const balken = document.createElement('div');
      balken.className = 'dv-absent';
      balken.textContent = abwesenheitsGrund(abwesenheiten, tagesAbwesenheitEmp, tagISO) || 'Abwesend';
      inner.appendChild(balken);
    }

    if (istHeute && jetztMinute >= von * 60 && jetztMinute < bis * 60) {
      const linie = document.createElement('div');
      linie.className = 'dv-now-line';
      linie.style.top = pixelFuerMinute(jetztMinute, von) + 'px';
      inner.appendChild(linie);
    }

    const tagesTermine = (bookings || []).filter(b => b.start_time && b.start_time.startsWith(tagISO));
    const karten = verteileWochenkarten(tagesTermine, von);
    // Breite je Spur aus dashboard-feinschliff.css: auf dem Tablet schmaler, damit die ganze Woche passt.
    spalte.style.minWidth = `calc(var(--wv-spur, 130px) * ${Math.max(1, ...karten.map(k => k.spuren))})`;

    karten.forEach(({ b, start, oben, hoehe, spur, spuren }) => {
      const farben = farbeFuer ? farbeFuer(b) : {};
      const flaeche = farben.flaeche || 'var(--primary)';
      const rand = farben.rand || flaeche;

      const block = document.createElement('div');
      block.setAttribute('role', 'button');
      block.tabIndex = 0;
      block.className = 'wv-booking-block' + blockerKlasse(b);
      // Das Kontextmenü (module/kalender-kontextmenue.js) liest den Termin vom
      // Element. Über eine Id müsste es ihn erst wieder suchen — die Liste
      // steht aber nur hier, im Rumpf dieses Zeichenlaufs.
      block._termin = b;
      block.style.top = oben + 'px';
      block.style.height = hoehe + 'px';
      if (spuren > 1) {
        block.style.left = `calc(${100 * spur / spuren}% + 2px)`;
        block.style.right = `calc(${100 * (spuren - spur - 1) / spuren}% + 2px)`;
      }
      block.style.background = mitDeckkraft(flaeche);
      block.style.setProperty('--kalender-termin-farbe', flaeche);
      block.style.borderLeftColor = rand;

      const zeit = start.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      const leistung = b.services?.title || 'Termin';
      const name = parseNameMitGeburt(b.customer_name).name || leistung;
      const kuerzel = istInternerBlocker(b) ? 'Intern' : kuerzelAusKatalog(b.services?.code) || leistung;
      const statusWort = { no_show: 'Nicht erschienen', pending: 'Reserviert' }[b.status];
      const status = statusWort ? `<span class="kb-status">${statusWort}</span>` : '';
      // Mehrere Personen in einer Spalte: das Kürzel sagt, bei wem (die Kante zeigt den Stand des Termins).
      const person = mitarbeiter.length > 1 ? mitarbeiter.find((e) => e.id === b.user_id)?.business_name || '' : '';
      const wer = mitarbeiterKuerzel(person);
      block.title = `${name}\n${zeit} · ${leistung}${statusWort ? ` · ${statusWort}` : ''}${person ? `\n${person}` : ''}`;
      block.innerHTML = `<span class="wv-booking-name">${escapeHtml(name)}</span>
        <span class="wv-booking-meta"><span class="wv-booking-zeit">${escapeHtml(zeit)}</span>${status || `<span class="wv-booking-leistung">${escapeHtml(kuerzel)}</span>`}${wer ? `<span class="kal-wer">${escapeHtml(wer)}</span>` : ''}</span>${statusTriggerHtml(b, { sektor })}`;

      // Ohne stopPropagation zählt der Klick zusätzlich als Klick auf das
      // Rasterfeld darunter — im Verschieben-Modus würde der Termin dabei auf
      // sich selbst gesetzt.
      block.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (moveAktiv) return;
        if (onTerminKlick) onTerminKlick(b);
      });
      block.addEventListener('dblclick', (ev) => ev.stopPropagation());

      inner.appendChild(block);
    });

    spalte.appendChild(inner);
    colsWrap.appendChild(spalte);
  });
  void zeigeAbsagen({ supabase, ownerId, businessId, empIds, spalten: colsWrap, slotPx: WV_SLOT_PX, woche: true, moveAktiv, onNeu: (o) => onSlotDoppelklick?.(o) });
}
