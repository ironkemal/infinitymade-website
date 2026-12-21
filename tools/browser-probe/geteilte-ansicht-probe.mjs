/**
 * Klickwege der geteilten Seiten (links Liste, rechts eine Person) an der echten dashboard.html
 * mit erfundenen Daten: node tools/browser-probe/geteilte-ansicht-probe.mjs
 */
import assert from 'node:assert/strict';
process.env.REDESIGN_PORT ||= '0';
const { starteServer, starteBrowser, oeffneDashboard, wechsle } = await import('../redesign-harness.mjs');

const server = await starteServer(), browser = await starteBrowser();
const ok = (/** @type {string} */ t) => console.log(`OK ${t}`);
const lauf = async (/** @type {any} */ o, /** @type {(page: any) => Promise<void>} */ tun) => {
  const { page, kontext, protokoll } = await oeffneDashboard(browser, { basis: server.basis, hoehe: 900, theme: 'hell', design: 'alt', ...o });
  await tun(page);
  assert.deepEqual(protokoll.seitenfehler, [], 'keine Seitenfehler');
  await kontext.close();
};

async function anfragenDesktop(page) {
  await wechsle(page, 'anfragen');
  const zeilen = page.locator('#anfragenList .ga-e'), titel = page.locator('#anfragenDetail h2');
  await zeilen.first().waitFor();
  assert.equal(await zeilen.count(), 3);
  assert.equal(await titel.innerText(), 'Jonas Beispielmann');
  await zeilen.first().focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await titel.innerText(), 'Lena Vorlage');
  assert.equal(await zeilen.nth(1).getAttribute('aria-current'), 'true');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  assert.equal(await titel.innerText(), 'Jonas Beispielmann');
  ok('Pfeiltasten wandern durch die Liste, am Anfang bleibt die Auswahl stehen');

  await zeilen.nth(1).click();
  const haupt = page.locator('#anfragenDetail .ga-btn-haupt');
  await page.locator('#anfragenDetail [data-ga-kachel]').first().waitFor();
  assert.match(await haupt.innerText(), /^Einbuchen: Di 27\.10\., 16:20 Uhr$/, 'freie Wunschzeit steht vorn');
  await page.locator('#anfragenDetail [data-ga-kachel="1"]').click();
  const text = await haupt.innerText();
  const [, tag, monat, zeit] = /(\d\d)\.(\d\d)\., (\d\d:\d\d)/.exec(text) || [];
  await haupt.click();
  await page.locator('#anfDatum').waitFor();
  assert.equal(await page.locator('#anfDatum').inputValue(), `2026-${monat}-${tag}`);
  assert.equal(await page.locator('#anfZeit').inputValue(), zeit);
  ok('gewählte Kachel steht in der Bestätigungsmaske; gebucht wird erst dort');
}

async function anfragenReiter(page) {
  await wechsle(page, 'anfragen');
  await page.locator('#anfragenList .ga-e').first().waitFor();
  await page.locator('.anfragen-tabs [data-status="approved"]').click();
  await page.locator('#anfragenDetail h2', { hasText: 'Greta Fiktiv' }).waitFor();
  assert.equal(await page.locator('#anfragenDetail .ga-btn-haupt').count(), 0, 'Bestätigtes hat keinen Einbuchen-Knopf');
  await page.locator('.anfragen-tabs [data-status="declined"]').click();
  await page.locator('#anfragenList .ga-leer').waitFor();
  await wechsle(page, 'kunden'); await wechsle(page, 'anfragen');
  await page.locator('#anfragenDetail h2', { hasText: 'Jonas Beispielmann' }).waitFor();
  assert.equal(await page.locator('.anfragen-tabs [data-status="pending"]').getAttribute('aria-pressed'), 'true');
  ok('Reiter wechseln; nach Verlassen der Seite steht wieder „Offen"');

  await page.locator('#anfragenEinstBtn').click();
  assert.equal(await page.locator('#anfragenDetail').isVisible(), false);
  assert.match(await page.locator('#bookingRequestLinkInput').inputValue(), /booking-request\.html\?business=/);
  assert.equal(await page.locator('#autoAcceptToggle').count(), 1);
  await page.locator('#anfragenEinstZu').click();
  assert.equal(await page.locator('#anfragenDetail').isVisible(), true);
  ok('Einstellungen: automatische Annahme und Buchungslink erreichbar, zurück führt zur Anfrage');
}

async function anfragenHandy(page) {
  await wechsle(page, 'anfragen');
  const liste = page.locator('#anfragenGeteilt .ga-links'), person = page.locator('#anfragenGeteilt .ga-rechts');
  await page.locator('#anfragenList .ga-e').first().waitFor();
  assert.deepEqual([await liste.isVisible(), await person.isVisible()], [true, false]);
  await page.locator('#anfragenList .ga-e').nth(1).click();
  assert.deepEqual([await liste.isVisible(), await person.isVisible()], [false, true]);
  await page.locator('#anfragenDetail [data-ga-zurueck]').click();
  assert.deepEqual([await liste.isVisible(), await person.isVisible()], [true, false]);
  assert.equal(await page.evaluate(() => /** @type {any} */ (document.activeElement)?.dataset.gaId === document.querySelector('.ga-e[aria-current="true"]')?.getAttribute('data-ga-id')), true);
  ok('Handy: erst Liste, nach dem Tippen die Person, zurück mit Fokus auf der Zeile');
}

try {
  await Promise.all([
    lauf({ breite: 1440 }, anfragenDesktop),
    lauf({ breite: 1440, design: 'neu' }, anfragenReiter),
    lauf({ breite: 390 }, anfragenHandy),
  ]);
} finally { await browser.close(); await server.stop(); }
