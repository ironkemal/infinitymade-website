// § 302 SGB V — Tests für zuzahlungsforderung-ursprung.js
//
// Ausführen: node --test api-backend/billing/dta/zuzahlungsforderung-ursprung.test.js

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDtaFile } from './builder.js';
import { podoFixture, physioFixture } from './fixtures.js';
import {
  parseOriginalDtaMessage,
  unescapeEdifact,
  komponentenTrennen,
  parseGermanAmount,
  toIsoDate,
  sha256Hex,
} from './zuzahlungsforderung-ursprung.js';

const TEST_OWNER_ID = '11111111-1111-4111-8111-111111111111';
const TEST_PATIENT_ID = '22222222-2222-4222-8222-222222222222';

const AUDIT_DATE = '2026-09-15';
const AUDIT_INSTANT = '2026-09-15T10:00:00.000Z'; // 12:00:00 MESZ am gleichen Berliner Tag

/** @typedef {Error & { status?: number, code?: string }} TestError */
/** @typedef {import('./preflight.js').DtaInput} DtaInput */
/** @typedef {DtaInput & { rechnung: DtaInput['rechnung'] & { datum: string }, prescriptions: Array<DtaInput['prescriptions'][number] & { verordnung: DtaInput['prescriptions'][number]['verordnung'] & { ausstellungsdatum: string } }> }} TestDtaInput */

/**
 * @param {unknown} fixture
 * @returns {TestDtaInput}
 */
function cloneFixture(fixture) {
  return /** @type {TestDtaInput} */ (structuredClone(fixture));
}

function makeValidProofKZ1({
  art = 'belastungsgrenze62',
  referenz = 'BEFR-2026-001',
  gueltigAb = '2026-01-01',
  gueltigBis = '2026-12-31',
  geprueftAm = AUDIT_DATE,
  geprueftZeitpunkt = AUDIT_INSTANT,
  prueferId = TEST_OWNER_ID,
  patientId = TEST_PATIENT_ID,
  kostentraegerIk = '101000000',
  bestaetigt = true,
} = {}) {
  return {
    art,
    referenz,
    gueltigAb,
    gueltigBis,
    geprueftAm,
    geprueftZeitpunkt,
    prueferId,
    patientId,
    kostentraegerIk,
    bestaetigt,
  };
}

function makeValidProofKZ2({
  art = 'zahlungsaufforderung43c',
  referenz = 'MAHN-2026-09-01',
  geprueftAm = AUDIT_DATE,
  geprueftZeitpunkt = AUDIT_INSTANT,
  prueferId = TEST_OWNER_ID,
  patientId = TEST_PATIENT_ID,
  kostentraegerIk = '101000000',
  bestaetigt = true,
  versandDatum = AUDIT_DATE,
  versandArt = 'post',
  nachweisBeigefuegtBestaetigt = true,
  erfolgloserEinzugBestaetigt = true,
} = {}) {
  return {
    art,
    referenz,
    geprueftAm,
    geprueftZeitpunkt,
    prueferId,
    patientId,
    kostentraegerIk,
    bestaetigt,
    versandDatum,
    versandArt,
    nachweisBeigefuegtBestaetigt,
    erfolgloserEinzugBestaetigt,
  };
}

function makeValidProofKZ5({
  art = 'statuswechsel_jahreswechsel',
  referenz = 'STATUS-2026-X1',
  gueltigAb = '2026-01-01',
  gueltigBis = '2026-08-25',
  statusWechselDatum = '2026-08-26',
  zahlungsaufforderungReferenz = 'MAHN-2026-08-44',
  zahlungsaufforderungDatum = '2026-08-27',
  originalAbzugBestaetigt = true,
  geprueftAm = AUDIT_DATE,
  geprueftZeitpunkt = AUDIT_INSTANT,
  prueferId = TEST_OWNER_ID,
  patientId = TEST_PATIENT_ID,
  kostentraegerIk = '101000000',
  bestaetigt = true,
} = {}) {
  return {
    art,
    referenz,
    gueltigAb,
    gueltigBis,
    statusWechselDatum,
    zahlungsaufforderungReferenz,
    zahlungsaufforderungDatum,
    originalAbzugBestaetigt,
    geprueftAm,
    geprueftZeitpunkt,
    prueferId,
    patientId,
    kostentraegerIk,
    bestaetigt,
  };
}

test('1. EDIFACT-Hilfsfunktionen: Entwertung, Trennung und strikte Kalenderprüfung', () => {
  // Entwertung
  assert.equal(unescapeEdifact('Müller?+Sohn'), 'Müller+Sohn');
  assert.equal(unescapeEdifact('Fragezeichen??'), 'Fragezeichen?');
  assert.equal(unescapeEdifact('Komma?,getrennt'), 'Komma,getrennt');
  assert.equal(unescapeEdifact('Doppelpunkt?:test'), 'Doppelpunkt:test');
  assert.equal(unescapeEdifact("Apostroph?'test"), "Apostroph'test");
  assert.equal(unescapeEdifact(''), '');
  assert.equal(unescapeEdifact(/** @type {string} */ (/** @type {unknown} */ (null))), '');

  // Komponenten-Trennung
  assert.deepEqual(komponentenTrennen('A:B:C').map(unescapeEdifact), ['A', 'B', 'C']);
  assert.deepEqual(komponentenTrennen('A?:B:C').map(unescapeEdifact), ['A:B', 'C']);
  assert.deepEqual(komponentenTrennen('Single').map(unescapeEdifact), ['Single']);

  // Betragsparsing
  assert.equal(parseGermanAmount('28,90'), 28.90);
  assert.equal(parseGermanAmount('0,00'), 0);
  assert.equal(parseGermanAmount('10'), 10.00);
  assert.equal(parseGermanAmount('-5,50'), -5.50);
  assert.ok(Number.isNaN(parseGermanAmount('')));
  assert.ok(Number.isNaN(parseGermanAmount(/** @type {string} */ (/** @type {unknown} */ (null)))));
  assert.throws(() => parseGermanAmount('abc'), (/** @type {TestError} */ err) => err.status === 422);

  // Datum & Kalenderprüfung
  assert.equal(toIsoDate('20260828'), '2026-08-28');
  assert.equal(toIsoDate('2026-08-28'), '2026-08-28');
  assert.equal(toIsoDate(''), '');
  assert.equal(toIsoDate(/** @type {string} */ (/** @type {unknown} */ (null))), '');
  // Feb 31 wird strikt abgewiesen
  assert.throws(() => toIsoDate('20260231'), (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'INVALID_CALENDAR_DATE');
    return true;
  });
  assert.throws(() => toIsoDate('2026-02-31'), (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'INVALID_CALENDAR_DATE');
    return true;
  });
});

test('2. Roundtrip Builder -> Parser -> VKZ03 Builder mit allen Snapshot-Pflichtfeldern und Hash', () => {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  f.empfaenger.ik = '108310400';
  f.prescriptions[0].verordnung.kostentraegerIk = '108310400';
  f.prescriptions[0].verordnung.krankenkasseIk = '108310400';

  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const sourceHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: '108310400',
    dta_sha256: hash,
    owner_id: TEST_OWNER_ID,
  };
  const sourceZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    kostentraeger_ik: '108310400',
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader,
    sourceZeile,
    reason: 'KZ2',
    currentSenderIk: '800000000',
    nachweisPruefung: makeValidProofKZ2({ kostentraegerIk: '108310400' }),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });

  assert.equal(parsed.reason, 'KZ2');
  assert.equal(parsed.claimAmount, 12.89);
  assert.equal(parsed.prozClaim, 2.89);
  assert.equal(parsed.pauschClaim, 10.00);
  assert.equal(parsed.ursprung.senderIk, '800000000');
  assert.equal(parsed.ursprung.sammelRechnungsnummer, f.rechnung.sammelRechnungsnummer);
  assert.equal(parsed.ursprung.belegnummer, f.prescriptions[0].patient.belegnummer);

  // VKZ 03 Builder-Roundtrip
  const vkz03 = buildDtaFile({
    preflight: false,
    absender: f.absender,
    empfaenger: f.empfaenger,
    rechnung: {
      sammelRechnungsnummer: 'R2026-W40-001',
      einzelRechnungsnummer: '0',
      datum: new Date('2026-10-02'),
      datennummer: 1,
      rechnungsart: '1',
    },
    prescriptions: [parsed.prescription],
    kind: 'echt',
    vkz: '03',
    transfernummer: 1,
    rechnungssteller: {
      name: f.absender.name,
      telefon: '0224112345',
    },
  });

  assert.ok(vkz03.content.includes("FKT+03+"));
  assert.ok(vkz03.content.includes("URI+800000000+"));
  assert.ok(vkz03.content.includes("GZF+12,89+2,89+10,00'"));
});

test('2b. Sammelrechnung: der Ursprungsbeleg wird unter seiner Einzelnummer :2 gefunden, unter :1 nicht', () => {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  f.prescriptions = ['101000001', '101000002'].map((karte, i) => {
    const p = structuredClone(f.prescriptions[0]);
    p.patient.belegnummer = `000003${i}`;
    p.verordnung.krankenkasseIk = karte;
    return p;
  });
  const built = buildDtaFile(f);
  assert.deepEqual(built.gruppen.map(g => g.einzelRechnungsnummer), ['1', '2']);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));
  const kostentraegerIk = String(f.prescriptions[1].verordnung.kostentraegerIk);
  const lies = (/** @type {string} */ einzel) => parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: { rechnungsnummer: f.rechnung.sammelRechnungsnummer, rechnungsdatum: f.rechnung.datum, kostentraeger_ik: kostentraegerIk, dta_sha256: hash, owner_id: TEST_OWNER_ID },
    sourceZeile: {
      einzel_rechnungsnummer: einzel, belegnummer: '0000031', versichertennummer: f.prescriptions[1].patient.kvnr,
      verordnungsdatum: f.prescriptions[1].verordnung.ausstellungsdatum, kostentraeger_ik: kostentraegerIk,
      brutto_eur: 28.90, zuzahlung_eur: 12.89, netto_eur: 16.01, patient_id: TEST_PATIENT_ID, owner_id: TEST_OWNER_ID,
    },
    reason: 'KZ2',
    currentSenderIk: String(f.absender.ik),
    nachweisPruefung: makeValidProofKZ2({ kostentraegerIk }),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });
  const parsed = lies('2');
  assert.equal(parsed.ursprung.belegnummer, '0000031');
  assert.equal(parsed.ursprung.einzelRechnungsnummer, '2');
  assert.throws(() => lies('1'), (/** @type {TestError} */ err) => err.code === 'ORIGINAL_LINE_NOT_FOUND');

  // Die Forderung selbst betrifft einen Beleg, bleibt also ohne Sammelrechnung und nennt den Ursprung mit :2.
  const vkz03 = buildDtaFile({
    preflight: false, absender: f.absender, empfaenger: f.empfaenger, kind: 'echt', vkz: '03', transfernummer: 1,
    rechnung: { sammelRechnungsnummer: 'R2026-W40-001', einzelRechnungsnummer: '0', datum: new Date('2026-10-02'), datennummer: 1, rechnungsart: '1' },
    prescriptions: [parsed.prescription], rechnungssteller: { name: String(f.absender.name), telefon: '0224112345' },
  });
  assert.equal(vkz03.messageCount, 2);
  assert.match(vkz03.content, new RegExp(`URI\\+${f.absender.ik}\\+${f.rechnung.sammelRechnungsnummer}:2\\+`));
});

test('3. Negativtest optionalhash: Fehlende oder ungültige SHA-256 Prüfsumme wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
  };

  // Ohne expectedSha256
  assert.throws(() => {
    parseOriginalDtaMessage(/** @type {Parameters<typeof parseOriginalDtaMessage>[0]} */ (/** @type {unknown} */ ({
      dtaContent: Buffer.from(built.content, 'latin1'),
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
    })));
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'DTA_HASH_REQUIRED');
    assert.equal(err.status, 422);
    return true;
  });

  // Ungültiger Hash (nicht 64 Hex-Zeichen)
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: 'nicht-64-hex',
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'DTA_HASH_REQUIRED');
    assert.equal(err.status, 422);
    return true;
  });

  // Abweichender Hash
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: '0000000000000000000000000000000000000000000000000000000000000000',
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'DTA_HASH_MISMATCH');
    assert.equal(err.status, 422);
    return true;
  });
});

test('4. Negativtest missinginvoice: Fehlende Rechnungsnummer im Header wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: '', // Leer!
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'MISSING_INVOICE_NUMBER');
    assert.equal(err.status, 422);
    return true;
  });
});

test('5. Negativtest KVNR: Fehlende KVNR im Beleg wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: '', // Leer!
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'MISSING_KVNR');
    assert.equal(err.status, 422);
    return true;
  });
});

test('6. Negativtest Feb31: Ungültiges Kalenderdatum in DTA wird strikt mit 422 abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  // Rechnungsdatum im REC auf 2026-02-31 manipulieren
  const badDta = built.content.replace("20260828+1'", "20260231+1'");
  const hash = sha256Hex(Buffer.from(badDta, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(badDta, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: '2026-02-31',
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'INVALID_CALENDAR_DATE');
    assert.equal(err.status, 422);
    return true;
  });
});

test('7. Negativtest negativeprice: Nicht-positiver Einzelbetrag in EHE wird mit 422 abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  // EHE Einzelbetrag von 28,90 auf -28,90 manipulieren (in EHE)
  const badDta = built.content.replace("+1,00+28,90+", "+1,00+-28,90+");
  const hash = sha256Hex(Buffer.from(badDta, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(badDta, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    // Strict byte grammar now rejects this malformed source before domain extraction.
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    assert.equal(err.status, 422);
    return true;
  });
});

test('8. Negativtest missingBES: Unvollständiges BES-Segment wird mit 422 abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  // BES verstümmeln: Pauschale und Prozent fehlen (nur Brutto)
  const badDta = built.content.replace("BES+28,90+12,89+2,89+10,00'", "BES+28,90'");
  const hash = sha256Hex(Buffer.from(badDta, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(badDta, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    assert.equal(err.status, 422);
    return true;
  });
});

test('9. Negativtest money mismatch: Abweichung zwischen Schnappschuss und DTA wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 30.00, // Weicht von 28,90 ab!
        zuzahlung_eur: 12.89,
        netto_eur: 17.11,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'SNAPSHOT_MONEY_MISMATCH');
    assert.equal(err.status, 422);
    return true;
  });
});

test('10. Negativtest removedEHEcopay: Fehlender EHE-Zuzahlungsbetrag wird mit 422 abgewiesen (kein 10% Erfinden)', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  // Feld 6 im EHE entfernen: +20260828+2,89' -> +20260828+'
  const badDta = built.content.replace("+20260828+2,89'", "+20260828+'");
  const hash = sha256Hex(Buffer.from(badDta, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(badDta, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    // Strict byte grammar now rejects this malformed source before domain extraction.
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    assert.equal(err.status, 422);
    return true;
  });
});

test('11. Negativtest secondDIAtext: Zweiter Diagnosetext wird mit UNSUPPORTED_ORIGINAL_SEGMENT abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  // Zweites DIA-Segment mit Diagnosetext einfügen und UNT-Segmentzähler um 1 erhöhen
  const badDta = built.content
    .replace("DIA+E11.40'", "DIA+E11.40+Erster Text'DIA+E11.41+Zweiter Text'")
    .replace("UNT+000010", "UNT+000011");
  const hash = sha256Hex(Buffer.from(badDta, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(badDta, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'UNSUPPORTED_ORIGINAL_SEGMENT');
    assert.equal(err.status, 422);
    assert.match(err.message, /Mehrere Diagnosetexte/);
    return true;
  });
});

test('12. Negativtest multipleTXT: Mehrere TXT-Segmente zu einer EHE werden mit 422 abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  // Nach EHE zwei TXT-Segmente einfügen und UNT-Segmentzähler um 2 erhöhen
  const badDta = built.content
    .replace(
      "EHE+71:00501+78010+1,00+28,90+20260828+2,89'",
      "EHE+71:00501+78010+1,00+28,90+20260828+2,89'TXT+Hinweis 1'TXT+Hinweis 2'"
    )
    .replace("UNT+000010", "UNT+000012");
  const hash = sha256Hex(Buffer.from(badDta, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(badDta, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
    });
  }, (/** @type {TestError} */ err) => {
    // Strict byte grammar now rejects this malformed source before domain extraction.
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    assert.equal(err.status, 422);
    assert.match(err.message, /syntaktisch beschädigt/);
    return true;
  });
});

test('13. Negativtest partialindices: Teilselektionen bei KZ1 und KZ2 werden strikt abgewiesen', () => {
  const f = cloneFixture(physioFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 135.00,
    zuzahlung_eur: 23.50,
    netto_eur: 111.50,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // KZ2 mit nur 3 von 6 Positionen
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      selectedSessionIndices: [0, 1, 2],
      nachweisPruefung: makeValidProofKZ2({ kostentraegerIk: f.prescriptions[0].verordnung.kostentraegerIk }),
      verifiedSourcePatientId: TEST_PATIENT_ID,
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'PARTIAL_SELECTION_REJECTED');
    assert.equal(err.status, 422);
    return true;
  });

  // KZ1 mit nur 1 von 6 Positionen
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      selectedSessionIndices: [0],
      nachweisPruefung: makeValidProofKZ1({
        gueltigAb: '2026-05-01',
        gueltigBis: '2026-05-31',
        kostentraegerIk: f.prescriptions[0].verordnung.kostentraegerIk,
      }),
      verifiedSourcePatientId: TEST_PATIENT_ID,
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'PARTIAL_SELECTION_REJECTED');
    assert.equal(err.status, 422);
    return true;
  });
});

test('14. Negativtest falseproof: Unbestätigter oder fehlerhafter Nachweis wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // bestaetigt=false
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({ bestaetigt: false }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    return true;
  });

  // Falsche Nachweisart
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({ art: 'falsche_art' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    return true;
  });
});

test('15. Negativtest periodgap: Behandlungsdatum außerhalb des Befreiungszeitraums wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  // Leistung ist am 2026-08-28; Nachweis gilt nur bis 2026-08-27
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
        owner_id: TEST_OWNER_ID,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
        patient_id: TEST_PATIENT_ID,
        owner_id: TEST_OWNER_ID,
      },
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({ gueltigAb: '2026-01-01', gueltigBis: '2026-08-27' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    assert.match(err.message, /liegt außerhalb des verifizierten Befreiungszeitraums/);
    return true;
  });
});

test('16. Negativtest wrongpatientIK: Falsche Patienten-ID oder Kostenträger-IK im Nachweis wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // Abweichende Patienten-ID
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({ patientId: '33333333-3333-4333-8333-333333333333' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    assert.match(err.message, /Patienten-ID/);
    return true;
  });

  // Abweichende Kostenträger-IK
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({ kostentraegerIk: '999999999' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    assert.match(err.message, /Kostenträger-IK/);
    return true;
  });
});

test('17. Negativtest auditor: Ungültige Prüfer-ID oder zukünftiger Prüfzeitpunkt wird abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // Nicht-UUID als Prüfer-ID
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({ prueferId: 'keine-uuid' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    return true;
  });

  // Zukünftiges Datum
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ1',
      nachweisPruefung: makeValidProofKZ1({
        geprueftAm: '2099-01-01',
        geprueftZeitpunkt: '2099-01-01T10:00:00.000Z',
      }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'EXEMPTION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    assert.match(err.message, /Zukunft/);
    return true;
  });
});

test('18. Negativtest KZ5selectedwithoutproof: KZ5 ohne Nachweis wird strikt abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
        owner_id: TEST_OWNER_ID,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
        patient_id: TEST_PATIENT_ID,
        owner_id: TEST_OWNER_ID,
      },
      reason: 'KZ5',
      selectedSessionIndices: [0],
      // Kein nachweisPruefung!
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.code, 'YEAR_TRANSITION_EVIDENCE_UNVERIFIED');
    assert.equal(err.status, 422);
    return true;
  });
});

test('19. Positivtest KZ1 mit vollständigem manuellem Nachweis (belastungsgrenze62)', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: {
      rechnungsnummer: f.rechnung.sammelRechnungsnummer,
      rechnungsdatum: f.rechnung.datum,
      kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      owner_id: TEST_OWNER_ID,
    },
    sourceZeile: {
      einzel_rechnungsnummer: '0',
      belegnummer: f.prescriptions[0].patient.belegnummer,
      versichertennummer: f.prescriptions[0].patient.kvnr,
      verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
      brutto_eur: 28.90,
      zuzahlung_eur: 12.89,
      netto_eur: 16.01,
      patient_id: TEST_PATIENT_ID,
      owner_id: TEST_OWNER_ID,
    },
    reason: 'KZ1',
    nachweisPruefung: makeValidProofKZ1({
      gueltigAb: '2026-01-01',
      gueltigBis: '2026-12-31',
    }),
  });

  assert.equal(parsed.reason, 'KZ1');
  assert.equal(parsed.prescription.verordnung.zuzahlungskennzeichen, '1');
  assert.equal(parsed.claimAmount, 12.89);
  assert.equal(parsed.prozClaim, 2.89);
  assert.equal(parsed.pauschClaim, 10.00);
});

test('20. Positivtest KZ5 mit vollständigem manuellem Nachweis (statuswechsel_jahreswechsel)', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const proof = makeValidProofKZ5({
    gueltigAb: '2026-01-01',
    gueltigBis: '2026-08-25',
    statusWechselDatum: '2026-08-26',
    zahlungsaufforderungReferenz: 'ZA-2026-08-001',
    zahlungsaufforderungDatum: '2026-08-27',
  });

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: {
      rechnungsnummer: f.rechnung.sammelRechnungsnummer,
      rechnungsdatum: f.rechnung.datum,
      kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
      owner_id: TEST_OWNER_ID,
    },
    sourceZeile: {
      einzel_rechnungsnummer: '0',
      belegnummer: f.prescriptions[0].patient.belegnummer,
      versichertennummer: f.prescriptions[0].patient.kvnr,
      verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
      brutto_eur: 28.90,
      zuzahlung_eur: 12.89,
      netto_eur: 16.01,
      patient_id: TEST_PATIENT_ID,
      owner_id: TEST_OWNER_ID,
    },
    reason: 'KZ5',
    selectedSessionIndices: [0], // Position 0 ist am 2026-08-28 (> 2026-08-26)
    nachweisPruefung: proof,
  });

  assert.equal(parsed.reason, 'KZ5');
  assert.equal(parsed.prescription.verordnung.zuzahlungskennzeichen, '5');
  assert.equal(parsed.claimAmount, 12.89);
  assert.equal(parsed.prozClaim, 2.89);
  assert.equal(parsed.pauschClaim, 10.00);
});

test('21. Ursprungsrechnung mit VKZ ungleich 01 wird strikt abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const modifiedContent = built.content.replace("FKT+01++123456789+101000000+101000000'", "FKT+02++123456789+101000000+101000000'");
  const hash = sha256Hex(Buffer.from(modifiedContent, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(modifiedContent, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: '101000000',
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
      },
      reason: 'KZ2',
      currentSenderIk: f.absender.ik,
    });
  }, (/** @type {TestError} */ err) => {
    // Strict byte grammar now rejects this malformed source before domain extraction.
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    assert.equal(err.status, 422);
    assert.match(err.message, /syntaktisch beschädigt/);
    return true;
  });
});

test('22. Strikte Mengen- und Betragsvalidierung (keine nicht-positive Menge)', () => {
  const rawBadAnzahl = "UNB+UNOC:3+800000000+108310400+261002:1200+00001++B'UNH+000001+SLLA:21:0:0'FKT+01++800000000+108310400+108310400'REC+R2026-W40-001:0+20261001+1'INV+X123456789+10000+00+B001'NAD+Muster+Max+19800101+Musterweg 1+80331+München+D'ZHE+999999999+999999999+20260901+3+WS+01+++++0+0+0000++0+1+1'DIA+M54.5'EHE+22:00000+20501+0+50,00+20260905+5,00'BES+50,00+15,00+5,00+10,00'UNT+000010+000001'UNZ+000001+00001'";
  const hash = sha256Hex(Buffer.from(rawBadAnzahl, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(rawBadAnzahl, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: 'R2026-W40-001',
        rechnungsdatum: '2026-10-01',
        kostentraeger_ik: '108310400',
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: 'B001',
        versichertennummer: 'X123456789',
        verordnungsdatum: '2026-09-01',
        brutto_eur: 50.00,
        zuzahlung_eur: 15.00,
        netto_eur: 35.00,
      },
      reason: 'KZ2',
      currentSenderIk: '800000000',
    });
  }, (/** @type {TestError} */ err) => {
    // Strict byte grammar now rejects this malformed source before domain extraction.
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    assert.match(err.message, /syntaktisch beschädigt/);
    return true;
  });
});

test('23. Mehrere Tarife in einer Verordnung werden strikt abgewiesen', () => {
  const rawMultiTarif = "UNB+UNOC:3+800000000+108310400+261002:1200+00001++B'UNH+000001+SLLA:21:0:0'FKT+01++800000000+108310400+108310400'REC+R2026-W40-001:0+20261001+1'INV+X123456789+10000+00+B001'NAD+Muster+Max+19800101+Musterweg 1+80331+München+D'ZHE+999999999+999999999+20260901+3+WS+01+++++0+0+0000++0+1+1'DIA+M54.5'EHE+22:00001+20501+1,00+25,00+20260905+2,50'EHE+22:00002+20502+1,00+25,00+20260906+2,50'BES+50,00+15,00+5,00+10,00'UNT+000011+000001'UNZ+000001+00001'";
  const hash = sha256Hex(Buffer.from(rawMultiTarif, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(rawMultiTarif, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: 'R2026-W40-001',
        rechnungsdatum: '2026-10-01',
        kostentraeger_ik: '108310400',
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: 'B001',
        versichertennummer: 'X123456789',
        verordnungsdatum: '2026-09-01',
        brutto_eur: 50.00,
        zuzahlung_eur: 15.00,
        netto_eur: 35.00,
      },
      reason: 'KZ2',
      currentSenderIk: '800000000',
    });
  }, (/** @type {TestError} */ err) => {
    // Strict byte grammar now rejects this malformed source before domain extraction.
    assert.equal(err.code, 'DTA_SYNTAX_ERROR');
    return true;
  });
});

test('24. Negativtest sourceconflict owner: Abweichende Inhaber-IDs in Ursprungskopf und Zeile werden abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
        owner_id: TEST_OWNER_ID,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
        patient_id: TEST_PATIENT_ID,
        owner_id: '99999999-9999-4999-8999-999999999999', // Konflikt!
      },
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2(),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /Widersprüchliche Inhaber/);
    return true;
  });
});

test('25. Negativtest sourceconflict patient: Abweichende Patienten-IDs zwischen Zeile und verifiedSourcePatientId werden abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
        owner_id: TEST_OWNER_ID,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
        patient_id: TEST_PATIENT_ID,
        owner_id: TEST_OWNER_ID,
      },
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2(),
      verifiedSourcePatientId: '88888888-8888-4888-8888-888888888888', // Konflikt mit TEST_PATIENT_ID!
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /Widersprüchliche Patienten-IDs/);
    return true;
  });
});

test('26. Negativtest duplicate indices: Doppelte Sitzungsindizes werden strikt abgewiesen (kein stilles Entdoppeln)', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
        owner_id: TEST_OWNER_ID,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
        patient_id: TEST_PATIENT_ID,
        owner_id: TEST_OWNER_ID,
      },
      reason: 'KZ2',
      selectedSessionIndices: [0, 0], // Doppelt!
      nachweisPruefung: makeValidProofKZ2(),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'DUPLICATE_SESSION_INDICES');
    return true;
  });
});

test('27. Negativtest missingproof2: Grund 2 ohne Nachweis wird mit PAYMENT_DEMAND_EVIDENCE_UNVERIFIED abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: {
        rechnungsnummer: f.rechnung.sammelRechnungsnummer,
        rechnungsdatum: f.rechnung.datum,
        kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
        owner_id: TEST_OWNER_ID,
      },
      sourceZeile: {
        einzel_rechnungsnummer: '0',
        belegnummer: f.prescriptions[0].patient.belegnummer,
        versichertennummer: f.prescriptions[0].patient.kvnr,
        verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
        brutto_eur: 28.90,
        zuzahlung_eur: 12.89,
        netto_eur: 16.01,
        patient_id: TEST_PATIENT_ID,
        owner_id: TEST_OWNER_ID,
      },
      reason: 'KZ2',
      // Kein nachweisPruefung!
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    return true;
  });
});

test('28. Negativtest proof2keys: Unerwartete oder fehlende Schlüssel bei Grund 2 werden abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // Unerwarteter Schlüssel (gueltigAb darf bei Grund 2 nicht existieren)
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: {
        ...makeValidProofKZ2(),
        gueltigAb: '2026-01-01',
      },
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    assert.match(err.message, /Unerwarteter Schlüssel/);
    return true;
  });

  // Fehlender Pflichtschlüssel (versandArt fehlt)
  /** @type {Record<string, unknown>} */
  const proofWithoutVersandArt = makeValidProofKZ2();
  delete proofWithoutVersandArt.versandArt;
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: /** @type {Parameters<typeof parseOriginalDtaMessage>[0]['nachweisPruefung']} */ (proofWithoutVersandArt),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    assert.match(err.message, /Pflichtfeld "versandArt" im Nachweisobjekt fehlt/);
    return true;
  });
});

test('29. Negativtest Grund-2-Felder: Ungültige versandArt, Versand nach Prüfung und unbestätigte Flags werden abgewiesen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // Ungültige versandArt ('brieftaube')
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({ versandArt: 'brieftaube' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    assert.match(err.message, /Ungültige Versandart/);
    return true;
  });

  // Versand darf nicht nach dem Prüftag liegen; frühere Versandtage sind zulässig.
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({ versandDatum: '2026-09-16', geprueftAm: '2026-09-15' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    assert.match(err.message, /darf nicht nach dem Prüfdatum/);
    return true;
  });

  // nachweisBeigefuegtBestaetigt = false
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({ nachweisBeigefuegtBestaetigt: false }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    assert.match(err.message, /Beifügung des Nachweises/);
    return true;
  });

  // erfolgloserEinzugBestaetigt = false
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({ erfolgloserEinzugBestaetigt: false }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.equal(err.code, 'PAYMENT_DEMAND_EVIDENCE_UNVERIFIED');
    assert.match(err.message, /erfolglose Einzug/);
    return true;
  });
});

test('30. Strikte Nachweis-String-Validierung: Datumsstrings und 9-stellige IK-Prüfung', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // Nicht 9-stellige IK (z.B. '1010')
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({ kostentraegerIk: '1010' }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /9-stelliger Ziffernstring/);
    return true;
  });

  // Numerische IK statt String
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({ kostentraegerIk: /** @type {string} */ (/** @type {unknown} */ (101000000)) }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /9-stelliger Ziffernstring/);
    return true;
  });

  // Feb 31 im Nachweisdatum
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({
        geprueftAm: '2026-02-31',
        geprueftZeitpunkt: '2026-02-31T10:00:00.000Z',
        versandDatum: '2026-02-31',
      }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /kein gültiger ISO-Kalendertag/);
    return true;
  });
});

test('31. Zeitstempel-, Zeitzonen- und 24h-Guard-Regressionen', () => {
  const f = cloneFixture(podoFixture);
  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const baseHeader = {
    rechnungsnummer: f.rechnung.sammelRechnungsnummer,
    rechnungsdatum: f.rechnung.datum,
    kostentraeger_ik: f.prescriptions[0].verordnung.kostentraegerIk,
    owner_id: TEST_OWNER_ID,
  };
  const baseZeile = {
    einzel_rechnungsnummer: '0',
    belegnummer: f.prescriptions[0].patient.belegnummer,
    versichertennummer: f.prescriptions[0].patient.kvnr,
    verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
    brutto_eur: 28.90,
    zuzahlung_eur: 12.89,
    netto_eur: 16.01,
    patient_id: TEST_PATIENT_ID,
    owner_id: TEST_OWNER_ID,
  };

  // Zeitzonen-Mismatch: 2026-09-14T23:30:00.000Z ist in Berlin (MESZ = UTC+2) bereits der 2026-09-15
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({
        geprueftAm: '2026-09-14',
        geprueftZeitpunkt: '2026-09-14T23:30:00.000Z',
        versandDatum: '2026-09-14',
      }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /stimmt nicht mit dem Prüfdatum/);
    return true;
  });

  // 24h Guard: Stunde 25
  assert.throws(() => {
    parseOriginalDtaMessage({
      dtaContent: Buffer.from(built.content, 'latin1'),
      expectedSha256: hash,
      sourceHeader: baseHeader,
      sourceZeile: baseZeile,
      reason: 'KZ2',
      nachweisPruefung: makeValidProofKZ2({
        geprueftAm: '2026-09-15',
        geprueftZeitpunkt: '2026-09-15T25:00:00.000Z',
        versandDatum: '2026-09-15',
      }),
    });
  }, (/** @type {TestError} */ err) => {
    assert.equal(err.status, 422);
    assert.match(err.message, /24h-Guard/);
    return true;
  });
});

test('32. Positivtest Grund 2: Roundtrip Builder -> Parser -> VKZ03 Builder mit tatsächlichem buildDtaFile', () => {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  f.empfaenger.ik = '108310400';
  f.prescriptions[0].verordnung.kostentraegerIk = '108310400';
  f.prescriptions[0].verordnung.krankenkasseIk = '108310400';

  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: {
      rechnungsnummer: f.rechnung.sammelRechnungsnummer,
      rechnungsdatum: f.rechnung.datum,
      kostentraeger_ik: '108310400',
      owner_id: TEST_OWNER_ID,
    },
    sourceZeile: {
      einzel_rechnungsnummer: '0',
      belegnummer: f.prescriptions[0].patient.belegnummer,
      versichertennummer: f.prescriptions[0].patient.kvnr,
      verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
      kostentraeger_ik: '108310400',
      brutto_eur: 28.90,
      zuzahlung_eur: 12.89,
      netto_eur: 16.01,
      patient_id: TEST_PATIENT_ID,
      owner_id: TEST_OWNER_ID,
    },
    reason: '2',
    currentSenderIk: '800000000',
    nachweisPruefung: makeValidProofKZ2({ kostentraegerIk: '108310400' }),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });

  assert.equal(parsed.reason, 'KZ2');
  assert.equal(parsed.prescription.verordnung.zuzahlungskennzeichen, '2');
  assert.equal(parsed.claimAmount, 12.89);

  const vkz03 = buildDtaFile({
    preflight: false,
    absender: f.absender,
    empfaenger: f.empfaenger,
    rechnung: {
      sammelRechnungsnummer: 'R2026-W40-002',
      einzelRechnungsnummer: '0',
      datum: new Date('2026-10-02'),
      datennummer: 2,
      rechnungsart: '1',
    },
    prescriptions: [parsed.prescription],
    kind: 'echt',
    vkz: '03',
    transfernummer: 2,
    rechnungssteller: {
      name: f.absender.name,
      telefon: '0224112345',
    },
  });

  assert.ok(vkz03.content.includes("FKT+03+"));
  assert.ok(vkz03.content.includes("URI+800000000+"));
  assert.ok(vkz03.content.includes("GZF+12,89+2,89+10,00'"));
});

test('33. Positivtest Grund 1: Roundtrip Builder -> Parser -> VKZ03 Builder mit tatsächlichem buildDtaFile', () => {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  f.empfaenger.ik = '108310400';
  f.prescriptions[0].verordnung.kostentraegerIk = '108310400';
  f.prescriptions[0].verordnung.krankenkasseIk = '108310400';

  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: {
      rechnungsnummer: f.rechnung.sammelRechnungsnummer,
      rechnungsdatum: f.rechnung.datum,
      kostentraeger_ik: '108310400',
      owner_id: TEST_OWNER_ID,
    },
    sourceZeile: {
      einzel_rechnungsnummer: '0',
      belegnummer: f.prescriptions[0].patient.belegnummer,
      versichertennummer: f.prescriptions[0].patient.kvnr,
      verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
      kostentraeger_ik: '108310400',
      brutto_eur: 28.90,
      zuzahlung_eur: 12.89,
      netto_eur: 16.01,
      patient_id: TEST_PATIENT_ID,
      owner_id: TEST_OWNER_ID,
    },
    reason: 'KZ1',
    currentSenderIk: '800000000',
    nachweisPruefung: makeValidProofKZ1({
      kostentraegerIk: '108310400',
      gueltigAb: '2026-01-01',
      gueltigBis: '2026-12-31',
    }),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });

  assert.equal(parsed.reason, 'KZ1');
  assert.equal(parsed.prescription.verordnung.zuzahlungskennzeichen, '1');

  const vkz03 = buildDtaFile({
    preflight: false,
    absender: f.absender,
    empfaenger: f.empfaenger,
    rechnung: {
      sammelRechnungsnummer: 'R2026-W40-003',
      einzelRechnungsnummer: '0',
      datum: new Date('2026-10-02'),
      datennummer: 3,
      rechnungsart: '1',
    },
    prescriptions: [parsed.prescription],
    kind: 'echt',
    vkz: '03',
    transfernummer: 3,
    rechnungssteller: {
      name: f.absender.name,
      telefon: '0224112345',
    },
  });

  assert.ok(vkz03.content.includes("FKT+03+"));
  assert.ok(vkz03.content.includes("URI+800000000+"));
  assert.ok(vkz03.content.includes("GZF+12,89+2,89+10,00'"));
});

test('34. Positivtest Grund 5: Roundtrip Builder -> Parser -> VKZ03 Builder mit tatsächlichem buildDtaFile', () => {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  f.empfaenger.ik = '108310400';
  f.prescriptions[0].verordnung.kostentraegerIk = '108310400';
  f.prescriptions[0].verordnung.krankenkasseIk = '108310400';

  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: {
      rechnungsnummer: f.rechnung.sammelRechnungsnummer,
      rechnungsdatum: f.rechnung.datum,
      kostentraeger_ik: '108310400',
      owner_id: TEST_OWNER_ID,
    },
    sourceZeile: {
      einzel_rechnungsnummer: '0',
      belegnummer: f.prescriptions[0].patient.belegnummer,
      versichertennummer: f.prescriptions[0].patient.kvnr,
      verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
      kostentraeger_ik: '108310400',
      brutto_eur: 28.90,
      zuzahlung_eur: 12.89,
      netto_eur: 16.01,
      patient_id: TEST_PATIENT_ID,
      owner_id: TEST_OWNER_ID,
    },
    reason: '5',
    selectedSessionIndices: [0],
    currentSenderIk: '800000000',
    nachweisPruefung: makeValidProofKZ5({
      kostentraegerIk: '108310400',
      gueltigAb: '2026-01-01',
      gueltigBis: '2026-08-25',
      statusWechselDatum: '2026-08-26',
      zahlungsaufforderungReferenz: 'ZA-2026-08-001',
      zahlungsaufforderungDatum: '2026-08-27',
    }),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });

  assert.equal(parsed.reason, 'KZ5');
  assert.equal(parsed.prescription.verordnung.zuzahlungskennzeichen, '5');

  const vkz03 = buildDtaFile({
    preflight: false,
    absender: f.absender,
    empfaenger: f.empfaenger,
    rechnung: {
      sammelRechnungsnummer: 'R2026-W40-004',
      einzelRechnungsnummer: '0',
      datum: new Date('2026-10-02'),
      datennummer: 4,
      rechnungsart: '1',
    },
    prescriptions: [parsed.prescription],
    kind: 'echt',
    vkz: '03',
    transfernummer: 4,
    rechnungssteller: {
      name: f.absender.name,
      telefon: '0224112345',
    },
  });

  assert.ok(vkz03.content.includes("FKT+03+"));
  assert.ok(vkz03.content.includes("URI+800000000+"));
  assert.ok(vkz03.content.includes("GZF+12,89+2,89+10,00'"));
});

test('35. Positivtest Grund 5 mit freiem Ersttag (pauschZuzahlung = 0) und Misch-Sitzungen: Roundtrip Builder -> Parser -> VKZ03 Builder', () => {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  f.empfaenger.ik = '108310400';
  f.prescriptions[0].verordnung.kostentraegerIk = '108310400';
  f.prescriptions[0].verordnung.krankenkasseIk = '108310400';
  f.prescriptions[0].verordnung.zuzahlungskennzeichen = '5';
  f.prescriptions[0].verordnung.pauschaleFrei = true;
  f.prescriptions[0].sessions = [
    { positionsnummer: '78010', datumLeistung: '2026-08-20', anzahl: 1, einzelbetrag: 28.90, zuzahlungProPos: 0, position_frei: true },
    { positionsnummer: '78010', datumLeistung: '2026-08-28', anzahl: 1, einzelbetrag: 28.90, zuzahlungProPos: 2.89 },
  ];

  const built = buildDtaFile(f);
  const hash = sha256Hex(Buffer.from(built.content, 'latin1'));

  const parsed = parseOriginalDtaMessage({
    dtaContent: Buffer.from(built.content, 'latin1'),
    expectedSha256: hash,
    sourceHeader: {
      rechnungsnummer: f.rechnung.sammelRechnungsnummer,
      rechnungsdatum: f.rechnung.datum,
      kostentraeger_ik: '108310400',
      owner_id: TEST_OWNER_ID,
    },
    sourceZeile: {
      einzel_rechnungsnummer: '0',
      belegnummer: f.prescriptions[0].patient.belegnummer,
      versichertennummer: f.prescriptions[0].patient.kvnr,
      verordnungsdatum: f.prescriptions[0].verordnung.ausstellungsdatum,
      kostentraeger_ik: '108310400',
      brutto_eur: 57.80,
      zuzahlung_eur: 2.89,
      netto_eur: 54.91,
      patient_id: TEST_PATIENT_ID,
      owner_id: TEST_OWNER_ID,
    },
    reason: '5',
    selectedSessionIndices: [1],
    currentSenderIk: '800000000',
    nachweisPruefung: makeValidProofKZ5({
      kostentraegerIk: '108310400',
      gueltigAb: '2026-01-01',
      gueltigBis: '2026-08-25',
      statusWechselDatum: '2026-08-26',
      zahlungsaufforderungReferenz: 'ZA-2026-08-002',
      zahlungsaufforderungDatum: '2026-08-27',
    }),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });

  assert.equal(parsed.reason, 'KZ5');
  assert.equal(parsed.claimAmount, 2.89);
  assert.equal(parsed.prozClaim, 2.89);
  assert.equal(parsed.pauschClaim, 0.00);

  const vkz03 = buildDtaFile({
    preflight: false,
    absender: f.absender,
    empfaenger: f.empfaenger,
    rechnung: {
      sammelRechnungsnummer: 'R2026-W40-005',
      einzelRechnungsnummer: '0',
      datum: new Date('2026-10-02'),
      datennummer: 5,
      rechnungsart: '1',
    },
    prescriptions: [parsed.prescription],
    kind: 'echt',
    vkz: '03',
    transfernummer: 5,
    rechnungssteller: {
      name: f.absender.name,
      telefon: '0224112345',
    },
  });

  assert.ok(vkz03.content.includes("GZF+2,89+2,89+0,00'"));
});

// ── Alte und neue Ursprungsdatei ─────────────────────────────────────────────────────────────────────────────────────
// Bis zum 24.12.2026 stand jede Verordnung in einer eigenen SLLA, seither steht je Gesamtrechnung eine SLLA mit einem Block INV … BES
// je Verordnung. Gespeicherte Dateien werden nicht umgeschrieben, deshalb müssen beide Formen lesbar bleiben.
//
// Vier Verordnungen, zwei Krankenkassen-IK: 1, 3 und 4 gehören zur Rechnung :1, die 2 zu :2. Name, KVNR, Daten und Beträge sind je
// Verordnung verschieden, damit eine Verwechslung mit dem Nachbarblock auffällt. `__golden__/ursprung-alt.edi` ist daraus mit dem
// Builder von VOR der Änderung erzeugt und wird nicht neu erzeugt.
const VIER = [
  { nr: 1, einzel: '1', name: 'Eins', kvnr: 'A123456780', verordnet: '2026-08-11', brutto: 28.9, prozent: 2.89, zuzahlung: 12.89, netto: 16.01 },
  { nr: 2, einzel: '2', name: 'Zwei', kvnr: 'B123456780', verordnet: '2026-08-12', brutto: 40, prozent: 4, zuzahlung: 14, netto: 26 },
  { nr: 3, einzel: '1', name: 'Drei', kvnr: 'C123456780', verordnet: '2026-08-13', brutto: 50, prozent: 5, zuzahlung: 15, netto: 35 },
  { nr: 4, einzel: '1', name: 'Vier', kvnr: 'D123456780', verordnet: '2026-08-14', brutto: 60, prozent: 6, zuzahlung: 16, netto: 44 },
];
/** @param {typeof VIER} [faelle] */
function vierEingabe(faelle = VIER) {
  const f = cloneFixture(podoFixture);
  f.absender.ik = '800000000';
  const vorlage = f.prescriptions[0];
  f.prescriptions = faelle.map((s) => {
    const p = structuredClone(vorlage);
    Object.assign(p.patient, { nachname: s.name, kvnr: s.kvnr, belegnummer: `B-${s.nr}` });
    Object.assign(p.verordnung, { ausstellungsdatum: s.verordnet, krankenkasseIk: `10100000${s.einzel}`, diagnosetext: `Befund ${s.name}` });
    // Nur die 4 hat eine Genehmigung: Sie darf bei keiner anderen auftauchen.
    if (s.nr === 4) p.verordnung.genehmigung = { kennzeichen: 'GEN-4', datum: '2026-08-14', art: 'B2' };
    p.sessions = [{ positionsnummer: '78010', datumLeistung: `2026-08-2${s.nr}`, anzahl: 1, einzelbetrag: s.brutto, zuzahlungProPos: s.prozent }];
    return p;
  });
  return f;
}
const DATEIEN = {
  alt: () => readFileSync(new URL('./__golden__/ursprung-alt.edi', import.meta.url), 'latin1'),
  neu: () => buildDtaFile(vierEingabe()).content,
};
/** @param {string} inhalt @param {typeof VIER[number]} s @param {Record<string, unknown>} [anders] Abweichungen in der gespeicherten Zeile */
function liesFall(inhalt, s, anders = {}) {
  const bytes = Buffer.from(inhalt, 'latin1');
  const hash = sha256Hex(bytes);
  return parseOriginalDtaMessage({
    dtaContent: bytes,
    expectedSha256: hash,
    sourceHeader: { rechnungsnummer: 'R2026-W35-002', rechnungsdatum: '2026-08-28', kostentraeger_ik: '101000000', dta_sha256: hash, owner_id: TEST_OWNER_ID },
    sourceZeile: {
      einzel_rechnungsnummer: s.einzel, belegnummer: `B-${s.nr}`, versichertennummer: s.kvnr, verordnungsdatum: s.verordnet, kostentraeger_ik: '101000000',
      brutto_eur: s.brutto, zuzahlung_eur: s.zuzahlung, netto_eur: s.netto, patient_id: TEST_PATIENT_ID, owner_id: TEST_OWNER_ID, ...anders,
    },
    reason: 'KZ2',
    currentSenderIk: '800000000',
    nachweisPruefung: makeValidProofKZ2(),
    verifiedSourcePatientId: TEST_PATIENT_ID,
  });
}
/** @param {() => unknown} f @param {string} code @param {number} status */
const abgewiesen = (f, code, status) => assert.throws(f, (/** @type {TestError} */ err) => {
  assert.deepEqual([err.code, err.status], [code, status], err.message);
  return true;
});

test('36. Ursprungsdateien: die alte hat je Verordnung eine SLLA, die neue je Gesamtrechnung eine; gelesen wird dasselbe', () => {
  const zaehle = (/** @type {string} */ inhalt, /** @type {string} */ was) => inhalt.split(was).length - 1;
  assert.deepEqual([zaehle(DATEIEN.alt(), '+SLLA:'), zaehle(DATEIEN.alt(), "'INV+")], [4, 4]);
  assert.deepEqual([zaehle(DATEIEN.neu(), '+SLLA:'), zaehle(DATEIEN.neu(), "'INV+")], [2, 4]);
  // Dieselben Verordnungen ergeben aus beiden Formen dieselbe Forderung.
  for (const s of VIER) assert.deepEqual(liesFall(DATEIEN.neu(), s), liesFall(DATEIEN.alt(), s));
});

for (const [art, datei] of Object.entries(DATEIEN)) {
  test(`37. Ursprungsdatei ${art}: jede Verordnung liefert Name, Beträge und Verordnungsdaten aus ihrem eigenen Block`, () => {
    for (const s of VIER) {
      const { prescription: p, ursprung, ...forderung } = liesFall(datei(), s);
      assert.deepEqual([p.patient.nachname, p.patient.kvnr, p.patient.belegnummer], [s.name, s.kvnr, `B-${s.nr}`]);
      assert.deepEqual([p.verordnung.ausstellungsdatum, p.verordnung.diagnosetext, p.verordnung.genehmigung?.kennzeichen], [s.verordnet, `Befund ${s.name}`, s.nr === 4 ? 'GEN-4' : undefined]);
      assert.deepEqual(p.sessions.map((/** @type {any} */ x) => [x.datumLeistung, x.einzelbetrag, x.zuzahlungProPos]), [[`2026-08-2${s.nr}`, s.brutto, s.prozent]]);
      assert.deepEqual([forderung.claimAmount, forderung.prozClaim, forderung.pauschClaim], [s.zuzahlung, s.prozent, 10]);
      assert.deepEqual([ursprung.einzelRechnungsnummer, ursprung.belegnummer, ursprung.krankenkasseIk, ursprung.originalBrutto, ursprung.originalGesZuzahlung],
        [s.einzel, `B-${s.nr}`, `10100000${s.einzel}`, s.brutto, s.zuzahlung]);
    }
  });

  test(`38. Ursprungsdatei ${art}: Angaben aus zwei verschiedenen Blöcken ergeben keinen Treffer`, () => {
    const [eins, zwei, drei] = VIER;
    for (const anders of [{ belegnummer: 'B-9' }, { belegnummer: 'B-3' }, { versichertennummer: drei.kvnr }, { verordnungsdatum: drei.verordnet },
      { einzel_rechnungsnummer: '2' }, { belegnummer: 'B-3', versichertennummer: drei.kvnr }]) {
      abgewiesen(() => liesFall(datei(), eins, anders), 'ORIGINAL_LINE_NOT_FOUND', 404);
    }
    abgewiesen(() => liesFall(datei(), zwei, { einzel_rechnungsnummer: '1' }), 'ORIGINAL_LINE_NOT_FOUND', 404);
  });

  test(`39. Ursprungsdatei ${art}: die Beträge eines Nachbarblocks werden abgewiesen`, () => {
    for (const s of VIER) for (const nachbar of VIER.filter(n => n !== s)) {
      abgewiesen(() => liesFall(datei(), s, { brutto_eur: nachbar.brutto, zuzahlung_eur: nachbar.zuzahlung, netto_eur: nachbar.netto }), 'SNAPSHOT_MONEY_MISMATCH', 422);
    }
  });
}

test('40. Zwei gleiche Blöcke in einer SLLA sind mehrdeutig; der Nachbarblock bleibt lesbar', () => {
  const [eins, , drei] = VIER;
  const inhalt = buildDtaFile(vierEingabe([eins, drei, drei])).content;
  assert.equal(inhalt.split('+SLLA:').length - 1, 1);
  abgewiesen(() => liesFall(inhalt, { ...drei, einzel: '0' }), 'AMBIGUOUS_ORIGINAL_LINE', 422);
  assert.equal(liesFall(inhalt, { ...eins, einzel: '0' }).prescription.patient.nachname, 'Eins');
});

test('41. Ein nicht lesbarer Inhalt im Nachbarblock sperrt nur den Nachbarn', () => {
  // Zweiter Diagnosetext bei der 3 (Unzulässig, siehe Test 11). SLLA :1 hat 4 + 6 + 6 + 7 Segmente, mit dem Zusatz 24.
  const inhalt = DATEIEN.neu().replace("DIA+E11.40+Befund Drei'", "DIA+E11.40+Befund Drei'DIA+E11.41+Zweiter Text'").replace('UNT+000023', 'UNT+000024');
  abgewiesen(() => liesFall(inhalt, VIER[2]), 'UNSUPPORTED_ORIGINAL_SEGMENT', 422);
  assert.equal(liesFall(inhalt, VIER[0]).claimAmount, 12.89);
  assert.equal(liesFall(inhalt, VIER[3]).claimAmount, 16);
});
