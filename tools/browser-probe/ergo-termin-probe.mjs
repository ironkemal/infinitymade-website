/**
 * Ergotherapie in der Terminmaske mit dem echten Dashboard und erfundenen Werten (E6a):
 * Dauer-Vorschlag beim Einzeltermin, in der Serie und beim Ziehen einer offenen Sitzung, Ort des Hausbesuchs.
 * Aufruf: node tools/browser-probe/ergo-termin-probe.mjs   (eigener Port 8194, PROBE_BILD=<Ordner> für Bilder)
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { API_ANTWORTEN, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';
import { PHYSIO_TEST as T, physioFixtureSource } from './physio-ablauf-fixture.mjs';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';

const UHR = '2026-10-19T09:00:00+02:00';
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
};

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: e.code === 'X4102' ? T.serviceId : `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code, duration_minutes: e.duration, price: e.price, employee_services: [],
}));
const id = (/** @type {string} */ x) => dienste.find(d => d.gkv_position_nr === x)?.id;

const rx = {
  id: T.prescriptionId, owner_id: T.ownerId, user_id: T.ownerId, patient_id: T.patientId, patient_name: T.patientName,
  therapie_bereich: 'ergo', status: 'confirmed', rezept_typ: 'standard', rezeptart: 'kassen', abrechnung_status: null,
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', heilmittel_position: '54102',
  diagnosegruppe: 'EN1', icd10: 'G35.9', anzahl_einheiten: 12, doppelbehandlung: true, hausbesuch: false,
  frequenz: '1x pro Woche', ausstellungsdatum: '2026-10-16', heilmittel_items: null, created_at: '2026-10-16T08:00:00Z',
};
const sitzung = (/** @type {number} */ n, /** @type {string|null} */ booking = null) => ({
  id: `60000000-0000-4000-8000-00000000000${n}`, prescription_id: rx.id, session_number: n, heilmittel_index: 0, status: 'planned', booking_id: booking,
});
const termin = {
  id: '40000000-0000-4000-8000-000000000001', user_id: T.ownerId, owner_id: T.ownerId, service_id: T.serviceId, lead_id: T.patientId,
  business_id: T.businessId, start_time: '2026-10-19T08:00:00.000Z', end_time: '2026-10-19T09:30:00.000Z', status: 'confirmed',
  hausbesuch: false, customer_name: T.patientName, created_at: '2026-10-16T08:00:00Z',
};

const fehler = /** @type {string[]} */ ([]), beobachtet = /** @type {{ fehler: string[] }[]} */ ([]);
process.env.REDESIGN_PORT = '8194';
const server = await starteServer();
const browser = await starteBrowser();

/** @param {any} zustand  Anfangszustand der Attrappe */
async function seite(zustand) {
  const sdk = physioFixtureSource(await readFile(new URL('./redesign-fixture.js', import.meta.url), 'utf8'))
    + `\ntabellen.services = ${JSON.stringify(dienste)}.map(d => ({ ...tabellen.services[0], ...d }));\ntabellen.profiles[0].sector = 'ergotherapie';\ntabellen.profiles[0].business_name = 'Erfundene Ergo-Praxis';`;
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
  await context.route('**/*', async route => {
    const r = route.request();
    const url = new URL(r.url());
    const weg = `${r.method()} ${url.pathname}`;
    if (url.origin !== server.basis) { fehler.push(`extern: ${url.origin}`); return route.abort(); }
    if (weg === 'GET /vendor/supabase-js.js') return route.fulfill({ contentType: 'text/javascript', body: sdk });
    if (weg === 'GET /api/config') return route.fulfill({ json: { supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false } });
    if (Object.hasOwn(antworten, weg)) return route.fulfill({ json: /** @type {any} */ (antworten)[weg] });
    if (weg.startsWith('GET /api/billing/zuzahlung/soll/')) return route.fulfill({ json: { forderung: 0 } });
    if (url.pathname.startsWith('/api/')) {
      const a = await r.frame().evaluate(([m, p, b]) => /** @type {any} */ (window).__physioTest?.api(m, p, b), [r.method(), url.pathname, r.postData() ? r.postDataJSON() : null]);
      if (!a) { fehler.push(`ohne Antwort: ${weg}`); return route.fulfill({ status: 404, json: {} }); }
      return route.fulfill({ status: a.status, json: a.body });
    }
    return route.continue();
  });
  await context.addInitScript(([z]) => {
    if (!sessionStorage.getItem('synthetic-physio-ablauf-v1')) sessionStorage.setItem('synthetic-physio-ablauf-v1', z);
    Object.assign(window, { __rsDay: '2026-10-19', __rsSzenario: 'voll', __rsRolle: 'owner' });
  }, [JSON.stringify({ bookingServices: [], events: [], errors: [], bookings: [], ...zustand })]);
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  beobachtet.push(konsoleBeobachten(page));
  await page.clock.setFixedTime(new Date(UHR));
  await page.goto(`${server.basis}/dashboard.html?design=alt`);
  await page.locator('#app').waitFor({ state: 'visible', timeout: 20000 });
  return page;
}
/** @param {any} page @param {string} name */
const bild = async (page, name) => { if (process.env.PROBE_BILD) await page.screenshot({ path: `${process.env.PROBE_BILD}/${name}.png` }); };
/** @param {any} page @param {string} minuten @param {RegExp} hinweis */
async function erwarteDauer(page, minuten, hinweis) {
  await page.locator('#bkDurationHinweis').filter({ hasText: hinweis }).waitFor().catch(async () => {
    const stand = await page.evaluate(() => ['bkService', 'bkDurationValue', 'bkSelectedRxId'].map(f => `${f}=${/** @type {any} */ (document.getElementById(f))?.value}`)
      .concat(['bkDurationHinweis', 'bkServiceAusVerordnung', 'bkSessionPickInfo'].map(f => `${f}=${document.getElementById(f)?.textContent}`)).join(' | '));
    throw new Error(`Dauer-Hinweis ${hinweis} fehlt: ${stand}`);
  });
  assert.equal(await page.locator('#bkDurationValue').inputValue(), minuten);
}

async function einzelUndSerie() {
  const page = await seite({ prescriptions: [rx], sessions: [1, 2, 3, 4, 5, 6].map(n => sitzung(n)) });
  assert.ok(await wechsle(page, 'calendar'));
  await page.locator('#calAddBookingBtn').click();
  await page.locator('#bkCustomerSearch').fill(T.patientName);
  await page.locator(`#bkCustomerList li[data-id="${T.patientId}"]`).click();
  await page.waitForFunction(() => !(/** @type {any} */ (document.getElementById('bkVerordnungSection')).hidden));
  if (await page.locator('#bkSelectedRxId').inputValue() !== rx.id) await page.locator(`.bk-vero-card[data-rx-id="${rx.id}"]`).click();
  await erwarteDauer(page, '90', /Doppelbehandlung: 2 × 45 Min\. laut Vertrag/);
  await bild(page, 'einzeltermin-doppel');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#bkDurationHinweis').scrollIntoViewIfNeeded();
  await bild(page, 'einzeltermin-doppel-390');
  await page.setViewportSize({ width: 1440, height: 1000 });
  const waehle = (/** @type {string} */ x) => page.evaluate(([wert]) => {
    const s = /** @type {HTMLSelectElement} */ (document.getElementById('bkService'));
    s.value = String(wert); s.dispatchEvent(new Event('change', { bubbles: true }));
  }, [id(x)]);
  await waehle('X4105'); await erwarteDauer(page, '75', /^Regelzeit laut Vertrag$/);
  await waehle('X4107'); await erwarteDauer(page, '120', /^Regelzeit laut Vertrag$/);
  await waehle('X4002'); await erwarteDauer(page, '', /keine feste Zeit/);
  await waehle('X4102'); await erwarteDauer(page, '90', /Doppelbehandlung/);
  console.log('OK Einzeltermin: 90 (Doppel), 75, 120, Analyse leer');

  await page.locator('#bkStart').fill('2026-10-20T10:00');
  await page.locator('#bookingModal details.bk-mehr:not([open]) summary').click();
  await page.locator('#bkSeriesToggle').check();
  await page.locator('#bkSeriesRecurrence').selectOption('1x pro Woche');
  await page.locator('#bkAnzahl').fill('6');
  await page.locator('#bkSaveBtn').click();
  await page.getByRole('button', { name: 'Auswahl übernehmen', exact: true }).click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  const { bookings } = await page.evaluate(() => /** @type {any} */ (window).__physioTest.snapshot());
  assert.deepEqual(bookings.map((/** @type {any} */ b) => (Date.parse(b.end_time) - Date.parse(b.start_time)) / 60000), [90, 90, 90, 90, 90, 90]);
  console.log('OK Serie: sechs Termine zu je 90 Minuten');
  await page.context().close();
}

async function folgetermin() {
  const page = await seite({ prescriptions: [rx], bookings: [termin], sessions: [sitzung(1, termin.id), sitzung(2), sitzung(3)],
    bookingServices: [{ booking_id: termin.id, service_id: T.serviceId, owner_id: T.ownerId, anzahl: 1, sort_order: 0 }] });
  assert.ok(await wechsle(page, 'calendar'));
  await page.locator('.cal-view-btn[data-view="day"]').click();
  await page.locator('#dvColsWrap .dv-booking-block').first().click();
  await page.locator('#bkRxSitzungTabs').getByRole('tab', { name: /Unvergebene/ }).click();
  const karte = page.locator('#bkRxUnvergebeneList .rx-unv-item').first();
  await karte.waitFor();
  // Ziehen: dieselben Ereignisse, die der Browser auslöst; das Ziel ist ein freies Feld im Kalender.
  await page.evaluate(() => {
    const daten = new DataTransfer();
    const von = /** @type {Element} */ (document.querySelector('#bkRxUnvergebeneList .rx-unv-item'));
    von.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: daten }));
    const ziele = [...document.querySelectorAll('#dvColsWrap [data-time], #dvColsWrap [data-hour], #dvColsWrap .dv-col')];
    const ziel = ziele[Math.min(ziele.length - 1, 20)];
    const r = ziel.getBoundingClientRect();
    ziel.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: daten, clientX: r.left + 5, clientY: r.top + 5 }));
  });
  await page.locator('#bookingModalTitle').filter({ hasText: 'Folgetermin erstellen' }).waitFor();
  await erwarteDauer(page, '90', /Doppelbehandlung: 2 × 45 Min\./);
  assert.equal(await page.locator('#bkService').inputValue(), T.serviceId);
  await bild(page, 'folgetermin-doppel');
  console.log('OK Folgetermin aus offener Sitzung: 90 Minuten');
  await page.context().close();
}

async function hausbesuchOrt() {
  const page = await seite({ prescriptions: [], sessions: [] });
  assert.ok(await wechsle(page, 'verordnungen'));
  await page.locator('#vordNeueBtn').click();
  await page.locator('#rzHm').waitFor();
  const maske = /module\/verordnung-maske\.js\?v=\w+/.exec(await readFile(new URL('../../dashboard.js', import.meta.url), 'utf8'))?.[0].replace(/^/, '/');
  const stand = await page.evaluate(async (/** @type {any} */ [v, maske]) => {
    const { fuelleMuster13 } = await import(String(maske));
    fuelleMuster13(v, { alsVorlage: false });
    const s = /** @type {HTMLSelectElement} */ (document.getElementById('rzHbOrt'));
    const offen = s.selectedOptions[0].textContent;
    fuelleMuster13({ ...v, hausbesuch_ort: 'soziale_einrichtung' }, { alsVorlage: false });
    const heim = s.value;
    fuelleMuster13({ ...v, therapie_bereich: 'physio' }, { alsVorlage: false });
    const physio = s.selectedOptions[0].textContent, eintraege = s.options.length;
    fuelleMuster13(v, { alsVorlage: false });
    return { offen, heim, physio, eintraege };
  }, [{ ...rx, hausbesuch: true, hausbesuch_ort: null }, maske]);
  assert.deepEqual(stand, { offen: 'Ort wählen …', heim: 'soziale_einrichtung', physio: 'Wohnung', eintraege: 3 });
  await page.locator('#rzHbOrt').scrollIntoViewIfNeeded();
  await bild(page, 'maske-ort');
  console.log('OK Hausbesuch ohne Ort: Ergo „Ort wählen …“, Physio unverändert „Wohnung“');
  await page.context().close();
}

try {
  const laeufe = await Promise.allSettled([einzelUndSerie(), folgetermin(), hausbesuchOrt()]);
  const kaputt = laeufe.filter(l => l.status === 'rejected');
  for (const k of kaputt) console.error('FEHLER', /** @type {any} */ (k).reason?.message);
  fehler.push(...beobachtet.flatMap((b) => b.fehler));
  if (fehler.length) console.error('Seitenfehler:', [...new Set(fehler)].join('\n'));
  assert.equal(kaputt.length + fehler.length, 0);
  console.log('Alle Prüfungen bestanden.');
} finally { await browser.close(); await server.stop(); }
