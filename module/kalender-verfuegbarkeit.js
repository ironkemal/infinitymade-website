/**
 * kalender-verfuegbarkeit.js — zeigt im Terminkalender, wann jemand NICHT arbeitet und wann Pause ist.
 *
 * Warum (25.12.2026): Das Raster sah um 07:30, mittags und um 18:30 überall gleich aus. Ob die Zeit zur
 * Arbeitszeit gehört, erfuhr man erst beim Speichern aus der Konfliktprüfung. Jetzt gilt in Tag, Woche und Monat:
 * leer = frei, gepunktet = Pause, schräg gestreift = nicht verfügbar. Dieselben drei Wörter stehen als Legende darüber.
 *
 * Die Regel ist die des Servers (api-backend/booking/termin-pruefung.js, `arbeitsfenster` und `terminPruefen`):
 *   · Ohne eigenen Eintrag für den Wochentag gelten die Zeiten der Inhaberin. Für Pausen gibt es diesen Rückfall nicht.
 *   · Sondertag `special` mit Uhrzeiten ersetzt die normalen Zeiten. `closed`/`holiday` ohne Uhrzeit = ganzer Tag zu,
 *     mit Uhrzeit = nur dieser Abschnitt zu.
 *   · `businesses.closed_days` (0 = Sonntag) = Standort an diesem Wochentag zu.
 *
 * Nur Anzeige: Das Feld darunter bleibt anklickbar, denn die Praxis darf außerhalb der Arbeitszeit buchen.
 * Im Zweifel wird nichts gezeichnet. Schlägt das Laden fehl oder sind gar keine Arbeitszeiten gepflegt, bleibt das
 * Raster leer, statt „nicht verfügbar“ zu behaupten. Pausen von Kolleg:innen sieht ein Mitarbeiterkonto wegen RLS nicht.
 *
 * Abwesenheiten (Urlaub, Krank) zeichnen die Ansichten weiter selbst (module/abwesenheit.js).
 * Erste Verwendung: dashboard.js renderDayView, danach kalender-woche.js und kalender-monat.js.
 */
import { ladeSondertage } from './sondertag.js?v=20261119physio';
import { STATUS_NAME } from './kalender-farben.js?v=20261226ks1';
import { LEGENDE_STATUS, statusZeichen } from './kalender-status.js?v=20261226tm1';
import { zeitInMinuten } from './standort-plan-regel.js?v=20261104zeit';

/** @typedef {{ user_id: string, day_of_week: number, start_time: string, end_time: string, is_active?: boolean }} Zeile */
/** @typedef {{ date: string, type: string, start_time?: string|null, end_time?: string|null }} Sondertag */
/** @typedef {{ ownerId: string, zeiten: Zeile[], pausen: Zeile[], tage: Sondertag[], geschlossen: number[] }} Plan */
/** @typedef {{ von: number, bis: number, art: 'zu' | 'pause', text: string }} Band  Minuten seit Mitternacht */

const TAG = 24 * 60;
export const TEXT = Object.freeze({ frei: 'Frei', pause: 'Pause', zu: 'Nicht verfügbar' });

/**
 * Lädt alles für einen Zeitraum. Liefert `null`, wenn sich keine Aussage treffen lässt.
 * @param {any} supabase
 * @param {{ ownerId: string, empIds: string[], von: string, bis: string, geschlossen?: Array<number|string>|null }} o  von/bis: YYYY-MM-DD
 * @returns {Promise<Plan|null>}
 */
export async function ladeVerfuegbarkeit(supabase, { ownerId, empIds, von, bis, geschlossen }) {
  // Muster und Legende gibt es nur im neuen Design (design/kalender.css); im alten bleibt alles, wie es war.
  if (globalThis.document?.documentElement?.dataset?.design !== 'neu') return null;
  if (!supabase || !ownerId || !empIds?.length) return null;
  try {
    const [zeiten, pausen, tage] = await Promise.all([
      supabase.from('working_hours').select('user_id,day_of_week,start_time,end_time,is_active').in('user_id', [...new Set([...empIds, ownerId])]),
      supabase.from('breaks').select('user_id,day_of_week,start_time,end_time').in('user_id', empIds),
      ladeSondertage({ supabase, ownerId, von, bis }),
    ]);
    if (zeiten.error || !zeiten.data?.length) return null;
    return { ownerId, zeiten: zeiten.data, pausen: pausen.error ? [] : pausen.data || [], tage: /** @type {Sondertag[]} */ (tage), geschlossen: (geschlossen || []).map(Number) };
  } catch {
    return null;
  }
}

/** Abschnitte sortieren und überlappende zusammenlegen. @param {number[][]} liste */
function vereint(liste) {
  /** @type {number[][]} */
  const aus = [];
  for (const [v, b] of liste.filter(([v, b]) => b > v).sort((x, y) => x[0] - y[0])) {
    const letzter = aus[aus.length - 1];
    if (letzter && v <= letzter[1]) letzter[1] = Math.max(letzter[1], b);
    else aus.push([v, b]);
  }
  return aus;
}

/** Was von [von, bis) nach Abzug der Abschnitte übrig bleibt. @param {number} von @param {number} bis @param {number[][]} ohne */
function rest(von, bis, ohne) {
  const aus = [];
  let ab = von;
  for (const [v, b] of vereint(ohne)) {
    if (v > ab) aus.push([ab, Math.min(v, bis)]);
    ab = Math.max(ab, b);
  }
  if (ab < bis) aus.push([ab, bis]);
  return aus.filter(([v, b]) => b > v);
}

/** @param {{ start_time?: string|null, end_time?: string|null }} z */
const spanne = (z) => {
  const v = zeitInMinuten(z.start_time), b = zeitInMinuten(z.end_time);
  return v === null || b === null ? [] : [[v, b]];
};

/** Wochentag eines Kalendertags, 0 = Sonntag; unabhängig von der Zeitzone. @param {string} datum */
const wochentag = (datum) => new Date(`${datum}T12:00:00Z`).getUTCDay();

/** Arbeits- und Pausenabschnitte einer Person an einem Tag. @param {Plan} plan @param {string} empId @param {string} datum */
function tagVon(plan, empId, datum) {
  const wt = wochentag(datum), sonder = plan.tage.find((t) => String(t.date).slice(0, 10) === datum);
  const praxisZu = !!sonder && ['closed', 'holiday'].includes(sonder.type);
  if (plan.geschlossen.includes(wt) || (praxisZu && !sonder?.start_time)) return { arbeit: [], pause: [], praxisZu: true };
  let zeilen = plan.zeiten.filter((z) => z.user_id === empId && z.day_of_week === wt);
  if (!zeilen.length) zeilen = plan.zeiten.filter((z) => z.user_id === plan.ownerId && z.day_of_week === wt);
  let arbeit = zeilen.filter((z) => z.is_active).flatMap(spanne);
  if (sonder?.type === 'special' && sonder.start_time && sonder.end_time) arbeit = spanne(sonder);
  if (praxisZu && sonder) { const zu = spanne(sonder); arbeit = arbeit.flatMap(([v, b]) => rest(v, b, zu)); }
  return { arbeit: vereint(arbeit), pause: plan.pausen.filter((p) => p.user_id === empId && p.day_of_week === wt).flatMap(spanne), praxisZu: false };
}

/**
 * Bänder eines Tages. Bei mehreren Personen (Woche mit „Alle“) zählt nur, was für ALLE gilt: Solange eine arbeitet,
 * ist die Zeit nicht zu. Pause heißt dann: niemand arbeitet, mindestens eine Person hat gerade Pause.
 * @param {Plan|null} plan
 * @param {{ empIds: string[], datum: string, von?: number, bis?: number }} o  von/bis in Minuten
 * @returns {Band[]}
 */
export function baender(plan, { empIds, datum, von = 0, bis = TAG }) {
  if (!plan || !empIds.length) return [];
  const tage = empIds.map((id) => tagVon(plan, id, datum));
  const frei = vereint(tage.flatMap((t) => t.arbeit.flatMap(([v, b]) => rest(v, b, t.pause))));
  const pause = vereint(tage.flatMap((t) => t.arbeit.flatMap(([v, b]) => rest(v, b, rest(v, b, t.pause)))));
  const nichtFrei = rest(von, bis, frei);
  /** @type {Band[]} */
  const zu = nichtFrei.flatMap(([v, b]) => rest(v, b, pause)).map(([v, b]) => ({ von: v, bis: b, art: 'zu', text: TEXT.zu }));
  if (zu.length === 1 && zu[0].von === von && zu[0].bis === bis) zu[0].text = tage.every((t) => t.praxisZu) ? 'Praxis geschlossen' : 'Kein Arbeitstag';
  /** @type {Band[]} */
  const pausen = nichtFrei.flatMap(([v, b]) => rest(v, b, rest(v, b, pause))).map(([v, b]) => ({ von: v, bis: b, art: 'pause', text: TEXT.pause }));
  return [...zu, ...pausen].sort((x, y) => x.von - y.von);
}

/** Ist an diesem Tag für niemanden Arbeitszeit? @param {Plan|null} plan @param {{ empIds: string[], datum: string }} o */
export function ganzZu(plan, o) {
  const [erstes, ...weitere] = baender(plan, o);
  return !!erstes && !weitere.length && erstes.art === 'zu' && erstes.von === 0 && erstes.bis === TAG;
}

/**
 * Zeichnet die Bänder in eine Spalte. VOR den Terminblöcken aufrufen, damit diese darüberliegen.
 * Der Grund steht auch im Tooltip der Rasterfelder; das Band selbst nimmt keine Klicks an.
 * @param {HTMLElement} spalte  .dv-col-slots oder .wv-col-slots
 * @param {Plan|null} plan
 * @param {{ empIds: string[], datum: string, vonStunde: number, bisStunde: number, slotPx: number }} o
 */
export function zeichneBaender(spalte, plan, { empIds, datum, vonStunde, bisStunde, slotPx }) {
  const von = vonStunde * 60, liste = baender(plan, { empIds, datum, von, bis: bisStunde * 60 });
  if (!liste.length) return;
  const felder = /** @type {HTMLElement[]} */ ([...spalte.querySelectorAll('.dv-slot')]);
  for (const b of liste) {
    const band = document.createElement('div');
    band.className = `kv-band kv-band--${b.art}`;
    band.style.top = `${((b.von - von) / 30) * slotPx}px`;
    band.style.height = `${((b.bis - b.von) / 30) * slotPx}px`;
    // Text nur, wo er etwas sagt, das die Legende nicht sagt: Pause oder ein ganzer freier Tag.
    if (b.text !== TEXT.zu && ((b.bis - b.von) / 30) * slotPx >= 24) {
      const wort = document.createElement('span');
      wort.textContent = b.text;
      band.append(wort);
    }
    spalte.append(band);
    felder.forEach((f, i) => { const ab = von + i * 30; if (ab < b.bis && ab + 30 > b.von) f.title = f.title ? `${f.title}, ${b.text}` : b.text; });
  }
}

/**
 * Legende über dem Raster: links der Stand der Termine, rechts die Muster (nur solange ein Plan da ist).
 * Einmal je Seite erzeugt, danach nur umgeschaltet. Am Handy steht dasselbe im Blatt „Farben und Zeichen“.
 * @param {Plan|null} plan
 * @param {{ monat?: boolean }} [o]  Im Monat gibt es keine Uhrzeiten, also auch keine Pause.
 */
export function zeigeLegende(plan, { monat = false } = {}) {
  let leiste = document.getElementById('kvLegende');
  if (!leiste) {
    const vor = document.getElementById('monthViewWrap');
    if (!vor) return;
    leiste = document.createElement('div');
    leiste.id = 'kvLegende';
    leiste.className = 'kv-legende';
    leiste.innerHTML = LEGENDE_STATUS.map((art) => `<span data-art="${art}">${statusZeichen(art)}${STATUS_NAME[art]}</span>`).join('')
      + /** @type {const} */ (['frei', 'pause', 'zu']).map((art) => `<span data-plan><i class="kv-muster kv-muster--${art}" aria-hidden="true"></i>${TEXT[art]}</span>`).join('');
    vor.before(leiste);
  }
  leiste.dataset.ohnePlan = String(!plan);
  leiste.dataset.monat = String(monat);   // blendet „Pause“ und „Abgesagt“ aus (design/kalender.css)
}
