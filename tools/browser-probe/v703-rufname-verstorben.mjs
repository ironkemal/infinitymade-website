/** Rufname und „Verstorben“ (Konsey 3a): Fenster füllen/prüfen/speichern, Liste, Suche, Akte mit künftigen Terminen, Terminfenster.
 *  Synthetische App ohne Login (redesign-harness). Hart: Exit 1 bei Abweichung. Eine JSON-Zeile. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18703';
const server = await starteServer(); const browser = await starteBrowser();
// Otto Platzhalter (letzter Patient) ist verstorben, Maria Muster hat einen Rufnamen.
const anpassen = (/** @type {string} */ f) => {
  const anker = "  notes: null, tags: [],\n}));";
  assert.equal(f.split(anker).length, 2, 'Fixture-Anker');
  return f.replace(anker, "  notes: null, tags: [], rufname: vn === 'Maria' ? 'Mieze' : null, verstorben: vn === 'Otto', verstorben_am: vn === 'Otto' ? '2026-10-20' : null,\n}));");
};
const erg = {};
try {
  for (const [design, breite] of [['neu', 1440], ['alt', 1440], ['neu', 390]]) {
    const name = `${design}-${breite}`;
    const { page, protokoll, kontext } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite, rolle: 'owner', design, fixtureAnpassen: anpassen });
    const konsole = konsoleBeobachten(page);
    await page.evaluate(() => {
      window.__geschrieben = [];
      window.__rsAntwort = (a) => {
        if (a.tabelle === 'leads' && a.schreib) { window.__geschrieben.push(a.daten); return { data: { id: 'x', ...a.daten }, error: null }; }
        return undefined;
      };
    });
    await page.evaluate(() => window.switchPanel('kunden')); await ruhe(page, 700);
    const zeile = (/** @type {string} */ t) => page.locator('#panel-kunden .lead-row', { hasText: t }).first();
    assert.match(await zeile('Muster').innerText(), /Rufname Mieze/, `${name}: Rufname in der Liste`);
    const otto = await zeile('Platzhalter').innerText();
    assert.match(otto, /Verstorben am 20\.10\.2026/, `${name}: Liste nennt den Sterbetag`); assert.doesNotMatch(otto, /Kein Termin/);

    // Neuanlage: Rufname ja, „Verstorben“ nein
    await page.evaluate(() => document.getElementById('leadAddBtn').click()); await ruhe(page, 400);
    assert.equal(await page.locator('#lead-rufname').isVisible(), true); assert.equal(await page.locator('#lead-verstorben-row').isVisible(), false, `${name}: nicht bei Neuanlage`);
    await page.evaluate(() => { document.getElementById('leadModal').hidden = true; });

    // Akte
    await zeile('Platzhalter').click(); await ruhe(page, 300);
    assert.equal(await page.locator('#patDetail', { hasText: 'Termin buchen' }).count(), 0, `${name}: kein „Termin buchen“`);
    await page.locator('#patDetail [data-ga-akt="akte"]').click();
    await page.waitForSelector('#patientDetailModal:not([hidden])'); await ruhe(page, 900);
    const hinweis = page.locator('#pdVerstorben');
    assert.equal(await hinweis.count(), 1); erg[name] = await hinweis.innerText();
    assert.match(erg[name], /Verstorben am 20\.10\.2026/);
    if (process.env.BILD) await page.screenshot({ path: process.env.BILD.replace('.png', `-akte-${name}.png`) });
    await page.evaluate(() => { document.getElementById('patientDetailModal').hidden = true; });

    // Bearbeiten: gefüllt, geprüft, gespeichert
    await page.evaluate(() => window.switchPanel('kunden')); await ruhe(page, 500);
    if (breite > 390) { await zeile('Platzhalter').click(); await ruhe(page, 300); }   // mobil ist die Person noch offen
    await page.locator('#patDetail [data-ga-akt="mehr"], #patDetail .ga-mehr, #patDetail [aria-haspopup]').first().click(); await ruhe(page, 200);
    await page.getByText('Angaben bearbeiten', { exact: true }).first().click();
    await page.waitForSelector('#leadModal:not([hidden])'); await ruhe(page, 400);
    assert.equal(await page.locator('#lead-verstorben').isChecked(), true); assert.equal(await page.locator('#lead-verstorben-am').inputValue(), '2026-10-20');
    await page.locator('#lead-verstorben').uncheck(); assert.equal(await page.locator('#lead-verstorben-am').isVisible(), false);
    await page.locator('#lead-verstorben').check(); assert.equal(await page.locator('#lead-verstorben-am').isVisible(), true);
    const mass = await page.locator('#lead-verstorben-am').evaluate((e) => { const r = e.getBoundingClientRect(); return { rechts: innerWidth - r.right, ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth }; });
    assert.ok(mass.rechts >= 0 && mass.ueber <= 0, `${name}: kein Überlauf ${JSON.stringify(mass)}`);
    await page.locator('#lead-verstorben-am').scrollIntoViewIfNeeded();
    if (process.env.BILD) await page.screenshot({ path: process.env.BILD.replace('.png', `-fenster-${name}.png`) });
    await page.locator('#lead-verstorben-am').fill('2030-01-01'); await page.locator('#leadSaveBtn').click(); await ruhe(page, 300);
    assert.equal(await page.evaluate(() => window.__geschrieben.length), 0, `${name}: Zukunft wird nicht gespeichert`);
    assert.match(await page.locator('body').innerText(), /Sterbetag darf nicht in der Zukunft liegen/);
    await page.locator('#lead-rufname').fill('  Ottl '); await page.locator('#lead-verstorben-am').fill(''); await page.locator('#leadSaveBtn').click(); await ruhe(page, 600);
    const [w] = await page.evaluate(() => window.__geschrieben);
    assert.ok(w, `${name}: gespeichert`);
    assert.deepEqual([w.rufname, w.verstorben, w.verstorben_am, w.first_name, w.title], ['Ottl', true, null, 'Otto', 'Otto Platzhalter'], `${name}: Nutzlast`);
    assert.deepEqual(protokoll.seitenfehler, [], `${name}: keine Seitenfehler`); assert.deepEqual(konsole.fehler, [], `${name}: keine Konsolenfehler`);
    await kontext.close();
  }
  console.log(JSON.stringify({ ok: true, ...erg }));
} catch (err) {
  console.log(JSON.stringify({ ok: false, fehler: String(err.stack).slice(0, 900), ...erg }));
  process.exitCode = 1;
} finally { await browser.close(); await server.stop(); }
process.exit(process.exitCode ?? 0);
