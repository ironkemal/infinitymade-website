/** Vorschlagslisten (katalog-suche.js) öffnen nur für das fokussierte Feld (Live-Gesamttest 10.12.2026, B-05).
 *  Befund: Arzt-/ICD-Vorschläge blieben über der Verordnungsmaske stehen, auch nach dem Schließen.
 *  Ursache: Entwurf öffnen und ICD/DG-Automatik lösen `input` per Code aus; die Liste öffnete ohne Fokus,
 *  und ohne Fokus kommt nie ein `blur`, der sie schließt.
 *  Fall A: per Code befüllt → keine Liste. Fall B: getippt → Liste offen, nach Verstecken des Dialogs zu.
 *  Eine JSON-Zeile; Exit 1 bei Abweichung. Aufruf: node tools/browser-probe/katalog-fokus-probe.mjs [--wurzel PFAD] */
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18549';
const wi = process.argv.indexOf('--wurzel');
const server = await starteServer(wi > 0 ? { wurzel: process.argv[wi + 1] } : {}); const browser = await starteBrowser();
const offen = (page) => page.evaluate(() => [...document.querySelectorAll('.icd10-dropdown')].filter((d) => d.style.display === 'block').length);

const erg = {}; let fehler = 0;
const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1188, rolle: 'owner' });
const konsole = konsoleBeobachten(page);
try {
  await ruhe(page, 400);
  await page.evaluate(async () => {
    const { attachAutocomplete } = await import('/katalog-suche.js?probe=fokus');
    for (const id of ['probeA', 'probeB']) {
      const box = document.createElement('div'); box.id = id + 'Box';
      box.style.cssText = `position:fixed;top:${id === 'probeA' ? 100 : 300}px;left:100px;z-index:5000;padding:8px;background:var(--bg-card-solid)`;
      const inp = document.createElement('input'); inp.id = id; box.append(inp); document.body.append(box);
      attachAutocomplete(inp, { fetchItems: async () => [{ code: 'M54.5' }], renderItem: (i) => i.code, toText: (i) => i.code, minChars: 1 });
    }
  });
  // A: wie verordnung-maske.js beim Öffnen eines Entwurfs
  await page.evaluate(() => { const i = document.getElementById('probeA'); i.value = 'M5'; i.dispatchEvent(new Event('input', { bubbles: true })); });
  await ruhe(page, 600);
  erg.vorbefuellt = await offen(page);
  if (erg.vorbefuellt !== 0) fehler++;
  // B: getippt, dann Dialog versteckt (closeModal setzt hidden)
  await page.click('#probeB'); await page.keyboard.type('M5'); await ruhe(page, 600);
  erg.getippt = await offen(page);
  await page.evaluate(() => { document.getElementById('probeBBox').hidden = true; });
  await ruhe(page, 500);
  erg.nachSchliessen = await offen(page);
  if (erg.getippt !== 1 || erg.nachSchliessen !== 0) fehler++;
} finally { await kontext.close().catch(() => {}); }
await browser.close(); await server.stop?.();
console.log(JSON.stringify({ probe: 'katalog-fokus', fehler, erg }));
const sauber = konsoleAuswerten(konsole, 'katalog-fokus');
process.exit(fehler || !sauber ? 1 : 0);
