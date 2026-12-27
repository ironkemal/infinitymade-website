/**
 * logo-termin.js — darf diese Einheit einer Logopädie-Verordnung einen Termin bekommen?
 *
 * Warum: Bisher wurde erst nach dem Anlegen des Termins geprüft, ob die Einheit passt. Dann stand der Termin im Kalender
 * und die Behandlung lief ohne Verordnung. Hier wird vorher gefragt. Andere Fachbereiche laufen unverändert durch.
 * Zuerst benutzt: Speichern im Terminfenster (dashboard.js) und sitzung-ziehen.js.
 */

import { alsBerlinDatum } from './berlin-datum.js';
import { istLogoVerordnung, logoZeilen, pruefeTag } from './logo-zeilen-termin.js?v=20261226s3';
import { istAktiveSitzung } from './sitzung-aktiv.js?v=20261226s3';
import { pruefeZeilenPlatz } from './sitzung-bindung.js?v=20261226s3';
import { pruefeTerminVoDatum } from './termin-vo-datum.js?v=20261102a';
import { rxGeschlossen } from './termin-verordnung.js?v=20261226s3';

const SITZUNG = 'id,prescription_id,session_number,heilmittel_index,status,booking_id,done_at';
const VERORDNUNG = 'id,status,therapie_bereich,diagnosegruppe,anzahl_einheiten,heilmittel,heilmittel_position,heilmittel_items,'
  + 'doppelbehandlung,extern_abgerechnet_am,abrechnung_status,ausstellungsdatum';

/** Rückfrage bei zwei verschiedenen Behandlungen an einem Tag. @param {(o: any) => Promise<any>} dialog @param {string} text */
export const frageTag = (dialog, text) => dialog({
  title: 'Schon ein Termin an diesem Tag', message: text, confirmText: 'Trotzdem eintragen', cancelText: 'Abbrechen', variant: 'warning',
});

/**
 * Welche Heilmittelzeilen stehen an diesem Tag schon im Kalender (oder sind erbracht)?
 * @param {any[]} sitzungen  mit `bookings(status,start_time)`
 * @param {string | number | Date} zeit
 * @returns {(number | null)[]}
 */
export function zeilenAmTag(sitzungen, zeit) {
  const tag = alsBerlinDatum(zeit);
  return sitzungen.filter((s) => {
    const wann = s.bookings?.start_time || (['done', 'completed'].includes(s.status) ? s.done_at : null);
    return istAktiveSitzung(s) && wann && alsBerlinDatum(wann) === tag;
  }).map((s) => s.heilmittel_index ?? null);
}

/**
 * Vor dem Anlegen des Termins: Ist die Verordnung offen, die Einheit frei, in ihrer Zeile noch Platz und der Tag erlaubt?
 * @param {{ supabase: any, sessionIds: (string | null | undefined)[], terminZeit: string | number | Date,
 *   dialog: (o: any) => Promise<any>, fehler: (text: string) => void, logoPraxis?: boolean, verordnung?: any }} p
 *   verordnung: die im Fenster gewählte; ohne gewählte Einheit wäre der Termin sonst eine Behandlung ohne Verordnung
 *   logoPraxis: nur dort hält ein Ladefehler an, die anderen Fachbereiche prüfen wie bisher beim Zuordnen
 * @returns {Promise<boolean>} true = Termin anlegen
 */
export async function logoVorTermin({ supabase, sessionIds, terminZeit, dialog, fehler, logoPraxis = false, verordnung = null }) {
  const ids = [...new Set((sessionIds || []).filter(Boolean))];
  const halt = (/** @type {string} */ text) => { fehler(text); return false; };
  if (!ids.length) {
    return !istLogoVerordnung(verordnung) || halt('Für diese Verordnung ist keine offene Behandlung gewählt. Bitte ein Heilmittel mit offenen Terminen wählen oder die Verordnung abwählen.');
  }
  const nichtGeladen = () => !logoPraxis || halt('Die Verordnung konnte nicht geladen werden. Der Termin wurde nicht gespeichert. Bitte erneut versuchen.');

  const { data: gewaehlt, error } = await supabase.from('prescription_sessions')
    .select(`${SITZUNG}, prescriptions!prescription_id(${VERORDNUNG})`).in('id', ids);
  const rx = gewaehlt?.[0]?.prescriptions;
  if (error || !rx || gewaehlt.length !== ids.length) return nichtGeladen();
  if (!istLogoVerordnung(rx)) return true;

  if (rx.status === 'parsed') return halt('Bitte zuerst die Verordnung bestätigen.');
  const zu = rxGeschlossen(rx);
  if (zu) return halt(`Keine Termine buchbar: Die Verordnung ist ${zu}.`);
  const datum = pruefeTerminVoDatum(terminZeit, rx.ausstellungsdatum);
  if (!datum.ok) return halt(datum.fehler);
  if (gewaehlt.some((/** @type {any} */ s) => s.booking_id || !istAktiveSitzung(s) || ['done', 'completed'].includes(s.status))) {
    return halt('Diese Einheit ist inzwischen vergeben. Bitte die Verordnung neu auswählen.');
  }
  const { data: alle, error: ladeFehler } = await supabase.from('prescription_sessions')
    .select(`${SITZUNG}, bookings(status,start_time)`).eq('prescription_id', rx.id);
  if (ladeFehler || !alle) return nichtGeladen();
  const voll = pruefeZeilenPlatz(rx, alle, gewaehlt);
  if (voll) return halt(voll);

  const zeilen = logoZeilen(rx, alle);
  const amTag = zeilenAmTag(alle, terminZeit);
  /** @type {string[]} */
  const fragen = [];
  for (const s of gewaehlt) {
    const index = zeilen.length > 1 ? s.heilmittel_index ?? 0 : 0;
    const tag = pruefeTag(rx, zeilen, index, amTag);
    if (tag.halt) return halt(tag.halt);
    if (tag.frage && !fragen.includes(tag.frage)) fragen.push(tag.frage);
    amTag.push(index);
  }
  for (const text of fragen) if (!await frageTag(dialog, text)) return false;
  return true;
}
