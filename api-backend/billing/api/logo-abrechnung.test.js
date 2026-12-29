// Logopädie auf dem Weg zur Kasse: zulässige Menge, Ablauf, Pause, Beginn und Angaben, die nach der Einreichung nicht mehr zu heilen sind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preflight } from '../dta/preflight.js';
import { physioFixture as validInput } from '../dta/fixtures.js';
import { REGEL_SCHWERE } from '../dta/regel-schwere.js';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { betragFuerEinheiten } = await import('./zuzahlung.routes.js');
const { betraegeDerKassendatei } = await import('../zuzahlung/verordnung-soll.js');

const LEAD = { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000', patientennummer: 7 };
const plus = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
/** @param {string[]} tage @param {any} [mehr] */
const termine = (tage, mehr = {}) => tage.map((t, i) => ({ id: `s${i}`, status: 'done', done_at: `${t}T08:00:00Z`, session_number: i + 1, heilmittel_index: 0, ...mehr }));
/** @param {Record<string, any>} extra */
const rx = (extra) => ({ id: 'aaaaaaaa-0000-0000-0000-000000000001', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', ausstellungsdatum: '2026-08-03', icd10: 'R47.8',
  diagnosegruppe: 'SP1', frequenz: '2x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 10, zuzahlung_befreit: false, befreiungen: [], entlassmanagement: false,
  therapie_bereich: 'stimme', heilmittel_position: 'X3103', heilmittel: 'Sprachtherapie', prescription_sessions: termine(['2026-08-10']), ...extra });
/** @param {Record<string, any>} extra @param {any} [lead] @returns {any} */
const datei = (extra, lead = LEAD) => mapPrescriptionToDtaShape(rx(extra), lead, null, null, 'logopaedie');
const reihe = (/** @type {number} */ n, start = '2026-08-10', abstand = 3) => Array.from({ length: n }, (_, i) => plus(start, i * abstand));

test('SP1, 14 verordnet und 14 erbracht bei Höchstmenge 10: zehn in der Datei, auch mit Bestätigung', () => {
  for (const extra of [{}, { status: 'confirmed', heilmittel_items: [{ code: 'X3103', einheiten: 14, einheiten_zulaessig: 14 }] }]) {
    const d = datei({ anzahl_einheiten: 14, prescription_sessions: termine(reihe(14)), ...extra });
    assert.equal(d.sessions.length, 10);
    assert.equal(d.sessions[9].datumLeistung, reihe(14)[9]);
  }
});

test('LHB: SP5 mit 60 Einheiten bei 2x pro Woche → 24, 20 bei 1x pro Woche → 12', () => {
  const lhb = { diagnosegruppe: 'SP5', icd10: 'I69.3', is_lhb_bvb: true };
  assert.equal(datei({ ...lhb, anzahl_einheiten: 60, prescription_sessions: termine(reihe(30)) }).sessions.length, 24);
  assert.equal(datei({ ...lhb, anzahl_einheiten: 20, frequenz: '1x wöchentlich', prescription_sessions: termine(reihe(20, '2026-08-10', 7)) }).sessions.length, 12);
});

test('Nach sieben Monaten: der Termin am letzten Tag zählt, der danach nicht, Früheres bleibt in der Datei', () => {
  const tage = ['2026-08-10', '2027-03-03', '2027-03-04'];
  assert.deepEqual(datei({ prescription_sessions: termine(tage) }).sessions.map((/** @type {any} */ s) => s.datumLeistung), tage.slice(0, 2));
  assert.equal(datei({ anzahl_einheiten: 20, diagnosegruppe: 'SP5', icd10: 'I69.0', prescription_sessions: termine([...tage, '2027-05-03', '2027-05-04']) }).sessions.length, 4, 'über zehn Einheiten neun Monate');
});

test('Zuzahlung nur nach Tagen in der Datei: 18. Geburtstag erst nach Ablauf ändert nichts, Datei und Vorschau gleich', () => {
  const lead = { ...LEAD, geburtsdatum: '2009-03-04' };
  const kind = { prescription_sessions: termine(['2026-08-10', '2027-03-03', '2027-03-04']) };
  const d = datei(kind, lead);
  assert.equal(d.sessions.length, 2);
  const v = betraegeDerKassendatei({ rx: { ...rx(kind), leads: lead }, sector: 'logopaedie', heute: '2027-03-10' });
  assert.equal(v.dateiGrund, null);
  assert.equal(v.datei.zuzahlung, 0);
  // Gegenprobe: Liegt der Geburtstag vor dem letzten gültigen Tag, halten beide an.
  const vorher = { ...LEAD, geburtsdatum: '2009-03-03' };
  assert.throws(() => datei(kind, vorher), { code: 'ZUZAHLUNG_ALTERSWECHSEL_OFFEN' });
  assert.ok(betraegeDerKassendatei({ rx: { ...rx(kind), leads: vorher }, sector: 'logopaedie', heute: '2027-03-10' }).dateiGrund);
});

test('Beginn: Tag 28 frei, 29 hält an; dringlich 14 und 15; beide Wege stehen im Text', () => {
  const am = (/** @type {number} */ tag, is_dringend = false) => () => datei({ is_dringend, prescription_sessions: termine([plus('2026-08-03', tag)]) });
  assert.doesNotThrow(am(28));
  assert.throws(am(29), { status: 422, code: 'LOGO_BEGINN_FRIST', message: /Falsches Datum.*berichtigen, sonst braucht es eine neue Verordnung/ });
  assert.doesNotThrow(am(14, true));
  assert.throws(am(15, true), { status: 422, code: 'LOGO_BEGINN_FRIST' });
});

test('Angaben, die nach der Einreichung nicht mehr zu heilen sind, halten vorher an und nennen den Weg', () => {
  assert.throws(() => datei({}, { ...LEAD, geburtsdatum: null }), { code: 'LOGO_GEBURTSDATUM_FEHLT', message: /neue Verordnung/ });
  assert.throws(() => datei({ diagnosegruppe: '' }), { code: 'LOGO_DIAGNOSEGRUPPE', message: /fehlt.*Unterschrift und Datum/ });
  assert.throws(() => datei({ diagnosegruppe: 'EN2' }), { code: 'LOGO_DIAGNOSEGRUPPE', message: /EN2/ });
  assert.throws(() => datei({ icd10: '', diagnose_freitext: null }), { code: 'LOGO_DIAGNOSE_FEHLT' });
  assert.doesNotThrow(() => datei({ icd10: '', diagnose_freitext: 'Dysphasie' }));
  assert.throws(() => datei({ unterschrift_vorhanden: false }), { code: 'LOGO_ARZTUNTERSCHRIFT_FEHLT' });
  assert.throws(() => datei({ is_blanko: true }), { status: 422, code: 'LOGO_BLANKO', message: /keinen Blankovertrag/ });
});

test('Heilbare Angaben halten die Logo-Prüfung nicht an, andere Bereiche prüft sie nicht', () => {
  assert.doesNotThrow(() => datei({ leitsymptomatik: null, frequenz: null }));
  // Später Beginn hält nur die Logopädie an; die Ergotherapie weist in der Auswahlliste darauf hin (ergo-pflichtangaben.test.js).
  assert.doesNotThrow(() => mapPrescriptionToDtaShape(rx({ therapie_bereich: 'ergo', heilmittel_position: 'X4102', diagnosegruppe: 'SB1', prescription_sessions: termine(['2026-09-20']) }), LEAD, null, null, 'ergotherapie'));
});

test('ST3 mit zwei Terminen am selben Tag: beide in der Datei, keine Beanstandung', () => {
  const d = datei({ diagnosegruppe: 'ST3', icd10: 'R49.1', prescription_sessions: [...termine(['2026-08-10']), { ...termine(['2026-08-10'])[0], id: 's9', session_number: 2 }] });
  assert.equal(d.sessions.length, 2);
  const i = structuredClone(validInput);
  i.prescriptions[0].tarif.abrechnungscode = '23';
  i.prescriptions[0].sessions[1].datumLeistung = i.prescriptions[0].sessions[0].datumLeistung;
  assert.equal(preflight(i).errors.some((/** @type {any} */ e) => e.code === 'S:01013'), false);
});

test('Pause: 14 Tage still, 15 Tage bei Logo Warnung (Datei entsteht), Physio, Ergo und Podologie wie bisher', () => {
  const pruefe = (/** @type {string} */ code, /** @type {string} */ letzter, /** @type {any[]} */ unterbrechungen = []) => {
    const i = structuredClone(validInput);
    i.prescriptions[0].tarif.abrechnungscode = code;
    i.prescriptions[0].verordnung.unterbrechungen = unterbrechungen;
    i.prescriptions[0].sessions[5].datumLeistung = letzter;
    const r = preflight(i);
    const hat = (/** @type {any[]} */ l) => l.some((e) => e.code === 'S:01010');
    return [hat(r.errors), hat(r.warnings)];
  };
  const vorletzter = validInput.prescriptions[0].sessions[4].datumLeistung;
  for (const logo of ['23', '24', '25']) {
    assert.deepEqual(pruefe(logo, plus(vorletzter, 14)), [false, false], logo);
    assert.deepEqual(pruefe(logo, plus(vorletzter, 15)), [false, true], logo);
    const grund = { von: vorletzter, bis: plus(vorletzter, 15), grund: 'K', dokumentiert: true };
    assert.deepEqual(pruefe(logo, plus(vorletzter, 15), [grund]), [false, false], `${logo}: Grund festgehalten`);
    assert.deepEqual(pruefe(logo, plus(vorletzter, 15), [{ ...grund, dokumentiert: false }]), [false, true], logo);
  }
  for (const andere of ['21', '22', '26']) assert.deepEqual(pruefe(andere, plus(vorletzter, 15)), [true, false], andere);
  assert.deepEqual(pruefe('71', plus(vorletzter, 15)), [false, false]);
  assert.deepEqual(pruefe('71', plus(vorletzter, 85)), [true, false]);
  assert.equal(REGEL_SCHWERE['S:01010'].schwere, 'beides');
});

test('Zuzahlungskorrektur: über der zulässigen Menge gibt es keinen Betrag', () => {
  const betrag = (/** @type {number} */ einheiten) => betragFuerEinheiten({ rx: rx({ anzahl_einheiten: 14, prescription_sessions: termine(reihe(14)) }), lead: LEAD, sector: 'logopaedie', einheiten, heute: '2026-12-20' });
  assert.doesNotThrow(() => betrag(10));
  assert.throws(() => betrag(11), { status: 422, code: 'MEHR_ALS_ZULAESSIG' });
});

test('Zuzahlungskorrektur nach Ablauf: nur rechtzeitig erbrachte Einheiten, vorher zählt auch die geplante', () => {
  const vo = rx({ prescription_sessions: termine(['2026-08-10', '2026-08-20', '2027-03-03', '2027-03-04']) });
  const betrag = (/** @type {number} */ einheiten, /** @type {string} */ heute) => betragFuerEinheiten({ rx: vo, lead: LEAD, sector: 'logopaedie', einheiten, heute }).betrag;
  assert.equal(betrag(3, '2027-03-04'), 32.83, '3 × 7,61 € + 10 €');
  assert.throws(() => betrag(4, '2027-03-04'), { status: 422, code: 'MEHR_ALS_ZULAESSIG', message: /höchstens 3 / });
  assert.doesNotThrow(() => betrag(4, '2027-03-03'));
});

test('Zuzahlungskorrektur mit Doppelbehandlung: nach Ablauf zählen Einheiten, nicht Termine', () => {
  const vo = rx({ doppelbehandlung: true, prescription_sessions: termine(['2026-08-10', '2026-08-12', '2026-08-14']) });
  const betrag = (/** @type {number} */ einheiten) => betragFuerEinheiten({ rx: vo, lead: LEAD, sector: 'logopaedie', einheiten, heute: '2027-03-10' }).betrag;
  assert.equal(betrag(6), 55.66, '6 × 7,61 € + 10 €');
  assert.throws(() => betrag(7), { status: 422, code: 'MEHR_ALS_ZULAESSIG', message: /höchstens 6 / });
});

test('Zuzahlungskorrektur mit zwei gekürzten Zeilen: je Zeile der Preis der zulässigen Menge, wie die Kassendatei', () => {
  const heilmittel_items = [{ code: 'X3102', einheiten: 6 }, { code: 'X3104', einheiten: 5 }];
  const tage = reihe(11);
  const vo = rx({ anzahl_einheiten: 11, heilmittel_items, prescription_sessions: termine(tage).map((s, i) => ({ ...s, heilmittel_index: i < 6 ? 0 : 1 })) });
  const kasse = betraegeDerKassendatei({ rx: { ...vo, leads: LEAD }, sector: 'logopaedie', heute: '2026-12-20' }).datei.zuzahlung;
  const betrag = (/** @type {any[]} */ prescription_sessions) => betragFuerEinheiten({ rx: { ...vo, prescription_sessions }, lead: LEAD, sector: 'logopaedie', einheiten: 10, heute: '2026-12-20' }).betrag;
  assert.equal(betrag(vo.prescription_sessions), kasse, 'alles erbracht');
  assert.equal(betrag([]), kasse, 'nichts erbracht, gleiche Preise');
});

test('Wer Beträge oder Dateien rechnet, lädt alle Felder für den Deckel', () => {
  const lies = (/** @type {string} */ p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const felder = ['diagnosegruppe', 'icd10', 'icd10_2', 'frequenz', 'is_lhb_bvb', 'is_blanko', 'ausstellungsdatum', 'heilmittel_items', 'rezeptart', 'entlassmanagement', 'doppelbehandlung'];
  const abschnitte = [
    lies('./zuzahlung.routes.js').match(/id, owner_id, patient_id, business_id[\s\S]*?SOLL_SITZUNGSFELDER/)?.[0] || '', lies('../../lib/mengen-klaerung.js').match(/RX_FELDER =[\s\S]*?;/)?.[0] || '',
    ...[...lies('./abrechnung.routes.js').matchAll(/id, owner_id, patient_id, arzt_id[\s\S]*?prescription_sessions \(/g)].map((m) => m[0]).filter((t) => /unterschrift_vorhanden/.test(t)),
    lies('../zuzahlung/verordnung-soll.js').match(/SOLL_FELDER =[\s\S]*?;/)?.[0] || '', lies('./extern-abgerechnet.routes.js').match(/FELDER =[\s\S]*?;/)?.[0] || '',
  ];
  assert.equal(abschnitte.length, 6);
  for (const t of abschnitte) for (const f of felder) assert.match(t, new RegExp(`\\b${f}\\b`), `${f} fehlt in ${t.slice(0, 80)}`);
});
