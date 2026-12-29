// E53 (S3, Teil 1): „2x täglich“ geht bei Ergo und Logo nie als „9“ in die Kassendatei. Jeder Weg zur Datei hält vorher an:
// Erst- und Sammelabrechnung, Korrekturrechnung, Vorschau. Die Zuzahlungsforderung prüft zuzahlungsforderung.routes.test.js.
// Echte Router, siehe Harness. Alle Daten sind erfunden.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
const KASSE = '108310400';
const CODE = 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH';
const SATZ = 'Für ‚2x täglich‘ ist in der Kassendatei kein Wert festgelegt. Die Behandlung kann weitergehen, die Abrechnung wartet. Bitte den Wert bei der Datenannahmestelle der Krankenkasse erfragen.';
const EIGEN = /** @type {Record<string, any>} */ ({
  ergo: { therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', diagnosegruppe: 'SB1' },
  stimme: { therapie_bereich: 'stimme', heilmittel: 'Stimm-, Sprech- und Sprachtherapie', heilmittel_position: '33102', diagnosegruppe: 'ST1', icd10: 'R49.0' },
  physio: {},
});
const OFFEN = { abrechnung_id: null, abrechnung_status: 'bereit', absetzung_grund: null };
/** @param {string} bereich @param {string} id @param {string} frequenz @param {any} [mehr] */
const vo = (bereich, id, frequenz, mehr = {}) => ({ ...physioVerordnung(id), ...EIGEN[bereich], frequenz, leads: { ...physioVerordnung(id).leads, last_name: `Test-${id}` }, ...mehr });
const create = (/** @type {string[]} */ ids) => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids });
/** Therapiefrequenz (Feld 17) jeder Verordnung in der einzigen erzeugten Datei. */
const feld17 = () => {
  const dta = Object.values(lage.dateien).map(b => b.toString('latin1')).find(t => t.includes("ZHE+")) || '';
  return dta.split("'").map(s => s.trim()).filter(s => s.startsWith('ZHE+')).map(s => s.split('+')[17]);
};
const nichtsPassiert = (/** @type {string} */ fall) => assert.deepEqual([lage.nummern, lage.geschrieben.filter(g => /abrechnung|storage/.test(g)), Object.keys(lage.dateien)], [0, [], []], `${fall}: keine Nummer, kein Beleg, keine Datei`);

for (const bereich of ['ergo', 'stimme']) {
  test(`E53 ${bereich}: Sammelabrechnung hält an und nennt nur die betroffene Verordnung, ohne sie läuft der Rest`, async () => {
    const alle = [vo(bereich, 'v1', '3x pro Woche', OFFEN), vo(bereich, 'v2', '2x täglich', OFFEN), vo(bereich, 'v3', 'Täglich', OFFEN)];
    stelle(alle, []);
    const r = await create(['v1', 'v2', 'v3']);
    assert.deepEqual([r.status, r.body.code], [422, CODE], JSON.stringify(r.body));
    assert.equal(r.body.error, `Test-v2, Mia (Verordnung vom 25.08.2026): ${SATZ}`);
    nichtsPassiert(bereich);
    const rest = await create(['v1', 'v3']);
    assert.equal(rest.status, 200, JSON.stringify(rest.body));
    assert.deepEqual(feld17(), ['3', '7']);
  });

  test(`E53 ${bereich}: Vorschau meldet die eine Verordnung und prüft die übrigen weiter`, async () => {
    stelle([vo(bereich, 'v1', '3x pro Woche', OFFEN), vo(bereich, 'v2', '2x täglich', OFFEN)], []);
    const r = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: ['v1', 'v2'] });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.mapFehler, [{ prescriptionId: 'v2', severity: 'stop', code: CODE, text: SATZ }]);
    assert.ok(r.body.results, 'die andere Verordnung ist geprüft');
  });

  test(`E53 ${bereich}: Korrekturrechnung hält an, bevor eine Nummer vergeben ist`, async () => {
    const lauf = async (/** @type {string} */ frequenz) => {
      const rx = vo(bereich, 'v1', frequenz);
      stelle([rx], [zeileZu(rx, { absetzung_eur: 70.01 })]);
      return rufe('POST', '/abrechnung/korrektur', { zeilenIds: ['z-v1'], grund: 'Test', betragBestaetigt: true });
    };
    const r = await lauf('2x täglich');
    assert.deepEqual([r.status, r.body.code], [422, CODE], JSON.stringify(r.body));
    assert.ok(r.body.error.endsWith(SATZ), r.body.error);
    nichtsPassiert(bereich);
    const frei = await lauf('3x pro Woche');
    assert.equal(frei.status, 200, JSON.stringify(frei.body));
    assert.deepEqual(feld17(), ['3']);
  });
}

test('Fall 29: Physio hält bei „2x täglich“ genauso an wie Ergo und Logo (G63, main 27.12.2026)', async () => {
  stelle([vo('physio', 'v1', '2x täglich', OFFEN)], []);
  const r = await create(['v1']);
  assert.deepEqual([r.status, r.body.code], [422, CODE], JSON.stringify(r.body));
  nichtsPassiert('physio');
});

test('Fall 31 Vergleich: Podologie schreibt auch bei „2x täglich“ weiter „0“ in die Datei', async () => {
  stelle([{ ...podoVerordnung('v1'), ...OFFEN, frequenz: '2x täglich' }], []);
  const r = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual(feld17(), ['0']);
});
