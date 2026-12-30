/**
 * Ergotherapie-Regeln (Scheibe E2): Browser = Server = geprüfte Datenquelle.
 * Jeder Fall läuft durch beide Motoren; verglichen werden die Befund-Codes.
 */
import { ERGO_125A_POSITIONS_2026 } from '../api-backend/billing/codes/ergo-125a.js';
import { pruefeSchienenEingabe } from '../api-backend/lib/ergo-schiene.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { validateRezept } from '../api-backend/ai/validators/validate.js';
import { lookupLhbBvb, heilmittelCatalog } from '../api-backend/ai/validators/catalog.js';
import { lhbEintrag, lhbGrenze, hoechsteFrequenzProWoche } from './katalog-regeln.js';
import { hoechsteFrequenzProWoche as serverFrequenz } from '../api-backend/ai/validators/katalogRules.js';
import { pruefungNachArt, entwurfStand } from '../api-backend/lib/rezept-felder.js';
import { LHB_LISTE } from './lhb-bvb-liste.js';
import { rezeptEingabe } from '../api-backend/ai/validators/rezept-eingabe.js';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich, BEREICHE } from './verordnung-regeln.js';
import { ERGO_KATALOG } from './verordnung-regeln-ergo.js';
import { erzeuge } from '../tools/ergo-regeln-erzeugen.mjs';
import { pruefeHeilmittelItems } from '../api-backend/lib/heilmittel-items-pruefen.js';
import { ERGO_POSITIONS_2026 } from '../api-backend/billing/codes/ergo_positions.js';
import { pruefeVerordnungen, voRumpf, VO_SPALTEN } from './verordnung-import.js';
import { leseCsv, ordneSpaltenZu } from './patienten-import.js';

const lies = pfad => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
const QUELLE = JSON.parse(lies('tools/daten-seiten/daten/diagnosegruppen-geprueft.json'))
  .gruppen.filter(g => g.bereich === 'ergo');
const SERVER = JSON.parse(lies('api-backend/ai/validators/diagnosegruppen.json')).ergo;

// Zweite Lesung aus HeilM-RL Teil IV (ergo/matrix/R1.md V-01 bis V-31), unabhängig vom Generator.
const SOLL = {
  SB1: { ls: 'ab', hm: ['MFB'], erg: true, max: 10, orient: 20 },
  SB2: { ls: 'abc', hm: ['MFB', 'SPB'], erg: true, max: 10, orient: 30 },
  SB3: { ls: 'abc', hm: ['MFB', 'SPB'], erg: true, max: 10, orient: 30 },
  EN1: { ls: 'abc', hm: ['HLT', 'MFB', 'PFB', 'SPB'], erg: true, max: 10, orient: 40 },
  EN2: { ls: 'abc', hm: ['MFB', 'PFB', 'SPB'], erg: true, max: 10, orient: 40 },
  EN3: { ls: 'ab', hm: ['MFB', 'SPB'], erg: true, max: 10, orient: 20 },
  PS1: { ls: 'ab', hm: ['HLT', 'PFB', 'SPB'], erg: false, max: 10, orient: 40 },
  PS2: { ls: 'ab', hm: ['PFB'], erg: false, max: 20, orient: 40 },
  PS3: { ls: 'ab', hm: ['HLT', 'PFB'], erg: false, max: 20, orient: 40 },
  PS4: { ls: 'ab', hm: ['HLT', 'PFB'], erg: false, max: 10, orient: 40 },
};
const NAME = {
  MFB: 'Motorisch-funktionelle Behandlung', SPB: 'Sensomotorisch-perzeptive Behandlung',
  HLT: 'Hirnleistungstraining', PFB: 'Psychisch-funktionelle Behandlung',
};
const CODE = { MFB: '54102', SPB: '54103', HLT: '54104', PFB: '54105' };

const ERGO_REGELN = regelnFuerBereich('ergotherapie', Object.entries(SOLL).map(([code, s]) => ({
  code, label: code, hoechstmenge: s.max, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_ranges: [],
})));

/** Vollständige, stimmige Kassenverordnung; `ueber` verändert einzelne Angaben. */
function fall(dg, ueber = {}) {
  const art = SOLL[dg]?.hm[0] || 'MFB';
  return {
    bereich: 'ergotherapie', diagnosegruppe: dg, leitsymptomatik: '1000', leitsymptomatikFreitext: '',
    heilmittel: NAME[art], heilmittelPosition: CODE[art], heilmittelItems: null,
    ergaenzendesHeilmittel: '', ergaenzendEinheiten: null, anzahl: 10, frequenz: '1-2x wöchentlich',
    icd: 'M54.5', ausstellungsdatum: '2026-12-01', behandlungsbeginn: '', geburtsdatum: '1980-05-05',
    versichertennummer: 'A123456780', kasseIk: '101575519', arztLanr: '123456601', arztBsnr: '987654321',
    rezeptart: 'gkv', blanko: false, lhbKreuz: false, ...ueber,
  };
}

/** Derselbe Fall so, wie die Maske ihn an den Server schickt. */
function serverEingabe(vo) {
  const [icd10, icd10_2] = String(vo.icd).split(', ');   // zwei Felder, wie lesenMuster13() sie zusammensetzt
  return rezeptEingabe({
    icd10, icd10_2, diagnosegruppe: vo.diagnosegruppe, therapiebereich: vo.bereich,
    leitsymptomatik: vo.leitsymptomatik, pat_leitsymptomatik: vo.leitsymptomatikFreitext,
    heilmittel: vo.heilmittel, heilmittel_position: vo.heilmittelPosition, heilmittel_items: vo.heilmittelItems,
    ergaenzendes_heilmittel: vo.ergaenzendesHeilmittel, anzahl_ergaenzend: vo.ergaenzendEinheiten,
    anzahl_einheiten: vo.anzahl, behandlungsbeginn: vo.behandlungsbeginn, is_blanko: vo.blanko,
    frequenz: vo.frequenz, is_lhb_bvb: vo.lhbKreuz,
  }, { ausstellungsdatum: vo.ausstellungsdatum }, vo.geburtsdatum);
}

const GLEICH = {
  OVER_HOECHSTMENGE: 'UEBER_HOECHSTMENGE',
  OVER_12_WEEKS_HEURISTIC: 'LHB_UEBER_12_WOCHEN',
};
const VERGLICHEN = /^(HEILMITTEL_FEHLER|PFLICHT_FREQUENZ|HM_|LS_|BLANKO_|UEBER_|LHB_|NOT_ON_LHB_BVB_LIST|DG_MISMATCH_LHB|EINGANGSDIAGNOSTIK|ORIENTIERENDE_MENGE)/;

/**
 * „Höchstens drei vorrangige Heilmittel“ (HEILMITTEL_FEHLER) steht serverseitig nicht im
 * Motor: beide Speicherwege rufen pruefeHeilmittelItems und antworten mit 422
 * (rezept-erfassung-routes.test.js). Zum Server zählt deshalb auch diese Sperre.
 *
 * Beide Motoren, gleiche Codes. Ergebnis: Befunde ohne die reinen Hinweise.
 * @returns {{befunde: string[], hinweise: string[], server: any, browser: any}}
 */
function beide(vo) {
  const sperre = pruefeHeilmittelItems(vo.heilmittelItems, { therapie_bereich: vo.bereich }).ok
    ? [] : ['HEILMITTEL_FEHLER'];
  const server = validateRezept(serverEingabe(vo));
  const browser = pruefeVerordnung(vo, ERGO_REGELN, { heute: '2026-12-02' });
  // Über 12 Wochen ohne Kreuz: Der Server sagt beides in einer Meldung (`kreuz_fehlt`), die Maske in zweien.
  const vomServer = liste => liste.flatMap(b => [GLEICH[b.code] || b.code, ...(b.code === 'OVER_12_WEEKS_HEURISTIC' && b.kreuz_fehlt ? ['LHB_KREUZ_FEHLT'] : [])]).filter(c => VERGLICHEN.test(c));
  const s = [...vomServer([...server.blockers, ...server.warnings]), ...vomServer(server.hinweise || []), ...sperre].sort();
  const b = browser.befunde.map(x => x.code).filter(c => VERGLICHEN.test(c)).sort();
  assert.deepEqual(b, s, `Browser ≠ Server bei ${JSON.stringify(vo)}`);
  return {
    befunde: browser.befunde.filter(x => x.schwere !== 'hinweis' && VERGLICHEN.test(x.code)).map(x => x.code).sort(),
    hinweise: browser.befunde.filter(x => x.schwere === 'hinweis').map(x => x.text),
    server, browser,
  };
}

// ── Daten ───────────────────────────────────────────────────────────────────

test('Ergo-Daten: alle zehn Gruppen in Quelle, Server und Browser gleich', () => {
  const codes = Object.keys(SOLL).sort();
  assert.deepEqual(QUELLE.map(g => g.code).sort(), codes);
  assert.deepEqual(Object.keys(SERVER).filter(k => !k.startsWith('_')).sort(), codes);
  assert.deepEqual(ERGO_KATALOG, SERVER);
  for (const g of QUELLE) {
    const s = SOLL[g.code];
    const e = SERVER[g.code];
    assert.equal(Object.keys(e.leitsymptomatik).join(''), s.ls, g.code);
    for (const [buchstabe, text] of Object.entries(e.leitsymptomatik)) {
      assert.ok(g.leitsymptomatik.find(l => l.buchstabe === buchstabe).text.startsWith(text), `${g.code} ${buchstabe}`);
    }
    assert.deepEqual([...e.heilmittel_vorrangig].sort(), s.hm, g.code);
    assert.deepEqual(e.heilmittel_ergaenzend, s.erg ? ['THERMO'] : [], g.code);
    assert.equal(e.hoechstmenge, s.max, g.code);
    assert.equal(e.hoechstmenge, g.hoechstmenge_je_vo, g.code);
    assert.equal(e.orientierende_menge, s.orient, g.code);
    assert.equal(e.orientierende_menge_bis_18, g.code === 'EN1' ? 60 : undefined, g.code);
    assert.equal(e.frequency_hint.replace(/\s/g, ''), g.frequenzempfehlung.replace(/\s/g, ''), g.code);
    assert.equal(e.eingangsdiagnostik ?? null, g.besonderheiten, g.code);
  }
});

test('Ergo-Daten: erzeugte Dateien sind aktuell (tools/ergo-regeln-erzeugen.mjs)', async () => {
  for (const [pfad, inhalt] of Object.entries(await erzeuge())) {
    assert.equal(lies(pfad), inhalt, `${pfad} ist veraltet`);
  }
});

test('Ergo-Daten: Höchstmengen wie in der Datenbank-Migration 0122', () => {
  const sql = lies('api-backend/db/migrations/0122_diagnosegruppen_heilm_rl_bereinigen.sql');
  for (const [code, s] of Object.entries(SOLL)) assert.ok(sql.includes(`('${code}', ${s.max})`), code);
});

test('Quellenangaben: Ergotherapie Teil IV, Stimm-/Sprachtherapie Teil III', () => {
  assert.match(BEREICHE.ergotherapie.quelle, /Teil IV\b/);
  assert.match(BEREICHE.ergotherapie.stand, /01\.01\.2027/);
  assert.match(BEREICHE.logopaedie.quelle, /Teil III\b/);
  assert.deepEqual(ERGO_REGELN.luecken.filter(l => /Höchstmengen|Leitsymptomatik/.test(l)), []);
});

// ── Gut- und Schlechtfall je Diagnosegruppe ─────────────────────────────────

for (const [dg, s] of Object.entries(SOLL)) {
  test(`${dg}: stimmige Verordnung mit jedem zulässigen Heilmittel meldet nichts`, () => {
    for (const art of s.hm) {
      for (const leitsymptomatik of s.ls.split('')) {
        const e = beide(fall(dg, { heilmittel: NAME[art], heilmittelPosition: CODE[art], leitsymptomatik }));
        assert.deepEqual(e.befunde, [], `${art} ${leitsymptomatik}`);
        assert.equal(e.server.ok, true);
        assert.deepEqual(e.server.warnings, []);
      }
    }
  });

  test(`${dg}: unzulässiges Heilmittel, falsche Leitsymptomatik, zu viele Einheiten`, () => {
    const fremd = ['MFB', 'SPB', 'HLT', 'PFB'].find(a => !s.hm.includes(a));
    if (fremd) {
      const e = beide(fall(dg, { heilmittel: NAME[fremd], heilmittelPosition: CODE[fremd] }));
      assert.deepEqual(e.befunde, ['HM_NICHT_ZULAESSIG']);
      assert.equal(e.browser.ok, true, 'Hinweis darf nicht sperren');
    }
    assert.deepEqual(beide(fall(dg, { ergaenzendesHeilmittel: 'Elektrotherapie', ergaenzendEinheiten: 5 })).befunde,
      ['HM_ERGAENZEND_NICHT_ZULAESSIG']);
    const traeger = s.erg ? { heilmittel: NAME.MFB, heilmittelPosition: CODE.MFB } : {};
    assert.deepEqual(beide(fall(dg, { ...traeger, ergaenzendesHeilmittel: 'Thermische Anwendung', ergaenzendEinheiten: 10 })).befunde,
      s.erg ? [] : ['HM_ERGAENZEND_NICHT_ZULAESSIG']);
    assert.deepEqual(beide(fall(dg, { leitsymptomatik: '0010' })).befunde,
      s.ls.includes('c') ? [] : ['LS_UNBEKANNT']);
    assert.deepEqual(beide(fall(dg, { anzahl: s.max })).befunde, []);
    assert.deepEqual(beide(fall(dg, { anzahl: s.max + 1 })).befunde, ['UEBER_HOECHSTMENGE']);
  });
}

// ── Einzelne Regeln ─────────────────────────────────────────────────────────

test('Leitsymptomatik: fehlt → Warnung; Feld d mit Text → Hinweis; nicht erhoben → keine Aussage', () => {
  for (const leer of ['', '0000', null, []]) {
    assert.deepEqual(beide(fall('EN1', { leitsymptomatik: leer })).befunde, ['LS_FEHLT']);
  }
  const individuell = beide(fall('EN1', { leitsymptomatik: '0001', leitsymptomatikFreitext: 'Greifen fällt schwer' }));
  assert.deepEqual(individuell.befunde, []);
  assert.ok(individuell.hinweise.some(t => /Patientenindividuelle/.test(t)));
  assert.equal(validateRezept({ diagnosegruppe: 'EN1', anzahl_einheiten: 10, ausstellungsdatum: '2026-12-01' })
    .warnings.some(w => w.code === 'LS_FEHLT'), false);
});

test('Ergänzend höchstens so oft wie die Summe der vorrangigen', () => {
  const erg = { ergaenzendesHeilmittel: 'Wärme', anzahl: 10 };
  assert.deepEqual(beide(fall('SB1', { ...erg, ergaenzendEinheiten: 11 })).befunde, ['HM_ERGAENZEND_ZU_VIEL']);
  const items = [
    { code: '54102', bezeichnung: NAME.MFB, einheiten: 5 },
    { code: '54103', bezeichnung: NAME.SPB, einheiten: 5 },
  ];
  assert.deepEqual(beide(fall('SB2', { ...erg, heilmittelItems: items, ergaenzendEinheiten: 10 })).befunde, []);
});

test('Mehrere Zeilen: jede Zeile wird gegen die Gruppe geprüft', () => {
  const items = [
    { code: '54102', bezeichnung: NAME.MFB, einheiten: 5 },
    { code: 'X4105', bezeichnung: 'PFB', einheiten: 5 },
  ];
  assert.deepEqual(beide(fall('SB1', { heilmittelItems: items })).befunde, ['HM_NICHT_ZULAESSIG']);
});

test('Freitext ohne Positionsnummer wird erkannt; Unbekanntes nur als Hinweis', () => {
  assert.deepEqual(beide(fall('PS2', { heilmittel: 'HLT', heilmittelPosition: '' })).befunde, ['HM_NICHT_ZULAESSIG']);
  const unbekannt = beide(fall('PS2', { heilmittel: 'Sonstiges', heilmittelPosition: '' }));
  assert.deepEqual(unbekannt.befunde, []);
  assert.ok(unbekannt.hinweise.some(t => /nicht erkannt/.test(t)));
});

test('Neuropsychologisch orientierte Behandlung nicht als Gruppe; HLT-Gruppe bleibt erlaubt', () => {
  const np = { heilmittelPosition: '', heilmittel: 'Neuropsychologisch orientierte Behandlung Gruppe' };
  assert.deepEqual(beide(fall('EN1', np)).befunde, ['HM_GRUPPE_NICHT_MOEGLICH']);
  assert.deepEqual(beide(fall('EN1', { heilmittelPosition: '54211', heilmittel: 'Hirnleistungstraining Gruppe' })).befunde, []);
});

test('Orientierende Menge ist Hinweistext; EN1 bis zum 18. Lebensjahr 60, danach 40', () => {
  const text = geburtsdatum => beide(fall('EN1', { geburtsdatum })).hinweise.find(t => /Orientierende/.test(t));
  assert.match(text('2008-12-02'), /\b60 Einheiten/);   // am 01.12.2026 noch 17
  assert.match(text('2008-12-01'), /\b40 Einheiten/);   // am 01.12.2026 18 geworden
  assert.doesNotMatch(text('2008-12-01'), /60/);
  assert.match(text(''), /40 Einheiten.*18\. Lebensjahr.*60/);
  assert.match(beide(fall('SB1')).hinweise.join(' '), /Orientierende Menge für SB1: 20 Einheiten/);
});

test('Eingangsdiagnostik: Hinweis bei PS1 bis PS4, keine Sperre, kein Entwurf', () => {
  for (const dg of ['PS1', 'PS2', 'PS3', 'PS4']) {
    const e = beide(fall(dg));
    assert.ok(e.hinweise.some(t => /Eingangsdiagnostik/.test(t)), dg);
    assert.deepEqual(e.server.warnings, []);
  }
  assert.equal(beide(fall('EN1')).hinweise.some(t => /Eingangsdiagnostik/.test(t)), false);
});

test('LHB/BVB: Höchstmenge nicht bindend, Grenze 12 Wochen, nur mit passender Gruppe', () => {
  const lhb = { icd: 'G20.2', anzahl: 36, frequenz: '3x wöchentlich', lhbKreuz: true };
  assert.deepEqual(beide(fall('EN1', lhb)).befunde, []);
  // Ohne Kreuz ginge sie mit Verordnungsart 03 statt 04 in die Kassendatei.
  assert.deepEqual(beide(fall('EN1', { ...lhb, lhbKreuz: false })).befunde, ['LHB_KREUZ_FEHLT']);
  assert.deepEqual(beide(fall('EN1', { ...lhb, anzahl: 37 })).befunde, ['LHB_UEBER_12_WOCHEN']);
  assert.deepEqual(beide(fall('SB1', lhb)).befunde, ['DG_MISMATCH_LHB', 'UEBER_HOECHSTMENGE']);
  // G23.2 gilt erst ab Ausstellung 01.01.2027.
  assert.deepEqual(beide(fall('EN1', { icd: 'G23.2', anzahl: 20 })).befunde, ['UEBER_HOECHSTMENGE']);
  assert.deepEqual(beide(fall('EN1', { icd: 'G23.2', anzahl: 20, ausstellungsdatum: '2027-01-04', lhbKreuz: true })).befunde, []);
});

test('LHB/BVB: es zählt die verordnete Frequenz, nicht die Empfehlung des Katalogs (HeilM-RL § 7 Abs. 6)', () => {
  const mit = (frequenz, anzahl) => beide(fall('EN1', { icd: 'G20.2', frequenz, anzahl, lhbKreuz: true })).befunde;
  assert.deepEqual(mit('1-2x wöchentlich', 24), []);
  assert.deepEqual(mit('1-2x wöchentlich', 25), ['LHB_UEBER_12_WOCHEN']);
  // Nie unter der Regelhöchstmenge (EN1: 10), die auch ohne LHB/BVB gilt.
  assert.deepEqual(mit('alle 2 Wochen', 10), []);
  assert.deepEqual(mit('alle 2 Wochen', 11), ['LHB_UEBER_12_WOCHEN']);
  assert.deepEqual(mit('Täglich', 60), []);
  assert.deepEqual(mit('Täglich', 61), ['LHB_UEBER_12_WOCHEN']);
  assert.deepEqual(mit('2x täglich', 60), []);
  // Leer: Empfehlung des Katalogs, 12 × 3.
  assert.deepEqual(mit('', 36), []);
  assert.deepEqual(mit('', 37), ['LHB_UEBER_12_WOCHEN']);
  // Nicht lesbar oder widersprüchlich: über der Regelhöchstmenge nachfragen, keine errechnete Zahl nennen.
  for (const frequenz of ['nach Bedarf', 'täglich 2x pro Woche']) {
    assert.deepEqual(mit(frequenz, 10), [], frequenz);
    const vo = fall('EN1', { icd: 'G20.2', frequenz, anzahl: 11, lhbKreuz: true });
    assert.deepEqual(beide(vo).befunde, ['LHB_UEBER_12_WOCHEN'], frequenz);
    const server = validateRezept(serverEingabe(vo)).warnings.find(w => w.code === 'OVER_12_WEEKS_HEURISTIC');
    const maske = pruefeVerordnung(vo, ERGO_REGELN, { heute: '2026-12-02' }).befunde.find(b => b.code === 'LHB_UEBER_12_WOCHEN');
    assert.deepEqual([server.heuristic_max, server.art, maske.schwere, maske.text], [null, 'klaerung', 'warnung', `LHB/BVB: ${server.msg}`], frequenz);
  }
});

// Scheibe E6d: Altersbedingung und zweiter ICD-10-Code entscheiden schon in der Maske wie auf dem Server.
const aussage = (e, code) => ({
  maske: e.browser.befunde.find(b => b.code === (GLEICH[code] || code)),
  server: e.server.warnings.find(w => w.code === code),
});
const NICHT_BELEGT = 'Die Bedingung der Diagnoseliste (Alter oder zweiter ICD-10-Code) ist nicht belegt, deshalb greift die LHB/BVB-Ausnahme nicht.';

test('LHB/BVB mit Altersgrenze: Tag vor, am und nach dem Geburtstag, Geburtsdatum fehlt', () => {
  // Ausgestellt am 01.12.2026: Wer am 02.12.2008 geboren ist, wird am Tag danach 18 und ist bei der Ausstellung 17.
  for (const [dg, icd, erfuellt] of [
    ['EN1', 'F83', { '2008-12-02': true, '2008-12-01': false, '2008-11-30': false }],      // bis zum vollendeten 18.
    ['SB1', 'M41.12', { '2008-12-02': true, '2008-12-01': false, '2008-11-30': false }],
    ['SB1', 'M41.25', { '2008-12-02': false, '2008-12-01': true, '2008-11-30': true }],    // bei Erwachsenen
    ['PS4', 'F00.1', { '1956-12-02': false, '1956-12-01': true, '1956-11-30': true }],     // ab vollendetem 70.
    ['PS2', 'F41.1', { '1956-12-02': false, '1956-12-01': true, '1956-11-30': true }],
  ]) {
    const { max } = SOLL[dg];
    for (const [geburtsdatum, ja] of [...Object.entries(erfuellt), ['', null]]) {
      const wo = `${dg} ${icd} ${geburtsdatum || 'ohne Geburtsdatum'}`;
      const unter = beide(fall(dg, { icd, geburtsdatum, anzahl: max }));
      assert.deepEqual(unter.befunde, ['LHB_BVB_HINWEIS'], wo);
      const ueber = beide(fall(dg, { icd, geburtsdatum, anzahl: max + 1 }));
      assert.deepEqual(ueber.befunde, { true: ['LHB_BVB_HINWEIS', 'LHB_KREUZ_FEHLT'], false: ['LHB_BVB_ALTER', 'LHB_BVB_HINWEIS'], null: ['LHB_BVB_HINWEIS', 'UEBER_HOECHSTMENGE'] }[String(ja)], wo);
      for (const e of [unter, ueber]) {
        assert.equal(/Altersbedingung ist am Ausstellungstag nicht erfüllt/.test(aussage(e, 'LHB_BVB_HINWEIS').maske.text), ja === false, wo);
        assert.equal(aussage(e, 'LHB_BVB_HINWEIS').server.alter_erfuellt, ja, wo);
      }
      if (ja === false) {
        const { maske, server } = aussage(ueber, 'LHB_BVB_ALTER');
        assert.equal(maske.text, server.msg, wo);
        assert.ok(maske.text.startsWith(`Von ${max + 1} verordneten Einheiten sind höchstens ${max} abrechenbar.`), wo);
      }
      if (ja === null) for (const text of Object.values(aussage(ueber, 'OVER_HOECHSTMENGE')).map(b => b.text || b.msg)) assert.ok(text.includes(NICHT_BELEGT), `${wo}: ${text}`);
    }
  }
});

test('LHB/BVB mit zweitem ICD-10-Code: fehlt, falsch oder vorhanden, unter und über der Höchstmenge', () => {
  for (const [dg, icd, zweiter, hinweis] of [
    ['SB2', 'M24.41', ['Z98.88'], false],
    ['SB2', 'Z96.60', ['Z98.88', 'Z98.88 G'], false],
    ['EN2', 'M47.12', ['G99.2', 'G99.2*'], true],
    ['EN2', 'M47.92', ['G99.2', 'G55.2'], true],   // eine von zwei Angaben genügt
    ['EN2', 'Z99.0', ['Z43.0'], true],
  ]) {
    const immer = hinweis ? ['LHB_BVB_HINWEIS'] : [];
    for (const [zweit, belegt] of [['', false], ['I10.00', false], ...zweiter.map(z => [z, true])]) {
      const angabe = { icd: [icd, zweit].filter(Boolean).join(', ') };
      assert.deepEqual(beide(fall(dg, { ...angabe, anzahl: 10 })).befunde, immer, angabe.icd);
      const ueber = beide(fall(dg, { ...angabe, anzahl: 11 }));
      assert.deepEqual(ueber.befunde, belegt ? [...immer, 'LHB_KREUZ_FEHLT'] : [...immer, 'UEBER_HOECHSTMENGE'], angabe.icd);
      if (!belegt) for (const b of Object.values(aussage(ueber, 'OVER_HOECHSTMENGE'))) assert.ok((b.text || b.msg).includes(NICHT_BELEGT), angabe.icd);
      // Ohne Anspruch zählt die Regelhöchstmenge, nicht die 12-Wochen-Grenze (2x wöchentlich = 24).
      assert.deepEqual(beide(fall(dg, { ...angabe, anzahl: 25 })).befunde, [...immer, ...(belegt ? ['LHB_UEBER_12_WOCHEN', 'LHB_KREUZ_FEHLT'] : ['UEBER_HOECHSTMENGE'])].sort(), angabe.icd);
    }
  }
  // Die Maske schreibt Kode und Titel ins Feld, der Server bekommt nur den Kode.
  const mitTitel = pruefeVerordnung(fall('SB2', { icd: 'M24.41 – Habituelle Luxation, Schulter, Z98.88 – Zustände nach Eingriffen, sonstige', anzahl: 11, lhbKreuz: true }), ERGO_REGELN, { heute: '2026-12-02' });
  assert.deepEqual(mitTitel.befunde.filter(b => VERGLICHEN.test(b.code)), []);
});

test('Alter und zweiter ICD-10-Code: Physio, Podologie und Logopädie bleiben in der Maske unverändert', () => {
  for (const [bereich, dg] of [['physiotherapie', 'EX'], ['podologie', 'DF'], ['logopaedie', 'SP1']]) {
    const regeln = regelnFuerBereich(bereich, [{ code: dg, label: dg, hoechstmenge: 6, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_ranges: [] }]);
    assert.equal(regeln.lhb, undefined, bereich);
    const { befunde } = pruefeVerordnung(fall(dg, { bereich, icd: 'M24.41', geburtsdatum: '', anzahl: 7 }), regeln, { heute: '2026-12-02' });
    assert.deepEqual(befunde.filter(b => /^LHB_/.test(b.code)), [], bereich);
    assert.ok(!befunde.some(b => b.text.includes(NICHT_BELEGT)), bereich);
  }
});

test('Blanko Ergo: SB1 mit Haken und Text wird angenommen; Widerspruch Haken ↔ Text erzeugt Klärung (E9a)', () => {
  const sauber = fall('SB1', { blanko: true, heilmittel: 'BLANKOVERORDNUNG', heilmittelPosition: '', anzahl: '', frequenz: '' });
  const serverOk = validateRezept({ ...serverEingabe(sauber), heilmittel_feld_text: 'BLANKOVERORDNUNG' });
  const browserOk = pruefeVerordnung(sauber, ERGO_REGELN, { heute: '2026-12-02' });
  assert.equal(serverOk.engine, 'blanko');
  assert.equal(serverOk.ok, true, JSON.stringify(serverOk.blockers));
  assert.equal(browserOk.ok, true, JSON.stringify(browserOk.befunde));

  for (const [ueber, code] of /** @type {[Record<string, any>, string][]} */ ([
    [{ blanko: true, heilmittel: '', heilmittelPosition: '' }, 'BLANKO_HAKEN_OHNE_TEXT'],
    [{ blanko: false, heilmittel: 'BLANKOVERORDNUNG', heilmittelPosition: '' }, 'BLANKO_TEXT_OHNE_HAKEN'],
  ])) {
    const vo = fall('SB1', ueber);
    const server = validateRezept({ ...serverEingabe(vo), heilmittel_feld_text: vo.blanko ? '' : vo.heilmittel });
    const browser = pruefeVerordnung(vo, ERGO_REGELN, { heute: '2026-12-02' });
    assert.equal(server.engine, 'blanko');
    assert.ok(server.warnings.some(w => w.code === code), code);
    assert.ok(browser.befunde.some(b => b.code === code), code);
  }
});

test('Blanko-Haken: Physio EX wie mit Text; Podologie und Logopädie weiter gesperrt', () => {
  const physio = { icd10: 'M19.01', diagnosegruppe: 'EX', ausstellungsdatum: '2026-05-10' };
  assert.deepEqual(
    validateRezept({ ...physio, is_blanko: true }),
    validateRezept({ ...physio, heilmittel_feld_text: 'BLANKOVERORDNUNG' })
  );
  assert.equal(validateRezept({ ...physio, is_blanko: true, rezept_typ: 'standard' }).engine, 'blanko');
  for (const [eingabe, text] of /** @type {Array<[any, RegExp]>} */ ([
    [{ icd10: 'E11.74', diagnosegruppe: 'DF', therapie_bereich: 'podologie' }, /Schulter/],
    [{ icd10: 'R49.0', diagnosegruppe: 'ST1', therapie_bereich: 'logopaedie' }, /^Für Logopädie gibt es keinen Blankovertrag/],
  ])) {
    const r = validateRezept({ ...eingabe, is_blanko: true, ausstellungsdatum: '2026-05-10' });
    assert.deepEqual(r.blockers.map(b => b.code), ['BLANKO_NICHT_VERFUEGBAR']);
    assert.match(r.blockers[0].msg, text);
  }
});

test('Andere Bereiche bekommen keine Ergo-Befunde', () => {
  const r = validateRezept({
    diagnosegruppe: 'SB1', therapie_bereich: 'physio', anzahl_einheiten: 6,
    ausstellungsdatum: '2026-12-01', leitsymptomatik: '', heilmittel: 'Krankengymnastik',
  });
  assert.equal([...r.warnings, ...(r.hinweise || [])].some(w => /^(HM_|LS_)/.test(w.code)), false);
});

// ── Schiene, Server-Eingabe, gespeicherte Zeile ─────────────────────────────

test('Eine temporäre Schiene in den Heilmittelzeilen wird an den Bereich „Schienen“ verwiesen, nicht als vorrangig gewertet', () => {
  // SB1 lässt nur MFB zu: zählte die Schiene als vorrangig, käme HM_NICHT_ZULAESSIG.
  const items = [
    { code: '54102', bezeichnung: NAME.MFB, einheiten: 9 },
    { code: '54405', bezeichnung: 'Ergotherapeutische temporäre Schiene', einheiten: 1 },
  ];
  assert.deepEqual(beide(fall('SB1', { heilmittelItems: items, anzahl: 10 })).befunde, ['HEILMITTEL_FEHLER']);
});

test('Server-Eingabe: alle Felder aus Verordnung, Arzt und Patient', () => {
  const rezept = {
    heilmittel_items: [{ code: '54102', einheiten: 10 }], ergaenzendes_heilmittel: 'Wärme',
    anzahl_ergaenzend: 4, leitsymptomatik: '1000', pat_leitsymptomatik: 'x', therapiebereich: 'ergotherapie',
    rezept_typ: 'standard', is_blanko: false, is_lhb_bvb: true, heilmittel_position: '54102',
  };
  const e = rezeptEingabe(rezept, { ausstellungsdatum: '2026-12-01' }, '1980-05-05');
  assert.deepEqual(e.heilmittel_items, rezept.heilmittel_items);
  assert.equal(e.ergaenzendes_heilmittel, 'Wärme');
  assert.equal(e.ergaenzend_einheiten, 4);
  assert.equal(e.leitsymptomatik, '1000');
  assert.equal(e.pat_leitsymptomatik, 'x');
  assert.equal(e.therapie_bereich, 'ergotherapie');
  assert.equal(e.rezept_typ, 'standard');
  assert.equal(e.patient_geburtsdatum, '1980-05-05');
  assert.equal(e.ausstellungsdatum, '2026-12-01');
  const server = lies('api-backend/server.js');
  assert.equal(server.split('rezeptEingabe(rezept, arzt,').length - 1, 2, 'Anlegen und Ändern');
});

test('Gespeicherte Zeile bringt Geburtsdatum, Blanko und ergänzende Position mit', () => {
  const vo = voAusGespeicherterVerordnung({
    therapie_bereich: 'ergotherapie', diagnosegruppe: 'EN1', is_blanko: true, ergaenzend_position: '54301',
    leads: { geburtsdatum: '2015-01-01' },
  });
  assert.equal(vo.geburtsdatum, '2015-01-01');
  assert.equal(vo.blanko, true);
  assert.equal(vo.ergaenzendPosition, '54301');
});

// ── Korrektur aus dem Review E2 ─────────────────────────────────────────────

const FREQUENZ_HINWEIS = 'Frequenz fehlt: Es gilt 1-3 x wöchentlich laut Heilmittelkatalog. Bitte so vermerken.';

test('Frequenz fehlt: bei Ergo nur Hinweis mit Katalogspanne, sonst weiter Warnung', () => {
  for (const frequenz of ['', null]) {
    const e = beide(fall('EN3', { frequenz }));
    assert.deepEqual(e.befunde, []);
    assert.deepEqual(e.server.warnings, []);
    assert.deepEqual(e.server.hinweise.filter(h => h.code === 'PFLICHT_FREQUENZ').map(h => h.msg), [FREQUENZ_HINWEIS]);
    assert.deepEqual(
      e.browser.befunde.filter(b => b.code === 'PFLICHT_FREQUENZ').map(b => [b.schwere, b.text]),
      [['hinweis', FREQUENZ_HINWEIS]]);
  }
  for (const bereich of ['physiotherapy', 'logotherapy']) {
    const res = pruefeVerordnung(fall('WS', { bereich, frequenz: '' }), regelnFuerBereich(bereich, []), { heute: '2026-12-02' });
    assert.equal(res.befunde.find(b => b.code === 'PFLICHT_FREQUENZ').schwere, 'warnung', bereich);
  }
});

test('Blanko Ergo ohne Fachbereich: DG mit Leitsymptomatik-Zusatz wird normalisiert (SB1/PS4 erlaubt, EN1 gesperrt)', () => {
  for (const diagnosegruppe of ['SB1-a', 'sb1 a', 'SB 1-A', ' ps4 - b ']) {
    const res = validateRezept({ diagnosegruppe, heilmittel_feld_text: 'BLANKOVERORDNUNG', ausstellungsdatum: '2026-12-01' });
    assert.equal(res.engine, 'blanko', diagnosegruppe);
    assert.equal(res.ok, true, `${diagnosegruppe}: ${JSON.stringify(res.blockers)}`);
  }
  const en1 = validateRezept({ diagnosegruppe: 'en1b', is_blanko: true, ausstellungsdatum: '2026-12-01' });
  assert.deepEqual(en1.blockers.map(b => b.code), ['BLANKO_DG_NICHT_ZUGELASSEN']);
});

const IMPORT_KOPF = 'Nachname;Vorname;Geburtsdatum;Versichertennummer;Krankenkasse_IK;Ausstellungsdatum;LANR;BSNR;Diagnosegruppe;ICD10;Leitsymptomatik;Heilmittel;Anzahl;Unterschrift;Frequenz\n';

/** Eine Ergo-Importzeile (SB2) mit der genannten Leitsymptomatik. */
function importiere(leitsymptomatik) {
  const csv = IMPORT_KOPF + `Muster;Erika;01.02.1950;A123456780;104212505;01.10.2026;123456601;987654321;SB2;M54.5;${leitsymptomatik};X4102;10;ja;1-2x wöchentlich\n`;
  const e = pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], VO_SPALTEN), {
    bereich: 'ergo', heute: '2026-10-20', katalog: ERGO_POSITIONS_2026, vorhandeneVo: new Set(),
    patienten: [{ id: 'p1', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780' }],
  });
  const zeile = e.zeilen[0];
  assert.deepEqual(zeile.fehler, [], leitsymptomatik);
  return { zeile, gespeichert: voRumpf(zeile.verordnung, '2026-10-20').parsed.rezept.leitsymptomatik };
}

test('Ergo-Import: mehrere Buchstaben werden wie aus der Maske gespeichert (abcd-Kästchen)', () => {
  for (const [roh, code] of [
    ['a', '1000'], ['b)', '0100'], ['a, b', '1100'], ['ab', '1100'], ['a+c', '1010'], ['a und b', '1100'],
    ['SB2 a/b', '1100'], ['0110', '0110'], ['a, d', '1001'],
  ]) {
    const r = importiere(roh);
    assert.equal(r.gespeichert, code, roh);
    assert.equal(r.zeile.istEntwurf, false, `${roh}: ${r.zeile.entwurfGrund}`);
  }
});

test('Ergo-Import: d/x ohne Freitext wird gespeichert, bleibt aber Entwurf mit passendem Text', () => {
  for (const roh of ['d', 'x', 'X)']) {
    const r = importiere(roh);
    assert.equal(r.gespeichert, '0001', roh);
    assert.equal(r.zeile.istEntwurf, true, roh);
    assert.match(r.zeile.entwurfGrund, /Feld d.*ohne Text/);
  }
  const freitext = importiere('Greifen fällt schwer');
  assert.equal(freitext.gespeichert, null);
  assert.match(freitext.zeile.entwurfGrund, /Leitsymptomatik fehlt.*Eine neue Arztunterschrift ist nicht nötig/);
});

test('Schiene und Analyse zählen nicht zu den vorrangigen Einheiten', () => {
  for (const [code, bezeichnung] of [['54405', 'Temporäre Schiene'], ['54002', 'Funktionsanalyse']]) {
    const items = [{ code: '54102', bezeichnung: NAME.MFB, einheiten: 10 }, { code, bezeichnung, einheiten: 1 }];
    const e = beide(fall('SB1', { heilmittelItems: items, anzahl: 10, ergaenzendesHeilmittel: 'Wärme', ergaenzendEinheiten: 11 }));
    assert.ok(e.befunde.includes('HM_ERGAENZEND_ZU_VIEL'), bezeichnung);
  }
});

test('Orientierende Menge: kein Hinweis bei LHB/BVB, sonst schon', () => {
  const hat = vo => beide(vo).hinweise.some(t => /Orientierende/.test(t));
  assert.equal(hat(fall('EN1', { icd: 'G20.2', anzahl: 36, lhbKreuz: true })), false);
  assert.equal(hat(fall('EN1', { icd: 'G23.2', ausstellungsdatum: '2027-01-04' })), false);
  assert.equal(hat(fall('EN1', { icd: 'G23.2' })), true);   // vor dem 01.01.2027 noch kein LHB
  assert.equal(hat(fall('SB1', { icd: 'G20.2' })), true);   // Gruppe passt nicht zur Liste
});

test('Höchstens drei vorrangige Heilmittel: Sperre kommt aus pruefeHeilmittelItems, nicht aus dem Motor', () => {
  const items = ['54102', '54103', '54104', '54105'].map(code => ({ code, bezeichnung: code, einheiten: 2 }));
  assert.ok(beide(fall('EN1', { heilmittelItems: items, anzahl: 8 })).befunde.includes('HEILMITTEL_FEHLER'));
});

test('Thermotherapie nur neben motorisch-funktioneller oder sensomotorisch-perzeptiver Behandlung (§ 40 HeilM-RL)', () => {
  const thermo = { ergaenzendesHeilmittel: 'Thermische Anwendung', ergaenzendEinheiten: 10 };
  const hlt = { heilmittel: NAME.HLT, heilmittelPosition: CODE.HLT };
  const e = beide(fall('EN1', { ...hlt, ...thermo }));
  assert.deepEqual(e.befunde, ['HM_ERGAENZEND_OHNE_MFB_SPB']);
  assert.match(e.server.warnings[0].msg, /Arztpraxis.*ändern/);
  for (const art of ['MFB', 'SPB']) {
    assert.deepEqual(beide(fall('EN1', { heilmittel: NAME[art], heilmittelPosition: CODE[art], ...thermo })).befunde, [], art);
  }
  const items = [{ code: '54104', bezeichnung: NAME.HLT, einheiten: 5 }, { code: '54102', bezeichnung: NAME.MFB, einheiten: 5 }];
  assert.deepEqual(beide(fall('EN1', { heilmittelItems: items, ...thermo })).befunde, []);
  // Nicht erkannte Zeile: keine Behauptung, was fehlt.
  assert.deepEqual(beide(fall('EN1', { heilmittel: 'Sonstiges', heilmittelPosition: '', ...thermo })).befunde, []);
});

test('Temporäre Schiene nur zur motorisch-funktionellen oder sensomotorisch-perzeptiven Behandlung', () => {
  const mit = (code, bezeichnung) => [{ code, bezeichnung, einheiten: 5 }, { code: '54405', bezeichnung: 'Temporäre Schiene', einheiten: 1 }];
  // In den Heilmittelzeilen wird sie seit E7 abgelehnt; im Bereich „Schienen“ prüft pruefeSchienenEingabe() dieselbe Bindung.
  assert.deepEqual(beide(fall('SB1', { heilmittelItems: mit('54102', NAME.MFB) })).befunde, ['HEILMITTEL_FEHLER']);
  const schiene = { art: 'lagerung', koerperteil: 'Hand', seite: 'links', material: 'Thermoplast', minuten: 30, betrag_cent: null, abgegeben_am: null, vorgang: 'neu' };
  const pruefe = (code) => pruefeSchienenEingabe([schiene], { therapie_bereich: 'ergo', heilmittel_items: [{ code, einheiten: 5 }] }).ok;
  assert.deepEqual([pruefe('54102'), pruefe('54103'), pruefe('54105')], [true, true, false]);
  assert.deepEqual(beide(fall('PS2', { heilmittelItems: mit('54105', NAME.PFB) })).befunde, ['HEILMITTEL_FEHLER', 'HM_ERGAENZEND_OHNE_MFB_SPB']);
});

test('LHB/BVB-Liste im Browser = Server, bisherige und künftige Fassung', () => {
  const codes = [...Object.keys(heilmittelCatalog.lhb_bvb), ...Object.keys(heilmittelCatalog.lhb_bvb_kuenftig.eintraege)];
  const kern = e => e && [e.diagnosegruppen, e.hinweis ?? null, e.second_icd ?? null, e.second_icds ?? null];
  for (const icd of codes) {
    for (const tag of ['', '2026-12-31', '2027-01-01', '2027-01-01T10:00:00']) {
      assert.deepEqual(kern(lhbEintrag(LHB_LISTE, icd, tag)), kern(lookupLhbBvb(icd, tag)), `${icd} ${tag}`);
    }
  }
  // Steht ein Code in beiden, gewinnt ab dem Stichtag die künftige Fassung.
  const beides = { lhb_bvb: { 'X00.0': 'alt' }, lhb_bvb_kuenftig: { gueltig_ab: '2027-01-01', eintraege: { 'X00.0': 'neu' } } };
  assert.equal(lhbEintrag(beides, 'X00.0', '2026-12-31'), 'alt');
  assert.equal(lhbEintrag(beides, 'X00.0', ''), 'alt');
  assert.equal(lhbEintrag(beides, 'X00.0', '2027-01-01'), 'neu');
});

// Gesamttest 30.12.2026: Die am Termin gewählten Heilmittel einer Blankoverordnung galten als unbekannte Nummern.
test('Blankoverordnung: Nummern nach § 125a sind bekannt, bei einer normalen Verordnung nicht', () => {
  const codes = ERGO_125A_POSITIONS_2026.filter(p => p.heilmittel || p.hpnr === '54341').map(p => p.hpnr);
  assert.ok(codes.length > 20);
  for (const code of codes) {
    const maske = (/** @type {boolean} */ blanko) => pruefeVerordnung(fall('SB1', { blanko, anzahl: 6, heilmittelPosition: code }), ERGO_REGELN, { heute: '2026-12-01' }).befunde.filter(b => b.code === 'HM_POSITION_UNGUELTIG').length;
    const server = (/** @type {boolean} */ blanko) => validateRezept(serverEingabe(fall('SB1', { blanko, anzahl: 6, heilmittelPosition: code }))).warnings.filter(b => b.code === 'HM_POSITION_UNGUELTIG').length;
    assert.deepEqual([maske(true), server(true), maske(false), server(false)], [0, 0, 1, 1], code);
  }
});

// Rebase-Prüfung 24.12.2026: Bei Privat, Selbstzahler und BG fiel die falsche Position mit den Kassenregeln weg.
// Die Maske blendet dort die Diagnosegruppe aus, die Prüfung darf also nicht an ihr hängen.
test('Position, die es in der Ergotherapie nicht gibt: bei jeder Verordnungsart Entwurf, Maske und Server gleich', () => {
  const befund = liste => liste.filter(b => b.code === 'HM_POSITION_UNGUELTIG').map(b => b.msg || b.text);
  for (const rezeptart of ['privat', 'selbstzahler', 'bg', 'kassen']) {
    for (const [dg, blanko] of [['SB1', false], ['', false], ['', true]]) {
      const pruefe = ueber => {
        const vo = fall('SB1', { rezeptart, diagnosegruppe: dg, blanko, anzahl: 6, ...ueber });
        const validation = pruefungNachArt(validateRezept(serverEingabe(vo)), { rezeptart, anzahl: 6 });
        return { stand: entwurfStand({ validation }), server: befund(validation.warnings),
          maske: befund(pruefeVerordnung(vo, ERGO_REGELN, { heute: '2026-12-01' }).befunde) };
      };
      const name = `${rezeptart} ${dg || 'ohne Diagnosegruppe'}${blanko ? ' blanko' : ''}`;
      const zweite = [{ code: '54102', bezeichnung: NAME.MFB, einheiten: 3 }, { code: '24102', bezeichnung: NAME.MFB, einheiten: 3 }];
      for (const ueber of [{ heilmittelPosition: '24102' }, { heilmittelItems: zweite }]) {
        const falsch = pruefe(ueber);
        assert.equal(falsch.stand.entwurf, true, name);
        assert.ok(falsch.stand.gruende.some(g => /^Position 24102 gibt es in der Ergotherapie nicht/.test(g)), name);
        assert.equal(falsch.server.length, 1, name);
        assert.deepEqual(falsch.maske, falsch.server, name);
      }
      for (const heilmittelPosition of ['54102', 'X4102']) {
        const richtig = pruefe({ heilmittelPosition });
        assert.deepEqual([richtig.server, richtig.maske], [[], []], `${name} ${heilmittelPosition}`);
        if (rezeptart !== 'kassen') assert.deepEqual(richtig.stand, { entwurf: false, gruende: [] }, `${name} ${heilmittelPosition}`);
      }
    }
  }
});

test('Physio, Podologie und Logopädie melden durch die Positionsprüfung nichts Neues', () => {
  for (const [bereich, dg, position] of [['physio', 'WS', '20501'], ['physio', '', 'X0501'], ['podologie', 'DF', '78010'], ['stimme', 'ST1', '33103'],
    ['stimme', '', 'X3103'], ['physio', '', '54102'], ['', '', '24102']]) {
    for (const rezeptart of ['privat', 'selbstzahler', 'bg', 'kassen']) {
      const vo = fall('SB1', { bereich, rezeptart, diagnosegruppe: dg, heilmittelPosition: position, anzahl: 6 });
      const roh = validateRezept(serverEingabe(vo));
      const maske = pruefeVerordnung(vo, regelnFuerBereich(bereich, []), { heute: '2026-12-01' }).befunde;
      assert.ok(![...roh.warnings, ...maske].some(b => b.code === 'HM_POSITION_UNGUELTIG'), `${bereich} ${dg} ${position}`);
    }
  }
});

test('jeder Auswahlwert der Frequenzliste ist lesbar; bei einer Spanne zählt der höchste Wert (HeilM-RL § 7 Abs. 6 S. 4)', () => {
  const block = lies('dashboard.js').match(/const FREQUENZ_OPTIONS = \[([\s\S]*?)\n\];/)?.[1] || '';
  const werte = [...block.matchAll(/items: \[([^\]]*)\]/g)].flatMap(m => [...m[1].matchAll(/'([^']+)'/g)].map(w => w[1]));
  const SOLL_WOCHE = {
    '1x pro Woche': 1, '2x pro Woche': 2, '3x pro Woche': 3, '4x pro Woche': 4, '5x pro Woche': 5,
    '1–2x pro Woche': 2, '1–3x pro Woche': 3, '2–3x pro Woche': 3, '3–4x pro Woche': 4, '4–5x pro Woche': 5,
    'Täglich': 5, '2x täglich': 10,
    '1x alle 2 Wochen': 1 / 2, '1x alle 3 Wochen': 1 / 3, '1x alle 4 Wochen': 1 / 4, '1x alle 4–6 Wochen': 1 / 4,
    '1x alle 6 Wochen': 1 / 6, '1x alle 8 Wochen': 1 / 8, 'Flex (1–8 Wochen)': 1,
  };
  for (const lese of [hoechsteFrequenzProWoche, serverFrequenz]) {
    assert.deepEqual(Object.fromEntries(werte.map(w => [w, lese(w)])), SOLL_WOCHE);
    for (const t of ['Flex', 'Flex (nach Bedarf)', 'Flex (0–8 Wochen)', 'nicht 2x täglich']) assert.equal(lese(t), null, t);
  }
});

test('Server und Maske lesen jeden Frequenztext gleich und kommen zur selben Grenze', () => {
  const texte = ['', ' ', 'täglich', 'Täglich', 'werktäglich', '1x täglich', '2x täglich', '1–2x täglich', 'täglich 2x', '2x tgl.', 'täglich (Mo–Fr)', 'täglich, 5x pro Woche',
    'täglich 2x pro Woche', 'nicht täglich', 'mehrmals täglich', '14-tägig', '1x 14-tägig', '14-täglich', 'alle 14 Tage', 'alle 2 Wochen', '2x alle 2 Wochen', 'alle zwei Wochen',
    'jede 2. Woche', '1x alle 4–6 Wochen', '1x monatlich', 'monatlich', '2x im Monat', 'wöchentlich', 'wöchentlich 2x', '1x pro Woche', '1-2x wöchentl.', '2×/Woche', '2x/W', '2x wtl.',
    '1x, ggf. 2x wöchentlich', '1x pro Woche, alle 2 Wochen', '6x pro Woche', 'Flex (1–8 Wochen)', 'Flex', 'nach Bedarf', '1-2', 'für 12 Wochen',
    '1,5x', '1.5x', '0,5x', '1,5x pro Woche', '1.5x pro Woche', '0,5x pro Woche', '2,5-3x pro Woche', '1/2x pro Woche', '1.-3x pro Woche',
    '2x wö', '2x/Wo.', '3 x/Wo.', '1x in 2 Wochen', 'an 3 Tagen pro Woche', '3 Tage pro Woche', '1x'.repeat(5000), '1'.repeat(10000), ' '.repeat(10000), '1-'.repeat(5000)];
  for (const frequenz of texte) {
    assert.equal(hoechsteFrequenzProWoche(frequenz), serverFrequenz(frequenz), frequenz);
    for (const anzahl of [6, 10, 11, 12, 13, 24, 25, 36, 37, 60, 61, 121]) {
      const vo = fall('EN1', { icd: 'G20.2', frequenz, anzahl, lhbKreuz: true });
      const server = validateRezept(serverEingabe(vo)).warnings.find(w => w.code === 'OVER_12_WEEKS_HEURISTIC');
      const maske = pruefeVerordnung(vo, ERGO_REGELN, { heute: '2026-12-02' }).befunde.find(b => b.code === 'LHB_UEBER_12_WOCHEN');
      assert.equal(maske?.text, server && `LHB/BVB: ${server.msg}`, `${frequenz} ${anzahl}`);
      if (server) assert.deepEqual([server.art, maske.schwere], ['klaerung', 'warnung'], `${frequenz} ${anzahl}`);
    }
  }
});

test('„Flex (1–8 Wochen)“ bei LHB/BVB: 12 Einheiten in 12 Wochen, nie unter der Regelhöchstmenge', () => {
  const hinweis = { frequency_hint: '1–3x wöchentlich' };
  assert.equal(lhbGrenze('EN1', { ...hinweis, hoechstmenge: 10 }, 'Flex (1–8 Wochen)', 1).max, 12);
  assert.equal(lhbGrenze('PS2', { ...hinweis, hoechstmenge: 20 }, 'Flex (1–8 Wochen)', 1).max, 20);
  for (const [anzahl, zuViel] of [[12, false], [13, true]]) {
    const vo = fall('EN1', { icd: 'G80.0', frequenz: 'Flex (1–8 Wochen)', anzahl });
    const server = validateRezept(serverEingabe(vo)).warnings.find(w => w.code === 'OVER_12_WEEKS_HEURISTIC');
    const maske = pruefeVerordnung(vo, ERGO_REGELN, { heute: '2026-12-01' }).befunde.find(b => b.code === 'LHB_UEBER_12_WOCHEN');
    assert.deepEqual([!!server, !!maske], [zuViel, zuViel], String(anzahl));
    if (zuViel) assert.deepEqual([server.heuristic_max, !!server.nur_hinweis, maske.schwere], [12, false, 'warnung']);
  }
});
