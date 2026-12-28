/** Ein-Tipp-Terminstatus im Kalender (Phase 2.3a: module/kalender-block.js + module/kalender-kontextmenue.js):
 *  Prüft den direkten Aktionsknopf (`[data-cal-status-btn]`) in Tages- und Wochenansicht:
 *  1 Klick öffnet `.kal-kontextmenue` (NICHT `#bkActionModal`), alle 5 Einträge sichtbar,
 *  Tippziele ≥ 44 px im neuen Design, zweiter Klick (Toggle) und Escape schließen sauber
 *  (`aria-expanded="false"`), Escape gibt Fokus an den Knopf zurück, Klick auf die übrige
 *  Blockfläche öffnet weiterhin `#bkActionModal`. Kein Überlauf, keine Konsolen-/Seitenfehler. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18771';

const server = await starteServer();
const browser = await starteBrowser();
const erg = [];

async function schliessePanel(page) {
  await page.keyboard.press('Escape');
  await ruhe(page, 200);
  await page.evaluate(() => {
    const m = document.getElementById('bkActionModal');
    if (m) { m.hidden = true; m.style.display = 'none'; }
  });
}

async function pruefeTrigger(page, blockSel, { design, name }) {
  const block = page.locator(blockSel).filter({ visible: true }).first();
  await block.waitFor({ state: 'visible', timeout: 15000 });
  const btn = block.locator('[data-cal-status-btn]');
  await btn.waitFor({ state: 'visible', timeout: 10000 });

  assert.equal(await btn.getAttribute('aria-expanded'), 'false', `${name}: startet zugeklappt`);
  assert.equal(await block.evaluate((el) => el.tagName), 'DIV', `${name}: kein button-in-button`);
  assert.equal(await block.getAttribute('role'), 'button', `${name}: role="button" am Block`);

  // 1. Klick: Menü öffnet, Seitenpanel bleibt zu
  await btn.click();
  const menue = page.locator('.kal-kontextmenue');
  await menue.waitFor({ state: 'visible', timeout: 8000 });
  assert.equal(await btn.getAttribute('aria-expanded'), 'true', `${name}: aria-expanded=true`);
  const panelOffen = await page.locator('#bkActionModal').evaluate((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  assert.equal(panelOffen, false, `${name}: #bkActionModal bleibt beim Trigger-Klick zu`);

  const eintraege = menue.locator('.kal-kontextmenue-eintrag');
  assert.equal(await eintraege.count(), 5, `${name}: genau 5 Menüeinträge`);
  if (design === 'neu') {
    const hoehen = await eintraege.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    assert.ok(hoehen.every((h) => h >= 44), `${name}: Menüeinträge ≥ 44 px (${JSON.stringify(hoehen)})`);
  }

  // 2. Klick auf denselben Knopf: Toggle schließt
  await btn.click();
  await ruhe(page, 200);
  assert.equal(await menue.count(), 0, `${name}: Toggle schließt Menü`);
  assert.equal(await btn.getAttribute('aria-expanded'), 'false', `${name}: aria-expanded=false nach Toggle`);

  // 3. Öffnen + Escape: Fokus kehrt an den Auslöser zurück
  await btn.click();
  await menue.waitFor({ state: 'visible', timeout: 8000 });
  await page.keyboard.press('Escape');
  await ruhe(page, 200);
  assert.equal(await menue.count(), 0, `${name}: Escape schließt Menü`);
  assert.equal(await btn.getAttribute('aria-expanded'), 'false', `${name}: aria-expanded=false nach Escape`);
  const fokusZurueck = await btn.evaluate((el) => document.activeElement === el);
  assert.equal(fokusZurueck, true, `${name}: Escape gibt Fokus an Auslöser zurück`);

  // 4. Klick auf die übrige Blockfläche öffnet weiterhin #bkActionModal
  await block.click({ position: { x: 12, y: 12 } });
  await ruhe(page, 400);
  const panelNachBlockKlick = await page.locator('#bkActionModal').evaluate((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  assert.equal(panelNachBlockKlick, true, `${name}: Blockklick öffnet #bkActionModal`);
  await schliessePanel(page);
}

try {
  // Desktop: neu hell, neu dunkel, alt hell
  for (const [design, theme] of [['neu', 'hell'], ['neu', 'dunkel'], ['alt', 'hell']]) {
    const label = `desktop-${design}-${theme}`;
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme, szenario: 'voll', breite: 1440, hoehe: 900, rolle: 'owner', design,
    });
    const k = konsoleBeobachten(n.page);
    await wechsle(n.page, 'calendar');
    await ruhe(n.page, 500);

    await n.page.locator('.cal-view-btn[data-view="day"]').click();
    await ruhe(n.page, 400);
    await pruefeTrigger(n.page, '#dvColsWrap .dv-booking-block', { design, name: `${label}-tag` });

    await n.page.locator('.cal-view-btn[data-view="week"]').click();
    await ruhe(n.page, 500);
    await pruefeTrigger(n.page, '#wvColsWrap .wv-booking-block', { design, name: `${label}-woche` });

    assert.equal(await n.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: kein Überlauf`);
    assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], `${label}: keine Fehler`);
    konsoleAuswerten(k, label);
    erg.push(label);
    await n.kontext.close();
  }

  // Mobil 390 px, neu, hell
  {
    const label = 'handy-390-neu-hell';
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme: 'hell', szenario: 'voll', breite: 390, hoehe: 844, rolle: 'owner', design: 'neu',
    });
    const k = konsoleBeobachten(n.page);
    await n.page.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary' }); dispatchEvent(new Event('resize')); });
    await wechsle(n.page, 'calendar');
    await ruhe(n.page, 500);
    await n.page.locator('.px-kal-ansicht').click();
    await n.page.locator('.px-blatt .px-blatt-zeile', { hasText: /^Tag/ }).click();
    await ruhe(n.page, 500);
    await pruefeTrigger(n.page, '#dvColsWrap .dv-booking-block', { design: 'neu', name: `${label}-tag` });
    assert.equal(await n.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: kein Überlauf`);
    assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], `${label}: keine Fehler`);
    konsoleAuswerten(k, label);
    erg.push(label);
    await n.kontext.close();
  }

  console.log(JSON.stringify({ ok: true, erg }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, erg, fehler: String(e?.stack || e).slice(0, 1400) }));
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.stop?.();
  await server.ende?.();
}
