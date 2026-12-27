/**
 * logo-zeilen-probe.mjs — Browserabnahme S3: Logopädie-Verordnung mit mehreren Heilmittelzeilen.
 * Zeilenwahl im Terminfenster, Speichern je Zeile, Halt vor der Behandlung, Maske mit drei Zeilen, Einzelansicht.
 * Beide Designs, hell und dunkel, 1280 und 390 px. Echtes Dashboard, nur erfundene Daten, kein Netz nach außen.
 * Aufruf: node tools/browser-probe/logo-zeilen-probe.mjs   (REDESIGN_PORT, Standard 8291; PROBE_BILD=<Ordner> legt Bilder ab)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { API_ANTWORTEN, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { PHYSIO_TEST as T, physioFixtureSource } from './physio-ablauf-fixture.mjs';
import { LOGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';

process.env.REDESIGN_PORT ||= '8291';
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

const dienste = LOGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000002${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code, duration_minutes: e.duration, price: e.price, employee_services: [],
}));
/** @param {string} x */
const dienst = (x) => String(dienste.find((d) => d.gkv_position_nr === x)?.id);

const TEXT = { X3102: 'Stimm-, Sprech-, Sprach- und Schlucktherapie: Einzel 30 Min', X3103: 'Stimm-, Sprech-, Sprach- und Schlucktherapie: Einzel 45 Min' };
const items = [
  { code: 'X3102', bezeichnung: TEXT.X3102, einheiten: 2, doppelbehandlung: false },
  { code: 'X3103', bezeichnung: TEXT.X3103, einheiten: 3, doppelbehandlung: false },
];
const rx = {
  id: T.prescriptionId, owner_id: T.ownerId, user_id: T.ownerId, patient_id: T.patientId, patient_name: T.patientName,
  therapie_bereich: 'stimme', status: 'confirmed', rezept_typ: 'standard', rezeptart: 'kassen', abrechnung_status: null,
  heilmittel: TEXT.X3102, heilmittel_position: '33102', diagnosegruppe: 'SP5', icd10: 'R47.0', anzahl_einheiten: 5,
  doppelbehandlung: false, hausbesuch: false, frequenz: '1-3x wöchentlich', ausstellungsdatum: '2026-10-16',
  heilmittel_items: items, created_at: '2026-10-16T08:00:00Z',
};
const sitzung = (/** @type {number} */ n, /** @type {number} */ index) => ({
  id: `60000000-0000-4000-8000-00000000000${n}`, prescription_id: rx.id, session_number: n, heilmittel_index: index, status: 'planned', booking_id: null, done_at: null,
});
const sitzungen = [sitzung(1, 0), sitzung(2, 0), sitzung(3, 1), sitzung(4, 1), sitzung(5, 1)];

/** Schreiben im Speicher der Fixture: anlegen, ändern, und die Einbettungen (Termin ↔ Einheit ↔ Verordnung) nachziehen. */
const schreiber = `
window.__schreib = []; window.__probeSb = () => createClient();
const lesen = Abfrage.prototype.lauf;
Abfrage.prototype.lauf = async function () {
  if (!this.schreib) return lesen.call(this);
  await new Promise((f) => setTimeout(f));
  const [art, daten] = this.schreib, t = tabellen[this.tabelle] ||= [];
  const neue = Array.isArray(daten) ? daten : [daten];
  window.__schreib.push({ tabelle: this.tabelle, art, daten: structuredClone(daten ?? null) });
  let raus = [];
  if (art === 'insert' || art === 'upsert') raus = neue.map((z) => { const n = { id: '40000000-0000-4000-8000-0000000000' + (10 + t.length), ...z }; t.push(n); return n; });
  else {
    raus = t.filter((z) => this.filter.length && this.filter.every((f) => f(z)));
    if (art === 'update') raus.forEach((z) => Object.assign(z, daten));
    if (art === 'delete') tabellen[this.tabelle] = t.filter((z) => !raus.includes(z));
  }
  const s = tabellen.prescription_sessions, p = tabellen.prescriptions, b = tabellen.bookings;
  for (const z of s) { const k = b.find((x) => x.id === z.booking_id); z.bookings = k ? { id: k.id, status: k.status, start_time: k.start_time, end_time: k.end_time, user_id: k.user_id } : null; }
  for (const r of p) r.prescription_sessions = s.filter((z) => z.prescription_id === r.id);
  for (const k of b) Object.assign(k, { leads: tabellen.leads[0], services: tabellen.services.find((d) => d.id === k.service_id) || null, booking_leistungen: [], prescription_sessions: s.filter((z) => z.booking_id === k.id).map((z) => ({ ...z, prescriptions: p[0] })) });
  return { data: JSON.parse(JSON.stringify(this.art === 'liste' ? raus : raus[0] || null, (k, v) => (k === 'prescription_sessions' ? undefined : v))), error: null };
};`;

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** @param {{ design?: string, theme?: string, breite?: number }} [o] */
async function seite({ design = 'neu', theme = 'hell', breite = 1280 } = {}) {
  const sdk = `${physioFixtureSource(await readFile(new URL('./redesign-fixture.js', import.meta.url), 'utf8'))}
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
Object.assign(tabellen.profiles[0], { sector: 'logopaedie', business_name: 'Erfundene Logo-Praxis' });
${schreiber}`;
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
  }, [JSON.stringify({ bookingServices: [], events: [], errors: [], bookings: [], prescriptions: [rx], sessions: sitzungen }), theme === 'dunkel' ? 'dark' : 'light']);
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

/** Nichts ragt über den Rand, die Ziele sind mindestens 44 px hoch. @param {any} page @param {string} sel @param {string} was @param {string} [ziele] */
async function passt(page, sel, was, ziele = '') {
  const r = await page.evaluate(([s, z]) => {
    const box = /** @type {Element} */ (document.querySelector(s)), rand = document.documentElement.clientWidth;
    const sichtbar = (/** @type {Element} */ e) => e.getClientRects().length > 0;
    return { doc: document.documentElement.scrollWidth - rand, box: box.scrollWidth - box.clientWidth,
      klein: z ? [...box.querySelectorAll(z)].filter((e) => sichtbar(e) && e.getBoundingClientRect().height < 43.5).map((e) => `${e.id || e.className} ${e.getBoundingClientRect().height}`) : [],
      gefunden: z ? [...box.querySelectorAll(z)].filter(sichtbar).length : 1 };
  }, [sel, ziele]);
  assert.ok(r.doc <= 1 && r.box <= 1 && !r.klein.length && r.gefunden, `${was}: ${JSON.stringify(r)}`);
}

/** Terminfenster öffnen und die Verordnung wählen. @param {any} page @param {string} start */
async function oeffneTermin(page, start) {
  await page.evaluate(() => /** @type {any} */ (document.getElementById('calAddBookingBtn')).click());
  await page.locator('#bkCustomerSearch').fill(T.patientName);
  await page.locator(`#bkCustomerList li[data-id="${T.patientId}"]`).click();
  await page.waitForFunction(() => !(/** @type {any} */ (document.getElementById('bkVerordnungSection')).hidden));
  if (await page.locator('#bkSelectedRxId').inputValue() !== rx.id) await page.locator(`.bk-vero-card[data-rx-id="${rx.id}"]`).click();
  await page.locator('#bkSessionZeilen .bk-zeile').first().waitFor();
  await page.locator('#bkStart').fill(start);
}
const zeile = (/** @type {any} */ page, /** @type {number} */ i) => page.locator(`#bkSessionZeilen .bk-zeile[data-zeile="${i}"]`);
/** @param {any} page @param {{ gewaehlt: number, code: string, minuten: string, einheit: string }} soll */
async function erwarte(page, soll) {
  await page.waitForFunction(([d, m]) => /** @type {any} */ (document.getElementById('bkService')).value === d && /** @type {any} */ (document.getElementById('bkDurationValue')).value === m,
    [dienst(soll.code), soll.minuten]).catch(async () => {
    throw new Error(`erwartet ${JSON.stringify(soll)}, gefunden ${await page.evaluate(() => ['bkService', 'bkDurationValue', 'bkSelectedSessionId'].map((f) => `${f}=${/** @type {any} */ (document.getElementById(f))?.value}`).join(' | '))}`);
  });
  assert.equal(await zeile(page, soll.gewaehlt).getAttribute('aria-pressed'), 'true');
  assert.equal(await page.locator('#bkSessionZeilen [aria-pressed="true"]').count(), 1);
  assert.equal(await page.locator('#bkSelectedSessionId').inputValue(), soll.einheit);
}
const geschrieben = (/** @type {any} */ page) => page.evaluate(() => /** @type {any} */ (window).__schreib.map((/** @type {any} */ s) => ({ was: `${s.tabelle}.${s.art}`, daten: s.daten })));

/** Fall 10–14: Vorgabe, Wechsel in beide Richtungen, Speichern je Zeile, Halt am selben Tag, volle Zeile gesperrt. */
async function terminfenster() {
  const { page, zu } = await seite();
  assert.ok(await wechsle(page, 'calendar'));
  await oeffneTermin(page, '2026-10-20T10:00');
  assert.deepEqual(await page.locator('#bkSessionZeilen .bk-zeile').allInnerTexts().then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim())),
    ['Einzel 30 Min 2 von 2 offen', 'Einzel 45 Min 3 von 3 offen']);
  await erwarte(page, { gewaehlt: 0, code: 'X3102', minuten: '30', einheit: sitzungen[0].id });
  ok('Terminfenster: beide Zeilen mit offenen Terminen, Vorgabe Einzel 30 Min');

  await zeile(page, 1).click();
  await erwarte(page, { gewaehlt: 1, code: 'X3103', minuten: '45', einheit: sitzungen[2].id });
  await page.evaluate((w) => { const s = /** @type {any} */ (document.getElementById('bkService')); s.value = w; s.dispatchEvent(new Event('change', { bubbles: true })); }, dienst('X3102'));
  await erwarte(page, { gewaehlt: 0, code: 'X3102', minuten: '30', einheit: sitzungen[0].id });
  ok('Wechsel der Zeile ändert Leistung und Dauer, Wechsel der Leistung ändert die Zeile');

  for (const [i, tag] of [[0, '20'], [0, '21']]) {
    if (tag !== '20') await oeffneTermin(page, `2026-10-${tag}T10:00`);
    await zeile(page, Number(i)).click();
    await page.locator('#bkSaveBtn').click();
    await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  }
  const nach = await geschrieben(page);
  assert.deepEqual(nach.filter((/** @type {any} */ s) => s.was === 'bookings.insert').map((/** @type {any} */ s) => s.daten.service_id), [dienst('X3102'), dienst('X3102')]);
  const gebunden = await page.evaluate(async () => (await /** @type {any} */ (window).__probeSb().from('prescription_sessions').select('*')).data.filter((/** @type {any} */ s) => s.booking_id).map((/** @type {any} */ s) => s.session_number));
  assert.deepEqual(gebunden, [1, 2]);
  ok('Zwei Termine gespeichert, beide belegen Einheiten der 30-Minuten-Zeile');

  await oeffneTermin(page, '2026-10-22T10:00');
  assert.equal(await zeile(page, 0).isDisabled(), true);
  assert.match(await zeile(page, 0).innerText(), /alle 2 vergeben/);
  await erwarte(page, { gewaehlt: 1, code: 'X3103', minuten: '45', einheit: sitzungen[2].id });
  await bild(page, 'terminfenster-zeile-voll');
  ok('Volle Zeile gesperrt, Vorgabe springt auf Einzel 45 Min');

  // Anderes Heilmittel am selben Tag: Rückfrage vor dem Anlegen, Abbrechen schreibt nichts.
  await page.locator('#bkStart').fill('2026-10-20T14:00');
  const vorher = (await geschrieben(page)).length;
  await page.locator('#bkSaveBtn').click();
  await page.getByText('Schon ein Termin an diesem Tag').waitFor();
  await bild(page, 'rueckfrage-selber-tag');
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).last().click();
  await ruhe(page, 300);
  assert.equal((await geschrieben(page)).length, vorher);
  ok('Zweites Heilmittel am selben Tag: Rückfrage vor dem Anlegen, Abbrechen legt nichts an');

  await page.locator('#bkStart').fill('2026-10-22T10:00');
  await page.locator('#bkSaveBtn').click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  await oeffneTermin(page, '2026-10-22T14:00');
  const davor = (await geschrieben(page)).length;
  await page.locator('#bkSaveBtn').click();
  await page.locator('#bkSaveError').filter({ hasText: 'Für diesen Tag ist schon eine Einheit geplant.' }).waitFor();
  assert.ok(await page.evaluate(() => { const r = /** @type {Element} */ (document.getElementById('bkSaveError')).getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('#bkSaveError'); }), 'Halt-Meldung steht nicht im Blick');
  await ruhe(page, 300);
  assert.equal((await geschrieben(page)).length, davor);
  assert.equal(await page.locator('#bookingModal').isVisible(), true);
  await bild(page, 'halt-selber-tag');
  ok('Gleiche Zeile zweimal am Tag ohne Doppelbehandlung: Halt, es wird kein Termin angelegt');
  await zu();
}

/** Fall 01, 06, 09: Maske mit drei Zeilen, ohne ergänzendes Heilmittel, Hinweise an der Zeile. */
async function maske(/** @type {any} */ page, /** @type {string} */ name) {
  assert.ok(await wechsle(page, 'verordnungen'));
  await page.evaluate(() => /** @type {any} */ (document.getElementById('vordNeueBtn')).click());
  await page.locator('#rzHm').waitFor();
  const pfad = /module\/verordnung-maske\.js\?v=\w+/.exec(await readFile(new URL('../../dashboard.js', import.meta.url), 'utf8'))?.[0].replace(/^/, '/');
  await page.evaluate(async ([v, m]) => { (await import(m)).fuelleMuster13(v, { alsVorlage: false }); }, [{ ...rx, anzahl_einheiten: 10, heilmittel_items: [
    { ...items[0], einheiten: 4, minuten_angenommen: true }, { ...items[1], einheiten: 4 },
    { code: null, bezeichnung: 'Stimm-, Sprech-, Sprach- und Schlucktherapie: Gruppe', einheiten: 2, doppelbehandlung: false }] }, pfad]);
  await page.locator('#rzHm3').waitFor();
  assert.deepEqual(await Promise.all(['#rzHm', '#rzHm2', '#rzHm3'].map((s) => page.locator(s).inputValue().then((/** @type {string} */ w) => /Einzel 30|Einzel 45|Gruppe/.exec(w)?.[0]))), ['Einzel 30', 'Einzel 45', 'Gruppe']);
  assert.equal(await page.locator('#rzHmAddLineWrap').isVisible(), false);
  assert.equal(await page.locator('#rzHmErg').isVisible(), false);
  const hinweise = await page.locator('.m13-hm-hinweis:visible').allInnerTexts();
  assert.equal(hinweise.length, 2);
  assert.match(hinweise[0], /30 Min/); assert.match(hinweise[1], /Gruppe|Zeit/);
  // Zahl der Einheiten je Zeile sichtbar, Zeit in der Überschrift: am Handy ist das Ende des Heilmitteltextes abgeschnitten.
  for (const [feld, wert] of [['#rzAnzahl', '4'], ['#rzAnzahl2', '4'], ['#rzAnzahl3', '2']]) {
    assert.equal(await page.locator(feld).inputValue(), wert);
    assert.ok((await page.locator(feld).boundingBox()).width >= 40, `${name}: ${feld} ist zu schmal`);
  }
  assert.deepEqual(await page.locator('#rzHmTable .m13-cap:visible').allInnerTexts(), ['Heilmittel · Einzel 30 Min', '2. Heilmittel · Einzel 45 Min', '3. Heilmittel · Gruppe']);
  await page.locator('#rzHm').scrollIntoViewIfNeeded();
  await bild(page, `maske-${name}`);
}

/** Zeilenwahl und Maske in jedem Design, Farbschema und jeder Breite. */
async function ansichten() {
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) {
    const name = `${design}-${theme}-${breite}`;
    const { page, zu } = await seite({ design, theme, breite });
    assert.ok(await wechsle(page, 'calendar'));
    await oeffneTermin(page, '2026-10-20T10:00');
    await zeile(page, 1).click();
    await passt(page, '#bkSessionPickerBlock', `Terminfenster ${name}`, '.bk-zeile, .bk-sess-dot');
    await page.locator('#bkSessionZeilen').scrollIntoViewIfNeeded();
    await bild(page, `terminfenster-${name}`);
    await page.keyboard.press('Escape');
    await maske(page, name);
    await zu();
    ok(`${name}: Zeilenwahl ohne Überlauf mit Zielen ab 44 px, Maske mit drei Zeilen ohne ergänzendes Heilmittel`);
  }
}

/** Fall 25: Einzelansicht der Verordnung nennt beide Zeilen. */
async function einzelansicht() {
  for (const breite of [1280, 390]) {
    const { page, zu } = await seite({ breite });
    assert.ok(await wechsle(page, 'verordnungen'));
    await page.getByText(T.patientName, { exact: false }).locator('visible=true').first().click();
    await page.waitForFunction(() => /Einzel 30[\s\S]*Einzel 45/.test(document.body.innerText));
    await ruhe(page, 300);
    await bild(page, `einzelansicht-${breite}`);
    await zu();
    ok(`Einzelansicht ${breite}: beide Heilmittelzeilen stehen da`);
  }
}

try {
  const teile = { terminfenster, ansichten, einzelansicht };
  const wahl = process.argv.slice(2);
  const laeufe = await Promise.allSettled(Object.entries(teile).filter(([n]) => !wahl.length || wahl.includes(n)).map(([, f]) => f()));
  const kaputt = laeufe.filter((l) => l.status === 'rejected');
  for (const k of kaputt) console.error('FEHLER', /** @type {any} */ (k).reason?.stack?.slice(0, 1200));
  if (kaputt.length) process.exitCode = 1; else console.log(`Alle ${anzahl} Prüfungen bestanden.`);
} finally { await browser.close(); await server.stop(); }
