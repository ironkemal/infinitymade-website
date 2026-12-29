/** Ergo-Anamnese im echten Dashboard mit erfundenen Daten (E4a): Bogen für Kinder und Erwachsene, Fassung 1,
 *  Tablet-Modus, Krisenhinweis in der Akte, Warnzeichen in der Terminkarte je Rolle.
 *  Aufruf: node tools/browser-probe/ergo-anamnese-probe.mjs   (eigener Port 8191, PROBE_BILD=<Ordner> legt Bilder ab) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8191';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const [KIND, ERW, OHNE, ALT] = [pat(1), pat(2), pat(3), pat(4)];
const basisZeile = { owner_id: OWNER, fachbereich: 'ergo', ist_aktuell: true, quelle: 'praxis', aufnahmedatum: '2026-10-01', created_at: '2026-10-01T09:00:00Z', geprueft_am: null, version: 1, uebernommen_von: null };
const zeilen = [
  { ...basisZeile, id: 'A2', patient_id: ERW, form_version: 2, hauptbeschwerde: 'Greifen fällt schwer', vorerkrankungen: 'Erfundene Erkrankung', arzt_name: 'Dr. Erfunden',
    felder: { formularart: 'erwachsen', hauptanliegen: 'Greifen fällt schwer', gesundheit: 'Erfundene Erkrankung', warnhinweise: ['sturz', 'anfaelle', 'sonstiges'], warnhinweis_sonstiges: 'GEHEIMTEXT', infektion: 'mrsa', krise: 'ja' } },
  { ...basisZeile, id: 'A4', patient_id: ALT, form_version: 1, hauptbeschwerde: 'Knöpfe schließen', medikamente: 'Erfundin 5', allergien: 'Latex', geprueft_am: '2026-10-02T09:00:00Z',
    felder: { hauptanliegen: 'Knöpfe schließen', medikamente: 'Erfundin 5', allergien: 'Latex', einschraenkungen: 'Treppe', adl: ['waschen'] } },
];

/** Attrappe: liefert bei `anamnese` nur die wirklich angefragten Spalten (auch JSON-Pfade), sonst bewiese die Probe nichts. */
const einschub = `
tabellen.anamnese = ${JSON.stringify(zeilen)};
for (const [id, geb] of ${JSON.stringify([[KIND, '2020-05-05'], [ERW, '1956-05-05'], [OHNE, null], [ALT, '1960-01-01']])}) {
  const l = tabellen.leads.find((x) => x.id === id); l.geburtsdatum = geb; l.birth_date = geb; }
mitarbProfil.ist_behandler = window.__istBehandler === true;
window.__anfragen = [];
window.__anamnese = () => clone(tabellen.anamnese);
window.__rsAntwort = ({ tabelle, sp, filter, schreib, daten, art }) => {
  if (tabelle !== 'anamnese') return;
  if (schreib === 'insert') {
    for (const z of tabellen.anamnese) if (z.patient_id === daten.patient_id) z.ist_aktuell = false;
    const z = { id: 'N' + tabellen.anamnese.length, ist_aktuell: true, version: 1 + tabellen.anamnese.filter((x) => x.patient_id === daten.patient_id).length, geprueft_am: null, created_at: new Date().toISOString(), ...daten };
    tabellen.anamnese.push(z);
    return { data: art === 'liste' ? [clone(z)] : clone(z), error: null };
  }
  if (schreib) return;
  const rows = clone(tabellen.anamnese).filter((r) => filter.every((f) => f(r))).reverse();
  const spalten = String(sp || '*').split(',').map((s) => s.trim());
  const data = rows.map((r) => (spalten.includes('*') ? r : Object.fromEntries(spalten.map((s) => {
    const [name, pfad = name] = s.split(':'); const [sp0, feld] = pfad.split(/->>?/);
    return [name, feld ? r[sp0]?.[feld] ?? null : r[sp0] ?? null];
  }))));
  window.__anfragen.push({ sp: String(sp), antwort: clone(data) });
  return { data: art === 'liste' ? data : data[0] || null, error: null };
};
`;
const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'")
    .replace("select(sp = '*', opts = {}) { this.opts = opts;", "select(sp = '*', opts = {}) { this.opts = opts; this.sp = sp;")
    .replace('__rsAntwort({ tabelle: this.tabelle,', '__rsAntwort({ sp: this.sp, filter: this.filter, art: this.art, tabelle: this.tabelle,')
    .replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'this.sp = sp;', 'sp: this.sp,', 'window.__anfragen = []']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const DYN = '#anamDynForm';

/** @param {any} page @param {string} name @param {string} [ganz]  Selektor: Bild dieses Elements in voller Höhe */
async function bild(page, name, ganz) {
  if (!process.env.PROBE_BILD) return;
  const path = join(process.env.PROBE_BILD, `${name}.png`);
  if (!ganz) return void await page.screenshot({ path, animations: 'disabled' });
  const alt = page.viewportSize();   // der Bogen rollt in einem eigenen Bereich: Fenster kurz hoch genug machen
  await page.addStyleTag({ content: '#toastContainer, .toast { visibility: hidden !important; }' });
  await page.setViewportSize({ width: alt.width, height: 4200 });
  await page.locator(ganz).screenshot({ path, animations: 'disabled' });
  await page.setViewportSize(alt);
}
/** Überlauf, Tippflächen und Beschriftungen des sichtbaren Bogens. */
async function pruefeBogen(page, name) {
  const r = await page.evaluate((sel) => {
    const box = document.querySelector(sel); const rand = document.documentElement.clientWidth;
    const sichtbar = (e) => e.getClientRects().length > 0;
    const ziele = [...box.querySelectorAll('button, summary, .anf-optionen label, input:not([type=radio]):not([type=checkbox]), textarea')].filter(sichtbar);
    return {
      ueber: document.documentElement.scrollWidth - rand,
      raus: ziele.filter((e) => e.getBoundingClientRect().right > rand + 1).map((e) => e.outerHTML.slice(0, 90)),
      klein: ziele.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => `${Math.round(e.getBoundingClientRect().height)} ${e.outerHTML.slice(0, 90)}`),
      stumm: [...box.querySelectorAll('input, textarea')].filter(sichtbar).filter((e) => !e.labels?.length && !e.getAttribute('aria-label')).map((e) => e.id || e.name),
      anzahl: ziele.length,
    };
  }, DYN);
  assert.ok(r.anzahl > 8, `${name}: Bogen ist gezeichnet`);
  assert.ok(r.ueber <= 1 && !r.raus.length, `${name}: Überlauf ${JSON.stringify(r)}`);
  assert.deepEqual(r.klein, [], `${name}: Tippflächen unter 44 px`);
  assert.deepEqual(r.stumm, [], `${name}: Eingaben ohne Beschriftung`);
}
async function seite(/** @type {any} */ o) {
  const app = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', design: 'neu', hoehe: 900, ...o,
    fixtureAnpassen: (f) => (o.istBehandler ? 'window.__istBehandler = true;\n' : '') + fixtureAnpassen(f) });
  app.page.setDefaultTimeout(8000);
  await app.page.route('**/api/kiosk/pin/status', (r) => r.fulfill({ json: { pinSet: true, lockedUntil: null } }));
  return Object.assign(app, { beobachtung: konsoleBeobachten(app.page) });
}
async function zu(app, was) {
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`); assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`);
  await app.kontext.close();
}
async function waehle(page, id) {
  await wechsle(page, 'anamnese');
  await page.waitForFunction((i) => [...document.querySelectorAll('#anamPatientSelect option')].some((o) => o.value === i), id);
  await page.evaluate((i) => { const s = /** @type {HTMLSelectElement} */ (document.getElementById('anamPatientSelect')); s.value = i; s.dispatchEvent(new Event('change')); }, id);
  await page.waitForFunction(() => document.getElementById('panel-anamnese').dataset.anamBereit === '1');
}
const art = (page, w) => page.locator(`input[name="anf_formularart"][value="${w}"]`);
const oeffneAlle = (page) => page.locator('[data-anam-toggle-all]').click();
/** Der Inhalt kommt erst beim Aufklappen. */
const alleAngaben = async (page) => { await page.locator('#anamAlle > summary').click(); await page.waitForFunction(() => document.querySelector('#anamAlle > div')?.textContent.trim().length > 20); return page.locator('#anamAlle > div').innerText(); };
const letzte = (page) => page.evaluate(() => window.__anamnese().at(-1));

async function bogen({ breite, theme }) {
  const name = `${breite}-${theme}`; const app = await seite({ breite, theme }); const { page } = app;

  // Kind: Vorschlag aus dem Geburtsdatum, Pflicht zuerst, Rest zugeklappt
  await waehle(page, KIND);
  await page.locator('#anamNeuBtn').click();
  assert.equal(await art(page, 'kind').isChecked(), true, 'unter 18: Kind vorgeschlagen');
  assert.equal(await page.locator(`${DYN} details[open]`).count(), 1);
  await page.getByText('gemeinsamer Sorge').waitFor();
  await bild(page, `${name}-1-kind-start`);
  await page.locator('#anamSaveBtn').click();
  assert.deepEqual(await page.locator(`${DYN} .anf-fehler:visible`).evaluateAll((x) => x.map((e) => e.closest('[data-anf-feld]').dataset.anfFeld)), ['hauptanliegen', 'warnhinweise']);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'anf_hauptanliegen', 'Fokus im ersten offenen Pflichtfeld');
  await page.locator('#anf_hauptanliegen').fill('Stift halten fällt schwer');
  await oeffneAlle(page);
  await pruefeBogen(page, `${name} Kind`);
  await bild(page, `${name}-2-kind-ganz`, DYN);
  // Umschalten per Tastatur; Eingaben kommen beim Zurückwechseln wieder
  await page.locator('#anf_sicht_kind').fill('Ich will Fußball malen');
  await art(page, 'kind').focus(); await page.keyboard.press('ArrowLeft');
  assert.equal(await art(page, 'erwachsen').isChecked(), true);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('value')), 'erwachsen', 'Fokus bleibt auf der Auswahl');
  assert.equal(await page.locator('#anf_sicht_kind').count(), 0);
  assert.equal(await page.locator('#anf_hauptanliegen').inputValue(), 'Stift halten fällt schwer');
  // „beide" gibt es im Kinderbogen nicht: hin und zurück bleibt die Antwort stehen
  await oeffneAlle(page);
  await page.locator('input[name="anf_haendigkeit"][value="beide"]').check();
  await art(page, 'kind').check(); await art(page, 'erwachsen').check();
  assert.equal(await page.locator('input[name="anf_haendigkeit"][value="beide"]').isChecked(), true);
  await art(page, 'erwachsen').focus();
  await page.keyboard.press('ArrowRight');
  assert.equal(await page.locator('#anf_sicht_kind').inputValue(), 'Ich will Fußball malen');
  await page.locator('input[name="anf_warnhinweise"][value="keine"]').check();
  await page.locator('#anamSaveBtn').click();
  await page.locator('#anamStandHost').getByText('Stift halten fällt schwer').first().waitFor();
  let z = await letzte(page);
  assert.deepEqual([z.form_version, z.felder.formularart, z.felder.sicht_kind, z.patient_id, z.owner_id], [2, 'kind', 'Ich will Fußball malen', KIND, OWNER]);
  await bild(page, `${name}-3-kind-uebersicht`);
  ok(`${name}: Kinderbogen vorgeschlagen, Pflicht geprüft, umgeschaltet, gespeichert`);

  // Erwachsene: Korrektur behält die gespeicherte Art, Krise bleibt in Übersicht und „Alle Angaben" neutral
  await waehle(page, ERW);
  assert.doesNotMatch(await page.locator('#panel-anamnese').innerText(), /Krise|Sturz|Anfälle|GEHEIMTEXT|MRSA/, 'Übersicht ohne Warnzeichen');
  const alles = await alleAngaben(page);
  assert.match(alles, /Sturzgefahr[\s\S]*Hygiene[\s\S]*Hinweis beachten/);
  assert.doesNotMatch(alles, /Krise|MRSA/);
  await page.locator('#anamKorrekturBtn').click();
  assert.equal(await art(page, 'erwachsen').isChecked(), true);
  await oeffneAlle(page);
  await pruefeBogen(page, `${name} Erwachsene`);
  await bild(page, `${name}-4-erwachsene-ganz`, DYN);
  await page.locator('#anf_beruf').fill('Tischlerei');
  await page.locator('#anamAbgleich').check().catch(() => {});
  await page.locator('#anamSaveBtn').click();
  await page.waitForFunction(() => window.__anamnese().at(-1).felder.beruf === 'Tischlerei');
  z = await letzte(page);
  assert.deepEqual([z.felder.krise, z.felder.formularart, z.felder.warnhinweis_sonstiges], ['ja', 'erwachsen', 'GEHEIMTEXT']);
  ok(`${name}: Erwachsenenbogen korrigiert, Warnzeichen nur in „Alle Angaben" und neutral`);
  await zu(app, name);
}

async function sonderfaelle() {
  let app = await seite({ breite: 1280 }); let { page } = app;
  // Ohne Geburtsdatum: fragen, nicht raten
  await waehle(page, OHNE);
  await page.locator('#anamNeuBtn').click();
  await page.getByText('Kein Geburtsdatum in der Akte. Bitte wählen.').waitFor();
  assert.equal(await page.locator(`${DYN} input:checked`).count(), 0);
  await bild(page, '1280-hell-5-ohne-geburtsdatum');
  await page.locator('#anamSaveBtn').click();
  await page.locator('[data-anf-feld="formularart"] .anf-fehler', { hasText: 'Bitte wählen' }).waitFor();
  assert.equal(await page.evaluate(() => window.__anamnese().length), 2, 'nichts gespeichert');
  await art(page, 'kind').check();
  await page.locator('#anf_hauptanliegen').waitFor();
  ok('Ohne Geburtsdatum: Auswahl nötig, Speichern gesperrt');

  // Fassung 1: vollständig lesbar, neue Anamnese übernimmt Gesundheit
  page.once('dialog', (d) => d.accept());
  await page.locator('#anamZurueckBtn').click();
  const verwerfen = page.locator('#confirmModal:visible #confirmModalOk'); if (await verwerfen.count()) await verwerfen.click();
  await waehle(page, ALT);
  assert.match(await page.locator('#anamStandHost').innerText(), /Medikamente[\s\S]*Erfundin 5[\s\S]*Allergien[\s\S]*Latex/);
  assert.match(await alleAngaben(page), /Körperliche Einschränkungen[\s\S]*Treppe/);
  await bild(page, '1280-hell-6-fassung-1');
  await page.locator('#anamNeuBtn').click();
  await oeffneAlle(page);
  assert.equal(await page.locator('#anf_gesundheit').inputValue(), 'Medikamente: Erfundin 5\nAllergien: Latex');
  assert.equal(await page.locator('#anf_bemerkungen').inputValue(), 'Körperliche Einschränkungen: Treppe');
  ok('Fassung 1: vollständig lesbar, Medikamente und Allergien in der neuen Vorlage');
  await zu(app, 'Sonderfälle');

  // Akte: Klartext erst nach dem Tipp
  app = await seite({ breite: 390 }); page = app.page;
  await page.evaluate((id) => window.openPatientDetail(id), ERW);
  await page.locator('.pd-tab[data-tab="anamnese"]').click();
  const inhalt = page.locator('#pdAnamContent');
  await inhalt.getByText('Hinweis beachten').waitFor();
  assert.doesNotMatch(await inhalt.innerText(), /Krise|MRSA/);
  const knopf = inhalt.getByRole('button', { name: 'Klartext anzeigen' });
  assert.ok((await knopf.boundingBox()).height >= 43.5);
  await knopf.focus(); await page.keyboard.press('Enter');
  await inhalt.getByText('Krisengefahr: ja').waitFor();
  await bild(page, '390-hell-7-akte-klartext');
  await page.keyboard.press('Enter');
  assert.doesNotMatch(await inhalt.innerText(), /Krise/);
  ok('Akte: Krisengefahr erst nach dem Tipp im Klartext, wieder ausblendbar');
  await zu(app, 'Akte');
}

async function kiosk() {
  const app = await seite({ breite: 820, hoehe: 1180 }); const { page } = app;
  await waehle(page, KIND);
  await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; });   // Vollbild ließe die hohe Aufnahme nicht zu
  await page.locator('#kioskStartBtn').click();
  await page.locator('#kioskOverlay').waitFor();
  await page.locator('#kioskOverlay #anf_hauptanliegen').waitFor();
  const seiten = await page.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#kioskOverlay #anamDynForm')).offsetHeight / innerHeight);
  assert.ok(seiten <= 2, `Tablet: höchstens zwei Seiten, sind ${seiten.toFixed(1)}`);
  await page.evaluate(() => document.querySelectorAll('#kioskOverlay details:not([open]) > summary').forEach((s) => /** @type {HTMLElement} */ (s).click()));
  const html = await page.locator('#kioskOverlay').innerHTML();
  assert.doesNotMatch(html, /krise|infektion|Nur für die Praxis|gemeinsamer Sorge/i);
  await pruefeBogen(page, 'Tablet');
  await bild(page, '820-hell-8-tablet-kind', DYN);
  console.log(`     Tablet zugeklappt ${seiten.toFixed(1)} Seiten`);
  await page.locator('#kioskOverlay #anf_hauptanliegen').fill('Schere fällt schwer');
  await page.locator('#kioskOverlay input[name="anf_warnhinweise"][value="keine"]').check();
  await page.locator('#kioskOverlay #anamSaveBtn').click();
  await page.waitForFunction(() => window.__anamnese().at(-1).quelle === 'kiosk');
  const z = await letzte(page);
  assert.deepEqual([z.felder.formularart, 'krise' in z.felder, 'infektion' in z.felder], ['kind', false, false]);
  ok('Tablet: Eltern füllen den Kinderbogen vor, ohne Krisen- und Infektionsfrage');
  await zu(app, 'Tablet');
}

async function terminkarte({ breite, theme, rolle, istBehandler = false }) {
  const darf = rolle === 'owner' || istBehandler; const wer = rolle === 'owner' ? 'inhaber' : istBehandler ? 'behandler' : 'empfang';
  const name = `${breite}-${theme}-9-terminkarte-${wer}`;
  const app = await seite({ breite, theme, rolle, istBehandler }); const { page } = app;
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();   // Telefon öffnet den Tag selbst
  await ruhe(page, 400);
  assert.doesNotMatch(await page.locator('#panel-calendar').innerHTML(), /Sturzgefahr|Schluckstörung|Hinweis beachten|GEHEIMTEXT/, 'Kalender ohne Warnzeichen');
  await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Hans' }).first().click();
  const karte = page.locator('#bkAnamneseCard');
  await karte.getByText('Dr. Erfunden').waitFor();
  const text = await karte.innerText();
  const anfragen = JSON.stringify(await page.evaluate(() => window.__anfragen));
  if (darf) {
    assert.match(text, /Warnzeichen \(ungeprüft\)\s*Anfälle · Sturzgefahr · Hygiene · Hinweis beachten · Weitere Hinweise in der Akte/i);
    assert.doesNotMatch(text, /Krise|MRSA|GEHEIMTEXT/);
  } else {
    assert.doesNotMatch(text, /Warnzeichen|Sturz|Hinweis|Greifen|Erkrankung/);
    assert.doesNotMatch(anfragen, /felder|warnhinweise|krise|Greifen|Erfundene Erkrankung|sturz/, 'schon die Abfrage liefert nichts Klinisches');
  }
  assert.doesNotMatch(anfragen, /GEHEIMTEXT/);
  await karte.scrollIntoViewIfNeeded();
  await bild(page, name);
  ok(`${name}: ${darf ? 'Warnzeichen als Text, Krise neutral' : 'nichts Klinisches, auch nicht in der Antwort'}`);
  await zu(app, name);
}

try {
  const lauf = await Promise.allSettled([
    bogen({ breite: 1280, theme: 'hell' }), bogen({ breite: 1280, theme: 'dunkel' }), bogen({ breite: 390, theme: 'hell' }), bogen({ breite: 390, theme: 'dunkel' }),
    sonderfaelle(), kiosk(),
    terminkarte({ breite: 1280, theme: 'hell', rolle: 'employee', istBehandler: true }), terminkarte({ breite: 390, theme: 'dunkel', rolle: 'employee', istBehandler: true }),
    terminkarte({ breite: 1280, theme: 'hell', rolle: 'employee' }), terminkarte({ breite: 390, theme: 'dunkel', rolle: 'employee' }), terminkarte({ breite: 1280, theme: 'dunkel', rolle: 'owner' }),
  ]);
  const rot = lauf.filter((l) => l.status === 'rejected');
  for (const r of rot) console.log('FEHL', String(r.reason?.stack || r.reason).split('\n').slice(0, 14).join('\n'));
  console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
  if (rot.length) process.exitCode = 1;
} finally { await browser.close(); await server.stop(); }
