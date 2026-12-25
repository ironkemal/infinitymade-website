/**
 * Zurück-Navigation Probe (30.11.2026):
 * Prüft im echten Browser (1280 px & 390 px, Alt & Neu, Hell & Dunkel):
 * - Topbar-Zurück-Button (#pxGlobalBackBtn) vorhanden, ohne Querscrollen, mobil >= 44 px
 * - Auf Startseite zunächst deaktiviert
 * - Nach Panel-Wechseln (Überblick -> Patienten -> Einstellungen) stufenweise zurück:
 *   erst Einstellungs-Kategorie zurück, dann Panel zurück (Patienten -> Überblick)
 * - Geöffnetes Modal (patientDetailModal) schließt sowohl über lokalen „← Zurück“-Button
 *   als auch über den globalen Topbar-Zurück-Button vor einem Panel-Wechsel
 * - Keine Konsolenfehler.
 */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18539';
const server = await starteServer();
const browser = await starteBrowser();
const befunde = [];

try {
  const laeufe = [
    { breite: 1280, hoehe: 900, design: 'alt', theme: 'hell' },
    { breite: 390, hoehe: 844, design: 'neu', theme: 'dunkel' },
  ];

  for (const cfg of laeufe) {
    const label = `${cfg.breite}px/${cfg.design}/${cfg.theme}`;
    const { kontext, page } = await oeffneDashboard(browser, {
      basis: server.basis,
      design: cfg.design,
      theme: cfg.theme,
      szenario: 'voll',
      breite: cfg.breite,
      hoehe: cfg.hoehe,
      rolle: 'owner',
    });
    const konsole = konsoleBeobachten(page);
    try {
      await ruhe(page, 400);
      const backBtn = page.locator('#pxGlobalBackBtn');
      const telefon = cfg.breite === 390 && cfg.design === 'neu';   // oberste Ebene ohne Pfeil, dort führt die Leiste unten
      if ((await backBtn.isVisible()) === telefon) befunde.push(`${label}: #pxGlobalBackBtn auf der Startseite ${telefon ? 'sichtbar' : 'nicht sichtbar'}`);
      if (!(await backBtn.isDisabled())) befunde.push(`${label}: #pxGlobalBackBtn auf Startseite nicht deaktiviert`);

      if (telefon) { await wechsle(page, 'settings'); await ruhe(page, 200); }
      const box = await backBtn.boundingBox();
      if (cfg.breite === 390 && (!box || box.width < 44 || box.height < 44)) {
        befunde.push(`${label}: Mobil-Touchziel zu klein (${Math.round(box?.width || 0)}x${Math.round(box?.height || 0)})`);
      }

      if (telefon) { await backBtn.click(); await ruhe(page, 300); }

      const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (ueberlauf > 1) befunde.push(`${label}: Horizontaler Überlauf ${ueberlauf}px`);

      // Panel-Verlauf: overview -> kunden -> settings
      await wechsle(page, 'kunden');
      await ruhe(page, 300);
      if (await backBtn.isDisabled()) befunde.push(`${label}: #pxGlobalBackBtn nach Wechsel zu Patienten weiter deaktiviert`);

      // Modal öffnen und über Alt+← schließen (Overlay liegt über Topbar; Panel bleibt Patienten)
      await page.evaluate(() => {
        const m = document.getElementById('patientDetailModal');
        if (m) m.hidden = false;
      });
      await ruhe(page, 150);
      await page.keyboard.press('Alt+ArrowLeft');
      await ruhe(page, 200);
      const modalOffen = await page.evaluate(() => !document.getElementById('patientDetailModal')?.hidden);
      if (modalOffen) befunde.push(`${label}: Alt+← schloss patientDetailModal nicht`);
      const panelNachModal = await page.evaluate(() => document.querySelector('.panel.active')?.id);
      if (panelNachModal !== 'panel-kunden') befunde.push(`${label}: Nach Modal-Zurück falsches Panel (${panelNachModal})`);

      // Lokaler Zurück-Button im patientDetailModal
      await page.evaluate(() => {
        const m = document.getElementById('patientDetailModal');
        if (m) m.hidden = false;
      });
      await ruhe(page, 100);
      await page.locator('[data-px-back-modal="patientDetailModal"]').click();
      await ruhe(page, 150);
      const modalOffenLokal = await page.evaluate(() => !document.getElementById('patientDetailModal')?.hidden);
      if (modalOffenLokal) befunde.push(`${label}: Lokaler Zurück-Button schloss patientDetailModal nicht`);

      // Kalender-Seitenpanel (#bkActionModal) öffnen -> Topbar-Zurück schließt Drawer vor Panel-Wechsel
      await page.evaluate(() => {
        const d = document.getElementById('bkActionModal');
        if (d) d.style.display = 'flex';
      });
      await ruhe(page, 150);
      // Telefon: „Patienten“ ist oberste Ebene, der Pfeil im Kopf fehlt dort; das Terminblatt hat seinen eigenen.
      if (cfg.breite === 390) await page.locator('[data-px-back-modal="bkActionModal"]').click(); else await backBtn.click();
      await ruhe(page, 200);
      const drawerOffen = await page.evaluate(() => getComputedStyle(document.getElementById('bkActionModal')).display !== 'none');
      if (drawerOffen) befunde.push(`${label}: Topbar-Zurück schloss bkActionModal nicht`);
      const panelNachDrawer = await page.evaluate(() => document.querySelector('.panel.active')?.id);
      if (panelNachDrawer !== 'panel-kunden') befunde.push(`${label}: Nach Drawer-Zurück falsches Panel (${panelNachDrawer})`);

      // Weiter zu Einstellungen -> zurück zu Patienten -> zurück zu Überblick
      await wechsle(page, 'settings');
      await ruhe(page, 400);
      await backBtn.click();
      await ruhe(page, 350);
      const panel1 = await page.evaluate(() => document.querySelector('.panel.active')?.id);
      if (panel1 !== 'panel-kunden') befunde.push(`${label}: Zurück von Einstellungen landete auf ${panel1} statt panel-kunden`);

      if (cfg.breite === 390) await page.locator('[data-ziel="overview"]').click(); else await backBtn.click();
      await ruhe(page, 350);
      const panel2 = await page.evaluate(() => document.querySelector('.panel.active')?.id);
      if (panel2 !== 'panel-overview') befunde.push(`${label}: Zurück von Patienten landete auf ${panel2} statt panel-overview`);

      const fehler = konsoleAuswerten(konsole);
      if (fehler.length) befunde.push(`${label}: Konsolenfehler: ${fehler.join(' | ')}`);
    } finally {
      await kontext.close();
    }
  }
} finally {
  await browser.close();
  await server.stop();
}

if (befunde.length) {
  console.error('FEHLER zurueck-navigation-probe:\n- ' + befunde.join('\n- '));
  process.exit(1);
}
console.log('PASS zurueck-navigation-probe (1280px alt/hell + 390px neu/dunkel)');
