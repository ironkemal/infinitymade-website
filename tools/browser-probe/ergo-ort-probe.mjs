/**
 * Abweichender Behandlungsort mit dem echten Dashboard und erfundenen Werten (E17):
 * eintragen, speichern, in der Akte lesen, leeren; Physio sieht und schreibt das Feld nicht.
 * Aufruf: node tools/browser-probe/ergo-ort-probe.mjs   (eigener Port 8217, PROBE_BILD=<Ordner> für Bilder)
 */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

const ORT = 'Kita Sonnenhof, Musterweg 3, 53721 Siegburg';
/** Sektor setzen und jede Änderung an leads mitschreiben. */
const daten = (sektor) => `
;tabellen.profiles[0].sector = '${sektor}';
globalThis.__geschrieben = [];
globalThis.__rsAntwort = ({ tabelle, schreib, daten }) => {
  if (tabelle !== 'leads' || schreib !== 'update') return undefined;
  globalThis.__geschrieben.push(structuredClone(daten));
  Object.assign(leads[0], daten);
  return { data: clone(leads[0]), error: null };
};
`;

process.env.REDESIGN_PORT ||= '8217';
const server = await starteServer();
const browser = await starteBrowser();
const BILD = process.env.PROBE_BILD;
const LEAD = '20000000-0000-4000-8000-000000000001';

/** Mehr-Menü öffnen und „Angaben bearbeiten“ wählen. Kommen die Akten-Daten erst danach an, zeichnet die Seite neu und das
 *  Menü ist wieder zu: dann noch einmal öffnen, wie es auch ein Mensch täte. Höchstens viermal. */
async function mehrBearbeiten(page) {
  const punkt = page.getByText('Angaben bearbeiten', { exact: true });
  for (let i = 0; ; i++) {
    await ruhe(page, 300);
    await page.locator('#patDetail').getByRole('button', { name: 'Mehr' }).click();
    try { await punkt.click({ timeout: 2000 }); return; } catch (e) { if (i === 3) throw e; }
  }
}

/** Bearbeiten-Dialog der Person über Patientenliste und Mehr-Menü öffnen, wie in der Praxis. */
async function bearbeiten(page) {
  await wechsle(page, 'kunden');
  await page.locator(`[data-ga-id="${LEAD}"]`).first().click();
  await mehrBearbeiten(page);
  await page.locator('#leadModal').waitFor();
  await ruhe(page, 300);
}
const geschrieben = (page) => page.evaluate(() => /** @type {any} */ (globalThis).__geschrieben);
const speichern = async (page) => { await page.click('#leadSaveBtn'); await page.locator('#leadModal').waitFor({ state: 'hidden' }); await ruhe(page, 400); };

let rot = 0;
async function fall(name, { sektor, breite, theme }, ablauf) {
  const { page, kontext } = await oeffneDashboard(browser, {
    basis: server.basis, breite, hoehe: 900, theme, design: 'neu', fixtureAnpassen: (/** @type {string} */ f) => f + daten(sektor),
  });
  const konsole = konsoleBeobachten(page);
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
  await bearbeiten(page);
  const feld = page.getByLabel('Anderer Behandlungsort');
  await feld.scrollIntoViewIfNeeded();
  const mass = await feld.boundingBox();
  const breite = page.viewportSize().width;
  assert.ok(mass && mass.x >= 0 && mass.x + mass.width <= breite, 'Feld läuft seitlich hinaus');
  if (BILD) await page.screenshot({ path: `${BILD}/${name}.png`, animations: 'disabled' });
  await feld.fill(`  ${ORT}  `);
  await speichern(page);
  assert.equal((await geschrieben(page)).at(-1)?.behandlungsort, ORT);
  await page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), LEAD);
  await page.locator('#pdInfoGrid').getByText(ORT).waitFor();
  assert.match(await page.locator('#pdInfoGrid').innerText(), /Behandlungsort/i);
  if (BILD) await page.screenshot({ path: `${BILD}/${name}-akte.png`, animations: 'disabled' });
}

async function leeren(page) {
  await bearbeiten(page);
  await page.fill('#lead-behandlungsort', ORT);
  await speichern(page);
  await mehrBearbeiten(page);
  assert.equal(await page.inputValue('#lead-behandlungsort'), ORT);
  await page.fill('#lead-behandlungsort', '');
  await speichern(page);
  assert.equal((await geschrieben(page)).at(-1)?.behandlungsort, null);
}

async function physio(page) {
  await bearbeiten(page);
  assert.equal(await page.locator('#lead-behandlungsort').isVisible(), false);
  await speichern(page);
  const zeile = (await geschrieben(page)).at(-1);
  assert.ok(zeile && !('behandlungsort' in zeile), 'Physio schreibt das Ergo-Feld');
}

try {
  await Promise.all([
    fall('ergo-1280-hell', { sektor: 'ergotherapie', breite: 1280, theme: 'hell' }, ergo),
    fall('ergo-390-dunkel', { sektor: 'ergotherapie', breite: 390, theme: 'dunkel' }, ergo),
  ]);
  await Promise.all([
    fall('ergo-leeren', { sektor: 'ergotherapie', breite: 1280, theme: 'hell' }, leeren),
    fall('physio-unveraendert', { sektor: 'physiotherapy', breite: 1280, theme: 'hell' }, physio),
  ]);
  assert.equal(rot, 0, `${rot} Läufe gescheitert`);
  console.log('Alle Prüfungen bestanden.');
} finally { await browser.close(); await server.stop(); }
