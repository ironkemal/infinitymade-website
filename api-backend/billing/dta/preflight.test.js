// Tests for §302 SGB V Preflight Validator.
//   node api-backend/billing/dta/preflight.test.js

import {
  preflight,
  isValidIkChecksum,
  isValidKvnr,
  isValidVersichertenstatus,
  isValidLanr,
  isValidIcd10,
  isValidDiagnosegruppe,
  isValidTarifkennzeichen,
  isValidBelegnummer,
  ikKlassifikation,
} from './preflight.js';
import assert from 'node:assert/strict';

let pass = 0, fail = 0;
/**
 * @param {string} name
 * @param {() => void} fn
 */
function test(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e instanceof Error ? e.message : String(e))); fail++; }
}

console.log('atomic checks');
test('IK checksum: AOK Bayern 108310400 valid',  () => assert.equal(isValidIkChecksum('108310400'), true));
test('IK checksum: 101234561 valid',             () => assert.equal(isValidIkChecksum('101234561'), true));
test('IK checksum: 123456789 invalid (synthetic)', () => assert.equal(isValidIkChecksum('123456789'), false));
test('IK checksum: too short',                    () => assert.equal(isValidIkChecksum('12345'), false));
test('IK Klassifikation Kostenträger',  () => assert.equal(ikKlassifikation('108310400'), 'kostentraeger'));
test('IK Klassifikation Leistungserbringer', () => assert.equal(ikKlassifikation('801234561'), 'leistungserbringer'));

test('KVNR valid format',     () => assert.equal(isValidKvnr('A000500015'), true));
test('KVNR rejects lowercase', () => assert.equal(isValidKvnr('a123456789'), false));
test('KVNR rejects no letter', () => assert.equal(isValidKvnr('1123456789'), false));

test('Versichertenstatus 10000 valid',  () => assert.equal(isValidVersichertenstatus('10000'), true));
test('Versichertenstatus 30000 valid',  () => assert.equal(isValidVersichertenstatus('30000'), true));
test('Versichertenstatus 20000 invalid', () => assert.equal(isValidVersichertenstatus('20000'), false));

// Ersatzwert laut Anlage 1 TP5 V21, 5.5.3.3 (SLLA: B, ZHE) ist 999999999.
// 999999900 ist die KBV-Pseudo-LANR aus dem §295-Kontext und hier NICHT gültig.
test('LANR Ersatzwert 999999999 allowed', () => assert.equal(isValidLanr('999999999'), true));
test('LANR too short rejected',           () => assert.equal(isValidLanr('12345'), false));

test('ICD-10 M54.5 valid',             () => assert.equal(isValidIcd10('M54.5'), true));
test('ICD-10 with modifier valid',     () => assert.equal(isValidIcd10('M54.5G'), true));
test('ICD-10 bare letter invalid',     () => assert.equal(isValidIcd10('M'), false));
test('ICD-10 with trailing dash E11.7- valid', () => assert.equal(isValidIcd10('E11.7-'), true));
test('ICD-10 mit Seitenlokalisation B gültig', () => assert.equal(isValidIcd10('M17.1B'), true));
test('ICD-10 mit Kreuz † gültig',              () => assert.equal(isValidIcd10('E11.40†'), true));
test('ICD-10 mit Stern * gültig',              () => assert.equal(isValidIcd10('G63.2*'), true));
test('ICD-10 mit Leerzeichen und G R gültig',  () => assert.equal(isValidIcd10('M54.5 G R'), true));
test('ICD-10 mit kombiniertem RG gültig',      () => assert.equal(isValidIcd10('M54.5RG'), true));
test('ICD-10 mit kombiniertem GL gültig',      () => assert.equal(isValidIcd10('M54.5GL'), true));
test('ICD-10 M54.5X ungültig',                 () => assert.equal(isValidIcd10('M54.5X'), false));
test('ICD-10 M54.5GG doppelte Sicherheit ungültig', () => assert.equal(isValidIcd10('M54.5GG'), false));
test('ICD-10 M5 zu kurz ungültig',             () => assert.equal(isValidIcd10('M5'), false));
test('ICD-10 M54.123 3 Nachkommastellen ungültig', () => assert.equal(isValidIcd10('M54.123'), false));

test('Diagnosegruppe WS2 valid',       () => assert.equal(isValidDiagnosegruppe('WS2'), true));
test('Diagnosegruppe EX2a valid',      () => assert.equal(isValidDiagnosegruppe('EX2a'), true));
test('Diagnosegruppe CD2a valid (ZAe)',() => assert.equal(isValidDiagnosegruppe('CD2a'), true));
test('Diagnosegruppe ZNSZ valid (ZAe)',() => assert.equal(isValidDiagnosegruppe('ZNSZ'), true));
test('Diagnosegruppe 9999 valid (TP5)',() => assert.equal(isValidDiagnosegruppe('9999'), true));
test('Diagnosegruppe X invalid',       () => assert.equal(isValidDiagnosegruppe('X'), false));
test('Diagnosegruppe Leerzeichen invalid', () => assert.equal(isValidDiagnosegruppe('SB 1'), false));
test('Diagnosegruppe Bindestrich invalid', () => assert.equal(isValidDiagnosegruppe('DF-a'), false));

test('Tarifkennzeichen 02001 valid',   () => assert.equal(isValidTarifkennzeichen('02001'), true));
test('Tarifkennzeichen 99001 invalid', () => assert.equal(isValidTarifkennzeichen('99001'), false));
test('Tarifkennzeichen wrong len',     () => assert.equal(isValidTarifkennzeichen('0200'), false));

// ---------------------------------------------------------------------------

console.log('preflight — happy path');

const validInput = {
  absender:   { ik: '801234561', name: 'Physiopraxis Test' },
  empfaenger: { ik: '108310400', name: 'AOK Bayern' },
  rechnung: { sammelRechnungsnummer: 'R2026-W21-001', datum: '2026-05-23', datennummer: 1, rechnungsart: '1' },
  vkz: '01',
  prescriptions: [{
    patient: { kvnr: 'A000500015', versichertenstatus: '10000', nachname: 'Müller', vorname: 'Hans',
               geburtsdatum: '1972-04-13', plz: '40213', belegnummer: '0000001' },
    doctor: { lanr: '999999999', bsnr: '999999999' },
    verordnung: { ausstellungsdatum: '2026-05-02', icd10: 'M54.5', diagnosegruppe: 'WS2',
                  verordnungsart: '03', leitsymptomatik: '1010', therapiefrequenz: '3',
                  zuzahlungskennzeichen: '3', kostentraegerIk: '108310400',
                  krankenkasseIk: '108310400' },
    tarif: { abrechnungscode: '22', tarifkennzeichen: '00501' },
    sessions: ['2026-05-05','2026-05-07','2026-05-12','2026-05-14','2026-05-19','2026-05-21']
      .map(d => ({ positionsnummer: '10210', datumLeistung: d, anzahl: 1, einzelbetrag: 22.50, zuzahlungProPos: 2.25 })),
  }],
};

test('valid prescription passes preflight', () => {
  const r = preflight(validInput);
  if (!r.ok) console.log('       got errors:', r.errors);
  assert.equal(r.ok, true);
  assert.equal(r.errors.length, 0);
});

test('totals computed', () => {
  const r = preflight(validInput);
  assert.ok(r.totals);
  assert.equal(r.totals.brutto, 135.00);
  assert.equal(r.totals.zuzahlung, 23.50);
  assert.equal(r.totals.netto, 111.50);
});

// ---------------------------------------------------------------------------

console.log('preflight — failure modes');

/** @param {unknown} o @returns {import('./preflight.js').DtaInput} */
function clone(o) { return JSON.parse(JSON.stringify(o)); }
/** @param {{ errors: Array<{ code: string }> }} r @param {string} code */
function hasErr(r, code) { return r.errors.some(e => e.code === code); }

test('catches missing absender IK', () => {
  const i = clone(validInput); delete /** @type {{ ik?: string }} */ (i.absender).ik;
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:01001'));
});

test('catches bad IK checksum on absender', () => {
  const i = clone(validInput); i.absender.ik = '123456789';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:01003'));
});

test('catches bad IK checksum on empfaenger', () => {
  const i = clone(validInput); i.empfaenger.ik = '987654321';
  const r = preflight(i);
  assert.ok(hasErr(r, 'F:02003'));
});

test('catches malformed KVNR', () => {
  const i = clone(validInput); i.prescriptions[0].patient.kvnr = '123456789';
  const r = preflight(i);
  assert.ok(hasErr(r, 'P:01001'));
});

test('catches missing belegnummer', () => {
  const i = clone(validInput); delete /** @type {{ belegnummer?: string }} */ (i.prescriptions[0].patient).belegnummer;
  const r = preflight(i);
  assert.ok(hasErr(r, 'P:01006'));
});

test('catches duplicate belegnummer in same Sammel', () => {
  const i = clone(validInput);
  i.prescriptions.push(structuredClone(i.prescriptions[0]));  // same belegnummer 0000001
  const r = preflight(i);
  assert.ok(hasErr(r, 'P:01007'));
});

test('accepts Belegnummer <Patientennummer>-<Verordnungsnummer>', () => {
  // Das Format, das der Anwender auf dem Urbeleg wiederfindet (Beta-2, 12.08.2026).
  // §302 laesst es zu: SLLA.INV Feld 4 = ..10 AN ohne Zeichenbeschraenkung.
  for (const bn of ['1-1', '12-3', '147-12', '999999-99', '0000001']) {
    assert.ok(isValidBelegnummer(bn), bn);
    const i = clone(validInput); i.prescriptions[0].patient.belegnummer = bn;
    assert.ok(!hasErr(preflight(i), 'P:01009'), bn);
  }
});

test('catches Belegnummer over 10 chars', () => {
  // 11 Stellen sind ein Syntaxfehler — die Kasse weist die ganze Datei ab.
  const i = clone(validInput); i.prescriptions[0].patient.belegnummer = '1234567-890';
  assert.ok(hasErr(preflight(i), 'P:01009'));
  assert.ok(!isValidBelegnummer('1234567-890'));
});

test('catches Belegnummer with stray Gliederungszeichen', () => {
  for (const bn of ['-1-1', '1-1-', '1--1', '1 1', '1+1']) {
    assert.ok(!isValidBelegnummer(bn), bn);
    const i = clone(validInput); i.prescriptions[0].patient.belegnummer = bn;
    assert.ok(hasErr(preflight(i), 'P:01009'), bn);
  }
});

test('catches invalid ICD-10', () => {
  const i = clone(validInput); i.prescriptions[0].verordnung.icd10 = 'XYZ';
  const r = preflight(i);
  assert.ok(hasErr(r, 'V:01002'));
});

test('catches invalid Verordnungsart', () => {
  const i = clone(validInput); i.prescriptions[0].verordnung.verordnungsart = '99';
  const r = preflight(i);
  assert.ok(hasErr(r, 'V:01004'));
});

test('Therapiefrequenz „0“ ist zulässig, warnt aber außerhalb der Podologie (V:01020)', () => {
  const lauf = (/** @type {string} */ therapiefrequenz, /** @type {string} */ heilmittelBereich) => {
    const i = clone(validInput);
    Object.assign(i.prescriptions[0].verordnung, { therapiefrequenz, heilmittelBereich });
    const r = preflight(i);
    assert.ok(!hasErr(r, 'V:01007'));
    return r.warnings.some(w => w.code === 'V:01020');
  };
  assert.deepEqual([lauf('0', '1'), lauf('0', '2'), lauf('3', '1')], [true, false, false]);
});

test('Diagnosegruppe außerhalb 44er-HeilM-RL-Katalog: V:01019 Warnung statt V:01003 Hartblock', () => {
  // Alt-DG (WS2) und ZÄ-Schlüssel (CD2a) sowie TP5-Ersatzwert (9999) bleiben versandfähig (kein V:01003),
  // lösen aber eine V:01019-Warnung zur Prüfung gegen den Urbeleg aus.
  for (const dg of ['WS2', 'CD2a', '9999']) {
    const i = clone(validInput);
    i.prescriptions[0].verordnung.diagnosegruppe = dg;
    const r = preflight(i);
    assert.ok(!hasErr(r, 'V:01003'), `${dg}: darf nicht hart blockieren`);
    assert.ok(r.warnings.some(w => w.code === 'V:01019'), `${dg}: erwartet V:01019 Warnung`);
  }

  // Aktuelle 44er-HeilM-RL-DGs lösen weder V:01003 noch V:01019 aus
  for (const dg of ['WS', 'SB1', 'SP4', 'SAS', 'CF']) {
    const i = clone(validInput);
    i.prescriptions[0].verordnung.diagnosegruppe = dg;
    const r = preflight(i);
    assert.ok(!hasErr(r, 'V:01003'), `${dg}: kein V:01003`);
    assert.ok(!r.warnings.some(w => w.code === 'V:01019'), `${dg}: keine V:01019`);
  }

  // TP5-Syntaxfehler (Leerzeichen, Sonderzeichen, 1 Zeichen, leer) blockieren weiterhin mit V:01003
  for (const dg of ['', 'X', 'SB 1', 'DF-a', 'WS123']) {
    const i = clone(validInput);
    i.prescriptions[0].verordnung.diagnosegruppe = dg;
    const r = preflight(i);
    assert.ok(hasErr(r, 'V:01003'), `"${dg}": muss V:01003 auslösen`);
    assert.ok(!r.warnings.some(w => w.code === 'V:01019'), `"${dg}": bei Syntaxfehler nicht doppelt mit V:01019 warnen`);
  }
});

test('catches missing krankenkasseIk (V:01017)', () => {
  const i = clone(validInput);
  delete i.prescriptions[0].verordnung.krankenkasseIk;
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'V:01017'));
});

test('catches empty krankenkasseIk (V:01017)', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.krankenkasseIk = '';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'V:01017'));
});

test('catches 8-digit krankenkasseIk (V:01017)', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.krankenkasseIk = '10831040';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'V:01017'));
});

// ── V:01018 ICD↔DG + S:01013 ein Behandlungstag je Tag (30.09.2026) ─────────
/**
 * @param {Record<string, unknown>} [verordnung]
 * @param {Array<[string, string, number?]>} [sessions]
 */
const podoFall = (verordnung = {}, sessions) => {
  const i = clone(validInput);
  Object.assign(i.prescriptions[0].verordnung, { diagnosegruppe: 'DF', leitsymptomatik: '1000', ...verordnung });
  i.prescriptions[0].sessions = (sessions || [['2026-05-05', '78010']])
    .map(([d, p, a = 1]) => ({ positionsnummer: p, datumLeistung: d, anzahl: a, einzelbetrag: 40, zuzahlungProPos: 4 }));
  return i;
};
/** @param {{ warnings: Array<{ code: string }> }} r @param {string} code */
const hasWarn = (r, code) => r.warnings.some(w => w.code === code);

test('V:01018: DF + L60.0 ohne Diagnosetext → Fehler', () => {
  const r = preflight(podoFall({ icd10: 'L60.0' }));
  assert.ok(hasErr(r, 'V:01018'), JSON.stringify(r.errors));
});
test('V:01018: DF + L60.0 MIT Diagnosetext → nur Warnung', () => {
  const r = preflight(podoFall({ icd10: 'L60.0', diagnosetext: 'Diabetisches Fußsyndrom Wagner 0' }));
  assert.ok(!hasErr(r, 'V:01018'));
  assert.ok(hasWarn(r, 'V:01018'));
});
test('V:01018: DF + E11.74 → kein Befund; unsicher (E11.72) → kein Fehler', () => {
  assert.ok(!hasErr(preflight(podoFall({ icd10: 'E11.74' })), 'V:01018'));
  assert.ok(!hasErr(preflight(podoFall({ icd10: 'E11.72' })), 'V:01018'));
});
test('V:01018: UI1 + M20.1 mit Diagnosetext → trotzdem Fehler (kein Freitext-Ausweg)', () => {
  const r = preflight(podoFall({ diagnosegruppe: 'UI1', icd10: 'M20.1', diagnosetext: 'x' }, [['2026-05-05', '78610']]));
  assert.ok(hasErr(r, 'V:01018'));
});
test('V:01018: Physio (WS2) unberührt', () => {
  assert.ok(!hasErr(preflight(clone(validInput)), 'V:01018'));
});
test('S:01013: zwei 78010 am selben Tag → Fehler; 78010 + 78030 → ok', () => {
  assert.ok(hasErr(preflight(podoFall({ icd10: 'E11.74' }, [['2026-05-05', '78010'], ['2026-05-05', '78010']])), 'S:01013'));
  assert.ok(hasErr(preflight(podoFall({ icd10: 'E11.74' }, [['2026-05-05', '78010'], ['2026-05-05', '78020']])), 'S:01013'));
  assert.ok(!hasErr(preflight(podoFall({ icd10: 'E11.74' }, [['2026-05-05', '78010'], ['2026-05-05', '78030']])), 'S:01013'));
});
test('S:01013: 78610 zweimal am Tag erlaubt, dreimal nicht', () => {
  const ui = { diagnosegruppe: 'UI1', icd10: 'L60.0' };
  assert.ok(!hasErr(preflight(podoFall(ui, [['2026-05-05', '78610', 2]])), 'S:01013'));
  assert.ok(hasErr(preflight(podoFall(ui, [['2026-05-05', '78610', 2], ['2026-05-05', '78610']])), 'S:01013'));
});

test('allows valid 9-digit krankenkasseIk', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.krankenkasseIk = '108310400';
  const r = preflight(i);
  assert.equal(hasErr(r, 'V:01017'), false);
});

test('catches non-Heilmittel Abrechnungscode', () => {
  const i = clone(validInput); i.prescriptions[0].tarif.abrechnungscode = '14';
  const r = preflight(i);
  assert.ok(hasErr(r, 'T:01002'));
});

test('catches Leistung before Ausstellung', () => {
  const i = clone(validInput);
  i.prescriptions[0].sessions[0].datumLeistung = '2026-04-30';
  const r = preflight(i);
  assert.ok(hasErr(r, 'S:01004'));
});

test('catches Leistung in der Zukunft', () => {
  const i = clone(validInput);
  i.prescriptions[0].sessions[0].datumLeistung = '2099-01-01';
  const r = preflight(i);
  assert.ok(hasErr(r, 'S:01005'));
});

test('catches negative einzelbetrag', () => {
  const i = clone(validInput);
  i.prescriptions[0].sessions[0].einzelbetrag = -10;
  const r = preflight(i);
  assert.ok(hasErr(r, 'S:01007'));
});

test('warns on suspicious Zuzahlung-Summe', () => {
  const i = clone(validInput);
  i.prescriptions[0].sessions.forEach(s => { s.zuzahlungProPos = 5.00; });  // way over 10%
  const r = preflight(i);
  assert.ok(r.warnings.some(w => w.code === 'S:01009'));
});

test('catches empty prescriptions array', () => {
  const i = clone(validInput); i.prescriptions = [];
  const r = preflight(i);
  assert.ok(hasErr(r, 'F:05001'));
});

test('blocks validation if physician report is requested but status is not completed', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.berichtAngefordert = true;
  i.prescriptions[0].verordnung.berichtStatus = 'offen';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'V:01009'));
});

test('allows validation if physician report is requested and status is completed', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.berichtAngefordert = true;
  i.prescriptions[0].verordnung.berichtStatus = 'erledigt';
  const r = preflight(i);
  assert.equal(r.ok, true);
});

test('allows validation if physician report is not requested', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.berichtAngefordert = false;
  i.prescriptions[0].verordnung.berichtStatus = 'offen';
  const r = preflight(i);
  assert.equal(r.ok, true);
});

test('catches 14-day legal break (Behandlungsunterbrechung) violation', () => {
  const i = clone(validInput);
  // change last session from 2026-05-21 to 2026-06-10 (a gap of > 14 days)
  i.prescriptions[0].sessions[5].datumLeistung = '2026-06-10';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'S:01010'));
});

test('Physio interruption needs exact documented T/K/F evidence; other areas retain their rules', () => {
  for (const grund of ['T', 'K', 'F']) {
    const i = clone(validInput);
    i.prescriptions[0].sessions[5].datumLeistung = '2026-06-10';
    i.prescriptions[0].verordnung.unterbrechungen = [{ von: '2026-05-19', bis: '2026-06-10', grund, dokumentiert: true }];
    assert.equal(hasErr(preflight(i), 'S:01010'), false);
    i.prescriptions[0].verordnung.unterbrechungen[0].dokumentiert = false;
    assert.equal(hasErr(preflight(i), 'S:01010'), true);
    i.prescriptions[0].verordnung.unterbrechungen[0].dokumentiert = true;
    // Ergotherapie (Vertrag § 7 Abs. 3a): Mit Grund auf der Verordnung zulässig, ohne nicht. Bis E8a galt der Grund dort nie.
    i.prescriptions[0].tarif.abrechnungscode = '26';
    assert.equal(hasErr(preflight(i), 'S:01010'), false);
    i.prescriptions[0].verordnung.unterbrechungen = [];
    assert.equal(hasErr(preflight(i), 'S:01010'), true);
  }
});

test('catches missing therapist certificate qualification', () => {
  const i = clone(validInput);
  // require MT certificate but hasCert = false
  i.prescriptions[0].sessions[0].requiredCert = 'MT';
  i.prescriptions[0].sessions[0].hasCert = false;
  i.prescriptions[0].sessions[0].therapistId = 'therapist-uuid-1';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'S:01011'));
});

test('allows therapist certificate qualification if hasCert = true', () => {
  const i = clone(validInput);
  i.prescriptions[0].sessions[0].requiredCert = 'MT';
  i.prescriptions[0].sessions[0].hasCert = true;
  i.prescriptions[0].sessions[0].therapistId = 'therapist-uuid-1';
  const r = preflight(i);
  assert.equal(r.ok, true);
});

test('catches Arbeitsunfall unfallkennzeichen=1 with S:01014 (#290)', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.unfallkennzeichen = '1';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'S:01014'));
});

test('catches rezeptart=bg with S:01014 (#290)', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.rezeptart = 'bg';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'S:01014'));
});

test('allows unfallkennzeichen=2 (sonstige Unfallfolgen) without S:01014', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.unfallkennzeichen = '2';
  const r = preflight(i);
  assert.equal(r.ok, true);
  assert.equal(hasErr(r, 'S:01014'), false);
});

// ---------------------------------------------------------------------------
// Schritt 1.8 — ICD-10 ODER Diagnosetext (Anlage 1 TP5 V21, Kap. 5.5.3.3 S.72)
//
// Der Fall ist kein Randfall: auf Muster 13 ist der ICD-Kode keine
// Pflichtangabe (Anlage 3 k). Bis zum 20.09.2026 war eine solche Verordnung
// gar nicht abrechenbar.
// ---------------------------------------------------------------------------

console.log('preflight — ICD oder Diagnosetext');

test('ohne ICD, aber mit Diagnosetext: geht durch', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = '';
  i.prescriptions[0].verordnung.diagnosetext = 'Diabetisches Fußsyndrom, plantar rechts';
  const r = preflight(i);
  assert.equal(r.ok, true);
  assert.equal(hasErr(r, 'V:01002'), false, 'kein Formatfehler auf einem leeren Feld');
  assert.equal(hasErr(r, 'V:01015'), false);
});

test('weder ICD noch Diagnosetext: V:01015', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = '';
  i.prescriptions[0].verordnung.diagnosetext = '';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'V:01015'));
});

test('ICD vorhanden aber unbrauchbar: bleibt V:01002, auch mit Diagnosetext', () => {
  // Wichtig: der Diagnosetext ist KEIN Freibrief fuer einen kaputten Kode.
  // Steht ein Kode da, muss er stimmen — sonst setzt die Kasse ab.
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = 'XX99';
  i.prescriptions[0].verordnung.diagnosetext = 'irgendwas';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'V:01002'));
});

test('nur zweites ICD-Feld gefuellt: kein V:01002 auf leerem icd10, Kode wird geprueft', () => {
  // icd10 leer, icd10_2 = L60.0 → abrechnung.routes.js baut icd10Liste = ['L60.0'].
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = '';
  i.prescriptions[0].verordnung.icd10Liste = ['L60.0'];
  const r = preflight(i);
  assert.equal(hasErr(r, 'V:01002'), false, 'kein Formatfehler auf dem leeren Hauptfeld');
  assert.equal(hasErr(r, 'V:01014'), false);
  assert.equal(hasErr(r, 'V:01015'), false);

  const kaputt = clone(validInput);
  kaputt.prescriptions[0].verordnung.icd10 = '';
  kaputt.prescriptions[0].verordnung.icd10Liste = ['XX99'];
  const r2 = preflight(kaputt);
  assert.ok(hasErr(r2, 'V:01014'), 'der einzige Kode wird geprueft');
});

test('E11.7- in icd10: kein V:01002 (Bindestrich ist nicht Teil des Kodes)', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = 'E11.7-';
  const r = preflight(i);
  assert.equal(hasErr(r, 'V:01002'), false);
});

test('E11.7- in icd10Liste: kein V:01014', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = 'M54.5';
  i.prescriptions[0].verordnung.icd10Liste = ['M54.5', 'E11.7-'];
  const r = preflight(i);
  assert.equal(hasErr(r, 'V:01014'), false);
});

// ---------------------------------------------------------------------------
// Schritt 1.9 (d) — Feldlängen. Alle Grenzen aus Anlage 1 TP5 V21,
// Kap. 5.5.2 (SLGA.NAM) und 5.5.3.1 (SLLA.NAD).
//
// Warum das Gewicht: eine Überlänge kostet die GANZE Datei, nicht die Zeile —
// und die Werte kommen aus Anwenderdaten (Praxisname, Patientenakte).
// ---------------------------------------------------------------------------

console.log('preflight — Feldlängen');

test('Praxisname mit 30 Zeichen geht durch, mit 31 nicht', () => {
  const ok31 = clone(validInput);
  ok31.rechnungssteller = { name: 'x'.repeat(30) };
  assert.equal(preflight(ok31).ok, true);

  const zu = clone(validInput);
  zu.rechnungssteller = { name: 'x'.repeat(31) };
  const r = preflight(zu);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03010'));
});

test('ohne `rechnungssteller` zählt `absender.name`', () => {
  const i = clone(validInput);
  i.absender.name = 'Praxis für Physiotherapie und Rehabilitation Dr. Müller';  // > 30
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03010'));
});

test('Nachname 47 ok, 48 nicht', () => {
  const ok47 = clone(validInput);
  ok47.prescriptions[0].patient.nachname = 'a'.repeat(47);
  assert.equal(preflight(ok47).ok, true);

  const zu = clone(validInput);
  zu.prescriptions[0].patient.nachname = 'a'.repeat(48);
  assert.ok(hasErr(preflight(zu), 'P:01010'));
});

test('Vorname/Straße/PLZ/Ort haben eigene Grenzen', () => {
  const i = clone(validInput);
  i.prescriptions[0].patient.vorname = 'v'.repeat(31);
  i.prescriptions[0].patient.strasse = 's'.repeat(31);
  i.prescriptions[0].patient.plz     = '1'.repeat(8);
  i.prescriptions[0].patient.ort     = 'o'.repeat(26);
  const r = preflight(i);
  assert.ok(hasErr(r, 'P:01011'), 'Vorname');
  assert.ok(hasErr(r, 'P:01012'), 'Straße');
  assert.ok(hasErr(r, 'P:01013'), 'PLZ');
  assert.ok(hasErr(r, 'P:01014'), 'Ort');
});

// ---------------------------------------------------------------------------
// Rechnungsnummern (SLGA REC Kap. 5.5.2 / SLLA REC Kap. 5.5.3.1)
// ---------------------------------------------------------------------------

console.log('preflight — Rechnungsnummern');

test('Gegenprobe: R2026-W38-001 aus abrechnung.routes.js besteht alle Regeln', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'R2026-W38-001';
  const r = preflight(i);
  assert.equal(r.ok, true);
  assert.equal(hasErr(r, 'F:03002'), false);
  assert.equal(hasErr(r, 'F:03006'), false);
});

test('Sammelrechnungsnummer mit 15 Zeichen meldet F:03002', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'R2026-W38-00001'; // 15 Zeichen
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03002'));
  assert.equal(hasErr(r, 'F:03006'), false);
});

test('Sammelrechnungsnummer mit Leerzeichen meldet F:03006', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'RE 2026 001';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03006'));
  assert.equal(hasErr(r, 'F:03002'), false);
});

test('Sammelrechnungsnummer mit Sonderzeichen meldet F:03006', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'RE#2026';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03006'));
  assert.equal(hasErr(r, 'F:03002'), false);
});

test('Sammelrechnungsnummer mit Gliederungszeichen am Rand meldet F:03006', () => {
  for (const nr of ['-R2026', 'R2026-']) {
    const i = clone(validInput);
    i.rechnung.sammelRechnungsnummer = nr;
    const r = preflight(i);
    assert.equal(r.ok, false, nr);
    assert.ok(hasErr(r, 'F:03006'), nr);
    assert.equal(hasErr(r, 'F:03002'), false, nr);
  }
});

test('Sammelrechnungsnummer mit aufeinanderfolgenden Gliederungszeichen meldet F:03006', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'R2026--001';
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03006'));
  assert.equal(hasErr(r, 'F:03002'), false);
});

test('Sammelrechnungsnummer R2026/W38-001 mit gemischten Trennern ist zulaessig', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'R2026/W38-001';
  const r = preflight(i);
  assert.equal(r.ok, true);
  assert.equal(hasErr(r, 'F:03002'), false);
  assert.equal(hasErr(r, 'F:03006'), false);
});

test('Einzelrechnungsnummer 0 und 123456 fehlerfrei, 1234567 meldet F:03007', () => {
  const ok0 = clone(validInput);
  ok0.rechnung.einzelRechnungsnummer = '0';
  assert.equal(preflight(ok0).ok, true);

  const ok6 = clone(validInput);
  ok6.rechnung.einzelRechnungsnummer = '123456';
  assert.equal(preflight(ok6).ok, true);

  const zuLang = clone(validInput);
  zuLang.rechnung.einzelRechnungsnummer = '1234567';
  const r = preflight(zuLang);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03007'));
});

test('Sammelrechnungsnummer gleichzeitig zu lang und ungueltig formatiert meldet F:03002 und F:03006', () => {
  const i = clone(validInput);
  i.rechnung.sammelRechnungsnummer = 'RE 2026 W38 0001'; // 16 Zeichen + Leerzeichen
  const r = preflight(i);
  assert.equal(r.ok, false);
  assert.ok(hasErr(r, 'F:03002'), 'F:03002 bei Überlänge');
  assert.ok(hasErr(r, 'F:03006'), 'F:03006 bei unzulässigen Zeichen');
});

test('icdTerminal false -> Warnung V:01016, kein Fehler', () => {
  const i = clone(validInput);
  i.icdTerminal = { 'M54.5': false };
  const r = preflight(i);
  assert.equal(r.ok, true);
  assert.ok(r.warnings.some(w => w.code === 'V:01016'));
  assert.ok(!r.errors.some(e => e.code === 'V:01016'));
});

test('icdTerminal true/leer/fehlend -> keine V:01016', () => {
  const a = clone(validInput); a.icdTerminal = { 'M54.5': true };
  assert.ok(!preflight(a).warnings.some(w => w.code === 'V:01016'));
  const b = clone(validInput); b.icdTerminal = {};
  assert.ok(!preflight(b).warnings.some(w => w.code === 'V:01016'));
  assert.ok(!preflight(clone(validInput)).warnings.some(w => w.code === 'V:01016'));
});

test('E11.7- mit icdTerminal {"E11.7": false} -> genau eine V:01016 Warnung', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.icd10 = 'E11.7-';
  i.prescriptions[0].verordnung.icd10Liste = ['E11.7-'];
  i.icdTerminal = { 'E11.7': false };
  const r = preflight(i);
  const w16 = r.warnings.filter(w => w.code === 'V:01016');
  assert.equal(w16.length, 1);
  assert.ok(w16[0].message.includes('"E11.7"'));
  assert.ok(!w16[0].message.includes('E11.7-'));
  assert.equal(hasErr(r, 'V:01002'), false);
});

// ── S:01010/S:01012 Podologie (gkv-302 21.10.2026): 12 Kalenderwochen statt 14 Tage,
//    kein Ablauf ab Ausstellung (Podologie-Vertrag § 7 Abs. 7; HeilM-RL § 16 Abs. 4 S. 5) ──
/** @param {string[]} daten */
const podoPause = (daten) => {
  const i = podoFall({ icd10: 'E11.74', ausstellungsdatum: '2026-01-02' }, daten.map(d => [d, '78010']));
  i.prescriptions[0].tarif.abrechnungscode = '71';
  return preflight(i);
};
test('S:01010 Podologie: 6 Wochen Abstand ist zulässig, kein Ablauf ab Ausstellung', () => {
  const r = podoPause(['2026-01-05', '2026-02-16', '2026-03-30', '2026-05-11']);
  assert.ok(!hasErr(r, 'S:01010'), JSON.stringify(r.errors));
  assert.ok(!hasErr(r, 'S:01012'), JSON.stringify(r.errors));
});
test('S:01010 Podologie: genau 84 Tage gültig, 85 Tage ungültig', () => {
  assert.ok(!hasErr(podoPause(['2026-01-05', '2026-03-30']), 'S:01010'));
  const r = podoPause(['2026-01-05', '2026-03-31']);
  assert.ok(hasErr(r, 'S:01010'));
  const err = r.errors.find(e => e.code === 'S:01010');
  assert.ok(err);
  assert.match(err.message || JSON.stringify(r.errors), /Podologie-Vertrag § 7 Abs\. 7/);
});

test('ICD-10 Kennzeichen/Strich hinter den Zusätzen gültig (cold review 01.10.2026)', () => {
  for (const k of ['E11.40G†', 'M54.5G*', 'M17.1R†', 'E11.7-G', 'E11.7- G', 'E11.-G'])
    assert.equal(isValidIcd10(k), true, k);
  for (const k of ['E†11.40', 'E11.40††', 'M54.5-X', 'E11.4-0'])
    assert.equal(isValidIcd10(k), false, k);
});

// Ops #340: Die 12-Wochen-Mengenbemessung ist keine pauschale Ablaufregel.
// HeilM-RL iK 05.08.2025, § 7 Abs. 6/7 und § 13a Abs. 2; gkv-302 22.10.2026.
// Diese strukturellen Preflight-Fixtures sind keine fachliche Gesamtfreigabe.
for (const code of ['21', '22', '23', '24', '25', '26']) {
  test(`Ops #340: Abrechnungscode ${code} nicht pauschal nach 84 Tagen gesperrt`, () => {
    const i = clone(validInput);
    i.prescriptions[0].tarif.abrechnungscode = code;
    i.prescriptions[0].verordnung.ausstellungsdatum = '2026-01-02';
    i.prescriptions[0].sessions = Array.from({ length: 15 }, (_, k) => ({
      ...validInput.prescriptions[0].sessions[0],
      datumLeistung: new Date(Date.UTC(2026, 0, 5 + k * 7)).toISOString().slice(0, 10),
    }));
    const r = preflight(i);
    assert.equal(r.ok, true, JSON.stringify(r.errors));
    assert.ok(!hasErr(r, 'S:01012'));
  });
}

test('Ops #340: Nicht-Podo-Unterbrechung bleibt auch nach Tag 84 gesperrt', () => {
  const i = clone(validInput);
  i.prescriptions[0].verordnung.ausstellungsdatum = '2026-01-02';
  i.prescriptions[0].sessions = ['2026-03-30', '2026-04-14'].map(datumLeistung => ({
    ...validInput.prescriptions[0].sessions[0], datumLeistung,
  }));
  const r = preflight(i);
  assert.ok(hasErr(r, 'S:01010'), JSON.stringify(r.errors));
  assert.ok(!hasErr(r, 'S:01012'), JSON.stringify(r.errors));
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
