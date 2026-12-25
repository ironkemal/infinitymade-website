/** Fußbefund: Erfasstes geht nicht ohne Rückfrage verloren (Neuer Befund, anderer Patient, anderer Termin, Bereichswechsel).
 *  Unverändert → keine Frage. „Weiter bearbeiten“ hält Patient, Termin und Eingaben. Nach dem Speichern keine Frage.
 *  Eine JSON-Zeile; Exit 1 bei Abweichung. Aufruf: node tools/browser-probe/fussbefund-verwerfen-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '0';
const server = await starteServer(); const browser = await starteBrowser();
const { page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, rolle: 'owner', design: 'neu' });
page.setDefaultTimeout(8000);
const konsole = konsoleBeobachten(page);
const fehler = []; let geprueft = 0;
const pruefe = (name, ok, info) => { geprueft++; if (!ok) fehler.push(info === undefined ? name : `${name}: ${JSON.stringify(info)}`); };
const frage = () => page.locator('#confirmModal').isVisible();
const antworte = async (ja) => { await page.locator('#confirmModal').getByRole('button', { name: ja ? 'Verwerfen' : 'Weiter bearbeiten' }).click(); await ruhe(page, 250); };
const waehle = async (nr) => { await page.click('#fbpPatientSearch'); await page.locator('.fbp-patient-item').nth(nr).click(); await ruhe(page, 500); };
const notiz = () => page.inputValue('#fbpNotiz');
const patient = () => page.inputValue('#fbpPatient');
try {
  await wechsle(page, 'fussstatus'); await page.locator('#fbpPatientSearch').waitFor();
  await waehle(0); const erster = await patient();
  pruefe('Patient gewählt', !!erster);
  await page.click('#fbpNewBtn'); await ruhe(page, 200);
  pruefe('unverändert: „Neuer Befund“ ohne Frage', !await frage() && await patient() === '');
  await waehle(0); await page.fill('#fbpNotiz', 'Uferlos getippt'); await page.locator('.fbp-toe-btn').first().click();
  const wege = {
    'Neuer Befund': () => page.click('#fbpNewBtn'),
    'anderer Patient': () => waehle(1),
    'anderer Bereich': () => page.evaluate(() => { globalThis.gehZuEinstellung('settings'); }),
  };
  for (const [name, geh] of Object.entries(wege)) {
    await geh(); await ruhe(page, 250);
    pruefe(`${name}: fragt`, await frage());
    if (await frage()) await antworte(false);
    pruefe(`${name}: „Weiter bearbeiten“ hält alles`, await notiz() === 'Uferlos getippt' && await patient() === erster && await page.locator('#panel-fussstatus').isVisible());
  }
  const andere = await page.evaluate(() => { const s = document.getElementById('fbpTermin'); return [...s.options].map((o) => o.value).find((v) => v && v !== '__ohne__' && v !== s.value) || null; });
  if (andere) {
    const vorher = await page.inputValue('#fbpTermin');
    await page.selectOption('#fbpTermin', andere); await ruhe(page, 200);
    pruefe('anderer Termin: fragt', await frage()); if (await frage()) await antworte(false);
    pruefe('anderer Termin: Auswahl bleibt', await page.inputValue('#fbpTermin') === vorher && await notiz() === 'Uferlos getippt');
  }
  await page.click('#fbpNewBtn'); await antworte(true);
  pruefe('„Verwerfen“ leert die Karte', await notiz() === '' && await patient() === '');
  await waehle(1); await page.fill('#fbpNotiz', 'wird gespeichert');
  await page.click('#fbpSaveBtn'); await ruhe(page, 400);
  await page.click('#fbpNewBtn'); await ruhe(page, 200);
  pruefe('Speichern gescheitert: fragt weiterhin', await frage()); if (await frage()) await antworte(false);
  await page.evaluate(() => { globalThis.__rsAntwort = (a) => (a.schreib ? { data: { id: 'neu', eintrag_id: 'neu', serie_id: 'neu', serie_farbe: '#2563eb', version: 1 }, error: null } : undefined); });
  await page.click('#fbpSaveBtn'); await ruhe(page, 800);
  await page.evaluate(() => { globalThis.gehZuEinstellung('settings'); }); await ruhe(page, 400);
  pruefe('nach dem Speichern: Wechsel ohne Frage', !await frage() && await page.locator('#panel-settings').isVisible(), await page.evaluate(() => [...document.querySelectorAll('.toast, [role=status], [role=alert], #confirmModal')].filter((e) => e.offsetParent !== null || e.checkVisibility()).map((e) => e.innerText.slice(0, 120))));
} catch (e) { fehler.push('Abbruch: ' + String(e.message).split('\n')[0]); }
console.log(JSON.stringify({ probe: 'fussbefund-verwerfen', geprueft, fehler }));
const sauber = konsoleAuswerten(konsole, 'fussbefund-verwerfen');
await browser.close(); await server.stop();
process.exit(fehler.length || !sauber ? 1 : 0);
