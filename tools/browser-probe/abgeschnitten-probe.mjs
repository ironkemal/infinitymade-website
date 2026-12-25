#!/usr/bin/env node
/**
 * abgeschnitten-probe.mjs — Bedienelemente, die in einem scrollenden Kasten rechts herausragen, und Wörter,
 * die mitten im Wort umbrechen (PRUEFREGELN: Tablet hoch, nichts abgeschnitten).
 *
 *   node tools/browser-probe/abgeschnitten-probe.mjs [--breite 390,820,1180] [--design neu|alt] [--rolle owner|employee]
 *
 * redesign-smoke misst nur, ob die SEITE zu breit ist. Ein Feld kann auch in einer Spalte mit overflow:auto
 * verschwinden, ohne dass die Seite breiter wird: so war am Tablet hochkant das Ende der Arbeitszeit unter
 * „Verfügbarkeit“ abgeschnitten (25.12.2026). Exit 1 bei Funden außerhalb der Ausnahmen.
 */
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
import { PANELS, oeffneDashboard, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';

process.env.REDESIGN_PORT ||= '18871';
const arg = (name, def) => { const i = process.argv.indexOf('--' + name); return i > 0 ? process.argv[i + 1] : def; };
const breiten = arg('breite', '390,820,1180').split(',').map(Number);
const design = arg('design', 'neu'), rolle = arg('rolle', 'owner');
// Kästen, die absichtlich seitlich geschoben werden: Kalenderraster, Personenleiste, breite Tabellen, Filterleisten im bisherigen Überblick.
const GEWOLLT = /weekViewGrid|calEmpChips|dayView|monthView|table-wrap|ublDeadlineFilters|ublRadarTabs|cal-|dv-|wv-/;

const MESSEN = ({ panel, gewollt }) => {
  const wurzel = document.getElementById('panel-' + panel);
  if (!wurzel?.classList.contains('active')) return [];
  const re = new RegExp(gewollt), funde = new Set();
  for (const el of wurzel.querySelectorAll('button, input, select, textarea, a')) {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = el.getBoundingClientRect(); if (r.width < 2) continue;
    for (let q = el.parentElement; q && q !== document.body; q = q.parentElement) {
      const st = getComputedStyle(q);
      if (st.overflowX === 'visible' || st.display === 'contents') continue;   // contents hat keine eigene Fläche
      const k = q.getBoundingClientRect(), name = q.id || String(q.className).slice(0, 40);
      if (re.test(name) && !name.includes('arzt-register')) break;   // Ärzteliste wird schmal zu Blöcken, dort ist nichts gewollt
      if (r.right > k.right + 2) { funde.add(`abgeschnitten: ${(el.id || el.innerText || el.type || '').trim().slice(0, 40)} ragt ${Math.round(r.right - k.right)} px aus ${name}`); break; }
    }
  }
  const lauf = document.createTreeWalker(wurzel, NodeFilter.SHOW_TEXT);
  for (let n = lauf.nextNode(); n; n = lauf.nextNode()) {
    const eltern = n.parentElement;
    if (!n.textContent.trim() || !eltern.checkVisibility() || getComputedStyle(eltern).hyphens === 'auto') continue;
    for (const m of n.textContent.matchAll(/\d[\d.,]*[ \u00a0]€|\p{L}{5,}/gu)) {
      const b = document.createRange(); b.setStart(n, m.index); b.setEnd(n, m.index + m[0].length);
      if (new Set([...b.getClientRects()].map((c) => Math.round(c.top))).size > 1) funde.add(`Umbruch im Wort: ${m[0]}`);
    }
  }
  return [...funde];
};

const server = await starteServer(), browser = await starteBrowser();
let anzahl = 0;
try {
  for (const breite of breiten) {
    const { page, kontext } = await oeffneDashboard(browser, { basis: server.basis, breite, theme: 'hell', design, szenario: 'voll', rolle });
    const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /^Vorlage nicht angelegt: .*RS_READONLY/, grund: 'Fixture ist nur lesend, Standardvorlagen lassen sich dort nicht anlegen' }] });
    for (const panel of PANELS) {
      if (await wechsle(page, panel).then(() => false, () => true)) continue; // Bereich für die Rolle gesperrt
      await page.waitForTimeout(120);
      for (const f of await page.evaluate(MESSEN, { panel, gewollt: GEWOLLT.source })) { anzahl++; console.log(`FAIL ${breite} ${panel} ${f}`); }
    }
    if (!konsoleAuswerten(konsole, `abgeschnitten ${design} ${breite}`)) anzahl++;
    await kontext.close();
    console.log(`ok   ${design} ${rolle} ${breite} px durchgesehen`);
  }
} finally { await browser.close(); await server.stop(); }
console.log(anzahl ? `${anzahl} Funde` : 'Nichts abgeschnitten');
process.exit(anzahl ? 1 : 0);
