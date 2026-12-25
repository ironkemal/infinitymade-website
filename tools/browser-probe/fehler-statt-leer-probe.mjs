#!/usr/bin/env node
/**
 * fehler-statt-leer-probe.mjs — Regel PR-02 (canli-test/PRUEFREGELN.md): Scheitert das Laden, darf kein Bereich
 * so tun, als gäbe es nichts („Keine …“, „0,00 €“). Er muss den Fehler sagen.
 *
 *   node tools/browser-probe/fehler-statt-leer-probe.mjs [--design neu|alt] [--panels a,b] [--zeigen]
 * Exit 1, wenn ein Bereich im Fehlerfall einen Leertext und keinen Fehlertext zeigt.
 */
import { konsoleAuswerten, konsoleBeobachten } from './konsole.mjs';
import { PANELS, oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';

process.env.REDESIGN_PORT ||= '18831';
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const zeigen = process.argv.includes('--zeigen');
// Bereiche ohne geladene Fachdaten: hier gibt es nichts, was scheitern könnte.
const OHNE_DATEN = new Set(['b2b', 'b2c', 'feedback', 'beispielmodus', 'settings']);
const panels = (arg('panels') ? arg('panels').split(',') : PANELS).filter((p) => !OHNE_DATEN.has(p));
const FEHLER = /konnte[n]? (?:\S+ ){0,6}nicht|nicht (?:geladen|erreichbar|verfügbar|abgerufen)|fehlgeschlagen|fehler beim|erneut (?:laden|versuchen)|laden ist fehlgeschlagen|nicht ermittelt/i;
// Feste Formulartexte, keine Aussage über Daten.
const FORMULARTEXT = /noch keine markierungen|keine läsion/i;
const LEER = /\b(?:noch )?keine? (?!angabe|kassen|passende zeit|auswahl)[A-ZÄÖÜa-zäöü-]+|nichts (?:zu tun|offen|gefunden)|0,00\s?€|\balles erledigt/gi;

const server = await starteServer(); const browser = await starteBrowser(); let rot = 0;
try {
  for (const design of arg('design') ? [arg('design')] : ['neu', 'alt']) {
    const { kontext, page } = await oeffneDashboard(browser, { basis: server.basis, breite: 1440, theme: 'hell', design, szenario: 'fehler' });
    const konsole = konsoleBeobachten(page, { erlaubt: [
      { muster: /Szenario fehler|RS_FEHLER|status of 503|Dienst vorübergehend/, grund: 'Das Szenario lässt jede Abfrage absichtlich scheitern' },
      { muster: /^(?!pageerror)/, grund: 'Protokollierte Ladefehler sind hier gewollt; gewertet werden Abstürze (pageerror)' }] });
    await ruhe(page, 600);
    for (const p of panels) {
      await wechsle(page, p);
      const text = await page.evaluate((id) => {
        const el = document.getElementById('panel-' + id), toast = [...document.querySelectorAll('.toast, #toast, [role="alert"], [role="status"]')].filter((t) => t.checkVisibility?.()).map((t) => t.innerText).join(' · ');
        return { panel: el?.innerText || '', toast };
      }, p);
      const sagtFehler = FEHLER.test(text.panel), leer = [...new Set([...text.panel.matchAll(LEER)].map((m) => m[0]))].filter((t) => !FORMULARTEXT.test(t));
      const schlecht = leer.length > 0 && !sagtFehler;
      if (schlecht) rot++;
      if (schlecht || zeigen) console.log(`${schlecht ? 'FAIL' : 'ok  '} ${design} ${p}: Fehlertext ${sagtFehler ? 'ja' : 'nein'} · Leertext ${leer.slice(0, 5).join(' | ') || '–'}${text.toast && zeigen ? ' · Hinweis: ' + text.toast.replace(/\s+/g, ' ').slice(0, 90) : ''}`);
    }
    if (!konsoleAuswerten(konsole, `fehler-statt-leer ${design}`)) rot++;
    await kontext.close();
  }
} finally { await browser.close(); await server.stop(); }
console.log(rot ? `${rot} Bereiche zeigen „leer“ statt „Fehler“` : 'Fehler bleibt Fehler: alle Bereiche');
process.exit(rot ? 1 : 0);
