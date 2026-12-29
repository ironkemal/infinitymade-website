/**
 * logo-gruppe-probe.mjs — Hinweis bei Gruppen mit mehr als fünf Teilnehmern, im echten Terminfenster mit erfundenen Daten.
 * Anlegen, Nachtragen, Speichern in der Logopädie; Physio, Ergo, Podologie ohne Hinweis und ohne Frage.
 * Aufruf: REDESIGN_PORT=8344 node tools/browser-probe/logo-gruppe-probe.mjs   (PROBE_BILD=<Ordner> legt Bilder ab)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer } from '../redesign-harness.mjs';

process.env.REDESIGN_PORT ||= '8344';
const ORDNER = process.env.PROBE_BILD;
if (ORDNER) mkdirSync(ORDNER, { recursive: true });
const OWNER = '10000000-0000-4000-8000-000000000001', LEISTUNG = '30000000-0000-4000-8000-000000000001', KOPF = '40000000-0000-4000-8000-0000000009';
const HINWEIS = '#bkGroupHausbesuchHinweis';
const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** @param {{ sektor?: string, design?: string, theme?: string, breite?: number, gebucht?: number }} [o]  gebucht: Teilnehmer der vorhandenen Gruppe */
async function seite({ sektor = 'logopaedie', design = 'neu', theme = 'hell', breite = 1280, gebucht = 0 } = {}) {
  const einschub = `
tabellen.profiles[0].sector = '${sektor}';
const gruppe = { owner_id: '${OWNER}', user_id: '${OWNER}', service_id: '${LEISTUNG}', status: 'confirmed', start_time: '2026-10-26T09:00:00Z', end_time: '2026-10-26T09:45:00Z', hausbesuch: false };
tabellen.bookings.push({ ...gruppe, id: '${KOPF}00', is_group: true, group_capacity: 8, customer_name: 'Gruppe: Probe' },
  ...tabellen.leads.slice(0, ${gebucht}).map((l, i) => ({ ...gruppe, id: '${KOPF}1' + i, group_parent_id: '${KOPF}00', lead_id: l.id, customer_name: l.title })));
window.__kopf = clone(tabellen.bookings.find((b) => b.id === '${KOPF}00'));
window.__geschrieben = [];
window.__rsAntwort = ({ tabelle, schreib, daten }) => {
  if (tabelle !== 'bookings' || !schreib) return undefined;
  window.__geschrieben.push([schreib, clone(daten)]);
  if (schreib === 'insert') for (const z of [daten].flat()) tabellen.bookings.push({ id: 'neu' + tabellen.bookings.length, ...z });
  return { data: { id: 'neuer-kopf' }, error: null };
};
`;
  const app = await oeffneDashboard(browser, { basis: server.basis, theme, design, breite, hoehe: breite < 600 ? 844 : 900,
    fixtureAnpassen: (/** @type {string} */ f) => f.replace('const wertAn = ', () => `${einschub}\nconst wertAn = `) });
  app.page.setDefaultTimeout(8000);
  await app.page.route('**/api/booking/termin-pruefen', (/** @type {any} */ r) => r.fulfill({ json: { konflikte: [], vorschlaege: [] } }));
  return { ...app, zu: async () => { assert.deepEqual(app.protokoll.seitenfehler, []); await app.kontext.close(); } };
}
const geschrieben = (/** @type {any} */ page) => page.evaluate(() => /** @type {any} */ (window).__geschrieben);
const trotzdem = (/** @type {any} */ page) => page.getByRole('button', { name: 'Trotzdem eintragen', exact: true });
const abbrechen = (/** @type {any} */ page, /** @type {string} */ name) => page.getByRole('button', { name, exact: true }).locator('visible=true').last();

async function neueGruppe(/** @type {any} */ page) {
  await page.evaluate(() => /** @type {any} */ (window).openBookingModal(null));
  await page.evaluate((/** @type {string} */ id) => {
    const s = /** @type {any} */ (document.getElementById('bkService')); s.value = id; s.dispatchEvent(new Event('change', { bubbles: true }));
    const e = /** @type {any} */ (document.getElementById('bkEmployee')); if (!e.value) { e.selectedIndex = e.options.length - 1; e.dispatchEvent(new Event('change', { bubbles: true })); }
    const g = /** @type {any} */ (document.getElementById('bkIsGroup')); document.getElementById('bkGroupBlock').style.display = 'block';   // andere Bereiche: Gruppenleistung nachgestellt
    g.checked = true; g.dispatchEvent(new Event('change', { bubbles: true }));
    const k = /** @type {any} */ (document.getElementById('bkGroupCapacity')); k.value = '8'; k.dispatchEvent(new Event('change', { bubbles: true }));
  }, LEISTUNG);
  await page.locator('#bkStart').fill('2026-10-27T10:00');
}
async function fuegeHinzu(/** @type {any} */ page, /** @type {number} */ nr) {
  const lead = await page.evaluate((/** @type {number} */ n) => /** @type {any} */ (window).bkAllLeads.find((/** @type {any} */ l) => l.id.endsWith(`00${n}`)), nr);
  await page.locator('#bkGroupPatientSearch').fill(lead.last_name);
  await page.locator(`#bkGroupPatientList li[data-id="${lead.id}"]`).click();
}
const zaehler = (/** @type {any} */ page, /** @type {number} */ n) => page.locator('#bkGroupCount', { hasText: new RegExp(`^${n}$`) }).waitFor().catch(async () => assert.fail(`Teilnehmer: ${await page.locator('#bkGroupParticipantsSection').innerText()}, erwartet ${n}`));

async function anlegen(/** @type {any} */ o) {
  const name = `${o.design}-${o.theme}-${o.breite}`, a = await seite(o), { page } = a;
  await neueGruppe(page);
  assert.equal(await page.locator(HINWEIS).isVisible(), false, 'Kapazität 8 allein');
  for (let n = 1; n <= 5; n++) await fuegeHinzu(page, n);
  await zaehler(page, 5);
  assert.equal(await page.locator(HINWEIS).isVisible(), false, '5 Teilnehmer');
  await fuegeHinzu(page, 6); await zaehler(page, 6);
  await page.locator(HINWEIS, { hasText: 'Gruppe mit 6 Teilnehmern: Die Krankenkasse zahlt Gruppentherapie nur bis 5 Personen.' }).waitFor();
  await page.locator(HINWEIS).scrollIntoViewIfNeeded();
  const m = await page.evaluate((/** @type {string} */ s) => { const r = document.querySelector(s).getBoundingClientRect(); return { rechts: r.right, breite: document.documentElement.clientWidth, seite: document.documentElement.scrollWidth }; }, HINWEIS);
  assert.ok(m.rechts <= m.breite && m.seite <= m.breite + 1, `${name}: Überlauf ${JSON.stringify(m)}`);
  if (ORDNER) { await page.waitForTimeout(350); await page.screenshot({ path: join(ORDNER, `hinweis-${name}.png`) }); }
  await page.locator('#bkSaveBtn').click();
  await trotzdem(page).waitFor();
  if (ORDNER) { await page.waitForTimeout(350); await page.screenshot({ path: join(ORDNER, `frage-${name}.png`) }); }
  await abbrechen(page, 'Termin ändern').click();
  await ruhe(page, 200);
  assert.deepEqual(await geschrieben(page), [], 'abgebrochen: nichts gespeichert');
  await page.locator('.remove-local-part-btn').last().click(); await zaehler(page, 5);
  assert.equal(await page.locator(HINWEIS).isVisible(), false, 'wieder 5');
  await fuegeHinzu(page, 6); await zaehler(page, 6);
  await page.locator('#bkSaveBtn').click();
  await trotzdem(page).click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  const w = await geschrieben(page);
  assert.deepEqual([w[0][1].group_capacity, w[1][1].length], [8, 6]);
  await a.zu(); ok(`${name}: 5 ohne, 6 mit Hinweis, Abbruch speichert nichts, „Trotzdem eintragen“ speichert 6`);
}

async function aendern() {
  const a = await seite({ gebucht: 5 }), { page } = a;
  await page.evaluate(() => /** @type {any} */ (window).openBookingModal(/** @type {any} */ (window).__kopf));
  await zaehler(page, 5);
  assert.equal(await page.locator(HINWEIS).isVisible(), false);
  await fuegeHinzu(page, 6);
  await trotzdem(page).waitFor();
  if (ORDNER) { await page.waitForTimeout(350); await page.screenshot({ path: join(ORDNER, 'nachtragen.png') }); }
  await abbrechen(page, 'Abbrechen').click();
  await ruhe(page, 200);
  assert.deepEqual(await geschrieben(page), []);
  await fuegeHinzu(page, 6);
  await trotzdem(page).click();
  await zaehler(page, 6);
  await page.locator(HINWEIS, { hasText: 'Gruppe mit 6 Teilnehmern' }).waitFor();
  assert.deepEqual((await geschrieben(page)).map((/** @type {any} */ z) => z[0]), ['insert']);
  await page.locator('#bkSaveBtn').click();
  await trotzdem(page).click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  assert.deepEqual((await geschrieben(page)).map((/** @type {any} */ z) => z[0]), ['insert', 'update', 'update']);
  await a.zu(); ok('Ändern: Nachtragen des 6. fragt vor dem Eintragen, Speichern fragt erneut');
}

async function andere() {
  for (const sektor of ['physiotherapy', 'ergotherapie', 'podologie']) {
    const a = await seite({ sektor }), { page } = a;
    await neueGruppe(page);
    for (let n = 1; n <= 6; n++) await fuegeHinzu(page, n);
    await zaehler(page, 6);
    assert.equal(await page.locator(HINWEIS).isVisible(), false, sektor);
    await page.locator('#bkSaveBtn').click();
    await page.locator('#bookingModal').waitFor({ state: 'hidden' });
    assert.equal((await geschrieben(page))[1][1].length, 6, sektor);
    await a.zu(); ok(`${sektor}: 6 Teilnehmer ohne Hinweis und ohne Frage gespeichert`);
  }
}

try {
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) await anlegen({ design, theme, breite });
  await aendern();
  await andere();
  console.log(`Alle ${anzahl} Prüfungen bestanden.`);
} finally { await browser.close(); await server.stop(); }
