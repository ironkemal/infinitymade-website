// E9c: Abrechnung der Ergo-Blankoverordnung (Vertrag § 125a, § 9 und Anlagen 1 bis 3), über den echten Weg in die Kassendatei.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDtaFile } from '../dta/builder.js';
import { preflight } from '../dta/preflight.js';
import { betraegeDerKassendatei, ermittleZuzahlungSoll } from '../zuzahlung/verordnung-soll.js';
import { teileLeistungen } from './physio-leistungszeilen.js';

process.env.SUPABASE_URL ||= 'https://synthetic.supabase.local';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-service-role-key';
const { mapPrescriptionToDtaShape } = await import('../api/abrechnung.routes.js');

const L = (/** @type {number} */ heilmittel_index, /** @type {number} */ intervalle, vor_nachbereitung = false) => ({ heilmittel_index, intervalle, vor_nachbereitung });
const termin = (/** @type {string} */ tag, /** @type {any} */ leistungen, hausbesuch = false, uhr = '09') => ({ id: `s-${tag}-${uhr}`, session_number: 1, status: 'done', done_at: `${tag}T${uhr}:00:00Z`,
  heilmittel_index: 0, ergaenzend_erbracht: false, gruppe_teilnehmer: null, leistungen, bookings: { hausbesuch } });
const rx = (/** @type {any} */ mehr = {}) => ({
  id: '50000000-0000-4000-8000-000000000901', owner_id: 'o1', patient_id: 'p1', therapie_bereich: 'ergo', rezeptart: 'kassen', is_blanko: true, is_lhb_bvb: false, status: 'completed',
  ausstellungsdatum: '2026-09-28', behandlungsbeginn: '2026-10-05', diagnosegruppe: 'SB1', leitsymptomatik: 'a', icd10: 'M18.1', frequenz: '2x wöchentlich', heilmittel: 'BLANKOVERORDNUNG',
  heilmittel_position: null, heilmittel_items: [{ code: '54142' }, { code: '54341' }, { code: '54147' }], anzahl_einheiten: null, hausbesuch: false, hausbesuch_ort: null,
  entlassmanagement: false, krankenkasse_ik: '104212505', kostentraeger_ik: '104212505', doctor_lanr: '123456601', doctor_bsnr: '123456700', befreiungen: [], unterbrechungen: [], schienen: [],
  leads: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1960-05-10', versichertennummer: 'A123456780', versichertenstatus: '10000', street: 'Musterweg 1', plz: '53721', city: 'Siegburg', patientennummer: 101 },
  aerzte: { arzt_name: 'Dr. Test', lanr: '123456601', bsnr: '123456700' },
  prescription_sessions: [termin('2026-10-05', [L(0, 3, true), L(1, 0)]), termin('2026-11-20', [L(0, 3, true)])], ...mehr });
const mappe = (/** @type {any} */ r) => mapPrescriptionToDtaShape(r, r.leads, r.aerzte, null, 'ergotherapie');
const zeilen = (/** @type {any} */ r) => mappe(r).sessions.map((/** @type {any} */ s) => [s.datumLeistung, s.positionsnummer, s.anzahl, s.einzelbetrag, s.zuzahlungProPos]);
const code = (/** @type {any} */ r) => { try { mappe(r); return null; } catch (e) { return /** @type {any} */ (e).code; } };

test('SB1: zwei Heilmittel, 46 Tage Pause ohne Grund; Kassendatei Feld für Feld wie die Handrechnung', () => {
  // 05.10.: 3 Intervalle + Vor- und Nachbereitung = 4 × 19,76; Thermo 1 × 8,86. 20.11.: 4 × 19,76.
  // Brutto 8 × 19,76 + 8,86 = 166,94. Zuzahlung 8 × 1,98 + 0,89 + 10 = 26,73. Netto 140,21.
  assert.deepEqual(zeilen(rx()), [['2026-10-05', '54142', 4, 19.76, 1.98], ['2026-10-05', '54341', 1, 8.86, 0.89], ['2026-11-20', '54142', 4, 19.76, 1.98]]);
  const eingabe = /** @type {any} */ ({ absender: { ik: '801234561', name: 'Praxis Ergo Test' }, empfaenger: { ik: '104212505', name: 'AOK Test' },
    rechnung: { sammelRechnungsnummer: 'ERGO-2026-009', datum: '2026-12-01', datennummer: 1, rechnungsart: '1' }, vkz: '01', prescriptions: [mappe(rx())] });
  for (const tp5Version of ['21', '22']) {
    const pre = preflight({ ...eingabe, tp5Version });
    assert.equal(pre.ok, true, JSON.stringify(pre.errors));
    const d = buildDtaFile({ ...eingabe, tp5Version, transfernummer: 1 });
    assert.match(d.content, /EHE\+26:00502\+54142\+4,00\+19,76\+20261005/);
    assert.match(d.content, /EHE\+26:00502\+54341\+1,00\+8,86\+20261005/);
    const zhe = String(d.content.match(/ZHE\+[^']*/)?.[0]);
    assert.ok(zhe.split('+').includes('05'), zhe);
    assert.deepEqual([d.totals.brutto, d.totals.gesZuzahlung, d.totals.netto], [166.94, 26.73, 140.21]);
  }
  const v = mappe(rx()).verordnung;
  assert.deepEqual([v.verordnungsart, v.therapiefrequenz], ['05', '0']);
  assert.deepEqual(betraegeDerKassendatei({ rx: rx(), sector: 'ergotherapie', heute: '2026-12-01' }).datei, { brutto: 166.94, zuzahlung: 26.73 });
});

test('PS3 rote Phase: voller Preis, die Kasse zieht selbst ab', () => {
  // 16 Termine × 13 Intervalle = 208 (rot ab 201): 208 × 19,76 = 4.110,08
  const sitzungen = Array.from({ length: 16 }, (_, i) => termin(new Date(Date.UTC(2026, 9, 5 + 3 * i)).toISOString().slice(0, 10), [L(0, 12, true)]));
  const r = rx({ diagnosegruppe: 'PS3', icd10: 'F20.0', heilmittel_items: [{ code: '54145' }], prescription_sessions: sitzungen });
  assert.ok(mappe(r).sessions.every((/** @type {any} */ s) => s.anzahl === 13 && s.einzelbetrag === 19.76));
  assert.equal(betraegeDerKassendatei({ rx: r, sector: 'ergotherapie', heute: '2026-12-20' }).datei?.brutto, 4110.08);
});

test('Hausbesuch nur, wenn verordnet, einmal je Tag und mit den Pauschalen aus § 125a', () => {
  const s = [termin('2026-10-05', [L(0, 3, true)], true), termin('2026-10-05', [L(0, 2)], true, '13')];
  assert.deepEqual(zeilen(rx({ prescription_sessions: s })), [['2026-10-05', '54142', 6, 19.76, 1.98]]);
  assert.deepEqual(zeilen(rx({ prescription_sessions: s, hausbesuch: true, hausbesuch_ort: 'haeuslich' })).at(-1), ['2026-10-05', '59973', 1, 28.69, 2.87]);
  assert.deepEqual(zeilen(rx({ prescription_sessions: s, hausbesuch: true, hausbesuch_ort: 'soziale_einrichtung' })).at(-1), ['2026-10-05', '59974', 1, 18.71, 1.87]);
  assert.equal(code(rx({ prescription_sessions: s, hausbesuch: true })), 'HAUSBESUCH_ORT_FEHLT');
});

test('Befreit: keine Zuzahlung, voller Betrag', () => {
  const r = rx({ befreiungen: [{ jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' }] });
  assert.deepEqual(betraegeDerKassendatei({ rx: r, sector: 'ergotherapie', heute: '2026-12-01' }).datei, { brutto: 166.94, zuzahlung: 0 });
});

test('Hält an: Behandlung läuft noch, Minuten fehlen, mehr als zwei Beratungstermine', () => {
  assert.equal(code(rx({ status: 'in_therapy' })), 'ERGO_BLANKO_NICHT_BEENDET');
  assert.match(String(betraegeDerKassendatei({ rx: rx({ status: 'confirmed' }), sector: 'ergotherapie' }).dateiGrund), /Behandlung beenden/);
  for (const leistungen of [null, [], undefined]) assert.equal(code(rx({ prescription_sessions: [termin('2026-10-05', leistungen)] })), 'ERGO_BLANKO_LEISTUNGEN_FEHLEN');
  assert.equal(code(rx({ prescription_sessions: ['05', '06', '07'].map((t) => termin(`2026-10-${t}`, [L(2, 2, true)])) })), 'ERGO_BLANKO_LEISTUNGEN_FEHLEN');
});

test('16 Wochen: Tag 112 zählt, Tag 113 steht nicht in der Kassendatei', () => {
  // 28.09.2026 + 112 Tage = 18.01.2027
  const r = rx({ prescription_sessions: [termin('2027-01-18', [L(0, 2)]), termin('2027-01-19', [L(0, 2)])], behandlungsbeginn: '2027-01-18' });
  assert.deepEqual(zeilen(r).map((/** @type {any} */ z) => z[0]), ['2027-01-18']);
  const { nicht } = teileLeistungen(r, r.prescription_sessions, 'ergo');
  assert.equal(nicht.length, 1);
  assert.equal(nicht[0].sperre?.grund, 'blankoende');
  assert.match(mappe(r).sperrHinweis, /galt 16 Wochen, bis zum 18\.01\.2027/);
});

const analyse = (/** @type {string} */ tag, status = 'done') => [{ id: 'd1', art: 'analyse', status, done_at: status === 'done' ? `${tag}T09:00:00Z` : null }];

test('E6b: Analyse 54003 einmal bei Therapiebeginn, mit Zuzahlung, auch in der Kassendatei', () => {
  // 166,94 + 49,65 = 216,59; Zuzahlung 26,73 + 4,97 = 31,70
  const r = rx({ diagnostik: analyse('2026-10-05') });
  assert.deepEqual(zeilen(r).at(-1), ['2026-10-05', '54003', 1, 49.65, 4.97]);
  assert.deepEqual(betraegeDerKassendatei({ rx: r, sector: 'ergotherapie', heute: '2026-12-01' }).datei, { brutto: 216.59, zuzahlung: 31.7 });
  const pre = preflight(/** @type {any} */ ({ absender: { ik: '801234561', name: 'P' }, empfaenger: { ik: '104212505', name: 'K' }, rechnung: { sammelRechnungsnummer: 'E-1', datum: '2026-12-01', datennummer: 1, rechnungsart: '1' }, vkz: '01', prescriptions: [mappe(r)], tp5Version: '21' }));
  assert.equal(pre.ok, true, JSON.stringify(pre.errors));
  // vorgemerkt oder privat: keine Zeile
  assert.equal(zeilen(rx({ diagnostik: analyse('2026-10-05', 'planned') })).length, 3);
  assert.equal(teileLeistungen(rx({ rezeptart: 'privat', heilmittel_position: '54142', heilmittel_items: null, diagnostik: analyse('2026-10-05') }), [], 'ergo').zeilen.length, 0);
  // nach Therapiebeginn hält die Datei an
  assert.equal(code(rx({ diagnostik: analyse('2026-11-20') })), 'ERGO_ANALYSE_NICHT_BEI_BEGINN');
});

test('E6b: Analyse 54002 nach § 125 zählt nicht als Einheit und nicht zur Höchstmenge', () => {
  const s = (/** @type {string} */ t) => ({ ...termin(t, null), leistungen: null });
  const r = rx({ is_blanko: false, diagnosegruppe: 'SB1', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_items: [{ code: 'X4102', bezeichnung: 'Motorisch-funktionelle Behandlung', einheiten: 2 }], heilmittel_position: 'X4102', anzahl_einheiten: 2,
    prescription_sessions: [s('2026-10-05'), s('2026-10-12')], diagnostik: analyse('2026-10-05') });
  const { zeilen: z, nicht } = teileLeistungen(r, r.prescription_sessions, 'ergo');
  assert.deepEqual(z.map((x) => [x.code, x.anzahl, x.art]), [['X4102', 1, 'vorrangig'], ['X4102', 1, 'vorrangig'], ['X4002', 1, 'analyse']]);
  assert.equal(nicht.length, 0);
  assert.deepEqual(zeilen(r).at(-1), ['2026-10-05', '54002', 1, 43.16, 4.32]);
});

test('E6b: Mehraufwand 59972 nur mit Beratung vor Ort und ohne verordneten Hausbesuch, einmal je Tag', () => {
  const vorOrt = [termin('2026-10-05', [L(2, 2, true)], true), termin('2026-10-05', [L(2, 2)], true, '13')];
  assert.deepEqual(zeilen(rx({ prescription_sessions: vorOrt })), [['2026-10-05', '54147', 5, 19.76, 1.98], ['2026-10-05', '59972', 1, 28.69, 2.87]]);
  assert.deepEqual(zeilen(rx({ prescription_sessions: vorOrt, hausbesuch: true, hausbesuch_ort: 'haeuslich' })).at(-1), ['2026-10-05', '59973', 1, 28.69, 2.87]);
  assert.equal(zeilen(rx({ prescription_sessions: [termin('2026-10-05', [L(2, 2)])] })).length, 1);
});

test('E6b: Position und Zahl der Anwesenden müssen zusammenpassen', () => {
  const r = (/** @type {string} */ c, /** @type {number | null} */ n) => rx({ heilmittel_items: [{ code: c }], prescription_sessions: [{ ...termin('2026-10-05', [L(0, 2)]), gruppe_teilnehmer: n }] });
  for (const [c, n] of /** @type {Array<[string, number | null]>} */ ([['54142', 1], ['54245', 2], ['54249', 3], ['54249', 6], ['54249', null]])) assert.equal(code(r(c, n)), null, `${c} mit ${n}`);
  for (const [c, n] of /** @type {Array<[string, number]>} */ ([['54142', 3], ['54249', 2], ['54249', 1], ['54245', 1], ['54249', 7]])) assert.equal(code(r(c, n)), 'ERGO_BLANKO_FORM_PASST_NICHT', `${c} mit ${n}`);
});

/** Leere Nebentabellen. */
const sb = /** @type {any} */ ({ from: () => { /** @type {any} */ const k = new Proxy({}, { get: (_, n) => n === 'then' ? (/** @type {any} */ ok) => Promise.resolve({ data: [], error: null }).then(ok) : () => k }); return k; } });
const soll = async (/** @type {any} */ r, heute = '2026-10-10') => (await ermittleZuzahlungSoll({ supabase: sb, rx: r, tenantId: 'o1', sector: 'ergotherapie', heute })).soll;

test('Soll: bis zum Ende der Behandlung nach Therapieplan, danach nach dem Erbrachten', async () => {
  const therapieplan = { termine: 10, frequenz: '2x wöchentlich', analyse: false, zeilen: [{ heilmittel_index: 0, termine: 10, intervalle_je_termin: 3 }] };
  const laufend = rx({ status: 'in_therapy', therapieplan, prescription_sessions: [termin('2026-10-05', [L(0, 3, true)])] });
  assert.equal(await soll(laufend), 89.20);                                             // 40 × 1,98 + 10
  assert.equal(await soll({ ...laufend, prescription_sessions: [] }), 89.20);
  assert.equal(await soll({ ...laufend, status: 'completed' }), 17.92);                 // 4 × 1,98 + 10
  assert.equal(await soll({ ...laufend, therapieplan: null }), 17.92);                  // ohne Plan nur Erbrachtes
  assert.equal(await soll({ ...laufend, therapieplan: { ...therapieplan, analyse: true } }), 94.17);   // + 4,97 für die geplante Analyse
  assert.equal(await soll({ ...laufend, diagnostik: analyse('2026-10-05') }), 94.17);                  // erbracht, obwohl nicht geplant
  assert.equal(await soll({ ...laufend, therapieplan: { ...therapieplan, analyse: true }, diagnostik: analyse('2026-10-05') }), 94.17);
  assert.equal(await soll(laufend, '2027-01-19'), 17.92);                               // nach 16 Wochen kommt nichts mehr hinzu
  assert.equal(await soll({ ...laufend, hausbesuch: true, hausbesuch_ort: 'haeuslich' }), 117.90);   // + 10 × 2,87
});
