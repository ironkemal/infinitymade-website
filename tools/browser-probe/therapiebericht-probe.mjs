/** Therapiebericht mit Dokumentation daneben, im echten Dashboard mit erfundenen Daten: nachlesen, Zeitraum, einfügen ohne Verlust,
 *  Leer- und Fehlerzustände, Box vor 0190, ohne Recht „Notizen“, Podologie, fünf Breiten, beide Themes, altes und neues Design.
 *  Aufruf: node tools/browser-probe/therapiebericht-probe.mjs   (PROBE_BILD=<Ordner> legt Bilder ab) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '0';
const OWNER = '10000000-0000-4000-8000-000000000001', PAT = '20000000-0000-4000-8000-000000000001', RX = '50000000-0000-4000-8000-000000000001';
const LANG = 'Sehr lange Behandlungsnotiz mit zusammengesetztem Wort Lendenwirbelsäulenmobilisationsbehandlung und Verlauf. '.repeat(3).trim();
const EINTRAEGE = [ // [Kategorie, Datum, Text, storniert]
  ['behandlung', '2026-09-07', 'MT LWS, gut vertragen'], ['befund', '2026-09-14', 'Flexion 70°'], ['absprache', '2026-09-21', 'Zahlt die Zuzahlung bar'],
  ['ziel', '2026-09-28', 'Treppe ohne Geländer'], ['besonderheit', '2026-10-05', 'Marcumar'], ['behandlung', '2026-10-12', LANG], ['behandlung', '2026-10-19', 'falscher Patient', true],
];
const einschub = `
Object.assign(tabellen, { therapieberichte: [], patient_dokumente: [],
  behandlungsnotizen: ${JSON.stringify(EINTRAEGE.map(([kategorie, datum, text, weg], i) => ({ id: `n${i}`, eintrag_id: `e${i}`, version: 1, ist_aktuell: true, owner_id: OWNER, lead_id: PAT, booking_id: null,
    prescription_id: RX, kategorie, datum, text, wichtig: kategorie === 'besonderheit', verfasst_von: OWNER, created_at: `${datum}T10:00:00Z`, storniert_am: weg ? '2026-10-20T08:00:00Z' : null })))},
  prescription_sessions: [{ id: 'S1', prescription_id: '${RX}', booking_id: null, session_number: 1, status: 'done', done_at: '2026-08-31T09:00:00Z', notes: 'Alte Notiz <b>LWS</b>',
    prescriptions: { id: '${RX}', owner_id: '${OWNER}', patient_id: '${PAT}', heilmittel: 'KG', anzahl_einheiten: 6 }, bookings: null }] });
window.__rsAntwort = ({ tabelle, schreib }) => {
  if (schreib) return undefined;
  if (tabelle === 'behandlungsnotizen' && window.__modus === 'fehlt') return { data: null, error: { code: 'PGRST205', message: 'fehlt' } };
  if (tabelle === 'behandlungsnotizen' && window.__modus === 'lesefehler') return { data: null, error: { code: '57014', message: 'timeout' } };
  if (['behandlungsnotizen', 'prescription_sessions'].includes(tabelle) && window.__modus === 'leer') return { data: [], error: null };
};
`;
/** @param {{ podo?: boolean, ohneRecht?: boolean }} o */
const anpassen = ({ podo = false, ohneRecht = false } = {}) => (/** @type {string} */ f) => {
  let neu = f.replace('const wertAn = ', () => `${einschub}\n${ohneRecht ? 'window.__ohneNotizen = true;\n' : ''}const wertAn = `)
    .replace("module !== 'abrechnung'", "module !== 'abrechnung' && !(module === 'notes' && window.__ohneNotizen)");
  if (!podo) neu = neu.replace("sector: 'podologie'", "sector: 'physiotherapy'").replaceAll("therapie_bereich: 'podo'", "therapie_bereich: 'physio'");
  for (const m of ['window.__modus', "module === 'notes'"]) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let geprueft = 0;
const ok = (/** @type {string} */ was) => { geprueft++; console.log(`ok   ${was}`); };
const D = '.tb-fenster';

async function seite(o, modus = '') {
  const app = await oeffneDashboard(browser, { basis: server.basis, theme: 'hell', design: 'neu', hoehe: 900, ...o, fixtureAnpassen: anpassen(o) });
  app.page.setDefaultTimeout(8000);
  const beobachtung = konsoleBeobachten(app.page);
  if (modus) await app.page.evaluate((m) => { window.__modus = m; }, modus);
  if (o.liste) {   // zweiter Einstieg: Tabelle „Verordnungen“ bei den Patienten, einziger Weg zum Bericht in der Podologie
    await wechsle(app.page, 'kunden');
    await app.page.locator('#patGeteilt .ga-kopf .ga-mehr').click();
    await app.page.getByText('Verordnungen als Tabelle').click();
    await app.page.locator(`#patRxTableBody [data-rx-id="${RX}"]`).click();
  } else {
    await wechsle(app.page, 'verordnungen');
    await app.page.locator(`#vordTbody [data-vord-id="${RX}"]`).first().click();
    await ruhe(app.page, 300);
    const oeffnen = app.page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    if (await oeffnen.isVisible()) await oeffnen.click();
  }
  await app.page.locator('[data-tb-neu]').first().click();
  await app.page.locator(D).waitFor();
  await app.page.waitForTimeout(350);   // Einblendung vorbei, sonst wird mitten in der Bewegung gemessen
  return { ...app, zu: async (/** @type {string} */ was) => {
    assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`); assert.deepEqual(beobachtung.fehler, [], `${was}: Konsole`);
    await app.kontext.close();
  } };
}
async function bild(page, name) {
  if (process.env.PROBE_BILD) { await page.waitForTimeout(300); await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`) }); }
}
/** Kein Überlauf, nichts überdeckt sich, Tippflächen groß genug, Text lesbar. */
async function form(page, was, finger) {
  const r = await page.evaluate((s) => {
    const box = document.querySelector(s), rand = document.documentElement.clientWidth;
    const da = [...box.querySelectorAll('button, input, select, textarea, summary')].filter((e) => e.checkVisibility());   // getClientRects zählt auch Eingeklapptes
    const m = (/** @type {Element} */ e) => e.getBoundingClientRect(), name = (/** @type {Element} */ e) => (e.textContent.trim() || e.getAttribute('aria-label') || e.outerHTML).slice(0, 40);
    const doppelt = [];
    for (const a of da) for (const b of da) if (a !== b && !a.contains(b) && !b.contains(a) && !a.closest('.modal-body') === !b.closest('.modal-body')) {
      const x = m(a), y = m(b);
      if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) doppelt.push(`${name(a)} × ${name(b)}`);
    }
    const rgb = (/** @type {string} */ c) => { const k = document.createElement('canvas').getContext('2d'); k.fillStyle = c; k.fillRect(0, 0, 1, 1); return [...k.getImageData(0, 0, 1, 1).data]; };
    const hell = (/** @type {number[]} */ c) => c.slice(0, 3).map((v) => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
    const grund = (/** @type {Element|null} */ e) => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c[3] > 250) return c; } return [255, 255, 255]; };
    const blass = [...box.querySelectorAll('.tb-doku summary, .tb-doku .doku-meta, .tb-doku .doku-text, .tb-doku .doku-kat, .tb-doku .tb-leer, .tb-doku label')].filter((e) => e.checkVisibility() && e.textContent.trim())
      .map((e) => { const [a, b] = [hell(rgb(getComputedStyle(e).color)), hell(grund(e))].sort((p, q) => q - p); return [name(e), +((a + .05) / (b + .05)).toFixed(2)]; }).filter(([, k]) => k < 4.5);
    const koerper = box.querySelector('.modal-body');
    return { doc: document.documentElement.scrollWidth - rand, box: box.scrollWidth - box.clientWidth, koerper: koerper.scrollWidth - koerper.clientWidth, doppelt, blass,
      eng: da.filter((e) => e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth).map(name),
      raus: [...box.querySelectorAll('*')].filter((e) => e.checkVisibility() && m(e).right > m(box).right + 1).map(name),
      klein: da.filter((e) => m(e).height < 43.5).map((e) => `${name(e)} ${m(e).height}`), fuss: innerHeight - m(box.querySelector('.modal-footer')).bottom };
  }, D);
  assert.ok(r.doc <= 1 && r.box <= 1 && r.koerper <= 1 && !r.raus.length, `${was}: Überlauf ${JSON.stringify(r)}`);
  assert.deepEqual(r.eng, [], `${was}: Beschriftung breiter als der Knopf`);
  assert.deepEqual(r.doppelt, [], `${was}: überdeckt`);
  assert.deepEqual(r.blass, [], `${was}: Kontrast unter 4,5`);
  assert.ok(r.fuss >= -1, `${was}: Knöpfe unten nicht sichtbar (${r.fuss})`);
  if (finger) assert.deepEqual(r.klein, [], `${was}: Tippfläche unter 44 px`);
}

async function ganzerWeg({ breite, theme, design = 'neu' }) {
  const app = await seite({ breite, theme, design }), { page } = app, was = `${breite}-${theme}-${design}`, schmal = breite < 900;
  const spalte = page.locator('[data-tb-doku]'), verlauf = page.locator('[data-tb-verlauf]'), liste = page.locator('[data-tb-eintraege]');
  await page.locator('[data-tb-zahl]', { hasText: '7 Einträge' }).waitFor();   // sechs neue ohne Storno, eine alte Sitzungsnotiz
  assert.equal(await spalte.evaluate((e) => e.open), !schmal, `${was}: ${schmal ? 'eingeklappt' : 'offen'}`);
  await form(page, `${was} zu Beginn`, breite <= 1024);
  if (schmal) await spalte.locator('summary').click();
  const [links, rechts] = await page.evaluate(() => ['[data-tb-verlauf]', '[data-tb-doku]'].map((s) => document.querySelector(s).getBoundingClientRect().toJSON()));
  assert.ok(schmal ? rechts.top >= links.bottom : rechts.left >= links.right && rechts.top < links.bottom, `${was}: Spalte ${schmal ? 'darunter' : 'daneben'}`);
  const text = await liste.innerText();
  assert.match(text, /12\.10\.2026[\s\S]*05\.10\.2026[\s\S]*31\.08\.2026/, 'neueste zuerst');
  assert.match(text, /Alte Notiz <b>LWS<\/b>/, 'alte Sitzungsnotiz als Text, nicht als HTML');
  assert.doesNotMatch(text, /falscher Patient/);
  assert.equal(await liste.locator('.doku-eintrag', { hasText: 'wird nicht eingefügt' }).count(), 2);
  await form(page, `${was} offen`, breite <= 1024);
  await bild(page, `${was}-1-offen`);

  // Zeitraum gilt für Liste und Übernahme; Getipptes bleibt
  await verlauf.fill('Eigener Satz.');
  await page.locator('[data-tb-von]').fill('2026-09-14');
  await page.locator('[data-tb-bis]').fill('2026-09-28');
  assert.equal(await page.locator('[data-tb-zahl]').innerText(), '3 von 7 Einträgen');
  assert.equal(await liste.locator('.doku-eintrag').count(), 3);
  await page.locator('[data-tb-notizen]').click();
  const erwartet = 'Eigener Satz.\n14.09.2026: Befund: Flexion 70°\n28.09.2026: Therapieziel: Treppe ohne Geländer';
  assert.equal(await verlauf.inputValue(), erwartet);
  assert.equal(await page.locator('[data-tb-meldung]').innerText(), '2 Einträge eingefügt.');
  assert.equal(await page.evaluate(() => document.activeElement?.matches('[data-tb-verlauf]')), true, 'Fokus im Berichtsfeld');
  await page.locator('[data-tb-notizen]').click();
  assert.equal(await verlauf.inputValue(), erwartet, 'zweiter Klick verdoppelt nichts');
  await bild(page, `${was}-2-eingefuegt`);
  ok(`${was}: nachlesen, Zeitraum, einfügen ohne Doppel und ohne Verlust`);

  // Leerer, verdrehter Zeitraum, nur Internes, zurücksetzen
  await page.locator('[data-tb-von]').fill('2026-10-20');
  await page.locator('[data-tb-bis]').fill('');
  await liste.getByText('Im gewählten Zeitraum gibt es keine Einträge.').waitFor();
  assert.equal(await page.locator('[data-tb-notizen]').isDisabled(), true);
  await page.locator('[data-tb-bis]').fill('2026-10-01');
  await liste.getByText('„Von“ liegt nach „Bis“').waitFor();
  await form(page, `${was} verdreht`, breite <= 1024);
  await page.locator('[data-tb-von]').fill('2026-10-05');
  await page.locator('[data-tb-bis]').fill('2026-10-05');
  await liste.getByText('Marcumar').waitFor();
  assert.equal(await page.locator('[data-tb-notizen]').isDisabled(), true, 'nur Internes: nichts zu übernehmen');
  await page.getByRole('button', { name: 'Zeitraum zurücksetzen' }).click();
  assert.equal(await page.locator('[data-tb-zahl]').innerText(), '7 Einträge');
  assert.equal(await page.locator('[data-tb-alle]').isVisible(), false);
  ok(`${was}: leerer und verdrehter Zeitraum benannt, Zurücksetzen zeigt alles`);

  // Halb getipptes Datum: benannt, nie „steht schon alles im Bericht“
  await verlauf.fill('');
  await page.locator('[data-tb-von]').focus();
  await page.keyboard.type('1');
  await page.locator('[data-tb-notizen]').click({ force: true });
  await liste.getByText('Bitte das Datum vollständig eingeben.').waitFor();
  assert.equal(await verlauf.inputValue(), '');
  assert.equal(await page.locator('[data-tb-meldung]').innerText(), '');
  await page.getByRole('button', { name: 'Zeitraum zurücksetzen' }).click();
  await page.locator('[data-tb-zahl]', { hasText: /^7 Einträge$/ }).waitFor();

  // Zu lang: nichts abschneiden
  await verlauf.fill('x'.repeat(3900));
  await page.locator('[data-tb-notizen]').click();
  assert.match(await page.locator('[data-tb-meldung]').innerText(), /Nicht eingefügt: \d+ Zeichen zu viel/);
  assert.equal((await verlauf.inputValue()).length, 3900);

  // Tastatur: Tab bleibt im Fenster, Esc fragt, weil getippt wurde
  for (let i = 0; i < 30; i++) { await page.keyboard.press('Tab'); assert.ok(await page.evaluate((s) => document.querySelector(s).contains(document.activeElement), D), `${was}: Tab verlässt das Fenster`); }
  assert.deepEqual(await page.evaluate((s) => [...document.querySelectorAll(`${s} :is(input, select, textarea)`)].filter((f) => !f.labels?.length).length, D), 0, 'jedes Feld hat ein Label');
  await page.keyboard.press('Escape');
  await page.locator('#confirmModal').getByText('Eingaben verwerfen?').waitFor();
  await page.locator('#confirmModalCancel').click();
  assert.equal((await verlauf.inputValue()).length, 3900);
  await verlauf.fill('');
  await page.keyboard.press('Escape');
  await page.locator(D).waitFor({ state: 'detached' });
  ok(`${was}: zu langer Text, Tastatur, Rückfrage beim Schließen`);
  await app.zu(was);
}

async function drehen() {
  const app = await seite({ breite: 820, hoehe: 1180 }), { page } = app;
  await page.locator('[data-tb-zahl]', { hasText: '7 Einträge' }).waitFor();
  await page.setViewportSize({ width: 1180, height: 820 });
  await page.locator('[data-tb-doku][open]').waitFor();
  await form(page, 'Tablet gedreht', false);
  await bild(page, '1180-hell-gedreht');
  ok('Tablet: hochkant eingeklappt, quer zwei Spalten');
  await app.zu('drehen');
}

async function zustaende() {
  let app = await seite({ breite: 390 }, 'lesefehler'), { page } = app;
  await page.locator('[data-tb-doku] summary', { hasText: 'nicht geladen' }).waitFor();
  await page.getByRole('button', { name: 'Erneut versuchen' }).waitFor();
  await form(page, 'Ladefehler am Telefon', true);
  await app.zu('Ladefehler am Telefon');

  app = await seite({ breite: 1280 }, 'lesefehler'); page = app.page;
  await page.locator('[data-tb-eintraege]').getByText('Dokumentation konnte nicht geladen werden.').waitFor();
  assert.equal(await page.locator('[data-tb-werkzeug]').isVisible(), false);
  assert.doesNotMatch(await page.locator('[data-tb-doku]').innerText(), /nichts dokumentiert|0 Eintr/);
  await form(page, 'Ladefehler', false);
  await bild(page, '1280-hell-ladefehler');
  await page.locator('[data-tb-verlauf]').fill('Schon getippt');
  await page.evaluate(() => { window.__modus = ''; });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await page.locator('[data-tb-zahl]', { hasText: '7 Einträge' }).waitFor();
  assert.equal(await page.locator('[data-tb-verlauf]').inputValue(), 'Schon getippt');
  ok('Ladefehler: benannt, neuer Versuch gelingt, Getipptes bleibt');
  await app.zu('Ladefehler');

  app = await seite({ breite: 1280 }, 'fehlt'); page = app.page;
  await page.locator('[data-tb-zahl]', { hasText: '1 Eintrag' }).waitFor();
  await page.locator('[data-tb-notizen]').click();
  assert.equal(await page.locator('[data-tb-verlauf]').inputValue(), '31.08.2026: Alte Notiz <b>LWS</b>');
  ok('Box vor 0190: alte Sitzungsnotizen lesen und einfügen');
  await app.zu('Tabelle fehlt');

  app = await seite({ breite: 1280 }, 'leer'); page = app.page;
  await page.locator('[data-tb-eintraege]').getByText('Zu dieser Verordnung ist noch nichts dokumentiert.').waitFor();
  assert.equal(await page.locator('[data-tb-werkzeug]').isVisible(), false);
  ok('Nichts dokumentiert: benannt, kein Zeitraumfilter');
  await app.zu('leer');
}

async function rechte() {
  let app = await seite({ breite: 1280, rolle: 'employee', ohneRecht: true }), { page } = app;
  await ruhe(page, 400);
  assert.equal(await page.locator('[data-tb-doku], [data-tb-von], [data-tb-notizen]').count(), 0);
  assert.doesNotMatch(await page.locator(D).innerText(), /Alte Notiz|MT LWS|Dokumentation/);
  await form(page, 'Ohne Recht', false);
  await bild(page, '1280-hell-ohne-recht');
  ok('Ohne Recht „Notizen“: Spalte und Zeitraum sind gar nicht im Fenster');
  await app.zu('ohne Recht');

  app = await seite({ breite: 1280, podo: true, liste: true }, 'leer'); page = app.page;
  await ruhe(page, 400);
  assert.equal(await page.locator('[data-tb-doku]').isVisible(), false);
  await page.locator('[data-tb-verlauf]').fill('Getippt');
  await page.keyboard.press('Escape');
  await page.locator('#confirmModal').getByText('Eingaben verwerfen?').waitFor();
  await page.locator('#confirmModalCancel').click();
  assert.equal(await page.locator('[data-tb-verlauf]').inputValue(), 'Getippt');
  ok('Podologie ohne Einträge: keine leere Spalte; Schließen fragt auch bei diesem Einstieg');
  await app.zu('Podologie');
}

try {
  const lauf = await Promise.allSettled([
    ganzerWeg({ breite: 1440, theme: 'hell' }), ganzerWeg({ breite: 1180, theme: 'dunkel' }), ganzerWeg({ breite: 820, theme: 'hell' }),
    ganzerWeg({ breite: 390, theme: 'dunkel' }), ganzerWeg({ breite: 1280, theme: 'dunkel', design: 'alt' }), ganzerWeg({ breite: 390, theme: 'hell', design: 'alt' }), drehen(), zustaende(), rechte()]);
  const rot = lauf.filter((l) => l.status === 'rejected');
  for (const r of rot) console.log('FEHL', String(r.reason?.stack || r.reason).split('\n').slice(0, 14).join('\n'));
  console.log(`${geprueft} geprüft, ${rot.length} Abläufe rot`);
  if (rot.length) process.exitCode = 1;
} finally { await browser.close(); await server.stop(); }
