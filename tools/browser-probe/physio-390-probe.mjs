/** Physio-390px-Probe (A1):
 *  Prüft bei exakt 390 × 844 px (Smartphone):
 *   1) Physio-Therapeutenweg im echten Dashboard (Kalender, #bkActionModal, .bk-akt-leiste, #dokuFenster, #bkActionMehrBtn → Rücknahme)
 *   2) Öffentliche Buchungsseite (booking.html) über alle Schritte (Behandler, Leistung, Kalender/Slots, Formular)
 *  Hartes Gate: kein Querscrollen (scrollWidth <= clientWidth) und kein Button-Überlauf über den Modal-/Kartenrand. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18713';
const WURZEL = new URL('../../', import.meta.url);
const BASIS_PUB = 'http://probe390.invalid';
const TYP = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
});

const therapeutenFixture = (src) => {
  let out = src
    .replace("sector: 'podologie'", "sector: 'physiotherapy'")
    .replaceAll("therapie_bereich: 'podo'", "therapie_bereich: 'physio'");
  const inject = `
  const tEigenOffen = {
    ...voll.bookings[0],
    id: uid('3', 911), user_id: MITARB, employee_id: MITARB, staff_id: MITARB,
    customer_name: 'Langer Patientenname Mustermann-Physiotherapie', status: 'confirmed',
    start_time: TAG + 'T08:00:00+02:00', end_time: TAG + 'T08:30:00+02:00',
  };
  const tEigenFertig = {
    ...voll.bookings[0],
    id: uid('3', 912), user_id: MITARB, employee_id: MITARB, staff_id: MITARB,
    customer_name: 'FertigHeute', status: 'completed',
    start_time: TAG + 'T08:30:00+02:00', end_time: TAG + 'T09:00:00+02:00',
  };
  voll.bookings = [tEigenOffen, tEigenFertig];
  `;
  return out.replace('const tabellen = SZENARIO', `${inject}\n  const tabellen = SZENARIO`);
};

async function pruefeUeberlauf(page, kontextName, containerSelector = null) {
  const m = await page.evaluate((sel) => {
    const docDiff = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    let boxDiff = 0;
    let buttonUeberlauf = [];
    if (sel) {
      const box = document.querySelector(sel);
      if (box) {
        boxDiff = box.scrollWidth - box.clientWidth;
        const rect = box.getBoundingClientRect();
        buttonUeberlauf = [...box.querySelectorAll('button, input, select')]
          .filter((el) => {
            const s = getComputedStyle(el);
            return s.display !== 'none' && s.visibility !== 'hidden' && el.getBoundingClientRect().width > 0;
          })
          .map((el) => ({ id: el.id || el.className, diff: Math.round(el.getBoundingClientRect().right - rect.right) }))
          .filter((x) => x.diff > 1);
      }
    }
    return { docDiff, boxDiff, buttonUeberlauf };
  }, containerSelector);
  assert.ok(m.docDiff <= 1, `${kontextName}: Dokument-Querscroll ${m.docDiff} px`);
  assert.ok(m.boxDiff <= 1, `${kontextName}: Container-Querscroll (${containerSelector}) ${m.boxDiff} px`);
  assert.deepEqual(m.buttonUeberlauf, [], `${kontextName}: Elemente ragen über Rand hinaus`);
  return m;
}

const server = await starteServer();
const browser = await starteBrowser();
const erg = {};

try {
  // ── Teil 1: Physio-Therapeutenweg bei 390 px ──
  const app = await oeffneDashboard(browser, {
    basis: server.basis, theme: 'hell', szenario: 'voll', breite: 390, hoehe: 844, design: 'alt',
    rolle: 'employee', fixtureAnpassen: therapeutenFixture,
  });
  await app.page.evaluate(() => window.switchPanel('calendar'));
  await ruhe(app.page, 500);
  await app.page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(app.page, 500);
  erg.kalender390 = await pruefeUeberlauf(app.page, 'Kalender 390px');

  await app.page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Mustermann-Physiotherapie' }).first().click();
  await app.page.locator('#bkActionModal').waitFor({ state: 'visible' });
  await ruhe(app.page, 400);
  erg.terminModal390 = await pruefeUeberlauf(app.page, 'Terminpanel 390px', '#bkActionModal .modal');

  // Sitzung abschließen öffnet das Abschlussfenster (module/behandlungsdoku.js)
  await app.page.locator('#bkActionStartBtn').click();
  await app.page.locator('#dokuFenster').waitFor({ state: 'visible' });
  await ruhe(app.page, 300);
  erg.notizModal390 = await pruefeUeberlauf(app.page, 'Abschlussfenster 390px', '#dokuFenster .modal');
  await app.page.locator('#dokuFenster .modal-footer [data-zu]').click();
  await app.page.locator('#dokuFenster').waitFor({ state: 'detached' });
  await app.page.locator('#bkActionModal').getByRole('button', { name: '✕' }).first().click();
  await app.page.locator('#bkActionModal').waitFor({ state: 'hidden' });

  // Erledigter Termin heute → Weitere Aktionen → Rücknahme-Knopf sichtbar & ohne Überlauf
  const fertigLoc = app.page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'FertigHeute' }).first();
  if (!(await fertigLoc.count())) {
    const alle = await app.page.locator('#dvColsWrap .dv-booking-block').allInnerTexts();
    throw new Error('Fertig Heute fehlt; vorhanden: ' + JSON.stringify(alle));
  }
  await fertigLoc.click({ timeout: 5000 });
  await app.page.locator('#bkActionModal').waitFor({ state: 'visible' });
  await ruhe(app.page, 300);
  await app.page.locator('#bkActionMehrBtn').click();
  await ruhe(app.page, 200);
  const zurueckVis = await app.page.evaluate(() => !document.getElementById('bkActionZurueckBtn')?.hidden);
  assert.equal(zurueckVis, true, '390px: Abschluss zurücknehmen sichtbar');
  erg.mehrMenue390 = await pruefeUeberlauf(app.page, 'Weitere Aktionen 390px', '#bkActionModal .modal');
  assert.deepEqual(app.protokoll.seitenfehler, [], 'Therapeutenweg 390px: keine Seitenfehler');
  await app.kontext.close();

  // ── Teil 2: Öffentliche Buchungsseite booking.html bei 390 px ──
  const pubCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin' });
  const pub = await pubCtx.newPage();
  const pubKonsole = konsoleBeobachten(pub, { erlaubt: [
    { muster: /^Failed to load resource: net::ERR_FAILED$/, grund: 'Fremde Adressen blockiert die Probe absichtlich' },
  ] });
  const ersatz = {
    '/module/public-owner.js': `export async function ladeKennung() { return { ownerId: 'o1' }; }`,
    '/module/termin-rechtstexte.js': `export const NICHT_EINGERICHTET = ''; export async function praxisRechtstexteAnbringen() { return { vollstaendig: true }; }`,
    '/module/public-supabase.js': `
      const profile = [
        { id: 'o1', business_name: 'Physiotherapie Musterpraxis Nord', role: 'owner', accepts_bookings: true, owner_id: null },
        { id: 'm1', business_name: 'Mia Mustertherapeutin', role: 'employee', accepts_bookings: true, owner_id: 'o1' },
      ];
      export async function getPublicClient() {
        return {
          rpc: async () => ({ data: [], error: null }),
          from(tabelle) {
            const q = {
              select: () => q, eq: () => q, or: () => q, gte: () => q, lte: () => q,
              maybeSingle: async () => ({ data: profile[0], error: null }),
              then: (ok) => ok({
                data: tabelle === 'employee_services'
                  ? [{ services: { id: 's1', title: 'Krankengymnastik (KG) 30 Min.', duration_minutes: 30, price: 45 } }]
                  : tabelle === 'working_hours'
                    ? [1, 2, 3, 4, 5].map((d) => ({ day_of_week: d, is_working: true, start_time: '08:00', end_time: '18:00' }))
                    : profile,
                error: null,
              }),
            };
            return q;
          },
        };
      }`,
  };
  await pub.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== BASIS_PUB) return route.abort();
    if (ersatz[url.pathname]) return route.fulfill({ contentType: TYP['.js'], body: ersatz[url.pathname] });
    if (url.pathname === '/api/config') return route.fulfill({ json: { supabaseUrl: 'https://s.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', istKutu: false, telemetryEnabled: false } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { slots: ['09:00', '10:30', '14:00', '15:30'] } });
    const typ = TYP[extname(url.pathname)];
    if (!typ || url.pathname.includes('..')) return route.fulfill({ status: 204, body: '' });
    try { return await route.fulfill({ contentType: typ, body: await readFile(new URL('.' + url.pathname, WURZEL)) }); }
    catch { return route.fulfill({ status: 204, body: '' }); }
  });

  await pub.goto(`${BASIS_PUB}/booking.html?u=probe`, { waitUntil: 'domcontentloaded' });
  await pub.waitForSelector('.emp-btn', { timeout: 15000 });
  erg.bookingStep1 = await pruefeUeberlauf(pub, 'booking.html Schritt 1 (390px)', '.card');

  await pub.locator('.emp-btn').first().click();
  await pub.waitForSelector('.srv-btn', { timeout: 15000 });
  erg.bookingStep2 = await pruefeUeberlauf(pub, 'booking.html Schritt 2 (390px)', '.card');

  await pub.locator('.srv-btn').first().click();
  await pub.waitForSelector('.cal-cell', { timeout: 15000 });
  erg.bookingStep3 = await pruefeUeberlauf(pub, 'booking.html Schritt 3 Kalender (390px)', '.card');

  const freiTag = pub.locator('.cal-cell:not(.disabled):not(.empty):not(.past):not(.unavailable)').first();
  if (await freiTag.count()) {
    await freiTag.click();
    await pub.waitForTimeout(400);
    const slotCount = await pub.locator('.slot-btn').count();
    if (slotCount > 0) {
      erg.bookingSlots = await pruefeUeberlauf(pub, 'booking.html Slots (390px)', '.card');
      await pub.locator('.slot-btn').first().click();
      await pub.waitForTimeout(300);
      erg.bookingStep4 = await pruefeUeberlauf(pub, 'booking.html Schritt 4 Formular (390px)', '.card');
    }
  }
  assert.equal(konsoleAuswerten(pubKonsole, 'booking.html 390px'), true, 'booking.html 390px: Konsole sauber');
  await pubCtx.close();

  console.log(JSON.stringify({ ok: true, ...erg }));
} catch (err) {
  console.log(JSON.stringify({ ok: false, fehler: err.message, ...erg }));
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close?.();
}
process.exit(process.exitCode ?? 0);
