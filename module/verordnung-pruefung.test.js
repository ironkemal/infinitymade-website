/**
 * Tests für die Verordnungsprüfung (Ops-Karte 76).
 *
 * Der Motor ist bewusst eine reine Funktion — deshalb sind die Regeln hier
 * ohne DOM und ohne Datenbank prüfbar. Die Regelzeilen unten sind Ausschnitte
 * echter `diagnosegruppen`-Zeilen (Stand 03.09.2026).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { pruefeVerordnung, zaehleBefunde, SCHWERE, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich, dgWurzel, bereichSchluessel, POD_HOECHSTMENGE, icdInBereichen } from './verordnung-regeln.js';
import { regelsatzLaden } from './verordnung-regelsatz-cache.js';

// Ausschnitt aus `diagnosegruppen` (bereich = podologie). `hoechstmenge` ist
// dort heute NULL — genau deshalb greift der Rückfall aus verordnung-regeln.js.
const PODO_ZEILEN = [
  {
    code: 'DF', label: 'Diabetisches Fußsyndrom', hoechstmenge: null,
    icd_accept: [{ re: '^E1[0-4]\\.7[45]$' }, { re: '^E1[0-4]\\.4[01]$' }],
    icd_exclude: [], icd_accept_unsicher: [], icd_enforcement: 'warn',
  },
  {
    code: 'UI1', label: 'Unguis incarnatus 1', hoechstmenge: null,
    icd_accept: [{ re: '^L60\\.0$' }],
    icd_exclude: [], icd_accept_unsicher: [], icd_enforcement: 'hard_before_dta',
  },
  {
    code: 'UI2', label: 'Unguis incarnatus 2', hoechstmenge: null,
    icd_accept: [{ re: '^L60\\.0$' }],
    icd_exclude: [], icd_accept_unsicher: [], icd_enforcement: 'warn',
  },
];

// Physio: Höchstmenge gepflegt, ICD-Zuordnung leer.
const PHYSIO_ZEILEN = [
  { code: 'WS2', label: 'Wirbelsäule 2', hoechstmenge: 6, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_enforcement: 'warn' },
];

const PODO = regelnFuerBereich('podologie', PODO_ZEILEN);
const PHYSIO = regelnFuerBereich('physiotherapy', PHYSIO_ZEILEN);

/** Eine in jeder Hinsicht saubere podologische Verordnung. */
function saubereVo(ueber = {}) {
  return {
    bereich: 'podologie',
    icd: 'E11.74',
    diagnosegruppe: 'DF',
    leitsymptomatik: ['a'],
    heilmittel: 'Hornhautabtragung',
    heilmittelPosition: '78010',
    anzahl: 6,
    frequenz: '1x wöchentlich',
    ausstellungsdatum: '2026-09-01',
    behandlungsbeginn: '2026-09-10',
    dringend: false,
    versichertennummer: 'A123456780',
    kasseIk: '101575519',
    arztLanr: '123456601',
    arztBsnr: '987654321',
    rezeptart: 'gkv',
    ...ueber,
  };
}

const HEUTE = { heute: '2026-09-03' };
const codes = e => e.befunde.map(b => b.code);

// ── Regelsatz ───────────────────────────────────────────────────────────────

test('dgWurzel schneidet die Leitsymptomatik ab, UI-Gruppen bleiben ganz', () => {
  assert.equal(dgWurzel('DF-a'), 'DF');
  assert.equal(dgWurzel('df'), 'DF');
  assert.equal(dgWurzel('UI 1'), 'UI1');
  assert.equal(dgWurzel(''), '');
});

test('bereichSchluessel bildet die englische DB-Schreibweise ab', () => {
  assert.equal(bereichSchluessel('Podologie'), 'podologie');
  assert.equal(bereichSchluessel('physiotherapy'), 'physiotherapy');
  assert.equal(bereichSchluessel('physiotherapie'), 'physiotherapy');
  assert.equal(bereichSchluessel('logopaedie'), 'logopaedie');
});

test('Höchstmenge kommt aus dem Rückfall, solange die Spalte leer ist', () => {
  assert.equal(PODO.gruppen.UI1.hoechstmenge, POD_HOECHSTMENGE.UI1);
  assert.equal(PODO.gruppen.UI2.hoechstmenge, 4);
  assert.match(PODO.gruppen.UI2.hoechstmengeQuelle, /Anlage 3/);
});

test('ein gepflegter Datenbankwert gewinnt gegen den Rückfall', () => {
  const r = regelnFuerBereich('podologie', [{ ...PODO_ZEILEN[0], hoechstmenge: 9 }]);
  assert.equal(r.gruppen.DF.hoechstmenge, 9);
  assert.equal(r.gruppen.DF.hoechstmengeQuelle, 'diagnosegruppen.hoechstmenge');
});

test('fehlende Regeldaten werden als Lücke benannt, nicht verschwiegen', () => {
  const zeile = { hoechstmenge: null, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [] };
  const physio = regelnFuerBereich('physiotherapy', [{ code: 'EX', ...zeile }]);
  assert.equal(physio.luecken.length, 3);
  assert.ok(physio.luecken.some(l => /Höchstmengen/.test(l)));
  assert.ok(physio.luecken.some(l => /ICD-Zuordnung/.test(l)));
  assert.ok(physio.luecken.some(l => /Leitsymptomatik/.test(l)));
  // Ergotherapie und Logopädie sind erfasst: Höchstmenge und Leitsymptomatik kommen aus dem Katalog.
  for (const [bereich, code] of [['ergotherapie', 'SB1'], ['logopaedie', 'ST1']]) {
    const { luecken } = regelnFuerBereich(bereich, [{ code, ...zeile }]);
    assert.equal(luecken.length, 1, bereich);
    assert.ok(luecken.some(l => /ICD-Zuordnung/.test(l)), bereich);
  }
});

// ── Der saubere Fall ────────────────────────────────────────────────────────

test('eine stimmige Verordnung meldet gar nichts', () => {
  const e = pruefeVerordnung(saubereVo(), PODO, HEUTE);
  assert.equal(e.ok, true);
  assert.equal(e.sauber, true, `unerwartet: ${JSON.stringify(e.befunde)}`);
  assert.deepEqual(codes(e), []);
  assert.ok(e.geprueft.includes('ICD ⇄ Diagnosegruppe'));
  assert.deepEqual(e.ungeprueft, []);
});

test('ohne eingetragenen Beginn nennt die Pruefung die laufende Frist', () => {
  const e = pruefeVerordnung(saubereVo({ behandlungsbeginn: '' }), PODO, HEUTE);
  const b = e.befunde.find(x => x.code === 'FRIST_LAEUFT');
  assert.equal(b.schwere, SCHWERE.hinweis);
  assert.match(b.text, /29\.09\.2026/);
  assert.equal(e.sauber, true, 'ein Hinweis truebt das Urteil nicht');
});

// ── Pflichtangaben ──────────────────────────────────────────────────────────

test('fehlende Pflichtangaben blockieren, fehlende LANR warnt nur', () => {
  const e = pruefeVerordnung(saubereVo({ versichertennummer: '', arztLanr: '' }), PODO, HEUTE);
  assert.equal(e.ok, false);
  const vsnr = e.befunde.find(b => b.code === 'PFLICHT_VERSICHERTENNUMMER');
  const lanr = e.befunde.find(b => b.code === 'PFLICHT_ARZTLANR');
  assert.equal(vsnr.schwere, SCHWERE.blocker);
  assert.equal(lanr.schwere, SCHWERE.warnung);
});

test('beim Selbstzahler entfallen Kasse, Versichertennummer und Arztnummern', () => {
  const e = pruefeVerordnung(
    saubereVo({ rezeptart: 'selbstzahler', versichertennummer: '', kasseIk: '', arztLanr: '', arztBsnr: '', heilmittelPosition: '' }),
    PODO, HEUTE);
  assert.equal(e.ok, true);
  assert.equal(codes(e).filter(c => c.startsWith('PFLICHT_')).length, 0);
  assert.ok(!codes(e).includes('POSITION_FEHLT'));
});

test('Anzahl 0 ist ein Blocker', () => {
  const e = pruefeVerordnung(saubereVo({ anzahl: 0 }), PODO, HEUTE);
  assert.ok(codes(e).includes('PFLICHT_ANZAHL'));
  assert.equal(e.ok, false);
});

test('ohne ICD blockiert die Podologie, Physio gibt nur einen Hinweis', () => {
  const podo = pruefeVerordnung(saubereVo({ icd: '' }), PODO, HEUTE);
  assert.equal(podo.befunde.find(b => b.code === 'PFLICHT_ICD').schwere, SCHWERE.blocker);

  const physio = pruefeVerordnung({
    bereich: 'physiotherapy', icd: '', diagnosegruppe: 'WS2', heilmittel: 'KG',
    heilmittelPosition: 'X0501', anzahl: 6, frequenz: '2x wöchentlich',
    ausstellungsdatum: '2026-09-01', versichertennummer: 'A1', kasseIk: '101575519',
    arztLanr: '1', arztBsnr: '2', rezeptart: 'gkv',
  }, PHYSIO, HEUTE);
  assert.equal(physio.befunde.find(b => b.code === 'ICD_FEHLT').schwere, SCHWERE.hinweis);
  assert.equal(physio.ok, true);
});

test('zwei ICD-Kodes als Array: kein „fehlt", und der DG-Abgleich läuft weiter', () => {
  // Rückfall 19.09.2026 (canli-test): die Liste band das Array mit einem
  // LEERZEICHEN zusammen, bevor sie es an `parseIcdList()` gab. Das Leerzeichen
  // ist kein Trenner — aus ['E11.74','I70.24'] wurde ein einziger Pseudokode,
  // also null Kodes. Folge: falsches „ICD-10-Kode fehlt" (in der Podologie
  // sogar ein Blocker) und ein wortlos übersprungener ICD⇄DG-Abgleich.
  const passend = pruefeVerordnung(saubereVo({ icd: ['E11.74', 'I70.24'] }), PODO, HEUTE);
  assert.ok(!codes(passend).includes('PFLICHT_ICD'), 'zwei Kodes sind nicht „kein Kode"');
  assert.ok(!codes(passend).includes('ICD_FEHLT'));
  assert.ok(passend.geprueft.includes('ICD ⇄ Diagnosegruppe'), 'der Abgleich darf nicht stumm ausfallen');
  assert.ok(!codes(passend).includes('ICD_DG_MISMATCH'), 'E11.74 passt zu DF');
  assert.equal(passend.ok, true);

  // Und er urteilt auf dem Array auch wirklich — nicht nur „still".
  const fremd = pruefeVerordnung(saubereVo({ icd: ['M54.5', 'M99.0'] }), PODO, HEUTE);
  assert.ok(codes(fremd).includes('ICD_DG_MISMATCH'));

  // Dasselbe Urteil, egal ob Array oder Komma-Zeichenkette (die Maske liefert
  // die eine Form, die gespeicherte Zeile die andere — ein Motor, ein Urteil).
  const alsText = pruefeVerordnung(saubereVo({ icd: 'E11.74, I70.24' }), PODO, HEUTE);
  assert.deepEqual(codes(alsText), codes(passend));
});

// ── ICD ⇄ Diagnosegruppe ────────────────────────────────────────────────────

test('ein fachfremder Kode warnt — bei harter Regel blockiert er', () => {
  const weich = pruefeVerordnung(saubereVo({ icd: 'M54.5' }), PODO, HEUTE);
  assert.equal(weich.befunde.find(b => b.code === 'ICD_DG_MISMATCH').schwere, SCHWERE.warnung);
  assert.equal(weich.ok, true);

  const hart = pruefeVerordnung(
    saubereVo({ diagnosegruppe: 'UI1', icd: 'E11.74', leitsymptomatik: ['a'], heilmittel: 'Nagelspangenbehandlung', anzahl: 8 }),
    PODO, HEUTE);
  const b = hart.befunde.find(x => x.code === 'ICD_DG_MISMATCH');
  assert.equal(b.schwere, SCHWERE.blocker);
  assert.match(b.text, /setzt diese Kombination ab/);
  assert.equal(hart.ok, false);
});

test('DF hart (seit 0047): ohne Diagnosetext Blocker, mit Diagnosetext nur Warnung; UI1 bleibt hart', () => {
  // Live seit 30.09.2026 ist DF/NF/QF hard_before_dta — die Fixture ist älter, deshalb hier gezielt umgestellt.
  const hartZeilen = PODO_ZEILEN.map(z => (['DF', 'NF', 'QF'].includes(z.code) ? { ...z, icd_enforcement: 'hard_before_dta' } : z));
  const satz = regelnFuerBereich('podologie', hartZeilen);
  const ohne = pruefeVerordnung(saubereVo({ icd: 'L60.0' }), satz, HEUTE);
  const b1 = ohne.befunde.find(x => x.code === 'ICD_DG_MISMATCH');
  assert.equal(b1.schwere, SCHWERE.blocker);
  assert.match(b1.text, /Diagnosetext/);

  const mit = pruefeVerordnung(saubereVo({ icd: 'L60.0', diagnosetext: 'Diabetisches Fußsyndrom Wagner 0' }), satz, HEUTE);
  const b2 = mit.befunde.find(x => x.code === 'ICD_DG_MISMATCH');
  assert.equal(b2.schwere, SCHWERE.warnung);
  assert.equal(mit.ok, true);

  const ui = pruefeVerordnung(
    saubereVo({ diagnosegruppe: 'UI1', icd: 'E11.74', diagnosetext: 'x', leitsymptomatik: ['a'], heilmittel: 'Nagelspangenbehandlung', anzahl: 8 }),
    satz, HEUTE);
  assert.equal(ui.befunde.find(x => x.code === 'ICD_DG_MISMATCH').schwere, SCHWERE.blocker);
});

test('voAusGespeicherterVerordnung reicht diagnose_freitext als diagnosetext durch', () => {
  assert.equal(voAusGespeicherterVerordnung({ diagnose_freitext: 'Text' }).diagnosetext, 'Text');
});

test('eine unbekannte Diagnosegruppe des falschen Fachbereichs blockiert', () => {
  const e = pruefeVerordnung(saubereVo({ diagnosegruppe: 'WS2' }), PODO, HEUTE);
  const b = e.befunde.find(x => x.code === 'DG_UNBEKANNT');
  assert.ok(b);
  assert.equal(b.schwere, SCHWERE.blocker);
  assert.match(b.text, /^„WS2“ passt nicht zu Podologische Therapie\. Bitte die Diagnosegruppe auf dem Rezept prüfen/);
  assert.equal(e.ok, false);
});

test('ohne ICD-Regeldaten wird die Zuordnung nicht geprüft und als Lücke gemeldet', () => {
  const e = pruefeVerordnung({
    bereich: 'physiotherapy', icd: 'M54.5', diagnosegruppe: 'WS2', heilmittel: 'KG',
    heilmittelPosition: 'X0501', anzahl: 6, frequenz: '2x', ausstellungsdatum: '2026-09-01',
    versichertennummer: 'A1', kasseIk: '1', arztLanr: '1', arztBsnr: '2', rezeptart: 'gkv',
  }, PHYSIO, HEUTE);
  assert.ok(!e.geprueft.includes('ICD ⇄ Diagnosegruppe'));
  assert.ok(e.ungeprueft.some(l => /ICD-Zuordnung/.test(l)));
});

// ── Höchstmenge ─────────────────────────────────────────────────────────────

test('UI 2 warnt ab der fünften Einheit und erklärt die orientierende Menge', () => {
  const e = pruefeVerordnung(
    saubereVo({ diagnosegruppe: 'UI2', icd: 'L60.0', anzahl: 8, heilmittel: 'Nagelspangenbehandlung' }),
    PODO, HEUTE);
  const b = e.befunde.find(x => x.code === 'UEBER_HOECHSTMENGE');
  assert.equal(b.schwere, SCHWERE.warnung);
  assert.match(b.text, /maximal 4/);
  assert.match(b.text, /orientierende Menge/);
  assert.equal(e.ok, true, 'die Papierverordnung muss erfassbar bleiben');
});

test('UI 1 erlaubt acht Einheiten', () => {
  const e = pruefeVerordnung(
    saubereVo({ diagnosegruppe: 'UI1', icd: 'L60.0', anzahl: 8, heilmittel: 'Nagelspangenbehandlung' }),
    PODO, HEUTE);
  assert.ok(!codes(e).includes('UEBER_HOECHSTMENGE'));
});

// ── Leitsymptomatik ─────────────────────────────────────────────────────────

test('b) gibt es in UI 1 nicht — das ist ein Fehler auf der Verordnung', () => {
  const e = pruefeVerordnung(
    saubereVo({ diagnosegruppe: 'UI1', icd: 'L60.0', anzahl: 8, leitsymptomatik: ['b'], heilmittel: 'Nagelspangenbehandlung' }),
    PODO, HEUTE);
  const b = e.befunde.find(x => x.code === 'LS_UNBEKANNT');
  assert.equal(b.schwere, SCHWERE.blocker);
  assert.match(b.text, /nur die Leitsymptomatik a\)/);
});

test('a und b zusammen ergeben in DF die Komplexbehandlung', () => {
  const e = pruefeVerordnung(
    saubereVo({ leitsymptomatik: ['a', 'b'], heilmittel: 'Podologische Komplexbehandlung' }),
    PODO, HEUTE);
  assert.ok(!codes(e).includes('LS_HEILMITTEL_ABWEICHUNG'));
});

test('weicht das Heilmittelfeld vom Katalog ab, wird das benannt statt überschrieben', () => {
  const e = pruefeVerordnung(saubereVo({ leitsymptomatik: ['b'] }), PODO, HEUTE);
  const b = e.befunde.find(x => x.code === 'LS_HEILMITTEL_ABWEICHUNG');
  assert.match(b.text, /Nagelbearbeitung/);
  assert.match(b.text, /Hornhautabtragung/);
  assert.equal(b.schwere, SCHWERE.warnung);
});

test('c) zusätzlich zu a) ist redundant, aber kein Fehler', () => {
  const e = pruefeVerordnung(
    saubereVo({ leitsymptomatik: 'ac', heilmittel: 'Podologische Komplexbehandlung' }),
    PODO, HEUTE);
  assert.equal(e.befunde.find(x => x.code === 'LS_REDUNDANT').schwere, SCHWERE.hinweis);
  assert.equal(e.ok, true);
});

test('die drei Schreibweisen der Leitsymptomatik führen zum selben Ergebnis', () => {
  const alsListe = pruefeVerordnung(saubereVo({ leitsymptomatik: ['b'] }), PODO, HEUTE);
  const alsObjekt = pruefeVerordnung(saubereVo({ leitsymptomatik: { a: false, b: true } }), PODO, HEUTE);
  const alsMaske = pruefeVerordnung(saubereVo({ leitsymptomatik: '0100' }), PODO, HEUTE);
  assert.deepEqual(codes(alsObjekt), codes(alsListe));
  assert.deepEqual(codes(alsMaske), codes(alsListe));
});

test('keine Leitsymptomatik angekreuzt ist eine Warnung', () => {
  const e = pruefeVerordnung(saubereVo({ leitsymptomatik: [] }), PODO, HEUTE);
  assert.equal(e.befunde.find(x => x.code === 'LS_FEHLT').schwere, SCHWERE.warnung);
});

// ── Fristen ─────────────────────────────────────────────────────────────────

test('Behandlungsbeginn vor dem Ausstellungsdatum blockiert', () => {
  const e = pruefeVerordnung(saubereVo({ behandlungsbeginn: '2026-08-30' }), PODO, HEUTE);
  assert.equal(e.befunde.find(x => x.code === 'BEGINN_VOR_AUSSTELLUNG').schwere, SCHWERE.blocker);
  assert.equal(e.ok, false);
});

test('ein Ausstellungsdatum in der Zukunft blockiert', () => {
  const e = pruefeVerordnung(
    saubereVo({ ausstellungsdatum: '2026-09-20', behandlungsbeginn: '2026-09-25' }), PODO, HEUTE);
  assert.ok(codes(e).includes('AUSSTELLUNG_ZUKUNFT'));
});

test('28 Tage im Regelfall, 14 bei dringlichem Bedarf', () => {
  const spaet = { ausstellungsdatum: '2026-08-01', behandlungsbeginn: '2026-08-20' };
  const normal = pruefeVerordnung(saubereVo(spaet), PODO, HEUTE);
  assert.ok(!codes(normal).includes('FRIST_VERSAEUMT'), '19 Tage sind im Regelfall in Ordnung');

  const dringend = pruefeVerordnung(saubereVo({ ...spaet, dringend: true }), PODO, HEUTE);
  const b = dringend.befunde.find(x => x.code === 'FRIST_VERSAEUMT');
  assert.match(b.text, /14 Kalendertage/);
  assert.equal(b.schwere, SCHWERE.warnung);
});

test('abgelaufene Frist ohne begonnene Behandlung wird gemeldet', () => {
  const e = pruefeVerordnung(
    saubereVo({ ausstellungsdatum: '2026-07-01', behandlungsbeginn: '' }), PODO, HEUTE);
  const b = e.befunde.find(x => x.code === 'FRIST_ABGELAUFEN');
  assert.match(b.text, /29\.07\.2026/);
});

// ── Zählwerk ────────────────────────────────────────────────────────────────

test('zaehleBefunde trennt Blocker, Warnungen und Hinweise', () => {
  const e = pruefeVerordnung(
    saubereVo({ diagnosegruppe: 'UI1', icd: 'E11.74', anzahl: 9, leitsymptomatik: ['b'] }),
    PODO, HEUTE);
  const z = zaehleBefunde(e);
  assert.ok(z.blocker >= 2, JSON.stringify(codes(e)));
  assert.equal(e.ok, false);
});

test('ohne Regeldaten wird nichts erfunden', () => {
  const leer = regelnFuerBereich('logopaedie', []);
  const e = pruefeVerordnung({ bereich: 'logopaedie', diagnosegruppe: 'ST1', rezeptart: 'selbstzahler' }, leer, HEUTE);
  assert.ok(!e.geprueft.includes('Diagnosegruppe'));
  assert.ok(e.ungeprueft.some(l => /keine Diagnosegruppen hinterlegt/.test(l)));
});

// ── voAusGespeicherterVerordnung (Ops-Kart #269) ─────────────────────────────
//
// Diese Funktion ist die Brücke zwischen einer GESPEICHERTEN Zeile aus
// `prescriptions` und dem Motor oben. Feldnamen hier gegen `db/SCHEMA.sql`
// geprüft — insbesondere `krankenkasse_ik` (nicht `kostentraeger_ik`, seit
// der Trennung 05.09.2026 zwei verschiedene Felder).

test('physio-Zeile: Felder korrekt umbenannt, ICD aus zwei Spalten zusammengesetzt', () => {
  const row = {
    therapie_bereich: 'physio', icd10: 'M54.5', icd10_2: 'M99.0',
    diagnosegruppe: 'WS2', heilmittel: 'Krankengymnastik', heilmittel_position: '',
    anzahl_einheiten: 6, frequenz: '2x wöchentlich',
    ausstellungsdatum: '2026-08-01', behandlungsbeginn: '',
    is_dringend: true, versichertennummer: 'A123456789',
    krankenkasse_ik: '101575519', kostentraeger_ik: '999999999',
    doctor_lanr: '123456789', doctor_bsnr: '987654321', rezeptart: 'gkv',
  };
  const vo = voAusGespeicherterVerordnung(row);
  assert.deepEqual(vo.icd, ['M54.5', 'M99.0']);
  assert.equal(vo.bereich, 'physio');
  assert.equal(vo.anzahl, 6);
  assert.equal(vo.dringend, true);
  // Krankenkasse-IK, NICHT Kostenträger-IK — die beiden wurden am 05.09.2026
  // bewusst getrennt (fix(billing): Kostenträger/Krankenkasse-IK trennen).
  assert.equal(vo.kasseIk, '101575519');
  assert.equal(vo.arztLanr, '123456789');
  assert.equal(vo.arztBsnr, '987654321');
});

test('podo-Zeile: icd10 kommt schon als Array (nach ausTopf), Position aus heilmittel_items', () => {
  const row = {
    therapie_bereich: 'podo', icd10: ['L60.0'],
    diagnosegruppe: 'UI1', heilmittel: '', heilmittel_position: '',
    heilmittel_items: [{ code: '78610', bezeichnung: 'Nagelspangenbehandlung' }],
    anzahl_einheiten: 3, pat_leitsymptomatik: 'a',
    ausstellungsdatum: '2026-08-01', is_dringend: false,
    versichertennummer: '', krankenkasse_ik: '', rezeptart: 'kassen',
  };
  const vo = voAusGespeicherterVerordnung(row);
  assert.deepEqual(vo.icd, ['L60.0']);
  assert.equal(vo.heilmittelPosition, '78610');
  // Der Klartext des Heilmittels kommt aus denselben Items — die Spalte
  // `heilmittel` bleibt bei der podologischen Maske leer.
  assert.equal(vo.heilmittel, 'Nagelspangenbehandlung');
  // `pat_leitsymptomatik` ist FREITEXT und landet in seinem eigenen Feld,
  // nicht mehr im Kreuzchenfeld (06.09.2026).
  assert.equal(vo.leitsymptomatik, '');
  assert.equal(vo.leitsymptomatikFreitext, 'a');
});

// ── Die drei Fehlalarme vom 06.09.2026 ─────────────────────────────────────
// Befund Kemal: „hepsi hatalı gözüküyor" — auf der Seite Verordnungen trug
// JEDE Zeile ein Ausrufezeichen. Ursache war nicht die Verordnung, sondern
// diese Übersetzung: sie las drei Felder an der falschen Stelle.

test('Kassen-IK: leeres krankenkasse_ik bleibt leer, KEIN Rückgriff auf kostentraeger_ik', () => {
  // Seit 30.09.2026 (gkv-302): kein Rückgriff mehr auf kostentraeger_ik.
  // Ohne Karten-IK (krankenkasse_ik) bleibt kasseIk leer und die Prüfung meldet PFLICHT_KASSEIK.
  const vo = voAusGespeicherterVerordnung({
    krankenkasse_ik: null, kostentraeger_ik: '108310400',
  });
  assert.equal(vo.kasseIk, '');
  const ergebnis = pruefeVerordnung(saubereVo({ kasseIk: vo.kasseIk }), PODO, HEUTE);
  assert.ok(codes(ergebnis).includes('PFLICHT_KASSEIK'),
    'PFLICHT_KASSEIK muss gemeldet werden, wenn krankenkasse_ik fehlt');
});

test('Kassen-IK: voAusGespeicherterVerordnung übernimmt ausschließlich krankenkasse_ik und ignoriert kostentraeger_ik', () => {
  const vo = voAusGespeicherterVerordnung({
    krankenkasse_ik: '101575519', kostentraeger_ik: '999999999',
  });
  assert.equal(vo.kasseIk, '101575519');
});

test('Versichertennummer: steht sie am Patienten, gilt sie als erfasst', () => {
  // Die Muster-13-Maske schreibt sie an `leads`, nicht an `prescriptions`.
  const vo = voAusGespeicherterVerordnung({
    versichertennummer: null, leads: { versichertennummer: 'A123456789' },
  });
  assert.equal(vo.versichertennummer, 'A123456789');
});

test('Freitext-Leitsymptomatik erfindet keine Kreuze mehr', () => {
  // „Hyperkeratose und pathologisches Nagelwachstum" enthält die Buchstaben
  // a, c und d — als Kreuzchenfeld gelesen ergab das erfundene Angaben.
  const vo = voAusGespeicherterVerordnung({
    leitsymptomatik: '0010',
    pat_leitsymptomatik: 'Hyperkeratose und pathologisches Nagelwachstum',
  });
  assert.equal(vo.leitsymptomatik, '0010');
  assert.equal(vo.leitsymptomatikFreitext, 'Hyperkeratose und pathologisches Nagelwachstum');
});

test('nur patientenindividuelle Leitsymptomatik: Hinweis statt Warnung', () => {
  const e = pruefeVerordnung(
    saubereVo({ leitsymptomatik: [], leitsymptomatikFreitext: 'Druckschmerz beim Abrollen' }),
    PODO, HEUTE);
  assert.ok(codes(e).includes('LS_INDIVIDUELL'));
  assert.ok(!codes(e).includes('LS_FEHLT'));
});

test('voAusGespeicherterVerordnung Ergebnis ist motorkompatibel: fehlende Kasse meldet PFLICHT_KASSEIK', () => {
  const row = {
    therapie_bereich: 'podo', icd10: ['E11.74'], diagnosegruppe: 'DF',
    heilmittel_items: [{ code: '78010' }], anzahl_einheiten: 6,
    pat_leitsymptomatik: 'a', ausstellungsdatum: '2026-09-01',
    versichertennummer: '', krankenkasse_ik: '', rezeptart: 'gkv',
  };
  const e = pruefeVerordnung(voAusGespeicherterVerordnung(row), PODO, HEUTE);
  assert.ok(codes(e).includes('PFLICHT_KASSEIK'));
  assert.equal(e.ok, false);
});

// canli-test P2 30.09.2026 — gespeichertes „E11.7-" (Strich = nicht endständig) las die Liste als „kein Kode".
test('ICD mit nachgestelltem Strich zählt als Kode (kein „ICD-10-Kode fehlt")', () => {
  const r = pruefeVerordnung(saubereVo({ icd: 'E11.7-' }), PODO, HEUTE);
  assert.ok(!codes(r).includes('PFLICHT_ICD'));
  assert.ok(!codes(r).includes('ICD_FEHLT'));
  assert.ok(r.geprueft.includes('ICD ⇄ Diagnosegruppe'), 'der Abgleich darf nicht stumm ausfallen');
  assert.ok(codes(r).includes('ICD_NICHT_ENDSTAENDIG'));
});

// ── Aufgabe W1: Nicht-endständiger ICD -> gelber Hinweis statt roter Mismatch ─

test('E11.7 + DF: nicht-endständiger ICD meldet ICD_NICHT_ENDSTAENDIG als Warnung mit passenden Beispielen', () => {
  const r = pruefeVerordnung(saubereVo({ icd: 'E11.7' }), PODO, HEUTE);
  const b = r.befunde.find(x => x.code === 'ICD_NICHT_ENDSTAENDIG');
  assert.ok(b, 'Befund ICD_NICHT_ENDSTAENDIG vorhanden');
  assert.equal(b.schwere, SCHWERE.warnung);
  assert.equal(b.text, 'E11.7 ist nicht endständig — für DF passen z. B. E11.74, E11.75');
  assert.ok(!codes(r).includes('ICD_DG_MISMATCH'), 'kein ICD_DG_MISMATCH bei vorhandenen Unterkodes');
  assert.equal(r.ok, true, 'Warnung blockiert nicht');
});

test('E11.7 bei hard_before_dta: trotzdem Warnung und kein Blocker', () => {
  const HARD_PODO_ZEILEN = [
    {
      code: 'DF', label: 'Diabetisches Fußsyndrom', hoechstmenge: null,
      icd_accept: [{ re: '^E1[0-4]\\.7[45]$' }, { re: '^E1[0-4]\\.4[01]$' }],
      icd_exclude: [], icd_accept_unsicher: [], icd_enforcement: 'hard_before_dta',
    },
  ];
  const HARD_PODO = regelnFuerBereich('podologie', HARD_PODO_ZEILEN);
  const r = pruefeVerordnung(saubereVo({ icd: 'E11.7' }), HARD_PODO, HEUTE);
  const b = r.befunde.find(x => x.code === 'ICD_NICHT_ENDSTAENDIG');
  assert.ok(b);
  assert.equal(b.schwere, SCHWERE.warnung, 'nie blocker, auch bei hard_before_dta');
  assert.equal(r.ok, true, 'Verordnung ist ok (kein Blocker)');
  assert.ok(!codes(r).includes('ICD_DG_MISMATCH'));
});

test('L60.0 in DF: echter Mismatch auf endständigem Kode bleibt unverändert', () => {
  const r = pruefeVerordnung(saubereVo({ icd: 'L60.0' }), PODO, HEUTE);
  const b = r.befunde.find(x => x.code === 'ICD_DG_MISMATCH');
  assert.ok(b);
  assert.equal(b.text, 'L60.0 passt nicht zur Diagnosegruppe DF.');
  assert.ok(!codes(r).includes('ICD_NICHT_ENDSTAENDIG'));
});

test('E11 (3-stellig) in DF: nennt passende 4- und 5-stellige Kinder (max 4)', () => {
  const r = pruefeVerordnung(saubereVo({ icd: 'E11' }), PODO, HEUTE);
  const b = r.befunde.find(x => x.code === 'ICD_NICHT_ENDSTAENDIG');
  assert.ok(b);
  assert.equal(b.schwere, SCHWERE.warnung);
  assert.equal(b.text, 'E11 ist nicht endständig — für DF passen z. B. E11.40, E11.41, E11.74, E11.75');
});

test('5-stelliger nicht-passender Kode hat keine Kinder -> bleibt ICD_DG_MISMATCH', () => {
  const r = pruefeVerordnung(saubereVo({ icd: 'M20.10' }), PODO, HEUTE);
  assert.ok(codes(r).includes('ICD_DG_MISMATCH'));
  assert.ok(!codes(r).includes('ICD_NICHT_ENDSTAENDIG'));
});

test('gemischte Liste (E11.7 + L60.0): E11.7 warnt als nicht-endständig, L60.0 meldet Mismatch', () => {
  const r = pruefeVerordnung(saubereVo({ icd: ['E11.7', 'L60.0'] }), PODO, HEUTE);
  const nichtEnd = r.befunde.find(x => x.code === 'ICD_NICHT_ENDSTAENDIG');
  const mismatch = r.befunde.find(x => x.code === 'ICD_DG_MISMATCH');
  assert.ok(nichtEnd, 'ICD_NICHT_ENDSTAENDIG vorhanden');
  assert.equal(nichtEnd.schwere, SCHWERE.warnung);
  assert.equal(nichtEnd.text, 'E11.7 ist nicht endständig — für DF passen z. B. E11.74, E11.75');
  assert.ok(mismatch, 'ICD_DG_MISMATCH vorhanden');
  assert.equal(mismatch.text, 'L60.0 passt nicht zur Diagnosegruppe DF.');
});


// ── Podoloji (a) 30.09.2026: Heilmittel ⇄ Leitsymptomatik über die Position ─
import { heilmittelGegenLeitsymptomatik as hgl } from './verordnung-pruefung.js';

test('78010 / „klein“ ist bei a), b) und c) in Ordnung — kein Befund', () => {
  for (const b of ['a', 'b', 'c']) {
    assert.equal(hgl({ buchstabe: b, dg: 'DF', steht: '78010' }), null);
    assert.equal(hgl({ buchstabe: b, dg: 'DF', steht: 'Podologische Behandlung (klein)' }), null);
  }
});
test('78020 / „groß“ bei a) oder b) → Warnung, bei c) nichts', () => {
  for (const b of ['a', 'b']) {
    const r = hgl({ buchstabe: b, dg: 'DF', steht: 'Podologische Behandlung (groß)' });
    assert.equal(r.code, 'LS_78020_NUR_KOMPLEX');
    assert.match(r.text, /^78020 „Behandlung groß“ gehört nur zur Komplexbehandlung \(Leitsymptomatik c\)\. Bei a\) oder b\) wird 78010 abgerechnet\.$/);
  }
  assert.equal(hgl({ buchstabe: 'c', dg: 'DF', steht: '78020' }), null);
  assert.equal(hgl({ buchstabe: 'a', dg: 'DF', steht: '', position: '78020' }).code, 'LS_78020_NUR_KOMPLEX');
});
test('andere Maßnahme als die zur Leitsymptomatik gehörende → Abweichung mit Klärungshinweis', () => {
  const r = hgl({ buchstabe: 'a', dg: 'DF', steht: 'Nagelbearbeitung' });
  assert.equal(r.code, 'LS_HEILMITTEL_ABWEICHUNG');
  assert.match(r.text, /^Leitsymptomatik a\) passt zu „Hornhautabtragung“ — auf der Verordnung steht „Nagelbearbeitung“\. Im Einvernehmen mit der verordnenden Praxis korrigieren \(ohne neue Unterschrift\) und die Änderung auf der Rückseite vermerken\.$/);
  assert.equal(hgl({ buchstabe: 'a', dg: 'DF', steht: 'Hornhautabtragung' }), null);
  assert.equal(hgl({ buchstabe: 'a', dg: 'DF', steht: '' }), null);
});
test('Motor: a) + 78010 im Heilmittelfeld → kein Befund; a) + „groß“ → Warnung, kein Blocker', () => {
  const ok = pruefeVerordnung(saubereVo({ leitsymptomatik: ['a'], heilmittel: '78010' }), PODO, HEUTE);
  assert.ok(!codes(ok).includes('LS_HEILMITTEL_ABWEICHUNG') && !codes(ok).includes('LS_78020_NUR_KOMPLEX'));
  const gross = pruefeVerordnung(saubereVo({ leitsymptomatik: ['a'], heilmittel: 'Behandlung groß' }), PODO, HEUTE);
  assert.equal(gross.befunde.find(x => x.code === 'LS_78020_NUR_KOMPLEX').schwere, SCHWERE.warnung);
  assert.equal(gross.ok, true);
});

// ── Live-Test 06.10.2026 F9: BG/Privat/Selbstzahler kennen keine Kassenregeln ──
test('Diagnosegruppe und ICD sind nur bei Kasse Pflicht — Privat/Selbstzahler/BG bekommen keinen Blocker dafür', () => {
  const regelsatz = { bereich: 'podologie', gruppen: {}, luecken: [], profil: { pflichtIcd: true } };
  const basis = { ausstellungsdatum: '2026-09-01', heilmittel: 'Podologische Behandlung', anzahl: 4, frequenz: '1x' };
  for (const art of ['privat', 'selbstzahler', 'bg']) {
    const r = pruefeVerordnung({ ...basis, rezeptart: art }, regelsatz);
    const blocker = r.befunde.filter(b => b.schwere === SCHWERE.blocker).map(b => b.text);
    assert.deepEqual(blocker, [], `${art}: ${blocker.join(' | ')}`);
  }
  const kasse = pruefeVerordnung({ ...basis, rezeptart: 'kassen' }, regelsatz);
  const text = kasse.befunde.map(b => b.text).join(' | ');
  assert.match(text, /Diagnosegruppe fehlt/);
  assert.match(text, /ICD-10-Kode fehlt/);
});

test('Prüfziffer von LANR und Versichertennummer: Warnung, kein Blocker (canli-test 20.10.2026)', () => {
  const e = pruefeVerordnung(saubereVo({ arztLanr: '123456789', versichertennummer: 'A123456789' }), PODO, HEUTE);
  const codes = e.befunde.map(b => b.code);
  assert.ok(codes.includes('PRUEFZIFFER_LANR'));
  assert.ok(codes.includes('PRUEFZIFFER_KVNR'));
  assert.ok(e.befunde.filter(b => b.code.startsWith('PRUEFZIFFER')).every(b => b.schwere === 'warnung'));
});

// ── K3 (31.10.2026): Physio — ICD ausserhalb der typischen Bereiche, nur Warnung ──

test('icdInBereichen: Kategorienbereich, Einzelkategorie, Präfix mit Punkt', () => {
  assert.equal(icdInBereichen('M54.5', ['M40-M54']), true);
  assert.equal(icdInBereichen('M55.1', ['M40-M54']), false);
  assert.equal(icdInBereichen('M95.0', ['M95']), true);
  assert.equal(icdInBereichen('F45.41', ['F45.4']), true);
  assert.equal(icdInBereichen('F45.3', ['F45.4']), false);
  assert.equal(icdInBereichen('', ['M40-M54']), false);
});

test('Physio: ICD ausserhalb icd_ranges ergibt Warnung ICD_DG_UNTYPISCH, nie Blocker', () => {
  const satz = regelnFuerBereich('physiotherapy', [{ ...PHYSIO_ZEILEN[0], icd_ranges: ['M40-M54', 'Q76'] }]);
  const basis = {
    bereich: 'physiotherapy', diagnosegruppe: 'WS2', heilmittel: 'KG',
    heilmittelPosition: 'X0501', anzahl: 6, frequenz: '2x', ausstellungsdatum: '2026-09-01',
    versichertennummer: 'A1', kasseIk: '1', arztLanr: '1', arztBsnr: '2', rezeptart: 'gkv',
  };
  const passt = pruefeVerordnung({ ...basis, icd: 'M54.5' }, satz, HEUTE);
  assert.ok(!codes(passt).includes('ICD_DG_UNTYPISCH'));
  assert.ok(passt.geprueft.includes('ICD ⇄ Diagnosegruppe (typische Bereiche)'));
  assert.ok(!satz.luecken.some(hinweis => hinweis.includes('ICD-Zuordnung')));
  const fremd = pruefeVerordnung({ ...basis, icd: 'S82.0' }, satz, HEUTE);
  const b = fremd.befunde.find(x => x.code === 'ICD_DG_UNTYPISCH');
  assert.ok(b);
  assert.equal(b.schwere, SCHWERE.warnung);
  const zweiKodes = pruefeVerordnung({ ...basis, icd: 'S82.0, M54.5' }, satz, HEUTE);
  assert.ok(!codes(zweiKodes).includes('ICD_DG_UNTYPISCH'));
});

// ── 0122 / DG_VERALTET vs. DG_UNBEKANNT (24.11.2026) ────────────────────────

function mockDiagnosegruppenSb(zeilenJeBereich) {
  const filterLog = [];
  return {
    filterLog,
    from(table) {
      assert.equal(table, 'diagnosegruppen');
      let bereichKey = '';
      const q = {
        select(spalten) {
          assert.match(spalten, /\baktiv\b/, 'regelsatzLaden muss aktiv mitlesen');
          return q;
        },
        eq(col, val) {
          filterLog.push([col, val]);
          if (col === 'bereich') bereichKey = val;
          return q;
        },
        async order() {
          return { data: zeilenJeBereich[bereichKey] || [], error: null };
        },
      };
      return q;
    },
  };
}

test('regelsatzLaden trennt aktiv/inaktiv im Client: inaktive Gruppen nie in gruppen, sondern in veraltet', async () => {
  const altPhysio = ['WS1', 'WS2', 'EX1', 'EX2', 'EX3', 'EX4', 'ZN1', 'ZN2', 'AT1', 'AT2', 'AT3', 'LY1', 'LY2', 'LY3', 'SM'];
  const gueltigPhysio = ['WS', 'EX', 'CS', 'ZN', 'PN', 'AT', 'GE', 'LY', 'SO1', 'SO2', 'SO3', 'SO4', 'SO5'];
  const sb = mockDiagnosegruppenSb({
    physiotherapy: [
      ...gueltigPhysio.map(code => ({ code, aktiv: true, label: code, hoechstmenge: 6 })),
      ...altPhysio.map(code => ({ code, aktiv: false, label: `${code} (alt)`, hoechstmenge: 6 })),
    ],
    ergotherapie: [
      { code: 'SB1', aktiv: true, label: 'SB1', hoechstmenge: 10 },
      { code: 'PS2', aktiv: true, label: 'PS2', hoechstmenge: 20 },
      { code: 'WS1', aktiv: false, label: 'Alt-Test Ergo', hoechstmenge: 10 },
    ],
    logopaedie: [
      { code: 'ST1', aktiv: true, label: 'ST1', hoechstmenge: 10 },
      { code: 'SP1', aktiv: true, label: 'SP1', hoechstmenge: 10 },
      { code: 'ST9', aktiv: false, label: 'Alt-Test Logo', hoechstmenge: 10 },
    ],
  });

  const physioSatz = await regelsatzLaden(sb, 'physio');
  assert.ok(!sb.filterLog.some(([col]) => col === 'aktiv'), 'kein Serverfilter .eq(aktiv, true) mehr');
  assert.deepEqual(Object.keys(physioSatz.gruppen).sort(), [...gueltigPhysio].sort());
  for (const alt of altPhysio) {
    assert.equal(physioSatz.gruppen[alt], undefined, `${alt} darf nicht als gültige Gruppe erscheinen`);
    assert.equal(physioSatz.veraltet.has(alt), true, `${alt} muss in veraltet stehen`);
  }

  const basisVo = (bereich, dg) => ({
    bereich,
    icd: 'M54.5',
    diagnosegruppe: dg,
    heilmittel: 'Behandlung',
    heilmittelPosition: 'X0501',
    anzahl: 6,
    frequenz: '2x wöchentlich',
    ausstellungsdatum: '2026-09-01',
    behandlungsbeginn: '2026-09-05',
    versichertennummer: 'A123456780',
    kasseIk: '101575519',
    arztLanr: '123456601',
    arztBsnr: '987654321',
    rezeptart: 'gkv',
  });

  // Physio: gültige Gruppen ohne DG-Befund, alle 15 Alt-Gruppen → DG_VERALTET, fremde Gruppe → DG_UNBEKANNT
  for (const g of gueltigPhysio) {
    const erg = pruefeVerordnung(basisVo('physio', g), physioSatz, HEUTE);
    assert.deepEqual(codes(erg).filter(c => c.startsWith('DG_')), [], `gültige Gruppe ${g}`);
  }
  for (const alt of altPhysio) {
    const erg = pruefeVerordnung(basisVo('physio', alt), physioSatz, HEUTE);
    const b = erg.befunde.find(x => x.code === 'DG_VERALTET');
    assert.ok(b, `Alt-Gruppe ${alt} muss DG_VERALTET melden`);
    assert.equal(b.schwere, SCHWERE.blocker);
    assert.equal(erg.ok, false);
    assert.match(b.text, new RegExp(`^„${alt}“ ist eine alte Diagnosegruppe und gilt seit 2021 nicht mehr\\.`));
    assert.match(b.text, /Arztpraxis mit Arztunterschrift und Datum ändern lassen oder ein neues Rezept anfordern/);
    assert.doesNotMatch(b.text, /\b(HeilM-RL|DG)\b/, 'keine Fachabkürzungen im Empfangstext');
    assert.match(b.quelle, /HeilM-RL 15\.05\.2025.*§ 13 Abs\. 1/);
  }
  const physioFremd = pruefeVerordnung(basisVo('physio', 'SB1'), physioSatz, HEUTE);
  const bPhysioFremd = physioFremd.befunde.find(x => x.code === 'DG_UNBEKANNT');
  assert.ok(bPhysioFremd);
  assert.equal(bPhysioFremd.schwere, SCHWERE.blocker);
  assert.match(bPhysioFremd.text, /^„SB1“ passt nicht zu Physiotherapie\. Bitte die Diagnosegruppe auf dem Rezept prüfen/);
  assert.doesNotMatch(bPhysioFremd.text, /\b(HeilM-RL|DG)\b/);

  // Ergo: gültig (SB1, PS2) → leer, deaktiviert → DG_VERALTET, fremd (WS) → DG_UNBEKANNT mit „Ergotherapie“
  const ergoSatz = await regelsatzLaden(sb, 'ergo');
  assert.deepEqual(codes(pruefeVerordnung(basisVo('ergo', 'SB1'), ergoSatz, HEUTE)).filter(c => c.startsWith('DG_')), []);
  assert.deepEqual(codes(pruefeVerordnung(basisVo('ergo', 'PS2'), ergoSatz, HEUTE)).filter(c => c.startsWith('DG_')), []);
  assert.equal(pruefeVerordnung(basisVo('ergo', 'WS1'), ergoSatz, HEUTE).befunde.find(x => x.code === 'DG_VERALTET')?.schwere, SCHWERE.blocker);
  const ergoFremd = pruefeVerordnung(basisVo('ergo', 'WS'), ergoSatz, HEUTE).befunde.find(x => x.code === 'DG_UNBEKANNT');
  assert.ok(ergoFremd);
  assert.match(ergoFremd.text, /^„WS“ passt nicht zu Ergotherapie\./);

  // Logo: gültig (ST1, SP1) → leer, deaktiviert → DG_VERALTET, fremd (EX) → DG_UNBEKANNT mit Logo-Label
  const logoSatz = await regelsatzLaden(sb, 'logo');
  assert.deepEqual(codes(pruefeVerordnung(basisVo('logo', 'ST1'), logoSatz, HEUTE)).filter(c => c.startsWith('DG_')), []);
  assert.deepEqual(codes(pruefeVerordnung(basisVo('logo', 'SP1'), logoSatz, HEUTE)).filter(c => c.startsWith('DG_')), []);
  assert.equal(pruefeVerordnung(basisVo('logo', 'ST9'), logoSatz, HEUTE).befunde.find(x => x.code === 'DG_VERALTET')?.schwere, SCHWERE.blocker);
  const logoFremd = pruefeVerordnung(basisVo('logo', 'EX'), logoSatz, HEUTE).befunde.find(x => x.code === 'DG_UNBEKANNT');
  assert.ok(logoFremd);
  assert.match(logoFremd.text, /^„EX“ passt nicht zu Stimm-, Sprech-, Sprach- und Schlucktherapie\./);

  // Bestandsverordnung mit Alt-Gruppe lässt sich normal übersetzen; Blocker entsteht erst im Prüfergebnis
  const bestandVo = voAusGespeicherterVerordnung({
    therapie_bereich: 'physio', icd10: 'M54.5', diagnosegruppe: 'WS1',
    heilmittel: 'KG', heilmittel_position: '20501', anzahl_einheiten: 6,
    frequenz: '2x', ausstellungsdatum: '2026-09-01', behandlungsbeginn: '2026-09-05',
    versichertennummer: 'A123456780', krankenkasse_ik: '101575519',
    doctor_lanr: '123456601', doctor_bsnr: '987654321', rezeptart: 'gkv',
  });
  assert.equal(bestandVo.diagnosegruppe, 'WS1');
  const bestandErg = pruefeVerordnung(bestandVo, physioSatz, HEUTE);
  assert.ok(codes(bestandErg).includes('DG_VERALTET'));
});

test('Physio: fehlende Leitsymptomatik wird vor dem Speichern gemeldet (24.12.2026)', () => {
  const vo = { bereich: 'physiotherapy', icd: 'M54.5', diagnosegruppe: 'WS2', heilmittel: 'KG', anzahl: 6, rezeptart: 'kassen' };
  const fehlt = (mehr) => pruefeVerordnung({ ...vo, ...mehr }, PHYSIO, HEUTE).befunde.filter(b => b.code === 'LS_FEHLT').map(b => b.schwere);
  assert.deepEqual(fehlt({}), [SCHWERE.warnung]);
  assert.deepEqual(fehlt({ leitsymptomatik: '0001' }), [SCHWERE.warnung], 'Feld d ohne Text ist keine Angabe');
  assert.deepEqual(fehlt({ leitsymptomatik: '1000' }), []);
  assert.deepEqual(fehlt({ leitsymptomatik: '0001', leitsymptomatikFreitext: 'Schmerz beim Treppensteigen' }), []);
  assert.deepEqual(fehlt({ rezeptart: 'privat' }), [], 'nur Kasse');
});
