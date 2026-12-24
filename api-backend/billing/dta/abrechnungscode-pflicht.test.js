// Fehlt der Abrechnungscode, wird keine Datei gebaut. Früher stand dann still '22' (Physiotherapie) im
// EHE-Segment, auch bei einer Ergo- oder Podologie-Verordnung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDtaFile } from './builder.js';
import { buildSLLA_EHE } from './segments.js';
import { preflight } from './preflight.js';
import { physioFixture, podoFixture } from './fixtures.js';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { tarifFuerVerordnung } = await import('../api/abrechnung.routes.js');

const ohneCode = [undefined, null, '', '  '];

/** @param {any} fixture @param {any} abrechnungscode */
function mit(fixture, abrechnungscode) {
  const f = structuredClone(fixture);
  f.prescriptions[0].tarif = { ...f.prescriptions[0].tarif, abrechnungscode };
  return f;
}

test('Dateibau und EHE-Segment brechen ohne Abrechnungscode ab', () => {
  for (const code of ohneCode) {
    for (const fixture of [physioFixture, podoFixture]) {
      assert.throws(() => buildDtaFile(mit(fixture, code)), /tarif\.abrechnungscode fehlt/, String(code));
    }
    assert.throws(() => buildSLLA_EHE(/** @type {any} */ ({
      abrechnungscode: code, tarifkennzeichen: '00501', positionsnummer: '54102', einzelbetrag: 1, datumLeistung: '2026-08-10',
    })), /abrechnungscode fehlt/, String(code));
  }
  assert.doesNotThrow(() => buildDtaFile(structuredClone(/** @type {any} */ (physioFixture))));
});

test('Vorprüfung meldet den fehlenden Abrechnungscode als T:01001, ohne LEGS-Folgefehler', () => {
  for (const code of ohneCode) {
    const errors = (preflight(mit(physioFixture, code)).errors || []).filter((e) => e.code.startsWith('T:'));
    assert.deepEqual(errors.map((e) => e.code), ['T:01001'], String(code));
    assert.match(errors[0].message, /Abrechnungscode fehlt/);
  }
  assert.deepEqual((preflight(structuredClone(/** @type {any} */ (physioFixture))).errors || []).filter((e) => e.code.startsWith('T:')), []);
});

test('kein stiller Code 22 mehr im DTA-Bau', () => {
  for (const datei of ['builder.js', 'segments.js', 'preflight.js']) {
    const quelle = readFileSync(new URL(datei, import.meta.url), 'utf8');
    assert.equal(/abrechnungscode\s*(\|\||\?\?|=)\s*'22'/.test(quelle), false, datei);
  }
});

test('Tarif der Verordnung: Ergo normal und Blanko getrennt, die übrigen Fachbereiche wie bisher', () => {
  const tarif = (/** @type {any} */ rx, /** @type {string} */ sektor) => {
    const t = tarifFuerVerordnung(rx, sektor);
    return t.abrechnungscode + t.tarifkennzeichen;
  };
  assert.equal(tarif({}, 'ergotherapie'), '2600501');
  assert.equal(tarif({ is_blanko: true }, 'ergotherapie'), '2600502');
  assert.equal(tarif({}, 'physiotherapy'), '2200501');
  assert.equal(tarif({ is_blanko: true }, 'physiotherapy'), '2200501', 'Physio-Blanko läuft über physio-verfahren.js');
  assert.equal(tarif({}, 'logopaedie').slice(0, 2), '23');
  assert.equal(tarif({}, 'podologie').slice(0, 2), '71');
});
