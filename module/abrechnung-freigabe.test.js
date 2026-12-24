import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istBerichtOffen, istHarterRiegel, checkPrescriptionCompliance } from './abrechnung-freigabe.js';

// --- istBerichtOffen ---------------------------------------------------------
// Offen ist nur die Kombination „Kreuz gesetzt, aber kein Bericht geschrieben".

test('Kreuz gesetzt und Bericht nicht erledigt gilt als offen', () => {
  assert.equal(istBerichtOffen({ bericht_angefordert: true, bericht_status: 'offen' }), true);
  assert.equal(istBerichtOffen({ bericht_angefordert: true, bericht_status: 'in_arbeit' }), true);
});

test('erledigter Bericht ist nicht offen', () => {
  assert.equal(istBerichtOffen({ bericht_angefordert: true, bericht_status: 'erledigt' }), false);
});

// Ohne Kreuz ist der Bericht laut Podologie §125 Anlage 3 d) gar nicht
// erforderlich — dann darf auch nichts nachgefragt werden.
test('ohne Kreuz ist nichts offen, egal welcher Status', () => {
  assert.equal(istBerichtOffen({ bericht_angefordert: false, bericht_status: 'offen' }), false);
});

test('fehlendes Rezept kippt nicht', () => {
  assert.equal(istBerichtOffen(null), false);
  assert.equal(istBerichtOffen({}), false);
});

// --- istHarterRiegel ---------------------------------------------------------
// Der Kern der Änderung: der fehlende Therapiebericht ist KEIN harter Riegel
// mehr, Zertifikat und 14-Tage-Unterbrechung bleiben es.

test('fehlender Therapiebericht allein sperrt nicht mehr', () => {
  assert.equal(istHarterRiegel({ isReportMissing: true, missingCert: false, has14DayGap: false }), false);
});

test('fehlendes Zertifikat bleibt ein Riegel', () => {
  assert.equal(istHarterRiegel({ isReportMissing: false, missingCert: true, has14DayGap: false }), true);
});

// § 16 Abs. 4 HeilM-RL — die Unterbrechung macht die Verordnung ungueltig,
// das laesst sich nicht mit einer Begruendung heilen.
test('14-Tage-Unterbrechung bleibt ein Riegel', () => {
  assert.equal(istHarterRiegel({ isReportMissing: false, missingCert: false, has14DayGap: true }), true);
});

test('ohne Befunde kein Riegel', () => {
  assert.equal(istHarterRiegel({}), false);
  assert.equal(istHarterRiegel(null), false);
});

// --- checkPrescriptionCompliance --------------------------------------------
const sitzung = (/** @type {any} */ datum) => ({ status: 'done', done_at: datum, bookings: {} });

test('Rezept ohne Sitzungen meldet keine Unterbrechung', () => {
  const issues = checkPrescriptionCompliance({ prescription_sessions: [] }, null);
  assert.equal(issues.has14DayGap, false);
  assert.equal(issues.missingCert, false);
});

test('genau 14 Tage Abstand sind noch in Ordnung', () => {
  const issues = checkPrescriptionCompliance(
    { prescription_sessions: [sitzung('2026-08-01T09:00:00Z'), sitzung('2026-08-15T09:00:00Z')] }, null);
  assert.equal(issues.has14DayGap, false);
});

test('15 Tage Abstand schlagen an', () => {
  const issues = checkPrescriptionCompliance(
    { prescription_sessions: [sitzung('2026-08-01T09:00:00Z'), sitzung('2026-08-16T09:00:00Z')] }, null);
  assert.equal(issues.has14DayGap, true);
  assert.equal(issues.gapDays, 15);
});

// Gezählt werden Kalendertage in Berlin wie im Preflight (api-backend/billing/dta/preflight.js),
// nicht angebrochene 24-Stunden-Blöcke: die Uhrzeit darf die Abrechnung nicht sperren.
test('14-Tage-Pause zählt Kalendertage, nicht Stunden', () => {
  for (const [was, von, bis, tage] of /** @type {Array<[string, string, string, number]>} */ ([
    ['14 Tage und 1 Stunde', '2026-08-03T09:00:00+02:00', '2026-08-17T10:00:00+02:00', 0],
    ['14 Tage, morgens bis abends', '2026-08-03T07:00:00+02:00', '2026-08-17T20:00:00+02:00', 0],
    ['15 Kalendertage, aber nur 14 Tage und 1 Stunde', '2026-08-03T23:30:00+02:00', '2026-08-18T00:30:00+02:00', 15],
    ['15 Kalendertage, abends bis morgens', '2026-08-03T20:00:00+02:00', '2026-08-18T07:00:00+02:00', 15],
    ['14 Kalendertage, 00:30 bis 23:30 Uhr', '2026-08-04T00:30:00+02:00', '2026-08-18T23:30:00+02:00', 0],
    ['Herbst (25.10.2026), 14 Tage zur selben Uhrzeit', '2026-10-19T09:00:00+02:00', '2026-11-02T09:00:00+01:00', 0],
    ['Herbst, 15 Tage', '2026-10-19T09:00:00+02:00', '2026-11-03T09:00:00+01:00', 15],
    ['Frühjahr (28.03.2027), 14 Tage zur selben Uhrzeit', '2027-03-22T09:00:00+01:00', '2027-04-05T09:00:00+02:00', 0],
    ['Frühjahr, 15 Tage', '2027-03-22T09:00:00+01:00', '2027-04-06T09:00:00+02:00', 15],
    ['Frühjahr, 15 Kalendertage 23:30 bis 00:30 Uhr', '2027-03-22T23:30:00+01:00', '2027-04-06T00:30:00+02:00', 15],
  ])) {
    // So liefert die Datenbank den Zeitpunkt: in UTC.
    const utc = (/** @type {string} */ t) => new Date(t).toISOString();
    const issues = checkPrescriptionCompliance({ prescription_sessions: [sitzung(utc(von)), sitzung(utc(bis))] }, null);
    assert.equal(issues.has14DayGap, tage > 0, was);
    assert.equal(issues.gapDays, tage, was);
    assert.equal(istHarterRiegel(issues), tage > 0, was);
  }
});

// `new Date(null)` ist 1970, ein ungültiges Datum NaN: das eine täuschte eine Pause von Jahrzehnten vor,
// das andere verdeckte eine echte, weil jeder Vergleich mit NaN falsch ist.
test('Einheit ohne gültiges Datum täuscht keine Pause vor und verdeckt keine', () => {
  for (const ohne of [null, undefined, '', 'invalid', '0000-00-00']) {
    const pruefe = (/** @type {any[]} */ ...tage) =>
      checkPrescriptionCompliance({ prescription_sessions: tage.map(sitzung) }, null);
    const nurEine = pruefe(ohne, '2026-10-20T10:00:00Z');
    assert.equal(nurEine.has14DayGap, false, String(ohne));
    assert.equal(nurEine.gapDays, 0, String(ohne));
    assert.equal(pruefe('2026-10-01T10:00:00Z', ohne, '2026-10-10T10:00:00Z').has14DayGap, false, String(ohne));
    // Echte Lücke von 20 Tagen, die Einheit ohne Datum steht davor, dazwischen oder dahinter.
    for (const reihe of [
      [ohne, '2026-10-01T10:00:00Z', '2026-10-21T10:00:00Z'],
      ['2026-10-01T10:00:00Z', ohne, '2026-10-21T10:00:00Z'],
      ['2026-10-21T10:00:00Z', '2026-10-01T10:00:00Z', ohne],
    ]) {
      const luecke = pruefe(...reihe);
      assert.equal(luecke.has14DayGap, true, String(ohne));
      assert.equal(luecke.gapDays, 20, String(ohne));
      assert.equal(luecke.gapDates, '1.10.2026 - 21.10.2026', String(ohne));
    }
  }
});

// Nur erbrachte Sitzungen zaehlen — ein abgesagter Termin dazwischen darf
// keine Luecke vortaeuschen und auch keine zudecken.
test('nicht erbrachte Sitzungen zaehlen nicht mit', () => {
  const issues = checkPrescriptionCompliance({
    prescription_sessions: [
      sitzung('2026-08-01T09:00:00Z'),
      { status: 'cancelled', done_at: '2026-08-10T09:00:00Z', bookings: {} },
      sitzung('2026-08-16T09:00:00Z'),
    ],
  }, null);
  assert.equal(issues.has14DayGap, true);
});

test('fehlendes Zertifikat wird am Behandlungstag erkannt', () => {
  const rx = {
    prescription_sessions: [{
      status: 'done',
      done_at: '2026-08-01T09:00:00Z',
      bookings: { user_id: 'therapeut-1', services: { required_certificate: 'MLD' } },
    }],
  };
  assert.equal(checkPrescriptionCompliance(rx, new Map()).missingCert, true);
  assert.equal(checkPrescriptionCompliance(rx, new Map([['therapeut-1', new Set(['MLD'])]])).missingCert, false);
  assert.equal(checkPrescriptionCompliance(rx, new Map([['therapeut-1', new Set(['KGG'])]])).missingCert, true);
});

test('isReportMissing spiegelt istBerichtOffen', () => {
  assert.equal(
    checkPrescriptionCompliance({ bericht_angefordert: true, bericht_status: 'offen', prescription_sessions: [] }, null).isReportMissing,
    true);
});

test('I-01 (#419): ungeprüftes Entlassmanagement (null) ist bei Physio harter Riegel, nicht bei Podologie oder Altbestand', () => {
  const physioNull = checkPrescriptionCompliance({ therapie_bereich: 'physio', entlassmanagement: null, prescription_sessions: [] }, null);
  assert.equal(physioNull.missingEntlassmanagement, true);
  assert.equal(istHarterRiegel(physioNull), true);

  const physioNein = checkPrescriptionCompliance({ therapie_bereich: 'physio', entlassmanagement: false, prescription_sessions: [] }, null);
  assert.equal(physioNein.missingEntlassmanagement, false);
  assert.equal(istHarterRiegel(physioNein), false);

  const podoNull = checkPrescriptionCompliance({ therapie_bereich: 'podo', entlassmanagement: null, prescription_sessions: [] }, null);
  assert.equal(podoNull.missingEntlassmanagement, false);
  assert.equal(istHarterRiegel(podoNull), false);

  const altOhneSpalte = checkPrescriptionCompliance({ prescription_sessions: [] }, null);
  assert.equal(altOhneSpalte.missingEntlassmanagement, false);
  assert.equal(istHarterRiegel(altOhneSpalte), false);
});
