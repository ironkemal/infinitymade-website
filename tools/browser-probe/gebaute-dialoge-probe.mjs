/** Im Code gebaute Dialoge sind per Tastatur bedienbar: Rolle, Name, Fokus hinein, Tab bleibt drin, Esc schließt, Fokus zurück.
 *  Eine JSON-Zeile; Exit 1 bei Abweichung. Aufruf: node tools/browser-probe/gebaute-dialoge-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '0';
const server = await starteServer(); const browser = await starteBrowser();
const { page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, rolle: 'owner', design: 'neu' });
page.setDefaultTimeout(6000);
const konsole = konsoleBeobachten(page);
const fehler = []; let geprueft = 0;
const pruefe = (name, ok, info) => { geprueft++; if (!ok) fehler.push(info === undefined ? name : `${name}: ${JSON.stringify(info)}`); };
async function pruefeDialog(name, sel, ausloeser) {
  await page.locator(sel).waitFor(); await ruhe(page, 150);
  const z = await page.evaluate((s) => { const m = document.querySelector(s); const f = m.closest('[role=dialog]') || m.querySelector('[role=dialog],[role=alertdialog]') || (m.matches('[role=dialog]') ? m : null);
    return { rolle: !!f, name: !!(f?.getAttribute('aria-label') || document.getElementById(f?.getAttribute('aria-labelledby'))?.textContent), drin: m.contains(document.activeElement) }; }, sel);
  pruefe(`${name}: Rolle, Name, Fokus`, z.rolle && z.name && z.drin, z);
  let draussen = 0; for (let i = 0; i < 15; i++) { await page.keyboard.press(i < 12 ? 'Tab' : 'Shift+Tab'); if (!await page.evaluate((s) => document.querySelector(s)?.contains(document.activeElement), sel)) draussen++; }
  pruefe(`${name}: Tab bleibt drin`, draussen === 0, draussen);
  await page.keyboard.press('Escape'); await ruhe(page, 250);
  pruefe(`${name}: Esc schließt`, await page.locator(sel).count() === 0);
  if (ausloeser) pruefe(`${name}: Fokus zurück`, await page.evaluate((s) => document.activeElement?.matches(s), ausloeser), await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)));
}
try {
  await wechsle(page, 'calendar');
  await page.locator('#panel-calendar').getByText('Karl Testmann').last().click(); await page.locator('#bkActionMehrBtn').click();
  await page.locator('#bkAktionsMenue').getByText('Absagen').click(); await ruhe(page, 200); await pruefeDialog('Absage', '#_absageModal');
  pruefe('Esc schließt nur die oberste Ebene', await page.locator('#bkActionModal').isVisible());
} catch (e) { fehler.push('Abbruch: ' + String(e.message).split('\n')[0]); await page.screenshot({ path: process.env.PROBE_BILD || '/tmp/gebaute-dialoge.png' }).catch(() => {}); }
const sauber = konsoleAuswerten(konsole, 'gebaute-dialoge');
console.log(JSON.stringify({ probe: 'gebaute-dialoge', geprueft, fehler }));
await browser.close(); await server.stop();
process.exit(fehler.length || !sauber ? 1 : 0);
