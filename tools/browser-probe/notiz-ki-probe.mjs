// notiz-ki.js im echten Browser: Knopf nur bei Server-Freigabe, Vorschau-Text, Vergleich, Übernehmen/Rückgängig,
// Verwerfen bei Patientenwechsel, 502 lässt die Notiz stehen, 390 px ohne Überlauf. Nur erfundene Daten, kein Fremdaufruf.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ROOT = process.cwd();
const HTML = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root{--bg-card-solid:#fff;--text-main:#0f172a;--text-muted:#475569;--border:#cbd5e1;--primary-dim:rgba(37,99,235,.14)}body{margin:0;padding:12px;font:15px system-ui}textarea{width:100%;box-sizing:border-box}*{box-sizing:border-box}</style>
<select id="notesPatient"><option value="p1">A</option><option value="p2">B</option></select><textarea id="notesTherapist" rows="4"></textarea>
<script type="module">import { refreshKiControls } from '/module/ki-client.js?v=20261231k3'; window.neu = () => refreshKiControls({ getToken: async () => 't' }); await window.neu(); window.fertig = true;</script></html>`;

let frei = true, antwort = /** @type {any} */ (null), bremse = Promise.resolve();
/** @type {any[]} */ const anfragen = [];
const server = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url || '/', 'http://x').pathname);
  const json = (/** @type {number} */ s, /** @type {any} */ o) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (p === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(HTML); return; }
  if (p.endsWith('/_config')) return json(200, { success: true, mode: 'direkt', active: true, operatorReady: true, ownerActive: true, mailReady: true,
    capabilities: { active: true, freeText: true, mailDraft: true, mailAssist: true, appointmentDraft: true, ...(frei ? { notizKorrektur: true } : {}) }, provider: 'azure', region: 'germanywestcentral' });
  if (p.endsWith('/notiz-korrektur')) {
    let roh = ''; req.on('data', (d) => { roh += d; }); req.on('end', async () => {
      const b = JSON.parse(roh), bis = Date.now() + 300000; anfragen.push(b);
      if (!b.ki_vorschau?.kennung) return json(409, { success: false, code: 'KI_VORSCHAU_ERFORDERLICH', error: 'x', vorschau: { kennung: `${'a'.repeat(64)}.${bis}.${'b'.repeat(32)}`, expiresAt: bis,
        nachrichten: [{ role: 'system', content: 'Regeln' }, { role: 'user', content: `Korrigiere die folgende Notiz gemäß der Systemanweisung:\n${JSON.stringify({ notiz: b.text })}` }],
        schwaerzungen: [], anbieter: { name: 'Azure OpenAI', region: 'germanywestcentral', euRegion: true, modus: 'direkt' }, hinweis: 'Bitte schwärzen Sie alles, woran die Person erkennbar sein könnte.', abbruchHinweis: 'Bei Abbruch werden keine Daten übertragen.' } });
      await bremse; json(antwort.status, antwort.body);
    }); return;
  }
  const datei = path.join(ROOT, p);
  if (!datei.startsWith(ROOT) || !fs.existsSync(datei) || !fs.statSync(datei).isFile()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': p.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'application/octet-stream' }); res.end(fs.readFileSync(datei));
});
await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
const url = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}/`;
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
  /** @type {string[]} */ const fehler = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => fehler.push(e.message));
  // 409 (Vorschau) und 502 sind Teil des Ablaufs; der Browser meldet sie als Ladefehler.
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) fehler.push(m.text()); });
  page.on('request', (r) => { if (!r.url().startsWith(url)) fehler.push(`fremd: ${r.url()}`); });
  await page.goto(url); await page.waitForFunction('window.fertig === true');
  const knopf = page.getByRole('button', { name: 'Mit KI verbessern' });
  const feld = page.locator('#notesTherapist'), status = page.locator('.notiz-ki [role=status]');
  assert.equal(await knopf.count(), 1);
  const alt = 'Knie links geschwolen kein Druckschmerz', neu = 'Knie links geschwollen, kein Druckschmerz.';
  const senden = async () => { await feld.fill(alt); await knopf.click(); await page.locator('#kiVorschauConfirmBtn').click(); };

  antwort = { status: 200, body: { success: true, text: neu } };
  await feld.fill(alt); await knopf.click();
  assert.equal(anfragen.length, 0, 'ohne Bestätigung geht nichts hinaus');
  await page.getByRole('button', { name: 'Ja, nur erfundene Patienten' }).click();
  const dialog = page.locator('#kiVorschauModal');
  await dialog.locator('.ki-vd-text').first().waitFor();
  assert.match(await dialog.innerText(), /Ihre Notiz wird dabei nicht gespeichert/);
  assert.match(await dialog.innerText(), /Knie links geschwolen/);
  assert.equal(anfragen.length, 1);
  await page.locator('#kiVorschauCancelBtn').click();
  await page.waitForFunction(() => document.querySelector('.notiz-ki [role=status]')?.textContent?.startsWith('Abgebrochen'));
  assert.equal(anfragen.length, 1, 'Abbruch sendet nichts');

  await senden();
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).waitFor();
  assert.equal(await feld.inputValue(), alt, 'vor dem Übernehmen bleibt das Original');
  assert.deepEqual(await page.locator('.notiz-ki del').allInnerTexts(), ['geschwolen', 'Druckschmerz']);
  assert.deepEqual(await page.locator('.notiz-ki ins').allInnerTexts(), ['geschwollen,', 'Druckschmerz.']);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'kein Querlauf bei 390 px');
  await page.waitForTimeout(1100);
  if (process.env.BILD) await page.screenshot({ path: process.env.BILD, fullPage: true });
  await page.getByRole('button', { name: 'Übernehmen', exact: true }).click();
  assert.equal(await feld.inputValue(), neu);
  await page.getByRole('button', { name: 'Rückgängig' }).click();
  assert.equal(await feld.inputValue(), alt);

  // Vorschlag steht, dann Patientenwechsel: Vorschlag verschwindet.
  await senden(); await page.getByRole('button', { name: 'Übernehmen', exact: true }).waitFor(); await page.waitForTimeout(1100);
  await page.locator('#notesPatient').selectOption('p2'); await page.waitForTimeout(600);
  assert.equal(await page.getByRole('button', { name: 'Übernehmen', exact: true }).count(), 0);

  // Patientenwechsel, während die KI arbeitet: nichts erscheint.
  let los = () => {}; bremse = new Promise((r) => { los = () => r(undefined); });
  await senden(); await page.waitForTimeout(200); await page.evaluate(() => { /** @type {any} */ (document.getElementById('notesPatient')).value = 'p1'; });
  await page.waitForTimeout(600); los(); await page.waitForTimeout(600); bremse = Promise.resolve();
  assert.equal(await page.getByRole('button', { name: 'Übernehmen', exact: true }).count(), 0);
  assert.equal(await feld.inputValue(), alt); assert.equal(await knopf.isEnabled(), true);

  antwort = { status: 502, body: { success: false, code: 'KI_ANTWORT_UNGUELTIG', error: 'x' } };
  await senden();
  await page.waitForFunction(() => document.querySelector('.notiz-ki [role=status]')?.textContent?.includes('Kein brauchbarer Vorschlag'));
  assert.match(await status.innerText(), /Ihre Notiz ist unverändert/); assert.equal(await feld.inputValue(), alt);

  frei = false; await page.evaluate('window.neu()');
  assert.equal(await knopf.count(), 0, 'ohne Freigabe kein Knopf');
  assert.deepEqual(fehler, []);
  console.log('notiz-ki-probe: ok');
} finally { await browser.close(); server.close(); }
