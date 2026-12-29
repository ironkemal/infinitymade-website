/**
 * Eltern und Ansprechpersonen mit dem echten Dashboard und erfundenen Werten (E17, 0197):
 * leer, Pflichtfelder, anlegen, ändern, entfernen, Hinweis unter 10 Jahren, Kontakt am Termin; Physio ohne Block.
 * Aufruf: node tools/browser-probe/ergo-bezug-probe.mjs   (eigener Port 8218, PROBE_BILD=<Ordner> für Bilder)
 */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

const KIND = '20000000-0000-4000-8000-000000000001', ANDERER = '20000000-0000-4000-8000-000000000002';
/** Erfundene Daten; die Attrappe speichert Bezugspersonen je Patient. */
const daten = (sektor) => `
;tabellen.profiles[0].sector = '${sektor}';
Object.assign(tabellen.leads.find((l) => l.id === '${KIND}'), { geburtsdatum: '2019-05-04', birth_date: '2019-05-04' });
tabellen.patient_bezugspersonen = [{ id: 'fremd', owner_id: OWNER, lead_id: '${ANDERER}', name: 'Andere Akte', rolle: 'vater', vertretungsberechtigt: 'nein', abholberechtigt: false, telefon: '0000 999999', email: null, created_at: '2026-10-01' }];
globalThis.__rsAntwort = (a) => {
  const { tabelle, schreib, daten } = a;
  if (tabelle !== 'patient_bezugspersonen' || !schreib) return undefined;
  if (globalThis.__serverFehler) return { data: null, error: { message: 'Verbindung unterbrochen (erfunden)' } };
  const t = tabellen.patient_bezugspersonen;
  if (schreib === 'insert') { const z = { ...daten, id: 'p' + t.length, created_at: '2026-10-2' + t.length }; t.push(z); return { data: [{ id: z.id }], error: null }; }
  const i = t.findIndex((z) => z.id !== 'fremd');
  const id = t[i].id;
  if (schreib === 'update') Object.assign(t[i], daten); else t.splice(i, 1);
  return { data: [{ id }], error: null };
};
`;

process.env.REDESIGN_PORT ||= '8218';
const server = await starteServer();
const browser = await starteBrowser();
const BILD = process.env.PROBE_BILD;
const akte = async (page, id) => { await page.evaluate((x) => /** @type {any} */ (window).openPatientDetail(x), id); await page.locator('#patientDetailModal').waitFor(); await ruhe(page, 500); };

let rot = 0;
async function fall(name, { sektor, breite, theme, mehr = '' }, ablauf) {
  const { page, kontext } = await oeffneDashboard(browser, {
    basis: server.basis, breite, hoehe: 900, theme, design: 'neu', fixtureAnpassen: (/** @type {string} */ f) => f + daten(sektor) + mehr,
  });
  const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /Verbindung unterbrochen \(erfunden\)|bezugspersonen\] speichern/, grund: 'Der Fall „Serverfehler“ löst diese Meldung absichtlich aus.' }] });
  page.setDefaultTimeout(8000);
  try {
    await ablauf(page, name);
    assert.deepEqual(konsole.fehler, []);
    console.log(`OK ${name}`);
  } catch (e) {
    rot += 1;
    console.error(`FEHLER ${name}: ${/** @type {Error} */ (e).message}`);
    if (BILD) await page.screenshot({ path: `${BILD}/ROT-${name}.png` });
  } finally { await kontext.close(); }
}

async function ergo(page, name) {
  await akte(page, KIND);
  const block = page.locator('#pdBezug');
  assert.match(await block.innerText(), /Noch niemand eingetragen/);
  assert.match(await block.innerText(), /Unter 10 Jahren/);
  await block.getByRole('button', { name: 'Person hinzufügen' }).click();
  await block.getByRole('button', { name: 'Speichern' }).click();
  assert.match(await block.locator('#bezugFehler').innerText(), /Namen/);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'bezugName');
  await block.getByLabel('Name').fill('Berta <b>Beispiel</b>');
  await block.getByLabel('Beziehung').selectOption('mutter');
  await block.getByLabel('Telefon').fill('0000 123456');
  await page.evaluate(() => { /** @type {any} */ (globalThis).__serverFehler = true; });
  await block.getByRole('button', { name: 'Speichern' }).click();
  await block.getByText('Nicht gespeichert').waitFor();
  assert.equal(await block.getByLabel('Telefon').inputValue(), '0000 123456', 'Eingabe verloren');
  await page.evaluate(() => { /** @type {any} */ (globalThis).__serverFehler = false; });
  const breite = page.viewportSize().width;
  const zuKlein = await block.evaluate((el, w) => [...el.querySelectorAll('button, .form-input, .form-select')].filter((x) => { const r = x.getBoundingClientRect(); return r.height < (w < 769 ? 43.5 : 32) || r.left < 0 || r.right > w; }).length, breite);
  assert.equal(zuKlein, 0, 'Bedienfläche zu klein (Handy: 44 px) oder außerhalb');
  if (BILD) { await block.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${BILD}/${name}-form.png`, animations: 'disabled' }); }
  await block.getByRole('button', { name: 'Speichern' }).click();
  await block.locator('.bezug-person').waitFor();
  assert.match(await block.innerText(), /Berta <b>Beispiel<\/b>/);
  assert.doesNotMatch(await block.innerText(), /Andere Akte/);
  assert.equal(await block.locator('a[href="tel:0000123456"]').count(), 1);
  if (BILD) { await block.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${BILD}/${name}-liste.png`, animations: 'disabled' }); }
  await block.getByRole('button', { name: /bearbeiten/ }).click();
  await block.getByLabel('Darf die Person rechtlich vertreten?').selectOption('ja');
  await block.getByLabel('Darf den Patienten abholen').check();
  await block.getByRole('button', { name: 'Speichern' }).click();
  await block.getByText('Vertretung laut Angabe · darf abholen').waitFor();
  await block.getByRole('button', { name: /entfernen/ }).click();
  await page.click('#confirmModalOk');
  await block.getByText('Noch niemand eingetragen').waitFor();
}

/** Am Termin steht der Kontakt genau dieses Patienten, mit Nummer zum Antippen. */
async function termin(page, name) {
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await page.locator('#dvColsWrap .dv-booking-block').first().click();
  const box = page.locator('#bkBezug');
  await box.waitFor();
  assert.equal(await box.locator('a[href^="tel:"]').count(), 1);
  assert.match(await box.innerText(), /Kontakt \d+ \(Vater\) 0000 999999/);
  if (BILD) { await box.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${BILD}/${name}.png`, animations: 'disabled' }); }
}
const JEDER = `
;tabellen.patient_bezugspersonen = tabellen.leads.map((l, i) => ({ id: 'k' + i, owner_id: OWNER, lead_id: l.id, name: 'Kontakt ' + i, rolle: 'vater', vertretungsberechtigt: 'nein', abholberechtigt: false, telefon: '0000 999999', email: null, created_at: '2026-10-01' }));`;

async function physio(page) {
  await akte(page, KIND);
  assert.equal(await page.locator('#pdBezug').count(), 0);
}

try {
  await Promise.all([
    fall('ergo-1280-hell', { sektor: 'ergotherapie', breite: 1280, theme: 'hell' }, ergo),
    fall('ergo-390-dunkel', { sektor: 'ergotherapie', breite: 390, theme: 'dunkel' }, ergo),
  ]);
  await Promise.all([
    fall('termin-1280-hell', { sektor: 'ergotherapie', breite: 1280, theme: 'hell', mehr: JEDER }, termin),
    fall('physio-ohne-block', { sektor: 'physiotherapy', breite: 1280, theme: 'hell' }, physio),
  ]);
  assert.equal(rot, 0, `${rot} Läufe gescheitert`);
  console.log('Alle Prüfungen bestanden.');
} finally { await browser.close(); await server.stop(); }
