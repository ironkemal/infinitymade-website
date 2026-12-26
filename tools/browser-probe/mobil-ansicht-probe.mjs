/** Handy-Ansicht (design/mobil.css, module/mobil-*.js, kalender-mobil.js; Kemal 25.12.2026).
 *  Leiste, Blätter, Menü, Kalender (Streifen, Wischen, Ansichten), Gerät-Zurück, Standortwahl, Tablet, Rechner unverändert.
 *  Synthetische App ohne Login. Eine JSON-Zeile, Exit 1 bei Abweichung. TEIL=<n> läuft nur einen Teil. */
import assert from 'node:assert/strict';
import { konsoleBeobachten } from './konsole.mjs';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
process.env.REDESIGN_PORT ||= '18761';
const server = await starteServer(); const browser = await starteBrowser(); const erg = [];
const oeffne = async (/** @type {any} */ o) => {
  const n = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 390, hoehe: 844, rolle: 'owner', design: 'neu', ...o });
  // Der kopflose Browser meldet immer „quer“; echte Geräte melden ihre Haltung.
  await n.page.evaluate((hoch) => { Object.defineProperty(screen.orientation, 'type', { get: () => (hoch ? 'portrait-primary' : 'landscape-primary') }); dispatchEvent(new Event('resize')); }, (o?.hoehe || 844) > (o?.breite || 390));
  await ruhe(n.page, 300);
  return { ...n, konsole: konsoleBeobachten(n.page) };
};
const art = (p) => p.evaluate(() => document.documentElement.dataset.pxMobil || null);
const aktiv = (p) => p.evaluate(() => document.querySelector('.panel.active')?.id);
const tag = (p) => p.locator('.px-kal-streifen [aria-current]').getAttribute('data-tag');
/** Nichts ragt seitlich heraus, Ziele der Shell sind groß genug. */
const masse = (p) => p.evaluate(() => ({
  ueber: Math.max(0, document.documentElement.scrollWidth - innerWidth),
  klein: [...document.querySelectorAll('.topbar button, .px-mobil-leiste button, .px-kal button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.height < 44 || r.width < 40); }).map((b) => b.className || b.id),
  leisteUnten: Math.round(document.querySelector('.px-mobil-leiste').getBoundingClientRect().bottom) === innerHeight }));
const GUT = { ueber: 0, klein: [], leisteUnten: true };
const wisch = (p, sel, dx) => p.evaluate(([s, d]) => {
  const el = document.querySelector(s), r = el.getBoundingClientRect(), y = r.top + Math.min(r.height / 2, 200), x = r.left + r.width / 2;
  const t = (px) => new Touch({ identifier: 1, target: el, clientX: px, clientY: y });
  el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [t(x)], targetTouches: [t(x)], changedTouches: [t(x)] }));
  el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, touches: [], targetTouches: [], changedTouches: [t(x + d)] }));
}, [sel, dx]);
const fertig = async (n, name) => { assert.deepEqual(n.protokoll.seitenfehler, [], name); assert.deepEqual([...n.protokoll.konsole, ...n.konsole.fehler], [], name); erg.push(name); await n.kontext.close(); };

const TEILE = [
  async () => { // Leiste, Blatt, Menü
    for (const o of [{ breite: 360, hoehe: 740 }, { rolle: 'employee', theme: 'dunkel' }]) {
      const n = await oeffne(o), p = n.page, name = `schale-${o.breite || 390}-${o.rolle || 'owner'}`;
      assert.equal(await art(p), 'telefon');
      assert.deepEqual(await p.locator('.px-mobil-reiter').evaluateAll((l) => l.map((b) => b.dataset.ziel)), ['overview', 'calendar', 'plus', 'kunden', 'menue']);
      assert.deepEqual(await masse(p), GUT, name);
      await p.locator('[data-ziel=plus]').click();
      assert.equal(await p.locator('.px-blatt .px-blatt-zeile').count(), o.rolle ? 3 : 4, `${name}: Einträge unter +`);
      await p.waitForFunction(() => history.state?.pxWache); await p.goBack(); await p.waitForSelector('.px-blatt', { state: 'detached' }); await ruhe(p, 300);
      assert.equal(await p.evaluate(() => !!history.state?.pxWache), false, `${name}: kein leerer Zurück-Schritt übrig`);
      assert.equal(await aktiv(p), 'panel-overview', `${name}: Gerät-Zurück schließt nur das Blatt`);
      await p.locator('#pxMobilMenue').click(); await ruhe(p, 300);
      assert.ok(await p.locator('#sidebarNav [data-panel="verordnungen"]').isVisible(), `${name}: Menü zeigt alle Bereiche offen`);
      await p.locator('#sidebarNav [data-panel="verordnungen"]').click(); await ruhe(p, 400);
      assert.equal(await aktiv(p), 'panel-verordnungen');
      assert.equal(await p.locator('.px-mobil-seite').textContent(), 'Verordnungen');
      // 26.12.: Leeres Symbol wuchs auf Bildschirmbreite; das ganze Fenster ließ sich samt Leiste schieben.
      assert.deepEqual(await p.evaluate(() => {
        const probe = document.createElement('div'); probe.className = 'hw-leer'; probe.innerHTML = '<svg viewBox="0 0 24 24"></svg>';
        document.querySelector('.panel.active').append(probe); const symbol = probe.firstElementChild.getBoundingClientRect().width; probe.remove();
        const hoch = document.createElement('div'); hoch.style.height = '3000px'; document.body.append(hoch);
        window.scrollTo(0, 200); document.body.scrollTop = 200; const weg = [scrollY, document.querySelector('.topbar').getBoundingClientRect().top]; window.scrollTo(0, 0); document.body.scrollTop = 0; hoch.remove();
        return [symbol, ...weg];
      }), [32, 0, 0], `${name}: Symbol klein, Rahmen steht fest`);
      await p.locator('#pxGlobalBackBtn').click(); await ruhe(p, 400);
      assert.equal(await aktiv(p), 'panel-overview', `${name}: Pfeil im Kopf führt zurück`);
      await fertig(n, name);
    }
  },
  async () => { // Kalender am Telefon
    const n = await oeffne({}), p = n.page;
    await p.locator('[data-ziel=calendar]').click(); await ruhe(p, 500);
    assert.equal(await p.locator('#panel-calendar').getAttribute('data-px-ansicht'), 'day', 'Telefon öffnet den Tag');
    assert.deepEqual(await masse(p), GUT);
    assert.equal(await tag(p), '2026-10-23');
    assert.ok(await p.locator('#dayViewGrid').evaluate((g) => g.scrollTop > 0), 'rollt zur Uhrzeit');
    await p.locator('.px-kal-streifen [data-tag="2026-10-20"]').click(); await ruhe(p, 300);
    assert.equal(await tag(p), '2026-10-20');
    await wisch(p, '.px-kal-streifen', -150); await ruhe(p, 300);
    assert.equal(await tag(p), '2026-10-27', 'Wischen über den Streifen: nächste Woche');
    await p.locator('.px-kal-person').click(); await p.locator('.px-blatt .px-blatt-zeile').nth(1).click(); await ruhe(p, 400);
    await wisch(p, '#dayViewGrid', 150); await ruhe(p, 300);
    assert.equal(await tag(p), '2026-10-26', 'Wischen über den Tag: Vortag');
    for (const [wort, ansicht] of [['Woche', 'week'], ['Monat', 'month'], ['Tag', 'day']]) {
      await p.locator('.px-kal-ansicht').click(); await p.locator('.px-blatt .px-blatt-zeile', { hasText: wort }).first().click(); await ruhe(p, 400);
      assert.equal(await p.locator('#panel-calendar').getAttribute('data-px-ansicht'), ansicht);
      assert.deepEqual(await masse(p), GUT, ansicht);
    }
    await p.locator('.px-kal-heute').click(); await ruhe(p, 400);
    assert.equal(await tag(p), '2026-10-23');
    await p.locator('#dayViewGrid .dv-booking-block').first().click(); await ruhe(p, 400);
    assert.ok(await p.locator('#bkActionModal').isVisible());
    await p.goBack(); await ruhe(p, 400);
    assert.equal(await p.locator('#bkActionModal').isVisible(), false, 'Gerät-Zurück schließt den Termin');
    assert.equal(await aktiv(p), 'panel-calendar', '… und bleibt im Kalender');
    await fertig(n, 'kalender');
  },
  async () => { // Patient, Detail, Zurück; Standortwahl; Tastatur
    const zwei = (/** @type {string} */ f) => f.replace(/is_default: true, is_active: true \}\]/, "is_default: true, is_active: true }, { id: '00000000-0000-4000-8000-0000000000b2', owner_id: OWNER, name: 'Zweigstelle Nord', business_name: 'Zweigstelle Nord', is_default: false, is_active: true }]");
    const n = await oeffne({ fixtureAnpassen: zwei }), p = n.page;
    assert.ok(await p.locator('.px-mobil-titel[data-wahl]').count(), 'mehrere Standorte: Titel ist Auswahl');
    await p.locator('.px-mobil-titel').click();
    assert.ok(await p.locator('.px-blatt .px-blatt-zeile', { hasText: 'Zweigstelle Nord' }).isVisible());
    await p.keyboard.press('Escape'); await p.waitForSelector('.px-blatt', { state: 'detached' });
    await p.locator('[data-ziel=kunden]').click(); await ruhe(p, 400);
    assert.equal(await p.locator('#pxGlobalBackBtn').isVisible(), false, 'Hauptseite ohne Pfeil');
    await p.locator('#leadTableBody button').nth(2).click(); await ruhe(p, 400);
    assert.ok(await p.locator('#pxGlobalBackBtn').isVisible(), 'Detail mit Pfeil');
    await p.locator('#pxGlobalBackBtn').click(); await ruhe(p, 400);
    assert.ok(await p.locator('#leadSearch').isVisible(), 'Pfeil führt zur Liste');
    await p.locator('#leadTableBody button').nth(2).click(); await ruhe(p, 400);
    await p.goBack(); await ruhe(p, 400);
    assert.ok(await p.locator('#leadSearch').isVisible(), 'Gerät-Zurück führt zur Liste');
    for (const id of ['abrechnung-start', 'rechnungen', 'mahnwesen', 'settings', 'team', 'services', 'fussstatus']) {
      assert.ok(await wechsle(p, id), id); assert.deepEqual(await masse(p), GUT, id);
    }
    await fertig(n, 'patient-standort-seiten');
  },
  async () => { // Tablet hochkant / quer, Rechner
    const t = await oeffne({ breite: 820, hoehe: 1180 });
    assert.equal(await art(t.page), 'tablet'); assert.deepEqual(await masse(t.page), GUT);
    await t.page.locator('[data-ziel=calendar]').click(); await ruhe(t.page, 500);
    assert.equal(await t.page.locator('#panel-calendar').getAttribute('data-px-ansicht'), 'week', 'Tablet öffnet die Woche');
    await fertig(t, 'tablet');
    for (const o of [{ breite: 1024, hoehe: 768 }, { breite: 1440, hoehe: 900 }]) {
      const n = await oeffne(o), p = n.page;
      assert.equal(await art(p), null);
      assert.equal(await p.locator('.px-mobil-leiste').isVisible(), false); assert.equal(await p.locator('.px-mobil-titel').isVisible(), false);
      await wechsle(p, 'calendar');
      assert.equal(await p.locator('.px-kal').isVisible(), false); assert.ok(await p.locator('#calViewToolbar').isVisible(), 'Rechner behält die Werkzeugleiste');
      await fertig(n, `rechner-${o.breite}`);
    }
  },
];
let fehler = null;
try { for (const [i, teil] of TEILE.entries()) if (!process.env.TEIL || +process.env.TEIL === i + 1) await teil(); } catch (e) { fehler = e; }
finally { await browser.close(); await server.stop(); }
console.log(JSON.stringify({ probe: 'mobil-ansicht', ok: !fehler, erg, ...(fehler ? { fehler: String(fehler.message).slice(0, 700), ort: String(fehler.stack).match(/mobil-ansicht-probe\.mjs:(\d+)/)?.[1] } : {}) }));
process.exit(fehler ? 1 : 0);
