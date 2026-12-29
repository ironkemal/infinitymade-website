// Ergotherapie nach einer zu langen Pause (E8a): Vorprüfung und Erstellen laufen durch, die Datei enthält nur die gültigen
// Termine, und die Vorprüfung sagt, was fehlt. Echte Router und zustandsbehafteter Speicher, siehe Harness. Erfundene Daten.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
console.warn = () => {};
const KASSE = '108310400', ID = '00000001-0000-4000-8000-000000000000';

/** Ergo-Verordnung mit erbrachten Terminen an den genannten Tagen. @param {string[]} tage */
function baue(tage) {
  const rx = physioVerordnung(ID);
  stelle([{ ...rx, therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung: Einzelbehandlung', heilmittel_position: '54102', diagnosegruppe: 'SB1',
    icd10: 'M54.5', frequenz: '1x wöchentlich', anzahl_einheiten: 10, ausstellungsdatum: '2026-08-24', abrechnung_id: null, abrechnung_status: 'bereit', belegnummer: null,
    prescription_sessions: tage.map((t, i) => ({ id: `s${i}`, session_number: i + 1, status: 'done', done_at: `${t}T09:00:00Z`, heilmittel_index: 0, ergaenzend_erbracht: false, bookings: null })) }], []);
  lage.db.profiles[0].sector = 'ergotherapie';
}
const pruefe = async () => (await rufe('POST', '/abrechnung/preflight', { prescriptionIds: [ID] })).body;
const erstelle = () => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: [ID] });
const stopps = (/** @type {any} */ v) => v.mapFehler.filter((/** @type {any} */ m) => m.severity === 'stop');

test('Vier Termine, 15 Tage Pause, zwei Termine: Datei mit vieren, Vorprüfung nennt die zwei', async () => {
  baue(['2026-08-31', '2026-09-03', '2026-09-07', '2026-09-10', '2026-09-25', '2026-09-28']);
  const v = await pruefe();
  assert.deepEqual(stopps(v), []);
  const warnung = v.mapFehler.filter((/** @type {any} */ m) => m.code === 'TERMINE_VERFALLEN');
  assert.equal(warnung.length, 1);
  assert.match(warnung[0].text, /^2 erbrachte Termine stehen nicht in der Kassendatei\. 15 Tage Pause vom 10\.09\.2026 bis 25\.09\.2026/);
  const r = await erstelle();
  assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 600));
  const datei = Object.values(lage.dateien).map((d) => Buffer.from(/** @type {any} */ (d)).toString('latin1')).find((t) => t.includes('EHE+'));
  assert.equal(String(datei).split("'").filter((z) => z.trim().startsWith('EHE+')).length, 4);
  assert.doesNotMatch(String(datei), /20260925|20260928/);
});

test('14 Tage Pause: keine Warnung', async () => {
  baue(['2026-08-31', '2026-09-14']);
  assert.deepEqual((await pruefe()).mapFehler.filter((/** @type {any} */ m) => m.code === 'TERMINE_VERFALLEN'), []);
});
