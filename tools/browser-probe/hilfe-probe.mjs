/** Hilfe „Wie geht das?“ (module/hilfe.js): geht jedes Thema auf Computer und Handy durch und prüft,
 *  dass jede gezeigte Stelle wirklich sichtbar ist, die Karte sie nicht verdeckt und nichts übersteht.
 *  Bilder: HILFE_BILDER=<Ordner>. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { HILFE_THEMEN } from '../../module/hilfe-themen.js';

process.env.REDESIGN_PORT ||= '18791';
const server = await starteServer(), browser = await starteBrowser();
const bilder = process.env.HILFE_BILDER, fehler = [];
// Stellen, die erst nach echtem Speichern bzw. nur mit Server-Antwort erscheinen.
const NACH_SPEICHERN = new Set(['#ecCodeDisplay']);

async function lauf([design, theme, breite, hoehe, haelfte]) {
  const label = `${design}-${theme}-${breite}`;
  const n = await oeffneDashboard(browser, { basis: server.basis, theme, szenario: 'voll', breite, hoehe, rolle: 'owner', design, istKutu: true });
  const p = n.page, handy = breite < 600; p.setDefaultTimeout(6000);
  const mobil = await p.evaluate(() => !!document.documentElement.dataset.pxMobil);
  const auf = async () => {
    if (handy) { await wechsle(p, 'feedback'); await p.locator('#supHilfeBtn').click(); } else await p.locator('#hilfeKnopf').click();
    await p.locator('#hilfeDialog').waitFor({ state: 'visible' });
  };
  try {
    await auf();
    if (bilder) await p.screenshot({ path: `${bilder}/${label}-suche.png` });
    await p.locator('#hilfeSuche').fill('druker druckt nicht');
    assert.equal(await p.locator('.hilfe-eintrag').first().getAttribute('data-hilfe'), 'drucker-druckt-nicht', `${label}: Suche`);
    await p.locator('#hilfeSuche').fill('xyzqwert');
    assert.equal(await p.locator('.hilfe-eintrag').count(), 0, `${label}: kein Treffer`);
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#hilfeDialog').count(), 0, `${label}: Escape schließt`);
    for (const t of HILFE_THEMEN.filter((_, i) => i % 2 === haelfte)) {
      const schritte = (mobil && t.schritteMobil) || t.schritte;
      await auf();
      await p.locator(`[data-hilfe="${t.id}"]`).click();
      await p.locator('.hilfe-karte').waitFor({ state: 'visible' });
      for (let i = 0; i < schritte.length; i++) {
        const s = schritte[i], wahl = s.ziel;
        await p.waitForFunction((nr) => document.querySelector('.hilfe-zaehler')?.textContent.startsWith(`Schritt ${nr} `), i + 1, { timeout: 3000 });
        let geklickt = false;
        if (wahl && !NACH_SPEICHERN.has(wahl)) {
          const da = await p.locator('.hilfe-rahmen').waitFor({ state: 'visible', timeout: 4000 }).then(() => true, () => false);
          if (!da) fehler.push(`${label} ${t.id} Schritt ${i + 1}: ${wahl} nicht sichtbar`);
          else {
            // Blätter am Handy fahren erst herein.
            await p.waitForFunction(() => { const r = document.querySelector('.hilfe-rahmen')?.getBoundingClientRect(); return r && r.top + r.height / 2 < innerHeight; }, null, { timeout: 2000 }).catch(() => {});
            await p.waitForTimeout(150);
            const m = await p.evaluate(() => {
              const r = document.querySelector('.hilfe-rahmen').getBoundingClientRect(), k = document.querySelector('.hilfe-karte').getBoundingClientRect();
              const x = r.left + r.width / 2, y = r.top + r.height / 2;
              return { verdeckt: !!document.elementFromPoint(x, y)?.closest('.hilfe-karte'), drin: y > 0 && y < innerHeight && x > 0 && x < innerWidth,
                karte: k.left >= 0 && k.top >= 0 && k.right <= innerWidth && k.bottom <= innerHeight, x, y };
            });
            if (m.verdeckt || !m.drin || !m.karte) fehler.push(`${label} ${t.id} Schritt ${i + 1}: ${JSON.stringify(m)}`);
            if (bilder) await p.screenshot({ path: `${bilder}/${label}-${t.id}-${i + 1}.png` });
            // Nur Knöpfe drücken, die etwas öffnen — nie speichern.
            if (i < schritte.length - 1 && !/save|ModalOk/i.test(wahl)) {
              const klickbar = await p.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('button, a, summary'), m);
              if (klickbar) { await p.mouse.click(m.x, m.y); geklickt = true; }
            }
          }
        }
        // Am Handy wählt die Person selbst jemanden aus der Liste.
        if (t.id === 'mitarbeiter-passwort' && !wahl) {
          if (!(await p.locator('#panel-team .px-blatt-zeile', { hasText: 'Passwort zurücksetzen' }).filter({ visible: true }).count())) await p.locator('#panel-team .tm-leute .px-blatt-zeile').first().click();
        }
        if (wahl === '#hoursListe') await p.locator('#hoursListe button').first().click();
        if (!geklickt) await p.locator('.hilfe-fuss .btn-primary').click();
      }
      assert.equal(await p.locator('.hilfe-karte').count(), 0, `${label} ${t.id}: Fertig beendet`);
      await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
      await p.evaluate(() => document.querySelectorAll('.modal-overlay:not([hidden])').forEach((m) => { if (m.id === 'confirmModal') document.getElementById('confirmModalCancel').click(); else m.hidden = true; }));
    }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: kein Überlauf`);
    // RS_READONLY: die Testdaten lehnen Schreiben absichtlich ab (Standardvorlagen), kein Fehler der Hilfe.
    const meldungen = [...n.protokoll.seitenfehler, ...n.protokoll.konsole].filter((m) => !/RS_READONLY/.test(m));
    if (meldungen.length) fehler.push(`${label}: ${JSON.stringify(meldungen.slice(0, 4))}`);
  } catch (e) { fehler.push(`${label}: ${String(e?.message || e).slice(0, 400)}`); if (bilder) await p.screenshot({ path: `${bilder}/${label}-FEHLER.png` }); }
  await ruhe(p, 50); await n.kontext.close();
}
await Promise.all([['neu', 'hell', 1440, 900], ['neu', 'dunkel', 820, 1180], ['neu', 'hell', 390, 844], ['alt', 'hell', 1280, 800]].flatMap((c) => [[...c, 0], [...c, 1]]).map(lauf));
console.log(JSON.stringify({ ok: !fehler.length, themen: HILFE_THEMEN.length, fehler }, null, 1));
await browser.close(); process.exit(fehler.length ? 1 : 0);
