/** Neuigkeiten & On-Prem-sichere Fernhilfe im Support-Bereich (Phase 3d: module/neuigkeiten.js, module/fernhilfe.js, module/support-kontakt.js):
 *  Prüft 3 Reiter (`Support & Tickets`, `Neuigkeiten`, `Fernhilfe`), 44-px-Tippziele im neuen Design,
 *  Kategorie-Filter & Lesestand (inkl. Persistenz nach Neuladen), PHI-freie Diagnose-Kurzinfo,
 *  1-Klick-Übernahme ins Support-Formular (`#supSubject`, `#supBody`), Schnellknopf `#supFernhilfeQuickBtn`,
 *  Hell/Dunkel, Alt/Neu, Handy 390 px, keinen Überlauf und 0 Konsolen-/Seitenfehler. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18773';

const server = await starteServer();
const browser = await starteBrowser();
const erg = [];

try {
  for (const [design, theme, breite, hoehe] of [
    ['neu', 'hell', 1440, 900],
    ['neu', 'dunkel', 1440, 900],
    ['alt', 'hell', 1440, 900],
    ['neu', 'hell', 390, 844],
  ]) {
    const label = `${design}-${theme}-${breite}`;
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme, szenario: 'voll', breite, hoehe, rolle: 'owner', design,
    });
    const k = konsoleBeobachten(n.page);
    await wechsle(n.page, 'feedback');
    await ruhe(n.page, 400);

    await n.page.locator('#supTabs').waitFor({ state: 'visible' });
    const tabs = n.page.locator('#supTabs [role="tab"]');
    assert.equal(await tabs.count(), 3, `${label}: 3 Reiter`);
    assert.equal(await n.page.locator('#supTabSupport').getAttribute('aria-selected'), 'true', `${label}: Support aktiv`);
    assert.equal(await n.page.locator('#supNeuBadge').isVisible(), true, `${label}: Neu-Badge sichtbar`);

    if (design === 'neu') {
      const hoehen = await tabs.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
      assert.ok(hoehen.every((h) => h >= 44), `${label}: Reiter ≥ 44 px (${JSON.stringify(hoehen)})`);
    }

    // Neuigkeiten öffnen, filtern, als gelesen markieren
    await n.page.locator('#supTabNeuigkeiten').click();
    await n.page.locator('#supNeuigkeitenPane .neu-karte').first().waitFor({ state: 'visible' });
    const gesamt = await n.page.locator('#supNeuigkeitenPane .neu-karte').count();
    assert.ok(gesamt >= 6, `${label}: mindestens 6 Neuigkeiten`);

    await n.page.locator('[data-neu-kat="kalender"]').click();
    const kal = await n.page.locator('#supNeuigkeitenPane .neu-karte').count();
    assert.ok(kal >= 2 && kal < gesamt, `${label}: Kalender-Filter (${kal}/${gesamt})`);

    await n.page.locator('#neuAlleGelesenBtn').click();
    assert.equal(await n.page.locator('#supNeuBadge').isHidden(), true, `${label}: Badge nach Gelesen verborgen`);
    assert.equal(await n.page.locator('#neuAlleGelesenBtn').count(), 0, `${label}: Gelesen-Knopf verschwindet`);

    // Über Schnellknopf zur Fernhilfe wechseln
    await n.page.locator('#supFernhilfeQuickBtn').click();
    await n.page.locator('#supFernhilfePane .fh-karte').waitFor({ state: 'visible' });
    const diag = await n.page.locator('#fhDiagnoseText').innerText();
    assert.match(diag, /Betrieb:/, `${label}: Betrieb in Diagnose`);
    assert.match(diag, /Version:/, `${label}: Version in Diagnose`);
    assert.match(diag, /Ansicht:/, `${label}: Ansicht in Diagnose`);
    assert.doesNotMatch(diag, /@|https?:\/\/|mustermann/i, `${label}: keine PHI in Diagnose`);

    // 1-Klick-Sprung ins Support-Formular
    await n.page.locator('#fhAnfordernBtn').click();
    await n.page.locator('#supSupportPane').waitFor({ state: 'visible' });
    assert.equal(await n.page.locator('#supSubject').inputValue(), 'Fernhilfe anfordern', `${label}: Betreff vorbelegt`);
    assert.match(await n.page.locator('#supBody').inputValue(), /Anonyme Systeminfo/, `${label}: Systeminfo vorbelegt`);

    assert.equal(await n.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${label}: kein Überlauf`);
    assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], `${label}: keine Fehler`);
    konsoleAuswerten(k, label);

    // Nach Neuladen bleibt Lesestand erhalten (nur auf erstem Desktop-Lauf prüfen)
    if (label === 'neu-hell-1440') {
      await n.page.reload({ waitUntil: 'domcontentloaded' });
      await n.page.waitForFunction(() => { const a = document.getElementById('app'); return a && a.style.display !== 'none'; }, null, { timeout: 30000 });
      await wechsle(n.page, 'feedback');
      await ruhe(n.page, 400);
      assert.equal(await n.page.locator('#supNeuBadge').isHidden(), true, `${label}: Lesestand nach Reload erhalten`);
    }

    erg.push(label);
    await n.kontext.close();
  }

  console.log(JSON.stringify({ ok: true, erg }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, erg, fehler: String(e?.stack || e).slice(0, 1400) }));
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.stop?.();
  await server.ende?.();
}
