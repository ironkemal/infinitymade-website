/** Ein Eintrag „Abrechnung“, Reiter, Übersicht (module/abrechnung-reiter.js). Beide Designs, 390–1440 px, Rollen.
 *  Synthetische App ohne Login. Eine JSON-Zeile, Exit 1 bei Abweichung. BILD=<ordner> speichert Bilder. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
process.env.REDESIGN_PORT ||= '18745';
const server = await starteServer(); const browser = await starteBrowser(); const erg = [];
const oeffne = async (o) => { const n = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, rolle: 'owner', design: 'neu', ...o }); return { ...n, konsole: konsoleBeobachten(n.page) }; };
const aktiv = (p) => p.evaluate(() => document.querySelector('.panel.active')?.id);
const lage = (p) => p.evaluate(() => {
  const l = document.getElementById('abrechnungReiter'), r = l.getBoundingClientRect(), panel = document.querySelector('.panel.active').getBoundingClientRect();
  return { ueber: document.documentElement.scrollWidth - innerWidth, klein: [...l.children].filter((b) => b.getBoundingClientRect().height < 44 || (getComputedStyle(l).overflowX !== 'auto' && b.getBoundingClientRect().right > innerWidth + 1)).length,
    ueberlappt: panel.top < r.bottom - 1, sichtbar: l.offsetParent !== null, jetzt: l.querySelector('[aria-current]')?.dataset.reiter };
});
try {
  for (const o of [{ design: 'neu' }, { design: 'alt', theme: 'dunkel' }, { design: 'neu', breite: 820 }, { design: 'neu', breite: 390 }, { design: 'alt', breite: 390 }]) {
    const n = await oeffne(o); const p = n.page; const name = `${o.design}-${o.breite || 1440}`;
    if ((o.breite || 1440) < 1025) { await p.locator('#hamburger:visible, #pxMobilMenue:visible').click(); await ruhe(p, 400); }
    assert.equal(await p.locator('#sidebarNav [data-group-id="abrechnung"]').count(), 0, `${name}: keine zweite Gruppe`);
    const eintrag = p.locator('#sidebarNav [data-panel="abrechnung-start"]');
    await eintrag.click(); await ruhe(p, 500);
    assert.equal(await aktiv(p), 'panel-abrechnung-start');
    assert.ok(await eintrag.evaluate((e) => e.classList.contains('active')), `${name}: Eintrag markiert`);
    assert.deepEqual(await p.locator('.ar-reiter').allTextContents(), ['Übersicht', 'Krankenkasse (§302)', 'Rechnungen', 'Mahnwesen', 'Zahlungsjournal', 'Auswertungen']);
    assert.equal(await p.locator('.ar-karte').count(), 2);
    if (process.env.BILD) await p.screenshot({ path: `${process.env.BILD}/ar-${name}.png` });
    for (const ziel of ['abrechnung', 'rechnungen', 'mahnwesen', 'belegliste', 'statistik', 'abrechnung-start']) {
      await p.locator(`[data-reiter="${ziel}"]`).click(); await ruhe(p, 500);
      assert.equal(await aktiv(p), 'panel-' + ziel, `${name}: ${ziel}`);
      const l = await lage(p);
      assert.deepEqual(l, { ueber: Math.min(l.ueber, 0), klein: 0, ueberlappt: false, sichtbar: true, jetzt: ziel }, `${name}/${ziel}`);
      if (process.env.BILD && ziel === 'mahnwesen') await p.screenshot({ path: `${process.env.BILD}/ar-${name}-mahn.png` });
    }
    await p.locator('.ar-karte').first().locator('button').first().click(); await ruhe(p, 500);
    assert.equal(await aktiv(p), 'panel-podologie-billing', `${name}: Schritt 1 führt zu Behandlungen`);
    assert.equal(await p.locator('#abrechnungReiter').isVisible(), false, `${name}: Leiste weg`);
    assert.deepEqual(n.protokoll.seitenfehler, []); assert.deepEqual(n.konsole.fehler, []); erg.push(name); await n.kontext.close();
  }
  // „+ Neu“ → „Rechnung schreiben“: springt in den Bereich Rechnungen und öffnet dort den Editor.
  const r = await oeffne({}); await r.page.locator('.px-neu').click();
  await r.page.locator('#pxNeuMenue [role=menuitem]', { hasText: 'Rechnung schreiben' }).click(); await ruhe(r.page, 900);
  assert.equal(await aktiv(r.page), 'panel-rechnungen', '+ Neu: Bereich Rechnungen');
  assert.ok(await r.page.locator('#invSaveBtn').isVisible(), '+ Neu: Rechnungseditor offen');
  assert.deepEqual(r.protokoll.seitenfehler, []); assert.deepEqual(r.konsole.fehler, []); erg.push('neu-rechnung'); await r.kontext.close();
  const m = await oeffne({ rolle: 'employee' });
  assert.equal(await m.page.locator('#sidebarNav [data-panel="abrechnung-start"], #sidebarNav [data-panel="abrechnung"]').count(), 0, 'Mitarbeiter: kein gebündelter Eintrag, kein §302');
  await m.kontext.close();
  console.log(JSON.stringify({ ok: true, erg }));
} catch (e) { console.log(JSON.stringify({ ok: false, fehler: e.message, erg })); process.exitCode = 1; }
finally { await browser.close(); await server.close?.(); }
process.exit(process.exitCode ?? 0);
