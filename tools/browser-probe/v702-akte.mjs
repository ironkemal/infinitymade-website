/** Akte → „+ Hinzufügen“: ein Menü, jede Maske öffnet mit dem richtigen Patienten (vorher V7.02p: Einzelknöpfe).
 *  Synthetische App ohne Login (redesign-harness). Hart: Exit 1 bei Abweichung. Eine JSON-Zeile. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, fixtureLog } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18702';
const server = await starteServer(); const browser = await starteBrowser();
const oeffne = async (design, extra = {}) => { const n = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, rolle: 'owner', design, ...extra }); return { ...n, konsole: konsoleBeobachten(n.page) }; };
const ohneAnamnese = (f) => f.replace("module !== 'abrechnung'", "module !== 'abrechnung' && module !== 'anamnese'");
const akteOeffnen = async (page) => {
  await page.evaluate(() => window.switchPanel('kunden')); await ruhe(page, 700);
  await page.locator('#panel-kunden .lead-row').first().click();
  await page.locator('#patDetail [data-ga-akt="akte"]').click();
  await page.waitForSelector('#patientDetailModal:not([hidden])', { timeout: 8000 }); await ruhe(page, 900);
};
const menueAuf = async (page) => { await page.locator('.pd-hinzu').click(); await ruhe(page, 150); };
const texte = (page) => page.locator('.pd-hinzu-eintrag').allTextContents();
const PODO = ['Termin', 'Verordnung', 'Fußbefund', 'Anamnese', 'Notiz', 'Dokument hochladen', 'Überweisung fotografieren', 'Einwilligung einholen', 'Rechnung schreiben', 'E-Mail schreiben'];
const erg = {};
try {
  for (const design of ['neu', 'alt']) {
    const n = await oeffne(design); const { page } = n;
    await akteOeffnen(page);
    const leadId = await page.locator('#panel-kunden .lead-row').first().getAttribute('data-lead-id');
    assert.ok(leadId, 'Testpatient hat eine ID');
    await menueAuf(page);
    assert.deepEqual(await texte(page), PODO, `${design}: Einträge`);
    const kasten = await page.locator('#pdHinzuMenue').evaluate((m) => { const r = m.getBoundingClientRect(); const e = m.lastElementChild; e.scrollIntoView({ block: 'nearest' }); const q = e.getBoundingClientRect(); return { innen: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, oben: e.contains(document.elementFromPoint(q.left + 20, q.top + 20)) }; });
    assert.deepEqual(kasten, { innen: true, oben: true }, `${design}: Menü ganz sichtbar und oben`);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#pdHinzuMenue').isVisible(), false, 'Escape schließt das Menü');
    assert.equal(await page.locator('#patientDetailModal').isVisible(), true, 'Escape lässt die Akte offen');
    const schreibVor = (await fixtureLog(page)).writes.length;
    const waehle = async (art) => {
      if (!(await page.locator('#patientDetailModal').isVisible())) await akteOeffnen(page);
      await menueAuf(page); await page.locator(`.pd-hinzu-eintrag[data-art="${art}"]`).click(); await ruhe(page, 1200);
    };
    const panel = () => page.evaluate(() => document.querySelector('.panel.active')?.id);
    const wert = (id) => page.evaluate((i) => document.getElementById(i)?.value || '', id);
    await waehle('dokument');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'pdDokKategorie', 'Dokument: Fokus in der Kategorie');
    const wahl = page.waitForEvent('filechooser'); await waehle('ueberweisung'); await wahl;
    await waehle('anamnese'); assert.equal(await panel(), 'panel-anamnese'); assert.equal(await wert('anamPatientSelect'), leadId, 'Anamnese: Patient');
    await waehle('notizen'); assert.equal(await panel(), 'panel-notizen'); assert.equal(await wert('notesPatient'), leadId, 'Notiz: Patient');
    await waehle('fussbefund'); assert.equal(await panel(), 'panel-fussstatus'); assert.equal(await wert('fbpPatient'), leadId, 'Fußbefund: Patient');
    await waehle('rechnung'); assert.equal(await panel(), 'panel-rechnungen'); assert.equal(await wert('invPatientSelect'), leadId, 'Rechnung: Patient');
    // Rückweg: Leiste nennt den Weg, ein Klick öffnet dieselbe Akte; ein dritter Bereich räumt sie weg.
    const rueck = page.locator('#akteRueckweg button');
    assert.ok(await rueck.isVisible(), 'Rechnung: „Zurück zur Akte“ sichtbar');
    if (process.env.BILD) await page.screenshot({ path: process.env.BILD.replace('.png', `-rueck-${design}.png`) });
    await rueck.click(); await ruhe(page, 1200);
    const frage = page.locator('#_vwVerwerfen, [data-verwerfen]'); if (await frage.count() && await frage.first().isVisible()) { await frage.first().click(); await ruhe(page, 900); }
    assert.equal(await page.locator('#patientDetailModal').isVisible(), true, 'Zurück: Akte wieder offen'); assert.equal(await rueck.isVisible(), false, 'Akte offen: Leiste weg');
    await waehle('notizen'); assert.ok(await rueck.isVisible()); await page.evaluate(() => window.switchPanel('calendar')); await ruhe(page, 700);
    assert.equal(await rueck.isVisible(), false, 'Dritter Bereich: Leiste weg');
    await waehle('termin'); assert.equal(await page.locator('#patientDetailModal').isVisible(), false, 'Termin: Akte geschlossen');
    erg[design] = await page.evaluate(() => [...document.querySelectorAll('.modal-overlay')].filter((m) => !m.hidden).map((m) => m.id));
    assert.ok(erg[design].length, 'Termin: Maske offen');
    { const w = (await fixtureLog(page)).writes.slice(schreibVor).filter((x) => x.tabelle !== 'services'); assert.equal(w.length, 0, /* services: Startkatalog beim ersten Öffnen des Rechnungseditors, wie bei „Neue Rechnung“ */ 'Öffnen schreibt nichts: ' + JSON.stringify(w).slice(0, 400)); }
    assert.deepEqual(n.protokoll.seitenfehler, [], `${design}: keine Seitenfehler`); assert.deepEqual(n.konsole.fehler, [], 'keine Konsolenfehler'); await n.kontext.close();
  }
  const m = await oeffne('neu', { rolle: 'employee', fixtureAnpassen: ohneAnamnese });
  await akteOeffnen(m.page); await menueAuf(m.page);
  for (const t of ['Anamnese', 'Fußbefund', 'Notiz', 'Rechnung schreiben']) assert.ok(!(await texte(m.page)).includes(t), `ohne Recht kein „${t}“`);
  assert.deepEqual(m.protokoll.seitenfehler, [], 'employee ohne Recht: keine Seitenfehler'); assert.deepEqual(m.konsole.fehler, [], 'keine Konsolenfehler'); await m.kontext.close();
  const h = await oeffne('neu', { breite: 390 }); await akteOeffnen(h.page); await menueAuf(h.page);
  const mobil = await h.page.evaluate(() => { const r = document.getElementById('pdHinzuMenue').getBoundingClientRect(); return { ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth, links: r.left, rechts: innerWidth - r.right, unten: innerHeight - r.bottom, hoehe: document.querySelector('.pd-hinzu').getBoundingClientRect().height }; });
  assert.ok(mobil.ueber <= 0 && mobil.links >= 0 && mobil.rechts >= 0 && mobil.unten >= 0 && mobil.hoehe >= 44, `390 px: ${JSON.stringify(mobil)}`);
  if (process.env.BILD) await h.page.screenshot({ path: process.env.BILD });
  assert.deepEqual(h.protokoll.seitenfehler, [], 'mobil: keine Seitenfehler'); assert.deepEqual(h.konsole.fehler, [], 'keine Konsolenfehler'); await h.kontext.close();
  console.log(JSON.stringify({ ok: true, ...erg }));
} catch (err) {
  console.log(JSON.stringify({ ok: false, fehler: err.message, ...erg }));
  process.exitCode = 1;
} finally { await browser.close(); await server.close?.(); }
process.exit(process.exitCode ?? 0);
