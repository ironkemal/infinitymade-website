/** Stand der Termine im Kalender (module/kalender-status.js; Kemal 26.12.2026): Kante = Stand, Absage halb breit und
 *  daneben buchbar, Kürzel in Woche und Monat, Legende am Rechner, Blatt „Farben und Zeichen“ am Handy.
 *  Synthetische App ohne Login. Eine JSON-Zeile, Exit 1 bei Abweichung. TEIL=<n> läuft nur einen Teil. */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18763';
const server = await starteServer(), browser = await starteBrowser(), erg = [], bilder = process.env.BILDER || '';
if (bilder) mkdirSync(bilder, { recursive: true });
const bild = async (p, name) => { if (bilder) await p.screenshot({ path: `${bilder}/${name}.png` }); };
const KANTE = { confirmed: 'rgb(100, 116, 139)', completed: 'rgb(22, 163, 74)', cancelled: 'rgb(234, 88, 12)' };
const oeffne = async (o) => {
  const n = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, hoehe: 900, rolle: 'owner', design: 'neu', ...o });
  n.konsole = konsoleBeobachten(n.page);
  if (o.breite) await n.page.evaluate(() => { Object.defineProperty(screen.orientation, 'type', { get: () => 'portrait-primary' }); dispatchEvent(new Event('resize')); });
  await wechsle(n.page, 'calendar'); await ruhe(n.page, 500);
  return n;
};
const kanten = (p, sel) => p.evaluate((s) => Object.fromEntries([...document.querySelectorAll(s)].map((b) => [b._termin.status, getComputedStyle(b).borderLeftColor])), sel);
/** Was trifft ein Tipp in die rechte Hälfte der Absage? */
const daneben = (p) => p.locator('.kal-absage').filter({ visible: true }).first().evaluate((k) => { k.scrollIntoView({ block: 'center' }); const r = k.getBoundingClientRect(), s = k.parentElement.getBoundingClientRect(); return { breite: r.width / s.width, hoehe: r.height, ziel: document.elementFromPoint(s.left + s.width * 0.75, r.top + r.height / 2)?.className }; });
const fertig = async (n, name) => { assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole, ...n.konsole.fehler], [], name); erg.push(name); await n.kontext.close(); };

const rechner = async (/** @type {string} */ theme) => { // Tag, Woche, Monat
    {
      const n = await oeffne({ theme }), p = n.page;
      await p.locator('.cal-view-btn[data-view="day"]').click(); await p.waitForSelector('.dv-col .kal-absage'); await ruhe(p, 300);
      assert.deepEqual(await kanten(p, '#dayViewGrid .dv-booking-block'), { completed: KANTE.completed, confirmed: KANTE.confirmed }, 'Tag: Kante = Stand');
      const d = await daneben(p);
      assert.ok(d.breite > 0.4 && d.breite < 0.52, `halb breit: ${d.breite}`); assert.match(d.ziel, /dv-slot/, 'rechte Hälfte ist das freie Feld');
      assert.deepEqual(await p.locator('#kvLegende > span').evaluateAll((l) => l.filter((s) => s.offsetWidth).map((s) => s.textContent)), ['Geplant', 'Reserviert', 'Wahrgenommen', 'Nicht erschienen', 'Abgesagt', 'Frei', 'Pause', 'Nicht verfügbar']);
      const neben = await p.locator('.kal-absage--belegt').evaluateAll((l) => l.map((k) => { const n = k.parentElement.querySelector('.kal-neben-absage'); return n ? n.getBoundingClientRect().left - k.getBoundingClientRect().right : null; }));
      assert.equal(neben.length, 1); assert.ok(neben[0] >= 0 && neben[0] < 8, `neu vergebener Platz: beide nebeneinander (${neben})`);
      await bild(p, `tag-${theme}`);
      await p.locator('.kal-absage').first().click(); await p.waitForSelector('.px-blatt');
      assert.match(await p.locator('.px-blatt').innerText(), /Abgesagt[\s\S]*kein Grund angegeben/);
      await bild(p, `absage-${theme}`);
      if (await p.locator('.px-blatt .px-blatt-zeile').count()) {
        await p.locator('.px-blatt .px-blatt-zeile').click(); await p.waitForSelector('#bookingModal.active, #bookingModal.show, #bookingModal:not([hidden])'); await ruhe(p, 400);
        assert.equal(await p.locator('#bkEmployee').inputValue() !== '', true, 'neuer Termin beim selben Menschen');
        await p.keyboard.press('Escape'); await ruhe(p, 400);
      } else await p.locator('.px-blatt-zu').click();
      await ruhe(p, 300);
      await p.evaluate(() => document.querySelectorAll('.modal-overlay.active').forEach((m) => m.classList.remove('active')));
      await p.locator('.cal-view-btn[data-view="week"]').click(); await p.waitForSelector('.wv-col-slots .kal-absage'); await ruhe(p, 300);
      assert.match((await daneben(p)).ziel, /dv-slot/);
      assert.ok(await p.locator('.wv-booking-block .kal-wer').count() > 0, 'Woche: Kürzel');
      assert.equal(await p.locator('.wv-booking-block .kal-wer').evaluateAll((l) => l.filter((k) => k.getBoundingClientRect().right > k.closest('.wv-booking-block').getBoundingClientRect().right + 0.5).length), 0, 'Woche: Kürzel nicht abgeschnitten');
      await bild(p, `woche-${theme}`);
      await p.locator('.cal-view-btn[data-view="month"]').click(); await p.waitForSelector('.month-event-pill', { timeout: 8000 }); await ruhe(p, 300);
      assert.ok(await p.locator('.month-event-pill .kal-wer').count() > 0, 'Monat: Kürzel');
      assert.equal(await p.locator('.kal-absage').filter({ visible: true }).count(), 0, 'Monat ohne Absagen');
      await bild(p, `monat-${theme}`);
      await fertig(n, `rechner-${theme}`);
    }
};
const TEILE = [
  () => rechner('hell'),
  () => rechner('dunkel'),
  async () => { // Handy und Tablet
    for (const [breite, hoehe, theme] of [[390, 844, 'hell'], [390, 844, 'dunkel'], [820, 1180, 'hell']]) {
      const n = await oeffne({ breite, hoehe, theme }), p = n.page, name = `${breite}-${theme}`;
      await p.locator('.px-kal-ansicht').click(); await p.locator('.px-blatt .px-blatt-zeile', { hasText: /^Tag/ }).click(); await p.waitForSelector('.dv-col .kal-absage'); await ruhe(p, 400);
      const d = await daneben(p);
      assert.match(d.ziel, /dv-slot/); assert.ok(d.hoehe >= 44, `${name}: Tippziel ${d.hoehe}`);
      await bild(p, `handy-tag-${name}`);
      await p.locator('.px-kal-ansicht').click(); await p.locator('.px-blatt .px-blatt-zeile', { hasText: 'Farben und Zeichen' }).click(); await ruhe(p, 400);
      assert.deepEqual(await p.locator('.px-zeichen').allTextContents(), ['Geplant', 'Reserviert, noch nicht verbindlich', 'Wahrgenommen', 'Nicht erschienen', 'Abgesagt, der Platz daneben ist frei', 'Farbe der Leistung', 'Frei', 'Pause', 'Nicht verfügbar']);
      await bild(p, `handy-zeichen-${name}`);
      await p.locator('.px-blatt-zu').click(); await ruhe(p, 300);
      await p.locator('.kal-absage').first().click(); await ruhe(p, 400); await bild(p, `handy-absage-${name}`);
      assert.match(await p.locator('.px-blatt').innerText(), /Abgesagt/);
      await fertig(n, `handy-${name}`);
    }
  },
];
try { for (const [i, t] of TEILE.entries()) if (!process.env.TEIL || Number(process.env.TEIL) === i + 1) await t(); console.log(JSON.stringify({ ok: true, erg })); }
catch (e) { console.log(JSON.stringify({ ok: false, erg, fehler: String(e?.stack || e).slice(0, 1200) })); process.exitCode = 1; }
finally { await browser.close(); await server.stop?.(); await server.ende?.(); }
