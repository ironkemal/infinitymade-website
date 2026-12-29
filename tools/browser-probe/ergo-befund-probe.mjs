/**
 * Ergo-Befund in der Patientenakte mit dem echten Dashboard und erfundenen Werten (E4b):
 * SB1, EN1, PS2 bei 1280 und 390 px, hell und dunkel; dazu Physio unverändert.
 * Aufruf: node tools/browser-probe/ergo-befund-probe.mjs   (eigener Port 8199, PROBE_BILD=<Ordner> für Bilder)
 */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer } from '../redesign-harness.mjs';
import { konsoleBeobachten } from './konsole.mjs';

const FAELLE = [
  { dg: 'SB1', p: 0, block: 'hand', heilmittel: 'Motorisch-funktionelle Behandlung: Einzelbehandlung' },
  { dg: 'EN1', p: 1, block: 'neuro', heilmittel: 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung' },
  { dg: 'PS2', p: 2, block: 'psyche', heilmittel: 'Psychisch-funktionelle Behandlung: Gruppe' },
];

/** Erfundene Daten und Schreib-Attrappe, ans Ende der Fixture gehängt. */
const daten = (sektor, bereich) => `
;tabellen.profiles[0].sector = '${sektor}';
tabellen.profiles[0].business_name = 'Erfundene Praxis';
Object.assign(tabellen.profiles[0], { owner_first_name: 'Berta', owner_last_name: 'Beispiel', street: 'Beispielweg', house_number: '7', plz: '12345', city: 'Musterstadt' });
tabellen.prescriptions = ${JSON.stringify(FAELLE)}.map((f, i) => ({
  id: uid('5', 40 + i), owner_id: OWNER, user_id: OWNER, patient_id: leads[f.p].id, lead_id: leads[f.p].id,
  therapie_bereich: '${bereich}', status: 'confirmed', rezept_typ: 'standard', diagnosegruppe: f.dg, heilmittel: f.heilmittel,
  frequenz: '1-2x pro Woche', ausstellungsdatum: '2026-10-16', created_at: '2026-10-16T08:00:00Z', heilmittel_items: [],
  anzahl_einheiten: 10, leads: clone(leads[f.p]), prescription_sessions: [], podologie_behandlungen: [],
}));
tabellen.messreihen = [];
// Vor der Umstellung angelegt: Physio-Vorlage an der Ergo-Verordnung, ohne Kennzeichen.
tabellen.physio_befunde = '${bereich}' === 'ergo' ? [{
  id: uid('9', 90), eintrag_id: uid('9', 91), owner_id: OWNER, lead_id: leads[0].id, prescription_id: uid('5', 40),
  version: 1, ist_aktuell: true, befundart: 'erst', befund_datum: '2026-09-01', form_version: 1,
  daten: { ziele: [{ text: 'Faustschluss (erfunden)' }], notiz: 'Notiz aus der Physio-Vorlage', regionen: {}, bericht: { regionen: ['Hand'] } },
}] : [];
globalThis.__geschrieben = [];
globalThis.__rsAntwort = ({ tabelle, schreib, daten }) => {
  if (tabelle === 'messreihen' && schreib === 'insert') return { data: null, error: null };
  if (tabelle !== 'physio_befunde' || schreib !== 'insert') return undefined;
  if (globalThis.__serverFehler) return { data: null, error: { message: 'Verbindung unterbrochen (erfunden)' } };
  const n = tabellen.physio_befunde.length + 1;
  const zeile = { ...daten, id: uid('9', n), eintrag_id: uid('8', n), version: 1, ist_aktuell: true, created_at: '2026-10-23T08:00:00Z' };
  tabellen.physio_befunde.push(zeile);
  globalThis.__geschrieben.push(structuredClone(zeile));
  return { data: { id: zeile.id, eintrag_id: zeile.eintrag_id }, error: null };
};
`;

process.env.REDESIGN_PORT ||= '8199';
const server = await starteServer();
const browser = await starteBrowser();
const BILD = process.env.PROBE_BILD;
const KORR = process.env.PROBE_KORREKTUR;

/** Sichtfenster, wie es die Praxis am Telefon sieht. */
const sicht = async (page, breite, name) => {
  if (KORR && breite === 390) await page.screenshot({ path: `${KORR}/${name}.png`, animations: 'disabled' });
};
const fehlerListe = async (page) => (await page.locator('#pdBefundFehlerBox').isVisible())
  ? page.locator('#pdBefundFehlerListe').innerText() : '';
/** Wirklich zu sehen: im Fenster und von nichts verdeckt (Mitte oben und unten). */
const zuSehen = (page, sel) => page.evaluate((s) => {
  const el = /** @type {HTMLElement} */ (document.querySelector(s));
  const r = el.getBoundingClientRect();
  return [r.top + 4, r.bottom - 4].every((y) => el.contains(document.elementFromPoint(r.left + r.width / 2, y)));
}, sel);

/** Meldungen unten rechts, die über einem Speichern-Knopf liegen. */
const verdeckt = (page) => page.evaluate(() => [...document.querySelectorAll('.toast')].flatMap((t) => {
  const a = t.getBoundingClientRect();
  return ['btnFormSpeichern', 'btnFormSpeichernUnten'].filter((id) => {
    const b = document.getElementById(id)?.getBoundingClientRect();
    return b && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  });
}));

async function oeffneAkte({ breite, theme, sektor = 'ergotherapie', bereich = 'ergo', patient, mehr = '' }) {
  const lauf = await oeffneDashboard(browser, {
    basis: server.basis, breite, hoehe: 900, theme, design: 'alt',
    fixtureAnpassen: (/** @type {string} */ f) => f + daten(sektor, bereich) + mehr,
  });
  const { page } = lauf;
  const konsole = konsoleBeobachten(page, { erlaubt: [{ muster: /Verbindung unterbrochen \(erfunden\)/, grund: 'Der Fall „Serverfehler“ löst diese Meldung absichtlich aus.' }] });
  page.setDefaultTimeout(8000);
  // Kennung wie in der Fixture gebildet. Nicht die Fixture importieren: das lüde eine zweite Attrappe.
  const leadId = `20000000-0000-4000-8000-00000000000${patient + 1}`;
  await page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), leadId);
  await page.locator('#patientDetailModal').waitFor();
  await ruhe(page, 500);
  await page.click('.pd-tab[data-tab="befund"]');
  await page.locator('#pdBefundHost h3').waitFor();
  await ruhe(page, 300);
  return { ...lauf, konsole };
}

/** Ganzes Befund-Feld ins Bild: das Fenster kurz hoch machen, der Dialog wächst mit. */
async function bild(page, breite, name) {
  if (!BILD) return;
  await page.setViewportSize({ width: breite, height: 6500 });
  await page.waitForTimeout(250);
  await page.locator('#pdBefundHost').screenshot({ path: `${BILD}/${name}.png`, animations: 'disabled' });
  await page.setViewportSize({ width: breite, height: 900 });
}

/** Tippflächen ≥ 44 px, jedes Feld beschriftet, nichts läuft seitlich hinaus. */
async function pruefeBedienung(page, wo) {
  const funde = await page.evaluate(() => {
    const host = /** @type {HTMLElement} */ (document.getElementById('pdBefundHost'));
    const rand = host.getBoundingClientRect();
    const out = [];
    const name = (/** @type {Element} */ e) => `${e.tagName.toLowerCase()}#${e.id || '-'} „${(e.textContent || '').trim().slice(0, 30)}“`;
    for (const el of host.querySelectorAll('button, select, textarea, input:not([type=radio]):not([type=checkbox]), .ergo-bf-chip')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.height < 43.5 || r.width < 43.5)) out.push(`klein ${Math.round(r.width)}×${Math.round(r.height)} ${name(el)}`);
    }
    for (const el of host.querySelectorAll('input, select, textarea')) {
      if (!(/** @type {HTMLInputElement} */ (el).labels?.length) && !el.getAttribute('aria-label')) out.push(`ohne Beschriftung ${name(el)}`);
    }
    for (const el of host.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > rand.right + 1 || r.left < rand.left - 1)) { out.push(`läuft hinaus ${name(el)}`); break; }
    }
    for (const el of host.querySelectorAll('.ergo-bf-lese dd')) {
      const r = el.getBoundingClientRect();
      if (r.width < 120) { out.push(`Wertspalte nur ${Math.round(r.width)} px ${name(el)}`); break; }
    }
    for (const el of host.querySelectorAll('.ergo-bf-karte > * + fieldset')) {
      const luecke = el.getBoundingClientRect().top - /** @type {Element} */ (el.previousElementSibling).getBoundingClientRect().bottom;
      if (luecke < 8) { out.push(`kein Abstand (${Math.round(luecke)} px) vor ${name(el)}`); break; }
    }
    const ids = [...host.querySelectorAll('[id]')].map((e) => e.id);
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) out.push(`doppelte id ${id}`);
    return out;
  });
  assert.deepEqual(funde, [], `${wo}:\n${funde.slice(0, 12).join('\n')}`);
}

const radioWert = (page, name) => page.evaluate((n) => /** @type {HTMLInputElement|null} */ (document.querySelector(`input[name="${n}"]:checked`))?.value, name);

async function ergoFall(fall, breite, theme) {
  const wo = `${fall.dg}-${breite}-${theme}`;
  const { page, kontext, protokoll, konsole } = await oeffneAkte({ breite, theme, patient: fall.p });
  const host = page.locator('#pdBefundHost');
  assert.equal(await page.locator('.pd-tab[data-tab="messreihen"]').isVisible(), false, `${wo}: Reiter Messwerte sichtbar`);
  assert.equal(await host.locator('h3').textContent(), 'Ergotherapeutische Befunde');
  assert.equal(await host.locator('[data-bereich]').count(), 0, `${wo}: Umschalter bei nur einem Bereich`);

  if (fall.p === 0) {
    // Alter Befund: lesbar, gekennzeichnet, nie Grundlage für Zwischen/Abschluss.
    assert.match(await host.innerText(), /alter Befund \(Physio-Vorlage\)/);
    assert.equal(await page.locator('#btnNeuerZwischenbefund').count(), 0);
    await host.getByRole('button', { name: 'Details ansehen' }).focus();
    await page.keyboard.press('Enter');
    await page.locator('#btnZurueckZurListe').waitFor();
    const alt = await host.innerText();
    for (const t of [/alter Befund \(Physio-Vorlage\)/, /Faustschluss \(erfunden\)/, /Notiz aus der Physio-Vorlage/]) assert.match(alt, t);
    assert.equal(await page.locator('#btnLeseZwischen').count(), 0);
    await bild(page, breite, `${wo}-alter-befund`);
    await page.click('#btnZurueckZurListe');
    await page.locator('#btnNeuerErstbefund').first().waitFor();
    await page.locator('#btnNeuerErstbefund').first().click();
  } else {
    await bild(page, breite, `${wo}-liste-leer`);
    await page.locator('#btnNeuerErstbefund').click();
  }
  await page.locator('#ergoAnliegen').waitFor();

  // Vorauswahl der Blöcke, Vorgaben, Plan aus der Verordnung.
  for (const b of ['hand', 'neuro', 'psyche']) assert.equal(await page.isChecked(`#ergoBlock-${b}`), b === fall.block, `${wo}: Block ${b}`);
  const skalen = await page.evaluate(() => [...document.querySelectorAll('.ergo-bf-block input[type=radio]:checked')]
    .filter((e) => /** @type {HTMLInputElement} */ (e).name.startsWith('ergo-')).map((e) => /** @type {HTMLInputElement} */ (e).value));
  assert.ok(skalen.length >= 5 && skalen.every((v) => v === 'nicht_geprueft'), `${wo}: Vorgabe ${skalen}`);
  assert.equal(await page.inputValue('#ergoPlanMassnahme'), fall.heilmittel);
  assert.equal(await page.inputValue('#ergoPlanFrequenz'), '1-2x pro Woche');
  assert.doesNotMatch(await host.innerText(), /\b(ROM|MFT|VAS|NRS|Körperkarte|Palpation|Neutral-Null)\b/);
  assert.equal(await page.locator('#pdKoerperkarteHost').count(), 0);
  await pruefeBedienung(page, `${wo} Formular`);
  await bild(page, breite, `${wo}-formular-leer`);

  // Pflicht: Klartext und Cursor.
  await page.click('#btnFormSpeichernUnten');
  const fehler = await page.locator('#pdBefundFehlerListe').innerText();
  for (const t of ['Anliegen', 'Betätigungsproblem', 'Ziel']) assert.match(fehler, new RegExp(t));
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'ergoAnliegen', `${wo}: Cursor`);
  assert.equal(await page.locator('.toast').count(), 0, `${wo}: zweite Meldung neben der Fehlerliste`);
  await ruhe(page, 1200);   // weiches Scrollen
  await sicht(page, breite, `${wo}-2a-fehlerliste`);
  assert.equal(await zuSehen(page, '#pdBefundFehlerBox'), true, `${wo}: Fehlerliste nicht zu sehen`);
  assert.equal(await zuSehen(page, '#ergoAnliegen'), true, `${wo}: Feld verdeckt`);

  await page.fill('#ergoAnliegen', 'Möchte wieder selbst frühstücken <b>fett</b>');
  assert.doesNotMatch(await fehlerListe(page), /Anliegen/, `${wo}: behobene Angabe bleibt stehen`);
  await sicht(page, breite, `${wo}-2b-eine-behoben`);
  await page.fill('#pdInpDatum', '');   // neuer Fehler beim Tippen springt nicht auf
  await page.locator('#pdInpDatum').dispatchEvent('change');
  assert.doesNotMatch(await fehlerListe(page), /Datum/, `${wo}: neuer Fehler springt auf`);
  await page.fill('#pdInpDatum', '2026-10-23');
  await page.locator('#pdInpDatum').dispatchEvent('change');
  await page.fill('#ergoProblemText0', 'Brot schmieren');
  // Tastatur: Pfeiltaste wählt den Chip, der Fokus ist sichtbar.
  await page.focus('#ergoBereich0-leer');
  await page.keyboard.press('ArrowRight');
  assert.equal(await radioWert(page, 'ergoBereich0'), 'selbstversorgung');
  assert.notEqual(await page.evaluate(() => getComputedStyle(/** @type {Element} */ (document.activeElement?.nextElementSibling)).outlineStyle), 'none', `${wo}: Fokusring`);
  await page.selectOption('#ergoProblemWert0', '3');
  await page.fill('#ergoZielText0', 'Brot ohne Hilfe schmieren');
  await page.fill('#ergoZielBis0', '2027-01-15');
  assert.equal(await page.locator('#pdBefundFehlerBox').isVisible(), false, `${wo}: Liste nach letztem Punkt noch da`);
  await sicht(page, breite, `${wo}-2c-liste-weg`);

  // Zeile ergänzen: Fokus springt ins neue Feld.
  await page.click('#ergoProblemNeu');
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'ergoProblemText1');

  // „Rest als unauffällig“ nur nach Tipp und nur für Ungeprüftes.
  const skalaFeld = { hand: 'kraft', neuro: 'koordination', psyche: 'antrieb' }[fall.block];
  await page.locator(`label.ergo-bf-chip:has(#ergo-${fall.block}-${skalaFeld}-deutlich)`).click();
  await page.click(`#ergoAlle-${fall.block}`);
  assert.equal(await radioWert(page, `ergo-${fall.block}-${skalaFeld}`), 'deutlich');
  assert.equal(await page.locator(`input[name^="ergo-${fall.block}-"][value="nicht_geprueft"]:checked`).count(), 0);

  await page.click('#ergoTestName0-0');
  assert.equal(await page.inputValue('#ergoTestVerfahren0'), 'COPM');
  await page.fill('#ergoTestWert0', '4');
  await page.fill('#ergoTestDatum0', '2026-12-20');
  await pruefeBedienung(page, `${wo} Formular ausgefüllt`);
  await bild(page, breite, `${wo}-formular`);

  // Serverfehler: steht in der Box oben, nichts liegt über dem Knopf.
  await page.evaluate(() => { /** @type {any} */ (globalThis).__serverFehler = true; });
  await page.click('#btnFormSpeichernUnten');
  await page.locator('#pdBefundFehlerBox').waitFor();
  assert.match(await fehlerListe(page), /Verbindung unterbrochen/);
  assert.equal(await page.locator('.toast').count(), 0, `${wo}: Serverfehler als Meldung unten`);
  await ruhe(page, 1200);
  await sicht(page, breite, `${wo}-3a-serverfehler-oben`);
  assert.equal(await zuSehen(page, '#pdBefundFehlerBox'), true, `${wo}: Serverfehler nicht zu sehen`);
  await page.locator('#btnFormSpeichernUnten').scrollIntoViewIfNeeded();
  await ruhe(page, 500);
  assert.equal(await zuSehen(page, '#btnFormSpeichernUnten'), true, `${wo}: Knopf nicht frei`);
  assert.deepEqual(await verdeckt(page), [], `${wo}: Knopf verdeckt`);
  await sicht(page, breite, `${wo}-3b-serverfehler-knopf-frei`);
  await page.evaluate(() => { /** @type {any} */ (globalThis).__serverFehler = false; });

  await page.click('#btnFormSpeichern');
  await page.locator('#btnNeuerZwischenbefund').waitFor();
  assert.deepEqual(await verdeckt(page), [], `${wo}: Erfolg verdeckt Knopf`);
  await sicht(page, breite, `${wo}-3c-gespeichert`);
  const [zeile] = await page.evaluate(() => /** @type {any} */ (globalThis).__geschrieben);
  assert.equal(zeile.fachbereich, 'ergo');
  assert.equal(zeile.befundart, 'erst');
  assert.deepEqual(zeile.daten.bloecke, [fall.block]);
  assert.equal(zeile.daten.probleme.length, 1);
  assert.equal(zeile.daten.probleme[0].selbsteinschaetzung, 3);

  // Lesemodus und Druck.
  await host.locator('#pdBefundListeContainer > div', { hasText: 'Problem: Brot schmieren' }).click();
  await page.locator('#btnBefundDrucken').waitFor();
  const lese = await host.innerText();
  for (const t of [/<b>fett<\/b>/, /Brot ohne Hilfe schmieren/, /3 von 10/, /deutlich eingeschränkt/, /COPM/]) assert.match(lese, t);
  assert.equal(await host.locator('.ergo-bf-absatz b').count(), 0);
  await pruefeBedienung(page, `${wo} Lesen`);
  await bild(page, breite, `${wo}-lesen`);
  await page.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.open = () => ({ document: { write: (/** @type {string} */ h) => { w.__druck = h; }, close() {} }, focus() {}, print() { w.__gedruckt = true; }, close() {} });
  });
  await page.click('#btnBefundDrucken');
  await page.waitForFunction(() => /** @type {any} */ (window).__gedruckt);
  const druck = await page.evaluate(() => /** @type {any} */ (window).__druck);
  assert.match(druck, /Ergotherapeutischer Befund/);
  assert.match(druck, /geb\. /);
  for (const t of [/Erfundene Praxis/, /Beispielweg 7, 12345 Musterstadt/, /Behandelt von<\/dt><dd>Berta Beispiel/, /Befunddatum/, /Gedruckt am/]) assert.match(druck, t);
  assert.ok(!druck.includes('<b>fett'), 'Druck unmaskiert');
  if (breite === 1280 && theme === 'hell') {
    const blatt = await kontext.newPage();
    await blatt.setContent(druck);
    if (BILD) await blatt.screenshot({ path: `${BILD}/${fall.dg}-druckbogen.png`, fullPage: true });
    if (KORR) {   // PDF mit den Seitenrändern des Bogens: nur so sind Seitenzahlen sichtbar.
      await blatt.screenshot({ path: `${KORR}/${fall.dg}-4-druckbogen.png`, fullPage: true });
      await blatt.pdf({ path: `${KORR}/${fall.dg}-4-druckbogen.pdf`, preferCSSPageSize: true });
    }
    await blatt.close();
  }

  // Zwischenbefund: übernommen, Wertungen leer; Abbrechen nennt keine Messwerte.
  await page.click('#btnLeseZwischen');
  await page.locator('#ergoAnliegen').waitFor();
  assert.equal(await page.inputValue('#ergoProblemText0'), 'Brot schmieren');
  assert.equal(await page.inputValue('#ergoZielText0'), 'Brot ohne Hilfe schmieren');
  assert.equal(await host.locator('.ergo-bf-marke').count(), 2);
  assert.equal(await page.inputValue('#ergoProblemWert0'), '');
  assert.equal(await radioWert(page, 'ergoStand0'), '');
  assert.equal(await radioWert(page, `ergo-${fall.block}-${skalaFeld}`), 'nicht_geprueft');
  await bild(page, breite, `${wo}-zwischen`);
  await page.fill('#ergoAnliegen', 'Probe');
  await page.click('#btnFormAbbrechen');
  await page.locator('#confirmModal').waitFor();
  const frage = await page.locator('#confirmModal').innerText();
  assert.match(frage, /Der Befund/);
  assert.doesNotMatch(frage, /Messwert/);
  await page.click('#confirmModalCancel');
  assert.equal(await page.inputValue('#ergoAnliegen'), 'Probe');

  assert.deepEqual([...protokoll.seitenfehler, ...konsole.fehler], [], wo);
  assert.deepEqual(protokoll.fremd, [], wo);
  await kontext.close();
  console.log(`OK ${wo}`);
}

/** Empfangskonto: die fehlende behandelnde Person steht in derselben Liste. */
async function empfang(breite) {
  const { page, kontext, protokoll, konsole } = await oeffneAkte({ breite, theme: 'hell', patient: 1,
    mehr: "tabellen.profiles[0].ist_behandler = false;\ntabellen.profiles.push({ id: uid('7', 1), owner_id: OWNER, role: 'employee', business_name: 'Erfundene Kollegin', ist_behandler: true, is_active: true, sector: 'ergotherapie' });" });
  await page.locator('#btnNeuerErstbefund').click();
  await page.locator('#ergoAnliegen').waitFor();
  await page.fill('#ergoAnliegen', 'Probe');
  await page.fill('#ergoProblemText0', 'Probe');
  await page.fill('#ergoZielText0', 'Probe');
  await page.click('#btnFormSpeichernUnten');
  assert.match(await fehlerListe(page), /behandelnde Person/);
  assert.equal(await page.locator('.toast').count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'pdInpTherapeut');
  await page.selectOption('#pdInpTherapeut', { label: 'Erfundene Kollegin' });
  assert.equal(await page.locator('#pdBefundFehlerBox').isVisible(), false);
  assert.deepEqual([...protokoll.seitenfehler, ...konsole.fehler], []);
  await kontext.close();
  console.log(`OK Empfang ${breite}`);
}

async function physioUnveraendert(breite) {
  const { page, kontext, protokoll, konsole } = await oeffneAkte({ breite, theme: 'hell', sektor: 'physiotherapy', bereich: 'physio', patient: 1 });
  const host = page.locator('#pdBefundHost');
  assert.equal(await host.locator('h3').textContent(), 'Physiotherapeutische Befunde');
  assert.equal(await host.locator('[data-bereich]').count(), 0);
  assert.equal(await page.locator('.pd-tab[data-tab="messreihen"]').isVisible(), true);
  await page.locator('#btnNeuerErstbefund').click();
  await page.locator('#pdInpNotiz').waitFor();
  assert.equal(await page.locator('#pdRegionenChipsHost button').count() > 0, true);
  assert.equal(await page.locator('#ergoAnliegen').count(), 0);
  await bild(page, breite, `physio-${breite}-formular`);
  await page.click('#btnFormSpeichernUnten');
  assert.match(await fehlerListe(page), /Region/);
  assert.equal(await page.locator('.toast').count(), 0, `physio-${breite}: zweite Meldung`);
  await page.locator('#pdRegionenChipsHost button').first().click();
  const nachher = await fehlerListe(page);
  assert.doesNotMatch(nachher, /eine Region|Schmerz/, `physio-${breite}: ${nachher}`);
  assert.match(nachher, /Behandlungsziel/);
  await page.fill('#pdInpNotiz', 'Probe');
  await page.click('#btnFormAbbrechen');
  await page.locator('#confirmModal').waitFor();
  assert.match(await page.locator('#confirmModal').innerText(), /Der Befund mit seinen Messwerten/);
  await page.click('#confirmModalOk');
  assert.deepEqual([...protokoll.seitenfehler, ...konsole.fehler], []);
  await kontext.close();
  console.log(`OK Physio unverändert ${breite}`);
}

try {
  let kaputt = 0;
  const lauf = async (name, f) => { try { await f(); } catch (e) { kaputt++; console.error(`FEHLER ${name}: ${/** @type {Error} */ (e).message}`); } };
  for (const theme of ['hell', 'dunkel']) {
    for (const breite of [1280, 390]) {
      for (const fall of FAELLE) await lauf(`${fall.dg}-${breite}-${theme}`, () => ergoFall(fall, breite, theme));
    }
  }
  await lauf('empfang-390', () => empfang(390));
  for (const breite of [1280, 390]) await lauf(`physio-${breite}`, () => physioUnveraendert(breite));
  assert.equal(kaputt, 0, `${kaputt} Läufe gescheitert`);
  console.log('Alle Prüfungen bestanden.');
} finally { await browser.close(); await server.stop(); }
