/** Browserprobe: Folgetermine der Bestätigungsmaske (Vorschlag aus Wunschtagen, abwählen, ändern, ergänzen). Synthetisch, ohne Konten. */
import assert from 'node:assert/strict';
import { starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18211';
const server = await starteServer();
const browser = await starteBrowser();
let fehler = 0;
const pruefe = (name, fn) => { try { fn(); console.log('  ok   ' + name); } catch (e) { fehler++; console.log('  FAIL ' + name + '\n       ' + e.message); } };
try {
  for (const breite of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width: breite, height: 900 } });
    const konsole = konsoleBeobachten(page);
    await page.goto(server.basis + '/tools/browser-probe/anfrage-serie-probe.html');
    await page.waitForFunction(() => window.bereit);
    console.log(`Breite ${breite}`);

    await page.evaluate(() => window.starte('2x pro Woche'));
    await page.waitForFunction(() => document.querySelectorAll('.anf-serie-status').length === 2 && [...document.querySelectorAll('.anf-serie-status')].every(s => s.textContent));
    const zeilen = () => page.evaluate(() => [...document.querySelectorAll('#anfSerie .anf-serie-ck')].map(c => {
      const z = c.parentElement;
      return { an: c.checked, datum: z.querySelector('.anf-serie-datum').value, zeit: z.querySelector('.anf-serie-zeit').value,
        tag: z.querySelector('.anf-serie-tag').textContent, status: z.querySelector('.anf-serie-status').textContent };
    }));
    let z = await zeilen();
    pruefe('Vorschlag Mi 09.12. und Di 15.12., Zeit vom ersten Termin', () => {
      assert.deepEqual(z.map(r => [r.datum, r.zeit, r.tag]), [['2026-12-09', '15:00', 'Mi'], ['2026-12-15', '15:00', 'Di']]);
    });
    pruefe('Hinweis bleibt buchbar (angehakt), freier Termin grün', () => {
      assert.match(z[0].status, /^Hinweis: .*Zertifikatsnachweis fehlt/);
      assert.equal(z[0].an, true);
      assert.equal(z[1].status, 'Termin frei ✓');
    });
    pruefe('Zähler zeigt 3 von 3 Sitzungen', async () => {});
    assert.match(await page.textContent('#anfSerie'), /Geplant: 3 von 3 Sitzungen\./);
    assert.match(await page.textContent('#anfSerie'), /Wunschtage des Patienten: Di, Mi, Sa · 2x pro Woche/);

    // abwählen
    await page.locator('.anf-serie-ck').nth(1).uncheck();
    assert.match(await page.textContent('#anfSerie'), /Geplant: 2 von 3 Sitzungen — 1 Folgetermin\(e\) später planen/);
    pruefe('sammle liefert nur gewählte', async () => {});
    assert.deepEqual(await page.evaluate(() => window.serie.sammle()), [{ date: '2026-12-09', time: '15:00' }]);

    // Datum ändern auf belegten Tag → Sperre, Termin bleibt wählbar, Status rot
    await page.locator('.anf-serie-datum').nth(1).fill('2026-12-12');
    await page.locator('.anf-serie-datum').nth(1).dispatchEvent('change');
    await page.waitForFunction(() => /Nicht möglich/.test(document.querySelectorAll('.anf-serie-status')[1].textContent));
    pruefe('geänderter Termin wird neu geprüft (Sperre sichtbar), Wochentag aktualisiert', async () => {});
    assert.equal(await page.locator('.anf-serie-tag').nth(1).textContent(), 'Sa');

    // weiteren Termin hinzufügen
    await page.getByText('+ Weiteren Termin hinzufügen').click();
    z = await zeilen();
    pruefe('Hinzufügen ergänzt eine Zeile mit Folgetag und gleicher Zeit', () => {
      assert.equal(z.length, 3);
      assert.deepEqual([z[2].datum, z[2].zeit], ['2026-12-13', '15:00']);
    });
    assert.match(await page.textContent('#anfSerie'), /Geplant: 3 von 3|Geplant: 4 von 3 Sitzungen — mehr als die Verordnung vorsieht/);

    // Erste Änderung per Hand → Sitzungsänderung überschreibt nicht
    await page.evaluate(() => { window.felder.sitzungen = 5; window.serie.aktualisieren(); });
    assert.equal((await zeilen()).length, 3, 'von Hand bearbeitet: keine Neuberechnung');
    await page.getByText('Vorschläge neu berechnen').click();
    z = await zeilen();
    pruefe('Neu berechnen: 4 Vorschläge für 5 Sitzungen', () => assert.equal(z.length, 4));

    // sperre beim Vorschlag → abgewählt: Vorschlag ab Start Fr 11.12., Wunsch Sa
    await page.evaluate(() => { window.felder.datum = '2026-12-11'; window.felder.sitzungen = 2; window.serie.aktualisieren(); });
    await page.waitForFunction(() => document.querySelectorAll('.anf-serie-ck').length === 1 && document.querySelector('.anf-serie-status').textContent);
    z = await zeilen();
    pruefe('belegter Vorschlag (Sa 12.12.) startet abgewählt', () => { assert.equal(z[0].datum, '2026-12-12'); assert.equal(z[0].an, false); assert.match(z[0].status, /Nicht möglich/); });

    // eine Sitzung → Bereich verborgen, sammle null
    await page.evaluate(() => { window.felder.sitzungen = 1; window.serie.aktualisieren(); });
    pruefe('Bei 1 Sitzung verborgen', async () => {});
    assert.equal(await page.evaluate(() => document.getElementById('anfSerie').hidden), true);
    assert.equal(await page.evaluate(() => window.serie.sammle()), null);

    // kein horizontaler Überlauf
    await page.evaluate(() => { window.felder.sitzungen = 4; window.serie.vorschlagen(); });
    const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    pruefe('kein horizontaler Überlauf', () => assert.ok(ueberlauf <= 0, 'Überlauf ' + ueberlauf));
    pruefe('keine JS-Fehler', () => assert.deepEqual(konsole.fehler, []));
    await page.close();
  }
} finally { await browser.close(); await server.stop(); }
console.log(fehler ? `${fehler} FEHLER` : 'ALLE PROBEN OK');
process.exit(fehler ? 1 : 0);
