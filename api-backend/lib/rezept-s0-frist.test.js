import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRezept } from '../ai/validators/validate.js';

const basis = {
  icd10: 'R47.0', diagnosegruppe: 'SP5', heilmittel: 'Sprachtherapie 45', anzahl_einheiten: 6, frequenz: '1x pro Woche',
  ausstellungsdatum: '2026-11-02', patient_geburtsdatum: '1980-01-01',
};
const frist = (/** @type {Record<string, any>} */ o) => validateRezept({ ...basis, ...o }).warnings.filter(w => w.code === 'START_AFTER_DEADLINE');
const ENTLASS = { entlassmanagement: true, entlassungsdatum: '2026-11-02' };

for (const [wie, dg] of /** @type {const} */ ([['Logo', 'SP5'], ['Ergo', 'EN1']])) {
  test(`${wie} im Entlassmanagement: Beginn bis 7 Kalendertage nach Entlassung`, () => {
    for (const tag of ['2026-11-08', '2026-11-09']) assert.equal(frist({ diagnosegruppe: dg, ...ENTLASS, behandlungsbeginn: tag }).length, 0, tag);
    const [w, ...mehr] = frist({ diagnosegruppe: dg, ...ENTLASS, behandlungsbeginn: '2026-11-10' });
    assert.equal(mehr.length, 0);
    assert.equal(w.latest_allowed, '2026-11-09');
    assert.match(w.msg || '', /sieben Kalendertage nach Entlassung/);
  });
}
test('Entlassfrist gilt auch für dringlich und über den Jahreswechsel', () => {
  const jahr = { ausstellungsdatum: '2026-12-28', entlassmanagement: true, entlassungsdatum: '2026-12-28', is_dringend: true };
  assert.equal(frist({ ...jahr, behandlungsbeginn: '2027-01-04' }).length, 0);
  assert.equal(frist({ ...jahr, behandlungsbeginn: '2027-01-05' }).length, 1);
});
test('Physio und Podologie rechnen unverändert mit 28 Tagen', () => {
  for (const [dg, icd10] of [['WS', 'M54.5'], ['DF', 'E11.74']]) {
    assert.equal(frist({ diagnosegruppe: dg, icd10, ...ENTLASS, behandlungsbeginn: '2026-11-20' }).length, 0, dg);
  }
});
test('Logo ohne Entlassung: zwei Auswege, nicht abhakbar', () => {
  const [w] = frist({ behandlungsbeginn: '2026-12-15' });
  assert.match(w.msg || '', /Datum oder .*„dringlich“ berichtigen, sonst .*neue Verordnung/);
  assert.equal(w.requires_confirmation, undefined);
});
