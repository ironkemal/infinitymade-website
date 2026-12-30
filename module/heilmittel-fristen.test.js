import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BEHANDLUNGSBEGINN_TAGE, ENTLASS_TAGE, behandlungsbeginnFrist, entlassAbschlussFrist, pruefeBehandlungsbeginn,
} from './heilmittel-fristen.js';

// [Q] HeilM-RL § 15 Abs. 1 — 28 Kalendertage normal, 14 bei dringlichem
// Behandlungsbedarf. Siehe Dateikopf für die genaue Fundstelle.
test('die Fristwerte stehen, wo die Quelle sie hinschreibt', () => {
  assert.equal(BEHANDLUNGSBEGINN_TAGE.normal, 28);
  assert.equal(BEHANDLUNGSBEGINN_TAGE.dringend, 14);
});

// ── behandlungsbeginnFrist ──────────────────────────────────────────────────

test('behandlungsbeginnFrist: 28 Tage normal, 14 dringlich', () => {
  assert.equal(behandlungsbeginnFrist('2026-01-01', false), '2026-01-29');
  assert.equal(behandlungsbeginnFrist('2026-01-01', true), '2026-01-15');
});

test('behandlungsbeginnFrist: fehlende/ungültige Eingabe ergibt null', () => {
  assert.equal(behandlungsbeginnFrist(null, false), null);
  assert.equal(behandlungsbeginnFrist('', false), null);
  assert.equal(behandlungsbeginnFrist('kein-datum', false), null);
  assert.equal(behandlungsbeginnFrist('2026-02-30', false), null);
});

test('behandlungsbeginnFrist: Sommerzeit-/Winterzeit-Wechsel verschiebt keinen Kalendertag (DST-sicher)', () => {
  // März-Zeitumstellung (29.03.2026 CET -> CEST): 10.03. + 28 Tage = 07.04., nicht 06.04.
  assert.equal(behandlungsbeginnFrist('2026-03-10', false), '2026-04-07');
  assert.equal(behandlungsbeginnFrist('2026-03-20', true), '2026-04-03');
  // Oktober-Zeitumstellung (25.10.2026 CEST -> CET): 10.10. + 28 Tage = 07.11.
  assert.equal(behandlungsbeginnFrist('2026-10-10', false), '2026-11-07');
  assert.equal(behandlungsbeginnFrist('2026-10-20', true), '2026-11-03');
});

// ── pruefeBehandlungsbeginn ──────────────────────────────────────────────────

test('genau am letzten Tag der Frist ist noch ok (27./28. Tag ok, 29. zu spät)', () => {
  const basis = { ausstellungsdatum: '2026-01-01', istDringend: false };
  // Tag 27 nach Ausstellung
  assert.equal(pruefeBehandlungsbeginn({ ...basis, ersterTermin: '2026-01-28' }).ok, true);
  // Tag 28 — genau die Frist, noch zulässig (Frist = "bis spätestens")
  assert.equal(pruefeBehandlungsbeginn({ ...basis, ersterTermin: '2026-01-29' }).ok, true);
  // Tag 29 — einen Tag zu spät
  const r = pruefeBehandlungsbeginn({ ...basis, ersterTermin: '2026-01-30' });
  assert.equal(r.ok, false);
  assert.equal(r.frist, '2026-01-29');
  assert.match(r.meldung || '', /Behandlungsbeginn verpasst/);
  assert.match(r.meldung || '', /28 Tage, HeilM-RL § 15/);
});

test('dringlich: 14 Tage statt 28', () => {
  const basis = { ausstellungsdatum: '2026-01-01', istDringend: true };
  assert.equal(pruefeBehandlungsbeginn({ ...basis, ersterTermin: '2026-01-15' }).ok, true); // Tag 14
  assert.equal(pruefeBehandlungsbeginn({ ...basis, ersterTermin: '2026-01-16' }).ok, false); // Tag 15
});

test('behandlungsbeginn bereits gesetzt: immer ok, unabhängig vom Datum', () => {
  const r = pruefeBehandlungsbeginn({
    ausstellungsdatum: '2026-01-01', istDringend: false,
    ersterTermin: '2026-06-01', behandlungsbeginn: '2026-01-10',
  });
  assert.equal(r.ok, true);
});

test('ohne Ausstellungsdatum oder ohne Termin: nicht prüfbar, also ok', () => {
  assert.equal(pruefeBehandlungsbeginn({ ersterTermin: '2026-01-30' }).ok, true);
  assert.equal(pruefeBehandlungsbeginn({ ausstellungsdatum: '2026-01-01' }).ok, true);
  assert.equal(pruefeBehandlungsbeginn({}).ok, true);
});

// Die Zählung läuft über den Berlin-Kalendertag, nicht UTC — ein Termin kurz
// vor Mitternacht darf durch eine Zeitzonenverschiebung nicht auf den
// nächsten (schon zu späten) Tag rutschen.
test('Berlin-Kalendertag: ein Date-Objekt wird in Europe/Berlin ausgewertet', () => {
  const basis = { ausstellungsdatum: '2026-01-01', istDringend: false }; // Frist: 2026-01-29
  // 2026-01-29 23:30 Uhr Berlin-Zeit (CET, UTC+1) = 22:30 UTC, also noch derselbe Tag.
  const spaetAmFristtag = new Date('2026-01-29T22:30:00Z');
  assert.equal(pruefeBehandlungsbeginn({ ...basis, ersterTermin: spaetAmFristtag }).ok, true);
  // 2026-01-30 00:30 Uhr Berlin-Zeit = 2026-01-29 23:30 UTC, bleibt in Berlin
  // aber bereits der 30. — einen Tag zu spät.
  const kurzNachMitternachtBerlin = new Date('2026-01-29T23:30:00Z');
  assert.equal(pruefeBehandlungsbeginn({ ...basis, ersterTermin: kurzNachMitternachtBerlin }).ok, false);
});

// ── Entlassmanagement (HeilM-RL § 16a Abs. 3) ───────────────────────────────

test('Entlassmanagement: Beginn 7, Abschluss 12 Kalendertage ab Entlassung', () => {
  const e = { entlassmanagement: true, entlassungsdatum: '2026-12-28' };
  assert.deepEqual(ENTLASS_TAGE, { beginn: 7, abschluss: 12 });
  assert.equal(behandlungsbeginnFrist('2026-12-20', false, e), '2027-01-04');
  assert.equal(behandlungsbeginnFrist('2026-12-20', true, e), '2027-01-04', '„dringlich" ändert nichts');
  assert.equal(behandlungsbeginnFrist(null, false, e), '2027-01-04', 'Ausstellung spielt keine Rolle');
  assert.equal(entlassAbschlussFrist(e), '2027-01-09');
  // Umstellung auf Sommerzeit am 28.03.2027
  assert.equal(behandlungsbeginnFrist(null, false, { entlassmanagement: true, entlassungsdatum: '2027-03-25' }), '2027-04-01');
});

test('Entlassmanagement ohne gültiges Datum: Frist unbekannt, nie 28 Tage', () => {
  for (const entlassungsdatum of [null, undefined, '', '2026-02-30']) {
    assert.equal(behandlungsbeginnFrist('2026-12-20', false, { entlassmanagement: true, entlassungsdatum }), null);
    assert.equal(entlassAbschlussFrist({ entlassmanagement: true, entlassungsdatum }), null);
  }
});

test('Entlassmerkmal nein, ungeprüft oder fehlend: weiter 28/14 Tage', () => {
  for (const e of [null, undefined, {}, { entlassmanagement: null, entlassungsdatum: null }, { entlassmanagement: false, entlassungsdatum: null }]) {
    assert.equal(behandlungsbeginnFrist('2026-01-01', false, e), '2026-01-29');
    assert.equal(behandlungsbeginnFrist('2026-01-01', true, e), '2026-01-15');
    assert.equal(entlassAbschlussFrist(e), null);
  }
});

test('pruefeBehandlungsbeginn: Entlassmanagement, Tag 7 ok, Tag 8 mit § 16a in der Meldung', () => {
  const p = { ausstellungsdatum: '2026-01-01', entlass: { entlassmanagement: true, entlassungsdatum: '2026-01-02' } };
  assert.equal(pruefeBehandlungsbeginn({ ...p, ersterTermin: '2026-01-09' }).ok, true);
  const r = pruefeBehandlungsbeginn({ ...p, ersterTermin: '2026-01-10' });
  assert.equal(r.ok, false);
  assert.equal(r.frist, '2026-01-09');
  assert.match(String(r.meldung), /§ 16a/);
  assert.doesNotMatch(String(r.meldung), /28 Tage/);
});
