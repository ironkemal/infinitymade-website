/** Ergo-Verordnungen ins echte Dashboard bringen, mit erfundenen Daten (E11a): Import aus einer Datei (Vorlage, Vorschau
 *  mit Fehlern, Übernahme) und Barcode Muster 13 (Blankofrage, dieselben Felder wie von Hand).
 *  Aufruf: node tools/browser-probe/ergo-import-probe.mjs   (eigener Port 8191, PROBE_BILD=<Ordner> legt Bilder ab) */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8207';
const PATIENT = '20000000-0000-4000-8000-000000000002';
const einschub = `Object.assign(tabellen.leads.find((x) => x.id === '${PATIENT}'), { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', birth_date: '1950-02-01',
  versichertennummer: 'A123456780', krankenkasse: 'AOK', krankenkasse_ik: '104212505', versichertenstatus: '10000' });`;
const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", einschub]) assert.ok(neu.includes(m), 'Fixture-Anker fehlt');
  return neu;
};

const GRUND = { Nachname: 'Muster', Vorname: 'Erika', Geburtsdatum: '01.02.1950', Ausstellungsdatum: '01.10.2026', LANR: '123456601', BSNR: '123456700', Diagnosegruppe: 'SB1',
  'ICD-10': 'M18.1', Leitsymptomatik: 'a', 'Heilmittel 1': 'MFB', 'Einheiten 1': '10', Frequenz: '1x wöchentlich', Entlassmanagement: 'nein' };
const BEGONNEN = { 'Schon erbracht 1': '3', 'Erster Behandlungstag': '05.10.2026', 'Letzter Behandlungstag': '14.10.2026', 'Zuzahlung kassiert': '27,79' };
const ZEILEN = [
  BEGONNEN,
  { Ausstellungsdatum: '02.10.2026', Diagnosegruppe: 'PS3', 'ICD-10': 'F20.0', Blanko: 'ja', 'Heilmittel 1': '', 'Einheiten 1': '', Frequenz: '' },
  { Ausstellungsdatum: '05.10.2026', Diagnosegruppe: 'WS' }, { Ausstellungsdatum: '06.10.2026', 'Heilmittel 1': 'KG' }, { Ausstellungsdatum: '07.10.2026', 'Einheiten 1': '' }, BEGONNEN,
].map((z) => ({ ...GRUND, ...z }));
const KOPF = [...new Set(ZEILEN.flatMap((z) => Object.keys(z)))];
const CSV = `${KOPF.join(';')}\n${ZEILEN.map((z) => KOPF.map((s) => z[s] ?? '').join(';')).join('\n')}\n`;

/** Muster 13 mit 33 Feldern, Kopf wie im KBV-Handbuch; Heilmittelart 4 = Ergotherapie. */
const BARCODE = ['13', '', '10', 'Muster', 'Erika', '19500201', '20281231', '104212505', 'A123456780', '1', '00', '00', '123456700', '123456601', '20261001', '4',
  'M18.1 G R', '', 'SB1', 'a', '', 'MFB', '10', '', '', '', '', '', '', '1x wöchentl.', '1', '0', ''].join('\t');

const server = await starteServer(), browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
async function bild(/** @type {any} */ page, /** @type {string} */ name) {
  if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' });
}
async function seite(/** @type {any} */ o) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', hoehe: o.breite < 600 ? 844 : 900, ...o, fixtureAnpassen });
  app.page.setDefaultTimeout(8000);
  const /** @type {any[]} */ gesendet = [];
  await app.page.route('**/api/rezept/confirm', (r) => { gesendet.push(r.request().postDataJSON()); return r.fulfill({ json: { success: true, prescription_id: `rx-${gesendet.length}` } }); });
  return Object.assign(app, { gesendet, beobachtung: konsoleBeobachten(app.page) });
}
async function zu(/** @type {any} */ app, /** @type {string} */ was) {
  assert.deepEqual([...app.protokoll.seitenfehler, ...app.beobachtung.fehler], [], `${was}: Konsole`);
  await app.kontext.close();
}
/** Nichts ragt über den Rand, Schaltflächen sind an Handy und Tablet groß genug. */
async function pruefeDialog(/** @type {any} */ page, /** @type {string} */ was) {
  const r = await page.evaluate(() => {
    const box = /** @type {HTMLElement} */ (document.querySelector('#verordnungImportModal [role=dialog]')), rand = document.documentElement.clientWidth;
    const alle = [...box.querySelectorAll('td, button, label, select, p')].filter((e) => e.getClientRects().length);
    return { ueber: document.documentElement.scrollWidth - rand, raus: alle.filter((e) => e.getBoundingClientRect().right > rand + 1).map((e) => e.outerHTML.slice(0, 80)),
      klein: alle.filter((e) => rand < 1000 && e.tagName === 'BUTTON' && e.getBoundingClientRect().height < 43.5).map((e) => e.outerHTML.slice(0, 80)) };
  });
  assert.ok(r.ueber <= 1 && !r.raus.length, `${was}: ragt über den Rand ${JSON.stringify(r)}`);
  assert.deepEqual(r.klein, [], `${was}: Schaltflächen unter 44 px`);
}

async function importlauf(/** @type {{ breite: number, theme: string }} */ o) {
  const name = `${o.breite}-${o.theme}`, app = await seite(o), { page } = app;
  assert.ok(await wechsle(page, 'kunden'));
  await page.evaluate(() => document.getElementById('csvImportBtn')?.click());
  await page.getByText('Offene Verordnungen importieren (Ergotherapie)').click();
  const dialog = page.locator('#verordnungImportModal');
  await dialog.getByText('Vorlage herunterladen (Ergotherapie)').waitFor();
  await pruefeDialog(page, `${name} Start`); await bild(page, `${name}-1-start`);
  const [vorlage] = await Promise.all([page.waitForEvent('download'), dialog.getByText('Vorlage herunterladen (Ergotherapie)').click()]);
  assert.match(vorlage.suggestedFilename(), /ergo/i);
  const inhalt = await readFile(await vorlage.path(), 'utf8');
  assert.match(inhalt, /Leitsymptomatik/); assert.doesNotMatch(inhalt, /Wagner|Nagel|Fuß|Podolog/i);
  await dialog.locator('[data-pi=datei]').setInputFiles({ name: 'alt.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) });
  await dialog.locator('[data-pi=weiter]').click();
  await dialog.locator('tbody tr').first().waitFor(); await ruhe(page, 200);
  assert.equal(await dialog.locator('tbody tr').count(), 6);
  for (const text of ['noch 7 von 10', '„WS“ gibt es in der Ergotherapie nicht', '„KG“ ist kein eindeutiges Heilmittel', 'Einheiten fehlen']) assert.ok((await dialog.locator('tbody').innerText()).includes(text), `${name}: ${text}`);
  await pruefeDialog(page, `${name} Vorschau`); await bild(page, `${name}-2-vorschau`);
  await dialog.locator('tbody tr').last().scrollIntoViewIfNeeded(); await bild(page, `${name}-3-vorschau-fehler`);
  const los = dialog.locator('[data-pi=los]');
  assert.equal(await los.isDisabled(), true, 'erst nach der Bestätigung');
  await dialog.locator('[data-pi=bestaetigt]').check(); await los.click();
  await dialog.getByText('Verordnungen übernommen.').waitFor();
  assert.equal(app.gesendet.length, 2, 'Fehler und doppelte Zeile bleiben draußen');
  await pruefeDialog(page, `${name} Ende`); await bild(page, `${name}-4-ende`);
  await dialog.locator('[data-pi=fertig]').click(); assert.equal(await dialog.count(), 0);
  ok(`${name}: Vorlage, Vorschau mit Fehlern, zwei von sechs Zeilen übernommen`);
  await zu(app, name);
}

async function barcode(/** @type {{ breite: number, theme: string }} */ o) {
  const name = `${o.breite}-${o.theme}-barcode`, app = await seite(o), { page } = app;
  await page.evaluate(async (/** @type {string} */ text) => {
    // Dieselben Modulfassungen wie die Seite, sonst lägen Maske und Bestätigung in zwei Instanzen.
    const von = async (/** @type {string} */ datei, /** @type {string} */ modul) => { const m = (await (await fetch(datei)).text()).match(new RegExp(`${modul}\\.js\\?v=[a-z0-9]+`)); return import(`/module/${m?.[0]}`); };
    const { parseMuster13Barcode } = await von('/module/rezept-barcode-scan.js', 'rezept-barcode');
    const { uebernehmeRezeptInMaske } = await von('/module/rezept-barcode-dialog.js', 'rezept-in-maske');
    await uebernehmeRezeptInMaske({ ...parseMuster13Barcode(text), quelle: 'barcode' }, { oeffneMaske: () => /** @type {any} */ (window).openRezeptModal(null, null), patienten: () => [] });
  }, BARCODE);
  const frage = page.locator('#rzBlankoFrage'); await frage.waitFor(); await frage.scrollIntoViewIfNeeded(); await ruhe(page, 200);
  assert.equal(await page.locator('#rzBlankoPapier_ja').isChecked() || await page.locator('#rzBlankoPapier_nein').isChecked(), false, 'nichts vorausgewählt');
  const masse = await frage.evaluate((e) => ({ rechts: e.getBoundingClientRect().right <= document.documentElement.clientWidth, klein: [...e.querySelectorAll('label')].filter((l) => l.getBoundingClientRect().height < 43.5).length }));
  assert.deepEqual(masse, { rechts: true, klein: 0 }, `${name}: Blankofrage`);
  await bild(page, `${name}-1-blankofrage`);
  await page.locator('#rzBlankoPapier_ja').check(); assert.equal(await page.locator('#rzBlanko').isChecked(), true);
  await page.locator('#rzBlankoPapier_nein').check(); assert.equal(await page.locator('#rzBlanko').isChecked(), false);
  ok(`${name}: Blanko entscheidet der Mensch, Frage und Maske bleiben gleich`);
  await zu(app, name);
}

try {
  const lauf = await Promise.allSettled([
    importlauf({ breite: 1280, theme: 'hell' }), importlauf({ breite: 390, theme: 'hell' }), importlauf({ breite: 390, theme: 'dunkel' }), importlauf({ breite: 1280, theme: 'dunkel' }), importlauf({ breite: 820, theme: 'hell' }),
    barcode({ breite: 1280, theme: 'hell' }), barcode({ breite: 390, theme: 'dunkel' }),
  ]);
  const rot = lauf.filter((l) => l.status === 'rejected');
  for (const r of rot) console.log('FEHL', String(r.reason?.stack || r.reason).split('\n').slice(0, 14).join('\n'));
  console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
  if (rot.length) process.exitCode = 1;
} finally { await browser.close(); await server.stop(); }
