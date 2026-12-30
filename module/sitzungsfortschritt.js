/**
 * sitzungsfortschritt.js — Wann ist eine Verordnung fertig behandelt?
 *
 * Warum es das gibt
 * ─────────────────
 * Beim Speichern einer Verordnung legt `saveRezept` sofort so viele Zeilen in
 * `prescription_sessions` an, wie Einheiten verordnet sind — zunächst alle ohne
 * `booking_id`. Das sind Platzhalter: „diese Sitzung ist noch nicht geplant".
 * Termine füllen sie später auf.
 *
 * Die alte Prüfung in `markPrescriptionSession` fragte:
 *
 *     „Gibt es in dieser Verordnung noch eine Zeile, die nicht `done` ist?"
 *
 * Ein nie verplanter Platzhalter beantwortet diese Frage für immer mit „ja".
 * Folge (in den Daten am 12.08.2026 nachgewiesen, `gkv-302`):
 *
 *     Rezept wird nie `completed`
 *       → `abrechnung_status` wird nie `bereit`
 *         → die §302-Liste (dashboard.js, .eq('abrechnung_status','bereit'))
 *           zeigt das Rezept nie an
 *           → es wird nie abgerechnet. Ohne Fehlermeldung.
 *
 * Das ist der teurere Zwilling der Doppelabrechnung: eine Doppelposition setzt
 * die Kasse ab, das fällt auf. Hier fällt gar nichts auf — das Geld wird nur
 * nie gefordert.
 *
 * Die Regel hier
 * ──────────────
 *     offen    = Sitzungen MIT Termin im Status `planned`
 *     erbracht = Sitzungen im Status `done`
 *     fertig   = offen === 0  UND  erbracht >= verordnete Einheiten
 *
 * `cancelled` ist erledigt, nicht offen — der Termin ist vorbei. Die Einheit ist
 * damit aber auch nicht erbracht, und genau das fängt die zweite Hälfte der
 * Regel ab: das Rezept bleibt in Behandlung, bis die Einheit nachgeholt ist.
 * Zählte man sie als „offen", hinge das Rezept wieder ewig.
 *
 * ⚠️ `no_show` stand bis zum 14.09.2026 in demselben Satz, mit derselben
 * Begründung. Die Annahme dahinter — „die no_show-Zeile bleibt am Termin
 * stehen" — gilt nicht mehr (Ops-Karte a8186cb8): seitdem gibt „Patient nicht
 * erschienen" die Einheit frei (`booking_id` = NULL, Status zurück auf
 * 'planned'). Aus Sicht dieser Regel ist sie damit wieder ein **Platzhalter**
 * und zählt weder als offen noch als erbracht — genau richtig, denn sie ist
 * beides nicht: nicht geleistet, aber auch nicht terminiert.
 *
 * Deshalb ruft `module/termin-nicht-erschienen.js` diese Funktion beim Ausfall
 * auf: die Zahlen verschieben sich, und ein Rezept in `parsed`/`confirmed`
 * gehört danach auf `in_therapy`. Ein fälschliches „fertig" kann dabei nicht
 * entstehen — `erbracht` zählt nur `done` und sinkt durch eine Freigabe nie.
 *
 * ⚠️ Bekannte Grenze, bewusst nicht hier gelöst: war das Rezept schon
 * `completed`/`abrechnung_status='bereit'` und fällt danach eine Einheit aus,
 * bleibt es das. Diese Funktion schreibt ausschliesslich nach oben (siehe
 * unten) — eine automatische Rücknahme würde in den Abrechnungsstand
 * eingreifen, und das ist eine §302-Entscheidung, keine Nebenwirkung eines
 * Terminklicks. Der Weg zurück führt über „Verordnungen" →
 * Abrechnungsstatus (module/abrechnungsstatus.js).
 *
 * Beide Hälften sind nötig:
 *
 * • Platzhalter zählen nicht als „offen" — sonst der Fehler oben.
 * • Die Einheiten müssen trotzdem erbracht sein — sonst wäre ein Rezept über
 *   6 Einheiten schon nach dem ersten abgehakten Termin „abrechnungsbereit",
 *   nur weil die übrigen fünf noch nicht gebucht sind.
 *
 * Bricht der Patient nach 5 von 6 Einheiten ab, bleibt die Verordnung bewusst
 * in Behandlung. Eine Teilabrechnung ist nach §302 zulässig, aber sie ist eine
 * Entscheidung des Menschen — dafür gibt es in der Rezeptliste den Knopf
 * „Als bereit markieren". Automatisch abrechnen, was nie zu Ende behandelt
 * wurde, wäre schlimmer als der Fehler, den diese Datei behebt.
 *
 * `erbracht` zählt bewusst OHNE Termin-Bedingung: die §302-Positionen entstehen
 * in `abrechnung.routes.js` direkt aus den `done`-Zeilen. Was dort Geld wird,
 * muss hier auch als erbracht gelten — sonst laufen die beiden Sichten
 * auseinander.
 */

import { altsystemVermerkFehler, istGedeckelt, ohneAltsystem, terminZiel, terminZielToplam } from './sitzung-abgleich.js?v=20261230of4';

// Berliner Kalendertag für `behandlungsbeginn` (Befund A2, 01.12.2026)
const BERLIN_TAG = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' });

/**
 * Die Regel allein — ohne Datenbank, damit sie prüfbar bleibt.
 *
 * @param {{offen:number, erbracht:number, einheiten:number|null, istErgoBlanko?:boolean}} stand
 */
export function istFertigBehandelt({ offen, erbracht, einheiten, istErgoBlanko = false }) {
  if (istErgoBlanko) return false;
  if ((offen || 0) > 0) return false;
  // Ohne verordnete Einheitenzahl (Altbestand, Physio-Blanko) bleibt nur „nichts mehr offen".
  if (!einheiten) return true;
  return (erbracht || 0) >= einheiten;
}

/**
 * Führt `prescription_sessions` den Status dieser Verordnung?
 *
 * NEIN bei der Podologie. Dort schreibt die Abrechnungsmaske
 * (`module/podologie-abrechnung.js`) `status='completed'` und
 * `abrechnung_status='bereit'` aus `count(podologie_behandlungen) >=
 * behandlungseinheiten`. Sobald Podologie-Verordnungen ebenfalls Zeilen in
 * `prescription_sessions` tragen (Sitzungsplan, 18.09.2026), würden zwei
 * Zähler dieselben zwei Spalten beschreiben — und der aus dem Hauptbuch könnte
 * nie „fertig" melden, denn ein „erbracht" wird dort für die Podologie nie
 * gesetzt (erbracht heisst hier: eine Zeile in `podologie_behandlungen`).
 * Ergebnis wäre die Falle aus dem Kopf dieser Datei, nur lautlos in die andere
 * Richtung: die Verordnung bliebe ewig `in_therapy`, käme nie auf `bereit`
 * und tauchte in der §302-Liste nie auf. Eine Spalte, ein Schreiber.
 *
 * @param {?string} therapieBereich  `prescriptions.therapie_bereich`
 * @returns {boolean}
 */
export function hauptbuchFuehrtStatus(therapieBereich) {
  return therapieBereich !== 'podo';
}

/**
 * Prüft den Fortschritt einer Verordnung und hebt ihren Status, wenn fällig.
 *
 * Schreibt nur nach oben und nur, wenn kein Mensch bereits eingegriffen hat:
 * `status` wird ausschliesslich aus `confirmed|in_therapy` gehoben, und
 * `abrechnung_status` nur gesetzt, solange er `null` ist UND
 * `abrechnung_status_manuell_am` `null` ist (Ops #310 — vorher stand hier nur
 * die Absicht "manuelle Wahl gewinnt", ohne dass eine Spalte sie festhielt;
 * eine spaeter nachgetragene Sitzung hob den Status doch wieder an, sobald er
 * per Hand auf NULL/'aktiv' zurueckgesetzt worden war).
 *
 * @param supabase         aktiver Supabase-Client
 * @param {string} prescriptionId
 * @param {{fehlerMelden?:boolean}} [optionen]
 * @returns {Promise<{offen:number, erbracht:number, einheiten:number|null, fertig:boolean}|null>}
 */
export async function pruefeVerordnungsfortschritt(supabase, prescriptionId, { fehlerMelden = false } = {}) {
  if (!prescriptionId) return null;

  const zaehler = () => supabase
    .from('prescription_sessions')
    .select('id', { count: 'exact', head: true })
    .eq('prescription_id', prescriptionId);

  const [offenRes, erbrachtRes, rxRes] = await Promise.all([
    zaehler().not('booking_id', 'is', null).eq('status', 'planned'),
    zaehler().eq('status', 'done'),
    supabase.from('prescriptions').select('anzahl_einheiten, therapie_bereich, status, doppelbehandlung, heilmittel_items, hinweise, behandlungsbeginn, is_blanko, rezept_typ').eq('id', prescriptionId).maybeSingle(),
  ]);

  const leseFehler = offenRes.error || erbrachtRes.error || rxRes.error;
  if (fehlerMelden && (leseFehler || !rxRes.data)) throw leseFehler || new Error('Verordnung nicht gefunden.');

  // Podologie: der Status gehört der Abrechnungsmaske, siehe hauptbuchFuehrtStatus().
  if (!hauptbuchFuehrtStatus(rxRes.data?.therapie_bereich) || rxRes.error || rxRes.data?.status === 'parsed') return null;
  // Ergo mit unmöglichem Vermerk über das alte System: Wie viel noch offen ist, weiß niemand. Kein Statuswechsel, bis er berichtigt ist.
  if (altsystemVermerkFehler(rxRes.data)) return null;

  const offen     = offenRes.count || 0;
  const erbracht  = erbrachtRes.count || 0;
  // Doppelbehandlung: ein Termin = zwei Einheiten → fertig nach halb so vielen Sitzungen.
  // Mit zulässiger Menge (Logopädie, Ergotherapie) ist nach ihr Schluss, nicht erst nach der verordneten.
  const istErgoBlanko = rxRes.data?.therapie_bereich === 'ergo' && (rxRes.data?.is_blanko === true || rxRes.data?.rezept_typ === 'blanko');
  const einheiten = istGedeckelt(rxRes.data) ? terminZielToplam(rxRes.data) : terminZiel(ohneAltsystem(rxRes.data)?.anzahl_einheiten ?? null, rxRes.data?.doppelbehandlung);
  const fertig    = istFertigBehandelt({ offen, erbracht, einheiten, istErgoBlanko });

  // Befund A2 (01.12.2026): Auf dem Korrekturweg („nicht erschienen“ -> erledigt) steht der Termin
  // schon auf completed, bevor die Sitzung done wird — der Trigger physio_beginn_nach_terminabschluss
  // (0124) findet dann nichts und `behandlungsbeginn` bleibt leer. Gleiche Regeln wie dort:
  // nur Physio, nur confirmed/in_therapy, nur wenn leer oder später. VOR dem Statuswechsel.
  if (erbracht > 0 && rxRes.data?.therapie_bereich === 'physio') {
    const { data: ersteDone, error: e1 } = await supabase.from('prescription_sessions').select('done_at')
      .eq('prescription_id', prescriptionId).eq('status', 'done').not('done_at', 'is', null)
      .order('done_at', { ascending: true }).limit(1);
    const tag = ersteDone?.[0]?.done_at ? BERLIN_TAG.format(new Date(ersteDone[0].done_at)) : null;
    if (fehlerMelden && e1) throw e1;
    if (tag) {
      const { error: e2 } = await supabase.from('prescriptions').update({ behandlungsbeginn: tag })
        .eq('id', prescriptionId).eq('therapie_bereich', 'physio').in('status', ['confirmed', 'in_therapy'])
        // Festgeschriebene VO (belegnummer) wirft im Trigger prescriptions_festschreibung — nicht anfassen,
        // sonst bricht der Statuswechsel danach ab (Review 01.12.2026).
        .is('belegnummer', null)
        .or(`behandlungsbeginn.is.null,behandlungsbeginn.gt.${tag}`);
      if (fehlerMelden && e2) throw e2;
    }
  }

  if (fertig) {
    const { error: statusFehler } = await supabase.from('prescriptions')
      .update({ status: 'completed' }).eq('id', prescriptionId)
      .in('status', ['confirmed', 'in_therapy']);
    if (fehlerMelden && statusFehler) throw statusFehler;
    // §302-Weiche: erst hier taucht das Rezept in der Kassenabrechnung auf.
    // Bewusst OHNE Bedingung an `kostentraeger_ik`: fehlt die Kasse, landet das
    // Rezept in der Gruppe „Kostenträger fehlt“ und wird dort zugewiesen.
    // Mit der alten Bedingung war diese Gruppe unerreichbar — fertig behandelte
    // Rezepte ohne IK verschwanden lautlos aus der Abrechnung.
    // Ops #310: der Stempel haelt eine Handentscheidung fest
    // (verordnung-status.routes.js) — solange er steht, hebt die Automatik
    // nicht erneut an, auch wenn spaeter noch eine Sitzung nachgetragen wird.
    const { error } = await supabase.from('prescriptions')
      .update({ abrechnung_status: 'bereit' }).eq('id', prescriptionId)
      .neq('status', 'parsed')
      .is('abrechnung_status', null)
      .is('abrechnung_status_manuell_am', null);
    if (fehlerMelden && error) throw error;
  } else {
    const { error } = await supabase.from('prescriptions')
      .update({ status: 'in_therapy' }).eq('id', prescriptionId)
      .in('status', ['confirmed']);
    if (fehlerMelden && error) throw error;
  }

  return { offen, erbracht, einheiten, fertig };
}
