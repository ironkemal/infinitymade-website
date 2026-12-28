/** Logo-Anamnese Fassung 2 und Warnmarken im echten Dashboard mit erfundenen Daten (S9): Bogen für Kinder und Erwachsene,
 *  Umschalten, Tablet, Fassung 1, Marken im Aktenkopf je Recht, Ladefehler, „Anamnese anlegen" im alten Design.
 *  Aufruf: node tools/browser-probe/logo-anamnese-probe.mjs   (eigener Port 8341, PROBE_BILD=<Ordner> legt Bilder ab) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8341';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const [KIND, ERW, OHNE, ALT] = [pat(1), pat(2), pat(3), pat(4)];
const basisZeile = { owner_id: OWNER, fachbereich: 'logo', ist_aktuell: true, quelle: 'praxis', aufnahmedatum: '2026-10-01', created_at: '2026-10-01T09:00:00Z', geprueft_am: '2026-10-02T09:00:00Z', version: 1, uebernommen_von: null };
const zeilen = [
  { ...basisZeile, id: 'L2', patient_id: ERW, form_version: 2, hauptbeschwerde: 'Verschluckt sich beim Trinken', notizen: 'Aspirationsgefahr laut Tochter', arzt_name: 'Dr. Erfunden',
    felder: { formularart: 'erwachsen', hauptanliegen: 'Verschluckt sich beim Trinken', hoerstatus: 'eingeschraenkt', hoerhilfe: 'ci', schlucken_auffaellig: 'ja', ursache: 'Schlaganfall', ursache_datum: '2026-08-14', bemerkungen: 'Aspirationsgefahr laut Tochter' } },
  { ...basisZeile, id: 'L4', patient_id: ALT, form_version: 1, hauptbeschwerde: 'Heiserkeit', medikamente: 'Erfundin 5', geprueft_am: null,
    felder: { hauptanliegen: 'Heiserkeit', medikamente: 'Erfundin 5', bereiche: ['stimme'], hoerstatus: 'unauffaellig', hoergeraet: 'ja', muttersprache: 'Türkisch' } },
];

/** Attrappe: liefert bei `anamnese` nur die wirklich angefragten Spalten (auch JSON-Pfade), sonst bewiese die Probe nichts. */
const einschub = `
tabellen.anamnese = ${JSON.stringify(zeilen)};
for (const [id, geb] of ${JSON.stringify([[KIND, '2020-05-05'], [ERW, '1956-05-05'], [OHNE, null], [ALT, '1960-01-01']])}) {
  const l = tabellen.leads.find((x) => x.id === id); l.geburtsdatum = geb; l.birth_date = geb; }
window.__anfragen = [];
window.__anamnese = () => clone(tabellen.anamnese);
window.__rsAntwort = ({ tabelle, sp, filter, schreib, daten, art }) => {
  if (tabelle !== 'anamnese') return;
  if (window.__anamneseFehler) return { data: null, error: { message: 'synthetisch' } };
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
const fixtureAnpassen = (/** @type {string} */ f, sektor = 'logopaedie') => {
  const neu = f.replace("sector: 'podologie'", `sector: '${sektor}'`)
    .replace("select(sp = '*', opts = {}) { this.opts = opts;", "select(sp = '*', opts = {}) { this.opts = opts; this.sp = sp;")
    .replace('__rsAntwort({ tabelle: this.tabelle,', '__rsAntwort({ sp: this.sp, filter: this.filter, art: this.art, tabelle: this.tabelle,')
    .replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of [`sector: '${sektor}'`, 'this.sp = sp;', 'sp: this.sp,', 'window.__anfragen = []']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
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
/** Gekündigte Praxis: der Status steht beim Inhaber, das eigene Profil der Mitarbeiterin bleibt „active". */
const gesperrt = (/** @type {string} */ f) => {
  const neu = f.replace("plan_status: 'active'", "plan_status: 'canceled'").replace("role: 'employee', email:", "role: 'employee', plan_status: 'active', email:");
  assert.ok(neu.includes("plan_status: 'canceled'") && neu.includes("role: 'employee', plan_status: 'active'"), 'Fixture-Anker fehlt: plan_status');
  return neu;
};

async function seite(/** @type {any} */ o) {
  const app = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', design: 'neu', hoehe: 900, ...o,
    fixtureAnpassen: (f) => (o.fehler ? 'window.__anamneseFehler = true;\n' : '') + fixtureAnpassen(o.gesperrt ? gesperrt(f) : f, o.sektor) });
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

const VERDECKT = { hauptanliegen: 'Spricht in der Kita kaum', muttersprache: 'Türkisch' };

async function bogen({ breite, theme, design }) {
  const name = `${breite}-${theme}-${design}`; const app = await seite({ breite, theme, design }); const { page } = app;
  await waehle(page, KIND);
  await page.locator('#anamNeuBtn').click();
  assert.equal(await art(page, 'kind').isChecked(), true, 'unter 18: Kind vorgewählt');
  assert.doesNotMatch(await page.locator(DYN).innerText(), /Entwurf/);
  await page.locator('#anamSaveBtn').click();
  assert.deepEqual(await page.locator(`${DYN} .anf-fehler:visible`).evaluateAll((x) => x.map((e) => e.closest('[data-anf-feld]').dataset.anfFeld)), ['hauptanliegen'], 'nur der Anlass ist Pflicht');
  await page.locator('#anf_hauptanliegen').fill(VERDECKT.hauptanliegen);
  await oeffneAlle(page);
  for (const [n, w] of [['fruehere_therapie', 'ja'], ['hoerhilfe', 'hoergeraet'], ['dolmetscher', 'ja'], ['gewohnheiten', 'ohrinfekte'], ['erste_woerter', 'spaeter']]) await page.locator(`input[name="anf_${n}"][value="${w}"]`).check();
  await page.locator('#anf_fruehere_therapie_text').fill('2025, Aussprache');
  await page.locator('#anf_muttersprache').fill(VERDECKT.muttersprache);
  await pruefeBogen(page, `${name} Kind`);
  await bild(page, `${name}-1-kind`, DYN);
  // Umschalten: gemeinsame Antworten bleiben stehen, eigene kommen beim Zurückwechseln wieder
  await art(page, 'erwachsen').check(); await oeffneAlle(page);
  assert.equal(await page.locator('#anf_hauptanliegen').inputValue(), VERDECKT.hauptanliegen);
  assert.equal(await page.locator('#anf_muttersprache').inputValue(), VERDECKT.muttersprache);
  assert.equal(await page.locator('input[name="anf_hoerhilfe"][value="hoergeraet"]').isChecked(), true);
  await page.locator('#anf_beruf').fill('Lehrerin, spricht viel');
  await pruefeBogen(page, `${name} Erwachsene`);
  await bild(page, `${name}-2-erwachsene`, DYN);
  await art(page, 'kind').check();
  assert.equal(await page.locator('input[name="anf_dolmetscher"][value="ja"]').isChecked(), true);
  assert.equal(await page.locator('input[name="anf_gewohnheiten"][value="ohrinfekte"]').isChecked(), true);
  await page.locator('#anamSaveBtn').click();
  await page.waitForFunction(() => window.__anamnese().length === 3);
  const z = await letzte(page);
  assert.deepEqual([z.form_version, z.felder.formularart, z.felder.dolmetscher, z.felder.hoerhilfe, 'beruf' in z.felder, z.hauptbeschwerde, z.patient_id], [2, 'kind', 'ja', 'hoergeraet', false, VERDECKT.hauptanliegen, KIND]);
  ok(`${name}: Kinderbogen vorgewählt, nur Anlass Pflicht, Umschalten ohne Verlust, gespeichert`);
  await zu(app, name);
}

const oeffneAkte = async (page, id) => { await page.evaluate((i) => window.openPatientDetail(i), id); await page.locator('.pd-tab[data-tab="anamnese"]').click(); await page.waitForFunction(() => document.getElementById('pdAnamContent').textContent.trim().length > 5); };
const nachOben = (page) => page.evaluate(() => document.querySelectorAll('#patientDetailModal, #patientDetailModal *').forEach((e) => { e.scrollTop = 0; }));
/** Kontrast der Marken gegen ihren zusammengesetzten Hintergrund, und ob alles im Fenster bleibt. */
const messeMarken = (page) => page.evaluate(() => {
  const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const lum = ([r, g, b]) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  return [...document.querySelectorAll('#pdRozetHost .anam-rozet, #pdRozetHost .anam-rozet-ungeprueft')].map((e) => {
    const kette = []; for (let n = e; n; n = n.parentElement) kette.unshift(getComputedStyle(n).backgroundColor);
    c.fillStyle = '#fff'; c.fillRect(0, 0, 1, 1); for (const f of kette) { c.fillStyle = f; c.fillRect(0, 0, 1, 1); }
    const hg = lum(c.getImageData(0, 0, 1, 1).data); c.fillStyle = getComputedStyle(e).color; c.fillRect(0, 0, 1, 1); const vg = lum(c.getImageData(0, 0, 1, 1).data);
    const r = e.getBoundingClientRect();
    return { text: e.textContent, kontrast: (Math.max(hg, vg) + 0.05) / (Math.min(hg, vg) + 0.05), drin: r.left >= 0 && r.right <= innerWidth + 1 };
  });
});

async function akte({ breite, theme, design }) {
  const name = `${breite}-${theme}-${design}`; const app = await seite({ breite, theme, design }); const { page } = app;
  await oeffneAkte(page, ERW);
  await page.locator('#pdRozetHost').getByText('Schlucken auffällig').waitFor();
  const marken = await messeMarken(page);
  assert.deepEqual(marken.map((m) => m.text), ['Hören eingeschränkt', 'Hörhilfe: Cochlea-Implantat', 'Schlucken auffällig']);
  for (const m of marken) { assert.ok(m.kontrast >= 4.5, `${name}: Kontrast ${m.kontrast.toFixed(2)} ${m.text}`); assert.ok(m.drin, `${name}: ${m.text} ragt hinaus`); }
  assert.doesNotMatch(await page.locator('#pdRozetHost').innerText(), /Aspiration/);
  await nachOben(page);
  await bild(page, `${name}-3-akte-marken`);
  // Fassung 1, vom Tablet und noch ungeprüft
  await oeffneAkte(page, ALT);
  await page.locator('#pdRozetHost').getByText('ungeprüft').waitFor();
  assert.deepEqual((await messeMarken(page)).map((m) => m.text), ['Hörhilfe: Hörgerät', 'ungeprüft']);
  assert.match(await page.locator('#pdAnamContent').innerText(), /Beschwerden betreffen[\s\S]*Stimme/i);
  // Patient ohne Anamnese: keine Marke; Knopf nur im alten Design
  await oeffneAkte(page, OHNE);
  await page.locator('#pdAnamContent').getByText('Keine Anamnese Logopädie vorhanden.').waitFor();
  assert.equal(await page.locator('#pdRozetHost').innerText(), '');
  const knopf = page.locator('#pdAnamContent [data-anam-anlegen]');
  assert.equal(await knopf.count(), design === 'alt' ? 1 : 0);
  await bild(page, `${name}-4-akte-leer`);
  if (design === 'alt') {
    assert.ok((await knopf.boundingBox()).height >= 43.5);
    await knopf.focus(); await page.keyboard.press('Enter');
    await page.waitForFunction((i) => document.getElementById('panel-anamnese').classList.contains('active') && /** @type {HTMLSelectElement} */ (document.getElementById('anamPatientSelect')).value === i, OHNE);
  }
  ok(`${name}: Warnmarken lesbar, Fassung 1 lesbar, leerer Zustand ${design === 'alt' ? 'mit Knopf zum richtigen Patienten' : 'wie bisher'}`);
  await zu(app, `Akte ${name}`);
}

async function sonderfaelle() {
  let app = await seite({ breite: 390, fehler: true }); let { page } = app;
  await oeffneAkte(page, ERW);
  await page.locator('#pdRozetHost').getByText('Warnhinweise konnten nicht geladen werden').waitFor();
  const [m] = await messeMarken(page); assert.ok(m.kontrast >= 4.5 && m.drin, JSON.stringify(m));
  await nachOben(page);
  await bild(page, '390-hell-neu-5-ladefehler');
  ok('Ladefehler steht sichtbar im Aktenkopf'); await app.kontext.close();

  // Fassung 1 als Vorlage: nichts geht verloren
  app = await seite({ breite: 1280 }); page = app.page;
  await waehle(page, ALT); await page.locator('#anamNeuBtn').click(); await oeffneAlle(page);
  assert.equal(await page.locator('#anf_bemerkungen').inputValue(), 'Beschwerden betreffen: Stimme');
  assert.equal(await page.locator('#anf_medikamente').inputValue(), 'Erfundin 5');
  assert.equal(await page.locator('input[name="anf_hoerhilfe"][value="hoergeraet"]').isChecked(), true);
  ok('Fassung 1 als Vorlage: Hörgerät, Medikamente und Bereiche übernommen'); await zu(app, 'Vorlage');

  // Tablet
  app = await seite({ breite: 820, hoehe: 1180 }); page = app.page;
  await waehle(page, KIND);
  await page.evaluate(() => { document.documentElement.requestFullscreen = async () => {}; });
  await page.locator('#kioskStartBtn').click();
  await page.locator('#kioskOverlay #anf_hauptanliegen').fill('Stottert seit dem Sommer');
  await page.evaluate(() => document.querySelectorAll('#kioskOverlay details:not([open]) > summary').forEach((s) => /** @type {HTMLElement} */ (s).click()));
  await pruefeBogen(page, 'Tablet'); await bild(page, '820-hell-neu-6-tablet-kind', DYN);
  await page.locator('#kioskOverlay #anamSaveBtn').click();
  await page.waitForFunction(() => window.__anamnese().at(-1).quelle === 'kiosk');
  assert.equal((await letzte(page)).felder.formularart, 'kind');
  ok('Tablet: Eltern füllen denselben Bogen'); await zu(app, 'Tablet');

  // Knopf in den anderen Bereichen, altes Design
  for (const [sektor, text] of [['physiotherapy', 'Physiotherapie'], ['ergotherapie', 'Ergotherapie'], ['podologie', 'Podologie']]) {
    app = await seite({ breite: 390, design: 'alt', sektor }); page = app.page;
    await oeffneAkte(page, OHNE);
    await page.locator('#pdAnamContent [data-anam-anlegen]').click();
    await page.waitForFunction(() => document.getElementById('panel-anamnese').classList.contains('active'));
    ok(`${text}: „Anamnese anlegen" öffnet den Bogen`); await zu(app, text);
  }

  // Dieselbe Akte als Mitarbeiterin: mit offener Praxis Knopf, mit gekündigter keiner; ebenso beim Inhaber
  for (const [rolle, zu_, soll] of /** @type {const} */ ([['employee', false, 1], ['employee', true, 0], ['owner', true, 0]])) {
    app = await seite({ breite: 1280, design: 'alt', rolle, gesperrt: zu_ }); page = app.page;
    await oeffneAkte(page, OHNE);
    assert.match(await page.locator('#pdAnamContent').innerText(), /Keine Anamnese/);
    assert.equal(await page.locator('[data-anam-anlegen]').count(), soll, `${rolle}, gekündigt: ${zu_}`);
    ok(`${rolle}, Praxis ${zu_ ? 'gekündigt: kein Knopf' : 'offen: Knopf'}`); await zu(app, rolle);
  }
}

try {
  const lauf = [];
  for (const theme of ['hell', 'dunkel']) for (const design of ['neu', 'alt']) lauf.push(...await Promise.allSettled([1280, 390].flatMap((breite) => [bogen({ breite, theme, design }), akte({ breite, theme, design })])));
  lauf.push(...await Promise.allSettled([sonderfaelle()]));
  const rot = lauf.filter((l) => l.status === 'rejected');
  for (const r of rot) console.log('FEHL', String(r.reason?.stack || r.reason).split('\n').slice(0, 14).join('\n'));
  console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
  if (rot.length) process.exitCode = 1;
} finally { await browser.close(); await server.stop(); }
