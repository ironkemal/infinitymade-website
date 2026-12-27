/**
 * s11-logo-menue-probe.mjs — Browserabnahme S11: jede Menüseite einer Logopädie-Praxis als Inhabung und als
 * Mitarbeitende, beide Designs, hell und dunkel, 390 px; meldet Physio-/Podo-Begriffe. Nur erfundene Daten.
 * Aufruf: node tools/browser-probe/s11-logo-menue-probe.mjs   (REDESIGN_PORT, Standard 8311; PROBE_BILD=<Ordner>)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { API_ANTWORTEN, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';

process.env.REDESIGN_PORT ||= '8311';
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


const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** @param {{ design?: string, theme?: string, breite?: number }} [o] */
async function seite({ design = 'neu', theme = 'hell', breite = 390, rolle = 'owner' } = {}) {
  const sdk = `${await readFile(new URL('./redesign-fixture.js', import.meta.url), 'utf8')}
tabellen.profiles.forEach((p) => Object.assign(p, { sector: 'logopaedie' })); tabellen.profiles[0].business_name = 'Erfundene Logo-Praxis';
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
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({ status: 404, json: {} });
    }
    return route.continue();
  });
  await kontext.addInitScript(([z, th, ro]) => {
    sessionStorage.setItem('synthetic-physio-ablauf-v1', z);
    localStorage.setItem('im-theme', th);
    Object.assign(window, { __rsDay: '2026-10-19', __rsSzenario: 'voll', __rsRolle: ro });
  }, [JSON.stringify({ bookingServices: [], events: [], errors: [], bookings: [], prescriptions: [], sessions: [] }), theme === 'dunkel' ? 'dark' : 'light', rolle]);
  const page = await kontext.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.clock.setFixedTime(new Date('2026-10-19T09:00:00+02:00'));
  await page.goto(`${server.basis}/dashboard.html?design=${design}`);
  await page.locator('#app').waitFor({ state: 'visible', timeout: 20000 });
  await ruhe(page, 300);
  return { page, zu: async () => { if (fehler.length) console.log('Seitenfehler:', [...new Set(fehler)].join(' | ')); await kontext.close(); } };
}


const VERBOTEN = /Anatomiekarten|Zygote|\bROM\b|\bMFT\b|Neutral-Null|Fußpflege|\bHST\b|Krankengymnastik|Manuelle Therapie|\bWS2\b|\bEX3\b|X9922|X9950|X9951|Fußbefund|Physiotherap|Massage|Fango|Lumbago|Podolog/gi;

/** @param {any} page @param {string} name */
async function bild(page, name) {
  if (process.env.PROBE_BILD) { await page.waitForTimeout(250); await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), fullPage: false }); }
}
/** Sichtbarer Text samt Platzhaltern. @param {any} page @param {string} wurzel @param {string} wo */
async function pruefe(page, wurzel, wo) {
  const text = await page.evaluate((w) => {
    const el = /** @type {HTMLElement|null} */ (document.querySelector(w));
    if (!el) return '';
    return `${el.innerText} ${[...el.querySelectorAll('[placeholder]')].filter((e) => /** @type {HTMLElement} */ (e).offsetParent).map((e) => e.getAttribute('placeholder')).join(' ')}`;
  }, wurzel);
  const treffer = [...new Set(text.match(VERBOTEN) || [])];
  for (const z of text.split(/\n/)) if (z.match(VERBOTEN)) zeilenFunde.add(`${wo.split(' ')[1]}: ${z.trim().slice(0, 90)}`);
  if (treffer.length) funde.add(`${wo}: ${treffer.join(', ')}`);
  return text;
}
const funde = new Set();
const zeilenFunde = new Set();

for (const rolle of ['owner', 'employee']) for (const [design, theme] of (process.env.PROBE_KURZ ? [['neu', 'hell']] : [['neu', 'hell'], ['neu', 'dunkel'], ['alt', 'hell'], ['alt', 'dunkel']])) {
  const name = `${rolle}-${design}-${theme}-390`;
  const { page, zu } = await seite({ design, theme, rolle });
  const ids = await page.evaluate(() => [...new Set([...document.querySelectorAll('[data-panel]')].map((e) => e.getAttribute('data-panel')))].filter(Boolean));
  assert.ok(!ids.includes('beispielmodus'), `${name}: Anatomiekarten im Menü`);
  await pruefe(page, '#sidebar', `${name} Menü`);
  const offen = [];
  for (const id of ids) {
    if (!await wechsle(page, String(id))) continue;
    offen.push(id);
    await pruefe(page, `#panel-${id}`, `${name} ${id}`);
    await bild(page, `menue-${id}-${name}`);
  }
  console.log(`ok   ${name}: ${offen.length} Seiten (${offen.join(' ')})`);

  if (rolle === 'owner' && await wechsle(page, 'services')) {
    const neu = page.locator('#panelServicesNeuBtn:visible, #pxSrvNeuBtn:visible').first();
    if (await neu.count()) {
      await neu.click(); await ruhe(page, 500);
      await pruefe(page, 'body', `${name} Leistung neu`);
      const optionen = await page.locator('#srvGkvPosition option').allInnerTexts();
      assert.ok(!optionen.some((o) => /^X\d/.test(o)), `${name}: Physio-Positionen sichtbar`);
      await bild(page, `leistung-neu-${name}`);
    } else console.log('     kein Knopf „Neue Leistung“ gefunden');
  }
  if (await wechsle(page, 'notizen')) {
    const zeile = page.locator('#panel-notizen [data-ga-id]:visible').first();
    if (await zeile.count()) {
      await zeile.click(); await ruhe(page, 900);
      const akte = await page.evaluate(() => [...document.querySelectorAll('.pd-tab')].filter((t) => /** @type {HTMLElement} */ (t).offsetParent).map((t) => t.getAttribute('data-tab')));
      console.log(`     Notizen -> Akte-Reiter: ${akte.join(' ')}`);
      assert.ok(akte.length, `${name}: Person in „Notizen“ öffnet die Akte nicht`);
      await bild(page, `notizen-person-${name}`);
    } else console.log('     Notizen: keine Person in der Liste');
  }
  await zu();
}
// Leistungsformular gibt es nur am großen Bildschirm: keine Physio-Positionen, Privat ohne Kassenfeld.
for (const theme of ['hell', 'dunkel']) {
  const { page, zu } = await seite({ theme, breite: 1280 });
  assert.ok(await wechsle(page, 'services'));
  await page.locator('#panelServicesNeuBtn:visible, #pxSrvNeuBtn:visible').first().click();
  await ruhe(page, 500);
  await pruefe(page, '#srvFormTitle', `1280-${theme} Leistung`);
  const optionen = await page.locator('#srvGkvPosition option').allInnerTexts();
  assert.ok(!optionen.some((o) => /^X\d/.test(o)), 'Physio-Positionen sichtbar');
  assert.doesNotMatch(await page.locator('#srvTitle').getAttribute('placeholder') || '', /Fußpflege/);
  await bild(page, `leistung-kasse-${theme}-1280`);
  // Die Zeile „Abrechnungsart“ erscheint nur, wenn die Spalte da ist; die Fixture hat sie nicht.
  await page.evaluate(() => { /** @type {HTMLElement} */ (document.getElementById('srvKostentraegerRow')).hidden = false; });
  await page.locator('#srvKostentraegerTyp').selectOption('privat');
  assert.equal(await page.locator('#srvGkvRow').isVisible(), false);
  await bild(page, `leistung-privat-${theme}-1280`);
  console.log(`ok   Leistungsformular ${theme} 1280`);
  await zu();
}
console.log([...funde].join('\n') || 'keine verbotenen Begriffe');
console.log("Zeilen:", [...zeilenFunde].join(" | "));
await browser.close();
await server.stop?.(); server.close?.();
process.exit(0);
