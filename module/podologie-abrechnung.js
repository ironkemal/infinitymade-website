/**
 * podologie-abrechnung.js — „Behandlungen": Tagesbehandlung und Verordnungsliste
 * der Podologie.
 *
 * ⚠ Der Dateiname stimmt seit dem 09.09.2026 nicht mehr ganz. Der §302-Teil ist
 * ausgezogen: Auswahlliste, Sammellauf, Dateieinheit-Abzeichen, „trotzdem
 * übernehmen" und der Abrechnungszeitraum stehen jetzt in
 * `module/abrechnung-auswahl.js`, gemeinsam mit Physio/Ergo/Logo — EIN
 * §302-Bildschirm für alle vier Fachbereiche (`archive/rapor/ABRECHNUNG_BILDSCHIRM_PLAN.md`,
 * Abschnitt 0 Nr. 1 und Phase 1). Umbenannt wurde die Datei NICHT: ein
 * Dateiname ist billiger falsch als eine Umbenennung, die jeden Import, jeden
 * Cache-Buster und jede Fundstelle in `funktionen/INDEX.json` mitzieht.
 * Was hier bleibt: eine Behandlung auf eine bestehende Verordnung buchen, mit
 * allen Vertragssperren (78040 · 78100 · Erstbefundung je Nagel), und die
 * Verordnungsliste dieser Praxis.
 *
 * Herkunft
 * ────────
 * Reiner Umzug aus `dashboard.js` (Zeilen 23351–24617), Stand 27.08.2026.
 * Grundlage ist die Einkreisungs-Entscheidung des Konseys vom 13.08.2026:
 * `dashboard.js` wächst nicht mehr, und was angefasst wird, zieht um. Die
 * Podologie war als zusammenhängender Block der erste Kandidat.
 *
 * ⚠ An Aussehen und Verhalten wurde beim Umzug NICHTS geändert. Auch bekannte
 * Fehler sind mitgezogen worden, statt sie unterwegs zu reparieren — ein Umzug,
 * bei dem gleichzeitig repariert wird, lässt sich hinterher nicht mehr prüfen.
 *
 * Nachgereicht am 28.08.2026: der Zuhörer der §302-Knöpfe hängte sich bei jedem
 * Rendern erneut an das statische `#podBillingContent` und sammelte sich an —
 * ein Klick löste nach N Renderungen N Anfragen aus. Er sitzt jetzt wie der
 * Listen-Zuhörer EINMAL auf Modulebene (siehe dort). Gegenstück im Backend:
 * bereits abgerechnete Verordnungen werden mit 409 abgewiesen.
 *
 * Was NICHT mitgekommen ist
 * ─────────────────────────
 * `rechnungAusVerordnung()` bleibt in `dashboard.js`. Die Funktion SCHREIBT in
 * `invLines`, `invVerordnungId`, `invBehandlungIds` und
 * `invPatientInsuranceType` — Modul-Variablen des Rechnungseditors. Import-
 * Bindungen sind in ES-Modulen schreibgeschützt, eine Zuweisung von hier aus
 * wäre ein TypeError. Sie kommt als `ctx.rechnungAusVerordnung` herein und
 * holt sich die Verordnung über den Export `getPodVerordnung()`.
 *
 * Die ICD-Regeln der Diagnosegruppen sind in `diagnosegruppen-regeln.js`
 * gelandet, nicht hier: die Tabelle `diagnosegruppen` gehört nicht der
 * Podologie, `verdrahteIcdDg` (module/icd-dg-verdrahtung.js) bedient damit auch Rezept-Formular und
 * Rezept-Scan.
 *
 * Nicht verwechseln
 * ─────────────────
 * `POD_HEILMITTEL_KATALOG` hier und `POD_KATALOG` in `verordnung-podo.js`
 * halten ähnliche Angaben, gehören aber zu zwei verschiedenen Bildschirmen.
 * Nicht zusammenlegen.
 *
 * Verdrahtung
 * ───────────
 * `dashboard.js` ruft `mountPodologieAbrechnung(podoCtx())` auf. `podoCtx()`
 * liefert die Abhängigkeiten; `leads` und `services` kommen als GETTER, weil
 * `leadsCache` und `ownerServices` in dashboard.js neu zugewiesen werden — als
 * Wert übergeben hielte dieses Modul für immer das leere Array vom ersten
 * Aufruf.
 */

import { ladeVorgeschichte } from './podo-vorgeschichte.js?v=20261021v'; import { pauseLage, pauseMeldung } from './podo-unterbrechung.js?v=20261021y'; import { montiereVorgeschichte } from './podo-vorgeschichte-form.js?v=20261021y';
import { parseIcdList, matchIcdToDg } from '../icd-dg-match.js?v=20261001b';
import { behandeltVonErmitteln, behandeltVonFeldHtml, behandeltVonLesen, behandeltVonFehlerText, BEHANDELT_VON_PFLICHT_TEXT } from './behandelt-von.js?v=20261209bl2';
import { searchHeilmittel, heilmittelOptionsHtml } from '../katalog-suche.js?v=20261228m3';
import { statusBadge as abrStatusBadge, oeffneStatusDialogFuer } from './abrechnungsstatus.js?v=20261229e13';
import { rechnungButtonHtml } from './rechnung-bruecke.js?v=20261229m5';
import { bgKostenzusageHinweis } from './bg-angaben.js?v=20261229m5';
import { belegnummerRosette } from './belegnummer.js?v=20260817';
import { loadDgIcdRules, getDgIcdRules } from './diagnosegruppen-regeln.js?v=20261230pp1';
import { leiteBehandlungsbeginnAb } from './behandlungsbeginn.js?v=20261222h1';
import { standortZuschnitt, istPraxisweit } from './standort-zuschnitt.js?v=20261209i1';
import { alsISODatum } from './datum.js?v=20261001a';
import { positionVon } from './podo-geplant.js?v=20261010zc';
// Storno statt Löschen (Entscheidung K3, § 630f Abs. 1 S. 2 BGB) — siehe dort.
import { darfStornieren, behandlungStornieren } from './podo-storno.js?v=20261229e13';
import { renderEmpfangsnachweisHost, mountEmpfangsnachweise } from './podo-empfangsnachweis.js?v=20261003m19';
// 78030/78040: Regel und Begruendung liegen in eingangsbefundung-regel.js,
// dort neben ihrem Test — diese Datei laesst sich in node nicht importieren.
import { darf78040, darf78100, darfErstbefundungNagel,
         POD_EINGANGSBEFUNDUNG, POD_BEFUNDPAUSCHALE,
         POD_ERSTBEFUNDUNG_GROSS, POD_ERSTBEFUNDUNGEN,
         nagelLabel }
  from './eingangsbefundung-regel.js?v=20261003a';
// Seit 04.09.2026 gibt es EINEN Verordnungstopf (`prescriptions`). Diese Datei
// behaelt ihren podologischen Wortschatz; uebersetzt wird an der Grenze.
import { ohneExternAbgerechnete } from './extern-betrieb.js?v=20261214c1';
import { TOPF, PODO_SELECT, PODO_ARBEITSLISTE_OR, PODO_ABGERECHNET_OR, ausTopf, inTopf, statusInTopf, statusAusTopf, patientAnzeigename }
  from './verordnung-topf.js?v=20260930c';
import { behandlungGesperrt } from './podo-arztangaben.js?v=20261010zc';
import { istKasse } from './rezeptart.js?v=20261006a';
import { podAbrechnetZaehler } from './podo-abrechnet-zaehler.js?v=20260920u';
// Reform-Sprint S1.5 (28.09.2026): Rezept-Position (78010/78020) für die
// Vorbelegung im Tagesbehandlungs-Formular. Zweite Kopie der rohen Positions-
// Ermittlung wird NICHT geschrieben — die von `verordnung-pruefung.js`
// wiederverwendet, dort für `heilmittelPosition` bereits export-fähig gemacht.
import { erstePositionAusItems } from './verordnung-pruefung.js?v=20261230pp1';
import { tagesVorbelegungGrund, verordnetZeile } from './podo-vorbelegung-grund.js?v=20261001i';
import { bestehenderBehandlungstag, zweiterBehandlungstagFrage, abrechenbareBehandlungstage } from './podo-behandlungstag-regel.js?v=20261003a';
import { dokumentationsLage } from './podo-dokumentations-sperre.js?v=20261010a';
import { POD_HEILMITTEL_KATALOG, POD_HEILMITTEL_DGS } from './podo-heilmittel-katalog.js?v=20261001g';
import { behandlungspositionVorschlag, ohneBehandlungsposition, OHNE_BEHANDLUNG_FRAGE, leitsymptomatikNotiz, massnahmeAusLeitsymptomatik } from './podo-behandlungsposition-regel.js?v=20261002a';
// Reform-Sprint S1.7 (28.09.2026): Vorwahl-Datum aus dem Termin, statt immer
// "heute" — s. `setPodVorwahl()` unten.
import { podBehandlungsdatumVorschlag } from './podo-behandlungsdatum-vorwahl.js?v=20260928';
import { hausbesuchGesperrt, hausbesuchSpeicherFehler, HAUSBESUCH_HINWEIS } from './podo-hausbesuch.js?v=20260929a';
// Reform S1.9 (29.09.2026): Behandlungsbeginn-Frist (§15 HeilM-RL) nicht mehr
// zweimal von Hand nachrechnen (hier + vordAlerts unten) — ein Ort, eine Regel.
import { behandlungsbeginnFrist, pruefeBehandlungsbeginn } from './heilmittel-fristen.js?v=20261230uf1';
import { zeigeFahrtBeenden, fahrtBeendenHinweisHtml } from './fahrt-beenden.js?v=20261228rv1';
// Reform S4 Paket 2 (Konsey 30.09.2026, 1a/1b): aufklappbarer Fußbefund + Folgetermin-Frage.
import { FOLGE_FRAGE, fussbefundBoxHtml, ladeLetzterBefund, ladeTagesTermin, folgeAusgangstermin, frageFolgetermin,
  hatAnamnese, anamneseFehltNotizHtml, frageAnamnese78040, ANAMNESE_78040_FRAGE, kassierAngebot } from './podo-tag-zusatz.js?v=20261209f1';
// V7.03p (Melih 15.11.2026): „Zuzahlung kassieren" in der Folgetermin-Frage — Stand wie die Geldzeile.
import { ladeKassierstand, ladeZahlerLead } from './rezeptinfo-geld.js?v=20261230pp1';
import { ladeAktuelle } from './anamnese-daten.js?v=20261229e4b';
import { rozetHtml } from './anamnese-rozet.js?v=20261229e4b';
// Konsey S0 2a/2b (30.09.2026): Wagner-Rozet (salt-okunur) + Therapiezeit bei c) Komplexbehandlung.
import { ladeWagnerRozet } from './podo-wagner.js?v=20261209f1';
import { therapiezeitFehler, therapiezeitFuerSpeichern, positionAusTherapiezeit, therapiezeitWert } from './podo-therapiezeit-regel.js?v=20261001z';
import { konsistenzHinweis } from './anamnese-formulare.js?v=20261229e4b';
import { schuetzeBereich, bereichVerlassenErlaubt } from './bereich-verlassen.js?v=20261229e13';
import { mountFussbefund, fussbefundVerlassenErlaubt } from './fussbefund.js?v=20261229e13';
import { on } from './signal.js?v=20260813';
import { fehlerHtml } from './liste-werkzeug.js?v=20261225bt2';
import { oeffneFolgetermin } from './termin-folge.js?v=20261230pp1';
import { verdrahteNotizDiktat } from './diktat.js?v=20261227nk2';
import { bausteinKnopfHtml, verdrahteTextbausteine, hatOffenePlatzhalter, PLATZHALTER_HINWEIS } from './textbausteine.js?v=20261209f2';

/** Wer darf als behandelnde Person eingetragen werden? (O-33: Empfang nie; Behandler:in automatisch sie selbst) */
function bvEntscheidung(ctx) {
  return behandeltVonErmitteln({
    sessionId: ctx.getSessionUserId?.() || null,
    selbstBehandler: ctx.getProfile?.()?.ist_behandler,
    members: ctx.behandlerListe?.() || [],
  });
}


let ctx = null;                 // Abhängigkeiten aus dashboard.js, gesetzt in mountPodologieAbrechnung()

// ===== PODOLOGIE BILLING =====

// HPNR-Positionen kommen aus `heilmittel_katalog` (RPC search_heilmittel),
// erzeugt aus den Abrechnungs-Codedateien. Die früher hier fest verdrahtete
// Liste kannte nur 13 Kodes und keine Gültigkeitsdaten — dadurch fehlten der
// Hausbesuch (79933/79934) bei UI1/UI2, und abgelöste Positionen hätten nicht
// von den gültigen unterschieden werden können.
let _hpnrByDiag = new Map();   // diagRoot -> [{code,label,preis_eur,…}]
let _podCurrentHpnr = [];      // die aktuell gerenderte Liste

async function podLoadHpnr(diagRoot, datum = null) {
  const key = `${diagRoot}|${datum || ''}`;
  if (_hpnrByDiag.has(key)) return _hpnrByDiag.get(key);
  const rows = await searchHeilmittel(ctx.supabase, '', {
    bereich: 'podologie', diagnosegruppe: diagRoot || null, datum, limit: 100,
  });
  _hpnrByDiag.set(key, rows);
  return rows;
}

/** Label für eine HPNR aus dem geladenen Katalog (Fallback: der Kode selbst). */
function hpnrLabel(code) {
  const cur = _podCurrentHpnr.find(r => r.code === code);
  if (cur) return cur.label;
  for (const rows of _hpnrByDiag.values()) {
    const hit = rows.find(r => r.code === code);
    if (hit) return hit.label;
  }
  return code;
}

function podDiagRoot(diagCode) {
  if (!diagCode) return '';
  if (diagCode.startsWith('DF')) return 'DF';
  return diagCode; // NF, QF, UI1, UI2
}

// ─── Muster 13, Feld g: verordnetes Heilmittel ────────────────────────────────
//
// Quelle: HeilM-RL (Stand 15.05.2025, iK 05.08.2025), Heilmittelkatalog
// Podologische Therapie. Für DF, NF und QF ist der Katalog wortgleich; UI1/UI2
// haben keinen a/b/c-Katalog (dort läuft die Nagelspangenbehandlung).
// Leitsymptomatik und Heilmittel sind in der Richtlinie parallel buchstabiert:
// a↔a, b↔b, c↔c.
//
// POD_HEILMITTEL_KATALOG / POD_HEILMITTEL_DGS: module/podo-heilmittel-katalog.js (ein Ort,
// auch der Verordnungsprüfung zugänglich — verordnung-pruefung.js kann dieses Modul nicht importieren).

/**
 * Darf für diesen Patienten heute noch die Eingangsbefundung (78040) gesetzt
 * werden — und ist der gewählte Tag der richtige dafür?
 *
 * Die Regel steht in Anlage 1a Leistungsbeschreibung i.d.F. 17.06.2024
 * (Vertrag § 125 Abs. 1 SGB V Podologie), Teil 1 Nr. 2 und Teil 2 Ziffer 4.1:
 *
 *   „Bei Patienten die ab dem 01.11.2023 erstmalig eine podologische Leistung
 *    bei einem zugelassenen Leistungserbringer in Anspruch nehmen, ist ohne
 *    gesonderte Verordnung … einmalig eine podologische Eingangsbefundung …
 *    durchzuführen. Die podologische Eingangsbefundung erfolgt VOR DER ERSTEN
 *    ABGABE einer podologischen Leistung …"
 *
 * Daraus folgen zwei Sperren — die zweite fehlte bis zum 31.08.2026 und war
 * der eigentliche Absetzungsgrund: bisher wurde nur geprüft, ob 78040 schon
 * einmal abgerechnet wurde, nicht, ob der Patient überhaupt noch am Anfang
 * steht. Wer im dritten Termin einer laufenden Serie „die haben wir ja noch
 * nie abgerechnet" dachte, bekam die 78040 durch — und von der Kasse zurück.
 *
 * ⚠️ Bezugsgröße: die Sperre läuft über `owner_id`, also je Praxis. Ob der
 * Vertrag „einmal je Praxis" oder „einmal im Leben" meint, ist aus dem
 * Wortlaut („bei einem zugelassenen Leistungserbringer") NICHT entscheidbar;
 * die klärende Änderungsvereinbarung vom 20.10.2023 liegt nicht im Archiv.
 * Praxisweit ist die vorsichtigere der beiden Lesarten — deshalb so, bis der
 * Beleg da ist (wissensbank/SPEC-RULES.md, Doğrulama kuyruğu).
 *
 * ⚠️ NICHT abgedeckt: Patienten, die schon VOR dem 01.11.2023 podologisch
 * behandelt wurden, erwerben den Anspruch nie. Diese Historie steht bei einer
 * frisch migrierten Praxis in keiner Datenbank; dafür braucht es eine
 * quittierte Anamneseangabe am Patienten (eigene Aufgabe, Ops-Dashboard).
 *
 * @param {object} vord   Zeile im podologischen Wortschatz (verordnung-topf.js), braucht lead_id ODER patient_name
 * @param {string} datum  geplanter Behandlungstag, `YYYY-MM-DD`
 * @returns {Promise<{erlaubt:boolean, grund:string, schonAm:?string, ersteAm:?string}>}
 */
/**
 * Alle Behandlungen dieses Patienten — ueber ALLE seine Verordnungen, auch
 * abgeschlossene. Die Grundlage jeder Frequenzregel (78040, 78100).
 *
 * Kein Standort-Zuschnitt: die Verordnung gehoert der Praxis, nicht der
 * Filiale (standort-zuschnitt.js) — auch wenn die Zieltabelle seit der
 * Zusammenlegung `business_id` fuehrt, bleibt diese Sperre praxisweit,
 * sonst umgeht ein Standortwechsel sie.
 *
 * ⚠️ Der `patient_name`-Zweig ist ein reiner Zeichenkettenvergleich und
 * greift nur bei Verordnungen ohne `lead_id` (Altbestand). Zwei gleichnamige
 * Patienten derselben Praxis sperren sich damit gegenseitig. Bewusst so
 * gelassen: die Meldung nennt Name und Datum, der Podologe sieht den Irrtum
 * sofort — eine faelschlich DURCHGELASSENE Position faellt dagegen erst als
 * Absetzung auf, Monate spaeter.
 *
 * Jede Zeile traegt zusaetzlich den `nagel` IHRER Verordnung — die
 * Serienregel (§ 3b lit. a) braucht ihn, und ohne ihn hier waere eine dritte
 * Rundreise noetig.
 *
 * @param {object} vord  Zeile im podologischen Wortschatz (verordnung-topf.js), braucht lead_id ODER patient_name
 * @returns {Promise<Array<{behandlungsdatum:string, hpnr_codes:?Array<string>, nagel:?string}>>}
 */
/** Kam die Verordnung aus dem Altsystem-Import (module/verordnung-import.js setzt den Hinweis)? */
export function istAltsystemVerordnung(vord) {
  return /Aus Altsystem übernommen/.test(String(vord?.hinweise || ''));
}

async function podPatientBehandlungen(vord) {
  if (!vord || !(vord.lead_id || vord.patient_name)) return [];

  // `therapie_bereich` gehoert dazu, seit beide Verordnungstoepfe eine Tabelle
  // sind: ohne ihn nimmt die `.in()`-Liste auch Physio-Verordnungen auf. Heute
  // folgenlos (an denen haengt keine `podologie_behandlungen`-Zeile), aber eine
  // einzige Fehlzuordnung wuerde diese Sperren still oeffnen.
  let q = ctx.supabase.from(TOPF).select('id, nagel, patient_name')
    .eq('owner_id', ctx.getOwnerId())
    .eq('therapie_bereich', 'podo');
  // P5: Alt-Verordnungen ohne patient_id nicht über patient_name in der GET-URL filtern.
  q = vord.lead_id ? q.eq('patient_id', vord.lead_id) : q.is('patient_id', null);
  // Ein Ladefehler darf die Einmaligkeitssperren nicht öffnen: ohne Vorgeschichte sähe
  // jeder Patient wie ein neuer aus. Darum werfen statt `[]` liefern.
  const { data: rawVords, error: vordFehler } = await q;
  if (vordFehler) throw vordFehler;
  const allVords = vord.lead_id
    ? (rawVords || [])
    : (rawVords || []).filter((r) => r.patient_name === vord.patient_name);
  const vorgeschichte = ladeVorgeschichte(ctx.supabase, { ownerId: ctx.getOwnerId(), leadId: vord.lead_id });
  if (!allVords?.length) return vorgeschichte;

  // Eine Abfrage für alle Sperren — hpnr_codes wird von den Regeln
  // ausgewertet, nicht per `.contains()` gefiltert, sonst braeuchte jede
  // Regel ihre eigene Rundreise.
  const { data: behs, error: behFehler } = await ctx.supabase
    .from('podologie_behandlungen').select('verordnung_id, behandlungsdatum, hpnr_codes')
    .eq('owner_id', ctx.getOwnerId())
    .is('storniert_am', null)          // stornierte Behandlungen zaehlen nicht (Migration 0026)
    .in('verordnung_id', allVords.map(v => v.id))
    .order('behandlungsdatum', { ascending: true });

  if (behFehler) throw behFehler;

  const nagelJeVord = new Map(allVords.map(v => [v.id, v.nagel || null]));
  // Vorgeschichte aus dem Altsystem (Migration 0086) als Pseudo-Behandlungen — nur Lesen,
  // keine Zeilen in podologie_behandlungen (module/podo-vorgeschichte.js).
  return [...(behs || []).map(b => ({ ...b, nagel: nagelJeVord.get(b.verordnung_id) || null })), ...(await vorgeschichte)];
}

/**
 * Die bereits dokumentierten Behandlungen EINER Verordnung, aelteste zuerst.
 *
 * Warum es diese Funktion gibt (19.09.2026, canli-test): wer sich beim
 * Behandlungsdatum vertippt hatte, sah das auf diesem Bildschirm nirgends.
 * Die Liste der erbrachten Leistungen gab es zwar schon — aber nur in der
 * Verordnungs-Detailkarte (`_verschreibung()` in verordnung-detail.js), also
 * hinter einem anderen Menuepunkt. Der Fehler entsteht hier, bemerkt wurde er
 * dort; deshalb steht die Liste jetzt auch dort, wo getippt wird.
 *
 * Bewusst NICHT `podPatientBehandlungen()` wiederverwendet: die sammelt ueber
 * ALLE Verordnungen des Patienten und liefert keine `id` — sie beantwortet die
 * Frage der Einmaligkeitssperren, nicht „was steht an diesem Rezept".
 *
 * `invoice_id` kommt mit, weil eine bereits berechnete Behandlung anders zu
 * behandeln ist als eine frische — heute nur als Hinweis in der Zeile, und als
 * Anker fuer die noch offene Korrekturmoeglichkeit (siehe Kommentar an der
 * Liste unten).
 *
 * @param {string} vordId
 * @returns {Promise<Array<{id:string, behandlungsdatum:string, hpnr_codes:?Array<string>, lokalisation:?string, invoice_id:?string, created_at:string}>>}
 */
async function podBehandlungenDerVerordnung(vordId) {
  if (!vordId) return [];
  const { data, error } = await ctx.supabase
    .from('podologie_behandlungen')
    // ⚠️ HIER ABSICHTLICH KEIN `storniert_am`-Filter. Das ist die Liste, in
    // der der Podologe seine erfassten Behandlungen sieht — eine stornierte
    // Zeile muss dort DURCHGESTRICHEN stehenbleiben, mit Grund und Datum
    // ("Durchstreichen statt Radieren", § 630f Abs. 1 S. 2 BGB). Alle anderen
    // Leseorte filtern; dieser zeigt.
    .select('id, behandlungsdatum, hpnr_codes, lokalisation, invoice_id, storniert_am, storno_grund, created_at')
    .eq('owner_id', ctx.getOwnerId())
    .eq('verordnung_id', vordId)
    .order('behandlungsdatum', { ascending: true });
  // Ein Fehler hier darf den Bildschirm nicht kosten: die Liste ist eine
  // Zugabe, das Erfassen ist die Aufgabe.
  if (error) { console.warn('[podologie-abrechnung] Behandlungen laden:', error.message); return Object.assign([], { ladefehler: true }); }
  return data || [];
}

async function podEingangsbefundungLage(vord, datum) {
  const behs = await podPatientBehandlungen(vord);
  if (!behs.length) return { erlaubt: true, grund: '', schonAm: null, ersteAm: null };
  return darf78040(behs, datum);
}

/**
 * Welche Positionen wurden fuer diesen Tag schon im TERMIN geplant?
 *
 * Seit Ops-Karte 235 traegt ein Termin mehrere Leistungen (`booking_leistungen`),
 * und jede Leistung traegt ueber `services.gkv_position_nr` ihre HPNR. Wer am
 * Telefon „Behandlung + Eingangsbefundung" gebucht hat, soll die Kaestchen hier
 * nicht ein zweites Mal suchen.
 *
 * ⚠️ Das ist eine VORBELEGUNG, kein zweiter Schreibweg. Geschrieben wird weiter
 * nur ueber `checks` beim Speichern — nur so laufen alle Sperren mit. Der
 * Podologe darf jedes Kaestchen aendern: geplant und tatsaechlich erbracht sind
 * nicht dasselbe.
 *
 * @param {object} vord   Zeile im podologischen Wortschatz (verordnung-topf.js)
 * @param {string} datum  `YYYY-MM-DD`
 * @returns {Promise<Set<string>>} HPNR der geplanten Leistungen
 */
async function podGeplanteHpnr(vord, datum) {
  if (!vord?.id || !datum) return new Set();
  const { data } = await ctx.supabase
    .from('bookings')
    .select('start_time, services(gkv_position_nr, code), booking_leistungen(services(gkv_position_nr, code))')
    .eq('owner_id', ctx.getOwnerId())
    .eq('verordnung_id', vord.id)
    .neq('status', 'cancelled');
  const treffer = new Set();
  for (const b of data || []) {
    // Tagesvergleich in Berlin, nicht per toISOString() — sonst faellt ein
    // Termin um Mitternacht auf den Vortag (derselbe Grund wie bei todayStr).
    if (!b.start_time || alsISODatum(new Date(b.start_time)) !== datum) continue;
    // Rueckfall auf `bookings.service_id`, wenn keine Zeile da ist. Nur die
    // Terminmaske schreibt `booking_leistungen`; Backend (`booking/create`,
    // `batch-create`), `booking/from-request.js`, der Warteliste-Nachruecker
    // und `termin-aktionen.js` schreiben bis heute keine — richtig, sie tragen
    // genau EINE Leistung, und die steht in `service_id`. Diese Termine sahen
    // hier aus wie „ohne Leistung" und ihre Position wurde nicht vorbelegt
    // (Ops 59e8e698, 16.09.2026). Der Rueckfall ist die kleinere Aenderung als
    // vier Schreibwege um eine Zeile zu erweitern, die sie nicht brauchen.
    const quellen = b.booking_leistungen?.length ? b.booking_leistungen : [{ services: b.services }];
    for (const zeile of quellen) {
      // Dieselbe Regel wie die Terminmaske (gkv_position_nr, sonst code) — sonst
      // wird die Leistung einer Praxis, die die HPNR nur im code fuehrt, hier nicht
      // vorangekreuzt, obwohl sie im Termin steht.
      const code = positionVon(zeile?.services);
      if (code) treffer.add(code);
    }
  }
  return treffer;
}

/**
 * Darf am `datum` noch die Erstbefundung gross (78100) gesetzt werden?
 * Regel und Fundstelle in `eingangsbefundung-regel.js` → `darf78100`.
 *
 * @param {object} vord   Zeile im podologischen Wortschatz (verordnung-topf.js)
 * @param {string} datum  geplanter Behandlungstag, `YYYY-MM-DD`
 * @returns {Promise<{erlaubt:boolean, grund:string, schonAm:?string}>}
 */
async function podErstbefundungGrossLage(vord, datum) {
  const behs = await podPatientBehandlungen(vord);
  if (!behs.length) return { erlaubt: true, grund: '', schonAm: null };
  return darf78100(behs, datum);
}

/**
 * Darf am `datum` in DIESER Nagelspangen-Serie noch eine Erstbefundung
 * (78110 oder 78100) abgerechnet werden?
 *
 * Die zweite, von `podErstbefundungGrossLage` unabhaengige Grenze: § 3b lit. a
 * erlaubt die Erstbefundung einmalig zu Beginn einer Serie, und die Serie
 * gehoert zu EINEM Nagel — ueber Verordnungsgrenzen hinweg. Deshalb wird nicht
 * nach `verordnung_id` gefiltert, sondern nach dem Nagel: alle Behandlungen
 * des Patienten, deren Verordnung denselben Nagel traegt.
 *
 * Regel und Fundstelle in `eingangsbefundung-regel.js` → `darfErstbefundungNagel`.
 *
 * @param {object} vord   Zeile im podologischen Wortschatz (verordnung-topf.js)
 * @param {string} datum  geplanter Behandlungstag, `YYYY-MM-DD`
 * @returns {Promise<{erlaubt:boolean, grund:string, schonAm:?string, schonCode:?string, serieSeit:?string}>}
 */
async function podErstbefundungSerieLage(vord, datum) {
  const nagel = vord?.nagel || '';
  if (!nagel) return darfErstbefundungNagel([], '', datum);
  const behs = await podPatientBehandlungen(vord);
  return darfErstbefundungNagel(behs.filter(b => b.nagel === nagel), nagel, datum);
}

/**
 * Verordnetes Heilmittel einer Verordnung als Buchstabe a|b|c, sonst ''.
 * Neue Verordnungen führen ihn in `leitsymptomatik`; ältere nur in den
 * einzelnen `heilmittel_items` — und ganz alte gar nicht, dann bleibt es leer
 * und es wird nicht geprüft (lieber keine Regel als eine falsche).
 *
 * Altbestand steht als "DF-a" in der Spalte (die Diagnosegruppe war mit
 * eingetragen); der Buchstabe dahinter ist dieselbe Leitsymptomatik.
 * Das gilt für JEDE Diagnosegruppe mit a/b/c-Katalog, nicht nur DF — ein
 * Altbestand "NF-c" muss genauso gelesen werden, sonst fällt bei ihm die
 * 78020-Sperre still aus (Retaxationsrisiko, ~15 € je Sitzung).
 */
function podVordMassnahme(vord) {
  // Liest „c", „DF-c" UND die an4-Bitmaske „0010" der Muster-13-Maske (P1 30.09.2026).
  const direkt = massnahmeAusLeitsymptomatik(vord?.leitsymptomatik);
  if (POD_HEILMITTEL_KATALOG[direkt]) return direkt;
  const items = Array.isArray(vord?.heilmittel_items) ? vord.heilmittel_items : [];
  const ausItem = items.map(i => i?.massnahme).find(m => POD_HEILMITTEL_KATALOG[m]);
  return ausItem || '';
}

/**
 * Behandlungsposition (78010/78020) der Verordnung — für die Vorbelegung im
 * Tagesbehandlungs-Formular (Reform-Sprint S1.5, 28.09.2026). Ermittelt hier
 * nur die beiden Eingaben (Maßnahme + rohe Rezeptposition); die eigentliche
 * Regel steht — testbar, ohne DOM — in `podo-behandlungsposition-regel.js`.
 *
 * @returns {'78010'|'78020'|''}
 */
function podVordBehandlungsposition(vord) {
  const massnahme = podVordMassnahme(vord);
  const roh = vord?.heilmittel_position || erstePositionAusItems(vord?.heilmittel_items);
  return behandlungspositionVorschlag(massnahme, roh, podDiagRoot(vord?.diagnosegruppe));
}

// `vorwahlDatum` kommt aus `setPodVorwahl(id, { datum })` (Sprung aus einem
// Termin) — ein einziges Mal gültig: `loadPodologieBilling()` verbraucht es
// beim ersten Rendern der gewählten Verordnung und löscht es danach wieder
// (s. dort), damit ein späteres Neuladen (Speichern, Toggle) nicht am alten
// Termin-Datum kleben bleibt. Eine neue Verordnungsauswahl per Klick löscht
// es ebenfalls sofort (Klick-Handler unten).
/** Vorwahl des Formulars, das gerade zu sehen ist. @type {any} */
let gezeigteVorwahl = {};
let _podState = { nachgeladen: new Map(), selectedVordId: null, verordnungen: [], verordnungenAbgerechnet: [], zeigeAbgerechnet: false, vorwahlDatum: null, fahrtBookingId: null, folgeOffen: null };

function findVord(id) {
  return _podState.verordnungen.find(v => v.id === id)
      || _podState.verordnungenAbgerechnet.find(v => v.id === id)
      || _podState.nachgeladen.get(id);
}

// Nur 'kassen' ist eine GKV-Verordnung. Für alles andere gibt es weder eine
// Diagnosegruppe nach HeilM-RL noch einen Kostenträger — die Abrechnungsfelder
// klappen weg und dürfen nie in eine §302-Datei geraten (Konsey 2026-08-10).
const POD_GKV_REZEPTART = 'kassen';
const POD_ANLASS_DEFAULT = 'Podologische Komplexbehandlung';

// Klicks der Verordnungsliste — EINMAL an `document`. Vorher hing der Zuhörer am
// Ende von loadPodologieBilling(), nach Kassenliste/Heilmittel/Katalogen: warf
// etwas dazwischen, waren die Knöpfe sichtbar aber tot ("Status lässt sich nicht
// klicken"). Am document ist er unabhängig davon, wie weit das Rendern kommt.
document.addEventListener('click', async (e) => {
  if (e.target.closest?.('#podFahrtBeendenBtn')) return fahrtBeendenKlick(e);   // S3.13
  if (!e.target.closest?.('#podVordList')) return;
  const toggleBtn = e.target.closest('.pod-abgerechnet-toggle');
  if (toggleBtn) {
    e.stopPropagation();
    _podState.zeigeAbgerechnet = !_podState.zeigeAbgerechnet;
    loadPodologieBilling();
    return;
  }
  const stBtn = e.target.closest('.pod-vord-status');
  if (stBtn) {
    e.stopPropagation();
    oeffneStatusDialogFuer(stBtn.dataset.statusId, { supabase: ctx.supabase, onFertig: loadPodologieBilling })
      .catch(err => { console.error('[pod-status]', err); ctx.showToast(err.message || 'Status konnte nicht geöffnet werden', 'error'); });
    return;
  }
  const reBtn = e.target.closest('.pod-vord-rechnung');
  if (reBtn) {
    e.stopPropagation();
    ctx.rechnungAusVerordnung(reBtn.dataset.rechnungVordId)
      .catch(err => { console.error('[pod-rechnung]', err); ctx.showToast(err.message || 'Rechnung konnte nicht vorbereitet werden', 'error'); });
    return;
  }
  const row = e.target.closest('[data-vord-id]');
  if (!row || !await bereichVerlassenErlaubt('podologie-billing', ctx.showConfirmModal) || !await fussbefundVerlassenErlaubt()) return;
  _podState.selectedVordId = row.dataset.vordId === _podState.selectedVordId ? null : row.dataset.vordId;
  // Manuelle Auswahl beendet die Termin-Vorwahl (falls eine offen war) —
  // sonst würde ein späterer Klick auf eine ANDERE Verordnung fälschlich
  // noch das Datum des ursprünglichen Termins übernehmen.
  _podState.vorwahlDatum = null;
  loadPodologieBilling();
});

/** Zeile ohne Standortzuordnung — sie steht bewusst in jeder Filiale. */
function podPraxisweitMarke(v) {
  return istPraxisweit(v)
    ? `<span class="pod-praxisweit" title="Ohne Standortzuordnung — in jeder Filiale sichtbar" style="font-size:11px;background:var(--bg-card-solid,#1f2937);border:1px solid var(--border);padding:2px 7px;border-radius:12px;color:var(--text-muted);">Praxisweit</span>`
    : '';
}

async function loadPodologieBilling() {
  const el = document.getElementById('podBillingContent');
  if (!el) return;
  el.innerHTML = '<span style="color:var(--text-muted);font-size:13px;">Lade…</span>';

  // ICD-Prüfregeln der Diagnosegruppen — die Behandlung prüft damit, ob der
  // ICD-Kode der Verordnung zur gebuchten Leistung passt (_icdMatchesDgRule)
  await loadDgIcdRules(ctx.supabase);

  const ownerId = ctx.getOwnerId();
  // Seit 04.09.2026 EIN Topf: die Arbeitsliste liest `prescriptions`. Damit
  // erscheinen hier endlich auch die podologischen Rezepte, die ueber die
  // Muster-13-Maske oder den KI-Scan hereinkamen — live waren das neun Stueck,
  // die bis dahin nie abgerechnet werden konnten, weil die §-302-Kette sie
  // schlicht nicht sah.
  //
  // Der Statusfilter steht in `verordnung-topf.js` (`aktiv` ist dort NULL, und
  // `.in()` trifft NULL nicht — deshalb die `or`-Form).
  //
  // ⚠️ SPIEGEL von `VERORDNUNG_EINREICHBAR` in
  // `api-backend/billing/utils/einreichbar.js`. Dieselbe Liste, zwei Deploys
  // (Vercel hier, Docker dort) — ein gemeinsamer Import ginge nur ueber einen
  // Build-Schritt, den es nicht gibt. Wer eine der beiden aendert, aendert
  // BEIDE: sonst zeigt die Arbeitsliste eine Verordnung an, die das Backend
  // beim Abrechnen mit 409 zurueckweist. (fonksiyon-ustasi, 28.08.2026)
  // ⚠️ `therapie_bereich = 'podo'` ist Pflicht, nicht Kosmetik: ohne diesen
  // Filter zeigt diese Arbeitsliste JEDE abrechnungsbereite Verordnung des
  // Mandanten — bei einer interdisziplinären Praxis (Podologie + Physio unter
  // demselben owner_id) auch die physiotherapeutischen. Live bestaetigt: eine
  // Zeile ohne therapie_bereich trug „Krankengymnastik am Gerät" unter einem
  // Podologie-Mandanten — eindeutig kein Podologie-Fall, gehoert nicht hierher.
  const { data: rohZeilen, error } = await ohneExternAbgerechnete(ctx.supabase
    .from(TOPF)
    .select(PODO_SELECT))
    .eq('owner_id', ownerId)
    .eq('therapie_bereich', 'podo')
    .or(PODO_ARBEITSLISTE_OR)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('[podologie-billing] laden', error);
    el.innerHTML = fehlerHtml('Die Behandlungen konnten nicht geladen werden. Bitte Verbindung prüfen.');
    el.querySelector('[data-hw-aktion="neu-laden"]')?.addEventListener('click', () => loadPodologieBilling());
    return;
  }

  const { data: rohZeilenAbg, error: errorAbg } = await ctx.supabase
    .from(TOPF)
    .select(PODO_SELECT)
    .eq('owner_id', ownerId)
    .eq('therapie_bereich', 'podo')
    .or(PODO_ABGERECHNET_OR)
    .order('created_at', { ascending: false });

  // Ab hier spricht diese Datei weiter podologisch (`lead_id`,
  // `behandlungseinheiten`, `status='aktiv'`) — uebersetzt wird nur hier.
  const vords = (rohZeilen || []).map(ausTopf);
  // Standort-Zuschnitt: Regel und Begruendung stehen in standort-zuschnitt.js,
  // dort liegt sie neben ihrem Test. Kurz: die podologische Verordnung ist
  // praxisweit, nicht standortgebunden — deshalb kein `bizScope` hier; gefiltert
  // wird nur auf ausdruecklichen Wunsch des Inhabers, und Zeilen ohne
  // Standortzuordnung verschwinden nie.
  const zuschnitt = standortZuschnitt(vords || [], ctx.aktiverStandort?.());
  _podState.verordnungen = zuschnitt.zeilen;
  const zeigeHerkunft = zuschnitt.zeigeHerkunft;

  const vordsAbg = errorAbg ? [] : (rohZeilenAbg || []).map(ausTopf);
  const zuschnittAbg = standortZuschnitt(vordsAbg || [], ctx.aktiverStandort?.());
  _podState.verordnungenAbgerechnet = zuschnittAbg.zeilen;

  if (_podState.selectedVordId
      && !_podState.verordnungen.some(v => v.id === _podState.selectedVordId)
      && _podState.verordnungenAbgerechnet.some(v => v.id === _podState.selectedVordId)) {
    _podState.zeigeAbgerechnet = true;
  }

  const today = new Date(); today.setHours(0,0,0,0);

  function vordAlerts(v) {
    const alerts = [];
    if (!v.behandlungsstart) {
      // `beginn_spaetestens` (= prescriptions.gueltig_bis) ist der gespeicherte
      // Wert; fehlt er (Altbestand), liefert der gemeinsame Rechner denselben
      // Wert frisch — kein zweites, eigenes 14/28-Tage-Rechenwerk mehr hier.
      const deadline = v.beginn_spaetestens || behandlungsbeginnFrist(v.ausstellungsdatum, v.dringend);
      if (deadline && today > new Date(deadline)) {
        const frist = v.dringend ? 14 : 28;
        alerts.push({ type: 'danger', msg: `Behandlungsfrist abgelaufen (${frist}-Tage-Regel)` });
      }
    }
    // Absetzungsgrund = Arbeitsanweisung für die Korrektur, gehört an die Zeile.
    if (v.absetzung_grund) alerts.push({ type: 'danger', msg: `Kasse: ${v.absetzung_grund.split('\n')[0]}` });
    const kz = bgKostenzusageHinweis(v);   // BG: ohne Kostenzusage zahlt die BG nicht — vor der Behandlung warnen (M2.2)
    if (kz) alerts.push({ type: 'warn', msg: kz });
    return alerts;
  }

  function podVordRowHtml(v, { zeigeHerkunft, isSelected, zeigeStatusBtn = true }) {
    const alerts = vordAlerts(v);
    const alertHtml = alerts.map(a =>
      `<div style="color:${a.type==='danger'?'#ef4444':'#f59e0b'};font-size:12px;margin-top:4px;">⚠ ${ctx.escapeHtml(a.msg)}</div>`
    ).join('');
    const _hmLetter = podVordMassnahme(v);
    const _isGkv    = (v.rezeptart || 'kassen') === POD_GKV_REZEPTART;
    const _hmRozet  = (_isGkv && _hmLetter && POD_HEILMITTEL_KATALOG[_hmLetter])
      ? `<span style="font-size:12px;background:var(--bg-card-solid,#1f2937);padding:2px 8px;border-radius:12px;color:var(--text-main);border:1px solid var(--border);">` +
        ctx.escapeHtml((v.diagnosegruppe ? `${v.diagnosegruppe}-` : '') + `${_hmLetter} · ${POD_HEILMITTEL_KATALOG[_hmLetter].heilmittel}`) +
        `</span>`
      : '';
    const statusBtnHtml = zeigeStatusBtn !== false
      ? `<button class="pod-vord-status" data-status-id="${v.id}" title="Abrechnungsstatus ändern" style="padding:2px 8px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:12px;cursor:pointer;white-space:nowrap;">Status</button>`
      : '';
    return `<div class="pod-vord-row${isSelected?' pod-vord-selected':''}" data-vord-id="${v.id}" style="
      padding:12px 14px;border:1px solid ${isSelected?'var(--primary)':'var(--border-subtle,var(--border))'};
      border-radius:8px;cursor:pointer;background:${isSelected?'var(--bg-card)':'transparent'};
      margin-bottom:8px;transition:border-color .15s;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px 12px;flex-wrap:wrap;">
        <div style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;">
          <span style="font-weight:600;color:var(--text-main);">${ctx.escapeHtml(patientAnzeigename(v) || '—')}</span>${belegnummerRosette(v, { patientennummer: v.leads?.patientennummer, escapeHtml: ctx.escapeHtml, titel: 'Patientennummer-Verordnungsnummer — dieselbe Nummer steht auf Rechnung und Abrechnungsdatei' })}
          <span style="font-size:12px;background:var(--bg-card-solid,#1f2937);padding:2px 8px;border-radius:12px;color:var(--text-main);">${ctx.escapeHtml(
            _isGkv
              ? (v.diagnosegruppe || '—')
              : (v.behandlungsanlass || POD_ANLASS_DEFAULT)
          )}</span>
          ${_hmRozet}
          ${zeigeHerkunft ? podPraxisweitMarke(v) : ''}
          ${!_isGkv ? `<span style="font-size:11px;background:var(--bg-card-solid,#1f2937);border:1px solid var(--border);padding:2px 7px;border-radius:12px;color:var(--text-muted);">${ctx.escapeHtml(v.rezeptart)}</span>` : ''}
          ${v.bearbeitung_status === 'parsed' ? '<span>Entwurf · noch zu prüfen</span>' : v.status && v.status !== 'aktiv' ? abrStatusBadge(v.status) : ''}
          ${v.absetzung_betrag ? `<span style="font-size:11px;color:#c2410c;font-weight:600;">−${Number(v.absetzung_betrag).toFixed(2).replace('.', ',')} €</span>` : ''}
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;max-width:100%;">
          <span style="font-size:12px;color:var(--text-muted);">${v.ausstellungsdatum ? new Date(v.ausstellungsdatum).toLocaleDateString('de-DE') : '—'}</span>
          ${statusBtnHtml}
          ${rechnungButtonHtml(v, { label: ctx.t('pod_rechnung') })}
        </div>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:3px;">
        ${v.behandlungseinheiten ? `${v.behandlungseinheiten} ${Number(v.behandlungseinheiten) === 1 ? 'Einheit' : 'Einheiten'}` : ''}
        ${v.therapiefrequenz ? ' · ' + ctx.escapeHtml(v.therapiefrequenz) : ''}
        ${v.dringend ? ' · <strong style="color:#ef4444;">Dringend</strong>' : ''}
        ${v.hausbesuch ? ' · Hausbesuch' : ''}
      </div>
      ${alertHtml}
    </div>`;
  }

  const vordListHtml = _podState.verordnungen.length === 0
    ? `<p style="color:var(--text-muted);padding:12px 0;">${ctx.t('pod_no_vord')}</p>`
    : _podState.verordnungen.map(v => podVordRowHtml(v, {
        zeigeHerkunft, isSelected: _podState.selectedVordId === v.id, zeigeStatusBtn: true,
      })).join('');

  const abgListe = _podState.verordnungenAbgerechnet || [];
  const abgToggleHtml = abgListe.length ? `
  <div class="pod-abgerechnet-toggle" style="cursor:pointer;padding:8px 4px;margin-top:8px;border-top:1px solid var(--border-subtle,var(--border));color:var(--text-muted);font-size:13px;display:flex;align-items:center;gap:6px;user-select:none;">
    <span>${_podState.zeigeAbgerechnet ? '▾' : '▸'}</span>
    <span>Abgerechnet (${abgListe.length})</span>
  </div>
  ${_podState.zeigeAbgerechnet
    ? `<div style="margin-top:6px;">${abgListe.map(v => podVordRowHtml(v, {
         zeigeHerkunft, isSelected: _podState.selectedVordId === v.id, zeigeStatusBtn: false,
       })).join('')}</div>`
    : ''}
` : '';

  const selectedVord = findVord(_podState.selectedVordId);
  const diagRoot = selectedVord ? podDiagRoot(selectedVord.diagnosegruppe) : '';
  const isUI = diagRoot === 'UI1' || diagRoot === 'UI2';
  // `toISOString()` rechnet nach UTC — in Berlin (UTC+1/+2) ergab das um
  // Mitternacht den VORTAG, also ein falsches Vorbelegungsdatum im Formular
  // und eine falsche Gültigkeitsprüfung der HPNR-Liste. `alsISODatum()`
  // liest die lokalen Feldwerte (Projektstandard, s. CLAUDE.md).
  const todayStr = alsISODatum(today);
  // Termin-Vorwahl (S1.7, 28.09.2026): `setPodVorwahl(id, { datum })` legt das
  // Formular auf den Termin-Tag statt auf heute. Einmalig verbraucht — sobald
  // sie für DIESE Verordnung gelesen wurde, wird sie sofort gelöscht, damit
  // ein späteres Neuladen (Speichern, Status-Toggle) nicht am alten Termin-
  // Datum kleben bleibt (reine Auswahl-Logik + Test: `podo-behandlungsdatum-vorwahl.js`).
  const vorwahlFuerDiese = (selectedVord && _podState.vorwahlDatum && _podState.selectedVordId === selectedVord.id)
    ? _podState.vorwahlDatum
    : null;
  if (vorwahlFuerDiese) _podState.vorwahlDatum = null;
  const { datum: behDatumStr, istZukunft: behDatumZukunft } = podBehandlungsdatumVorschlag(vorwahlFuerDiese, todayStr);
  // Gültige Positionen zum Behandlungsdatum — abgelöste (z. B. Ross-Fraser)
  // filtert die RPC bereits heraus.
  const hpnrRows = diagRoot ? await podLoadHpnr(diagRoot, behDatumStr) : [];
  _podCurrentHpnr = hpnrRows;

  // Welche Befundung gehört auf DIESEN Tag? Genau eine von beiden:
  //   • 78040 Eingangsbefundung — nur am allerersten Behandlungstag des
  //     Patienten, und dann OHNE 78030 (die beiden schliessen sich am selben
  //     Tag aus, Anlage 1a i.d.F. 17.06.2024 Teil 2 Ziff. 4.1).
  //   • 78030 Befundung — an jedem anderen Behandlungstag, „im Vorfeld jeder
  //     Behandlung" (ebd. Teil 2 Ziff. 4.2), nicht je Serie.
  // Bei UI1/UI2 gibt es beide nicht; dort läuft die Erstbefundung 78100/78110.
  // Vorher war 78030 pauschal angekreuzt und 78040 nie — der Podologe musste
  // beim ersten Termin von Hand umstellen, und wer das vergass, verlor die
  // Eingangsbefundung; wer sie zu spät nachtrug, bekam eine Absetzung.
  const eingangsLage = (selectedVord && !isUI)
    ? await podEingangsbefundungLage(selectedVord, behDatumStr).catch(() => ({ erlaubt: false }))   // gesperrt wird beim Speichern
    : { erlaubt: false };

  // Was am Telefon fuer diesen Tag gebucht wurde (Ops 235) — nur Vorbelegung.
  const geplanteHpnr = selectedVord ? await podGeplanteHpnr(selectedVord, behDatumStr) : new Set();

  // Die Behandlungsposition (78010/78020) aus dem REZEPT selbst — unabhaengig
  // davon, ob fuer heute ueberhaupt ein Termin geplant war (S1.5, 28.09.2026,
  // s. `podVordBehandlungsposition()`).
  const rezeptPosition = selectedVord ? podVordBehandlungsposition(selectedVord) : '';

  // Was an DIESER Verordnung bereits dokumentiert ist.
  /** @type {any[] & {ladefehler?: boolean}} */
  const dokumentiert = selectedVord ? await podBehandlungenDerVerordnung(selectedVord.id) : [];

  const istAbgerechnet = !!selectedVord && _podState.verordnungenAbgerechnet.some(v => v.id === selectedVord.id);

  // Wann wurde DIESE Verordnung eingereicht? Nur relevant wenn istAbgerechnet.
  // `prescriptions.abrechnung_id` zeigt immer auf die zuletzt gueltige Abrechnung
  // (Ersteinreichung oder Korrektur) — die UNIQUE(abrechnung_id, prescription_id)
  // macht die Zeile eindeutig, kein Zusatzfilter noetig.
  let cutoffCreatedAt = null;
  if (istAbgerechnet && selectedVord?.abrechnung_id) {
    const { data: zeile } = await ctx.supabase
      .from('abrechnung_zeile')
      .select('created_at')
      .eq('abrechnung_id', selectedVord.abrechnung_id)
      .eq('prescription_id', selectedVord.id)
      .maybeSingle();
    cutoffCreatedAt = zeile?.created_at ?? null;
  }
  const { behFaturali, behBekliyor } = podAbrechnetZaehler(dokumentiert, cutoffCreatedAt);
  const abgerechnetHinweisHtml = istAbgerechnet ? `
  <div style="font-size:12px;color:var(--text-muted);background:var(--bg-card-solid,#1f2937);border:1px solid var(--border);border-radius:6px;padding:8px 10px;margin-bottom:12px;">
    Diese Verordnung wurde bereits (teilweise) eingereicht — ${behFaturali} Einheit(en) abgerechnet, ${behBekliyor} Einheit(en) noch offen.
  </div>` : '';

  // Darf hier noch dokumentiert werden? (gkv-302 + podoloji 10.10.2026, Regel in
  // podo-dokumentations-sperre.js). Sperre → Hinweis statt Formular; Warnung →
  // eine Bestätigung im Formular. Verbindlich ist die Prüfung im Speichern-Handler.
  const dokuLage = selectedVord ? dokumentationsLage(selectedVord, dokumentiert, behDatumStr) : { stufe: 'frei' };
  const dokuLageHtml = dokuLage.stufe === 'frei' ? '' : `
  <div id="podDokuLage" data-stufe="${dokuLage.stufe}" style="font-size:12px;color:var(--warning-text,var(--text-main));background:var(--warning-dim,var(--bg-card-solid));border:1px solid ${dokuLage.stufe === 'sperre' ? 'var(--border)' : 'var(--warning,var(--border))'};border-radius:6px;padding:8px 10px;margin-bottom:12px;">
    <div style="font-weight:600;margin-bottom:2px;">${ctx.escapeHtml(dokuLage.titel)}</div>
    <div style="color:var(--text-muted);">${ctx.escapeHtml(dokuLage.text)}</div>
    ${dokuLage.stufe === 'warnung' ? `<label style="display:flex;align-items:center;gap:6px;margin-top:8px;cursor:pointer;color:var(--text-main);"><input type="checkbox" id="podDokuTrotzdem"> Trotzdem dokumentieren</label>` : ''}
  </div>`;

  const bereitsDokumentiertHtml = `
        <div style="border-top:1px solid var(--border);padding-top:12px;">
          <div style="font-size:13px;color:var(--text-muted);margin-bottom:6px;">
            Bereits dokumentiert${dokumentiert.length ? ` (${dokumentiert.filter(b => !b.storniert_am).length}${dokumentiert.some(b => b.storniert_am) ? ` + ${dokumentiert.filter(b => b.storniert_am).length} storniert` : ''})` : ''}
          </div>
          ${dokumentiert.length === 0
            ? (dokumentiert.ladefehler
              ? '<div role="alert" style="font-size:12px;color:var(--danger);">Die bisherigen Behandlungen konnten nicht geladen werden. Bitte die Seite neu laden, bevor Sie eine weitere erfassen.</div>'
              : '<div style="font-size:12px;color:var(--text-muted);">Für diese Verordnung ist noch keine Behandlung erfasst.</div>')
            : dokumentiert.map(b => {
                const codes = (Array.isArray(b.hpnr_codes) ? b.hpnr_codes : []).filter(Boolean);
                // Ein Datum in der Zukunft kann aus der Zeit vor dem 19.09.2026
                // stammen — damals liess es sich speichern. Es faellt die
                // §302-Datei, also wird es hier rot benannt statt stumm gelistet.
                const kuenftig = !b.storniert_am && b.behandlungsdatum > todayStr;
                const storniert = !!b.storniert_am;
                const lage = darfStornieren(b);
                return `<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-top:1px solid var(--border);${storniert ? 'opacity:.6;' : ''}">
                  <div style="min-width:0;">
                    <div style="font-size:12px;color:${kuenftig ? '#ef4444' : 'var(--text-main)'};${storniert ? 'text-decoration:line-through;' : ''}">
                      ${ctx.escapeHtml(b.behandlungsdatum ? new Date(b.behandlungsdatum).toLocaleDateString('de-DE') : '—')}
                      ${kuenftig ? ' ⚠ Datum liegt in der Zukunft — die Kasse weist damit die ganze Abrechnungsdatei zurück.' : ''}
                    </div>
                    <div style="font-size:11px;color:var(--text-muted);word-break:break-word;${storniert ? 'text-decoration:line-through;' : ''}">${ctx.escapeHtml(codes.join(' · ') || '—')}</div>
                    ${b.lokalisation ? `<div style="font-size:11px;color:var(--text-muted);${storniert ? 'text-decoration:line-through;' : ''}">${ctx.escapeHtml(b.lokalisation)}</div>` : ''}
                    ${storniert ? `<div style="font-size:11px;color:#f59e0b;">Storniert am ${ctx.escapeHtml(new Date(b.storniert_am).toLocaleDateString('de-DE'))} — ${ctx.escapeHtml(b.storno_grund || 'ohne Grund')}</div>` : ''}
                    ${renderEmpfangsnachweisHost(b, ctx)}
                  </div>
                  <div style="display:flex;align-items:flex-start;gap:8px;white-space:nowrap;">
                    ${b.invoice_id && !storniert
                      ? `<span style="font-size:10px;color:var(--text-muted);" title="Steht bereits auf einer Rechnung">berechnet</span>`
                      : ''}
                    ${storniert
                      ? ''
                      : lage.erlaubt
                        ? `<button type="button" class="pod-storno-btn" data-beh="${ctx.escapeHtml(b.id)}" style="background:none;border:1px solid var(--border);color:var(--text-muted);font-size:11px;padding:2px 8px;border-radius:5px;cursor:pointer;">Stornieren</button>`
                        : `<span style="font-size:10px;color:var(--text-muted);cursor:help;" title="${ctx.escapeHtml(lage.text)}">nicht stornierbar</span>`}
                  </div>
                </div>`;
              }).join('')}
        </div>`;

  // Podoloji (b)3: fehlende Leitsymptomatik — Notiz, kein Blocker (Regel + Text: podo-behandlungsposition-regel.js).
  const lsNotiz = selectedVord
    ? leitsymptomatikNotiz({ dg: diagRoot, massnahme: podVordMassnahme(selectedVord), roh: selectedVord.leitsymptomatik, freitext: selectedVord.pat_leitsymptomatik })
    : '';
  // Letzter Fußbefund für die Kopfzeile des aufklappbaren Abschnitts (Konsey S0, 1a).
  // Anamnese-Hinweis (S4 P3) läuft parallel dazu — beide sind Leseabfragen auf den Patienten.
  // Die gültige Podo-Anamnese liefert dreierlei: „fehlt"-Notiz, Warn-Rozets im Kopf (legal-de: NUR hier
  // und im Aktenkopf) und den DF-ohne-Diabetes-Hinweis (kein Block). `fehler` → null = kein Hinweis.
  const [letzterBefund, anamneseErg, wagnerHtml] = selectedVord?.lead_id
    ? await Promise.all([ladeLetzterBefund(ctx.supabase, ctx.getOwnerId(), selectedVord.lead_id), ladeAktuelle(ctx.supabase, selectedVord.lead_id, 'podo'),
        ladeWagnerRozet(ctx.supabase, ctx.getOwnerId(), selectedVord.lead_id, ctx.escapeHtml)])
    : [null, { row: null, fehler: true }, ''];
  const tagMassnahme = selectedVord ? podVordMassnahme(selectedVord) : '';   // 'c' → Therapiezeit-Feld (Konsey S0 2b)
  const anamneseRow = anamneseErg.row;
  const anamneseDa = anamneseErg.fehler ? null : !!anamneseRow;
  const diabetesNotiz = konsistenzHinweis({ dgWurzel: diagRoot, row: anamneseRow });
  let behandlungFormHtml = '';
  if (!selectedVord) {
    behandlungFormHtml = `<div style="color:var(--text-muted);font-size:13px;padding:12px 0;">Wählen Sie eine Verordnung aus der Liste „Aktive Verordnungen“.</div>`;
  } else if (dokuLage.stufe === 'sperre') {
    // Kein Formular — aber die Liste bleibt: Stornieren und Empfangsnachweise
    // vorhandener Behandlungen müssen weiter gehen.
    behandlungFormHtml = `
    <div class="card" style="margin-top:0;background:var(--bg-card);border:1px solid var(--border-subtle,var(--border));border-radius:10px;padding:18px;">
      <h4 style="margin:0 0 14px;color:var(--text-main);font-size:15px;">${ctx.t('pod_tagesbehandlung')} — ${ctx.escapeHtml(patientAnzeigename(selectedVord) || '—')}</h4>
      ${abgerechnetHinweisHtml}
      ${dokuLageHtml}
      ${bereitsDokumentiertHtml}
    </div>`;
  } else {
    behandlungFormHtml = `
    <div class="card" style="margin-top:0;background:var(--bg-card);border:1px solid var(--border-subtle,var(--border));border-radius:10px;padding:18px;">
      <h4 style="margin:0 0 14px;color:var(--text-main);font-size:15px;">${ctx.t('pod_tagesbehandlung')} — ${ctx.escapeHtml(patientAnzeigename(selectedVord) || '—')} <span id="podWagnerRozet">${wagnerHtml}</span>${rozetHtml(anamneseRow, ctx.escapeHtml)}</h4>
      ${abgerechnetHinweisHtml}
      ${dokuLageHtml}
      ${fussbefundBoxHtml(letzterBefund, ctx.escapeHtml)}
      ${anamneseFehltNotizHtml(anamneseDa, ctx.escapeHtml)}
      ${diabetesNotiz ? `<div id="podDiabetesKonfliktNotiz" style="font-size:12px;color:var(--warning-text,var(--text-muted));background:var(--warning-dim,var(--bg-card-solid));border:1px solid var(--warning,var(--border));border-radius:6px;padding:8px 10px;margin-bottom:12px;">${ctx.escapeHtml(diabetesNotiz)}</div>` : ''}
      ${lsNotiz ? `<div id="podLsFehltNotiz" style="font-size:12px;color:var(--warning-text,var(--text-muted));background:var(--warning-dim,var(--bg-card-solid));border:1px solid var(--warning,var(--border));border-radius:6px;padding:8px 10px;margin-bottom:12px;">${ctx.escapeHtml(lsNotiz)}</div>` : ''}
      <div style="display:grid;gap:12px;">
        <div>
          <label style="font-size:13px;color:var(--text-muted);display:block;margin-bottom:4px;">${ctx.t('pod_behandlungsdatum')}</label>
          <!-- max=heute: eine Behandlung wird dokumentiert, NACHDEM sie
               erbracht wurde — ein Datum in der Zukunft gibt es nicht. Ohne
               diese Schranke liess sich der Tag frei vorstellen und fiel erst
               Wochen spaeter auf, beim Bau der §302-Datei: der Preflight
               wirft dort S:01005 (Leistungsdatum in der Zukunft) bzw. S:01006
               (Leistungsdatum nach Rechnungsdatum) — und weist nicht die eine
               Zeile ab, sondern die GANZE Datei an die Kasse zurueck.
               Der Browser ist hier nur die erste, billige Sperre; die
               verbindliche steht unten im Speichern-Handler.
               max bleibt deshalb auf heute stehen, auch wenn value (aus
               einer Termin-Vorwahl, S1.7) in der Zukunft liegt — die Zeile
               unten erklärt dann, warum, statt das Datum still auf heute zu
               ziehen (das Formular soll den gewählten Termin erkennbar
               lassen). -->
          <input type="date" id="podBehDatum" value="${behDatumStr}" max="${todayStr}" style="width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:14px;">
          ${behDatumZukunft ? `<div style="color:var(--text-muted);font-size:12px;margin-top:4px;">⚠ Termin liegt in der Zukunft — Behandlung kann erst am Behandlungstag dokumentiert werden.</div>` : ''}
        </div>
        <div>
          <label style="font-size:13px;color:var(--text-muted);display:block;margin-bottom:6px;">${ctx.t('pod_hpnr')}</label>
          <div id="podVerordnetZeile" style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">${(!hpnrRows.length && !istKasse(selectedVord.rezeptart)) ? 'Keine Positionsnummer nötig — der Preis wird in der Rechnung festgelegt.' : ctx.escapeHtml(verordnetZeile(selectedVord.heilmittel_position || erstePositionAusItems(selectedVord.heilmittel_items), rezeptPosition))}</div>
          <div id="podHpnrChecks" style="display:flex;flex-wrap:wrap;gap:8px;">
            ${hpnrRows.map(r => {
              const code = r.code;
              const isHausbesuch = selectedVord?.hausbesuch === true;
              const autoChecked =
                (!isUI && code === POD_EINGANGSBEFUNDUNG && eingangsLage.erlaubt) ? 'checked' :
                (!isUI && code === POD_BEFUNDPAUSCHALE && !eingangsLage.erlaubt) ? 'checked' :
                (isHausbesuch && code === '79933') ? 'checked' : '';
              // Die im Termin geplanten Positionen ankreuzen — aber NICHT die
              // beiden Befundungen: welche davon auf diesen Tag gehoert,
              // entscheidet oben die Vertragsregel, nicht der Terminplan.
              // Zusaetzlich (S1.5): die Rezept-Behandlungsposition selbst,
              // auch wenn fuer heute kein Termin geplant war.
              const geplant = (!autoChecked
                && code !== POD_EINGANGSBEFUNDUNG && code !== POD_BEFUNDPAUSCHALE
                && (geplanteHpnr.has(code) || code === rezeptPosition)) ? 'checked' : '';
              // 79933/79934 nur bei Hausbesuch=Ja auf der Verordnung (S2.6).
              const hbGesperrt = hausbesuchGesperrt(selectedVord, code);
              // Grund fuer jedes vorbelegte Haekchen (Konsey 30.09.2026, 2b).
              const grund = (autoChecked || geplant) && !hbGesperrt
                ? tagesVorbelegungGrund({ code, isUI, eingang: eingangsLage, hausbesuch: isHausbesuch,
                    geplant: geplanteHpnr.has(code), rezeptPosition, rohPosition: selectedVord.heilmittel_position || erstePositionAusItems(selectedVord.heilmittel_items) })
                : '';
              return `<label ${hbGesperrt ? 'title="' + ctx.escapeHtml(HAUSBESUCH_HINWEIS) + '"' : ''} style="display:flex;align-items:center;gap:6px;font-size:13px;cursor:${hbGesperrt ? 'not-allowed' : 'pointer'};${hbGesperrt ? 'opacity:.5;' : ''}background:var(--bg-card-solid,#1f2937);padding:5px 10px;border-radius:6px;border:1px solid var(--border);">
                <input type="checkbox" class="pod-hpnr-cb" value="${ctx.escapeHtml(code)}" ${hbGesperrt ? 'disabled' : (autoChecked || geplant)}> ${ctx.escapeHtml(code)} – ${ctx.escapeHtml(r.label)}${hbGesperrt ? '<span style="color:var(--text-muted);font-size:11px;"> — ' + ctx.escapeHtml(HAUSBESUCH_HINWEIS) + '</span>' : ''}${grund ? '<span class="pod-hpnr-grund" style="color:var(--text-muted);font-size:11px;"> — ' + ctx.escapeHtml(grund) + '</span>' : ''}
              </label>`;
            }).join('')}
          </div>
        </div>
        ${tagMassnahme === 'c' ? `<div id="podTherapiezeitWrap">
          <label style="font-size:13px;color:var(--text-muted);display:block;margin-bottom:4px;">Therapiezeit (Minuten) <span style="color:#ef4444;">*</span></label>
          <input type="number" id="podTherapiezeit" min="1" max="600" step="1" inputmode="numeric" style="width:140px;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:14px;">
          <span id="podTherapiezeitHinweis" style="color:var(--text-muted);font-size:12px;margin-left:8px;">Komplexbehandlung: bis 20 Min. = 78010, über 20 Min. = 78020</span>
        </div>` : ''}
        <!-- Lokalisation: seit dem 04.09.2026 steht der Nagel an der
             VERORDNUNG (§ 3b Satz 3-5) und wird hier nur noch angezeigt. Die
             Spalte podologie_behandlungen.lokalisation wird weiter
             mitgeschrieben, weil Verordnungsdetail und Rechnungsbruecke sie
             lesen. Das Freitextfeld bleibt nur fuer Verordnungen aus der Zeit
             davor, die noch keinen Nagel tragen — sonst laesst sich so eine
             Behandlung gar nicht mehr speichern. -->
        <div id="podLokalisationWrap" style="display:${isUI?'block':'none'};">
          <label style="font-size:13px;color:var(--text-muted);display:block;margin-bottom:4px;">${ctx.t('pod_lokalisation')} ${selectedVord?.nagel ? '' : '<span style="color:#ef4444;">*</span>'}</label>
          ${selectedVord?.nagel
            ? `<div style="padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:14px;">${ctx.escapeHtml(nagelLabel(selectedVord.nagel))}<span style="color:var(--text-muted);font-size:12px;"> — aus der Verordnung</span></div>`
            : `<input type="text" id="podLokalisation" placeholder="z. B. Zehe II rechts" style="width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:14px;">`}
        </div>
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;"><label for="podBehNotizen" style="font-size:13px;color:var(--text-muted);">${ctx.t('pod_notizen')}</label>${bausteinKnopfHtml('podBehNotizen', 'podo', 'behandlung')}</div>
          <textarea id="podBehNotizen" rows="2" style="width:100%;padding:8px 10px;border-radius:6px;border:1px solid var(--border);background:var(--bg-card-solid,#1f2937);color:var(--text-main);font-size:14px;resize:vertical;"></textarea>
        </div>
        <div id="podVgWrap"></div>
        ${istAltsystemVerordnung(selectedVord) ? `<label style="display:flex;gap:8px;align-items:flex-start;font-size:13px;line-height:1.45;cursor:pointer;color:var(--text-main);">
          <input type="checkbox" id="podAltsystem" style="margin-top:2px;">
          <span><b>Aus Altsystem übernommen</b> — diese Behandlung wurde im bisherigen Programm erbracht; die Unterschrift des Patienten für diesen Tag steht auf der Rückseite der Verordnung.</span>
        </label>` : ''}
        ${behandeltVonFeldHtml({ entscheidung: bvEntscheidung(ctx), id: 'podBehandeltVon' })}
        <div id="podBehError" style="color:#ef4444;font-size:13px;display:none;"></div>
        <button id="podSaveBehBtn" class="btn-primary" style="width:fit-content;">${ctx.t('pod_save_behandlung')}</button>

        <!-- Was an dieser Verordnung schon steht.
             Seit dem 20.09.2026 (Entscheidung K3, legal-de) ist die Frage
             "wie korrigiere ich einen Irrtum" beantwortet: STORNO, nicht
             DELETE. Das Löschen ist in der Datenbank gesperrt (Migration 0026,
             § 630f Abs. 1 S. 2 BGB); stornierte Zeilen bleiben hier stehen —
             durchgestrichen, mit Grund und Datum. Genau deshalb filtert diese
             EINE Abfrage als einzige NICHT nach storniert_am.
             Bedienung und Regeln: module/podo-storno.js.
             Beschriftung fest auf Deutsch wie die Nachbartexte dieses Panels —
             das dashboard.js-Woerterbuch steht an seiner Groessenschranke. -->
        ${bereitsDokumentiertHtml}
      </div>
    </div>`;
  }

  el.innerHTML = `
    <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;align-items:start;">

      <!-- Links: Neue Verordnung + Liste -->
      <div>
        <!-- Das Formular „Neue Verordnung" stand bis zum 06.09.2026 hier.
             Es war der DRITTE Weg, eine Verordnung anzulegen — neben der
             Muster-13-Maske und dem OCR-Pfad — und der einzige, der
             nagel, wagner_grad und behandlungsanlass kannte. Drei Wege
             heissen drei Datenformen in EINER Tabelle; genau das sollte
             aufhoeren (Kemal, 06.09.2026: „tek bir modül, her tarafta
             kullanilan, sabit ayni").
             Angelegt und bearbeitet wird jetzt ausschliesslich in der
             Muster-13-Maske (#rzMaskeWrap, module/verordnung-maske.js);
             die drei podologischen Felder stehen dort in
             module/verordnung-podo.js. Diese Seite dokumentiert die
             Behandlung; abgerechnet wird seit 09.09.2026 im §302-Bildschirm
             (module/abrechnung-auswahl.js). -->

        <div class="card" style="background:var(--bg-card);border:1px solid var(--border-subtle,var(--border));border-radius:10px;padding:18px;">
          <h4 style="margin:0 0 12px;color:var(--text-main);font-size:15px;">${ctx.t('pod_active_vord')}</h4>
          <div id="podVordList">${vordListHtml}${abgToggleHtml}</div>
        </div>
      </div>

      <!-- Rechts: Tagesbehandlung -->
      <div id="podBehPanel">
        ${behandlungFormHtml}
      </div>

    </div>`;

  mountEmpfangsnachweise(el, dokumentiert, ctx);

  // Begonnene Tagesbehandlung: jede eigene Eingabe markiert das Formular; ein Neuzeichnen (auch nach dem
  // Speichern) liefert ein frisches Element ohne Marke. Der eingebettete Fußbefund bewacht sich selbst.
  gezeigteVorwahl = { selectedVordId: _podState.selectedVordId, fahrtBookingId: _podState.fahrtBookingId };
  const behPanel = document.getElementById('podBehPanel');
  behPanel?.addEventListener('input', (e) => {
    if (e.isTrusted && !e.target.closest('#podFussbefundHost')) behPanel.dataset.begonnen = '1';
  });

  // ---- Event Listeners ----

  // Die Verdrahtung des Verordnungsformulars stand bis zum 06.09.2026 hier
  // (Rezeptart-Umschaltung, Heilmittelzeilen, ICD/Diagnosegruppen-Paar,
  // Arzt-Picker, L60.0-Rueckfrage). Sie ist mit dem Formular selbst
  // entfallen — angelegt wird jetzt nur noch in der Muster-13-Maske.
  // Diese Seite behaelt die BEHANDLUNG: sie bucht Leistungen auf eine
  // bestehende Verordnung und rechnet ab.

  // Storno-Knöpfe der Liste „Bereits dokumentiert".
  //
  // Delegiert an `el` (#podBillingContent) und GENAU EINMAL angehängt: dieses
  // Element überlebt jedes Neuzeichnen, die Knöpfe darin nicht. Ein Zuhörer je
  // Durchlauf war hier schon einmal die Ursache einer doppelt eingereichten
  // Abrechnung (abrechnung.routes.js ~2660) — derselbe Fehler, andere Stelle.
  if (!el.dataset.stornoGebunden) {
    el.dataset.stornoGebunden = '1';
    el.addEventListener('click', async (e) => {
      const btn = e.target.closest?.('.pod-storno-btn');
      if (!btn) return;
      const beh = (await podBehandlungenDerVerordnung(_podState.selectedVordId))
        .find(b => b.id === btn.dataset.beh);
      if (!beh) return;
      btn.disabled = true;
      // Meldepflicht-/Zuzahlungs-Hinweis in podo-storno.js braucht den Status der
      // ELTERN-Verordnung — alle Zeilen dieser Liste gehören zu selectedVordId.
      const elternVord = findVord(_podState.selectedVordId);
      const r = await behandlungStornieren(ctx, beh, elternVord?.status);
      btn.disabled = false;
      // War es der erste Tag, wandert der Behandlungsbeginn mit — sonst sperrt die Abrechnung wegen „fehlender“ Tage (H2).
      if (r.ok) await leiteBehandlungsbeginnAb(ctx.supabase, _podState.selectedVordId, elternVord?.behandlungsstart, undefined, elternVord?.hinweise);
      if (r.ok) { loadPodologieBilling(); return; }
      if (!r.abgebrochen && r.fehler
          && !['bereits_storniert', 'auf_rechnung', 'grund_fehlt'].includes(r.fehler)) {
        ctx.showToast(`Stornierung fehlgeschlagen: ${r.fehler}`, 'error');
      }
    });
  }

  // „Anamnese erfassen": öffnet den vorhandenen Anamnese-Bildschirm mit diesem Patienten (S4 P3).
  document.getElementById('podAnamneseErfassenBtn')?.addEventListener('click', () => {
    const vordA = findVord(_podState.selectedVordId);
    if (ctx.oeffneAnamnese && vordA?.lead_id) ctx.oeffneAnamnese(vordA.lead_id);
    else ctx.switchPanel('anamnese');
  });

  // Fußbefund-Abschnitt: die Karte wird erst beim ersten Aufklappen gebaut (sie lädt die Patientenliste).
  // Sie speichert selbst nach pat_fussbefund — nichts davon geht in podologie_behandlungen.
  document.getElementById('podFussbefundBox')?.addEventListener('toggle', async (e) => {
    const host = document.getElementById('podFussbefundHost');
    const vordF = findVord(_podState.selectedVordId);
    if (!e.target.open || !host || host.dataset.gebaut === '1' || !vordF?.lead_id || !ctx.fussbefund) return;
    host.dataset.gebaut = '1';
    wagnerNachziehenAnmelden();
    try {
      await mountFussbefund(ctx.fussbefund(), { leadId: vordF.lead_id, bookingId: _podState.fahrtBookingId || undefined }, { wurzel: host });
    } catch (err) {
      console.error('[pod-fussbefund-eingebettet]', err);
      host.dataset.gebaut = '';
      ctx.showToast('Fußbefund konnte nicht geladen werden.', 'error');
    }
  });

  // Therapiezeit → Position (c): die Eingabe wählt 78010/78020 vor, die Prüfung beim Speichern bleibt maßgeblich.
  document.getElementById('podTherapiezeit')?.addEventListener('input', (e) => {
    const soll = positionAusTherapiezeit(e.target.value);
    const hint = document.getElementById('podTherapiezeitHinweis');
    if (hint) hint.textContent = soll ? `${therapiezeitWert(e.target.value)} Min. → ${soll}` : 'Komplexbehandlung: bis 20 Min. = 78010, über 20 Min. = 78020';
    if (!soll) return;
    document.querySelectorAll('.pod-hpnr-cb').forEach((cb) => {
      if (cb.disabled) return;
      if (cb.value === soll) cb.checked = true;
      else if (cb.value === '78010' || cb.value === '78020') cb.checked = false;
    });
  });

  // Vorgeschichte aus dem Altsystem (übernommene VO oder Patient) — module/podo-vorgeschichte-form.js.
  { const vgVord = findVord(_podState.selectedVordId);
    montiereVorgeschichte({ sb: ctx.supabase, ownerId: ctx.getOwnerId(), leadId: vgVord?.lead_id, nagel: vgVord?.nagel, immer: istAltsystemVerordnung(vgVord), wrap: document.getElementById('podVgWrap') }).catch(() => {}); }

  verdrahteTextbausteine();   // Phase F: Knopf „Textbaustein“ an der Behandlungsnotiz
  verdrahteNotizDiktat('podBehNotizen', () => String(_podState.selectedVordId || ''));
  document.getElementById('podSaveBehBtn')?.addEventListener('click', async () => {
    // Der eingebettete Fußbefund speichert getrennt; das Neuzeichnen nach dem Speichern verwürfe ihn sonst still.
    if (!await fussbefundVerlassenErlaubt()) return;
    const datum   = document.getElementById('podBehDatum').value;
    const checks  = [...document.querySelectorAll('.pod-hpnr-cb:checked')].map(cb => cb.value);
    // Der Nagel der Verordnung hat Vorrang vor dem Freitextfeld; das Feld
    // existiert nur noch bei Verordnungen ohne Nagel (Altbestand).
    const lokalFrei = (document.getElementById('podLokalisation')?.value || '').trim();
    const notiz   = document.getElementById('podBehNotizen').value.trim();
    const errEl   = document.getElementById('podBehError');
    // Nachtrag eines im Altsystem erbrachten Tages (VO-Import Schritt 2, gkv-302 21.10.2026):
    // derselbe Speicherweg, aber ohne Therapiezeit-Pflicht, ohne Anamnese-Rückfrage, ohne
    // Fahrt/Folgetermin; herkunft='altsystem', employee_id NULL (nicht hier behandelt).
    const altsystem = !!document.getElementById('podAltsystem')?.checked;
    // O-33: Empfangskonten müssen eine behandelnde Person wählen; Behandler:innen tragen sich selbst ein.
    // Altsystem-Nachtrag: Behandler:innen dürfen ohne Person nachtragen (ausgeschiedene Kräfte),
    // Empfangskonten nicht — sonst wäre „Altsystem" der Umweg um die Lizenz (0156, guvenlik G3).
    const bvE = bvEntscheidung(ctx);
    const bvWahl = altsystem && !bvE.brauchtAuswahl ? { id: null, fehlt: false } : behandeltVonLesen(bvE, document.getElementById('podBehandeltVon'));
    if (bvWahl.fehlt) { errEl.textContent = BEHANDELT_VON_PFLICHT_TEXT; errEl.style.display = 'block'; return; }

    // ICD-Regeln sicherstellen, BEVOR geprüft wird: _icdMatchesDgRule()
    // ist bei fehlenden Regeln absichtlich nachsichtig (nur Hinweis-Text), für
    // die harte UI1/UI2-Abrechnungsregel darf es das aber nicht sein.
    await loadDgIcdRules(ctx.supabase);

    const vord = findVord(_podState.selectedVordId);
    const dRoot = vord ? podDiagRoot(vord.diagnosegruppe) : '';
    const isUIx = dRoot === 'UI1' || dRoot === 'UI2';
    const icd10 = vord?.icd10 || [];
    const uiRule = (getDgIcdRules() || {})[dRoot];
    // Der Nagel aus der Verordnung ist die Lokalisation. Nur wo er fehlt
    // (Verordnung von vor dem 04.09.2026), zaehlt noch der Freitext.
    const lokal = vord?.nagel || lokalFrei;

    // Validasyon
    //
    // Das Behandlungsdatum zuerst: es ist die einzige Angabe, die eine
    // vollstaendige §302-Datei zu Fall bringt (S:01005 / S:01006 treffen die
    // Datei, nicht die Zeile). `max` am Feld faengt den Normalfall ab, aber
    // `max` ist eine Bitte an den Browser — getippte Eingaben, aeltere
    // Browser und der Weg ueber die Entwicklerwerkzeuge gehen daran vorbei.
    // „Heute" wird hier frisch gerechnet, nicht aus `todayStr` genommen: die
    // Maske kann seit dem Rendern ueber Mitternacht gestanden haben.
    const heuteStr = alsISODatum(new Date());
    let err = '';
    // Reform S3.7: ohne Arzt-Nr. oder Unterschrift/Stempel darf keine Behandlung beginnen (kein Override).
    // Frisch gelesen, nicht aus der Anzeige: die Verordnung kann seit dem Rendern
    // eingereicht oder storniert worden sein (gkv-302 10.10.2026).
    const frischRx = vord ? (await ctx.supabase.from(TOPF).select('abrechnung_status')
      .eq('id', _podState.selectedVordId).maybeSingle()).data : null;
    const dokuJetzt = vord && datum
      ? dokumentationsLage({ ...vord, status: frischRx ? statusAusTopf(frischRx.abrechnung_status) : vord.status },
          await podBehandlungenDerVerordnung(_podState.selectedVordId), datum)
      : { stufe: 'frei' };
    if (behandlungGesperrt(vord).gesperrt) err = behandlungGesperrt(vord).text;
    else if (dokuJetzt.stufe === 'sperre') err = `${dokuJetzt.titel}. ${dokuJetzt.text}`;
    else if (dokuJetzt.stufe === 'warnung' && !document.getElementById('podDokuTrotzdem')?.checked)
      err = `${dokuJetzt.titel}: bitte „Trotzdem dokumentieren“ ankreuzen.`;
    else if (!datum) err = 'Bitte ein Behandlungsdatum angeben.';
    else if (datum > heuteStr) err = 'Das Behandlungsdatum darf nicht in der Zukunft liegen.';
    // Ohne Kasse und ohne Diagnosegruppe gibt es keine Positionsnummern: die Behandlung wird ohne Code
    // dokumentiert, der Preis entsteht in der Rechnung (podoloji 10.10.2026, canli-test T33 P1).
    else if (checks.length === 0 && (istKasse(vord?.rezeptart) || dRoot)) err = ctx.t('pod_kein_hpnr');
    else if (hausbesuchSpeicherFehler(vord, checks)) err = hausbesuchSpeicherFehler(vord, checks);
    else if (isUIx && checks.includes('78030')) err = 'Befundung (78030) kann bei UI1/UI2 nicht verwendet werden.';
    // Regeln nicht geladen → auf die feste Literal-Regel zurückfallen, nicht durchwinken.
    else if (isUIx && !(uiRule
              ? icd10.some(c => matchIcdToDg(parseIcdList(c), uiRule).status === 'ok')
              : icd10.some(c => String(c).trim().toUpperCase().startsWith('L60.0'))))
      err = 'UI1/UI2 erfordert ICD-10 L60.0.';
    else if (checks.includes('78040') && checks.includes('78030')) err = 'Eingangsbefundung (78040) und Befundung (78030) können nicht am gleichen Tag kombiniert werden.';
    // gkv-302 30.09: Nagelspange 78610/78620 gilt für UI1 UND UI2 (Anlage 2 §2 c, Anlage 1c II.2) — vorher war UI1 gesperrt, die einzige abrechenbare Behandlung dort also nicht speicherbar.
    else if ((checks.includes('78610') || checks.includes('78620')) && !isUIx) err = 'Nagelspange (78610/78620) ist nur bei UI1/UI2 zulässig.';
    // 78020 „Behandlung groß" gilt nur für die Komplexbehandlung. Bei einzeln
    // verordneter Hornhautabtragung oder Nagelbearbeitung ist immer 78010 zzgl.
    // 78030 abzurechnen — auch über 20 Minuten (FAK Podologie Q25). Sonst wird
    // die Differenz später zurückgefordert.
    else if (checks.includes('78020') && ['a', 'b'].includes(podVordMassnahme(vord)))
      err = `78020 ist nur bei verordneter Komplexbehandlung abrechenbar. Verordnet ist `
          + `„${POD_HEILMITTEL_KATALOG[podVordMassnahme(vord)].heilmittel}“ — bitte 78010 zzgl. 78030 verwenden.`;
    else if (isUIx && !lokal) err = ctx.t('pod_lokalisation') + ' ist bei UI1/UI2 erforderlich.';
    // Konsey S0 2b: bei c) Komplexbehandlung ist die Therapiezeit Pflicht, die Position folgt daraus (78010 ≤ 20 < 78020).
    else if (!altsystem && therapiezeitFehler({ massnahme: podVordMassnahme(vord), checks, minuten: document.getElementById('podTherapiezeit')?.value }))
      err = therapiezeitFehler({ massnahme: podVordMassnahme(vord), checks, minuten: document.getElementById('podTherapiezeit')?.value });

    if (err) { errEl.textContent = err; errEl.style.display = 'block'; return; }
    errEl.style.display = 'none';

    // 12-Wochen-Pause (Podologie-Vertrag § 7 Abs. 7, gkv-302 21.10.2026): nach mehr als
    // 84 Tagen seit der letzten Behandlung gehört der Tag auf eine neue VO — module/podo-unterbrechung.js.
    { const pause = pauseLage(await podBehandlungenDerVerordnung(_podState.selectedVordId), datum);
      if (pause.ungueltig) { errEl.textContent = pauseMeldung(pause); errEl.style.display = 'block'; return; } }

    // Die drei Sperren unten brauchen die Vorgeschichte. Lädt sie nicht, wird nicht gespeichert.
    if (checks.some(c => c === POD_EINGANGSBEFUNDUNG || c === POD_ERSTBEFUNDUNG_GROSS || POD_ERSTBEFUNDUNGEN.includes(c))) {
      try { await podPatientBehandlungen(vord); } catch (e) {
        console.error('[podologie-abrechnung] Vorgeschichte laden', e);
        errEl.textContent = 'Frühere Behandlungen konnten nicht geladen werden. Es wurde nichts gespeichert. Bitte noch einmal speichern.';
        errEl.style.display = 'block'; return;
      }
    }

    // 78040 gehört einmalig VOR die erste podologische Leistung des Patienten —
    // begründet in podEingangsbefundungLage(). Zwei getrennte Sperren, damit die
    // Meldung sagt, was der Fall ist: schon abgerechnet vs. zu spät in der Serie.
    if (checks.includes(POD_EINGANGSBEFUNDUNG)) {
      const lage = await podEingangsbefundungLage(vord, datum);
      if (!lage.erlaubt) {
        const name = patientAnzeigename(vord) || 'diesen Patienten';
        errEl.textContent = lage.grund === 'schon_abgerechnet'
          ? `Eingangsbefundung (78040) wurde für ${name} bereits am `
            + `${new Date(lage.schonAm).toLocaleDateString('de-DE')} abgerechnet — sie ist einmalig `
            + `und wird auch bei einer neuen Verordnung nicht erneut abgerechnet.`
          : `Eingangsbefundung (78040) gehört vor die erste podologische Leistung. `
            + `${name} wurde in dieser Praxis bereits am `
            + `${new Date(lage.ersteAm).toLocaleDateString('de-DE')} behandelt — sie kann jetzt `
            + `nicht mehr nachgeholt werden (Anlage 1a i.d.F. 17.06.2024, Teil 1 Nr. 2).`;
        errEl.style.display = 'block';
        return;
      }
    }

    // Erstbefundung gross (78100) ist auf eine Abgabe je Patient und
    // Kalenderjahr beschraenkt (Anlage 1c i.d.F. 01.07.2025, Teil 1 Nr. 5 I.1).
    // Bis zum 03.09.2026 stand das nur als Hinweistext im Katalog — ankreuzen
    // liess es sich beliebig oft, abgesetzt wurde es hinterher.
    if (checks.includes(POD_ERSTBEFUNDUNG_GROSS)) {
      const lage = await podErstbefundungGrossLage(vord, datum);
      if (!lage.erlaubt) {
        const name = patientAnzeigename(vord) || 'diesen Patienten';
        errEl.textContent = `Erstbefundung gross (78100) wurde für ${name} am `
          + `${new Date(lage.schonAm).toLocaleDateString('de-DE')} bereits abgerechnet — sie ist `
          + `auf eine Abgabe je Patient im Kalenderjahr beschränkt `
          + `(Anlage 1c i.d.F. 01.07.2025, Teil 1 Nr. 5 I.1). Für eine weitere `
          + `Befundung in diesem Jahr ist 78110 „klein" vorgesehen.`;
        errEl.style.display = 'block';
        return;
      }
    }

    // Zweite, unabhaengige Grenze: die Erstbefundung — gross ODER klein —
    // gehoert einmalig an den Anfang einer Nagelspangen-Serie, und die Serie
    // haengt am Nagel, nicht an der Verordnung (§ 3b lit. a). Eine Folge-
    // verordnung fuer denselben Nagel setzt sie also NICHT zurueck; erst der
    // Behandlungsabschluss 78520 beginnt eine neue Serie.
    if (checks.some(c => POD_ERSTBEFUNDUNGEN.includes(c))) {
      const lage = await podErstbefundungSerieLage(vord, datum);
      if (!lage.erlaubt) {
        errEl.textContent = `Für ${nagelLabel(vord?.nagel)} wurde am `
          + `${new Date(lage.schonAm).toLocaleDateString('de-DE')} bereits eine `
          + `Erstbefundung (${lage.schonCode}) abgerechnet. Sie ist einmalig zu Beginn `
          + `einer Nagelspangen-Behandlungsserie abrechenbar und gilt über mehrere `
          + `Verordnungen hinweg (§ 3b lit. a, Änderungsvereinbarung vom 16.06.2025). `
          + `Erst nach dem Behandlungsabschluss (78520) beginnt an diesem Nagel eine `
          + `neue Serie.`;
        errEl.style.display = 'block';
        return;
      }
    }

    // Podoloji (b)2: DF/NF/QF ohne 78010/78020 — nur Befundung? Rückfrage statt Sperre.
    if (ohneBehandlungsposition(dRoot, checks)) {
      const gewollt = await ctx.showConfirmModal({
        title: 'Keine Behandlungsposition', message: OHNE_BEHANDLUNG_FRAGE,
        confirmText: 'Ohne Behandlung speichern', cancelText: 'Zurück', variant: 'warning',
      });
      if (!gewollt) return;
    }

    // beginn_spaetestens check: warn if first treatment is after deadline.
    // Rechenweg jetzt im gemeinsamen module/heilmittel-fristen.js (Reform S1.9)
    // statt eines zweiten, eigenen 14/28-Tage-Rechenwerks — s. vordAlerts oben.
    if (vord && !vord.behandlungsstart && datum) {
      const pruef = pruefeBehandlungsbeginn({
        ersterTermin: datum, ausstellungsdatum: vord.ausstellungsdatum,
        istDringend: vord.dringend, behandlungsbeginn: vord.behandlungsstart,
      });
      if (!pruef.ok) {
        const proceed = await ctx.showConfirmModal({
          title: '⚠️ Datum nach Beginn spätestens',
          message: `${pruef.meldung} Trotzdem fortfahren?`,
          confirmText: 'Trotzdem fortfahren',
          cancelText: 'Abbrechen'
        });
        if (!proceed) return;
      }
    }

    // Zweiter Behandlungstag am selben Datum (gkv-302, 30.09.2026): je Tag ist nur
    // eine Behandlung abrechenbar (HeilM-RL § 12 Abs. 8) — Rueckfrage, KEINE Sperre
    // (die Preflight-Sperre ist Serversache). Frisch gelesen, nicht aus der
    // Anzeige: sie kann seit dem Rendern veraltet sein.
    // 78610 darf zweimal je Tag abgegeben werden (Anlage 2 §2 c) — bei UI1/UI2 keine Rückfrage zum zweiten Tag.
    const schonDa = isUIx ? null : bestehenderBehandlungstag(await podBehandlungenDerVerordnung(_podState.selectedVordId), datum);
    if (schonDa) {
      const trotzdem = await ctx.showConfirmModal({
        title: 'Zweiter Behandlungstag', message: zweiterBehandlungstagFrage(datum),
        confirmText: 'Trotzdem speichern', cancelText: 'Zurück', variant: 'warning',
      });
      if (!trotzdem) return;
    }

    // Eingangsbefundung ohne Anamnese (gkv-302, 30.09.2026): Rückfrage, KEINE Sperre —
    // sie darf auch auf Papier erhoben sein. Frisch gelesen (kann seit dem Rendern
    // nachgetragen sein); nur bei 78040, sonst keine Abfrage. „Zurück" = nichts gespeichert.
    if (!altsystem && checks.includes(POD_EINGANGSBEFUNDUNG) && vord?.lead_id) {
      const hat = await hatAnamnese(ctx.supabase, vord.lead_id);
      if (frageAnamnese78040({ checks, hatAnamnese: hat })) {
        const erhoben = await ctx.showConfirmModal({ ...ANAMNESE_78040_FRAGE });
        if (!erhoben) return;
      }
    }

    if (hatOffenePlatzhalter(notiz)) ctx.showToast(PLATZHALTER_HINWEIS, 'info');   // Hinweis, keine Sperre (podoloji)
    const { error } = await ctx.supabase.from('podologie_behandlungen').insert({
      owner_id: ctx.getOwnerId(),
      verordnung_id: _podState.selectedVordId,
      behandlungsdatum: datum,
      hpnr_codes: checks,
      diagnosegruppe: dRoot || null,
      lokalisation: lokal || null,
      notizen: notiz || null,
      therapiezeit_min: therapiezeitFuerSpeichern(podVordMassnahme(vord), document.getElementById('podTherapiezeit')?.value),   // Konsey S0 2b; NULL außerhalb c)
      employee_id: bvWahl.id,   // Ops #252 — wer hat behandelt (O-33: nie ein Empfangskonto; Altsystem durch Behandler:in: NULL)
      ...(altsystem ? { herkunft: 'altsystem' } : {}),   // Migration 0086 — nur gesetzt, wenn angekreuzt
    });
    if (error) { errEl.textContent = behandeltVonFehlerText(error, error.message); errEl.style.display = 'block'; return; }

    // Behandlungsbeginn = erste dokumentierte Behandlung (module/behandlungsbeginn.js).
    // Ohne das blieb er NULL: die Liste meldete „Frist abgelaufen" und jede spätere
    // Behandlung löste den Dialog „Datum nach Beginn spätestens" aus.
    const beginn = await leiteBehandlungsbeginnAb(ctx.supabase, _podState.selectedVordId, vord?.behandlungsstart, undefined, vord?.hinweise);
    if (beginn.fehler) console.warn('[podologie-abrechnung] Behandlungsbeginn:', beginn.fehler);
    if (vord && beginn.beginn) vord.behandlungsstart = beginn.beginn;

    // Status machine: wenn alle Einheiten verbraucht → abrechenbar
    let alleVerbraucht = false;
    if (vord?.behandlungseinheiten) {
      // canli-test P1 30.09 / gkv-302: verbraucht ist ein abrechenbarer Behandlungstag
      // (78010/78020/78610, Tag einmal) — nicht jede Zeile; reine Befundtage zählen nicht.
      const { data: tage } = await ctx.supabase
        .from('podologie_behandlungen')
        .select('behandlungsdatum, hpnr_codes, storniert_am')
        // Stornierte Zeilen verbrauchen keine Einheit — sonst gälte eine
        // Verordnung als aufgebraucht, obwohl die Behandlung zurückgenommen
        // wurde (Migration 0026).
        .is('storniert_am', null)
        .eq('verordnung_id', _podState.selectedVordId);
      const count = tage ? abrechenbareBehandlungstage(tage) : null;
      if (vord.bearbeitung_status !== 'parsed' && count != null && count >= vord.behandlungseinheiten) {
        alleVerbraucht = true;
        await ctx.supabase.from(TOPF)
          .update({ abrechnung_status: statusInTopf('abrechenbar') })
          // Nur aus 'aktiv' (= abrechnung_status IS NULL) heraus: sonst holt
          // eine nachgetragene Behandlung eine bereits eingereichte oder
          // stornierte Verordnung zurück in die Abrechnung.
          // Ops #310: UND nur, solange nie von Hand eingegriffen wurde — sonst
          // holt eine spät nachgetragene Behandlung eine Verordnung zurück,
          // die die Praxis bewusst auf "aktiv" gesetzt hat.
          .eq('id', _podState.selectedVordId).is('abrechnung_status', null)
          .neq('status', 'parsed')
          .is('abrechnung_status_manuell_am', null);
        ctx.showToast('Alle Einheiten aufgebraucht — Verordnung bereit zur Abrechnung ✓', 'info');
      } else {
        ctx.showToast('Behandlung gespeichert ✓');
      }
    } else {
      ctx.showToast('Behandlung gespeichert ✓');
    }

    const bookingIdVorLaden = _podState.fahrtBookingId;
    await loadPodologieBilling();
    if (altsystem) return;   // Nachtrag: keine Fahrt, kein Folgetermin
    const fahrtOffen = await zeigeFahrtHinweis();
    // Folgetermin-Frage (Konsey S0, 1b). Hausbesuch: ERST die Fahrt beenden, dann fragen —
    // die Frage wartet dann auf `onFertig` in fahrtBeendenKlick.
    // Frisch gelesener Status von oben; ohne ihn der Stand der Anzeige (podologischer Wortschatz).
    const abrStatus = frischRx ? frischRx.abrechnung_status : (vord?.status && vord.status !== 'aktiv' ? vord.status : null);
    if (!frageFolgetermin({ alleVerbraucht, abrechnungStatus: abrStatus })) return;
    if (fahrtOffen) _podState.folgeOffen = { vord, datum, bookingId: bookingIdVorLaden };
    else await fragFolgetermin({ vord, datum, bookingId: bookingIdVorLaden });
  });
}

/**
 * „Behandlung gespeichert. Folgetermin jetzt anlegen?" — öffnet bei „Ja" die vorhandene
 * Terminmaske vorbelegt (module/termin-folge.js). Ausgangstermin: siehe `folgeAusgangstermin`.
 */
async function fragFolgetermin({ vord, datum, bookingId }) {
  if (!ctx.folge || !vord?.lead_id) return;
  // V7.03p: offene Zuzahlung + Recht → dritter Knopf. Sonst exakt die Zwei-Knopf-Frage wie bisher.
  const angebot = await kassierAngebotFuer(vord);
  let ja = await ctx.showConfirmModal(angebot ? { ...FOLGE_FRAGE, extraText: angebot.text } : { ...FOLGE_FRAGE });
  if (ja === 'extra') {
    // Vorhandener Kassierweg (dashboard.js `kassiereZuzahlung`): Zahlart-Dialog, Anspruch, Beleg.
    let ok = false;
    try {
      ok = await ctx.kassieren({ rxId: angebot.rxId, patientId: angebot.patientId, patientName: angebot.patientName,
        betragEur: angebot.betrag, rest: angebot.rest });
    } catch (err) {
      console.error('[pod-kassieren]', err?.message || 'Fehler');
      ctx.showToast('Zuzahlung konnte nicht kassiert werden.', 'error');
    }
    if (ok !== true) return;
    await loadPodologieBilling();
    ja = await ctx.showConfirmModal({ ...FOLGE_FRAGE });   // „Folgetermin" geht nicht verloren
  }
  if (ja !== true) return;
  try {
    let buchung = null;
    if (bookingId) {
      ({ data: buchung } = await ctx.supabase.from('bookings').select('*').eq('id', bookingId).maybeSingle());
    }
    if (!buchung) buchung = await ladeTagesTermin(ctx.supabase, ctx.getOwnerId(), vord.id, datum);
    const { booking } = folgeAusgangstermin({ buchung, vord, datum, name: patientAnzeigename(vord) || '' });
    await oeffneFolgetermin(booking, { ...ctx.folge, toast: ctx.showToast });
  } catch (err) {
    console.error('[pod-folgetermin]', err);
    ctx.showToast('Folgetermin konnte nicht vorbelegt werden.', 'error');
  }
}

/**
 * V7.03p: Soll die Folgetermin-Frage „Zuzahlung kassieren (x €)" anbieten? Recht zuerst
 * (ohne Recht keine Abfrage), dann die Verordnung FRISCH (rohe `prescriptions`-Zeile wie in
 * der Geldzeile — kassiert/befreit kann sich seit dem Laden der Liste geändert haben) und
 * der Patient mit seinem Zahlerfeld. Stand und Zustand: `ladeKassierstand` (rechnet nicht
 * neu), Entscheidung: `kassierAngebot`. Jeder Fehler → `null` = Dialog wie bisher.
 */
async function kassierAngebotFuer(vord) {
  try {
    const darf = !!ctx.darfAbrechnung?.();
    if (!darf || typeof ctx.kassieren !== 'function' || !vord?.id) return null;
    const sb = ctx.supabase;
    const [{ data: rx, error }, lead] = await Promise.all([
      sb.from(TOPF).select('*').eq('id', vord.id).maybeSingle(),
      ladeZahlerLead(sb, vord.lead_id),
    ]);
    if (error || !rx) return null;
    const { stand, zustand } = await ladeKassierstand({
      sb, ownerId: ctx.getOwnerId(), rx, lead, sector: 'podologie',
      katalog: ctx.GKV_LEISTUNGSKATALOG?.podologie || [], ladePodoPositionen: ctx.ladePodoPositionen,
    });
    const angebot = kassierAngebot({ stand, zustand, darf });
    return angebot && { ...angebot, rxId: rx.id, patientId: rx.patient_id || vord.lead_id || null,
      patientName: patientAnzeigename(vord) || '' };
  } catch {
    console.warn('[pod-kassieren] Zuzahlungsstand nicht ermittelbar');
    return null;
  }
}

// Wagner-Rozet im Kopf der Tagesbehandlung nachziehen, sobald die eingebettete Fußbefund-Karte
// speichert (module/fussbefund.js meldet 'fussbefund:changed'). Vorher blieb der Kopf bis zum
// Neuladen der Seite auf dem alten Grad (Podoloji-Reform S5, 01.10.2026). EIN Zuhörer je Seite.
let _wagnerSignalAn = false;
function wagnerNachziehenAnmelden() {
  if (_wagnerSignalAn) return;
  _wagnerSignalAn = true;
  on('fussbefund:changed', async (d) => {
    const vord = findVord(_podState.selectedVordId);
    const ziel = document.getElementById('podWagnerRozet');
    if (!ziel || !vord?.lead_id || (d?.leadId && d.leadId !== vord.lead_id)) return;
    const html = await ladeWagnerRozet(ctx.supabase, ctx.getOwnerId(), vord.lead_id, ctx.escapeHtml);
    const jetzt = document.getElementById('podWagnerRozet');
    if (jetzt && findVord(_podState.selectedVordId)?.lead_id === vord.lead_id) jetzt.innerHTML = html;
  });
}

/** S3.13: Hausbesuch mit offener Fahrt — Knopf "Fahrt beenden" nach dem Speichern. */
async function zeigeFahrtHinweis() {
  const bookingId = _podState.fahrtBookingId;
  if (!bookingId) return false;
  const { data } = await ctx.supabase.from('bookings').select('fahrt_status').eq('id', bookingId).maybeSingle();
  const el = document.getElementById('podBillingContent');
  if (!el || !zeigeFahrtBeenden({ bookingId, fahrt_status: data?.fahrt_status })) return false;
  el.insertAdjacentHTML('afterbegin', fahrtBeendenHinweisHtml());
  return true;
}

// Vom Listen-Zuhörer oben aufgerufen (dort EIN document-Zuhörer, s. Test).
async function fahrtBeendenKlick(e) {
  const btn = e.target.closest?.('#podFahrtBeendenBtn');
  if (!btn || !_podState.fahrtBookingId) return;
  btn.disabled = true;
  try {
    const { data: booking } = await ctx.supabase.from('bookings').select('*').eq('id', _podState.fahrtBookingId).maybeSingle();
    if (!booking) { ctx.showToast('Buchung nicht gefunden.', 'error'); return; }
    ctx.openFahrtEndModal({ booking, onFertig: () => {
      _podState.fahrtBookingId = null; document.getElementById('podFahrtHinweis')?.remove();
      const offen = _podState.folgeOffen; _podState.folgeOffen = null;   // Folgetermin-Frage nach Fahrt beenden
      if (offen) fragFolgetermin(offen);
    } });
  } catch (err) {
    console.error('[pod-fahrt-beenden]', err);
    ctx.showToast(err.message || 'Fahrt konnte nicht geöffnet werden', 'error');
  } finally { btn.disabled = false; }
}

// ── Öffentliche Schnittstelle ──────────────────────────────────────────────

/** Einstieg aus dem Router (`switchPanel('podologie-billing')`). */
export async function mountPodologieAbrechnung(deps) {
  ctx = deps;
  schuetzeBereich('podologie-billing', {
    geaendert: () => document.getElementById('podBehPanel')?.dataset.begonnen === '1',
    was: 'Die begonnene Tagesbehandlung',
    // Ein Sprung hat die Vorwahl schon umgestellt: ohne Rücksetzen speicherte das offene Formular auf die falsche Verordnung.
    geblieben: () => { Object.assign(_podState, gezeigteVorwahl, { vorwahlDatum: null }); },
  });
  return loadPodologieBilling();
}

/**
 * Verordnung vorwählen, bevor das Panel öffnet — Sprung aus der Patientenakte
 * oder (Reform-Sprint S1.7, 28.09.2026) aus einem Termin heraus.
 * Ersetzt den früheren Direktzugriff `_podState.selectedVordId = id` in dashboard.js.
 *
 * @param {string} id
 * @param {{ datum?: string, bookingId?: string }} [opts]  `bookingId` = Hausbesuch-Buchung (S3.13). `datum` = Termin-Tag, `YYYY-MM-DD`
 *   (Europe/Berlin, lokal gelesen — s. `alsISODatum()`). Ohne `datum`
 *   verhält sich der Aufruf wie vorher (Formular zeigt heute).
 */
export function setPodVorwahl(id, { datum, bookingId } = {}) {
  _podState.selectedVordId = id;
  _podState.fahrtBookingId = bookingId || null;   // S3.13, module/fahrt-beenden.js
  _podState.vorwahlDatum = datum || null;
}

/**
 * Eine geladene Verordnung nach Kennung. Nur für `rechnungAusVerordnung()` in
 * dashboard.js, das nicht mit umziehen konnte und trotzdem an `_podState` muss.
 */
export function getPodVerordnung(id) {
  return findVord(id);
}

/**
 * Eine podologische Verordnung nachladen, wenn sie (noch) nicht im Zustand
 * steht — das Panel füllt `_podState` erst beim Öffnen, der Weg „Rechnung aus
 * Verordnung" aus der Akte kommt aber ohne Panel aus (10.10.2026).
 * Gleiche Spaltenliste und gleiche Übersetzung (`ausTopf`) wie die Liste;
 * die RLS begrenzt auf die eigene Praxis. Nicht-podologische Kennungen
 * liefern nichts — dann greift beim Aufrufer der leere Editor.
 *
 * @param {object} sb  Supabase-Client
 * @param {string} id
 * @returns {Promise<object|null>}
 */
export async function ladePodVerordnung(sb, id) {
  const da = findVord(id);
  if (da || !sb || !id) return da || null;
  const { data, error } = await sb.from(TOPF).select(PODO_SELECT)
    .eq('id', id).eq('therapie_bereich', 'podo').maybeSingle();
  if (error || !data) return null;
  const v = ausTopf(data);
  _podState.nachgeladen.set(id, v);
  return v;
}

// renderZaaUploadResult → module/zaa-fehler.js (06.11.2026, gemeinsamer Renderer).
