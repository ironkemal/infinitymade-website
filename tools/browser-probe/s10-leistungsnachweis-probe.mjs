/**
 * s10-leistungsnachweis-probe.mjs — Browserabnahme S10: Leistungsnachweis aus dem echten Dashboard.
 * Klickt Druckmenü (Akte) und Knopf (Verordnungsdetail), gibt das echte Blatt als PDF aus und zählt die Seiten.
 * Nur erfundene Daten, kein Netz nach außen.
 * Aufruf: node tools/browser-probe/s10-leistungsnachweis-probe.mjs   (REDESIGN_PORT, Standard 8320; PROBE_BILD=<Ordner> legt PDFs und Bilder ab)
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { API_ANTWORTEN, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { PHYSIO_TEST as T, physioFixtureSource } from './physio-ablauf-fixture.mjs';

process.env.REDESIGN_PORT ||= '8320';
const ORDNER = process.env.PROBE_BILD;
if (ORDNER) mkdirSync(ORDNER, { recursive: true });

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

const MITARBEITERIN = '10000000-0000-4000-8000-000000000002';
const TEXT = 'Stimm-, Sprech-, Sprach- und Schlucktherapie: Einzel 45 Min';
const zahl = (/** @type {number} */ n) => String(n).padStart(2, '0');

/** Verordnung mit `menge` Einheiten und `erbracht` Terminen (Di/Fr ab 01.09.2026). */
function fall({ menge = 20, erbracht = 12, doppelt = false }) {
  const rx = {
    id: T.prescriptionId, owner_id: T.ownerId, user_id: T.ownerId, patient_id: T.patientId, patient_name: T.patientName,
    therapie_bereich: 'stimme', status: 'confirmed', rezept_typ: 'standard', rezeptart: 'kassen', abrechnung_status: null,
    heilmittel: TEXT, heilmittel_position: '33103', diagnosegruppe: 'SP1', icd10: 'R47.0', anzahl_einheiten: menge,
    doppelbehandlung: doppelt, hausbesuch: false, frequenz: '2x wöchentlich', ausstellungsdatum: '2026-08-28',
    heilmittel_items: [], verordnungsnummer: 4, created_at: '2026-08-28T08:00:00Z',
  };
  const tage = Array.from({ length: erbracht }, (_, i) => `2026-${i < 8 ? '09' : '10'}-${zahl(i < 8 ? 1 + i * 3 : 1 + (i - 8))}`);
  const bookings = tage.map((tag, i) => ({ id: `40000000-0000-4000-8000-0000000001${zahl(i)}`, owner_id: T.ownerId, lead_id: T.patientId,
    user_id: i % 2 ? MITARBEITERIN : T.ownerId, service_id: T.serviceId, status: 'confirmed', no_show: false, hausbesuch: i === 1,
    start_time: `${tag}T08:00:00Z`, end_time: `${tag}T08:45:00Z` }));
  const sessions = bookings.map((b, i) => ({ id: `60000000-0000-4000-8000-0000000001${zahl(i)}`, prescription_id: rx.id,
    session_number: i + 1, heilmittel_index: 0, status: 'done', booking_id: b.id, done_at: b.start_time, notes: 'GEHEIMNOTIZ' }));
  return { bookingServices: [], events: [], errors: [], bookings, prescriptions: [rx], sessions };
}

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** @param {any} daten @param {{ design?: string, theme?: string, breite?: number, geburt?: string | null, kaputt?: string }} [o] */
async function seite(daten, { design = 'neu', theme = 'hell', breite = 1280, geburt = '2020-05-04', kaputt = '' } = {}) {
  const sdk = `${physioFixtureSource(await readFile(new URL('./redesign-fixture.js', import.meta.url), 'utf8'))}
Object.assign(tabellen.profiles[0], { sector: 'logopaedie', business_name: 'Erfundene Logo-Praxis', owner_first_name: 'Olga', owner_last_name: 'Inhaber',
  street: 'Musterweg', house_number: '1', plz: '53721', city: 'Siegburg', ik_number: '123456789' });
tabellen.profiles.push({ id: '${MITARBEITERIN}', owner_id: '${T.ownerId}', role: 'employee', business_name: 'Berta Beispiel', is_active: true });
tabellen.leads[0].geburtsdatum = ${JSON.stringify(geburt)};
if (${JSON.stringify(kaputt)}) {
  const lauf = Abfrage.prototype.lauf;
  Abfrage.prototype.lauf = async function () {
    return this.tabelle === ${JSON.stringify(kaputt)} && window.__kaputt ? { data: null, error: { message: 'Netz weg' } } : lauf.call(this);
  };
}`;
  const kontext = await browser.newContext({ viewport: { width: breite, height: breite < 600 ? 844 : 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
  const fehler = /** @type {string[]} */ ([]);
  await kontext.route('**/*', async (route) => {
    const r = route.request(), url = new URL(r.url()), weg = `${r.method()} ${url.pathname}`;
    if (url.origin !== server.basis) { fehler.push(`extern: ${url.origin}`); return route.abort(); }
    if (weg === 'GET /vendor/supabase-js.js') return route.fulfill({ contentType: 'text/javascript', body: sdk });
    if (weg === 'GET /api/config') return route.fulfill({ json: { supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false, designVorschau: true } });
    if (Object.hasOwn(antworten, weg)) return route.fulfill({ json: /** @type {any} */ (antworten)[weg] });
    if (weg.startsWith('GET /api/billing/zuzahlung/soll/')) return route.fulfill({ json: { forderung: 0 } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
    return route.continue();
  });
  await kontext.addInitScript(([z, th]) => {
    sessionStorage.setItem('synthetic-physio-ablauf-v1', z);
    localStorage.setItem('im-theme', th);
    Object.assign(window, { __rsDay: '2026-10-19', __rsSzenario: 'voll', __rsRolle: 'owner' });
  }, [JSON.stringify(daten), theme === 'dunkel' ? 'dark' : 'light']);
  const page = await kontext.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', (e) => fehler.push(e.message));
  await page.clock.setFixedTime(new Date('2026-10-19T09:00:00+02:00'));
  await page.goto(`${server.basis}/dashboard.html?design=${design}`);
  await page.locator('#app').waitFor({ state: 'visible', timeout: 20000 });
  await ruhe(page, 300);
  return { page, kontext, zu: async () => { assert.deepEqual([...new Set(fehler)], []); await kontext.close(); } };
}

async function bild(/** @type {any} */ page, /** @type {string} */ name) {
  if (ORDNER) { await page.waitForTimeout(350); await page.screenshot({ path: join(ORDNER, `${name}.png`) }); }
}

/** Akte → Verordnungen → „Drucken ▾“. */
async function oeffneMenue(/** @type {any} */ page) {
  await page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), T.patientId);
  await page.locator('.pd-tab[data-tab="rezepte"]').click();
  await page.locator('#patientDetailModal .rx-drucken-toggle:visible').first().click();
  const eintrag = page.locator('#patientDetailModal .rx-drucken-item[data-type="leistungsnachweis"]:visible').first();
  await eintrag.waitFor();
  return eintrag;
}

/** Verordnungsseite → Verordnung aufschlagen → Knopf im Detail. */
async function oeffneKnopf(/** @type {any} */ page) {
  assert.ok(await wechsle(page, 'verordnungen'));
  await page.getByText(T.patientName, { exact: false }).locator('visible=true').first().click();
  const voll = page.locator('#vordKurz [data-ga-akt="oeffnen"]:visible');
  await Promise.race([voll.first().waitFor(), page.locator('[data-leistungsnachweis]:visible').waitFor()]).catch(() => {});
  if (await voll.count()) await voll.first().click();
  const knopf = page.locator('[data-leistungsnachweis]:visible');
  await knopf.waitFor();
  return knopf;
}

/** Klick → Druckfenster. */
async function blatt(/** @type {any} */ page, /** @type {any} */ ausloeser) {
  const [fenster] = await Promise.all([page.waitForEvent('popup'), ausloeser.click()]);
  await fenster.locator('tbody tr').first().waitFor();
  return fenster;
}

/** PDF des Blatts; liefert den Text je Seite. */
async function pdf(/** @type {any} */ fenster, /** @type {string} */ name) {
  const roh = await fenster.pdf({ preferCSSPageSize: true, printBackground: true });
  if (ORDNER) writeFileSync(join(ORDNER, `${name}.pdf`), roh);
  const doc = await getDocument({ data: new Uint8Array(roh), verbosity: 0 }).promise;
  const seiten = [];
  for (let n = 1; n <= doc.numPages; n++) seiten.push((await (await doc.getPage(n)).getTextContent()).items.map((/** @type {any} */ i) => i.str).join(' '));
  return seiten;
}

/** Fall 02, 03, 04, 07, 15: Seitenzahl und Inhalt am echten Blatt, über das Druckmenü der Akte. */
async function blaetter() {
  const faelle = [
    { name: '20-einheiten-kind-unter-7', daten: fall({}), geburt: '2020-05-04', zeilen: 20, seiten: 1 },
    { name: '20-zeilen-doppel-ohne-geburtsdatum', daten: fall({ doppelt: true, erbracht: 6 }), geburt: null, zeilen: 20, seiten: 1 },
    { name: '20-zeilen-doppel-erwachsen', daten: fall({ doppelt: true, erbracht: 6 }), geburt: '1980-02-02', zeilen: 20, seiten: 1 },
    // Nur der Fußtext rutscht auf Seite 2: Auch dort muss stehen, zu wem er gehört.
    { name: '23-einheiten-fusstext-umbruch', daten: fall({ menge: 23 }), geburt: '1980-02-02', zeilen: 23, seiten: 2 },
    { name: '40-zeilen-doppel', daten: fall({ menge: 40, doppelt: true, erbracht: 12 }), geburt: '2020-05-04', zeilen: 40, seiten: 2 },
  ];
  for (const f of faelle) {
    const { page, zu } = await seite(f.daten, { geburt: f.geburt });
    const fenster = await blatt(page, await oeffneMenue(page));
    assert.equal(await fenster.locator('tbody tr:not(.unten)').count(), f.zeilen, f.name);
    assert.equal(await fenster.locator('tbody tr.unten').count(), 1, `${f.name}: Fußtext`);
    const seiten = await pdf(fenster, f.name);
    assert.equal(seiten.length, f.seiten, `${f.name}: ${seiten.length} Seiten`);
    for (const s of seiten) assert.match(s, /Leistungsnachweis Logopädie[\s\S]*Toni Physio-Test[\s\S]*Unterschrift/, `${f.name}: Kopf fehlt`);
    const alles = seiten.join(' ');
    assert.match(alles, /Abbruch \(Datum, Grund\)/);
    assert.match(alles, /Die Praxis unterschreibt nie selbst/);
    assert.doesNotMatch(alles, /GEHEIMNOTIZ/);
    assert.match(alles, /01\.09\.2026/);
    assert.match(alles, /\bOI\b[\s\S]*\bBB\b/);
    if (ORDNER) {
      await fenster.setViewportSize({ width: 794, height: 1123 });
      await fenster.emulateMedia({ media: 'print' });
      await fenster.screenshot({ path: join(ORDNER, `${f.name}.png`), fullPage: true });
    }
    await zu();
    ok(`${f.name}: ${f.zeilen} Zeilen auf ${f.seiten} Seite(n), Kopf je Seite, kein Notiztext`);
  }
}

/** Fall 39, 40: Menüeintrag und Knopf in jedem Design, Farbschema und jeder Breite. */
async function ansichten() {
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) {
    const name = `${design}-${theme}-${breite}`;
    for (const [art, oeffne] of /** @type {const} */ ([['menue', oeffneMenue], ['knopf', oeffneKnopf]])) {
      const { page, zu } = await seite(fall({}), { design, theme, breite });
      const ziel = await oeffne(page);
      await ziel.scrollIntoViewIfNeeded();
      const k = await ziel.boundingBox();
      assert.ok(k.height >= 43.5, `${name} ${art}: Ziel ${k.height}px`);
      assert.ok(k.x >= 0 && k.x + k.width <= breite + 1, `${name} ${art}: ragt über den Rand ${JSON.stringify(k)}`);
      await bild(page, `${art}-${name}`);
      const fenster = await blatt(page, ziel);
      assert.equal(await fenster.locator('tbody tr:not(.unten)').count(), 20);
      await zu();
    }
    ok(`${name}: Menüeintrag und Knopf sichtbar, ab 44 px, beide drucken`);
  }
}

/** Fall 33: Ladefehler beim Team → Meldung, kein Fenster mit Blatt. */
async function ladefehler() {
  const { page, kontext, zu } = await seite(fall({}), { kaputt: 'profiles' });
  const eintrag = await oeffneMenue(page);
  await page.evaluate(() => { /** @type {any} */ (window).__kaputt = true; });
  await eintrag.click();
  await page.getByText('Leistungsnachweis konnte nicht geladen werden.', { exact: false }).waitFor();
  await ruhe(page, 300);
  assert.equal(kontext.pages().length, 1, 'Druckfenster blieb offen');
  await bild(page, 'ladefehler');
  await zu();
  ok('Ladefehler: Klartext, Druckfenster wieder zu');
}

try {
  const teile = { blaetter, ansichten, ladefehler };
  const wahl = process.argv.slice(2);
  for (const [n, f] of Object.entries(teile)) if (!wahl.length || wahl.includes(n)) await f();
  console.log(`Alle ${anzahl} Prüfungen bestanden.`);
} finally { await browser.close(); await server.stop(); }
