/** Lokaler P1-Klicktest mit realem Dashboard und synthetischen Testdaten. */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { API_ANTWORTEN, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { PHYSIO_TEST, physioFixtureSource } from './physio-ablauf-fixture.mjs';

const startUhr = new Date('2026-10-19T09:00:00+02:00');
const ersterStart = '2026-10-20T10:00';
const verschobenerStart = '2026-10-20T10:40';
const speicherfehler = 'Synthetischer Speicherfehler';
const notiz = 'Synthetische Sitzungsnotiz';
const statischeDatei = /\.(?:css|js|mjs|json|svg|png|jpg|jpeg|ico|woff2?|webmanifest)$/;
const startAntworten = {
  'GET /api/attendance/report': API_ANTWORTEN['/api/attendance/report'],
  'GET /api/billing/statistik': API_ANTWORTEN['/api/billing/statistik']({ szenario: 'leer' }),
  'GET /api/billing/offene-posten': API_ANTWORTEN['/api/billing/offene-posten'],
  'GET /api/ai/_config': { success: true, mode: 'aus', active: false, capabilities: {} },
  'GET /api/ai/_healthstate': { ok: true, active: false, mode: 'aus', diktat_verfuegbar: false, capabilities: {} },
  'GET /api/attendance/today': { today: '2026-10-19', record: null, fremd_stempeln: false },
  'GET /api/ausfall-melden/offen': { eintraege: [] },
  'GET /api/ausfall-melden/berechtigung': { erlaubt: false, ziele: [], aktiv: false },
  [`GET /api/billing/zuzahlung/soll/${PHYSIO_TEST.prescriptionId}`]: { forderung: 0 },
  'GET /api/billing/positions': { positions: [{ x: 'X0501', kat: 'Therapie', label: 'Krankengymnastik', preis: 30 }] },
  'GET /api/booking-request/list': { requests: [] },
  'GET /api/entitlements': { mehrere_standorte: false },
  'GET /api/kiosk/pin/status': { pinSet: true, lockedUntil: null },
  'GET /api/mailversand': { verfuegbar: false, einstellung: null },
  'GET /api/mailversand/status': { aktiv: false, quelle: null, absender: null, fehler: null },
  'GET /api/design/entscheidung': { neu: false },
};

const protokoll = { blockiert: [], browserfehler: [], httpfehler: [], abschluesse: [] };
const snapshot = page => page.evaluate(() => window.__physioTest.snapshot());
let abschlussFreigabe;

async function oeffneSeite(browser, basis) {
  const sdk = physioFixtureSource(await readFile(new URL('./redesign-fixture.js', import.meta.url), 'utf8'));
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block',
  });
  await context.routeWebSocket('**/*', socket => {
    protokoll.blockiert.push('WebSocket');
    return socket.close({ code: 1008, reason: 'Synthetische Physio-Probe' });
  });
  await context.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    const methode = request.method();
    const weg = `${methode} ${url.pathname}`;
    try {
      assert.equal(url.origin, basis, 'Externe Anfrage');
      if (weg === 'GET /vendor/supabase-js.js') return route.fulfill({ contentType: 'text/javascript', body: sdk });
      if (weg === 'GET /api/config') return route.fulfill({ json: {
        supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch-anon', apiBase: '/api',
        istKutu: false, telemetryEnabled: false, designVorschau: true,
      } });
      if (Object.hasOwn(startAntworten, weg)) return route.fulfill({ json: startAntworten[weg] });
      if (url.pathname.startsWith('/api/')) {
        if (methode !== 'GET') assert.equal(request.headers().authorization, 'Bearer synthetisch-nur-redesign');
        const istAbschluss = methode === 'POST' && url.pathname.endsWith('/sitzung-abschliessen');
        if (istAbschluss) await abschlussFreigabe;
        const eingabe = request.postData() === null ? null : request.postDataJSON();
        const antwort = await request.frame().evaluate(([m, pfad, body]) =>
          window.__physioTest?.api(m, pfad, body), [methode, url.pathname, eingabe]);
        assert.ok(antwort, 'Anfrage fehlt in Testdaten');
        if (istAbschluss) protokoll.abschluesse.push({ weg, status: antwort.status });
        return route.fulfill({ status: antwort.status, json: antwort.body });
      }
      const asset = statischeDatei.test(url.pathname) && ['script', 'stylesheet', 'font', 'image'].includes(request.resourceType());
      assert.ok(methode === 'GET' && (url.pathname === '/dashboard.html' || asset), 'Anfrage nicht erlaubt');
      return route.continue();
    } catch (error) {
      protokoll.blockiert.push(`${weg} → ${error.message}`);
      return route.abort();
    }
  });
  await context.addInitScript(() => {
    window.__rsDay = '2026-10-19';
    window.__rsSzenario = 'voll';
    window.__rsRolle = 'owner';
  });
  const page = await context.newPage();
  page.setDefaultTimeout(7500);
  page.on('pageerror', error => protokoll.browserfehler.push(error.message));
  page.on('response', antwort => {
    if (antwort.status() < 400) return;
    const weg = `${antwort.request().method()} ${new URL(antwort.url()).pathname}`;
    protokoll.httpfehler.push({ weg, status: antwort.status() });
  });
  page.on('console', message => {
    const erwarteterAbschlussfehler = message.location().url.endsWith('/sitzung-abschliessen')
      && message.text().includes('503 (Service Unavailable)');
    if (message.type() === 'error' && !erwarteterAbschlussfehler) {
      protokoll.browserfehler.push(message.text());
    }
  });
  await page.clock.setFixedTime(startUhr);
  await page.goto(`${basis}/dashboard.html?design=alt`);
  await page.locator('#app').waitFor({ state: 'visible', timeout: 20000 });
  return page;
}

async function verordnungErfassen(page) {
  assert.ok(await wechsle(page, 'verordnungen'));
  await page.locator('#vordNeueBtn').click();
  await page.locator('#rzPatientSearch').fill(PHYSIO_TEST.patientName);
  await page.locator(`#rezeptModal .patient-search-list li[data-id="${PHYSIO_TEST.patientId}"]`).click();
  await page.waitForFunction(() => !document.getElementById('rzSaveBtn').dataset.patientLoading);
  await page.locator('#rzAusstDate').fill('2026-10-19');
  await page.locator('#rzArztName').fill('Dr. Synthetisch');
  await page.locator('#rzBsnr').fill('987654321');
  await page.locator('#rzLanr').fill('123456601');
  await page.locator('#rzIcd').fill('M54.5');
  await page.locator('#rzDg').fill('WS');
  await page.locator('label:has(#rzLsA)').click();
  await page.locator('#rzHm').fill('Krankengymnastik');
  await page.getByRole('listbox', { name: 'Heilmittel-Vorschläge' }).locator('.icd10-dropdown-item').filter({ hasText: /Krankengymnastik/ }).click();
  await page.locator('#rzAnzahl').fill('6');
  await page.locator('#rzFreq').selectOption('1x pro Woche');
  await page.locator('label:has(#rzUnterschrift)').click();
  await page.locator('#rzEntlass').selectOption('nein');
  await page.locator('#rzSaveBtn').click();
  await page.locator('#rezeptModal').waitFor({ state: 'hidden' });
  const { prescriptions, sessions } = await snapshot(page);
  assert.equal(prescriptions.length, 1, 'Genau eine bestätigte Verordnung');
  const [rx] = prescriptions;
  assert.equal(rx.status, 'confirmed');
  assert.equal(rx.anzahl_einheiten, 6);
  assert.equal(sessions.length, 6, 'Sechs Sitzungszeilen beim Speichern');
  assert.ok(sessions.every(s => s.prescription_id === rx.id && s.status === 'planned' && !s.booking_id));
  return rx.id;
}

async function fortschrittPruefen(page, rxId, anzahl) {
  assert.ok(await wechsle(page, 'verordnungen'));
  await page.locator('#vordFilter [data-filter="alle"]').click();
  const zeile = page.locator(`#vordTbody [data-vord-id="${rxId}"]`);
  await zeile.locator('.ga-e-rechts').filter({ hasText: new RegExp(`^${anzahl} von 6$`) }).waitFor();
  await zeile.click();
  if (anzahl === 1) await page.locator('#vordKurz').getByText('In Behandlung', { exact: true }).waitFor();
}

async function serieAnlegen(page, rxId) {
  assert.ok(await wechsle(page, 'calendar'));
  await page.locator('#calAddBookingBtn').click();
  await page.locator('#bkCustomerSearch').fill(PHYSIO_TEST.patientName);
  await page.locator(`#bkCustomerList li[data-id="${PHYSIO_TEST.patientId}"]`).click();
  await page.waitForFunction(() => !document.getElementById('bkVerordnungSection').hidden);
  if (await page.locator('#bkSelectedRxId').inputValue() !== rxId) {
    await page.locator(`.bk-vero-card[data-rx-id="${rxId}"]`).click();
  }
  assert.equal(await page.locator('#bkSelectedRxId').inputValue(), rxId);
  await page.waitForFunction(serviceId => document.getElementById('bkService').value === serviceId, PHYSIO_TEST.serviceId);
  await page.locator('#bkServiceAusVerordnung').filter({ hasText: 'Krankengymnastik' }).waitFor();
  await page.locator('#bkStart').fill(ersterStart);
  await page.locator('#bookingModal details.bk-mehr:not([open]) summary').click();
  await page.locator('#bkSeriesToggle').check();
  await page.locator('#bkSeriesRecurrence').selectOption('1x pro Woche');
  await page.locator('#bkAnzahl').fill('6');
  await page.locator('#bkSaveBtn').click();
  await page.getByRole('button', { name: 'Auswahl übernehmen', exact: true }).click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  await page.locator('#_scCloseBtn').click();
  await page.waitForFunction(() => window.__physioTest.snapshot().sessions.filter(s => s.booking_id).length === 6);
  const { bookings, sessions } = await snapshot(page);
  assert.equal(bookings.length, 6);
  assert.equal(new Set(sessions.map(s => s.booking_id)).size, 6);
  assert.ok(sessions.every(s => s.status === 'planned' && s.prescription_id === rxId && bookings.some(b => b.id === s.booking_id)));
  const sortiert = [...bookings].sort((a, b) => Date.parse(a.start_time) - Date.parse(b.start_time));
  const berlin = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  assert.deepEqual(sortiert.map(b => berlin.format(new Date(b.start_time))), [
    '2026-10-20 10:00', '2026-10-27 10:00', '2026-11-03 10:00',
    '2026-11-10 10:00', '2026-11-17 10:00', '2026-11-24 10:00',
  ], 'Wöchentlich dieselbe Berliner Uhrzeit über die Zeitumstellung hinweg');
  return sortiert;
}

async function kalendertag(page, ziel) {
  await page.clock.setFixedTime(new Date(ziel));
  assert.ok(await wechsle(page, 'calendar'));
  await page.locator('.cal-view-btn[data-view="day"]').click();
  await page.locator('#calTodayBtn').click();
}

function terminkarte(page, uhrzeit) {
  return page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: uhrzeit });
}

async function terminVerschieben(page, bookingId) {
  await kalendertag(page, '2026-10-20T08:00:00+02:00');
  await terminkarte(page, '10:00').click();
  await page.locator('#bkActionEditBtn').click();
  await page.locator('#bkStart').fill(verschobenerStart);
  await page.locator('#bkSaveBtn').click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  const { bookings } = await snapshot(page);
  assert.equal(new Date(bookings.find(b => b.id === bookingId).start_time).toISOString(), '2026-10-20T08:40:00.000Z');
  await terminkarte(page, '10:40').waitFor();
}

async function terminAbsagen(page, bookingId) {
  await kalendertag(page, '2026-10-27T08:00:00+01:00');
  await terminkarte(page, '10:00').click();
  await page.locator('#bkActionMehrBtn').click();
  await page.locator('#bkActionDeleteBtn').click();
  await page.locator('#_absageSelect').selectOption('Patient hat abgesagt');
  await page.locator('#_absageConfirm').click();
  await page.locator('#bkActionModal').waitFor({ state: 'hidden' });
  assert.equal((await snapshot(page)).bookings.find(b => b.id === bookingId).status, 'cancelled');
  await terminkarte(page, '10:00').waitFor({ state: 'hidden' });
}

async function sitzungAbschliessen(page, bookingId, status) {
  // Nach einem Fehler steht das Fenster noch offen, mit dem Text darin.
  if (!await page.locator('#dokuFenster').count()) {
    await page.locator('#bkActionStartBtn').click();
    await page.locator('#dokuFenster [data-text]').fill(notiz);
  }
  assert.equal(await page.locator('#dokuFenster [data-text]').inputValue(), notiz);
  const passt = r => r.method() === 'POST' && r.url().endsWith(`/api/booking/${bookingId}/sitzung-abschliessen`);
  const warteAntwort = page.waitForResponse(r => passt(r.request()));
  const ok = page.locator('#dokuFenster [data-abschliessen]');
  const [antwort] = await Promise.all([warteAntwort, status === 200 ? zweimalAbschliessen() : ok.click()]);
  assert.equal(antwort.status(), status);

  async function zweimalAbschliessen() {
    const freigabe = Promise.withResolvers();
    abschlussFreigabe = freigabe.promise;
    try {
      await Promise.all([page.waitForRequest(passt), ok.click()]);
      // Solange der erste POST offen ist, löst nichts einen zweiten aus.
      assert.equal(await ok.isDisabled(), true, 'Abschließen gesperrt');
      await page.evaluate(() => document.getElementById('bkActionStartBtn').click());
      assert.equal(await page.locator('#dokuFenster').count(), 1, 'Kein zweiter Abschlussdialog');
    } finally {
      freigabe.resolve();
      abschlussFreigabe = undefined;
    }
  }
}

const behandlungsdaten = ({ prescriptions, bookings, sessions, bookingServices }) => ({ prescriptions, bookings, sessions, bookingServices });
process.env.REDESIGN_PORT = '0';
const server = await starteServer();
let browser;
let page;
try {
  browser = await starteBrowser();
  page = await oeffneSeite(browser, server.basis);
  const rxId = await verordnungErfassen(page);
  await page.reload();
  await fortschrittPruefen(page, rxId, 0);
  console.log('OK Verordnung gespeichert und nach Reload als 0/6 sichtbar');

  const [erster, zweiter] = await serieAnlegen(page, rxId);
  const verplant = await snapshot(page);
  const ersteSitzung = verplant.sessions.find(s => s.booking_id === erster.id);
  const zweiteSitzung = verplant.sessions.find(s => s.booking_id === zweiter.id);
  assert.ok(ersteSitzung && zweiteSitzung);
  await fortschrittPruefen(page, rxId, 0);
  console.log('OK Sechs eindeutige Terminbindungen, Fortschritt 0/6');

  await terminVerschieben(page, erster.id);
  assert.equal((await snapshot(page)).sessions.find(s => s.id === ersteSitzung.id).booking_id, erster.id);
  await terminAbsagen(page, zweiter.id);
  let stand = await snapshot(page);
  const frei = stand.sessions.find(s => s.id === zweiteSitzung.id);
  assert.equal(frei.status, 'planned');
  assert.ok(!frei.booking_id, 'Abgesagte Einheit erneut planbar');
  assert.equal(stand.sessions.filter(s => s.booking_id).length, 5);
  await fortschrittPruefen(page, rxId, 0);
  console.log('OK Termin verschoben, separater Termin abgesagt, Fortschritt 0/6');

  await kalendertag(page, '2026-10-20T11:30:00+02:00');
  await terminkarte(page, '10:40').click();
  await page.locator('#bkRxSitzungTabs').getByRole('tab', { name: 'Unvergebene (1)', exact: true }).click();
  await page.locator(`#bkRxUnvergebeneList .rx-unv-item[data-session-id="${zweiteSitzung.id}"]`).waitFor();
  const vorFehler = behandlungsdaten(await snapshot(page));
  await sitzungAbschliessen(page, erster.id, 503);
  await page.getByText(speicherfehler, { exact: true }).waitFor();
  assert.equal(await page.locator('#bkActionStartBtn').isVisible(), true, 'Termin bleibt nach Fehler abschließbar');
  assert.deepEqual(behandlungsdaten(await snapshot(page)), vorFehler);
  await sitzungAbschliessen(page, erster.id, 200);
  await page.locator('#bkActionModal').waitFor({ state: 'hidden' });
  await page.reload();
  await fortschrittPruefen(page, rxId, 1);
  stand = await snapshot(page);
  assert.equal(stand.prescriptions[0].status, 'in_therapy');
  assert.equal(stand.bookings.filter(b => b.status === 'completed').length, 1);
  assert.equal(stand.bookings.find(b => b.id === erster.id).status, 'completed');
  assert.deepEqual(stand.sessions.filter(s => s.status === 'done').map(s => [s.id, s.notes]), [[ersteSitzung.id, notiz]]);
  await kalendertag(page, '2026-10-20T11:30:00+02:00');
  await terminkarte(page, '10:40').click();
  await page.locator('#bkActionStartBtn').waitFor({ state: 'hidden' });

  // „Abschluss zurücknehmen" (Ops #419, B-18): ersetzt „Absagen", fragt einmal nach, danach wieder abschließbar.
  const vorRuecknahme = behandlungsdaten(await snapshot(page));
  await page.locator('#bkActionMehrBtn').click();
  assert.equal(await page.locator('#bkActionDeleteBtn').isVisible(), false, '„Absagen" wirkt am erledigten Termin nicht und ist weg');
  await page.locator('#bkActionZurueckBtn').click();
  await page.locator('#confirmModalText', { hasText: '18,88 €' }).waitFor();
  if (process.env.PROBE_BILD) await page.waitForTimeout(600), await page.screenshot({ path: process.env.PROBE_BILD });
  await page.locator('#confirmModalCancel').click();
  assert.deepEqual(behandlungsdaten(await snapshot(page)), vorRuecknahme, 'Abbrechen ändert nichts');
  await page.locator('#bkActionMehrBtn').click();
  await page.locator('#bkActionZurueckBtn').click();
  await page.locator('#confirmModalText', { hasText: '18,88 €' }).waitFor();
  await page.locator('#confirmModalOk').click();
  await page.locator('#bkActionModal').waitFor({ state: 'hidden' });
  await fortschrittPruefen(page, rxId, 0);
  await kalendertag(page, '2026-10-20T11:30:00+02:00');
  await terminkarte(page, '10:40').click();
  await page.locator('#bkActionStartBtn').waitFor();
  await page.locator('#bkActionMehrBtn').click();
  assert.equal(await page.locator('#bkActionZurueckBtn').isVisible(), false);
  assert.equal(await page.locator('#bkActionDeleteBtn').isVisible(), true);
  await page.locator('#bkActionMehrBtn').click();
  await sitzungAbschliessen(page, erster.id, 200);
  await page.locator('#bkActionModal').waitFor({ state: 'hidden' });
  assert.deepEqual(behandlungsdaten(await snapshot(page)), vorRuecknahme, 'Erneuter Abschluss: gleicher Stand wie einmal abgeschlossen');
  console.log('OK Abschluss zurückgenommen, Fortschritt 0/6, erneut abgeschlossen mit gleichem Stand');

  // „Nicht erschienen" (0185) und zurück mit „Doch behandelt": Einheit frei, dann wieder erbracht, keine Ausfallmarke mehr.
  const dritter = (await snapshot(page)).bookings.find(b => b.start_time.startsWith('2026-11-03'));
  const dritteSitzung = (await snapshot(page)).sessions.find(s => s.booking_id === dritter.id);
  await kalendertag(page, '2026-11-03T11:30:00+01:00');
  await terminkarte(page, '10:00').click();
  await page.locator('#bkActionNoShowBtn').click();
  await page.locator('#_absageSelect').waitFor();
  await page.locator('#_absageConfirm').click();
  await page.getByText('Patient nicht erschienen — 1 Einheit(en) wieder frei.', { exact: true }).waitFor();
  stand = await snapshot(page);
  assert.equal(stand.bookings.find(b => b.id === dritter.id).status, 'no_show');
  assert.ok(!stand.sessions.find(s => s.id === dritteSitzung.id).booking_id, 'Einheit ist wieder frei');
  await fortschrittPruefen(page, rxId, 1);
  await kalendertag(page, '2026-11-03T11:30:00+01:00');
  await terminkarte(page, '10:00').click();
  await page.locator('#bkActionKorrekturBtn').click();
  await page.getByText('Status korrigiert ✓', { exact: true }).waitFor();
  await page.locator('#bkActionKorrekturBtn').waitFor({ state: 'hidden' });
  await page.waitForTimeout(500);
  assert.deepEqual(protokoll.browserfehler, [], 'kein Konsolenfehler nach „Doch behandelt"');
  stand = await snapshot(page);
  const korrigiert = stand.bookings.find(b => b.id === dritter.id);
  assert.deepEqual([korrigiert.status, korrigiert.no_show], ['completed', false]);
  assert.deepEqual([stand.sessions.find(s => s.id === dritteSitzung.id)].map(s => [s.booking_id, s.status]), [[dritter.id, 'done']]);
  console.log('OK Nicht erschienen gibt die Einheit frei, „Doch behandelt" holt sie zurück');

  // „Zuzahlung offen · Kassieren" nur beim Kassenpatienten; privat kommt die Rechnung.
  for (const [rezeptart, versicherung, sichtbar] of [['kassen', 'gkv', true], ['privat', 'gkv', false], ['bg', 'gkv', false], [null, 'privat', false], ['kassen', 'gkv', true]]) {
    await page.evaluate(([art, vers]) => window.__physioTest.setzeZahler(art, vers), [rezeptart, versicherung]);
    await kalendertag(page, '2026-11-03T11:30:00+01:00');
    await terminkarte(page, '10:00').click();
    await page.locator('#bkRxInfoCard').waitFor({ state: 'visible' });
    await page.waitForTimeout(500);   // Patient kommt nach der Verordnung
    assert.equal(await page.locator('#bkRxZuzahlungWarn').isVisible(), sichtbar, `Zuzahlungszeile bei ${rezeptart}/${versicherung}`);
    await page.locator('#bkActionModal').getByRole('button', { name: '✕' }).first().click();
  }
  console.log('OK „Zuzahlung offen" nur beim Kassenpatienten');

  const weg = `POST /api/booking/${erster.id}/sitzung-abschliessen`;
  assert.deepEqual(protokoll.abschluesse, [{ weg, status: 503 }, { weg, status: 200 }, { weg, status: 200 }]);
  assert.deepEqual(protokoll.httpfehler, [{ weg, status: 503 }], 'Unerwartete HTTP-Fehler');
  assert.deepEqual((await snapshot(page)).errors, []);
  assert.deepEqual(protokoll.blockiert, []);
  assert.deepEqual(protokoll.browserfehler, []);
  console.log('OK Speicherfehler ohne Teilstand, Wiederholung, zweiter Klick bei offenem POST, nach Reload genau 1/6');
} catch (error) {
  console.error(error, protokoll);
  if (page) {
    console.error('Testdaten-Fehler:', (await snapshot(page).catch(() => null))?.errors);
    console.error('Sichtbare Meldungen:', await page.locator('#confirmModal:visible #confirmModalText, #toastContainer').allInnerTexts());
  }
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server.stop();
}
