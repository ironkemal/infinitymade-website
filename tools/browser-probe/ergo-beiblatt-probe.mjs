/**
 * Beiblatt für Unterschriften (E13): Druckmenü einer Ergotherapie-Verordnung im echten Dashboard mit erfundenen Werten,
 * das Blatt selbst als A4-PDF. Physio bekommt den Eintrag nicht.
 * Aufruf: node tools/browser-probe/ergo-beiblatt-probe.mjs   (eigener Port 8219, PROBE_BILD=<Ordner> für Bilder)
 */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

const KIND = '20000000-0000-4000-8000-000000000001', RX = '30000000-0000-4000-8000-0000000000e1';
const daten = (sektor, bereich) => `
;tabellen.profiles[0].sector = '${sektor}';
{ const l = tabellen.leads.find((x) => x.id === '${KIND}'); Object.assign(l, { geburtsdatum: '2019-05-04', birth_date: '2019-05-04' });
const s = (n, tag, hb) => ({ id: 'e13-' + n, prescription_id: '${RX}', session_number: n, status: tag ? 'done' : 'planned', done_at: tag ? tag + 'T09:00:00Z' : null, booking_id: tag ? 'b' + n : null, heilmittel_index: 0, ergaenzend_erbracht: false, bookings: tag ? { start_time: tag + 'T08:00:00Z', status: 'done', no_show: false, hausbesuch: hb } : null });
tabellen.prescriptions = [{ id: '${RX}', owner_id: OWNER, patient_id: l.id, leads: l, therapie_bereich: '${bereich}', rezeptart: 'kassen', rezept_typ: 'folge', is_blanko: false, status: 'active', ausstellungsdatum: '2026-09-01', anzahl_einheiten: 20, vorrangig_einheiten: 20, doppelbehandlung: false,
  heilmittel: 'Sensomotorisch-perzeptive Behandlung', heilmittel_position: 'X4103', heilmittel_items: null, icd10: 'F82.1', diagnosegruppe: 'EN1', created_at: '2026-09-01T08:00:00Z', prescription_sessions: [s(1, '2026-09-08', false), s(2, '2026-09-10', true), s(3, null)] }];
tabellen.prescription_sessions = tabellen.prescriptions[0].prescription_sessions; }
`;

process.env.REDESIGN_PORT ||= '8219';
const server = await starteServer();
const browser = await starteBrowser();
const BILD = process.env.PROBE_BILD;
let rot = 0;

async function fall(name, { sektor, bereich, breite, theme }, ablauf) {
  const { page, kontext } = await oeffneDashboard(browser, { basis: server.basis, breite, hoehe: 900, theme, design: 'neu', fixtureAnpassen: (/** @type {string} */ f) => f + daten(sektor, bereich) });
  const konsole = konsoleBeobachten(page);
  page.setDefaultTimeout(8000);
  try {
    await page.evaluate((x) => /** @type {any} */ (window).openPatientDetail(x), KIND);
    await page.locator('#patientDetailModal').waitFor(); await ruhe(page, 600);
    await ablauf(page, kontext, name);
    assert.deepEqual(konsole.fehler, []);
    console.log(`OK ${name}`);
  } catch (e) {
    rot += 1;
    console.error(`FEHLER ${name}: ${/** @type {Error} */ (e).message}`);
    if (BILD) await page.screenshot({ path: `${BILD}/ROT-${name}.png` });
  } finally { await kontext.close(); }
}

/** Druckmenü der Verordnung in der Akte öffnen. */
async function menue(page) {
  await page.locator('#patientDetailModal').getByText('Verordnungen', { exact: true }).first().click();
  await ruhe(page, 400);
  await page.locator('.rx-drucken-toggle:visible').first().click();
  return page.locator('.rx-drucken-menu:visible');
}

async function ergo(page, kontext, name) {
  const m = await menue(page);
  assert.match(await page.locator('.rx-drucken-toggle:visible').first().innerText(), /Drucken/);
  if (BILD) await page.screenshot({ path: `${BILD}/${name}-menue.png`, animations: 'disabled' });
  const [blatt] = await Promise.all([kontext.waitForEvent('page'), m.getByText('Beiblatt für Unterschriften').click()]);
  await blatt.getByRole('heading', { name: 'Beiblatt zur Verordnungsrückseite' }).waitFor();
  const zeilen = await blatt.locator('tr.z').evaluateAll((r) => r.map((x) => [...x.children].map((t) => t.textContent)));
  assert.equal(zeilen.length, 20);
  assert.deepEqual(zeilen[0].slice(0, 2), ['08.09.2026', 'Sensomotorisch-perzeptive Behandlung']);
  assert.deepEqual(zeilen[1].slice(0, 2), ['10.09.2026', 'SPB + HB']);
  assert.deepEqual(zeilen[2].slice(0, 2), ['', '']);
  assert.match(zeilen[2][3], /Vertretung oder Betreuungsperson/);
  assert.doesNotMatch(await blatt.locator('body').innerText(), /F82|EN1|undefined|null/);
  await blatt.emulateMedia({ media: 'print' });
  const pdf = await blatt.pdf({ preferCSSPageSize: true, ...(BILD ? { path: `${BILD}/${name}.pdf` } : {}) });
  assert.equal((pdf.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length, 1, '20 Einheiten passen auf ein Blatt');
}

async function physio(page) { assert.equal(await (await menue(page)).getByText('Beiblatt').count(), 0); }

try {
  await Promise.all([
    fall('ergo-1280-hell', { sektor: 'ergotherapie', bereich: 'ergo', breite: 1280, theme: 'hell' }, ergo),
    fall('ergo-390-dunkel', { sektor: 'ergotherapie', bereich: 'ergo', breite: 390, theme: 'dunkel' }, ergo),
    fall('physio-ohne-eintrag', { sektor: 'physiotherapy', bereich: 'physio', breite: 1280, theme: 'hell' }, physio),
  ]);
  assert.equal(rot, 0, `${rot} Läufe gescheitert`);
  console.log('Alle Prüfungen bestanden.');
} finally { await browser.close(); await server.stop(); }
