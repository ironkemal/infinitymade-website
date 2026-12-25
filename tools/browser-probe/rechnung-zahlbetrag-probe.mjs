/** Rechnungseditor mit synthetischen Daten über den normalen Dashboard-Einstieg prüfen. */
import assert from 'node:assert/strict';
import { starteBrowser, starteServer, oeffneDashboard, wechsle } from '../redesign-harness.mjs';

const server = await starteServer();
let browser;
try {
  browser = await starteBrowser();
  const { page, protokoll } = await oeffneDashboard(browser, {
    basis: server.basis, breite: 1360, theme: 'hell',
    fixtureAnpassen: quelle => quelle + `
      tabellen.leads[0].insurance_type = null;
      tabellen.services[0].title = 'Synthetische Leistung';
      tabellen.services[0].price = 119;
      window.probePatient = tabellen.leads[0].id;
      const vorher = Abfrage.prototype.lauf;
      Abfrage.prototype.lauf = function () {
        if (this.tabelle === 'invoices' && this.schreib?.[0] === 'insert') {
          const entwurf = { ...clone(this.schreib[1]), id: uid('6', 99), invoice_number: 'SYN-99' };
          window.probeRechnung = entwurf;
          tabellen.invoices.push(entwurf);
          return { data: { id: entwurf.id, invoice_number: entwurf.invoice_number }, error: null };
        }
        return vorher.call(this);
      };
    `,
  });
  assert.equal(await wechsle(page, 'rechnungen'), true);
  await page.locator('#invNewBtn').click();
  await page.locator('#invPatientSelect').selectOption(await page.evaluate(() => window.probePatient));
  const zahler = page.locator('#invZahlerSelect');
  assert.equal(await zahler.inputValue(), '');
  assert.match(await page.locator('#invTotalPatient').innerText(), /—|–/);
  const leistung = async () => {
    await page.locator('#invAddLineBtn').click();
    await page.getByRole('button', { name: /Synthetische Leistung/ }).click();
  };
  await leistung();
  assert.match(await page.locator('#invSubtotal').innerText(), /119,00/);
  assert.match(await page.locator('#invTotalPatient').innerText(), /—|–/);
  await page.locator('#invSaveBtn').click();
  assert.equal(await page.evaluate(() => window.probeRechnung), undefined);
  await page.locator('.inv-del-line').click();
  await zahler.selectOption('gkv');
  assert.match(await page.locator('#invZahlerHinweis').innerText(), /Verordnung/);
  await leistung();
  await page.locator('#invSaveBtn').click();
  assert.equal(await page.evaluate(() => window.probeRechnung), undefined);
  await page.locator('.inv-del-line').click();
  await zahler.selectOption('selbstzahler');
  await leistung();
  await page.locator('input[name="invLeistungsart"][value="medizinisch"]').check();
  assert.match(await page.locator('#invTotalPatient').innerText(), /119,00/);
  await page.locator('input[name="invLeistungsart"][value="kosmetisch"]').check();
  assert.match(await page.locator('#invTotalPatient').innerText(), /119,00/);
  assert.match(await page.locator('#invSteuerBetrag').innerText(), /19,00/);
  // Den Preis der vorhandenen Position ausdrücklich als netto erfassen.
  const einzelpreis = page.locator('.inv-line-price').first();
  await einzelpreis.fill('100');
  await einzelpreis.press('Tab');
  assert.match(await page.locator('#invTotalPatient').innerText(), /100,00/);
  const basis = page.locator('.inv-line-price-basis').first();
  await basis.selectOption('netto');
  assert.match(await page.locator('#invTotalPatient').innerText(), /119,00/);
  assert.match(await page.locator('#invSteuerBetrag').innerText(), /19,00/);
  assert.match(await page.locator('#invNettoBetrag').innerText(), /100,00/);

  await einzelpreis.fill('29.50');
  assert.match(await page.locator('#invTotalPatient').innerText(), /35,11/);
  assert.match(await page.locator('#invSteuerBetrag').innerText(), /5,61/);
  await einzelpreis.fill('-10');
  assert.match(await page.locator('#invTotalPatient').innerText(), /—/);
  assert.match(await page.locator('#invZahlerHinweis').innerText(), /Einzelpreis ab 0,00/);
  await page.locator('#invSaveBtn').click();
  assert.equal(await page.evaluate(() => window.probeRechnung), undefined);
  await einzelpreis.fill('100');

  const menge = page.locator('.inv-line-qty').first();
  await menge.fill('0');
  assert.match(await page.locator('#invTotalPatient').innerText(), /—/);
  assert.match(await page.locator('#invZahlerHinweis').innerText(), /Menge größer als 0/);
  await page.locator('#invSaveBtn').click();
  assert.equal(await page.evaluate(() => window.probeRechnung), undefined);
  assert.equal(await menge.inputValue(), '0');
  await menge.fill('1');

  await page.locator('input[name="invLeistungsart"][value="medizinisch"]').check();
  assert.match(await page.locator('#invTotalPatient').innerText(), /100,00/);
  await page.locator('input[name="invLeistungsart"][value="kosmetisch"]').check();
  assert.match(await page.locator('#invTotalPatient').innerText(), /119,00/);

  await leistung();
  await menge.fill('2');
  await menge.press('Tab');
  await page.locator('.inv-line-tax').last().selectOption('medizinisch');
  assert.match(await page.locator('#invTotalPatient').innerText(), /357,00/);
  assert.match(await page.locator('#invSteuerBetrag').innerText(), /38,00/);
  await page.route('**/billing/rechnungen/*/zahlungen', route => {
    assert.equal(route.request().method(), 'GET');
    return route.fulfill({ json: { rechnung: { total_patient: 357, invoice_number: 'SYN-99' }, bereits_gebucht: 0 } });
  });
  await page.locator('#invSaveBtn').click();
  await page.waitForFunction(() => !!window.probeRechnung);
  const payload = await page.evaluate(() => window.probeRechnung);
  assert.equal(payload.invoice_type, 'selbstzahler');
  assert.equal(payload.total_patient, 357);
  assert.equal(payload.netto_gesamt, 319);
  assert.equal(payload.steuer_gesamt, 38);
  assert.deepEqual(payload.line_items.map(l => [l.quantity, l.ust_satz, l.netto_einzelpreis]), [[2, 19, 100], [1, 0, undefined]]);
  // Gespeichert wird ein Entwurf (#419): keine Zahlungsmaske, die Rechnung öffnet direkt.
  assert.equal(await page.locator('#_zeAbbrechen').count(), 0);
  await page.locator('#invvTotal').waitFor();
  assert.match(await page.locator('#invvTotal').innerText(), /357,00/);
  assert.match(await page.locator('#invvLineBody').innerText(), /100,00.*netto/);
  await page.locator('#invvEditBtn').click();
  assert.match(await page.locator('#invSteuerBetrag').innerText(), /38,00/);
  assert.equal(await zahler.inputValue(), 'selbstzahler');
  assert.equal(await basis.inputValue(), 'netto');
  assert.equal(await einzelpreis.inputValue(), '100');
  assert.deepEqual(protokoll.seitenfehler, []);
  console.log('Rechnungseditor OK: Patient, Zahler, Katalog, Steuerwechsel, weitere Leistung, Menge, Speicher-Nutzlast.');
} finally {
  await browser?.close();
  await server.stop();
}
