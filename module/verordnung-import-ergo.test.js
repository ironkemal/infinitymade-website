import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { leseCsv, ordneSpaltenZu } from './patienten-import.js';
import {
  VO_SPALTEN, VO_VORLAGE_CSV, VO_VORLAGE_CSV_PHYSIO, voFehlendePflicht, pruefeVerordnungen, voRumpf,
  zeileZuVerordnung, setzeDefaultPhysioKatalog,
} from './verordnung-import.js';
import { ergoSpalten, VO_VORLAGE_CSV_ERGO, leseBetrag, csvZelle, echteZeilennummern } from './verordnung-import-ergo.js';
import { ergoHeilmittelFinden } from './ergo-heilmittel-finden.js';
import { ERGO_KATALOG } from './verordnung-regeln-ergo.js';
import { PHYSIO_POSITIONS } from '../api-backend/billing/codes/physio_positions.js';

setzeDefaultPhysioKatalog(PHYSIO_POSITIONS);

const HEUTE = '2026-10-20';
const patienten = [
  { id: 'p1', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780', krankenkasse_ik: '104212505', krankenkasse: 'AOK' },
  { id: 'p2', first_name: 'Jörg', last_name: 'Größe', geburtsdatum: '1985-06-15', versichertennummer: 'A123456780', krankenkasse_ik: '104212505', krankenkasse: 'TK' },
  { id: 'p3', first_name: 'Kim', last_name: 'Kind', geburtsdatum: '2017-06-15', versichertennummer: 'A123456780', krankenkasse_ik: '104212505', krankenkasse: 'TK' },
];
const SPALTEN_ERGO = ergoSpalten(VO_SPALTEN);
const GRUND = {
  Nachname: 'Muster', Vorname: 'Erika', Geburtsdatum: '01.02.1950', Ausstellungsdatum: '01.10.2026', LANR: '123456601', BSNR: '123456700',
  Diagnosegruppe: 'SB1', 'ICD-10': 'M18.1', Leitsymptomatik: 'a', 'Heilmittel 1': 'MFB', 'Einheiten 1': '10', Frequenz: '1-2x wöchentlich',
};
/** CSV aus einer oder mehreren Zeilen (nur Abweichungen von GRUND). */
function csvAus(...zeilen) {
  const voll = zeilen.map(z => (typeof z === 'string' ? z : { ...GRUND, ...z }));
  const kopf = [...new Set(voll.flatMap(z => (typeof z === 'string' ? [] : Object.keys(z))))];
  return `${kopf.join(';')}\n${voll.map(z => (typeof z === 'string' ? z : kopf.map(s => z[s] ?? '').join(';'))).join('\n')}\n`;
}
const pruefe = (csv, extra = {}) => pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], SPALTEN_ERGO), {
  bereich: 'ergo', heute: HEUTE, vorhandeneVo: new Set(), patienten, ...extra,
});
const eine = (abweichung, extra) => pruefe(csvAus(abweichung), extra).zeilen[0];
const rezept = (z) => voRumpf(z.verordnung, HEUTE).parsed.rezept;

test('Ergo-Vorlage: jede Spalte wird erkannt, die Beispielzeile ist übernehmbar', () => {
  const [kopf] = leseCsv(VO_VORLAGE_CSV_ERGO);
  const zu = ordneSpaltenZu(kopf, SPALTEN_ERGO);
  assert.deepEqual(kopf.filter((_, i) => !Object.values(zu).includes(i)), [], 'nicht erkannte Spalten');
  assert.deepEqual(voFehlendePflicht(zu, 'ergo'), []);
  const z = pruefe(VO_VORLAGE_CSV_ERGO).zeilen[0];
  assert.deepEqual(z.fehler, []);
  assert.equal(z.istEntwurf, false, z.entwurfGrund);
  assert.equal(rezept(z).therapiebereich, 'ergo');
  assert.doesNotMatch(VO_VORLAGE_CSV_ERGO, /Nagel|Wagner|podo/i);
});

test('Alle Angaben landen in den Feldern der Maske', () => {
  const z = eine({
    Diagnosegruppe: 'SB2', Leitsymptomatik: 'a, b', 'Leitsymptomatik Freitext': 'Knöpfe schließen', 'Einheiten 1': '6',
    'Heilmittel 2': 'SPB', 'Einheiten 2': '4', 'Ergänzendes Heilmittel': 'Wärme', 'Ergänzende Einheiten': '10', Schiene: 'ja',
    Doppelbehandlung: 'nein', Hausbesuch: 'ja', 'Hausbesuch Ort': 'Pflegeheim', Therapiebericht: 'ja', Dringlich: 'nein',
    Entlassmanagement: 'nein', 'ICD-10': 'M18.1', 'ICD-10 (2)': 'M19.9',
  });
  assert.deepEqual(z.fehler, []);
  const r = rezept(z);
  assert.equal(r.leitsymptomatik, '1101');
  assert.equal(r.pat_leitsymptomatik, 'Knöpfe schließen');
  assert.deepEqual(r.heilmittel_items.map(i => [i.code, i.einheiten]), [['X4102', 6], ['X4103', 4]]);
  assert.equal(r.anzahl_einheiten, 10);
  assert.equal(r.vorrangig_einheiten, 6);
  assert.equal(r.ergaenzend_position, 'X4301');
  assert.equal(r.anzahl_ergaenzend, 10);
  assert.equal(r.hausbesuch, true);
  assert.equal(r.hausbesuch_ort, 'soziale_einrichtung');
  assert.equal(r.bericht_angefordert, true);
  assert.equal(r.icd10_2, 'M19.9');
  assert.ok(z.hinweise.some(h => /Schiene/.test(h)), 'Schiene als Hinweis');
  assert.match(r.therapieziele, /Schiene/, 'Schiene geht nicht verloren');
});

test('Ein Heilmittel wird wie aus der Maske gespeichert: keine Liste, Bezeichnung mit Position', () => {
  const r = rezept(eine({}));
  assert.equal(r.heilmittel, 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)');
  assert.equal(r.heilmittel_position, 'X4102');
  assert.equal(r.heilmittel_items, null);
  assert.equal(r.vorrangig_einheiten, 10);
  assert.equal(r.heilmittel_feld_text, null);
});

test('Fehlende oder unlesbare Menge ist ein Fehler, nie eine stille Zahl', () => {
  for (const [menge, text] of [['', /Einheiten.*fehl/], ['6,5', /6,5/], ['10,0', /10,0/], ['0', /„0/], ['viele', /viele/], ['-4', /-4/], ['1000', /1000/]]) {
    const z = eine({ 'Einheiten 1': menge });
    assert.match(z.fehler.join(' '), text, menge);
    assert.equal(z.verordnung.anzahl, null, menge);
  }
  const zwei = eine({ Diagnosegruppe: 'SB2', 'Einheiten 1': '6', 'Heilmittel 2': 'SPB' });
  assert.match(zwei.fehler.join(' '), /Heilmittel 2.*Einheiten/);
  assert.equal(zwei.verordnung.anzahl, null, 'keine Teilsumme');
  assert.match(eine({ 'Ergänzendes Heilmittel': 'Kälte' }).fehler.join(' '), /[Ee]rgänzend.*Einheiten/);
  for (const [menge, n] of [['10', 10], [' 10 x', 10], ['10 Einheiten', 10]]) assert.equal(eine({ 'Einheiten 1': menge }).verordnung.anzahl, n);
});

test('Höchstmenge kommt aus dem Ergo-Katalog', () => {
  for (const [dg, hm, menge] of [['EN2', 'SPB', 12], ['PS3', 'PFB', 24]]) {
    const z = eine({ Diagnosegruppe: dg, 'Heilmittel 1': hm, 'Einheiten 1': String(menge), 'ICD-10': dg === 'PS3' ? 'F20.0' : 'R27.8' });
    assert.deepEqual(z.fehler, []);
    assert.equal(z.istEntwurf, true);
    assert.ok(z.entwurfGrund.includes(`statt max. ${ERGO_KATALOG[dg].hoechstmenge} Einheiten`), z.entwurfGrund);
  }
});

test('Diagnosegruppe: fremde und falsche Gruppen sind Fehler', () => {
  for (const dg of ['WS', 'EX', 'SP1', 'DF', 'SB9', 'PS5', '']) {
    assert.match(eine({ Diagnosegruppe: dg }).fehler.join(' '), /Diagnosegruppe/, dg || 'leer');
  }
  for (const dg of Object.keys(ERGO_KATALOG)) assert.doesNotMatch(eine({ Diagnosegruppe: dg }).fehler.join(' '), /Diagnosegruppe/, dg);
});

test('Physio-Zeile und fremdes Heilmittel in der Ergo-Praxis', () => {
  const z = eine({ Diagnosegruppe: 'WS', 'ICD-10': 'M54.5', 'Heilmittel 1': 'X0501', 'Einheiten 1': '6' }, { katalog: PHYSIO_POSITIONS });
  assert.match(z.fehler.join(' '), /„WS“/);
  assert.match(z.fehler.join(' '), /„X0501“/);
  for (const hm of ['KG', 'Krankengymnastik', 'Podologische Komplexbehandlung', 'X4999', '78010', 'MFB und KG', 'MFB + SPB']) {
    assert.match(eine({ 'Heilmittel 1': hm }).fehler.join(' '), /Heilmittel 1/, hm);
  }
  for (const hm of ['Wärme', 'X4301', 'Analyse', 'Schiene']) assert.match(eine({ 'Heilmittel 1': hm }).fehler.join(' '), /Heilmittel 1/, hm);
  assert.match(eine({ 'Ergänzendes Heilmittel': 'MFB', 'Ergänzende Einheiten': '5' }).fehler.join(' '), /[Ee]rgänzend/);
});

test('Umlaute, Leerzeilen und echte Zeilennummern', () => {
  const csv = csvAus({ Nachname: 'Größe', Vorname: 'Jörg', Geburtsdatum: '15.06.1985', Diagnose: 'Überlastung' }, '', ';;;;;;;', { Diagnosegruppe: 'XX' });
  const e = pruefe(csv);
  assert.deepEqual(e.zeilen.map(z => z.nr), [2, 5]);
  assert.equal(e.zeilen[0].verordnung.patient.id, 'p2');
  assert.deepEqual(e.zeilen[0].fehler, []);
  assert.equal(rezept(e.zeilen[0]).diagnose_text, 'Überlastung');
  assert.deepEqual(echteZeilennummern('a;b\r\n\r\n"x\ny";1\r\nz;2'), [1, 3, 5]);
});

test('Formeln am Zellanfang: Fehler beim Einlesen, entschärft in der Fehlerdatei', () => {
  for (const wert of ['=HYPERLINK("http://x")', '@SUMME(A1)', '+cmd|x!A1', '-2+3*cmd(1)']) {
    assert.match(eine({ Diagnose: wert }).fehler.join(' '), /Formel/, wert);
  }
  for (const wert of ['- Schmerzen', 'Zustand nach OP', '-']) assert.doesNotMatch(eine({ Diagnose: wert }).fehler.join(' '), /Formel/, wert);
  assert.equal(csvZelle('=1+1'), `"'=1+1"`);
  assert.equal(csvZelle('-1'), `"'-1"`);
  assert.equal(csvZelle('Größe, "Jörg"'), '"Größe, ""Jörg"""');
});

test('Doppelte Zeile und bereits gespeicherte Verordnung, auch mit ergänzendem Heilmittel', () => {
  const e = pruefe(csvAus({}, { 'Heilmittel 1': '54102' }));
  assert.equal(e.ok, 1);
  assert.match(e.zeilen[1].hinweise.join(' '), /doppelt in Datei \(Zeile 2\)/);
  const blanko = { Blanko: 'ja', 'Heilmittel 1': '', 'Einheiten 1': '' };
  assert.equal(pruefe(csvAus(blanko, blanko)).zeilen[1].istDublette, true, 'Blanko');
});

test('ja/nein: unlesbar ist ein Fehler, leer heißt nicht angekreuzt', () => {
  for (const s of ['Doppelbehandlung', 'Hausbesuch', 'Therapiebericht', 'Dringlich', 'Blanko', 'Schiene', 'Zuzahlungsbefreit', 'LHB/BVB', 'Entlassmanagement', 'Im Altsystem abgerechnet']) {
    assert.match(eine({ [s]: 'vielleicht' }).fehler.join(' '), /vielleicht/, s);
    assert.deepEqual(eine({ [s]: '' }).fehler, [], s);
  }
});

test('Hausbesuch: Ort wird gelesen, nie still festgelegt', () => {
  for (const [ort, wert] of [['Wohnung', 'haeuslich'], ['häuslich', 'haeuslich'], ['Heim / soziale Einrichtung', 'soziale_einrichtung'], ['Tagespflege', 'tagespflege_kurzzeit_betreut']]) {
    assert.equal(rezept(eine({ Hausbesuch: 'ja', 'Hausbesuch Ort': ort })).hausbesuch_ort, wert, ort);
  }
  const offen = eine({ Hausbesuch: 'ja' });
  assert.deepEqual(offen.fehler, []);
  assert.equal(rezept(offen).hausbesuch_ort, null);
  assert.ok(offen.hinweise.some(h => /Ort des Hausbesuchs fehlt/.test(h)));
  assert.match(eine({ Hausbesuch: 'ja', 'Hausbesuch Ort': 'Mond' }).fehler.join(' '), /Mond/);
  assert.match(eine({ Hausbesuch: 'nein', 'Hausbesuch Ort': 'Wohnung' }).fehler.join(' '), /Hausbesuch/);
});

test('Entlassmanagement braucht das Entlassdatum und verträgt sich nicht mit Blanko', () => {
  const ok = rezept(eine({ Entlassmanagement: 'ja', Entlassungsdatum: '01.10.2026', Ausstellungsdatum: '01.10.2026' }));
  assert.equal(ok.entlassmanagement, true);
  assert.equal(ok.entlassungsdatum, '2026-10-01');
  // Leer heißt „nicht geprüft“ und bleibt offen, sonst liefe die Abrechnung an der Prüfung vorbei.
  const offen = eine({});
  assert.equal(rezept(offen).entlassmanagement, null);
  assert.ok(offen.hinweise.some(h => /Entlassmanagement nicht angegeben/.test(h)));
  assert.equal(rezept(eine({ Entlassmanagement: 'nein' })).entlassmanagement, false);
  assert.match(eine({ Entlassmanagement: 'ja' }).fehler.join(' '), /Entlassungsdatum/);
  assert.match(eine({ Entlassungsdatum: '01.10.2026' }).fehler.join(' '), /Entlass/);
  assert.match(eine({ Entlassmanagement: 'ja', Entlassungsdatum: '01.10.2026', Blanko: 'ja', 'Heilmittel 1': '', 'Einheiten 1': '' }).fehler.join(' '), /Blanko/);
});

test('Blanko: ohne Heilmittel und Menge für PS3 angenommen; SB2 bleibt Entwurf (E9a)', () => {
  for (const abw of [{ Blanko: 'ja', 'Heilmittel 1': '' }, { Blanko: '', 'Heilmittel 1': 'Blankoverordnung' }]) {
    const z = eine({ Diagnosegruppe: 'PS3', 'ICD-10': 'F20.0', 'Einheiten 1': '', ...abw });
    assert.deepEqual(z.fehler, []);
    assert.equal(z.istEntwurf, false);
    const r = rezept(z);
    assert.equal(r.is_blanko, true);
    assert.equal(r.heilmittel, 'Blankoverordnung');
    assert.equal(r.heilmittel_position, null);
    assert.equal(r.anzahl_einheiten, null);
    assert.equal(r.heilmittel_items, null);
  }
  const sb2 = eine({ Diagnosegruppe: 'SB2', 'ICD-10': 'M15.0', Blanko: 'ja', 'Heilmittel 1': '', 'Einheiten 1': '' });
  assert.deepEqual(sb2.fehler, []);
  assert.equal(sb2.istEntwurf, true);
  assert.match(sb2.entwurfGrund, /SB1, PS3 und PS4/);
  assert.match(eine({ Blanko: 'ja' }).fehler.join(' '), /Blanko/);
  assert.match(eine({ Blanko: 'nein', 'Heilmittel 1': 'Blankoverordnung', 'Einheiten 1': '' }).fehler.join(' '), /Blanko/);
});

test('LHB/BVB-Kreuz ohne Anspruch meldet denselben Grund wie die Maske', () => {
  const z = eine({ 'LHB/BVB': 'ja', 'ICD-10': 'M18.1' });
  assert.deepEqual(z.fehler, []);
  assert.equal(z.istEntwurf, true);
  assert.equal(rezept(z).is_lhb_bvb, true);
});

test('Fehlender Fachbereich wird nie still zu Podologie', () => {
  const csv = csvAus({});
  for (const bereich of [undefined, null, '', 'default']) {
    const z = pruefe(csv, { bereich }).zeilen[0];
    assert.match(z.fehler.join(' '), /Fachbereich/, String(bereich));
    assert.notEqual(z.verordnung.therapieBereich, 'podo');
    assert.ok(voFehlendePflicht({}, bereich).includes('Fachbereich'));
  }
  assert.match(zeileZuVerordnung([], {}).fehler.join(' '), /Fachbereich/);
  assert.equal(voRumpf({ patient: patienten[0] }, HEUTE).parsed.rezept.therapiebereich, null);
});

test('Betrag: deutsche und englische Schreibweise, sonst nichts geraten', () => {
  for (const [roh, wert] of [['12,50', 12.5], ['12.50', 12.5], ['1.234,56', 1234.56], ['12,5 €', 12.5], ['EUR 10', 10], ['0', 0]]) assert.equal(leseBetrag(roh), wert, roh);
  for (const roh of ['-5', '1.234', '12,505', '12,50,1', 'bar', '1,234.56', '10-20']) assert.equal(leseBetrag(roh), null, roh);
});

test('Finder: Kürzel, Klartext, Position', () => {
  for (const [roh, code] of [
    ['MFB', 'X4102'], ['motorisch-funktionell', 'X4102'], ['Motorisch-funktionelle Behandlung', 'X4102'], ['54102', 'X4102'], ['X4102 – irgendwas', 'X4102'],
    ['SPB', 'X4103'], ['sensomotorisch-perzeptive Behandlung', 'X4103'], ['HLT', 'X4104'], ['Hirnleistungstraining', 'X4104'],
    ['Hirnleistungstraining / neuropsychologisch orientierte Behandlung', 'X4104'], ['neuropsychologisch orientiert', 'X4104'],
    ['PFB', 'X4105'], ['psychisch-funktionell', 'X4105'], ['PFB Integration', 'X4109'], ['MFB Gruppe', 'X4209'], ['SPB parallel', 'X4206'],
    ['Wärme', 'X4301'], ['Kälte', 'X4301'], ['Thermische Anwendung (Wärme oder Kälte)', 'X4301'],
  ]) assert.equal(ergoHeilmittelFinden(roh)?.code, code, roh);
  for (const roh of ['', null, 'KG', 'MFB + SPB', 'MFB und KG', 'X4999', 'X0501', 'Behandlung', 'neuropsychologisch orientiert Gruppe']) assert.equal(ergoHeilmittelFinden(roh), null, String(roh));
});

// ── Physio und Podologie bleiben bytegleich ─────────────────────────────

const hash = (x) => createHash('sha256').update(typeof x === 'string' ? x : JSON.stringify(x)).digest('hex').slice(0, 16);
const ALT_KOPF = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD-10;Leitsymptomatik;Heilmittel;Anzahl;Heilmittel 2;Einheiten 2;Ergänzendes Heilmittel;Ergänzend Einheiten;Unterschrift;Doppelbehandlung;Erbracht;Erster Behandlungstag;Zuzahlung kassiert;Abgerechnet\n';
const ALT = {
  physio: ['WS;M54.5;a;X0501;6;;;;;ja;nein;0;;;nein', 'WS;M54.5;a;KG;;;;;;ja;nein;0;;;nein', 'EX;M54.5;a;X0501;4;X1201;2;X1501;6;ja;ja;0;;12,50;nein', 'WS;M54.5;a;X0501;30;;;;;ja;nein;2;05.10.2026;;nein', '=1;M54.5;a;Unfug;6,5;;;;;ja;x;0;;-5;ja'],
  podo: ['DF;E11.74;c;;6;;;;;ja;nein;0;;;nein', 'DF;E11.74;c;;;;;;;ja;nein;0;;;nein', 'UI1;L60.0;a;;9;;;;;ja;nein;2;05.10.2026;10,00;nein', 'NF;G60.0;b;;6;;;;;ja;nein;3;;;nein'],
  logo: ['SP1;F80.1;a;X3103;10;;;;;ja;nein;0;;;nein', 'SP1;F80.1;a;X3103;;;;;;ja;nein;2;;;nein'],
};
/** Gebildet mit module/verordnung-import.js aus 40d34908 (vor E11a). */
const STAND_VOR_E11A = {
  vorlagePodo: '7dcc23490204b88a', vorlagePhysio: '5d9027b54e427503',
  physio: '8ea27b5f33f28818', podo: '31a2c073a4fdeeda', logo: 'ccae5920479a5b22',
};

test('Physio, Podologie und Logopädie: Vorlage und Ergebnis bytegleich zum Stand vor E11a', () => {
  const ist = { vorlagePodo: hash(VO_VORLAGE_CSV), vorlagePhysio: hash(VO_VORLAGE_CSV_PHYSIO) };
  for (const [bereich, zeilen] of Object.entries(ALT)) {
    const csv = ALT_KOPF + zeilen.map(z => `Muster;Erika;01.02.1950;01.10.2026;123456601;123456700;${z}\n\n`).join('');
    const e = pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], VO_SPALTEN), { bereich, heute: HEUTE, vorhandeneVo: new Set(), patienten, katalog: bereich === 'physio' ? PHYSIO_POSITIONS : [{ code: 'X3103', title: 'Einzeltherapie 45 Min' }] });
    ist[bereich] = hash([e, e.zeilen.map(z => voRumpf(z.verordnung, HEUTE))]);
  }
  assert.deepEqual(ist, STAND_VOR_E11A);
});
