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
  // Gegenprobe (S2b, Fall 23, 25): Geburtstag vor dem letzten gültigen Tag — ohne Kreuz rechnet der Tag danach, mit Kreuz halten beide an.
  const vorher = { ...LEAD, geburtsdatum: '2009-03-03' };
  assert.equal(datei(kind, vorher).verordnung.zuzahlungskennzeichen, '5');
  const kreuz = { ...kind, zuzahlung_befreit: true };
  // Ausstellung 2026, Termine 2027, Kreuz ohne Ausweis: schon der Jahreswechsel hält an (plan-gkv302 17.1).
  assert.throws(() => datei(kreuz, vorher), { code: 'BEFREIUNGSNACHWEIS_FEHLT' });
  assert.ok(betraegeDerKassendatei({ rx: { ...rx(kreuz), leads: vorher }, sector: 'logopaedie', heute: '2027-03-10' }).dateiGrund);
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
  assert.doesNotThrow(() => mapPrescriptionToDtaShape(rx({ therapie_bereich: 'ergo', heilmittel_position: 'X4102', diagnosegruppe: '', prescription_sessions: termine(['2026-09-20']) }), LEAD, null, null, 'ergotherapie'));
});

test('ST3 mit zwei Terminen am selben Tag: beide in der Datei, keine Beanstandung', () => {
  const d = datei({ diagnosegruppe: 'ST3', icd10: 'R49.1', prescription_sessions: [...termine(['2026-08-10']), { ...termine(['2026-08-10'])[0], id: 's9', session_number: 2 }] });
  // S2b, Fall 18: gleiche Position am selben Tag steht in einem EHE mit Anzahl 2.
  assert.deepEqual(d.sessions.map((/** @type {any} */ s) => s.anzahl), [2]);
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

// ── Mehrere Behandlungszeiten auf einer Verordnung (S3) ─────────────────────

/** Je Tag eine Sitzung mit Zeile. @param {[string, number][]} liste */
const jeZeile = (liste) => liste.map(([tag, zeile], i) => ({ id: `s${i}`, status: 'done', done_at: `${tag}T08:00:00Z`, session_number: i + 1, heilmittel_index: zeile }));
const zeilen = (/** @type {[string | null, number | null, any?][]} */ ...z) => z.map(([code, einheiten, mehr]) => ({ code, einheiten, doppelbehandlung: false, ...mehr }));
const positionen = (/** @type {any} */ d) => d.sessions.reduce((/** @type {Record<string, number>} */ s, /** @type {any} */ e) => ({ ...s, [e.positionsnummer]: (s[e.positionsnummer] || 0) + e.anzahl }), {});

test('Fall 07, 08: 8 × 45 und 4 × 30 Minuten bei SP1 → 7 und 3 in der Datei, jede Zeile mit eigener Position', () => {
  const tage = reihe(12);
  const heilmittel_items = zeilen(['33103', 8, { einheiten_zulaessig: 7 }], ['33102', 4, { einheiten_zulaessig: 3 }]);
  const d = datei({ anzahl_einheiten: 12, heilmittel_position: '33103', heilmittel_items, prescription_sessions: jeZeile(tage.map((t, i) => [t, i < 8 ? 0 : 1])) });
  assert.deepEqual(positionen(d), { 33103: 7, 33102: 3 });
});

test('S7 Fall 17: von Hand eingegebener ICD ohne Punkt steht mit Punkt in der Kassendatei, nur bei Logopädie', () => {
  const d = datei({ icd10: 'F801', icd10_2: 'C700 G' });
  assert.deepEqual([d.verordnung.icd10, d.verordnung.icd10Liste], ['F80.1', ['F80.1', 'C70.0']]);
  const physio = mapPrescriptionToDtaShape(rx({ therapie_bereich: 'physio', diagnosegruppe: 'WS', heilmittel_position: 'X0501', icd10: 'M545' }), LEAD, null, null, 'physiotherapie');
  assert.equal(physio.verordnung.icd10, 'M545');
});

test('Fall 34: nur die erbrachte Zeile kommt in die Datei', () => {
  const d = datei({ heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5], ['33102', 5]), prescription_sessions: jeZeile([['2026-08-10', 1], ['2026-08-12', 1]]) });
  assert.deepEqual(positionen(d), { 33102: 2 });
});

test('Fall 06: ergänzendes Heilmittel hält vor der Kassendatei an, in jedem der drei Felder', () => {
  for (const extra of [{ ergaenzendes_heilmittel: 'Wärme' }, { ergaenzend_position: '33102' }, { ergaenzend_einheiten: 5 }]) {
    assert.throws(() => datei(extra), { status: 422, code: 'HM_ERGAENZEND_NICHT_ZULAESSIG', message: /kein ergänzendes Heilmittel/ }, JSON.stringify(extra));
  }
  for (const t of readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8').matchAll(/ergaenzend_position, ergaenzend_einheiten, vorrangig_einheiten, unterschrift_vorhanden/g)) {
    assert.match(String(t.input).slice((t.index ?? 0) - 40, t.index), /ergaenzendes_heilmittel, $/, 'ohne die Spalte sieht die Prüfung den Text nicht');
  }
});

test('Gruppe bei SC, Gruppe ohne Zeit und unklare Gruppengröße halten an, statt eine Position zu raten', () => {
  assert.throws(() => datei({ diagnosegruppe: 'SC', icd10: 'R13.0', heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5], ['33220', 5]) }), { code: 'HM_GRUPPE_NICHT_MOEGLICH' });
  assert.throws(() => datei({ heilmittel_position: null, heilmittel: 'Sprachtherapie Gruppe' }), { code: 'HM_ZEIT_FEHLT', message: /45 oder 90 Minuten/ });
  assert.throws(() => datei({ heilmittel_position: null, heilmittel: 'Gruppentherapie 45 Min' }), { code: 'HM_GRUPPENGROESSE', message: /3 bis 5 Patienten/ });
});

test('Fall 05: keine Gruppe bei SF, SPZ, SCZ, OFZ; ST1 mit Gruppenposition läuft', () => {
  const gruppe = { heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5], ['33220', 5]) };
  for (const diagnosegruppe of ['SF', 'SPZ', 'SCZ', 'OFZ']) {
    assert.throws(() => datei({ ...gruppe, diagnosegruppe }), { status: 422, code: 'HM_GRUPPE_NICHT_MOEGLICH' }, diagnosegruppe);
  }
  assert.doesNotThrow(() => datei({ ...gruppe, diagnosegruppe: 'ST1', icd10: 'R49.0' }));
});

test('Fall 17, 18: zwei Einheiten derselben Zeile am selben Berliner Tag nur mit Doppelbehandlung oder ST3', () => {
  const zwei = { heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5], ['33102', 5]) };
  const abends = (/** @type {number} */ zeile) => [{ ...jeZeile([['2026-08-10', 0]])[0] }, { ...jeZeile([['2026-08-10', zeile]])[0], id: 's9', session_number: 9, done_at: '2026-08-10T15:00:00Z' }];
  assert.throws(() => datei({ ...zwei, prescription_sessions: abends(0) }), { status: 422, code: 'LOGO_ZWEI_AM_TAG', message: /10\.08\.2026/ });
  assert.doesNotThrow(() => datei({ ...zwei, prescription_sessions: abends(1) }), 'zwei verschiedene Zeilen hat die Praxis beim Termin bestätigt');
  assert.doesNotThrow(() => datei({ ...zwei, diagnosegruppe: 'ST3', icd10: 'R49.1', prescription_sessions: abends(0) }));
  // S2b, Fall 18 (plan-gkv302 25.3): zwei Termine mit Doppelbehandlung wären vier Einheiten am Tag.
  assert.throws(() => datei({ ...zwei, heilmittel_items: zeilen(['33103', 6, { doppelbehandlung: true }], ['33102', 5]), prescription_sessions: abends(0) }), { code: 'LOGO_ZWEI_AM_TAG', message: /4 Einheiten/ });
  // Eine Zeile, die allein keine Doppelbehandlung trägt, erbt sie nicht von der anderen.
  assert.throws(() => datei({ ...zwei, doppelbehandlung: true, heilmittel_items: zeilen(['33103', 5], ['33102', 6, { doppelbehandlung: true }]), prescription_sessions: abends(0) }), { code: 'LOGO_ZWEI_AM_TAG' });
  // Kurz nach Mitternacht in Berlin ist schon der nächste Tag.
  const nacht = abends(0); nacht[1].done_at = '2026-08-10T22:30:00Z';
  assert.doesNotThrow(() => datei({ ...zwei, prescription_sessions: nacht }));
});

test('Fall 18, 19: Doppelbehandlung je Zeile: 5 doppelt sind 3 Termine, 4 einfach sind 4', () => {
  const tage = reihe(7);
  const d = datei({ anzahl_einheiten: 9, heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5, { doppelbehandlung: true }], ['33102', 4]),
    prescription_sessions: jeZeile(tage.map((t, i) => [t, i < 3 ? 0 : 1])) });
  assert.deepEqual(d.sessions.map((/** @type {any} */ s) => s.anzahl), [2, 2, 1, 1, 1, 1, 1]);
  assert.deepEqual(positionen(d), { 33103: 5, 33102: 4 });
});

test('Fall 17: mehr erbracht als die Zeile hergibt, hält der Server je Zeile an oder kürzt', () => {
  const tage = reihe(6);
  assert.throws(() => datei({ anzahl_einheiten: 10, heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5], ['33102', 5]), prescription_sessions: jeZeile(tage.map((t) => [t, 0])) }),
    { code: 'HEILMITTEL_UEBER_MENGE' });
});

test('Zwei am Tag: ST3 frei, Doppelbehandlung höchstens zwei Einheiten; ohne beides angehalten', () => {
  const amSelbenTag = [{ ...jeZeile([['2026-08-10', 0]])[0] }, { ...jeZeile([['2026-08-10', 0]])[0], id: 's9', session_number: 9, done_at: '2026-08-10T15:00:00Z' }];
  const einzeilig = { heilmittel_position: '33103', prescription_sessions: amSelbenTag };
  assert.throws(() => datei(einzeilig), { code: 'LOGO_ZWEI_AM_TAG' });
  assert.throws(() => datei({ ...einzeilig, heilmittel_items: zeilen(['33103', 10]) }), { code: 'LOGO_ZWEI_AM_TAG' });
  assert.throws(() => datei({ ...einzeilig, doppelbehandlung: true }), { code: 'LOGO_ZWEI_AM_TAG' });
  assert.throws(() => datei({ ...einzeilig, heilmittel_items: zeilen(['33103', 10, { doppelbehandlung: true }]) }), { code: 'LOGO_ZWEI_AM_TAG' });
  assert.doesNotThrow(() => datei({ ...einzeilig, diagnosegruppe: 'ST3', icd10: 'R49.1' }));
});

test('Fall 04: Eine vierte Heilmittelzeile kommt in keine Kassendatei, drei schon', () => {
  const drei = [['33102', 4], ['33103', 3], ['33104', 3]];
  const mit = (/** @type {any[]} */ z) => datei({ diagnosegruppe: 'SP1', icd10: 'F80.1', heilmittel_position: '33102', heilmittel_items: zeilen(.../** @type {any} */ (z)), prescription_sessions: jeZeile([['2026-08-10', 0]]) });
  assert.doesNotThrow(() => mit(drei));
  assert.throws(() => mit([...drei, ['33222', 1]]), { status: 422, code: 'HM_ZU_VIELE' });
});

test('Alte Sitzung ohne Heilmittelzeile: bei einer Zeile wie bisher, bei mehreren keine geratene Zuordnung', () => {
  const ohne = (/** @type {string[]} */ tage) => jeZeile(tage.map((t) => [t, 0])).map((s) => ({ ...s, heilmittel_index: null }));
  assert.equal(datei({ prescription_sessions: ohne(['2026-08-10', '2026-08-12']) }).sessions.length, 2);
  assert.throws(() => datei({ prescription_sessions: ohne(['2026-08-10', '2026-08-10']) }), { code: 'LOGO_ZWEI_AM_TAG' }, 'eine Zeile: es ist sicher dasselbe Heilmittel');
  const zwei = { heilmittel_position: '33103', heilmittel_items: zeilen(['33103', 5], ['33102', 5]) };
  for (const tage of [['2026-08-10'], ['2026-08-10', '2026-08-10'], reihe(6)]) {
    assert.throws(() => datei({ ...zwei, prescription_sessions: ohne(tage) }), (/** @type {any} */ e) => {
      assert.equal(e.code, 'LOGO_ZEILE_UNBEKANNT');
      assert.match(e.message, /10\.08\.2026.*nicht festgehalten, welches Heilmittel/);
      assert.doesNotMatch(e.message, /desselben|Menge/);
      return true;
    });
  }
  // Eine nur geplante Sitzung ohne Zeile stört nicht.
  assert.doesNotThrow(() => datei({ ...zwei, prescription_sessions: [...jeZeile([['2026-08-10', 1]]), { ...ohne(['2026-08-12'])[0], id: 'p', status: 'planned', done_at: null }] }));
});

test('Zeile ohne Menge oder ohne Position hält jede Kassendatei an, auch wenn nur die andere Zeile erbracht ist', () => {
  for (const [kaputt, code] of /** @type {[any[], string][]} */ ([
    [['33102', null], 'HM_MENGE_FEHLT'], [['33102', 0], 'HM_MENGE_FEHLT'],
    [[null, 5], 'HEILMITTEL_POSITION_FEHLT'], [['', 5], 'HEILMITTEL_POSITION_FEHLT'], [[null, 5, { bezeichnung: 'Sprachtherapie 45 Min' }], 'HEILMITTEL_POSITION_FEHLT'],
  ])) {
    for (const zeile of [0, 1]) for (const erbracht of [0, 1]) {
      const gut = ['33103', 5];
      const heilmittel_items = zeilen(.../** @type {any} */ (zeile ? [gut, kaputt] : [kaputt, gut]));
      assert.throws(() => datei({ heilmittel_position: '33103', heilmittel_items, prescription_sessions: jeZeile([['2026-08-10', erbracht]]) }), { status: 422, code }, `${JSON.stringify(kaputt)} an Stelle ${zeile}, erbracht ${erbracht}`);
    }
  }
  assert.throws(() => datei({ anzahl_einheiten: null }), { status: 422, code: 'HM_MENGE_FEHLT' }, 'auch eine einzelne Zeile braucht eine Menge');
  assert.throws(() => datei({ anzahl_einheiten: null, heilmittel_items: [{ code: '33103', einheiten: null }] }), { status: 422, code: 'HM_MENGE_FEHLT' });
  assert.throws(() => datei({ heilmittel_items: [{ code: null, einheiten: 10 }] }), { status: 422, code: 'HEILMITTEL_POSITION_FEHLT' });
  assert.doesNotThrow(() => datei({ heilmittel_items: [{ code: 'X3103', einheiten: null }] }), 'Menge steht im Kopf der Verordnung');
});

test('Entwurf in Klärung kommt auf keinem Weg in die Kassendatei', () => {
  assert.throws(() => datei({ status: 'parsed' }), { status: 409, code: 'VERORDNUNG_ENTWURF' });
  const quelle = readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
  // Jeder Weg geht durch dieselbe Funktion: Anlegen und Sammellauf, Neuerzeugen, Vorprüfung, Korrektur.
  const aufrufe = [...quelle.matchAll(/(?<!function )mapPrescriptionToDtaShape\(\w+, \w+\.leads/g)];
  assert.equal(aufrufe.length, 4);
  // Wer die Verordnung dafür lädt, lädt auch den Stand; die Korrektur lädt alles.
  const auswahl = [...quelle.matchAll(/hausbesuch_ort, doppelbehandlung, ergaenzendes_heilmittel[\s\S]*?prescription_sessions \(/g)];
  assert.equal(auswahl.length, 2);
  for (const [t] of auswahl) assert.match(t, /\n\s+status, /);
});
