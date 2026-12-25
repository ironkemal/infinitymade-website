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
// Bereiche ohne geladene Fachdaten: hier gibt es nichts, was scheitern könnte (b2b/b2c: „Kein Konto“ = Postfach nicht verbunden).
const OHNE_DATEN = new Set(['b2b', 'b2c', 'feedback', 'beispielmodus', 'settings']);
const panels = (arg('panels') ? arg('panels').split(',') : PANELS).filter((p) => !OHNE_DATEN.has(p));
const FEHLER = /konnte[n]? (?:\S+ ){0,6}nicht|nicht (?:geladen|erreichbar|verfügbar|abgerufen)|fehlgeschlagen|fehler beim|erneut (?:laden|versuchen)|laden ist fehlgeschlagen|nicht ermittelt/i;
// Feste Formulartexte, keine Aussage über Daten.
const FORMULARTEXT = /noch keine markierungen|keine läsion/i;
const LEER = /\b(?:noch )?keine? (?!angabe|kassen|passende zeit|auswahl)[A-ZÄÖÜa-zäöü-]+|nichts (?:zu tun|offen|gefunden|dokumentiert|erfasst)|0,00\s?€|\balles erledigt/gi;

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
    // Zweiter Teil: die App ist geladen, DANN scheitert alles ausser den Patienten. Der Kalender hat keinen
    // Leertext (ein leeres Raster sagt „niemand da"), darum muss dort der Fehlertext selbst stehen.
    if (!arg('panels')) {
      const zweite = await oeffneDashboard(browser, { basis: server.basis, breite: 1440, theme: 'hell', design, szenario: 'voll' });
      const s2 = zweite.page; await ruhe(s2, 600); const abstuerze = []; s2.on('pageerror', (e) => abstuerze.push(e.message));
      const melde = (ok, wo, text) => { if (!ok) rot++; if (!ok || zeigen) console.log(`${ok ? 'ok  ' : 'FAIL'} ${design} ${wo}: ${text.replace(/\s+/g, ' ').slice(0, 160)}`); };
      await s2.evaluate(() => { window.__rsAntwort = ({ tabelle }) => (['leads', 'profiles', 'businesses'].includes(tabelle) ? undefined : { data: null, error: { message: 'RS_FEHLER', code: 'RS' }, count: null }); });
      await wechsle(s2, 'calendar');
      for (const sicht of ['day', 'week', 'month']) {
        await s2.evaluate((v) => document.querySelector(`.cal-view-btn[data-view="${v}"]`).click(), sicht); await ruhe(s2, 400);
        const t = await s2.evaluate(() => { const e = document.getElementById('calStandortHinweis'); return e && !e.hidden ? e.innerText : ''; });
        melde(FEHLER.test(t), `Kalender ${sicht}`, t || '(kein Hinweis)');
      }
      await s2.evaluate(() => { const k = window.__rsAntwort; window.__rsAntwort = undefined; window.__rsHaken = k; document.querySelector('#calStandortHinweis [data-hw-aktion="neu-laden"]')?.click(); }); await ruhe(s2, 400);
      const danach = await s2.evaluate(() => document.getElementById('calStandortHinweis').innerText); melde(!FEHLER.test(danach), 'Kalender nach „Erneut laden"', danach || '(Zeile weg)');
      // Akte so öffnen wie am Empfang: Termin im Kalender anklicken, dann „Patientenakte“.
      await s2.evaluate(() => document.querySelector('.cal-view-btn[data-view="week"]').click()); await ruhe(s2, 400);
      await s2.evaluate(() => document.querySelector('.wv-booking-block').click()); await ruhe(s2, 500);
      await s2.evaluate(() => { window.__rsAntwort = window.__rsHaken; document.getElementById('bkOpenPatientBtn').click(); }); await ruhe(s2, 600);
      const reiter = await s2.evaluate(() => [...document.querySelectorAll('.pd-tab')].filter((b) => b.checkVisibility()).map((b) => b.dataset.tab));
      melde(reiter.length > 4, 'Patientenakte offen', reiter.join(','));
      for (const r of reiter) {
        await s2.evaluate((x) => document.querySelector(`.pd-tab[data-tab="${x}"]`).click(), r); await ruhe(s2, 350);
        const t = await s2.evaluate(() => [...document.querySelectorAll('#patientDetailModal .pd-panel, #patientDetailModal .pd-tab-panel, #patientDetailModal [id^="pdTab-"]')].filter((e) => e.checkVisibility()).map((e) => e.innerText).join('\n'));
        const leer = [...new Set([...t.matchAll(LEER)].map((m) => m[0]))].filter((x) => !FORMULARTEXT.test(x));
        melde(!leer.length || FEHLER.test(t), `Akte ${r}`, `Leertext ${leer.join(' | ') || '–'} · ${t.length ? t : '(kein Text gefunden)'}`);
      }
      // Akte aus dem Kalender, bevor die Patientenliste je geladen war: der Reiter „Termine“ stürzte ab (25.12.2026).
      melde(!abstuerze.length, 'keine Abstürze', abstuerze.join(' · ') || 'keine');
      await zweite.kontext.close();
    }
    if (!konsoleAuswerten(konsole, `fehler-statt-leer ${design}`)) rot++;
    await kontext.close();
  }
} finally { await browser.close(); await server.stop(); }
console.log(rot ? `${rot} Bereiche zeigen „leer“ statt „Fehler“` : 'Fehler bleibt Fehler: alle Bereiche');
process.exit(rot ? 1 : 0);
