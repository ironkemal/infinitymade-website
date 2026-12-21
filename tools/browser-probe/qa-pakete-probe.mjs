/** Browser-Regressionsprobe für die QA-Fix-Pakete 1–3 (Prüfbericht 20.12.2026).
 *  Prüft im echten Chromium ohne Login (synthetische Daten):
 *   1. Paket 1: Patientenpost-Badge zeigt „Nicht eingerichtet“ bei mailversand/status aktiv=false.
 *   2. Paket 2: Stammdatennotiz-Box (#notesStammdatenWrap) existiert im Notizmodul.
 *   3. Paket 3: 24h-Zeitauswahl (#bkStartZeit) synchronisiert bidirektional mit #bkStart;
 *      Praxis-E-Mail (#setPraxisEmail) in Einstellungen; klare Hinweise in Zahlungsjournal & Auswertungen.
 *  Aufruf: node tools/browser-probe/qa-pakete-probe.mjs */
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18549';
const wi = process.argv.indexOf('--wurzel');
const server = await starteServer(wi > 0 ? { wurzel: process.argv[wi + 1] } : {});
const browser = await starteBrowser();

const erg = {};
let fehler = 0;
const { kontext, page } = await oeffneDashboard(browser, {
  basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, rolle: 'owner',
});
const konsole = konsoleBeobachten(page);

try {
  // 1. Patientenpost: ehrlicher Versandstatus (aktiv=false -> „Nicht eingerichtet“)
  if (!(await wechsle(page, 'b2c'))) {
    erg.mailStatus = 'b2c-Panel nicht erreichbar';
    fehler++;
  } else {
    await ruhe(page, 600);
    erg.mailStatus = await page.evaluate(() => {
      const b = document.getElementById('b2cMailStatusBadge');
      return {
        da: Boolean(b),
        text: b?.textContent?.trim() || '',
        offKlasse: b?.classList?.contains('from-bar-badge--off') || false,
      };
    });
    if (!erg.mailStatus.da || erg.mailStatus.text !== 'Nicht eingerichtet' || !erg.mailStatus.offKlasse) fehler++;
  }

  // 2. Paket 3: 24h-Zeitauswahl (#bkStartZeit <-> #bkStart), Praxis-E-Mail, Hinweise & Stammdatennotiz-DOM
  erg.ui = await page.evaluate(() => {
    const start = /** @type {HTMLInputElement|null} */ (document.getElementById('bkStart'));
    const zeit = /** @type {HTMLSelectElement|null} */ (document.getElementById('bkStartZeit'));
    let syncHin = '';
    let syncZurueck = '';
    if (start && zeit) {
      start.value = '2026-10-24T09:00';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      zeit.value = '14:30';
      zeit.dispatchEvent(new Event('change', { bubbles: true }));
      syncHin = start.value;
      start.value = '2026-10-24T09:15';
      start.dispatchEvent(new Event('change', { bubbles: true }));
      syncZurueck = zeit.value;
    }
    const praxisEmail = document.getElementById('setPraxisEmail');
    const journalSub = document.querySelector('#panel-belegliste .panel-sub')?.textContent || '';
    const statHtml = document.getElementById('panel-statistik')?.textContent || '';
    const stammWrap = document.getElementById('notesStammdatenWrap');
    return {
      zeitOptionen: zeit?.options?.length || 0,
      syncHin,
      syncZurueck,
      praxisEmailDa: Boolean(praxisEmail),
      journalGoBD: /GoBD/.test(journalSub) && /Rechnungen/.test(journalSub),
      statKlar: /Verordnungssitzungen \(dieser Monat\)/.test(statHtml) && /alle Termine im gewählten Zeitraum/.test(statHtml),
      stammNotizDa: Boolean(stammWrap),
    };
  });
  if (
    erg.ui.zeitOptionen < 60
    || erg.ui.syncHin !== '2026-10-24T14:30'
    || erg.ui.syncZurueck !== '09:15'
    || !erg.ui.praxisEmailDa
    || !erg.ui.journalGoBD
    || !erg.ui.statKlar
    || !erg.ui.stammNotizDa
  ) fehler++;
} finally {
  await kontext.close().catch(() => {});
}

await browser.close();
await server.stop?.();
console.log(JSON.stringify({ probe: 'qa-pakete', fehler, erg }));
const sauber = konsoleAuswerten(konsole, 'qa-pakete');
process.exit(fehler || !sauber ? 1 : 0);
