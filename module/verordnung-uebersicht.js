import { datumDe } from './datum.js?v=20261001a';
import { heilmittelText, positionText } from './heilmittel-anzeige.js?v=20261228m3';
import { zeigeFehler } from './liste-werkzeug.js?v=20261225bt2';
import { mitFehlerMelder } from './kopf-dokumente.js?v=20261230of5';
import { anzeigeStatus, ohneExternAbgerechnete } from './extern-betrieb.js?v=20261214c1';
/**
 * verordnung-uebersicht.js — die aktiven Verordnungen eines Patienten,
 * nebeneinander, jede mit eigenem Sitzungszähler.
 *
 * Warum es das gibt
 * ─────────────────
 * Beta-1 (Beta, Podologe · 08.08.2026):
 *
 *   „Wir machen für den einen Patienten zwei Akten auf — einmal die
 *    Nagelspange, einmal die Komplexbehandlung."
 *
 * Zwei Akten für einen Patienten sind ein Behelf, kein Wunsch. Der Grund ist
 * fachlich: eine Nagelspangenbehandlung (Diagnosegruppe UI2) und eine
 * podologische Komplexbehandlung (DF/NF/QF) laufen beim selben Patienten
 * GLEICHZEITIG — das sind zwei getrennte Verordnungen mit getrennten
 * Behandlungseinheiten, getrennten Fristen und getrennter Abrechnung. Parallele
 * Verordnungen sind zulässig (Fragen-Antworten-Katalog Podologie Nr. 33).
 *
 * In der Abrechnung war das nie das Problem: die podologische Verordnung und
 * `podologie_behandlungen` hängen ohnehin je Verordnung zusammen, jede Datei
 * geht getrennt zur Kasse. Gefehlt hat allein die ANZEIGE. Die Patientenakte
 * zeigte im Reiter „Rezepte" damals nur den Physio-Zweig — bei einem Podologen
 * also eine leere Seite, obwohl zwei Verordnungen liefen. Wer sehen wollte,
 * wie viele Einheiten der Nagelspange schon erbracht sind, musste in die
 * Podologie-Abrechnung wechseln und dort in einer Liste ALLER Patienten
 * suchen. Daher der Behelf mit den zwei Akten.
 *
 * Diese Datei zeigt beide Verordnungen dort, wo der Anwender ohnehin steht:
 * in der Akte des Patienten, nebeneinander, jede mit ihrem eigenen Zähler
 * `erbracht / verordnet`.
 *
 * Zwei Zweige, EIN Topf (seit 04.09.2026)
 * ────────────────────────────────────────
 *   Fachbereich            | therapie_bereich | Behandlung
 *   ─────────────────────  | ──────────────── | ──────────────────────
 *   Physio · Ergo · Logo   | ≠ 'podo'         | prescription_sessions
 *   Podologie              | = 'podo'         | podologie_behandlungen
 *
 * Beide Abfragen unten treffen dieselbe Tabelle (`prescriptions`) und werden
 * durch `therapie_bereich` GEGENSEITIG AUSSCHLIESSEND gehalten — das ist
 * Pflicht, nicht Kosmetik: ohne die beiden Filter erschiene ein und dieselbe
 * podologische Zeile zweimal (einmal aus jeder Abfrage), oder eine physio-
 * therapeutische Zeile fiele der podologischen Kartenansicht zu.
 *
 * Hier wird bewusst NICHT nach `profiles.sector` unterschieden, sondern immer
 * beides geladen. Eine interdisziplinäre Praxis führt denselben Patienten in
 * beiden Zweigen, und genau dann ist das Nebeneinander am nötigsten.
 *
 * Warum nicht `verordnungenLaden` aus module/rechnung-verordnung.js
 * ────────────────────────────────────────────────────────────────
 * Das ist der nächste Verwandte und normalisiert dieselben zwei Töpfe. Für die
 * Akte passt es trotzdem nicht:
 *   • Es liefert je nach `sector` genau EINEN Topf — hier werden beide gebraucht.
 *   • Es löst Preise auf (Podologie-Katalog, `bookings → services`) — für einen
 *     Zähler sind das zwei überflüssige Abfragen und eine Katalog-Abhängigkeit.
 *   • Es filtert nicht auf „aktiv" — die Akte soll die LAUFENDEN zeigen.
 * Die Feldnamen sind absichtlich von dort übernommen (`id · quelle · datum ·
 * titel · nummer · einheiten`), damit beide Listen zusammenpassen, falls sie
 * später doch eine Datei werden.
 *
 * Was hier NICHT passiert
 * ───────────────────────
 * Kein Schreiben, keine Statusänderung, keine Abrechnung. Diese Datei liest,
 * zählt und zeigt. Der Klick auf eine Karte springt in das zuständige Panel;
 * das Springen selbst kennt nur `dashboard.js` (`pdSpringeZu`).
 */

'use strict';

import { belegnummerRosette, belegnummerText } from './belegnummer.js?v=20260817';
import { bereichFarbe, bereichBadge, BITTE_PRUEFEN_FARBE } from './abrechnungsstatus.js?v=20261229e13';
// Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`). `ausTopf()` übersetzt
// eine Zeile davon in genau den podologischen Wortschatz, den `ausPodo()`
// unten schon immer erwartet hat (lead_id, behandlungseinheiten,
// therapiefrequenz, dringend, icd10 als Array, status als podologische
// Achse) — dieselbe Grenzfunktion, die auch module/podologie-abrechnung.js
// benutzt.
import { ausTopf, PODO_ARBEITSLISTE_OR, PODO_ABGERECHNET_OR } from './verordnung-topf.js?v=20260930c';
// Ops-Kart #269 (05.09.2026): Verordnungen mit offenen „Bitte prüfen"-Befunden
// sollen in den Karten/Zeilen auffallen. Der Prüfmotor lief bis dahin nur auf
// der Eingabemaske (`verordnung-pruefen-knopf.js`) — `voAusGespeicherterVerordnung`
// ist der fehlende Weg, dieselbe Prüfung auch auf eine gespeicherte Zeile
// anzuwenden, ohne einen zweiten Motor zu schreiben.
import { pruefeVerordnung, zaehleBefunde, voAusGespeicherterVerordnung } from './verordnung-pruefung.js?v=20261230of5';
import { regelsatzLaden } from './verordnung-regelsatz-cache.js?v=20261230of5';
import { ladeFolgeTermine } from './verordnung-fristen-laden.js?v=20261230uf1';
import { on } from './signal.js?v=20260813';
import { hatBeiblatt } from './ergo-beiblatt.js?v=20261230of5';
import { druckenMenueHtml, verdrahteDruckenMenue } from './rechnung-zur-verordnung.js?v=20261230of5';
import { istKasse, rezeptartLabel } from './rezeptart.js?v=20261006a';
import { istBehandlungseinheit, istVergeben, podoBelegung } from './verordnung-termine.js?v=20261102a';
import { aktiveSitzungszeilen } from './sitzung-aktiv.js?v=20260914';
import { altsystemSumme, erbrachteTermine, gesamtMenge, mengenAngabe, planbareSitzungen, terminZielToplam } from './sitzung-abgleich.js?v=20261230of5';
import { ladeAlleSeiten } from './alle-seiten.js?v=20261227ef2';
import { alsBerlinDatum } from './berlin-datum.js';
import { beginnFrist } from './verordnung-gueltigkeit.js?v=20261230uf1';

/** Physio-Sitzungen mit diesem Status gelten als erbracht. */
const PHYSIO_ERBRACHT = ['done', 'completed'];

/**
 * Physio-Verordnungen, die nicht mehr laufen. Gleiche Liste wie im
 * Termin-Seitenbereich (dashboard.js, `loadBkVerordnungen`) — eine Verordnung
 * darf nicht an der einen Stelle als aktiv und an der anderen als erledigt
 * gelten.
 */
export const PHYSIO_ABGESCHLOSSEN = ['completed', 'billed', 'cancelled'];

/**
 * Podologie-Verordnungen, die noch Arbeit sind. Gleiche Liste wie in der
 * Podologie-Abrechnung (dashboard.js, `loadPodologieBilling`): `abgesetzt` und
 * `teilabsetzung` gehören dazu, weil ausgefallenes Geld sichtbar bleiben muss.
 */
export const PODO_AKTIV = ['aktiv', 'abrechenbar', 'abgesetzt', 'teilabsetzung'];

const DE = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : datumDe(iso, '—');
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

/* ═══════════════════════════════════════════════════════════════════════════
   Zählen
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Der Zähler einer Physio-Verordnung.
 *
 * `verordnet` kommt aus `anzahl_einheiten` und nicht aus der Zahl der
 * Sitzungszeilen: `saveRezept` legt die Zeilen zwar passend an, aber eine
 * nachträglich gelöschte Zeile würde den Nenner still verkleinern und die
 * Verordnung sähe vollständig aus, obwohl Einheiten fehlen.
 *
 * @param {object} rx  Zeile aus `prescriptions` inkl. `prescription_sessions`
 * @returns {{erbracht:number, verordnet:number}}
 */
export function physioZaehler(rx) {
  const sessions = Array.isArray(rx?.prescription_sessions) ? rx.prescription_sessions : [];
  const erbracht = erbrachteTermine(rx) + altsystemSumme(rx);
  const verordnet = Number(gesamtMenge(rx)) || sessions.length || 0;
  return { erbracht, verordnet };
}

/**
 * Der Zähler einer Podologie-Verordnung.
 *
 * Anders als im Physio-Topf gibt es hier keine vorab angelegten Platzhalter:
 * eine Zeile in `podologie_behandlungen` entsteht erst, wenn wirklich behandelt
 * wurde. Gezählt wird also schlicht, wie viele Zeilen an der Verordnung hängen.
 *
 * @param {object} vord   Zeile aus `verordnungen`
 * @param {Array}  behs   die zugehörigen `podologie_behandlungen`
 * @returns {{erbracht:number, verordnet:number}}
 */
export function podoZaehler(vord, behs) {
  return {
    erbracht: Array.isArray(behs) ? behs.filter(istBehandlungseinheit).length : 0,
    verordnet: Number(vord?.behandlungseinheiten) || 0,
  };
}

// istBehandlungseinheit + POD_BEHANDLUNGSPOSITIONEN: seit 10.10.2026 in verordnung-termine.js
// (Termin-Karte zaehlt jetzt dieselben Einheiten wie die Akte, gkv-302) — hier re-exportiert.
export { istBehandlungseinheit };

/* ═══════════════════════════════════════════════════════════════════════════
   Laden
   ═══════════════════════════════════════════════════════════════════════════ */

/** Standard-Seitengröße und Obergrenze für stabile ID-Keyset-Pagination (bis 5000 je Topf). */
const STANDARD_SEITENGROESSE = 200;
const STANDARD_MAX_SEITEN = 25;
/** Max. UUIDs je `.in('verordnung_id', ...)`-Aufruf (verhindert PostgREST-414 und 1000-Zeilen-Kappung). */
const BEHANDLUNG_ID_CHUNK = 100;
const BEHANDLUNG_SEITENGROESSE = 500;

/**
 * Lädt eine PostgREST-Abfrage seitenweise über stabile `id ASC`-Keyset-Pagination.
 *
 * @param {() => any} baueAbfrage  Erzeugt eine frische Filter-Builder-Kette je Seite
 * @param {{ seitenGroesse?: number, maxSeiten?: number }} [opts]
 * @returns {Promise<Array>}
 */
async function ladeSeitenweise(
  baueAbfrage,
  { seitenGroesse = STANDARD_SEITENGROESSE, maxSeiten = STANDARD_MAX_SEITEN } = {}
) {
  const groesse = Math.max(1, Number(seitenGroesse) || STANDARD_SEITENGROESSE);
  const seitenLimit = Math.max(1, Number(maxSeiten) || STANDARD_MAX_SEITEN);
  const gesamt = [];
  let cursor = null;

  for (let seite = 0; seite < seitenLimit; seite++) {
    let q = baueAbfrage().order('id', { ascending: true }).limit(groesse);
    if (cursor !== null) {
      if (typeof q.gt !== 'function') break;
      q = q.gt('id', cursor);
    }
    const { data, error } = await q;
    if (error) {
      console.error('[verordnung-uebersicht]', error.message);
      return gesamt;
    }
    if (!Array.isArray(data) || data.length === 0) break;

    const letzter = data[data.length - 1]?.id ?? null;
    if (letzter === null) {
      gesamt.push(...data);
      break;
    }
    if (cursor !== null && String(letzter) <= String(cursor)) {
      console.warn('[verordnung-uebersicht] Pagination abgebrochen: nicht-monotoner Cursor');
      break;
    }
    gesamt.push(...data);
    cursor = letzter;
    if (data.length < groesse) break;
  }
  return gesamt;
}

/**
 * Alle Verordnungen aus BEIDEN Töpfen — je nach Aufruf für einen Patienten
 * oder für die ganze Praxis.
 *
 * Zwei Betriebsarten, EINE Funktion
 * ─────────────────────────────────
 * Ursprünglich beantwortete diese Funktion genau eine Frage: „was läuft bei
 * DIESEM Patienten?" (Akte). Seit dem Umbau der Seite „Verordnungen"
 * (Kemal, 31.08.2026) wird dieselbe Zusammenführung ein zweites Mal gebraucht,
 * nur praxisweit und ohne Filter auf „aktiv". Das ist keine zweite Frage,
 * sondern dieselbe mit weiterem Ausschnitt — deshalb zwei Parameter statt
 * einer vierten Ladefunktion. Die drei bestehenden Lader und warum sie sich
 * unterscheiden, stehen im Kopf dieser Datei.
 *
 * Seit 21.11.2026 werden beide Töpfe per Keyset-Pagination (`id ASC`, 200er-Seiten,
 * bis `maxSeiten = 25`, also bis 5000 je Topf) geladen statt bei 200 abzuschneiden.
 * Die endgültige Sortierung (`ausstellungsdatum DESC`) erfolgt weiterhin unten auf
 * der vereinten Liste.
 *
 * @param {object} sb        Supabase-Client
 * @param {object} opts
 * @param {string} opts.ownerId
 * @param {string} [opts.leadId]   Patient (`leads.id`). Fehlt er, wird
 *        praxisweit geladen — dann tragen die Zeilen den Patientennamen.
 * @param {boolean} [opts.nurAktive=true]  `false` lädt auch abgeschlossene,
 *        abgerechnete und stornierte Verordnungen (Seite „Verordnungen").
 * @param {number} [opts.limit=200]       Seitengröße je PostgREST-Abruf.
 * @param {number} [opts.maxSeiten=25]    Maximale Seitenzahl je Topf.
 * @returns {Promise<Array>} normalisierte Liste, neueste zuerst:
 *   [{ id, quelle:'physio'|'podologie', datum, titel, diagnose, nummer,
 *      nachname, vorname, patientennummer, leadId,
 *      erbracht, verordnet, status, dringend, hausbesuch, ziel }]
 */
export async function ladeAktiveVerordnungen(
  sb,
  { ownerId, leadId, nurAktive = true, limit = STANDARD_SEITENGROESSE, maxSeiten = STANDARD_MAX_SEITEN, mitTerminen = false } = {}
) {
  if (!sb || !ownerId) return [];

  // Beide Töpfe parallel. Der `leads`-Verbund kommt IMMER mit, aus zwei
  // Gründen: praxisweit steht der Name in der Zeile (die Liste zeigt Nachname
  // und Vorname getrennt), und die Belegnummer (<Patienten-Nr.>-<Verordnungs-
  // Nr.>) lässt sich ohne `patientennummer` nicht zusammensetzen — sie steht
  // bis zur ersten Abrechnung nicht in der Zeile.
  // Die zweite Zeile je Select (therapie_bereich .. aerzte) wird NUR für den
  // Prüfmotor gebraucht (Ops-Kart #269, siehe unten `pruefeZeile`) — die
  // Karten/Zeilen selbst lesen diese Felder nicht.
  //
  // ⚠️ Dieselbe Regel gilt für `kostentraeger_ik` und
  // `leads(versichertennummer)` (06.09.2026): `krankenkasse_ik` ist überall
  // NULL und `prescriptions.versichertennummer` füllt nur die podologische
  // Maske — ohne beide Rückfallfelder trug JEDE Zeile der Liste ein
  // Ausrufezeichen. Begründung am Feld in verordnung-pruefung.js.
  //
  // ⚠️ `aerzte!arzt_id(lanr,bsnr)` MUSS mitkommen: `doctor_lanr`/`doctor_bsnr`
  // auf `prescriptions` sind oft leer, obwohl der verknüpfte Arzt LANR/BSNR
  // führt (derselbe Fallback wie in verordnung-detail.js und der §302-Abgabe,
  // `api-backend/billing/api/abrechnung.routes.js`). Ohne den Join meldete der
  // Motor hier „LANR fehlt", wo die Detailansicht — die den Join hat — nichts
  // zu melden hatte: zwei Urteile über dieselbe Verordnung. Gefunden von
  // `canli-test`, 05.09.2026.
  const rxSelect =
    'id, patient_id, ausstellungsdatum, gueltig_bis, diagnosegruppe, icd10, heilmittel, ' +
    'anzahl_einheiten, frequenz, status, is_dringend, hausbesuch, ' +
    'belegnummer, verordnungsnummer, ' +
    (mitTerminen ? 'doppelbehandlung, prescription_sessions(id, status, done_at, booking_id, bookings(start_time, status)), ' : 'prescription_sessions(id, status, done_at), ') +
    'therapie_bereich, icd10_2, leitsymptomatik, pat_leitsymptomatik, ' +
    'heilmittel_position, heilmittel_items, behandlungsbeginn, ' +
    'versichertennummer, krankenkasse_ik, kostentraeger_ik, doctor_lanr, doctor_bsnr, rezeptart, extern_abgerechnet_am, bericht_angefordert, bericht_status, ' +
    // C2 (01.12.2026): Felder, die voAusGespeicherterVerordnung liest — sonst falsche ⚠ in der Liste.
    'diagnose_freitext, hinweise, ergaenzendes_heilmittel, ergaenzend_einheiten, ergaenzend_position, is_blanko, is_lhb_bvb, entlassmanagement, entlassungsdatum, unterbrechungen:prescription_unterbrechungen(von,bis,grund), warnings, ' +
    'leads!patient_id(first_name, last_name, patientennummer, geburtsdatum, versichertennummer, business_id), aerzte!arzt_id(arzt_name, lanr, bsnr)';
  const voSelect =
    'id, patient_id, patient_name, ausstellungsdatum, diagnosegruppe, icd10, icd10_2, ' +
    'anzahl_einheiten, frequenz, status, abrechnung_status, is_dringend, hausbesuch, rezeptart, extern_abgerechnet_am, ' +
    'behandlungsanlass, heilmittel_items, belegnummer, verordnungsnummer, ' +
    'leitsymptomatik, pat_leitsymptomatik, heilmittel, heilmittel_position, behandlungsbeginn, ' +
    'versichertennummer, krankenkasse_ik, kostentraeger_ik, doctor_lanr, doctor_bsnr, ' +
    'diagnose_freitext, ergaenzendes_heilmittel, ergaenzend_einheiten, ' +
    'leads!patient_id(first_name, last_name, patientennummer, versichertennummer, business_id), aerzte!arzt_id(arzt_name, lanr, bsnr)';

  const baueRxAbfrage = () => {
    let q = sb.from('prescriptions')
      .select(rxSelect)
      .eq('owner_id', ownerId)
      // Pflichtfilter (siehe Kopf) — sonst erscheint eine podologische Zeile
      // zusätzlich hier. `.or()` statt `.neq()`: Altbestand vor Einführung des
      // Felds führt `therapie_bereich = NULL`, und `<> 'podo'` liesse NULL-
      // Zeilen in SQL aus dem Ergebnis fallen.
      .or('therapie_bereich.is.null,therapie_bereich.neq.podo');
    if (leadId) q = q.eq('patient_id', leadId);
    // Der Filter „läuft noch" gilt nur in der Akte. Die Seite „Verordnungen"
    // zeigt auch Abgerechnetes — dort ist gerade der Statuswechsel die
    // Information, und eine Verordnung, die nach der Abrechnung aus der Liste
    // verschwindet, sieht aus wie ein Datenverlust.
    if (nurAktive) q = ohneExternAbgerechnete(q).not('status', 'in', `(${PHYSIO_ABGESCHLOSSEN.map(s => `"${s}"`).join(',')})`);
    return q;
  };

  const baueVoAbfrage = () => {
    let q = sb.from('prescriptions')
      .select(voSelect)
      .eq('owner_id', ownerId)
      // Gegenstück zum obigen Filter — Pflicht, nicht Kosmetik (siehe Kopf).
      .eq('therapie_bereich', 'podo');
    if (leadId) q = q.eq('patient_id', leadId);
    if (nurAktive) q = q.or(`${PODO_ARBEITSLISTE_OR},${PODO_ABGERECHNET_OR}`);
    return q;
  };

  const seitenOpts = { seitenGroesse: limit, maxSeiten };
  const [rxs, vordsRoh, lead] = await Promise.all([
    ladeSeitenweise(baueRxAbfrage, seitenOpts),
    ladeSeitenweise(baueVoAbfrage, seitenOpts),
    leadId
      ? (async () => {
          const { data } = await sb.from('leads').select('patientennummer').eq('id', leadId).maybeSingle();
          return data || null;
        })()
      : Promise.resolve(null),
  ]);

  // Ab hier spricht der podologische Zweig wieder seinen gewohnten Wortschatz
  // (lead_id, behandlungseinheiten, therapiefrequenz, dringend, icd10 als
  // Array, status als podologische Achse) — übersetzt an der Grenze, damit
  // `ausPodo()` unten unverändert bleibt.
  const vords = vordsRoh.map(ausTopf);

  // Behandlungen erst jetzt, denn sie hängen an der Verordnung und nicht am
  // Patienten — `podologie_behandlungen` führt kein lead_id.
  // In 100er-UUID-Blöcken + seitenweise laden: vermeidet PostgREST-414 bei
  // >200 Verordnungen sowie die 1000-Zeilen-Standardkappung bei vielen Behandlungen.
  let behsProVord = new Map();
  if (vords.length) {
    // `hpnr_codes` MUSS mitkommen: `istBehandlungseinheit` entscheidet daran,
    // ob eine Zeile gegen die verordnete Menge zählt (eine Eingangsbefundung
    // allein tut das nicht). Ohne die Spalte sah die Funktion immer `undefined`
    // und zählte jede Zeile mit — die Regel war zwar geschrieben, wirkte hier
    // aber nie. Gefunden beim Umbau der Seite „Verordnungen" (02.09.2026).
    const vordIds = vords.map(v => v.id).filter(Boolean);
    for (let i = 0; i < vordIds.length; i += BEHANDLUNG_ID_CHUNK) {
      const chunk = vordIds.slice(i, i + BEHANDLUNG_ID_CHUNK);
      const behs = await ladeSeitenweise(
        () => sb.from('podologie_behandlungen')
          .select('id, verordnung_id, behandlungsdatum, hpnr_codes')
          .eq('owner_id', ownerId)
          .is('storniert_am', null)        // stornierte Behandlungen zaehlen nicht (Migration 0026)
          .in('verordnung_id', chunk),
        { seitenGroesse: BEHANDLUNG_SEITENGROESSE, maxSeiten }
      );
      for (const b of behs) {
        if (!behsProVord.has(b.verordnung_id)) behsProVord.set(b.verordnung_id, []);
        behsProVord.get(b.verordnung_id).push(b);
      }
    }
  }

  // Nur für die Seite „Verordnungen" (module/verordnung-ansicht.js). `null` = Termine nicht geladen:
  // dann wird nichts über offene Einheiten behauptet, sonst würde doppelt geplant.
  const podoTermine = mitTerminen ? await ladePodoTermineJeVerordnung(sb, { ownerId, ids: vords.map(v => v.id).filter(Boolean) }) : null;
  const jetztIso = new Date().toISOString();

  const patientennummer = lead?.patientennummer ?? null;

  // ── Prüfung (Ops-Kart #269) ─────────────────────────────────────────────
  // Nur AKTIVE Verordnungen werden geprüft. Bei abgerechneten/stornierten/
  // archivierten wäre z. B. „Frist abgelaufen" eine Dauerwarnung über einen
  // längst erledigten Vorgang — das kehrte den Sinn der Markierung
  // (Korrekturbedarf JETZT) ins Gegenteil und würde die Liste stumpf machen.
  const physioAktiv = rxs.filter(rx => !PHYSIO_ABGESCHLOSSEN.includes(rx.status));
  const podoAktiv = vords.filter(v => PODO_AKTIV.includes(v.status));

  const bereicheNoetig = new Set(physioAktiv.map(rx => rx.therapie_bereich || ''));
  if (podoAktiv.length) bereicheNoetig.add('podologie');

  const regelsaetze = new Map();
  await Promise.all([...bereicheNoetig].map(async (b) => {
    regelsaetze.set(b, await regelsatzLaden(sb, b));
  }));
  // Ergotherapie: Schließt eine verspätet begonnene Verordnung an die vorherige an? Lädt nur, wenn es eine solche gibt.
  const folgeTermine = await ladeFolgeTermine(sb, rxs);

  /**
   * `null` = nicht geprüft (inaktiv oder ohne Regelsatz), sonst Kurzurteil.
   *
   * `befunde` kommt seit dem 06.09.2026 mit: „sadece hata var deyip bırakması
   * bir işe yaramıyor" (Kemal). Ein Ausrufezeichen ohne Grund ist keine
   * Information — die Zeile trägt den Grund jetzt in ihrem Titel, die
   * aufgeschlagene Verordnung setzt ihn an das betroffene Feld
   * (module/verordnung-feldmarker.js). Nur Blocker und Warnungen; Hinweise
   * lösen die Markierung ohnehin nicht aus.
   */
  const pruefeZeile = (row, bereichRoh) => {
    const regelsatz = regelsaetze.get(bereichRoh || '');
    if (!regelsatz) return null;
    const ergebnis = pruefeVerordnung(voAusGespeicherterVerordnung({ ...row, folge_letzter_termin: folgeTermine.get(row.id) }), regelsatz);
    return {
      bittePruefen: !ergebnis.sauber,
      anzahl: zaehleBefunde(ergebnis),
      befunde: ergebnis.befunde
        .filter(b => b.schwere !== 'hinweis')
        .map(b => ({ schwere: b.schwere, text: b.text, feld: b.feld })),
    };
  };

  const ausPhysio = rxs.map(rx => {
    const { erbracht, verordnet } = physioZaehler(rx);
    const p = rx.leads || {};
    const pnr = p.patientennummer ?? patientennummer;
    return {
      id: rx.id,
      quelle: 'physio',
      ziel: 'verordnungen',
      datum: rx.ausstellungsdatum,
      beginnBis: beginnFrist(rx).frist,
      titel: (Array.isArray(rx.heilmittel_items) && rx.heilmittel_items.length > 1)
        ? rx.heilmittel_items.map(it => heilmittelText(it.bezeichnung) || positionText(it.code, rx.therapie_bereich)).filter(Boolean).join(' · ')
        : (heilmittelText(rx.heilmittel) || rx.diagnosegruppe || 'Verordnung'),
      diagnose: [rx.icd10, rx.diagnosegruppe].filter(Boolean).join(' · '),
      frequenz: rx.frequenz || '',
      mengenAngabe: mengenAngabe(rx),
      nummer: belegnummerRosette(rx, { patientennummer: pnr, escapeHtml: esc, titel: BELEG_TITEL }),
      nummerText: belegnummerText(rx, { patientennummer: pnr }),
      nachname: p.last_name || '',
      vorname: p.first_name || '',
      patientennummer: pnr ?? null,
      leadId: rx.patient_id || null,
      standortId: p.business_id ?? null,   // Phase I: Standort-Zuschnitt der Seite (NULL = praxisweit)
      erbracht, verordnet,
      status: anzeigeStatus(rx, rx.status),
      entwurf: rx.status === 'parsed',
      rezeptart: rx.rezeptart || null,
      druckRx: { therapie_bereich: rx.therapie_bereich, rezeptart: rx.rezeptart, is_blanko: rx.is_blanko },
      ...(mitTerminen ? { ...physioTermine(rx, jetztIso), begonnen: !!rx.behandlungsbeginn, behandlung: null, arztName: rx.aerzte?.arzt_name || '',
        ergaenzend: [rx.ergaenzend_einheiten && `${rx.ergaenzend_einheiten}×`, rx.ergaenzendes_heilmittel].filter(Boolean).join(' '),
        berichtOffen: !!rx.bericht_angefordert && rx.bericht_status !== 'erledigt' } : {}),
      dringend: !!rx.is_dringend,
      hausbesuch: !!rx.hausbesuch,
      pruefung: PHYSIO_ABGESCHLOSSEN.includes(rx.status) ? null : pruefeZeile(rx, rx.therapie_bereich),
    };
  });

  const ausPodo = vords.map(v => {
    const { erbracht, verordnet } = podoZaehler(v, behsProVord.get(v.id));
    // `icd10` ist im Podologie-Topf ein text[], im Physio-Topf eine Spalte —
    // beim Umschreiben leicht zu verwechseln (db/SCHEMA.sql, Warnung dort).
    const icd = Array.isArray(v.icd10) ? v.icd10.filter(Boolean).join(', ') : (v.icd10 || '');
    const p = v.leads || {};
    const pnr = p.patientennummer ?? patientennummer;
    const ausName = p.last_name ? null : nameAusFreitext(v.patient_name);
    return {
      id: v.id,
      quelle: 'podologie',
      ziel: 'podologie',
      datum: v.ausstellungsdatum,
      titel: podoTitel(v),
      diagnose: [icd, v.diagnosegruppe].filter(Boolean).join(' · '),
      frequenz: v.therapiefrequenz || '',
      nummer: belegnummerRosette(v, { patientennummer: pnr, escapeHtml: esc, titel: BELEG_TITEL }),
      nummerText: belegnummerText(v, { patientennummer: pnr }),
      nachname: p.last_name || ausName?.nachname || '',
      vorname:  p.first_name || ausName?.vorname  || '',
      patientennummer: pnr ?? null,
      leadId: v.lead_id || null,
      standortId: p.business_id ?? null,
      erbracht, verordnet,
      status: anzeigeStatus(v, v.status),
      entwurf: v.bearbeitung_status === 'parsed',
      rezeptart: v.rezeptart || null,
      ...(mitTerminen ? { ...podoTermineStand(v, podoTermine && (podoTermine.get(v.id) || []), behsProVord.get(v.id), jetztIso), begonnen: !!v.behandlungsbeginn, behandlung: v.heilmittel || null, arztName: v.aerzte?.arzt_name || '' } : {}),
      dringend: !!v.dringend,
      hausbesuch: !!v.hausbesuch,
      pruefung: PODO_AKTIV.includes(v.status) ? pruefeZeile(v, 'podologie') : null,
    };
  });

  return [...ausPhysio, ...ausPodo]
    .sort((a, b) => String(b.datum || '').localeCompare(String(a.datum || '')));
}

/**
 * Offene Einheiten und nächster Termin einer Physio-/Ergo-/Logo-Verordnung. Offen = unvergebene aktive
 * Sitzungszeilen + noch nicht angelegte Zeilen (module/sitzung-abgleich.js legt sie erst beim Planen an).
 * @param {any} rx @param {string} jetztIso
 */
export function physioTermine(rx, jetztIso) {
  const zeilen = Array.isArray(rx?.prescription_sessions) ? rx.prescription_sessions : [];
  const aktiv = planbareSitzungen(rx, aktiveSitzungszeilen(zeilen));
  const unvergeben = aktiv.filter((/** @type {any} */ s) => !s.booking_id && !PHYSIO_ERBRACHT.includes(s.status)).length;
  const fehlend = Math.max(0, terminZielToplam(rx) - zeilen.filter((/** @type {any} */ s) => s.status !== 'cancelled').length);
  return { offen: unvergeben + fehlend, naechsterTermin: naechsterTermin(aktiv.filter((/** @type {any} */ s) => !PHYSIO_ERBRACHT.includes(s.status)).map((/** @type {any} */ s) => s.bookings), jetztIso) };
}

/** Dasselbe für die Podologie: gerechnet, nicht gezählt (module/verordnung-termine.js `podoBelegung`). @param {any} v @param {any[] | null} termine @param {any[] | undefined} behandlungen @param {string} jetztIso */
export function podoTermineStand(v, termine, behandlungen, jetztIso) {
  if (!termine) return { offen: null, naechsterTermin: null };
  return { offen: podoBelegung(v.behandlungseinheiten, termine, behandlungen || [], alsBerlinDatum).offen, naechsterTermin: naechsterTermin(termine, jetztIso) };
}

/** @param {any[]} termine @param {string} jetztIso @returns {string | null} */
function naechsterTermin(termine, jetztIso) {
  const jetzt = Date.parse(jetztIso);
  return termine.filter(b => b?.start_time && istVergeben(b) && b.status !== 'completed' && Date.parse(b.start_time) >= jetzt)
    .map(b => b.start_time).sort((a, b) => Date.parse(a) - Date.parse(b))[0] || null;
}

/** @param {any} sb @param {{ ownerId: string, ids: string[] }} o @returns {Promise<Map<string, any[]> | null>} null bei Ladefehler */
async function ladePodoTermineJeVerordnung(sb, { ownerId, ids }) {
  /** @type {Map<string, any[]>} */
  const je = new Map();
  for (let i = 0; i < ids.length; i += BEHANDLUNG_ID_CHUNK) {
    const block = ids.slice(i, i + BEHANDLUNG_ID_CHUNK);
    const { data, error } = await ladeAlleSeiten((von, bis) => sb.from('bookings')
      .select('id, verordnung_id, start_time, status, no_show')
      .eq('owner_id', ownerId).in('verordnung_id', block).order('id', { ascending: true }).range(von, bis));
    if (error) { console.error('[verordnung-uebersicht] Termine:', error.message); return null; }
    for (const b of data) je.set(b.verordnung_id, [...(je.get(b.verordnung_id) || []), b]);
  }
  return je;
}

const BELEG_TITEL = 'Patientennummer-Verordnungsnummer — dieselbe Nummer steht auf Rechnung und Abrechnungsdatei';

/**
 * Notbehelf für Podologie-Verordnungen OHNE Patientenakte.
 *
 * `verordnungen.patient_name` ist ein Freitextfeld aus der Zeit, als eine
 * Verordnung ohne `lead_id` angelegt werden konnte; es steht dort in der Form
 * „Werner Müller" oder „Werner Müller · 1955-12-19". Getrennte Spalten für
 * Nach- und Vorname gibt es dort nicht.
 *
 * Geraten wird bewusst nur das Nötigste — letztes Wort = Nachname, Rest =
 * Vorname. Bei „von der Heide" ist das falsch, und das ist hinnehmbar: die
 * Zeile ist ohnehin ein Altfall, der an eine Akte gebunden gehört (ohne
 * `lead_id` vergibt der Trigger auch keine Verordnungsnummer, die Belegnummer
 * bleibt dann leer). Neu entstehen solche Zeilen nicht mehr —
 * `podologie-abrechnung.js` verlangt bei GKV die Auswahl aus der Kartei.
 */
function nameAusFreitext(roh) {
  const text = String(roh || '').split('·')[0].trim();
  if (!text) return null;
  const teile = text.split(/\s+/);
  if (teile.length === 1) return { nachname: teile[0], vorname: '' };
  return { nachname: teile[teile.length - 1], vorname: teile.slice(0, -1).join(' ') };
}

/**
 * Überschrift einer Podologie-Verordnung. Die Diagnosegruppe ist das, worüber
 * in der Praxis gesprochen wird („die UI2 läuft noch"), deshalb steht sie vorn.
 */
function podoTitel(v) {
  const dg = v.diagnosegruppe || '';
  if (dg) return dg + (PODO_DG_TEXT[dg.slice(0, 3)] ? ' · ' + PODO_DG_TEXT[dg.slice(0, 3)] : '');
  if ((v.rezeptart || 'kassen') !== 'kassen') return v.behandlungsanlass || v.rezeptart;
  return 'Verordnung';
}

/**
 * Klartext zu den podologischen Diagnosegruppen. Nur die vier, die es gibt —
 * bewusst kurz, die Karte soll aus zwei Metern lesbar bleiben.
 * Quelle: Heilmittel-Richtlinie, Abschnitt Podologie.
 */
const PODO_DG_TEXT = {
  DF1: 'Diabetisches Fußsyndrom',
  DF2: 'Diabetisches Fußsyndrom',
  NF1: 'Neuropathischer Fuß',
  NF2: 'Neuropathischer Fuß',
  QF1: 'Querschnitt-Fußsyndrom',
  QF2: 'Querschnitt-Fußsyndrom',
  UI1: 'Nagelkorrektur',
  UI2: 'Nagelspange',
};

/* ═══════════════════════════════════════════════════════════════════════════
   Zeichnen
   ═══════════════════════════════════════════════════════════════════════════ */

/**
 * Zeichnet die Karten nebeneinander. Ohne laufende Verordnung wird nichts
 * gezeichnet — ein leerer Kasten mit „keine Verordnung" nimmt in der Akte nur
 * Platz weg, den die Reiter darunter besser gebrauchen.
 *
 * @param {HTMLElement} el
 * @param {Array} liste            Rückgabe von ladeAktiveVerordnungen
 * @param {object} [deps]
 * @param {Function} [deps.onSprung]  (ziel, id, extra) — Klick auf eine Karte
 * @param {string}   [deps.leadId]    wandert im Sprung mit
 * @param {Function} [deps.onBeleg]   (rxId, typ, leadId) — nur wenn gesetzt, bekommt jede
 *   Karte das „Drucken ▾"-Menü (Zuzahlungsrechnung/RZG-Quittung bei Kasse,
 *   Rechnung sonst). Die Akte setzt es; andere Aufrufer bleiben ohne Menü.
 */
export function rendereVerordnungsUebersicht(el, liste, deps = {}) {
  if (!el) return;
  if (!liste?.length) { el.innerHTML = ''; el.hidden = true; return; }
  el.hidden = false;

  const kopf = liste.length > 1
    ? `<div style="font-size:11px;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">
         ${liste.length} laufende Verordnungen
       </div>`
    : `<div style="font-size:11px;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;">
         Laufende Verordnung
       </div>`;

  // auto-fit statt fester Spaltenzahl: bei zwei Verordnungen stehen sie
  // nebeneinander, auf dem Telefon untereinander — ohne eigenen Breakpoint.
  el.innerHTML = kopf + `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px;">`
    + liste.map(v => karteHtml(v, !!deps.onBeleg)).join('')
    + `</div>`;

  el.querySelectorAll('.vu-karte').forEach(b => {
    b.addEventListener('click', () => deps.onSprung?.(b.dataset.ziel, b.dataset.id, { leadId: deps.leadId }));
  });
  if (deps.onBeleg) verdrahteDruckenMenue(el, { onEintrag: (rxId, typ) => deps.onBeleg(rxId, typ, deps.leadId) });
}

/**
 * Der Tooltip der markierten Karte nennt den Grund.
 *
 * Spiegel von `pruefTitel` in module/verordnung-liste.js — bewusst zwei Zeilen
 * Code an zwei Stellen statt eines Moduls für vier Zeilen; wichtig ist, dass
 * beide Ansichten dieselben Befunde zeigen, und die kommen aus derselben
 * `pruefung` (siehe `pruefeZeile`).
 */
function pruefTitel(pruefung) {
  const befunde = Array.isArray(pruefung?.befunde) ? pruefung.befunde : [];
  if (!befunde.length) return 'Bitte prüfen — zum Öffnen klicken.';
  const zeilen = befunde.slice(0, 4).map(b => `• ${b.text}`);
  if (befunde.length > 4) zeilen.push(`• … und ${befunde.length - 4} weitere`);
  return ['Bitte prüfen:', ...zeilen, '', 'Zum Öffnen und Korrigieren klicken.'].join('\n');
}

function karteHtml(v, mitMenue = false) {
  const bittePruefen = !!v.pruefung?.bittePruefen;
  const farbe = bittePruefen ? BITTE_PRUEFEN_FARBE : bereichFarbe(v.quelle);
  const offen = Math.max(0, (v.verordnet || 0) - (v.erbracht || 0));
  const pct = v.verordnet > 0 ? Math.min(100, Math.round((v.erbracht / v.verordnet) * 100)) : 0;
  // Voll heisst nicht fertig: erbracht > verordnet wäre ein Fehler und soll
  // auffallen, deshalb rot statt einfach abgeschnitten.
  const zuviel = v.verordnet > 0 && v.erbracht > v.verordnet;
  const balkenFarbe = zuviel ? '#ef4444' : farbe;

  const marker = [
    v.entwurf ? '<span>Entwurf · noch zu prüfen</span>' : '',
    bittePruefen ? `<span style="color:${BITTE_PRUEFEN_FARBE};font-weight:600;">Bitte prüfen</span>` : '',
    v.mengenAngabe ? `<span>${esc(v.mengenAngabe)}</span>` : '',
    v.dringend ? '<span style="color:#ef4444;font-weight:600;">Dringend</span>' : '',
    v.hausbesuch ? '<span>Hausbesuch</span>' : '',
    v.frequenz ? `<span>${esc(v.frequenz)}</span>` : '',
  ].filter(Boolean).join(' · ');

  // Mit Menü trägt der Rahmen die äußere Hülle, Sprungknopf und Menü liegen
  // beide darin (Knopf im Knopf wäre ungültig). podoloji 10.10.2026: zwischen
  // den Karten wurde der Knopf der falschen Verordnung zugeordnet — Risiko,
  // den Beleg an die falsche Verordnung zu hängen. Text nach Kostenträger.
  const rahmen = `border-radius:10px;border:1px solid var(--border);border-left:3px solid ${farbe};background:var(--bg-card);`;
  const menue = mitMenue
    ? `<div style="display:flex;justify-content:flex-end;padding:0 10px 8px;">${druckenMenueHtml({ id: v.id, rezeptart: v.rezeptart, rx: v.druckRx, touch: true, label: hatBeiblatt(v.druckRx) ? 'Drucken' : istKasse(v.rezeptart) ? 'Zuzahlung' : 'Rechnung' })}</div>`
    : '';
  const artBadge = mitMenue
    ? `<span style="font-size:10px;padding:1px 6px;border-radius:6px;border:1px solid var(--border);color:var(--text-muted);">${esc(istKasse(v.rezeptart) ? 'GKV' : (rezeptartLabel(v.rezeptart) || '').split(' ')[0])}</span>`
    : '';
  const karte = `<button type="button" class="vu-karte" data-ziel="${esc(v.ziel)}" data-id="${esc(v.id)}"
    title="${bittePruefen ? esc(pruefTitel(v.pruefung)) : 'Öffnen'}"
    style="text-align:left;width:100%;padding:12px 14px;${mitMenue ? 'border:none;background:transparent;border-radius:10px;' : rahmen}color:var(--text-main);
           cursor:pointer;display:flex;flex-direction:column;gap:7px;">
    <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
      ${bereichBadge(v.quelle)}
      ${artBadge}
      ${v.nummer || ''}
      <span style="margin-left:auto;font-size:11px;color:var(--text-muted);">${DE(v.datum)}</span>
    </div>

    <div style="font-weight:600;font-size:13px;line-height:1.3;">${esc(v.titel)}</div>
    ${v.diagnose ? `<div style="font-size:11px;color:var(--text-muted);">${esc(v.diagnose)}</div>` : ''}

    <div style="display:flex;align-items:baseline;gap:6px;margin-top:2px;">
      <span style="font-size:18px;font-weight:700;color:${balkenFarbe};">${v.erbracht}</span>
      <span style="font-size:12px;color:var(--text-muted);">/ ${v.verordnet || '—'} Einheiten</span>
      ${offen ? `<span style="margin-left:auto;font-size:11px;color:var(--text-muted);">noch ${offen}</span>` : ''}
    </div>
    <div style="height:5px;border-radius:3px;background:var(--border);overflow:hidden;">
      <div style="height:100%;width:${pct}%;background:${balkenFarbe};"></div>
    </div>

    ${marker ? `<div style="font-size:11px;color:var(--text-muted);display:flex;gap:5px;flex-wrap:wrap;">${marker}</div>` : ''}
  </button>`;
  return mitMenue ? `<div style="display:flex;flex-direction:column;min-width:0;${rahmen}">${karte}${menue}</div>` : karte;
}

/** Zähler gegen veraltete Antworten — siehe zeigeVerordnungsUebersicht. */
let _laufendeAbfrage = 0;

/**
 * Der zuletzt gezeigte Stand — damit der Zuhörer unten weiss, WAS er neu
 * zeichnen soll. Es gibt genau einen Behälter in der Akte, deshalb reicht
 * eine Variable.
 */
let _letzterAufruf = null;
let _hoertZu = false;

/**
 * Ops #181: `abrechnungsstatus.js` meldet seit dem 15.08.2026
 * `verordnungen:changed`, aber die Übersicht in der Patientenakte hörte nicht
 * zu — wer den Status änderte oder eine Verordnung anlegte, sah in der offenen
 * Akte weiter den alten Stand, bis er den Patienten neu aufschlug.
 *
 * Einmal registrieren, nicht bei jedem Aufschlagen: sonst sammeln sich
 * Zuhörer an, und ein Patientenwechsel löste am Ende ein Dutzend Abfragen aus
 * (dieselbe Falle wie bei `podBillingContent`, Ops #190).
 */
function zuhoererAnmelden() {
  if (_hoertZu) return;
  _hoertZu = true;
  const nachziehen = () => {
    const a = _letzterAufruf;
    // Nur wenn der Behälter noch im Dokument hängt — sonst zeichnet die
    // Akte eines längst geschlossenen Patienten im Hintergrund weiter.
    if (a?.el?.isConnected) zeigeVerordnungsUebersicht(a.el, a.deps);
  };
  on('verordnungen:changed', nachziehen);
}

/**
 * Laden und zeichnen in einem Aufruf — das ist die Schnittstelle für die Akte.
 *
 * @param {HTMLElement} el
 * @param {object} deps  { sb, ownerId, leadId, onSprung }
 */
export async function zeigeVerordnungsUebersicht(el, deps = {}) {
  if (!el) return;
  _letzterAufruf = { el, deps };
  zuhoererAnmelden();
  // Zuerst leeren, dann laden. Ohne diese Zeile stehen beim Wechsel auf den
  // nächsten Patienten für die Dauer der Abfrage noch die Verordnungen des
  // vorigen da — mit Zähler, also glaubwürdig falsch. Ein kurzer leerer Platz
  // ist harmlos, eine fremde Verordnung in der Akte nicht.
  el.innerHTML = '';
  el.hidden = true;

  // Zweite Sicherung, gegen das Wettrennen: wer schnell durch die Patienten
  // klickt, löst mehrere Abfragen aus, und die langsamere Antwort darf die
  // spätere Anzeige nicht überschreiben. Der Zähler ist modulweit, weil es
  // genau EINEN Behälter in der Akte gibt.
  const meins = ++_laufendeAbfrage;
  const melder = mitFehlerMelder(deps.sb || {});
  const liste = await ladeAktiveVerordnungen(deps.sb && melder.client, { ownerId: deps.ownerId, leadId: deps.leadId });
  if (meins !== _laufendeAbfrage) return;
  if (melder.fehler()) { zeigeFehler(el, 'Verordnungen konnten nicht geladen werden.', () => zeigeVerordnungsUebersicht(el, deps)); return; }
  rendereVerordnungsUebersicht(el, liste, deps);
}
