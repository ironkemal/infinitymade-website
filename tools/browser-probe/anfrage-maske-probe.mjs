/** Browserprobe: echte Bestätigungsmaske (anfrage-bearbeiten.js) mit Folgeterminen. Synthetisch, ohne Konten, Server und Datenbank gestubbt. */
import assert from 'node:assert/strict';
import { starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18213';
const server = await starteServer();
const browser = await starteBrowser();
let fehler = 0;
const pruefe = (name, fn) => { try { fn(); console.log('  ok   ' + name); } catch (e) { fehler++; console.log('  FAIL ' + name + '\n       ' + e.message); } };
try {
  for (const breite of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width: breite, height: 1000 } });
    const konsole = konsoleBeobachten(page);
    // Seit 07.12. (134826bf) zieht anfrage-bearbeiten.js über mail-entwurf.js supabase-config.js nach,
    // das beim Laden /api/config holt. Ohne Antwort bricht der ganze Modulgraph ab (APP_CONFIGURATION_UNAVAILABLE).
    await page.route('**/api/config', (route) => route.fulfill({ json: { supabaseUrl: 'https://s.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false } }));
    await page.goto(server.basis + '/tools/browser-probe/anfrage-maske-probe.html');
    await page.waitForFunction(() => window.bereit);
    console.log(`Breite ${breite}`);
    await page.evaluate(() => window.oeffne());
    await page.waitForSelector('#anfSerie .anf-serie-ck');
    await page.waitForFunction(() => [...document.querySelectorAll('.anf-serie-status')].every(s => s.textContent));
    const zeilen = () => page.evaluate(() => [...document.querySelectorAll('#anfSerie .anf-serie-ck')].map(c => ({
      an: c.checked, datum: c.parentElement.querySelector('.anf-serie-datum').value, zeit: c.parentElement.querySelector('.anf-serie-zeit').value })));
    let z = await zeilen();
    pruefe('Vorschlag aus Wunschtagen: Mi 09.12. und Di 15.12.', () => assert.deepEqual(z.map(r => r.datum), ['2026-12-09', '2026-12-15']));

    // Picker-Klick auf Uhrzeit setzt .value ohne change → Folgetermine müssen trotzdem nachziehen.
    await page.getByRole('button', { name: '10:00', exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('.anf-serie-zeit')?.value === '10:00', null, { timeout: 4000 });
    pruefe('Slot-Klick im Picker übernimmt die neue Uhrzeit in die Folgetermine', async () => {});
    pruefe('Uhrzeit 10:00 außerhalb Nachmittag: Warnung an erstem Termin und an Folgeterminen', async () => {});
    assert.match(await page.textContent('#anfWunschHinweis'), /Patient wünscht Nachmittag/);
    assert.match(await page.textContent('#anfSerie .anf-serie-wunsch'), /Uhrzeit weicht ab: Patient wünscht Nachmittag/);
    await page.getByRole('button', { name: '15:00', exact: true }).first().click();
    await page.waitForFunction(() => document.getElementById('anfWunschHinweis').hidden, null, { timeout: 4000 });
    pruefe('15:00 im Wunschfenster: Warnung verschwindet', async () => {});
    await page.getByRole('button', { name: '10:00', exact: true }).first().click();
    await page.waitForFunction(() => document.querySelector('.anf-serie-zeit')?.value === '10:00', null, { timeout: 4000 });
    // Datum von Hand ändern (echtes change-Ereignis) → Vorschläge ab Fr 11.12.: Sa 12.12. ist belegt → abgewählt.
    await page.fill('#anfDatum', '2026-12-11');
    await page.waitForFunction(() => document.querySelector('.anf-serie-datum')?.value === '2026-12-12', null, { timeout: 4000 });
    await page.waitForFunction(() => /Nicht möglich/.test(document.querySelector('.anf-serie-status')?.textContent || ''), null, { timeout: 4000 });
    z = await zeilen();
    pruefe('Datumswechsel: Sa 12.12. vorgeschlagen, wegen Sperre abgewählt', () => { assert.equal(z[0].datum, '2026-12-12'); assert.equal(z[0].an, false); });

    // bestätigen
    await page.locator('#htmlModalConfirm').click();
    await page.waitForFunction(() => window.approveBodies.length === 1);
    const body = await page.evaluate(() => window.approveBodies[0]);
    pruefe('approve-Body enthält gewählte Folgetermine (Sperre-Termin abgewählt)', () => {
      assert.ok(Array.isArray(body.folgetermine));
      assert.ok(!body.folgetermine.some(f => f.date === '2026-12-12'), 'belegter Vorschlag nicht mitgesendet');
      assert.ok(body.folgetermine.every(f => f.time === '10:00'));
    });
    pruefe('Erfolgs-Toast', async () => {});
    assert.ok((await page.evaluate(() => window.toasts)).some(([k]) => k === 'success'));
    pruefe('keine JS-/Konsolenfehler', () => assert.deepEqual(konsole.fehler, []));
    await page.close();
  }
} finally { await browser.close(); await server.stop(); }
console.log(fehler ? `${fehler} FEHLER` : 'ALLE PROBEN OK');
process.exit(fehler ? 1 : 0);
