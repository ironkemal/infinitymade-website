/** Kontrast der Primär-Knöpfe in der Tageszentrale („+ Neuer Termin“, „Termin anlegen“).
 *  Befund B2, 01.12.2026: hell beim Überfahren weiße Schrift auf fast weißem Grund — die
 *  allgemeine `.tz-btn:hover`-Regel ist spezifischer als `.tz-btn--primary` und überschreibt
 *  den Hintergrund. Misst je Theme (hell/dunkel) Ruhe, Hover, Fokus (Tastatur), Hover+Fokus,
 *  Aktiv und Deaktiviert: Kontrast Schrift/Grund nach WCAG 2.x (Deckkraft eingerechnet) und
 *  ob ein Tastaturfokus sichtbar ist. Synthetische App ohne Login (redesign-harness).
 *  Eine JSON-Zeile; Exit 1 bei Kontrast < 4.5 oder unsichtbarem Fokus.
 *  Aufruf: node tools/browser-probe/tz-button-kontrast-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18531';
const server = await starteServer(); const browser = await starteBrowser();

function messe(sel) {
  const el = document.querySelector(sel);
  if (!el) return null;
  const rgba = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; };
  const ueber = (o, u) => [0, 1, 2].map((i) => o[i] * o[3] + u[i] * (1 - o[3])).concat(1);
  // Effektiver Hintergrund des Elternbereichs (bis zum ersten deckenden Grund).
  const stapel = []; let p = el.parentElement;
  while (p) { const c = rgba(getComputedStyle(p).backgroundColor); if (c[3] > 0) stapel.push(c); if (c[3] >= 1) break; p = p.parentElement; }
  let eltern = [255, 255, 255, 1]; for (const c of stapel.reverse()) eltern = ueber(c, eltern);
  const cs = getComputedStyle(el);
  const deck = Number(cs.opacity);
  const grundRoh = ueber(rgba(cs.backgroundColor), eltern);
  const grund = ueber([...grundRoh.slice(0, 3), deck], eltern);
  const schrift = ueber([...ueber(rgba(cs.color), grundRoh).slice(0, 3), deck], eltern);
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [a, b] = [lum(schrift), lum(grund)].sort((x, y) => y - x);
  const fokus = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
  return { kontrast: Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100, schrift: cs.color, grund: cs.backgroundColor, deck, fokusSichtbar: fokus };
}

const SEL = '#panel-overview [data-tz-act="neu-termin"].tz-btn--primary';
const erg = {}; let fehler = 0; let konsoleSauber = true;
for (const theme of ['hell', 'dunkel']) {
  const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme, szenario: 'voll', breite: 1440, rolle: 'owner' });
  const konsole = konsoleBeobachten(page);
  try {
    if (!(await wechsle(page, 'overview'))) throw new Error('overview nicht aktiv');
    await page.waitForSelector(SEL, { state: 'visible', timeout: 15000 });
    const knopf = page.locator(SEL).first();
    const zust = {};
    zust.ruhe = await page.evaluate(messe, SEL);
    await knopf.hover(); await ruhe(page, 250); zust.hover = await page.evaluate(messe, SEL);
    await page.mouse.move(0, 0); await ruhe(page, 250);
    await knopf.evaluate((e) => e.focus({ focusVisible: true })); await ruhe(page, 250); zust.fokus = await page.evaluate(messe, SEL);
    await knopf.hover(); await ruhe(page, 250); zust.hoverFokus = await page.evaluate(messe, SEL);
    await page.mouse.down(); await ruhe(page, 100); zust.aktiv = await page.evaluate(messe, SEL); await page.mouse.up();
    await page.mouse.move(0, 0);
    await knopf.evaluate((e) => { e.blur(); e.setAttribute('disabled', ''); }); await ruhe(page, 250); zust.deaktiviert = await page.evaluate(messe, SEL);
    await knopf.evaluate((e) => e.removeAttribute('disabled'));
    for (const [name, m] of Object.entries(zust)) {
      if (!m) { fehler++; continue; }
      if (name !== 'deaktiviert' && m.kontrast < 4.5) fehler++;   // WCAG 1.4.3 nimmt deaktivierte Bedienelemente aus
      if (name === 'fokus' && !m.fokusSichtbar) fehler++;
    }
    erg[theme] = zust;
    konsoleSauber = konsoleAuswerten(konsole, `tz-button ${theme}`) && konsoleSauber;
  } finally { await kontext.close(); }
}
await browser.close(); await server.stop?.();
console.log(JSON.stringify(erg));
process.exit(fehler || !konsoleSauber ? 1 : 0);
