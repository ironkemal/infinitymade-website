// B3 Browser-Abnahme (Playwright, eigener ephemärer Port, 100% synthetische Daten, 0 Fremd-Origins).
// Prüft: 360 / 390 / 1440 px, Light & Dark Mode, KI-Aus-Zustand, Pflichtvorschau + Nachschwärzung,
// Escape-Abbruch, Übernehmen + Input-Event + Rückgängig, Zusammenfassen (nur lesend), Kontextwechsel-Verwerfen.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const ROOT = process.cwd();

/** @type {Record<string, string>} */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const PROBE_HTML = `<!doctype html>
<html lang="de" data-theme="light">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Mail-KI B3 Probe</title>
  <style>
    :root {
      --bg-body: #f8fafc;
      --bg-card-solid: #ffffff;
      --text-main: #0f172a;
      --text-muted: #475569;
      --border: #cbd5e1;
      --primary: #2563eb;
      --primary-dim: rgba(37, 99, 235, 0.12);
      --success: #15803d;
      --warning: #d97706;
      --warning-dim: rgba(217, 119, 6, 0.12);
      --danger: #b91c1c;
    }
    html[data-theme="dark"] {
      --bg-body: #0f172a;
      --bg-card-solid: #1e293b;
      --text-main: #f8fafc;
      --text-muted: #cbd5e1;
      --border: #334155;
      --primary: #3b82f6;
      --primary-dim: rgba(59, 130, 246, 0.22);
      --success: #4ade80;
      --warning: #fbbf24;
      --warning-dim: rgba(251, 191, 36, 0.16);
      --danger: #f87171;
    }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 14px; font-family: system-ui, -apple-system, sans-serif; background: var(--bg-body); color: var(--text-main); }
    .form-input { width: 100%; padding: 8px 10px; border: 1px solid var(--border); border-radius: 8px; background: var(--bg-card-solid); color: var(--text-main); font: inherit; }
    .btn-primary, .btn-secondary, .btn-ghost { border-radius: 8px; padding: 8px 12px; font: inherit; cursor: pointer; border: 1px solid var(--border); }
    .btn-primary { background: var(--primary); color: #fff; border-color: var(--primary); }
    .btn-secondary { background: var(--bg-card-solid); color: var(--text-main); }
    .btn-ghost { background: transparent; color: var(--text-main); border-color: transparent; }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .wrap { max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 10px; }
  </style>
</head>
<body>
  <div class="wrap">
    <input id="probeBetreff" class="form-input" value="Terminanfrage">
    <div id="probeMailKiHost"></div>
    <textarea id="probeText" class="form-input" rows="5">Hallo, ich bin Erika Musterfrau von Praxisbeispiel, bitte Termin bestätigen.</textarea>
  </div>
  <script type="module">
    import { mountMailKi } from '/module/mail-ki.js?v=20261231k2';
    window.__inputEvents = 0;
    const textEl = document.getElementById('probeText');
    const betreffEl = document.getElementById('probeBetreff');
    textEl.addEventListener('input', () => { window.__inputEvents++; });
    betreffEl.addEventListener('input', () => { window.__inputEvents++; });

    window.__ctrl = mountMailKi({
      hostEl: document.getElementById('probeMailKiHost'),
      textEl,
      betreffEl,
      apiBase: '/mock-ai',
      getToken: async () => 'synthetic-token',
      isOwner: () => true,
      getRole: () => 'owner',
      contextId: 'patient:1'
    });
    window.__probeReady = true;
  </script>
</body>
</html>`;

let mockAiEnabled = false;
let transportCount = 0;
let lastVorschauBody = null;
let antwortVerzoegerung = 0;

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://127.0.0.1');

  if (url.pathname === '/probe.html') {
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(PROBE_HTML);
    return;
  }

  if (url.pathname === '/mock-ai/_config') {
    res.writeHead(200, { 'Content-Type': MIME['.json'] });
    res.end(JSON.stringify({
      success: true,
      mode: mockAiEnabled ? 'direkt' : 'aus',
      operatorReady: mockAiEnabled,
      ownerActive: mockAiEnabled,
      mailReady: mockAiEnabled,
      active: mockAiEnabled,
      capabilities: {
        freeText: mockAiEnabled,
        mailDraft: mockAiEnabled,
        mailAssist: mockAiEnabled,
        appointmentDraft: mockAiEnabled
      },
      optIn: { informationVersion: '2026-12-13-v2', decidedAt: '2026-12-13T10:00:00.000Z' }
    }));
    return;
  }

  if (url.pathname === '/mock-ai/mail-assist' && req.method === 'POST') {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', async () => {
      const body = JSON.parse(raw || '{}');
      lastVorschauBody = body;
      const schwaerzungen = Array.isArray(body?.ki_vorschau?.schwaerzungen) ? body.ki_vorschau.schwaerzungen : [];
      const kennung = body?.ki_vorschau?.kennung;
      if (!kennung) {
        const expiresAt = Date.now() + 180_000;
        const tokName = `⟦NAME_${'a'.repeat(32)}_1⟧`;
        const tokSchw = `⟦SCHWAERZUNG_${'a'.repeat(32)}_1⟧`;
        let masked = String(body.text || '').replace(/Erika Musterfrau/g, tokName);
        for (const s of schwaerzungen) masked = masked.split(s).join(tokSchw);
        res.writeHead(409, { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({
          success: false,
          code: 'KI_VORSCHAU_ERFORDERLICH',
          vorschau: {
            kennung: `${'c'.repeat(64)}.${expiresAt}.${'a'.repeat(32)}`,
            expiresAt,
            nachrichten: [
              { role: 'system', content: 'Organisatorischer Praxis-E-Mail-Assistent (ohne Diagnosen).' },
              { role: 'user', content: `Bearbeite die folgenden Praxis-E-Mail-Daten gemäß der Systemanweisung:\n${JSON.stringify({ aktion: body.aktion, betreff: body.betreff, text: masked }, null, 2)}` }
            ],
            schwaerzungen,
            anbieter: {
              name: 'Microsoft Azure OpenAI',
              region: 'germanywestcentral',
              modus: 'direkt',
              modellHinweis: null
            },
            hinweis: 'Keine Garantie vollständiger Anonymität. Bitte prüfen Sie den maskierten Inhalt und schwärzen Sie verbliebene Angaben bei Bedarf nach.',
            abbruchHinweis: 'Bei Abbruch werden keine Daten an den KI-Dienst übertragen.'
          }
        }));
        return;
      }

      transportCount++;
      if (antwortVerzoegerung) await new Promise((r) => setTimeout(r, antwortVerzoegerung));
      res.writeHead(200, { 'Content-Type': MIME['.json'] });
      if (body.aktion === 'zusammenfassen') {
        res.end(JSON.stringify({
          success: true,
          aktion: 'zusammenfassen',
          punkte: ['Bitte um Terminbestätigung', 'Rückmeldung an Praxis erforderlich']
        }));
        return;
      }
      res.end(JSON.stringify({
        success: true,
        aktion: body.aktion,
        betreff: 'Bestätigung Ihres Termins',
        text: 'Guten Tag,\nvielen Dank für Ihre Nachricht. Wir bestätigen Ihren Termin gerne.\n\nMit freundlichen Grüßen\nIhr Praxisteam'
      }));
    });
    return;
  }

  // Statische Auslieferung aus dem Worktree (strikt ohne Traversal)
  const rel = url.pathname.replace(/^\/+/, '');
  const full = path.resolve(ROOT, rel);
  if (!full.startsWith(ROOT) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404);
    res.end('Not found');
    return;
  }
  const ext = path.extname(full);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
});

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
const baseUrl = `http://127.0.0.1:${port}`;

const browser = await chromium.launch();
const pageErrors = [];
const consoleErrors = [];
const foreignRequests = [];

try {
  const page = await browser.newPage({ viewport: { width: 360, height: 780 } });
  page.setDefaultTimeout(8000);
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().includes('status of 409 (Conflict)')) {
      consoleErrors.push(m.text());
    }
  });
  await page.route('**/*', (route) => {
    const u = new URL(route.request().url());
    if (u.origin === baseUrl || ['data:', 'blob:'].includes(u.protocol)) return route.continue();
    foreignRequests.push(route.request().url());
    return route.abort();
  });

  await page.goto(`${baseUrl}/probe.html`);
  await page.waitForFunction(() => window.__probeReady === true);

  // 1. KI-Aus-Zustand: Leiste sichtbar, Buttons disabled, manuelles Schreiben frei
  await page.waitForFunction(() => document.querySelector('[data-mk-badge]')?.textContent?.includes('Deaktiviert'));
  assert.equal(await page.locator('[data-mk-action="verbessern"]').isDisabled(), true);
  const statusAus = await page.locator('[data-mk-status]').textContent();
  assert.ok(statusAus?.includes('Manuelles Schreiben'), 'Aus-Hinweis muss manuelles Schreiben zusichern');
  await page.locator('#probeText').fill('Hallo, ich bin Erika Musterfrau von Praxisbeispiel, bitte Termin bestätigen.');

  // 2. KI aktivieren + refresh
  mockAiEnabled = true;
  await page.evaluate(() => window.__ctrl.refresh());
  await page.waitForFunction(() => document.querySelector('[data-mk-badge]')?.textContent?.includes('Pflichtvorschau'));
  assert.equal(await page.locator('[data-mk-action="verbessern"]').isDisabled(), false);

  // 3. Pflichtvorschau + Nachschwärzung + Re-Preview + Bestätigung + Übernehmen + Input-Event + Undo
  await page.locator('[data-mk-action="verbessern"]').click();
  await page.locator('#kiVorschauModal.open').waitFor({ state: 'visible' });
  assert.equal(transportCount, 0, 'Vor Bestätigung darf kein Transport stattfinden');

  const vText1 = await page.locator('#kiVorschauNachrichten').textContent();
  assert.ok(!vText1?.includes('Erika Musterfrau'), 'Name muss in der Vorschau maskiert sein');
  assert.ok(vText1?.includes('Praxisbeispiel'), 'Vor Nachschwärzung noch sichtbar');
  // Lesbarer Brief statt JSON; wortgenaue Nachricht samt echtem Platzhalter bleibt unter „Technische Details“
  assert.ok(!vText1?.includes('"aktion"') && !vText1?.includes('⟦'), 'Hauptansicht darf kein JSON und keine Rohplatzhalter zeigen');
  assert.ok(vText1?.includes('Terminanfrage') && vText1?.includes('Name'), 'Betreff und lesbarer Platzhalter müssen sichtbar sein');
  const rohText = await page.locator('#kiVorschauModal .ki-vd-roh').first().textContent();
  assert.ok(rohText?.includes('"aktion": "verbessern"') && rohText?.includes('⟦NAME_'), 'Wortgenaue Nachricht muss einsehbar bleiben');
  for (const pflicht of ['Keine Garantie vollständiger Anonymität', 'Microsoft Azure OpenAI', 'Bei Abbruch werden keine Daten']) {
    assert.equal(await page.locator('#kiVorschauModal').getByText(pflicht).first().isVisible(), true, `Pflichttext ohne Aufklappen sichtbar: ${pflicht}`);
  }
  const modalText = await page.locator('#kiVorschauModal').textContent();
  assert.ok(modalText?.includes('EU (Ressource in Deutschland)'));
  assert.ok(modalText?.includes('Bei Abbruch werden keine Daten an den KI-Dienst übertragen.'));

  // Nachschwärzung hinzufügen -> Confirm muss bis Re-Preview gesperrt sein
  await page.locator('#kiVorschauSchwaerzBereich > summary').click();
  await page.locator('#kiVorschauSchwaerzInput').fill('Praxisbeispiel');
  await page.locator('#kiVorschauAddSchwaerzBtn').click();
  assert.equal(await page.locator('#kiVorschauConfirmBtn').isDisabled(), true);
  await page.locator('#kiVorschauRepreviewBtn').click();
  await page.waitForFunction(() => !document.querySelector('#kiVorschauNachrichten')?.textContent?.includes('Praxisbeispiel'));
  assert.equal(transportCount, 0, 'Re-Preview darf noch keinen Transport auslösen');
  assert.equal(await page.locator('#kiVorschauConfirmBtn').isDisabled(), false);

  // Responsive & Light/Dark Check während Vorschau-Modal offen ist (360, 390, 1440)
  for (const theme of ['light', 'dark']) {
    await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
    for (const [w, h] of [[360, 780], [390, 844], [1440, 900]]) {
      await page.setViewportSize({ width: w, height: h });
      const metrics = await page.evaluate(() => ({
        overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        confirmH: document.getElementById('kiVorschauConfirmBtn')?.getBoundingClientRect().height || 0,
        cancelH: document.getElementById('kiVorschauCancelBtn')?.getBoundingClientRect().height || 0
      }));
      assert.equal(metrics.overflow, false, `Horizontaler Überlauf bei ${w}px (${theme})`);
      assert.ok(metrics.confirmH >= 44 && metrics.cancelH >= 44, `Touch-Ziel < 44px bei ${w}px (${theme})`);
    }
  }
  await page.evaluate(() => document.documentElement.setAttribute('data-theme', 'light'));

  // Bestätigen -> Entwurf erscheint mit Pflichtbanner
  await page.locator('#kiVorschauConfirmBtn').click();
  await page.locator('[data-mk-result]').waitFor({ state: 'visible' });
  assert.equal(transportCount, 1);
  assert.ok((await page.locator('[data-mk-result]').textContent())?.includes('KI-Entwurf — bitte vor dem Versand prüfen.'));

  // Übernehmen -> Input-Event feuert -> Rückgängig stellt Original (inkl. ursprünglich leerem Betreff) wieder her
  await page.locator('#probeBetreff').fill('');
  const inputsVorher = await page.evaluate(() => window.__inputEvents);
  await page.locator('[data-mk-apply]').click();
  assert.ok((await page.locator('#probeText').inputValue()).includes('Ihr Praxisteam'));
  assert.equal(await page.locator('#probeBetreff').inputValue(), 'Bestätigung Ihres Termins');
  assert.ok((await page.evaluate(() => window.__inputEvents)) > inputsVorher, 'Übernehmen muss input-Event feuern');
  await page.locator('[data-mk-undo-bar]').waitFor({ state: 'visible' });
  await page.locator('[data-mk-undo-btn]').click();
  assert.ok((await page.locator('#probeText').inputValue()).includes('Erika Musterfrau'));
  assert.equal(await page.locator('#probeBetreff').inputValue(), '', 'Rückgängig muss ursprünglich leeren Betreff wieder leeren');

  // 3b. Sende-Bühne: bleibt bis zur Antwort offen, wechselt den Status, zeigt danach das Häkchen und verschwindet
  antwortVerzoegerung = 1800;
  await page.locator('[data-mk-action="verbessern"]').click();
  await page.locator('#kiVorschauConfirmBtn').click();
  await page.locator('.ki-vd-buehne').waitFor({ state: 'visible' });
  assert.ok((await page.locator('[data-ki-unter]').textContent())?.includes('nicht verschickt'));
  await page.waitForFunction(() => document.querySelector('[data-ki-status]')?.textContent?.includes('verbessert Ihren Text'));
  assert.ok((await page.locator('[data-mk-status]').textContent())?.includes('verbessert Ihren Text'), 'Leiste muss denselben Stand zeigen');
  await page.locator('#kiVorschauModal.ki-vd-fertig').waitFor({ state: 'visible' });
  await page.waitForFunction(() => document.getElementById('kiVorschauModal')?.hidden === true);
  await page.waitForFunction(() => document.activeElement?.getAttribute('data-mk-action') === 'verbessern');
  await page.locator('[data-mk-dismiss]').click();

  // 3c. Escape während des Sendens blendet nur aus; das Ergebnis kommt trotzdem an, ohne Abbruch-Behauptung
  await page.locator('[data-mk-action="verbessern"]').click();
  await page.locator('#kiVorschauConfirmBtn').click();
  await page.locator('.ki-vd-buehne').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('kiVorschauModal')?.hidden === true);
  assert.ok(!(await page.locator('[data-mk-status]').textContent())?.includes('keine Daten'));
  await page.locator('[data-mk-result]').waitFor({ state: 'visible' });
  await page.locator('[data-mk-dismiss]').click();
  antwortVerzoegerung = 0;
  assert.equal(transportCount, 3);

  // 3d. Späte Antwort eines ausgeblendeten Vorgangs darf die Vorschau eines anderen Vorgangs nicht schließen
  const fremd = await page.evaluate(async () => {
    const m = await import('/module/ki-vorschau-dialog.js?v=20261229er1');
    const v = (kennung) => ({ kennung, expiresAt: Date.now() + 60000, nachrichten: [{ role: 'user', content: 'Hallo' }], anbieter: { name: 'KI', modus: 'direkt' }, hinweis: 'Hinweis' });
    const offen = () => document.getElementById('kiVorschauModal').hidden === false;
    const erste = m.zeigeKiVorschauDialog(v('A'));
    document.getElementById('kiVorschauConfirmBtn').click();
    await erste;
    document.getElementById('kiVorschauAusblendenBtn').click();
    const ausgeblendet = !offen();
    const zweite = m.zeigeKiVorschauDialog(v('B'));
    m.zeigeKiVorschauErfolg(document, 'A');
    m.schliesseKiVorschauDialog(document, 'A');
    const nochOffen = offen() && !!document.getElementById('kiVorschauConfirmBtn');
    m.schliesseKiVorschauDialog(document, 'B');
    return { ausgeblendet, nochOffen, zu: !offen(), ergebnis: await zweite };
  });
  assert.deepEqual(fremd, { ausgeblendet: true, nochOffen: true, zu: true, ergebnis: null });

  // 4. Escape-Abbruch in der Vorschau -> 0 neuer Transport
  await page.locator('[data-mk-action="kuerzen"]').click();
  await page.locator('#kiVorschauModal.open').waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('kiVorschauModal')?.hidden === true);
  assert.equal(transportCount, 3, 'Escape darf keinen Transport auslösen');
  assert.ok((await page.locator('[data-mk-status]').textContent())?.includes('keine Daten an den KI-Dienst'));

  // 4b. Tab bleibt im Dialog (sonst erreicht die Tastatur „Senden“ der E-Mail dahinter), Schließen von außen gibt die Knöpfe frei
  await page.locator('[data-mk-action="kuerzen"]').click();
  await page.locator('#kiVorschauModal.open').waitFor({ state: 'visible' });
  for (const taste of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press(taste);
      assert.ok(await page.evaluate(() => document.getElementById('kiVorschauModal')?.contains(document.activeElement)), `${taste} ${i + 1} verlässt den Dialog`);
    }
  }
  await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('[data-modal="kiVorschauModal"]')).click());
  await page.waitForFunction(() => !document.querySelector('[data-mk-action="kuerzen"]')?.hasAttribute('disabled'));

  // 4c. Text geändert, während die KI noch arbeitet: Vorschlag verworfen, Status sagt es, Eingabe bleibt
  const textVorher = await page.locator('#probeText').inputValue();
  const transportVorher = transportCount;
  antwortVerzoegerung = 700;
  await page.locator('[data-mk-action="kuerzen"]').click();
  await page.locator('#kiVorschauModal.open').waitFor({ state: 'visible' });
  await page.locator('#kiVorschauConfirmBtn').click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'kiVorschauAusblendenBtn');
  await page.locator('#kiVorschauAusblendenBtn').click();
  await page.locator('#probeText').fill('Inzwischen anderer Text');
  await page.waitForFunction(() => document.querySelector('[data-mk-status]')?.textContent?.includes('inzwischen geändert'));
  assert.equal(await page.locator('#probeText').inputValue(), 'Inzwischen anderer Text');
  assert.equal(await page.locator('[data-mk-apply]').count(), 0);
  antwortVerzoegerung = 0;
  await page.locator('#probeText').fill(textVorher);
  transportCount = transportVorher;

  // 5. Zusammenfassen: nur Stichpunkte + Kopieren, Textarea bleibt unberührt
  const textVorSum = await page.locator('#probeText').inputValue();
  await page.locator('[data-mk-action="zusammenfassen"]').click();
  await page.locator('#kiVorschauModal.open').waitFor({ state: 'visible' });
  await page.locator('#kiVorschauConfirmBtn').click();
  await page.locator('[data-mk-copy]').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#probeText').inputValue(), textVorSum, 'Zusammenfassen darf Textarea nicht überschreiben');

  // 6. Patienten-/Kontextwechsel verwirft offenes Ergebnis sofort
  await page.evaluate(() => window.__ctrl.refresh('patient:2'));
  await page.waitForFunction(() => document.querySelector('[data-mk-result]')?.hidden === true);

  assert.equal(pageErrors.length, 0, `Seitenfehler: ${pageErrors.join('; ')}`);
  assert.equal(consoleErrors.length, 0, `Konsolenfehler: ${consoleErrors.join('; ')}`);
  assert.equal(foreignRequests.length, 0, `Fremd-Requests: ${foreignRequests.join('; ')}`);
  assert.ok(lastVorschauBody !== null);

  console.log(JSON.stringify({
    ok: true,
    viewports: ['360x780', '390x844', '1440x900'],
    themes: ['light', 'dark'],
    transportCount,
    pageErrors: 0,
    consoleErrors: 0,
    foreignRequests: 0
  }));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
