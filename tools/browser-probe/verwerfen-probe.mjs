/** Kein stiller Verlust von Eingaben (Ops #419: B-16, B-17, M-30, M-33) am echten Dashboard mit Fixture-Daten.
 *  A  Verordnung halb ausgefüllt × Esc / X / „Abbrechen“ → Rückfrage; „Weiter bearbeiten“ hält die Eingabe.
 *  B  nur geöffnet, nichts getippt → keine Rückfrage.
 *  C  geöffnete Verordnung geändert × andere Zeile / „Schließen“ / „+ Neue Verordnung“ → Rückfrage.
 *  D  Physio-Befund × „Abbrechen“ / Esc / Reiterwechsel.
 *  E  Fokusfalle: Tab bleibt im Dialog, Fokus kehrt zurück; Esc schließt nur die oberste Ebene.
 *  F  Papierkästchen per Tastatur.
 *  Eine JSON-Zeile; Exit 1 bei Abweichung. Aufruf: node tools/browser-probe/verwerfen-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '0';
process.env.REDESIGN_SEKTOR = 'physiotherapy';
const server = await starteServer(); const browser = await starteBrowser();
const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, rolle: 'owner', design: 'alt',
  fixtureAnpassen: (f) => f.replaceAll("therapie_bereich: 'podo'", "therapie_bereich: 'physio'") });
page.setDefaultTimeout(6000);
const konsole = konsoleBeobachten(page);
const fehler = []; let geprueft = 0;
const pruefe = (name, ok, info) => { geprueft++; if (!ok) fehler.push(info === undefined ? name : `${name}: ${JSON.stringify(info)}`); };
const sichtbar = (sel) => page.locator(sel).isVisible();
const frage = () => sichtbar('#confirmModal');
const frageText = () => page.locator('#confirmModalText').innerText();
const warteFrage = (an) => page.locator('#confirmModal').waitFor({ state: an ? 'visible' : 'hidden' });
const aktiv = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName);
try {
  await wechsle(page, 'verordnungen');

  // B + E: öffnen, Fokus, Tab-Kreis, schließen ohne Frage
  await page.click('#vordNeueBtn'); await ruhe(page, 500);
  pruefe('E Fokus im Dialog', await page.evaluate(() => !!document.activeElement?.closest('#rezeptModal')), await aktiv());
  pruefe('E Rolle dialog', await page.evaluate(() => document.querySelector('#rezeptModal .modal').getAttribute('role') === 'dialog'));
  let draussen = 0;
  for (let i = 0; i < 90; i++) { await page.keyboard.press('Tab'); if (!await page.evaluate(() => !!document.activeElement?.closest('#rezeptModal'))) draussen++; }
  pruefe('E 90× Tab bleibt im Dialog', draussen === 0, draussen);
  await page.keyboard.press('Shift+Tab');
  pruefe('E Umschalt+Tab bleibt', await page.evaluate(() => !!document.activeElement?.closest('#rezeptModal')));
  await page.keyboard.press('Escape'); await ruhe(page, 200);
  pruefe('B Esc ohne Eingabe schließt ohne Frage', !await frage() && !await sichtbar('#rezeptModal'));
  pruefe('E Fokus zurück am Auslöser', await aktiv() === 'vordNeueBtn', await aktiv());

  // A: drei Schließwege
  const wege = { Esc: () => page.keyboard.press('Escape'), X: () => page.click('#rezeptModal .modal-close'), Abbrechen: () => page.click('#rzAbbrechenBtn') };
  for (const [name, schliessen] of Object.entries(wege)) {
    await page.click('#vordNeueBtn'); await ruhe(page, 300);
    await page.click('#rzIcd'); await page.keyboard.type('M54'); await page.click('#rzDiagnoseText');
    await schliessen(); await warteFrage(true);
    pruefe(`A ${name}: Text`, (await frageText()).startsWith('Die Verordnung ist noch nicht gespeichert'), await frageText());
    await page.keyboard.press('Escape'); await warteFrage(false);
    pruefe(`A ${name}: Esc auf der Frage hält die Eingabe`, await sichtbar('#rezeptModal') && (await page.inputValue('#rzIcd')).startsWith('M54'));
    await schliessen(); await warteFrage(true); await page.click('#confirmModalOk');
    await page.locator('#rezeptModal').waitFor({ state: 'hidden' });
  }
  await page.click('#vordNeueBtn'); await ruhe(page, 300);
  pruefe('A nach Verwerfen leer', await page.inputValue('#rzIcd') === '');

  // F: Tastatur an den Papierkästchen
  await page.focus('.m13-chk[data-th="ergo"]'); await page.keyboard.press('Space');
  pruefe('F Leertaste setzt Ergo', await page.inputValue('#rzTherapieBereich') === 'ergo');
  pruefe('F aria-checked', await page.getAttribute('.m13-chk[data-th="ergo"]', 'aria-checked') === 'true'
    && await page.getAttribute('.m13-chk[data-th="physio"]', 'aria-checked') === 'false');
  pruefe('F Name Hausbesuch', await page.getAttribute('.m13-chk[data-hb="ja"]', 'aria-label') === 'Hausbesuch ja');
  await page.focus('.m13-chk[data-hb="ja"]'); await page.keyboard.press('Enter');
  pruefe('F Enter setzt Hausbesuch', await page.isChecked('#rzHausbesuch'));
  await page.keyboard.press('Escape'); await warteFrage(true);
  pruefe('F Kästchen zählt als Eingabe', true);
  await page.click('#confirmModalOk'); await page.locator('#rezeptModal').waitFor({ state: 'hidden' });

  // C: eingebettete Maske
  const zeile = (n) => page.locator('#vordTbody .vord-row').nth(n);
  await zeile(0).click(); await page.click('#vordKurz [data-ga-akt="oeffnen"]'); await page.locator('#vordDetailContent #rzMaskeWrap').waitFor(); await ruhe(page, 800);
  await zeile(1).click(); await ruhe(page, 900);
  pruefe('C Wechsel ohne Änderung fragt nicht', !await frage());
  const id1 = await zeile(1).getAttribute('data-vord-id');
  const gewaehlt = () => page.evaluate(() => document.querySelector('.vord-row-gewaehlt')?.dataset.vordId);
  await page.click('#rzDiagnoseText'); await page.keyboard.type('Probe');
  for (const [name, klick] of Object.entries({ Zeile: () => zeile(0).click(), Schließen: () => page.click('#vordDetailClose'), Neu: () => page.click('#vordNeueBtn') })) {
    await klick(); await warteFrage(true); await page.click('#confirmModalCancel'); await warteFrage(false); await ruhe(page, 200);
    pruefe(`C ${name}: Eingabe bleibt`, (await page.inputValue('#rzDiagnoseText')).includes('Probe') && await gewaehlt() === id1 && !await sichtbar('#rezeptModal'));
  }
  await zeile(0).click(); await warteFrage(true); await page.click('#confirmModalOk'); await ruhe(page, 900);
  pruefe('C Verwerfen öffnet die andere', await gewaehlt() === await zeile(0).getAttribute('data-vord-id') && !(await page.inputValue('#rzDiagnoseText')).includes('Probe'));
  await page.click('.m13-chk[data-hb="ja"]'); await zeile(1).click(); await warteFrage(true);
  pruefe('C Kästchen zählt auch eingebettet', true);
  await page.click('#confirmModalOk'); await ruhe(page, 600);

  // D: Physio-Befund in der Akte
  const lead = await page.evaluate(() => window.__rsFixture?.tables?.leads?.[0]?.id ?? null) || '';
  const leadId = lead || await page.evaluate(async () => { const { data } = await (await import('/vendor/supabase-js.js')).createClient('x', 'y').from('leads').select('id'); return data[0].id; });
  await page.evaluate((id) => window.openPatientDetail(id), leadId); await page.locator('#patientDetailModal').waitFor(); await ruhe(page, 700);
  await page.click('.pd-tab[data-tab="befund"]'); await ruhe(page, 700);
  await page.locator('#pdBefundHost button', { hasText: /Erstbefund|Befund/ }).first().click(); await page.locator('#pdInpNotiz').waitFor();
  await page.click('#btnFormAbbrechen'); await ruhe(page, 500);
  pruefe('D Abbrechen ohne Eingabe fragt nicht', !await frage() && !await sichtbar('#pdInpNotiz'));
  await page.locator('#pdBefundHost button', { hasText: /Erstbefund|Befund/ }).first().click(); await page.locator('#pdInpNotiz').waitFor();
  await page.click('#pdInpNotiz'); await page.keyboard.type('Probenotiz');
  await page.click('#btnFormAbbrechen'); await warteFrage(true);
  pruefe('D Text', (await frageText()).startsWith('Der Befund mit seinen Messwerten'), await frageText());
  await page.click('#confirmModalCancel'); await warteFrage(false);
  pruefe('D Notiz bleibt', await page.inputValue('#pdInpNotiz') === 'Probenotiz');
  await page.locator('.pd-tab:visible').first().click(); await ruhe(page, 300);
  await page.click('.pd-tab[data-tab="befund"]'); await ruhe(page, 600);
  pruefe('D Reiterwechsel hält das Formular', await page.locator('#pdInpNotiz').count() === 1 && await page.inputValue('#pdInpNotiz') === 'Probenotiz');
  // E: oberste Ebene zuerst — ein Dialog aus dem Code über der Akte
  await page.evaluate(() => { const d = document.createElement('div'); d.id = 'probeOverlay'; d.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#0008';
    document.body.append(d); const zu = (e) => { if (e.key === 'Escape') { d.remove(); document.removeEventListener('keydown', zu); } }; document.addEventListener('keydown', zu); });
  await page.keyboard.press('Escape'); await ruhe(page, 200);
  pruefe('E Esc schließt nur den oberen Dialog', await page.locator('#probeOverlay').count() === 0 && await sichtbar('#patientDetailModal') && !await frage());
  await page.keyboard.press('Escape'); await warteFrage(true); await page.click('#confirmModalOk');
  await page.locator('#patientDetailModal').waitFor({ state: 'hidden' });
  await page.evaluate((id) => window.openPatientDetail(id), leadId); await page.locator('#patientDetailModal').waitFor(); await ruhe(page, 500);
  await page.keyboard.press('Escape'); await ruhe(page, 300);
  pruefe('D nach Verwerfen keine zweite Frage', !await frage() && !await sichtbar('#patientDetailModal'));
} catch (e) { fehler.push('ABBRUCH ' + String(e.message).split('\n').slice(0, 4).join(' | ')); await page.screenshot({ path: process.env.PROBE_BILD || '/tmp/verwerfen-probe.png' }).catch(() => {}); }
finally { await kontext.close().catch(() => {}); }
await browser.close(); await server.stop?.();
console.log(JSON.stringify({ probe: 'verwerfen', geprueft, fehler }));
const sauber = konsoleAuswerten(konsole, 'verwerfen');
process.exit(fehler.length || !sauber ? 1 : 0);
