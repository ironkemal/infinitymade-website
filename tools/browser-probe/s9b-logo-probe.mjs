/**
 * s9b-logo-probe.mjs — Browserabnahme S9b Teil A: Sitzungsnotiz Logopädie und „Dokumentation offen“.
 * Fallnummern nach der Abnahmeliste S9bA. Beide Designs, hell und dunkel, 1280 und 390 px, nur erfundene Daten.
 * Aufruf: node tools/browser-probe/s9b-logo-probe.mjs [liste|fenster|speichern|akte …]   (PROBE_BILD=<Ordner> legt Bilder ab)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8292';
const OWNER = '10000000-0000-4000-8000-000000000001', MITARB = '10000000-0000-4000-8000-000000000002';
const PAT = '20000000-0000-4000-8000-000000000001', PAT2 = '20000000-0000-4000-8000-000000000002';
const RX = '30000000-0000-4000-8000-0000000000a1', RX_PHYSIO = '30000000-0000-4000-8000-0000000000a2', RX_FERTIG = '30000000-0000-4000-8000-0000000000a3';
const TERMIN = '40000000-0000-4000-8000-000000000001';
const KARTENTERMIN = '40000000-0000-4000-8000-000000000003';   // im Kalender: Petra, 09:45, noch nicht abgeschlossen
const T = (/** @type {number} */ n) => `40000000-0000-4000-8000-0000000002${String(n).padStart(2, '0')}`;
const F = '#dokuFenster';
if (process.env.PROBE_BILD) mkdirSync(process.env.PROBE_BILD, { recursive: true });

/** Nachbildung der Regeln aus 0190, soweit die Oberfläche sie braucht. Lesen läuft durch die echten Filter der Fixture. */
const einschub = `
const PAT_A = (tabellen.leads || []).find((l) => l.id === '${PAT}'), PAT_B = (tabellen.leads || []).find((l) => l.id === '${PAT2}');
const rx = (id, bereich, l, mehr = {}) => ({ id, owner_id: '${OWNER}', patient_id: l?.id, lead_id: l?.id, therapie_bereich: bereich, status: 'in_therapy', abrechnung_status: 'bereit', payment_type: 'gkv',
  heilmittel: bereich === 'stimme' ? 'Sprech- und Sprachtherapie 45' : 'KG', heilmittel_position: bereich === 'stimme' ? '33101' : '20501', anzahl_einheiten: 10, kostentraeger_ik: '109905003', krankenkasse_ik: '109905003',
  diagnosegruppe: 'ST1', icd10: 'R49.0', leitsymptomatik: 'a', frequenz: '1-2x wöchentlich', doctor_lanr: '123456601', doctor_bsnr: '123456700', behandlungsbeginn: '2026-10-08', bericht_status: null, entlassmanagement: false,
  prescription_sessions: ['19', '20', '21'].map((t, i) => ({ id: id + i, session_number: i + 1, status: 'done', done_at: '2026-10-' + t + 'T09:00:00Z', heilmittel_index: 0, bookings: { id: 'x' + i, user_id: '${OWNER}', service_id: null, services: null } })),
  ausstellungsdatum: '2026-10-01', created_at: '2026-10-01T09:00:00Z', geloescht_at: null, leads: clone(l), ...mehr });
const LOGO = rx('${RX}', 'stimme', PAT_A), PHYSIO = rx('${RX_PHYSIO}', 'physio', PAT_B), FERTIG = rx('${RX_FERTIG}', 'stimme', PAT_B, { status: 'billed', abrechnung_status: 'abgerechnet' });
const sitz = (id, r, termin, tag, user) => ({ id, prescription_id: r.id, booking_id: termin, session_number: 1, status: 'done', done_at: tag + 'T09:00:00Z', notes: null, prescriptions: r,
  bookings: { id: termin, start_time: tag + 'T08:00:00Z', user_id: user, status: 'completed' } });
const notiz = (id, termin, tag, mehr) => ({ id, eintrag_id: id, version: 1, owner_id: '${OWNER}', lead_id: '${PAT}', booking_id: termin, prescription_id: '${RX}', datum: tag, kategorie: 'behandlung', text: 'Text', wichtig: false,
  ist_aktuell: true, verfasst_von: '${OWNER}', created_at: tag + 'T10:00:00Z', storniert_am: null, ...mehr });
if (!window.__tab) {
  window.__tab = tabellen; window.__sb = createClient; window.__log = []; window.__eintragFehler = []; window.__api = [];
  Object.assign(tabellen, { patient_dokumente: [],
    behandlungsnotizen: [notiz('n-alt', '${T(0)}', '2026-10-19', { text: 'Maßnahmen: Atmung tief\\nWirkung: besser — stabil' }), notiz('n-befund', '${T(1)}', '2026-10-20', { kategorie: 'befund' })],
    prescriptions: [LOGO, PHYSIO, FERTIG],
    prescription_sessions: [sitz('s0', LOGO, '${T(0)}', '2026-10-19', '${OWNER}'), sitz('s1', LOGO, '${T(1)}', '2026-10-20', '${OWNER}'), sitz('s2', LOGO, '${T(2)}', '2026-10-21', '${MITARB}'),
      sitz('s3', FERTIG, '${T(3)}', '2026-10-14', '${OWNER}'), sitz('s4', LOGO, '${T(4)}', '2026-03-10', '${OWNER}'), sitz('s5', PHYSIO, '${T(5)}', '2026-10-20', '${OWNER}')] });
  for (const b of tabellen.bookings || []) if (['${TERMIN}', '${KARTENTERMIN}'].includes(b.id)) Object.assign(b, { prescription_sessions: [{ id: 'sj', session_number: 4, status: 'planned', prescriptions: LOGO }] });
}
const ICH = () => (window.__rsRolle === 'employee' ? '${MITARB}' : '${OWNER}');
window.__rsAntwort = ({ tabelle, roh, schreib, daten }) => {
  if (tabelle !== 'behandlungsnotizen') return;
  if (window.__modus === 'fehlt') return { data: null, error: { code: 'PGRST205', message: 'fehlt' } };
  if (window.__modus === 'lesefehler' && !schreib) return { data: null, error: { code: '57014', message: 'timeout' } };
  const t = tabellen.behandlungsnotizen;
  if (schreib === 'insert') {
    window.__log.push({ art: 'notiz', kategorie: daten.kategorie, booking: daten.booking_id });
    const f = window.__eintragFehler.shift();
    const zeile = { version: 1, prescription_id: null, storniert_am: null, ...daten, ist_aktuell: true, verfasst_von: ICH(), created_at: new Date(Date.now() + t.length * 1000).toISOString() };
    if (f === 'gespeichert-ohne-antwort') { t.push(zeile); return { data: null, error: { message: 'TypeError: Failed to fetch' } }; }
    if (f) return { data: null, error: f };
    if (t.some((z) => z.id === daten.id)) return { data: null, error: { code: '23505', message: 'duplicate key' } };
    t.push(zeile);
    return { data: null, error: null };
  }
  if (schreib === 'update') {
    const z = t.find((x) => roh.includes('id.eq.' + x.id));
    Object.assign(z, { ...daten, storniert_am: new Date().toISOString(), storniert_von: ICH() });
    return { data: [{ id: z.id }], error: null };
  }
};
`;
/** @param {string} sektor */
const fixture = (sektor) => (/** @type {string} */ f) => {
  const neu = f.replaceAll("sector: 'podologie'", `sector: '${sektor}'`).replace('const wertAn = ', `${einschub}\nconst wertAn = `)
    .replace("module !== 'abrechnung'", "(module !== 'abrechnung' || window.__mitAbrechnung) && !(module === 'notes' && window.__ohneNotizen)");
  for (const m of ['window.__log = []', 'window.__ohneNotizen', `sector: '${sektor}'`]) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

async function bild(page, name) {
  if (process.env.PROBE_BILD) { await page.waitForTimeout(350); await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`) }); }
}

/** Nichts ragt über den Rand, alle Knöpfe in `ziele` sind mindestens 44 px hoch. */
async function passt(page, sel, was, ziele = '') {
  const r = await page.evaluate(([s, z]) => {
    const box = document.querySelector(s), rand = document.documentElement.clientWidth;
    const sichtbar = (e) => e.getClientRects().length > 0;
    return { doc: document.documentElement.scrollWidth - rand, box: box.scrollWidth - box.clientWidth,
      raus: [...box.querySelectorAll('button, input, textarea, label, p, li')].filter((e) => sichtbar(e) && e.getBoundingClientRect().right > rand + 1).map((e) => e.outerHTML.slice(0, 80)),
      klein: z ? [...box.querySelectorAll(z)].filter((e) => sichtbar(e) && e.getBoundingClientRect().height < 43.5).map((e) => `${e.className} ${e.getBoundingClientRect().height}`) : [] };
  }, [sel, ziele]);
  assert.ok(r.doc <= 1 && r.box <= 1 && !r.raus.length && !r.klein.length, `${was}: ${JSON.stringify(r)}`);
}

/** Antworten des Abschlusses der Reihe nach aus window.__api; ohne Vorgabe Erfolg samt Eintrag wie 0190. */
async function routeAbschluss(page) {
  await page.route('**/billing/positions', (route) => route.fulfill({ status: 200, contentType: 'application/json',
    body: JSON.stringify({ positions: [{ x: 'X3101', kat: 'Therapie', label: 'Stimmtherapie', preis: 50 }, { x: 'X0501', kat: 'Therapie', label: 'Krankengymnastik', preis: 30 }] }) }));
  await page.route('**/booking/*/sitzung-abschliessen', async (route) => {
    const { notiz } = route.request().postDataJSON();
    const id = decodeURIComponent(route.request().url().split('/').at(-2) || '');
    const a = await page.evaluate(([n, b, l]) => {
      window.__log.push({ art: 'abschluss', notiz: n });
      const vorgabe = window.__api.shift() || null, t = window.__tab.behandlungsnotizen;
      if ((!vorgabe || vorgabe.gespeichert) && n && !t.some((z) => z.booking_id === b && z.text === n)) {
        t.push({ id: 'n-srv', eintrag_id: 'n-srv', version: 1, owner_id: '10000000-0000-4000-8000-000000000001', lead_id: l, booking_id: b, datum: '2026-10-23', kategorie: 'behandlung', text: n, wichtig: false,
          ist_aktuell: true, verfasst_von: '10000000-0000-4000-8000-000000000001', created_at: new Date().toISOString(), storniert_am: null });
      }
      return vorgabe;
    }, [notiz, id, PAT]);
    if (a?.warte) await new Promise((r) => setTimeout(r, a.warte));
    if (a?.abbruch) return route.abort('timedout');
    return route.fulfill({ status: a?.status || 200, contentType: 'application/json', body: JSON.stringify(a?.error ? { error: a.error } : { prescriptionIds: [RX] }) });
  });
}

/** @param {any} o @param {{ sektor?: string, vorher?: string }} [w] */
async function seite(o, { sektor = 'logopaedie', vorher = '' } = {}) {
  const app = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', design: 'neu', breite: 1280, hoehe: 900, ...o,
    fixtureAnpassen: (/** @type {string} */ f) => `${vorher}\n${fixture(sektor)(f)}` });
  app.page.setDefaultTimeout(9000);
  await routeAbschluss(app.page);
  Object.assign(app, { beobachtung: konsoleBeobachten(app.page) });
  await ruhe(app.page, 400);
  return app;
}
async function zu(app, was, erlaubt = /^$/) {
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`);
  assert.deepEqual(app.beobachtung.fehler.filter((/** @type {any} */ f) => !erlaubt.test(typeof f === 'string' ? f : JSON.stringify(f))), [], `${was}: Konsole`);
  await app.kontext.close();
}

/** Abschlussfenster über die Funktion, die auch die Terminkarte ruft. */
async function fenster(page, { bereich = 'stimme', sektor = 'logopaedie', booking = TERMIN, darf = true } = {}) {
  await page.evaluate(async ([b, s, id, d, l, o]) => {
    const m = await import(performance.getEntriesByType('resource').map((r) => r.name).find((n) => /\/module\/behandlungsdoku\.js/.test(n)) || '/module/behandlungsdoku.js');
    window.__fertig = undefined;
    m.schliesseSitzungAb({ supabase: window.__sb(), getOwnerId: () => o, userId: () => o, getBusinessId: () => null, showToast() {}, frage: (f) => new Promise((r) => { window.__frage = f.title; window.__antworte = (v) => { window.__frage = ''; r(v); }; }), frageGrund: null, darf: () => d, sektor: () => s },
      { booking: { id, start_time: '2026-10-23T08:00:00Z', prescription_sessions: b ? [{ id: 'sj', prescriptions: { therapie_bereich: b } }] : [] }, apiBase: location.origin,
        findeLead: async () => (window.__ohnePatient ? null : l) }).then((r) => { window.__fertig = r; });
  }, [bereich, sektor, booking, darf, PAT, OWNER]);
  await page.locator(`${F} [data-abschliessen]`).waitFor();
  await page.waitForTimeout(80);   // das Fenster setzt den Fokus nach 50 ms
}
const feld = (page, n) => page.locator(`${F} [data-${n}]`);
const log = (page) => page.evaluate(() => { const l = window.__log; window.__log = []; return l; });
const arten = (page, booking) => page.evaluate((b) => window.__tab.behandlungsnotizen.filter((z) => z.booking_id === b).map((z) => z.kategorie), booking);
const karteVon = (page, design) => page.locator(design === 'neu' ? '.px-k-doku-offen' : '#ublDokuOffen .doku-offen-box');

// ── Liste „Dokumentation offen“ ─────────────────────────────────────────────
async function liste() {
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) {
    const app = await seite({ design, theme, breite }), { page } = app, name = `${design}-${breite}-${theme}`;
    const karte = karteVon(page, design);
    await karte.scrollIntoViewIfNeeded();
    const txt = await karte.innerText();
    assert.match(txt, /Dokumentation offen \(3\)/, name);
    assert.match(txt, /letzte 90 Tage/);
    assert.match(txt, /21\.10\.2026[\s\S]*20\.10\.2026[\s\S]*14\.10\.2026[^\n]*abgerechnet/);
    assert.doesNotMatch(txt, /10\.03\.2026|19\.10\.2026|KG|intern/);
    await passt(page, design === 'neu' ? '.px-k-doku-offen' : '#ublDokuOffen', name, breite === 390 ? '.doku-offen-btn' : '');
    await bild(page, `liste-${name}`);
    ok(`Fall 21, 22, 26, 27, 34, 35: Liste ${name}`);
    await zu(app, name);
  }
  for (const design of ['neu', 'alt']) {
    let app = await seite({ design, rolle: 'employee' }), txt = await karteVon(app.page, design).innerText();
    assert.match(txt, /Dokumentation offen \(1\)[\s\S]*nur Ihre Termine[\s\S]*21\.10\.2026/);
    assert.equal(await app.page.locator('[data-start-insel="bedarf"]').count(), 0, 'Handlungsbedarf bleibt der Inhabung vorbehalten');
    await zu(app, `Mitarbeit ${design}`);
    ok(`Fall 17, E51: Mitarbeiterin mit Recht „Notizen“ sieht nur eigene Termine (${design})`);
    app = await seite({ design, rolle: 'employee' }, { vorher: 'window.__ohneNotizen = true;' });
    assert.equal(await karteVon(app.page, design).count(), 0);
    await fenster(app.page, { darf: false });
    assert.equal(await app.page.locator(`${F} :is(textarea, input)`).count(), 0, 'ohne Recht keine Dokumentationsfelder');
    await zu(app, `ohne Recht ${design}`);
    ok(`Fall 16: ohne Recht „Notizen“ weder Liste noch Felder (${design})`);
    app = await seite({ design }, { vorher: "window.__modus = 'lesefehler';" });
    txt = await karteVon(app.page, design).innerText();
    assert.match(txt, /konnte nicht geprüft werden/);
    assert.doesNotMatch(txt, /\(0\)|alles dokumentiert/i);
    await app.page.evaluate(() => { window.__modus = ''; });
    await karteVon(app.page, design).getByRole('button', { name: 'Erneut prüfen' }).click();
    await karteVon(app.page, design).getByText('Dokumentation offen (3)').waitFor();
    await zu(app, `Ladefehler ${design}`);
    ok(`Fall 30: Ladefehler erkennbar, „Erneut prüfen“ lädt (${design})`);
    app = await seite({ design }, { vorher: "window.__modus = 'fehlt';" });
    assert.equal(await karteVon(app.page, design).count(), 0);
    await zu(app, `Tabelle fehlt ${design}`);
    for (const sektor of ['physiotherapy', 'ergotherapie', 'podologie']) {
      app = await seite({ design }, { sektor, vorher: "window.__modus = 'lesefehler';" });
      assert.equal(await karteVon(app.page, design).count(), 0, sektor);
      await zu(app, `${sektor} ${design}`);
    }
    ok(`Fall 19, 31, 32, 33: ohne 0190 und in Physio, Ergo, Podologie keine Liste und keine Fehlermeldung (${design})`);
  }
}

// ── Fenster: Aufbau, beide Designs ──────────────────────────────────────────
async function fensterBau() {
  for (const design of ['neu', 'alt']) for (const theme of ['hell', 'dunkel']) for (const breite of [1280, 390]) {
    const app = await seite({ design, theme, breite }), { page } = app, name = `${design}-${breite}-${theme}`;
    if (theme === 'hell') {       // echter Weg über Kalender und Terminkarte
      await wechsle(page, 'calendar');
      if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
      await ruhe(page, 400);
      await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Petra' }).first().click();
      await page.locator('#bkActionStartBtn').click();
    } else await fenster(page);
    await feld(page, 'besonderheit').waitFor();
    assert.deepEqual(await page.locator(`${F} :is(label:not(.doku-chip), legend)`).evaluateAll((l) => l.map((x) => x.firstChild.textContent.trim())),
      ['Maßnahmen (optional)', 'Wirkung (optional)', 'Ergänzung zur Wirkung (optional)', 'Besonderheiten (optional)', 'Übung für zu Hause (optional)']);
    const txt = await page.locator(F).innerText();
    assert.match(txt, /Erscheint nicht im Arztbericht, gehört aber zur Akte\./);
    assert.match(txt, /Abschließen bleibt möglich/);
    assert.doesNotMatch(txt, /intern/i);
    assert.equal(await page.locator(`${F} [name="dokuWirkung"]:checked`).count(), 0);
    assert.equal(await feld(page, 'fehler').getAttribute('role'), 'alert');
    assert.equal(await page.locator(`${F} .modal-close`).getAttribute('aria-label'), 'Schließen');
    if (theme === 'dunkel') await feld(page, 'letzter').getByRole('button').waitFor();
    await passt(page, `${F} .modal`, name, breite === 390 ? '.doku-chip, .modal-close, .modal-footer button, .doku-letzter button' : '');
    await bild(page, `fenster-${name}`);
    if (breite === 390) { await feld(page, 'eigenuebung').scrollIntoViewIfNeeded(); await bild(page, `fenster-unten-${name}`); }
    // Fokus bleibt im Fenster, vor- und rückwärts
    await page.waitForTimeout(80);
    for (const taste of ['Tab', 'Shift+Tab']) for (let i = 0; i < 16; i++) {
      await page.keyboard.press(taste);
      assert.ok(await page.evaluate((f) => !!document.activeElement?.closest(f), F), `${name}: Fokus verlässt das Fenster (${taste} ${i})`);
    }
    if (theme === 'hell') {        // echter Rückfrage-Dialog der App
      await feld(page, 'besonderheit').fill('x');
      await page.keyboard.press('Escape');
      await page.locator('#confirmModal').getByText('Eingaben verwerfen?').waitFor();
      await page.locator('#confirmModalCancel').click();
      assert.equal(await feld(page, 'besonderheit').inputValue(), 'x');
      await feld(page, 'besonderheit').fill('');
    }
    await page.keyboard.press('Escape');
    await page.locator(F).waitFor({ state: 'detached' });
    ok(`Fall 01, 03, 09, 34, 35, 36: Fenster ${name}, leer schließt ohne Rückfrage`);
    await zu(app, name);
  }
}

// ── Speichern, Fehlerwege ───────────────────────────────────────────────────
async function speichern() {
  const app = await seite({}), { page } = app;
  const klick = () => page.locator(`${F} [data-abschliessen]`).click();
  const weg = () => page.locator(F).waitFor({ state: 'detached' });
  const meldung = async (/** @type {RegExp} */ re) => { await feld(page, 'fehler').getByText(re).waitFor(); return feld(page, 'fehler').innerText(); };

  await fenster(page, { booking: 'b-leer' });
  await klick(); await weg();
  assert.deepEqual(await log(page), [{ art: 'abschluss', notiz: '' }]);
  ok('Fall 03: alles leer schließt ab');

  // Fall 13, 36
  await fenster(page, { booking: 'b-1' });
  await feld(page, 'letzter').getByRole('button').click();
  assert.equal(await feld(page, 'text').inputValue(), 'Atmung tief');
  assert.equal(await page.locator(`${F} [name="dokuWirkung"]:checked`).count() + (await feld(page, 'wirkung-text').inputValue()).length + (await feld(page, 'besonderheit').inputValue()).length, 0);
  await feld(page, 'text').press('End'); await page.keyboard.press('Enter'); await page.keyboard.type('Zeile 2');
  assert.equal(await feld(page, 'text').inputValue(), 'Atmung tief\nZeile 2');
  assert.equal(await feld(page, 'doku-leer-hinweis').isVisible(), false);
  ok('Fall 13, 36: Übernahme füllt nur Maßnahmen, Enter macht eine neue Zeile');

  // Fall 04: zweiter Zusatzeintrag scheitert
  await page.locator(`${F} label.doku-chip`, { hasText: 'Besser' }).click();
  await feld(page, 'wirkung-text').fill('stabil');
  await feld(page, 'besonderheit').fill('Besonderheit X');
  await feld(page, 'eigenuebung').fill('Übung Y');
  await page.evaluate(() => { window.__eintragFehler = [null, { code: '42501', message: 'nein' }]; });
  await klick();
  const m4 = await meldung(/Übung für zu Hause/);
  assert.match(m4, /Bereits gespeichert: „Besonderheiten“/);
  assert.deepEqual(await Promise.all(['text', 'wirkung-text', 'besonderheit', 'eigenuebung'].map((n) => feld(page, n).inputValue())), ['Atmung tief\nZeile 2', 'stabil', 'Besonderheit X', 'Übung Y']);
  assert.deepEqual((await log(page)).map((l) => l.kategorie || l.art), ['besonderheit', 'eigenuebung']);
  assert.deepEqual([await feld(page, 'besonderheit').evaluate((e) => e.readOnly), await feld(page, 'eigenuebung').evaluate((e) => e.readOnly)], [true, false]);
  await bild(page, 'fehler-zusatz-neu-1280-hell');
  ok('Fall 04: zweiter Eintrag scheitert, Fenster offen, Sitzung nicht abgeschlossen, Gespeichertes gesperrt');

  // Fall 05, 06, 10, 18
  const PT409 = 'Ihr Text wurde nicht gespeichert, zum Beispiel weil das Recht „Notizen“ fehlt.';
  for (const [status, error] of /** @type {const} */ ([[409, PT409], [403, 'Diese Praxis ist gekündigt und nur noch lesbar.'], [503, 'Der Sitzungsabschluss konnte nicht bestätigt werden.']])) {
    await page.evaluate((f) => { window.__api = [f]; }, { status, error });
    await klick();
    const m = await meldung(new RegExp(error.slice(0, 25)));
    assert.ok(m.startsWith(error), 'Meldung des Servers wörtlich');
    assert.match(m, /Bereits gespeichert: „Besonderheiten“ und „Übung für zu Hause“/);
    assert.equal(await feld(page, 'text').inputValue(), 'Atmung tief\nZeile 2');
  }
  assert.deepEqual((await log(page)).map((l) => l.kategorie || l.art), ['eigenuebung', 'abschluss', 'abschluss', 'abschluss']);
  ok('Fall 05, 06, 10, 18: Wiederholung ohne Doppel; 409, 403 und 503 wörtlich, Texte bleiben, Gespeichertes genannt');

  // Fall 07: Abschluss kam an, die Antwort nicht
  await page.evaluate(() => { window.__api = [{ gespeichert: true, abbruch: true }]; });
  await klick(); await meldung(/nicht bestätigt/);
  await klick(); await weg();
  const l7 = await log(page);
  assert.deepEqual(l7.map((l) => l.notiz), Array(2).fill('Maßnahmen: Atmung tief\nZeile 2\nWirkung: besser — stabil'));
  assert.deepEqual((await arten(page, 'b-1')).sort(), ['behandlung', 'besonderheit', 'eigenuebung']);
  ok('Fall 02, 07, 12: nach Zeitüberschreitung kein Doppel, drei Arten, Sitzungsnotiz nur Maßnahmen und Wirkung');

  // Fall 07: Zusatzeintrag kam an, die Antwort nicht
  await fenster(page, { booking: 'b-2' });
  await feld(page, 'besonderheit').fill('Unklarer Ausgang');
  await page.evaluate(() => { window.__eintragFehler = ['gespeichert-ohne-antwort']; });
  await klick(); await meldung(/nicht bestätigt/);
  assert.equal(await feld(page, 'besonderheit').evaluate((e) => e.readOnly), true);
  await klick(); await weg();
  assert.deepEqual(await arten(page, 'b-2'), ['besonderheit']);
  ok('Fall 07: Zusatzeintrag mit verlorener Antwort wird nicht doppelt');
  await log(page);

  // Fall 08
  await fenster(page, { booking: 'b-3' });
  await feld(page, 'besonderheit').fill('Doppelklick');
  await page.evaluate(() => { window.__api = [{ warte: 300 }]; });
  await page.locator(`${F} [data-abschliessen]`).evaluate((b) => { b.click(); b.click(); });
  assert.equal(await page.locator(`${F} [data-abschliessen]`).isDisabled(), true);
  await weg();
  assert.deepEqual((await log(page)).map((l) => l.kategorie || l.art), ['besonderheit', 'abschluss']);
  ok('Fall 08: Doppelklick speichert genau einmal');

  // Fall 14
  await page.evaluate(() => { window.__ohnePatient = true; });
  await fenster(page, { booking: 'b-4' });
  await feld(page, 'text').fill('Text'); await feld(page, 'besonderheit').fill('Nicht in die Notiz');
  await klick(); await meldung(/nicht eindeutig zugeordnet/);
  assert.deepEqual(await log(page), []);
  await feld(page, 'besonderheit').fill('');
  await klick(); await weg();
  assert.deepEqual(await log(page), [{ art: 'abschluss', notiz: 'Maßnahmen: Text' }]);
  await page.evaluate(() => { window.__ohnePatient = false; });
  ok('Fall 14: ohne eindeutigen Patienten wird nichts gespeichert und nichts in die Sitzungsnotiz gemischt');

  // Zu lang: vor dem ersten Speichern
  await fenster(page, { booking: 'b-5' });
  await feld(page, 'text').evaluate((e) => { e.value = 'x'.repeat(e.maxLength); e.dispatchEvent(new Event('input', { bubbles: true })); });
  await feld(page, 'besonderheit').fill('Wird nicht gespeichert');
  await klick(); await meldung(/zusammen zu lang/);
  assert.deepEqual(await log(page), []);
  ok('Fall 10: Maßnahmen und Wirkung über der Grenze werden vor dem Speichern gemeldet, statt still in der Alt-Notiz zu landen');
  await page.keyboard.press('Escape'); await page.evaluate(() => window.__antworte(true)); await weg();

  // Fall 09: jedes Feld einzeln, drei Wege zum Schließen
  const wege = [() => page.keyboard.press('Escape'), () => page.locator(`${F} .modal-close`).click(), () => page.locator(`${F} .modal-footer button`, { hasText: 'Abbrechen' }).click()];
  for (const [i, n] of ['text', 'wirkung', 'wirkung-text', 'besonderheit', 'eigenuebung'].entries()) {
    await fenster(page, { booking: 'b-6' });
    if (n === 'wirkung') await page.locator(`${F} label.doku-chip`).first().click(); else await feld(page, n).fill('x');
    await wege[i % 3]();
    assert.equal(await page.evaluate(() => window.__frage), 'Eingaben verwerfen?', n);
    await page.evaluate(() => window.__antworte(false));
    assert.equal(await page.locator(F).count(), 1);
    await wege[(i + 1) % 3]();
    await page.evaluate(() => window.__antworte(true));
    await weg();
    assert.equal(await page.evaluate(() => window.__fertig), null);
  }
  assert.deepEqual(await log(page), []);
  ok('Fall 09: Rückfrage bei jedem der fünf Felder über Esc, Schließen und Abbrechen');

  // Fall 15: späte Antwort eines geschlossenen Fensters
  await page.evaluate(() => {
    const alt = window.__rsAntwort; let erste = true;
    window.__rsAntwort = (a) => {
      if (a.tabelle === 'behandlungsnotizen' && !a.schreib && a.roh.some((r) => r.startsWith('lead_id.eq.')) && erste) { erste = false; return new Promise((r) => setTimeout(() => r({ data: window.__tab.behandlungsnotizen.filter((z) => z.id === 'n-alt'), error: null }), 700)); }
      if (a.tabelle === 'behandlungsnotizen' && !a.schreib && a.roh.some((r) => r.startsWith('lead_id.eq.'))) return { data: [], error: null };
      return alt(a);
    };
    window.__antwortAlt = alt;
  });
  await fenster(page, { booking: 'b-7' });
  await page.waitForTimeout(80);
  await page.keyboard.press('Escape'); await weg();
  await fenster(page, { booking: 'b-8' });
  await page.waitForTimeout(1000);
  assert.equal(await feld(page, 'letzter').isVisible(), false, 'Eintrag des ersten Patienten darf nicht erscheinen');
  await page.keyboard.press('Escape'); await weg();
  await page.evaluate(() => { window.__rsAntwort = window.__antwortAlt; });
  ok('Fall 15: verspätete Antwort des vorigen Patienten wird verworfen');

  // Fall 31, 32, 33 und 19
  for (const [bereich, sektor] of [['physio', 'logopaedie'], ['ergo', 'logopaedie'], ['podo', 'logopaedie'], ['', 'physiotherapy'], ['', 'ergotherapie'], ['', 'podologie']]) {
    await fenster(page, { bereich, sektor, booking: 'b-9' });
    assert.equal(await page.locator(`${F} :is(textarea, input)`).count(), 1, `${bereich}/${sektor}`);
    assert.match(await page.locator(F).innerText(), /Dokumentation \(optional\)/);
    if (bereich === 'physio') { await feld(page, 'letzter').getByRole('button').click(); assert.match(await feld(page, 'text').inputValue(), /^Maßnahmen: [^]*\nWirkung: /, 'übernimmt weiter den ganzen Text'); await feld(page, 'text').fill(''); }
    await page.keyboard.press('Escape'); await weg();
  }
  ok('Fall 31, 32, 33: Physio, Ergo und Podologie behalten ein Feld und übernehmen den ganzen Text');
  await zu(app, 'Speichern', /Failed to load resource|40[39]|503|ERR_TIMED_OUT/);

  const box = await seite({}, { vorher: "window.__modus = 'fehlt';" });
  await fenster(box.page);
  assert.equal(await box.page.locator(`${F} :is(textarea, input)`).count(), 1);
  await feld(box.page, 'text').fill('Wie bisher');
  await box.page.locator(`${F} [data-abschliessen]`).click();
  await box.page.locator(F).waitFor({ state: 'detached' });
  assert.deepEqual(await log(box.page), [{ art: 'abschluss', notiz: 'Wie bisher' }]);
  await zu(box, 'Box ohne 0190');
  ok('Fall 19: ohne 0190 ein Feld, Abschluss wie bisher, keine Fehlmeldung');
}

// ── Akte, Storno, Abrechnung ────────────────────────────────────────────────
async function akte() {
  for (const design of ['neu', 'alt']) {
    const app = await seite({ design }), { page } = app;
    const karte = karteVon(page, design);
    await page.evaluate((b) => window.__tab.bookings.push({ ...window.__tab.bookings[0], id: b, lead_id: '20000000-0000-4000-8000-000000000001', start_time: '2026-10-20T08:00:00Z', end_time: '2026-10-20T08:45:00Z', status: 'completed', prescription_sessions: [] }), T(1));
    await karte.locator('.doku-offen-zeile', { hasText: '20.10.2026' }).getByRole('button').first().click();
    await page.locator('.pd-tab[data-tab="notes"]').click();
    const host = page.locator('#pdDokuHost');
    await host.getByText('Atmung tief').waitFor();
    ok(`Fall 21: Klick in der Liste öffnet die Akte des Patienten (${design})`);

    // Fall 24: Nachtrag am Termin; Fall 25: Storno. Die Liste zieht ohne Neuladen nach.
    await host.getByRole('button', { name: '+ Eintrag' }).click();
    await page.locator(`${F} [data-text]`).fill('Nachtrag Artikulation');
    assert.ok(await page.locator(`${F} [data-termin] option[value="${T(1)}"]`).count(), 'Termin vom 20.10. ist wählbar');
    await page.locator(`${F} [data-termin]`).selectOption(T(1));
    await page.locator(`${F} [data-speichern]`).click();
    await page.locator(F).waitFor({ state: 'detached' });
    await page.waitForTimeout(900);
    assert.match(await karte.evaluate((e) => e.textContent), /Dokumentation offen \(2\)/);
    await host.locator('.doku-eintrag', { hasText: 'Nachtrag Artikulation' }).getByRole('button', { name: 'Stornieren' }).click();
    await page.locator('#inputModalField').fill('falscher Patient');
    await page.locator('#inputModalOk').click();
    await host.getByText('Grund: falscher Patient').waitFor();
    await page.waitForTimeout(900);
    assert.match(await karte.evaluate((e) => e.textContent), /Dokumentation offen \(3\)/);
    ok(`Fall 24, 25: Nachtrag schließt die Lücke, Storno öffnet sie sofort wieder (${design})`);
    await page.locator('#patientDetailModal :is(.modal-close, .px-local-back):visible').first().click();

    await wechsle(page, 'abrechnung');
    await page.locator('[data-ga-id="neu"]:visible').click({ timeout: 3000 }).catch(() => {});   // neues Design: Liste links, Auswahl rechts
    await page.locator('#abAuswahlContent .ab-gruppe-header').first().click();
    const zeile = page.locator('#abAuswahlContent tr', { hasText: 'Erika Musterfrau' }).first();
    // Der Hinweis steht in voller Breite in der Meldezeile direkt unter dieser Verordnung.
    const meldung = zeile.locator('xpath=following-sibling::tr[1][contains(@class, "ab-zeile-meldung")]');
    await meldung.getByText(/Dokumentation offen: 3 erbrachte Einheiten ohne Behandlungseintrag \(.*10\.03\.2026.*\) — Abrechnen bleibt möglich/).waitFor();
    assert.equal(await page.locator('#abAuswahlContent').getByText(/Dokumentation offen: /).count(), 1, 'Physio-Zeile ohne Hinweis');
    if (process.env.PROBE_DEBUG) console.log(await zeile.innerText());
    assert.equal(await zeile.locator('input[type="checkbox"]').isDisabled(), false, 'bleibt auswählbar');
    await zeile.scrollIntoViewIfNeeded();
    await bild(page, `abrechnung-${design}-1280-hell`);
    ok(`Fall 21, 25, 27: Abrechnung nennt alle Lücken der Verordnung ohne Zeitgrenze (${design})`);

    // Fall 24, 30 in der Abrechnung: jedes Öffnen prüft neu
    const nochmal = async () => {
      await wechsle(page, 'uebersicht'); await wechsle(page, 'abrechnung');
      await page.waitForTimeout(1200);
      if (!await zeile.isVisible()) await page.locator('#abAuswahlContent .ab-gruppe-header').first().click();
      return meldung.innerText();
    };
    await page.evaluate((b) => window.__tab.behandlungsnotizen.push({ ...window.__tab.behandlungsnotizen[0], id: 'n-nach', eintrag_id: 'n-nach', booking_id: b }), T(1));
    assert.match(await nochmal(), /Dokumentation offen: 2 erbrachte Einheiten/);
    await page.evaluate(() => { window.__modus = 'lesefehler'; });
    const text = await nochmal();
    assert.match(text, /Dokumentationsstand konnte nicht geprüft werden/); assert.doesNotMatch(text, /Dokumentation offen: /);
    ok(`Fall 24, 30: Abrechnung zieht den Nachtrag nach und meldet einen Ladefehler (${design})`);
    await zu(app, `Akte ${design}`, /\[behandlungsdoku/);
  }
  // Fall 17: Mitarbeiterin sieht drei Arten; eigene änderbar, fremde nicht
  const app = await seite({ rolle: 'employee' }), { page } = app;
  await page.evaluate(([l, m, o, r]) => {
    const z = (id, k, v) => ({ id, eintrag_id: id, version: 1, owner_id: o, lead_id: l, booking_id: null, prescription_id: r, datum: '2026-10-22', kategorie: k, text: `Text ${k}`, wichtig: false, ist_aktuell: true, verfasst_von: v, created_at: '2026-10-22T10:00:00Z', storniert_am: null });
    window.__tab.behandlungsnotizen.push(z('m1', 'behandlung', m), z('m2', 'besonderheit', m), z('m3', 'eigenuebung', o));
    window.openPatientDetail(l);
  }, [PAT, MITARB, OWNER, RX]);
  await page.locator('.pd-tab[data-tab="notes"]').click();
  const eintrag = (/** @type {string} */ t) => page.locator('#pdDokuHost .doku-eintrag', { hasText: t });
  await eintrag('Text eigenuebung').waitFor();
  assert.deepEqual([await eintrag('Text behandlung').getByRole('button', { name: 'Korrigieren' }).count(), await eintrag('Text besonderheit').getByRole('button', { name: 'Korrigieren' }).count(),
    await eintrag('Text eigenuebung').getByRole('button', { name: 'Korrigieren' }).count()], [1, 1, 0]);
  ok('Fall 17: Mitarbeiterin sieht alle drei Arten, eigene änderbar, fremde nicht');
  await zu(app, 'Mitarbeit Akte');

  // Fall 16: Recht „Abrechnung“ ohne Recht „Notizen“; Gegenstück mit beiden Rechten
  for (const ohne of [true, false]) {
    const a = await seite({ rolle: 'employee' }, { vorher: `window.__mitAbrechnung = true; window.__ohneNotizen = ${ohne};` });
    await wechsle(a.page, 'abrechnung');
    await a.page.locator('[data-ga-id="neu"]:visible').click({ timeout: 3000 }).catch(() => {});
    await a.page.locator('#abAuswahlContent .ab-gruppe-header').first().click();
    await a.page.locator('#abAuswahlContent tr', { hasText: 'Erika Musterfrau' }).first().waitFor();
    assert.equal(await a.page.locator('#abAuswahlContent').getByText(/Dokumentation offen: /).count(), ohne ? 0 : 1);
    await zu(a, 'Mitarbeit Abrechnung');
  }
  ok('Fall 16: Abrechnung ohne Recht „Notizen“ zeigt keinen Hinweis, mit Recht schon');
}

const teile = { liste, fenster: fensterBau, speichern, akte };
const wahl = process.argv.slice(2).filter((a) => a in teile);
let rot = 0;
try {
  for (const n of wahl.length ? wahl : Object.keys(teile)) {
    try { await teile[/** @type {keyof typeof teile} */ (n)](); } catch (e) { rot++; console.error(`ROT  ${n}:`, e); }
  }
  console.log(`\n${anzahl} Prüfungen grün, ${rot} Teile rot.`);
} finally {
  await browser.close();
  await server.stop();
}
process.exitCode = rot ? 1 : 0;
