/** Browserprobe: "Paket & Abo" der Box (module/paket-abo.js) mit echtem dashboard.css. Synthetisch, ohne Konto/Server-API. */
import assert from 'node:assert/strict';
import { starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18214';
const server = await starteServer();
const browser = await starteBrowser();
let fehler = 0;
const pruefe = (name, fn) => { try { fn(); console.log('  ok   ' + name); } catch (e) { fehler++; console.log('  FAIL ' + name + '\n       ' + e.message); } };
const lizenz = (o = {}) => ({ vorhanden: true, paket: 'praxis', max_behandler: 3, max_standorte: 1, gueltig_bis: 1830000000, pruefen_bis: 1800000000, geprueft_am: 1799000000, modus: 'voll', hinweis: null, ...o });
const ent = (o = {}) => ({ quelle: 'lizenz', nutzung: { mitarbeiter: 2, behandler: 2, standorte: 1 }, lizenz: lizenz(), ...o });
try {
  for (const breite of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width: breite, height: 1100 } });
    const konsole = konsoleBeobachten(page);
    await page.goto(server.basis + '/tools/browser-probe/paket-abo-probe.html');
    await page.waitForFunction(() => window.bereit);
    console.log(`Breite ${breite}`);
    const kein = () => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    const text = () => page.textContent('#paketAboLizenz');

    await page.evaluate((e) => window.zeige(e), ent());
    pruefe('Lizenz 2 von 3: Werte sichtbar', async () => {});
    let t = await text();
    assert.match(t, /Praxis/); assert.match(t, /2 von 3/); assert.match(t, /1 von 1/); assert.match(t, /28\.12\.2027/);
    pruefe('Kein horizontales Scrollen', async () => {});
    assert.equal(await kein(), true);
    await page.screenshot({ path: `${process.env.PROBE_SHOTS || '/private/tmp/claude-501/s/171339113868/scratchpad'}/paket-abo-${breite}-ok.png`, fullPage: true });
    assert.equal(await page.locator('#lizenzAktualisierenBtn').isVisible(), true);
    assert.equal(await page.evaluate(() => document.getElementById('lizenz-banner').hidden), true);

    await page.evaluate((e) => window.zeige(e), ent({ nutzung: { behandler: 3, standorte: 1 }, lizenz: lizenz({ hinweis: { stufe: 'gelb', text: 'Die Lizenz konnte seit einiger Zeit nicht geprüft werden.' } }) }));
    t = await text();
    pruefe('Voll belegt: Hinweis + Banner gelb', () => {
      assert.match(t, /3 von 3/); assert.match(t, /Alle Plätze Ihres Pakets sind belegt/);
    });
    assert.equal(await page.evaluate(() => document.getElementById('lizenz-banner').hidden), false);
    assert.match(await page.evaluate(() => document.getElementById('lizenz-banner').className), /trial/);
    assert.match(await page.textContent('#lizenz-banner'), /nicht geprüft/);
    await page.screenshot({ path: `${process.env.PROBE_SHOTS || '/private/tmp/claude-501/s/171339113868/scratchpad'}/paket-abo-${breite}-voll.png`, fullPage: true });
    assert.equal(await kein(), true);

    await page.evaluate((e) => window.zeige(e), ent({ lizenz: lizenz({ hinweis: { stufe: 'rot', text: 'Die Lizenz ist abgelaufen oder beendet.' } }) }));
    pruefe('Rot: Banner pastdue', async () => {});
    assert.match(await page.evaluate(() => document.getElementById('lizenz-banner').className), /pastdue/);

    await page.evaluate((e) => window.zeige(e, false), ent({ lizenz: lizenz({ hinweis: { stufe: 'rot', text: 'x' } }) }));
    pruefe('Mitarbeiter:in: weder Banner noch Aktualisieren-Knopf', async () => {});
    assert.equal(await page.evaluate(() => document.getElementById('lizenz-banner').hidden), true);
    assert.equal(await page.locator('#lizenzAktualisierenBtn').count(), 0);

    await page.evaluate((e) => window.zeige(e), { quelle: 'ohne_lizenz', nutzung: { behandler: 2 }, lizenz: null });
    pruefe('Ohne Lizenz: Klartext, kein Knopf', async () => {});
    assert.match(await text(), /keine Lizenz hinterlegt/);
    assert.equal(await page.locator('#lizenzAktualisierenBtn').count(), 0);

    await page.evaluate((e) => window.zeige(e), ent());
    await page.locator('#lizenzAktualisierenBtn').click();
    await page.waitForFunction(() => document.getElementById('lizenzAktualisierenMeldung')?.textContent === 'Lizenz aktualisiert.');
    pruefe('Aktualisieren: POST /api/lizenz/aktualisieren und Erfolgsmeldung', async () => {});
    assert.deepEqual(await page.evaluate(() => window.aufrufe), [['/api/lizenz/aktualisieren', 'POST']]);

    await page.evaluate(() => { window.antwort = { ok: false, body: { error: 'Der Lizenzdienst ist derzeit nicht erreichbar. Bitte später erneut versuchen.' } }; });
    await page.locator('#lizenzAktualisierenBtn').click();
    await page.waitForFunction(() => /nicht erreichbar/.test(document.getElementById('lizenzAktualisierenMeldung')?.textContent || ''));
    pruefe('Fehler: Klartext aus der Server-Antwort', async () => {});
    pruefe('keine JS-/Konsolenfehler', () => assert.deepEqual(konsole.fehler, []));
    await page.close();
  }
} catch (e) { fehler++; console.log('  FAIL ' + e.message); }
finally { await browser.close(); await server.stop(); }
console.log(fehler ? `${fehler} FEHLER` : 'ALLE PROBEN OK');
process.exit(fehler ? 1 : 0);
