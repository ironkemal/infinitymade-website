import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMuster13Text } from './rezept-text-scan.js';

const verordnung = `Heilmittelverordnung · Muster 13
Podologische Therapie
Diagnosegruppe DF ICD-10 E11.74
Ausgestellt am 07.10.2026
VERORDNETES HEILMITTEL
Hornhautabtragung · 78010 6 Behandlungseinheiten
Frequenz 1-2`;

test('Muster 13 übernimmt nur eindeutig beschriftete Verordnungswerte', () => {
  const ergebnis = parseMuster13Text(verordnung);
  assert.deepEqual(ergebnis.arzt, { ausstellungsdatum: '2026-10-07' });
  assert.deepEqual(ergebnis.rezept, {
    diagnosegruppe: 'DF', icd10: 'E11.74', heilmittel: 'Hornhautabtragung',
    heilmittel_position: '78010', anzahl_einheiten: 6, therapiebereich: 'podo', frequenz: '1-2',
  });
  assert.equal(ergebnis.patient, undefined);
  assert.equal(ergebnis.rezept.hausbesuch, undefined);
});

test('Leeres Muster, Fremdformular und zwei Vorderseiten liefern keinen Entwurf', () => {
  assert.equal(parseMuster13Text('Heilmittelverordnung 13\nDiagnosegruppe\nICD-10\nVerordnetes Heilmittel'), null);
  assert.equal(parseMuster13Text(verordnung.replace('Muster 13', 'Muster 16')), null);
  assert.equal(parseMuster13Text(verordnung + '\n' + verordnung), null);
});

test('Konflikte und ungültiges Datum bleiben leer', () => {
  const ergebnis = parseMuster13Text(verordnung.replace('07.10.2026', '2026-99-10') + '\nDiagnosegruppe NF\nICD-10 L60.0');
  assert.equal(ergebnis, null);
  assert.equal(parseMuster13Text(verordnung.replace('07.10.2026', '31.02.2026')).arzt.ausstellungsdatum, undefined);
});
