/** Geräteplan (module/geraete-plan.js, Phase 3c): Gerätechips der Raum-Tagesansicht, Vorschlagschips in der
 *  Raumverwaltung und Gerätefilter der Raumwahl im Termin. Rechner hell/dunkel, altes Design, Handy 390 px.
 *  Ohne Login und Live-Netz: Schreibzugriffe landen nur in der Fixture im Speicher. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '0';
const FOTOS = process.env.PROBE_FOTOS || ''; // PROBE_NUR=handy läuft nur mit passenden Namen

/** Fixture kennt keine Räume: hier vier Stück mit Ausstattung, Termine darin und ein Gedächtnis für `rooms`. */
const mitRaeumen = (src) => `${src}
{
  const standort = tabellen.businesses?.[0]?.id ?? null;
  const raum = (id, name, ausstattung, sort) => ({ id, owner_id: tabellen.bookings[0].owner_id, business_id: standort, name, plaetze: 1, aktiv: true, sort, beschreibung: '', ausstattung });
  tabellen.rooms = [raum('r1', 'Raum Nord', ['Ultraschall', 'Schlingentisch'], 0), raum('r2', 'Raum Süd', ['ultraschall', 'Fango / Wärme'], 1), raum('r3', 'Raum West', [], 2)];
  tabellen.services.forEach((s) => { s.raum_ausstattung = []; });
  // Beginn 13 Uhr: r1 belegt, r2 frei. Übrige Termine ohne Raum.
  const um13 = tabellen.bookings.find((b) => new Date(b.start_time).getHours() === 13 && new Date(b.start_time).getMinutes() === 0);
  um13.room_id = 'r1';
  window.__gp = { um13: um13.start_time, schreib: [] };
  const basis = Abfrage.prototype.lauf;
  Abfrage.prototype.lauf = function () {
    if (!this.schreib || this.tabelle !== 'rooms') return basis.call(this);
    const [art, werte] = this.schreib;
    window.__gp.schreib.push({ art, werte: clone(werte) });
    if (art === 'update') tabellen.rooms.filter((r) => this.filter.every((f) => f(r))).forEach((r) => Object.assign(r, werte));
    return { data: null, error: null };
  };
}`;

const laeufe = [
  { name: 'rechner-neu-hell', theme: 'hell', breite: 1280, hoehe: 900, design: 'neu' },
  { name: 'rechner-neu-dunkel', theme: 'dunkel', breite: 1280, hoehe: 900, design: 'neu' },
  { name: 'rechner-alt-hell', theme: 'hell', breite: 1280, hoehe: 900, design: 'alt' },
  { name: 'rechner-alt-dunkel', theme: 'dunkel', breite: 1280, hoehe: 900, design: 'alt' },
  { name: 'handy-390-neu-hell', theme: 'hell', breite: 390, hoehe: 844, design: 'neu' },
  { name: 'handy-390-neu-dunkel', theme: 'dunkel', breite: 390, hoehe: 844, design: 'neu' },
  { name: 'handy-390-alt-hell', theme: 'hell', breite: 390, hoehe: 844, design: 'alt' },
];

async function pruefe(browser, basis, l) {
  const n = await oeffneDashboard(browser, { basis, szenario: 'voll', rolle: 'owner', fixtureAnpassen: mitRaeumen, ...l });
  const { page } = n;
  page.setDefaultTimeout(20000);
  const k = konsoleBeobachten(page);
  const handy = l.breite < 700;
  const foto = async (teil) => { if (FOTOS) await page.screenshot({ path: `${FOTOS}/${l.name}-${teil}.png` }); };
  const passt = async (wo, chips) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${l.name}: ${wo} läuft über`);
    const hoehen = await chips.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height));
    if (handy || l.design === 'neu') assert.ok(hoehen.length && hoehen.every((h) => h >= 44), `${l.name}: ${wo} Tippziel ${hoehen}`);
  };

  // 1. Raum-Tagesansicht
  await wechsle(page, 'calendar');
  await page.locator('.cal-view-btn[data-view="day"]').evaluate((b) => b.click()); // Start ist je nach Breite die Woche
  await ruhe(page, 300);
  const leiste = page.locator('#raumGeraeteLeiste');
  assert.equal(await leiste.isVisible(), false, `${l.name}: Therapeutenansicht ohne Gerätechips`);
  // Im neuen Handy-Kopf ist der Umschalter ausgeblendet; gedrückt wird er dort über das DOM.
  await page.locator('#calAnsichtUmschalter [data-modus="raum"]').evaluate((b) => b.click());
  await leiste.waitFor({ state: 'visible' });
  const chips = leiste.locator('.geraete-chip');
  assert.deepEqual(await chips.allTextContents(), ['Alle Räume', 'Fango / Wärme', 'Schlingentisch', 'Ultraschall'], l.name);
  const spalten = () => page.locator('#raumTagGrid .dv-col-header').allTextContents();
  assert.deepEqual(await spalten(), ['Raum Nord', 'Raum Süd', 'Raum West', 'Ohne Raum'], l.name);
  await passt('Tagesansicht', chips);
  const waehle = async (geraet, erwartet) => {
    await leiste.locator(`[data-geraet="${geraet}"]`).click();
    await page.waitForFunction((soll) => [...document.querySelectorAll('#raumTagGrid .dv-col-header')].map((e) => e.textContent).join('|') === soll, erwartet.join('|'), { timeout: 20000 });
    assert.equal(await leiste.locator('[aria-pressed="true"]').getAttribute('data-geraet'), geraet);
  };
  await waehle('Ultraschall', ['Raum Nord', 'Raum Süd']);
  assert.match(await leiste.locator('.geraete-hinweis').innerText(), /Frei laut Kalender: Raum Nord 10:15–13:00, 13:45–\d\d:00 · Raum Süd 10:15–\d\d:00/, l.name);
  await foto('tag');
  await passt('Tagesansicht gefiltert', chips);
  await waehle('Schlingentisch', ['Raum Nord']);
  await waehle('', ['Raum Nord', 'Raum Süd', 'Raum West', 'Ohne Raum']);
  assert.equal(await leiste.locator('.geraete-hinweis').isVisible(), false);

  // 2. Raumwahl im Termin
  await page.evaluate(() => {
    const t = new Date(window.__gp.um13), z = (x) => String(x).padStart(2, '0');
    window.__gp.lokal = `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T${z(t.getHours())}:${z(t.getMinutes())}`;
  });
  await page.locator('#calAddBookingBtn').evaluate((b) => b.click());
  await page.locator('#bkRaumGroup').waitFor({ state: 'visible' });
  await page.evaluate(() => {
    const dienst = document.getElementById('bkService');
    dienst.value = [...dienst.options].find((o) => o.value).value;
    dienst.dispatchEvent(new Event('change', { bubbles: true }));
    const start = document.getElementById('bkStart');
    start.value = window.__gp.lokal;
    start.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await ruhe(page, 400);
  const optionen = () => page.locator('#bkRaum option').allTextContents();
  assert.deepEqual((await optionen()).slice(1), ['Raum Süd · Fango / Wärme, ultraschall', 'Raum West', 'Raum Nord (belegt) · Schlingentisch, Ultraschall'], l.name);
  await page.locator('#bkRaumGeraet').selectOption('Ultraschall');
  assert.deepEqual((await optionen()).slice(1), ['Raum Süd · Fango / Wärme, ultraschall', 'Raum Nord (belegt) · Schlingentisch, Ultraschall'], l.name);
  assert.equal(await page.locator('#bkRaum').inputValue(), 'r2', `${l.name}: freier Raum mit Gerät vorgeschlagen`);
  const felder = () => page.evaluate(async () => {
    const quelle = await (await fetch('/dashboard.js')).text();
    const { raumFelder } = await import('/' + quelle.match(/\.\/(module\/planung-bruecke\.js\?v=\w+)/)[1]);
    return raumFelder();
  });
  const mitFilter = await felder();
  assert.equal(mitFilter.room_id, 'r2', `${l.name}: mit Filter gilt der angezeigte Raum fest`);
  assert.equal(mitFilter.room_automatisch, false);
  await page.locator('#bkRaumGeraet').scrollIntoViewIfNeeded();
  await foto('termin');
  await page.locator('#bkRaumGeraet').selectOption('Schlingentisch');
  assert.match(await page.locator('#bkRaumFrei').innerText(), /Kein freier geeigneter Raum mit „Schlingentisch“/, l.name);
  assert.equal((await felder()).room_id, null);
  // Von Hand gewählter Raum ohne das Gerät bleibt gewählt und wird benannt.
  await page.locator('#bkRaumGeraet').selectOption('');
  assert.equal((await felder()).room_id, null, `${l.name}: ohne Filter bleibt die automatische Zuweisung`);
  await page.locator('#bkRaum').selectOption('r3');
  await page.locator('#bkRaumGeraet').selectOption('Ultraschall');
  assert.equal(await page.locator('#bkRaum').inputValue(), 'r3');
  assert.match(await page.locator('#bkRaumFrei').innerText(), /hat kein Gerät „Ultraschall“/);
  await passt('Terminmaske', page.locator('#raumGeraeteLeiste .geraete-chip'));
  await page.evaluate(() => { document.getElementById('bookingModal').hidden = true; });

  // 3. Raumverwaltung
  await wechsle(page, 'hours');
  const zeile = page.locator('#raumVerwaltung .raum-zeile[data-raum-id="r3"]');
  await page.locator('#panel-hours').getByText('Räume', { exact: true }).first().click();
  await zeile.waitFor({ state: 'visible' });
  const vorschlag = (text) => zeile.locator(`[data-vorschlag="${text}"]`);
  const punkte = () => zeile.locator('.raum-ausstattung-check').evaluateAll((els) => els.map((e) => [e.value, e.checked]));
  await vorschlag('Fango / Wärme').click();
  await vorschlag('Fango / Wärme').click();
  assert.deepEqual(await punkte(), [['Fango / Wärme', true]], `${l.name}: keine Dublette`);
  assert.equal(await vorschlag('Fango / Wärme').getAttribute('aria-pressed'), 'true');
  await zeile.locator('.raum-ausstattung-check').uncheck();
  assert.equal(await vorschlag('Fango / Wärme').getAttribute('aria-pressed'), 'false');
  await vorschlag('Fango / Wärme').click();
  await zeile.locator('.raum-ausstattung-neu').fill('fango / wärme');
  await zeile.locator('.raum-ausstattung-hinzufuegen').click();
  assert.deepEqual(await punkte(), [['Fango / Wärme', true]], `${l.name}: andere Schreibweise ist keine Dublette`);
  await vorschlag('Fango / Wärme').scrollIntoViewIfNeeded();
  await foto('verwaltung');
  await passt('Raumverwaltung', zeile.locator('.geraete-chip'));
  await zeile.locator('[data-action="speichern"]').click();
  await page.waitForFunction(() => window.__gp.schreib.length === 1);
  assert.deepEqual(await page.evaluate(() => window.__gp.schreib[0].werte.ausstattung), ['Fango / Wärme']);

  konsoleAuswerten(k, l.name);
  assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], l.name);
  await n.kontext.close();
  return l.name;
}

const server = await starteServer();
const browser = await starteBrowser();
try {
  // Höchstens zwei Läufe zugleich: mit mehr lief auf einem belasteten Rechner schon das Laden in die Zeitgrenze.
  const offen = laeufe.filter((l) => l.name.includes(process.env.PROBE_NUR || '')), erg = [];
  await Promise.all(Array.from({ length: 2 }, async () => { while (offen.length) erg.push(await pruefe(browser, server.basis, offen.shift())); }));
  console.log(JSON.stringify({ ok: !process.exitCode, erg }));
} finally {
  await browser.close();
  await server.stop();
}
