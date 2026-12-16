/** Physio-Rollen-Probe (A2/A3, R1 + R2 Option B):
 *  Prüft das echte klassische Dashboard (Physio) als Empfang (employee + abrechnung)
 *  und als Therapeut (employee ohne abrechnung) mit synthetischen Daten — kein Login, kein Live-Netz. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18712';

const physioAnpassen = ({ mitAbrechnung, istBehandler }) => (src) => {
  let out = src
    .replace("sector: 'podologie'", "sector: 'physiotherapy'")
    .replaceAll("therapie_bereich: 'podo'", "therapie_bereich: 'physio'")
    .replace(
      "role: 'employee', email: 'mitarbeiterin@example.invalid',",
      `role: 'employee', email: 'mitarbeiterin@example.invalid', ist_behandler: ${istBehandler},`
    );
  if (mitAbrechnung) {
    out = out.replace("module !== 'abrechnung'", 'true');
  }
  // Ausfallgebühr-Einstellung aktivieren, damit bkActionAusfallBtn allein am Modulrecht hängt.
  out = out.replace(
    "plan: 'professional', plan_status: 'active',",
    "plan: 'professional', plan_status: 'active', ausfall_enabled: true, ausfall_amount_eur: 25, ausfall_cutoff_hours: 24,"
  );
  // Synthetische Testtermine + bezahlte GKV-Verordnung für die Rollenprüfung injizieren.
  const inject = `
  const rxBezahlt = {
    ...voll.prescriptions[0],
    id: uid('5', 901), therapie_bereich: 'physio', rezeptart: 'kassen',
    heilmittel_position: 'X0501', anzahl_einheiten: 6,
    zuzahlung_kassiert_am: '2026-10-12T08:00:00Z', zuzahlung_kassiert_eur: 27.76, zuzahlung_zahlart: 'bar',
  };
  voll.prescriptions.push(rxBezahlt);
  const gesternTag = new Date(Date.parse(TAG + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  const tFremdOffen = {
    ...voll.bookings[0],
    id: uid('3', 901), user_id: OWNER, employee_id: OWNER, staff_id: OWNER,
    customer_name: 'FremdOffen', status: 'confirmed',
    start_time: TAG + 'T08:00:00+02:00', end_time: TAG + 'T08:30:00+02:00',
    verordnung_id: rxBezahlt.id,
    prescription_sessions: [{ id: uid('6', 901), prescription_id: rxBezahlt.id, session_number: 1, status: 'planned', prescriptions: rxBezahlt }],
  };
  const tFremdNoShow = {
    ...voll.bookings[0],
    id: uid('3', 902), user_id: OWNER, employee_id: OWNER, staff_id: OWNER,
    customer_name: 'FremdNoShow', status: 'no_show', no_show: true,
    start_time: TAG + 'T08:30:00+02:00', end_time: TAG + 'T09:00:00+02:00',
  };
  const tEigenOffen = {
    ...voll.bookings[0],
    id: uid('3', 903), user_id: MITARB, employee_id: MITARB, staff_id: MITARB,
    customer_name: 'EigenOffen', status: 'confirmed',
    start_time: TAG + 'T08:00:00+02:00', end_time: TAG + 'T08:30:00+02:00',
    verordnung_id: rxBezahlt.id,
    prescription_sessions: [{ id: uid('6', 903), prescription_id: rxBezahlt.id, session_number: 2, status: 'planned', prescriptions: rxBezahlt }],
  };
  const tEigenHeuteFertig = {
    ...voll.bookings[0],
    id: uid('3', 904), user_id: MITARB, employee_id: MITARB, staff_id: MITARB,
    customer_name: 'EigenHeute', status: 'completed',
    start_time: TAG + 'T08:30:00+02:00', end_time: TAG + 'T09:00:00+02:00',
    verordnung_id: null,
    prescription_sessions: [{ id: uid('6', 904), prescription_id: rxBezahlt.id, session_number: 3, status: 'done', prescriptions: rxBezahlt }],
  };
  const tEigenGesternFertig = {
    ...voll.bookings[0],
    id: uid('3', 905), user_id: MITARB, employee_id: MITARB, staff_id: MITARB,
    customer_name: 'EigenGestern', status: 'completed',
    start_time: gesternTag + 'T08:30:00+02:00', end_time: gesternTag + 'T09:00:00+02:00',
    verordnung_id: null,
    prescription_sessions: [{ id: uid('6', 905), prescription_id: rxBezahlt.id, session_number: 4, status: 'done', prescriptions: rxBezahlt }],
  };
  voll.bookings = [tFremdOffen, tFremdNoShow, tEigenOffen, tEigenHeuteFertig, tEigenGesternFertig];
  `;
  return out.replace('const tabellen = SZENARIO', `${inject}\n  const tabellen = SZENARIO`);
};

async function oeffneTermin(page, name, { gestern = false } = {}) {
  await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);
  // Sicherstellen, dass alle Behandler-Spalten sichtbar sind (nicht nur eigene)
  await page.evaluate(() => {
    const sel = /** @type {HTMLSelectElement | null} */ (document.getElementById('calStaffFilter'));
    if (sel && sel.value !== 'all') { sel.value = 'all'; sel.dispatchEvent(new Event('change')); }
  });
  await ruhe(page, 300);
  if (gestern) {
    await page.locator('#dayViewPrev').click();
    await ruhe(page, 400);
  }
  const loc = page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: name }).first();
  if (!(await loc.count())) {
    const alle = await page.locator('#dvColsWrap .dv-booking-block').allInnerTexts();
    const chips = await page.locator('#calEmpChips button').allInnerTexts();
    throw new Error(`Termin "${name}" fehlt; vorhanden: ${JSON.stringify(alle)}, chips: ${JSON.stringify(chips)}`);
  }
  await loc.click({ timeout: 5000 });
  await page.locator('#bkActionModal').waitFor({ state: 'visible' });
  await ruhe(page, 400);
  const mehrBtn = page.locator('#bkActionMehrBtn');
  if (await mehrBtn.isVisible() && (await mehrBtn.getAttribute('aria-expanded')) !== 'true') {
    await mehrBtn.click();
    await ruhe(page, 150);
  }
  const res = await page.evaluate(() => {
    const vis = (id) => {
      const el = document.getElementById(id);
      return Boolean(el && !el.hidden && !el.closest('[hidden]'));
    };
    return {
      noShow: vis('bkActionNoShowBtn'),
      korrektur: vis('bkActionKorrekturBtn'),
      ausfall: vis('bkActionAusfallBtn'),
      abschluss: vis('bkActionStartBtn'),
      zurueck: vis('bkActionZurueckBtn'),
      stornoKnopf: Boolean(document.querySelector('#bkRxZuzahlungWarn [data-zuzahl="undo"]')),
      rechnungKnopf: Boolean(document.querySelector('#bkRxZuzahlungWarn [data-zuzahl="rechnung"]')),
    };
  });
  await page.locator('#bkActionModal').getByRole('button', { name: '✕' }).first().click();
  await page.locator('#bkActionModal').waitFor({ state: 'hidden' });
  return res;
}

const server = await starteServer();
const browser = await starteBrowser();
const erg = {};

try {
  // 1. EMPFANG (employee + abrechnung, ist_behandler = false)
  const empf = await oeffneDashboard(browser, {
    basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, design: 'alt',
    rolle: 'employee',
    fixtureAnpassen: physioAnpassen({ mitAbrechnung: true, istBehandler: false }),
  });
  const empfKonsole = konsoleBeobachten(empf.page);
  await empf.page.evaluate(() => window.switchPanel('rechnungen'));
  await ruhe(empf.page, 500);
  const empfRechnungen = await empf.page.evaluate(() => document.getElementById('panel-rechnungen')?.classList.contains('active'));
  assert.equal(empfRechnungen, true, 'Empfang mit abrechnung erreicht Rechnungen-Panel');

  const empf302Menue = await empf.page.locator('#sidebarNav [data-panel="abrechnung"], #sidebarNav [data-id="abrechnung"]').count();
  assert.equal(empf302Menue, 0, 'Empfang sieht keinen §302-Menüeintrag in der Sidebar');

  await empf.page.evaluate(() => window.switchPanel('calendar'));
  await ruhe(empf.page, 500);
  const eFremdOffen = await oeffneTermin(empf.page, 'FremdOffen');
  assert.equal(eFremdOffen.noShow, true, 'R1: Empfang sieht „Nicht erschienen“ auf fremdem Termin');
  assert.equal(eFremdOffen.abschluss, false, 'Empfang darf fremden Termin nicht abschließen');
  assert.equal(eFremdOffen.stornoKnopf, true, 'R2 Option B: Empfang mit abrechnung sieht Zuzahlung-Storno');

  const eFremdNoShow = await oeffneTermin(empf.page, 'FremdNoShow');
  assert.equal(eFremdNoShow.korrektur, true, 'R1: Empfang sieht „Doch behandelt“ auf fremdem No-Show');
  assert.equal(eFremdNoShow.ausfall, true, 'R2 Option B: Empfang mit abrechnung sieht Ausfallrechnung');
  assert.deepEqual(empf.protokoll.seitenfehler, [], 'Empfang: keine Seitenfehler');
  assert.equal(konsoleAuswerten(empfKonsole, 'Empfang'), true, 'Empfang: Konsole sauber');
  await empf.kontext.close();
  erg.empfang = { rechnungen: empfRechnungen, s302Menue: empf302Menue, fremdOffen: eFremdOffen, fremdNoShow: eFremdNoShow };

  // 2. THERAPEUT (employee ohne abrechnung, ist_behandler = true)
  const ther = await oeffneDashboard(browser, {
    basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1440, design: 'alt',
    rolle: 'employee',
    fixtureAnpassen: physioAnpassen({ mitAbrechnung: false, istBehandler: true }),
  });
  const therKonsole = konsoleBeobachten(ther.page);
  await ther.page.evaluate(() => window.switchPanel('rechnungen'));
  await ruhe(ther.page, 400);
  const therRechnungen = await ther.page.evaluate(() => document.getElementById('panel-rechnungen')?.classList.contains('active'));
  assert.equal(therRechnungen, false, 'Therapeut ohne abrechnung darf Rechnungen-Panel nicht öffnen');

  await ther.page.evaluate(() => window.switchPanel('calendar'));
  await ruhe(ther.page, 500);
  const tEigenOffen = await oeffneTermin(ther.page, 'EigenOffen');
  assert.equal(tEigenOffen.abschluss, true, 'Therapeut sieht „Sitzung abschließen“ am eigenen Termin');
  assert.equal(tEigenOffen.noShow, true, 'Therapeut sieht „Nicht erschienen“ am eigenen Termin');
  assert.equal(tEigenOffen.stornoKnopf, false, 'R2 Option B: Therapeut ohne abrechnung sieht keinen Zuzahlung-Storno');
  assert.equal(tEigenOffen.rechnungKnopf, true, 'Beleg-Anzeige bleibt für Therapeut sichtbar');

  const tFremdOffen = await oeffneTermin(ther.page, 'FremdOffen');
  assert.equal(tFremdOffen.abschluss, false, 'Therapeut darf fremden Termin nicht abschließen');

  const tFremdNoShow = await oeffneTermin(ther.page, 'FremdNoShow');
  assert.equal(tFremdNoShow.ausfall, false, 'R2 Option B: Therapeut ohne abrechnung sieht keine Ausfallrechnung');

  const tEigenHeute = await oeffneTermin(ther.page, 'EigenHeute');
  assert.equal(tEigenHeute.zurueck, true, 'E2: Therapeut sieht „Abschluss zurücknehmen“ am eigenen Termin heute');

  const tEigenGestern = await oeffneTermin(ther.page, 'EigenGestern', { gestern: true });
  assert.equal(tEigenGestern.zurueck, false, 'E2: Therapeut sieht „Abschluss zurücknehmen“ am Termin von gestern NICHT');

  assert.deepEqual(ther.protokoll.seitenfehler, [], 'Therapeut: keine Seitenfehler');
  assert.equal(konsoleAuswerten(therKonsole, 'Therapeut'), true, 'Therapeut: Konsole sauber');
  await ther.kontext.close();
  erg.therapeut = {
    rechnungen: therRechnungen, eigenOffen: tEigenOffen, fremdOffen: tFremdOffen,
    fremdNoShow: tFremdNoShow, eigenHeute: tEigenHeute, eigenGestern: tEigenGestern,
  };

  console.log(JSON.stringify({ ok: true, ...erg }));
} catch (err) {
  console.log(JSON.stringify({ ok: false, fehler: err.message, ...erg }));
  process.exitCode = 1;
} finally {
  await browser.close();
  await server.close?.();
}
process.exit(process.exitCode ?? 0);
