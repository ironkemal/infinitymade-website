/** Verordnung erfassen, Mitarbeiter-Rechte, Einstellungen im schmalen Fenster, Patientenpost ohne Adresse (Melih 21.12.2026).
 *  Synthetische App ohne Login (redesign-harness). Exit 1 bei Befund.
 *  Aufruf: node tools/browser-probe/vier-bereiche-probe.mjs [--bilder ORDNER] */
import { join } from 'node:path';
import { API_ANTWORTEN, oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18561';
const bi = process.argv.indexOf('--bilder'); const bilder = bi > 0 ? process.argv[bi + 1] : null;
const server = await starteServer(); const browser = await starteBrowser();
const befunde = []; let sauber = true;
const pruefe = (ok, text) => { if (!ok) befunde.push(text); };

async function mit(name, o, fn) {
  const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, hoehe: 900, rolle: 'owner', ...o });
  const konsole = konsoleBeobachten(page);
  try {
    await fn(page, async (n) => { if (bilder) await page.screenshot({ path: join(bilder, `${name}-${n}.png`) }); });
    pruefe(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${name}: Seite läuft quer über`);
  } catch (e) { befunde.push(`${name}: ${e.message.split('\n')[0]}`); }
  sauber = konsoleAuswerten(konsole, name) && sauber;
  await kontext.close();
}

try {
  // 1 Verordnung erfassen
  for (const [breite, theme] of [[1280, 'hell'], [650, 'dunkel'], [390, 'hell']]) await mit(`scan-${breite}`, { breite, theme }, async (page, bild) => {
    await page.evaluate(() => document.getElementById('rezeptScanBtn').click());
    await page.locator('#rezeptScanModal:not([hidden])').waitFor();
    await ruhe(page, 300); await bild('offen');
    const k = await page.evaluate(() => ['rxScanFileBtn', 'rxScanWebcamBtn', 'rxScanManuellBtn'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.left, r.width, r.top, r.bottom, r.height].map(Math.round); }));
    pruefe(k[0][4] > k[1][4] && k[1][2] >= k[0][3] && k[1][1] === k[2][1] && k[1][4] >= 44, `scan-${breite}: Datei groß oben, Kamera und Hand gleich darunter ${JSON.stringify(k)}`);
    const wahl = page.waitForEvent('filechooser', { timeout: 3000 }); await page.locator('#rxScanFileBtn').click(); await wahl;
    await page.locator('#rxScanManuellBtn').click();
    await page.locator('#rezeptModal:not([hidden])').waitFor({ timeout: 5000 });
    pruefe(await page.locator('#rezeptScanModal').isHidden(), `scan-${breite}: Auswahl bleibt offen`);
  });

  // 2 Rechte-Formular (echtes Modul, echtes CSS) und Wirkung in der Seitenleiste
  for (const breite of [1280, 390]) await mit(`rechte-${breite}`, { breite }, async (page, bild) => {
    await wechsle(page, 'team'); await ruhe(page, 300);
    const oeffner = await page.evaluate(async () => {
      const src = await (await fetch('/dashboard.js')).text();
      const m = await import('/' + src.match(/module\/mitarbeiter-rechte\.js\?v=[a-z0-9]+/)[0]);
      const grid = document.getElementById('empPermGrid');
      document.querySelectorAll('.tab-content.active').forEach((t) => t.classList.remove('active'));
      for (let e = grid; e && e !== document.body; e = e.parentElement) { e.hidden = false; if (getComputedStyle(e).display === 'none') e.style.display = 'block'; }
      m.zeigeRechteFormular(grid, { warteliste: false }, { calendar: true, prescriptions: true, anamnese: true });
      grid.scrollIntoView(); window.__rechte = m; return grid.querySelectorAll('input').length;
    });
    pruefe(oeffner >= 18, `rechte-${breite}: nur ${oeffner} Rechte`);
    await bild('formular');
    const feld = (id) => page.locator(`#empPermGrid [data-perm="${id}"]`);
    pruefe(!(await feld('warteliste').isChecked()) && await feld('aerzte').isChecked(), `rechte-${breite}: Vererbung falsch`);
    pruefe(await feld('rechnungen').isDisabled(), `rechte-${breite}: Rechnungen ohne Abrechnung wählbar`);
    await feld('abrechnung').check();
    pruefe(await feld('rechnungen').isEnabled(), `rechte-${breite}: Rechnungen bleibt gesperrt`);
    await page.locator('[data-perm-alle="aus"]').click();
    pruefe(await page.locator('#empPermGrid input:checked').count() === 0, `rechte-${breite}: „Alle abwählen“ wirkt nicht`);
    await page.locator('[data-perm-alle="standard"]').click();
    pruefe(await feld('warteliste').isChecked() && !(await feld('abrechnung').isChecked()), `rechte-${breite}: Zurücksetzen falsch`);
  });
  for (const gesperrt of [false, true]) await mit(`leiste-${gesperrt ? 'mit' : 'ohne'}-sperre`, { rolle: 'employee',
    fixtureAnpassen: (f) => (gesperrt ? f.replace(".map((module) => ({ module, has_access: module !== 'abrechnung' }))",
      ".concat('warteliste').map((module) => ({ module, has_access: !['abrechnung', 'warteliste'].includes(module) }))") : f) }, async (page) => {
    const da = await page.locator('#sidebarNav [data-panel="warteliste"]').count();
    pruefe(da === (gesperrt ? 0 : 1), `Warteliste ${gesperrt ? 'trotz Sperre sichtbar' : 'verschwunden'}`);
    pruefe(await page.locator('#sidebarNav [data-panel="calendar"]').count() === 1, 'Kalender verschwunden');
    pruefe(await page.locator('#sidebarNav [data-panel="rechnungen"]').count() === 0, 'Rechnungen ohne Abrechnungsrecht sichtbar');
  });

  // 2b Der echte Weg: Team → Person → Berechtigungen → speichern (Datenbank im Speicher)
  await mit('rechte-speichern', {}, async (page) => {
    await page.evaluate(() => {
      const db = window.__db = { zeilen: [{ module: 'warteliste', has_access: false }], kaputt: false };
      window.__rsAntwort = (a) => {
        if (a.tabelle === 'employee_groups') return { data: [{ id: 'g1', name: 'Mitarbeiter', is_default: true }], error: null };
        if (a.tabelle === 'group_scopes') return db.kaputt ? { data: null, error: { message: 'x' } } : { data: ['calendar', 'prescriptions'].map((module) => ({ module, has_access: true })), error: null };
        if (a.tabelle === 'employee_business_assignments' && a.schreib) return { data: null, error: null };
        if (a.tabelle === 'employee_business_assignments' && a.roh.length > 1) return { data: { group_id: 'g1' }, error: null };
        if (a.tabelle !== 'employee_scope_overrides') return undefined;
        if (a.schreib === 'delete') db.zeilen = []; if (a.schreib === 'insert') db.zeilen = a.daten;
        return { data: db.zeilen, error: null };
      };
    });
    await wechsle(page, 'team'); await ruhe(page, 600);
    await page.locator('#panel-team [data-emp-id], #panel-team .team-card').filter({ hasText: /Mitarbeiter/ }).first().click(); await ruhe(page, 400);
    await page.locator('#empTabPermissions').click();
    const feld = (id) => page.locator(`#empPermGrid [data-perm="${id}"]`);
    pruefe(!(await feld('warteliste').isChecked()) && await feld('calendar').isChecked(), 'rechte-speichern: Stand falsch geladen');
    await feld('aerzte').uncheck(); await feld('b2c').check(); await page.locator('#empPermSaveBtn').click(); await ruhe(page, 400);
    const da = await page.evaluate(() => window.__db.zeilen.map((z) => `${z.module}=${z.has_access}`).sort().join());
    pruefe(da === 'aerzte=false,b2c=true,warteliste=false', `rechte-speichern: gespeichert ${da}`);
    await page.evaluate(() => { window.__db.kaputt = true; document.getElementById('empPermGroup').dispatchEvent(new Event('change')); }); await ruhe(page, 300);
    pruefe(await page.locator('#empPermSaveBtn').isDisabled(), 'rechte-speichern: nach Ladefehler speicherbar');
  });
  // 2c Patientenakte: abgewählte Unterrechte gelten auch für die Reiter
  for (const aus of [[], ['rechnungen', 'fussbefund']]) await mit(`akte-${aus.length ? 'gesperrt' : 'offen'}`, { rolle: 'employee', fixtureAnpassen: (f) => f.replace(".map((module) => ({ module, has_access: module !== 'abrechnung' }))",
    `.map((module) => ({ module, has_access: true })).concat(${JSON.stringify(aus)}.map((module) => ({ module, has_access: false })))`) }, async (page) => {
    await wechsle(page, 'kunden'); await ruhe(page, 500); await page.locator('#leadTableBody .lead-row').first().click(); await page.locator('#patDetail [data-ga-akt="akte"]').click(); await ruhe(page, 600);
    for (const tab of ['rechnungen', 'fussbefund', 'anamnese']) pruefe(await page.locator(`.pd-tab[data-tab="${tab}"]`).isVisible() === !aus.includes(tab), `akte: Reiter ${tab} falsch (gesperrt: ${aus.join() || 'nichts'})`);
  });

  // 3 Einstellungen schmal: Leiste ein- und ausfahren, alle Bereiche erreichbar
  for (const breite of [687, 390]) await mit(`einst-${breite}`, { breite, istKutu: true }, async (page, bild) => {
    await wechsle(page, 'settings'); await ruhe(page, 600); await bild('zu');
    const knopf = page.locator('.einst-schublade-knopf'); const dialog = page.locator('.einst-schublade');
    await knopf.click(); await ruhe(page, 350); await bild('offen');
    const titel = await dialog.locator('.einst-nav-eintrag').allTextContents();
    pruefe(titel.length >= 12, `einst-${breite}: nur ${titel.length} Bereiche`);
    await page.locator('.einst-schublade-zu').click(); await dialog.waitFor({ state: 'hidden', timeout: 2000 });
    await knopf.click(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden', timeout: 2000 });
    await knopf.click(); await ruhe(page, 300); await page.mouse.click(breite - 10, 500); await dialog.waitFor({ state: 'hidden', timeout: 2000 });
    for (const t of titel) {
      await knopf.click(); await dialog.getByText(t, { exact: true }).last().click();
      await dialog.waitFor({ state: 'hidden', timeout: 2000 });
      pruefe(await page.locator('.einst-schublade-text strong').textContent() === t, `einst-${breite}: „${t}“ nicht geöffnet`);
      pruefe((t === 'Übersicht' ? await page.locator('.einst-start .ga-start-zeile').count() : await page.locator('.settings-group:not([data-einst-leer])').count()) > 0, `einst-${breite}: „${t}“ ist leer`);
    }
    await knopf.click(); await page.setViewportSize({ width: 1280, height: 900 }); await dialog.waitFor({ state: 'hidden', timeout: 2000 });
    pruefe(await page.locator('.einst-nav > .einst-nav-liste').isVisible(), `einst-${breite}: Liste fehlt nach Verbreitern`);
  });

  // 4 Patientenpost: ohne Adresse keine Konfiguration
  const faelle = [['fehlt', { aktiv: false, quelle: null, absender: null, fehler: null }, true], ['da', { aktiv: true, quelle: 'praxis', absender: 'praxis@example.invalid', fehler: null }, false], ['unbekannt', {}, false]];
  for (const [fall, antwort, sperre] of faelle) for (const rolle of ['owner', 'employee']) {
    API_ANTWORTEN['/api/mailversand/status'] = antwort;
    await mit(`post-${fall}-${rolle}`, { breite: 820, istKutu: true, rolle, fixtureAnpassen: (f) => f.replace(/b2b_from_email: '[^']*'/g, 'b2b_from_email: null') }, async (page, bild) => {
      await wechsle(page, 'b2c'); await ruhe(page, 600); await bild('ansicht');
      const hinweis = page.locator('#b2cConfigBtnAdresseHinweis');
      pruefe(await page.locator('#b2cConfigBtn').isVisible() === !sperre, `post-${fall}-${rolle}: Konfiguration falsch`);
      pruefe(await hinweis.count() === (sperre ? 1 : 0), `post-${fall}-${rolle}: Hinweis falsch`);
      if (!sperre) { await page.locator('#b2cConfigBtn').click(); await page.locator('#b2bConfigModal:not([hidden])').waitFor({ timeout: 3000 }); return; }
      const los = hinweis.locator('button');
      pruefe(await los.count() === (rolle === 'owner' ? 1 : 0), `post-${fall}-${rolle}: Knopf falsch`);
      if (rolle === 'owner') { await los.click(); await page.locator('#panel-settings.active').waitFor({ timeout: 3000 }); await ruhe(page, 500);
        pruefe(await page.locator('.settings-group[data-einst="kommunikation"]').isVisible(), 'post: führt nicht zu E-Mail & Fax'); }
    });
  }
} finally { await browser.close(); await server.stop(); }
console.log(JSON.stringify({ ok: !befunde.length && sauber, befunde }, null, 1));
process.exit(befunde.length || !sauber ? 1 : 0);
