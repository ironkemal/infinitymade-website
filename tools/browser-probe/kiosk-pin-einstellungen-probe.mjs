/** PIN-Ersteinrichtung und Änderung. Die PIN-API bleibt im synthetischen Browser. */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

async function neuLaden(page) {
  await Promise.all([
    page.waitForResponse('**/api/kiosk/pin/status'),
    page.reload({ waitUntil: 'domcontentloaded' }),
  ]);
  await page.locator('#app').waitFor();
}

process.env.REDESIGN_PORT ||= '0';
const server = await starteServer();
const browser = await starteBrowser();
const vorher = '4817';
const nachher = '6372';
try {
  for (const [rolle, breite, design, theme] of [
    ['owner', 1280, 'alt', 'hell'],
    ['employee', 390, 'neu', 'dunkel'],
  ]) {
    const { page, kontext, protokoll } = await oeffneDashboard(browser, { basis: server.basis, rolle, breite, design, theme, szenario: 'voll' });
    const konsole = konsoleBeobachten(page, { erlaubt: [{
      muster: /^Failed to load resource: the server responded with a status of 400 \(Bad Request\)$/,
      grund: 'Die lokale Route weist eine absichtlich schwache PIN zurück.',
    }, {
      muster: /^Failed to load resource: the server responded with a status of 401 \(Unauthorized\)$/,
      grund: 'Die lokalen Routen weisen eine falsche aktuelle PIN und die alte PIN beim Kiosk-Ausstieg zurück.',
    }] });
    try {
      let pin = null;
      let statusVerfuegbar = false;
      let speicherAntwortFrei;
      let speicherAntwortWartet;
      const versuche = [];
      await page.route('**/api/kiosk/pin/status', route => route.fulfill({
        json: statusVerfuegbar ? { pinSet: pin !== null, lockedUntil: null } : {},
      }));
      await page.route('**/api/kiosk/pin/set', async route => {
        assert.match(route.request().headers().authorization, /^Bearer \S+$/);
        const eingabe = route.request().postDataJSON();
        versuche.push(eingabe);
        if (eingabe.pin === '1111') {
          return route.fulfill({ status: 400, json: { error: 'PIN zu einfach. Bitte eine weniger vorhersehbare Kombination wählen.' } });
        }
        if (pin !== null && eingabe.currentPin !== pin) {
          return route.fulfill({ status: 401, json: { error: 'Aktuelle PIN ist falsch.' } });
        }
        await speicherAntwortWartet;
        pin = eingabe.pin;
        return route.fulfill({ json: { ok: true } });
      });
      await page.route('**/api/kiosk/pin/verify', route => route.request().postDataJSON().pin === pin
        ? route.fulfill({ json: { ok: true } })
        : route.fulfill({ status: 401, json: { ok: false, remainingAttempts: 2 } }));

      const hinweis = page.getByRole('region', { name: 'Kiosk-PIN einrichten' });
      const einrichten = hinweis.getByRole('button', { name: 'PIN festlegen' });
      const einstieg = page.locator('#settingsKioskPinBtn');
      const dialog = page.locator('#kioskPinSetupModal');
      const aktuell = dialog.locator('#kioskSetupCurrentPin');
      const neu = dialog.locator('#kioskSetupPin');
      const bestaetigung = dialog.locator('#kioskSetupPinConfirm');
      const speichern = dialog.locator('#kioskSetupSaveBtn');
      const fehler = dialog.locator('#kioskSetupError');

      await neuLaden(page);
      assert.equal(await hinweis.isVisible(), false);
      assert.equal(await wechsle(page, 'settings'), true);
      await page.evaluate(() => { location.hash = '#settings/konto'; });
      await einstieg.click();
      await page.locator('.toast.error', { hasText: 'PIN-Status konnte nicht geladen werden.' }).waitFor();
      assert.equal(await dialog.isVisible(), false);
      assert.equal(versuche.length, 0);

      statusVerfuegbar = true;
      await page.evaluate(() => history.replaceState(null, '', location.pathname + location.search));
      await neuLaden(page);
      await hinweis.waitFor();
      assert.equal(await hinweis.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth), true);
      assert.equal(await einrichten.evaluate(el => el.getBoundingClientRect().height >= 44), true);
      if (process.env.PRAXURA_PROBE_SCREENSHOTS) await page.screenshot({ animations: 'disabled', path: join(process.env.PRAXURA_PROBE_SCREENSHOTS, `kiosk-einrichtung-${breite}.png`) });

      if (rolle === 'owner') {
        // Ein anderer Tab hat die PIN seit dem Laden bereits gesetzt.
        pin = vorher;
        await einrichten.click();
        await hinweis.waitFor({ state: 'detached' });
        assert.equal(await dialog.isVisible(), false);
        assert.equal(versuche.length, 0);
        pin = null;
        await neuLaden(page);
      }

      await einrichten.click();
      await page.getByRole('dialog', { name: 'PIN festlegen' }).waitFor();
      assert.equal(await aktuell.isVisible(), false);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'kioskSetupPin');
      await page.waitForFunction(() => {
        const dialog = document.getElementById('kioskPinSetupModal');
        const { x, y, width, height } = dialog.getBoundingClientRect();
        return dialog.scrollWidth <= dialog.clientWidth && width <= innerWidth
          && Math.abs(x + width / 2 - innerWidth / 2) <= 2 && Math.abs(y + height / 2 - innerHeight / 2) <= 2;
      });
      if (process.env.PRAXURA_PROBE_SCREENSHOTS) await page.screenshot({ animations: 'disabled', path: join(process.env.PRAXURA_PROBE_SCREENSHOTS, `kiosk-einrichtung-dialog-${breite}.png`) });

      await neu.fill('48');
      await speichern.click();
      assert.match(await fehler.textContent(), /4 Ziffern/);
      await neu.fill(vorher);
      await bestaetigung.fill('8146');
      await speichern.click();
      assert.match(await fehler.textContent(), /stimmen nicht überein/);
      assert.equal(versuche.length, 0);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'kioskPinEinrichtungBtn');
      assert.equal(await hinweis.isVisible(), true);

      await einrichten.click();
      for (const feld of [neu, bestaetigung]) assert.equal(await feld.inputValue(), '');
      await neu.fill('1111');
      await bestaetigung.fill('1111');
      await speichern.click();
      await fehler.filter({ hasText: 'PIN zu einfach.' }).waitFor();
      assert.equal(pin, null);
      assert.equal(versuche.length, 1);

      await neu.fill(vorher);
      await bestaetigung.fill(vorher);
      speicherAntwortWartet = new Promise((resolve) => { speicherAntwortFrei = resolve; });
      await bestaetigung.press('Enter');
      await page.locator('#kioskSetupSaveBtn:disabled').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await dialog.isVisible(), true);
      assert.equal(await page.locator('#kioskPinEinrichtung').isVisible(), true);
      await dialog.locator('form').evaluate(form => form.requestSubmit());
      speicherAntwortFrei();
      await dialog.waitFor({ state: 'hidden' });
      await hinweis.waitFor({ state: 'detached' });
      await page.waitForFunction(() => document.activeElement?.id === 'mainArea');
      assert.equal(pin, vorher);
      assert.deepEqual(versuche.slice(1), [{ pin: vorher }]);
      assert.equal(await page.locator('#kioskOverlay').isVisible(), false);

      await neuLaden(page);
      assert.equal(await hinweis.isVisible(), false);
      assert.equal(await wechsle(page, 'settings'), true);
      await page.evaluate(() => { location.hash = '#settings/konto'; });
      await einstieg.click();
      await page.getByRole('dialog', { name: 'PIN ändern' }).waitFor();
      assert.equal(await aktuell.isVisible(), true);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'kioskSetupCurrentPin');
      await neu.fill(nachher);
      await bestaetigung.fill(nachher);
      await speichern.click();
      assert.match(await fehler.textContent(), /aktuelle vierstellige PIN/);
      assert.equal(versuche.length, 2);
      await aktuell.fill('2549');
      await speichern.click();
      await fehler.filter({ hasText: 'Aktuelle PIN ist falsch.' }).waitFor();
      assert.equal(pin, vorher);
      await aktuell.fill(vorher);
      await bestaetigung.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.toast.success', { hasText: 'PIN gespeichert.' }).waitFor();
      assert.equal(pin, nachher);
      assert.deepEqual(versuche.at(-1), { pin: nachher, currentPin: vorher });
      assert.equal(versuche.length, 4);
      assert.equal(await page.locator('#kioskOverlay').isVisible(), false);
      assert.equal(await page.locator('#panel-settings.active').count(), 1);
      await page.waitForFunction(() => document.activeElement?.id === 'settingsKioskPinBtn');

      await einstieg.click();
      await page.getByRole('dialog', { name: 'PIN ändern' }).waitFor();
      for (const feld of [aktuell, neu, bestaetigung]) assert.equal(await feld.inputValue(), '');
      await aktuell.fill(nachher);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.waitForFunction(() => document.activeElement?.id === 'settingsKioskPinBtn');
      assert.equal(await aktuell.inputValue(), '');
      assert.equal(versuche.length, 4);

      assert.equal(await wechsle(page, 'anamnese'), true);
      await page.locator('#anamPatientSuche').fill('Erika');
      await page.locator('#panel-anamnese .patient-search-list li[data-id]').filter({ hasText: 'Erika Musterfrau' }).click();
      await page.locator('#panel-anamnese[data-anam-bereit="1"]').waitFor();
      await page.locator('#kioskStartBtn').click();
      const kiosk = page.locator('#kioskOverlay');
      await kiosk.waitFor();
      await page.locator('#kioskExitBtn').click();
      for (const [i, ziffer] of [...vorher].entries()) await page.locator(`#kioskPin${i + 1}`).fill(ziffer);
      await page.locator('#kioskPinError').filter({ hasText: 'Falsche PIN.' }).waitFor();
      assert.equal(await kiosk.isVisible(), true);
      for (const [i, ziffer] of [...nachher].entries()) await page.locator(`#kioskPin${i + 1}`).fill(ziffer);
      await kiosk.waitFor({ state: 'hidden' });

      assert.deepEqual(protokoll.seitenfehler, []);
      assert.deepEqual(await page.evaluate(() => window.__rsFixture?.writes || []), []);
      assert.equal(konsole.erlaubtGesehen.length, 3);
      assert.equal(konsoleAuswerten(konsole, `Kiosk-PIN ${rolle}`), true);
      console.log(`PASS ${rolle} ${breite}px: PIN eingerichtet, bestätigt, geändert und für den Kiosk-Ausstieg verwendet`);
    } finally {
      await kontext.close();
    }
  }
} finally {
  await browser.close();
  await server.stop();
}
