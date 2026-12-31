/**
 * Abweichender Rechnungsempfänger mit dem echten Dashboard und erfundenen Werten (0211): zu, Pflichtfelder, Firma mit
 * unterschriebener Einwilligung, Angehörige, geänderter Empfänger, Speicherfehler, Datenbank ohne die Spalten.
 * Aufruf: node tools/browser-probe/rechnungsempfaenger-probe.mjs   (eigener Port 8221, PROBE_BILD=<Ordner> für Bilder)
 */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

const LEER = "{ rechnung_an_art: null, rechnung_an_beziehung: null, rechnung_an_name: null, rechnung_an_strasse: null, rechnung_an_plz: null, rechnung_an_ort: null, rechnung_an_email: null, rechnung_an_nachweis_am: null, rechnung_an_kostenuebernahme_am: null }";
const ANWENDEN = `
;tabellen.leads.forEach((l) => Object.assign(l, ${LEER}));
tabellen.patient_consents = [];
globalThis.__geschrieben = [];
globalThis.__rsAntwort = ({ tabelle, schreib, daten }) => {
  if (!schreib || !['leads', 'patient_consents'].includes(tabelle)) return undefined;
  if (globalThis.__serverFehler && daten.rechnung_an_art) return { data: null, error: { message: 'Verbindung unterbrochen (erfunden)' } };
  globalThis.__geschrieben.push({ tabelle, daten });
  if (tabelle === 'patient_consents') { tabellen.patient_consents.push({ ...daten, id: 'c1', revoked_at: null }); return { data: null, error: null }; }
  const l = tabellen.leads.find((x) => x.id === globalThis.__lead); Object.assign(l, daten); return { data: l, error: null };
};
`;
process.env.REDESIGN_PORT ||= '8221';
const server = await starteServer(), browser = await starteBrowser(), BILD = process.env.PROBE_BILD;
let rot = 0;

async function fall(name, { breite, theme, daten = ANWENDEN }, ablauf) {
  if (process.env.PROBE_FALL && !name.startsWith(process.env.PROBE_FALL)) return;
  const { page, kontext } = await oeffneDashboard(browser, { basis: server.basis, breite, hoehe: 900, theme, design: 'neu',
    fixtureAnpassen: (/** @type {string} */ f) => `${f.replace('log.rpc.push(name);', "log.rpc.push(name); if (name === 'rechnung_dritter_fehler') return { data: globalThis.__dritterFehler || null, error: null };")}\n;tabellen.profiles[0].sector = 'physiotherapy';${daten}` });
  const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /Verbindung unterbrochen \(erfunden\)/, grund: 'Der Speicherfehler wird absichtlich ausgelöst.' }] });
  page.setDefaultTimeout(8000);
  try { await ablauf(page, name); assert.deepEqual(konsole.fehler, []); console.log(`OK ${name}`); }
  catch (e) { rot += 1; console.error(`FEHLER ${name}: ${/** @type {Error} */ (e).message.slice(0, 600)}`); if (BILD) await page.screenshot({ path: `${BILD}/ROT-${name}.png` }); }
  finally { await kontext.close(); }
}
const bild = async (page, name) => { if (BILD) { await page.locator('#reEinwilligung').scrollIntoViewIfNeeded(); await page.screenshot({ path: `${BILD}/${name}.png`, animations: 'disabled' }); } };
const LEAD = '20000000-0000-4000-8000-000000000002';
/** Patientenliste → Person → „Angaben bearbeiten“, wie die Praxis es tut. */
async function oeffne(page) {
  await wechsle(page, 'kunden');
  await page.evaluate((id) => { /** @type {any} */ (globalThis).__lead = id; }, LEAD);
  const zeile = page.locator(`[data-ga-id="${LEAD}"]`).first();
  if (await zeile.isVisible()) await zeile.click();   // Handy: beim zweiten Mal steht die Person schon offen
  // Kommen Daten der Akte erst nach dem Öffnen an, schließt sich das Menü: noch einmal, wie ein Mensch es täte.
  for (let i = 0; ; i++) {
    await ruhe(page, 300);
    await page.locator('#patDetail').getByRole('button', { name: 'Mehr' }).click();
    try { await page.getByText('Angaben bearbeiten', { exact: true }).click({ timeout: 2000 }); break; } catch (e) { if (i === 3) throw e; }
  }
  await page.locator('#leadModal').waitFor(); await ruhe(page, 300);
}
const speichere = async (page) => { await page.click('#leadSaveBtn'); await ruhe(page, 600); };
const geschrieben = (page) => page.evaluate(() => /** @type {any} */ (globalThis).__geschrieben);
const offen = (page) => page.locator('#leadModal').isVisible();

async function firma(page, name) {
  await oeffne(page);
  assert.equal(await page.locator('#reFelder').isVisible(), false, 'im Normalfall nur ein Haken');
  await page.getByLabel('Rechnung geht an eine andere Person oder Firma').check();
  await page.selectOption('#reArt', 'firma');
  assert.equal(await page.locator('#reBeziehungFeld').isVisible(), false);
  await speichere(page);
  assert.ok(await offen(page), 'ohne Namen nicht gespeichert'); assert.deepEqual(await geschrieben(page), []);
  await page.fill('#reName', 'Muster <b>GmbH</b>'); await page.fill('#reStrasse', 'Werkstr. 1'); await page.fill('#rePlz', '53721'); await page.fill('#reOrt', 'Siegburg');
  assert.match(await page.locator('#reText').innerText(), /Muster <b>GmbH<\/b>, Werkstr\. 1, 53721 Siegburg/);
  const w = page.viewportSize().width;
  const schlecht = await page.locator('#lead-rechnung-an').evaluate((el, b) => [...el.querySelectorAll('button, input, select, p, div')].filter((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && (r.left < 0 || r.right > b + 0.5); }).length, w);
  assert.equal(schlecht, 0, 'nichts ragt aus dem Bild');
  await bild(page, name);
  await page.fill('#reZustimmung', '2026-10-01');
  await speichere(page);
  assert.equal(await offen(page), false);
  const g = await geschrieben(page), e = g.find((x) => x.tabelle === 'patient_consents').daten;
  assert.ok(!('rechnung_an_art' in g[0].daten), 'Stammdaten werden getrennt geschrieben');
  assert.equal(g[1].daten.rechnung_an_art, 'firma');
  assert.deepEqual([e.consent_type, e.empfaenger, e.text_version, e.signed_rolle, e.text_sha256.length], ['schweigepflicht', 'Muster <b>GmbH</b>, Werkstr. 1, 53721 Siegburg', 'rechnung-dritte-firma-v1', 'patient', 64]);
  // Wieder öffnen: Einwilligung liegt vor; anderer Empfänger braucht eine neue
  await oeffne(page);
  assert.ok(await page.locator('#reVorhanden').isVisible()); assert.equal(await page.locator('#reNeu').isVisible(), false);
  await page.fill('#reName', 'Andere GmbH');
  assert.ok(await page.locator('#reNeu').isVisible());
  // Haken weg: alle Felder leer
  await page.getByLabel('Rechnung geht an eine andere Person oder Firma').uncheck(); await speichere(page);
  const letzte = (await geschrieben(page)).at(-1).daten;
  assert.ok(Object.keys(letzte).length === 9 && Object.values(letzte).every((v) => v === null));
}
async function person(page, name) {
  await oeffne(page);
  await page.getByLabel('Rechnung geht an eine andere Person oder Firma').check();
  await page.fill('#reName', 'Otto Zahler'); await page.fill('#reStrasse', 'Weg 2'); await page.fill('#rePlz', '53721'); await page.fill('#reOrt', 'Siegburg');
  await page.selectOption('#reBeziehung', 'betreuung'); assert.ok(await page.locator('#reNachweis').isVisible());
  await page.fill('#reNachweis', '2026-10-01'); assert.equal(await page.locator('#reEinwilligung').isVisible(), false, 'mit Nachweis keine Einwilligung nötig');
  await page.selectOption('#reBeziehung', 'andere'); assert.ok(await page.locator('#reEinwilligung').isVisible());
  await bild(page, name);
  await page.evaluate(() => { /** @type {any} */ (globalThis).__serverFehler = true; });
  await speichere(page);
  await page.getByText('der Rechnungsempfänger nicht').first().waitFor();
}
async function ohneSpalten(page) {
  await oeffne(page);
  assert.equal(await page.locator('#lead-rechnung-an').isVisible(), false);
  await speichere(page);
  assert.equal(await offen(page), false); assert.equal((await geschrieben(page)).length, 1, 'ohne Spalten kein Schreibversuch');
}
/** Rechnungsweg: Liste nennt den Empfänger, Editor zeigt und ändert ihn, Sperre gilt überall, Mail an andere Adresse geht, Storno heißt Storno. */
const RECHNUNGEN = `${ANWENDEN}
;{ const p = { rechnung_an_art: 'person', rechnung_an_beziehung: 'andere', rechnung_an_name: 'Otto Zahler', rechnung_an_strasse: 'Weg 2', rechnung_an_plz: '53721', rechnung_an_ort: 'Siegburg', rechnung_an_email: 'otto@example.com' };
Object.assign(tabellen.leads.find((l) => l.id === '${LEAD}'), p);
const snap = { art: 'dritter', typ: 'person', name: 'Otto Zahler', strasse: 'Weg 2', plzOrt: '53721 Siegburg', bezug: ['Leistungsempfänger: Test'], email: 'otto@example.com' };
tabellen.invoices.forEach((r) => Object.assign(r, { patient_id: '${LEAD}', line_items: [{ title: 'Massage', quantity: 1, unit_price: 40 }], empfaenger_snapshot: snap }));
Object.assign(tabellen.invoices[2], { storno_von: tabellen.invoices[5].id }); }
globalThis.print = () => { globalThis.__druck = (globalThis.__druck || 0) + 1; };
`;
async function rechnung(page) {
  const g = /** @type {(f: string) => Promise<any>} */ ((f) => page.evaluate(f));
  await wechsle(page, 'rechnungen'); await ruhe(page, 500);
  assert.ok(await page.getByText('an Otto Zahler').first().isVisible(), 'Liste nennt den Empfänger');
  // Editor: Empfänger sichtbar, Ausnahme für diese eine Rechnung, Weg zur Akte
  await page.click('#invNewBtn'); await page.selectOption('#invPatientSelect', LEAD); await page.selectOption('#invZahlerSelect', 'privat');
  await page.locator('#invEmpfaenger').getByText('Otto Zahler').waitFor();
  if (BILD) await page.screenshot({ path: `${BILD}/editor-${page.viewportSize().width}.png` });
  await page.getByLabel('Diese Rechnung an die Patientin bzw. den Patienten').check();
  assert.equal(await page.locator('#invZielName').innerText(), 'Patientin bzw. Patient');
  await page.click('#invZielAendern'); await page.locator('#leadModal').waitFor();
  assert.equal(await page.inputValue('#reName'), 'Otto Zahler');
  await page.fill('#reName', 'Olga Zahler'); await page.evaluate((id) => { /** @type {any} */ (globalThis).__lead = id; }, LEAD);
  await speichere(page); await page.locator('#invEmpfaenger label').waitFor();
  await page.getByLabel('Diese Rechnung an die Patientin bzw. den Patienten').uncheck();
  assert.equal(await page.locator('#invZielName').innerText(), 'Olga Zahler', 'Änderung kommt ohne Neuladen an');
  await page.selectOption('#invZahlerSelect', 'gkv'); await ruhe(page, 200);
  assert.equal(await page.locator('#invEmpfaenger').isVisible(), false, 'GKV-Zuzahlung bleibt beim Patienten');
  await page.click('#invCancelBtn');
  const zeige = async (/** @type {number} */ i) => { if (await page.locator('#invView').isVisible()) { await wechsle(page, 'dashboard'); await wechsle(page, 'rechnungen'); await ruhe(page, 300); } await page.locator(`#panel-rechnungen [data-id="60000000-0000-4000-8000-00000000000${i}"]`).filter({ visible: true }).first().click(); await page.locator('#invView').waitFor(); await ruhe(page, 200); };
  // Mail: andere Adresse verlangt die Bestätigung, und sie ist zu sehen
  await zeige(2); await page.click('#invvMailBtn'); await page.locator('#rmAn').waitFor();
  assert.equal(await page.locator('#rmBestaetigenFeld').isVisible(), false);
  await page.fill('#rmAn', 'andere@example.com');
  assert.ok(await page.locator('#rmBestaetigenFeld').isVisible(), 'Bestätigung sichtbar');
  await page.locator('#rmBody [data-rm-schliessen]').first().click();
  assert.equal(await page.locator('#invvDoctype').innerText(), 'Rechnung');
  await zeige(3);
  assert.match(await page.locator('#invvDoctype').innerText(), /^Stornorechnung$/i);
  assert.match(await page.locator('#invvStornoZu').innerText(), /zu Rechnung Nr\. RE-2026-106 vom /);
  if (BILD) await page.screenshot({ path: `${BILD}/storno-${page.viewportSize().width}.png` });
  // Gesperrter Empfänger: auch „Drucken“ im Editor kommt nicht daran vorbei
  await page.click('#invvPrintBtn'); await page.click('#confirmModalOk'); await ruhe(page, 400);   // Hinweis „Praxisangaben fehlen“
  const vorher = await g('globalThis.__druck || 0'); assert.ok(vorher > 0, 'ohne Sperre wird gedruckt');
  await g("globalThis.__dritterFehler = 'EINWILLIGUNG_FEHLT'; void 0");
  await zeige(5); assert.ok(await page.locator('#invvPrintBtn').isDisabled());
  await page.click('#invvEditBtn'); await page.locator('#invEditor').waitFor(); await ruhe(page, 300);
  await page.click('#invPrintBtn'); await ruhe(page, 500);
  assert.equal(await g('globalThis.__druck || 0'), vorher, 'gesperrt: kein Druck über den Editor');
}
try {
  await Promise.all([
    fall('rechnung-1280', { breite: 1280, theme: 'hell', daten: RECHNUNGEN }, rechnung),
    fall('rechnung-390', { breite: 390, theme: 'dunkel', daten: RECHNUNGEN }, rechnung),
    fall('firma-1280-hell', { breite: 1280, theme: 'hell' }, firma),
    fall('firma-390-dunkel', { breite: 390, theme: 'dunkel' }, firma),
    fall('person-1280-dunkel', { breite: 1280, theme: 'dunkel' }, person),
    fall('person-390-hell', { breite: 390, theme: 'hell' }, person),
    fall('ohne-spalten', { breite: 1280, theme: 'hell', daten: ANWENDEN.replace(/;tabellen\.leads\.forEach.*\n/, ';\n') }, ohneSpalten),
  ]);
  assert.equal(rot, 0, `${rot} Läufe gescheitert`);
  console.log('Alle Prüfungen bestanden.');
} finally { await browser.close(); await server.stop(); }
