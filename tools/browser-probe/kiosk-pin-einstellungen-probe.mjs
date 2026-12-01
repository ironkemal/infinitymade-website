/** PIN-Verwaltung im Konto. Die PIN-API bleibt vollständig im synthetischen Browser. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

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
    const konsole = konsoleBeobachten(page, { erlaubt: rolle === 'owner' ? [{
      muster: /^Failed to load resource: the server responded with a status of 401 \(Unauthorized\)$/,
      grund: 'Die lokale Route weist eine absichtlich falsche aktuelle PIN zurück.',
    }] : [] });
    try {
      let pin = rolle === 'owner' ? vorher : null;
      let statusVerfuegbar = false;
      const versuche = [];
      await page.route('**/api/kiosk/pin/status', route => route.fulfill({
        json: statusVerfuegbar ? { pinSet: pin !== null, lockedUntil: null } : {},
      }));
      await page.route('**/api/kiosk/pin/set', route => {
        const eingabe = route.request().postDataJSON();
        versuche.push(eingabe);
        if (pin !== null && eingabe.currentPin !== pin) {
          return route.fulfill({ status: 401, json: { error: 'Aktuelle PIN ist falsch.' } });
        }
        pin = eingabe.pin;
        return route.fulfill({ json: { ok: true } });
      });

      assert.equal(await wechsle(page, 'settings'), true);
      await page.evaluate(() => { location.hash = '#settings/konto'; });
      const einstieg = page.locator('#settingsKioskPinBtn');
      const dialog = page.locator('#kioskPinSetupModal');
      const aktuell = dialog.locator('#kioskSetupCurrentPin');
      const neu = dialog.locator('#kioskSetupPin');
      const bestaetigung = dialog.locator('#kioskSetupPinConfirm');
      const speichern = dialog.locator('#kioskSetupSaveBtn');
      const fehler = dialog.locator('#kioskSetupError');

      await einstieg.click();
      await page.locator('.toast.error', { hasText: 'PIN-Status konnte nicht geladen werden.' }).waitFor();
      assert.equal(await dialog.isVisible(), false);
      assert.equal(versuche.length, 0);

      statusVerfuegbar = true;
      await einstieg.click();
      const aendern = pin !== null;
      await page.getByRole('dialog', { name: aendern ? 'PIN ändern' : 'PIN festlegen' }).waitFor();
      assert.equal(await aktuell.isVisible(), aendern);
      const fokusId = aendern ? 'kioskSetupCurrentPin' : 'kioskSetupPin';
      assert.equal(await page.evaluate(() => document.activeElement?.id), fokusId);
      assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().width <= innerWidth), true);

      await neu.fill(nachher);
      await bestaetigung.fill('8146');
      if (aendern) {
        await speichern.click();
        assert.match(await fehler.textContent(), /aktuelle vierstellige PIN/);
        await aktuell.fill('2549');
      }
      await speichern.click();
      assert.match(await fehler.textContent(), /stimmen nicht überein/);
      assert.equal(versuche.length, 0);

      await bestaetigung.fill(nachher);
      if (aendern) {
        await speichern.click();
        await page.locator('#kioskSetupError', { hasText: 'Aktuelle PIN ist falsch.' }).waitFor();
        assert.equal(pin, vorher);
        await aktuell.fill(vorher);
      }
      await bestaetigung.press('Enter');
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.toast.success', { hasText: 'PIN gespeichert.' }).waitFor();
      assert.equal(pin, nachher);
      assert.deepEqual(versuche.at(-1), aendern ? { pin: nachher, currentPin: vorher } : { pin: nachher });
      assert.equal(versuche.length, aendern ? 2 : 1);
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
      assert.equal(versuche.length, aendern ? 2 : 1);
      assert.deepEqual(protokoll.seitenfehler, []);
      assert.deepEqual(await page.evaluate(() => window.__rsFixture?.writes || []), []);
      assert.equal(konsole.erlaubtGesehen.length, aendern ? 1 : 0);
      assert.equal(konsoleAuswerten(konsole, `Kiosk-PIN ${rolle}`), true);
      console.log(`PASS ${rolle} ${breite}px: PIN ${aendern ? 'geändert' : 'erstmals gesetzt'}`);
    } finally {
      await kontext.close();
    }
  }
} finally {
  await browser.close();
  await server.stop();
}
