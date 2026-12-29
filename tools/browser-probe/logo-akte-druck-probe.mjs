/**
 * logo-akte-druck-probe.mjs — Ausdruck der Behandlungsdokumentation (AK) aus dem echten Dashboard.
 * Knopf → Auswahl → Druckfenster → PDF mit Text je Seite. Nur erfundene Daten, kein Netz nach außen.
 * Aufruf: REDESIGN_PORT=8344 node tools/browser-probe/logo-akte-druck-probe.mjs   (PROBE_BILD=<Ordner> legt PDFs und Bilder ab)
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { oeffneDashboard, ruhe, starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8344';
const ORDNER = process.env.PROBE_BILD;
if (ORDNER) mkdirSync(ORDNER, { recursive: true });
const OWNER = '10000000-0000-4000-8000-000000000001', MITARB = '10000000-0000-4000-8000-000000000002', PAT = '20000000-0000-4000-8000-000000000001';
const F = '#dokuFenster';
const zahl = (/** @type {number} */ n) => String(n).padStart(2, '0');

/** Ein Eintrag mit beliebig vielen Fassungen, die letzte gilt. @param {number} nr @param {string[]} texte @param {any} [o] */
const eintrag = (nr, texte, o = {}) => texte.map((text, i) => ({
  id: `n${nr}-${i}`, eintrag_id: `e${nr}`, version: i + 1, ist_aktuell: i === texte.length - 1, owner_id: OWNER, lead_id: PAT, booking_id: null, prescription_id: null,
  datum: `2026-${zahl(8 + Math.floor(nr / 28))}-${zahl(1 + (nr % 28))}`, kategorie: 'behandlung', wichtig: false, text, verfasst_von: i % 2 ? OWNER : MITARB,
  created_at: `2026-${zahl(8 + Math.floor(nr / 28))}-${zahl(1 + (nr % 28))}T${zahl(8 + i)}:15:00Z`, storniert_am: null, storniert_von: null, storno_grund: null, ...(i === texte.length - 1 ? o : {}) }));
const KURZ = eintrag(1, ['Artikulation von „sch“ im Anlaut geübt.\nMutter war dabei.']);
const DREI = [...eintrag(1, ['Erster Stand: Wortebene 40 %.', 'Zweiter Stand: Wortebene 60 %.', 'Dritter Stand: Wortebene 65 %, Satzebene begonnen.']),
  ...eintrag(2, ['Schlucktraining mit <b>angedickter</b> Flüssigkeit.'], { storniert_am: '2026-08-04T07:30:00Z', storniert_von: OWNER, storno_grund: 'Eintrag gehört zu einem anderen Tag' })];
const LANG = `ANFANG ${'Ausführlicher Verlauf mit vielen Beobachtungen. '.repeat(160)}ENDE`;
const SECHZIG = Array.from({ length: 60 }, (_, i) => eintrag(i, i === 30 ? [LANG] : i % 10 === 0 ? [`Alt-${i}-`, `Nr-${i}- geändert.`] : [`Nr-${i}- ${'Übung und Beobachtung. '.repeat(1 + (i % 5) * 4)}`])).flat();
const TAUSEND = Array.from({ length: 1001 }, (_, i) => ({ ...eintrag(1, [`Nr-${i}-`])[0], id: `t${i}`, eintrag_id: `t${i}` }));

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** Dashboard mit Akte offen, Reiter „Dokumentation“. @param {any[]} notizen @param {any} [o] */
async function akte(notizen, { sektor = 'logopaedie', design = 'neu', theme = 'hell', breite = 1280, alt = false, ohneRecht = false } = {}) {
  const einschub = `
window.__ohneNotizen = ${ohneRecht};
Object.assign(tabellen.profiles[0], { sector: '${sektor}', business_name: 'Erfundene Praxis', street: 'Musterweg', house_number: '1', plz: '53721', city: 'Siegburg' });
Object.assign(tabellen.profiles[1], { owner_first_name: 'Mia', owner_last_name: 'Mitarbeiterin' });
Object.assign(tabellen, { behandlungsnotizen: ${JSON.stringify(notizen)}, patient_dokumente: [], prescription_sessions: [],
  patient_notes: ${alt ? `[{ id: 'p1', owner_id: '${OWNER}', lead_id: '${PAT}', therapist_notes: 'Sammeltext von früher', updated_at: '2026-06-01T09:00:00Z', geaendert_von: '${MITARB}' }]` : '[]'} });
window.__rsAntwort = ({ tabelle }) => (window.__kaputt === tabelle ? { data: null, error: { code: '57014', message: 'timeout' } } : undefined);
`;
  const app = await oeffneDashboard(browser, { basis: server.basis, rolle: ohneRecht ? 'employee' : 'owner', theme, design, breite, hoehe: breite < 600 ? 844 : 900, fixtureAnpassen: (/** @type {string} */ f) => {
    const neu = f.replace('const wertAn = ', () => `${einschub}\nconst wertAn = `).replace("module !== 'abrechnung'", "module !== 'abrechnung' && !(module === 'notes' && window.__ohneNotizen)");
    assert.ok(neu.includes('window.__kaputt') && neu.includes('window.__ohneNotizen'), 'Fixture-Anker fehlt');
    return neu;
  } });
  app.page.setDefaultTimeout(9000);
  const beobachtung = konsoleBeobachten(app.page);
  await app.page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), PAT);
  if (sektor !== 'podologie' && !ohneRecht) await app.page.locator('.pd-tab[data-tab="notes"]').click();   // Podologie und ohne Recht: Reiter fehlt
  return { ...app, zu: async (/** @type {boolean} */ mitFehler = false) => {
    assert.deepEqual(app.protokoll.seitenfehler, []);
    if (!mitFehler) assert.deepEqual(beobachtung.fehler, []);
    await app.kontext.close();
  } };
}
const KNOPF = '#pdDokuHost [data-doku="drucken"]';

/** Auswahl ausfüllen und drucken → Druckfenster. @param {any} page @param {{ von?: string, bis?: string, fassungen?: boolean }} [o] */
async function drucke(page, { von = '', bis = '', fassungen = true } = {}) {
  await page.locator(KNOPF).click();
  if (von) await page.locator(`${F} [data-von]`).fill(von);
  if (bis) await page.locator(`${F} [data-bis]`).fill(bis);
  if (!fassungen) await page.locator(`${F} [data-fassungen]`).uncheck();
  const [w] = await Promise.all([page.waitForEvent('popup'), page.locator(`${F} [data-drucken]`).click()]);
  await w.locator('tr.ende').waitFor();
  await page.locator(F).waitFor({ state: 'detached' });
  return w;
}

/** PDF; liefert den Text je Seite. @param {any} w @param {string} name */
async function pdf(w, name) {
  const roh = await w.pdf({ preferCSSPageSize: true });
  if (ORDNER) writeFileSync(join(ORDNER, `${name}.pdf`), roh);
  const doc = await getDocument({ data: new Uint8Array(roh), verbosity: 0 }).promise, seiten = [];
  for (let n = 1; n <= doc.numPages; n++) seiten.push((await (await doc.getPage(n)).getTextContent()).items.map((/** @type {any} */ i) => i.str).join(' ').replace(/\s+/g, ' '));
  seiten.forEach((s, i) => {
    assert.match(s, /Behandlungsdokumentation .*geb\. .*Zeitraum: .*Gedruckt am/, `${name}: Kopf fehlt auf Seite ${i + 1}`);
    assert.match(s, new RegExp(`Seite ${i + 1} von ${seiten.length}(?!\\d)`), `${name}: Seitenzahl fehlt auf Seite ${i + 1}`);
  });
  return seiten;
}

async function blaetter() {
  let a = await akte(KURZ, { alt: true });
  let s = await pdf(await drucke(a.page), 'kurz');
  assert.equal(s.length, 1);
  assert.match(s[0], /Artikulation von „sch“[\s\S]*Ältere Notiz: Therapeutennotizen[\s\S]*Sammeltext von früher[\s\S]*Ende der Behandlungsdokumentation: 2 Einträge, davon 1 ältere Notiz/);
  await a.zu(); ok('kurz: eine Seite, ältere Notiz gekennzeichnet');

  a = await akte(DREI);
  s = await pdf(await drucke(a.page), 'drei-fassungen');
  assert.match(s.join(' '), /Fassung 1 von 3: frühere Fassung[^F]*Mia Mitarbeiterin[\s\S]*Erster Stand[\s\S]*Fassung 2 von 3: frühere Fassung[^F]*Ines Inhaberin[\s\S]*Zweiter Stand[\s\S]*Fassung 3 von 3: gültige Fassung[\s\S]*Dritter Stand[\s\S]*STORNIERT[\s\S]*Grund: Eintrag gehört zu einem anderen Tag[\s\S]*<b>angedickter<\/b>/);
  s = await pdf(await drucke(a.page, { fassungen: false }), 'drei-ohne-fruehere');
  assert.match(s.join(' '), /Es gibt 2 frühere Fassungen zu 1 Eintrag/);
  assert.doesNotMatch(s.join(' '), /Erster Stand|Zweiter Stand/);
  s = await pdf(await drucke(a.page, { von: '2026-08-03', bis: '2026-08-03' }), 'zeitraum');
  assert.match(s[0], /Zeitraum: 03\.08\.2026 bis 03\.08\.2026 · 1 Eintrag, davon 1 storniert/);
  assert.doesNotMatch(s[0], /Dritter Stand/);
  await a.zu(); ok('3 Fassungen: Reihenfolge, Storno, ohne frühere mit Hinweis, Zeitraum');

  a = await akte(SECHZIG);
  s = await pdf(await drucke(a.page), 'sechzig');
  const alles = s.join(' ');
  for (let i = 0; i < 60; i++) if (i !== 30) assert.ok(alles.includes(`Nr-${i}-`), `Nr ${i} fehlt`);
  assert.match(alles, /ANFANG[\s\S]*ENDE/);
  assert.equal((alles.match(/Ausführlicher/g) || []).length, 160, 'langer Text nicht ganz da');
  assert.match(s[s.length - 1], /Ende der Behandlungsdokumentation: 60 Einträge/);
  await a.zu(); ok(`60 Einträge: ${s.length} Seiten, Kopf und Seitenzahl je Seite, langer Text ganz`);

  a = await akte(TAUSEND);
  const w = await drucke(a.page);
  assert.equal(await w.locator('tr.e').count(), 1001);
  await a.zu(); ok('1001 Einträge vollständig');
}

async function ansichten() {
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) {
    const name = `${design}-${theme}-${breite}`, a = await akte(DREI, { design, theme, breite }), { page } = a;
    const knopf = page.locator(KNOPF);
    await knopf.waitFor(); await knopf.scrollIntoViewIfNeeded();
    if (ORDNER) { await page.waitForTimeout(300); await page.screenshot({ path: join(ORDNER, `akte-${name}.png`) }); }
    await knopf.click();
    await page.locator(`${F} [data-drucken]`).waitFor();
    await page.waitForTimeout(350);
    const mass = await page.evaluate(([k, f]) => {
      const rand = document.documentElement.clientWidth, box = document.querySelector(`${f} .modal`);
      return { seite: document.documentElement.scrollWidth - rand, box: box.scrollWidth - box.clientWidth,
        klein: [document.querySelector(k), ...box.querySelectorAll('button, input[type="date"], .doku-haken')].map((e) => [e.textContent.trim() || e.outerHTML.slice(0, 50), e.getBoundingClientRect()]).filter(([, r]) => r.height < 43.5 || r.width < 43.5 || r.right > rand + 1).map(([t, r]) => `${t} ${r.width}x${r.height}`) };
    }, [KNOPF, F]);
    if (ORDNER) await page.screenshot({ path: join(ORDNER, `auswahl-${name}.png`) });
    assert.ok(mass.seite <= 1 && mass.box <= 1 && !mass.klein.length, `${name}: ${JSON.stringify(mass)}`);
    assert.equal(await page.locator(`${F} [data-fassungen]`).isChecked(), true);
    assert.equal(await page.locator(`${F} [data-von]`).inputValue(), '');
    await page.keyboard.press('Escape');
    await page.locator(F).waitFor({ state: 'detached' });
    const w = await drucke(page);
    assert.equal(await w.locator('tr.e').count(), 2);
    assert.equal(await w.evaluate(() => getComputedStyle(document.body).backgroundColor), 'rgb(255, 255, 255)');
    await a.zu(); ok(`${name}: Knopf und Auswahl passen, ab 44 px, Druck hell`);
  }
}

async function fehlerwege() {
  for (const tabelle of ['behandlungsnotizen', 'patient_dokumente', 'patient_notes', 'leads', 'profiles', 'prescription_sessions', 'bookings']) {
    const a = await akte(DREI), { page, kontext } = a;
    await page.locator(KNOPF).click();
    await page.evaluate((t) => { /** @type {any} */ (window).__kaputt = t; }, tabelle);
    await page.locator(`${F} [data-drucken]`).click();
    await page.locator(`${F} [data-fehler]`, { hasText: 'Es wurde nichts gedruckt.' }).waitFor();
    await ruhe(page, 200);
    assert.equal(kontext.pages().length, 1, `${tabelle}: Druckfenster blieb offen`);
    if (tabelle === 'behandlungsnotizen' && ORDNER) await page.screenshot({ path: join(ORDNER, 'ladefehler.png') });
    await page.evaluate(() => { /** @type {any} */ (window).__kaputt = ''; });
    const [w] = await Promise.all([page.waitForEvent('popup'), page.locator(`${F} [data-drucken]`).click()]);
    await w.locator('tr.ende').waitFor();
    await a.zu(true); ok(`Ladefehler ${tabelle}: Meldung, kein Blatt, zweiter Anlauf druckt`);
  }
  const a = await akte([]);
  await a.page.locator(KNOPF).click(); await a.page.locator(`${F} [data-drucken]`).click();
  await a.page.locator(`${F} [data-fehler]`, { hasText: 'Es ist noch nichts dokumentiert.' }).waitFor();
  await a.zu(); ok('leere Akte: Klartext');
}

async function andere() {
  for (const sektor of ['physiotherapy', 'ergotherapie', 'podologie']) {
    const a = await akte(DREI, { sektor });
    if (sektor === 'podologie') { await ruhe(a.page, 700); assert.equal(await a.page.locator('.pd-tab[data-tab="notes"]').isVisible(), false); }
    else await a.page.locator('#pdDokuHost [data-doku="neu"]').waitFor();
    assert.equal(await a.page.locator('[data-doku="drucken"]').count(), 0, sektor);
    assert.deepEqual(await a.page.locator('#pdDokuHost .doku-kopf > *').evaluateAll((l) => l.map((e) => e.tagName)), sektor === 'podologie' ? [] : ['BUTTON', 'INPUT'], sektor);
    if (ORDNER) await a.page.screenshot({ path: join(ORDNER, `ohne-${sektor}.png`) });
    await a.zu(); ok(`${sektor}: kein Druckknopf`);
  }
  const a = await akte(DREI, { ohneRecht: true });
  await ruhe(a.page, 700);
  assert.equal(await a.page.locator('.pd-tab[data-tab="notes"]').isVisible(), false);
  assert.equal(await a.page.locator('[data-doku="drucken"]').count(), 0);
  await a.zu(); ok('ohne Recht „Notizen“: kein Druckknopf');
}

try {
  const teile = { blaetter, ansichten, fehlerwege, andere }, wahl = process.argv.slice(2);
  for (const [n, f] of Object.entries(teile)) if (!wahl.length || wahl.includes(n)) await f();
  console.log(`Alle ${anzahl} Prüfungen bestanden.`);
} finally { await browser.close(); await server.stop(); }
