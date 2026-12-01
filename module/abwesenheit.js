/**
 * abwesenheit.js — Abwesenheiten (`time_offs`) für Wochen- und Monatsansicht.
 *
 * Warum es das gibt
 * ─────────────────
 * Den "Abwesend"-Hinweis gab es bisher nur in der Tagesansicht (dashboard.js,
 * renderDayView, seit 25.08.2026 als `.dv-absent`-Balken). Woche und Monat
 * lasen `time_offs` gar nicht — ein Mitarbeiter im Urlaub verschwand einfach
 * aus der Wochenübersicht, ohne dass sichtbar war, warum die Spalte leer blieb.
 * Rückmeldung 18.09.2026: Blocker-Buttons ("Pause"/"Privat"/"Fortbildung")
 * werden aus der Terminmaske entfernt, weil Abwesenheit schon über den
 * Mitarbeiter-Bereich (`time_offs`) läuft — dafür muss die aber überall im
 * Kalender sichtbar sein, nicht nur im Tag.
 *
 * Warum ein echter Tagesabgleich statt Datums-Slicing
 * ────────────────────────────────────────────────────
 * `start_date`/`end_date` sind timestamptz (db/SCHEMA.sql), aber die
 * schreibenden Stellen sind uneinheitlich: manche schreiben ein reines Datum
 * (→ 00:00 UTC), eine Stelle einen festen `+01:00`-Offset (rutscht im
 * Sommer). Ein Stringvergleich auf die ersten 10 Zeichen würde bei genau
 * diesen Einträgen den letzten Tag verlieren. Der Abgleich läuft deshalb über
 * echte `Date`-Objekte und den vollen Kalendertag (00:00–23:59:59) — dieselbe
 * Semantik, mit der die Tagesansicht schon lädt (dashboard.js: `dStart`/`dEnd`).
 *
 * Das Modul kennt weder `supabase` noch den Zustand des Kalenders — beides
 * kommt als Argument herein, wie bei `kalender-woche.js` / `kalender-monat.js`
 * (Konsey 2026-08-13: neuer Code kommt in ein eigenes Modul, `dashboard.js`
 * wächst nicht).
 */

import { berlinTagesgrenzen } from './berlin-datum.js';

/**
 * @typedef {{ employee_id: string, start_date: string, end_date: string, reason?: string | null, note?: string | null, type?: string | null }} AbwesenheitEintrag
 */

const FELDER_MIT_GRUND = 'employee_id,start_date,end_date,reason,note,type';
// Kollegen: nie reason/note/type in den Browser laden (Art. 9 DSGVO), auch nicht im Rückfall.
const FELDER_OHNE_GRUND = 'id,employee_id,start_date,end_date';

/**
 * Wie `ladeAbwesenheiten`, meldet aber zusätzlich, ob die Liste lückenhaft sein kann.
 * Schlägt die Team-RPC (0131) fehl, liefert der Tabellen-Rückfall nach dem Schließen der
 * RLS nur noch eigene Zeilen: Kollegen sähen dann fälschlich anwesend aus.
 * @param {any} supabase
 * @param {{ empIds: string[], vonISO: string, bisISO: string }} params
 * @returns {Promise<{ zeilen: AbwesenheitEintrag[], unvollstaendig: boolean }>}
 */
export async function ladeAbwesenheitenMitStatus(supabase, { empIds, vonISO, bisISO }) {
  if (!empIds?.length) return { zeilen: [], unvollstaendig: false };
  /** @param {string[]} ids @param {string} felder */
  const ausTabelle = (ids, felder) => supabase.from('time_offs')
    .select(felder)
    .in('employee_id', ids)
    .lte('start_date', bisISO)
    .gte('end_date', vonISO);

  const offen = empIds.filter(id => grundSichtbar(id));
  const kollegen = empIds.filter(id => !grundSichtbar(id));
  /** @type {AbwesenheitEintrag[]} */
  let zeilen = [];
  let unvollstaendig = false;

  if (offen.length) {
    const { data, error } = await ausTabelle(offen, FELDER_MIT_GRUND);
    if (error) unvollstaendig = true;
    zeilen = data || [];
  }
  if (kollegen.length) {
    const { data: teamRows, error: rpcErr } = typeof supabase?.rpc === 'function'
      ? await supabase.rpc('team_abwesenheiten', { p_von: vonISO, p_bis: bisISO })
      : { data: null, error: true };
    if (!rpcErr && Array.isArray(teamRows)) {
      const ziel = new Set(kollegen);
      zeilen = [...zeilen, ...teamRows.filter(/** @param {AbwesenheitEintrag} r */ r => ziel.has(r.employee_id))];
    } else {
      unvollstaendig = true;
      const { data } = await ausTabelle(kollegen, FELDER_OHNE_GRUND);
      zeilen = [...zeilen, ...(data || [])];
    }
  }
  return { zeilen, unvollstaendig };
}

/**
 * Lädt alle Abwesenheiten der Mitarbeiter, die den Zeitraum [von, bis] schneiden.
 * Eine lückenhafte Liste wird über `setzeAbwesenheitAusfall` sichtbar gemeldet.
 * @param {any} supabase
 * @param {{ empIds: string[], vonISO: string, bisISO: string }} params
 * @returns {Promise<AbwesenheitEintrag[]>}
 */
export async function ladeAbwesenheiten(supabase, params) {
  const { zeilen, unvollstaendig } = await ladeAbwesenheitenMitStatus(supabase, params);
  if (unvollstaendig) meldeAusfall();
  return zeilen;
}

/**
 * Trifft ein Abwesenheits-Eintrag den Kalendertag `tagISO` (YYYY-MM-DD)?
 *
 * Die Tagesgrenzen werden bewusst in UTC gebildet, nicht in der lokalen
 * Zeitzone des ausführenden Rechners/Browsers: ein reines Datum wie
 * "2026-09-10" wird von Postgres als 00:00 UTC gespeichert. Würde man die
 * Tagesgrenze hier lokal (z. B. Europe/Berlin, UTC+2) berechnen, verschiebt
 * sich der Vergleich um die Offset-Stunden und ein einzelner Tag wirkt einen
 * Tag zu lang — die Browser-Zeitzone des jeweiligen Rechners darf das Ergebnis
 * nicht verändern.
 *
 * @param {AbwesenheitEintrag} eintrag
 * @param {string} tagISO
 * @returns {boolean}
 */
function trifftTag(eintrag, tagISO) {
  const tagStart = new Date(`${tagISO}T00:00:00Z`).getTime();
  const tagEnd = new Date(`${tagISO}T23:59:59Z`).getTime();
  const von = new Date(eintrag.start_date).getTime();
  const bis = new Date(eintrag.end_date).getTime();
  return von <= tagEnd && bis >= tagStart;
}

/**
 * Ist `empId` an `tagISO` abwesend?
 * @param {AbwesenheitEintrag[] | null | undefined} abwesenheiten
 * @param {string} empId
 * @param {string} tagISO
 * @returns {boolean}
 */
export function istAbwesend(abwesenheiten, empId, tagISO) {
  return (abwesenheiten || []).some(t => t.employee_id === empId && trifftTag(t, tagISO));
}

/**
 * Alle Mitarbeiter-Ids, die an `tagISO` abwesend sind (ohne Duplikate).
 * @param {AbwesenheitEintrag[] | null | undefined} abwesenheiten
 * @param {string} tagISO
 * @returns {string[]}
 */
export function abwesendeMitarbeiterIds(abwesenheiten, tagISO) {
  return [...new Set((abwesenheiten || []).filter(t => trifftTag(t, tagISO)).map(t => t.employee_id))];
}

// Kollegen sehen nur „Abwesend": Krankheit ist ein Gesundheitsdatum (legal-de, 31.10.2026).
// Nur Oberfläche. Die Grenze in der Datenbank ist ein eigener Schritt (Entwurf time_offs_rls_schliessen,
// Konsey 24.11.2026). Bis die Rolle bekannt ist, gilt: nichts zeigen, nichts ändern.
let grundSichtbar = (/** @type {string} */ _empId) => false;
let verwaltenErlaubt = () => false;
let meldeAusfall = () => {};
/** @param {(empId: string) => boolean} pruefe */
export function setzeGrundSichtbar(pruefe) {
  grundSichtbar = pruefe;
}
/** Darf die angemeldete Person Einzelheiten (Art, Grund, Saldo) dieser Person sehen? @param {string} empId */
export function darfAbwesenheitSehen(empId) {
  return !!grundSichtbar(empId);
}
/** Eintragen und Löschen: nur Praxisinhaber (Konsey 24.11.2026). @param {() => boolean} pruefe */
export function setzeAbwesenheitVerwaltung(pruefe) {
  verwaltenErlaubt = pruefe;
}
export function darfAbwesenheitVerwalten() {
  return !!verwaltenErlaubt();
}
/** @param {() => void} melde */
export function setzeAbwesenheitAusfall(melde) {
  meldeAusfall = melde;
}
export const ABWESENHEIT_NUR_LEITUNG = 'Abwesenheiten trägt die Praxisleitung ein. Bitte direkt dort melden, bei Krankheit sofort telefonisch.';
export const ABWESENHEIT_AUSFALL = 'Abwesenheiten konnten nicht vollständig geladen werden. Bitte vor dem Planen nachfragen.';

/** Anzeigetext für einen Eintrag: reason vor note vor Typ-Label. */
/** @type {Record<string, string>} */
const TYP_LABEL = { urlaub: 'Urlaub', krank: 'Krank', frei: 'Frei', elternzeit: 'Elternzeit', abwesend: 'Abwesend' };

/**
 * Einheitliche Anzeige für `time_offs.type` (inkl. `'abwesend'` und leerem/null Typ).
 * Niemals `'null'` oder implizit `'Urlaub'`.
 * @param {string | null | undefined} typ
 * @returns {string}
 */
export function abwesenheitTypLabel(typ) {
  return TYP_LABEL[String(typ || '').trim()] || 'Abwesend';
}

/**
 * @param {AbwesenheitEintrag[] | null | undefined} abwesenheiten
 * @param {string} empId
 * @param {string} tagISO
 * @returns {string | null}
 */
export function abwesenheitsGrund(abwesenheiten, empId, tagISO) {
  const eintrag = (abwesenheiten || []).find(t => t.employee_id === empId && trifftTag(t, tagISO));
  if (!eintrag) return null;
  if (!grundSichtbar(empId)) return 'Abwesend';
  return eintrag.reason || eintrag.note || abwesenheitTypLabel(eintrag.type);
}

// Eine Abwesenheit gilt einschließlich Endtag. Nur die Zahl betroffener Termine laden.
/** @param {{supabase:any,ownerId:string,empId:string,von:string,bis:string,
 * showToast:(meldung:string,art:string)=>void,showConfirmModal:(optionen:object)=>Promise<boolean>|boolean}} deps */
export async function abwesenheitFreigeben({ supabase, ownerId, empId, von, bis, showToast, showConfirmModal }) {
  if (!darfAbwesenheitVerwalten()) { showToast(ABWESENHEIT_NUR_LEITUNG, 'error'); return false; }
  const start = berlinTagesgrenzen(von), ende = berlinTagesgrenzen(bis);
  if (!start || !ende || !empId || bis < von) {
    showToast('Bitte Mitarbeiter:in und gültigen Zeitraum wählen. Das Ende darf nicht vor dem Beginn liegen.', 'error');
    return false;
  }
  try {
    const { count, error } = await supabase.from('bookings').select('id', { count: 'exact', head: true })
      .eq('owner_id', ownerId).eq('user_id', empId).in('status', ['confirmed','pending']).is('group_parent_id', null)
      .lt('start_time', ende.bisExklusiv).gt('end_time', start.von);
    if (error || count == null) throw new Error();
    if (!count) return true;
    const bestaetigt = await showConfirmModal({
      title: 'Geplante Termine im Zeitraum',
      message: count + (count === 1 ? ' Termin überschneidet sich' : ' Termine überschneiden sich')
        + ' mit der Abwesenheit. Nach dem Speichern öffnet sich der Umplanungs-Assistent für Vertretung & Anrufliste.',
      confirmText: 'Abwesenheit eintragen & Termine planen',
      cancelText: 'Zeitraum ändern',
      variant: 'warning',
    });
    if (bestaetigt && typeof document !== 'undefined') {
      // Kurz nach dem Rückgabewert öffnen, damit der Aufrufer den time_offs-Eintrag
      // zuerst speichert und sein Eingabe-Modal sauber schließt (kein dashboard.js-Wachstum).
      setTimeout(() => {
        import('./abwesenheit-termine.js?v=20261201ab1')
          .then(({ oeffneAbwesenheitAssistent }) => oeffneAbwesenheitAssistent({
            supabase, ownerId, empId, von, bis, showToast, showConfirmModal,
          }))
          .catch(() => {});
      }, 220);
    }
    return !!bestaetigt;
  } catch {
    showToast('Termine konnten nicht geprüft werden. Bitte erneut versuchen.', 'error');
    return false;
  }
}
