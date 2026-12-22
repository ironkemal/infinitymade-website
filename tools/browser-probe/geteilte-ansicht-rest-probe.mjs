/**
 * Klickwege der übrigen geteilten Seiten (Notizen, …) an der echten dashboard.html mit erfundenen Daten:
 * node tools/browser-probe/geteilte-ansicht-rest-probe.mjs [Seite]
 */
import assert from 'node:assert/strict';
process.env.REDESIGN_PORT ||= '0';
const { konsoleBeobachten } = await import('./konsole.mjs');
const { starteServer, starteBrowser, oeffneDashboard, wechsle } = await import('../redesign-harness.mjs');

const server = await starteServer(), browser = await starteBrowser();
const ok = (/** @type {string} */ t) => console.log(`OK ${t}`);
const lauf = async (/** @type {any} */ o, /** @type {(page: any) => Promise<void>} */ tun) => {
  const { page, kontext, protokoll } = await oeffneDashboard(browser, { basis: server.basis, hoehe: 900, theme: 'hell', design: 'alt', ...o });
  const konsole = konsoleBeobachten(page);
  await tun(page);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${tun.name}: kein waagrechter Überlauf`);
  // Im Szenario „fehler“ antwortet jede Abfrage absichtlich mit 503: dort zählen nur Skriptfehler.
  assert.deepEqual([...protokoll.seitenfehler, ...(o.szenario === 'fehler' ? [] : [...protokoll.konsole, ...konsole.fehler])], [], `${tun.name}: keine Seiten- oder Konsolenfehler`);
  await kontext.close();
};
const log = (/** @type {any} */ page) => page.evaluate(() => JSON.parse(JSON.stringify(/** @type {any} */ (window).__rsFixture)));

async function notizenInhaber(page) {
  await wechsle(page, 'notizen');
  const zeilen = page.locator('#notesPatientList .ga-e'), titel = page.locator('#notizenPatientenTitel');
  await zeilen.first().waitFor();
  assert.equal(await titel.isVisible(), false, 'beim Öffnen ist niemand gewählt');
  await page.locator('#notesPatientList .ga-e-unten', { hasText: 'Keine Notiz' }).first().waitFor();
  const vorher = (await log(page)).reads.filter((/** @type {string} */ t) => t === 'patient_notes').length;
  await zeilen.first().focus(); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(300);
  assert.equal((await log(page)).reads.filter((/** @type {string} */ t) => t === 'patient_notes').length, vorher, 'Pfeiltasten laden keinen Inhalt');
  const mit = page.locator('#notesPatientList .ga-e', { hasText: 'Geändert am' }).first(), name = await mit.locator('.ga-e-name').innerText();
  await mit.click();
  await page.waitForFunction(() => /** @type {any} */ (document.getElementById('notesTherapist')).value.length > 5);
  assert.equal(await titel.innerText(), name);
  ok('Notizen: Inhalt erst nach Klick, Liste zeigt nur den Zeitpunkt');

  await page.locator('#notesTherapist').fill('Noch nicht gespeichert');
  const ohne = page.locator('#notesPatientList .ga-e', { hasText: 'Keine Notiz' }).first();
  await ohne.click();
  await page.getByRole('button', { name: 'Zurück zur Notiz' }).click();
  assert.equal(await titel.innerText(), name); assert.equal(await page.locator('#notesTherapist').inputValue(), 'Noch nicht gespeichert');
  await ohne.click(); await page.getByRole('button', { name: 'Verwerfen' }).click();
  await page.waitForFunction((n) => document.getElementById('notizenPatientenTitel')?.textContent !== n, name);
  await page.waitForFunction(() => !(/** @type {any} */ (document.getElementById('notesSaveBtn')).disabled));
  assert.equal(await page.locator('#notesTherapist').inputValue(), '');
  ok('Notizen: ungespeicherter Text wird erst nach Rückfrage verworfen');

  await page.locator('#notizenMehr, .ga-kopf .ga-mehr').locator('visible=true').first().click();
  await page.getByText('Formulare und Legende').click();
  assert.ok(await page.locator('#notizenDokumentation #settingsFormulareSection').isVisible());
  await page.locator('#notesDokuZu').click();
  assert.ok(await page.locator('#notesDetail').isVisible());
  assert.equal((await log(page)).writes.length, 0);
  ok('Notizen: Formulare und Legende über „Mehr", zurück zur Notiz');
}

async function notizenHandy(page) {
  await wechsle(page, 'notizen');
  const zeile = page.locator('#notesPatientList .ga-e').nth(1);
  await zeile.click();
  await page.locator('#notesSaveBtn').waitFor();
  assert.equal(await page.locator('#notesPatientInput').isVisible(), false);
  await page.locator('#notesDetail [data-ga-zurueck]').click();
  assert.ok(await zeile.isVisible());
  ok('Notizen Handy: Liste, Person, zurück');
}

async function notizenFehler(page) {
  await wechsle(page, 'notizen');
  await page.locator('#notesPatientList', { hasText: 'konnten nicht geladen werden' }).waitFor();
  ok('Notizen: Ladefehler steht in der Liste, nicht „Noch keine Patienten"');
}

try {
  const nur = process.argv[2] || '';
  /** @type {Array<[any, (page: any) => Promise<void>]>} */
  const alle = [
    [{ breite: 1440, design: 'neu' }, notizenInhaber],
    [{ breite: 390 }, notizenHandy],
    [{ breite: 1440, szenario: 'fehler' }, notizenFehler],
  ];
  const laeufe = alle.filter(([, f]) => f.name.startsWith(nur)).map(([o, f]) => () => lauf(o, f));
  // Höchstens vier Seiten zugleich, sonst läuft der Rechner in Zeitüberschreitungen.
  await Promise.all(Array.from({ length: 4 }, async () => { for (let l = laeufe.shift(); l; l = laeufe.shift()) await l(); }));
} finally { await browser.close(); await server.stop(); }
