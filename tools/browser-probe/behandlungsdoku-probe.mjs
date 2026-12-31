/** Behandlungsdokumentation im echten Dashboard mit erfundenen Daten: Zeitleiste, Eintrag, Anhang, Korrektur, Storno,
 *  Terminkarte, Abschlussfenster, lokales Diktat und Notiz-KI in beiden Fenstern, fehlende Tabelle (Box vor 0190) und Therapeutin ohne Recht „Notizen“.
 *  Aufruf: node tools/browser-probe/behandlungsdoku-probe.mjs   (PROBE_BILD=<Ordner> legt Bilder ab) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18731';
const OWNER = '10000000-0000-4000-8000-000000000001', MITARB = '10000000-0000-4000-8000-000000000002';
const PAT = '20000000-0000-4000-8000-000000000001', TERMIN = '40000000-0000-4000-8000-000000000001', ALTTERMIN = '40000000-0000-4000-8000-000000000101';

/** Nachbildung der Regeln aus 0190, soweit die Oberfläche sie braucht. */
const einschub = `
Object.assign(tabellen, { behandlungsnotizen: [], patient_dokumente: [], patient_notes: [{ lead_id: '${PAT}', therapist_notes: 'Alter Sammeltext' }],
  prescription_sessions: [{ id: 'S1', prescription_id: 'R1', booking_id: '${ALTTERMIN}', session_number: 2, status: 'done', done_at: '2026-10-19T09:00:00Z', notes: 'Alte Notiz <b>LWS</b>',
    prescriptions: { id: 'R1', owner_id: '${OWNER}', patient_id: '${PAT}', heilmittel: 'KG', anzahl_einheiten: 6 }, bookings: { id: '${ALTTERMIN}', start_time: '2026-10-19T08:00:00Z' } }] });
for (const b of tabellen.bookings || []) if (b.id === '${ALTTERMIN}') Object.assign(b, { lead_id: '${PAT}', start_time: '2026-10-19T08:00:00Z' });
const ICH = () => (window.__rsRolle === 'employee' ? '${MITARB}' : '${OWNER}');
window.__doku = () => clone(tabellen.behandlungsnotizen);
window.__rsAntwort = ({ tabelle, roh, schreib, daten }) => {
  if (tabelle === 'behandlungsnotizen') {
    if (window.__dokuModus === 'fehlt') return { data: null, error: { code: 'PGRST205', message: 'fehlt' } };
    if (window.__dokuModus === 'lesefehler') return { data: null, error: { code: '57014', message: 'timeout' } };
    const t = tabellen.behandlungsnotizen;
    if (schreib === 'insert') {
      if (window.__dokuFehler > 0) { window.__dokuFehler--; return { data: null, error: { message: 'TypeError: Failed to fetch' } }; }
      const alt = t.find((z) => z.eintrag_id === daten.eintrag_id && z.ist_aktuell);
      if (alt) alt.ist_aktuell = false;
      const termin = tabellen.bookings.find((b) => b.id === daten.booking_id);
      t.push({ version: 1, prescription_id: null, storniert_am: null, ...daten, booking_id: alt ? alt.booking_id : daten.booking_id, datum: termin ? termin.start_time.slice(0, 10) : daten.datum,
        ist_aktuell: true, verfasst_von: ICH(), created_at: new Date(Date.now() + t.length * 1000).toISOString() });
      return { data: null, error: null };
    }
    if (schreib === 'update') {
      const z = t.find((x) => roh.includes('id.eq.' + x.id));
      Object.assign(z, { ...daten, storniert_am: new Date().toISOString(), storniert_von: ICH() });
      return { data: [{ id: z.id }], error: null };
    }
  }
  if (tabelle === 'patient_dokumente' && schreib === 'insert') { tabellen.patient_dokumente.push({ id: 'D' + tabellen.patient_dokumente.length, created_at: new Date().toISOString(), geloescht_at: null, ...daten }); return { data: null, error: null }; }
};
`;
const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'physiotherapy'")
    .replace('const wertAn = ', `${einschub}\nconst wertAn = `)
    .replace("upload: async () => { log.storage.push(b); return { data: null, error: { message: 'Redesign-Fixture: nur lesend' } }; }",
      "upload: async () => { log.storage.push(b); if (window.__uploadFehler > 0) { window.__uploadFehler--; return { data: null, error: { message: 'weg' } }; } return { data: {}, error: null }; }")
    .replace("module !== 'abrechnung'", "module !== 'abrechnung' && !(module === 'notes' && window.__ohneNotizen)");
  for (const m of ['window.__dokuModus', 'window.__uploadFehler', 'window.__ohneNotizen', "sector: 'physiotherapy'"]) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

/** Nichts darf über den Rand hinausragen. */
async function passtInsBild(page, sel, was) {
  const r = await page.evaluate((s) => {
    const box = document.querySelector(s), rand = document.documentElement.clientWidth;
    return { doc: document.documentElement.scrollWidth - rand, box: box.scrollWidth - box.clientWidth,
      raus: [...box.querySelectorAll('button, input, select, textarea, label, p')].filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > rand + 1).map((e) => e.outerHTML.slice(0, 80)) };
  }, sel);
  assert.ok(r.doc <= 1 && r.box <= 1 && !r.raus.length, `${was}: Überlauf ${JSON.stringify(r)}`);
}
async function bild(page, name) {
  if (process.env.PROBE_BILD) { await page.waitForTimeout(350); await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`) }); }
}
const F = '#dokuFenster';
async function oeffneAkte(page) {
  await page.evaluate((id) => window.openPatientDetail(id), PAT);
  await page.locator('.pd-tab[data-tab="notes"]').click();
}
async function seite(o, vorher = '') {
  const app = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', design: 'neu', hoehe: 900, fixtureAnpassen, ...o });
  app.page.setDefaultTimeout(8000);
  Object.assign(app, { beobachtung: konsoleBeobachten(app.page) });
  if (vorher) await app.page.evaluate(vorher);
  return app;
}
function ohneFehler(app, was) { assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`); assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`); }

async function ganzerWeg({ breite, theme }) {
  const app = await seite({ breite, theme }), { page } = app, name = `${breite}-${theme}`;
  await oeffneAkte(page);
  const host = page.locator('#pdDokuHost');
  await host.getByText('Alte Notiz <b>LWS</b>').waitFor();
  assert.equal(await page.locator('.pd-tab[data-tab="notes"]').innerText(), 'Dokumentation');
  assert.match(await host.innerText(), /19\.10\.2026 Montag · KG · Einheit 2 von 6[\s\S]*früher erfasst, ohne Verfasser/);
  assert.equal(await page.locator('#pdNotesContent').isVisible(), false, 'Sammeltext zugeklappt');
  assert.equal(await page.locator('#pdNotesAlt > summary').innerText(), 'Allgemeine Notizen');

  // Neuer Eintrag: erst Netzfehler (Text bleibt), dann ein Anhang, der im ersten Anlauf scheitert
  await host.getByRole('button', { name: '+ Eintrag' }).click();
  await page.locator(`${F} [data-text]`).fill('MT LWS, danach 20° mehr Flexion');
  await page.locator(`${F} .doku-kategorie > summary`).click();
  await page.locator(`${F} label.doku-chip`, { hasText: 'Befund' }).click();
  await page.locator(`${F} [data-wichtig]`).check();
  await page.locator(`${F} [data-datei]`).setInputFiles([{ name: 'bild.gif', mimeType: 'image/gif', buffer: Buffer.from('x') }, { name: 'knie.jpg', mimeType: 'image/jpeg', buffer: Buffer.from('synthetisch') }]);
  await page.locator(`${F} [data-fehler]`, { hasText: 'bild.gif' }).waitFor();
  await passtInsBild(page, `${F} .modal`, `${name} Eintragsfenster`);
  await page.waitForTimeout(350);
  assert.ok(await page.evaluate((f) => document.querySelector(f + ' .modal-footer').getBoundingClientRect().bottom <= innerHeight + 1, F), `${name}: Speichern ganz sichtbar`);
  await bild(page, `${name}-1-eintrag`);
  await page.evaluate(() => { window.__dokuFehler = 1; window.__uploadFehler = 1; });
  await page.locator(`${F} [data-speichern]`).click();
  await page.locator(`${F} [data-fehler]`, { hasText: 'nicht bestätigt' }).waitFor();
  assert.equal(await page.locator(`${F} [data-text]`).inputValue(), 'MT LWS, danach 20° mehr Flexion');
  await page.locator(`${F} [data-speichern]`).click();
  await page.locator(`${F} [data-fehler]`, { hasText: 'eine Datei wurde nicht hochgeladen' }).waitFor();
  await page.locator(`${F} [data-speichern]`).click();
  await page.locator(F).waitFor({ state: 'detached' });
  await host.getByText('Foto: knie.jpg').waitFor();
  let zeilen = await page.evaluate(() => window.__doku());
  assert.deepEqual(zeilen.map((z) => [z.kategorie, z.wichtig, z.booking_id]), [['befund', true, TERMIN]], 'genau ein Eintrag, am heutigen begonnenen Termin');
  ok(`${name}: Eintrag mit Foto, Netz- und Hochladefehler ohne Textverlust, kein Doppel`);

  assert.equal(await page.getByRole('button', { name: 'Notiz schreiben' }).count(), 0, 'nur ein Weg zum Schreiben');

  // Zweiter Eintrag, Esc fragt nach
  await host.getByRole('button', { name: '+ Eintrag' }).click();
  // Abschnitte: Knopf setzt die Überschrift, „Z:“ am Zeilenanfang wird ausgeschrieben
  await page.locator(`${F} .doku-kuerzel`, { hasText: 'Maßnahmen' }).click();
  await page.keyboard.type('Treppe mit Handlauf');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Z:sicherer Gang');
  assert.equal(await page.locator(`${F} [data-text]`).inputValue(), 'Maßnahmen: Treppe mit Handlauf\nZiel: sicherer Gang');
  await passtInsBild(page, `${F} .modal`, `${name} Abschnitte`);
  await bild(page, `${name}-1b-abschnitte`);
  await page.locator(`${F} [data-text]`).fill('Maßnahmen: Zweiter Eintrag\nZiel: sicherer Gang');
  await page.keyboard.press('Escape');
  await page.locator('#confirmModal').getByText('Eingaben verwerfen?').waitFor();
  await page.locator('#confirmModalCancel').click();
  assert.equal(await page.locator(`${F} [data-text]`).inputValue(), 'Maßnahmen: Zweiter Eintrag\nZiel: sicherer Gang');
  await page.locator(`${F} [data-termin]`).selectOption('');
  await page.locator(`${F} [data-datum]`).fill('2026-10-20');
  await page.locator(`${F} [data-speichern]`).click();
  await host.getByText('nachgetragen am 23.10.2026').waitFor();
  assert.equal(await page.locator('#patientDetailModal').isVisible(), true, 'Esc schließt nicht die Akte darunter');
  // Leere Termine stehen dazwischen; geprüft wird die Reihenfolge der dokumentierten.
  const tage = () => host.locator('.doku-gruppe:not(.ist-leer) h4').evaluateAll((h) => h.map((x) => x.textContent.slice(0, 10)));
  assert.deepEqual(await tage(), ['19.10.2026', '20.10.2026', '23.10.2026'], 'von der Aufnahme an abwärts');
  await host.getByRole('button', { name: 'Neueste zuerst' }).click();
  assert.deepEqual(await tage(), ['23.10.2026', '20.10.2026', '19.10.2026']);
  await host.getByRole('button', { name: 'Älteste zuerst' }).click();
  assert.equal(await host.locator('.doku-aufnahme h4').innerText(), 'Aufnahme');
  assert.deepEqual(await host.locator('.doku-abschnitt-name').evaluateAll((n) => n.map((x) => x.firstChild.textContent)), ['Maßnahmen', 'Ziel']);

  // Filter, Suche
  await host.locator('.doku-chip', { hasText: 'Befund' }).click();
  assert.equal(await host.locator('.doku-eintrag').count(), 1);
  await host.locator('.doku-chip', { hasText: 'Alle' }).click();
  await host.locator('[data-doku-suche]').fill('zweiter');
  assert.equal(await host.locator('.doku-eintrag').count(), 1);
  await host.locator('[data-doku-suche]').fill('');
  await passtInsBild(page, '#pdDokuHost', `${name} Zeitleiste`);
  await bild(page, `${name}-2-zeitleiste`);
  ok(`${name}: Zeitleiste geordnet, Filter, Suche, Nachtrag, Rückfrage bei Esc`);

  // Korrektur und Storno
  const befund = host.locator('.doku-eintrag', { hasText: 'Flexion' });
  await befund.getByRole('button', { name: 'Korrigieren' }).click();
  await page.locator(`${F} [data-text]`).fill('MT LWS, danach 25° mehr Flexion');
  await page.locator(`${F} [data-speichern]`).click();
  await host.getByText('25° mehr Flexion').waitFor();
  await host.locator('.doku-frueher summary').click();
  assert.match(await host.locator('.doku-fassung').innerText(), /20° mehr Flexion/);
  assert.equal(await host.getByText('Foto: knie.jpg').count(), 1, 'Anhang bleibt nach der Korrektur');
  await host.locator('.doku-eintrag', { hasText: 'Zweiter Eintrag' }).getByRole('button', { name: 'Stornieren' }).click();
  await page.locator('#inputModalField').fill('falscher Patient');
  await page.locator('#inputModalOk').click();
  await host.getByText('Grund: falscher Patient').waitFor();
  await bild(page, `${name}-3-korrektur-storno`);
  ok(`${name}: Korrektur mit früherer Fassung, Storno mit Grund`);

  // Verlauf und Therapiekarte
  await page.evaluate((id) => window.openPatientDetail(id), PAT);
  await page.locator('#pdVerlaufContent', { hasText: '25° mehr Flexion' }).waitFor();
  assert.doesNotMatch(await page.locator('#pdVerlaufContent').innerText(), /Zweiter Eintrag/, 'Storniertes steht nicht im Verlauf');
  await page.locator('#patientDetailModal :is(.modal-close, .px-local-back):visible').first().click();
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();   // Telefon öffnet den Tag selbst
  await ruhe(page, 400);
  await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Petra' }).first().click();
  const karte = page.locator('#bkPatNotesCard');
  await karte.getByText('Noch nichts dokumentiert.').waitFor();
  await page.locator('#bkActionStartBtn').click();
  await page.locator(`${F} [data-abschliessen]`).waitFor();
  await page.locator(`${F} [data-text]`).fill('Zeile 1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('Zeile 2');
  assert.equal(await page.locator(`${F} [data-text]`).inputValue(), 'Zeile 1\nZeile 2', 'Enter schließt nicht ab');
  await page.locator(`${F} [data-abschliessen]`).click();
  await page.locator(`${F} [data-fehler]`, { hasText: 'nicht bestätigt' }).waitFor();
  assert.equal(await page.locator(`${F} [data-text]`).inputValue(), 'Zeile 1\nZeile 2');
  await passtInsBild(page, `${F} .modal`, `${name} Abschlussfenster`);
  await bild(page, `${name}-4-abschluss`);
  ok(`${name}: Verlauf, Terminkarte, Abschlussfenster mehrzeilig und fehlerfest`);
  ohneFehler(app, name);
  await app.kontext.close();
}

async function terminkarte() {
  const app = await seite({ breite: 1024, theme: 'hell' }), { page } = app;
  await page.evaluate(([l, t]) => { window.__dokuFuell = [l, t]; }, [PAT, TERMIN]);
  await oeffneAkte(page);
  await page.locator('#pdDokuHost').getByRole('button', { name: '+ Eintrag' }).click();
  await page.locator(`${F} [data-text]`).fill('Marcumar, keine tiefe Massage');
  await page.locator(`${F} [data-wichtig]`).check();
  await page.locator(`${F} [data-speichern]`).click();
  await page.locator(F).waitFor({ state: 'detached' });
  await page.locator('#patientDetailModal :is(.modal-close, .px-local-back):visible').first().click();
  await wechsle(page, 'kunden');
  await page.locator('#leadTableBody .ga-e', { hasText: 'Erika' }).first().click();
  await page.locator('#patDetail [data-ga-akt="notiz-zeigen"]').click();
  await page.locator('#patDetail').getByText(/Marcumar, keine tiefe Massage\s*Wichtig, dokumentiert am 23\.10\.2026/).waitFor();
  ok('1024: Patientenliste zeigt den wichtigen Eintrag statt „Keine Notiz vorhanden“');
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();   // Telefon öffnet den Tag selbst
  await ruhe(page, 400);
  await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Erika' }).first().click();
  const karte = page.locator('#bkPatNotesCard');
  await karte.getByText('Marcumar, keine tiefe Massage').waitFor();
  assert.match(await karte.innerText(), /Dokumentation[\s\S]*Wichtig[\s\S]*Marcumar[\s\S]*Alte Notiz[\s\S]*Alle anzeigen \(2\)/i);
  await bild(page, '1024-hell-5-terminkarte');
  await karte.getByRole('button', { name: /Alle anzeigen/ }).click();
  await page.locator('#pdDokuHost').getByText('Marcumar, keine tiefe Massage').waitFor();
  ok('1024: Terminkarte zeigt Wichtiges zuerst und führt in die Zeitleiste');
  ohneFehler(app, 'Terminkarte');
  await app.kontext.close();
}

async function sonderfaelle() {
  let app = await seite({ breite: 1280 }, "window.__dokuModus = 'fehlt'");
  await oeffneAkte(app.page);
  await app.page.locator('#pdNotesContent', { hasText: 'Alter Sammeltext' }).waitFor();
  await ruhe(app.page, 300);
  assert.equal(await app.page.locator('#pdDokuHost').isVisible(), false);
  assert.equal(await app.page.locator('#pdNotesContent').isVisible(), true);
  ok('Tabelle fehlt: Akte wie bisher');
  await app.page.evaluate(() => { window.__dokuModus = 'lesefehler'; });
  await app.page.locator('.pd-tab[data-tab="notes"]').click();
  await app.page.locator('#pdDokuHost', { hasText: 'konnte nicht geladen werden' }).waitFor();
  await app.page.evaluate(() => { window.__dokuModus = ''; });
  await app.page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await app.page.locator('#pdDokuHost').getByText('Alte Notiz').waitFor();
  ok('Lesefehler: kein „nichts dokumentiert“, neuer Versuch gelingt');
  ohneFehler(app, 'Sonderfälle');
  await app.kontext.close();

  app = await seite({ breite: 1280, rolle: 'employee', fixtureAnpassen: (f) => fixtureAnpassen(f).replace('const wertAn = ', 'window.__ohneNotizen = true;\nconst wertAn = ') });
  await app.page.evaluate((id) => window.openPatientDetail(id), PAT);
  await ruhe(app.page, 500);
  assert.equal(await app.page.locator('.pd-tab[data-tab="notes"]').isVisible(), false);
  assert.doesNotMatch(await app.page.locator('#pdVerlaufContent').innerText(), /Alte Notiz/);
  ok('Ohne Recht „Notizen“: kein Reiter, keine Notiz im Verlauf');
  ohneFehler(app, 'Ohne Recht');
  await app.kontext.close();
}

/** Öffnet das Abschlussfenster über den echten Weg im Kalender. */
async function oeffneAbschluss(page) {
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);
  await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Petra' }).first().click();
  await page.locator('#bkActionStartBtn').click();
  await page.locator(`${F} [data-abschliessen]`).waitFor();
}

/** Diktat mit dem Testmikrofon von Chromium; Umschrift und KI-Vorschau antworten erfunden. */
async function diktat({ breite, lokal }) {
  const name = `${breite}-diktat-${lokal ? 'lokal' : 'cloud'}`;
  const app = await oeffneDashboard(mikroBrowser, { basis: server.basis, theme: 'hell', design: 'neu', breite, hoehe: 900, fixtureAnpassen }), { page, kontext } = app;
  page.setDefaultTimeout(8000);
  Object.assign(app, { beobachtung: konsoleBeobachten(page, { erlaubt: [{ muster: /status of 409/, grund: 'Pflichtvorschau der Notiz-KI antwortet planmäßig mit 409' }] }) });
  const toene = [], kurz = [];
  await page.route('**/api/ai/**', async (route) => {
    const pfad = new URL(route.request().url()).pathname;
    const json = (status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
    if (pfad.endsWith('/_config')) return json(200, { success: true, mode: 'direkt', active: true, operatorReady: true, ownerActive: true, mailReady: true, provider: 'azure', region: 'germanywestcentral',
      diktat_verfuegbar: true, diktat_lokal: lokal, diktat_lokal_eingebaut: lokal, capabilities: { active: true, freeText: true, mailDraft: true, notizKorrektur: lokal, notizGliedern: lokal } });
    if (pfad.endsWith('/transkribieren')) { toene.push(route.request().headers()['content-type']); return json(200, { text: 'Diktierter Befund' }); }
    if (pfad.endsWith('/notiz-korrektur')) {
      const bis = Date.parse('2026-10-23T08:20:00Z'), b = route.request().postDataJSON();
      if (b.modus && b.ki_vorschau?.kennung) { kurz.push(b.bezug_id); return json(200, { success: true, text: 'Maßnahmen: Treppensteigen, vier Stufen\nBeschwerden und Einschränkungen: links kein Schmerz', fehlt: ['Rechts Schmerz bei 90 Grad.'] }); }
      return json(409, { success: false, code: 'KI_VORSCHAU_ERFORDERLICH', error: 'x', vorschau: { kennung: `${'a'.repeat(64)}.${bis}.${'b'.repeat(32)}`, expiresAt: bis,
        nachrichten: [{ role: 'system', content: 'Regeln' }, { role: 'user', content: `Korrigiere die folgende Notiz gemäß der Systemanweisung:\n${JSON.stringify({ notiz: route.request().postDataJSON().text })}` }],
        schwaerzungen: [], anbieter: { name: 'Azure OpenAI', region: 'germanywestcentral', euRegion: true, modus: 'direkt' }, hinweis: 'Bitte schwärzen Sie alles, woran die Person erkennbar sein könnte.', abbruchHinweis: 'Bei Abbruch werden keine Daten übertragen.' } });
    }
    return json(200, {});
  });
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => { const a = document.getElementById('app'); return a && a.style.display !== 'none'; }, null, { timeout: 30000 });
  await ruhe(page);
  // Der Stand kommt nach der Anmeldung; am festen Mail-Feld ist er in beiden Fällen ablesbar.
  await page.locator('#composeBody.diktat-textarea').waitFor({ state: 'attached' });

  for (const [id, oeffne] of [['dokuEintragText', async () => { await oeffneAkte(page); await page.locator('#pdDokuHost').getByRole('button', { name: '+ Eintrag' }).click(); }], ['dokuAbschlussText', () => oeffneAbschluss(page)]]) {
    await oeffne();
    const feld = page.locator(`#${id}`), mikro = page.locator(`${F} .diktat-btn`);
    await feld.waitFor();
    if (!lokal) assert.equal(await mikro.count(), 0, `${name}: ${id} ohne Mikrofon`);
    else {
      await mikro.click();
      await page.locator(`${F} .diktat-btn.is-recording`).waitFor();
      assert.match(await page.locator(`${F} .diktat-notice`).first().innerText(), /Praxura-Server Ihrer Praxis/);
      await page.waitForTimeout(700);
      await page.locator(`${F} :is([data-speichern], [data-abschliessen])`).click();
      await page.locator(`${F} [data-fehler]`, { hasText: 'Diktat läuft noch' }).waitFor();
      assert.ok(await page.evaluate((f) => document.querySelector(f + ' [data-fehler]').getBoundingClientRect().bottom <= document.querySelector(f + ' .modal-footer').getBoundingClientRect().top + 1, F), `${name}: Meldung sichtbar`);
      await passtInsBild(page, `${F} .modal`, `${name} ${id}`);
      await bild(page, `${name}-${id}`);
      await mikro.click();
      await page.waitForFunction((f) => /** @type {any} */ (document.getElementById(f)).value === 'Diktierter Befund', id);
      // KI-Vorschau liegt über dem Fenster; Esc schließt nur sie.
      await page.locator(`${F} .notiz-ki button`).first().click();
      // Einmal je Seite: Bestätigung, dass nur erfundene Patienten erfasst sind.
      if (id === 'dokuEintragText') await page.locator(`${F} .notiz-ki`).getByRole('button', { name: 'Ja, nur erfundene Patienten' }).click();
      await page.locator('#kiVorschauConfirmBtn').click({ trial: true });
      await page.keyboard.press('Escape');
      await page.locator('#kiVorschauModal').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('#confirmModal').isVisible(), false, `${name}: Esc erreicht das Fenster darunter nicht`);
      assert.equal(await feld.inputValue(), 'Diktierter Befund');
      // Kürzen: Entwurf neben dem Rohtext, Fehlendes benannt, Rohtext nach dem Übernehmen zum Nachlesen
      const roh = 'Also hallo erst mal. Treppensteigen, vier Stufen. Links kein Schmerz. Rechts Schmerz bei 90 Grad.';
      await feld.fill(roh);
      await page.locator(`${F} .notiz-ki`).getByRole('button', { name: 'Kürzen und in Abschnitte ordnen' }).click();
      await page.locator('#kiVorschauConfirmBtn').click();
      const ki = page.locator(`${F} .notiz-ki`);
      await ki.getByText('Nicht oder nur teilweise übernommen').waitFor();
      assert.match(await ki.innerText(), /Rohtext \(Entwurf\)[\s\S]*Also hallo erst mal[\s\S]*Rechts Schmerz bei 90 Grad/);
      assert.equal(await feld.inputValue(), roh, 'vor dem Übernehmen bleibt der Rohtext');
      await passtInsBild(page, `${F} .modal`, `${name} Kürzen`);
      await ki.getByRole('button', { name: 'Übernehmen', exact: true }).scrollIntoViewIfNeeded();
      await page.waitForTimeout(1100);   // „Fertig“ der Vorschau blendet aus
      await bild(page, `${name}-kuerzen-${id}`);
      await ki.getByRole('button', { name: 'Übernehmen', exact: true }).click();
      assert.match(await feld.inputValue(), /^Maßnahmen: Treppensteigen, vier Stufen\n/);
      await ki.getByText('Rohtext (Entwurf), wird nicht gespeichert').click();
      assert.match(await ki.innerText(), /Also hallo erst mal/);
      await ki.getByRole('button', { name: 'Rohtext zurückholen' }).click();
      assert.equal(await feld.inputValue(), roh);
      await page.keyboard.press('Escape');
      await page.locator('#confirmModal').getByText('Eingaben verwerfen?').waitFor();
      await page.locator('#confirmModalOk').click();
    }
    if (!lokal) await page.locator(`${F} .modal-close`).click();
    await page.locator(F).waitFor({ state: 'detached' });
    if (id === 'dokuEintragText') await page.locator('#patientDetailModal :is(.modal-close, .px-local-back):visible').first().click();
  }
  assert.equal(kurz.length, lokal ? 2 : 0);
  assert.ok(kurz.every((k) => /^[0-9a-f-]{36}$/.test(k)));
  assert.deepEqual(toene, lokal ? ['audio/wav', 'audio/wav'] : []);
  ok(`${name}: ${lokal ? 'Mikrofon in beiden Fenstern, Speichern wartet auf das Diktat, Rückfrage, Esc nur für die KI-Vorschau' : 'kein Mikrofon in beiden Fenstern'}`);
  ohneFehler(app, name);
  await kontext.close();
}

const mikroBrowser = await chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
try {
  // Zwei Gruppen: acht Dashboards auf einmal bremsen sich gegenseitig aus. PROBE_NUR=diktat lässt die erste weg.
  const lauf = process.env.PROBE_NUR === 'diktat' ? [] : await Promise.allSettled([ganzerWeg({ breite: 1280, theme: 'hell' }), ganzerWeg({ breite: 820, theme: 'dunkel' }), ganzerWeg({ breite: 390, theme: 'hell' }), terminkarte(), sonderfaelle()]);
  lauf.push(...await Promise.allSettled([diktat({ breite: 1280, lokal: true }), diktat({ breite: 390, lokal: true }), diktat({ breite: 1280, lokal: false })]));
  const rot = lauf.filter((l) => l.status === 'rejected');
  for (const r of rot) console.log('FEHL', String(r.reason?.stack || r.reason).split('\n').slice(0, 14).join('\n'));
  console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
  if (rot.length) process.exitCode = 1;
} finally { await browser.close(); await mikroBrowser.close(); await server.stop(); }
