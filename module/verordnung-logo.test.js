/**
 * Logopädie-Regeln: Browser = Server = geprüfte Datenquelle, dazu Mengendeckel, Pause und Fristen in der Oberfläche.
 * Fachliche Grundlage: HeilM-RL Teil III, § 7 (6), § 15; Vertrag nach § 125 Abs. 1 SGB V Logopädie, §§ 6 und 7.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { validateRezept } from '../api-backend/ai/validators/validate.js';
import { icdFuerListe } from '../api-backend/ai/validators/catalog.js';
import { rezeptEingabe } from '../api-backend/ai/validators/rezept-eingabe.js';
import { BLANKO_LOGO_MELDUNG } from '../api-backend/ai/validators/katalogRules.js';
import { itemsMitDeckel, mengenDeckel } from '../api-backend/lib/mengendeckel.js';
import { mengenStand, pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich, BEREICHE } from './verordnung-regeln.js';
import { LOGO_KATALOG } from './verordnung-regeln-logo.js';
import { mengenKnopfHtml, mountKlaerung, nichtAbrechenbarSaetze, zweiteVerordnungSaetze } from './verordnung-klaerung.js';
import { serverBetraegeUebernehmen } from './abrechnung-auswahl.js';
import { zuzahlungFuerRezept } from './zuzahlung-rechnen.js';
import { erbrachteEinheiten } from './zuzahlung-korrektur.js';
import { aufZulaessigeMenge, istGedeckelt, planbareSitzungen, terminZielToplam } from './sitzung-abgleich.js';
import { beginnFrist, fristHinweise, gueltigBis, PAUSE_GRUND_TEXT } from './verordnung-gueltigkeit.js';
import { checkPrescriptionCompliance, istHarterRiegel } from './abrechnung-freigabe.js';
import { fristenAuswerten, umsatzRetterAufbereiten } from './ueberblick-listen.js';
import { pruefeFrequenz } from './frequenz-pruefung.js';

const lies = (/** @type {string} */ pfad) => readFileSync(new URL(`../${pfad}`, import.meta.url), 'utf8');
/** Zweite Lesung der HeilM-RL Teil III (amtliche PDF des G-BA), unabhängig vom Generator: Höchstmenge, Kästchen. */
const SOLL = /** @type {Record<string, [number, string]>} */ ({
  ST1: [10, 'abc'], ST2: [10, 'abc'], ST3: [10, 'a'], ST4: [10, 'a'], SP1: [10, 'abc'], SP2: [10, 'ab'], SP3: [10, 'abc'],
  SP4: [20, 'a'], SP5: [20, 'abc'], SP6: [20, 'abc'], RE1: [10, 'ab'], RE2: [10, 'abc'], SF: [10, 'abc'], SC: [10, 'abc'],
});
const REGELN = regelnFuerBereich('logopaedie', Object.entries(SOLL).map(([code, [hoechstmenge]]) => ({ code, hoechstmenge })));

/** @param {string} dg @param {any} [ueber] */
const fall = (dg, ueber = {}) => ({
  bereich: 'stimme', diagnosegruppe: dg, leitsymptomatik: 'a', leitsymptomatikFreitext: '', diagnosetext: '',
  heilmittel: 'Sprech- und Sprachtherapie 45 Min.', heilmittelPosition: '33103', heilmittelItems: null,
  ergaenzendesHeilmittel: '', ergaenzendEinheiten: null, ergaenzendPosition: '', anzahl: SOLL[dg][0], frequenz: '1x wöchentlich',
  icd: 'Z99.9', ausstellungsdatum: '2026-12-01', behandlungsbeginn: '', geburtsdatum: '1980-05-05',
  versichertennummer: 'A123456780', kasseIk: '101575519', arztLanr: '123456601', arztBsnr: '987654321',
  rezeptart: 'kassen', blanko: false, lhbKreuz: false, ...ueber,
});
const GLEICH = /** @type {Record<string, string>} */ ({
  OVER_HOECHSTMENGE: 'UEBER_HOECHSTMENGE', LHB_BVB_ALTER: 'UEBER_HOECHSTMENGE', OVER_12_WEEKS_HEURISTIC: 'LHB_UEBER_12_WOCHEN',
});
const VERGLICHEN = /^(HM_|LS_|BLANKO_|UEBER_|LHB_(UEBER|KREUZ)|DG_MISMATCH_LHB)/;

/** Derselbe Fall durch beide Prüfungen; die Klärungen müssen gleich sein. @param {any} vo */
function beide(vo) {
  const server = validateRezept(rezeptEingabe({
    icd10: vo.icd, diagnosegruppe: vo.diagnosegruppe, therapiebereich: vo.bereich, leitsymptomatik: vo.leitsymptomatik,
    pat_leitsymptomatik: vo.leitsymptomatikFreitext, heilmittel: vo.heilmittel, heilmittel_position: vo.heilmittelPosition,
    heilmittel_items: vo.heilmittelItems, ergaenzendes_heilmittel: vo.ergaenzendesHeilmittel, ergaenzend_einheiten: vo.ergaenzendEinheiten, anzahl_einheiten: vo.anzahl, is_blanko: vo.blanko, is_lhb_bvb: vo.lhbKreuz, frequenz: vo.frequenz,
  }, { ausstellungsdatum: vo.ausstellungsdatum }, vo.geburtsdatum));
  const browser = pruefeVerordnung(vo, REGELN, { heute: '2026-12-02' });
  const codes = (/** @type {any[]} */ liste) => [...new Set(liste.map((b) => GLEICH[b.code] || b.code).filter((c) => VERGLICHEN.test(c)))].sort();
  const klaeren = codes(browser.befunde.filter((/** @type {any} */ b) => b.schwere !== 'hinweis'));
  assert.deepEqual(klaeren, codes([...server.blockers, ...server.warnings]), `Browser ≠ Server bei ${JSON.stringify(vo)}`);
  return { klaeren, browser, server };
}

/** Text der Leitsymptomatik-Meldung vom Server. @param {string} dg @param {string} leitsymptomatik */
const lsText = (dg, leitsymptomatik) => beide(fall(dg, { leitsymptomatik })).server.warnings.find((/** @type {any} */ w) => w.code.startsWith('LS_')).msg;

test('Daten: 14 Gruppen in Quelle, Datenbank-Migration, Server und Browser gleich', () => {
  const server = JSON.parse(lies('api-backend/ai/validators/diagnosegruppen.json')).logo;
  const quelle = JSON.parse(lies('tools/daten-seiten/daten/diagnosegruppen-geprueft.json')).gruppen
    .filter((/** @type {any} */ g) => g.bereich === 'logo');
  const sql = lies('api-backend/db/migrations/0122_diagnosegruppen_heilm_rl_bereinigen.sql');
  const codes = Object.keys(SOLL).sort();
  assert.deepEqual(Object.keys(LOGO_KATALOG).sort(), codes);
  assert.deepEqual(quelle.map((/** @type {any} */ g) => g.code).sort(), codes);
  assert.deepEqual(LOGO_KATALOG, server);
  for (const [code, [max, ls]] of Object.entries(SOLL)) {
    const k = /** @type {any} */ (LOGO_KATALOG)[code];
    assert.equal(k.hoechstmenge, max, code);
    assert.equal(Object.keys(k.leitsymptomatik).join(''), ls, code);
    assert.match(sql, new RegExp(`\\('${code}',\\s+${max}\\)`), `${code}: Migration 0122`);
  }
  assert.match(BEREICHE.logopaedie.quelle, /Teil III\b/);
});

for (const [dg, [max, ls]] of Object.entries(SOLL)) {
  test(`${dg}: Höchstmenge frei, eine mehr zur Klärung; fremdes und fehlendes Kästchen`, () => {
    for (const leitsymptomatik of ls) assert.deepEqual(beide(fall(dg, { leitsymptomatik })).klaeren, [], leitsymptomatik);
    assert.deepEqual(beide(fall(dg, { anzahl: max - 1 })).klaeren, []);
    assert.deepEqual(beide(fall(dg, { anzahl: max + 1 })).klaeren, ['UEBER_HOECHSTMENGE']);
    assert.deepEqual(beide(fall(dg, { leitsymptomatik: 'c' })).klaeren, ls.includes('c') ? [] : ['LS_UNBEKANNT']);
    assert.deepEqual(beide(fall(dg, { leitsymptomatik: '' })).klaeren, ['LS_FEHLT']);
    for (const leitsymptomatik of ls.includes('c') ? [''] : ['', 'c']) assert.match(lsText(dg, leitsymptomatik), /Eine neue Arztunterschrift ist nicht nötig/);
    assert.deepEqual(beide(fall(dg, { leitsymptomatik: '', leitsymptomatikFreitext: 'spricht im Störschall undeutlich' })).klaeren, []);
  });
}

test('Fall 01 bis 09 · Heilmittelzeilen: Browser und Server klären dasselbe mit demselben Text', () => {
  const zeile = (/** @type {string} */ code, /** @type {any} */ einheiten = 5, bezeichnung = '') => ({ code, bezeichnung, einheiten });
  const gruppe = zeile('X3222', 4), einzel = zeile('X3103', 6);
  const faelle = /** @type {[string, any, string[]][]} */ ([
    ['SP5', { heilmittelItems: [zeile('X3102'), zeile('X3103')] }, []],
    ['SP5', { heilmittelItems: [einzel, gruppe, zeile('X3104')] }, []],
    ['SP5', { heilmittelItems: [zeile('X3102'), zeile('X3103'), zeile('X3104'), gruppe] }, ['HM_ZU_VIELE']],
    ['SP5', { heilmittelItems: [zeile('X3102'), zeile('X3103', null)] }, ['HM_MENGE_FEHLT']],
    ['SP5', { ergaenzendesHeilmittel: 'Eis', ergaenzendEinheiten: 10 }, ['HM_ERGAENZEND_NICHT_ZULAESSIG']],
    ['SP5', { heilmittelPosition: '', heilmittel: 'Gruppentherapie' }, ['HM_ZEIT_FEHLT']],
    ['SP5', { heilmittelPosition: '', heilmittel: 'Stimmtherapie 20 Min' }, ['HM_ZEIT_UNGUELTIG']],
    ['SP5', { heilmittelItems: [{ ...zeile('X3102', 20), minuten_angenommen: true }] }, []],
    ['SC', { heilmittelItems: [einzel, gruppe] }, ['HM_GRUPPE_NICHT_MOEGLICH']],
    ['SF', { heilmittelPosition: '33220', heilmittel: 'Gruppentherapie' }, ['HM_GRUPPE_NICHT_MOEGLICH']],
  ]);
  for (const [dg, ueber, soll] of faelle) {
    const { klaeren, browser, server } = beide(fall(dg, ueber));
    assert.deepEqual(klaeren, soll, JSON.stringify(ueber));
    assert.deepEqual(server.blockers, [], 'nie eine Absage beim Speichern');
    for (const code of soll) {
      assert.equal(browser.befunde.find((/** @type {any} */ b) => b.code === code).text, server.warnings.find((/** @type {any} */ w) => w.code === code).msg);
    }
  }
});

test('Blanko wird auf beiden Seiten mit dem Weg zur richtigen Verordnung abgelehnt', () => {
  const { browser, server } = beide(fall('SP5', { blanko: true }));
  assert.equal(server.blockers[0].msg, BLANKO_LOGO_MELDUNG);
  assert.equal(browser.befunde.find((/** @type {any} */ b) => b.code === 'BLANKO_NICHT_VERFUEGBAR').text, BLANKO_LOGO_MELDUNG);
});

test('langfristiger Bedarf: 12 Wochen nach Frequenz, Kreuz fehlt, Kreuz ohne Diagnose', () => {
  const lhb = { icd: 'I69.3', lhbKreuz: true, frequenz: '2x wöchentlich', ausstellungsdatum: '2026-11-20' };
  assert.deepEqual(beide(fall('SP5', { ...lhb, anzahl: 24 })).klaeren, []);
  assert.deepEqual(beide(fall('SP5', { ...lhb, anzahl: 60 })).klaeren, ['LHB_UEBER_12_WOCHEN']);
  assert.deepEqual(beide(fall('SP5', { ...lhb, anzahl: 13, frequenz: '1x wöchentlich' })).klaeren, ['LHB_UEBER_12_WOCHEN']);
  assert.deepEqual(beide(fall('SP5', { ...lhb, anzahl: 24, lhbKreuz: false })).klaeren, ['LHB_KREUZ_FEHLT']);
  assert.deepEqual(beide(fall('SP5', { ...lhb, anzahl: 21, icd: 'Z99.9' })).klaeren, ['UEBER_HOECHSTMENGE']);
});

test('gespeicherte Verordnung: Kreuz und Entlassung kommen in der Prüfung an', () => {
  const vo = voAusGespeicherterVerordnung({ therapie_bereich: 'stimme', is_lhb_bvb: false, entlassmanagement: true, entlassungsdatum: '2026-12-01' });
  assert.equal(vo.lhbKreuz, false);
  assert.equal(vo.entlassungsdatum, '2026-12-01');
});

// ── Planung ────────────────────────────────────────────────────────────────

const VO = { id: 'rx', therapie_bereich: 'stimme', rezeptart: 'kassen', diagnosegruppe: 'SP1', icd10: 'F80.0', frequenz: '1x wöchentlich',
  heilmittel: 'Sprachtherapie', heilmittel_position: '33103', anzahl_einheiten: 14, ausstellungsdatum: '2026-05-04' };
const mitDeckel = () => ({ ...VO, heilmittel_items: itemsMitDeckel(VO, 'stimme') || [] });

test('SP1 mit 14 Einheiten: zehn planbar, elfte nicht; gespeichert bleibt 14', () => {
  const rx = mitDeckel();
  assert.equal(rx.heilmittel_items[0].einheiten, 14);
  assert.equal(istGedeckelt(rx), true);
  assert.equal(terminZielToplam(rx), 10);
  const alt = Array.from({ length: 14 }, (_, i) => ({ id: `s${i + 1}`, session_number: i + 1, status: 'planned', booking_id: null }));
  assert.equal(planbareSitzungen(rx, alt).length, 10);
  const gebucht = alt.map((s, i) => (i < 10 ? { ...s, booking_id: `b${i}` } : s));
  assert.equal(planbareSitzungen(rx, gebucht).filter((s) => !s.booking_id).length, 0, 'elfter Termin');
  const ueber = alt.map((s, i) => (i < 12 ? { ...s, booking_id: `b${i}` } : s));
  assert.equal(planbareSitzungen(rx, ueber).length, 12, 'Gebuchtes verschwindet nie');
});

test('ohne Deckelfeld (Physio, Ergo, Podologie) bleibt die Planung unverändert', () => {
  const rx = { ...VO, therapie_bereich: 'ergo', heilmittel_items: null };
  const s = Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, session_number: i + 1, status: 'planned' }));
  assert.equal(planbareSitzungen(rx, s), s);
  assert.equal(terminZielToplam(rx), 14);
});

// ── Pause ──────────────────────────────────────────────────────────────────

const sitzung = (/** @type {string} */ tag) => ({ status: 'done', done_at: `${tag}T09:00:00Z` });
const pausen = (/** @type {string} */ bereich, /** @type {string} */ bis) => checkPrescriptionCompliance(
  { therapie_bereich: bereich, prescription_sessions: [sitzung('2026-08-03'), sitzung(bis)] }, null);

test('Pause vor der Abrechnung: 14 Tage frei, 15 Tage bei Logo Warnung, sonst Riegel', () => {
  assert.equal(pausen('stimme', '2026-08-17').has14DayGap, false);
  assert.equal(pausen('stimme', '2026-08-18').has14DayGap, true);
  assert.equal(istHarterRiegel(pausen('stimme', '2026-08-18')), false);
  assert.equal(istHarterRiegel(pausen('stimme', '2026-09-14')), false, 'sechs Wochen Ferien');
  for (const b of ['physio', 'ergo', '']) assert.equal(istHarterRiegel(pausen(b, '2026-08-18')), true, b);
});

test('Pause: Browser und Kassenprüfung sagen dasselbe', () => {
  const server = lies('api-backend/billing/dta/preflight.js').replace(/'\s*\+\s*'/g, '').replace(/`\s*\+\s*'/g, '');
  for (const satz of PAUSE_GRUND_TEXT.split(/(?<=\.) /)) assert.ok(server.includes(satz), satz);
});

const frage = async (/** @type {string} */ bereich, /** @type {string} */ tag) => pruefeFrequenz(/** @type {any} */ ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ not: async () => ({
    data: [{ id: 's1', session_number: 1, booking_id: 'b1', bookings: { start_time: '2026-08-03T09:00:00Z', status: 'confirmed' } }] }) }) }) }) },
  rx: { id: 'rx', therapie_bereich: bereich, frequenz: '1x wöchentlich' }, neuesDatum: `${tag}T09:00:00Z`,
}));

test('Pause beim Termin: Logo nennt nur den Grund, Ergo unverändert', async () => {
  const logo = await frage('stimme', '2026-08-18');
  assert.match(String(logo.meldung), /Bitte den Grund \(Ferien, Krankheit oder Therapie\) in der Akte festhalten/);
  assert.doesNotMatch(String(logo.meldung), /verliert die Verordnung/);
  assert.match(String((await frage('ergo', '2026-08-18')).meldung), /verliert die Verordnung/);
});

test('Pause im Überblick: Logo ab Tag 15 gelb, am 14. Tag nur Vorwarnung, Physio unverändert rot ab Tag 14', () => {
  const eintrag = (/** @type {string} */ bereich, /** @type {string} */ heute) => umsatzRetterAufbereiten(
    [{ id: 'r', status: 'in_therapy', behandlungsbeginn: '2026-11-01', therapie_bereich: bereich, anzahl_einheiten: 10 }], [], [], heute)[0];
  assert.deepEqual([eintrag('stimme', '2026-11-15').schwere, eintrag('stimme', '2026-11-15').etikett], ['warning', 'Unterbrechung droht']);
  assert.deepEqual([eintrag('stimme', '2026-11-16').schwere, eintrag('stimme', '2026-11-16').etikett], ['warning', 'Unterbrechung >14 T.']);
  assert.deepEqual([eintrag('physio', '2026-11-15').schwere, eintrag('physio', '2026-11-15').etikett], ['danger', 'Unterbrechung >14 T.']);
});

// ── Fristen ────────────────────────────────────────────────────────────────

test('Beginnfrist: 28, dringlich 14, Logo nach Entlassung 7 Tage; andere Bereiche ohne Entlassfrist', () => {
  const rx = { therapie_bereich: 'stimme', ausstellungsdatum: '2026-12-01' };
  assert.deepEqual(beginnFrist(rx), { frist: '2026-12-29', tage: 28, nachEntlassung: false });
  assert.equal(beginnFrist({ ...rx, is_dringend: true }).frist, '2026-12-15');
  const entlassen = { ...rx, entlassmanagement: true, entlassungsdatum: '2026-12-03' };
  assert.deepEqual(beginnFrist(entlassen), { frist: '2026-12-10', tage: 7, nachEntlassung: true });
  assert.equal(beginnFrist({ ...entlassen, therapie_bereich: 'physio' }).frist, '2026-12-29');
  assert.equal(beginnFrist({ ...entlassen, entlassungsdatum: null }).frist, '2026-12-29');
});

test('Gültigkeit: 7 oder 9 Monate wie auf dem Server, 12 Tage nach Entlassung, sonst keine Aussage', () => {
  for (const anzahl of [10, 11, 20]) {
    const rx = { ...VO, anzahl_einheiten: anzahl, diagnosegruppe: 'SP5' };
    assert.equal(gueltigBis(rx), mengenDeckel(rx, 'stimme')?.gueltigBis, String(anzahl));
  }
  assert.equal(gueltigBis({ ...VO, anzahl_einheiten: 10 }), '2026-12-04');
  assert.equal(gueltigBis({ ...VO, entlassmanagement: true, entlassungsdatum: '2026-05-04' }), '2026-05-16');
  assert.equal(gueltigBis({ ...VO, therapie_bereich: 'physio' }), null);
});

test('Akte: Logo ohne 90-Tage- und Abrechnungsfrist, dafür das Ende der Gültigkeit', () => {
  const rx = { ...VO, status: 'in_therapy', anzahl_einheiten: 10, behandlungsbeginn: '2026-05-10' };
  const am = (/** @type {string} */ tag, /** @type {any} */ mehr = {}) => fristHinweise({ ...rx, ...mehr }, new Date(`${tag}T08:00:00Z`)).map((h) => h.msg);
  assert.deepEqual(am('2026-09-01'), []);
  assert.deepEqual(am('2026-11-20'), ['Nur noch bis 04.12.2026 gültig. Behandlungen danach sind nicht mit der Kasse abrechenbar.']);
  assert.match(am('2026-12-05')[0], /Gültig bis 04\.12\.2026\. Spätere Behandlungen .* frühere schon/);
  assert.match(am('2026-09-01', { therapie_bereich: 'ergo' })[0], /Therapie-Frist abgelaufen/);
  assert.match(am('2026-05-08', { behandlungsbeginn: null, entlassmanagement: true, entlassungsdatum: '2026-05-04' })[0], /noch 3 Tage \(7 Tage nach Entlassung\)/);
});

test('Überblick: Entlassfrist und Ende der Gültigkeit statt 274 Tage', () => {
  const offen = { ...VO, status: 'confirmed', entlassmanagement: true, entlassungsdatum: '2026-05-04' };
  assert.deepEqual(fristenAuswerten([offen], '2026-05-08').map((f) => [f.stichtagIso, f.artLabel, f.kategorie]), [['2026-05-11', '7 Tage nach Entlassung', 'bald']]);
  const laeuft = { ...VO, anzahl_einheiten: 10, status: 'in_therapy', behandlungsbeginn: '2026-05-10' };
  const [f] = fristenAuswerten([laeuft], '2026-12-10');
  assert.deepEqual([f.stichtagIso, f.artLabel, f.schwere, f.kategorie], ['2026-12-04', 'Gültigkeit der Verordnung', 'warning', 'abrechnung']);
});

// ── Klärung „Höchstens X abrechnen“ ─────────────────────────────────────────────────────────────────────────────

const esc = (/** @type {unknown} */ s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const mengenklaerung = { code: 'OVER_HOECHSTMENGE', msg: 'Von 14 …', art: 'klaerung' };
/** Gespeicherter Logo-Entwurf mit offener Mengenklärung. @param {any} [ueber] */
const entwurf = (ueber = {}) => ({
  id: 'rx1', patient_id: 'p1', therapie_bereich: 'stimme', status: 'parsed', rezeptart: 'kassen', diagnosegruppe: 'SP1', icd10: 'R47.8',
  frequenz: '1x wöchentlich', anzahl_einheiten: 14, ausstellungsdatum: '2026-12-01', warnings: [mengenklaerung],
  heilmittel_items: [{ code: '33103', einheiten: 14, einheiten_zulaessig: 10 }], prescription_sessions: [], ...ueber,
});

test('Knopf nennt die zulässige Menge und erscheint nur bei offener Mengenklärung der Logopädie', () => {
  assert.match(mengenKnopfHtml(entwurf(), esc), /<button type="submit"[^>]*>Höchstens 10 abrechnen<\/button>/);
  assert.match(mengenKnopfHtml(entwurf(), esc), /Arztpraxis informiert am \(freiwillig\)/);
  assert.match(mengenKnopfHtml(entwurf({ heilmittel_items: null }), esc), />Nur die zulässige Menge abrechnen</, 'alter Entwurf ohne Deckelfeld');
  for (const [name, ueber] of /** @type {[string, any][]} */ ([
    ['bestätigt', { warnings: [{ ...mengenklaerung, art: 'hinweis', bestaetigt: true }] }], ['kein Entwurf', { status: 'confirmed' }],
    ['abgerechnet', { belegnummer: 'B1' }], ['Kreuz fehlt', { warnings: [{ ...mengenklaerung, kreuz_fehlt: true }] }],
    ['verspäteter Beginn', { warnings: [{ code: 'START_AFTER_DEADLINE', art: 'klaerung' }] }],
    ['Physio', { therapie_bereich: 'physio' }], ['Ergo', { therapie_bereich: 'ergo' }], ['Podologie', { therapie_bereich: 'podo' }],
  ])) assert.equal(mengenKnopfHtml(entwurf(ueber), esc), '', name);
});

test('Nicht abrechenbares wird mit Zahl, Grund und Tagen genannt', () => {
  assert.deepEqual(nichtAbrechenbarSaetze([
    { done_at: '2026-12-10T09:00:00Z', einheiten: 1, grund: 'menge' }, { done_at: '2026-12-11T09:00:00Z', einheiten: 2, grund: 'menge' },
    { done_at: '2027-07-02T09:00:00Z', einheiten: 1, grund: 'gueltigkeit' },
  ]), ['3 erbrachte Einheiten sind nicht mit der Kasse abrechenbar, weil die zulässige Menge erreicht ist: 10.12.2026, 11.12.2026.',
    '1 erbrachte Einheit ist nicht mit der Kasse abrechenbar, weil die Verordnung nicht mehr gültig war: 02.07.2027.']);
  assert.deepEqual([nichtAbrechenbarSaetze(null), nichtAbrechenbarSaetze([])], [[], []]);
});

test('Vorschau der Abrechnung: Hinweis je Verordnung, ohne Überschreitung keiner', async () => {
  const z = (/** @type {string} */ id) => /** @type {any} */ ({ id, fachbereich: 'logo', positionBekannt: true, brutto: 0, zuzahlung: 0, soll: 0 });
  const zeilen = [z('a'), z('b')];
  await serverBetraegeUebernehmen(zeilen, async (id) => ({ brutto: 1, soll: 1, datei: { brutto: 100, zuzahlung: 20 },
    nicht_abrechenbar: id === 'a' ? [{ done_at: '2026-12-10T09:00:00Z', einheiten: 1, grund: 'menge' }] : [] }));
  assert.deepEqual(zeilen.map((x) => (x.hinweise || []).length), [1, 0]);
  assert.equal(zeilen[0].hinweise[0].art, 'warn');
});

test('Bestätigte Menge ist beim nächsten Speichern nichts mehr zum Klären, eine geänderte schon', () => {
  const vo = fall('SP1', { anzahl: 14 });
  const schwere = (/** @type {any} */ v) => pruefeVerordnung(v, REGELN, { heute: '2026-12-02' }).befunde.find((/** @type {any} */ b) => b.code === 'UEBER_HOECHSTMENGE')?.schwere;
  assert.equal(schwere(vo), 'warnung');
  assert.equal(schwere({ ...vo, mengeBestaetigt: true }), 'hinweis');
  const gespeichert = voAusGespeicherterVerordnung(entwurf({ warnings: [{ ...mengenklaerung, art: 'hinweis', bestaetigt: true }] }));
  assert.equal(gespeichert.mengeBestaetigt, true);
  assert.equal(voAusGespeicherterVerordnung(entwurf()).mengeBestaetigt, false);
  for (const ueber of [{ anzahl: 15 }, { frequenz: '2x wöchentlich' }, { diagnosegruppe: 'SP2' }, { icd: 'R47.0' }]) {
    assert.notEqual(mengenStand({ ...gespeichert, ...ueber }), mengenStand(gespeichert), JSON.stringify(ueber));
  }
  assert.equal(mengenStand({ ...gespeichert, anzahl: '14', diagnosegruppe: 'sp1 ' }), mengenStand(gespeichert), 'Schreibweise zählt nicht');
});

test('„Kostenerstattung“ im Kassenfeld: Hinweis auf Privatabrechnung, nur Logopädie und nur Kasse', () => {
  const codes = (/** @type {any} */ v, regeln = REGELN) => pruefeVerordnung(v, regeln, { heute: '2026-12-02' }).befunde.filter((/** @type {any} */ b) => b.code === 'KOSTENERSTATTUNG').map((/** @type {any} */ b) => b.schwere);
  assert.deepEqual(codes(fall('SP1', { kasse: 'AOK Rheinland Kostenerstattung' })), ['hinweis']);
  assert.deepEqual(codes(fall('SP1', { kasse: 'AOK Rheinland' })), []);
  assert.deepEqual(codes(fall('SP1', { kasse: 'Kostenerstattung', rezeptart: 'privat' })), []);
  assert.deepEqual(codes(fall('SP1', { kasse: 'Kostenerstattung', bereich: 'ergo' }), regelnFuerBereich('ergotherapie', [])), []);
});

test('Zweite laufende Verordnung derselben Gruppe: Hinweis mit Ausstellungstag, stationärer Aufenthalt nur als Text', () => {
  assert.deepEqual(zweiteVerordnungSaetze('SP1', []), []);
  const [satz] = zweiteVerordnungSaetze('SP1', [{ ausstellungsdatum: '2026-10-05' }]);
  assert.match(satz, /Diagnosegruppe SP1 \(ausgestellt am 05\.10\.2026\)/);
  assert.match(satz, /außer am Aufnahme- und Entlasstag/);
});

test('Zuzahlung im Browser: höchstens die zulässige Menge, ohne Deckel unverändert', () => {
  const sitzungen = Array.from({ length: 14 }, (_, i) => ({ status: 'done', done_at: `2026-12-${String(i + 1).padStart(2, '0')}T09:00:00Z`, heilmittel_index: 0 }));
  const rx = entwurf({ prescription_sessions: sitzungen });
  const position = { preis: 50, zuzahlung: null };
  assert.equal(zuzahlungFuerRezept(rx, position, { erbracht: 14 }).gesamt, 60, '10 × 5,00 € + 10 €');
  assert.equal(zuzahlungFuerRezept(rx, position, { erbracht: 3 }).gesamt, 25);
  assert.equal(zuzahlungFuerRezept(entwurf({ prescription_sessions: [] }), position).gesamt, 60, 'vor dem ersten Termin');
  assert.equal(erbrachteEinheiten(rx), 10, 'Vorbelegung der Korrektur');
  const frei = { ...rx, heilmittel_items: [{ code: '33103', einheiten: 14 }] };
  assert.equal(aufZulaessigeMenge(frei), frei);
  assert.equal(zuzahlungFuerRezept(frei, position, { erbracht: 14 }).gesamt, 80);
  assert.deepEqual(aufZulaessigeMenge(rx).prescription_sessions, sitzungen.slice(0, 10), 'die frühesten zählen');
});

/** Formular mit Knopf, Datum und Fehlerfeld ohne echten Browser. */
function formular(datum = '') {
  const teile = /** @type {any} */ ({ button: { disabled: false }, input: { value: datum }, '[data-menge-fehler]': { textContent: '', hidden: true } });
  /** @type {any} */ let klick;
  const form = { addEventListener: (/** @type {string} */ _e, /** @type {any} */ f) => { klick = f; }, querySelector: (/** @type {string} */ s) => teile[s] };
  const hinweise = { innerHTML: '' };
  const wurzel = /** @type {any} */ ({ querySelector: (/** @type {string} */ s) => (s === '[data-menge-bestaetigen]' ? form : hinweise) });
  return { wurzel, teile, hinweise, sende: () => klick({ preventDefault() {} }) };
}

/** @param {any[]} andere */
const datenbank = (andere = []) => {
  const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => Promise.resolve({ data: andere, error: null }).then(ok) });
  for (const m of ['select', 'eq', 'neq', 'order', 'insert', 'update', 'in', 'is']) q[m] = () => q;
  return { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) }, from: () => q };
};

test('Klick: Server antwortet mit Fehler, der Text steht am Knopf und der Knopf geht wieder', async (t) => {
  const f = formular('2026-12-03');
  /** @type {any[]} */ const anfragen = [];
  const alt = globalThis.fetch;
  t.after(() => { globalThis.fetch = alt; });
  globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o) => { anfragen.push([url, JSON.parse(o.body)]);
    return { ok: false, status: 409, json: async () => ({ error: 'Bitte neu laden.' }) }; });
  let geladen = 0;
  await mountKlaerung(f.wurzel, { supabase: datenbank(), apiBase: '/api', rx: entwurf({ updated_at: '2026-12-03T08:00:00Z' }), toast: () => {}, neuLaden: () => { geladen++; }, zeichne: (_t, x) => x });
  await f.sende();
  assert.deepEqual(anfragen, [['/api/rezept/rx1/menge-bestaetigen', { arzt_informiert_am: '2026-12-03', expected_updated_at: '2026-12-03T08:00:00Z' }]]);
  assert.match(f.teile['[data-menge-fehler]'].textContent, /Bitte neu laden/);
  assert.deepEqual([f.teile['[data-menge-fehler]'].hidden, f.teile.button.disabled, geladen], [false, false, 0]);
});

test('Hinweise nach dem Öffnen: zweite Verordnung nur Logopädie, abgeschlossene zählen nicht, veraltete Antwort schreibt nichts', async () => {
  const andere = [{ id: 'x', status: 'confirmed', ausstellungsdatum: '2026-10-05' }, { id: 'y', status: 'billed', ausstellungsdatum: '2026-01-05' },
    { id: 'z', status: 'confirmed', abrechnung_status: 'gesendet', ausstellungsdatum: '2026-01-05' }];
  const zeige = async (/** @type {any} */ rx, veraltet = false) => {
    const f = formular();
    await mountKlaerung(f.wurzel, { supabase: datenbank(andere), apiBase: '/api', rx, toast: () => {}, neuLaden: () => {}, zeichne: (_t, x) => x, veraltet: () => veraltet });
    return f.hinweise.innerHTML;
  };
  const text = await zeige(entwurf());
  assert.match(text, /05\.10\.2026/);
  assert.doesNotMatch(text, /05\.01\.2026/);
  assert.equal(await zeige(entwurf({ therapie_bereich: 'ergo' })), '');
  assert.equal(await zeige(entwurf(), true), '');
});

test('Fall 17 · ICD ohne Punkt: Maske und Server finden dieselbe Diagnoseliste', () => {
  const ueber = { anzahl: 24, frequenz: '1x wöchentlich', lhbKreuz: true };
  const ohne = beide(fall('SP1', { ...ueber, icd: 'C700' }));
  const mit = beide(fall('SP1', { ...ueber, icd: 'C70.0' }));
  assert.deepEqual(ohne.klaeren, mit.klaeren);
  assert.equal(ohne.klaeren.includes('UEBER_HOECHSTMENGE'), false, 'C70.0 steht auf der Diagnoseliste');
  assert.equal(beide(fall('SP1', { ...ueber, icd: 'Z99.9' })).klaeren.includes('UEBER_HOECHSTMENGE'), true);
});

test('Fall 17, 18 · „G“ für gesichert stört die Diagnoseliste nicht, Verdacht und Ausschluss belegen keinen Bedarf', () => {
  const ueber = { anzahl: 24, frequenz: '1x wöchentlich', lhbKreuz: true };
  const mengeOffen = (/** @type {string} */ icd, /** @type {any} */ mehr = {}) => beide(fall('SP1', { ...ueber, icd, ...mehr })).klaeren.includes('UEBER_HOECHSTMENGE');
  for (const icd of ['C700 G', 'C70.0 G', 'C70.0 G R']) assert.equal(mengeOffen(icd), false, icd);
  assert.equal(mengeOffen('F801 G', { geburtsdatum: '2018-05-05' }), false, 'Kind');
  assert.equal(mengeOffen('F801 G'), true, 'Erwachsene: Altersgrenze der Diagnoseliste');
  for (const zusatz of ['V', 'Z', 'A']) assert.equal(icdFuerListe(`C70.0 ${zusatz}`, 'SP1'), `C70.0 ${zusatz}`);
  assert.equal(icdFuerListe('C70.0 G', 'WS'), 'C70.0 G', 'andere Bereiche unverändert');
});

test('Fall 17 · „F801“ und „C70.0 G“: Gültigkeit und bestätigte Menge rechnen wie mit „F80.1“ und „C70.0“', () => {
  for (const [roh, sauber] of [['F801', 'F80.1'], ['C70.0 G R', 'C70.0']]) {
    const rx = (/** @type {string} */ icd10) => ({ therapie_bereich: 'stimme', diagnosegruppe: 'SP1', icd10, frequenz: '1x wöchentlich', anzahl_einheiten: 10,
      ausstellungsdatum: '2026-10-15', patient_geburtsdatum: '2018-05-01', leads: { geburtsdatum: '2018-05-01' } });
    assert.equal(gueltigBis(rx(roh)), '2027-07-15', roh);
    assert.equal(gueltigBis(rx(roh)), mengenDeckel(rx(roh), 'stimme')?.gueltigBis, roh);
    assert.equal(mengenStand({ diagnosegruppe: 'SP1', icd: roh }), mengenStand({ diagnosegruppe: 'SP1', icd: sauber }), roh);
    assert.notEqual(mengenStand({ diagnosegruppe: 'SP1', icd: roh }), mengenStand({ diagnosegruppe: 'SP1', icd: 'R47.0' }), roh);
  }
});

test('Fall 20 · ICD ohne Punkt außerhalb der Logopädie bleibt, wie er ist', () => {
  assert.equal(icdFuerListe('M545', 'WS'), 'M545');
  assert.equal(icdFuerListe('F801', 'PS1'), 'F801');
  assert.equal(icdFuerListe('F801 – Störung', 'SP1'), 'F80.1 – Störung');
  const codes = (/** @type {string} */ icd) => pruefeVerordnung({ ...fall('SP1'), bereich: 'physio', diagnosegruppe: 'WS', heilmittel: 'KG', heilmittelPosition: '20501', icd }, regelnFuerBereich('physiotherapy', [{ code: 'WS', hoechstmenge: 6 }]), { heute: '2026-12-02' }).befunde.map((/** @type {any} */ b) => b.code);
  assert.equal(codes('M545').includes('ICD_FEHLT'), true, 'Physio: ohne Punkt weiter nicht als Kode gelesen');
  assert.equal(codes('M54.5').includes('ICD_FEHLT'), false);
});

test('Fall 21 · Anlegen und Ändern nehmen dieselbe Abbildung rezeptEingabe()', () => {
  assert.equal(lies('api-backend/server.js').match(/rezeptEingabe\(rezept,/g)?.length, 2);
});
