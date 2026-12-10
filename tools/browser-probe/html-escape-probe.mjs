/** Freitext aus der DB darf in Listen nie als HTML wirken (Live-Gesamttest 10.12.2026, B-01).
 *  Befund: Zuweiser-Ansprechpartner `<b>…</b>` wurde fett angezeigt (renderB2B ohne Escaping); dieselbe Lücke
 *  hatten Patientenpost (leads.title/email/phone — Namen auch aus dem öffentlichen Buchungswidget) und
 *  Sondertag-Notiz. (Die alte Feedback-Liste ist ebenfalls escaped, wird aber von support-kontakt.js ersetzt.)
 *  Die Probe legt in die synthetische Fixture je Liste einen Eintrag mit HTML-Nutzlast und prüft nach dem Rendern:
 *  kein eingeschleustes Element im DOM, kein onerror ausgeführt, Nutzlast als Text sichtbar.
 *  Eine JSON-Zeile; Exit 1 bei Treffer. Aufruf: node tools/browser-probe/html-escape-probe.mjs [--wurzel PFAD] */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18541';
const wi = process.argv.indexOf('--wurzel');
const server = await starteServer(wi > 0 ? { wurzel: process.argv[wi + 1] } : {}); const browser = await starteBrowser();

const NUTZLAST = '<b class="xss-probe">Fett</b><img class="xss-probe" src="xss-probe-fehlt.png" onerror="window.__xss=(window.__xss||0)+1">';
const ANKER = "const tabellen = SZENARIO === 'leer' ? leer : SZENARIO === 'gross' ? grossePraxis() : voll;";
const einschub = `
{ const N = ${JSON.stringify(NUTZLAST)};
  tabellen.b2b_contacts = [{ id: '70000000-0000-4000-8000-000000000001', owner_id: OWNER, business_id: null, company_name: N,
    contact_name: N, phone: N, email: 'zuweiser@example.invalid', status: N, notes: N, created_at: '2026-10-01T08:00:00Z' }];
  tabellen.leads = [...(tabellen.leads || []), { id: '70000000-0000-4000-8000-000000000002', owner_id: OWNER, user_id: OWNER,
    business_id: null, title: N, first_name: 'Probe', last_name: 'Escape', email: N, phone: N, status: 'new', created_at: '2026-10-01T08:00:00Z' }];
  tabellen.custom_days = [...(tabellen.custom_days || []), { id: '70000000-0000-4000-8000-000000000003', owner_id: OWNER,
    date: '2026-12-24', type: 'closed', note: N }];
}`;

function messe(selektor) {
  const wurzel = document.querySelector(selektor);
  if (!wurzel) return { gefunden: false };
  return { gefunden: true, elemente: wurzel.querySelectorAll('.xss-probe').length,
    alsText: (wurzel.textContent || '').includes('<b class="xss-probe">'), onerror: window.__xss || 0 };
}

const erg = {}; let fehler = 0;
const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, rolle: 'owner',
  fixtureAnpassen: (f) => { if (!f.includes(ANKER)) throw new Error('Fixture-Anker fehlt'); return f.replace(ANKER, ANKER + einschub); } });
const konsole = konsoleBeobachten(page);
try {
  for (const [panel, selektor] of [['b2b', '#b2bTableBody'], ['b2c', '#b2cTableBody'], ['hours', '#specialDaysList']]) {
    if (!(await wechsle(page, panel))) { erg[panel] = 'panel nicht erreichbar'; fehler++; continue; }
    await ruhe(page, 600);
    const m = await page.evaluate(messe, selektor);
    erg[panel] = m;
    if (!m.gefunden || m.elemente || m.onerror || !m.alsText) fehler++;
  }
} finally { await kontext.close().catch(() => {}); }
await browser.close(); await server.stop?.();
console.log(JSON.stringify({ probe: 'html-escape', fehler, erg }));
const sauber = konsoleAuswerten(konsole, 'html-escape');
process.exit(fehler || !sauber ? 1 : 0);
