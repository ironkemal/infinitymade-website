/** Bereichswechsel löscht keine Eingaben ohne Rückfrage: Notizen, Verfügbarkeit, Tagesbehandlung; dazu die Tippfenster (Patient, Fahrt, Zuweiser …).
 *  Unberührt → keine Frage. „Weiter bearbeiten“ hält Bereich und Text. „Verwerfen“ wechselt, danach keine zweite Frage.
 *  Eine JSON-Zeile; Exit 1 bei Abweichung. Aufruf: node tools/browser-probe/bereich-verlassen-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '0';
const server = await starteServer(); const browser = await starteBrowser();
const { page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, rolle: 'owner', design: process.argv.includes('--alt') ? 'alt' : 'neu' });
page.setDefaultTimeout(6000);
const konsole = konsoleBeobachten(page);
const fehler = []; let geprueft = 0;
const pruefe = (name, ok, info) => { geprueft++; if (!ok) fehler.push(info === undefined ? name : `${name}: ${JSON.stringify(info)}`); };
const frage = () => page.locator('#confirmModal').isVisible();
const antworte = async (ja) => { if (await frage()) { await page.locator('#confirmModal').getByRole('button', { name: ja ? 'Verwerfen' : 'Weiter bearbeiten' }).click(); await ruhe(page, 300); } };
const weg = async () => { await page.evaluate(() => { globalThis.gehZuEinstellung('settings'); }); await ruhe(page, 400); };
const zeile = () => page.locator('#podVordList [data-vord-id]');
const FAELLE = [
  { bereich: 'notizen', auf: () => page.locator('#panel-notizen button', { hasText: 'Karl Testmann' }).first().click(), feld: '#notesTherapist', wert: 'Uferlos' },
  { bereich: 'hours', auf: async () => {}, feld: '#wh-end-1', wert: '19:15' },
  { bereich: 'podologie-billing', auf: async () => { for (let i = 0; i < await zeile().count() && !await page.locator('#podBehNotizen').count(); i++) { await zeile().nth(i).click(); await ruhe(page, 700); } }, feld: '#podBehNotizen', wert: 'Uferlos' },
];
for (const f of FAELLE) {
  try {
    await wechsle(page, f.bereich); await ruhe(page, 300); await f.auf(); await page.locator(f.feld).waitFor(); await ruhe(page, 300);
    await weg(); pruefe(`${f.bereich}: unberührt keine Frage`, !await frage() && await page.locator('#panel-settings').isVisible()); await antworte(true);
    await wechsle(page, f.bereich); await ruhe(page, 300); await f.auf(); await page.locator(f.feld).waitFor(); await ruhe(page, 300);
    await page.fill(f.feld, f.wert); await weg();
    pruefe(`${f.bereich}: fragt`, await frage()); await antworte(false);
    pruefe(`${f.bereich}: „Weiter bearbeiten“ hält`, await page.locator(`#panel-${f.bereich}`).isVisible() && await page.inputValue(f.feld) === f.wert);
    if (f.bereich === 'podologie-billing') {
      await zeile().last().click(); await ruhe(page, 200);
      pruefe('Tagesbehandlung: andere Verordnung fragt', await frage()); await antworte(false);
      pruefe('Tagesbehandlung: Notiz bleibt', await page.inputValue(f.feld) === f.wert);
    }
    await weg(); await antworte(true);
    pruefe(`${f.bereich}: „Verwerfen“ wechselt`, await page.locator('#panel-settings').isVisible() && !await frage());
    await wechsle(page, f.bereich); await ruhe(page, 300); pruefe(`${f.bereich}: Rückkehr ohne Frage`, !await frage());
  } catch (e) { fehler.push(`${f.bereich} Abbruch: ` + String(e.message).split('\n')[0]); }
}
await page.evaluate(() => { globalThis.gehZuEinstellung('settingsBusinessesSection'); }); await ruhe(page, 500); await page.evaluate(() => { for (let e = document.getElementById('businessModal').parentElement; e; e = e.parentElement) e.hidden = false; }); // liegt im Einstellungsbereich
await wechsle(page, 'overview'); await wechsle(page, 'settings'); await page.locator('#panel-settings').getByText('Mein Konto').first().click(); await ruhe(page, 500);
{ const feld = page.locator('#panel-settings input[id^="meinProfil_"]:visible').first(); const nav = () => page.evaluate(() => { [...document.querySelectorAll('.sidebar-item')].find((e) => /Überblick/.test(e.textContent)).click(); });
  await feld.fill('Uferlos'); await nav(); await ruhe(page, 300);
  pruefe('settings: fragt', await frage()); await antworte(false);
  pruefe('settings: hält', await feld.inputValue() === 'Uferlos');
  await nav(); await ruhe(page, 300); await antworte(true); pruefe('settings: „Verwerfen“ wechselt', await page.locator('#panel-overview').isVisible()); }
await page.evaluate(() => { globalThis.gehZuEinstellung('settingsBusinessesSection'); }); await ruhe(page, 400);
// Tippfenster: nur hineingeklickt → schließt ohne Frage; getippt → Rückfrage, „Weiter bearbeiten“ hält den Text.
for (const id of ['leadModal', 'schnellerfassungModal', 'wlModal', 'fbFahrtEditModal', 'b2bModal', 'arztQuickModal', 'emailComposeModal', 'businessModal', 'addEmployeeModal']) {
  try {
    const auf = () => page.evaluate((i) => { document.getElementById(i).hidden = false; }, id);
    const feld = page.locator(`#${id} :is(input[type=text], input:not([type]), textarea, input[type=email]):visible`).first();
    await auf(); await feld.click(); await page.keyboard.press('Escape'); await ruhe(page, 200);
    pruefe(`${id}: unberührt schließt`, !await frage() && await page.locator(`#${id}`).isHidden()); await antworte(true);
    await auf(); await feld.fill('Uferlos'); await page.keyboard.press('Escape'); await ruhe(page, 200);
    pruefe(`${id}: getippt fragt`, await frage()); await antworte(false);
    pruefe(`${id}: Text bleibt`, await page.locator(`#${id}`).isVisible() && await feld.inputValue() === 'Uferlos');
    await page.keyboard.press('Escape'); await ruhe(page, 200); await antworte(true);
    pruefe(`${id}: „Verwerfen“ schließt`, await page.locator(`#${id}`).isHidden());
    await page.evaluate((i) => { document.getElementById(i).hidden = true; }, id);
  } catch (e) { fehler.push(`${id} Abbruch: ` + String(e.message).split('\n')[0]); await page.evaluate((i) => { document.getElementById(i).hidden = true; }, id); }
}
const sauber = konsoleAuswerten(konsole, 'bereich-verlassen');
console.log(JSON.stringify({ probe: 'bereich-verlassen', geprueft, fehler }));
await browser.close(); await server.stop();
process.exit(fehler.length || !sauber ? 1 : 0);
