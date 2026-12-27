/**
 * Klickwege der geteilten Seiten (links Liste, rechts eine Person) an der echten dashboard.html
 * mit erfundenen Daten: node tools/browser-probe/geteilte-ansicht-probe.mjs
 */
import assert from 'node:assert/strict';
process.env.REDESIGN_PORT ||= '0';
const { konsoleBeobachten } = await import('./konsole.mjs');
const { starteServer, starteBrowser, oeffneDashboard, wechsle } = await import('../redesign-harness.mjs');

const server = await starteServer(), browser = await starteBrowser();
const ok = (/** @type {string} */ t) => console.log(`OK ${t}`);
const lauf = async (/** @type {any} */ o, /** @type {(page: any) => Promise<void>} */ tun) => {
  const { page, kontext, protokoll } = await oeffneDashboard(browser, { basis: server.basis, hoehe: 900, theme: 'hell', design: 'alt', ...o });
  const konsole = konsoleBeobachten(page);
  await tun(page);
  // Im Szenario „fehler“ antwortet jede Abfrage absichtlich mit 503: dort zählen nur Skriptfehler.
  assert.deepEqual([...protokoll.seitenfehler, ...(o.szenario === 'fehler' ? [] : [...protokoll.konsole, ...konsole.fehler])], [], 'keine Seiten- oder Konsolenfehler');
  await kontext.close();
};

async function anfragenDesktop(page) {
  await wechsle(page, 'anfragen');
  const zeilen = page.locator('#anfragenList .ga-e'), titel = page.locator('#anfragenDetail h2');
  await zeilen.first().waitFor();
  assert.equal(await zeilen.count(), 3);
  const start = page.locator('#anfragenGeteilt .ga-start');
  assert.equal(await start.locator('h2').innerText(), 'Termin-Anfragen');
  assert.equal(await page.locator('#anfragenList [aria-current="true"]').count(), 0, 'niemand vorgeschlagen');
  assert.equal(await start.getByText(/Beispielmann|Vorlage/).count(), 0, 'keine Namen in der Startansicht');
  await start.locator('[data-ga-filter]').first().click();
  assert.match(await page.locator('#anfragenGeteilt .ga-filter').innerText(), /Alle zeigen/);
  await page.locator('#anfragenGeteilt [data-ga-filter-aus]').click();
  assert.equal(await zeilen.count(), 3);
  await zeilen.first().click();
  assert.equal(await titel.innerText(), 'Jonas Beispielmann');
  await page.locator('#anfragenDetail [data-ga-start]').click();
  await start.waitFor();
  assert.equal(await start.locator('h2').evaluate((/** @type {any} */ e) => e === document.activeElement), true, 'Fokus auf der Startansicht');
  await zeilen.first().click();
  await zeilen.first().focus();
  await page.keyboard.press('ArrowDown');
  assert.equal(await titel.innerText(), 'Lena Vorlage');
  assert.equal(await zeilen.nth(1).getAttribute('aria-current'), 'true');
  await page.keyboard.press('ArrowUp'); await page.keyboard.press('ArrowUp');
  assert.equal(await titel.innerText(), 'Jonas Beispielmann');
  ok('Pfeiltasten wandern durch die Liste, am Anfang bleibt die Auswahl stehen');

  await zeilen.nth(1).click();
  const haupt = page.locator('#anfragenDetail .ga-btn-haupt');
  await page.locator('#anfragenDetail [data-ga-kachel]').first().waitFor();
  assert.match(await haupt.innerText(), /^Einbuchen: Di 27\.10\., 16:20 Uhr$/, 'freie Wunschzeit steht vorn');
  await page.locator('#anfragenDetail [data-ga-kachel="1"]').click();
  const text = await haupt.innerText();
  const [, tag, monat, zeit] = /(\d\d)\.(\d\d)\., (\d\d:\d\d)/.exec(text) || [];
  await haupt.click();
  await page.locator('#anfDatum').waitFor();
  assert.equal(await page.locator('#anfDatum').inputValue(), `2026-${monat}-${tag}`);
  assert.equal(await page.locator('#anfZeit').inputValue(), zeit);
  ok('gewählte Kachel steht in der Bestätigungsmaske; gebucht wird erst dort');
}

async function anfragenReiter(page) {
  await wechsle(page, 'anfragen');
  await page.locator('#anfragenList .ga-e').first().waitFor();
  await page.locator('.anfragen-tabs [data-status="approved"]').click();
  await page.locator('#anfragenGeteilt .ga-start h2', { hasText: 'Bestätigte Anfragen' }).waitFor();
  await page.locator('#anfragenList .ga-e').first().click();
  await page.locator('#anfragenDetail h2', { hasText: 'Greta Fiktiv' }).waitFor();
  assert.equal(await page.locator('#anfragenDetail .ga-btn-haupt').count(), 0, 'Bestätigtes hat keinen Einbuchen-Knopf');
  await page.locator('.anfragen-tabs [data-status="declined"]').click();
  await page.locator('#anfragenList .ga-leer').waitFor();
  await wechsle(page, 'kunden'); await wechsle(page, 'anfragen');
  await page.locator('#anfragenGeteilt .ga-start h2', { hasText: 'Termin-Anfragen' }).waitFor();
  await page.locator('#anfragenList .ga-e').first().click();
  await page.locator('#anfragenDetail h2', { hasText: 'Jonas Beispielmann' }).waitFor();
  assert.equal(await page.locator('.anfragen-tabs [data-status="pending"]').getAttribute('aria-pressed'), 'true');
  ok('Reiter wechseln; nach Verlassen der Seite steht wieder „Offen"');

  await page.locator('#anfragenEinstBtn').click();
  assert.equal(await page.locator('#anfragenDetail').isVisible(), false);
  assert.equal(await page.locator('#anfragenGeteilt .ga-start').count(), 0);
  assert.match(await page.locator('#bookingRequestLinkInput').inputValue(), /booking-request\.html\?business=/);
  assert.equal(await page.locator('#autoAcceptToggle').count(), 1);
  await page.locator('#anfragenEinstZu').click();
  assert.equal(await page.locator('#anfragenDetail').isVisible(), true);
  ok('Einstellungen: automatische Annahme und Buchungslink erreichbar, zurück führt zur Anfrage');
}

async function anfragenHandy(page) {
  await wechsle(page, 'anfragen');
  const liste = page.locator('#anfragenGeteilt .ga-links'), person = page.locator('#anfragenGeteilt .ga-rechts');
  await page.locator('#anfragenList .ga-e').first().waitFor();
  assert.deepEqual([await liste.isVisible(), await person.isVisible()], [true, false]);
  await page.locator('#anfragenList .ga-e').nth(1).click();
  assert.deepEqual([await liste.isVisible(), await person.isVisible()], [false, true]);
  await page.locator('#pxGlobalBackBtn').click();
  assert.deepEqual([await liste.isVisible(), await person.isVisible()], [true, false]);
  assert.equal(await page.evaluate(() => /** @type {any} */ (document.activeElement)?.dataset.gaId === document.querySelector('#anfragenList .ga-e[aria-current="true"]')?.getAttribute('data-ga-id')), true);
  ok('Handy: erst Liste, nach dem Tippen die Person, zurück mit Fokus auf der Zeile');
}

async function wartelisteDesktop(page) {
  await wechsle(page, 'warteliste');
  const zeilen = page.locator('#wlTableBody .ga-e'), titel = page.locator('#wlDetail h2'), haupt = page.locator('#wlDetail .ga-btn-haupt');
  await zeilen.first().waitFor();
  assert.equal(await zeilen.count(), 4);
  assert.equal(await zeilen.first().locator('.ga-e-unten').innerText(), 'Dringend, Mo oder Mi, vormittags, Podologische Komplexbehandlung');
  assert.equal(await zeilen.first().locator('.ga-e-rechts').innerText(), '5 Wochen');
  assert.match(await zeilen.nth(2).locator('.ga-e-unten').innerText() + await zeilen.nth(3).locator('.ga-e-unten').innerText(), /Wunsch abgelaufen am 18\.10\.2026/);
  assert.equal(await page.locator('#wlTableBody [aria-current="true"]').count(), 0, 'niemand vorgeschlagen');
  await page.locator('#wlGeteilt .ga-start [data-ga-filter="abgelaufen"]').click();
  assert.match(await page.locator('#wlGeteilt .ga-filter').innerText(), /Wunschzeitraum vorbei/);
  await page.locator('#wlGeteilt [data-ga-filter-aus]').click();
  await zeilen.first().click();
  assert.equal(await titel.innerText(), 'Jonas Beispielmann');
  await page.locator('#wlDetail [data-ga-kachel]').first().waitFor();
  assert.match(await page.locator('#wlDetail .ga-frage').innerText(), /die zum Wunsch passen$/);
  assert.match(await haupt.innerText(), /^Einbuchen: Mo 26\.10\., 09:20 Uhr$/);
  await page.locator('#wlDetail [data-ga-kachel="1"]').click();
  assert.match(await haupt.innerText(), /^Einbuchen: Mi 28\.10\., 09:20 Uhr$/);
  await haupt.click();
  await page.locator('#wlEinbuchenPickerHost .tpk-slot.is-picked').waitFor();
  assert.equal(await page.locator('#wlEinbuchenPickerHost .tpk-slot.is-picked').getAttribute('data-slot'), '09:20');
  await page.locator('#wlEinbuchenEmp').selectOption({ index: 1 });
  await page.locator('#wlEinbuchenPickerHost .tpk-slot').first().waitFor();
  assert.equal(await page.locator('#wlEinbuchenPickerHost .tpk-slot.is-picked').count(), 0, 'andere Person: Zeit neu wählen');
  await page.locator('#htmlModalCancel').click();
  ok('Warteliste: Wunschzeiten als Kacheln, Dialog vorbelegt, Personenwechsel verwirft die Zeit');

  await page.locator('#wlDetail [data-ga-akt="bearbeiten"]').click();
  await page.locator('#wlModal').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#wlPatientSearch').inputValue(), 'Jonas Beispielmann');
  await page.locator('#wlModal [data-modal="wlModal"]').first().click();
  await page.locator('#wlDetail .ga-mehr').click();
  await page.locator('.ga-mehr-eintrag', { hasText: 'Von der Warteliste entfernen' }).click();
  await page.locator('.modal:visible', { hasText: 'Diesen Wartelisten-Eintrag wirklich löschen?' }).waitFor();
  await page.locator('.modal:visible button', { hasText: 'Abbrechen' }).click();
  await page.locator('#wlStatusTabs [data-wl-status="matched"]').click();
  await page.locator('#wlGeteilt .ga-start h2', { hasText: 'Vermittelt' }).waitFor();
  await zeilen.first().click();
  await page.locator('#wlDetail h2', { hasText: 'Hans Beispiel' }).waitFor();
  assert.equal(await haupt.innerText(), 'Zurück auf die Warteliste');
  assert.equal(await page.locator('#wlDetail [data-ga-kachel]').count(), 0);
  ok('Warteliste: Bearbeiten, Entfernen mit Rückfrage, Vermittelte zurückholen');
}

async function wartelisteLeer(page) {
  await wechsle(page, 'warteliste');
  await page.locator('#wlEmpty').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#wlEmptyText').innerText(), 'Niemand wartet auf einen Termin.');
  assert.equal(await page.locator('#wlDetail').isVisible(), false);
  assert.match(await page.locator('#wlGeteilt .ga-start').innerText(), /Wer früher kommen möchte/);
  ok('Warteliste: leere Praxis');
}

async function mahnwesenInhaber(page) {
  await wechsle(page, 'mahnwesen');
  const box = page.locator('#mwDetail'), haupt = box.locator('.ga-btn-haupt'), zeilen = page.locator('#mwGeteilt .ga-e');
  const wahl = (n) => page.locator('#mwGeteilt .ga-e', { hasText: n });
  await zeilen.first().waitFor();
  assert.equal(await zeilen.count(), 4, 'laufende Mahnfrist (Petra) ist nicht „Zu tun"');
  assert.match(await page.locator('#mwSummary').innerText(), /^Angezeigt: 4 Forderungen, 82,00\s€$/);
  await wahl('Hans Beispiel').click();
  assert.match(await box.innerText(), /bereits gezahlt 5,00\s€ von 20,00\s€/);
  assert.equal(await haupt.innerText(), '1. Mahnung erstellen und drucken');
  await box.locator('#mwTelefon a[href^="tel:"]').waitFor();

  /** @type {any[]} */
  const erstellt = [];
  page.on('request', (r) => { if (r.url().endsWith('/mahnwesen/create')) erstellt.push(r.postDataJSON()); });
  await page.evaluate(() => { /** @type {any} */ (window).__open = window.open; window.open = () => null; });
  await haupt.click();
  await page.getByText('es wurde keine Mahnung erstellt').first().waitFor();
  assert.deepEqual(erstellt, [], 'blockiertes Druckfenster: keine Mahnung');
  await page.evaluate(() => { window.open = /** @type {any} */ (window).__open; });
  const [fenster] = await Promise.all([page.waitForEvent('popup'), haupt.click()]);
  await page.getByText('1. Mahnung erstellt.').first().waitFor();
  assert.deepEqual(erstellt, [{ prescriptionId: 'z2', level: 2 }]);
  await fenster.close();
  ok('Mahnwesen: Druckfenster zuerst, blockiert heißt keine Mahnung, sonst genau eine mit der nächsten Stufe');

  await wahl('Karl Testmann').click();
  assert.equal(await haupt.innerText(), 'Zahlung buchen');
  await haupt.click();
  await page.locator('.zahlart-chip').first().waitFor();
  await page.keyboard.press('Escape');
  await box.locator('.ga-mehr').click();
  await page.locator('.ga-mehr-eintrag', { hasText: 'Mahnung als bezahlt vermerken' }).click();
  await page.locator('.modal:visible', { hasText: 'Die Zahlung wird damit nicht gebucht' }).locator('button', { hasText: 'Abbrechen' }).click();
  await page.locator('#mwFilter [data-filter="alle"]').click();
  assert.equal(await zeilen.count(), 7);
  await wahl('Petra Probe').click();
  assert.equal(await haupt.innerText(), 'Zahlung buchen', 'Frist läuft noch');
  await wahl('Maria Muster').click();
  assert.equal(await haupt.innerText(), 'Rechnung drucken');
  ok('Mahnwesen: Kassieren über den vorhandenen Dialog, Vermerk mit Rückfrage, alle Ausfallrechnungen erreichbar');
}

async function mahnwesenRechnung(page) {
  const antwort = (/** @type {any} */ d) => (/** @type {any} */ r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(d) });
  const zeile = (/** @type {string} */ id, /** @type {string} */ vn, /** @type {boolean} */ kind) => ({ art: 'rechnung', id, patient: { first_name: vn, last_name: 'Privat' }, zuzahlung_eur: 60, zuzahlung_gesamt: 100, bereits_gezahlt: 40,
    rechnung_nr: `INV-2026-${id}`, ausstellungsdatum: '2026-09-01', faellig_am: '2026-09-15', minderjaehrig: kind, latest_mahnung: null });
  const posten = ['r1', 'r2'].map((id) => ({ art: 'rechnung', id, bezeichnung: 'Privatrechnung', nummer: `INV-2026-${id}`, patient_id: null, patient: 'Privat', datum: '2026-09-01', tage: 50, gesamt: 100, bezahlt: 40, betrag: 60 }));
  const s = { anzahl: 2, summe: 120 }, nichts = { anzahl: 0, summe: 0 };
  await page.route('**/api/billing/mahnwesen/offene', antwort([zeile('r1', 'Rita', false), zeile('r2', 'Kim', true)]));
  await page.route('**/api/billing/ausfall/list', antwort([]));
  await page.route('**/api/billing/offene-posten', antwort({ posten, summen: { gesamt: s, rechnung: s, ausfall: nichts, zuzahlung: nichts }, ungeklaert: 0, zuzahlung_extern: false, nur_eigene_standorte: false, mehrere_standorte: false }));
  /** @type {any[]} */
  const erstellt = [], zahlungen = [];
  await page.route('**/api/billing/mahnwesen/create', (/** @type {any} */ r) => { erstellt.push(r.request().postDataJSON()); return r.fulfill({ status: 200, contentType: 'text/html', body: '<p>Brief</p>' }); });
  await page.route('**/api/billing/rechnungen/**', (/** @type {any} */ r) => { zahlungen.push(new URL(r.request().url()).pathname); return r.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ rechnung: { id: 'r1', invoice_number: 'INV-2026-r1', patient_name: 'Rita Privat', total_patient: 100, status: 'sent' }, zahlungen: [], gebucht: 40, offen: 60 }) }); });
  await wechsle(page, 'mahnwesen');
  const box = page.locator('#mwDetail'), haupt = box.locator('.ga-btn-haupt');
  await page.locator('#mwGeteilt .ga-e', { hasText: 'Rita Privat' }).click();
  const text = await box.innerText();
  for (const t of [/Rechnung INV-2026-r1/, /15\.09\.2026/, /Überfällig seit 16\.09\.2026/, /bereits gezahlt 40,00\s€ von 100,00\s€/]) assert.match(text, t);
  assert.doesNotMatch(text, /Zuzahlung|gesetzliche Vertretung|Bitte prüfen/);
  assert.equal(await haupt.innerText(), 'Zahlungserinnerung erstellen und drucken');
  const [fenster] = await Promise.all([page.waitForEvent('popup'), haupt.click()]);
  await page.getByText('Zahlungserinnerung erstellt.').first().waitFor();
  assert.deepEqual(erstellt, [{ invoiceId: 'r1', level: 1 }]);
  await fenster.close();
  await box.locator('[data-ga-akt="kassieren"]').click();
  await page.waitForFunction(() => [...document.querySelectorAll('.modal, dialog, [role="dialog"]')].some((m) => /INV-2026-r1/.test(m.textContent || '')));
  assert.ok(zahlungen.some((z) => z.endsWith('/rechnungen/r1/zahlungen')), 'Zahlung über den vorhandenen Rechnungsweg');
  await page.keyboard.press('Escape');
  const zurueck = page.locator('.px-mobil-leiste').isVisible().then((m) => (m ? page.locator('#pxGlobalBackBtn') : box.locator('[data-ga-zurueck]')));
  if (await (await zurueck).isVisible()) await (await zurueck).click();   // Handy: Die Liste liegt hinter der Person
  await page.locator('#mwGeteilt .ga-e', { hasText: 'Kim Privat' }).click();
  assert.match(await box.innerText(), /die gesetzliche Vertretung \(Patient ist unter 18\)/);
  ok('Mahnwesen: überfällige Privatrechnung mahnen und kassieren, Hinweis bei Minderjährigen');
}

async function mahnwesenTeam(page) {
  await wechsle(page, 'mahnwesen');
  await page.locator('#mwGeteilt .ga-e', { hasText: 'Erika Musterfrau' }).click();
  assert.equal(await page.locator('#mwDetail').getByText(/erstellen und drucken|Mehr/).count(), 0, 'Mahnen darf nur der Inhaber');
  await page.locator('#mwGeteilt .ga-e', { hasText: 'Greta Fiktiv' }).click();
  assert.equal(await page.locator('#mwDetail [data-ga-akt="kassieren"]').count(), 0, 'Ausfallrechnung bucht nur der Inhaber');
  ok('Mahnwesen: Mitarbeitende sehen keine Knöpfe, die der Server ablehnt');
}

async function mahnwesenLeer(page) {
  await wechsle(page, 'mahnwesen');
  await page.locator('#mahnwesenEmpty').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#mahnwesenEmpty').innerText(), 'Keine mahnbaren Forderungen.');
  ok('Mahnwesen: leere Praxis');
}

async function patientenInhaber(page) {
  await wechsle(page, 'kunden');
  const box = page.locator('#patDetail'), haupt = box.locator('.ga-btn-haupt'), zeilen = page.locator('#leadTableBody .ga-e');
  await page.locator('#leadTableBody .ga-e-unten', { hasText: 'Nächster Termin' }).first().waitFor();
  assert.equal(await box.isVisible(), false, 'niemand vorgewählt');
  const reads = async (t) => (await page.evaluate(() => /** @type {any} */ (window).__rsFixture.reads)).filter((/** @type {any} */ r) => r === t).length;
  const notizenVorher = await reads('patient_notes');
  await zeilen.filter({ hasText: 'Kein Termin' }).first().waitFor();
  const erika = zeilen.filter({ hasText: 'Erika' });
  await erika.click();
  await box.locator('[data-ga-kachel]').first().waitFor();
  assert.match(await box.innerText(), /5 von 6 Einheiten/);
  assert.match(await box.innerText(), /10,00\s€/, 'offener Betrag aus den Offenen Posten');
  assert.match(await haupt.innerText(), /^Termin buchen: /);
  assert.equal(await reads('patient_notes'), notizenVorher, 'Notiz erst auf Klick abfragen');
  await box.locator('[data-ga-akt="notiz-zeigen"]').click();
  await box.getByText('Verträgt Druck am Vorfuß schlecht.').waitFor();
  ok('Patienten: niemand vorausgewählt, Notiz erst auf Klick, freie Zeiten bei „Kein Termin"');

  const text = await haupt.innerText();
  await haupt.click();
  await page.locator('#bookingModal:not([hidden])').waitFor();
  await page.waitForFunction(() => /** @type {HTMLInputElement} */ (document.getElementById('bkStart')).value !== '');
  const start = await page.locator('#bkStart').inputValue();
  assert.equal(text, `Termin buchen: ${new Date(`${start.slice(0, 10)}T12:00:00Z`).toLocaleDateString('de-DE', { weekday: 'short', timeZone: 'UTC' }).replace('.', '')} ${start.slice(8, 10)}.${start.slice(5, 7)}., ${start.slice(11, 16)} Uhr`);
  assert.match(await page.locator('#bkCustomerSearch').inputValue(), /Erika/);
  assert.equal((await page.evaluate(() => /** @type {any} */ (window).__rsFixture.writes.filter((/** @type {any} */ w) => w.tabelle === 'bookings'))).length, 0, 'nichts gebucht');
  await page.locator('#bookingModal .modal-close').first().click();
  ok('Patienten: Kachel füllt die vorhandene Maske mit Person und Zeit, gebucht wird erst dort');

  await page.locator('#leadSearch').fill('zzz');
  await page.locator('#leadFilterReset').click();
  assert.equal(await page.locator('#leadSearch').inputValue(), '');
  await page.locator('#patGeteilt .ga-kopf .ga-mehr').click();
  await page.locator('.ga-mehr-eintrag', { hasText: 'Verordnungen als Tabelle' }).click();
  await page.locator('#patRxTableBody .pat-rx-row').first().waitFor();
  await page.locator('#patTableViewToggle').click();
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'ga-mehr ga-btn', 'Fokus zurück am Menü');
  await box.locator('.ga-alles summary').click();
  await box.locator('[data-ga-akt="status"]').waitFor();
  await box.locator('[data-ga-akt="akte"]').click();
  await page.locator('#patientDetailModal:not([hidden])').waitFor();
  ok('Patienten: Suche, Verordnungstabelle, Status und Akte erreichbar');
}

async function patientenStart(page) {
  await wechsle(page, 'kunden');
  const start = page.locator('#patGeteilt .ga-start'), zeilen = page.locator('#leadTableBody .ga-e');
  await start.locator('[data-ga-filter="termin"]').waitFor();
  const text = await start.innerText(), namen = await page.locator('#leadTableBody .ga-e-name').allInnerTexts();
  assert.ok(namen.length > 2 && namen.every((n) => !text.includes(n)), 'Startansicht nennt keine Namen');
  const lese = () => page.evaluate(() => /** @type {any} */ (window).__rsFixture.reads.filter((/** @type {any} */ r) => ['patient_notes', 'prescriptions'].includes(r)).length);
  const vorher = await lese(), alle = await zeilen.count(), zahl = Number(await start.locator('[data-ga-filter="termin"] .ga-start-zahl').innerText());
  await start.locator('[data-ga-filter="termin"]').click();
  assert.equal(await zeilen.count(), zahl, 'Filter zeigt genau die gezählten Personen');
  assert.equal(await page.locator('#leadTableBody .ga-e[aria-current="true"]').count(), 0, 'Filtern wählt niemanden');
  await page.waitForTimeout(400);
  assert.equal(await lese(), vorher, 'Filtern lädt weder Verordnung noch Notiz');
  await page.locator('[data-ga-filter-aus]').click();
  assert.equal(await zeilen.count(), alle);
  await zeilen.first().click();
  assert.equal(await start.count(), 0);
  await page.locator('#patDetail [data-ga-start]').click();
  await start.waitFor();
  assert.equal(await page.locator('#leadTableBody .ga-e[aria-current="true"]').count(), 0);
  ok('Patienten: Startansicht ohne Namen, Filter und Rückweg');
}

async function patientenStart390(page) {
  await wechsle(page, 'kunden');
  const start = page.locator('#patGeteilt .ga-links > .ga-start'), zeilen = page.locator('#leadTableBody .ga-e');
  await start.locator('[data-ga-filter="termin"]').click();
  assert.equal(await zeilen.count(), 2);
  assert.equal(await start.locator('.ga-knoepfe').isVisible(), false);
  assert.ok((await start.boundingBox()).height < 170, 'Startansicht bleibt am Handy kurz');
  await zeilen.first().click();
  await page.locator('#patDetail h2').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  ok('Patienten Handy: kurze Startansicht über der Liste');
}

async function patientenMail(page) {
  await page.route('**/api/ai/_config', (/** @type {any} */ r) => r.fulfill({ json: { success: true, mode: 'direkt', active: true, operatorReady: true, ownerActive: true, mailReady: true, capabilities: { freeText: true, mailDraft: true, mailAssist: true } } }));
  /** @type {any[]} */
  const gesendet = [];
  await page.route('**/api/ai/mail-assist', (/** @type {any} */ r) => { gesendet.push(r.request().postDataJSON()); return r.fulfill({ json: { success: true, betreff: 'Bitte um Rückmeldung', text: 'Entwurf' } }); });
  await wechsle(page, 'kunden');
  const zeilen = page.locator('#leadTableBody .ga-e');
  await zeilen.first().click();
  const name = await page.locator('#patDetail h2').innerText();
  await page.locator('#patDetail [data-ga-akt="mail"]').click();
  await page.locator('#emailComposeModal:not([hidden]) [data-mk-anlass="1"]').waitFor();
  assert.equal(await page.locator('#composeToName').inputValue(), name);
  assert.match(await page.locator('#composeToEmail').inputValue(), /@/);
  assert.equal(await page.locator('#composePatientHinweis').isVisible(), true);
  await page.locator('[data-mk-anlass="1"]').click();
  await page.waitForTimeout(200);
  assert.equal(gesendet.length, 0, 'Anlass startet die KI nicht');
  if (process.env.PROBE_BILD) await page.screenshot({ path: process.env.PROBE_BILD });
  await page.locator('[data-mk-prompt-go]').click();
  await page.waitForFunction(() => document.querySelector('[data-mk-result]')?.textContent?.includes('Entwurf'));
  assert.match(gesendet[0].anweisung, /Unterlagen von ihr fehlen.*Art der Unterlagen nicht nennen und nicht um Zusendung per E-Mail/);
  assert.ok(!JSON.stringify(gesendet[0]).includes(name.split(' ')[1]) && !/@/.test(JSON.stringify(gesendet[0])), 'weder Name noch Adresse an die KI');
  await page.locator('#emailComposeModal .modal-close').click();
  await zeilen.nth(1).click();
  const zweiter = await page.locator('#patDetail h2').innerText();
  await page.locator('#patDetail [data-ga-akt="mail"]').click();
  assert.equal(await page.locator('#composeToName').inputValue(), zweiter);
  assert.equal(await page.locator('#composeBody').inputValue(), '', 'nichts vom vorigen Patienten');
  assert.equal(await page.locator('[data-mk-anlass][aria-pressed="true"]').count(), 0);
  await page.locator('#emailComposeModal .modal-close').click();
  await page.locator('#patDetail [data-ga-akt="akte"]').click();
  await page.locator('#pdKopfAktionen button').first().click();
  await page.locator('[data-art="mail"]').click();
  assert.equal(await page.locator('#composeToName').inputValue(), zweiter);
  await page.locator('#composeSubject').click({ timeout: 3000 });   // liegt wirklich über der Akte
  await page.locator('#emailComposeModal .modal-close').click();
  assert.equal(await page.locator('#patientDetailModal').isVisible(), true, 'Akte bleibt offen');
  ok('Patienten: E-Mail mit KI-Anlass, Personenwechsel leert alles, auch aus der Akte');
}

async function patientenTeam(page) {
  await wechsle(page, 'kunden');
  await page.locator('#leadTableBody .ga-e').first().click();
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#patGeteilt').getByText('Kein Termin').count(), 0, 'Mitarbeitende: fehlende Termine nicht behaupten');
  assert.equal(await page.locator('#patDetail .ga-btn-haupt').innerText(), 'Akte öffnen');
  ok('Patienten: Mitarbeitende sehen keine unsichere Aussage zu Terminen');
}

async function patientenOhneKalender(page) {
  await wechsle(page, 'kunden');
  await page.locator('#leadTableBody .ga-e').first().click();
  await page.waitForTimeout(900);
  assert.equal(await page.locator('#patDetail .ga-btn-haupt').innerText(), 'Akte öffnen');
  assert.equal(await page.locator('#patDetail').getByText('Termin buchen').count(), 0);
  ok('Patienten: ohne Kalenderrecht kein „Termin buchen“');
}

async function patientenHandy(page) {
  await wechsle(page, 'kunden');
  const zeile = page.locator('#leadTableBody .ga-e').nth(60);
  await zeile.scrollIntoViewIfNeeded();
  const stand = () => page.evaluate(() => document.getElementById('mainArea')?.scrollTop || 0);
  const vorher = await stand();
  assert.ok(vorher > 500);
  await zeile.click();
  await page.waitForTimeout(1200);
  assert.ok(await page.evaluate(() => document.activeElement?.matches('#patDetail [data-ga-zurueck]')), 'Fokus bleibt beim Nachladen auf „Zurück"');
  await page.keyboard.press('Enter');
  assert.ok(Math.abs(await stand() - vorher) < 80, `Liste steht wieder dort (${vorher} → ${await stand()})`);
  ok('Patienten Handy: Fokus bleibt beim Nachladen, Liste kehrt an dieselbe Stelle zurück');
}

async function patientenLeer(page) {
  await wechsle(page, 'kunden');
  await page.locator('#leadEmpty', { hasText: 'Noch keine Patienten.' }).waitFor();
  assert.equal(await page.locator('#patDetail').innerText(), '');
  assert.equal(await page.locator('#leadEmpty [data-ga-akt="anlegen"]').isVisible(), true, 'leere Liste hat einen nächsten Schritt');
  ok('Patienten: leere Praxis');
}

async function patientenFehler(page) {
  await wechsle(page, 'kunden');
  await page.locator('#leadTableBody [data-hw-aktion="neu-laden"]').waitFor();
  assert.equal(await page.locator('#leadEmpty').isVisible(), false, 'Ladefehler ist nicht „keine Patienten"');
  const start = await page.locator('#patGeteilt .ga-start').innerText();
  assert.match(start, /Nicht geladen: Ohne nächsten Termin/, 'rechts steht, was fehlt, statt einer leeren Fläche');
  assert.doesNotMatch(start, /\b0\b/, 'unbekannt ist nicht 0');
  ok('Patienten: Ladefehler mit „Erneut laden"');
}

const zeile = (page, name) => page.locator('#vordTbody .vord-row', { hasText: name });

async function verordnungenDesktop(page) {
  await wechsle(page, 'verordnungen');
  const kurz = page.locator('#vordKurz'), satz = async (n) => zeile(page, n).locator('.ga-e-unten').innerText();
  await zeile(page, 'Karl Testmann').waitFor();
  assert.match(await satz('Erika Musterfrau'), /prüfen|fehlt/);
  assert.match(await satz('Karl Testmann'), /^Beginnfrist am \d\d\.\d\d\. abgelaufen$/);
  assert.equal(await satz('Petra Probe'), 'Noch 2 Termine zu buchen');
  assert.equal(await satz('Maria Muster'), 'Bereit zur Abrechnung');
  assert.equal(await zeile(page, 'Greta Fiktiv').count(), 0, 'ganz geplant = nichts zu tun');
  await page.locator('#vordFilter [data-filter="alle"]').click();
  assert.match(await satz('Greta Fiktiv'), /^Nächster Termin \w\w \d\d\.\d\d\., 09:20 Uhr$/);
  await page.locator('#vordFilter [data-filter="zutun"]').click();
  assert.equal(await page.locator('#vordTbody [aria-current="true"]').count(), 0, 'keine Verordnung vorgeschlagen');
  await page.locator('#vordGeteilt .ga-start [data-ga-filter="frist"]').click();
  assert.match(await page.locator('#vordGeteilt .ga-filter').innerText(), /Beginnfrist kritisch/);
  assert.equal(await zeile(page, 'Karl Testmann').count(), 1);
  assert.equal(await zeile(page, 'Maria Muster').count(), 0);
  await page.locator('#vordGeteilt [data-ga-filter-aus]').click();
  assert.equal(await page.locator('#vordFilter [data-filter="alle"]').getAttribute('aria-pressed'), 'true');
  ok('Verordnungen: je Lage ein Satz, „Zu tun" lässt fertig Geplantes weg');

  await page.locator('#vordFilter [data-filter="zutun"]').click();
  await page.locator('#vordSuche').fill('fiktiv');
  assert.equal(await page.locator('#vordTbody .vord-row').count(), 1);
  assert.equal(await page.locator('#vordSucheInfo').innerText(), '1 Treffer in allen Verordnungen');
  await page.locator('#vordSuche').fill('');
  await page.locator('#vordSuche').fill('prüfen');
  assert.ok(await page.locator('#vordTbody .vord-row').count() >= 2, 'Suche nach dem, was zu tun ist');
  await page.locator('#vordSuche').fill('');
  ok('Suche geht über alle Verordnungen');

  await zeile(page, 'Petra Probe').click();
  assert.equal(await kurz.locator('h2').innerText(), 'Petra Probe');
  assert.equal(await page.locator('#vordDetailPanel').isVisible(), false);
  await kurz.locator('[data-ga-akt="oeffnen"]').click();
  await page.locator('#vordDetailContent #rzMaskeWrap').waitFor();
  assert.deepEqual([await kurz.isVisible(), await page.locator('#vordTbody').isVisible()], [false, true]);
  await zeile(page, 'Karl Testmann').click();
  await page.locator('#vordDetailName', { hasText: 'Testmann' }).waitFor();
  await page.locator('#vordDetailClose').click();
  assert.equal(await kurz.locator('h2').innerText(), 'Karl Testmann');
  assert.equal(await page.locator('#rzMaskeWrap').count(), 1, 'die eine Maske ist nicht verloren');
  ok('Öffnen zeigt die Maske, Zeilenklick wechselt, Schließen führt zur Kurzansicht');

  await zeile(page, 'Petra Probe').click();
  await kurz.locator('[data-ga-akt="termine"]').click();
  await page.locator('#bookingModal').waitFor();
  assert.match(await page.locator('#bkCustomerSearch').inputValue(), /^Petra Probe/);
  assert.equal(await page.evaluate(() => /** @type {any} */ (window)._physioFlow?.anzahl), 2);
  ok('Termine buchen öffnet die Serienplanung mit Patient und offener Zahl');
}

async function verordnungenHandy(page) {
  await wechsle(page, 'verordnungen');
  await zeile(page, 'Petra Probe').click();
  await page.locator('#vordKurz [data-ga-akt="oeffnen"]').click();
  await page.locator('#vordDetailContent #rzMaskeWrap').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, 'kein seitliches Scrollen');
  await page.locator('#pxGlobalBackBtn').click();
  await page.locator('#vordKurz h2').waitFor();
  await page.locator('#pxGlobalBackBtn').click();
  assert.equal(await page.locator('#vordTbody').isVisible(), true);
  ok('Handy: Liste, Kurzansicht, ganze Verordnung und derselbe Weg zurück');
}

async function verordnungenLeer(page) {
  await wechsle(page, 'verordnungen');
  await page.locator('#vordListEmpty', { hasText: 'Noch keine Verordnungen erfasst.' }).waitFor();
  assert.equal(await page.locator('#vordTbody .vord-row').count(), 0);
  ok('Leere Praxis: ein Satz und der nächste Schritt');
}

// Langsame Antworten: A → B → A darf die Knöpfe nicht doppelt zeichnen.
async function anfragenWettlauf(page) {
  await page.route('**/api/booking/get-slots*', async (/** @type {any} */ r) => { await new Promise((f) => setTimeout(f, 1200)); await r.fulfill({ json: { slots: ['09:20', '11:00', '14:20'] } }).catch(() => {}); });
  await wechsle(page, 'anfragen');
  const zeilen = page.locator('#anfragenList .ga-e');
  await zeilen.first().waitFor(); await page.waitForTimeout(400);
  await zeilen.nth(1).click(); await page.waitForTimeout(100); await zeilen.nth(0).click();
  await page.waitForTimeout(3500);
  assert.equal(await page.locator('#anfragenDetail .ga-knoepfe button', { hasText: 'Andere Zeit' }).count(), 1);
  assert.equal(await page.locator('#anfragenDetail h2').innerText(), 'Jonas Beispielmann');
  ok('schneller Wechsel bei langsamer Antwort: jeder Knopf nur einmal');
}

// Das offene Menü darf die rechte Spalte nicht verbreitern und nirgends abgeschnitten sein.
async function mehrMenue(page) {
  for (const [panel, ort] of [['anfragen', '#anfragenDetail'], ['verordnungen', '#vordKurz']]) {
    await wechsle(page, panel);
    await page.locator(`#panel-${panel} .ga-liste .ga-e`).first().click();
    await page.locator(`${ort} .ga-mehr`).waitFor();
    if (panel === 'anfragen') await page.locator(`${ort} [data-ga-kachel]`).first().waitFor();
    for (const breite of [769, 820, 1000, 1024, 1279, 1440]) {
      await page.setViewportSize({ width: breite, height: 900 });
      await page.locator(`${ort} .ga-mehr`).click();
      const mass = await page.locator(`${ort} .ga-mehr-menue`).evaluate((/** @type {HTMLElement} */ m) => {
        const spalte = /** @type {HTMLElement} */ (m.closest('.ga-rechts')), a = m.getBoundingClientRect(), b = spalte.getBoundingClientRect();
        return { offen: a.width > 0, ueber: spalte.scrollWidth - spalte.clientWidth, links: Math.round(a.left - b.left), rechts: Math.round(b.right - a.right) };
      });
      assert.ok(mass.offen && mass.ueber <= 0 && mass.links >= 0 && mass.rechts >= 0, `${panel} ${breite}px: ${JSON.stringify(mass)}`);
      await page.keyboard.press('Escape');
    }
  }
  ok('Menü „Mehr" bleibt bei 769 bis 1440 px in der Spalte');
}

try {
  const laeufe = [
    () => lauf({ breite: 1440 }, anfragenWettlauf),
    () => lauf({ breite: 1440 }, mehrMenue),
    () => lauf({ breite: 1440, design: 'neu' }, mehrMenue),
    () => lauf({ breite: 1440 }, verordnungenDesktop),
    () => lauf({ breite: 390, design: 'neu' }, verordnungenHandy),
    () => lauf({ breite: 1440, szenario: 'leer' }, verordnungenLeer),
    () => lauf({ breite: 1440 }, anfragenDesktop),
    () => lauf({ breite: 1440, design: 'neu' }, anfragenReiter),
    () => lauf({ breite: 390 }, anfragenHandy),
    () => lauf({ breite: 1440 }, wartelisteDesktop),
    () => lauf({ breite: 1440 }, mahnwesenInhaber),
    () => lauf({ breite: 1440 }, mahnwesenRechnung),
    () => lauf({ breite: 390, design: 'neu' }, mahnwesenRechnung),
    () => lauf({ breite: 1440, design: 'neu' }, patientenInhaber),
    () => lauf({ breite: 1440, design: 'neu' }, patientenStart),
    () => lauf({ breite: 1440 }, patientenStart),
    () => lauf({ breite: 390, design: 'neu' }, patientenStart390),
    () => lauf({ breite: 1440, design: 'neu' }, patientenMail),
    () => lauf({ breite: 1440, rolle: 'employee' }, patientenTeam),
    () => lauf({ breite: 1440, rolle: 'employee', fixtureAnpassen: (/** @type {string} */ f) => f.replace("module !== 'abrechnung'", "!['abrechnung', 'calendar'].includes(module)") }, patientenOhneKalender),
    () => lauf({ breite: 390, szenario: 'leer' }, patientenLeer),
    () => lauf({ breite: 390, szenario: 'gross' }, patientenHandy),
    () => lauf({ breite: 1440, szenario: 'fehler' }, patientenFehler),
    () => lauf({ breite: 1440, design: 'neu', rolle: 'employee' }, mahnwesenTeam),
    () => lauf({ breite: 390, szenario: 'leer' }, mahnwesenLeer),
    () => lauf({ breite: 1440, design: 'neu', rolle: 'employee', szenario: 'leer' }, wartelisteLeer),
  ];
  // Höchstens fünf Seiten zugleich, sonst läuft der Rechner in Zeitüberschreitungen.
  await Promise.all(Array.from({ length: 5 }, async () => { for (let l = laeufe.shift(); l; l = laeufe.shift()) await l(); }));
} finally { await browser.close(); await server.stop(); }
