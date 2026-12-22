/** Zuweiser (b2b) und Patientenpost (b2c): ist alles erreichbar?
 *  Befund B3, 01.12.2026: bei ~1040 px war der KI-Bereich rechts abgeschnitten, auch per Scrollen nicht erreichbar.
 *  Misst je Breite (390/768/1040/1280/1440) und Seitenleiste offen/eingeklappt (wo es den Knopf gibt):
 *  Seite horizontal überlaufend? Ragt ein sichtbares Bedienelement/der KI-Bereich über den rechten Rand des Panels
 *  hinaus, ohne dass ein Vorfahr es per Scroll erreichbar macht? Synthetische App ohne Login (redesign-harness).
 *  Eine JSON-Zeile; Exit 1, wenn etwas unerreichbar ist.
 *  Aufruf: node tools/browser-probe/zuweiser-layout-probe.mjs [--wurzel PFAD] */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18537';
const wi = process.argv.indexOf('--wurzel');
const server = await starteServer(wi > 0 ? { wurzel: process.argv[wi + 1] } : {}); const browser = await starteBrowser();

function messe(panelId) {
  const panel = document.getElementById(panelId);
  if (!panel || !panel.getClientRects().length) return { sichtbar: false };
  // Setup-Karte überspringen: der Hauptinhalt (Tabelle + KI-Bereich) ist das, was abgeschnitten war.
  const haupt = panel.querySelector('#b2bMainContent, #b2cMainContent');
  if (haupt) haupt.hidden = false;
  const setup = panel.querySelector('.b2b-setup-card'); if (setup) setup.hidden = true;
  const pr = panel.getBoundingClientRect();
  // Geteilter Aufbau: `.ga` reicht am Handy bis an den Bildschirmrand (geteilte-ansicht.css), gemessen wird gegen diesen Rand.
  const rechts = Math.min(Math.max(pr.right, haupt?.getBoundingClientRect().right || 0), document.documentElement.clientWidth);
  const scrollbarErreichbar = (el) => {
    for (let p = el.parentElement; p && p !== panel.parentElement; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if ((o === 'auto' || o === 'scroll') && p.scrollWidth > p.clientWidth + 1) return true;
    }
    return false;
  };
  const draussen = () => [...panel.querySelectorAll('button, input, textarea, select, a[href], .pa-chat')]
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
    .filter((e) => e.getBoundingClientRect().right > rechts + 1 && !scrollbarErreichbar(e))
    .map((e) => (e.id || e.className || e.tagName).toString().slice(0, 40) + '@' + Math.round(e.getBoundingClientRect().right));
  // Am Handy liegen Liste und Assistent nacheinander: beide Zustände messen.
  const unerreichbar = draussen(); haupt?.classList.add('ga--auf'); unerreichbar.push(...draussen());
  const ki = panel.querySelector('.pa-chat');
  return { sichtbar: true, panelRechts: Math.round(pr.right), viewport: innerWidth,
    seiteUeberlauf: document.documentElement.scrollWidth > innerWidth + 1,
    kiRechts: ki ? Math.round(ki.getBoundingClientRect().right) : null, unerreichbar: unerreichbar.slice(0, 6), anzahl: unerreichbar.length };
}

const erg = {}; let fehler = 0; let konsoleSauber = true;
for (const breite of [390, 768, 1040, 1280, 1440]) {
  for (const leiste of ['offen', 'eingeklappt']) {
    const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite, hoehe: 900, rolle: 'owner' });
    const konsole = konsoleBeobachten(page);
    try {
      if (leiste === 'eingeklappt') {
        const knopf = await page.$('#sidebarCollapseBtn');
        if (!knopf || !(await knopf.isVisible())) { await kontext.close(); continue; }
        await knopf.click(); await ruhe(page, 300);
      }
      for (const [id, panel] of [['b2b', 'panel-b2b'], ['b2c', 'panel-b2c']]) {
        if (!(await wechsle(page, id))) { erg[`${breite}/${leiste}/${id}`] = 'panel nicht erreichbar'; fehler++; continue; }
        await ruhe(page, 400);
        const m = await page.evaluate(messe, panel);
        erg[`${breite}/${leiste}/${id}`] = m;
        if (m.seiteUeberlauf || m.anzahl || !m.kiRechts) fehler++;
      }
      konsoleSauber = konsoleAuswerten(konsole, `zuweiser ${breite}/${leiste}`) && konsoleSauber;
    } finally { await kontext.close().catch(() => {}); }
  }
}
await browser.close(); await server.stop?.();
console.log(JSON.stringify(erg));
process.exit(fehler || !konsoleSauber ? 1 : 0);
