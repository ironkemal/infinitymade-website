// § 302 SGB V Sammelabrechnung HTTP routes.
//
// POST /api/billing/abrechnung/create
//   body: { ownerId, kostentraegerIk, prescriptionIds[] }
//   - Validates therapist cert + Krankenkasse routing
//   - Builds DTA EDIFACT file (Anlage 1 V21)
//   - Renders Begleitzettel HTML
//   - Uploads both to Storage bucket "abrechnungen"
//   - Inserts abrechnung row, links prescriptions
//
// Faz A2: DTA oluşturulur, browser-side PKCS#7 imzalama dashboard signModal ile yapılır (sprint-6-complete).

import express from 'express';
import { authFehlerAntwort, authTransportFetch } from '../../lib/auth-antwort.js';
import { KONTO_ZUGANG_FELDER, kontoZugangSelect, pruefeKontoZugang } from '../../lib/konto-zugang.js';
import { ladeDtaOriginalbytes, pruefeSignedDta } from '../dta/signed-original.js';
import { ABRECHNUNG_VERSION_FELDER, pruefeEntwurfsVersion, aktualisiereArtefaktVersion, artefaktVersuchPfad } from './artefakt-version.js';
import { createHash, X509Certificate, randomUUID } from 'node:crypto';
import { bereinigeUnveroeffentlichtenEntwurf } from './entwurf-bereinigung.js';
import { createClient } from '@supabase/supabase-js';
import { buildDtaFile } from '../dta/builder.js';
import { aktualisiereAuftragsdateiFuerVerschluesselung } from '../dta/auftragsdatei.js';
import { leitsymptomatikAlsBitmaske } from '../dta/leitsymptomatik.js';
import { befundpauschaleRegeln } from '../dta/befundpauschale-regeln.js';
import { hausbesuchRegeln } from '../dta/hausbesuch-regeln.js';
import { verordnungsartFuer, verordnungsbesonderheitFuer, heilmittelBereichFuer, therapiefrequenzAusText, therapiefrequenzFuer } from '../dta/zhe-kennzeichen.js';
import { ergoSperre } from '../codes/ergo-125a.js';
import { hausbesuchKonflikteErgo } from '../codes/ergo-hausbesuch-tag.js';
import { validatePhysioAbrechnung } from '../dta/physio-verfahren.js';
import { haltBeiEntlass } from '../dta/entlass-pruefung.js';
import { haltBeiHoechstmengeErgo } from '../codes/ergo-hoechstmenge.js';
import { diagnosetextNurLogo, haltBeiLogo, haltBeiLogoZeilen, fasseGleicheZusammen } from '../dta/logo-pruefung.js';
import { icdFuerListe, logoDiagnosetext } from '../../ai/validators/logoZeilenRegeln.js';
import { bildeVerordnungenAb, fehlerFuersLog } from '../utils/verordnungen-abbilden.js';
// Preise/Zuzahlung kommen ab Aufgabe 2 ausschliesslich über preise/resolver.js.
// Aus den Katalogen wird hier nur noch gebraucht, was nichts mit Geld zu tun hat.
import {
  FACHBEREICHE, fachbereichKanon, fachbereichAusSektor, sektorDerVerordnung, gemeinsamerSektor,
  positionsnummerFuer, preisfensterFuer, findeBereichPosition, leistungFuerMenschen,
} from '../codes/fachbereich.js';
import { podoPositionsnummer } from '../codes/podo_positionsnummer.js';
import {
  PODOLOGIE_PREISFENSTER,
  getPodologiePositionenFuerDiagnosegruppe,
  istPodologiePositionZulaessigFuerVerordnung,
} from '../codes/podologie_positions.js';
import { renderBegleitzettelBundle } from '../pdf/begleitzettel.template.js';
import { praxisZusatzFuer } from '../../lib/vorlagen-logo.js';
import { ladeAnnahmestelle, annahmestelleFehlt, ladePapierannahmestelle } from '../kostentraeger/annahmestelle.js';
import { bundeslandVkgFuerPlz } from '../codes/plz-bundesland.js';
import { berlinHeute, berlinTagesgrenzen } from '../../lib/berlin-tag.js';
import { istPraxisPfad } from '../../lib/storage-pfad.js';
import { ergoGeldsperre, geldsperreZurVerordnung, nichtGkvAbrechenbarMeldung, hatGesetzlicheZuzahlung, KEINE_GESETZLICHE_ZUZAHLUNG } from '../../lib/rezept-felder.js';
import { praxisKopf } from '../../lib/rechnung-snapshot.js';
import { reserviereUndLadeHoch, veroeffentliche, registriereVeroeffentlicht } from './artefakt-registry.js';
import { physioPublikationAktiv, fuehrePhysioPublikationAus } from './physio-publikation-ablauf.js';
import { pruefeDatenstrom } from '../dta/preflight.js';
import { listeArtefaktVersionen, ladeArtefaktVersion } from './artefakt-historie.js';
import { schreibeAbrechnungsdateienExport } from './artefakt-export.js';
import { createZipStore } from './zip-store.js';
import { entferneUnsignierteDta, wiederholeAusmusterung, dtaEntfernungAktiv } from './artefakt-ausmustern.js';
import { zaaRueckmeldungAnwenden } from '../zaa/anwenden.js';
import { pruefeEmpfaenger } from '../kostentraeger/stichtag-pruefung.js';
import { logAccess } from '../../_lib/access-log.js';
import { renderZuzahlungsrechnung } from '../pdf/zuzahlungsrechnung.template.js';
import { renderRzgQuittung } from '../pdf/rzg-quittung.template.js';
import { renderRezeptvorderseite } from '../pdf/rezeptvorderseite.template.js';
import { baueZuBelegZeile, zuDruckDaten, zuBelegVeraltet, baueGegenbeleg, ladeAktivenZuBeleg, zuBelegStatusFuerSaldo } from '../zuzahlung/zu-beleg.js';
import { alterswechselFehler, haengeBefreiungenAn, zuzahlungFuerKassendatei } from '../zuzahlung/tagesstatus.js';
import { resolvePreis } from '../preise/resolver.js';
import { abrechenbareTage, physioLeistungszeilen, teileLeistungen } from '../codes/physio-leistungszeilen.js';
import { SOLL_SITZUNGSFELDER, ermittleZuzahlungSoll, ladeVerordnungFuerSoll, preisFehltErgoLogo } from '../zuzahlung/verordnung-soll.js';
import { validateBelegEntry, generateCsvString, stornierteZuzahlungIdsAusHistorie, offeneZuzahlungsBelege } from '../belegliste/helper.js';
import {
  istEinreichbar, einreichbarFilterAbrechnungStatus,
  statusAusAbrechnungStatus, abrechnungStatusAusStatus,
} from '../utils/einreichbar.js';
import { zeilenAusDta, betraegeFuerVerordnung } from '../utils/abrechnung-zeilen.js';
import { belegnummerWarnung, offeneBelegnummern, schreibeBelegnummernFest } from '../utils/belegnummer-festschreiben.js';
import { externAbgerechnetKonflikt } from '../utils/extern-betrieb.js';
import { ABGESETZTE_ZEILEN, VKZ01_GRUND_FEHLT, centAus, erledigeAeltereBelege, markiereNachgereicht, pruefeErneuteEinreichung, pruefeVolleAbsetzung, rueckfrageGeratenerBetrag, sperreSchonNeuEingereicht, teilBezahlteVerordnungen, vkz01Grund,
  istNachforderung, NACHFORDERUNG_ABGESETZT, nachgeforderteVerordnungen,
} from '../utils/absetzung-sperre.js';
import { leseUrsprungBeleg } from '../dta/ursprung-beleg.js';
import { setzeUrsprungsPositionen, pruefeGleichenTarif } from '../utils/korrektur-positionen.js';
import { SALDO_BELEGARTEN } from '../zuzahlung/bezahlt.js';
import { ladeErhaltenenBetrag, KEINE_QUITTUNG } from '../zuzahlung/quittung-betrag.js';
import { BEGLEITZETTEL_FEHLER, mountBegleitzettelNeuRoutes } from './begleitzettel-neu.routes.js';
import { registriereNachforderung } from './nachforderung.js';
import { alleSeiten, inBloecken } from '../../lib/praxis-nutzung.js';
import { belegArtFuerAnzeige, rechnungsartRechnungen } from '../../lib/beleg-art.js';
import { ikFehltAntwort } from '../utils/ik-fehlt.js';
import { kartenIkFehler } from '../utils/karten-ik.js';
import { kostentraegerFrischAbleiten, kostentraegerIkZurueckschreiben, kostentraegerGeaendertAntwort } from '../utils/kostentraeger-frisch.js';
import {
  legsFuer,
  abrechnungscodeAusLegs, tarifkennzeichenAusLegs,
} from '../codes/legs.js';
// § 302-Echtbetrieb, Schritt 1.7 — Betriebsart je (Inhaber × Datenannahmestelle).
import { ladeBetriebsart, verordnungFestschreiben } from './betriebsart.js';
import { offeneJeVerordnung, pruefeBestaetigung, offeneEinheitenAntwort, protokollZeilen, gueltigBestaetigteIds } from '../utils/offene-einheiten.js';
// § 302-Abrechnung — Verworfene Nummern festhalten (GoBD-Erklärbarkeit, Migration 0033).
import { verworfeneNummerFesthalten } from './verworfen.js';
// § 302-Echtbetrieb, Schritt 1.3 D — CMS EnvelopedData Verschlüsselung & Trust Anchors.
import { buildEncryptedFilename } from '../dta/filename.js';
import { verschluesseleFuerEmpfaenger } from '../dta/verschluesselung.js';
import { ladeItsgTrustAnchors, pruefeTrustAnchorFrische, findeEmpfaengerZertifikatInTrustAnchors } from '../dta/itsg-trust-anchor.js';
import { pruefeEmpfaengerZertifikat } from '../dta/empfaenger-zertifikat-pruefung.js';
import { icdOhneStrich, icdFuerDta, icdAbfrageKodes, icdTerminalMap } from '../utils/icd-code.js';
import { mountZuzahlungsforderungRoutes } from './zuzahlungsforderung.routes.js';
import { pruefePodologieEmpfangsnachweise } from '../utils/podo-empfangsnachweis.js';
import { mountPodoEmpfangsnachweisRoutes } from './podo-empfangsnachweis.routes.js';
import { sammleAbrechnungStand } from './abrechnung-stand.js';
import { hatAbrechnungsRecht, hatAbrechnungsRechtUeberall, KEIN_ABRECHNUNGSRECHT } from '../../lib/modulrecht.js';
import { praxenFuerPruefung } from './verordnung-status.routes.js';

const router = express.Router();
// ⚠️ Bewusst OHNE Absicherung auf fehlende Umgebungsvariablen: fehlen sie,
// wirft `createClient` beim Import und der Container stirbt laut (server.js:166
// `process.exit(1)`). Genau das ist gewollt — ein Backend, das ohne
// service-role-Schluessel weiterlaeuft, beantwortet Abrechnungsanfragen mit
// kryptischen Fehlern statt gar nicht erst zu starten.
const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  { auth: { persistSession: false }, global: { fetch: authTransportFetch } }
);

// ---------- helpers ----------

// § 302-Echtbetrieb, Schritt 1.11/Ö1 (guvenlik 20.09.2026).
// Welche Bytes sind rausgegangen? Ohne Pruefsumme ist das sechs Monate spaeter
// nicht mehr beantwortbar: alle Uploads laufen mit `upsert: true`, der
// Storage-Pfad sagt also nichts ueber den Inhalt von damals.
// ⚠️ Ein Hash ist KEIN Personenbezug — er steht deshalb ohne DSGVO-Auflage in
//    `abrechnung` und nicht in einer der anonymisierten Tabellen.
function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

// § 302-Echtbetrieb, Schritt 1.7 — Betriebsart je Paar (Inhaber × Datenannahmestelle).
//
// Die Aufloesung liegt in `./betriebsart.js`, nicht hier. Grund steht dort im
// Kopf: sie ist ohne Datenbank pruefbar, und dafuer darf der service-role-
// Riegel oben nicht aufgeweicht werden.

// § 302-Echtbetrieb, Schritt 1.9 (b) — Rechnungsart.
//
// Anlage 1 TP5 V21, Kap. 5.3.2: Rechnungsart '1' (Einzelrechnung des
// Leistungserbringers) setzt voraus, dass die IK des Zertifikats UND die IK,
// unter der bezahlt wird, dieselbe ist. Sind sie verschieden, ist '2' zu
// verwenden. Bis zum 20.09.2026 stand an drei Stellen hart `'1'`.
//
// Heute traegt das Datenmodell keinen abweichenden Zahlungsempfaenger — die
// Praxis rechnet als Selbstabrechner unter ihrer eigenen IK ab. Deshalb ist
// diese Funktion HEUTE immer '1'. Sie steht trotzdem hier, damit der Tag, an
// dem ein abweichender Zahlungsempfaenger dazukommt (interdisziplinaere
// Praxis mit mehreren IKs — genau unsere Zielgruppe), nicht still eine
// falsche Rechnungsart erzeugt, sondern hier anschlaegt.
function rechnungsartFuer({ absenderIk, zahlungsempfaengerIk = null }) {
  if (zahlungsempfaengerIk && String(zahlungsempfaengerIk) !== String(absenderIk)) {
    const e = new Error(
      `Die Zahlungsempfänger-IK (${zahlungsempfaengerIk}) weicht von der Zertifikats-IK `
      + `(${absenderIk}) ab. Rechnungsart 1 ist dann nicht zulässig (Anlage 1 TP5 V21, `
      + `Kap. 5.3.2) — bitte bei der Datenannahmestelle klären, bevor eingereicht wird.`
    );
    e.status = 422;
    throw e;
  }
  return '1';
}

// § 302-Echtbetrieb, Schritt 1.2 — die beiden dauerhaften Zaehler.
//
// Datenaustauschreferenz (UNB 0020) laeuft je PAAR (Absender-IK, Empfaenger-IK)
// fort, ohne Jahresruecksetzung; die Transfernummer ist ein davon UNABHAENGIGER
// Zaehler (Anhang 1 § 4.3, "keinen Bezug zur lfd. Nr. des Vorlaufsatzes").
// Beide vergibt die Datenbank atomar (Migration 0029) — der alte
// `COUNT(*) + 1` gab geloeschte Nummern zurueck und kollidierte bei zwei
// gleichzeitigen Einreichungen.
async function vergebeNummern({ ownerId, absenderIk, empfaengerIk }) {
  const args = { p_owner: ownerId, p_absender_ik: absenderIk, p_empfaenger_ik: empfaengerIk };
  const [ref, tnr] = await Promise.all([
    supabase.rpc('naechste_datenaustauschreferenz', args),
    supabase.rpc('naechste_transfernummer', args),
  ]);
  if (ref.error || tnr.error) {
    // Kein stiller Rueckfall auf einen gezaehlten Wert: eine doppelt vergebene
    // Datenaustauschreferenz bringt das Korrekturverfahren durcheinander
    // (Kap. 7.2) und ist von aussen kaum zu erkennen. Lieber gar keine Datei.
    const e = new Error('Nummernvergabe fehlgeschlagen: ' + (ref.error?.message || tnr.error?.message));
    e.status = 500;
    throw e;
  }
  return { datennummer: Number(ref.data), transfernummer: Number(tnr.data) };
}

// § 302-Echtbetrieb, Schritt 1.1 — Auftragsdatei ablegen.
//
// Anhang 2 zur Anlage 1 TP5, Kap. 9 § 3.1 (Pruefstufe 1): die Dateien muessen
// "paarweise, d. h. Auftragsdatei und zugehoerige Nutzdatei" ankommen. Bis zum
// 20.09.2026 erzeugte `buildDtaFile()` die Auftragsdatei und keine der drei
// Routen nahm sie entgegen — sie wurde gebaut und weggeworfen.
//
// Zeichensatz: ISO 8859-1 (latin1), genau wie die Nutzdatei. `utf8` wuerde
// Umlaute zweibytig schreiben und die feste Satzlaenge von 348 Byte brechen.
async function speichereAuftragsdatei({ dta, verzeichnis, upsert = true }) {
  if (!dta?.auftragsdatei) return { pfad: null, groesse: null, sha256: null, fehler: 'nicht erzeugt' };
  const puffer = Buffer.from(dta.auftragsdatei, 'latin1');
  // Namensgebung: gleicher Stamm wie die Nutzdatei, andere Endung. So liegen
  // die beiden im Storage nebeneinander und die Zusammengehoerigkeit ist am
  // Namen ablesbar — nicht nur in der Datenbankzeile.
  const pfad = `${verzeichnis}/${dta.filename}.auf`;
  const up = await supabase.storage.from('abrechnungen').upload(pfad, puffer, {
    contentType: 'application/octet-stream', upsert,
  });
  if (up.error) {
    // Kein `return res.status(500)` von hier aus: der Aufrufer entscheidet, ob
    // das die ganze Einreichung kostet. Aber es verschwindet nicht lautlos.
    console.error('[abrechnung] Auftragsdatei-Upload fehlgeschlagen:', up.error.message);
    return { pfad: null, groesse: puffer.length, sha256: sha256Hex(puffer), fehler: up.error.message };
  }
  return { pfad, groesse: puffer.length, sha256: sha256Hex(puffer), fehler: null };
}

function isoWeek(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return { year: date.getUTCFullYear(), week };
}

function buildSammelRechnungsnummer(year, week, seq) {
  return `R${year}-W${String(week).padStart(2, '0')}-${String(seq).padStart(3, '0')}`;
}

// F6: 2-stelligen VKG-Bundeslandschlüssel ('01'..'16') aus Praxis-PLZ ermitteln (Anhang 3 § 8.4),
// damit landesspezifische Datenannahmestellen (z. B. AOK 105810615) eindeutig aufgelöst werden.
function praxisBundeslandVkg(obj) {
  const plz = obj?.zip || obj?.plz || (String(obj?.plz_ort || '').trim().match(/^(\d{5})/)?.[1]) || null;
  return plz ? bundeslandVkgFuerPlz(plz) : null;
}

async function ladePraxisBundeslandVkg(tenantId) {
  if (!tenantId) return null;
  try {
    const { data } = await supabase
      .from('profiles')
      .select('zip, plz')
      .eq('id', tenantId)
      .maybeSingle();
    return praxisBundeslandVkg(data);
  } catch {
    return null;
  }
}

function nameParts(lead) {
  return { vorname: lead?.first_name || '', nachname: lead?.last_name || '' };
}

// bundeslandDerPraxis()/bundeslandFehler() — bis 13.09.2026 für die
// Preisabfrage `heilmittel_tarif.bundesland` gebraucht, mit dem Override
// entfernt (O-96, gkv-302-Review: billing/preise/resolver.js trägt die
// Begründung). `plz-bundesland.js` selbst bleibt (siehe dortige Notiz),
// nur diese beiden lokalen Wrapper fielen mit ihrem einzigen Aufrufer.

// Map a DB prescription row → buildDtaFile prescription shape.
// ---------------------------------------------------------------------------
// Praxis-Stammdaten für gedruckte Belege — Konsey 2026-08-12
//
// Vorher stand hier eine fest kodierte Musterbank-IBAN. Eine Rechnung mit
// fremder IBAN ist eine irreführende Zahlungsaufforderung: der Patient zahlt
// nicht oder zahlt falsch. Leere Bankzeile ist nicht besser — sie macht das
// Problem nur unsichtbar. Deshalb: Daten aus dem Profil, und wenn sie fehlen,
// wird der Druck blockiert statt einen unbrauchbaren Beleg auszugeben.
// ---------------------------------------------------------------------------

// Zusatzfelder, die jedes Druck-Route-Profil braucht.
// email/plz/praxis_inhaber: Praxis-Kopf über praxisKopf() (lib/rechnung-snapshot.js, KHS §4 Snapshot (v)).
const PRAXIS_DRUCK_FELDER = 'steuernummer, ust_id, iban, bic, bank_name, email, plz, praxis_inhaber';

// Fachbereich der Praxis → LEGS (Leistungserbringergruppenschlüssel).
//
// Der LEGS trägt Abrechnungscode UND Tarifkennzeichen und kommt aus dem
// §125-Vertrag, nicht aus der Geografie — siehe Kopf von codes/legs.js.
// Beide Teile müssen aus derselben Quelle stammen; sie vorher getrennt zu
// bestimmen (Code hier, Tarifkennzeichen aus der PLZ) war genau der Fehler.
//
// `sector` ist der Wert aus profiles.sector oder der Bereich der Verordnung. Leer und
// Alt-Sektoren sind Physio, ein unbekannter Wert wirft 422 (codes/fachbereich.js).
// `legsOpts` = { status, qualifikation, blanko } für Logopädie 23/24/25, Krankenhaus/Kur 27/28 und Ergo-Blanko.
function legsFuerSector(sector, legsOpts = {}) {
  return legsFuer(FACHBEREICHE[fachbereichAusSektor(sector)].sektor, legsOpts);
}

// Abrechnungscode je Leistungsbereich (Anlage 3: 71 = Podologe, 22 = Physio).
// Vorher an drei Stellen als '22' fest kodiert — in der Podologie zog das
// stillschweigend den falschen Katalogausschnitt und damit den falschen Preis.
function abrechnungscodeFuer(sector, legsOpts = {}) {
  return abrechnungscodeAusLegs(legsFuerSector(sector, legsOpts));
}

/**
 * Abrechnungscode und Tarifkennzeichen einer Verordnung, beide aus demselben LEGS und nicht aus der PLZ.
 * Eine Ergo-Blankoverordnung (Verordnungsart 05) hat einen eigenen LEGS (2600502). Physio-Blanko läuft über
 * dta/physio-verfahren.js und bleibt hier außen vor.
 * @param {any} rx @param {string} sector @param {any} [legsOpts]
 */
export function tarifFuerVerordnung(rx, sector, legsOpts = {}) {
  const blanko = fachbereichAusSektor(sector) === 'ergo' && verordnungsartFuer(rx) === '05';
  const opts = blanko ? { ...legsOpts, blanko } : legsOpts;
  return {
    abrechnungscode: abrechnungscodeFuer(sector, opts),
    tarifkennzeichen: tarifkennzeichenAusLegs(legsFuerSector(sector, opts)),
  };
}

/**
 * Ermittelt Fachbereich und Abrechnungscode für eine Abrechnung.
 *
 * Podologie hat eigene Annahmestellen-Ketten (71/72 -> 99 -> 00) und den
 * Abrechnungscode 71. Sie wird über therapie_bereich = 'podo' an den Belegen
 * (abrechnung_zeile / prescriptions) oder den Mandanten-Sektor erkannt
 * (gespiegelt aus den create- und korrektur-Routen, Zeilen ~758, ~3181, ~3864).
 *
 * @param {object} supabase
 * @param {object} abrechnung
 * @param {object} [opts]
 * @param {string} [opts.tenantId]
 * @param {string} [opts.tenantSector]
 * @returns {Promise<{ bereich: string, eigenerAbrechnungscode: string }>}
 */
export async function bereichFuerAbrechnung(supabase, abrechnung, { tenantId = null, tenantSector = null } = {}) {
  // 1. Belege prüfen: abrechnung_zeile oder prescriptions
  let beleg = null;
  if (abrechnung?.id) {
    const { data: zeile } = await supabase
      .from('abrechnung_zeile')
      .select('therapie_bereich')
      .eq('abrechnung_id', abrechnung.id)
      .limit(1)
      .maybeSingle();

    if (zeile?.therapie_bereich === 'podo') {
      return { bereich: 'podologie', eigenerAbrechnungscode: '71' };
    }
    beleg = zeile;

    if (!zeile) {
      const { data: rx } = await supabase
        .from('prescriptions')
        .select('therapie_bereich')
        .eq('abrechnung_id', abrechnung.id)
        .limit(1)
        .maybeSingle();

      if (rx?.therapie_bereich === 'podo') {
        return { bereich: 'podologie', eigenerAbrechnungscode: '71' };
      }
      beleg = rx;
    }
  }

  // 2. Tenant-Sektor aus Mandantenprofil
  let sector = tenantSector;
  if (!sector) {
    const tid = tenantId || abrechnung?.owner_id;
    if (tid) {
      const { data: prof } = await supabase
        .from('profiles')
        .select('sector')
        .eq('id', tid)
        .maybeSingle();
      if (prof?.sector) sector = prof.sector;
    }
  }

  // Der Bereich der Belege geht vor, der Sektor der Praxis füllt nur auf.
  sector = sektorDerVerordnung(beleg, sector || 'physiotherapy');
  if (sector === 'podologie') {
    return { bereich: 'podologie', eigenerAbrechnungscode: '71' };
  }

  return {
    bereich: sector,
    eigenerAbrechnungscode: abrechnungscodeFuer(sector),
  };
}

/**
 * Begleitzettel zur fertigen DTA-Datei — EINER JE GESAMTRECHNUNG.
 *
 * Eine Datei kann mehrere Gesamtrechnungen enthalten (je Karten-IK eine, siehe
 * dta/builder.js). Jede ist eine eigene Rechnung mit eigener Nummer und eigenen
 * Summen; die Urbelege gehen getrennt in eigene Umschläge. Ein einziger Zettel
 * über die ganze Datei würde jeder Kasse die Summen der anderen zeigen — und
 * genau die Zuordnung unmöglich machen, für die der Zettel da ist.
 *
 * @param {Array} belege  Belegzeilen in derselben Reihenfolge wie
 *                        `prescriptions` — die Gruppen zeigen per Index dorthin.
 */
// Upload immer mit reinem 'text/html': storage-api 1.74.0 vergleicht den Typ wörtlich mit der Liste des Buckets und
// lehnt „; charset=utf-8“ ab. Der Zeichensatz steht im HTML (<meta charset>).
async function baueBegleitzettel({
  dta, belege, kk, kostentraegerIk, now, praxis, sammelRechnungsnummer,
  bereich, eigenerAbrechnungscode,
}) {
  const gruppen = dta.gruppen || [];

  // Name zur Karten-IK. Die Karten-IK ist NICHT der Kostenträger: sie steht auf
  // der Versichertenkarte und kann eine Regional-/Filial-IK derselben Kasse sein.
  const kartenIks = [...new Set(gruppen.map(g => g.kartenIk).filter(Boolean))];
  const { data: kartenKassen } = kartenIks.length
    ? await supabase.from('kostentraeger').select('ik, name').in('ik', kartenIks)
    : { data: [] };
  const nameVonIk = new Map((kartenKassen || []).map(k => [k.ik, k.name]));

  // Papierannahmestelle je Kostentraeger-IK aufloesen — mit Map-Cache, damit
  // dieselbe IK nicht mehrfach abgefragt wird (eine Datei enthaelt meistens
  // genau eine Kostentraeger-IK, aber die Logik ist sicher auch fuer mehrere).
  // Ein Fehler stoppt NICHT die Abrechnung: die elektronische Datei ist korrekt
  // adressiert; die fehlende Postadresse erscheint als Warnung im Begleitzettel.
  const papierCache = new Map();
  async function papierFuer(ktIk) {
    if (papierCache.has(ktIk)) return papierCache.get(ktIk);
    let ergebnis = null;
    if (bereich && ktIk) {
      const r = await ladePapierannahmestelle(supabase, {
        kostentraegerIk:       ktIk,
        bereich,
        eigenerAbrechnungscode,
        bundeslandVkg:         praxisBundeslandVkg(praxis),
      });
      if (r.ok) {
        // Schritt 1.4 (20.09.2026): die Anschrift kommt jetzt mit — aus
        // `kostentraeger_anschriften` (Migration 0032), ausgewaehlt von
        // `waehlePostanschrift()` in `ladePapierannahmestelle()`.
        // ⚠️ `anschrift` darf `null` bleiben: solange die Migration nicht
        // eingespielt oder zur Annahmestelle keine ANS-Zeile geladen ist, geht
        // der Begleitzettel ohne Empfaengeradresse raus — mit Warnung, aber die
        // Abrechnung laeuft. Die elektronische Datei ist davon unberuehrt.
        ergebnis = { ik: r.ik, name: r.name, anschrift: r.anschrift || null };
      } else {
        console.warn(`[begleitzettel] Papierannahmestelle fuer ${ktIk} nicht aufloesbar: ${r.grund}`);
      }
    }
    papierCache.set(ktIk, ergebnis);
    return ergebnis;
  }

  const blaetter = await Promise.all(gruppen.map(async g => {
    const ktIk = g.kostentraegerIk || kostentraegerIk;
    const papierannahmestelle = await papierFuer(ktIk);
    return {
      praxis,
      bereich: fachbereichKanon(bereich),
      papierannahmestelle: papierannahmestelle ?? undefined,
      abrechnung: {
        dateiname: dta.filename,
        // Wie in SLGA.REC: Sammel- und Einzelnummer zusammen. Die
        // Sammelrechnungsnummer allein bezeichnet die Datei, nicht diese Rechnung.
        rechnungsnummer:    `${sammelRechnungsnummer}:${g.einzelRechnungsnummer}`,
        datum:              now,
        abrechnungsmonat:   `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`,
        prescription_count: g.prescriptionCount,
        total_brutto:       g.totals.brutto,
        total_zuzahlung:    g.totals.gesZuzahlung,
        total_netto:        g.totals.netto,
        krankenkasse_name:  nameVonIk.get(g.kartenIk) || (g.kartenIk === kostentraegerIk ? kk?.name || '' : ''),
        krankenkasse_ik:    g.kartenIk,
        kostentraeger_name: kk?.name || '',
        kostentraeger_ik:   g.kostentraegerIk || kostentraegerIk,
      },
      belege: g.prescriptionIndices.map(i => belege[i]).filter(Boolean),
    };
  }));

  return renderBegleitzettelBundle({ blaetter, dateiname: dta.filename });
}

const BEREICH_TEXTE = {
  podologie:      { leistung: 'Podologische Behandlung',      titel: 'Podologische Leistungen' },
  logopaedie:     { leistung: 'Logopädische Behandlung',      titel: 'Logopädische Leistungen' },
  ergotherapie:   { leistung: 'Ergotherapeutische Behandlung', titel: 'Ergotherapeutische Leistungen' },
  physiotherapy:  { leistung: 'Physiotherapeutische Behandlung', titel: 'Physiotherapeutische Leistungen' },
};

function bereichTexte(sector) {
  return BEREICH_TEXTE[sector] || BEREICH_TEXTE.physiotherapy;
}

// Mehrzeilige Bankverbindung aus dem Profil. Leerer String = keine Daten
// hinterlegt; die Vorlagen blenden den Block dann komplett aus.
function buildBankverbindung(profile) {
  if (!profile?.iban) return '';
  return [
    profile.bank_name || null,
    `IBAN: ${profile.iban}`,
    profile.bic ? `BIC: ${profile.bic}` : null,
  ].filter(Boolean).join('\n');
}

// Pflichtangaben des Zuzahlungsbelegs — Kleinbetragsrechnung (§ 33 UStDV, legal-de 21.10.2026):
// Name + Anschrift der Praxis; Steuernummer/USt-IdNr. erst über 250 €; IBAN nie Pflicht (F7: Soll).
// Spiegel von module/beleg-druck.js — beim Ändern beide.
function fehlendePflichtangaben(profile, { betrag = null } = {}) {
  const fehlend = [];
  if (!profile?.business_name) fehlend.push('Praxisname');
  if (!profile?.street || !profile?.zip || !profile?.city) fehlend.push('Praxisanschrift (Straße, PLZ, Ort)');
  if (Number(betrag) > 250 && !profile?.steuernummer && !profile?.ust_id) fehlend.push('Steuernummer oder USt-IdNr. (Beleg über 250 €)');
  return fehlend;
}

// Rückfallebene, kein Bedienweg.
//
// Diese Seite ist das Letzte, was ein Anwender sehen soll: sie öffnet sich in
// einem fremden Tab auf einer fremden Domain, kann nicht ins Dashboard
// navigieren und nichts nachtragen. Die Prüfung findet seit 27.08.2026 vor dem
// window.open() im Dashboard statt (`module/beleg-druck.js`), mit einem Knopf
// direkt in die Rechnungsdaten. Hierher kommt nur noch, wer den Beleg-Link
// direkt aufruft oder dessen Profil das Dashboard nicht lesen konnte.
//
// Der Riegel bleibt trotzdem serverseitig — er ist die einzige Stelle, die ein
// Client nicht umgehen kann. Regel und Text müssen mit
// `module/beleg-druck.js` übereinstimmen; die alte Wegbeschreibung
// („Einstellungen → Praxisdaten") nannte einen Menüpunkt, den es nicht gibt.
function pflichtangabenHinweisHtml(fehlend) {
  return `<!DOCTYPE html><html lang="de"><head><meta charset="utf-8">
<title>Angaben unvollständig</title>
<style>
  body { font: 15px/1.6 'Inter','Segoe UI',sans-serif; color:#1a1a1a; background:#f6f7f9;
         display:flex; align-items:center; justify-content:center; min-height:100vh; margin:0; padding:24px; }
  .box { background:#fff; border-radius:12px; padding:32px 36px; max-width:520px;
         box-shadow:0 4px 24px rgba(0,0,0,.08); }
  h1 { font-size:19px; margin:0 0 12px; color:#b45309; }
  ul { margin:12px 0 20px; padding-left:20px; }
  li { margin-bottom:6px; font-weight:600; }
  p { margin:0 0 14px; color:#444; }
  .hint { font-size:13px; color:#666; }
</style></head><body>
  <div class="box">
    <h1>Beleg kann nicht gedruckt werden</h1>
    <p>Für den Zuzahlungsbeleg sind folgende Angaben vorgeschrieben (§ 33 UStDV),
       fehlen aber in Ihrem Praxisprofil:</p>
    <ul>${fehlend.map(f => `<li>${f}</li>`).join('')}</ul>
    <p>Bitte tragen Sie die Angaben im Dashboard unter
       <strong>Einstellungen → Finanzen → Rechnungsdaten</strong> nach
       und öffnen Sie den Druck danach erneut.</p>
  </div>
</body></html>`;
}

// Belegnummer = <Patientennummer>-<Verordnungsnummer>, z. B. "12-3": die dritte
// Verordnung des zwoelften Patienten dieser Praxis. Der Anwender findet damit
// den Urbeleg im Ordner wieder — genau das verlangt § 4 Abs. 1 des Richtlinien-
// textes (Nummer im Datensatz = Nummer auf dem Urbeleg). Vorher stand hier der
// UUID-Anfang, der auf keinem Papier steht.
//
// § 302 laesst das zu: SLLA.INV Feld 4 ist ..10 AN M ohne Zeichenbeschraenkung
// (Anlage 1 TP5 V21 § 5.5.3.1) — der Bindestrich ist kein EDIFACT-Trennzeichen.
//
// `belegnummer` aus der Zeile hat Vorrang: eine einmal eingereichte Nummer darf
// sich nie wieder aendern (V21 Kap. 7.3 "duerfen nicht veraendert werden"),
// sonst findet eine spaete Kassenrueckmeldung ihren Beleg nicht mehr.
// Fallback auf den UUID-Anfang nur, wenn die Nummern fehlen (Verordnung ohne
// Patientenakte) — dann bricht die Abrechnung ohnehin vorher ab.
function buildBelegnummer(row, patientennummer) {
  if (row.belegnummer) return row.belegnummer;
  if (patientennummer && row.verordnungsnummer) {
    return `${patientennummer}-${row.verordnungsnummer}`;
  }
  return row.id.slice(0, 10);
}

// `bundesland` war hier einmal Parameter — es speiste das Tarifkennzeichen.
// Das war falsch (LEGS kommt aus dem Vertrag, nicht aus der PLZ) und ist
// entfernt. `tariffs` (heilmittel_tarif-Override) ebenso entfernt (13.09.2026,
// O-96) — resolvePreis() liest nur noch den Katalog, siehe dessen Kopfkommentar.
// `praxisSektor` gilt nur, wenn die Verordnung keinen Bereich trägt. `legsOpts` siehe legsFuerSector().
function mapPrescriptionToDtaShape(rx, lead, doctor, therapistCerts = null, praxisSektor = 'physiotherapy', legsOpts = {}) {
  // Riegel für ALLE Wege (Erstrechnung, Vorprüfung, Korrektur VKZ 04): Privat/Selbstzahler/BG nie in die Kassendatei
  // (gkv-302, 27.12.2026). Vorher prüfte ihn nur /abrechnung/create.
  const artMeldung = nichtGkvAbrechenbarMeldung(rx);
  if (artMeldung) throw Object.assign(new Error(artMeldung), { status: 422, code: 'NICHT_GKV_ABRECHENBAR' });
  if (!rx.kostentraeger_ik) {
    const err = new Error('Privat-Patienten können nicht über §302 DTA abgerechnet werden.');
    err.status = 422;
    err.code = 'PRIVAT_PATIENT_NO_DTA';
    throw err;
  }

  const np = nameParts(lead);
  // Gleiche Sperre wie im podologischen Mapper (mapVerordnungToDtaShape, oben):
  // der Name kommt ausschliesslich aus der Patientenakte, nie aus einem
  // Freitextfeld. Bis 10.09.2026 fehlte diese Prüfung hier — ein Rezept ohne
  // verknüpften Patienten hätte eine DTA-Zeile mit leerem Nachnamen erzeugt,
  // statt abgelehnt zu werden (still, nicht mit 422).
  if (!np.nachname) {
    const e = new Error(`Verordnung ${rx.id.slice(0, 8)}: kein Patient aus der Kartei verknüpft. Bitte die ` +
      'Verordnung einem Patienten zuordnen — der Name für die Abrechnung wird immer aus der Patientenakte übernommen.');
    e.status = 422; throw e;
  }
  // Karten-IK ist Mussfeld (SLGA/SLLA-FKT) — kein Rückfall auf kostentraeger_ik (gkv-302, 30.09.2026).
  const kartenIkErr = kartenIkFehler(rx, np);
  if (kartenIkErr) throw kartenIkErr;
  const sector = sektorDerVerordnung(rx, praxisSektor);
  const bereich = fachbereichAusSektor(sector);
  if (bereich === 'podo') {
    const e = new Error(`Verordnung ${rx.id.slice(0, 8)} ist eine podologische Verordnung. Bitte über die Podologie-Abrechnung einreichen.`);
    e.status = 422; e.code = 'PODOLOGIE_FALSCHER_ABRECHNUNGSWEG'; throw e;
  }
  // Vor Position und Sitzungen: eine Blankoverordnung ist auch ohne beides gesperrt, eine fremde Nummer braucht eine neue Auswahl.
  const ergoGesperrt = ergoGeldsperre(rx, sector);
  if (ergoGesperrt) throw Object.assign(new Error(ergoGesperrt.message), { status: 422, code: ergoGesperrt.code });
  if (bereich === 'logo') haltBeiLogoZeilen(rx);
  const tarif = tarifFuerVerordnung(rx, sector, legsOpts);
  const { abrechnungscode } = tarif;

  // Resolve Positionsnummer (template like 'X0501' or stored numeric).
  const stored = rx.heilmittel_position;
  if (!stored) {
    const e = new Error(`prescription ${rx.id.slice(0, 8)}: heilmittel_position fehlt`);
    e.status = 422; throw e;
  }
  const resolvedPos = positionsnummerFuer(bereich, stored, abrechnungscode);

  // Aufsteigend sortiert — die DB liefert keine feste Reihenfolge
  // (fonksiyon-ustasi-Fund, O-101, 14.09.2026).
  const doneSessions = (rx.prescription_sessions || [])
    .filter(s => s.status === 'done')
    .sort((a, b) => (a.done_at || '').localeCompare(b.done_at || ''));

  if (['physiotherapy', 'physiotherapie', 'physio'].includes(String(sector).toLowerCase())) {
    const procedure = validatePhysioAbrechnung({
      rx: { ...rx, patient_geburtsdatum: lead?.geburtsdatum }, sessions: doneSessions,
      entlassmanagement: rx.entlassmanagement,
      entlassdatum: rx.entlassungsdatum ?? null,
      unterbrechungen: rx.unterbrechungen ?? [],
    });
    if (!procedure.ok) {
      const error = new Error(procedure.errors.map(e => e.message).join(' '));
      error.status = 422;
      error.code = procedure.errors[0].code;
      error.validation = procedure;
      throw error;
    }
  }

  if (bereich === 'ergo' || bereich === 'logo') haltBeiEntlass({ rx, bereich, tage: doneSessions.map(s => s.done_at) });

  // Befreiung und Alter je Leistungstag, Kennzeichen und Pauschale (zuzahlung/tagesstatus.js).
  const mitLead = { ...rx, leads: lead };
  const zuz = zuzahlungFuerKassendatei({ rx, geburtsdatum: lead?.geburtsdatum, tage: abrechenbareTage(mitLead, doneSessions, bereich), bereich });

  // Kombi-Termin-Zeilen mit heilmittel_index > 0 meinen ein ANDERES Heilmittel
  // der Verordnung. Wenn heilmittel_items mit Einheiten vorliegt, wird jede Zeile
  // über ihren Index aufgelöst. Fehlen die Items, halten wir an.
  const hasItems = Array.isArray(rx.heilmittel_items) &&
    rx.heilmittel_items.length > 0 &&
    rx.heilmittel_items.some(it => it && typeof it === 'object' && it.einheiten != null);

  const fremdesHeilmittel = doneSessions.find(s => (s.heilmittel_index || 0) > 0);
  if (fremdesHeilmittel && !hasItems) {
    const e = new Error(`Verordnung ${rx.id.slice(0, 8)}: Sitzung ${fremdesHeilmittel.session_number} gehört zum ` +
      `${(fremdesHeilmittel.heilmittel_index || 0) + 1}. Heilmittel der Verordnung. Für weitere Heilmittel ist die ` +
      'Abrechnung noch nicht freigeschaltet — bitte nicht abrechnen und den Support informieren.');
    e.status = 422; e.code = 'WEITERES_HEILMITTEL_NICHT_UNTERSTUETZT'; throw e;
  }

  // Je Sitzung: vorrangig (+ Doppelbehandlung als Anzahl 2), ggf. ergänzendes
  // Heilmittel und Hausbesuch-Pauschale — billing/codes/physio-leistungszeilen.js,
  // dieselbe Quelle wie der ZU-Beleg (27.10.2026, gkv-302).
  // Logopädie: Erbrachtes über der zulässigen Menge oder nach Ablauf kommt nicht in die Datei.
  const { zeilen: leistungszeilen, nicht: nichtAbrechenbar } = teileLeistungen(mitLead, doneSessions, bereich);
  if (bereich === 'ergo') haltBeiHoechstmengeErgo({ rx, zeilen: leistungszeilen, geburtsdatum: lead?.geburtsdatum });
  const sessions = leistungszeilen.map(z => {
    const s = z.session;
    const booking = s.bookings || s.booking_id || {};
    const service = booking.services || booking.service_id || booking.service || {};
    // Zertifikat hängt an der Leistung des Termins = dem vorrangigen Heilmittel.
    const requiredCert = z.art === 'vorrangig' ? (service.required_certificate || null) : null;
    const therapistId = booking.user_id || null;
    
    const certSet = therapistCerts ? therapistCerts.get(therapistId) : null;
    const hasCert = requiredCert ? !!(certSet && certSet.has(requiredCert)) : true;

    const dateStr = s.done_at && !Number.isNaN(new Date(s.done_at).getTime())
      ? berlinHeute(new Date(s.done_at)) : null;

    // Preis + Zuzahlung zentral (billing/preise/resolver.js) — derselbe Aufruf,
    // den auch die Druckrouten benutzen. Vorher liefen beide Wege auseinander.
    const { preis_eur: einzelbetrag, zuzahlung_eur: zuzahlungProPos } = resolvePreis({
      bereich,
      code: z.code,
      datum: dateStr,
      verordnungsdatum: rx.ausstellungsdatum || null,
      abrechnungscode,
      abrechnung: true,
      blanko: rx.is_blanko,
    });

    return {
      positionsnummer: z.code === stored ? resolvedPos : positionsnummerFuer(bereich, z.code, abrechnungscode),
      datumLeistung: dateStr,
      anzahl: z.anzahl,
      einzelbetrag,
      zuzahlungProPos: zuz.freiAm(dateStr) ? 0 : zuzahlungProPos,
      therapistId,
      requiredCert,
      hasCert,
    };
  });

  // Bis 10.09.2026 fiel eine Verordnung OHNE erbrachte ("done") Sitzung hier
  // nicht durch, sondern bekam eine erfundene Sitzung untergeschoben: die
  // VERORDNETE Menge (`anzahl_einheiten`), datiert auf das Ausstellungsdatum
  // der Verordnung. Das ist die Rechnung für eine nicht erbrachte Leistung —
  // die Datei wäre technisch angenommen worden, das Geld wäre gekommen, und
  // erst eine spätere Prüfung hätte den Widerspruch gefunden (§ 263 StGB-
  // Risiko, gkv-302 Audit 10.09.2026). Gespiegelt vom podologischen Mapper
  // (mapVerordnungToDtaShape, oben), der für denselben Fall schon immer 422
  // wirft.
  if (sessions.length === 0) {
    const e = new Error(`Verordnung ${rx.id.slice(0, 8)}${rx.patient_name ? ` (${rx.patient_name})` : ''}: ` +
      (nichtAbrechenbar.length ? 'keine erbrachte Sitzung ist mit der Kasse abrechenbar (nach Ablauf der Verordnung oder über der zulässigen Menge).'
        : 'keine erbrachten Sitzungen dokumentiert. Es kann nur abgerechnet werden, was tatsächlich stattgefunden hat.'));
    e.status = 422; e.code = 'KEINE_ERBRACHTEN_SITZUNGEN'; throw e;
  }

  if (bereich === 'logo') haltBeiLogo({ rx, lead, sitzungen: doneSessions });
  // Gleiche Position, gleicher Tag, gleicher Preis in ein EHE (TA1 § 5.5.3.3). Nur Logopädie: Physio und Ergo unverändert.
  const ehe = bereich === 'logo' ? fasseGleicheZusammen(sessions, rx.diagnosegruppe) : sessions;

  return {
    patient: {
      kvnr:               lead?.versichertennummer || '',
      // Ersatzwert ist der 5-stellige '10000', nicht '1'. Das Feld ist n5
      // (SLLA.INV Feld 2), und `preflight.js` (P:01002) hat den einstelligen
      // Wert ohnehin immer angehalten — Absicht und Verhalten liefen
      // auseinander, der Rueckfall war nie ein Rueckfall.
      versichertenstatus: /^[1359]\d{4}$/.test(lead?.versichertenstatus || '') ? lead.versichertenstatus : '10000',
      nachname:           np.nachname,
      vorname:            np.vorname,
      geburtsdatum:       lead?.geburtsdatum || '',
      // Anschrift ist im NAD-Segment Kann-Feld (bei gefuellter KVNR), stand
      // aber in der DB laengst bereit und wurde bisher nur in die PDF-Wege
      // gereicht. Mitzugeben kostet nichts und hilft der Kasse beim Zuordnen.
      strasse:            lead?.street || '',
      plz:                lead?.plz || '',
      ort:                lead?.city || '',
      belegnummer:        buildBelegnummer(rx, lead?.patientennummer),
    },
    doctor: {
      lanr: rx.doctor_lanr || doctor?.lanr || '999999999',
      bsnr: rx.doctor_bsnr || doctor?.bsnr || '999999999',
    },
    verordnung: {
      unterbrechungen:           rx.unterbrechungen ?? [],
      ausstellungsdatum:        rx.ausstellungsdatum,
      icd10:                    icdOhneStrich(icdFuerListe(rx.icd10, rx.diagnosegruppe)),
      // Je Diagnose ein eigenes DIA-Segment (Anlage 1 TP5 V21, Kap. 5.5.3.3
      // S. 72). `prescriptions` fuehrt zwei ICD-Spalten; auch der
      // physiotherapeutische Weg kann beide tragen (Muster 13 laesst zwei
      // Diagnosen zu), deshalb steht die Liste hier genauso wie im
      // podologischen Mapper. Bindestrich am Ende entfernen (gkv-302 30.09.2026).
      icd10Liste:               [rx.icd10, rx.icd10_2].map(k => icdOhneStrich(icdFuerListe(k, rx.diagnosegruppe))).filter(Boolean),
      // Schritt 1.8 — Anlage 1 TP5 V21, Kap. 5.5.3.3 S. 72: "Ist im Feld
      // 'ICD-10-Code' kein ICD-10-Code eingetragen, ist der Diagnosetext
      // anzugeben." Bis zum 20.09.2026 fuellte diesen Wert NIEMAND
      // (`grep diagnosetext api-backend/billing/api/` → 0 Treffer), der
      // Builder haette also ein leeres Muss-Segment DIA' geschrieben — und
      // Pruefstufe 2 weist dafuer die GANZE Datei zurueck. Zusammen mit der
      // gelockerten Preflight-Regel (V:01015) ist das der Weg, auf dem eine
      // Verordnung OHNE ICD ueberhaupt erst abrechenbar wird.
      // Logopädie: nur ohne ICD (logoDiagnosetext).
      diagnosetext:             bereich === 'logo' ? logoDiagnosetext([rx.icd10, rx.icd10_2], rx.diagnose_freitext) : (rx.diagnose_freitext || '').trim(),
      // Suffix -a/-b/-c ist Leitsymptomatik, keine Diagnosegruppe. Im ZHE-Feld
      // sind nur 4 Stellen aus A-Z0-9 erlaubt, Sonderzeichen machen die Datei
      // ungültig (Anlage 1 TP5 V21). Gleiche Bereinigung wie im Podologie-Weg.
      // Wird heute nicht ausgelöst, die Stelle war aber bruchgefährdet.
      diagnosegruppe:           (rx.diagnosegruppe || '').replace(/-[abc]$/i, '') || '9999',
      verordnungsart:           verordnungsartFuer(rx),
      // ZHE Feld 7, Anlage 3 V21 §8.1.11 — '4' bei Entlassmanagement (bis 19.11.2026 nie gesetzt, gkv-302).
      verordnungsbesonderheiten: verordnungsbesonderheitFuer(rx),
      hausbesuch:               !!rx.hausbesuch,
      leitsymptomatik:          leitsymptomatikAlsBitmaske(rx.leitsymptomatik, {
                                  diagnosegruppe: rx.diagnosegruppe,
                                  patientenText:  rx.pat_leitsymptomatik,
                                }),
      patLeitsymptomatik:       rx.pat_leitsymptomatik || '',
      dringend:                 !!rx.is_dringend,
      heilmittelBereich:        heilmittelBereichFuer(sector),
      therapiefrequenz:         therapiefrequenzFuer(sector, therapiefrequenzAusText(rx.frequenz)),
      // O-101 (onprem/REGISTER.md, gkv-302-Review 14.09.2026): '0' bedeutete hier
      // "zuzahlungspflichtig" — Anlage 3 TP5 §8.1.3 sagt '0' = "keine gesetzliche
      // Zuzahlung" (ein eigener Rechtsbegriff), der Wert für den Normalfall ist '3'
      // = "Zuzahlungspflichtig". Alle Leser dieses Felds (unten Z. ~690,
      // dta/builder.js, dta/preflight.js, billing/utils/abrechnung-zeilen.js)
      // wurden im selben Commit auf '3' umgestellt.
      //
      // Seit 22.12.2026 (H1) je Leistungstag statt aus dem Kennzeichen am Ausstellungstag:
      // '4'/'5', wenn Befreiung oder Volljährigkeit während der Serie wechseln.
      zuzahlungskennzeichen:    zuz.kennzeichen,
      // Immer ausdrücklich: bei '5' nimmt der Builder ohne Angabe „keine Pauschale“ an — falsch,
      // wenn alle Leistungen erst nach dem Wechsel liegen.
      pauschaleFrei:            zuz.pauschaleFrei,
      kostentraegerIk:          rx.kostentraeger_ik,
      // Karten-IK: Pflicht (oben geprüft), KEIN Rückfall auf kostentraegerIk.
      krankenkasseIk:           rx.krankenkasse_ik,
      berichtAngefordert:       rx.bericht_angefordert,
      // ZHE Feld „Therapiebericht": builder.js liest DIESEN Schlüssel. Bis 26.10.2026 fehlte er,
      // das Kennzeichen ging nie mit (Anlage 1 TP5 V21 §5.5.3.3: bei Kreuz „1" zwingend) — gkv-302.
      therapieberichtAngefordert: !!rx.bericht_angefordert,
      berichtStatus:            rx.bericht_status,
    },
    tarif,
    sessions: ehe,
  };
}

// ---------- route ----------

// Zu welcher Datei gehört welche Kasse?
//
// Die Oberfläche darf mehrere Kostenträger auf einmal auswählen lassen, aber
// eine DTA-Datei gilt genau einer Datenannahmestelle × Kassenart (Anlage 1 TP5
// V21, Kap. 5.3.1). Damit die Praxis vor dem Klick sieht, wie viele Umschläge
// daraus werden, liefert diese Route je Kasse die Dateieinheit — dieselbe
// Auflösung, die der spätere Versand benutzt. Zwei verschiedene Antworten auf
// dieselbe Frage wären der Anfang des nächsten stillen Fehlers.
router.post('/abrechnung/annahmestellen', async (req, res) => {
  try {
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(kontoZugangSelect('sector')).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const tenantId = zugang.tenantId;
    let sector = profile.sector;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
      sector = op?.sector || sector;
    }
    sector = sector || 'physiotherapy';

    const iks = [...new Set((Array.isArray(req.body?.iks) ? req.body.iks : [])
      .map(s => String(s || '').trim()).filter(Boolean))];
    if (!iks.length) return res.status(400).json({ error: 'iks[] required' });
    if (iks.length > 200) return res.status(400).json({ error: 'zu viele IKs' });

    const eigenerAbrechnungscode = abrechnungscodeFuer(sector);
    const bereich = sector === 'podologie' ? 'podologie' : sector;

    const bundeslandVkg = await ladePraxisBundeslandVkg(tenantId);
    const ergebnis = {};
    for (const ik of iks) {
      const das = await ladeAnnahmestelle(supabase, {
        kostentraegerIk: ik, bereich, eigenerAbrechnungscode, bundeslandVkg,
      });
      ergebnis[ik] = das.ok
        ? {
            aufloesbar: true,
            davIk:     das.ik,
            davName:   das.name || '',
            kassenart: das.treffer.kassenart,
            // Dateieinheit. Kassen mit gleichem Schlüssel dürfen in eine Datei.
            dateieinheit: `${das.ik}|${das.treffer.kassenart || '?'}`,
            ueberSammelschluessel: das.treffer.stufe > 0,
          }
        : { aufloesbar: false, grund: das.grund };
    }
    return res.json({ ok: true, annahmestellen: ergebnis });
  } catch (e) {
    console.error('[abrechnung/annahmestellen]', e);
    return res.status(500).json({ error: e.message || 'Server error' });
  }
});

/**
 * Physio-Publikation v1 (Flag PHYSIO_PUBLIKATION_V1=1, Standard AUS).
 * Nummern + Kopf kommen aus abrechnung_idempotency_reserve, Abschluss atomar
 * aus abrechnung_physio_finalize. Wirft bei Fehlern (aeusserer catch mappt
 * status/code); loescht nie. Legacy-Weg bleibt unveraendert.
 */
async function physioPublikationV1Create({ req, res, userId, tenantId, profile, cert, kk, kostentraegerIk,
  dasIk, dasName, das, rxRows, therapistCerts, tenantSector, berichtUebersteuert, berichtGrund, ktWarnungen, alteBelege }) {
  const key = String(req.headers['idempotency-key'] || req.body?.idempotencyKey || '');
  const now = new Date();
  await haengeBefreiungenAn(supabase, tenantId, rxRows);
  const prescriptions = bildeVerordnungenAb(rxRows, r => mapPrescriptionToDtaShape(r, r.leads, r.aerzte, therapistCerts, tenantSector));
  // Sitzungs-IDs in derselben Reihenfolge wie die Mapper-Sitzungen (physioLeistungszeilen ist deterministisch).
  const sitzungsIds = rxRows.map((r, i) => {
    const done = (r.prescription_sessions || []).filter(s => s.status === 'done')
      .sort((a, b) => (a.done_at || '').localeCompare(b.done_at || ''));
    const ids = physioLeistungszeilen(r, done, fachbereichAusSektor(sektorDerVerordnung(r, tenantSector))).map(z => z.sessionId);
    if (ids.length !== prescriptions[i].sessions.length) {
      throw Object.assign(new Error('Sitzungszuordnung der Verordnung nicht eindeutig.'), { status: 422, code: 'PHYSIO_SITZUNGSZUORDNUNG' });
    }
    return ids;
  });
  const bericht = {};
  for (const r of rxRows) {
    if (r.bericht_angefordert && r.bericht_status !== 'erledigt' && berichtUebersteuert.has(r.id)) {
      bericht[r.id] = (typeof berichtGrund === 'string' && berichtGrund.trim()) ? berichtGrund.trim().slice(0, 500) : 'Ohne Angabe übersteuert';
    }
  }
  const payload = {
    vkz: '01', bereich: 'physio', kostentraeger_ik: kostentraegerIk, empfaenger_ik: dasIk,
    prescription_ids: rxRows.map(r => r.id).sort(),
    session_ids: [...new Set(sitzungsIds.flat())].sort(),
    ...(Object.keys(bericht).length ? { bericht_override: bericht } : {}),
  };
  const betriebsart = await ladeBetriebsart({ ownerId: tenantId, empfaengerIk: dasIk, cert, db: supabase });
  const { year, week } = isoWeek(now);
  const t = { totalBrutto: 0, totalZu: 0 };

  const erzeuge = async (rs) => {
    let dta;
    try {
      dta = buildDtaFile({
        absender:   { ik: cert.ik_nummer, name: profile.business_name || 'Praxis' },
        empfaenger: { ik: dasIk, name: dasName || kk.name },
        rechnung: {
          sammelRechnungsnummer: rs.rechnungsnummer, einzelRechnungsnummer: '0', datum: now,
          datennummer: rs.datenaustauschreferenz, rechnungsart: rechnungsartFuer({ absenderIk: cert.ik_nummer }),
        },
        prescriptions, kind: betriebsart, vkz: '01', transfernummer: rs.transfernummer,
        davIk: dasIk, kassenart: das.treffer?.kassenart || undefined,
        rechnungssteller: { name: profile.business_name || 'Praxis', telefon: profile.phone || '' },
      });
    } catch (e) {
      if (e.preflight) {
        throw Object.assign(new Error('Abrechnung enthält Fehler, die vom DMRZ abgelehnt würden.'),
          { status: 422, code: 'PREFLIGHT_FEHLER', preflight: e.preflight });
      }
      throw e;
    }
    const zeilen = zeilenAusDta({ abrechnungId: rs.abrechnungId, ownerId: tenantId, businessId: null,
      kostentraegerIk, dta, prescriptions, quellen: rxRows });
    const lines = zeilen.map(z => {
      const i = rxRows.findIndex(r => r.id === z.prescription_id);
      const leistungen = prescriptions[i].sessions.map((s, j) => ({
        session_id: sitzungsIds[i][j], datum: s.datumLeistung || null, positionsnummer: s.positionsnummer,
        anzahl: Number(s.anzahl) || 1, einzelbetrag_cents: Math.round((Number(s.einzelbetrag) || 0) * 100),
      }));
      const brutto = leistungen.reduce((a, l) => a + l.anzahl * l.einzelbetrag_cents, 0);
      const zu = Math.round(z.zuzahlung_eur * 100);
      t.totalBrutto += brutto; t.totalZu += zu;
      return {
        prescription_id: z.prescription_id, belegnummer: z.belegnummer, einzel_rechnungsnummer: z.einzel_rechnungsnummer,
        sort_order: z.sort_order, patient_name: z.patient_name, versichertennummer: z.versichertennummer,
        verordnungsdatum: z.verordnungsdatum, heilmittel_position: z.heilmittel_position,
        anzahl_einheiten: z.anzahl_einheiten, brutto_cents: brutto, zuzahlung_cents: zu, leistungen,
      };
    });
    if (!dta.auftragsdatei) {
      throw Object.assign(new Error('Auftragsdatei nicht erzeugt.'), { status: 422, code: 'PHYSIO_AUFTRAGSDATEI_FEHLT' });
    }
    const dtaBuf = Buffer.from(dta.content, 'latin1');
    const aufBuf = Buffer.from(dta.auftragsdatei, 'latin1');
    const praxis = {
      name: profile.business_name || 'Praxis',
      strasse: [profile.street, profile.house_number].filter(Boolean).join(' '),
      plz_ort: [profile.zip, profile.city].filter(Boolean).join(' ').trim(),
      telefon: profile.phone || '', ik: cert.ik_nummer,
    };
    const belege = rxRows.map((r, i) => {
      const np = nameParts(r.leads);
      const brutto = prescriptions[i].sessions.reduce((a, s) => a + Number(s.einzelbetrag) * Number(s.anzahl || 1), 0).toFixed(2);
      return { belegnummer: buildBelegnummer(r, r.leads?.patientennummer), patient_nachname: np.nachname,
        patient_vorname: np.vorname, verordnungsdatum: r.ausstellungsdatum, brutto };
    });
    const begleitHtml = await baueBegleitzettel({ dta, belege, kk, kostentraegerIk, now, praxis,
      sammelRechnungsnummer: rs.rechnungsnummer, bereich: tenantSector, eigenerAbrechnungscode: abrechnungscodeFuer(tenantSector) });
    const formatFehler = (fn) => (bytes) => {
      try { fn(bytes); } catch (e) {
        throw Object.assign(new Error('Gespeicherte Datei besteht die Formatprüfung nicht.'), { status: 422, code: 'PHYSIO_READBACK_FORMAT' });
      }
    };
    return {
      paket: { dateiname: dta.filename, dta_segment_count: dta.segmentCount, lines },
      dateien: [
        { role: 'dta', name: `${dta.filename}.dta`, bytes: dtaBuf, contentType: 'application/octet-stream',
          pruefeReadback: formatFehler(b => pruefeDatenstrom(b.toString('latin1'))) },
        { role: 'auftrag', name: `${dta.filename}.auf`, bytes: aufBuf, contentType: 'application/octet-stream',
          pruefeReadback: formatFehler(b => { if (b.length !== 348) throw new Error('Länge'); }) },
        { role: 'begleit', name: 'begleitzettel.html', bytes: Buffer.from(begleitHtml, 'utf8'), contentType: 'text/html',
          pruefeReadback: formatFehler(b => { if (!b.length) throw new Error('leer'); }) },
      ],
      antwort: { dateiname: dta.filename, sammelRechnungsnummer: rs.rechnungsnummer },
    };
  };
  const ladeKopfStand = async (abrechnungId) => {
    const { data, error } = await supabase.from('abrechnung')
      // Nur unter Flag aufgerufen: publication_* existiert erst mit Migration 0113.
      .select('updated_at, publication_generation, publication_package_sha256')
      .eq('id', abrechnungId).eq('owner_id', tenantId).single();
    return error ? null : data;
  };

  let lauf;
  try {
    lauf = await fuehrePhysioPublikationAus({ db: supabase, ownerId: tenantId, key, payload, erzeuge, ladeKopfStand });
  } catch (e) {
    if (e.preflight) return res.status(422).json({ error: e.message, preflight: e.preflight });
    throw e;
  }
  const erg = lauf.ergebnis;
  const warnungen = verordnungFestschreiben(betriebsart) ? await markiereNachgereicht(supabase, tenantId, alteBelege) : [];
  logAccess(supabase, {
    userId: userId || null, ownerId: tenantId, ip: req.ip, userAgent: req.headers['user-agent'],
    method: 'POST', path: req.path, resource: 'abrechnung', resourceId: erg.abrechnungId,
    action: 'create', statusCode: 200,
    metadata: { kostentraegerIk, prescription_count: rxRows.length, protokoll: 'physio-v1', replay: lauf.replay },
  });
  return res.json({
    ok: true, abrechnungId: erg.abrechnungId, replay: lauf.replay,
    prescriptionCount: erg.prescriptionCount ?? rxRows.length, zeilenGespeichert: erg.zeilenGespeichert,
    ...(lauf.replay ? { sammelRechnungsnummer: erg.rechnungsnummer }
      : { ...lauf.antwort, totalBrutto: +(t.totalBrutto / 100).toFixed(2), totalZu: +(t.totalZu / 100).toFixed(2) }),
    kostentraegerWarnungen: ktWarnungen, warnungen,
  });
}

/**
 * Den eigenen Entwurf verwerfen. Gelingt nur, solange er nachweislich nicht veröffentlicht ist (Versionsvergleich im Kopf).
 * @param {{ ownerId: string, abrechnungId: string, verzeichnis: string, pfade: Array<string | null | undefined>, grund: string }} p
 * @returns {Promise<boolean>}
 */
async function verwirfEntwurf({ ownerId, abrechnungId, verzeichnis, pfade, grund }) {
  try {
    const { data: vorher, error } = await supabase.from('abrechnung').select(ABRECHNUNG_VERSION_FELDER)
      .eq('id', abrechnungId).eq('owner_id', ownerId).maybeSingle();
    if (error) throw error;
    return (await bereinigeUnveroeffentlichtenEntwurf({
      db: supabase, vorher, pfade: /** @type {string[]} */ (pfade.filter(Boolean)), verzeichnis, grund,
    })).verworfen;
  } catch (e) { console.error('[abrechnung] Entwurf nicht verworfen:', grund, e?.code || e?.message); return false; }
}

/**
 * Verordnungen an die neue Abrechnung hängen, aber nur, wenn sie noch dort stehen, wo sie beim Lesen standen. Von zwei
 * gleichzeitigen Einreichungen gewinnt so genau eine; die andere gibt zurück, was sie schon hatte (SK0).
 * @param {{ ownerId: string, abrechnungId: string, rxRows: any[], patch: Record<string, any> }} p
 * @returns {Promise<boolean>}
 */
async function verknuepfeVerordnungen({ ownerId, abrechnungId, rxRows, patch }) {
  const bisher = [...new Set(rxRows.map(r => r.abrechnung_id).filter(Boolean))];
  const { data, error } = await supabase.from('prescriptions').update({ ...patch, abrechnung_id: abrechnungId })
    .in('id', rxRows.map(r => r.id)).eq('owner_id', ownerId)
    .or(`abrechnung_id.is.null${bisher.length ? `,abrechnung_id.in.(${bisher.join(',')})` : ''}`).select('id');
  if (!error && data?.length === rxRows.length) return true;
  console.error('[abrechnung] Verordnungen nicht verknüpft:', error?.code || `${data?.length} von ${rxRows.length}`);
  if (data?.length) await loeseVerknuepfung({ ownerId, abrechnungId, rxRows: rxRows.filter(r => data.some(d => d.id === r.id)) });
  return false;
}

/**
 * Gegenstück: Verordnungen samt Absetzungsbetrag auf den Stand vor der Einreichung zurück, nur soweit sie noch an ihr hängen.
 * @param {{ ownerId: string, abrechnungId: string, rxRows: any[] }} p @returns {Promise<boolean>} alle zurückgestellt
 */
async function loeseVerknuepfung({ ownerId, abrechnungId, rxRows }) {
  let ok = true;
  for (const r of rxRows) {
    const { error } = await supabase.from('prescriptions').update({
      abrechnung_id: r.abrechnung_id ?? null, abrechnung_status: r.abrechnung_status ?? null,
      absetzung_betrag: r.absetzung_betrag ?? null, status: r.status,
    }).eq('id', r.id).eq('owner_id', ownerId).eq('abrechnung_id', abrechnungId);
    if (error) { ok = false; console.error('[abrechnung] Verordnung nicht zurückgestellt:', r.id, error.code || error.message); }
  }
  return ok;
}

/**
 * Der Entwurf ist verworfen, aber nicht jede Verordnung ließ sich von ihm lösen. Eingereicht ist nichts; ein zweiter Versuch
 * scheitert, weil die Verordnung noch als abgerechnet gilt. Kein Weg der Oberfläche löst sie wieder (geprüft 24.12.2026).
 * @param {string} rechnungsnummer
 */
const haengenAmEntwurf = (rechnungsnummer) => ({
  code: 'VERORDNUNGEN_HAENGEN_AM_ENTWURF',
  error: `Die Abrechnung ${rechnungsnummer} konnte nicht gespeichert werden. Sie wurde verworfen und nicht eingereicht. `
    + 'Die Verordnungen hängen aber zum Teil noch an ihr und lassen sich deshalb nicht neu abrechnen. '
    + `Bitte den Support informieren und die Nummer ${rechnungsnummer} nennen.`,
});

/**
 * Der Kopf der Abrechnung ließ sich nicht schreiben. Ist der Entwurf nachweislich unveröffentlicht, wird er verworfen und die
 * Verordnungen stehen wieder wie vorher. Sonst bleibt alles stehen: die Datei könnte schon gelten. Deshalb auch die Reihenfolge:
 * erst verwerfen, dann lösen.
 * @param {{ ownerId: string, abrechnungId: string, rechnungsnummer: string, verzeichnis: string, pfade: Array<string | null | undefined>, rxRows: any[] }} p
 */
async function veroeffentlichungGescheitert(p) {
  const verworfen = await verwirfEntwurf({ ...p, grund: 'VEROEFFENTLICHUNG_FEHLGESCHLAGEN' });
  if (verworfen && !await loeseVerknuepfung(p)) return haengenAmEntwurf(p.rechnungsnummer);
  return verworfen
    ? { code: 'VEROEFFENTLICHUNG_FEHLGESCHLAGEN', error: 'Die Abrechnung konnte nicht gespeichert werden. Der Entwurf wurde verworfen und nicht eingereicht, die Verordnungen stehen wieder wie vorher. Bitte erneut versuchen.' }
    : { code: 'ABRECHNUNG_STATUS_UNKLAR', error: 'Status der Abrechnung unklar. Verordnungen und Dateien wurden beibehalten. Bitte den Status prüfen, bevor Sie erneut abrechnen.' };
}

/**
 * Die Datei liegt, aber keine Verordnung ließ sich verknüpfen: den eigenen, unveröffentlichten Entwurf verwerfen.
 * Nummern bleiben verbraucht und erklärbar (0033). Scheitert das Aufräumen, sagt die Meldung es.
 * @param {{ ownerId: string, abrechnungId: string, verzeichnis: string, pfade: Array<string | null | undefined> }} p
 */
async function verwirfOhneVerordnungen(p) {
  const verworfen = await verwirfEntwurf({ ...p, grund: 'VERORDNUNG_ANSPRUCH_KONFLIKT' });
  return {
    code: 'VERORDNUNG_ANSPRUCH_KONFLIKT',
    error: 'Die Verordnungen wurden inzwischen geändert (z. B. als extern abgerechnet markiert). '
      + (verworfen ? 'Der Entwurf wurde verworfen und nicht eingereicht.' : 'Bitte den angelegten Entwurf NICHT einreichen.')
      + ' Bitte die Liste neu laden.',
  };
}

router.post('/abrechnung/create', async (req, res) => {
  try {
    // ---- auth ----
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(kontoZugangSelect('business_name, phone, city, zip, street, house_number, sector'))
      .eq('id', u.user.id)
      .single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const tenantId = zugang.tenantId;

    // Praxis-Stammdaten hängen am Inhaber, nicht am druckenden Mitarbeiter.
    // Vorher wurde nur der Sector nachgeladen — Bankverbindung, Steuernummer
    // und Anschrift kamen aus dem (leeren) Mitarbeiterprofil.
    let praxisProfil = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase
        .from('profiles')
        .select(`business_name, phone, city, zip, street, house_number, ik_number, praxis_logo_url, invoice_footer_text, sector, ${PRAXIS_DRUCK_FELDER}`)
        .eq('id', tenantId).maybeSingle();
      if (op) praxisProfil = { ...profile, ...op };
    }
    const tenantSector = praxisProfil.sector || 'physiotherapy';

    // ---- input ----
    const { ownerId, kostentraegerIk, prescriptionIds, berichtIgnoriert, berichtGrund } = req.body || {};
    // Bewusst übersteuerte Therapiebericht-Hinweise (Rezept-IDs).
    const berichtUebersteuert = new Set(Array.isArray(berichtIgnoriert) ? berichtIgnoriert : []);
    if (!kostentraegerIk || !Array.isArray(prescriptionIds) || !prescriptionIds.length) {
      return res.status(400).json({ error: 'kostentraegerIk and prescriptionIds required' });
    }
    if (ownerId && ownerId !== tenantId) {
      return res.status(403).json({ error: 'ownerId mismatch' });
    }

    // ---- therapist cert / IK ----
    let { data: cert, error: certErr } = await supabase
      .from('terapeut_zertifikat')
      // `betriebsart` seit Migration 0028 — test | erprobung | echt (Schritt 1.7).
      // `zulassung_referenz`, `zulassung_datum` für Echtabrechnungs-Riegel (Migration 0031).
      .select('ik_nummer, cert_subject, cert_valid_to, betriebsart, zulassung_referenz, zulassung_datum')
      .eq('owner_id', tenantId)
      .maybeSingle();

    if (certErr && /column|does not exist|42703/i.test(String(certErr.message || certErr.code || ''))) {
      const fallback = await supabase
        .from('terapeut_zertifikat')
        .select('ik_nummer, cert_subject, cert_valid_to')
        .eq('owner_id', tenantId)
        .maybeSingle();
      cert = fallback.data;
    }

    // Fallback: profiles.ik_number (legacy DMRZ field).
    let ikAusProfil;
    if (!cert?.ik_nummer) {
      const { data: tenantProfile } = await supabase
        .from('profiles').select('ik_number').eq('id', tenantId).maybeSingle();
      ikAusProfil = tenantProfile?.ik_number;
      if (ikAusProfil) cert = { ik_nummer: ikAusProfil };
    }

    if (!cert?.ik_nummer) {
      return res.status(412).json({
        error: 'Kein Institutionskennzeichen (IK) hinterlegt. Bitte unter Einstellungen → Abrechnung Ihre 9-stellige IK eintragen.',
      });
    }

    // ---- Krankenkasse + Datenannahmestelle ----
    const { data: kk, error: kkErr } = await supabase
      .from('kostentraeger')
      .select('ik, name')
      .eq('ik', kostentraegerIk)
      .maybeSingle();
    if (kkErr || !kk) return res.status(400).json({ error: 'Krankenkasse unbekannt' });

    // Empfänger kommt aus `kostentraeger_annahmestellen`, nicht mehr aus
    // `kostentraeger.das_ik`. Die alte Spalte ist für alle echten Zeilen NULL;
    // der Empfänger fiel damit still auf die Kassen-IK selbst zurück — also auf
    // eine Adresse, die keine Datenannahmestelle ist.
    const ladeDas = async (sektor) => ladeAnnahmestelle(supabase, {
      kostentraegerIk,
      bereich:                sektor,
      eigenerAbrechnungscode: abrechnungscodeFuer(sektor),
      bundeslandVkg:          await ladePraxisBundeslandVkg(tenantId),
    });
    let das = await ladeDas(tenantSector);
    if (!das.ok) return annahmestelleFehlt(res, { ik: kostentraegerIk, name: kk.name });

    // ---- fetch therapist certificates ----
    const { data: certs } = await supabase
      .from('therapist_certificates')
      .select('profile_id, certificate')
      .eq('owner_id', tenantId);

    const therapistCerts = new Map();
    if (certs) {
      for (const c of certs) {
        if (!therapistCerts.has(c.profile_id)) {
          therapistCerts.set(c.profile_id, new Set());
        }
        therapistCerts.get(c.profile_id).add(c.certificate);
      }
    }

    // ---- fetch prescriptions joined with patient & doctor & sessions & bookings & services ----
    // Entlassmerkmal (Migration 0112): Spalten nur lesen, wenn sie live existieren (42703 -> ohne).
    const ladeRx = (mitEntlass) => supabase
      .from('prescriptions')
      .select(`
        id, owner_id, patient_id, arzt_id, business_id, kostentraeger_ik, krankenkasse_ik,${mitEntlass ? ' entlassmanagement, entlassungsdatum,' : ''}
        verordnungsnummer, belegnummer,
        ausstellungsdatum, behandlungsbeginn, icd10, icd10_2, diagnose_freitext, diagnosegruppe,
        heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, frequenz,
        is_dringend, hausbesuch, is_blanko, is_lhb_bvb, rezept_typ,
        hausbesuch_ort, doppelbehandlung, ergaenzendes_heilmittel, ergaenzend_position, ergaenzend_einheiten, vorrangig_einheiten, unterschrift_vorhanden,
        doctor_lanr, doctor_bsnr, leitsymptomatik, pat_leitsymptomatik,
        zuzahlung_eur, zuzahlung_befreit,
        status, abrechnung_status, abrechnung_id, absetzung_betrag, extern_abgerechnet_am, therapie_bereich, rezeptart,
        bericht_angefordert,
        bericht_status,
        leads:patient_id (first_name, last_name, geburtsdatum, versichertennummer, versichertenstatus, krankenkasse, patientennummer, street, plz, city),
        aerzte:arzt_id   (lanr, bsnr, arzt_name),
        prescription_sessions (
          id, session_number, status, done_at, heilmittel_index, ergaenzend_erbracht,
          bookings:booking_id (
            id, user_id, service_id, hausbesuch, is_group, group_parent_id,
            services:service_id (id, required_certificate)
          )
        )
      `)
      .eq('owner_id', tenantId)
      .in('id', prescriptionIds);
    let { data: rxRows, error: rxErr } = await ladeRx(true);
    if (rxErr?.code === '42703') ({ data: rxRows, error: rxErr } = await ladeRx(false));

    if (rxErr) return res.status(500).json({ error: rxErr.message });
    if (!rxRows || rxRows.length !== prescriptionIds.length) {
      return res.status(400).json({ error: 'Einige Rezepte wurden nicht gefunden oder gehören nicht zu Ihnen.' });
    }
    if (profile.role !== 'owner' && await ohneRechtAnAllenPraxen(res, { userId: u.user.id, role: profile.role, tenantId, token }, rxRows)) return;
    if (rxRows.some(r => r.status === 'parsed')) {
      return res.status(409).json({ code: 'VERORDNUNG_ENTWURF', error: 'Entwürfe können nicht abgerechnet werden. Bitte Verordnung ergänzen, erneut prüfen und speichern.' });
    }
    const externKonflikt = externAbgerechnetKonflikt(rxRows);
    if (externKonflikt) return res.status(409).json(externKonflikt);
    const { sperre, alteBelege } = await pruefeErneuteEinreichung(supabase, { ownerId: tenantId, verordnungen: rxRows });
    if (sperre) return res.status(sperre.status).json(sperre);
    // Abrechnungscode und Annahmestelle folgen den Verordnungen, nicht der Praxis (Praxis mit zwei
    // Fachbereichen). Podologische Zeilen weist die Schleife unten mit eigener Meldung ab.
    const rechnungsSektor = gemeinsamerSektor(rxRows.filter(r => r.therapie_bereich !== 'podo'), tenantSector);
    diagnosetextNurLogo(rxRows, rechnungsSektor);
    if (rechnungsSektor !== tenantSector) {
      das = await ladeDas(rechnungsSektor);
      if (!das.ok) return annahmestelleFehlt(res, { ik: kostentraegerIk, name: kk.name });
    }
    const dasIk   = das.ik;
    const dasName = das.name || kk.name;
    // Die Physio-Reservierung braucht die Zertifikatzeile. Entwürfe bleiben schreibfrei.
    if (ikAusProfil) {
      await supabase.from('terapeut_zertifikat').upsert({
        owner_id: tenantId, ik_nummer: ikAusProfil,
      }, { onConflict: 'owner_id' });
    }
    // gkv-302, 30.09.2026 B1: Kostenträger-IK bei DTA-Erzeugung frisch aus Karten-IK ableiten
    const altKtMap = new Map(rxRows.map(r => [r.id, r.kostentraeger_ik]));
    const { warnungen: ktWarnungen } = await kostentraegerFrischAbleiten(supabase, rxRows);
    // Auflage 1: frische IK zurückschreiben (nur 'bereit' + ohne Belegnummer),
    // sonst bleibt die Arbeitsliste beim alten Wert und der 409 unauflösbar.
    const ktZurueck = new Set(await kostentraegerIkZurueckschreiben(supabase, rxRows, ktWarnungen, tenantId));

    for (const r of rxRows) {
      // Seit der Zusammenlegung der Verordnungstöpfe (04.09.2026) stehen
      // podologische Zeilen in derselben Tabelle. Dieser Weg baut mit
      // `mapPrescriptionToDtaShape()` — dem PHYSIO-Mapper, physiotherapeutische
      // Positionsnummern statt podologischer 78xxx-HPNR. Podologie gehört
      // ausschliesslich über /abrechnung/create-podologie.
      if (r.therapie_bereich === 'podo') {
        return res.status(400).json({
          error: `Rezept ${r.id.slice(0,8)} ist eine podologische Verordnung — bitte über die Podologie-Abrechnung einreichen.`,
        });
      }
      // KHS M2 (gkv-302): Privat/Selbstzahler/BG nie in die Kassendatei — bisher hielt nur die zufällige IK-Gleichheit sie heraus.
      const artMeldung = nichtGkvAbrechenbarMeldung(r);
      if (artMeldung) return res.status(422).json({ error: artMeldung });
      if (r.kostentraeger_ik !== kostentraegerIk) {
        const alt = altKtMap.get(r.id);
        if (alt && alt !== r.kostentraeger_ik) {
          return res.status(409).json(kostentraegerGeaendertAntwort(r.id, alt, r.kostentraeger_ik, ktZurueck.has(r.id)));
        }
        return res.status(400).json({ error: `Rezept ${r.id.slice(0,8)} gehört zu einer anderen Krankenkasse.` });
      }
      // Physio-Publikation v1 (Flag): Replay mit gleichem Idempotency-Key trifft Rezepte, die nicht mehr 'bereit' sind;
      // der Dauerclaim in abrechnung_idempotency_reserve/finalize schuetzt dann statt dieser Vorpruefung.
      if (r.abrechnung_status && r.abrechnung_status !== 'bereit'
        && !(physioPublikationAktiv() && ['physiotherapy', 'physiotherapie', 'physio'].includes(String(rechnungsSektor).toLowerCase()))) {
        return res.status(409).json({ error: `Rezept ${r.id.slice(0,8)} ist bereits in einer Abrechnung (${r.abrechnung_status}).` });
      }
      // Therapiebericht: Hinweis, kein Riegel. Das Kreuz auf der Verordnung sagt
      // nur, dass der Verordner einen Bericht wollte — sehr oft ist es schlicht
      // stehen geblieben (HeilM-RL § 16 Abs. 7: der Verordner „kann" anfordern;
      // Podologie §125 Anlage 3 d): fehlt das Kreuz, ist der Bericht nicht
      // erforderlich). Übersteuern darf die Praxis, aber bewusst und nachweisbar.
      //
      // ⚠️ Das ZHE-Kennzeichen „Therapiebericht angefordert" bleibt davon
      // unberührt und geht weiterhin als „1" in die DTA (Anlage 1 TP5 V21
      // §5.5.3.3 S. 70). Es trägt das Kreuz der Verordnung, nicht die Frage, ob
      // ein Bericht geschrieben wurde. Würde es hier mitgelöscht, widerspräche
      // die Datei dem Urbeleg — genau der Fall, den die Kasse nach §7.4.3 absetzt.
      if (r.bericht_angefordert && r.bericht_status !== 'erledigt' && !berichtUebersteuert.has(r.id)) {
        return res.status(400).json({
          error: `Abrechnung blockiert: Das Rezept ${r.id.slice(0,8)} erfordert einen ausgefüllten Therapiebericht, der noch nicht 'erledigt' ist.`,
          code: 'THERAPIEBERICHT_FEHLT',
          prescriptionId: r.id,
        });
      }
    }

    // Physio-Publikation v1: nur mit Flag UND Physio-Sektor; sonst Legacy unveraendert.
    if (physioPublikationAktiv() && ['physiotherapy', 'physiotherapie', 'physio'].includes(String(rechnungsSektor).toLowerCase())) {
      return await physioPublikationV1Create({
        req, res, userId: u.user.id, tenantId, profile, cert, kk, kostentraegerIk, dasIk, dasName, das, rxRows,
        therapistCerts, tenantSector: rechnungsSektor, berichtUebersteuert, berichtGrund, ktWarnungen, alteBelege,
      });
    }

    // ---- map prescriptions ---- (vor der Nummernvergabe: ein 422 darf keine Nummer verbrauchen)
    await haengeBefreiungenAn(supabase, tenantId, rxRows);
    const hbDoppelt = await hausbesuchKonflikteErgo(supabase, { rxRows, tenantId, sektor: rechnungsSektor });
    const prescriptions = bildeVerordnungenAb(rxRows, r => mapPrescriptionToDtaShape(r, r.leads, r.aerzte, therapistCerts, rechnungsSektor), hbDoppelt);

    // ---- numbering ----
    const now = new Date();
    const { year, week } = isoWeek(now);

    // Schritt 1.2: zwei dauerhafte Zaehler aus der Datenbank statt COUNT(*).
    // Hier stand bis 20.09.2026 `(weekCount || 0) + 1` ueber `created_at >=
    // 1. Januar` — je Konto statt je IK-Paar, mit Jahresruecksetzung und
    // rueckgaengig durch jedes DELETE.
    const { datennummer, transfernummer } = await vergebeNummern({
      ownerId: tenantId, absenderIk: cert.ik_nummer, empfaengerIk: dasIk,
    });
    const sammelRechnungsnummer = buildSammelRechnungsnummer(year, week, datennummer);
    // Schritt 1.7 (20.09.2026): Betriebsart je Paar (Inhaber x Datenannahmestelle).
    // Ausnahme in betriebsart_empfaenger hat Vorrang vor dem Vorgabewert aus terapeut_zertifikat.
    const betriebsart = await ladeBetriebsart({ ownerId: tenantId, empfaengerIk: dasIk, cert, db: supabase });

    // ---- build DTA (preflight runs first; rejects file if DMRZ would reject) ----
    let dta;
    try {
      dta = buildDtaFile({
        absender:   { ik: cert.ik_nummer, name: profile.business_name || 'Praxis' },
        empfaenger: { ik: dasIk,          name: dasName || kk.name },
        rechnung: {
          sammelRechnungsnummer,
          einzelRechnungsnummer: '0',
          datum: now,
          datennummer,
          rechnungsart: rechnungsartFuer({ absenderIk: cert.ik_nummer }),
        },
        prescriptions,
        // Schritt 1.7: nicht mehr hart 'test'. Die Betriebsart steht je Praxis
        // in `terapeut_zertifikat` und wird vom Inhaber umgestellt; 'echt'
        // setzt die nachgewiesene Zulassung voraus (CHECK in Migration 0028).
        kind: betriebsart,
        vkz: '01',
        transfernummer,
        // Schritt 1.9 (a): Dateieinheit-Pruefung (Kap. 5.3.1) war wirkungslos,
        // weil der Builder diese beiden Werte nie bekam. Eine Datei gilt genau
        // EINER Datenannahmestelle und EINER Kassenart — kommt ein Gemisch
        // herein, weist Pruefstufe 1 die GANZE Datei zurueck.
        davIk:     dasIk,
        kassenart: das.treffer?.kassenart || undefined,
        rechnungssteller: {
          name:    profile.business_name || 'Praxis',
          telefon: profile.phone || '',
        },
      });
    } catch (e) {
      // GoBD-Erklärbarkeit: verworfene Nummer festhalten, bevor der Fehler weitergereicht wird
      await verworfeneNummerFesthalten({
        db: supabase,
        ownerId: tenantId,
        kostentraegerIk,
        sammelRechnungsnummer,
        datennummer,
        transfernummer,
        empfaengerIk: dasIk,
        error: e,
      });
      if (e.preflight) {
        return res.status(422).json({
          error: 'Abrechnung enthält Fehler, die vom DMRZ abgelehnt würden.',
          preflight: e.preflight,
        });
      }
      throw e;
    }

    // ---- compute totals ----
    let totalBrutto = 0, totalZu = 0;
    for (const p of prescriptions) {
      const { brutto, zuzahlung } = betraegeFuerVerordnung(p);
      totalBrutto += brutto;
      totalZu     += zuzahlung;
    }
    totalBrutto = +totalBrutto.toFixed(2);
    totalZu     = +totalZu.toFixed(2);

    // ---- insert abrechnung row ----
    const abrechnungInsert = {
      owner_id:           tenantId,
      kostentraeger_ik:   kostentraegerIk,
      dateiname:          dta.filename,
      rechnungsnummer:    sammelRechnungsnummer,
      total_eur:          totalBrutto,
      zuzahlung_total:    totalZu,
      status:             'erstellt',
      dta_file_size:      dta.byteLength,
      dta_segment_count:  dta.segmentCount,
      prescription_count: prescriptions.length,
      // Schritte 1.2 / 1.7: festhalten, WAS vergeben wurde und unter welcher
      // Betriebsart. Beides ist danach unveraenderlich — die Einstellung kann
      // sich aendern, die abgegebene Datei nicht.
      datenaustauschreferenz: datennummer,
      transfernummer:         dta.transfernummer,
      empfaenger_ik:          dasIk,
      betriebsart,
    };
    const { data: ab, error: abErr } = await supabase
      .from('abrechnung')
      .insert(abrechnungInsert)
      .select('id, business_id')
      .single();
    if (abErr) return res.status(500).json({ error: 'abrechnung insert failed: ' + abErr.message });

    // ---- Nachweis der bewussten Übersteuerung (GoBD) ----
    // Wer hat wann bei welchem Rezept trotz fehlendem Therapiebericht
    // abgerechnet. Erst hier, nicht schon bei der Prüfung: protokolliert wird
    // die Entscheidung, die tatsächlich zu einer Abrechnung geführt hat.
    // Gleiche Ablage wie die Rezeptprüfung (server.js → /rezept/confirm),
    // damit es EINEN Prüfpfad für Übersteuerungen gibt.
    const uebersteuert = rxRows.filter(r =>
      r.bericht_angefordert && r.bericht_status !== 'erledigt' && berichtUebersteuert.has(r.id));
    if (uebersteuert.length) {
      const { error: protErr } = await supabase.from('prescription_validations').insert(
        uebersteuert.map(r => ({
          prescription_id:  r.id,
          engine:           'abrechnung-freigabe',
          input_snapshot:   { bericht_angefordert: r.bericht_angefordert, bericht_status: r.bericht_status },
          result:           { abrechnung_id: ab.id, kostentraeger_ik: kostentraegerIk },
          ok:               false,
          warnings_count:   0,
          blockers_count:   1,
          proceeded_anyway: true,
          overridden_rules: ['THERAPIEBERICHT_FEHLT'],
          proceed_reason:   (typeof berichtGrund === 'string' && berichtGrund.trim())
                              ? berichtGrund.trim().slice(0, 500)
                              : 'Ohne Angabe übersteuert',
          validated_by:     u.user.id,
        }))
      );
      // Der Nachweis darf die Abrechnung nicht scheitern lassen — aber er darf
      // auch nicht lautlos verschwinden.
      if (protErr) console.error('[abrechnung/create] Freigabe-Protokoll fehlgeschlagen', protErr);
    }

    // ---- upload DTA + Begleitzettel ----
    const datePath = `${year}/${String(now.getMonth()+1).padStart(2,'0')}`;
    const dtaPath  = `${tenantId}/${datePath}/${ab.id}/${dta.filename}.dta`;

    const dtaBuffer = Buffer.from(dta.content, 'latin1');
    const upDta = await supabase.storage.from('abrechnungen').upload(dtaPath, dtaBuffer, {
      contentType: 'application/octet-stream', upsert: true,
    });
    if (upDta.error) {
      // best-effort cleanup
      await supabase.from('abrechnung').delete().eq('id', ab.id);
      return res.status(500).json({ error: 'Storage upload failed: ' + upDta.error.message });
    }

    // Schritt 1.1 — die Auftragsdatei gehoert danebem, sonst weist Pruefstufe 1
    // ab, ohne die Nutzdatei ueberhaupt zu lesen (Anhang 2 Kap. 9 § 3.1).
    const auftrag = await speichereAuftragsdatei({
      dta, verzeichnis: `${tenantId}/${datePath}/${ab.id}`,
    });

    const belege = rxRows.map((r, i) => {
      const np = nameParts(r.leads);
      // Nicht erneut über resolvePreis(ausstellungsdatum) rechnen — das würde
      // (a) die verordnete statt der erbrachten Menge nehmen (r.anzahl_einheiten
      // statt der tatsächlich "done" Sitzungen) und (b) bei einem Fenster-
      // wechsel während der Serie einen anderen Betrag ergeben als die DTA, die
      // pro Sitzung an ihrem eigenen Leistungsdatum auflöst. `prescriptions[i]`
      // (oben aus mapPrescriptionToDtaShape) hat genau diese Summe schon —
      // derselbe Aufbau wie im podologischen Zweig weiter unten (O-97, 13.09.2026).
      const brutto = prescriptions[i].sessions
        .reduce((a, s) => a + Number(s.einzelbetrag) * Number(s.anzahl || 1), 0)
        .toFixed(2);
      return {
        // Dieselbe Ableitung wie im DTA-Weg (mapPrescriptionToDtaShape) und
        // dieselbe Reihenfolge — `belege` und die Datei entstehen beide aus
        // rxRows. Die Urbelege sind in genau dieser Reihenfolge zu liefern
        // (Richtlinien-Text 20.11.2006 § 4 Abs. 2).
        belegnummer:        buildBelegnummer(r, r.leads?.patientennummer),
        patient_nachname:   np.nachname,
        patient_vorname:    np.vorname,
        verordnungsdatum:   r.ausstellungsdatum,
        brutto,
      };
    });

    const begleitHtml = await baueBegleitzettel({
      dta, belege, kk, kostentraegerIk, now,
      praxis: {
        name:     profile.business_name || 'Praxis',
        strasse:  [profile.street, profile.house_number].filter(Boolean).join(' '),
        plz_ort:  [profile.zip, profile.city].filter(Boolean).join(' ').trim(),
        telefon:  profile.phone || '',
        ik:       cert.ik_nummer,
      },
      sammelRechnungsnummer,
      bereich:                rechnungsSektor,
      eigenerAbrechnungscode: abrechnungscodeFuer(rechnungsSektor),
    });

    const begleitPath = `${tenantId}/${datePath}/${ab.id}/begleitzettel.html`;
    const upBeg = await supabase.storage.from('abrechnungen').upload(begleitPath, Buffer.from(begleitHtml, 'utf8'), {
      contentType: 'text/html', upsert: true,
    });
    if (upBeg.error) console.warn('[abrechnung] begleitzettel upload failed:', upBeg.error.message);

    // ---- Verordnungen verknüpfen, DANN veröffentlichen ----
    // Ein UPDATE für alle: scheitert eine Zeile (z. B. CHECK „extern abgerechnet“, 0181), ist keine verknüpft. Bis
    // 14.12.2026 stand das nach der Veröffentlichung und der Fehler nur im Log — die Datei blieb ohne Verordnungen
    // stehen, dieselben Verordnungen blieben offen (guvenlik + onprem: Doppelabrechnung).
    const entwurf = {
      ownerId: tenantId, abrechnungId: ab.id, rechnungsnummer: sammelRechnungsnummer, verzeichnis: `${tenantId}/${datePath}/${ab.id}`,
      pfade: [dtaPath, auftrag.pfad, upBeg.error ? null : begleitPath], rxRows,
    };
    if (!await verknuepfeVerordnungen({ ...entwurf, patch: { abrechnung_status: 'in_abrechnung', status: 'billed' } })) {
      return res.status(409).json(await verwirfOhneVerordnungen(entwurf));
    }

    const { error: kopfErr } = await supabase.from('abrechnung').update({
      storage_path:       dtaPath,
      begleitzettel_path: upBeg.error ? null : begleitPath,
      auftragsdatei_path:   auftrag.pfad,
      auftragsdatei_size:   auftrag.groesse,
      auftragsdatei_sha256: auftrag.sha256,
      dta_sha256:           sha256Hex(dtaBuffer),   // Ö1
    }).eq('id', ab.id);
    if (kopfErr) return res.status(500).json(await veroeffentlichungGescheitert(entwurf));
    await registriereVeroeffentlicht({
      db: supabase, ownerId: tenantId, abrechnungId: ab.id,
      dateien: [
        { pfad: dtaPath, role: 'dta', sha256: sha256Hex(dtaBuffer) },
        { pfad: auftrag.pfad, role: 'auftrag', sha256: auftrag.sha256 },
        { pfad: upBeg.error ? null : begleitPath, role: 'begleit', sha256: sha256Hex(Buffer.from(begleitHtml, 'utf8')) },
      ],
    });

    // Belegnummer einfrieren. Ab hier liegt sie bei der Kasse und darf sich nie
    // wieder aendern (Anlage 1 TP5 V21, Kap. 7.3) — sonst laesst sich eine
    // spaetere Rueckmeldung (ZAA) oder eine Korrekturrechnung nicht mehr
    // zuordnen. Nur setzen, wenn die Zeile noch keine hat.
    const belegnummerOffen = await schreibeBelegnummernFest(supabase, tenantId, rxRows.flatMap((r, i) =>
      (r.belegnummer ? [] : [{ id: r.id, felder: { belegnummer: prescriptions[i].patient.belegnummer } }])));

    // ---- Zeilen einfrieren (abrechnung_zeile) ----
    // LETZTER Schritt, nach allen Ruecknahmepunkten. Was hier steht, gilt zehn
    // Jahre lang als „das ist rausgegangen"; ein Fehlschlag darf die schon
    // hochgeladene und verlinkte Datei deshalb NICHT mehr zuruecknehmen —
    // eine Datei ohne Zeilenliste ist unangenehm, eine zurueckgezogene Datei
    // nach erfolgreicher Einreichung waere ein Einnahmeverlust.
    // `business_id` kommt vom Kopfsatz, nicht aus dem Profil: `profiles` hat
    // gar keine solche Spalte, und die Zeile gehoert zur selben Filiale wie
    // ihre Datei. Heute ist der Wert NULL, weil auch der Kopfsatz keinen setzt.
    const zeilen = zeilenAusDta({
      abrechnungId: ab.id, ownerId: tenantId, businessId: ab.business_id || null,
      kostentraegerIk, dta, prescriptions, quellen: rxRows,
    });
    let zeilenGespeichert = zeilen.length;
    if (zeilen.length) {
      const { error: zErr } = await supabase.from('abrechnung_zeile').insert(zeilen);
      if (zErr) { zeilenGespeichert = 0; console.error('[abrechnung/create] abrechnung_zeile insert fehlgeschlagen', zErr); }
    }
    const warnungen = [
      ...belegnummerWarnung(belegnummerOffen, rxRows.length, zeilenGespeichert > 0),
      ...(verordnungFestschreiben(betriebsart) ? await markiereNachgereicht(supabase, tenantId, alteBelege) : []),
    ];

    logAccess(supabase, {
      userId: req.userId || null, ownerId: tenantId, ip: req.ip,
      userAgent: req.headers['user-agent'],
      method: 'POST', path: req.path, resource: 'abrechnung', resourceId: ab.id,
      action: 'create', statusCode: 200,
      metadata: {
        kostentraegerIk,
        prescription_count: prescriptions.length,
        dateiname: dta.filename,
        kostentraeger_neu: ktWarnungen.length,
      },
    });

    return res.json({
      ok: true,
      abrechnungId: ab.id,
      dateiname: dta.filename,
      sammelRechnungsnummer,
      prescriptionCount: prescriptions.length,
      totalBrutto, totalZu,
      storagePath: dtaPath,
      begleitzettelPath: upBeg.error ? null : begleitPath,
      ...(upBeg.error ? { begleitzettelFehler: BEGLEITZETTEL_FEHLER } : {}),
      zeilenGespeichert,
      kostentraegerWarnungen: ktWarnungen,
      warnungen,
    });
  } catch (e) {
    console.error('[abrechnung/create]', fehlerFuersLog(e));
    // Wie /abrechnung/create-podologie (Zeile ~3017): `mapPrescriptionToDtaShape()`
    // wirft mit `e.status` (422 z.B. bei fehlendem Patientenbezug oder fehlender
    // Heilmittelposition) — bis 10.09.2026 stand hier hart `500`, das hat den
    // Status verschluckt und jeden fachlichen Fehler wie einen Serverfehler aussehen lassen.
    return res.status(e.status || 500).json({ error: e.message || 'Server error', ...(e.code ? { code: e.code } : {}), ...(e.prescriptionId ? { prescriptionId: e.prescriptionId } : {}) });
  }
});

/**
 * Anmeldung + Mandant + ROLLE für die Einreichungswege.
 *
 * § 302-Echtbetrieb, Schritt 1.11/Ö3 (guvenlik 20.09.2026): `dta-bytes` und
 * `upload-signed` lösten einen Angestellten bisher auf den Mandanten seines
 * Inhabers auf und liessen ihn durch — es gab keine Rollentrennung. Eine Datei
 * an die Kasse zu geben ist aber eine INHABER-Entscheidung: darin stehen
 * Rechnungsbeträge, sie wird mit dem persönlichen Zertifikat des Inhabers
 * signiert, und die Haftung für den Inhalt liegt bei ihm.
 *
 * ⚠️ Das ist keine Datenschutz-, sondern eine Verantwortungsgrenze: ein
 *    Angestellter darf dieselben Behandlungen längst sehen. Deshalb 403 mit
 *    verständlichem Text statt eines stillen Filters.
 */
async function nurInhaber(req, res) {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
  if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return null; }
  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  if (uErr || !u?.user) { authFehlerAntwort(res, uErr); return null; }

  const { data: profile, error: pErr } = await supabase
    .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).maybeSingle();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }

  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }

  if (zugang.role !== 'owner') {
    res.status(403).json({
      error: 'Das Einreichen einer §302-Abrechnung ist dem Inhaber vorbehalten. '
           + 'Bitte lassen Sie die Datei von der Praxisinhaberin/dem Praxisinhaber signieren und übermitteln.',
      code: 'NUR_INHABER',
    });
    return null;
  }
  return { userId: u.user.id, tenantId: zugang.tenantId };
}

// § 302-Datenstand (Kostenträger-Stand O-118, ITSG-Ablauf O-120, Empfängerliste O-116/O-132,
// Datenaustauschzähler read-only O-123) — nur für Inhaber, strikt lesend.
router.get('/abrechnung/stand', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);
    if (!wer) return;
    const stand = await sammleAbrechnungStand({ supabase, tenantId: wer.tenantId });
    return res.json(stand);
  } catch (err) {
    console.error('[abrechnung/stand]', err?.message || err);
    return res.status(500).json({ error: '§302-Status konnte nicht geladen werden.' });
  }
});

// Fetch unsigned DTA bytes so the browser can PKCS#7-sign them locally.
router.get('/abrechnung/:id/dta-bytes', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);
    if (!wer) return;                       // Antwort ist schon raus (401/403)
    const { tenantId } = wer;

    const { data: ab, error } = await supabase
      .from('abrechnung')
      .select('id, owner_id, status, updated_at, dateiname, storage_path, kostentraeger_ik, empfaenger_ik, created_at, signed_storage_path, signed_sha256, dta_sha256')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error || !ab) return res.status(404).json({ error: 'Abrechnung nicht gefunden' });
    if (ab.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    // Zum Signieren: Endstatus FRUEH melden (vor Zertifikatswahl und PIN), nicht erst beim Hochladen.
    if (req.query?.zweck === 'signieren' && !['erstellt', 'heruntergeladen'].includes(ab.status)) {
      return res.status(409).json({ error: 'Diese Abrechnung hat bereits den Status „' + ab.status + '“ und kann nicht mehr signiert werden. Bitte eine neue Abrechnung erstellen.', code: 'ABRECHNUNG_STATUS_GESPERRT' });
    }

    // Stichtag-Prüfung am Übermittlungstag (§ 302, Quartalswechsel)
    let stichtagPruefung = null;
    try {
      const { bereich, eigenerAbrechnungscode } = await bereichFuerAbrechnung(supabase, ab, { tenantId });
      stichtagPruefung = await pruefeEmpfaenger(supabase, ab, { bereich, eigenerAbrechnungscode });
    } catch (stichtagErr) {
      console.error('[abrechnung/dta-bytes] Stichtag-Prüfung fehlgeschlagen (wird toleriert):', stichtagErr);
    }

    if (stichtagPruefung?.blockiert) {
      const ersterBlock = stichtagPruefung.meldungen.find(m => m.stufe === 'block');
      return res.status(409).json({
        error: ersterBlock?.text || 'Abrechnung am heutigen Stichtag nicht übermittelbar.',
        code: ersterBlock?.code || 'STICHTAG_BLOCKIERT',
        meldungen: stichtagPruefung.meldungen,
      });
    }

    const buf = await ladeDtaOriginalbytes({ db: supabase, abrechnung: ab });

    const warnungen = (stichtagPruefung?.meldungen || []).filter(m => m.stufe === 'warnung');
    if (warnungen.length > 0) {
      res.setHeader('X-Praxura-Stichtag-Warnung', warnungen.map(w => w.code).join(', '));
    }

    return res.json({
      ok: true,
      dateiname: ab.dateiname,
      version: ab.updated_at,   // Stand der Abrechnung beim Laden — upload-signed lehnt eine veraltete Ansicht mit 409 ab
      contentBase64: buf.toString('base64'),
    });
  } catch (e) {
    console.error('[abrechnung/dta-bytes]', e);
    return res.status(e.status || 500).json({
      error: e.message || 'Download fehlgeschlagen',
      ...(e.code ? { code: e.code } : {}),
    });
  }
});

// M1.16: Versionshistorie der Abrechnungsdateien (nur Registry-IDs, keine Pfade).
router.get('/abrechnung/:id/artefakte', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);
    if (!wer) return;
    const erg = await listeArtefaktVersionen({ db: supabase, ownerId: wer.tenantId, abrechnungId: req.params.id });
    return res.json({ ok: true, ...erg });
  } catch (e) {
    console.error('[abrechnung/artefakte]', e);
    return res.status(e.status || 500).json({ error: e.message || 'Fehler', ...(e.code ? { code: e.code } : {}) });
  }
});

// M1.16(a): gescheiterte Ausmusterung der unsignierten DTA wiederholen (nur bereits beanspruchte Versionen).
router.post('/abrechnung/:id/artefakte/:versionId/ausmustern-wiederholen', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);
    if (!wer) return;
    const erg = await wiederholeAusmusterung({ db: supabase, ownerId: wer.tenantId, abrechnungId: req.params.id, versionId: req.params.versionId });
    if (erg.ok) return res.json({ ok: true });
    const status = erg.grund === 'nicht_gefunden' ? 404 : (erg.grund === 'nicht_wiederholbar' ? 409 : 500);
    return res.status(status).json({ error: status === 404 ? 'Dateiversion nicht gefunden' : (status === 409 ? 'Diese Version ist nicht zur Wiederholung vorgesehen.' : 'Ausmusterung konnte nicht abgeschlossen werden. Sie bleibt vorgemerkt und kann erneut versucht werden.') });
  } catch (e) {
    console.error('[abrechnung/artefakte/ausmustern-wiederholen]', e);
    return res.status(500).json({ error: 'Fehler' });
  }
});

// M1.16: versionsgebundener, geschuetzter Download (Owner + Registry-Lebenszyklus + Hashpruefung).
router.get('/abrechnung/:id/artefakte/:versionId/download', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);
    if (!wer) return;
    const f = await ladeArtefaktVersion({ db: supabase, ownerId: wer.tenantId, abrechnungId: req.params.id, versionId: req.params.versionId });
    res.setHeader('Content-Type', f.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${f.dateiname}"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.send(f.bytes);
  } catch (e) {
    console.error('[abrechnung/artefakte/download]', e);
    return res.status(e.status || 500).json({ error: e.message || 'Download fehlgeschlagen', ...(e.code ? { code: e.code } : {}) });
  }
});

// Sammel-Download aller Abrechnungsdateien (ZIP) — Rückgabe an die Praxis (Art. 28 Abs. 3 lit. g DSGVO,
// legal-de 09.12.2026), auch im Nur-Lesen-Modus (GET). Nur Inhaber:in, Mandant aus der Sitzung, höchstens
// 5 Läufe pro Stunde je Praxis, Zugriff wird protokolliert. Kein Link, kein Mailversand, no-store.
const DATEIEXPORT_FENSTER_MS = 60 * 60 * 1000;
const DATEIEXPORT_MAX = 5;
const DATEIEXPORT_ZEITLIMIT_MS = 3 * 60 * 1000;
/** @type {Map<string, number[]>} */
const dateiExportLaeufe = new Map();
router.get('/abrechnungsdateien/export', async (req, res) => {
  let begonnen = false;
  let wer = null;
  let ergebnis = 'fehler';
  /** @type {{ abrechnungen?: number, dateien?: number, fehler?: number }} */
  let zahlen = {};
  try {
    wer = await nurInhaber(req, res);
    if (!wer) return;
    const jetztMs = Date.now();
    const frisch = (dateiExportLaeufe.get(wer.tenantId) || []).filter((t) => jetztMs - t < DATEIEXPORT_FENSTER_MS);
    if (frisch.length >= DATEIEXPORT_MAX) {
      ergebnis = 'limit';
      return res.status(429).json({ error: 'Zu viele Downloads. Bitte warten Sie eine Stunde.', code: 'DATEIEXPORT_LIMIT' });
    }
    frisch.push(jetztMs);
    dateiExportLaeufe.set(wer.tenantId, frisch);

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="abrechnungsdateien-${new Date().toISOString().slice(0, 10)}.zip"`);
    res.setHeader('Cache-Control', 'no-store');
    let getrennt = false;
    res.once?.('close', () => { getrennt = true; });
    const zip = createZipStore(async (chunk) => {
      begonnen = true;
      if (getrennt) throw new Error('ZIP_ABGEBROCHEN');
      if (Date.now() - jetztMs > DATEIEXPORT_ZEITLIMIT_MS) throw new Error('ZIP_ZEITLIMIT');
      if (!res.write(chunk)) {
        await new Promise((ok, fehl) => { res.once('drain', ok); res.once('close', () => fehl(new Error('ZIP_ABGEBROCHEN'))); res.once('error', fehl); });
      }
    });
    zahlen = await schreibeAbrechnungsdateienExport({ db: supabase, ownerId: wer.tenantId, zip });
    await zip.ende();
    ergebnis = 'ok';
    return res.end();
  } catch (e) {
    console.error('[abrechnungsdateien/export]', e?.code || e?.message || e);
    ergebnis = String(e?.message || '').startsWith('ZIP_') ? String(e.message).toLowerCase() : 'fehler';
    if (!begonnen) {
      res.removeHeader?.('Content-Disposition');
      return res.status(e.status || 500).json({ error: 'Der Download konnte nicht erstellt werden.', ...(e.code ? { code: e.code } : {}) });
    }
    // Mitten im Strom: Verbindung abbrechen, damit kein scheinbar vollständiges, aber unvollständiges ZIP ankommt.
    return res.destroy(e);
  } finally {
    // Jeder Lauf mit Anmeldung wird protokolliert, auch Abbruch, Limit und Fehler (guvenlik 09.12.2026).
    if (wer) await logAccess(supabase, { userId: wer.userId, ownerId: wer.tenantId, method: 'GET', path: req.path, resource: 'abrechnung', resourceId: null, action: 'dateien_export', ip: req.ip, statusCode: ergebnis === 'ok' ? 200 : (ergebnis === 'limit' ? 429 : 500), metadata: { ergebnis, ...zahlen } });
  }
});

/**
 * Interne Verzweigungslogik der CMS-EnvelopedData-Verschlüsselung — schreibt selbst
 * NICHTS in die DB. Persistenz übernimmt der Wrapper verarbeiteVerschluesselungsSchritt()
 * weiter unten, der diese Funktion aufruft.
 *
 * Verzweigungslogik:
 *   - empfaengerIk fehlt: Überspringen (verschluesselt: false)
 *   - Fall A: Kein Empfängerzertifikat in public.empfaenger_zertifikate hinterlegt
 *             -> verschluesselt: false, Hinweis für Praxisinhaber (erwartbarer Zustand, console.warn)
 *   - Fall B: Zertifikat vorhanden, aber ITSG Trust Anchors fehlen/leer/abgelaufen
 *             -> verschluesselt: false, Hinweis aus Fehlermeldung (operatives Problem, console.error)
 *   - Fall C: Zertifikat + Anker vorhanden -> verschluesseleFuerEmpfaenger()
 *             - Bei Krypto-/V4-Fehler: console.error, verschluesselt: false, Hinweis: e.message
 *             - Bei Storage-Fehler: console.error, verschluesselt: false, Hinweis mit Storage-Fehler
 *             - Bei Erfolg: verschluesselt: true, encryptedPath, encryptedSha256, empfaengerFingerprint
 *
 * ⚠️ Fängt alle Fehler intern ab und wirft NIEMALS (damit der Signatur-Upload immer 200 liefert).
 * ⛔ Ö5: NIEMALS Dateiinhalt, Base64-Payload oder PIN loggen (nur IK, Abrechnungs-ID, SHA-256, Fehler).
 *
 * @param {object} opts
 * @param {string} opts.abrechnungId
 * @param {string|null} opts.empfaengerIk
 * @param {string} opts.basePath
 * @param {Buffer} opts.signedBytes
 * @param {object} opts.db
 * @param {Function} opts.ladeAnchors
 * @param {Function} opts.pruefeFrische
 * @param {Function} opts.verschluessele
 * @returns {Promise<{ verschluesselt: boolean, verschluesselungHinweis?: string, encryptedPath?: string, encryptedSha256?: string, empfaengerFingerprint?: string }>}
 */
/**
 * F3 (Variante b / O-132): Gemeinsamer Empfängerzertifikat-Resolver für Verschlüsselung
 * und Statusprüfung. Prüft zuerst `empfaenger_zertifikate` (optionaler DB-Override),
 * und fällt nahtlos auf die gebündelten ITSG-Trust-Anchors (`trust-anchors/`) zurück.
 */
async function ladeEmpfaengerZertifikat({ db, empfaengerIk, ladeAnchors, jetzt = new Date() }) {
  const { data: empfZert, error: certErr } = await db
    .from('empfaenger_zertifikate')
    .select('zertifikat_der, fingerprint_sha256')
    .eq('ik', empfaengerIk)
    .maybeSingle();

  if (certErr) return { data: null, error: certErr };
  if (empfZert && empfZert.zertifikat_der) return { data: empfZert, error: null };

  const ausAnchors = findeEmpfaengerZertifikatInTrustAnchors(empfaengerIk, { ladeAnchors, jetzt });
  return { data: ausAnchors, error: null };
}

async function berechneVerschluesselung({
  vorher,
  abrechnungId,
  empfaengerIk,
  basePath,
  signedBytes,
  db,
  ladeAnchors,
  pruefeFrische,
  verschluessele,
}) {
  try {
    if (!empfaengerIk) {
      return {
        verschluesselt: false,
        verschluesselungHinweis: 'Es fehlt eine Datenannahmestellen-Zuordnung (empfaenger_ik) auf der Abrechnung.',
      };
    }

    const { data: empfZert, error: certErr } = await ladeEmpfaengerZertifikat({
      db,
      empfaengerIk,
      ladeAnchors,
    });

    if (certErr) {
      console.error(`[abrechnung/upload-signed] Fehler beim Laden des Empfängerzertifikats für IK ${empfaengerIk} (Abrechnung ${abrechnungId}):`, certErr.message);
      return {
        verschluesselt: false,
        verschluesselungHinweis: 'Fehler beim Laden des Empfängerzertifikats: ' + certErr.message,
      };
    }

    if (!empfZert || !empfZert.zertifikat_der) {
      // Fall A — kein Zertifikat hinterlegt (häufigster Fall am Anfang, kein Nutzer-/Serverfehler)
      // ⛔ Ö5: Keine PHI loggen (nur IK + Abrechnungs-ID)
      console.warn(`[abrechnung/upload-signed] Kein Verschlüsselungszertifikat für IK ${empfaengerIk} (Abrechnung ${abrechnungId})`);
      return {
        verschluesselt: false,
        verschluesselungHinweis: `Für die zuständige Datenannahmestelle (IK ${empfaengerIk}) liegt noch kein Verschlüsselungszertifikat vor. Die signierte Datei ist gespeichert, kann aber noch nicht für den Versand verschlüsselt werden.`,
      };
    }

    // Fall B — Zertifikat vorhanden, aber Trust-Anchor-Liste fehlt/leer/abgelaufen
    // Operatives Problem, das alle Kunden betrifft -> console.error
    let trustAnchors = [];
    try {
      const { anchors, meta } = ladeAnchors();
      if (!anchors || anchors.length === 0) {
        throw new Error('ITSG-Trust-Anchor-Liste ist leer oder nicht vorhanden.');
      }
      const frische = pruefeFrische({ meta });
      if (frische?.warnung) {
        console.warn(`[abrechnung/upload-signed] ITSG-Trust-Anchor-Warnung (IK ${empfaengerIk}, Abrechnung ${abrechnungId}):`, frische.warnung);
      }
      trustAnchors = anchors;
    } catch (anchorErr) {
      console.error(`[abrechnung/upload-signed] ITSG-Trust-Anchor-Problem (IK ${empfaengerIk}, Abrechnung ${abrechnungId}):`, anchorErr.message);
      return {
        verschluesselt: false,
        verschluesselungHinweis: anchorErr.message,
      };
    }

    // Fall C — alles vorhanden: verschluesseleFuerEmpfaenger aufrufen
    const rawDer = empfZert.zertifikat_der;
    const empfaengerZertifikatDer = typeof rawDer === 'string'
      ? Buffer.from(rawDer.startsWith('\\x') ? rawDer.slice(2) : rawDer, 'hex')
      : Buffer.from(rawDer);

    let encryptedBytes;
    try {
      encryptedBytes = verschluessele({
        signedBytes,
        empfaengerZertifikatDer,
        erwarteteIk: empfaengerIk,
        itsgAnkerZertifikate: trustAnchors,
      });
    } catch (vErr) {
      // V4-Verletzung / fehlerhaftes Zertifikat in eigener DB
      console.error(`[abrechnung/upload-signed] Verschlüsselung fehlgeschlagen für IK ${empfaengerIk} (Abrechnung ${abrechnungId}):`, vErr.message);
      return {
        verschluesselt: false,
        verschluesselungHinweis: vErr.message,
      };
    }

    // Eindeutiger Versuchspfad im Bucket 'abrechnungen' (kein Überschreiben, upsert: false)
    const encryptedPath = artefaktVersuchPfad({
      ownerId: vorher.owner_id,
      abrechnungId,
      kind: 'encrypted',
    });
    // M1.16: verschluesselte Datei ueber die Registry (reserve -> upload -> Readback);
    // das Veroeffentlichen erfolgt zusammen mit dem Header-Patch im Aufrufer.
    let reg;
    try {
      reg = await reserviereUndLadeHoch({
        db,
        ownerId: vorher.owner_id,
        abrechnungId,
        pfad: encryptedPath,
        kind: 'encrypted',
        role: 'encrypted',
        bytes: encryptedBytes,
        contentType: 'application/pkcs7-mime',
      });
    } catch (regErr) {
      console.error(`[abrechnung/upload-signed] Speichern der verschlüsselten Datei fehlgeschlagen (Abrechnung ${abrechnungId}):`, regErr.message);
      return {
        verschluesselt: false,
        verschluesselungHinweis: 'Verschlüsselung erfolgreich, Speichern fehlgeschlagen: ' + String(regErr.message).replace(/^Upload fehlgeschlagen: /, ''),
      };
    }

    // F2 (GGT Anlage 2 §2.1): Auftragsdatei nach erfolgreicher Verschlüsselung fail-closed auf 03/03
    // und die verschlüsselte Bytegröße (encryptedBytes.length) neu erzeugen.
    let auftragsdateiPath = null;
    let auftragsdateiSize = null;
    let auftragsdateiSha256 = null;
    if (vorher.auftragsdatei_path && typeof db?.storage?.from === 'function') {
      try {
        if (!istPraxisPfad(vorher.auftragsdatei_path, vorher.owner_id)) throw new Error('Ungültiger Dateipfad der Auftragsdatei');
        const dlAuf = await db.storage.from('abrechnungen').download(vorher.auftragsdatei_path);
        if (!dlAuf?.data || dlAuf.error) {
          throw new Error(dlAuf?.error?.message || 'Bisherige Auftragsdatei konnte nicht geladen werden');
        }
        const alteAufBuf = Buffer.from(await dlAuf.data.arrayBuffer());
        const neueAufStr = aktualisiereAuftragsdateiFuerVerschluesselung(alteAufBuf, encryptedBytes.length);
        const neueAufBuf = Buffer.from(neueAufStr, 'latin1');
        const neuerAufPfad = artefaktVersuchPfad({
          ownerId: vorher.owner_id,
          abrechnungId,
          kind: 'auftrag',
        });
        const upAuf = await db.storage.from('abrechnungen').upload(neuerAufPfad, neueAufBuf, {
          contentType: 'application/octet-stream',
          upsert: false,
        });
        if (upAuf?.error) {
          throw new Error(upAuf.error.message || 'Upload der aktualisierten Auftragsdatei fehlgeschlagen');
        }
        auftragsdateiPath = neuerAufPfad;
        auftragsdateiSize = neueAufBuf.length;
        auftragsdateiSha256 = sha256Hex(neueAufBuf);
      } catch (aufErr) {
        const msg = aufErr instanceof Error ? aufErr.message : String(aufErr);
        console.error(`[abrechnung/upload-signed] Aktualisierung der Auftragsdatei (03/03) fehlgeschlagen (Abrechnung ${abrechnungId}):`, msg);
        return {
          verschluesselt: false,
          verschluesselungHinweis: 'Verschlüsselung erfolgreich, aber die Auftragsdatei (03/03) konnte nicht aktualisiert werden: ' + msg,
        };
      }
    }

    return {
      verschluesselt: true,
      encryptedPath,
      encryptedSha256: reg.sha256,
      registryId: reg.registryId,
      empfaengerFingerprint: empfZert.fingerprint_sha256 || null,
      ...(auftragsdateiPath ? { auftragsdateiPath, auftragsdateiSize, auftragsdateiSha256 } : {}),
    };
  } catch (outerErr) {
    console.error(`[abrechnung/upload-signed] Unerwarteter Fehler bei der Verschlüsselung (Abrechnung ${abrechnungId}):`, outerErr.message);
    return {
      verschluesselt: false,
      verschluesselungHinweis: 'Unerwarteter Fehler bei der Verschlüsselung.',
    };
  }
}

/**
 * Schritt 1.3 D — Führt berechneVerschluesselung() aus und schreibt das Ergebnis
 * atomar per CAS (aktualisiereArtefaktVersion) als vollständige Gruppe von fünf
 * Spalten auf `abrechnung` zurück (O-131).
 *
 * Jeder Verschlüsselungsversuch erhält einen eindeutigen Pfad (upsert: false).
 * Stale Vorversionen lösen einen 409-Konflikt aus; kein Id-only-Fallback.
 * Bei jedem Lauf werden ALLE fünf Spalten neu gesetzt — Erfolg füllt sie,
 * jeder Fehlschlag setzt sie auf NULL zurück (mit Hinweistext).
 *
 * @returns {Promise<{ verschluesselt: boolean, verschluesselungHinweis?: string, encryptedPath?: string, encryptedSha256?: string, version?: object }>}
 */
export async function verarbeiteVerschluesselungsSchritt({
  vorher,
  abrechnungId,
  empfaengerIk,
  basePath,
  signedBytes,
  db = supabase,
  ladeAnchors = ladeItsgTrustAnchors,
  pruefeFrische = pruefeTrustAnchorFrische,
  verschluessele = verschluesseleFuerEmpfaenger,
}) {
  pruefeEntwurfsVersion(vorher);

  let signedSha256Matches = false;
  try {
    signedSha256Matches = sha256Hex(signedBytes) === vorher.signed_sha256;
  } catch {
    signedSha256Matches = false;
  }

  if (
    vorher.id !== abrechnungId ||
    !vorher.signed_storage_path ||
    !vorher.signed_sha256 ||
    !signedSha256Matches
  ) {
    const error = new Error('Konflikt bei der Abrechnungsversion.');
    error.status = 409;
    error.statusCode = 409;
    error.code = 'ABRECHNUNG_VERSION_CONFLICT';
    throw error;
  }

  const ergebnis = await berechneVerschluesselung({
    vorher,
    abrechnungId,
    empfaengerIk,
    basePath,
    signedBytes,
    db,
    ladeAnchors,
    pruefeFrische,
    verschluessele,
  });

  // empfaengerFingerprint, registryId und Auftragsdatei-Interna sind nur fuer die Persistenz gedacht, nicht Teil des HTTP-Response-Vertrags.
  const {
    empfaengerFingerprint,
    registryId,
    auftragsdateiPath,
    auftragsdateiSize,
    auftragsdateiSha256,
    ...oeffentlichesErgebnis
  } = ergebnis;

  const patch = {
    encrypted_storage_path:          ergebnis.verschluesselt ? ergebnis.encryptedPath : null,
    encrypted_sha256:                ergebnis.verschluesselt ? ergebnis.encryptedSha256 : null,
    verschluesselt_am:               ergebnis.verschluesselt ? new Date().toISOString() : null,
    verschluesselt_fuer_fingerprint: ergebnis.verschluesselt ? (ergebnis.empfaengerFingerprint || null) : null,
    verschluesselung_hinweis:        ergebnis.verschluesselt ? null : (ergebnis.verschluesselungHinweis || null),
    ...(ergebnis.verschluesselt && auftragsdateiPath ? {
      auftragsdatei_path:   auftragsdateiPath,
      auftragsdatei_size:   auftragsdateiSize,
      auftragsdatei_sha256: auftragsdateiSha256,
    } : {}),
  };

  let version;
  try {
    if (ergebnis.verschluesselt && registryId) {
      await veroeffentliche({ db, ownerId: vorher.owner_id, registryId, vorher, patch });
      if (auftragsdateiPath && auftragsdateiSha256) {
        await registriereVeroeffentlicht({
          db,
          ownerId: vorher.owner_id,
          abrechnungId,
          dateien: [{ pfad: auftragsdateiPath, role: 'auftrag', sha256: auftragsdateiSha256 }],
        });
      }
      const { data: neu, error: neuErr } = await db
        .from('abrechnung')
        .select(ABRECHNUNG_VERSION_FELDER)
        .eq('id', abrechnungId)
        .eq('owner_id', vorher.owner_id)
        .maybeSingle();
      if (neuErr || !neu) throw new Error('Stand nach Veröffentlichung nicht lesbar');
      version = neu;
    } else {
      version = await aktualisiereArtefaktVersion({ db, vorher, patch });
    }
  } catch (err) {
    if (err?.status === 409 || err?.statusCode === 409) {
      throw err;
    }
    console.error(`[abrechnung/upload-signed] Verschlüsselungsstatus konnte nicht gespeichert werden (Abrechnung ${abrechnungId}):`, err.message);
    return {
      verschluesselt: false,
      verschluesselungHinweis: ergebnis.verschluesselt
        ? 'Verschlüsselung erfolgreich, aber der Status konnte nicht gespeichert werden. Bitte Seite neu laden und ggf. erneut signieren.'
        : (oeffentlichesErgebnis.verschluesselungHinweis || 'Verschlüsselungsstatus konnte nicht gespeichert werden.'),
    };
  }

  return {
    ...oeffentlichesErgebnis,
    version,
  };
}

// Receive browser-signed PKCS#7 payload and store as .p7m next to the .dta.
//
// ⛔ LOG-REGEL (guvenlik Ö5, 20.09.2026), gilt fuer diese Route und den
//    gesamten Signier-/Verschluesselungsweg: NIEMALS den Dateiinhalt, das
//    base64-Payload oder eine PIN protokollieren — weder mit console.log noch
//    ueber Sentry noch in `logAccess`-Metadaten. Der Inhalt ist die dichteste
//    PHI-Sammlung, die dieses System erzeugt (Name + Geburtsdatum + KVNR +
//    ICD + Behandlungstage, je Patient, in einer Datei).
//    Erlaubt sind: Laenge, SHA-256, Pfad, Fingerprint, Fehlermeldung.
router.post('/abrechnung/:id/upload-signed', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);   // Ö3 — Einreichen ist Inhabersache
    if (!wer) return;
    const { tenantId } = wer;

    const { signedBase64, certSubject, certValidTo, certThumbprint, certSerial } = req.body || {};
    if (!signedBase64 || typeof signedBase64 !== 'string') {
      return res.status(400).json({ error: 'signedBase64 required' });
    }
    // F10: Backend blockiert abgelaufene Zertifikate explizit (nicht nur der Browser)
    if (certValidTo) {
      const validToDate = new Date(certValidTo);
      if (!isNaN(validToDate.getTime()) && validToDate.getTime() < Date.now()) {
        return res.status(422).json({
          error: `Zertifikat ist abgelaufen (${validToDate.toLocaleDateString('de-DE')}) und kann nicht mehr zum Signieren verwendet werden.`,
          code: 'CERT_EXPIRED',
        });
      }
    }
    const signedBytes = Buffer.from(signedBase64, 'base64');
    if (signedBytes.length < 64) {
      return res.status(400).json({ error: 'Signiertes Payload zu klein — Signierung fehlgeschlagen?' });
    }
    if (signedBytes.length > 20 * 1024 * 1024) {
      return res.status(413).json({ error: 'Signiertes Payload zu groß (>20 MB)' });
    }
    // PKCS#7 DER structure check:
    // ContentInfo ::= SEQUENCE { contentType OID 1.2.840.113549.1.7.2, ... }
    // DER: 30 xx ... 06 09 2a 86 48 86 f7 0d 01 07 02
    const PKCS7_SIGNED_DATA_OID = Buffer.from([0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x07, 0x02]);
    const searchWindow = signedBytes.slice(0, Math.min(signedBytes.length, 64));
    const oidIndex = searchWindow.indexOf(PKCS7_SIGNED_DATA_OID);
    if (signedBytes[0] !== 0x30 || oidIndex === -1) {
      return res.status(400).json({ error: 'Ungültige PKCS#7-Struktur — Datei ist kein gültiges CMS SignedData. Bitte .p12-Zertifikat und PIN prüfen.' });
    }

    const { data: ab, error } = await supabase
      .from('abrechnung')
      .select(ABRECHNUNG_VERSION_FELDER + ',empfaenger_ik,kostentraeger_ik,created_at,betriebsart')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error || !ab) return res.status(404).json({ error: 'Abrechnung nicht gefunden' });
    if (ab.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    // Verstaendliche Meldung statt „Konflikt bei der Abrechnungsversion", wenn die Abrechnung schon
    // einen Endstatus hat (Live-QA 05.10.2026): Signieren ist nur im Entwurf moeglich.
    if (!['erstellt', 'heruntergeladen'].includes(ab.status)) {
      const wort = { gesendet: 'gesendet', accepted: 'angenommen', rejected: 'abgelehnt (ZAA-Rückmeldung liegt vor)', paid: 'bezahlt', verworfen: 'verworfen' }[ab.status] || ab.status;
      return res.status(409).json({
        error: `Diese Abrechnung ist ${wort} und kann nicht mehr signiert werden. Bitte eine neue Abrechnung erstellen.`,
        code: 'ABRECHNUNG_STATUS_GESPERRT',
      });
    }

    // Veraltete Ansicht (z. B. zweiter Tab, in dem schon signiert wurde): die Abrechnung hat sich seit dem Laden der DTA
    // geaendert -> 409 mit verstaendlicher Meldung, bevor irgendetwas hochgeladen wird. Fehlt die Angabe (aeltere Clients),
    // gilt weiter nur die Versionspruefung innerhalb der Anfrage.
    const erwartet = req.body?.expectedUpdatedAt;
    if (typeof erwartet === 'string' && erwartet !== '' && erwartet !== ab.updated_at) {
      return res.status(409).json({
        error: 'Die Abrechnung wurde in der Zwischenzeit geändert (z. B. in einem anderen Tab oder Fenster). Bitte die Seite neu laden und erneut signieren.',
        code: 'ABRECHNUNG_VERSION_CONFLICT',
      });
    }

    pruefeEntwurfsVersion(ab);

    await pruefeSignedDta({ signedBytes, expectedDtaSha256: ab.dta_sha256, checkCertValidity: true });

    // Stichtag-Prüfung am Übermittlungstag (§ 302, Quartalswechsel)
    let stichtagPruefung = null;
    try {
      const { bereich, eigenerAbrechnungscode } = await bereichFuerAbrechnung(supabase, ab, { tenantId });
      stichtagPruefung = await pruefeEmpfaenger(supabase, ab, { bereich, eigenerAbrechnungscode });
    } catch (stichtagErr) {
      console.error('[abrechnung/upload-signed] Stichtag-Prüfung fehlgeschlagen (wird toleriert):', stichtagErr);
    }

    if (stichtagPruefung?.blockiert) {
      const ersterBlock = stichtagPruefung.meldungen.find(m => m.stufe === 'block');
      return res.status(409).json({
        error: ersterBlock?.text || 'Abrechnung am heutigen Stichtag nicht übermittelbar.',
        code: ersterBlock?.code || 'STICHTAG_BLOCKIERT',
        meldungen: stichtagPruefung.meldungen,
      });
    }

    const basePath = ab.storage_path || `${tenantId}/${req.params.id}/payload`;
    // Eindeutiger Versuchspfad für jeden Signaturversuch; kein Überschreiben (upsert: false)
    const signedPath = artefaktVersuchPfad({
      ownerId: tenantId,
      abrechnungId: ab.id,
      kind: 'signed',
    });
    // M1.16: Registry-Zeile VOR dem Upload, Upload (upsert: false), Readback mit
    // Signatur-/Hashpruefung, dann Registry + Header atomar unter CAS veroeffentlichen.
    // Bei Versionskonflikt (409) bleibt die signierte Datei geschuetzt im Storage (nie loeschen).
    const { registryId } = await reserviereUndLadeHoch({
      db: supabase,
      ownerId: tenantId,
      abrechnungId: ab.id,
      pfad: signedPath,
      kind: 'signed',
      role: 'signed',
      bytes: signedBytes,
      contentType: 'application/pkcs7-mime',
      pruefeReadback: (zurueck) => pruefeSignedDta({ signedBytes: zurueck, expectedDtaSha256: ab.dta_sha256 }),
    });
    await veroeffentliche({
      db: supabase,
      ownerId: tenantId,
      registryId,
      vorher: ab,
      patch: {
        signed_storage_path:        signedPath,
        signed_at:                  new Date().toISOString(),
        signed_by_cert_thumbprint:  certThumbprint || null,
        signed_sha256:              sha256Hex(signedBytes),   // Ö1
        encrypted_storage_path:          null,
        encrypted_sha256:                null,
        verschluesselt_am:               null,
        verschluesselt_fuer_fingerprint: null,
        verschluesselung_hinweis:        null,
      },
    });
    const { data: signierteVersion, error: versionErr } = await supabase
      .from('abrechnung')
      .select(ABRECHNUNG_VERSION_FELDER)
      .eq('id', ab.id)
      .eq('owner_id', tenantId)
      .maybeSingle();
    if (versionErr || !signierteVersion) {
      return res.status(500).json({ error: 'Signatur gespeichert, aber der aktuelle Stand konnte nicht gelesen werden. Bitte Seite neu laden.' });
    }

    // Persist cert metadata for the therapist (private key never sees the server).
    //
    // Schritt 1.9 (g): hier stand bis zum 20.09.2026 ein `update()`. Existiert
    // fuer den Mandanten noch keine Zeile in `terapeut_zertifikat` — der Fall
    // tritt ein, wenn die IK ueber `profiles.ik_number` gefunden wurde —,
    // betrifft das UPDATE null Zeilen und PostgREST meldet trotzdem Erfolg.
    // Die Signatur sah dann gelungen aus, die Zertifikatsdaten waren still weg.
    // ⚠️ `ik_nummer` ist NOT NULL, ein upsert ohne sie schlaegt fehl — deshalb
    //    wird sie aus der bestehenden Zeile bzw. dem Profil mitgegeben.
    if (certSubject || certValidTo || certThumbprint) {
      const { data: vorhanden } = await supabase
        .from('terapeut_zertifikat').select('ik_nummer').eq('owner_id', tenantId).maybeSingle();
      const { data: prof } = vorhanden?.ik_nummer ? { data: null } : await supabase
        .from('profiles').select('ik_number').eq('id', tenantId).maybeSingle();
      const ik = vorhanden?.ik_nummer || prof?.ik_number || null;

      if (!ik) {
        // Ohne IK laesst sich die Zeile nicht anlegen. Kein Abbruch — die
        // Signatur liegt bereits im Storage —, aber auch nicht lautlos.
        console.warn('[abrechnung/upload-signed] Zertifikats-Metadaten nicht gespeichert: keine IK hinterlegt', tenantId);
      } else {
        const { error: zErr } = await supabase.from('terapeut_zertifikat').upsert({
          owner_id:        tenantId,
          ik_nummer:       ik,
          cert_subject:    certSubject || null,
          cert_valid_to:   certValidTo || null,
          cert_thumbprint: certThumbprint || null,
          cert_serial:     certSerial || null,
          updated_at:      new Date().toISOString(),
        }, { onConflict: 'owner_id' });
        if (zErr) console.error('[abrechnung/upload-signed] Zertifikats-Metadaten:', zErr.message);
      }
    }

    // Schritt 1.3 D — Verschlüsselung (CMS EnvelopedData nach SECON / GGT Anlage 16)
    // ⚠️ Verschlüsselungsaufruf erfordert verpflichtend den Snapshot signierteVersion.
    //    Tritt hierbei ein 409-Versionskonflikt auf, muss dieser zum äußeren Catch rethrown werden.
    let verschluesselungErgebnis;
    try {
      verschluesselungErgebnis = await verarbeiteVerschluesselungsSchritt({
        abrechnungId: req.params.id,
        empfaengerIk: ab.empfaenger_ik,
        basePath,
        signedBytes,
        vorher: signierteVersion,
      });
    } catch (outerErr) {
      if (outerErr?.status === 409 || outerErr?.statusCode === 409 || outerErr?.code === 'ABRECHNUNG_VERSION_CONFLICT') {
        throw outerErr;
      }
      console.error(`[abrechnung/upload-signed] Unerwarteter Fehler bei der Verschlüsselung (Abrechnung ${req.params.id}):`, outerErr.message);
      verschluesselungErgebnis = {
        verschluesselt: false,
        verschluesselungHinweis: 'Unerwarteter Fehler bei der Verschlüsselung.',
      };
    }

    // M1.16(a): unsignierte DTA ausmustern (nur wenn aktiviert; fail-closed, wirft nie).
    let dtaEntfernung = null;
    if (dtaEntfernungAktiv(ab)) {
      dtaEntfernung = await entferneUnsignierteDta({
        db: supabase,
        ownerId: tenantId,
        abrechnungId: ab.id,
        ladeHeader: async () => (await supabase.from('abrechnung').select(ABRECHNUNG_VERSION_FELDER)
          .eq('id', ab.id).eq('owner_id', tenantId).maybeSingle()).data,
      });
    }

    // Vollständige Abrechnungs-Versionszeile nicht im öffentlichen HTTP-Response exponieren
    const { version: _entfernteVersion, ...oeffentlicheVerschluesselung } = verschluesselungErgebnis || {};

    return res.json({
      ok: true,
      signedPath,
      ...(dtaEntfernung ? { unsignierteDtaEntfernt: dtaEntfernung.entfernt === true } : {}),
      ...oeffentlicheVerschluesselung,
      ...(stichtagPruefung?.meldungen?.length ? { stichtagWarnung: stichtagPruefung.meldungen } : {}),
    });
  } catch (e) {
    console.error('[abrechnung/upload-signed]', e);
    return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  }
});

// Upload + parse a ZAA response file. Inserts zaa_fehler rows and flips
// the abrechnung status to 'rejected' (if errors found) or 'accepted' (no errors).
router.post('/abrechnung/:id/upload-zaa', async (req, res) => {
  try {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;

    const { contentBase64, filename } = req.body || {};
    // Eine LEERE Datei ("") ist keine fehlende Angabe: sie geht an den Parser und wird dort als leer abgelehnt (422).
    if (typeof contentBase64 !== 'string') return res.status(400).json({ error: 'contentBase64 required' });
    const buf = Buffer.from(contentBase64, 'base64');
    if (buf.length > 5 * 1024 * 1024) return res.status(413).json({ error: 'ZAA-Datei zu groß (>5 MB)' });

    const { data: ab, error } = await supabase
      .from('abrechnung')
      .select('id, owner_id, business_id, updated_at')
      .eq('id', req.params.id)
      .single();
    if (error || !ab) return res.status(404).json({ error: 'Abrechnung nicht gefunden' });
    if (ab.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });
    if (!(await hatAbrechnungsRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: tenantId,
      businessIds: ab.business_id ? [ab.business_id] : [], token }))) {
      return res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
    }

    const erg = await zaaRueckmeldungAnwenden({
      db: supabase, tenantId, abrechnungId: req.params.id, ab, buf, filename,
      abgesetztStatus: abrechnungStatusAusStatus('abgesetzt'), heute: berlinHeute(),
    });
    return res.status(erg.status).json(erg.body);
  } catch (e) {
    console.error('[abrechnung/upload-zaa]', e);
    return res.status(500).json({ error: e.message });
  }
});

/**
 * Ermittelt den Zertifikatsprüfstatus für das gespeicherte Empfänger-IK (ab.empfaenger_ik)
 * nach den 5 V4-Kriterien (GGT Anlage 16 / SECON).
 */
export async function ermittleEmpfaengerZertifikatStatus({
  empfaengerIk,
  db = supabase,
  ladeAnchors = ladeItsgTrustAnchors,
  pruefeFrische = pruefeTrustAnchorFrische,
  pruefeZertifikat = pruefeEmpfaengerZertifikat,
  jetzt = new Date(),
} = {}) {
  const pruefzeit = jetzt instanceof Date ? jetzt : new Date(jetzt);
  const geprueftAm = !isNaN(pruefzeit.getTime()) ? pruefzeit.toISOString() : new Date().toISOString();

  if (!empfaengerIk) {
    return {
      status: 'fehlend',
      ik: null,
      subject: null,
      validTo: null,
      fingerprintSha256: null,
      geprueftAm,
      hinweis: 'Es fehlt eine Datenannahmestellen-Zuordnung (empfaenger_ik) auf der Abrechnung.',
    };
  }

  const { data: empfZert, error: certErr } = await ladeEmpfaengerZertifikat({
    db,
    empfaengerIk,
    ladeAnchors,
    jetzt: pruefzeit,
  });

  if (certErr) {
    return {
      status: 'nicht_pruefbar',
      ik: empfaengerIk,
      subject: null,
      validTo: null,
      fingerprintSha256: null,
      geprueftAm,
      hinweis: 'Fehler beim Laden des Empfängerzertifikats aus der Datenbank.',
    };
  }

  if (!empfZert || !empfZert.zertifikat_der) {
    return {
      status: 'fehlend',
      ik: empfaengerIk,
      subject: null,
      validTo: null,
      fingerprintSha256: null,
      geprueftAm,
      hinweis: `Für die zuständige Datenannahmestelle (IK ${empfaengerIk}) liegt noch kein Verschlüsselungszertifikat vor.`,
    };
  }

  const rawDer = empfZert.zertifikat_der;
  let derBuffer = null;
  let malformedHex = false;

  if (Buffer.isBuffer(rawDer)) {
    derBuffer = rawDer;
  } else if (rawDer instanceof Uint8Array) {
    derBuffer = Buffer.from(rawDer);
  } else if (typeof rawDer === 'string') {
    const hex = rawDer.startsWith('\\x') || rawDer.startsWith('\\X')
      ? rawDer.slice(2)
      : rawDer;
    if (hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
      malformedHex = true;
    } else {
      derBuffer = Buffer.from(hex, 'hex');
    }
  } else {
    malformedHex = true;
  }

  if (malformedHex || !derBuffer || derBuffer.length === 0) {
    return {
      status: 'ungueltig',
      ik: empfaengerIk,
      subject: null,
      validTo: null,
      fingerprintSha256: null,
      geprueftAm,
      hinweis: 'Empfängerzertifikat in der Datenbank ist beschädigt (ungültige Hex-Kodierung oder leerer Puffer).',
    };
  }

  const actualFingerprintHex = sha256Hex(derBuffer).toLowerCase();

  let x509Cert = null;
  let parsedSubject = null;
  let parsedValidTo = null;
  try {
    x509Cert = new X509Certificate(derBuffer);
    parsedSubject = x509Cert.subject || null;
    const vt = new Date(x509Cert.validTo);
    parsedValidTo = !isNaN(vt.getTime()) ? vt.toISOString() : (x509Cert.validTo || null);
  } catch {
    return {
      status: 'ungueltig',
      ik: empfaengerIk,
      subject: null,
      validTo: null,
      fingerprintSha256: actualFingerprintHex,
      geprueftAm,
      hinweis: 'Empfängerzertifikat ist kein gültiges X.509-Zertifikat.',
    };
  }

  // Fingerprint-Abgleich mit gespeichertem Wert (falls vorhanden)
  const storedFp = empfZert.fingerprint_sha256;
  if (storedFp && typeof storedFp === 'string' && storedFp.trim().length > 0) {
    const normStored = storedFp.replace(/[:\s-]/g, '').toLowerCase();
    const normActual = actualFingerprintHex.replace(/[:\s-]/g, '').toLowerCase();
    if (normStored !== normActual) {
      return {
        status: 'ungueltig',
        ik: empfaengerIk,
        subject: parsedSubject,
        validTo: parsedValidTo,
        fingerprintSha256: actualFingerprintHex,
        geprueftAm,
        hinweis: 'Fingerprint-Abweichung: Das Zertifikat stimmt nicht mit dem in der Datenbank hinterlegten Fingerprint überein.',
      };
    }
  }

  // Vertrauensanker laden und auf Frische prüfen
  let trustAnchors = [];
  let trustAnchorWarnung = null;
  try {
    const { anchors, meta } = ladeAnchors();
    if (!anchors || !Array.isArray(anchors) || anchors.length === 0 || !meta) {
      throw new Error('ITSG-Trust-Anchor-Liste ist leer oder nicht vorhanden.');
    }
    const frische = pruefeFrische({ meta, jetzt: pruefzeit });
    if (frische?.warnung) {
      trustAnchorWarnung = frische.warnung;
    }
    trustAnchors = anchors;
  } catch (anchorErr) {
    let hinweis = 'ITSG-Trust-Anchor-Liste ist nicht verfügbar oder fehlerhaft konfiguriert.';
    const msg = anchorErr.message || '';
    if (msg.startsWith('ITSG-Trust-Anchor-Store ist vollständig abgelaufen (')) {
      hinweis = 'ITSG-Trust-Anchor-Store ist vollständig abgelaufen. Bitte Trust-Anchor-Liste aktualisieren.';
    }
    return {
      status: 'nicht_pruefbar',
      ik: empfaengerIk,
      subject: parsedSubject,
      validTo: parsedValidTo,
      fingerprintSha256: actualFingerprintHex,
      geprueftAm,
      hinweis,
    };
  }

  // 5 V4-Kriterien über pruefeEmpfaengerZertifikat prüfen (skipAnchorCheck: false erzwungen)
  try {
    pruefeZertifikat({
      zertifikatDer: derBuffer,
      erwarteteIk: empfaengerIk,
      itsgAnkerZertifikate: trustAnchors,
      skipAnchorCheck: false,
      jetzt: pruefzeit,
    });
  } catch (certCheckErr) {
    let hinweis = 'Zertifikatsprüfung fehlgeschlagen.';
    const msg = certCheckErr.message || '';
    if (msg.includes('abgelaufen') || msg.includes('noch nicht gültig')) {
      hinweis = 'Zertifikatsprüfung fehlgeschlagen: Das Zertifikat ist abgelaufen oder noch nicht gültig.';
    } else if (msg.includes('KeyUsage')) {
      hinweis = 'Zertifikatsprüfung fehlgeschlagen: Ungültige KeyUsage (keyEncipherment fehlt).';
    } else if (msg.includes('IK stimmt nicht mit erwarteter IK')) {
      hinweis = 'Zertifikatsprüfung fehlgeschlagen: IK stimmt nicht mit erwarteter IK überein.';
    } else if (msg.includes('RSA-Schlüssellänge unzureichend')) {
      hinweis = 'Zertifikatsprüfung fehlgeschlagen: RSA-Schlüssellänge unzureichend.';
    } else if (msg.includes('unsupported key type')) {
      hinweis = 'Zertifikatsprüfung fehlgeschlagen: Nicht unterstützter Schlüsseltyp (unsupported key type).';
    } else if (msg.includes('failed trusted chain') || msg.includes('ITSG-Trust-Anchor zurückgeführt')) {
      hinweis = 'Zertifikatsprüfung fehlgeschlagen: Zertifikat konnte auf keinen der übergebenen ITSG-Trust-Anchor zurückgeführt werden (failed trusted chain).';
    }

    return {
      status: 'ungueltig',
      ik: empfaengerIk,
      subject: parsedSubject,
      validTo: parsedValidTo,
      fingerprintSha256: actualFingerprintHex,
      geprueftAm,
      hinweis,
    };
  }

  return {
    status: 'geprueft',
    ik: empfaengerIk,
    subject: parsedSubject,
    validTo: parsedValidTo,
    fingerprintSha256: actualFingerprintHex,
    geprueftAm,
    hinweis: trustAnchorWarnung || null,
  };
}

export async function handleEmpfaengerPruefung(req, res, {
  db = supabase,
  auth = supabase.auth,
  ladeAnchors = ladeItsgTrustAnchors,
  pruefeFrische = pruefeTrustAnchorFrische,
  pruefeZertifikat = pruefeEmpfaengerZertifikat,
  hatRecht = hatAbrechnungsRecht,
  bereichFn = bereichFuerAbrechnung,
  pruefeEmpfaengerFn = pruefeEmpfaenger,
  jetzt = new Date(),
} = {}) {
  try {
    const hdr = req.headers?.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    // Resolve tenant ID (employees map to their owner)
    const { data: profile, error: pErr } = await db
      .from('profiles').select(kontoZugangSelect('sector')).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;

    const abrechnungId = req.params?.id;

    // Ownership check — fetch the record and verify it belongs to this tenant
    const { data: ab, error: abErr } = await db
      .from('abrechnung')
      .select('id, owner_id, business_id, kostentraeger_ik, empfaenger_ik, created_at')
      .eq('id', abrechnungId)
      .maybeSingle();
    if (abErr) return res.status(500).json({ error: 'Datenbankfehler beim Laden der Abrechnung.' });
    if (!ab || ab.owner_id !== tenantId) {
      return res.status(403).json({ error: 'Nicht berechtigt' });
    }

    if (!(await hatRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: tenantId,
      businessIds: ab.business_id ? [ab.business_id] : [], token }))) {
      return res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
    }

    const { bereich, eigenerAbrechnungscode } = await bereichFn(db, ab, {
      tenantId,
    });

    const pruefung = await pruefeEmpfaengerFn(db, ab, {
      bereich,
      eigenerAbrechnungscode,
    });

    const empfCert = await ermittleEmpfaengerZertifikatStatus({
      empfaengerIk: ab.empfaenger_ik,
      db,
      ladeAnchors,
      pruefeFrische,
      pruefeZertifikat,
      jetzt,
    });

    return res.json({
      blockiert:     pruefung.blockiert,
      meldungen:     pruefung.meldungen,
      gespeichertIk: pruefung.gespeichertIk,
      heuteIk:       pruefung.heuteIk,
      empfCert,
    });
  } catch (e) {
    console.error('[abrechnung/empfaenger-pruefung]', e);
    return res.status(500).json({ error: 'Interner Serverfehler bei der Empfängerprüfung.' });
  }
}

// Empfänger-Prüfung am Übermittlungstag (§ 302, Quartalswechsel)
router.get('/abrechnung/:id/empfaenger-pruefung', async (req, res) => {
  return handleEmpfaengerPruefung(req, res);
});

// Manual status flip (after the therapist uploaded the .dta to the DAS portal).
router.post('/abrechnung/:id/mark-sent', async (req, res) => {
  try {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    // Resolve tenant ID (employees map to their owner)
    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(kontoZugangSelect('sector')).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;

    const abrechnungId = req.params.id;

    // Mandantenprüfung und Abruf des vollständigen Versionssnapshots inkl. Empfängerfeldern
    const { data: abrech } = await supabase
      .from('abrechnung')
      .select(ABRECHNUNG_VERSION_FELDER + ',empfaenger_ik,kostentraeger_ik,created_at,business_id')
      .eq('id', abrechnungId)
      .maybeSingle();
    if (!abrech || abrech.owner_id !== tenantId) {
      return res.status(403).json({ error: 'Nicht berechtigt' });
    }
    if (!(await hatAbrechnungsRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: tenantId,
      businessIds: abrech.business_id ? [abrech.business_id] : [], token }))) {
      return res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
    }

    // Validierung: Body muss exakt die vier Artefakt-Felder des aktuellen DB-Stands übergeben
    const {
      signed_storage_path,
      signed_sha256,
      encrypted_storage_path,
      encrypted_sha256,
    } = req.body || {};

    const reqFelderGueltig =
      typeof signed_storage_path === 'string' && signed_storage_path.trim() !== '' &&
      typeof signed_sha256 === 'string' && signed_sha256.trim() !== '' &&
      typeof encrypted_storage_path === 'string' && encrypted_storage_path.trim() !== '' &&
      typeof encrypted_sha256 === 'string' && encrypted_sha256.trim() !== '';

    const dbFelderGueltig =
      typeof abrech.signed_storage_path === 'string' && abrech.signed_storage_path.trim() !== '' &&
      typeof abrech.signed_sha256 === 'string' && abrech.signed_sha256.trim() !== '' &&
      typeof abrech.encrypted_storage_path === 'string' && abrech.encrypted_storage_path.trim() !== '' &&
      typeof abrech.encrypted_sha256 === 'string' && abrech.encrypted_sha256.trim() !== '';

    const felderStimmenUeberein =
      signed_storage_path === abrech.signed_storage_path &&
      signed_sha256 === abrech.signed_sha256 &&
      encrypted_storage_path === abrech.encrypted_storage_path &&
      encrypted_sha256 === abrech.encrypted_sha256;

    if (!reqFelderGueltig || !dbFelderGueltig || !felderStimmenUeberein) {
      return res.status(409).json({
        error: 'Die Abrechnungsversion ist veraltet oder stimmt nicht überein. Bitte laden Sie die Seite neu.',
        code: 'ABRECHNUNG_VERSION_CONFLICT',
      });
    }

    // Validiere Entwurfsversion vor CAS-Update (verhindert Downgrade terminaler Statuswerte wie gesendet/bezahlt)
    pruefeEntwurfsVersion(abrech);

    // Stichtag-Prüfung am Übermittlungstag (§ 302, Quartalswechsel)
    // ⚠️ Versand ist schon passiert: NICHT blockieren, nur Warnungen/Meldungen in Antwort geben.
    let stichtagPruefung = null;
    try {
      const { bereich, eigenerAbrechnungscode } = await bereichFuerAbrechnung(supabase, abrech, {
        tenantId,
      });
      stichtagPruefung = await pruefeEmpfaenger(supabase, abrech, { bereich, eigenerAbrechnungscode });
    } catch (stichtagErr) {
      console.error('[abrechnung/mark-sent] Stichtag-Prüfung fehlgeschlagen (wird toleriert):', stichtagErr);
    }

    // Atomares CAS-Update auf status 'gesendet'; kein blinder id-only Fallback bei Race Conditions
    await aktualisiereArtefaktVersion({
      db: supabase,
      vorher: abrech,
      patch: {
        status: 'gesendet',
        zaa_uploaded_at: new Date().toISOString(),
      },
    });

    return res.json({
      ok: true,
      ...(stichtagPruefung?.meldungen?.length ? { stichtagWarnung: stichtagPruefung.meldungen } : {}),
    });
  } catch (e) {
    console.error('[abrechnung/mark-sent]', e);
    return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  }
});

// F8: Fehlerfreie Eingangsquittung manuell bestätigen („Annahme bestätigt“) —
// setzt Status auf 'accepted'; die Zahlungsfrist läuft ab `eingangAm` (Dialog in module/abrechnung-detail.js).
router.post('/abrechnung/:id/annahme-bestaetigen', async (req, res) => {
  try {
    const wer = await nurInhaber(req, res);
    if (!wer) return;
    const { tenantId } = wer;

    const { data: abrech, error } = await supabase
      .from('abrechnung')
      .select(ABRECHNUNG_VERSION_FELDER)
      .eq('id', req.params.id)
      .maybeSingle();
    if (error || !abrech) return res.status(404).json({ error: 'Abrechnung nicht gefunden' });
    if (abrech.owner_id !== tenantId) return res.status(403).json({ error: 'Forbidden' });

    if (abrech.status === 'accepted') {
      return res.json({ ok: true, status: 'accepted', zaa_uploaded_at: abrech.zaa_uploaded_at || null });
    }
    if (!['gesendet', 'heruntergeladen'].includes(abrech.status)) {
      return res.status(409).json({
        error: `Annahme kann nur für gesendete Abrechnungen bestätigt werden (aktuell: ${abrech.status}).`,
        code: 'INVALID_STATUS_FOR_ACCEPTANCE',
      });
    }

    let eingangIso = new Date().toISOString();
    if (req.body?.eingangAm !== undefined && req.body?.eingangAm !== null && req.body?.eingangAm !== '') {
      if (typeof req.body.eingangAm !== 'string') {
        return res.status(400).json({ error: 'Ungültiges Eingangsdatum (erwartet ISO-Datum).' });
      }
      const eingangDatum = new Date(req.body.eingangAm);
      if (isNaN(eingangDatum.getTime()) || eingangDatum.getTime() > Date.now() + 86400000) {
        return res.status(400).json({ error: 'Ungültiges Eingangsdatum (nicht in der Zukunft).' });
      }
      eingangIso = eingangDatum.toISOString();
    }

    // Direkter atomarer CAS (nicht aktualisiereArtefaktVersion, da das nur Entwürfe mit zaa_uploaded_at === null zulässt)
    const { data: updated, error: upErr } = await supabase
      .from('abrechnung')
      .update({
        status: 'accepted',
        zaa_uploaded_at: eingangIso,
      })
      .eq('id', abrech.id)
      .eq('owner_id', tenantId)
      .eq('updated_at', abrech.updated_at)
      .eq('status', abrech.status)
      .select('id, status, zaa_uploaded_at')
      .maybeSingle();

    if (upErr) return res.status(500).json({ error: upErr.message });
    if (!updated) {
      return res.status(409).json({
        error: 'Die Abrechnung wurde zwischenzeitlich geändert. Bitte Seite neu laden.',
        code: 'ABRECHNUNG_VERSION_CONFLICT',
      });
    }

    return res.json({ ok: true, status: 'accepted', zaa_uploaded_at: updated.zaa_uploaded_at });
  } catch (e) {
    console.error('[abrechnung/annahme-bestaetigen]', e);
    return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  }
});

// ---------- §302-Bildschirm: Zeilen und Geldeingang ----------
//
// Die untere Hälfte des Archivs (archive/rapor/ABRECHNUNG_BILDSCHIRM_PLAN.md Phase 2.4).
// Sie läuft über das VPS-Backend, nicht über Vercel: dort sind 12/12
// Funktionen belegt, und G8 verbietet ohnehin eine dreizehnte.

/**
 * Auth + Mandant + Eigentumsprüfung an EINER Stelle, für die drei Routen
 * darunter. Die älteren Routen dieser Datei haben denselben Block je zwölfmal
 * abgeschrieben; das wird hier nicht fortgesetzt, aber auch nicht rückwirkend
 * angefasst — ein Umbau von zwölf funktionierenden Auth-Blöcken ist ein
 * eigener Schritt mit eigenem Risiko.
 * @returns {Promise<{tenantId:string, userId:string, abrechnung:object}|null>}
 *          `null` heisst: die Antwort ist schon geschrieben.
 */
async function mandantUndAbrechnung(req, res) {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
  if (!token) { res.status(401).json({ error: 'Missing bearer token' }); return null; }
  const { data: u, error: uErr } = await supabase.auth.getUser(token);
  if (uErr || !u?.user) { authFehlerAntwort(res, uErr); return null; }

  const { data: profile, error: pErr } = await supabase
    .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
  if (pErr || !profile) { res.status(403).json({ error: 'Profile not found' }); return null; }
  const zugang = pruefeKontoZugang(profile, u.user.id);
  if (!zugang.ok) { res.status(zugang.status).json({ error: zugang.error }); return null; }
  const tenantId = zugang.tenantId;

  const { data: ab } = await supabase
    .from('abrechnung')
    .select('id, owner_id, business_id, kostentraeger_ik, empfaenger_ik, dateiname, rechnungsnummer, verwerfungsgrund, total_eur, zuzahlung_total, prescription_count, rejected_count, status, storage_path, auftragsdatei_path, begleitzettel_path, signed_storage_path, signed_at, encrypted_storage_path, verschluesselt_am, verschluesselung_hinweis, zaa_uploaded_at, paid_at, created_at, betriebsart, verarbeitungskennzeichen')
    .eq('id', req.params.id)
    .maybeSingle();
  if (!ab) { res.status(404).json({ error: 'Abrechnung nicht gefunden' }); return null; }
  if (ab.owner_id !== tenantId) { res.status(403).json({ error: 'Nicht berechtigt' }); return null; }
  if (!(await hatAbrechnungsRecht({
    auth: { userId: u.user.id, role: profile.role },
    ownerId: tenantId,
    businessIds: ab.business_id ? [ab.business_id] : [],
    token,
  }))) {
    res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
    return null;
  }

  return { tenantId, userId: u.user.id, abrechnung: ab };
}

/**
 * Die vier Zahlen, die der Bildschirm immer zeigt (Plan Abschnitt 3):
 * `Eingereicht · Abgesetzt · Bezahlt · Offen`.
 *
 * ⚠️ Absetzungen werden vom SOLL nicht abgezogen, sondern daneben gestellt.
 * Sonst verschwindet genau das Geld aus dem Bildschirm, das mit einer
 * Korrekturrechnung (VKZ 04) zurückzuholen wäre.
 * `offen` ist die verbleibende Forderung: Soll − Absetzung − Bezahlt.
 */
function geldstand(abrechnung, zeilen, zahlungen) {
  const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
  const hatZeilen = (zeilen || []).some(z => Number(z.netto_eur) > 0);

  // Ohne Zeilenbeträge (rekonstruierte Altdatei) gilt der Kopfsatz — dieselbe
  // Rückfallregel wie in fn_abrechnung_zahlung_status().
  const eingereicht = hatZeilen
    ? r2((zeilen || []).reduce((a, z) => a + Number(z.netto_eur || 0), 0))
    : r2(Number(abrechnung.total_eur || 0) - Number(abrechnung.zuzahlung_total || 0));
  const abgesetzt = r2((zeilen || []).reduce((a, z) => a + Number(z.absetzung_eur || 0), 0));
  const bezahlt   = r2((zahlungen || []).reduce((a, z) => a + Number(z.betrag_eur || 0), 0));

  return {
    eingereicht, abgesetzt, bezahlt,
    offen: r2(eingereicht - abgesetzt - bezahlt),
  };
}

// Die eingefrorenen Zeilen einer Datei, gruppiert nach Gesamtrechnung.
router.get('/abrechnung/:id/zeilen', async (req, res) => {
  try {
    const ctx = await mandantUndAbrechnung(req, res);
    if (!ctx) return;

    const [zeilenRes, zahlungRes] = await Promise.all([
      supabase.from('abrechnung_zeile')
        .select('*')
        .eq('abrechnung_id', ctx.abrechnung.id)
        .order('einzel_rechnungsnummer', { ascending: true })
        .order('sort_order', { ascending: true }),
      supabase.from('abrechnung_zahlung')
        .select('betrag_eur')
        .eq('abrechnung_id', ctx.abrechnung.id),
    ]);
    if (zeilenRes.error) return res.status(500).json({ error: zeilenRes.error.message });

    // `korrektur_sperre`: dieselbe Prüfung wie beim Einreichen, damit die Oberfläche nicht selbst rechnet (SK0).
    // `positionsweise`: Die Korrektur braucht die Positionen aus der Originaldatei (`teil`: mit Auswahl, SK1).
    const teilBezahlte = await teilBezahlteVerordnungen(supabase, ctx.tenantId, [...new Set((zeilenRes.data || [])
      .filter(z => ABGESETZTE_ZEILEN.includes(z.status) && z.prescription_id).map(z => z.prescription_id))]);
    const zeilen = (zeilenRes.data || []).map(z => {
      if (!ABGESETZTE_ZEILEN.includes(z.status)) return z;
      if (ctx.abrechnung.verarbeitungskennzeichen === '02') return { ...z, korrektur_sperre: { ...NACHFORDERUNG_ABGESETZT, hinweis: NACHFORDERUNG_ABGESETZT.error } };
      const sperre = pruefeVolleAbsetzung(z);
      const teil = sperre?.code === 'TEILABSETZUNG_NICHT_UNTERSTUETZT';
      return { ...z, korrektur_sperre: sperre, ...(teil || (!sperre && teilBezahlte.has(z.prescription_id)) ? { positionsweise: teil ? 'auswahl' : 'ganz' } : {}) };
    });
    // Je Karten-IK eine Gesamtrechnung — die Einheit, die die Kasse bezahlt
    // und für die ein eigener Begleitzettel gedruckt wird (Anlage 4 V2.0).
    // Schlüssel ist Nummer UND Karten-IK: Dateien von vor dem 24.12.2026 führen mehrere Gesamtrechnungen unter derselben „0".
    const gruppen = [];
    const nachNr = new Map();
    for (const z of zeilen) {
      const nr = z.einzel_rechnungsnummer || '0';
      const key = `${nr}|${z.karten_ik || ''}`;
      if (!nachNr.has(key)) {
        const g = { einzel_rechnungsnummer: nr, karten_ik: z.karten_ik,
                    kostentraeger_ik: z.kostentraeger_ik, zeilen: [],
                    brutto_eur: 0, zuzahlung_eur: 0, netto_eur: 0, absetzung_eur: 0 };
        nachNr.set(key, g);
        gruppen.push(g);
      }
      const g = nachNr.get(key);
      g.zeilen.push(z);
      for (const f of ['brutto_eur', 'zuzahlung_eur', 'netto_eur', 'absetzung_eur']) {
        g[f] = Math.round((g[f] + Number(z[f] || 0)) * 100) / 100;
      }
    }
    gruppen.sort((a, b) => Number(a.einzel_rechnungsnummer) - Number(b.einzel_rechnungsnummer));   // die Datenbank sortiert als Text: 1, 10, 2

    // Nur ein Hinweis: Ist er nicht prüfbar, bleibt die Ansicht trotzdem nutzbar.
    const belegnummern = await offeneBelegnummern(supabase, ctx.tenantId, ctx.abrechnung.id, zeilen)
      .catch((e) => { console.error('[abrechnung/zeilen] Belegnummern nicht prüfbar', e); return null; });

    return res.json({
      ok: true,
      abrechnung: ctx.abrechnung,
      gruppen,
      zeilen,
      belegnummernOffen: belegnummern && { nachholbar: belegnummern.nachholbar.length, ohneZeile: belegnummern.ohneZeile },
      geld: geldstand(ctx.abrechnung, zeilen, zahlungRes.data || []),
    });
  } catch (e) {
    console.error('[abrechnung/zeilen]', e);
    return res.status(500).json({ error: e.message });
  }
});

// Belegnummern nachtragen, die beim Erstellen nicht gespeichert werden konnten: die eingereichte Nummer aus der eingefrorenen Zeile.
router.post('/abrechnung/:id/belegnummern-nachtragen', async (req, res) => {
  try {
    const ctx = await mandantUndAbrechnung(req, res);
    if (!ctx) return;
    const { data: zeilen, error } = await supabase.from('abrechnung_zeile')
      .select('prescription_id, belegnummer, therapie_bereich, zuzahlung_eur').eq('abrechnung_id', ctx.abrechnung.id);
    if (error) throw error;
    const { nachholbar } = await offeneBelegnummern(supabase, ctx.tenantId, ctx.abrechnung.id, zeilen || []);
    const offen = await schreibeBelegnummernFest(supabase, ctx.tenantId, nachholbar);
    logAccess(supabase, {
      userId: ctx.userId, ownerId: ctx.tenantId, ip: req.ip, userAgent: req.headers['user-agent'],
      method: 'POST', path: req.path, resource: 'abrechnung', resourceId: ctx.abrechnung.id,
      action: 'belegnummern-nachtragen', statusCode: 200, metadata: { nachgetragen: nachholbar.length - offen.length, offen: offen.length },
    });
    return res.json({ ok: true, nachgetragen: nachholbar.length - offen.length, offen: offen.length });
  } catch (e) {
    console.error('[abrechnung/belegnummern-nachtragen]', e);
    return res.status(500).json({ error: 'Die Belegnummern konnten nicht nachgetragen werden. Bitte später noch einmal versuchen.' });
  }
});

// Geldeingänge einer Datei + der Vierzeiler darüber.
router.get('/abrechnung/:id/zahlung', async (req, res) => {
  try {
    const ctx = await mandantUndAbrechnung(req, res);
    if (!ctx) return;

    const [zahlungRes, zeilenRes] = await Promise.all([
      supabase.from('abrechnung_zahlung')
        .select('*')
        .eq('abrechnung_id', ctx.abrechnung.id)
        .order('datum', { ascending: true })
        .order('created_at', { ascending: true }),
      supabase.from('abrechnung_zeile')
        .select('netto_eur, absetzung_eur')
        .eq('abrechnung_id', ctx.abrechnung.id),
    ]);
    if (zahlungRes.error) return res.status(500).json({ error: zahlungRes.error.message });

    return res.json({
      ok: true,
      abrechnung: ctx.abrechnung,
      zahlungen: zahlungRes.data || [],
      geld: geldstand(ctx.abrechnung, zeilenRes.data || [], zahlungRes.data || []),
    });
  } catch (e) {
    console.error('[abrechnung/zahlung:get]', e);
    return res.status(500).json({ error: e.message });
  }
});

// Einen Geldeingang erfassen. Append-only: es gibt kein PATCH und kein DELETE,
// der Trigger prevent_abrechnung_zahlung_mod() weist beides ohnehin ab
// (§ 146 Abs. 4 AO). Eine falsche Buchung wird durch eine zweite Zeile mit
// art='korrektur' und negativem Betrag richtiggestellt.
router.post('/abrechnung/:id/zahlung', async (req, res) => {
  try {
    const ctx = await mandantUndAbrechnung(req, res);
    if (!ctx) return;

    const { betragEur, datum, art = 'zahlung', einzelRechnungsnummer = null, kartenIk = null,
            zahlungsavis = null, notiz = null } = req.body || {};

    const betrag = Math.round((Number(betragEur) || 0) * 100) / 100;
    if (!betrag) return res.status(400).json({ error: 'Betrag fehlt oder ist 0.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(datum || ''))) {
      // Wertstellung laut Kontoauszug, nicht `now()` — sonst steht der Eingang
      // im falschen Monat und paid_at wird zu einem Erfassungsdatum.
      return res.status(400).json({ error: 'Datum (Wertstellung) im Format JJJJ-MM-TT erforderlich.' });
    }
    if (!['zahlung', 'ruecklastschrift', 'abschreibung', 'korrektur'].includes(art)) {
      return res.status(400).json({ error: 'Unbekannte Art: ' + art });
    }
    // Dieselbe Regel wie der CHECK in der Datenbank — hier nur, damit die
    // Meldung erklärt statt eine Constraint-Verletzung durchzureichen.
    if (art !== 'zahlung' && String(notiz || '').trim().length < 3) {
      return res.status(400).json({ error: 'Für „' + art + '" ist eine Begründung Pflicht (mind. 3 Zeichen).' });
    }

    // Dateien von vor dem 24.12.2026 können mehrere Gesamtrechnungen „:0" enthalten. Dann hält die Notiz fest, welche Krankenkasse
    // gezahlt hat; die Nummer allein sagt es nicht, und eine eigene Spalte gibt es nicht.
    let krankenkasse = null;
    // Leer heißt „Ganze Datei" und ist immer erlaubt. Jede genannte Nummer, auch die 0 als Zahl, muss es in der Abrechnung geben.
    const rechnungNr = String(einzelRechnungsnummer ?? '');
    if (rechnungNr) {
      const { data: gleiche, error: reErr } = await supabase.from('abrechnung_zeile').select('karten_ik')
        .eq('abrechnung_id', ctx.abrechnung.id).eq('einzel_rechnungsnummer', rechnungNr);
      if (reErr) return res.status(500).json({ error: reErr.message });
      const karten = new Set((gleiche || []).map(z => z.karten_ik));
      if (kartenIk ? !karten.has(kartenIk) : karten.size !== 1) {
        return res.status(400).json({ error: 'Diese Rechnung lässt sich in der Datei nicht eindeutig zuordnen. Bitte die Seite neu laden und die Gesamtrechnung noch einmal wählen.' });
      }
      if (karten.size > 1) krankenkasse = `Krankenkasse ${kartenIk}`;
    }

    const { data: neu, error } = await supabase.from('abrechnung_zahlung').insert({
      abrechnung_id:          ctx.abrechnung.id,
      owner_id:               ctx.tenantId,
      business_id:            ctx.abrechnung.business_id || null,
      einzel_rechnungsnummer: rechnungNr || null,
      art,
      betrag_eur:             betrag,
      datum,
      zahlungsavis:           zahlungsavis || null,
      notiz:                  [krankenkasse, notiz].filter(Boolean).join(' · ') || null,
      created_by:             ctx.userId,
    }).select('*').single();
    if (error) return res.status(500).json({ error: error.message });

    // Der Trigger kann `abrechnung.status`/`paid_at` gerade geändert haben —
    // frisch nachlesen, statt den Stand von vor dem INSERT zurückzugeben.
    const [kopfRes, zahlungRes, zeilenRes] = await Promise.all([
      supabase.from('abrechnung').select('status, paid_at').eq('id', ctx.abrechnung.id).maybeSingle(),
      supabase.from('abrechnung_zahlung').select('betrag_eur').eq('abrechnung_id', ctx.abrechnung.id),
      supabase.from('abrechnung_zeile').select('netto_eur, absetzung_eur').eq('abrechnung_id', ctx.abrechnung.id),
    ]);
    const kopf = { ...ctx.abrechnung, ...(kopfRes.data || {}) };

    logAccess(supabase, {
      userId: ctx.userId, ownerId: ctx.tenantId, ip: req.ip,
      userAgent: req.headers['user-agent'],
      method: 'POST', path: req.path, resource: 'abrechnung_zahlung', resourceId: neu.id,
      action: 'create', statusCode: 200,
      metadata: { abrechnung_id: ctx.abrechnung.id, art, betrag_eur: betrag, datum },
    });

    return res.json({
      ok: true,
      zahlung: neu,
      status: kopf.status,
      paidAt: kopf.paid_at,
      geld: geldstand(kopf, zeilenRes.data || [], zahlungRes.data || []),
    });
  } catch (e) {
    console.error('[abrechnung/zahlung:post]', e);
    return res.status(500).json({ error: e.message });
  }
});

// ---------- Sprint 7-1: position list + per-prescription override ----------

// Public list of physio positions for UI pickers.
// Authed (any logged-in user) — data is bundeseinheitlich, not tenant-specific.
router.get('/positions', async (req, res) => {
  try {
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    // Return the template list. UI shows x/label/kat; preis is informational.
    // `zuzahlung` fehlte hier — dadurch war _posLookup.zuzahlung im Dashboard
    // immer undefined und die Abrechnungs-Vorschau rechnete stur brutto × 10 %.
    // Zuzahlungsfreie Positionen (null) wurden dem Therapeuten also mit
    // Zuzahlung angezeigt, obwohl die gedruckte Rechnung 0 € auswies.
    // Preisfenster nach Datum (?date=JJJJ-MM-TT, sonst heute Europe/Berlin).
    // Bis 09.12.2026 immer das NEUESTE Fenster — mit dem Fenster ab 01.01.2027
    // hätte die Abrechnungs-Vorschau schon im Dezember 2027er-Preise gezeigt.
    const stichtag = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query?.date || '')) ? String(req.query.date) : berlinHeute();
    // Liste des eigenen Fachbereichs (?bereich=… oder Sektor der Praxis). Die Podologie hat ihre
    // eigene Route und bekommt hier wie bisher die Physio-Liste.
    let sektor = typeof req.query?.bereich === 'string' ? req.query.bereich : '';
    if (!sektor) {
      const { data: profil, error: profilErr } = await supabase
        .from('profiles').select(kontoZugangSelect('sector')).eq('id', u.user.id).maybeSingle();
      if (profilErr) throw profilErr;
      sektor = profil?.sector || '';
      if (profil?.role === 'employee' && profil.owner_id) {
        const { data: inhaber } = await supabase.from('profiles').select('sector').eq('id', profil.owner_id).maybeSingle();
        sektor = inhaber?.sector || sektor;
      }
    }
    const kanon = fachbereichAusSektor(sektor);
    const alleFenster = preisfensterFuer(kanon === 'podo' ? 'physio' : kanon);
    const fenster = alleFenster.find(f => f.gueltig_ab <= stichtag && f.gueltig_bis >= stichtag)
      || (stichtag < alleFenster[0].gueltig_ab ? alleFenster[0] : alleFenster[alleFenster.length - 1]);
    // Ergotherapie: was nicht abgerechnet werden kann, steht nicht zur Auswahl.
    const waehlbar = kanon === 'ergo'
      ? fenster.positionen.filter(p => !ergoSperre({ position: p, zweck: 'speichern' }))
      : fenster.positionen;
    const list = waehlbar.map(p => ({
      x:         p.x,
      label:     p.label,
      kat:       p.kat,
      preis:     p.preis,
      zuzahlung: p.zuzahlung,                  // Betrag je Einheit, null = frei
      zuzahlung_frei: p.zuzahlung === null && p.preis !== null,  // explizit: "frei" ist nicht "unbekannt"
      gruppe:    !!p.gruppe,
      telemed:   !!p.telemed,
    }));
    res.set('Cache-Control', 'private, max-age=3600');
    res.set('Vary', 'Authorization');   // Liste hängt am Konto: Kontowechsel im selben Browser
    return res.json({ ok: true, positions: list, gueltig_ab: fenster.gueltig_ab, gueltig_bis: fenster.gueltig_bis });
  } catch (e) {
    console.error('[billing/positions]', e);
    return res.status(e.status || 500).json({ error: e.message });
  }
});

// Podologie position list for UI pickers.
// Query param: ?diagnosegruppe=DF|NF|QF|UI1|UI2&date=YYYY-MM-DD (both optional)
router.get('/positions/podologie', async (req, res) => {
  try {
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { diagnosegruppe, date, verordnungsdatum } = req.query;
    const dateStr = typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date
      : new Date().toISOString().slice(0, 10);
    const voStr = typeof verordnungsdatum === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(verordnungsdatum)
      ? verordnungsdatum
      : null;

    let list;
    if (diagnosegruppe) {
      list = getPodologiePositionenFuerDiagnosegruppe(String(diagnosegruppe), dateStr, { verordnungsdatum: voStr });
    } else {
      const all = PODOLOGIE_PREISFENSTER.flatMap(f => f.positionen);
      list = all.filter(p =>
        p.gueltig_ab <= dateStr &&
        p.gueltig_bis >= dateStr &&
        (!voStr || istPodologiePositionZulaessigFuerVerordnung(p, voStr))
      );
    }

    res.set('Cache-Control', 'private, max-age=3600');
    return res.json({ ok: true, date: dateStr, verordnungsdatum: voStr, positions: list });
  } catch (e) {
    console.error('[billing/positions/podologie]', e);
    return res.status(500).json({ error: e.message });
  }
});

// Override heilmittel_position on a single 'bereit' prescription before billing.
router.patch('/prescription/:id/position', async (req, res) => {
  try {
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;

    const { position } = req.body || {};
    if (!position || typeof position !== 'string') {
      return res.status(400).json({ error: 'position required (X-template, e.g. "X0501")' });
    }
    // Tenant + status guard: only the owner's prescriptions, only while still 'bereit'.
    const { data: rx, error: rxErr } = await supabase
      .from('prescriptions')
      .select('id, owner_id, business_id, abrechnung_status, therapie_bereich, is_blanko')
      .eq('id', req.params.id)
      .maybeSingle();
    // Fremder Mandant: dieselbe Antwort wie „gibt es nicht“.
    if (rxErr || !rx || rx.owner_id !== tenantId) return res.status(404).json({ error: 'Prescription not found' });
    if (profile.role !== 'owner' && await ohneRechtAnAllenPraxen(res, { userId: u.user.id, role: profile.role, tenantId, token }, [rx])) return;
    if (rx.abrechnung_status !== 'bereit') {
      return res.status(409).json({
        error: `Prescription nicht mehr änderbar (status: ${rx.abrechnung_status || 'offen'})`,
      });
    }

    // Gegen die Liste des eigenen Fachbereichs prüfen — Vorlage (X0501) oder Nummer (20501).
    let sektor = rx.therapie_bereich;
    if (!sektor) {
      const { data: inhaber, error: inhaberErr } = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
      if (inhaberErr) throw inhaberErr;
      sektor = inhaber?.sector;
    }
    const kanon = fachbereichAusSektor(sektor);
    const listenBereich = kanon === 'podo' ? 'physio' : kanon;
    const neuestesFenster = preisfensterFuer(listenBereich).at(-1).positionen;
    const eigeneNummer = /^\d{5}$/.test(position)
      && (listenBereich === 'physio' || !!findeBereichPosition(listenBereich, position));
    const ergoPosition = kanon === 'ergo' ? findeBereichPosition('ergo', position) : null;
    const sperre = ergoPosition && ergoSperre({ position: ergoPosition, blanko: rx.is_blanko, zweck: 'speichern' });
    if (sperre) return res.status(422).json({ error: sperre.message, code: sperre.code });
    const entry = neuestesFenster.find(p => p.x === position)
      || (eigeneNummer ? neuestesFenster.find(p => p.x === 'X' + position.slice(1)) : null)
      || ergoPosition;   // § 125a auf einer Blankoverordnung steht nicht in der Liste nach § 125
    if (!entry) {
      return res.status(400).json({ error: `Unknown Positionsnummer: ${position}` });
    }
    // Persist template form (X-prefixed) — DTA builder resolves prefix per Abrechnungscode.
    const storeValue = entry.x;

    const { error: upErr } = await supabase
      .from('prescriptions')
      .update({ heilmittel_position: storeValue })
      .eq('id', req.params.id);
    if (upErr) return res.status(500).json({ error: upErr.message });

    return res.json({
      ok: true,
      id: req.params.id,
      heilmittel_position: storeValue,
      label: entry.label,
    });
  } catch (e) {
    console.error('[billing/prescription/position]', e);
    return res.status(e.status || 500).json({ error: e.message });
  }
});

// GET /api/billing/prescription/:id/zuzahlungsrechnung
// Renders print-ready co-payment invoice for a patient's prescription
router.get('/prescription/:id/zuzahlungsrechnung', async (req, res) => {
  try {
    // ---- Auth ----
    // Query-Token nötig: die Rechnung wird per window.open() in einem neuen Tab
    // geöffnet, dort kann kein Authorization-Header gesetzt werden. Gleiche
    // Regelung wie bei GET /prescription/:id/rechnung weiter unten.
    const authHdr = req.headers.authorization || '';
    const token = authHdr.startsWith('Bearer ') ? authHdr.slice(7) : (req.query.token || null);
    if (!token) return res.status(401).send('Nicht autorisiert');
    const { data: { user }, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !user) return authFehlerAntwort(res, uErr, 'Ungültiges Token');

    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(kontoZugangSelect(`business_name, phone, city, zip, street, house_number, ik_number, praxis_logo_url, invoice_footer_text, sector, ${PRAXIS_DRUCK_FELDER}`))
      .eq('id', user.id).single();
    if (pErr || !profile) return res.status(403).send('Profil nicht gefunden');
    const zugang = pruefeKontoZugang(profile, user.id);
    if (!zugang.ok) return res.status(zugang.status).send(zugang.error);
    const tenantId = zugang.tenantId;

    // Praxis-Stammdaten hängen am Inhaber, nicht am druckenden Mitarbeiter.
    // Vorher wurde nur der Sector nachgeladen — Bankverbindung, Steuernummer
    // und Anschrift kamen aus dem (leeren) Mitarbeiterprofil.
    let praxisProfil = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase
        .from('profiles')
        .select(`business_name, phone, city, zip, street, house_number, ik_number, praxis_logo_url, invoice_footer_text, sector, ${PRAXIS_DRUCK_FELDER}`)
        .eq('id', tenantId).maybeSingle();
      if (op) praxisProfil = { ...profile, ...op };
    }
    const tenantSector = praxisProfil.sector || 'physiotherapy';

    // ---- Fetch owner's default Zuzahlung vorlage for custom hinweis/fusszeile ----
    const { data: vorlage } = await supabase
      .from('document_vorlagen')
      .select('content_json')
      .eq('owner_id', tenantId)
      .eq('vorlage_type', 'quittung_zuzahlung')
      .eq('is_default', true)
      .maybeSingle();
    // Zuzahlungsbeleg = Kleinbetragsrechnung (§ 33 UStDV): Name + Anschrift Pflicht, Steuernummer
    // erst über 250 € (Prüfung nach der Summe unten), IBAN nie (legal-de 21.10.2026).
    const fehlend = fehlendePflichtangaben(praxisProfil);
    if (fehlend.length > 0) {
      res.set('Content-Type', 'text/html; charset=utf-8');
      return res.status(400).send(pflichtangabenHinweisHtml(fehlend));
    }

    const vorlagenJson = vorlage?.content_json || {};
    const customHinweis = vorlagenJson.hinweis || null;
    const customFusszeile = vorlagenJson.fusszeile || null;
    const zahlungszielTage = parseInt(vorlagenJson.zahlungsziel_tage, 10) || 14;

    // ---- Fetch Prescription + Leads + Arzt + Sessions ----
    const { data: rx, error: rxErr } = await supabase
      .from('prescriptions')
      .select(`
        *,
        leads:patient_id (first_name, last_name, geburtsdatum, versichertennummer, krankenkasse, street, plz, city),
        aerzte:arzt_id (arzt_name),
        prescription_sessions (${SOLL_SITZUNGSFELDER})
      `)
      .eq('id', req.params.id)
      .single();

    if (rxErr || !rx) return res.status(404).send('Rezept nicht gefunden');
    if (rx.owner_id !== tenantId) return res.status(403).send('Kein Zugriff');

    // ---- Soll ----
    // Dieselbe Funktion wie Anzeige und Kasse (Ops #419). Physio/Ergo: volle Menge ab dem ersten Termin,
    // noch nicht erbrachte Zeilen tragen `geplant`. JEDE Leistung an ihrem EIGENEN Leistungsdatum (O-97);
    // `position_frei` gilt je Position (O-101), `tag_frei` je Leistungstag (Befreiung/Alter, H1).
    let zuSoll;
    try { zuSoll = await ermittleZuzahlungSoll({ supabase, rx, tenantId, sector: tenantSector }); }
    catch (e) { console.error('[zuzahlungsrechnung/soll]', e?.code || e?.name || 'Fehler'); return res.status(e?.status || 500).type('text/plain').send(e?.status ? e.message : 'Behandlungen konnten nicht geladen werden'); }
    if (zuSoll.quelle === 'keine_gesetzliche') return res.status(422).type('text/plain').send(KEINE_GESETZLICHE_ZUZAHLUNG);
    if ((zuSoll.volleMenge && zuSoll.unbekannt) || preisFehltErgoLogo(zuSoll, rx, tenantSector)) return res.status(422).type('text/plain').send(PREIS_FEHLT);
    const doneSessions = zuSoll.erbracht.sitzungen.filter(s => !s.geplant);
    const resolvedSessions = zuSoll.zeilen;
    const totals = sollFuerBeleg(zuSoll);
    // Über 250 € keine Kleinbetragsrechnung mehr → Steuernummer/USt-IdNr. Pflicht (§ 14 Abs. 4 UStG).
    { const fehlendGross = fehlendePflichtangaben(praxisProfil, { betrag: totals?.gesZuzahlung });
      if (fehlendGross.length > 0) { res.set('Content-Type', 'text/html; charset=utf-8'); return res.status(400).send(pflichtangabenHinweisHtml(fehlendGross)); } }

    const printSessions = resolvedSessions.map(({ session: s, preis_eur, zuzahlung_eur, position_frei, tag_frei, label }) => ({
      session_id: s.id,
      datum: s.geplant ? null : s.done_at,   // noch nicht erbracht: kein Leistungsdatum behaupten
      ...(s.geplant ? { geplant: true } : {}),
      position: s.code,
      bezeichnung: label || rx.heilmittel || bereichTexte(sektorDerVerordnung(rx, tenantSector)).leistung,
      brutto: preis_eur,
      zuzahlung: (tag_frei || position_frei) ? 0 : zuzahlung_eur
    }));

    const praxisDruck = {
      // Nie die BSNR des Arztes als Praxis-IK drucken (gkv-302, 09.10.2026): fehlt die IK, bleibt das Feld leer.
      ...praxisKopf(praxisProfil, { ersatzEmail: tenantId === user.id ? user.email : '' }),
      steuernummer: praxisProfil.steuernummer || '',
      ust_id: praxisProfil.ust_id || '',
    };
    const patientDruck = {
      nachname: rx.leads?.last_name || '',
      vorname: rx.leads?.first_name || '',
      strasse: rx.leads?.street || '',
      plz: rx.leads?.plz || '',
      ort: rx.leads?.city || '',
      geburtsdatum: rx.leads?.geburtsdatum || '',
      kvnr: rx.leads?.versichertennummer || ''
    };
    const verordnungDruck = {
      ausstellungsdatum: rx.ausstellungsdatum,
      krankenkasse: rx.leads?.krankenkasse,
      arzt: rx.aerzte?.arzt_name || 'Hausarzt'
    };

    // 0078: ZU ist ein festgeschriebener invoices-Beleg (GoBD § 147 Abs. 1 Nr. 4 AO, legal-de 10.10.2026,
    // wissensbank/SPEC-RULES.md „Zuzahlungsaufforderung (ZU) = VKZ-03-Urbeleg" für § 43c SGB V).
    // Wenn noch keine 'done'-Sitzungen vorliegen -> Vorschau wie bisher, aber Nummer "Vorschau — noch nicht ausgestellt", NICHTS speichern.
    // Physio/Ergo: schon kassiert (fällig am ersten Behandlungstag, also VOR der Sitzung) -> echter Beleg.
    // Maßgeblich ist das Kassenbuch: `zuzahlung_kassiert_am` setzt der Browser schon vor der Buchung.
    let vorabKassiert = false;
    if (doneSessions.length === 0 && zuSoll.volleMenge && rx.zuzahlung_kassiert_am && zuSoll.soll > 0) {
      const { data: belege, error: belegErr } = await supabase.from('belegliste').select('amount_eur')
        .eq('owner_id', tenantId).eq('prescription_id', rx.id).in('type', SALDO_BELEGARTEN);
      if (belegErr) return res.status(500).type('text/plain').send('Kassenbuch konnte nicht geladen werden');
      vorabKassiert = Math.round((belege || []).reduce((sum, b) => sum + Number(b.amount_eur || 0), 0) * 100) > 0;
    }
    if (doneSessions.length === 0 && !vorabKassiert) {
      const html = renderZuzahlungsrechnung({
        praxis: praxisDruck,
        patient: patientDruck,
        verordnung: verordnungDruck,
        rechnung: {
          nummer: 'Vorschau — noch nicht ausgestellt',
          datum: new Date(),
          faelligkeit: new Date(Date.now() + zahlungszielTage * 24 * 60 * 60 * 1000)
        },
        sessions: sitzungenFuerDruck(rx, tenantSector, printSessions),
        totals,
        bankverbindung: buildBankverbindung(praxisProfil),
        logoUrl: praxisProfil.praxis_logo_url || '',
        invoiceFooterText: customFusszeile || praxisProfil.invoice_footer_text || '',
        hinweisText: customHinweis
      });

      res.set('Content-Type', 'text/html; charset=utf-8');
      if (req.query.print === '1') {
        return res.send(html.replace(
          '</body>',
          '<script>window.addEventListener("load",function(){window.print();});<\/script></body>'
        ));
      }
      return res.send(html);
    }

    // Sonst aktive ZU suchen:
    // invoices mit prescription_id = rx.id, invoice_type = 'zuzahlung', storno_von IS NULL, status <> 'cancelled', owner_id = tenantId (maybeSingle).
    let { data: aktiveZu, error: zuErr } = await ladeAktivenZuBeleg(supabase, { prescriptionId: rx.id, tenantId });

    if (zuErr) {
      console.error('[zuzahlungsrechnung/aktiveZu]', zuErr);
      return res.status(500).send('Fehler beim Laden des Zuzahlungsbelegs: ' + zuErr.message);
    }

    if (!aktiveZu) {
      // Keine vorhanden -> baueZuBelegZeile INSERT .select('*').single()
      const zeile = baueZuBelegZeile({
        tenantId,
        rx,
        praxisDruck,
        patientDruck,
        verordnungDruck,
        printSessions,
        totals,
        zahlungszielTage,
        hinweisText: customHinweis,
        invoiceFooterText: customFusszeile || praxisProfil.invoice_footer_text || '',
        logoUrl: praxisProfil.praxis_logo_url || '',
        bankverbindung: buildBankverbindung(praxisProfil),
      });

      const { data: inserted, error: insErr } = await supabase
        .from('invoices')
        .insert(zeile)
        .select('*')
        .single();

      if (insErr) {
        if (insErr.code === '23505') {
          // Gleichzeitiger Druck -> aktive Zeile erneut lesen
          const { data: retry, error: retryErr } = await supabase
            .from('invoices')
            .select('*')
            .eq('prescription_id', rx.id)
            .eq('invoice_type', 'zuzahlung')
            .is('storno_von', null)
            .neq('status', 'cancelled')
            .eq('owner_id', tenantId)
            .single();
          if (retryErr || !retry) {
            console.error('[zuzahlungsrechnung/retry23505]', retryErr);
            return res.status(500).send('Fehler beim Laden des Zuzahlungsbelegs nach Konflikt: ' + (retryErr?.message || 'Nicht gefunden'));
          }
          aktiveZu = retry;
        } else {
          console.error('[zuzahlungsrechnung/insert]', insErr);
          return res.status(500).send('Fehler beim Erstellen des Zuzahlungsbelegs: ' + insErr.message);
        }
      } else {
        aktiveZu = inserted;
      }
    } else {
      // Vorhanden: prüfen ob veraltet und nicht bezahlt
      const veraltet = zuBelegVeraltet(aktiveZu, { printSessions, totals, nurBetrag: zuSoll.volleMenge });
      const istBezahlt = aktiveZu.payment_status === 'paid' || aktiveZu.status === 'paid';

      if (veraltet && !istBezahlt) {
        // Vorhanden und veraltet und NICHT bezahlt -> Gegenbeleg INSERT, Original stornieren, neue Zeile INSERT
        const { data: existingGegen, error: egErr } = await supabase
          .from('invoices')
          .select('id')
          .eq('storno_von', aktiveZu.id)
          .maybeSingle();

        if (egErr) {
          console.error('[zuzahlungsrechnung/checkGegenbeleg]', egErr);
          return res.status(500).send('Fehler bei Prüfung des Gegenbelegs: ' + egErr.message);
        }

        if (!existingGegen) {
          const gegenZeile = baueGegenbeleg(aktiveZu);
          const { error: gbErr } = await supabase
            .from('invoices')
            .insert(gegenZeile);
          if (gbErr && gbErr.code !== '23505') {
            console.error('[zuzahlungsrechnung/insertGegenbeleg]', gbErr);
            return res.status(500).send('Fehler beim Erstellen des Storno-Gegenbelegs: ' + gbErr.message);
          }
        }

        const { error: cancelErr } = await supabase
          .from('invoices')
          .update({
            status: 'cancelled',
            storno_grund: 'Sitzungen/Betrag geändert — ersetzt',
            storno_am: berlinHeute(),
          })
          .eq('id', aktiveZu.id);

        if (cancelErr) {
          console.error('[zuzahlungsrechnung/cancelOriginal]', cancelErr);
          return res.status(500).send('Fehler beim Stornieren des alten Zuzahlungsbelegs: ' + cancelErr.message);
        }

        const neueZeile = baueZuBelegZeile({
          tenantId,
          rx,
          praxisDruck,
          patientDruck,
          verordnungDruck,
          printSessions,
          totals,
          zahlungszielTage,
          hinweisText: customHinweis,
          invoiceFooterText: customFusszeile || praxisProfil.invoice_footer_text || '',
          logoUrl: praxisProfil.praxis_logo_url || '',
          bankverbindung: buildBankverbindung(praxisProfil),
        });

        const { data: neuInserted, error: neuErr } = await supabase
          .from('invoices')
          .insert(neueZeile)
          .select('*')
          .single();

        if (neuErr) {
          console.error('[zuzahlungsrechnung/insertNeu]', neuErr);
          return res.status(500).send('Fehler beim Erstellen des neuen Zuzahlungsbelegs: ' + neuErr.message);
        }

        aktiveZu = neuInserted;
      }
      // Vorhanden und veraltet aber bezahlt -> gespeicherte Zeile drucken (nicht ersetzen)
    }

    // Kassiert, Beleg steht aber noch offen (Nachziehen nach dem Kassieren schlug fehl) -> jetzt bezahlt.
    // Nur Status/Zahlung — Inhalt bleibt festgeschrieben; keine Belegliste-Buchung (die hat das Kassieren).
    if (rx.zuzahlung_kassiert_am && aktiveZu.status === 'sent' && aktiveZu.payment_status !== 'paid') {
      const nachgezogen = { ...baueZuBelegZeile({ tenantId, rx, printSessions: [], totals: {} }) };
      const { data: bezahlt, error: payErr } = await supabase
        .from('invoices')
        .update({ status: 'paid', payment_status: 'paid', paid_at: nachgezogen.paid_at, payment_method: nachgezogen.payment_method })
        .eq('id', aktiveZu.id)
        .select('*')
        .single();
      if (payErr) {
        console.error('[zuzahlungsrechnung/nachziehenBezahlt]', payErr);
      } else if (bezahlt) {
        aktiveZu = bezahlt;
      }
    }

    // Gedruckt wird IMMER aus der gespeicherten Zeile über zuDruckDaten(row) -> renderZuzahlungsrechnung
    const druckDaten = zuDruckDaten(aktiveZu);
    druckDaten.sessions = sitzungenFuerDruck(rx, tenantSector, druckDaten.sessions);
    const html = renderZuzahlungsrechnung(druckDaten);

    res.set('Content-Type', 'text/html; charset=utf-8');
    // ?print=1 → der Druckdialog geht von selbst auf. Aus dem Seitenbereich des
    // Terminkalenders soll ein Klick auf das Euro-Zeichen direkt drucken, statt
    // den Umweg über die Vorlagen zu nehmen (Beta-2, 12.08.2026).
    if (req.query.print === '1') {
      return res.send(html.replace(
        '</body>',
        '<script>window.addEventListener("load",function(){window.print();});<\/script></body>'
      ));
    }
    return res.send(html);
  } catch (e) {
    console.error('[zuzahlungsrechnung/print]', e);
    return res.status(500).send('Server-Fehler: ' + e.message);
  }
});

// GET /api/billing/prescription/:id/rechnung?type=TYPE
// Renders print-ready document for rzg_quittung or rezeptvorderseite.
// Rechnungsarten (rechnung_privat|selbstzahler|sonder|bg) werden mit 410 abgewiesen
// (Rechnungen entstehen ausschließlich im Rechnungs-Editor, gkv-302 09.10.2026).
router.get('/prescription/:id/rechnung', async (req, res) => {
  // rechnung_eigenanteil ist bewusst NICHT dabei: die Vorlage rechnete den
  // vollen Positionspreis ab statt des Eigenanteils, also eine Überforderung
  // gegenüber dem Patienten. Der Typ kommt zurück, sobald die Berechnung steht
  // (Konsey 2026-08-12).
  const VALID_TYPES = ['rechnung_privat','rechnung_selbstzahler',
                       'rechnung_sonder','rechnung_bg','rzg_quittung','rezeptvorderseite'];
  // Belege mit Rechnungscharakter — nur hier greifen die Pflichtangaben.
  // rzg_quittung und rezeptvorderseite sind Quittung bzw. Kopie, keine Rechnung.
  const RECHNUNGS_TYPEN = ['rechnung_privat','rechnung_selbstzahler','rechnung_sonder','rechnung_bg'];
  const type = req.query.type;
  if (!type || !VALID_TYPES.includes(type)) {
    return res.status(400).send('Ungültiger Dokumenttyp');
  }

  // Doppelabrechnung GKV verhindern (gkv-302 09.10.2026, KHS §4):
  // Verordnungsbezogene RE-<uuid>-Rechnungen sind stillgelegt. Rechnungen entstehen
  // nur noch GoBD-konform im Rechnungs-Editor (invoices, Nummernkreis, Festschreibung).
  if (RECHNUNGS_TYPEN.includes(type)) {
    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.status(410).send('<p style="font-family:sans-serif">Rechnungen werden nur noch im Rechnungs-Editor erstellt (fortlaufende Nummer, festgeschrieben). Bitte unter „Rechnungen" öffnen.</p>');
  }

  try {
    // ---- Auth ----
    const authHdr = req.headers.authorization || '';
    const token = authHdr.startsWith('Bearer ') ? authHdr.slice(7) : (req.query.token || null);
    if (!token) return res.status(401).send('Nicht autorisiert');
    const { data: { user }, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !user) return authFehlerAntwort(res, uErr, 'Ungültiges Token');

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(kontoZugangSelect(`business_name, phone, city, zip, street, house_number, ik_number, praxis_logo_url, invoice_footer_text, sector, ${PRAXIS_DRUCK_FELDER}`))
      .eq('id', user.id).single();
    if (pErr || !profile) return res.status(403).send('Profil nicht gefunden');
    const zugang = pruefeKontoZugang(profile, user.id);
    if (!zugang.ok) return res.status(zugang.status).send(zugang.error);
    const tenantId = zugang.tenantId;

    // Praxis-Stammdaten hängen am Inhaber, nicht am druckenden Mitarbeiter.
    // Vorher wurde nur der Sector nachgeladen — Bankverbindung, Steuernummer
    // und Anschrift kamen aus dem (leeren) Mitarbeiterprofil.
    let praxisProfil = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase
        .from('profiles')
        .select(`business_name, phone, city, zip, street, house_number, ik_number, praxis_logo_url, invoice_footer_text, sector, ${PRAXIS_DRUCK_FELDER}`)
        .eq('id', tenantId).maybeSingle();
      if (op) praxisProfil = { ...profile, ...op };
    }
    const tenantSector = praxisProfil.sector || 'physiotherapy';

    // ---- Owner's default vorlage for this type ----
    const { data: vorlage } = await supabase
      .from('document_vorlagen')
      .select('content_json')
      .eq('owner_id', tenantId)
      .eq('vorlage_type', type)
      .eq('is_default', true)
      .maybeSingle();
    const cj = vorlage?.content_json || {};

    // ---- Fetch Prescription + Patient + Arzt + Sessions ----
    // `patientennummer` gehoert zur Belegnummer auf dem Urbeleg (Richtlinien-Text
    // 20.11.2006 § 4 Abs. 1: die Nummer des Datensatzes muss auf dem Beleg stehen).
    const { data: rx, error: rxErr } = await supabase
      .from('prescriptions')
      .select(`
        *,
        leads:patient_id (first_name, last_name, geburtsdatum, versichertennummer, krankenkasse, street, plz, city, patientennummer),
        aerzte:arzt_id (arzt_name),
        prescription_sessions (${SOLL_SITZUNGSFELDER})
      `)
      .eq('id', req.params.id)
      .single();

    if (rxErr || !rx) return res.status(404).send('Rezept nicht gefunden');
    if (rx.owner_id !== tenantId) return res.status(403).send('Kein Zugriff');

    // ---- Shared data ----
    const praxisData = {
      ...praxisKopf(praxisProfil, { ersatzEmail: tenantId === user.id ? user.email : '' }),
      steuernummer: praxisProfil.steuernummer || '',
      ust_id: praxisProfil.ust_id || '',
    };
    const patientData = {
      nachname: rx.leads?.last_name || '',
      vorname: rx.leads?.first_name || '',
      strasse: rx.leads?.street || '',
      plz: rx.leads?.plz || '',
      ort: rx.leads?.city || '',
      geburtsdatum: rx.leads?.geburtsdatum || '',
      kvnr: rx.leads?.versichertennummer || '',
      patientennummer: rx.leads?.patientennummer ?? null
    };
    const verordnungData = {
      ausstellungsdatum: rx.ausstellungsdatum,
      krankenkasse: rx.leads?.krankenkasse || '',
      arzt: rx.aerzte?.arzt_name || 'Hausarzt',
      icd10: icdOhneStrich(rx.icd10),
      heilmittel: leistungFuerMenschen(sektorDerVerordnung(rx, tenantSector), { text: rx.heilmittel }).text,
      frequenz: rx.frequenz || '',
      // Eingefrorene Nummer hat Vorrang; ist noch keine vergeben (Rezept noch
      // nicht abgerechnet), wird sie aus den beiden Zaehlern gebildet. Der
      // UUID-Fallback aus buildBelegnummer() gehoert bewusst NICHT aufs Papier —
      // eine Nummer, die in keiner DTA-Datei steht, wuerde den Anwender in die
      // Irre fuehren.
      belegnummer: rx.belegnummer
        || (rx.leads?.patientennummer && rx.verordnungsnummer
          ? `${rx.leads.patientennummer}-${rx.verordnungsnummer}`
          : '')
    };
    const logoUrl = praxisProfil.praxis_logo_url || '';
    const invoiceFooterText = cj.fusszeile || praxisProfil.invoice_footer_text || '';

    let html = '';

    if (type === 'rezeptvorderseite') {
      html = renderRezeptvorderseite({
        praxis: praxisData,
        patient: patientData,
        verordnung: verordnungData,
        logoUrl,
        praxisZusatz: praxisZusatzFuer(cj.praxis_zusatz, tenantSector),
        stempelHinweis: cj.stempel_hinweis || null,
        // Der Ausdruck ist kein Original-Vordruck Muster 13. Ohne diesen
        // Hinweis entsteht der Eindruck, das Blatt sei abrechnungsfähig.
        kopieHinweis: 'Kopie — nicht zur Vorlage bei der Krankenkasse'
      });

    } else if (type === 'rzg_quittung') {
      // Gleiches Soll wie Zuzahlungsrechnung, Anzeige und Kasse (Ops #419). Nur hier: die Vorderseite braucht keines.
      let zuSoll;
      try { zuSoll = await ermittleZuzahlungSoll({ supabase, rx, tenantId, sector: tenantSector }); }
      catch (e) { console.error('[rechnung/print/soll]', e?.code || e?.name || 'Fehler'); return res.status(e?.status || 500).type('text/plain').send(e?.status ? e.message : 'Behandlungen konnten nicht geladen werden'); }
      const resolvedSessions = zuSoll.zeilen;
      if (zuSoll.quelle === 'keine_gesetzliche') return res.status(422).type('text/plain').send(KEINE_GESETZLICHE_ZUZAHLUNG);
      if ((zuSoll.volleMenge && zuSoll.unbekannt) || preisFehltErgoLogo(zuSoll, rx, tenantSector)) return res.status(422).type('text/plain').send(PREIS_FEHLT);
      const totals = sollFuerBeleg(zuSoll);
      let zahlung;
      try { zahlung = await ladeErhaltenenBetrag(supabase, { tenantId, rxId: rx.id, zuSoll }); }
      catch (e) { console.error('[rechnung/print/kassenbuch]', e?.name || 'Fehler'); return res.status(500).type('text/plain').send(e.message); }
      // Ergo und Logo: Ohne Buchung stünde hier ein errechneter Betrag, den die Kassendatei selbst nicht kennt. Gebuchtes Geld wird quittiert.
      const offen = zahlung.ohneBuchung && ['ergo', 'logo'].includes(fachbereichAusSektor(sektorDerVerordnung(rx, tenantSector)))
        ? alterswechselFehler(rx, rx.leads?.geburtsdatum, (rx.prescription_sessions || []).filter(s => s.status === 'done').map(s => s.done_at),
          fachbereichAusSektor(sektorDerVerordnung(rx, tenantSector))) : null;
      if (offen) return res.status(422).type('text/plain').send(offen.message);
      if (!(zahlung.erhalten > 0)) return res.status(422).type('text/plain').send(KEINE_QUITTUNG);
      const printSessions = sitzungenFuerDruck(rx, tenantSector, resolvedSessions.map(({ session: s, zuzahlung_eur, position_frei, tag_frei, label }) => ({
        datum: s.geplant ? null : s.done_at,
        geplant: !!s.geplant,
        position: s.code,
        bezeichnung: label || rx.heilmittel || bereichTexte(sektorDerVerordnung(rx, tenantSector)).leistung,
        zuzahlung: (tag_frei || position_frei) ? 0 : zuzahlung_eur
      })));
      html = renderRzgQuittung({
        praxis: praxisData,
        patient: patientData,
        verordnung: verordnungData,
        rechnung: {
          nummer: `RZG-${rx.id.slice(0, 8).toUpperCase()}`,
          datum: new Date()
        },
        sessions: printSessions,
        totals,
        zahlung,
        logoUrl,
        invoiceFooterText,
        unterschriftLabel: cj.unterschrift_label || null,
        fusszeile: cj.fusszeile || null
      });
    }

    res.set('Content-Type', 'text/html; charset=utf-8');
    return res.send(html);
  } catch (e) {
    console.error('[rechnung/print]', e);
    return res.status(500).send('Server-Fehler: ' + e.message);
  }
});

// ============================================================================
// GoBD-Compliant Immutable Belegliste Ledger Routes (Feature 4)
// ============================================================================

// GET /api/billing/belegliste - Fetch ledger with filters
router.get('/belegliste', async (req, res) => {
  try {
    // ---- Auth scoping ----
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(KONTO_ZUGANG_FELDER)
      .eq('id', u.user.id)
      .single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const tenantId = zugang.tenantId;
    // R2 Option B: Zahlungsjournal nur für Inhaber oder Mitarbeiter mit Modulrecht 'abrechnung'.
    if (profile.role !== 'owner') {
      const praxen = await praxenFuerPruefung(supabase, { userId: u.user.id, ownerId: tenantId, businessId: null });
      if (!(await hatAbrechnungsRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: tenantId, businessIds: praxen, token }))) {
        return res.status(403).json({ error: 'Keine Berechtigung für die Abrechnung.' });
      }
    }

    // ---- Query building ----
    const { from, to, type, zahlart } = req.query || {};
    const fromDay = from ? berlinTagesgrenzen(from) : null;
    const toDay = to ? berlinTagesgrenzen(to) : null;
    if ((from && !fromDay) || (to && !toDay) || (fromDay && toDay && from > to)) {
      return res.status(400).json({ error: 'Ungültiger Zeitraum. Bitte echte Kalendertage (JJJJ-MM-TT) und von ≤ bis angeben.' });
    }
    // Aufsteigend laden: Eine Zahlung, die währenddessen gebucht wird, hängt hinten an und verschiebt
    // keine Seite (sonst stünde ein Beleg doppelt im Journal). Anzeige: neueste zuerst.
    const journal = alleSeiten((von, bis) => {
      let query = supabase
        .from('belegliste')
        .select('id, owner_id, beleg_nr, type, zahlart, amount_eur, patient_id, prescription_id, abrechnung_id, invoice_id, reference_text, storno_reason, created_at, created_by')
        .eq('owner_id', tenantId)
        .order('beleg_nr', { ascending: true });
      // Zuzahlung/Rechnung nach angezeigter Art filtern (F-J1): beide Typen laden, unten nach Rechnungsart trennen.
      if (ART_NACH_RECHNUNG.includes(type)) query = query.in('type', ART_NACH_RECHNUNG);
      else if (type && type !== 'all') query = query.eq('type', type);
      // Zahlart-Filter (Ops #271, 08.09.2026): seit belegliste ein Belegjournal
      // ist (jede Zahlart, nicht nur bar), holt dieser Filter die Barzahlungen
      // wieder einzeln heraus.
      if (zahlart && zahlart !== 'all') query = query.eq('zahlart', zahlart);
      if (fromDay) query = query.gte('created_at', fromDay.von);
      if (toDay) query = query.lt('created_at', toDay.bisExklusiv);
      return query.range(von, bis);
    });

    // "Bereits storniert" unabhaengig vom Filter: Storno-Zeilen des Mandanten, per storno_von
    // oder (Altbestand ohne Verweis) per Belegnummer im Referenztext.
    const stornoZeilen = alleSeiten((von, bis) => supabase
      .from('belegliste')
      .select('storno_von, reference_text')
      .eq('owner_id', tenantId)
      .eq('type', 'storno')
      .order('beleg_nr', { ascending: true })
      .range(von, bis));

    // Rezept-Saldo-Storno bindet sich im Altbestand an kein einzelnes Original (storno_von NULL):
    // Verfolgt die Historie je Rezept in Belegnummern-Reihenfolge, damit nach erneutem Kassieren
    // bereits ausgeglichene Altbelege als storniert markiert bleiben (F9).
    const saldoZeilen = alleSeiten((von, bis) => supabase
      .from('belegliste')
      .select('id, beleg_nr, prescription_id, amount_eur, type, storno_von')
      .eq('owner_id', tenantId)
      .in('type', SALDO_BELEGARTEN)
      .order('beleg_nr', { ascending: true })
      .range(von, bis));

    const [rows, stornos, saldoRows] = await Promise.all([journal, stornoZeilen, saldoZeilen]);
    const storniertIds = new Set(stornierteZuzahlungIdsAusHistorie(saldoRows));
    const storniertNr = new Set();
    for (const s of stornos) {
      if (s.storno_von) storniertIds.add(s.storno_von);
      const m = typeof s.reference_text === 'string' ? /^STORNO für Beleg-Nr: ([1-9]\d{0,14}) \(/.exec(s.reference_text) : null;
      if (m) storniertNr.add(Number(m[1]));
    }

    const anzeige = await mitAnzeigeArt(rows, tenantId, type);
    return res.json(anzeige.reverse().map(r => ({
      ...r,
      bereits_storniert: r.type !== 'storno' && (
        storniertIds.has(r.id) || storniertNr.has(Number(r.beleg_nr))),
    })));
  } catch (e) {
    console.error('[belegliste/get]', e);
    return res.status(500).json({ error: 'Server-Fehler: ' + e.message });
  }
});

// POST /api/billing/belegliste - Insert a transaction record
const PREIS_FEHLT = 'Für eine Leistung dieser Verordnung steht kein Vertragspreis im Katalog. '
  + 'Bitte Positionsnummer in der Verordnung prüfen oder den Betrag über „Zuzahlung korrigieren“ festlegen.';

/**
 * Summen für den gedruckten Beleg: Soll plus ein Satz zur Grundlage (nur Physio/Ergo, solange offen ist,
 * ob die Serie zu Ende geht) und bereits geleistete Zahlungen.
 */
function sollFuerBeleg(zuSoll) {
  const { totals, quelle, einheiten, volleMenge, abzug, forderung } = zuSoll;
  if (!volleMenge) return totals;
  const pauschale = Number(totals.pauschZuzahlung || 0).toFixed(2).replace('.', ',');
  return {
    ...totals,
    ...(quelle === 'verordnet' && totals.gesZuzahlung > 0
      ? { grundlage: `Fällig am 1. Behandlungstag für die verordnete Menge: ${einheiten} ${einheiten === 1 ? 'Einheit' : 'Einheiten'} + ${pauschale} € Verordnungspauschale.` } : {}),
    ...(abzug > 0 ? { bereitsGezahlt: abzug, offen: forderung } : {}),
  };
}

/** Belegzeilen mit echter Positionsnummer und Text ohne Code (Ergo/Logo); der gespeicherte Beleg bleibt unverändert. */
function sitzungenFuerDruck(rx, sector, sessions) {
  const bereich = sektorDerVerordnung(rx, sector);
  return (sessions || []).map((s) => {
    const { position, text } = leistungFuerMenschen(bereich, { position: s.position, text: s.bezeichnung });
    return { ...s, position, bezeichnung: text };
  });
}

router.post('/belegliste', async (req, res) => {
  try {
    // ---- Auth scoping ----
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(KONTO_ZUGANG_FELDER)
      .eq('id', u.user.id)
      .single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const tenantId = zugang.tenantId;

    // ---- Input Validation ----
    const { type, reference_text, storno_reason, original_id } = req.body || {};
    let { amount_eur, patient_id, prescription_id, abrechnung_id, zahlart } = req.body || {};
    let invoice_id = null;
    let storno_von = null;

    if (type === 'storno') {
      // R2 Option B: Kassieren bleibt auch für Therapeuten offen, Storno erfordert Modulrecht 'abrechnung'.
      if (profile.role !== 'owner') {
        const praxen = await praxenFuerPruefung(supabase, { userId: u.user.id, ownerId: tenantId, businessId: null });
        if (!(await hatAbrechnungsRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: tenantId, businessIds: praxen, token }))) {
          return res.status(403).json({ error: 'Keine Berechtigung für Stornierungen in der Abrechnung.' });
        }
      }
      // Identität und Zahlart kommen vom Original, niemals aus dem Browser.
      const legacyMatch = typeof reference_text === 'string'
        ? /^STORNO für Beleg-Nr: ([1-9]\d*) \([\s\S]*\)$/.exec(reference_text) : null;
      const legacyNr = legacyMatch ? Number(legacyMatch[1]) : null;
      if (legacyMatch && !Number.isSafeInteger(legacyNr)) {
        return res.status(400).json({ error: 'Ungültige Originalbelegnummer. Bitte Zahlungsjournal neu laden.' });
      }
      if (original_id || legacyNr) {
        let originalQuery = supabase.from('belegliste')
          .select('id, type, amount_eur, zahlart, patient_id, prescription_id, abrechnung_id, invoice_id')
          .eq('owner_id', tenantId);
        originalQuery = original_id ? originalQuery.eq('id', original_id) : originalQuery.eq('beleg_nr', legacyNr);
        const { data: original, error: originalErr } = await originalQuery.maybeSingle();
        if (originalErr) throw originalErr;
        if (!original) return res.status(404).json({ error: 'Originalbeleg nicht gefunden.' });
        if (original.type === 'storno' || !Number.isFinite(Number(original.amount_eur)) || Number(original.amount_eur) <= 0) {
          return res.status(400).json({ error: 'Nur positive Originalbelege können storniert werden.' });
        }
        amount_eur = -Number(original.amount_eur);
        ({ patient_id, prescription_id, abrechnung_id, invoice_id, zahlart } = original);
        storno_von = original.id;
      } else if (prescription_id) {
        // Alter Rezept-Button storniert den offenen Journalsaldo. Rückwärts-
        // kompatibel bleiben, aber Saldo und Buchungsbezüge serverseitig prüfen.
        const { data: belege, error: belegErr } = await supabase.from('belegliste')
          .select('id, beleg_nr, type, amount_eur, zahlart, patient_id, abrechnung_id, invoice_id, storno_von')
          .eq('owner_id', tenantId).eq('prescription_id', prescription_id)
          .in('type', SALDO_BELEGARTEN);
        if (belegErr) throw belegErr;
        const rows = belege || [];
        const saldo = Math.round(rows.reduce((sum, r) => sum + Number(r.amount_eur), 0) * 100);
        if (!Number.isSafeInteger(saldo) || saldo <= 0 || !Number.isFinite(Number(amount_eur)) || Math.abs(Number(amount_eur) * 100 + saldo) > 0.000001) {
          return res.status(409).json({ error: 'Zahlungssaldo hat sich geändert oder ist bereits ausgeglichen. Bitte neu laden.' });
        }
        const offene = offeneZuzahlungsBelege(rows);
        const basis = offene.length > 0 ? offene : rows;
        for (const field of ['zahlart', 'patient_id', 'abrechnung_id', 'invoice_id']) {
          const values = new Set(basis.map(r => r[field] ?? null));
          if (values.size !== 1) return res.status(409).json({ error: 'Mehrere Zahlarten oder Buchungsbezüge. Bitte Originalbelege einzeln im Zahlungsjournal stornieren.' });
        }
        amount_eur = -saldo / 100;
        ({ patient_id, abrechnung_id, invoice_id, zahlart } = basis[0]);
        // F9: Eindeutiges Einzeloriginal verknüpfen, damit erneutes Kassieren den alten Beleg nicht wieder freigibt.
        if (offene.length === 1 && offene[0].id && Math.round(Number(offene[0].amount_eur) * 100) === saldo) {
          storno_von = offene[0].id;
        }
      } else {
        return res.status(400).json({ error: 'Zum Stornieren wird ein Originalbeleg benötigt. Bitte Zahlungsjournal neu laden.' });
      }
      // Ein reiner Journalbeleg darf den unabhängigen Rechnungs-Zahlungssaldo
      // nicht umgehen. Dafür ist eine gemeinsame Gegenbuchung erforderlich.
      if (invoice_id) return res.status(409).json({ error: 'Rechnungszahlung kann hier nicht storniert werden: Zahlungsbuchung und Rechnungsstatus müssen gemeinsam korrigiert werden.' });
    }

    // „rechnung“ und „ausfall“ sind Abrechnung, „zuzahlung“ kassiert der Empfang. Die Praxis kommt aus der Verordnung;
    // hängt der Beleg an keiner oder zusätzlich an einer Abrechnung, braucht es das Recht an allen Praxen.
    if (profile.role !== 'owner' && (type === 'rechnung' || type === 'ausfall')) {
      const betroffen = [];
      if (prescription_id) {
        const { data: rx, error: rxErr } = await supabase.from('prescriptions').select('business_id').eq('id', prescription_id).eq('owner_id', tenantId).maybeSingle();
        if (rxErr) throw rxErr;
        if (!rx) return res.status(404).json({ error: 'Verordnung nicht gefunden.' });
        betroffen.push(rx);
      }
      if (!prescription_id || abrechnung_id) betroffen.push({ business_id: null });
      if (await ohneRechtAnAllenPraxen(res, { userId: u.user.id, role: profile.role, tenantId, token }, betroffen)) return;
    }

    const validation = validateBelegEntry(type, amount_eur, zahlart);
    if (!validation.isValid) {
      return res.status(400).json({ error: validation.error });
    }

    // Nie mehr kassieren als die Zuzahlung der Verordnung: Podologie = erbrachte Behandlungen (Vertrag § 8
    // Abs. 1), Physio/Ergo = verordnete Menge bzw. Erbrachtes nach Abbruch (Ops #419). Vorher übernahm diese
    // Route den Betrag ungeprüft vom Browser (canli-test 20.10.2026). Lässt sich das Soll nicht ermitteln,
    // wird NICHT gebucht — das Kassenbuch ist unveränderlich.
    // Eine Zuzahlung gehört immer zu einer Verordnung: ohne sie gäbe es weder Soll-Prüfung noch Saldo (gkv-302 16.12.2026).
    if (type === 'zuzahlung' && !prescription_id) {
      return res.status(400).json({ error: 'Eine Zuzahlung kann nur zu einer Verordnung gebucht werden.' });
    }

    // Zahlung auf eine Rechnung zu einer gesperrten GKV-Verordnung: wie die Zuzahlung. „ausfall“ bleibt frei,
    // das ist eine private Forderung der Praxis.
    if (type === 'rechnung' && prescription_id) {
      const gesperrt = await geldsperreZurVerordnung(supabase, { prescriptionId: prescription_id, tenantId });
      if (gesperrt) return res.status(gesperrt.status).json({ error: gesperrt.error, code: gesperrt.code });
    }

    /** Geprüfter Kassenbuch-Saldo der Verordnung — die DB bucht nur, wenn er beim Buchen noch stimmt (0186). */
    let istGeprueft = null;
    if (type === 'zuzahlung' && prescription_id) {
      let zuSoll = null;
      let ist = 0;
      try {
        const rxSoll = await ladeVerordnungFuerSoll(supabase, prescription_id, tenantId);
        if (!rxSoll) return res.status(404).json({ error: 'Verordnung nicht gefunden.' });
        // Vor jeder Soll-Rechnung und für jeden Fachbereich (Logopädie rechnet keins): Privat, Selbstzahler und BG
        // werden per Rechnung abgerechnet, eine „Zuzahlung“ wäre eine Doppelforderung (gkv-302 16.12.2026).
        if (!hatGesetzlicheZuzahlung(rxSoll)) return res.status(422).json({ error: KEINE_GESETZLICHE_ZUZAHLUNG });
        const { data: inhaber, error: inhaberErr } = await supabase.from('profiles').select('sector').eq('id', tenantId).maybeSingle();
        if (inhaberErr) throw inhaberErr;
        zuSoll = await ermittleZuzahlungSoll({ supabase, rx: rxSoll, tenantId, sector: inhaber?.sector || null });
        if (preisFehltErgoLogo(zuSoll, rxSoll, inhaber?.sector || null)) return res.status(422).json({ error: PREIS_FEHLT });
        const { data: bisher, error: bisherErr } = await supabase.from('belegliste').select('amount_eur')
          .eq('owner_id', tenantId).eq('prescription_id', prescription_id).in('type', SALDO_BELEGARTEN);
        if (bisherErr) throw bisherErr;
        ist = (bisher || []).reduce((s, r) => s + Number(r.amount_eur || 0), 0);
        istGeprueft = Math.round(ist * 100) / 100;
      } catch (e) {
        console.error('[belegliste/post/soll]', e?.code || e?.name || 'Fehler');
        return e?.status === 422
          ? res.status(422).json({ error: e.message })
          : res.status(503).json({ error: 'Die Zuzahlung konnte gerade nicht geprüft werden. Es wurde nichts gebucht, bitte erneut versuchen.' });
      }
      // Physio ohne Vertragspreis im Katalog: nichts zu vergleichen, bleibt ohne Obergrenze. Ergo und Logo ohne
      // Preis sind oben schon abgewiesen. Logopädie hat keine belegte Fälligkeitsregel, dort keine Obergrenze.
      const pruefbar = zuSoll && (zuSoll.erbracht.podo || (zuSoll.volleMenge && !zuSoll.unbekannt));
      if (pruefbar && Math.round((ist + Number(amount_eur)) * 100) > Math.round(zuSoll.forderung * 100)) {
        const wovon = zuSoll.quelle === 'verordnet' ? 'dieser Verordnung' : 'der erbrachten Behandlungen';
        return res.status(422).json({ error: `Mehr als die Zuzahlung ${wovon} (${zuSoll.forderung.toFixed(2).replace('.', ',')} €, bereits kassiert ${ist.toFixed(2).replace('.', ',')} €). Bitte Betrag prüfen.` });
      }
    }

    // ---- Database Insert ----
    // Zuzahlung mit Verordnung atomar (0186): Sperre je Verordnung, Saldo muss noch dem geprüften entsprechen —
    // sonst hat gleichzeitig jemand gebucht (zwei Fenster, Nachkassieren). Kein Rückfall auf den einfachen
    // Insert: der würde die Obergrenze wieder umgehen (onprem 14.12.2026).
    /** @type {any} */
    let newRow;
    if (type === 'zuzahlung' && prescription_id) {
      const { data: zuRow, error: zuErr } = await supabase.rpc('zuzahlung_beleg_buchen', {
        p_owner_id: tenantId,
        p_prescription_id: prescription_id,
        p_betrag: Number(amount_eur),
        p_ist_erwartet: istGeprueft ?? 0,
        p_patient_id: patient_id || null,
        p_abrechnung_id: abrechnung_id || null,
        p_invoice_id: invoice_id || null,
        p_reference_text: reference_text || null,
        p_created_by: u.user.id,
        p_zahlart: zahlart || null,
      });
      if (zuErr) {
        if (zuErr.code === 'PT409') {
          return res.status(409).json({ code: 'ZUZAHLUNG_STAND_GEAENDERT', error: 'Für diese Verordnung wurde gerade eine Zuzahlung gebucht. Bitte neu laden und den offenen Betrag prüfen.' });
        }
        if (zuErr.code === '42501') return res.status(404).json({ error: 'Verordnung nicht gefunden.' });
        console.error('[belegliste/post/zuzahlung]', zuErr.code || 'Fehler');
        return res.status(503).json({ error: 'Die Zuzahlung konnte gerade nicht gebucht werden. Es wurde nichts gebucht, bitte erneut versuchen.' });
      }
      newRow = zuRow;
    } else {
      const { data: eingefuegt, error: insErr } = await supabase
        .from('belegliste')
        .insert({
          owner_id: tenantId,
          type,
          amount_eur: Number(amount_eur),
          patient_id: patient_id || null,
          prescription_id: prescription_id || null,
          abrechnung_id: abrechnung_id || null,
          invoice_id: invoice_id || null,
          storno_von: storno_von || null,
          reference_text: reference_text || null,
          created_by: u.user.id,
          zahlart: zahlart || null,
          storno_reason: (type === 'storno' ? (storno_reason || null) : null)
        })
        .select()
        .single();
      if (insErr) {
        // Migration 0084: belegliste_storno_von_einmal (23505) / belegliste_storno_pruefen (23514)
        if (type === 'storno' && (insErr.code === '23505' || insErr.code === '23514')) {
          return res.status(409).json({ error: 'Dieser Beleg wurde bereits storniert oder der Storno passt nicht zum Zahlungsstand. Bitte Zahlungsjournal neu laden.' });
        }
        throw insErr;
      }
      newRow = eingefuegt;
    }

    // F8: Aktiven ZU-Beleg und (bei Storno auf Saldo 0) Rezeptstatus nachziehen.
    // Schlägt ein Nachzug fehl, ist die Kassenbuchzeile bereits GoBD-fest; Fehler loggen, nicht zurückrollen.
    if (prescription_id && (type === 'storno' || type === 'zuzahlung')) {
      try {
        const { data: rxBelege, error: rxBelegErr } = await supabase.from('belegliste')
          .select('amount_eur')
          .eq('owner_id', tenantId).eq('prescription_id', prescription_id)
          .in('type', SALDO_BELEGARTEN);
        if (!rxBelegErr) {
          const netCent = Math.round((rxBelege || []).reduce((sum, r) => sum + Number(r.amount_eur || 0), 0) * 100);
          const { data: aktiveZu, error: zuErr } = await ladeAktivenZuBeleg(supabase, { prescriptionId: prescription_id, tenantId });
          if (!zuErr && aktiveZu) {
            const patch = zuBelegStatusFuerSaldo(aktiveZu, netCent, { zahlart: newRow.zahlart, bezahltAm: newRow.created_at });
            if (patch) {
              const { error: zuUpdErr } = await supabase.from('invoices')
                .update(patch)
                .eq('id', aktiveZu.id)
                .eq('owner_id', tenantId);
              if (zuUpdErr) console.error('[belegliste/post/zu-sync]', zuUpdErr);
            }
          }
          if (type === 'storno' && netCent <= 0) {
            const { error: rxUpdErr } = await supabase.from('prescriptions')
              .update({ zuzahlung_kassiert_am: null, zuzahlung_kassiert_von: null, zuzahlung_zahlart: null })
              .eq('id', prescription_id)
              .eq('owner_id', tenantId);
            if (rxUpdErr) console.error('[belegliste/post/rx-sync]', rxUpdErr);
          }
        }
      } catch (syncErr) {
        console.error('[belegliste/post/sync]', syncErr);
      }
    }

    return res.status(201).json(newRow);
  } catch (e) {
    console.error('[belegliste/post]', e);
    return res.status(500).json({ error: 'Server-Fehler: ' + e.message });
  }
});

/** Typfilter, die nach der Rechnungsart getrennt werden (F-J1). */
const ART_NACH_RECHNUNG = ['zuzahlung', 'rechnung'];
/**
 * Hängt `anzeige_art` an (Rechnungszahlung mit Verordnung → 'rechnung', siehe lib/beleg-art.js) und filtert bei
 * Typfilter Zuzahlung/Rechnung nach dieser Art. Gespeicherter `type` bleibt unverändert.
 * @param {any[]} rows @param {string} tenantId @param {any} type
 * @returns {Promise<any[]>}
 */
async function mitAnzeigeArt(rows, tenantId, type) {
  const ids = rows.filter(r => r.type === 'zuzahlung' && r.invoice_id).map(r => r.invoice_id);
  const rechnungen = await rechnungsartRechnungen(supabase, tenantId, ids);
  const mitArt = rows.map(r => ({ ...r, anzeige_art: belegArtFuerAnzeige(r.type, r.invoice_id && rechnungen.has(String(r.invoice_id)) ? 'privat' : null) }));
  return ART_NACH_RECHNUNG.includes(type) ? mitArt.filter(r => r.anzeige_art === type) : mitArt;
}

// GET /api/billing/belegliste/export - German Excel-safe GoBD CSV download
router.get('/belegliste/export', async (req, res) => {
  try {
    // ---- Auth scoping ----
    const hdr   = req.headers.authorization || '';
    const token = (hdr.startsWith('Bearer ') || hdr.startsWith('bearer ')) ? hdr.slice(7) : null;
    
    if (!token) return res.status(401).send('Nicht autorisiert: Fehlender Token');
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr, 'Nicht autorisiert: Ungültiger Token');

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(KONTO_ZUGANG_FELDER)
      .eq('id', u.user.id)
      .single();
    if (pErr || !profile) return res.status(403).send('Profil nicht gefunden');
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).send(zugang.error);

    const tenantId = zugang.tenantId;
    // R2 Option B: CSV-Export nur für Inhaber oder Mitarbeiter mit Modulrecht 'abrechnung'.
    if (profile.role !== 'owner') {
      const praxen = await praxenFuerPruefung(supabase, { userId: u.user.id, ownerId: tenantId, businessId: null });
      if (!(await hatAbrechnungsRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: tenantId, businessIds: praxen, token }))) {
        return res.status(403).send('Keine Berechtigung für die Abrechnung.');
      }
    }

    // ---- Query building ----
    const { from, to, type, zahlart } = req.query || {};
    const fromDay = from ? berlinTagesgrenzen(from) : null;
    const toDay = to ? berlinTagesgrenzen(to) : null;
    if ((from && !fromDay) || (to && !toDay) || (fromDay && toDay && from > to)) {
      return res.status(400).json({ error: 'Ungültiger Zeitraum. Bitte echte Kalendertage (JJJJ-MM-TT) und von ≤ bis angeben.' });
    }
    const rows = await alleSeiten((von, bis) => {
      let query = supabase
        .from('belegliste')
        .select('beleg_nr, created_at, type, zahlart, amount_eur, reference_text, invoice_id')
        .eq('owner_id', tenantId)
        .order('beleg_nr', { ascending: true }); // GoBD chronological order
      if (ART_NACH_RECHNUNG.includes(type)) query = query.in('type', ART_NACH_RECHNUNG);
      else if (type && type !== 'all') query = query.eq('type', type);
      // Ohne diesen Filter zeigte der Export mehr als der Bildschirm: wer auf
      // "Bar" filtert und exportiert, muss auch nur Bar-Belege bekommen —
      // sonst weicht das Finanzamt-CSV von dem ab, was gerade auf dem Schirm
      // stand (§146 AO Kassensturzfähigkeit).
      if (zahlart && zahlart !== 'all') query = query.eq('zahlart', zahlart);
      if (fromDay) query = query.gte('created_at', fromDay.von);
      if (toDay) query = query.lt('created_at', toDay.bisExklusiv);
      return query.range(von, bis);
    });

    // CSV zeigt dieselbe Art wie der Bildschirm (F-J1).
    const csvContent = generateCsvString((await mitAnzeigeArt(rows, tenantId, type)).map(r => ({ ...r, type: r.anzeige_art })));
    const buffer = Buffer.from(csvContent, 'latin1');

    res.setHeader('Content-Type', 'text/csv; charset=ISO-8859-1');
    res.setHeader('Content-Disposition', 'attachment; filename=zahlungsjournal.csv');
    return res.send(buffer);
  } catch (e) {
    console.error('[belegliste/export]', e);
    return res.status(500).send('Server-Fehler bei CSV-Generierung: ' + e.message);
  }
});

// POST /api/billing/abrechnung/preflight
// Simulates billing DTA parsing to detect errors in Stage 1
router.post('/abrechnung/preflight', async (req, res) => {
  try {
    // ---- auth ----
    const hdr   = req.headers.authorization || '';
    const token = (hdr.startsWith('Bearer ') || hdr.startsWith('bearer ')) ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(kontoZugangSelect('business_name, sector'))
      .eq('id', u.user.id)
      .single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const tenantId = zugang.tenantId;

    // Praxis-Stammdaten hängen am Inhaber, nicht am druckenden Mitarbeiter.
    // Vorher wurde nur der Sector nachgeladen — Bankverbindung, Steuernummer
    // und Anschrift kamen aus dem (leeren) Mitarbeiterprofil.
    let praxisProfil = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase
        .from('profiles')
        .select(`business_name, phone, city, zip, street, house_number, ik_number, praxis_logo_url, invoice_footer_text, sector, ${PRAXIS_DRUCK_FELDER}`)
        .eq('id', tenantId).maybeSingle();
      if (op) praxisProfil = { ...profile, ...op };
    }
    const tenantSector = praxisProfil.sector || 'physiotherapy';

    const { prescriptionIds } = req.body || {};
    if (!Array.isArray(prescriptionIds) || !prescriptionIds.length) {
      return res.status(400).json({ error: 'prescriptionIds required' });
    }

    // ---- fetch therapist cert / IK ----
    let { data: cert } = await supabase
      .from('terapeut_zertifikat')
      .select('ik_nummer')
      .eq('owner_id', tenantId)
      .maybeSingle();

    if (!cert?.ik_nummer) {
      const { data: tenantProfile } = await supabase
        .from('profiles').select('ik_number').eq('id', tenantId).maybeSingle();
      if (tenantProfile?.ik_number) {
        cert = { ik_nummer: tenantProfile.ik_number };
      }
    }
    const myIk = cert?.ik_nummer || '888888888';

    // ---- fetch therapist certificates ----
    const { data: certs } = await supabase
      .from('therapist_certificates')
      .select('profile_id, certificate')
      .eq('owner_id', tenantId);

    const therapistCerts = new Map();
    if (certs) {
      for (const c of certs) {
        if (!therapistCerts.has(c.profile_id)) {
          therapistCerts.set(c.profile_id, new Set());
        }
        therapistCerts.get(c.profile_id).add(c.certificate);
      }
    }

    // ---- fetch prescriptions joined with patient & doctor & sessions & bookings & services ----
    // Entlassmerkmal wie in /abrechnung/create (42703 -> ohne): Ohne die Spalten hielte die Vorprüfung jede Verordnung daran an.
    const ladeRx = (mitEntlass) => supabase
      .from('prescriptions')
      .select(`
        id, owner_id, patient_id, arzt_id, business_id, kostentraeger_ik, krankenkasse_ik,${mitEntlass ? ' entlassmanagement, entlassungsdatum,' : ''}
        verordnungsnummer, belegnummer,
        ausstellungsdatum, behandlungsbeginn, icd10, icd10_2, diagnose_freitext, diagnosegruppe,
        heilmittel, heilmittel_position, heilmittel_items, anzahl_einheiten, frequenz,
        is_dringend, hausbesuch, is_blanko, is_lhb_bvb, rezept_typ,
        hausbesuch_ort, doppelbehandlung, ergaenzendes_heilmittel, ergaenzend_position, ergaenzend_einheiten, vorrangig_einheiten, unterschrift_vorhanden,
        doctor_lanr, doctor_bsnr, leitsymptomatik, pat_leitsymptomatik,
        zuzahlung_eur, zuzahlung_befreit, rezeptart,
        status, abrechnung_status, therapie_bereich,
        bericht_angefordert,
        bericht_status,
        leads:patient_id (first_name, last_name, geburtsdatum, versichertennummer, versichertenstatus, krankenkasse, patientennummer, street, plz, city),
        aerzte:arzt_id   (lanr, bsnr, arzt_name),
        prescription_sessions (
          id, session_number, status, done_at, heilmittel_index, ergaenzend_erbracht,
          bookings:booking_id (
            id, user_id, service_id, hausbesuch, is_group, group_parent_id,
            services:service_id (id, required_certificate)
          )
        )
      `)
      .eq('owner_id', tenantId)
      .in('id', prescriptionIds);
    let { data: rxRows, error: rxErr } = await ladeRx(true);
    if (rxErr?.code === '42703') ({ data: rxRows, error: rxErr } = await ladeRx(false));

    if (rxErr) return res.status(500).json({ error: rxErr.message });
    if (!rxRows || rxRows.length !== prescriptionIds.length) {
      return res.status(400).json({ error: 'Einige Rezepte wurden nicht gefunden.' });
    }
    if (profile.role !== 'owner' && await ohneRechtAnAllenPraxen(res, { userId: u.user.id, role: profile.role, tenantId, token }, rxRows)) return;
    // Gleicher Riegel wie /abrechnung/create: dieser Preflight prüft mit dem
    // PHYSIO-Mapper — eine podologische Zeile bekäme falsche Positionsnummern
    // vorgerechnet.
    const podoTreffer = rxRows.filter(r => r.therapie_bereich === 'podo');
    if (podoTreffer.length) {
      return res.status(400).json({
        error: `${podoTreffer.length} Rezept(e) sind podologische Verordnungen — Preflight läuft nur für Physio/Ergo/Logo.`,
      });
    }

    // Wie /abrechnung/create: eine Datei, ein Fachbereich (gemischt → 400).
    const rechnungsSektor = gemeinsamerSektor(rxRows, tenantSector);
    diagnosetextNurLogo(rxRows, rechnungsSektor);

    // gkv-302, 30.09.2026 B1: Kostenträger-IK bei DTA-Erzeugung frisch aus Karten-IK ableiten
    // Preflight: nicht auflösbare Zeilen werden je Zeile gemeldet (kein Abbruch
    // bei der ersten), übrige Zeilen bleiben frisch abgeleitet.
    const frisch = await kostentraegerFrischAbleiten(supabase, rxRows, { preflight: true });
    const ktWarnungen = frisch.warnungen;
    const mapFehler = [...frisch.fehler];

    // Kasse/DAS-Auflösung an der ersten AUFGELÖSTEN Zeile ausrichten, nie an
    // einer veralteten gespeicherten IK. Ist keine Zeile auflösbar, gibt es
    // keinen Empfänger zu prüfen: nur die Fehler je Zeile zurückgeben.
    const firstRx = rxRows.find(r => frisch.aufgeloest.has(r.id))
      // Keine Zeile aufgelöst, aber auch keine unauflösbar (alle ohne Karten-IK):
      // Mapper meldet KARTEN_IK_FEHLT je Zeile, Empfänger egal.
      || (frisch.fehler.length ? null : rxRows[0]);
    if (!firstRx) {
      return res.json({ ok: true, results: null, mapFehler });
    }
    const kostentraegerIk = firstRx.kostentraeger_ik;

    const { data: kk } = await supabase
      .from('kostentraeger')
      .select('ik, name')
      .eq('ik', kostentraegerIk)
      .maybeSingle();

    // Kein Fallback auf eine erfundene IK: sonst prüft der Preflight gegen einen
    // Fantasie-Empfänger und meldet "OK", während der echte Versand (oben,
    // /abrechnung/create) bei unbekanntem Kostenträger korrekt mit 400 ablehnt —
    // der Testlauf hätte dann eine falsche Sicherheit vorgetäuscht.
    if (!kk) {
      return res.status(400).json({ error: 'Krankenkasse unbekannt — Preflight kann nicht gegen einen echten Empfänger prüfen.' });
    }
    // Aus demselben Grund auch hier die echte Auflösung: ein Preflight, der
    // gegen einen anderen Empfänger prüft als der spätere Versand, prüft nichts.
    const das = await ladeAnnahmestelle(supabase, {
      kostentraegerIk,
      bereich:                rechnungsSektor,
      eigenerAbrechnungscode: abrechnungscodeFuer(rechnungsSektor),
      bundeslandVkg:          await ladePraxisBundeslandVkg(tenantId),
    });
    if (!das.ok) return annahmestelleFehlt(res, { ik: kostentraegerIk, name: kk.name });
    const dasIk   = das.ik;
    const dasName = das.name || kk.name || 'Krankenkasse';

    // Zeilenweise statt `.map()`: ein einzelnes Rezept mit einem harten Mapper-
    // Fehler (z.B. `KEINE_ERBRACHTEN_SITZUNGEN`, gkv-302 Audit 10.09.2026) darf
    // die Vorschau für die ÜBRIGEN Rezepte nicht mitreissen — der Preflight ist
    // eine Liste, kein Alles-oder-nichts-Torwächter. Vorher hätte ein einziger
    // Werfer die ganze Anfrage in den generischen catch unten geschickt und den
    // spezifischen 422-Status verschluckt.
    await haengeBefreiungenAn(supabase, tenantId, rxRows);
    const prescriptions = [];
    const hbDoppelt = await hausbesuchKonflikteErgo(supabase, { rxRows, tenantId, sektor: rechnungsSektor });
    for (const r of rxRows) {
      if (mapFehler.some(m => m.prescriptionId === r.id && m.severity === 'stop')) continue;
      try {
        const konflikt = hbDoppelt.get(r.id);
        if (konflikt) throw Object.assign(new Error(konflikt.message), konflikt);
        prescriptions.push(mapPrescriptionToDtaShape(r, r.leads, r.aerzte, therapistCerts, rechnungsSektor));
      } catch (e) {
        if (!e.status) throw e;
        mapFehler.push({ prescriptionId: r.id, severity: 'stop', code: e.code || 'MAPPING', text: e.message });
      }
    }
    const { preflight: runPreflight } = await import('../dta/preflight.js');

    const results = prescriptions.length
      ? runPreflight({
          absender: { ik: myIk, name: profile.business_name || 'Praxis' },
          empfaenger: { ik: dasIk, name: dasName },
          rechnung: { sammelRechnungsnummer: 'TEST', datennummer: 1, datum: new Date() },
          prescriptions
        })
      : null;

    if (results && Array.isArray(results.warnings)) {
      for (const w of ktWarnungen) {
        results.warnings.push({
          code: w.code,
          severity: 'warn',
          where: `prescription[${w.prescriptionId}]`,
          message: w.text,
          text: w.text,
        });
      }
    }
    for (const w of ktWarnungen) {
      mapFehler.push({
        prescriptionId: w.prescriptionId,
        severity: 'warn',
        code: w.code,
        text: w.text,
      });
    }

    return res.json({ ok: true, results, mapFehler });
  } catch (e) {
    console.error('[abrechnung/preflight]', fehlerFuersLog(e));
    return res.status(e.status || 500).json({ error: e.message || 'Server error', ...(e.code ? { code: e.code } : {}) });
  }
});

// ─── Podologie §302 Pipeline ─────────────────────────────────────────────────
//
// POST /abrechnung/create-podologie
//   body: { kostentraegerIk, verordnungIds[] }
//   Seit 04.09.2026: liest aus prescriptions (therapie_bereich='podo') +
//   podologie_behandlungen. Vor der Zusammenlegung der zwei Verordnungstöpfe
//   stand hier `verordnungen` — die Tabelle existiert noch (Altdaten,
//   read-only), wird aber nicht mehr beschrieben.
//   Existing /abrechnung/create (Physio) is untouched.

// Seit 04.09.2026 EIN Verordnungstopf (`prescriptions`). `vord` hier ist eine
// Zeile daraus, gefiltert auf `therapie_bereich = 'podo'` — aber unter dem
// gewohnten podologischen Feldnamen weitergereicht, wo die Namen sich
// unterscheiden (`dringend` statt `is_dringend`, `therapiefrequenz` statt
// `frequenz`, `icd10` als kommagetrennter String statt `icd10 + icd10_2`).
// Übersetzt wird in `/abrechnung/create-podologie` direkt nach dem Fetch —
// dieselbe Grenzidee wie `module/verordnung-topf.js` im Frontend, hier lokal
// nachgebaut, weil der Docker-Build `module/` nicht einschliesst (kein
// gemeinsamer Import zwischen den zwei Deploys, siehe VERORDNUNG_EINREICHBAR).
// `bundesland` war hier ein Parameter mit Vorgabewert 'NW' — benutzt hat ihn
// der Rumpf nie. Podologie kennt keinen regionalen Tarif-Override
// (preise/resolver.js: „Podologie kennt keinen Tarif-Override"), es gibt hier
// also nichts, was am Bundesland haengt. Am 04.09.2026 mit der PLZ-Praefix-
// Tabelle zusammen entfernt: ein totes 'NW' ist der naechste stille Fehler.
function mapVerordnungToDtaShape(vord, lead, arzt, behandlungen) {
  if (!vord.kostentraeger_ik) {
    const e = new Error('Verordnung hat keine Krankenkasse (kostentraeger_ik fehlt).');
    e.status = 422; throw e;
  }

  const np = nameParts(lead);
  // Der Name kommt ausschliesslich aus der Patientenakte (leads), nie aus dem
  // Freitextfeld prescriptions.patient_name. Dieses Feld ist eine Kopie vom
  // Anlagezeitpunkt — nach einer Namenskorrektur stuende dort weiter der alte
  // Name. Lieber die Abrechnung stoppen als sie mit einem falschen Namen an die
  // Kasse schicken; eine Korrektur dort ist ungleich aufwendiger.
  if (!np.nachname) {
    const e = new Error(
      `Verordnung ${vord.id.slice(0, 8)}${vord.patient_name ? ` (${vord.patient_name})` : ''}: ` +
      'kein Patient aus der Kartei verknüpft. Bitte die Verordnung einem Patienten zuordnen — ' +
      'der Name für die Abrechnung wird immer aus der Patientenakte übernommen.'
    );
    e.status = 422; throw e;
  }
  // Karten-IK ist Mussfeld (SLGA/SLLA-FKT) — kein Rückfall auf kostentraeger_ik (gkv-302, 30.09.2026).
  const kartenIkErr = kartenIkFehler(vord, np);
  if (kartenIkErr) throw kartenIkErr;

  // ZL-Podologe. Abrechnungscode und Tarifkennzeichen kommen aus einem Stück,
  // damit sie nicht wieder auseinanderlaufen können.
  const podoLegs = legsFuer('podologie');
  const abrechnungscode = abrechnungscodeAusLegs(podoLegs);

  // Befreiung und Alter je Leistungstag — wie im physio-Mapper (zuzahlung/tagesstatus.js).
  const zuz = zuzahlungFuerKassendatei({
    rx: vord, geburtsdatum: lead?.geburtsdatum, podo: true,
    tage: behandlungen.map(b => b.behandlungsdatum),
    altsystemTage: new Set(behandlungen.filter(b => b.herkunft === 'altsystem').map(b => b.behandlungsdatum)).size,
  });

  // Flatten: each behandlung × each hpnr_code = one session entry
  const sessions = [];
  for (const beh of behandlungen) {
    const datum = beh.behandlungsdatum || new Date().toISOString().slice(0, 10);
    for (const hpnr of (beh.hpnr_codes || [])) {
      // Zentraler Auflöser — gleiche Quelle wie Physio-§302 und alle Druckwege.
      const { preis_eur: einzelbetrag, zuzahlung_eur: zuzahlungRaw } = resolvePreis({
        bereich: 'podologie',
        code: hpnr,
        datum,
        verordnungsdatum: vord.ausstellungsdatum || null,
        abrechnungscode,
        abrechnung: true,
      });
      sessions.push({
        positionsnummer:  podoPositionsnummer(hpnr),
        datumLeistung:    datum,
        anzahl:           1,
        einzelbetrag,
        zuzahlungProPos:  zuz.freiAm(datum) ? 0 : zuzahlungRaw,
        therapistId:      null,
        requiredCert:     null,
        hasCert:          true,
      });
    }
  }

  if (sessions.length === 0) {
    const e = new Error(`Verordnung ${vord.id.slice(0,8)}: keine Behandlungen vorhanden.`);
    e.status = 422; throw e;
  }

  // icd10 steht in `prescriptions` als zwei Einzelfelder (icd10 + icd10_2),
  // nicht mehr als Array wie im alten Podologie-Topf.
  //
  // Bis zum 19.09.2026 wurden die beiden hier mit einem Komma zu EINEM String
  // verbunden und landeten so in EINEM DIA-Feld ("E11.40,I70.24"). Das Feld
  // traegt genau einen Schluessel; die Annahmestelle liest den Rest als Teil
  // des Kodes und setzt ab. Richtig ist ein DIA-Segment je Diagnose
  // (Anlage 1 TP5 V21, Kap. 5.5.3.3 S. 72) — die Schleife dazu steht in
  // `dta/builder.js`, hier wird nur noch die Liste gereicht. Bindestrich am Ende entfernen (gkv-302 30.09.2026).
  const icd10Liste = [vord.icd10, vord.icd10_2].map(icdOhneStrich).filter(Boolean);

  return {
    patient: {
      kvnr:               vord.versichertennummer || lead?.versichertennummer || '',
      // '10000' statt '1' — n5-Feld, Begruendung im physiotherapeutischen
      // Mapper oben.
      versichertenstatus: /^[1359]\d{4}$/.test(lead?.versichertenstatus || '') ? lead.versichertenstatus : '10000',
      nachname:           np.nachname,
      vorname:            np.vorname,
      geburtsdatum:       lead?.geburtsdatum || '',
      strasse:            lead?.street || '',
      plz:                lead?.plz || '',
      ort:                lead?.city || '',
      belegnummer:        buildBelegnummer(vord, lead?.patientennummer),
    },
    doctor: {
      // NICHT auf arzt_nummer zurückfallen: das Altfeld enthielt Telefonnummern
      // und Praxisnamen (Maske bot es als "Telefon / Fax" an) und hätte diese
      // als LANR in die Kassendatei geschrieben. Ersatzwert bei fehlendem Wert
      // ist 999999999 — Anlage 1 TP5 V21, Kap. 5.5.3.3 (SLLA: B, ZHE-Segment).
      lanr: arzt?.lanr || '999999999',
      bsnr: arzt?.bsnr || '999999999',
    },
    verordnung: {
      ausstellungsdatum:     vord.ausstellungsdatum,
      // `icd10` bleibt der Hauptkode (so prueft ihn der Preflight, V:01002),
      // `icd10Liste` traegt alle Diagnosen fuer die DIA-Segmente.
      icd10:                 icdOhneStrich(vord.icd10),
      icd10Liste,
      // Schritt 1.8 — s. Physio-Mapper oben. Gerade in der Podologie ist der
      // Fall haeufig: auf Muster 13 ist der ICD-Kode keine Pflichtangabe, die
      // Diagnose darf im Klartext stehen (Anlage 3 k).
      diagnosetext:          (vord.diagnose_freitext || '').trim(),
      diagnosegruppe:        (vord.diagnosegruppe || '').replace(/-[abc]$/i, '') || '9999',
      verordnungsart:        verordnungsartFuer(vord),
      hausbesuch:            !!vord.hausbesuch,
      // Der Rückfall `|| vord.diagnosegruppe` ist ersatzlos gestrichen: er
      // schrieb „DF" ins Leitsymptomatik-Feld — am 06.09.2026 in drei Zeilen
      // der Datenbank nachgewiesen („DF-c"). Vier Stellen aus 0/1 sind dort
      // Pflicht, alles andere wirft die GANZE Datei zurück.
      leitsymptomatik:       leitsymptomatikAlsBitmaske(vord.leitsymptomatik, {
                               diagnosegruppe: vord.diagnosegruppe,
                               patientenText:  vord.pat_leitsymptomatik,
                             }),
      patLeitsymptomatik:    vord.pat_leitsymptomatik || '',
      dringend:              !!vord.is_dringend,
      heilmittelBereich:     heilmittelBereichFuer('podologie'),
      // Immer '0' — Anlage 1 TP5 V21, Kap. 5.5.3.3 S. 72. Die echte Frequenz
      // aus dem Freitext stand hier bis zum 19.09.2026 und war eine Angabe,
      // die es in der Podologie fachlich nicht gibt.
      therapiefrequenz:      therapiefrequenzFuer('podologie', ''),
      // O-101 / H1 — Werte wie im physio-Mapper oben begründet.
      zuzahlungskennzeichen: zuz.kennzeichen,
      pauschaleFrei:         zuz.pauschaleFrei,
      kostentraegerIk:       vord.kostentraeger_ik,
      // Karten-IK: Pflicht (oben geprüft), KEIN Rückfall auf kostentraegerIk.
      krankenkasseIk:        vord.krankenkasse_ik,
      berichtAngefordert:    false,
      berichtStatus:         null,
    },
    tarif: {
      abrechnungscode,
      tarifkennzeichen: tarifkennzeichenAusLegs(podoLegs),
    },
    sessions,
  };
}

router.post('/abrechnung/create-podologie', async (req, res) => {
  try {
    // ---- auth ----
    const hdr   = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(kontoZugangSelect('business_name, phone, city, zip, street, house_number'))
      .eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const tenantId = zugang.tenantId;

    // ---- input ----
    const { kostentraegerIk, verordnungIds, sperrenIgnoriert, sperrenGrund } = req.body || {};
    if (!kostentraegerIk || !Array.isArray(verordnungIds) || !verordnungIds.length) {
      return res.status(400).json({ error: 'kostentraegerIk and verordnungIds required' });
    }
    // "Trotzdem übernehmen" (Faz 1, Ops #265) — dieselbe Übersteuerungs-Form wie
    // berichtIgnoriert im Physio/Ergo/Logo-Zweig (oben, /abrechnung/create):
    // eine geteilte Begründung fürs ganze Bündel, nicht pro Verordnung, weil
    // ein Klick hier ohnehin nur eine einzelne fehlerhafte Verordnung schickt.
    const sperreUebersteuert = new Set(Array.isArray(sperrenIgnoriert) ? sperrenIgnoriert : []);

    // ---- cert / IK ----
    let { data: cert, error: certErr } = await supabase
      .from('terapeut_zertifikat')
      .select('ik_nummer, cert_subject, cert_valid_to, betriebsart, zulassung_referenz, zulassung_datum')   // betriebsart: Migration 0028, zulassung: 0031
      .eq('owner_id', tenantId).maybeSingle();
    if (certErr && /column|does not exist|42703/i.test(String(certErr.message || certErr.code || ''))) {
      const fallback = await supabase
        .from('terapeut_zertifikat')
        .select('ik_nummer, cert_subject, cert_valid_to')
        .eq('owner_id', tenantId)
        .maybeSingle();
      cert = fallback.data;
    }
    if (!cert?.ik_nummer) {
      // Feldname-Tippfehler bis 10.09.2026 (wissensbank-Fund): `.select('ik_number')`
      // (Legacy-DMRZ-Feld auf `profiles`), aber danach `tp?.ik_nummer` geprüft —
      // ein Feld, das `tp` nie trägt. Der Fallback griff deshalb NIE, jede
      // Podologie-Praxis ohne `terapeut_zertifikat`-Eintrag bekam "Kein
      // IK-Nummer hinterlegt", obwohl `profiles.ik_number` gesetzt war.
      const { data: tp } = await supabase.from('profiles').select('ik_number').eq('id', tenantId).maybeSingle();
      if (tp?.ik_number) cert = { ik_nummer: tp.ik_number };
    }
    if (!cert?.ik_nummer) { const a = ikFehltAntwort(); return res.status(a.status).json(a.body); }

    // ---- KK routing ----
    const { data: kk } = await supabase
      .from('kostentraeger').select('ik, name').eq('ik', kostentraegerIk).maybeSingle();
    // Gleicher Riegel wie der Physio/Ergo/Logo-Zweig (oben, Zeile ~444): ohne
    // bekannten Kostenträger fiel dasIk sonst still auf kostentraegerIk selbst
    // zurück — eine Krankenkasse-IK ist aber nicht dieselbe wie die
    // Datenannahmestelle-IK, an die die Datei tatsächlich geht.
    if (!kk) return res.status(400).json({ error: 'Krankenkasse unbekannt.' });

    // Podologie hat eine EIGENE Fallback-Kette: 71/72 → 99 → 00. Der
    // Gruppenschlüssel 20 wird übersprungen, er deckt die Podologie nicht ab
    // (Anhang 03 § 8.14, Fussnote 4) — siehe kostentraeger/annahmestelle.js.
    const das = await ladeAnnahmestelle(supabase, {
      kostentraegerIk,
      bereich:                'podologie',
      eigenerAbrechnungscode: '71',
      bundeslandVkg:          await ladePraxisBundeslandVkg(tenantId),
    });
    if (!das.ok) return annahmestelleFehlt(res, { ik: kostentraegerIk, name: kk.name });
    const dasIk   = das.ik;
    const dasName = das.name || kk.name;

    // ---- fetch prescriptions (podologischer Zweig) with patient + arzt join ----
    //
    // Seit 04.09.2026 EIN Verordnungstopf: gelesen wird `prescriptions`,
    // gefiltert auf `therapie_bereich = 'podo'`. Dieser Filter ist Pflicht,
    // nicht Kosmetik — ohne ihn koennte eine physiotherapeutische Id, die
    // versehentlich in `verordnungIds` landet, hier durchlaufen und mit
    // `mapVerordnungToDtaShape()` (podologische 78xxx-HPNR) falsch gerechnet
    // werden.
    const { data: vordsRoh, error: vErr } = await supabase
      .from('prescriptions')
      .select(`
        *,
        leads:patient_id (id, first_name, last_name, geburtsdatum, versichertennummer, versichertenstatus, patientennummer, street, plz, city),
        aerzte:arzt_id (id, arzt_name, lanr, bsnr)
      `)
      .eq('owner_id', tenantId)
      .eq('therapie_bereich', 'podo')
      .in('id', verordnungIds);
    if (vErr) return res.status(500).json({ error: vErr.message });

    // Fehlt eine angeforderte Id (geloescht, fremder Mandant, oder eben KEINE
    // podologische Zeile), darf der Rest nicht stillschweigend durchlaufen —
    // sonst enthaelt die DTA-Datei weniger Verordnungen als die Praxis
    // abgeschickt hat, ohne dass es jemand sieht.
    if ((vordsRoh || []).length !== verordnungIds.length) {
      const gefunden = new Set((vordsRoh || []).map(v => v.id));
      const fehlend  = verordnungIds.filter(id => !gefunden.has(id));
      return res.status(404).json({
        error: `Verordnung(en) nicht gefunden: ${fehlend.map(id => String(id).slice(0,8)).join(', ')}`,
      });
    }
    if (profile.role !== 'owner' && await ohneRechtAnAllenPraxen(res, { userId: u.user.id, role: profile.role, tenantId, token }, vordsRoh)) return;

    // Ab hier spricht diese Route weiter podologisch (`v.status` statt
    // `v.abrechnung_status`) — uebersetzt wird nur hier, SPIEGEL von
    // `module/verordnung-topf.js` (`ausTopf`) im Frontend.
    if (vordsRoh.some(v => v.status === 'parsed')) {
      return res.status(409).json({ code: 'VERORDNUNG_ENTWURF', error: 'Entwürfe können nicht abgerechnet werden. Bitte Verordnung ergänzen, erneut prüfen und speichern.' });
    }
    const externKonflikt = externAbgerechnetKonflikt(vordsRoh);
    if (externKonflikt) return res.status(409).json(externKonflikt);
    const { sperre: absetzungSperre, paare, alteBelege } = await pruefeErneuteEinreichung(supabase, { ownerId: tenantId, verordnungen: vordsRoh });
    const sperre = absetzungSperre || rueckfrageGeratenerBetrag(paare, req.body?.betragBestaetigt);
    if (sperre) return res.status(sperre.status).json(sperre);
    const vords = vordsRoh.map(v => ({ ...v, status: statusAusAbrechnungStatus(v.abrechnung_status) }));

    // §302 SGB V gilt nur für Leistungen zulasten der GKV. Frühzeitige Prüfung
    // vor dem Empfangsnachweis-Gate verhindert unberechtigte Nachweis-Abfragen für Privatbelege.
    for (const v of (vords || [])) {
      if (!hatGesetzlicheZuzahlung(v)) {
        return res.status(422).json({
          error: `Verordnung ${v.id.slice(0,8)} (${v.patient_name}): Rezeptart „${v.rezeptart}" ist nicht GKV-abrechenbar und kann nicht per §302 eingereicht werden.`
        });
      }
    }

    // ---- Reform S2.3: Teilabrechnung nur mit ausdrücklicher Bestätigung ----
    // Wer eine Verordnung mit offenen Einheiten abrechnet, beendet sie — die
    // Restmenge ist auf ihr nicht mehr erbring- oder abrechenbar. Deshalb 428,
    // BEVOR irgendetwas erzeugt wird. Zähler: nicht stornierte Behandlungen.
    const { data: behsOffen, error: behsOffenErr } = await supabase
      .from('podologie_behandlungen')
      .select('id, verordnung_id, behandlungsdatum, hpnr_codes, herkunft')
      .is('storniert_am', null)
      .eq('owner_id', tenantId)
      .in('verordnung_id', verordnungIds)
      .order('behandlungsdatum', { ascending: true });
    if (behsOffenErr) return res.status(500).json({ error: behsOffenErr.message });
    const offeneVord = offeneJeVerordnung(vords, behsOffen);
    // Reform S2.3b: eine beim Bereit-Setzen erteilte Bestätigung gilt weiter,
    // solange offen-Zahl unverändert und kein künftiger Termin an der
    // Verordnung hängt. Nur für offene Verordnungen gefragt (nie leere Id-Liste).
    let bereitGueltig = new Set();
    if (offeneVord.length) {
      const offenIds = offeneVord.map(o => o.id);
      const { data: bereitZeilen, error: bereitErr } = await supabase
        .from('prescription_validations')
        .select('prescription_id, input_snapshot, created_at')
        .eq('engine', 'abrechnung-freigabe')
        .eq('result->>aktion', 'bereit')
        .in('prescription_id', offenIds)
        .order('created_at', { ascending: false });
      if (bereitErr) return res.status(500).json({ error: bereitErr.message });
      const { data: termine, error: termErr } = await supabase
        .from('bookings')
        .select('id, verordnung_id')
        .in('verordnung_id', offenIds)
        .or(`owner_id.eq.${tenantId},user_id.eq.${tenantId}`)
        .gt('start_time', new Date().toISOString())
        .not('status', 'in', '(cancelled,no_show)');
      if (termErr) return res.status(500).json({ error: termErr.message });
      bereitGueltig = gueltigBestaetigteIds(offeneVord, bereitZeilen, termine);
    }
    const ausdruecklich = Array.isArray(req.body?.offeneEinheitenBestaetigt) ? req.body.offeneEinheitenBestaetigt : [];
    const offenPruefung = pruefeBestaetigung(
      offeneVord, req.body?.offeneEinheitenBestaetigt === true ? true : [...ausdruecklich, ...bereitGueltig]);
    if (offenPruefung.fehlt.length) {
      const a428 = offeneEinheitenAntwort(offenPruefung.fehlt);
      return res.status(a428.status).json(a428.body);
    }

    // M1.9: Empfangsnachweise für alle relevanten Behandlungen vor Kostenträger-Rückschreibung und Abrechnung prüfen
    const nachweisGate = await pruefePodologieEmpfangsnachweise({
      supabase,
      tenantId,
      behandlungen: behsOffen || [],
      therapieBereich: 'podo',
      rezeptart: 'kassen',
    });
    if (!nachweisGate.ok) {
      return res.status(nachweisGate.status).json({
        error: nachweisGate.error,
        fehlendeBehandlungIds: nachweisGate.fehlendeBehandlungIds,
      });
    }

    // gkv-302, 30.09.2026 B1: Kostenträger-IK bei DTA-Erzeugung frisch aus Karten-IK ableiten
    const altKtMap = new Map((vords || []).map(v => [v.id, v.kostentraeger_ik]));
    const { warnungen: ktWarnungen } = await kostentraegerFrischAbleiten(supabase, vords);
    const ktZurueck = new Set(await kostentraegerIkZurueckschreiben(supabase, vords, ktWarnungen, tenantId));

    // ---- validate each verordnung ----
    for (const v of (vords || [])) {
      if (v.kostentraeger_ik !== kostentraegerIk) {
        const alt = altKtMap.get(v.id);
        if (alt && alt !== v.kostentraeger_ik) {
          return res.status(409).json(kostentraegerGeaendertAntwort(v.id, alt, v.kostentraeger_ik, ktZurueck.has(v.id)));
        }
        return res.status(400).json({ error: `Verordnung ${v.id.slice(0,8)}: andere Krankenkasse.` });
      }
      if (!v.arzt_id) {
        return res.status(422).json({ error: `Verordnung ${v.id.slice(0,8)} (${v.patient_name}): Arzt fehlt — bitte Verordnung ergänzen.` });
      }
      if (!v.versichertennummer && !v.leads?.versichertennummer) {
        return res.status(422).json({ error: `Verordnung ${v.id.slice(0,8)} (${v.patient_name}): Versichertennummer fehlt.` });
      }
      // Schon eingereicht? Dann nicht ein zweites Mal.
      //
      // Bis 28.08.2026 pruefte das niemand: derselbe Aufruf mit denselben Ids
      // erzeugte eine zweite `abrechnung`-Zeile samt zweiter DTA-Datei — ein
      // doppelter Abrechnungsfall bei der Kasse. Ausgeloest wurde das real vom
      // Zuhoerer-Fehler im Frontend (podologie-abrechnung.js), der pro Neu-
      // zeichnung einen weiteren Klick-Zuhoerer anhaengte.
      //
      // 'abgesetzt' und 'teilabsetzung' kommen hier nicht mehr an: aus ihnen
      // laesst schon `pruefeErneuteEinreichung()` oben nichts durch (SK0).
      if (!istEinreichbar(v.status)) {
        return res.status(409).json({
          error: `Verordnung ${v.id.slice(0,8)} (${v.patient_name}) ist bereits eingereicht (Status „${v.status}") und kann nicht erneut abgerechnet werden.`,
        });
      }
    }

    // ---- fetch behandlungen ----
    // Exakt derselbe geprüfte Datensatz aus behsOffen (bereits nach behandlungsdatum sortiert);
    // keine Neuabfrage, um unüberprüfte Zeilen oder Race-Conditions auszuschließen.
    const allBeh = behsOffen || [];

    // Group by verordnung_id
    const behByVord = {};
    for (const b of (allBeh || [])) {
      if (!behByVord[b.verordnung_id]) behByVord[b.verordnung_id] = [];
      behByVord[b.verordnung_id].push(b);
    }

    // ---- harte Sperre vor der DTA-Erzeugung (nur hier zulässig) ----
    //
    // In der Oberfläche und im Rezept-Validator sind ICD-Prüfungen bewusst nur
    // Hinweise: die ICD-Zuordnung ist bei DF/NF/QF nicht normativ, und ein
    // falscher Blocker würde eine abrechenbare Verordnung verhindern.
    // Vor der Einreichung bei der Kasse ist das anders: eine Korrektur muss
    // nach Anlage 3 TP5 V21, Abschnitt k) c) (i.d.F. 16.06.2025) mit erneuter
    // Arztunterschrift und Datumsangabe VOR der Einreichung erfolgt sein.
    // Deshalb ist dies die einzige Stelle, an der hart gesperrt wird.
    const sperren = [];
    // "Trotzdem übernehmen" (Faz 1, Ops #265): pro übersteuerter Verordnung
    // die konkret umgangene(n) Regel(n), fürs GoBD-Protokoll unten — gleiche
    // Ablage wie die Therapiebericht-Übersteuerung im Physio/Ergo/Logo-Zweig.
    const uebersteuerteSperren = [];
    for (const v of (vords || [])) {
      const dgRoot = String(v.diagnosegruppe || '')
        .replace(/\s+/g, '').toUpperCase().replace(/-[ABC]$/, '');
      const istNagelspange = dgRoot === 'UI1' || dgRoot === 'UI2';
      const beleg = v.id.slice(0, 8);
      const ueberst = sperreUebersteuert.has(v.id);
      const zielListe = ueberst ? [] : sperren;
      const uebersteuerteRegeln = [];

      if (istNagelspange) {
      // 1) UI1/UI2 lassen ausschließlich L60.0 zu.
      //    Fehlt der ICD ganz, wird NICHT gesperrt — auf Muster 13 ist der
      //    ICD-Kode keine Pflichtangabe, die Diagnose darf im Klartext stehen
      //    (Anlage 3 k).
      //    `prescriptions` fuehrt zwei ICD-Spalten (icd10 + icd10_2) statt
      //    des frueheren Arrays — beide muessen geprueft werden.
      // Bindestrich am Ende entfernen (gkv-302 30.09.2026, ICD-10-GM 2026 Metadaten Feld 7).
      const kodes = [v.icd10, v.icd10_2].filter(Boolean).join(',')
        .split(/[,;]/).map(s => icdFuerDta(s)).filter(Boolean);   // „L60.0R" ist L60.0 (Zusätze weg, 01.10.2026)
      if (kodes.length > 0 && !kodes.includes('L60.0')) {
        zielListe.push(
          `Verordnung ${beleg} (${v.patient_name || '—'}): Diagnosegruppe ${dgRoot} lässt ` +
          `ausschließlich den ICD-10-Kode L60.0 zu (angegeben: ${kodes.join(', ')}). ` +
          `Eine Korrektur der Verordnung ist nur mit erneuter Arztunterschrift und ` +
          `Datumsangabe zulässig und muss vor der Einreichung zur Abrechnung erfolgt sein.`
        );
        if (ueberst) uebersteuerteRegeln.push('ICD_L60_PFLICHT');
      }

      // 2) Befundpauschale ist bei Nagelspangenbehandlungen nicht abrechenbar.
      //    GKV-SV FAK Podologie, Stand 24.05.2023; Anlage 2 i.d.F. 01.07.2025
      //    § 2 Abs. 2 a. 78030 = ambulant, 68030 = Krankenhaus, 88030 = Kurort.
      const VERBOTEN = ['78030', '68030', '88030'];
      const hpnrs = new Set();
      for (const b of (behByVord[v.id] || [])) {
        for (const c of (b.hpnr_codes || [])) hpnrs.add(String(c).trim());
      }
      const treffer = VERBOTEN.filter(c => hpnrs.has(c));
      if (treffer.length) {
        zielListe.push(
          `Verordnung ${beleg} (${v.patient_name || '—'}): Die Befundpauschale ` +
          `(${treffer.join(', ')}) ist bei Nagelspangenbehandlungen (Diagnosegruppen ` +
          `UI1 und UI2) nicht abrechenbar. Bitte die Position aus der Verordnung entfernen.`
        );
        if (ueberst) uebersteuerteRegeln.push('BEFUNDPAUSCHALE_NAGELSPANGE');
      }
      } else {
      // 3) DF/NF/QF: Befund-/Verlaufspauschale ohne Behandlung.
      //    Reform-Sprint S1.6 — FAK Podologie Stand 24.05.2023 Q7 (Z.44-47) +
      //    Anlage 1a Leistungsbeschreibung (Z.83-84, Z.460), reine Funktion in
      //    `../dta/befundpauschale-regeln.js` (dort auch die Herleitung).
      //    UI1/UI2 sind hiervon ausgenommen — die haben die eigene Sperre oben.
      const sessions = (behByVord[v.id] || []).map(b => ({
        datum: b.behandlungsdatum,
        positionen: b.hpnr_codes || [],
      }));
      const { hart, uebersteuerbar } = befundpauschaleRegeln(sessions);

      // (a) ist NIE übersteuerbar — landet immer in `sperren`, unabhängig
      // von `sperreUebersteuert`.
      for (const grund of hart) {
        sperren.push(`Verordnung ${beleg} (${v.patient_name || '—'}): ${grund}`);
      }

      // (b) folgt demselben Übersteuerungsweg wie die UI1/UI2-Regeln oben.
      for (const grund of uebersteuerbar) {
        zielListe.push(`Verordnung ${beleg} (${v.patient_name || '—'}): ${grund}`);
        if (ueberst) uebersteuerteRegeln.push('BEFUNDPAUSCHALE_OHNE_BEHANDLUNG');
      }
      }

      // S2.6: 79933/79934 nur bei „Hausbesuch: Ja" auf der Verordnung
      // (Anlage 3 c)). Gilt für ALLE Diagnosegruppen inkl. UI1/UI2 und ist
      // wie (a) nie übersteuerbar — immer direkt in `sperren`.
      const hbGruende = hausbesuchRegeln({
        hausbesuch: v.hausbesuch,
        tage: (behByVord[v.id] || []).map(b => ({ datum: b.behandlungsdatum, positionen: b.hpnr_codes || [] })),
      });
      for (const grund of hbGruende) {
        sperren.push(`Verordnung ${beleg} (${v.patient_name || '—'}): ${grund}`);
      }

      if (ueberst && uebersteuerteRegeln.length) {
        uebersteuerteSperren.push({ id: v.id, regeln: uebersteuerteRegeln });
      }
    }
    if (sperren.length) {
      return res.status(422).json({
        error: 'Abrechnung blockiert: ' + sperren.length + ' Verordnung(en) dürfen so nicht eingereicht werden.',
        details: sperren,
      });
    }

    // ---- map to DTA shape ----
    await haengeBefreiungenAn(supabase, tenantId, vords);
    const prescriptions = (vords || []).map(v =>
      mapVerordnungToDtaShape(v, v.leads, v.aerzte, behByVord[v.id] || [])
    );

    // ---- ICD endstaendig? (Reform S3.6) — nur WARNUNG, nie Sperre ----
    // Quelle icd10_titles.terminal (db/SCHEMA.sql). Fehler hier darf die
    // Dateierzeugung NICHT verhindern: dann entfaellt lediglich der Hinweis.
    let icdTerminal;
    try {
      const kodes = [...new Set(prescriptions.flatMap(p => p.verordnung?.icd10Liste || []).map(k => icdFuerDta(k)).filter(Boolean))];
      if (kodes.length) {
        const queryCodes = icdAbfrageKodes(kodes);
        const { data: icdRows, error: icdErr } = await supabase
          .from('icd10_titles').select('code, terminal').in('code', queryCodes);
        if (icdErr) console.warn('[abrechnung-podo] icd10_titles terminal:', icdErr.message);
        else icdTerminal = icdTerminalMap(icdRows);
      }
    } catch (e) { console.warn('[abrechnung-podo] icd10_titles terminal:', e.message); }

    // ---- numbering ----
    const now = new Date();
    const { year, week } = isoWeek(now);
    // Schritt 1.2 — wie im Physio/Ergo/Logo-Zweig: dauerhafte Zaehler je
    // (Absender-IK, Empfaenger-IK) statt COUNT(*) je Konto und Jahr.
    const { datennummer, transfernummer } = await vergebeNummern({
      ownerId: tenantId, absenderIk: cert.ik_nummer, empfaengerIk: dasIk,
    });
    const sammelRechnungsnummer = buildSammelRechnungsnummer(year, week, datennummer);
    // Schritt 1.7 (20.09.2026): Betriebsart je Paar (Inhaber x Datenannahmestelle).
    const betriebsart = await ladeBetriebsart({ ownerId: tenantId, empfaengerIk: dasIk, cert, db: supabase });

    // ---- build DTA ----
    let dta;
    try {
      dta = buildDtaFile({
        absender:   { ik: cert.ik_nummer, name: profile.business_name || 'Praxis' },
        empfaenger: { ik: dasIk, name: dasName },
        rechnung: {
          sammelRechnungsnummer, einzelRechnungsnummer: '0', datum: now, datennummer,
          rechnungsart: rechnungsartFuer({ absenderIk: cert.ik_nummer }),
        },
        prescriptions,
        kind: betriebsart,          // Schritt 1.7
        vkz: '01',
        transfernummer,
        davIk:     dasIk,           // Schritt 1.9 (a) — Dateieinheit, Kap. 5.3.1
        kassenart: das.treffer?.kassenart || undefined,
        rechnungssteller: { name: profile.business_name || 'Praxis', telefon: profile.phone || '' },
        icdTerminal,                // Reform S3.6: nur Warnung V:01016
      });
    } catch (e) {
      // GoBD-Erklärbarkeit: verworfene Nummer festhalten, bevor der Fehler weitergereicht wird
      await verworfeneNummerFesthalten({
        db: supabase,
        ownerId: tenantId,
        kostentraegerIk,
        sammelRechnungsnummer,
        datennummer,
        transfernummer,
        empfaengerIk: dasIk,
        error: e,
      });
      if (e.preflight) return res.status(422).json({ error: 'Preflight-Fehler.', preflight: e.preflight });
      throw e;
    }

    // ---- totals ----
    let totalBrutto = 0, totalZu = 0;
    for (const p of prescriptions) {
      const { brutto, zuzahlung } = betraegeFuerVerordnung(p);
      totalBrutto += brutto;
      totalZu     += zuzahlung;
    }
    totalBrutto = +totalBrutto.toFixed(2);
    totalZu     = +totalZu.toFixed(2);

    // ---- insert abrechnung row ----
    let ab;
    let auftrag;
    let dtaPath;
    let begleitPath;
    let upBeg;
    let festschreiben;
    let uebernommen;
    let anspruchUnklar = false;
    let publicationStarted = false;
    let datePath;

    const { data: abData, error: abErr } = await supabase
      .from('abrechnung').insert({
        owner_id:           tenantId,
        kostentraeger_ik:   kostentraegerIk,
        dateiname:          dta.filename,
        rechnungsnummer:    sammelRechnungsnummer,
        total_eur:          totalBrutto,
        zuzahlung_total:    totalZu,
        status:             'erstellt',
        dta_file_size:      dta.byteLength,
        dta_segment_count:  dta.segmentCount,
        prescription_count: prescriptions.length,
        datenaustauschreferenz: datennummer,     // Schritte 1.2 / 1.7
        transfernummer:         dta.transfernummer,
        empfaenger_ik:          dasIk,
        betriebsart,
      }).select(`${ABRECHNUNG_VERSION_FELDER},business_id`).single();
    if (abErr || !abData) return res.status(500).json({ error: 'abrechnung insert: ' + (abErr?.message || 'Keine Daten') });
    ab = abData;
    pruefeEntwurfsVersion(ab);

    const erfolgreichePfade = [];
    const versuchUuid = randomUUID();
    datePath = `${year}/${String(now.getMonth()+1).padStart(2,'0')}`;
    const verzeichnis = `${tenantId}/${datePath}/${ab.id}/${versuchUuid}`;

    try {
      // ---- Nachweis der bewussten Übersteuerung (GoBD) ----
      // Gleiche Ablage wie die Therapiebericht-Übersteuerung im Physio/Ergo/
      // Logo-Zweig (oben, /abrechnung/create) — ein Prüfpfad für alle
      // Übersteuerungen, die tatsächlich zu einer Abrechnung geführt haben.
      if (uebersteuerteSperren.length) {
        const { error: protErr } = await supabase.from('prescription_validations').insert(
          uebersteuerteSperren.map(uv => ({
            prescription_id:  uv.id,
            engine:           'abrechnung-podo-sperre',
            input_snapshot:   { regeln: uv.regeln },
            result:           { abrechnung_id: ab.id, kostentraeger_ik: kostentraegerIk },
            ok:               false,
            warnings_count:   0,
            blockers_count:   uv.regeln.length,
            proceeded_anyway: true,
            overridden_rules: uv.regeln,
            proceed_reason:   (typeof sperrenGrund === 'string' && sperrenGrund.trim())
                                ? sperrenGrund.trim().slice(0, 500)
                                : 'Ohne Angabe übersteuert',
            validated_by:     u.user.id,
          }))
        );
        if (protErr) console.error('[abrechnung-podo] Übersteuerungs-Protokoll fehlgeschlagen', protErr);
      }

      // ---- upload DTA (upsert: false) ----
      dtaPath  = `${verzeichnis}/${dta.filename}.dta`;
      const dtaBuffer = Buffer.from(dta.content, 'latin1');
      const upDta = await supabase.storage.from('abrechnungen').upload(dtaPath, dtaBuffer, {
        contentType: 'application/octet-stream', upsert: false,
      });
      if (upDta.error) {
        const err = new Error('Storage upload: ' + upDta.error.message);
        err.status = 500;
        err.statusCode = 500;
        err.grund = 'STORAGE_UPLOAD_FEHLER';
        throw err;
      }
      erfolgreichePfade.push(dtaPath);

      // Schritt 1.1 — Auftragsdatei paarweise daneben (Anhang 2 Kap. 9 § 3.1).
      auftrag = await speichereAuftragsdatei({
        dta, verzeichnis, upsert: false,
      });
      if (auftrag?.pfad) {
        erfolgreichePfade.push(auftrag.pfad);
      }

      // ---- Begleitzettel (Anlage 4 §302 SGB V, Urbeleg-Postversand) ----
      const belege = vords.map((v, i) => {
        const np = nameParts(v.leads);
        const brutto = prescriptions[i].sessions
          .reduce((a, s) => a + Number(s.einzelbetrag) * Number(s.anzahl || 1), 0)
          .toFixed(2);
        return {
          belegnummer:        prescriptions[i].patient.belegnummer,
          patient_nachname:   np.nachname,
          patient_vorname:    np.vorname,
          verordnungsdatum:   v.ausstellungsdatum,
          brutto,
        };
      });

      const begleitHtml = await baueBegleitzettel({
        dta, belege, kk, kostentraegerIk, now,
        praxis: {
          name:     profile.business_name || 'Praxis',
          strasse:  [profile.street, profile.house_number].filter(Boolean).join(' '),
          plz_ort:  [profile.zip, profile.city].filter(Boolean).join(' ').trim(),
          telefon:  profile.phone || '',
          ik:       cert.ik_nummer,
        },
        sammelRechnungsnummer,
        bereich:                'podologie',
        eigenerAbrechnungscode: '71',
      });

      begleitPath = `${verzeichnis}/begleitzettel.html`;
      upBeg = await supabase.storage.from('abrechnungen').upload(begleitPath, Buffer.from(begleitHtml, 'utf8'), {
        contentType: 'text/html', upsert: false,
      });
      if (upBeg.error) {
        console.warn('[abrechnung-podo] begleitzettel upload failed:', upBeg.error.message);
      } else {
        erfolgreichePfade.push(begleitPath);
      }

      // ---- mark verordnungen as abgerechnet ----
      festschreiben = verordnungFestschreiben(betriebsart);
      let updErr = null;
      if (festschreiben) {
        anspruchUnklar = true;
        const resClaim = await supabase.from('prescriptions')
          .update({ abrechnung_status: abrechnungStatusAusStatus('abgerechnet'), abrechnung_id: ab.id })
          .in('id', verordnungIds)
          .eq('owner_id', tenantId)
          .eq('therapie_bereich', 'podo')
          .neq('status', 'parsed')
          .or(einreichbarFilterAbrechnungStatus())
          .select('id');
        uebernommen = resClaim.data;
        updErr = resClaim.error;
        anspruchUnklar = Boolean(updErr) || !Array.isArray(uebernommen);
      } else {
        uebernommen = verordnungIds.map(id => ({ id }));
      }

      if (updErr || !uebernommen || uebernommen.length !== verordnungIds.length) {
        const claimErr = new Error(
          updErr
            ? 'Verordnungen konnten nicht als abgerechnet markiert werden: ' + updErr.message
            : 'Diese Verordnungen wurden soeben von einer anderen Anfrage abgerechnet. Der Entwurf wurde verworfen und nicht eingereicht — bitte die Liste neu laden.'
        );
        claimErr.status = 409;
        claimErr.statusCode = 409;
        claimErr.code = 'VERORDNUNG_ANSPRUCH_KONFLIKT';
        claimErr.grund = 'VERORDNUNG_ANSPRUCH_KONFLIKT';
        claimErr.safeGermanMessage =
          'Diese Verordnungen wurden soeben von einer anderen Anfrage abgerechnet. Der Entwurf wurde verworfen und nicht eingereicht — bitte die Liste neu laden.';
        throw claimErr;
      }

      // ---- Header-Metadaten atomar publizieren via CAS (NUR NACH erfolgreichem Anspruch) ----
      const patch = {
        storage_path:       dtaPath,
        begleitzettel_path: (upBeg && !upBeg.error) ? begleitPath : null,
        auftragsdatei_path:   auftrag?.pfad || null,
        auftragsdatei_size:   auftrag?.groesse || null,
        auftragsdatei_sha256: auftrag?.sha256 || null,
        dta_sha256:           sha256Hex(dtaBuffer),
      };

      publicationStarted = true;
      const publiziert = await aktualisiereArtefaktVersion({
        db: supabase,
        vorher: ab,
        patch,
      });
      ab = { ...ab, ...publiziert };
      await registriereVeroeffentlicht({
        db: supabase, ownerId: tenantId, abrechnungId: ab.id,
        dateien: [
          { pfad: dtaPath, role: 'dta', sha256: sha256Hex(dtaBuffer) },
          { pfad: auftrag?.pfad, role: 'auftrag', sha256: auftrag?.sha256 },
          { pfad: (upBeg && !upBeg.error) ? begleitPath : null, role: 'begleit', sha256: sha256Hex(Buffer.from(begleitHtml, 'utf8')) },
        ],
      });
    } catch (err) {
      // 1. Zuerst nur die Verordnungen zurücknehmen, die dieser Versuch geholt hat
      let rollbackFehlgeschlagen = anspruchUnklar || publicationStarted;
      const nimmZurueck = async () => {
        if (!festschreiben || !Array.isArray(uebernommen)) return;
        const vorherMap = new Map((vords || []).map(v => [v.id, v]));
        for (const row of uebernommen) {
          const v = vorherMap.get(row.id);
          try {
            const { error: rbErr } = await supabase.from('prescriptions')
              .update({
                abrechnung_status: abrechnungStatusAusStatus(v ? v.status : 'abrechenbar'),
                abrechnung_id:     v ? (v.abrechnung_id ?? null) : null,
              })
              .eq('id', row.id)
              .eq('owner_id', tenantId)
              .eq('abrechnung_id', ab.id);
            if (rbErr) {
              rollbackFehlgeschlagen = true;
              console.error('[abrechnung-podo] Ruecknahme fehlgeschlagen:', row.id, rbErr.message);
            }
          } catch (rbCatchErr) {
            rollbackFehlgeschlagen = true;
            console.error('[abrechnung-podo] Ruecknahme Exception:', row.id, rbCatchErr.message);
          }
        }
      };
      if (!publicationStarted) await nimmZurueck();

      // 2. Unveröffentlichten Entwurf bereinigen: Wenn ein Rollback fehlschlug, nur pfade: [] übergeben (Dateien behalten)
      let cleanupErr = null;
      let cleanupRes = null;
      if (ab) {
        try {
          cleanupRes = await bereinigeUnveroeffentlichtenEntwurf({
            db: supabase,
            vorher: ab,
            pfade: rollbackFehlgeschlagen ? [] : erfolgreichePfade,
            verzeichnis,
            grund: (typeof err.grund === 'string' && /^[A-Z0-9_]{1,64}$/.test(err.grund))
              ? err.grund
              : 'ERSTELLUNG_KONFLIKT',
          });
        } catch (cErr) {
          cleanupErr = cErr;
          console.error('[abrechnung-podo] Bereinigung fehlgeschlagen:', cErr.message);
        }
      }

      // CAS-Verlust bei Bereinigung: Niemals behaupten, der Entwurf sei verworfen oder Dateien gelöscht
      if (cleanupErr && (cleanupErr.status === 409 || cleanupErr.statusCode === 409 || cleanupErr.code === 'ENTWURF_BEREINIGUNG_KONFLIKT' || cleanupErr.code === 'ABRECHNUNG_VERSION_CONFLICT')) {
        return res.status(409).json({
          error: 'Abrechnung wurde zwischenzeitlich geändert. Keine Dateien gelöscht. Bitte Liste neu laden.',
        });
      }

      // 500er-Fehler bei Bereinigung: Ebenfalls keinen verworfen-Erfolg vortäuschen, sicher 500 zurückgeben
      if (cleanupErr) {
        return res.status(500).json({
          error: 'Fehler bei der Bereinigung der Abrechnung. Bitte prüfen Sie den Status in der Abrechnungsliste.',
        });
      }

      // Der Entwurf ließ sich verwerfen, also ist der Kopf nachweislich nicht geschrieben: Die Verordnungen stehen samt
      // Abrechnungsstatus wieder wie vorher (SK0). Sonst bleibt alles stehen, die Datei könnte schon gelten.
      if (publicationStarted && cleanupRes?.verworfen) {
        rollbackFehlgeschlagen = false;
        await nimmZurueck();
        if (rollbackFehlgeschlagen) return res.status(500).json(haengenAmEntwurf(sammelRechnungsnummer));
        return res.status(500).json({
          code: 'VEROEFFENTLICHUNG_FEHLGESCHLAGEN',
          error: 'Die Abrechnung konnte nicht gespeichert werden. Der Entwurf wurde verworfen und nicht eingereicht, die Verordnungen stehen wieder wie vorher. Bitte erneut versuchen.',
        });
      }
      if (publicationStarted) return res.status(err.status || 500).json({
        error: 'Status der Abrechnung unklar. Verordnungen und Dateien wurden beibehalten. Bitte den Status prüfen, bevor Sie erneut abrechnen.',
      });

      // Ursprünglicher Statuscode
      const statusCode = err.status || err.statusCode || (err.code === 'VERORDNUNG_ANSPRUCH_KONFLIKT' ? 409 : 500);

      if (statusCode === 409) {
        // Bei Storage-Fehler oder unvollständigem Rollback (Dateien einbehalten): Keine erfolgreiche Löschung behaupten
        if (!cleanupRes?.bereinigt || rollbackFehlgeschlagen) {
          return res.status(409).json({
            error: 'Diese Verordnungen wurden soeben von einer anderen Anfrage abgerechnet. Der Entwurf wurde als verworfen markiert; erzeugte Dateien wurden einbehalten. Bitte die Liste neu laden.',
          });
        }
        // Regulärer 409-Anspruchskonflikt mit erfolgreicher Bereinigung
        return res.status(409).json({
          error: 'Diese Verordnungen wurden soeben von einer anderen Anfrage abgerechnet. Der Entwurf wurde verworfen und nicht eingereicht — bitte die Liste neu laden.',
        });
      }

      // Sonstige Fehler (z. B. 500 bei Upload-Fehler)
      return res.status(statusCode).json({
        error: err.message || 'Fehler bei der Abrechnungserstellung.',
      });
    }

    // Reform S2.3: die bewusste Teilabrechnung protokollieren — nur bei echter
    // Festschreibung (eine Testdatei beendet die Verordnung nicht).
    if (festschreiben && offenPruefung.bestaetigt.length) {
      const { error: offProtErr } = await supabase.from('prescription_validations').insert(
        protokollZeilen(offenPruefung.bestaetigt, { abrechnungId: ab.id, userId: u.user.id }));
      if (offProtErr) console.error('[abrechnung-podo] Teilabrechnungs-Protokoll fehlgeschlagen', offProtErr);
    }

    // Belegnummer einfrieren — siehe /abrechnung/create, gleiche Begruendung.
    // Ops #247: bislang landete die Zuzahlung nur in `abrechnung_zeile` (unten),
    // nie auf `prescriptions.zuzahlung_eur` — Mahnwesen/Kassenbuch lesen aber
    // genau diese Spalte und sahen die podologische Zuzahlung nie. Gleiche
    // Formel wie in den Totals oben (Zeile 2865-2867), nur pro Verordnung.
    // Testdatei: nichts auf die Verordnung schreiben (S2.1).
    const belegnummerOffen = await schreibeBelegnummernFest(supabase, tenantId, (festschreiben ? vords || [] : []).flatMap((v, i) =>
      (v.belegnummer ? [] : [{ id: v.id, felder: { belegnummer: prescriptions[i].patient.belegnummer, zuzahlung_eur: betraegeFuerVerordnung(prescriptions[i]).zuzahlung } }])));

    // ---- Zeilen einfrieren (abrechnung_zeile) ----
    // Letzter Schritt, nach allen Ruecknahmepunkten — gleiche Begruendung wie
    // in /abrechnung/create. `vords` ist die Quelle in derselben Reihenfolge
    // wie `prescriptions`, beide entstehen aus demselben map().
    const zeilen = zeilenAusDta({
      abrechnungId: ab.id, ownerId: tenantId, businessId: ab.business_id || null,
      kostentraegerIk, dta, prescriptions, quellen: vords || [],
    });
    let zeilenGespeichert = zeilen.length;
    if (zeilen.length) {
      const { error: zErr } = await supabase.from('abrechnung_zeile').insert(zeilen);
      if (zErr) { zeilenGespeichert = 0; console.error('[abrechnung-podo] abrechnung_zeile insert fehlgeschlagen', zErr); }
    }
    const altWarnungen = festschreiben ? await markiereNachgereicht(supabase, tenantId, alteBelege) : [];

    return res.json({
      ok: true,
      abrechnungId: ab.id,
      rechnungsnummer: sammelRechnungsnummer,
      dtaFilename: dta.filename,
      totalBrutto,
      totalZuzahlung: totalZu,
      verordnungCount: verordnungIds.length,
      sessionCount: prescriptions.reduce((a, p) => a + p.sessions.length, 0),
      ...(upBeg?.error ? { begleitzettelFehler: BEGLEITZETTEL_FEHLER } : {}),
      zeilenGespeichert,
      warnungen: [
        ...(dta.preflightWarnings || []).filter(w => w.code === 'V:01016'),
        ...ktWarnungen,
        ...belegnummerWarnung(belegnummerOffen, (vords || []).length, zeilenGespeichert > 0),
        ...altWarnungen,
      ],
    });
  } catch (e) {
    console.error('[abrechnung/create-podologie]', e);
    return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  }
});

// ============================================================================
// Korrekturrechnung — VKZ 04 mit URI-Segment
// ============================================================================
//
// Der einzige zulässige Weg, einen ABGESETZTEN Beleg erneut einzureichen.
//
//   Anlage 1 TP5 V21 Kap. 7.4.3 · Korrekturverfahren Nr. 3 (13.02.2025):
//   „In diesen Fällen muss die Korrektur gegen die Rechnungskürzung immer
//    zwingend mit dem VKZ 4 eingereicht werden."
//
// Bis zum 09.09.2026 machte `upload-zaa` das Gegenteil: das abgesetzte
// Physio-Rezept ging still auf `bereit` zurück und landete in der nächsten
// ERSTrechnung (VKZ 01) — für die Kasse derselbe Beleg zum zweiten Mal, also
// Doppelabrechnung. Entweder Absetzung (kein Geld) oder Zahlung mit späterer
// Rückforderung. Dieser stille Rücksprung ist mit derselben Änderung entfernt.
//
// Zwei Ausnahmen, in denen VKZ 01 richtig BLEIBT und die deshalb NICHT hier
// laufen (gkv-302, Korrekturverfahren Nr. 21 und Nr. 22):
//   · die ganze Rechnung wurde wegen fehlender Urbelege abgesetzt
//   · der Datensatz war nicht TA-konform und wurde abgewiesen (Prüfstufe 1-3)
// Beide bedeuten: es gilt nichts als eingereicht, eine URI wäre sogar falsch
// (§7.2 setzt voraus, dass die Ursprungsrechnung die Prüfstufen 1-3 bestanden
// hat). Für sie gibt es den normalen Weg über die Auswahlliste — die Zeile
// wird dort über den Statusdialog bewusst zurück auf „bereit" gesetzt.
//
// ⛔ V3: eine Datei trägt genau EIN Verarbeitungskennzeichen (Kap. 7.3), eine
// Rechnungsart (§5.3 (5)) und eine TA-Version (§5.3 (6)). Deshalb ist das eine
// eigene Route mit einer eigenen Datei — Neu- und Korrekturrechnungen dürfen
// nie in denselben Lauf.
//
// Die fünf URI-Angaben (Anlage 1 TP5 V21 Kap. 7.3 / §5.5.3.1) kommen aus der gespeicherten Originaldatei
// (dta/ursprung-beleg.js): IK und Rechnungsdatum so, wie sie hinausgegangen sind.
/** Recht „Abrechnung" (S-65): Antwort 403, wenn es fehlt. @returns {Promise<boolean>} */
async function ohneAbrechnungsRecht(res, { userId, role, tenantId, token }) {
  const praxen = role === 'employee' ? await praxenFuerPruefung(supabase, { userId, ownerId: tenantId, businessId: null }) : [];
  if (await hatAbrechnungsRecht({ auth: { userId, role }, ownerId: tenantId, businessIds: praxen, token })) return false;
  res.status(403).json(KEIN_ABRECHNUNGSRECHT);
  return true;
}

/** Dasselbe für bestimmte Verordnungen: Recht an jeder ihrer Praxen, sonst 403. Zuerst benutzt: POST /abrechnung/create.
 * @param {any} res @param {{ userId: string, role: string, tenantId: string, token: string }} wer @param {Array<{ business_id?: string | null }>} zeilen */
async function ohneRechtAnAllenPraxen(res, { userId, role, tenantId, token }, zeilen) {
  if (await hatAbrechnungsRechtUeberall({ db: supabase, auth: { userId, role }, ownerId: tenantId, businessIds: zeilen.map((z) => z.business_id), token })) return false;
  res.status(403).json(KEIN_ABRECHNUNGSRECHT);
  return true;
}

/** Liest den Beleg aus der gespeicherten Originaldatei. Fehlt sie oder stimmt die Prüfsumme nicht: Halt, kein Ersatz. */
async function ursprungDesBelegs(zeile, dateien) {
  const name = `Beleg ${zeile.belegnummer || zeile.id.slice(0, 8)}`;
  if (!dateien.has(zeile.abrechnung.id)) {
    dateien.set(zeile.abrechnung.id, ladeDtaOriginalbytes({ db: supabase, abrechnung: zeile.abrechnung }));
  }
  let bytes;
  try { bytes = await dateien.get(zeile.abrechnung.id); }
  catch (e) {
    throw Object.assign(new Error(`${name}: Die eingereichte Originaldatei lässt sich nicht prüfen (${e.message}). `
      + 'Ohne sie erstellt Praxura keine Korrekturrechnung.'), { status: e.status === 500 ? 500 : 422, code: 'URSPRUNG_NICHT_LESBAR' });
  }
  return leseUrsprungBeleg({ dtaText: bytes.toString('latin1'), sammel: zeile.abrechnung.rechnungsnummer,
    einzel: zeile.einzel_rechnungsnummer, belegnummer: zeile.belegnummer });
}

const URSPRUNG_KOPF = 'abrechnung:abrechnung_id (id, owner_id, betriebsart, status, verarbeitungskennzeichen, rechnungsnummer, created_at, kostentraeger_ik, storage_path, dta_sha256, signed_storage_path, signed_sha256)';

// Die Positionen eines abgesetzten Belegs, wie sie hinausgegangen sind: Grundlage der Auswahl bei Teilabsetzung.
router.get('/abrechnung/zeile/:id/positionen', async (req, res) => {
  try {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);
    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    if (await ohneAbrechnungsRecht(res, { userId: u.user.id, role: profile.role, tenantId: zugang.tenantId, token })) return;

    const { data: zeile, error } = await supabase.from('abrechnung_zeile')
      .select(`*, ${URSPRUNG_KOPF}`).eq('owner_id', zugang.tenantId).eq('id', req.params.id).maybeSingle();
    if (error) return res.status(500).json({ error: error.message });
    if (!zeile) return res.status(404).json({ error: 'Beleg nicht gefunden.' });
    if (!ABGESETZTE_ZEILEN.includes(zeile.status)) return res.status(422).json({ error: 'Nur bei einem abgesetzten Beleg.' });
    if (istNachforderung(zeile)) return res.status(422).json(NACHFORDERUNG_ABGESETZT);
    const ursprung = await ursprungDesBelegs(zeile, new Map());
    return res.json({ ok: true, absetzung_eur: Number(zeile.absetzung_eur), netto_eur: Number(zeile.netto_eur),
      positionen: ursprung.positionen.map(({ i, datum, positionsnummer, anzahl, einzelbetrag, zuzahlung }) =>
        ({ i, datum, positionsnummer, anzahl, einzelbetrag, zuzahlung })) });
  } catch (e) {
    console.error('[abrechnung/zeile/positionen]', fehlerFuersLog(e));
    return res.status(e.status || 500).json({ error: e.message, ...(e.code ? { code: e.code } : {}) });
  }
});

router.post('/abrechnung/korrektur', async (req, res) => {
  try {
    // ---- auth ----
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select(kontoZugangSelect('business_name, phone, city, zip, street, house_number, sector'))
      .eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;

    let praxisProfil = profile;
    if (profile.role === 'employee' && profile.owner_id) {
      const { data: op } = await supabase.from('profiles')
        .select('business_name, phone, city, zip, street, house_number, ik_number, sector')
        .eq('id', tenantId).maybeSingle();
      if (op) praxisProfil = { ...profile, ...op };
    }
    const tenantSector = praxisProfil.sector || 'physiotherapy';

    if (await ohneAbrechnungsRecht(res, { userId: u.user.id, role: profile.role, tenantId, token })) return;

    // ---- input ----
    // `auswahl[zeilenId] = [{ i, anzahl }]` nur bei Teilabsetzung: Zeilennummern der Originaldatei, keine Beträge.
    const { zeilenIds, grund, auswahl = {}, hoehererPreis = false, restBestaetigt = false } = req.body || {};
    if (!Array.isArray(zeilenIds) || !zeilenIds.length) {
      return res.status(400).json({ error: 'zeilenIds required' });
    }

    // ---- die abgesetzten Zeilen samt ihrer Ursprungsdatei ----
    const { data: zeilen, error: zErr } = await supabase
      .from('abrechnung_zeile')
      .select(`*, ${URSPRUNG_KOPF}`)
      .eq('owner_id', tenantId)
      .in('id', zeilenIds);
    if (zErr) return res.status(500).json({ error: zErr.message });
    if ((zeilen || []).length !== zeilenIds.length) {
      return res.status(404).json({ error: 'Nicht alle Zeilen gefunden oder sie gehören nicht zu Ihnen.' });
    }

    // ---- Regeln, die diese Datei überhaupt erst zulässig machen ----
    /** Zeilen, deren Positionen aus der Originaldatei kommen → true bei Teilabsetzung. */
    const teil = new Map();
    for (const z of zeilen) {
      if (z.status !== 'abgesetzt' && z.status !== 'teilabgesetzt') {
        return res.status(422).json({
          error: `Beleg ${z.belegnummer || z.id.slice(0, 8)}: nur ein ABGESETZTER Beleg geht mit VKZ 04. Status ist „${z.status}".`,
        });
      }
      if (!z.prescription_id) {
        return res.status(422).json({
          error: `Beleg ${z.belegnummer || z.id.slice(0, 8)}: die Verordnung dazu existiert nicht mehr — eine Korrektur ist ohne sie nicht erzeugbar.`,
        });
      }
      if (istNachforderung(z)) return res.status(422).json(NACHFORDERUNG_ABGESETZT);
      // SK0: vor jeder Nummernvergabe. Ganz abgesetzt geht als Ganzes zurück, teilweise nur mit Auswahl (SK1).
      const sperre = pruefeVolleAbsetzung(z);
      if (sperre && sperre.code !== 'TEILABSETZUNG_NICHT_UNTERSTUETZT') return res.status(sperre.status).json(sperre);
      if (sperre) teil.set(z.id, true);
      // Ohne diese Angaben lässt sich der Beleg in der Originaldatei nicht finden, und ohne URI ist die
      // Korrekturrechnung nicht zuordenbar (Kap. 7.3).
      if (!z.belegnummer || !z.abrechnung?.rechnungsnummer || !z.einzel_rechnungsnummer) {
        return res.status(422).json({
          error: `Beleg ${z.belegnummer || z.id.slice(0, 8)}: die Ursprungsangaben für das URI-Segment sind unvollständig. `
               + `Für vor dem 09.09.2026 eingereichte Dateien ist das erwartbar (herkunft „${z.herkunft}") — `
               + `Praxura kann diese Korrektur nicht erstellen. Bitte mit der Kasse klären, wie sie eingereicht werden kann.`,
        });
      }
    }
    const kostentraegerIk = zeilen[0].kostentraeger_ik;
    if (zeilen.some(z => z.kostentraeger_ik !== kostentraegerIk)) {
      // Eine DTA-Datei gilt genau einer Datenannahmestelle × Kassenart
      // (Kap. 5.3.1) — mehrere Kassen heissen mehrere Läufe.
      return res.status(400).json({ error: 'Eine Korrekturrechnung kann nur Belege EINER Krankenkasse enthalten.' });
    }
    const istPodo = zeilen[0].therapie_bereich === 'podo';
    if (zeilen.some(z => (z.therapie_bereich === 'podo') !== istPodo)) {
      // Physio und Podologie lösen über verschiedene Abrechnungscode-Ketten zu
      // verschiedenen Annahmestellen auf und rechnen mit verschiedenen
      // Preiskatalogen. Getrennte Dateien, getrennte Läufe.
      return res.status(400).json({ error: 'Eine Korrekturrechnung kann nicht Podologie und Physio/Ergo/Logo mischen.' });
    }
    const bereich = istPodo ? 'podologie' : gemeinsamerSektor(zeilen, tenantSector);

    // ---- IK der Praxis ----
    let { data: cert, error: certErr } = await supabase
      .from('terapeut_zertifikat').select('ik_nummer, betriebsart, zulassung_referenz, zulassung_datum')   // betriebsart: Migration 0028, zulassung: 0031
      .eq('owner_id', tenantId).maybeSingle();
    if (certErr && /column|does not exist|42703/i.test(String(certErr.message || certErr.code || ''))) {
      const fallback = await supabase
        .from('terapeut_zertifikat').select('ik_nummer')
        .eq('owner_id', tenantId).maybeSingle();
      cert = fallback.data;
    }
    if (!cert?.ik_nummer && praxisProfil.ik_number) {
      cert = {
        ik_nummer: praxisProfil.ik_number,
        betriebsart: cert?.betriebsart,
        zulassung_referenz: cert?.zulassung_referenz,
        zulassung_datum: cert?.zulassung_datum,
      };
    }
    if (!cert?.ik_nummer) { const a = ikFehltAntwort(); return res.status(a.status).json(a.body); }

    // ---- Empfänger ----
    const { data: kk } = await supabase
      .from('kostentraeger').select('ik, name').eq('ik', kostentraegerIk).maybeSingle();
    if (!kk) return res.status(400).json({ error: 'Krankenkasse unbekannt.' });
    const das = await ladeAnnahmestelle(supabase, {
      kostentraegerIk, bereich,
      eigenerAbrechnungscode: istPodo ? '71' : abrechnungscodeFuer(bereich),
      bundeslandVkg: await ladePraxisBundeslandVkg(tenantId),
    });
    if (!das.ok) return annahmestelleFehlt(res, { ik: kostentraegerIk, name: kk.name });

    // ---- die HEUTIGE Verordnung laden ----
    //
    // Kopfangaben (Diagnose, Verordnung, Person) zeigen den berichtigten Stand. Bei teilweiser Korrektur kommen Positionen,
    // Preise, Zuzahlung und Tarif aus der Originaldatei, die URI immer.
    const rxIds = zeilen.map(z => z.prescription_id);
    const { data: rxRows, error: rxErr } = await supabase
      .from('prescriptions')
      .select(`
        *,
        leads:patient_id (id, first_name, last_name, geburtsdatum, versichertennummer, versichertenstatus, patientennummer, street, plz, city),
        aerzte:arzt_id   (id, arzt_name, lanr, bsnr),
        prescription_sessions (
          id, session_number, status, done_at, heilmittel_index, ergaenzend_erbracht,
          bookings:booking_id ( id, user_id, service_id, hausbesuch, is_group, group_parent_id, services:service_id (id, required_certificate) )
        )
      `)
      .eq('owner_id', tenantId)
      .in('id', rxIds);
    if (rxErr) return res.status(500).json({ error: rxErr.message });
    if ((rxRows || []).length !== rxIds.length) {
      return res.status(404).json({ error: 'Nicht alle Verordnungen zu den gewählten Belegen gefunden.' });
    }
    const externKonflikt = externAbgerechnetKonflikt(rxRows);
    if (externKonflikt) return res.status(409).json(externKonflikt);
    const rxById = new Map(rxRows.map(r => [r.id, r]));

    // SK0: Schon mit einer anderen Datei neu eingereicht? Dann wäre die Korrektur dieselbe Forderung ein zweites Mal.
    const paare = zeilen.map(z => ({ rx: rxById.get(z.prescription_id), zeile: z }));
    const sperre = await sperreSchonNeuEingereicht(supabase, { ownerId: tenantId, paare, korrektur: true })
      || rueckfrageGeratenerBetrag(paare, req.body?.betragBestaetigt);
    if (sperre) return res.status(sperre.status).json(sperre);

    // ---- die Ursprungsangaben: nur aus der gespeicherten, geprüften Originaldatei ----
    // Auch nach einer Nachforderung zählt die Originaldatei: Aus der heutigen Verordnung ginge das Nachgeforderte ein zweites Mal hinaus.
    const schonTeilBezahlt = await teilBezahlteVerordnungen(supabase, tenantId, rxIds);
    const nachgefordert = await nachgeforderteVerordnungen(supabase, tenantId, rxIds);
    const dateien = new Map();
    const urspruenge = [];
    for (const z of zeilen) {
      urspruenge.push(await ursprungDesBelegs(z, dateien));
      if (!teil.has(z.id) && (schonTeilBezahlt.has(z.prescription_id) || nachgefordert.has(z.prescription_id))) teil.set(z.id, false);
    }

    let behByVord = {};
    if (istPodo) {
      // §302 SGB V gilt nur für Leistungen zulasten der GKV. Privatverordnungen abweisen
      for (const rx of (rxRows || [])) {
        if (!hatGesetzlicheZuzahlung(rx)) {
          return res.status(422).json({
            error: `Verordnung ${rx.id.slice(0, 8)} (${rx.patient_name || 'Patient'}): Rezeptart „${rx.rezeptart}" ist nicht GKV-abrechenbar und kann nicht per §302 eingereicht werden.`,
          });
        }
      }

      const { data: behs, error: behsErr } = await supabase
        .from('podologie_behandlungen')
        .select('id, verordnung_id, behandlungsdatum, hpnr_codes, herkunft')
        // ⛔ Wie im create-Weg: stornierte Behandlungen gehoeren auch in eine
        // KORREKTURrechnung nicht hinein (Migration 0026).
        .is('storniert_am', null)
        .eq('owner_id', tenantId).in('verordnung_id', rxIds)
        .order('behandlungsdatum', { ascending: true });
      if (behsErr) return res.status(500).json({ error: behsErr.message });

      // M1.9: Empfangsnachweise für alle Behandlungen der Korrekturrechnung vor Nummerierung und Dateierzeugung prüfen
      const nachweisGate = await pruefePodologieEmpfangsnachweise({
        supabase,
        tenantId,
        behandlungen: behs || [],
        therapieBereich: 'podo',
        rezeptart: 'kassen',
      });
      if (!nachweisGate.ok) {
        return res.status(nachweisGate.status).json({
          error: nachweisGate.error,
          fehlendeBehandlungIds: nachweisGate.fehlendeBehandlungIds,
        });
      }

      for (const b of behs || []) (behByVord[b.verordnung_id] ||= []).push(b);
    }

    let therapistCerts = new Map();
    if (!istPodo) {
      const { data: certs } = await supabase
        .from('therapist_certificates').select('profile_id, certificate').eq('owner_id', tenantId);
      for (const c of certs || []) {
        if (!therapistCerts.has(c.profile_id)) therapistCerts.set(c.profile_id, new Set());
        therapistCerts.get(c.profile_id).add(c.certificate);
      }
    }

    // ---- abbilden, jede Zeile mit ihrem URI-Ursprung ----
    await haengeBefreiungenAn(supabase, tenantId, rxRows);
    const hbDoppelt = istPodo ? new Map() : await hausbesuchKonflikteErgo(supabase, { rxRows, tenantId, sektor: bereich });
    const quellen = zeilen.map(z => rxById.get(z.prescription_id));
    const prescriptions = bildeVerordnungenAb(quellen, (rx, i) => {
      const z = zeilen[i];
      const p = istPodo
        ? mapVerordnungToDtaShape(rx, rx.leads, rx.aerzte, behByVord[rx.id] || [])
        : mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, therapistCerts, bereich);
      // Die Belegnummer ist eingefroren und MUSS die alte bleiben: die Kasse
      // ordnet die Korrektur nur darüber zu (Kap. 7.3).
      p.patient.belegnummer = z.belegnummer;
      // Ursprung = Rechnung, in der die Position zuerst stand (Anlage 1 TP5 V21 §7.3): bei einer 04 deren URI, sonst
      // Kopf der Originaldatei. IK und Datum nie von heute.
      p.urspruenglich = urspruenge[i].uri || {
        ikLeistungserbringer:  urspruenge[i].ik,
        sammelRechnungsnummer: z.abrechnung.rechnungsnummer,
        einzelRechnungsnummer: z.einzel_rechnungsnummer,
        rechnungsdatum:        urspruenge[i].datum,
        belegnummer:           z.belegnummer,
      };
      if (teil.has(z.id)) {
        setzeUrsprungsPositionen(p, { zeile: z, ursprung: urspruenge[i], wahl: auswahl?.[z.id], teil: teil.get(z.id),
          hoehererPreis: hoehererPreis === true, restBestaetigt });
      } else {
        pruefeGleichenTarif(p, z, urspruenge[i]);
      }
      return p;
    }, hbDoppelt);

    // ---- Nummerierung, wie in beiden create-Wegen ----
    const now = new Date();
    const { year, week } = isoWeek(now);
    // Schritt 1.7 (20.09.2026): Betriebsart je Paar (Inhaber x Datenannahmestelle).
    const betriebsart = await ladeBetriebsart({ ownerId: tenantId, empfaengerIk: das.ik, cert, db: supabase });
    // Eine Testdatei kennt die Kasse nicht (Anlage 1 TP5 V21 §7.2): Darauf geht keine Korrektur mit Zahlungsfolge.
    const ausTest = betriebsart !== 'test' && zeilen.find(z => z.abrechnung?.betriebsart === 'test');
    if (ausTest) {
      return res.status(422).json({ code: 'URSPRUNG_TESTDATEI',
        error: `Beleg ${ausTest.belegnummer}: Die erste Abrechnung war nur eine Testdatei. Bitte reichen Sie neu ein (VKZ 01), eine Korrektur gibt es dazu nicht.` });
    }
    // Schritt 1.2 — dieselben dauerhaften Zaehler wie in beiden create-Wegen.
    // Gerade HIER zaehlt es: eine Korrekturrechnung, die vor ihrer
    // Erstrechnung verarbeitet wird, weist die Kasse ab (Kap. 7.2).
    const { datennummer, transfernummer } = await vergebeNummern({
      ownerId: tenantId, absenderIk: cert.ik_nummer, empfaengerIk: das.ik,
    });
    const sammelRechnungsnummer = buildSammelRechnungsnummer(year, week, datennummer);

    // ---- Datei bauen ----
    let dta;
    try {
      dta = buildDtaFile({
        absender:   { ik: cert.ik_nummer, name: praxisProfil.business_name || 'Praxis' },
        empfaenger: { ik: das.ik, name: das.name || kk.name },
        rechnung: {
          sammelRechnungsnummer, einzelRechnungsnummer: '0', datum: now, datennummer,
          rechnungsart: rechnungsartFuer({ absenderIk: cert.ik_nummer }),
        },
        prescriptions,
        kind: betriebsart,          // Schritt 1.7
        vkz: '04',
        transfernummer,
        davIk:     das.ik,          // Schritt 1.9 (a) — Dateieinheit, Kap. 5.3.1
        kassenart: das.treffer?.kassenart || undefined,
        rechnungssteller: { name: praxisProfil.business_name || 'Praxis', telefon: praxisProfil.phone || '' },
      });
    } catch (e) {
      // GoBD-Erklärbarkeit: verworfene Nummer festhalten, bevor der Fehler weitergereicht wird
      await verworfeneNummerFesthalten({
        db: supabase,
        ownerId: tenantId,
        kostentraegerIk,
        sammelRechnungsnummer,
        datennummer,
        transfernummer,
        empfaengerIk: das.ik,
        error: e,
      });
      if (e.preflight) return res.status(422).json({ error: 'Korrekturrechnung enthält Fehler, die vom DMRZ abgelehnt würden.', preflight: e.preflight });
      throw e;
    }

    // ---- Summen (dieselbe Schleife wie in beiden create-Wegen) ----
    let totalBrutto = 0, totalZu = 0;
    for (const p of prescriptions) {
      const { brutto, zuzahlung } = betraegeFuerVerordnung(p);
      totalBrutto += brutto;
      totalZu     += zuzahlung;
    }
    totalBrutto = +totalBrutto.toFixed(2);
    totalZu     = +totalZu.toFixed(2);

    const { data: ab, error: abErr } = await supabase.from('abrechnung').insert({
      owner_id:           tenantId,
      kostentraeger_ik:   kostentraegerIk,
      dateiname:          dta.filename,
      rechnungsnummer:    sammelRechnungsnummer,
      total_eur:          totalBrutto,
      zuzahlung_total:    totalZu,
      status:             'erstellt',
      dta_file_size:      dta.byteLength,
      dta_segment_count:  dta.segmentCount,
      prescription_count: prescriptions.length,
      datenaustauschreferenz: datennummer,     // Schritte 1.2 / 1.7
      transfernummer:         dta.transfernummer,
      empfaenger_ik:          das.ik,
      betriebsart,
      verarbeitungskennzeichen: '04',          // die Nachforderung (SN) findet darüber, was schon korrigiert wurde
    }).select('id, business_id').single();
    if (abErr) return res.status(500).json({ error: 'abrechnung insert: ' + abErr.message });

    // ---- hochladen ----
    const datePath = `${year}/${String(now.getMonth() + 1).padStart(2, '0')}`;
    const dtaPath  = `${tenantId}/${datePath}/${ab.id}/${dta.filename}.dta`;
    const dtaBuffer = Buffer.from(dta.content, 'latin1');
    const upDta = await supabase.storage.from('abrechnungen')
      .upload(dtaPath, dtaBuffer, { contentType: 'application/octet-stream', upsert: true });
    if (upDta.error) {
      await supabase.from('abrechnung').delete().eq('id', ab.id);
      return res.status(500).json({ error: 'Storage upload: ' + upDta.error.message });
    }

    // Schritt 1.1 — Auftragsdatei paarweise daneben (Anhang 2 Kap. 9 § 3.1).
    const auftrag = await speichereAuftragsdatei({
      dta, verzeichnis: `${tenantId}/${datePath}/${ab.id}`,
    });

    const belege = prescriptions.map((p, i) => ({
      belegnummer:      p.patient.belegnummer,
      patient_nachname: p.patient.nachname,
      patient_vorname:  p.patient.vorname,
      verordnungsdatum: p.verordnung.ausstellungsdatum,
      brutto: p.sessions.reduce((a, s) => a + Number(s.einzelbetrag) * Number(s.anzahl || 1), 0).toFixed(2),
      _i: i,
    }));
    const begleitHtml = await baueBegleitzettel({
      dta, belege, kk, kostentraegerIk, now,
      praxis: {
        name:    praxisProfil.business_name || 'Praxis',
        strasse: [praxisProfil.street, praxisProfil.house_number].filter(Boolean).join(' '),
        plz_ort: [praxisProfil.zip, praxisProfil.city].filter(Boolean).join(' ').trim(),
        telefon: praxisProfil.phone || '',
        ik:      cert.ik_nummer,
      },
      sammelRechnungsnummer,
      bereich,
      eigenerAbrechnungscode: istPodo ? '71' : abrechnungscodeFuer(bereich),
    });
    const begleitPath = `${tenantId}/${datePath}/${ab.id}/begleitzettel.html`;
    const upBeg = await supabase.storage.from('abrechnungen')
      .upload(begleitPath, Buffer.from(begleitHtml, 'utf8'), { contentType: 'text/html', upsert: true });
    if (upBeg.error) console.warn('[abrechnung/korrektur] begleitzettel upload failed:', upBeg.error.message);

    // ---- Arbeitsachse umhängen ----
    // `prescriptions.abrechnung_id` heisst „in welcher Datei liegt die Zeile
    // GERADE" — das ist ab jetzt die Korrekturdatei. Die alte Zeile bleibt in
    // `abrechnung_zeile` stehen (Geschichtsachse) und wird nur als
    // „nachgereicht" markiert; gelöscht wird nichts (GoBD).
    // Eine Testdatei erledigt keinen echten Beleg und fasst dessen Verordnung nicht an (betriebsart.js). `zeilen` trägt je
    // Beleg die Betriebsart seiner Datei.
    const erledigt = zeilen.filter(z => verordnungFestschreiben(betriebsart) || (z.abrechnung.betriebsart || 'echt') === 'test');
    const entwurf = {
      ownerId: tenantId, abrechnungId: ab.id, rechnungsnummer: sammelRechnungsnummer, verzeichnis: `${tenantId}/${datePath}/${ab.id}`,
      pfade: [dtaPath, auftrag.pfad, upBeg.error ? null : begleitPath], rxRows: erledigt.map(z => rxById.get(z.prescription_id)),
    };
    const verknuepft = !erledigt.length || await verknuepfeVerordnungen({ ...entwurf, patch: {
      abrechnung_status: istPodo ? abrechnungStatusAusStatus('abgerechnet') : 'in_abrechnung',
      // CHECK prescriptions_absetzung_betrag_check: nur bei Absetzung erlaubt. Die Geschichte steht in der Zeile.
      absetzung_betrag:  null,
    } });
    if (!verknuepft) return res.status(409).json(await verwirfOhneVerordnungen(entwurf));

    const { error: kopfErr } = await supabase.from('abrechnung').update({
      storage_path: dtaPath, begleitzettel_path: upBeg.error ? null : begleitPath,
      auftragsdatei_path:   auftrag.pfad,
      auftragsdatei_size:   auftrag.groesse,
      auftragsdatei_sha256: auftrag.sha256,
      dta_sha256:           sha256Hex(dtaBuffer),   // Ö1
    }).eq('id', ab.id);
    if (kopfErr) return res.status(500).json(await veroeffentlichungGescheitert(entwurf));
    await registriereVeroeffentlicht({
      db: supabase, ownerId: tenantId, abrechnungId: ab.id,
      dateien: [
        { pfad: dtaPath, role: 'dta', sha256: sha256Hex(dtaBuffer) },
        { pfad: auftrag.pfad, role: 'auftrag', sha256: auftrag.sha256 },
        { pfad: upBeg.error ? null : begleitPath, role: 'begleit', sha256: sha256Hex(Buffer.from(begleitHtml, 'utf8')) },
      ],
    });

    // ---- neue Zeilen einfrieren ----
    const neueZeilen = zeilenAusDta({
      abrechnungId: ab.id, ownerId: tenantId, businessId: ab.business_id || null,
      kostentraegerIk, dta, prescriptions, quellen,
    });
    let zeilenGespeichert = neueZeilen.length;
    if (neueZeilen.length) {
      const { error: nzErr } = await supabase.from('abrechnung_zeile').insert(neueZeilen);
      // Anders als bei der Erstrechnung zurück: Ohne diese Zeile greifen spätere Sperren nicht, und hinaus ging noch nichts.
      if (nzErr) {
        console.error('[abrechnung/korrektur] abrechnung_zeile insert fehlgeschlagen', nzErr.code || nzErr.message);
        const { error: vErr } = await supabase.from('abrechnung').update({ status: 'verworfen', verwerfungsgrund: 'BELEG_NICHT_GESPEICHERT' })
          .eq('id', ab.id).eq('owner_id', tenantId);
        if (vErr) return res.status(500).json({ code: 'ABRECHNUNG_STATUS_UNKLAR', error: `Der Beleg zur Korrektur ${sammelRechnungsnummer} wurde nicht gespeichert. Bitte die Datei NICHT einreichen und den Support informieren.` });
        if (!await loeseVerknuepfung(entwurf)) return res.status(500).json(haengenAmEntwurf(sammelRechnungsnummer));
        return res.status(500).json({ code: 'BELEG_NICHT_GESPEICHERT', error: 'Die Korrektur konnte nicht gespeichert werden. Sie wurde verworfen und nicht eingereicht, der Beleg bleibt abgesetzt. Bitte erneut versuchen.' });
      }
    }

    const warnungen = await markiereNachgereicht(supabase, tenantId, erledigt.map(z => z.id));

    logAccess(supabase, {
      userId: u.user.id, ownerId: tenantId, ip: req.ip,
      userAgent: req.headers['user-agent'],
      method: 'POST', path: req.path, resource: 'abrechnung', resourceId: ab.id,
      action: 'korrektur', statusCode: 200,
      metadata: {
        kostentraegerIk, vkz: '04', belege: prescriptions.length,
        dateiname: dta.filename,
        ursprung: zeilen.map(z => `${z.abrechnung.rechnungsnummer}:${z.einzel_rechnungsnummer}/${z.belegnummer}`),
        grund: typeof grund === 'string' ? grund.trim().slice(0, 500) : null,
      },
    });

    return res.json({
      ok: true,
      abrechnungId: ab.id,
      dateiname: dta.filename,
      sammelRechnungsnummer,
      vkz: '04',
      prescriptionCount: prescriptions.length,
      totalBrutto, totalZu,
      storagePath: dtaPath,
      begleitzettelPath: upBeg.error ? null : begleitPath,
      ...(upBeg.error ? { begleitzettelFehler: BEGLEITZETTEL_FEHLER } : {}),
      zeilenGespeichert,
      warnungen,
    });
  } catch (e) {
    console.error('[abrechnung/korrektur]', fehlerFuersLog(e));
    return res.status(e.status || 500).json({ error: e.message, ...([422, 428].includes(e.status) && e.code ? { code: e.code } : {}),
      ...(e.bestaetigungErforderlich ? { bestaetigungErforderlich: true } : {}), ...(e.prescriptionId ? { prescriptionId: e.prescriptionId } : {}) });
  }
});

// Welche dieser Verordnungen darf wegen einer Absetzung nicht in den nächsten Lauf? Die Auswahlliste fragt hier und rechnet
// nichts selbst; dieselbe Prüfung läuft beim Einreichen noch einmal (SK0). Fremde und unbekannte Ids fehlen still.
// Wie der Abrechnungsstatus (S-65) nur für Inhaber und Mitarbeiter mit dem Recht „Abrechnung"; die Seite selbst verlangt es auch.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
router.post('/abrechnung/absetzung-sperren', async (req, res) => {
  try {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);
    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });

    const praxen = profile.role === 'employee' ? await praxenFuerPruefung(supabase, { userId: u.user.id, ownerId: zugang.tenantId, businessId: null }) : [];
    if (!(await hatAbrechnungsRecht({ auth: { userId: u.user.id, role: profile.role }, ownerId: zugang.tenantId, businessIds: praxen, token }))) {
      return res.status(403).json({ code: 'KEINE_BERECHTIGUNG', error: 'Für die Abrechnung fehlt die Berechtigung „Abrechnung“. Bitte die Praxisinhaberin oder den Praxisinhaber fragen.' });
    }

    const ids = req.body?.verordnungIds;
    if (!Array.isArray(ids) || ids.length > 5000 || ids.some(id => typeof id !== 'string' || !UUID.test(id))) return res.status(400).json({ error: 'verordnungIds required' });
    const verordnungen = await inBloecken([...new Set(ids)], (teil, von, bis) => supabase.from('prescriptions')
      .select('id, abrechnung_id, abrechnung_status, therapie_bereich, belegnummer, patient_name, ausstellungsdatum, leads:patient_id (first_name, last_name)')
      .eq('owner_id', zugang.tenantId).in('id', teil).order('id').range(von, bis));
    const { sperre, sperren } = await pruefeErneuteEinreichung(supabase, { ownerId: zugang.tenantId, verordnungen });
    if (sperre?.status === 500) return res.status(500).json(sperre);
    return res.json({ ok: true, sperren });
  } catch (e) {
    console.error('[abrechnung/absetzung-sperren]', e?.code || e?.message);
    return res.status(500).json({ code: 'ABSETZUNG_NICHT_LESBAR', error: 'Absetzungen konnten nicht geprüft werden.' });
  }
});

// ============================================================================
// VKZ-01-Ausnahme — Nr. 21 (Urbelege fehlten) / Nr. 22 (Datei abgewiesen)
// ============================================================================
//
// Plan Abschnitt 6, Phase 5, Punkt 5: die beiden VKZ-01-Ausnahmen brauchen
// einen eigenen, BENANNTEN Weg — nicht denselben Knopf wie /abrechnung/korrektur.
// Hier gilt nichts als eingereicht (Prüfstufe 1-3 nie bestanden), eine URI
// wäre deshalb falsch (§7.2 setzt eine bestandene Ursprungsrechnung voraus).
// Der richtige Weg ist eine ganz normale neue Erstrechnung (VKZ 01) — die
// Verordnung muss dafür nur wieder als „bereit" auswählbar sein.
//
// Nur für Physio/Ergo/Logo: die Podologie hat diesen Weg bereits über
// PATCH /verordnung/:id/abrechnungsstatus (ziel: 'aktiv', jetzt: 'abgesetzt'),
// gebaut in eigener Vokabular (aktiv/abrechenbar/…). Diese Route verdoppelt
// ihn nicht, sondern verweist Podologie-Zeilen dorthin.
router.post('/abrechnung/zeile/:id/vkz01-ausnahme', async (req, res) => {
  try {
    // ---- auth ----
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;
    if (await ohneAbrechnungsRecht(res, { userId: u.user.id, role: profile.role, tenantId, token })) return;

    const grund = vkz01Grund(req.body?.grund);
    if (!grund) return res.status(422).json(VKZ01_GRUND_FEHLT);

    const { data: zeile, error: zErr } = await supabase
      .from('abrechnung_zeile')
      .select('id, owner_id, prescription_id, abrechnung_id, therapie_bereich, status, belegnummer, patient_name, netto_eur, absetzung_eur, '
        + 'abrechnung:abrechnung_id (verarbeitungskennzeichen)')
      .eq('id', req.params.id).eq('owner_id', tenantId).maybeSingle();
    if (zErr) return res.status(500).json({ error: zErr.message });
    if (!zeile) return res.status(404).json({ error: 'Zeile nicht gefunden oder gehört nicht zu Ihnen.' });

    if (zeile.status !== 'abgesetzt' && zeile.status !== 'teilabgesetzt') {
      return res.status(422).json({
        error: `Nur eine ABGESETZTE Zeile kann so zurückgesetzt werden. Status ist „${zeile.status}".`,
      });
    }
    if (istNachforderung(zeile)) return res.status(422).json(NACHFORDERUNG_ABGESETZT);
    if (zeile.therapie_bereich === 'podo') {
      return res.status(400).json({
        error: 'Für Podologie bitte den Statusdialog an der Verordnung verwenden (nicht diese Route).',
      });
    }
    if (!zeile.prescription_id) {
      return res.status(422).json({ error: 'Die Verordnung zu diesem Beleg existiert nicht mehr.' });
    }
    const { data: rx, error: rxErr } = await supabase.from('prescriptions').select('id, abrechnung_id, abrechnung_status, belegnummer')
      .eq('id', zeile.prescription_id).eq('owner_id', tenantId).maybeSingle();
    if (rxErr) return res.status(500).json({ error: rxErr.message });
    if (!rx) return res.status(404).json({ error: 'Verordnung nicht gefunden oder gehört nicht zu Ihnen.' });
    const sperre = pruefeVolleAbsetzung(zeile) || await sperreSchonNeuEingereicht(supabase, { ownerId: tenantId, paare: [{ rx, zeile }] })
      || await erledigeAeltereBelege(supabase, { ownerId: tenantId, rx, zeile });
    if (sperre) return res.status(sperre.status).json(sperre);

    // Dieselbe Zuweisung wie im entfernten stillen Retry (upload-zaa) — nur
    // jetzt eine bewusste, protokollierte Handlung statt eines Automatismus.
    // Nur aus „abgesetzt" heraus: von zwei gleichzeitigen Aufrufen gewinnt einer. Der alte Beleg wird erst nach der
    // neuen Einreichung „nachgereicht" (markiereNachgereicht in /abrechnung/create), bis dahin ist nichts hinausgegangen.
    // `abrechnung_id` wird gelöst wie im Podologie-Statusdialog: Die Physio-Publikation reserviert nur Verordnungen ohne sie
    // (abrechnung_idempotency_reserve). Der Bezug bleibt am Beleg, und die Belegnummer hält die Verordnung unlöschbar.
    const { data: frei, error: upErr } = await supabase.from('prescriptions').update({
      abrechnung_status: 'bereit',
      abrechnung_id: null, belegnummer: rx.belegnummer ?? zeile.belegnummer,
      absetzung_betrag: null,   // CHECK: nur bei Absetzung erlaubt
      status: 'confirmed',
    }).eq('id', rx.id).eq('owner_id', tenantId)
      .in('abrechnung_status', ['rejected', 'teilabsetzung'])
      .or(rx.abrechnung_id ? `abrechnung_id.eq.${rx.abrechnung_id}` : 'abrechnung_id.is.null')
      .select('id');
    if (upErr) return res.status(500).json({ error: upErr.message });
    if (!frei?.length) {
      return res.status(409).json({
        code: 'BELEG_SCHON_NEU_EINGEREICHT',
        error: 'Diese Verordnung ist nicht mehr abgesetzt, zum Beispiel weil sie schon für die neue Erstrechnung vorbereitet ist. Bitte die Ansicht neu laden.',
      });
    }

    logAccess(supabase, {
      userId: u.user.id, ownerId: tenantId, ip: req.ip,
      userAgent: req.headers['user-agent'],
      method: 'POST', path: req.path, resource: 'abrechnung_zeile', resourceId: zeile.id,
      action: 'vkz01-ausnahme', statusCode: 200,
      metadata: { belegnummer: zeile.belegnummer, grund },
    });

    return res.json({ ok: true, prescriptionId: zeile.prescription_id });
  } catch (e) {
    console.error('[abrechnung/zeile/vkz01-ausnahme]', e);
    return res.status(e.status || 500).json({ error: e.message });
  }
});

// ============================================================================
// Absetzungsbetrag von Hand — Plan Abschnitt 6, Phase 4
// ============================================================================
//
// Die ZAA-Datei trägt keine Beträge (siehe upload-zaa oben) — nur ein
// AbsetzungsSCHREIBEN auf Papier oder im Kassenportal nennt die genaue Summe.
// Diese Route trägt sie nach, mit Pflichtbegründung. Der GoBD-Trigger
// `fn_abrechnung_zeile_festschreibung()` lässt genau diese drei Felder offen
// (`status`, `absetzung_*`), alles andere an der Zeile bleibt eingefroren.
router.patch('/abrechnung/zeile/:id/absetzung', async (req, res) => {
  try {
    const hdr = req.headers.authorization || '';
    const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Missing bearer token' });
    const { data: u, error: uErr } = await supabase.auth.getUser(token);
    if (uErr || !u?.user) return authFehlerAntwort(res, uErr);

    const { data: profile, error: pErr } = await supabase
      .from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', u.user.id).single();
    if (pErr || !profile) return res.status(403).json({ error: 'Profile not found' });
    const zugang = pruefeKontoZugang(profile, u.user.id);
    if (!zugang.ok) return res.status(zugang.status).json({ error: zugang.error });
    const tenantId = zugang.tenantId;
    if (await ohneAbrechnungsRecht(res, { userId: u.user.id, role: profile.role, tenantId, token })) return;

    // An diesem Betrag hängt, ob die Korrektur hinausgeht: krumme Werte abweisen statt runden (SK0).
    const cent = centAus(req.body?.betragEur);
    const betrag = (cent ?? 0) / 100;
    const grund = String(req.body?.grund || '').trim();
    if (cent === null && ![undefined, null, ''].includes(req.body?.betragEur)) return res.status(422).json({ error: 'Bitte einen Betrag in Euro und Cent eintragen (höchstens zwei Nachkommastellen).' });
    if (!betrag) return res.status(400).json({ error: 'Betrag fehlt oder ist 0.' });
    if (grund.length < 3) return res.status(422).json({ error: 'Begründung erforderlich (mind. 3 Zeichen) — aus dem Absetzungsschreiben.' });

    const { data: zeile, error: zErr } = await supabase
      .from('abrechnung_zeile')
      .select('id, owner_id, status, netto_eur, absetzung_eur, herkunft, belegnummer, absetzung_grund, therapie_bereich, abrechnung_id, prescription_id, '
        + 'abrechnung:abrechnung_id (verarbeitungskennzeichen)')
      .eq('id', req.params.id).eq('owner_id', tenantId).maybeSingle();
    if (zErr) return res.status(500).json({ error: zErr.message });
    if (!zeile) return res.status(404).json({ error: 'Zeile nicht gefunden oder gehört nicht zu Ihnen.' });
    if (zeile.status !== 'abgesetzt' && zeile.status !== 'teilabgesetzt') {
      return res.status(422).json({
        error: `Nur eine ABGESETZTE Zeile bekommt einen Absetzungsbetrag. Status ist „${zeile.status}".`,
      });
    }
    // Derselbe Riegel wie der CHECK in der Datenbank (abrechnung_zeile_absetzung_betrag) —
    // hier nur, damit die Meldung den Grund nennt statt eine 500er-Constraint-Verletzung.
    if (zeile.herkunft !== 'rekonstruiert' && betrag > Number(zeile.netto_eur)) {
      return res.status(422).json({
        error: `Absetzungsbetrag (${betrag} €) kann nicht größer sein als der Kassenanteil der Zeile (${zeile.netto_eur} €).`,
      });
    }

    // Anhängen statt überschreiben: `absetzung_grund` trägt oft schon den
    // maschinellen ZAA-Fehlertext (upload-zaa oben) — der ist die einzige
    // Spur, was die Kasse WÖRTLICH gemeldet hat. Eine spätere Korrektur/
    // Beschwerde braucht genau den Wortlaut, nicht nur die von Hand
    // eingetragene menschliche Zusammenfassung. Die menschliche Zeile steht
    // ZUERST — die Zeilenansicht zeigt nur die erste Zeile (split('\n')[0]),
    // und genau die soll auf den ersten Blick lesbar sein.
    // Wird ein schon eingetragener Betrag berichtigt, bleibt nur der Kassenwortlaut stehen, nicht der eigene alte Text.
    const marke = '\n— ZAA-Meldung: ';
    const bisher = String(zeile.absetzung_grund || '').trim();
    const zusatz = bisher.includes(marke) ? bisher.slice(bisher.indexOf(marke))
      : bisher && !(Number(zeile.absetzung_eur) > 0) ? marke + bisher : '';
    const grundGesamt = grund + zusatz;

    // Podologie führt den Betrag auch an der Verordnung. Gleich heißt: von Hand eingetragen, keine Rückfrage vor der Korrektur.
    // Zuerst dort: Scheitert danach der Beleg, bleibt er gesperrt, und erneutes Speichern holt beides nach.
    if (zeile.therapie_bereich === 'podo' && zeile.prescription_id && !istNachforderung(zeile)) {
      const { error: rxErr } = await supabase.from('prescriptions').update({ absetzung_betrag: betrag })
        .eq('id', zeile.prescription_id).eq('owner_id', tenantId).eq('abrechnung_id', zeile.abrechnung_id)
        .in('abrechnung_status', ['rejected', 'teilabsetzung']);
      if (rxErr) return res.status(500).json({ error: `Betrag nicht gespeichert: ${rxErr.message}` });
    }
    const { error: upErr } = await supabase.from('abrechnung_zeile').update({
      absetzung_eur: betrag,
      absetzung_grund: grundGesamt,
      absetzung_am: new Date().toISOString().slice(0, 10),
    }).eq('id', zeile.id).eq('owner_id', tenantId);
    if (upErr) return res.status(500).json({ error: `Betrag nicht gespeichert: ${upErr.message}` });

    logAccess(supabase, {
      userId: u.user.id, ownerId: tenantId, ip: req.ip,
      userAgent: req.headers['user-agent'],
      method: 'PATCH', path: req.path, resource: 'abrechnung_zeile', resourceId: zeile.id,
      action: 'absetzung-erfassen', statusCode: 200,
      metadata: { belegnummer: zeile.belegnummer, betrag_eur: betrag, grund: grund.slice(0, 500) },
    });

    return res.json({ ok: true, absetzungEur: betrag });
  } catch (e) {
    console.error('[abrechnung/zeile/absetzung]', e);
    return res.status(e.status || 500).json({ error: e.message });
  }
});

// § 302 SGB V — Zuzahlungsforderung (VKZ 03) Route (M1.1 / Ops #320)
mountZuzahlungsforderungRoutes(router, {
  supabase,
  vergebeNummern,
  speichereAuftragsdatei,
  baueBegleitzettel,
  rechnungsartFuer,
  ladeBetriebsart,
  ladeAnnahmestelle,
  annahmestelleFehlt,
  buildDtaFile,
  logAccess,
  bereichFuerAbrechnung,
  isoWeek,
  buildSammelRechnungsnummer,
});

// Begleitzettel zu einer fertigen Datei nachträglich erzeugen (E6c, B4)
mountBegleitzettelNeuRoutes(router, { supabase, mandantUndAbrechnung, baueBegleitzettel, bereichFuerAbrechnung, logAccess });

// § 302 SGB V — Podologie Empfangsnachweis (M1.9)
mountPodoEmpfangsnachweisRoutes(router, { supabase });

// Für Tests: beide Mapper bis in Kennzeichen, Beträge und Datei (zuzahlung/tagesstatus.test.js), dazu der
// Begleitzettel, um den neu erzeugten mit dem der Dateierzeugung zu vergleichen (ergo-befunde-e6d.test.js).
export { mapPrescriptionToDtaShape, mapVerordnungToDtaShape, baueBegleitzettel };

registriereNachforderung(router, { supabase, ohneAbrechnungsRecht, ursprungDesBelegs, ursprungKopf: URSPRUNG_KOPF, mapPrescriptionToDtaShape,
  mapVerordnungToDtaShape, abrechnungscodeFuer, ladePraxisBundeslandVkg, isoWeek, vergebeNummern, buildSammelRechnungsnummer,
  rechnungsartFuer, speichereAuftragsdatei, baueBegleitzettel, sha256Hex });

export default router;
