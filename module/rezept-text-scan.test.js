import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMuster13Text } from './rezept-text-scan.js';
import { istRueckseite, werteSeiteAus } from './rezept-text-scan.js';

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

const ergoText = (zeile, kopf = 'Ergotherapie\n', dg = 'SB1') => parseMuster13Text(
  `Heilmittelverordnung 13\n${kopf}Diagnosegruppe ${dg} ICD-10 M18.1\nAusgestellt am 07.10.2026\nVERORDNETES HEILMITTEL\n${zeile}`).rezept;

test('Ergo: Kürzel und ausgeschriebene Namen führen zur richtigen Position', () => {
  for (const [name, code] of [
    ['MFB', 'X4102'], ['motorisch-funktionell', 'X4102'], ['SPB', 'X4103'], ['HLT', 'X4104'], ['Hirnleistungstraining', 'X4104'],
    ['neuropsychologisch orientiert', 'X4104'], ['PFB', 'X4105'], ['psychisch-funktionell', 'X4105'],
  ]) {
    const r = ergoText(`${name} 10 Behandlungseinheiten`);
    assert.deepEqual([r.therapiebereich, r.heilmittel_position, r.anzahl_einheiten, r.is_blanko], ['ergo', code, 10, null], name);
    assert.match(r.heilmittel, new RegExp(`^${code} – `), name);
  }
});

test('Ergo: ohne gelesenes Kästchen zählt die Diagnosegruppe, fremde Gruppen werden nicht zu Ergo', () => {
  assert.equal(ergoText('PFB 10 Behandlungseinheiten', '', 'PS3').therapiebereich, 'ergo');
  const fremd = ergoText('MFB 10 Behandlungseinheiten', '', 'WS');
  assert.equal(fremd.therapiebereich, undefined);
  assert.equal(Object.hasOwn(fremd, 'is_blanko'), false);
});

test('Ergo: „Blankoverordnung“ im Feld Heilmittel ist Blanko ohne Menge', () => {
  const r = ergoText('BLANKOVERORDNUNG', 'Ergotherapie\n', 'PS3');
  assert.deepEqual([r.is_blanko, r.heilmittel, r.anzahl_einheiten, r.heilmittel_position], [true, 'Blankoverordnung', undefined, undefined]);
});

test('Die Diagnosegruppe wird nicht zur zweiten Diagnose', async () => {
  const lies = async (icd10_2, diagnosegruppe) => (await werteSeiteAus([], [0, 1].map(() => Object.fromEntries(Object.entries({ icd10: 'L60.0', icd10_2, diagnosegruppe }).map(([k, wert]) => [k, { wert, sicher: 0.95 }]))), {}, true)).parsed.rezept.icd10_2;
  assert.equal(await lies('U12', 'UI2'), undefined);
  assert.equal(await lies('S81', 'SB1'), undefined);
  assert.equal(await lies('M54.4', 'UI2'), 'M54.4');
});

test('Text ohne Kreuz bei der Leitsymptomatik, Zuzahlung nur wenn gelesen', async () => {
  const lies = async (f, kreuze = {}) => (await werteSeiteAus([], [0, 1].map(() => Object.fromEntries(Object.entries({ icd10: 'L60.0', ...f }).map(([k, wert]) => [k, { wert, sicher: 0.95 }]))), kreuze, true)).parsed.rezept;
  const nurText = await lies({ pat_leitsymptomatik: 'Druckschmerz' });
  assert.deepEqual([nurText.leitsymptomatik, nurText.pat_leitsymptomatik], ['0000', 'Druckschmerz']);
  assert.equal((await lies({ pat_leitsymptomatik: 'Druckschmerz' }, { leitsymptomatik: '1000' })).leitsymptomatik, '1000');
  assert.equal((await lies({ zuzahlung: 'frei' })).zuzahlung_befreit, true); assert.equal((await lies({ zuzahlung: 'pflicht' })).zuzahlung_befreit, false);
  assert.equal('zuzahlung_befreit' in await lies({}), false);
});

test('Leitsymptomatik aus der Diagnosegruppe nur, wo kein Kreuz gelesen wurde', async () => {
  const f = { diagnosegruppe: { wert: 'WS', sicher: 1 }, leitbuchstabe: { wert: 'b', sicher: 1 } };
  assert.equal((await werteSeiteAus([], [f, f], {}, true)).parsed.rezept.leitsymptomatik, '0100');
  assert.equal((await werteSeiteAus([], [f, f], { leitsymptomatik: '1000' }, true)).parsed.rezept.leitsymptomatik, '1000');
});

test('Rückseite wird erkannt, die Vorderseite nie dafür gehalten', () => {
  assert.equal(istRueckseite('Empfangsbestätigung durch den Versicherten\nMaßnahmen\nRechnungsnummer\nMuster 13'), true);
  assert.equal(istRueckseite('Krankenkasse bzw. Kostenträger\nDiagnosegruppe\nLeitsymptomatik\nBehandlungseinheiten'), false);
  assert.equal(istRueckseite('Diagnosegruppe WS\nEmpfangsbestätigung\nRechnungsnummer'), false);
  assert.equal(istRueckseite(''), false);
});
