/** Doppelklick auf „Speichern“ darf nur einmal schreiben (Live-Gesamttest 10.12.2026, B-03).
 *  Befund: Leistung anlegen + Doppelklick → ein Eintrag, aber zweiter Insert scheiterte am Constraint
 *  und zeigte „Ein Fehler…“. Die Probe klickt zweimal direkt hintereinander und zählt die Inserts
 *  über den Fixture-Haken `__rsAntwort` (antwortet auf Schreibzugriffe verzögert mit Erfolg).
 *  Eine JSON-Zeile; Exit 1 bei mehr als einem Insert. Aufruf: node tools/browser-probe/doppelklick-probe.mjs [--wurzel PFAD] */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18543';
const wi = process.argv.indexOf('--wurzel');
const server = await starteServer(wi > 0 ? { wurzel: process.argv[wi + 1] } : {}); const browser = await starteBrowser();

const erg = {}; let fehler = 0;
const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, rolle: 'owner' });
const konsole = konsoleBeobachten(page);
try {
  if (!(await wechsle(page, 'services'))) { erg.leistung = 'panel nicht erreichbar'; fehler++; } else {
    await ruhe(page, 500);
    erg.leistung = await page.evaluate(async () => {
      const schreib = [];
      // @ts-ignore Fixture-Haken
      window.__rsAntwort = (a) => {
        if (!a.schreib) return undefined;
        // Nur die Probe-Leistung zählt; loadServices gleicht danach den Katalog ab (eigene Inserts, Array-Antwort).
        const probe = a.tabelle === 'services' && JSON.stringify(a.daten ?? null).includes('Probe Doppelklick');
        schreib.push(`${a.tabelle}:${a.schreib}${probe ? ':probe' : ''}`);
        return new Promise((r) => setTimeout(() => r({ data: probe ? { id: '70000000-0000-4000-8000-0000000000a1' } : [], error: null }), 300));
      };
      const neu = /** @type {HTMLElement|null} */ (document.querySelector('#panelServicesNeuBtn, #srvNeuBtn'));
      if (!neu) return { inserts: -1, schreib, fehlerToasts: ['Neu-Knopf fehlt'] };
      neu.click(); await new Promise((r) => setTimeout(r, 400));
      /** @type {HTMLInputElement} */ (document.getElementById('srvTitle')).value = 'Probe Doppelklick';
      const cb = /** @type {HTMLInputElement|null} */ (document.querySelector('.srv-dur-card .dur-cb'));
      if (cb) cb.checked = true;
      const btn = document.getElementById('srvSaveBtn');
      btn.click(); btn.click();
      await new Promise((r) => setTimeout(r, 2500));
      const toasts = [...document.querySelectorAll('#toastContainer .toast.error')].map((t) => t.textContent);
      return { inserts: schreib.filter((s) => s === 'services:insert:probe').length, schreib, fehlerToasts: toasts };
    });
    if (erg.leistung.inserts !== 1 || erg.leistung.fehlerToasts.length) fehler++;
  }
} finally { await kontext.close().catch(() => {}); }
await browser.close(); await server.stop?.();
console.log(JSON.stringify({ probe: 'doppelklick', fehler, erg }));
const sauber = konsoleAuswerten(konsole, 'doppelklick');
process.exit(fehler || !sauber ? 1 : 0);
