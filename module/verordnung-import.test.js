import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseCsv, ordneSpaltenZu } from './patienten-import.js';
import {
  VO_SPALTEN,
  VO_VORLAGE_CSV,
  VO_VORLAGE_CSV_PHYSIO,
  VO_VORLAGE_CSV_LOGO,
  voFehlendePflicht,
  zeileZuVerordnung,
  pruefeVerordnungen,
  voRumpf,
  leseNagel,
  janein,
  setzeDefaultPhysioKatalog,
  voImportSchluessel,
  normalizeVoCode,
  codesAusVerordnung,
  PHYSIO_FALLBACK_HOECHSTMENGE,
  oeffneVerordnungImport,
} from './verordnung-import.js';
import { PHYSIO_POSITIONS } from '../api-backend/billing/codes/physio_positions.js';
import { FACHBEREICHE } from '../api-backend/billing/codes/fachbereich.js';
import { heilmittelPositionAufloesen, therapieBereichAusRezept } from '../api-backend/lib/rezept-felder.js';
import { pruefeHeilmittelItems } from '../api-backend/lib/heilmittel-items-pruefen.js';
import { haltBeiLogoZeilen } from '../api-backend/billing/dta/logo-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js?v=20261225s46';
import { verordnungFuerBackend } from './verordnung-an-backend.js?v=20261226s3';
import { LOGO_GKV_KATALOG } from './ergo-logo-gkv-katalog.js?v=20261228tc';

setzeDefaultPhysioKatalog(PHYSIO_POSITIONS);

const patienten = [
  { id: 'p1', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780', krankenkasse_ik: '104212505', krankenkasse: 'AOK' },
  { id: 'p2', first_name: 'Çağlar', last_name: 'Şahin', geburtsdatum: '1985-06-15', versichertennummer: 'B987654321', krankenkasse_ik: '104212505', krankenkasse: 'TK' },
];
const k = (extra = {}) => ({ patienten, vorhandeneVo: new Set(), heute: '2026-10-20', katalog: PHYSIO_POSITIONS, ...extra });
const zuVon = (csv) => ordneSpaltenZu(leseCsv(csv)[0], VO_SPALTEN);

test('Vorlage (Podologie): alle Spalten erkannt, Zeile übernehmbar', () => {
  const zu = zuVon(VO_VORLAGE_CSV);
  assert.deepEqual(voFehlendePflicht(zu, 'podo'), []);
  const e = pruefeVerordnungen(VO_VORLAGE_CSV, zu, k({ bereich: 'podo' }));
  assert.equal(e.ok, 1, JSON.stringify(e.zeilen[0].fehler));
  const v = e.zeilen[0].verordnung;
  assert.equal(v.patient.id, 'p1');
  assert.equal(v.dg, 'DF'); assert.equal(v.buchstabe, 'c');
  assert.equal(v.heilmittel, 'Podologische Komplexbehandlung');
  assert.equal(v.anzahl, 6);
});

test('Ablehnung (Podologie): Frist abgelaufen, schon erbracht, abgerechnet, ohne Unterschrift, unbekannter Patient', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Leitsymptomatik;Anzahl;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;01.08.2026;123456601;DF;a;6;ja;0;nein\n'   // Frist abgelaufen
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;NF;a;6;ja;2;nein\n'   // schon behandelt (Podo Schritt 2)
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;QF;a;6;ja;0;ja\n'     // abgerechnet
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;DF;b;6;nein;0;nein\n' // ohne Unterschrift
    + 'Fremd;Hans;01.01.1960;15.10.2026;123456601;DF;a;6;ja;0;nein\n';    // Patient fehlt
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'podo' }));
  assert.equal(e.ok, 1);
  assert.match(e.zeilen[0].fehler.join(), /Beginnfrist/);
  assert.deepEqual(e.zeilen[1].fehler, []);   // Schritt 2: teilweise erbracht wird bei Podo übernommen
  assert.ok(e.zeilen[1].hinweise.some(h => /Teilweise erbracht/.test(h)));
  assert.match(e.zeilen[2].fehler.join(), /abgerechnet/);
  assert.match(e.zeilen[3].fehler.join(), /Unterschrift/);
  assert.match(e.zeilen[4].fehler.join(), /Patientenstamm/);
});

test('UI (Podologie): nur a), Höchstmenge 4 bei UI2, Nagel fehlt als Hinweis, b) wird abgelehnt', () => {
  const csv = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;DG;Leitsymptomatik;Anzahl\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;UI 2;;6\n'
    + 'Muster;Erika;01.02.1950;16.10.2026;123456601;UI1;b;4\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'podo' }));
  const [a, b] = e.zeilen;
  assert.deepEqual(a.fehler, []);
  assert.equal(a.verordnung.heilmittel, 'Nagelspangenbehandlung');
  assert.ok(a.hinweise.some(h => /Höchstmenge|Mehr als 4/.test(h)));
  assert.ok(a.hinweise.some(h => /Nagel fehlt/.test(h)));
  assert.match(b.fehler.join(), /kennt Leitsymptomatik b/);
});

test('Dublette (Podologie): doppelt in Datei', () => {
  const csv = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;DG;Heilmittel;Anzahl\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;DF;Hornhautabtragung;6\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;DF;Hornhautabtragung;6\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;DF;Nagelbearbeitung;6\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;NF;Hornhautabtragung;6\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'podo' }));
  assert.deepEqual(e.zeilen[0].fehler, []);
  assert.match(e.zeilen[1].fehler.join(), /doppelt in Datei \(Zeile 2\)/);
  assert.deepEqual(e.zeilen[2].fehler, [], 'anderes Heilmittel am selben Tag');
  assert.deepEqual(e.zeilen[3].fehler, [], 'andere Diagnosegruppe am selben Tag');
});

test('voRumpf: Patient-ID, Bereich podo, Leitsymptomatik-Code, Kasse aus der Akte', () => {
  const zu = zuVon(VO_VORLAGE_CSV);
  const v = pruefeVerordnungen(VO_VORLAGE_CSV, zu, k({ bereich: 'podo' })).zeilen[0].verordnung;
  const r = voRumpf(v, '2026-10-20');
  assert.equal(r.patient_id, 'p1');
  assert.equal(r.patient_neu, false);
  assert.equal(r.parsed.rezept.therapiebereich, 'podo');
  assert.equal(r.parsed.rezept.leitsymptomatik, '0010');
  assert.equal(r.parsed.rezept.unterschrift_vorhanden, true);
  assert.equal(r.parsed.patient.krankenkasse_ik, '104212505');
  assert.equal(r.parsed.arzt.lanr, '123456601');
  assert.match(r.parsed.rezept.therapieziele, /Altsystem übernommen am 20\.10\.2026 \(VO-Nr\. 4711\)/);
});

test('Hilfen: Nagel und ja/nein', () => {
  assert.equal(leseNagel('u1 li'), 'U1 links');
  assert.equal(leseNagel('U5 rechts'), 'U5 rechts');
  assert.equal(leseNagel('Zeh'), null);
  assert.equal(janein('X'), true); assert.equal(janein('nein'), false); assert.equal(janein('vielleicht'), null);
});

test('Zuordnung nur über Name + Geburtsdatum, nie KVNR allein (canli-test 21.10.2026)', () => {
  const zwei = [
    { id: 'falsch', first_name: 'Anna', last_name: 'Andere', geburtsdatum: '1960-01-01', versichertennummer: 'A123456780' },
    { id: 'richtig', first_name: 'Erna', last_name: 'Import', geburtsdatum: '1955-05-05', versichertennummer: '' },
  ];
  const csv = 'Nachname;Vorname;Geburtsdatum;Versichertennummer;Krankenkasse;Ausstellungsdatum;LANR;DG;Leitsymptomatik;Anzahl\n'
    + 'Import;Erna;05.05.1955;A123456780;AOK;15.10.2026;123456601;DF;a;6\n'
    + 'Unbekannt;Hans;01.01.1950;A123456780;AOK;15.10.2026;123456601;DF;a;6\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'podo', patienten: zwei }));
  assert.equal(e.zeilen[0].verordnung.patient.id, 'richtig');
  assert.match(e.zeilen[1].fehler.join(), /Patientenstamm/);
});

test('Jede Spalte der eigenen Vorlage wird erkannt', () => {
  const kopf = leseCsv(VO_VORLAGE_CSV)[0];
  const zu = zuVon(VO_VORLAGE_CSV);
  const zugeordnet = new Set(Object.values(zu));
  const fehlt = kopf.filter((_, i) => !zugeordnet.has(i));
  assert.deepEqual(fehlt, []);
});

test('Fall B (Podologie): Frist am ersten Behandlungstag, Menge, Zuzahlungs-Vermerk (gkv-302 21.10.2026)', () => {
  const csv = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;DG;Leitsymptomatik;Anzahl;Erbracht;Erster Behandlungstag;Zuzahlung bereits kassiert (EUR)\n'
    + 'Muster;Erika;01.02.1950;01.07.2026;123456601;DF;c;6;3;20.07.2026;12,50\n'
    + 'Muster;Erika;01.02.1950;02.07.2026;123456601;DF;c;6;3;15.08.2026;\n'
    + 'Muster;Erika;01.02.1950;03.07.2026;123456601;DF;c;6;7;;\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'podo' }));
  assert.deepEqual(e.zeilen[0].fehler, []);
  assert.equal(e.zeilen[0].verordnung.zuzahlungAlt, 12.5);
  assert.equal(e.zeilen[0].verordnung.erbracht, 3);
  assert.match(e.zeilen[1].fehler.join(), /nach der Beginnfrist/);
  assert.match(e.zeilen[2].fehler.join(), /Mehr Einheiten erbracht/);
  assert.match(voRumpf(e.zeilen[0].verordnung, '2026-10-21').parsed.rezept.therapieziele, /Teilweise im Altsystem erbracht: 3/);
});

// ═══════════════════════════════════════════════════════════════════════════
// PHYSIO-KOLU TESTS (Aufgabe W6)
// ═══════════════════════════════════════════════════════════════════════════

test('Physio: Vorlage CSV wird erkannt und ist übernehmbar', () => {
  const zu = zuVon(VO_VORLAGE_CSV_PHYSIO);
  assert.deepEqual(voFehlendePflicht(zu, 'physio'), []);
  const e = pruefeVerordnungen(VO_VORLAGE_CSV_PHYSIO, zu, k({ bereich: 'physio' }));
  assert.equal(e.ok, 1, JSON.stringify(e.zeilen[0].fehler));
  assert.equal(e.rot, 0);
  const v = e.zeilen[0].verordnung;
  assert.equal(v.patient.id, 'p1');
  assert.equal(v.dg, 'WS');
  assert.equal(v.heilmittel_position, 'X0501');
  assert.equal(v.anzahl, 6);
  assert.equal(v.heilmittel_items.length, 1);
  assert.equal(v.heilmittel_items[0].code, 'X0501');
});

test('Physio: Zeilenfarben (grün ok / gelb Hinweis / rot Fehler)', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;Leitsymptomatik;ICD-10;Heilmittel;Anzahl;Frequenz;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    // Zeile 1: Grün (alles vollständig und gültig)
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;WS;a;M54.5;X0501;6;1-2x wtl.;ja;0;nein\n'
    // Zeile 2: Gelb (BSNR fehlt -> Hinweis, aber übernehmbar)
    + 'Muster;Erika;01.02.1950;16.10.2026;123456601;;WS;a;M54.5;X0501;6;1-2x wtl.;ja;0;nein\n'
    // Zeile 3: Rot (LANR fehlt -> Pflichtfehler)
    + 'Muster;Erika;01.02.1950;17.10.2026;;123456700;WS;a;M54.5;X0501;6;1-2x wtl.;ja;0;nein\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(e.zeilen.length, 3);
  // Zeile 1: grün
  assert.equal(e.zeilen[0].fehler.length, 0);
  assert.equal(e.zeilen[0].hinweise.length, 0);
  // Zeile 2: gelb
  assert.equal(e.zeilen[1].fehler.length, 0);
  assert.ok(e.zeilen[1].hinweise.length > 0);
  // Zeile 3: rot
  assert.ok(e.zeilen[2].fehler.length > 0);

  assert.equal(e.ok, 2);
  assert.equal(e.gelb, 1);
  assert.equal(e.rot, 1);
});

test('Physio: Leitsymptomatik kommt mit, fehlt sie: Hinweis, aber kein Entwurf', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;Leitsymptomatik;ICD-10;Heilmittel;Anzahl;Frequenz;Unterschrift;Erbracht;Abgerechnet\n';
  const zeile = ls => `Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;WS;${ls};M54.5;X0501;6;1-2x wtl.;ja;0;nein\n`;
  const lies = ls => { const csv = kopf + zeile(ls); return pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' })).zeilen[0]; };
  assert.equal(lies('a').verordnung.leitsymptomatik, '1000');
  assert.equal(lies('a, c').verordnung.leitsymptomatik, '1010');
  assert.equal(lies('WS-b').verordnung.leitsymptomatik, '0100');
  const ohne = lies('');
  assert.equal(ohne.verordnung.leitsymptomatik, null);
  assert.equal(!!ohne.istEntwurf, false);
  assert.ok(ohne.hinweise.some(h => h.startsWith('Leitsymptomatik (a/b/c) fehlt')));
});

test('Physio: Zeile ohne Frequenz ist GELB (Hinweis), nicht grün', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Frequenz;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;WS;M54.5;X0501;6;;ja;0;nein\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(e.zeilen.length, 1);
  assert.equal(e.zeilen[0].fehler.length, 0);
  assert.ok(e.zeilen[0].hinweise.some(h => h.includes('Frequenz fehlt')));
  assert.equal(e.gelb, 1);
});

test('Physio: Bereits begonnene VO ist ROT („Bereits begonnene Verordnungen bitte von Hand anlegen.")', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;ja;2;nein\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;ja;0;nein\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(e.rot, 1);
  assert.match(e.zeilen[0].fehler.join(), /Bereits begonnene Verordnungen bitte von Hand anlegen/);
  assert.equal(e.zeilen[1].fehler.length, 0);
});

test('Physio: 3 Heilmittel (vorrangig 1-3) -> Summe Einheiten & Items geprüft', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl;Heilmittel 2;Anzahl 2;Heilmittel 3;Anzahl 3\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;X1201;6;X0201;6\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(e.zeilen[0].fehler.length, 0, e.zeilen[0].fehler.join(', '));
  const v = e.zeilen[0].verordnung;
  assert.equal(v.anzahl, 18);
  assert.equal(v.heilmittel_items.length, 3);
  assert.equal(v.heilmittel_items[0].code, 'X0501');
  assert.equal(v.heilmittel_items[1].code, 'X1201');
  assert.equal(v.heilmittel_items[2].code, 'X0201');
  assert.equal(v.heilmittel_position, 'X0501'); // Spiegel von items[0]
});

test('Physio: >3 Heilmittel ist ROT (Maximal 3 vorrangige Heilmittel zulässig)', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl;Heilmittel 2;Anzahl 2;Heilmittel 3;Anzahl 3;Heilmittel 4;Anzahl 4\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;X1201;6;X0201;6;X0106;6\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.ok(e.zeilen[0].fehler.length > 0);
  assert.match(e.zeilen[0].fehler.join(), /Maximal 3 vorrangige Heilmittel/);
  assert.equal(e.rot, 1);
});

test('Physio: Unbekannter Heilmittel-Code ist ROT', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;UNBEKANNT_XYZ;6\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.ok(e.zeilen[0].fehler.length > 0);
  assert.match(e.zeilen[0].fehler.join(), /unbekannt/);
  assert.equal(e.rot, 1);
});

test('Physio: Dublette (gleicher Patient, gleiches Datum, gleiche Position) -> gelb/wird übersprungen', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6\n'
    + 'Muster;Erika;01.02.1950;14.10.2026;123456601;WS;X0501;6\n';
  // p1 hat am 14.10.2026 schon X0501 in Praxura
  const e = pruefeVerordnungen(csv, zuVon(csv), k({
    bereich: 'physio',
    vorhandeneVo: new Set(['p1|2026-10-14|X0501']),
  }));
  // Zeile 0: Erstes Vorkommen -> ok
  assert.equal(e.zeilen[0].fehler.length, 0);
  assert.equal(e.zeilen[0].istDublette, false);
  // Zeile 1: Doppelt in Datei -> gelb (kein Fehler), istDublette = true
  assert.equal(e.zeilen[1].fehler.length, 0);
  assert.equal(e.zeilen[1].istDublette, true);
  assert.match(e.zeilen[1].hinweise.join(), /doppelt in Datei.*übersprungen/);
  // Zeile 2: Schon in Praxura -> gelb (kein Fehler), istDublette = true
  assert.equal(e.zeilen[2].fehler.length, 0);
  assert.equal(e.zeilen[2].istDublette, true);
  assert.match(e.zeilen[2].hinweise.join(), /existiert bereits.*übersprungen/);

  assert.equal(e.ok, 1); // Nur Zeile 0 wird übernommen
  assert.equal(e.rot, 0); // Keine roten Fehler
});

test('Physio: 2 Heilmittel Dublette berücksichtigt ALLE Codes unabhängig von der Reihenfolge', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl;Heilmittel 2;Anzahl Einheiten 2;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    // Zeile 1: X0501 + X1201
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;X1201;6;ja;0;nein\n'
    // Zeile 2: Nur X0501 (darf NICHT als Dublette von Zeile 1 markiert werden!)
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;;;ja;0;nein\n'
    // Zeile 3: X1201 + X0501 (gleiche Codes in umgekehrter Reihenfolge -> echte Dublette von Zeile 1!)
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X1201;6;X0501;6;ja;0;nein\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(e.zeilen.length, 3);
  // Zeile 1: ok
  assert.equal(e.zeilen[0].istDublette, false);
  // Zeile 2: nur 1 HM, keine Dublette von Zeile 1!
  assert.equal(e.zeilen[1].istDublette, false);
  // Zeile 3: echte Dublette von Zeile 1 (Reihenfolge X1201 + X0501 ist egal)
  assert.equal(e.zeilen[2].istDublette, true);
  assert.match(e.zeilen[2].hinweise.join(), /doppelt in Datei/);
});

test('Physio: Türkische und deutsche Sonderzeichen + UTF-8 BOM', () => {
  const bomCsv = '\uFEFFNachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Unterschrift;Erbracht;Abgerechnet\n'
    + 'Şahin;Çağlar;15.06.1985;15.10.2026;123456601;123456700;WS;M54.5;X0501;6;ja;0;nein\n';
  const e = pruefeVerordnungen(bomCsv, zuVon(bomCsv), k({ bereich: 'physio' }));
  assert.equal(e.zeilen.length, 1);
  assert.equal(e.zeilen[0].fehler.length, 0, e.zeilen[0].fehler.join());
  assert.equal(e.zeilen[0].verordnung.patient.id, 'p2');
  assert.equal(e.zeilen[0].verordnung.csvName, 'Şahin, Çağlar');
  assert.equal(e.ok, 1);
});

test('Physio: voRumpf trägt therapie_bereich physio und heilmittel_items', () => {
  const csv = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;Heilmittel;Anzahl;Heilmittel 2;Anzahl 2\n'
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;WS;X0501;6;X1201;6\n';
  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  const v = e.zeilen[0].verordnung;
  const r = voRumpf(v, '2026-10-20');
  assert.equal(r.patient_id, 'p1');
  assert.equal(r.parsed.rezept.therapiebereich, 'physio');
  assert.equal(r.parsed.rezept.heilmittel_position, 'X0501');
  assert.equal(r.parsed.rezept.anzahl_einheiten, 12);
  assert.equal(r.parsed.rezept.heilmittel_items.length, 2);
  assert.equal(r.parsed.rezept.heilmittel_items[0].code, 'X0501');
  assert.equal(r.parsed.rezept.heilmittel_items[1].code, 'X1201');
});

test('voImportSchluessel: X0501 und 20501 sind aequivalent (Positionen-Normalisierung)', () => {
  const k1 = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: ['X0501'] });
  const k2 = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: ['20501'] });
  const k3 = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '15.10.2026', codes: ['10501'] });
  assert.equal(k1, 'p1|2026-10-15|X0501');
  assert.equal(k2, 'p1|2026-10-15|X0501');
  assert.equal(k3, 'p1|2026-10-15|X0501');
  assert.equal(k1, k2);
  assert.equal(k2, k3);
});

test('voImportSchluessel: Mehrfach-Codes sortiert und reihenfolgeunabhaengig', () => {
  const kA = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: ['21201', 'X0501'] });
  const kB = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: ['20501', 'X1201'] });
  const kC = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: [{ code: 'X0501' }, { code: '21201' }] });
  assert.equal(kA, 'p1|2026-10-15|X0501+X1201');
  assert.equal(kA, kB);
  assert.equal(kB, kC);
});

test('voImportSchluessel: DB-Zeile mit heilmittel_items + heilmittel_position erzeugt gleichen Schluessel wie CSV-Zeile', () => {
  const dbRow = {
    patient_id: 'p1',
    ausstellungsdatum: '2026-10-15',
    heilmittel_position: '20501',
    heilmittel_items: [{ code: '20501', einheiten: 6 }, { code: '21201', einheiten: 6 }],
    ergaenzend_position: null,
    therapie_bereich: 'physio',
  };
  const dbCodes = codesAusVerordnung(dbRow);
  const dbKey = voImportSchluessel({
    patientId: dbRow.patient_id,
    ausstellungsdatum: dbRow.ausstellungsdatum,
    codes: dbCodes,
    bereich: dbRow.therapie_bereich,
  });

  const csvCodes = ['X0501', 'X1201'];
  const csvKey = voImportSchluessel({
    patientId: 'p1',
    ausstellungsdatum: '15.10.2026',
    codes: csvCodes,
    bereich: 'physio',
  });

  assert.equal(dbKey, 'p1|2026-10-15|X0501+X1201');
  assert.equal(csvKey, dbKey);
});

test('W15 P1: Gleiche Datei zweimal importiert -> beim 2. Mal 0 uebernommen, alle Zeilen „bereits vorhanden"', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;WS;M54.5;X0501;6;ja;0;nein\n'
    + 'Şahin;Çağlar;15.06.1985;16.10.2026;123456601;123456700;WS;M54.5;X0501;6;ja;0;nein\n';

  // 1. Import: saubere DB -> 2 werden übernommen
  const import1 = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio', vorhandeneVo: new Set() }));
  assert.equal(import1.ok, 2);
  assert.equal(import1.rot, 0);
  const uebernehmbar1 = import1.zeilen.filter(z => !z.fehler.length && !z.istDublette);
  assert.equal(uebernehmbar1.length, 2);

  // Simulation: Server hat die Rezepte gespeichert (Backend speichert 20501)
  const dbRows = [
    { patient_id: 'p1', ausstellungsdatum: '2026-10-15', heilmittel_position: '20501', heilmittel_items: [{ code: '20501' }], therapie_bereich: 'physio' },
    { patient_id: 'p2', ausstellungsdatum: '2026-10-16', heilmittel_position: '20501', heilmittel_items: [{ code: '20501' }], therapie_bereich: 'physio' },
  ];
  const vorhandeneVo = new Set();
  for (const r of dbRows) {
    vorhandeneVo.add(voImportSchluessel({
      patientId: r.patient_id,
      ausstellungsdatum: r.ausstellungsdatum,
      codes: codesAusVerordnung(r),
      bereich: r.therapie_bereich,
    }));
  }

  // 2. Import: dieselbe Datei erneut importiert
  const import2 = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio', vorhandeneVo }));
  const uebernehmbar2 = import2.zeilen.filter(z => !z.fehler.length && !z.istDublette);
  assert.equal(uebernehmbar2.length, 0, 'Beim 2. Import duerfen 0 Verordnungen uebernommen werden');
  assert.equal(import2.zeilen[0].istDublette, true);
  assert.equal(import2.zeilen[1].istDublette, true);
  assert.ok(import2.zeilen[0].hinweise.some(h => /bereits vorhanden|existiert bereits/.test(h)));
  assert.ok(import2.zeilen[1].hinweise.some(h => /bereits vorhanden|existiert bereits/.test(h)));
});

test('W15 P2: Ueberschreitung der Hoechstmenge in Physio (WS: 12 > 6) zeigt gelb mit „wird als Entwurf übernommen"', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;WS;M54.5;X0501;12;ja;0;nein\n';

  const e = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(e.zeilen.length, 1);
  const z = e.zeilen[0];
  assert.equal(z.fehler.length, 0, 'Kein harter Fehler');
  assert.equal(z.istDublette, false);
  assert.equal(z.istEntwurf, true, 'Muss als Entwurf gekennzeichnet sein');
  assert.ok(z.hinweise.some(h => h.startsWith('wird als Entwurf übernommen:')), 'Hinweis mit „wird als Entwurf übernommen"');
  assert.ok(z.hinweise.some(h => /Höchstmenge überschritten/i.test(h)), 'Grund Höchstmenge genannt');
  assert.equal(e.gelb, 1, 'In gelb/Hinweis gezaehlt');
  assert.equal(e.rot, 0, 'Kein Blocker');
});

test('E6d Ergo: fehlt der zweite ICD-10-Code der Diagnoseliste, nennt der Import den Grund mit', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Unterschrift;Erbracht;Abgerechnet\n';
  const grund = (/** @type {string} */ icd) => {
    const csv = `${kopf}Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;EN2;${icd};X4102;12;ja;0;nein\n`;
    return pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'ergo' })).zeilen[0].hinweise.find((/** @type {string} */ h) => /Höchstmenge überschritten/.test(h));
  };
  assert.match(grund('M47.12') ?? '', /EN2: 12 statt max\. 10 Einheiten\)\. Die Bedingung der Diagnoseliste \(Alter oder zweiter ICD-10-Code\) ist nicht belegt/);
  assert.match(grund('M54.5') ?? '', /EN2: 12 statt max\. 10 Einheiten\)$/, 'ohne Listeneintrag bleibt es beim kurzen Satz');
});

test('W15 P3: Dublette mit Höchstmenge-Überschreitung zeigt nur „übersprungen", nicht zugleich „Entwurf"', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Unterschrift;Erbracht;Abgerechnet\n';
  const csv = kopf
    + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;WS;M54.5;X0501;12;ja;0;nein\n';
  const erst = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio' }));
  assert.equal(erst.zeilen[0].istEntwurf, true);

  const vorhandeneVo = new Set([voImportSchluessel({
    patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: ['20501'], bereich: 'physio',
  })]);
  const z = pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'physio', vorhandeneVo })).zeilen[0];
  assert.equal(z.istDublette, true);
  assert.equal(z.istEntwurf, false);
  assert.ok(z.hinweise.some(h => /bereits vorhanden/.test(h)));
  assert.ok(!z.hinweise.some(h => h.startsWith('wird als Entwurf übernommen')), 'kein Widerspruch zum Überspringen');
});

test('PHYSIO_FALLBACK_HOECHSTMENGE enthaelt exakt die 13 HeilM-RL-Physio-Gruppen (ohne Alt-/Ergo-Codes)', () => {
  assert.deepEqual(
    Object.keys(PHYSIO_FALLBACK_HOECHSTMENGE).sort(),
    ['AT', 'CS', 'EX', 'GE', 'LY', 'PN', 'SO1', 'SO2', 'SO3', 'SO4', 'SO5', 'WS', 'ZN'],
  );
  assert.equal(PHYSIO_FALLBACK_HOECHSTMENGE.SO4, 6);
  assert.equal(PHYSIO_FALLBACK_HOECHSTMENGE.SO5, 6);
  assert.equal(PHYSIO_FALLBACK_HOECHSTMENGE.ZN, 10);
  assert.equal(PHYSIO_FALLBACK_HOECHSTMENGE.PN, 10);
  for (const altOrErgo of ['WS1', 'WS2', 'EX1', 'EX2', 'EX3', 'ZN1', 'ZN2', 'AT1', 'AT2', 'AT3', 'LY1', 'LY2', 'LY3', 'PS1', 'PS2', 'SB1', 'SB2']) {
    assert.equal(Object.hasOwn(PHYSIO_FALLBACK_HOECHSTMENGE, altOrErgo), false, altOrErgo);
  }

  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Frequenz;Unterschrift;Erbracht;Abgerechnet\n';
  const csvOk = kopf + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;SO5;M54.5;X0501;6;1-2x wtl.;ja;0;nein\n';
  const resOk = pruefeVerordnungen(csvOk, zuVon(csvOk), k({ bereich: 'physio' }));
  assert.equal(resOk.ok, 1);
  assert.equal(resOk.rot, 0);
  assert.equal(resOk.zeilen[0].istEntwurf, false);

  const csvUeber = kopf + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;SO5;M54.5;X0501;7;1-2x wtl.;ja;0;nein\n';
  const resUeber = pruefeVerordnungen(csvUeber, zuVon(csvUeber), k({ bereich: 'physio' }));
  assert.equal(resUeber.zeilen[0].istEntwurf, true);
  assert.match(resUeber.zeilen[0].hinweise.join(' '), /SO5: 7 statt max\. 6 Einheiten/);
});

// ── Logopädie: gespeichert wird 'stimme', nicht der interne Name 'logo' ──

const CSV_LOGO = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Heilmittel;Anzahl;Frequenz;Unterschrift\n'
  + 'Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;SP1;F80.1;X3103;10;1x wöchentlich;ja\n';

test('Import schreibt je Fachbereich den Wert, den der Server dafür speichert (Parität zu FACHBEREICHE)', () => {
  for (const f of Object.values(FACHBEREICHE)) {
    const v = pruefeVerordnungen(CSV_LOGO, zuVon(CSV_LOGO), k({ bereich: f.sektor })).zeilen[0].verordnung;
    assert.equal(voRumpf(v, '2026-10-20').parsed.rezept.therapiebereich, f.therapieBereich, f.sektor);
  }
});

/** So viel Browser, wie der Import-Dialog braucht: jeder Selektor liefert ein Element mit Listenern. */
function dialogElement() {
  const kinder = new Map(), hoerer = {};
  return {
    style: {}, dataset: {}, innerHTML: '',
    querySelector(sel) { if (!kinder.has(sel)) kinder.set(sel, dialogElement()); return kinder.get(sel); },
    querySelectorAll: () => [], appendChild() {}, remove() {},
    addEventListener(typ, f) { hoerer[typ] = f; },
    loese: (typ, ereignis = {}) => hoerer[typ](ereignis),
  };
}

/** So legt der Server die Verordnung ab: dieselben Funktionen wie in POST /api/rezept/confirm. */
function gespeichert({ patient_id, parsed: { rezept, arzt } }) {
  return {
    owner_id: 'praxis', patient_id, ausstellungsdatum: arzt.ausstellungsdatum, doctor_lanr: arzt.lanr,
    diagnosegruppe: rezept.diagnosegruppe, leitsymptomatik: rezept.leitsymptomatik, heilmittel: rezept.heilmittel,
    heilmittel_position: heilmittelPositionAufloesen(rezept), heilmittel_items: rezept.heilmittel_items,
    ergaenzend_position: rezept.ergaenzend_position, therapie_bereich: therapieBereichAusRezept(rezept),
  };
}

/** Öffnet den echten Dialog, wählt die Datei, klickt „Weiter zur Vorschau" und liefert deren HTML. */
const vorschauHtml = async (o) => (await importLauf(o)).vorschau;

/**
 * Der echte Dialog. Mit `uebernehmen` klickt er danach „übernehmen": Gesendetes landet wie auf dem Server
 * in `zeilen`. `vorDemSenden` läuft zwischen Vorschau und Klick. `leseFehler` entscheidet je Abfrage der
 * Verordnungen (nach ihren eq-Werten), ob das Lesen scheitert. Wie PostgREST kommen höchstens 1000 Zeilen je Abfrage.
 */
async function importLauf({ csv, bereich, katalog, zeilen, uebernehmen = false, vorDemSenden = () => {}, leseFehler = () => false, wahl, sitzungen = [], antwort, klicks = 1 }) {
  let gesendet = 0;
  const supabase = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'synthetisch' } } }) },
    from(tabelle) {
      const filter = [], gleich = {};
      let von = 0, bis = 999;
      const q = {
        select: () => q, order: () => q, update: () => q, insert: () => q, delete: () => q,
        upsert: (neu) => { if (tabelle === 'prescription_sessions') sitzungen.push(...[neu].flat()); return q; },
        eq(spalte, wert) { gleich[spalte] = wert; filter.push(z => z[spalte] === wert); return q; },
        in(spalte, werte) { filter.push(z => werte.includes(z[spalte])); return q; },
        range(a, b) { von = a; bis = Math.min(b, a + 999); return q; },
        then: (ok, fehler) => Promise.resolve(tabelle === 'prescriptions' && leseFehler(gleich)
          ? { data: null, error: { message: 'synthetischer Lesefehler' } }
          : { data: tabelle === 'prescriptions' ? zeilen.filter(z => filter.every(f => f(z))).slice(von, bis + 1) : [], error: null },
        ).then(ok, fehler),
      };
      return q;
    },
  };
  const modal = dialogElement(), vorher = globalThis.document, vorherFetch = globalThis.fetch;
  globalThis.fetch = async (url, { body }) => {
    assert.equal(String(url), '/api/rezept/confirm');
    gesendet++;
    if (antwort) return antwort;
    zeilen.push(gespeichert(JSON.parse(body)));
    return { ok: true, status: 200, json: async () => ({ success: true, prescription_id: `rx-${zeilen.length}` }) };
  };
  globalThis.document = { getElementById: () => null, createElement: () => modal, body: dialogElement(), addEventListener() {}, removeEventListener() {} };
  try {
    oeffneVerordnungImport({ supabase, ownerId: 'praxis', apiBasis: '/api', bereich, katalog, bestehende: () => patienten, showToast: assert.fail, nachImport() {} });
    const inhalt = modal.querySelector('[data-pi="inhalt"]');
    if (wahl) inhalt.querySelector('[data-pi="bereich"]').loese('change', { target: { value: wahl } });
    await inhalt.querySelector('[data-pi="datei"]').loese('change', { target: { files: [new TextEncoder().encode(csv)] } });
    modal.querySelector('[data-pi="fuss"]').querySelector('[data-pi="weiter"]').loese('click');
    for (let i = 0; i < 50 && !inhalt.innerHTML.includes('<tbody>'); i++) await new Promise(r => setTimeout(r, 0));
    assert.match(inhalt.innerHTML, /<tbody>/, 'Vorschau wurde gezeichnet');
    const vorschau = inhalt.innerHTML;
    if (!uebernehmen) return { vorschau, gesendet, ende: '' };
    vorDemSenden();
    for (let i = 0; i < klicks; i++) modal.querySelector('[data-pi="fuss"]').querySelector('[data-pi="los"]').loese('click');
    for (let i = 0; i < 200 && !/übernommen\.<\/p>/.test(inhalt.innerHTML); i++) await new Promise(r => setTimeout(r, 0));
    assert.match(inhalt.innerHTML, /übernommen\.<\/p>/, 'Übernahme ist fertig');
    return { vorschau, gesendet, ende: inhalt.innerHTML };
  } finally { globalThis.document = vorher; globalThis.fetch = vorherFetch; }
}

test('Fall 14, 22 · Logo: die Vorschau findet die importierte Verordnung, auch eine früher als „logo" gespeicherte', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T10:00:00Z') });   // Beginnfrist läuft noch
  // So legt der Server die Zeile ab: Position mit erster Ziffer 3, Zeilen mit X-Code.
  const zeile = {
    owner_id: 'praxis', patient_id: 'p1', ausstellungsdatum: '2026-10-15', doctor_lanr: '123456601', diagnosegruppe: 'SP1',
    heilmittel: 'Sprachtherapie', heilmittel_position: '33103', heilmittel_items: [{ code: 'X3103', einheiten: 10 }],
  };
  const html = (extra) => vorschauHtml({ csv: CSV_LOGO, bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen: [{ ...zeile, ...extra }] });
  assert.match(await html({ therapie_bereich: 'stimme' }), /schon in Praxura/);
  assert.match(await html({ therapie_bereich: 'logo' }), /schon in Praxura/);
  assert.doesNotMatch(await html({ therapie_bereich: 'stimme', ausstellungsdatum: '2026-10-14' }), /schon in Praxura/);
  assert.doesNotMatch(await html({ therapie_bereich: 'stimme', owner_id: 'andere-praxis' }), /schon in Praxura/);
});

test('Physio: die Vorschau findet die importierte Verordnung wie bisher', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T10:00:00Z') });
  const csv = CSV_LOGO.replace('SP1;F80.1;X3103;10', 'WS;M54.5;X0501;6');
  const html = await vorschauHtml({ csv, bereich: 'physiotherapy', katalog: PHYSIO_POSITIONS, zeilen: [{
    owner_id: 'praxis', patient_id: 'p1', ausstellungsdatum: '2026-10-15', heilmittel_position: '20501',
    heilmittel_items: [{ code: 'X0501', einheiten: 6 }], therapie_bereich: 'physio',
  }] });
  assert.match(html, /bereits vorhanden/);
});

// ── Podologie und Alt-Sektor „praxis": der zweite Import erkennt die Verordnung wieder ──

const csvPodo = (dg, hm, extra = {}) => 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;DG;ICD-10;Heilmittel;Anzahl;Unterschrift\n'
  + `Muster;Erika;01.02.1950;${extra.datum || '15.10.2026'};123456601;123456700;${dg};${/^UI/.test(dg) ? 'L60.0' : 'E11.74'};${hm};4;ja\n`;
const CSV_PRAXIS = CSV_LOGO.replace('SP1;F80.1;X3103;10', 'WS;M54.5;X0501;6');
const HM = { a: 'Hornhautabtragung', b: 'Nagelbearbeitung', c: 'Podologische Komplexbehandlung' };
const uhr = (t) => t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-10-20T10:00:00Z') });
/** Eine früher gespeicherte Zeile: 15.10.2026, DF, sonst nur, was der Fall nennt. */
const altbestand = (extra) => ({
  owner_id: 'praxis', patient_id: 'p1', ausstellungsdatum: '2026-10-15', doctor_lanr: '123456601', diagnosegruppe: 'DF',
  leitsymptomatik: null, heilmittel: null, heilmittel_position: null, heilmittel_items: [], ergaenzend_position: null, therapie_bereich: 'podo', ...extra,
});

for (const [name, csv, bereich, wahl] of [
  ['Podologie DF a)', csvPodo('DF', HM.a), 'podologie'], ['Podologie DF b)', csvPodo('DF', HM.b), 'podologie'],
  ['Podologie DF c)', csvPodo('DF', HM.c), 'podologie'], ['Podologie, eigene Vorlage', VO_VORLAGE_CSV, 'podologie'],
  ['Nagelspange UI1', csvPodo('UI1', 'Nagelspange'), 'podologie'], ['Nagelspange UI2', csvPodo('UI 2', 'Nagelspangenbehandlung'), 'podologie'],
  ['Sektor praxis, Physiotherapie gewählt', CSV_PRAXIS, 'praxis', 'physio'],
]) {
  test(`${name}: dieselbe Datei zweimal legt nur eine Verordnung an`, async (t) => {
    uhr(t);
    const zeilen = [], lauf = (o) => importLauf({ csv, bereich, wahl, katalog: PHYSIO_POSITIONS, zeilen, uebernehmen: true, ...o });
    const bekannt = wahl ? /bereits vorhanden/ : /schon in Praxura/;
    assert.equal((await lauf()).gesendet, 1);
    const zweiter = await lauf();
    assert.match(zweiter.vorschau, bekannt, 'Vorschau');
    assert.equal(zweiter.gesendet, 0);
    // Kommt die Verordnung erst nach der Vorschau dazu, hält die Prüfung vor dem Senden sie auf.
    const [zeile] = zeilen.splice(0);
    const spaet = await lauf({ vorDemSenden: () => zeilen.push(zeile) });
    assert.doesNotMatch(spaet.vorschau, bekannt);
    assert.equal(spaet.gesendet, 0, 'vor dem Senden');
    assert.match(spaet.ende, /1 bereits vorhanden \(übersprungen\)/);
  });
}

test('Podologie-Altbestand: mit und ohne Position wiedererkannt', async (t) => {
  uhr(t);
  for (const [zeile, dg, hm] of [
    [{ heilmittel: HM.c, heilmittel_position: '78010' }, 'DF', HM.c],
    [{ heilmittel: HM.c, heilmittel_position: '78020' }, 'DF', HM.c],
    [{ heilmittel: HM.c }, 'DF', HM.c],
    [{ heilmittel: HM.a }, 'DF', HM.a],
    [{ leitsymptomatik: 'DF-c', diagnosegruppe: 'DF-c' }, 'DF', HM.c],
    [{ leitsymptomatik: 'b', heilmittel_position: '78010' }, 'DF', HM.b],
    // Kein Heilmittel erkennbar: 78010 gilt für a, b und c. Lieber sichtbar abgelehnt als doppelt abgerechnet.
    [{ heilmittel: 'Podologische Behandlung (klein)', heilmittel_position: '78010' }, 'DF', HM.b],
    [{ heilmittel_position: '78020' }, 'DF', HM.c],
    [{ diagnosegruppe: 'UI2', heilmittel_position: '78610' }, 'UI2', 'Nagelspange'],
    [{ diagnosegruppe: 'UI2', heilmittel: 'Nagelspangenbehandlung' }, 'UI2', 'Nagelspange'],
  ]) {
    const e = await importLauf({ csv: csvPodo(dg, hm), bereich: 'podologie', zeilen: [altbestand(zeile)] });
    assert.match(e.vorschau, /schon in Praxura/, JSON.stringify(zeile));
  }
});

test('Podologie: andere Diagnosegruppe, anderes Heilmittel oder anderer Tag gilt nicht als doppelt', async (t) => {
  uhr(t);
  for (const [zeile, dg, hm] of [
    [{ heilmittel: HM.c }, 'NF', HM.c],
    [{ heilmittel_position: '78010', heilmittel: HM.c }, 'QF', HM.c],
    [{ diagnosegruppe: 'UI1', heilmittel: 'Nagelspangenbehandlung' }, 'UI2', 'Nagelspange'],
    [{ diagnosegruppe: 'UI2', heilmittel_position: '78610' }, 'DF', HM.a],
    [{ heilmittel: HM.a, heilmittel_position: '78010' }, 'DF', HM.b],   // gleiche Position, anderes Heilmittel
    [{ leitsymptomatik: '1000', heilmittel_position: '78010' }, 'DF', HM.c],
    [{ heilmittel_position: '78020' }, 'DF', HM.a],                       // 78020 gibt es nur bei c)
    [{ heilmittel: HM.c, ausstellungsdatum: '2026-10-14' }, 'DF', HM.c],
    [{ heilmittel: HM.c, owner_id: 'andere-praxis' }, 'DF', HM.c],
  ]) {
    const zeilen = [altbestand(zeile)];
    const e = await importLauf({ csv: csvPodo(dg, hm), bereich: 'podologie', zeilen, uebernehmen: true });
    assert.doesNotMatch(e.vorschau, /schon in Praxura/, JSON.stringify(zeile));
    assert.equal(e.gesendet, 1, JSON.stringify(zeile));
  }
});

test('Podologie: in der Maske erfasst, dann importiert', async (t) => {
  uhr(t);
  // Leitsymptomatik als Kästchen a-b-c-d (lsCollect), Heilmittel und Position wie die Maske sie schreibt (verordnung-podo.js).
  for (const [dg, maske, hm] of [
    ['DF', { leitsymptomatik: '1000', heilmittel: HM.a, heilmittel_position: '78010' }, HM.a],
    ['DF', { leitsymptomatik: '0010', heilmittel: HM.c, heilmittel_position: null }, HM.c],
    ['NF', { leitsymptomatik: '1100', heilmittel: HM.c, heilmittel_position: null }, HM.c],   // a und b = Komplexbehandlung
    ['DF', { leitsymptomatik: '0010', heilmittel: 'Podologische Behandlung (groß)', heilmittel_position: '78020' }, HM.c],
    ['UI1', { leitsymptomatik: '1000', heilmittel: 'Nagelspangenbehandlung', heilmittel_position: '78610' }, 'Nagelspange'],
  ]) {
    const zeile = gespeichert(verordnungFuerBackend({ nutzlast: {
      patient_id: 'p1', therapie_bereich: 'podo', ausstellungsdatum: '2026-10-15', doctor_lanr: '123456601', diagnosegruppe: dg, ...maske,
    } }));
    const e = await importLauf({ csv: csvPodo(dg, hm), bereich: 'podologie', zeilen: [zeile] });
    assert.match(e.vorschau, /schon in Praxura/, JSON.stringify(maske));
  }
});

test('Sektor praxis: findet als „physio" und früher als „praxis" gespeicherte, trennt andere Heilmittel', async (t) => {
  uhr(t);
  const lauf = (extra) => importLauf({ csv: CSV_PRAXIS, bereich: 'praxis', wahl: 'physio', katalog: PHYSIO_POSITIONS, zeilen: [altbestand({
    diagnosegruppe: 'WS', heilmittel_position: '20501', heilmittel_items: [{ code: 'X0501', einheiten: 6 }], ...extra,
  })] });
  assert.match((await lauf({ therapie_bereich: 'physio' })).vorschau, /bereits vorhanden/);
  assert.match((await lauf({ therapie_bereich: 'praxis' })).vorschau, /bereits vorhanden/);
  assert.doesNotMatch((await lauf({ therapie_bereich: 'physio', heilmittel_position: '21201', heilmittel_items: [{ code: 'X1201', einheiten: 6 }] })).vorschau, /bereits vorhanden/);
});

test('Fall 25 · Prüfung vor dem Senden nicht lesbar: Zeile wird nicht gesendet, die übrigen laufen, der zweite Import holt sie nach', async (t) => {
  uhr(t);
  const csv = csvPodo('DF', HM.c) + csvPodo('DF', HM.c, { datum: '14.10.2026' }).split('\n')[1] + '\n';
  const zeilen = [], lauf = (o) => importLauf({ csv, bereich: 'podologie', zeilen, uebernehmen: true, ...o });
  const erster = await lauf({ leseFehler: (gleich) => gleich.ausstellungsdatum === '2026-10-15' });
  assert.equal(erster.gesendet, 1);
  assert.deepEqual(zeilen.map(z => z.ausstellungsdatum), ['2026-10-14'], 'nur die geprüfte Zeile');
  assert.match(erster.ende, /<b>1<\/b> Verordnung übernommen/);
  assert.match(erster.ende, /1 nicht übernommen:/);
  assert.match(erster.ende, /Zeile 2: Konnte nicht mit den vorhandenen Verordnungen abgeglichen werden\. Bitte noch einmal importieren\./);
  assert.doesNotMatch(erster.ende, /synthetischer Lesefehler/);

  const zweiter = await lauf();
  assert.equal(zweiter.vorschau.match(/schon in Praxura/g)?.length, 1);
  assert.equal(zweiter.gesendet, 1);
  assert.deepEqual(zeilen.map(z => z.ausstellungsdatum), ['2026-10-14', '2026-10-15']);
});

test('Fall 28 · Vorschau erkennt die Verordnung auch hinter der 1000. gespeicherten Zeile', async (t) => {
  uhr(t);
  const zeilen = [...Array.from({ length: 1000 }, () => altbestand({ patient_id: 'p2', heilmittel: HM.c })), altbestand({ heilmittel: HM.c })];
  assert.match((await importLauf({ csv: csvPodo('DF', HM.c), bereich: 'podologie', zeilen })).vorschau, /schon in Praxura/);
});

test('Fall 14 · voImportSchluessel: Physio, Ergo und Logo tragen die Diagnosegruppe im Schlüssel', () => {
  const s = (bereich, codes) => voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes, lanr: '123456601', dg: 'WS', bereich });
  assert.equal(s('physio', ['20501', 'X1201']), 'p1|2026-10-15|X0501+X1201|WS');
  assert.equal(s('ergo', ['54105']), 'p1|2026-10-15|X4105|WS');
  assert.equal(s('stimme', ['33103']), 'p1|2026-10-15|X3103|WS');
  assert.equal(s('physio', []), null);
  assert.equal(s('ergo', []), null);
  assert.equal(s('stimme', []), 'p1|2026-10-15|123456601|WS');
});

// ── Logopädie: Behandlungszeit, mehrere Zeilen, ergänzendes Heilmittel (S3) ──

const logoCsv = (felder) => 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Frequenz;Unterschrift;Heilmittel;Anzahl;Heilmittel 2;Anzahl Einheiten 2;Ergänzendes Heilmittel;Ergänzende Einheiten\n'
  + `Muster;Erika;01.02.1950;15.10.2026;123456601;123456700;SP5;R47.0;1x wöchentlich;ja;${felder}\n`;
const logoZeilen = (felder, extra = {}) => {
  const csv = logoCsv(felder);
  return pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, ...extra })).zeilen[0];
};

test('Fall 09 · Import: Einzel ohne Zeit = 30 Minuten mit Marke, als Entwurf bis zum Vergleich mit dem Papier', () => {
  const z = logoZeilen('Stimmtherapie;10;;;;');
  assert.deepEqual(z.fehler, []);
  assert.deepEqual([z.verordnung.heilmittel_items[0].code, z.verordnung.heilmittel_items[0].minuten_angenommen], ['X3102', true]);
  assert.equal(z.istEntwurf, true);
  assert.match(z.entwurfGrund, /In der übernommenen Liste steht keine Behandlungszeit/);
  const rezept = voRumpf(z.verordnung, '2026-10-20').parsed.rezept;
  assert.deepEqual([rezept.aus_import, rezept.heilmittel_items[0].minuten_angenommen], [true, true]);
});

test('Fall 09 · Import: Zeit im Text gilt, Gruppe ohne Zeit und falsche Zeit werden nie gefüllt', () => {
  const mit = logoZeilen('Stimmtherapie 45 Min;10;;;;');
  assert.equal(mit.verordnung.heilmittel_position, 'X3103');
  assert.equal(mit.istEntwurf, false);
  for (const [text, grund] of [['Gruppentherapie', /fehlt die Behandlungszeit/], ['Stimmtherapie 20 Min', /30, 45 oder 60/]]) {
    const z = logoZeilen(`${text};10;;;;`);
    assert.deepEqual(z.fehler, []);
    assert.equal(z.verordnung.heilmittel_position, null, text);
    assert.equal(z.verordnung.heilmittel, text);
    assert.match(z.entwurfGrund, grund);
  }
});

test('Fall 01, 05, 06 · Import: zwei Zeilen; doppelte Position und ergänzendes Heilmittel bleiben rot; fehlende Menge wird Entwurf', () => {
  const zwei = logoZeilen('Einzel 30;5;Einzel 45;5;;');
  assert.deepEqual([zwei.fehler, zwei.istEntwurf, zwei.verordnung.anzahl], [[], false, 10]);
  assert.deepEqual(zwei.verordnung.heilmittel_items.map((i) => [i.code, i.einheiten]), [['X3102', 5], ['X3103', 5]]);
  assert.match(logoZeilen('Einzel 45;5;33103;5;;').fehler.join(), /nicht mehrfach/);
  const erg = logoZeilen('Einzel 45;10;;;Eis;10');
  assert.match(erg.fehler.join(), /kein ergänzendes Heilmittel/);
  const ohne = logoZeilen('Einzel 30;5;Einzel 45;;;');
  assert.deepEqual(ohne.fehler, []);
  assert.match(ohne.entwurfGrund, /fehlt die Anzahl/);
  assert.match(logoZeilen('Einzel 30;;;;;').fehler.join(), /größer als 0/, 'ganz ohne Menge bleibt die Zeile rot');
});

test('Import: Eine ungeklärte Logo-Zeile wird beim zweiten Einlesen wiedererkannt', () => {
  const z = logoZeilen('Gruppentherapie;10;;;;');
  const key = voImportSchluessel({ patientId: 'p1', ausstellungsdatum: '2026-10-15', codes: codesAusVerordnung({ heilmittel: 'Gruppentherapie', heilmittel_position: null }), dg: 'SP5', bereich: 'stimme' });
  assert.equal(z.schluessel, key);
});

test('Fall 29 bis 31 · Import: Physio, Ergo und Podologie senden kein aus_import', () => {
  for (const bereich of ['physio', 'ergo', 'podo']) {
    const v = pruefeVerordnungen(CSV_LOGO, zuVon(CSV_LOGO), k({ bereich })).zeilen[0].verordnung;
    assert.equal('aus_import' in voRumpf(v, '2026-10-20').parsed.rezept, false, bereich);
  }
});

test('Fall 10 · Import Logopädie: ohne Heilmittelspalte fehlt eine Pflichtspalte', () => {
  const zu = { nachname: 0, geburtsdatum: 1, ausstellungsdatum: 2, lanr: 3, diagnosegruppe: 4, leitsymptomatik: 5, anzahl: 6 };
  assert.deepEqual(voFehlendePflicht(zu, 'logopaedie'), ['Heilmittel']);
  assert.deepEqual(voFehlendePflicht({ ...zu, heilmittel: 7 }, 'logopaedie'), []);
});

// ── S7: Tabellenimport Logopädie ───────────────────────────────────────────

/** Eine Logopädie-Zeile; `f` überschreibt die Spalten der Grundzeile. */
const LOGO_KOPF = ['Nachname', 'Vorname', 'Geburtsdatum', 'Ausstellungsdatum', 'LANR', 'BSNR', 'Diagnosegruppe', 'ICD-10', 'Heilmittel', 'Anzahl', 'Frequenz', 'Unterschrift', 'Einheiten schon erbracht'];
const LOGO_GRUND = ['Muster', 'Erika', '01.02.1950', '15.10.2026', '123456601', '123456700', 'ST1', 'R49.0', '33103', '10', '1x wöchentlich', 'ja', '0'];
const logoDatei = (...zeilen) => [LOGO_KOPF, ...zeilen.map((f) => LOGO_GRUND.map((w, i) => f[LOGO_KOPF[i]] ?? w))].map((z) => z.join(';')).join('\n') + '\n';
const pruefe = (csv, extra = {}) => pruefeVerordnungen(csv, zuVon(csv), k({ bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, ...extra }));

test('Fall 08 · Vorlage Logopädie: eigene Spalten, Titel und Dateiname, mehrere Zeilen, ohne Podologie', async () => {
  const zu = zuVon(VO_VORLAGE_CSV_LOGO);
  assert.deepEqual(voFehlendePflicht(zu, 'logopaedie'), []);
  const e = pruefe(VO_VORLAGE_CSV_LOGO);
  assert.deepEqual([e.ok, e.rot, e.zeilen[0].istEntwurf], [1, 0, false], JSON.stringify(e.zeilen[0]));
  assert.equal(e.zeilen[0].verordnung.therapieBereich, 'stimme');
  assert.equal(e.zeilen[0].verordnung.heilmittel_items.length, 2);
  for (const spalte of ['nagel', 'wagner_grad', 'erster_tag', 'zuzahlung_alt']) assert.equal(zu[spalte], undefined, spalte);
  assert.equal(zu.ergaenzend_heilmittel, undefined);
  const { modal } = dialogOeffnen('logopaedie');
  assert.match(modal.innerHTML, /· Logopädie</);
  assert.doesNotMatch(modal.innerHTML + modal.querySelector('[data-pi="inhalt"]').innerHTML, /Podologie|Aus Altsystem übernommen/);
  assert.match(modal.querySelector('[data-pi="inhalt"]').innerHTML, /Vorlage herunterladen \(Logopädie\)/);
});

test('Fall 09 · Import: eine doppelte Entwurfszeile sagt nur „übersprungen“, nicht zugleich „wird übernommen“', (t) => {
  uhr(t);
  const [erste, zweite] = pruefe(logoDatei({ BSNR: '' }, { BSNR: '' })).zeilen;
  assert.equal(erste.istEntwurf, true);
  assert.match(erste.hinweise.join(), /wird als Entwurf übernommen/);
  assert.deepEqual([zweite.istDublette, zweite.istEntwurf], [true, false]);
  assert.doesNotMatch(zweite.hinweise.join(), /wird als Entwurf übernommen/);
});

test('Fall 09 · Import: eine gültige, eine doppelte, eine falsche Zeile', async (t) => {
  uhr(t);
  const csv = logoDatei({}, {}, { LANR: '12' });
  const e = pruefe(csv);
  assert.deepEqual([e.ok, e.rot, e.zeilen[1].istDublette, e.zeilen[1].fehler.length], [1, 1, true, 0]);
  assert.match(e.zeilen[1].hinweise.join(), /doppelt in Datei.*übersprungen/);
  const zeilen = [];
  const lauf = await importLauf({ csv, bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen, uebernehmen: true });
  assert.equal(lauf.gesendet, 1);
  assert.equal(zeilen[0].therapie_bereich, 'stimme');
  assert.match(lauf.vorschau, /Fehlerhafte Zeilen als CSV/);
  assert.match(lauf.ende, /<b>1<\/b> Verordnung übernommen/);
});

test('Fall 11 · Import: teilweise erbracht wird wie bei Physio und Ergo abgelehnt, bei Podologie nicht', () => {
  const csv = logoDatei({ 'Einheiten schon erbracht': '2' });
  for (const bereich of ['logopaedie', 'physio', 'ergo']) assert.match(pruefe(csv, { bereich }).zeilen[0].fehler.join(), /Bereits begonnene/, bereich);
  assert.doesNotMatch(pruefe(csv, { bereich: 'podo' }).zeilen[0].fehler.join(), /Bereits begonnene/);
});

test('Fall 12 · Import: drei Zeilen gehen, eine vierte und ein ergänzendes Heilmittel sind rot', () => {
  const kopf = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;ICD-10;Frequenz;Unterschrift;Heilmittel;Anzahl;Heilmittel 2;Anzahl 2;Heilmittel 3;Anzahl 3;Heilmittel 4;Anzahl 4;Ergänzendes Heilmittel;Ergänzende Einheiten\n';
  const basis = 'Muster;Erika;01.02.1950;15.10.2026;123456601;ST1;R49.0;1x wöchentlich;ja;33102;3;33103;3;33104;4';
  const drei = pruefe(kopf + basis + ';;;;\n').zeilen[0];
  assert.deepEqual([drei.fehler, drei.verordnung.anzahl, drei.verordnung.heilmittel_items.length], [[], 10, 3]);
  assert.match(pruefe(kopf + basis + ';Gruppe 45 Min;2;;\n').zeilen[0].fehler.join(), /höchstens drei/);
  for (const erg of ['Eis;10', 'Eis;']) assert.match(pruefe(kopf + basis + `;;;${erg}\n`).zeilen[0].fehler.join(), /kein ergänzendes Heilmittel/, erg);
});

test('Fall 13 · Import: Höchstmenge aus dem Logopädie-Katalog, Diagnoseliste hebt sie auf', () => {
  const sp5 = (icd) => pruefe(logoDatei({ Diagnosegruppe: 'SP5', 'ICD-10': icd, Anzahl: '24' })).zeilen[0];
  assert.match(sp5('R47.0').entwurfGrund, /SP5: 24 statt max\. 20 Einheiten/);
  const lhb = sp5('I69.3');
  assert.equal(lhb.istEntwurf && /Höchstmenge/.test(lhb.entwurfGrund), false, lhb.entwurfGrund);
  // Ohne Gruppen in der Datenbank gilt der Katalogwert, nie die 6 der Physiotherapie.
  const ohne = pruefe(logoDatei({ Anzahl: '12' }), { regelsatz: regelnFuerBereich('logopaedie', []) }).zeilen[0];
  assert.match(ohne.entwurfGrund, /ST1: 12 statt max\. 10 Einheiten/);
});

test('Fall 14 · Import: dieselbe Position in zwei Diagnosegruppen sind zwei Verordnungen', () => {
  const e = pruefe(logoDatei({ Diagnosegruppe: 'SP1' }, { Diagnosegruppe: 'ST1' }));
  assert.deepEqual(e.zeilen.map((z) => z.istDublette), [false, false]);
});

test('Fall 14 · Import: gespeicherte Verordnung mit anderer Diagnosegruppe ist keine Dublette, ohne Diagnosegruppe schon', async (t) => {
  uhr(t);
  const zeile = (diagnosegruppe) => ({ owner_id: 'praxis', patient_id: 'p1', ausstellungsdatum: '2026-10-15', diagnosegruppe, heilmittel_position: '33103', heilmittel_items: null, therapie_bereich: 'stimme' });
  const lauf = (dg) => importLauf({ csv: logoDatei({}), bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen: [zeile(dg)], uebernehmen: true });
  assert.equal((await lauf('SP1')).gesendet, 1);
  for (const dg of ['ST1', null]) {
    const e = await lauf(dg);
    assert.equal(e.gesendet, 0, String(dg));
    assert.match(e.vorschau, /schon in Praxura.*übersprungen/, String(dg));
    assert.match(e.vorschau, />0 Fehler</, String(dg));
  }
});

test('Fall 15 · Import: fehlt der Bereich, wird nie still Podologie daraus', () => {
  const csv = logoDatei({});
  for (const bereich of [undefined, '', 'praxis', 'default']) {
    const z = pruefe(csv, { bereich }).zeilen[0];
    assert.match(z.fehler.join(), /Bereich wählen/, String(bereich));
    assert.notEqual(z.verordnung.therapieBereich, 'podo', String(bereich));
  }
  assert.deepEqual(voFehlendePflicht({ nachname: 0, geburtsdatum: 1, ausstellungsdatum: 2, lanr: 3, diagnosegruppe: 4, leitsymptomatik: 5, anzahl: 6 }), ['Heilmittel']);
  assert.equal(voRumpf({ patient: patienten[0] }, '2026-10-20').parsed.rezept.therapiebereich, null);
});

test('Fall 15 · Dialog: bereichsübergreifende Praxis wählt zuerst den Bereich', async (t) => {
  uhr(t);
  for (const bereich of ['praxis', 'default', undefined]) {
    const { modal } = dialogOeffnen(bereich);
    const inhalt = modal.querySelector('[data-pi="inhalt"]').innerHTML;
    assert.match(inhalt, /data-pi="bereich"/, String(bereich));
    assert.match(inhalt, /data-pi="datei"[^>]*disabled/, String(bereich));
    assert.doesNotMatch(modal.innerHTML + inhalt, /· Podologie|\(Podologie\)/, String(bereich));
  }
  assert.doesNotMatch(dialogOeffnen('logopaedie').modal.querySelector('[data-pi="inhalt"]').innerHTML, /data-pi="bereich"/);
  const zeilen = [];
  const lauf = await importLauf({ csv: logoDatei({}), bereich: 'praxis', wahl: 'logo', katalog: PHYSIO_POSITIONS, zeilen, uebernehmen: true });
  assert.equal(lauf.gesendet, 1);
  assert.deepEqual([zeilen[0].therapie_bereich, zeilen[0].heilmittel_position], ['stimme', '33103']);
});

test('Fall 16 · Import: zwei Zeilen bekommen nach dem Bestätigen ihre Einheiten und laufen ohne Halt bis zur Abrechnung', async (t) => {
  uhr(t);
  const zeilen = [], sitzungen = [];
  const lauf = await importLauf({ csv: VO_VORLAGE_CSV_LOGO, bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen, sitzungen, uebernehmen: true });
  assert.equal(lauf.gesendet, 1);
  assert.equal(sitzungen.length, 10);
  assert.deepEqual([0, 1].map((i) => sitzungen.filter((s) => s.heilmittel_index === i).length), [5, 5]);
  const rx = { ...zeilen[0], status: 'confirmed', anzahl_einheiten: 10 };
  assert.equal(pruefeHeilmittelItems(rx.heilmittel_items, { therapie_bereich: 'stimme' }).summeEinheiten, 10);
  assert.doesNotThrow(() => haltBeiLogoZeilen(rx));
});

test('E66 · Import: Diagnostik wird nie als verordnetes Heilmittel übernommen, die Einzeltherapie daneben schon', async (t) => {
  uhr(t);
  for (const [bereich, wahl] of [['logopaedie', undefined], ['praxis', 'logo']]) {
    for (const Heilmittel of ['33010', 'X3010', 'X3011', 'Erstdiagnostik', '33103']) {
      const zeilen = [];
      const lauf = await importLauf({ csv: logoDatei({ Heilmittel }), bereich, wahl, katalog: LOGO_GKV_KATALOG, zeilen });
      if (Heilmittel === '33103') assert.match(lauf.vorschau, /1 ok/, bereich);
      else assert.match(lauf.vorschau, /0 ok[\s\S]*Heilmittel\/Position „[^<]{3,30} unbekannt/, `${Heilmittel} ${bereich}`);
    }
  }
});

test('Fall 19 · Import: ICD ohne Punkt wird bei Logopädie mit Punkt gespeichert und wie mit Punkt geprüft', () => {
  const z = (icd) => pruefe(logoDatei({ Diagnosegruppe: 'SP1', 'ICD-10': icd, Anzahl: '24' })).zeilen[0];
  assert.equal(z('c700').verordnung.icd10, 'C70.0');
  assert.deepEqual([z('C700').istEntwurf, z('C700').entwurfGrund], [z('C70.0').istEntwurf, z('C70.0').entwurfGrund]);
  assert.equal(pruefe(logoDatei({ 'ICD-10': 'M545' }), { bereich: 'physio' }).zeilen[0].verordnung.icd10, 'M545');
});

test('Fall 13, 19 · Import: Altersgrenze der Diagnoseliste zählt mit dem Geburtsdatum aus der Datei', () => {
  const z = (geb, icd) => pruefe(logoDatei({ Geburtsdatum: geb, Diagnosegruppe: 'SP1', 'ICD-10': icd, Anzahl: '24', Frequenz: '1x wöchentlich' })).zeilen[0];
  for (const icd of ['F801', 'F80.1', 'F801 G']) {
    assert.doesNotMatch(z('05.05.2018', icd).entwurfGrund, /Höchstmenge|statt max/, `Kind ${icd}`);
    assert.match(z('05.05.1980', icd).entwurfGrund, /Altersbedingung|Höchstmenge|statt max/, `Erwachsene ${icd}`);
  }
});

test('Fall 24 · Import: „Nur Lesen" wird je Zeile gemeldet, nichts gilt als übernommen', async (t) => {
  uhr(t);
  const antwort = { ok: false, status: 403, json: async () => ({ error: 'Ihr Zugang ist auf Nur-Lesen gestellt.', code: 'PRAXIS_NUR_LESEN' }) };
  const e = await importLauf({ csv: logoDatei({}), bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen: [], uebernehmen: true, antwort });
  assert.match(e.ende, /<b>0<\/b> Verordnungen übernommen/);
  assert.match(e.ende, /1 nicht übernommen:/);
  assert.match(e.ende, /Nur-Lesen/);
});

test('Fall 27 · Import: Doppelklick auf „übernehmen" sendet jede Verordnung nur einmal', async (t) => {
  uhr(t);
  const e = await importLauf({ csv: logoDatei({}), bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen: [], uebernehmen: true, klicks: 2 });
  assert.equal(e.gesendet, 1);
});

test('Fall 09 · Import (E52 4): unbekannte Position hält mit klarer Meldung und wird nie ersetzt', () => {
  for (const hm of ['33999', 'Sprach', '20501', 'xyz']) {
    const z = pruefe(logoDatei({ Heilmittel: hm })).zeilen[0];
    if (hm === 'Sprach') { assert.equal(z.verordnung.heilmittel_position, 'X3102'); continue; }
    assert.match(z.fehler.join(), /unbekannt/, hm);
  }
  assert.match(pruefe(logoDatei({ Heilmittel: 'e' })).zeilen[0].fehler.join(), /unbekannt/);
});

test('Fall 31, 32 · Import: Ergotherapie und Podologie behalten Titel und Vorlage', () => {
  for (const [bereich, titel] of [['ergotherapie', 'Ergotherapie'], ['podologie', 'Podologie'], ['physiotherapy', 'Physiotherapie']]) {
    const { modal } = dialogOeffnen(bereich);
    assert.ok(modal.innerHTML.includes(`· ${titel}<`), bereich);
    assert.doesNotMatch(modal.querySelector('[data-pi="inhalt"]').innerHTML, /data-pi="bereich"/);
  }
});

test('Fall 29 · Import: leere Datei, kaputtes Datum, falsche Versichertennummer und LANR senden nichts', async (t) => {
  uhr(t);
  const leer = dialogOeffnen('logopaedie', { meldungen: [] });
  await leer.modal.querySelector('[data-pi="inhalt"]').querySelector('[data-pi="datei"]').loese('change', { target: { files: [new TextEncoder().encode(LOGO_KOPF.join(';'))] } });
  assert.match(leer.meldungen.join(), /keine Zeilen/);
  const z = pruefe(logoDatei({ Ausstellungsdatum: '32.13.2026', LANR: 'x' })).zeilen[0];
  assert.match(z.fehler.join(), /Ausstellungsdatum nicht lesbar.*LANR/);
  const kvnrZu = { ...zuVon(LOGO_KOPF.join(';') + ';Versichertennummer\n') };
  const mitKvnr = LOGO_KOPF.join(';') + ';Versichertennummer\n' + LOGO_GRUND.join(';') + ';INVALID\n';
  assert.match(pruefeVerordnungen(mitKvnr, kvnrZu, k({ bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG })).zeilen[0].hinweise.join(), /Versichertennummer/, 'falsche Versichertennummer wird gemeldet');
  const e = await importLauf({ csv: logoDatei({ Ausstellungsdatum: 'gestern' }), bereich: 'logopaedie', katalog: LOGO_GKV_KATALOG, zeilen: [], uebernehmen: true });
  assert.equal(e.gesendet, 0);
});

/** Nur den ersten Schritt öffnen. */
function dialogOeffnen(bereich, { meldungen } = {}) {
  const modal = dialogElement(), vorher = globalThis.document;
  globalThis.document = { getElementById: () => null, createElement: () => modal, body: dialogElement(), addEventListener() {}, removeEventListener() {} };
  try {
    oeffneVerordnungImport({ supabase: null, ownerId: 'praxis', apiBasis: '/api', bereich, bestehende: () => [], showToast: meldungen ? (m) => meldungen.push(m) : assert.fail, nachImport() {} });
  } finally { globalThis.document = vorher; }
  return { modal, meldungen };
}

// ── G68: Überschriften der eigenen Vorlagen ─────────────────────────────

const VORLAGEN = /** @type {[string, string][]} */ ([['podologie', VO_VORLAGE_CSV], ['physiotherapy', VO_VORLAGE_CSV_PHYSIO], ['logopaedie', VO_VORLAGE_CSV_LOGO]]);

test('G68: jede Überschrift der eigenen Vorlagen wird erkannt, jede Spalte genau einmal', () => {
  for (const [bereich, csv] of VORLAGEN) {
    const [kopf] = leseCsv(csv);
    const spalten = Object.values(ordneSpaltenZu(kopf, VO_SPALTEN));
    assert.deepEqual(kopf.filter((_, i) => !spalten.includes(i)), [], `${bereich}: nicht erkannt`);
    assert.equal(new Set(spalten).size, spalten.length, `${bereich}: Spalte doppelt vergeben`);
  }
});

test('G68: keine Schreibweise steht bei zwei Feldern (außer Position, die auch als Heilmittel gilt)', () => {
  const wo = new Map();
  for (const [feld, namen] of Object.entries(VO_SPALTEN)) for (const n of namen) wo.set(n, [...(wo.get(n) || []), feld]);
  const doppelt = [...wo].filter(([, felder]) => felder.length > 1);
  for (const [n, felder] of doppelt) assert.deepEqual(felder, ['heilmittel', 'heilmittel_position'], n);
});

test('G68: ergänzende Menge der Physio-Vorlage steht nach dem Import im Datensatz, alte Schreibweise auch', () => {
  for (const name of ['Ergänzende Einheiten', 'Ergänzend Einheiten']) {
    const csv = VO_VORLAGE_CSV_PHYSIO.replace('Ergänzende Einheiten', name).replace('X0501;6;;;;;', 'X0501;6;;;X1501;4;');
    const [kopf, zeile] = leseCsv(csv);
    const e = zeileZuVerordnung(zeile, ordneSpaltenZu(kopf, VO_SPALTEN), { bereich: 'physiotherapy', katalog: PHYSIO_POSITIONS, heute: '2026-12-27' });
    assert.equal(e.verordnung.ergaenzend_einheiten, 4, name);
    assert.equal(e.verordnung.ergaenzend_position, 'X1501', name);
    assert.equal(e.verordnung.anzahl, 6, name);
  }
});
