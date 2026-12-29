/**
 * logo-annahme-probe.mjs — Browserabnahme S7: Logopädie-Verordnung per Barcode und Tabellenimport annehmen.
 * Barcode-Dialog (Ablehnung), Maske nach dem Scan, Import-Fenster; beide Designs, hell und dunkel, 1280 und 390 px.
 * Echtes Dashboard, nur erfundene Daten, kein Netz nach außen. Der Bildleser ist ersetzt (kein PDF417-Erzeuger im
 * Repo): Er gibt den echten parseMuster13Barcode() mit einem erfundenen Barcodetext zurück.
 * Aufruf: node tools/browser-probe/logo-annahme-probe.mjs   (REDESIGN_PORT, Standard 8310; PROBE_BILD=<Ordner> legt Bilder ab)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { API_ANTWORTEN, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { PHYSIO_TEST as T, physioFixtureSource } from './physio-ablauf-fixture.mjs';

process.env.REDESIGN_PORT ||= '8310';
if (process.env.PROBE_BILD) mkdirSync(process.env.PROBE_BILD, { recursive: true });

const antworten = {
  'GET /api/attendance/report': API_ANTWORTEN['/api/attendance/report'],
  'GET /api/billing/statistik': API_ANTWORTEN['/api/billing/statistik']({ szenario: 'leer' }),
  'GET /api/billing/offene-posten': API_ANTWORTEN['/api/billing/offene-posten'],
  'GET /api/ai/_config': { success: true, mode: 'aus', active: false, capabilities: {} },
  'GET /api/ai/_healthstate': { ok: true, active: false, mode: 'aus', capabilities: {} },
  'GET /api/attendance/today': { today: '2026-10-19', record: null, fremd_stempeln: false },
  'GET /api/ausfall-melden/offen': { eintraege: [] },
  'GET /api/ausfall-melden/berechtigung': { erlaubt: false, ziele: [], aktiv: false },
  'GET /api/billing/positions': { positions: [] },
  'GET /api/booking-request/list': { requests: [] },
  'GET /api/entitlements': { mehrere_standorte: false },
  'GET /api/kiosk/pin/status': { pinSet: true, lockedUntil: null },
  'GET /api/mailversand': { verfuegbar: false, einstellung: null },
  'GET /api/mailversand/status': { aktiv: false, quelle: null, absender: null, fehler: null },
  'GET /api/design/entscheidung': { neu: false },
  'POST /api/booking/termin-pruefen': { konflikte: [], vorschlaege: [] },
};


/** Erfundener Barcode einer Logopädie-Verordnung (33 Felder). */
const barcode = (/** @type {Record<number, string>} */ ueber = {}) => {
  const f = ['13', '', '10', 'Beispiel', 'Berta', '19800505', '', '104212505', 'A123456780', '1', '00', '00', '123456789', '987654321',
    '20261016', '3', 'F801', '', 'SP1', 'a', '', 'Einzel 30', '4', 'Einzel 45', '4', 'Gruppentherapie', '2', '', '', '1x woech', '', '0', ''];
  for (const [i, w] of Object.entries(ueber)) f[Number(i)] = w;
  return f.join('\t');
};

const LESER = `import { parseMuster13Barcode } from '/module/rezept-barcode.js?v=20261228za';
export const zaehleBarcode = () => {}; export const liesBlattfoto = async () => null; export const seiteAlsLeinwand = async () => null;
export async function scanneRezeptLokal() { return { ...parseMuster13Barcode(window.__barcode), storage_path: null, ocr_confidence: null }; }`;

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** @param {{ design?: string, theme?: string, breite?: number }} [o] */
async function seite({ design = 'neu', theme = 'hell', breite = 1280 } = {}) {
  const sdk = `${physioFixtureSource(await readFile(new URL('./redesign-fixture.js', import.meta.url), 'utf8'))}
Object.assign(tabellen.profiles[0], { sector: 'logopaedie', business_name: 'Erfundene Logo-Praxis' });
window.__probeSb = () => createClient();`;
  const kontext = await browser.newContext({ viewport: { width: breite, height: breite < 600 ? 844 : 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
  const fehler = /** @type {string[]} */ ([]);
  await kontext.route('**/*', async (route) => {
    const r = route.request(), url = new URL(r.url()), weg = `${r.method()} ${url.pathname}`;
    if (url.origin !== server.basis) { fehler.push(`extern: ${url.origin}`); return route.abort(); }
    if (weg === 'GET /vendor/supabase-js.js') return route.fulfill({ contentType: 'text/javascript', body: sdk });
    if (weg === 'GET /api/config') return route.fulfill({ json: { supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false, designVorschau: true } });
    if (Object.hasOwn(antworten, weg)) return route.fulfill({ json: /** @type {any} */ (antworten)[weg] });
    if (weg.startsWith('GET /api/billing/zuzahlung/soll/')) return route.fulfill({ json: { forderung: 0 } });
    if (url.pathname === '/module/rezept-barcode-scan.js') return route.fulfill({ contentType: 'text/javascript', body: LESER });
    if (url.pathname.startsWith('/api/')) {
      const a = await r.frame().evaluate(([m, p, b]) => /** @type {any} */ (window).__physioTest?.api(m, p, b), [r.method(), url.pathname, r.postData() ? r.postDataJSON() : null]);
      if (!a) { fehler.push(`ohne Antwort: ${weg}`); return route.fulfill({ status: 404, json: {} }); }
      return route.fulfill({ status: a.status, json: a.body });
    }
    return route.continue();
  });
  await kontext.addInitScript(([z, th]) => {
    sessionStorage.setItem('synthetic-physio-ablauf-v1', z);
    localStorage.setItem('im-theme', th);
    Object.assign(window, { __rsDay: '2026-10-19', __rsSzenario: 'voll', __rsRolle: 'owner' });
  }, [JSON.stringify({ bookingServices: [], events: [], errors: [], bookings: [], prescriptions: [], sessions: [] }), theme === 'dunkel' ? 'dark' : 'light']);
  const page = await kontext.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.clock.setFixedTime(new Date('2026-10-19T09:00:00+02:00'));
  await page.goto(`${server.basis}/dashboard.html?design=${design}`);
  await page.locator('#app').waitFor({ state: 'visible', timeout: 20000 });
  await ruhe(page, 300);
  return { page, zu: async () => { assert.deepEqual([...new Set(fehler)], []); await kontext.close(); } };
}

/** @param {any} page @param {string} name */
async function bild(page, name) {
  if (process.env.PROBE_BILD) { await page.waitForTimeout(350); await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`) }); }
}

const CSV = 'Nachname;Vorname;Geburtsdatum;Ausstellungsdatum;LANR;Diagnosegruppe;ICD-10;Frequenz;Unterschrift;Heilmittel;Anzahl;Heilmittel 2;Anzahl 2;Einheiten schon erbracht\n'
  + ['10;16.10.2026;33103;5;33102;5;0', '10;16.10.2026;33103;5;33102;5;0', '12;16.10.2026;33103;5;;;0', '12;15.10.2026;Stimmtherapie;10;;;2'].map((z) => {
    const [lanr, datum, ...rest] = z.split(';');
    return `NACH;VOR;GEB;${datum};${lanr === '10' ? '123456601' : '12'};ST1;R49.0;1x wöchentlich;ja;${rest.join(';')}`;
  }).join('\n') + '\n';

/** Breite: nichts ragt aus dem Fenster, Ziele ab 44 px. @param {any} page @param {string} wurzel @param {string} was @param {string} ziele */
async function passt(page, wurzel, was, ziele) {
  const befund = await page.evaluate(([w, z]) => {
    const el = /** @type {HTMLElement} */ (document.querySelector(w));
    const r = el.getBoundingClientRect();
    return { rechts: r.right - innerWidth, links: r.left, klein: [...el.querySelectorAll(z)].map((k) => k.getBoundingClientRect()).filter((k) => k.height > 0 && k.height < 44).length };
  }, [wurzel, ziele]);
  assert.ok(befund.rechts <= 1 && befund.links >= -1, `${was}: ragt aus dem Fenster ${JSON.stringify(befund)}`);
  assert.equal(befund.klein, 0, `${was}: Ziel unter 44 px`);
}

async function scanne(/** @type {any} */ page, /** @type {string} */ text) {
  await page.evaluate((t) => { /** @type {any} */ (window).__barcode = t; }, text);
  await page.locator('#rxScanFileInput').setInputFiles({ name: 'erfunden.png', mimeType: 'image/png', buffer: Buffer.from('x') });
}

async function ansicht(/** @type {string} */ design, /** @type {string} */ theme, /** @type {number} */ breite) {
  const name = `${design}-${theme}-${breite}`;
  const { page, zu } = await seite({ design, theme, breite });
  assert.ok(await wechsle(page, 'verordnungen'));

  // Fall 04, 26: Ablehnung steht im Dialog, der Dialog bleibt bedienbar.
  await page.evaluate(() => { const m = /** @type {HTMLElement} */ (document.getElementById('rezeptScanModal')); m.hidden = false; });
  await scanne(page, barcode({ 25: '', 26: '', 27: 'Eisbehandlung', 28: '10' }));
  await page.locator('#rxScanError').filter({ hasText: 'kein ergänzendes Heilmittel' }).waitFor();
  assert.equal(await page.locator('#rxScanFileBtn').isVisible(), true);
  await bild(page, `dialog-ablehnung-${name}`);

  // Fall 01, 03, 18: Maske nach dem Scan.
  await scanne(page, barcode());
  await page.locator('#rzHm3').waitFor();
  assert.equal(await page.locator('#rzTherapieBereich').inputValue(), 'stimme');
  assert.equal(await page.locator('#rzIcd').inputValue(), 'F80.1');
  assert.deepEqual(await Promise.all(['#rzHm', '#rzHm2', '#rzHm3', '#rzAnzahl', '#rzAnzahl2', '#rzAnzahl3'].map((s) => page.locator(s).inputValue())), ['Einzel 30', 'Einzel 45', 'Gruppentherapie', '4', '4', '2']);
  assert.equal(await page.locator('#rzHmErg').isVisible(), false);
  const hinweise = (await page.locator('.m13-hm-hinweis:visible').allInnerTexts()).join(' | ');
  assert.match(hinweise, /Behandlungszeit/, `${name}: Gruppe ohne Minuten fragt nach (${hinweise})`);
  await page.locator('#rzHm').scrollIntoViewIfNeeded();
  await bild(page, `maske-nach-scan-${name}`);

  await zu();
  await importFenster(design, theme, breite, name);
  return name;
}

async function importFenster(/** @type {string} */ design, /** @type {string} */ theme, /** @type {number} */ breite, /** @type {string} */ name) {
  const { page, zu } = await seite({ design, theme, breite });
  const marke = /module\/verordnung-import\.js\?v=\w+/.exec(await readFile(new URL('../../dashboard.js', import.meta.url), 'utf8'))?.[0];
  const oeffne = (/** @type {string} */ bereich) => page.evaluate(async ([m, b]) => {
    const { oeffneVerordnungImport } = await import(m);
    oeffneVerordnungImport({ supabase: /** @type {any} */ (window).__probeSb(), ownerId: 'x', apiBasis: '/api', bereich: b, bestehende: () => [{ id: 'p1', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780', krankenkasse_ik: '104212505', krankenkasse: 'AOK' }], showToast: () => {}, nachImport() {} });
  }, [`/${marke}`, bereich]);
  const fenster = '#verordnungImportModal [role="dialog"]';

  await oeffne('praxis');
  assert.equal(await page.locator('[data-pi="datei"]').isDisabled(), true);
  await passt(page, fenster, `Bereichswahl ${name}`, 'select, button');
  await bild(page, `import-bereich-${name}`);
  await page.locator('[data-pi="bereich"]').selectOption('logo');
  assert.match(await page.locator('#viTitel').innerText(), /Logopädie/);

  await oeffne('logopaedie');
  assert.match(await page.locator('#viTitel').innerText(), /Logopädie/);
  await passt(page, fenster, `Schritt 1 ${name}`, '[data-pi="vorlage"], button');
  await bild(page, `import-start-${name}`);
  await page.locator('[data-pi="datei"]').setInputFiles({ name: 'erfunden.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV.replaceAll('NACH;VOR;GEB', 'Muster;Erika;01.02.1950')) });
  await page.locator('[data-pi="weiter"]').waitFor();
  await passt(page, fenster, `Zuordnung ${name}`, 'button');
  await bild(page, `import-zuordnung-${name}`);
  await page.locator('[data-pi="weiter"]').click();
  await page.locator('#verordnungImportModal tbody').waitFor();
  const zeilen = await page.locator('#verordnungImportModal tbody tr').allInnerTexts();
  assert.equal(zeilen.length, 4);
  assert.doesNotMatch(zeilen[0], /✕|⚠ übersprungen/, zeilen[0]);
  assert.match(zeilen[1], /übersprungen/);
  assert.match(zeilen[2], /LANR/);
  assert.match(zeilen[3], /Bereits begonnene/);
  await page.locator('[data-pi="bestaetigt"]').check();
  await passt(page, fenster, `Vorschau ${name}`, 'button');
  assert.ok(await page.locator('#verordnungImportModal tbody').evaluate((t) => { const h = /** @type {HTMLElement} */ (t.closest('table')?.parentElement); return getComputedStyle(h).overflowX === 'auto'; }));
  await bild(page, `import-vorschau-${name}`);
  await zu();
  return name;
}

/** Fall 02, 09: eine Zeile ohne Minuten gilt als Einzel 30 mit Marke, zwei Zeilen kommen beide an. */
async function zeilen() {
  for (const [ueber, erwartet] of /** @type {const} */ ([
    [{ 21: 'Stimmtherapie', 22: '10', 23: '', 24: '', 25: '', 26: '' }, ['Stimmtherapie']],
    [{ 25: '', 26: '' }, ['Einzel 30', 'Einzel 45']],
  ])) {
    const { page, zu } = await seite({});
    assert.ok(await wechsle(page, 'verordnungen'));
    await scanne(page, barcode(ueber));
    await page.locator('#rzHm').waitFor();
    await page.waitForFunction((n) => /** @type {HTMLInputElement} */ (document.getElementById('rzHm'))?.value === n, erwartet[0]);
    if (erwartet.length === 1) {
      const hinweis = (await page.locator('.m13-hm-hinweis:visible').allInnerTexts()).join(' | ');
      assert.match(hinweis, /30 Minuten/, `ohne Minuten (${hinweis})`);
      await bild(page, 'maske-nach-scan-ohne-minuten');
    } else assert.equal(await page.locator('#rzHm2').inputValue(), erwartet[1]);
    await zu();
    ok(`Maske nach Scan mit ${erwartet.length} Zeile(n)`);
  }
}

try {
  await zeilen();
  const kaputt = [];
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) {
    try { ok(await ansicht(design, theme, breite)); } catch (e) { kaputt.push(`${design}-${theme}-${breite}: ${/** @type {any} */ (e).message.slice(0, 700)}`); break; }
  }
  for (const k of kaputt) console.error('FEHLER', k);
  if (kaputt.length) process.exitCode = 1; else console.log(`Alle ${anzahl} Ansichten bestanden.`);
} finally { await browser.close(); await server.stop(); }
