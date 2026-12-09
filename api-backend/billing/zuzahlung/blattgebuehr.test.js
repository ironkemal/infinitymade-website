// Ops #415 — Verordnungsblattgebühr 10 € / ab 01.01.2027 15 € (§ 61 Satz 3 SGB V
// i. d. F. BGBl. 2026 I Nr. 228, wissensbank W-43). Stichtag: ERSTER Behandlungstag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blattgebuehrFuer, ersterBehandlungstagAus, kalendertag, calcAbrechnungsfallZuzahlung,
  calcAbrechnungsfallZuzahlungProTag, BLATTGEBUEHR_STAFFEL,
} from './calculator.js';
import { calcAbrechnungsfallTotals } from '../dta/builder.js';
import * as front from '../../../module/zuzahlung-rechnen.js';

test('Staffel: 31.12.2026 → 10 €, 01.01.2027 → 15 €', () => {
  assert.equal(blattgebuehrFuer('2026-12-31'), 10);
  assert.equal(blattgebuehrFuer('2027-01-01'), 15);
  assert.equal(blattgebuehrFuer('20270101'), 15);
  assert.equal(blattgebuehrFuer('01.01.2027'), 15);
  assert.equal(blattgebuehrFuer(new Date('2026-06-01T10:00:00Z')), 10);
});

test('Zeitstempel zählt als Berliner Tag (Silvester 23:30 UTC = 01.01. Berlin)', () => {
  assert.equal(kalendertag('2026-12-31T23:30:00Z'), '2027-01-01');
  assert.equal(blattgebuehrFuer('2026-12-31T23:30:00+00:00'), 15);
  assert.equal(blattgebuehrFuer('2026-12-31T22:30:00Z'), 10);
});

test('Ohne Datum gilt heute (Berlin)', () => {
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  assert.equal(blattgebuehrFuer(null), heute < '2027-01-01' ? 10 : 15);
  assert.equal(blattgebuehrFuer('quatsch'), blattgebuehrFuer(null));
});

test('Erster Behandlungstag = frühestes Datum, Reihenfolge egal', () => {
  assert.equal(ersterBehandlungstagAus(['2027-01-08', '2026-12-29', null, '2027-01-02']), '2026-12-29');
  assert.equal(ersterBehandlungstagAus([]), null);
});

const KG6 = Array.from({ length: 6 }, () => ({ preis_eur: 30.47, zuzahlung_eur_position: 3.05, position_frei: false }));

test('Calculator: Verordnung beginnt 2027 → Pauschale 15 €', () => {
  const r = /** @type {any} */ (calcAbrechnungsfallZuzahlung({ sessions: KG6, patient: {}, ersterBehandlungstag: '2027-01-04' }));
  assert.equal(r.prozZuzahlung, 18.30);
  assert.equal(r.pauschZuzahlung, 15);
  assert.equal(r.gesZuzahlung, 33.30);
});

test('Calculator: Beginn Dezember 2026, Fortsetzung Januar → bleibt 10 €', () => {
  const r = /** @type {any} */ (calcAbrechnungsfallZuzahlung({ sessions: KG6, patient: {}, ersterBehandlungstag: ersterBehandlungstagAus(['2026-12-30', '2027-01-05']) }));
  assert.equal(r.pauschZuzahlung, 10);
});

test('Calculator: Deckel = pflichtiges Brutto minus Prozent, auch bei 15 €', () => {
  const r = /** @type {any} */ (calcAbrechnungsfallZuzahlung({ sessions: [{ preis_eur: 11.40, zuzahlung_eur_position: 1.14 }], patient: {}, ersterBehandlungstag: '2027-02-01' }));
  assert.equal(r.pauschZuzahlung, 10.26);
});

test('ProTag-Rechner nutzt den ersten Behandlungstag', () => {
  const s = (datum) => ({ datum, preis_eur: 30.47, zuzahlung_eur_position: 3.05 });
  const r = calcAbrechnungsfallZuzahlungProTag({ sessions: [s('2027-01-04'), s('2027-01-11')], patient: {} });
  assert.equal(r.pauschZuzahlung, 15);
});

/** @param {string[]} tage */
const dtaFall = (tage, extra = {}) => ({
  sessions: tage.map((d) => ({ positionsnummer: '20501', datumLeistung: d, anzahl: 1, einzelbetrag: 30.47, zuzahlungProPos: 3.05 })),
  verordnung: { zuzahlungskennzeichen: '3', ...extra },
});

test('§302-Builder: erster Behandlungstag 2027 → BES-Pauschale 15 €', () => {
  const t = calcAbrechnungsfallTotals(/** @type {any} */ (dtaFall(['2027-01-04', '2027-01-11', '2027-01-18'])));
  assert.equal(t.pauschZuzahlung, 15);
  assert.equal(t.gesZuzahlung, 24.15);
});

test('§302-Builder: Dezember-Beginn → 10 €; ausdrücklich 15 € wird 2026 auf 10 € gedeckelt', () => {
  assert.equal(calcAbrechnungsfallTotals(/** @type {any} */ (dtaFall(['2026-12-28', '2027-01-04']))).pauschZuzahlung, 10);
  assert.equal(calcAbrechnungsfallTotals(/** @type {any} */ (dtaFall(['2026-12-28'], { pauschZuzahlung: 15 }))).pauschZuzahlung, 10);
});

test('§302-Builder: ausdrücklich 15 € ab 2027 wird NICHT mehr auf 10 € gekappt', () => {
  assert.equal(calcAbrechnungsfallTotals(/** @type {any} */ (dtaFall(['2027-01-04', '2027-01-11'], { pauschZuzahlung: 15 }))).pauschZuzahlung, 15);
});

test('Frontend-Spiegel: gleiche Staffel, gleiche Ergebnisse', () => {
  assert.deepEqual(front.BLATTGEBUEHR_STAFFEL, BLATTGEBUEHR_STAFFEL);
  for (const d of ['2026-12-31', '2027-01-01', '2026-12-31T23:30:00Z', '2026-12-31T22:30:00Z', null]) {
    assert.equal(front.blattgebuehrFuer(d), blattgebuehrFuer(d), String(d));
  }
  const posten = Array.from({ length: 6 }, () => ({ preis: 30.47, zuzahlung: 3.05 }));
  assert.equal(front.berechneZuzahlungAusPosten({ posten, ersterBehandlungstag: '2027-01-04' }).pauschale, 15);
  assert.equal(front.berechneZuzahlungAusPosten({ posten, ersterBehandlungstag: '2026-12-30' }).pauschale, 10);
});

test('Frontend: zuzahlungFuerRezept nimmt den ersten erbrachten Termin', () => {
  const rx = { anzahl_einheiten: 6, prescription_sessions: [
    { status: 'done', done_at: '2027-01-11T09:00:00Z' }, { status: 'done', done_at: '2027-01-04T09:00:00Z' },
  ] };
  const r = front.zuzahlungFuerRezept(rx, { preis: 30.47, zuzahlung: 3.05 });
  assert.equal(r.pauschale, 15);
});
