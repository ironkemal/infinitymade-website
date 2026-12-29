/** Kalendereinträge ohne Patient (module/kalender-blocker.js, Phase 2.2):
 *  Meeting, Fahrtzeit und Verwaltung anlegen, ansehen, ändern, entfernen. Prüft Payload ohne Patient, Überlappung,
 *  Kontextmenü, dass das Patientenpanel zu bleibt, Überlauf und Tippziele. Rechner hell/dunkel, altes Design,
 *  Handy 390 px. Ohne Login und Live-Netz: Schreibzugriffe landen nur in der Fixture im Speicher. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18771';
const FOTOS = process.env.PROBE_FOTOS || '';

/** Die Fixture schreibt sonst nichts: hier bekommen `services` und `bookings` ein Gedächtnis samt Überlappungssperre. */
const mitGedaechtnis = (src) => `${src}
{
  const basis = Abfrage.prototype.lauf;
  const roh = window.__kb = { services: [], bookings: [] };
  const sperre = { data: null, error: { code: '23P01', message: 'conflicting key value violates exclusion constraint "no_overlapping_bookings"' } };
  Abfrage.prototype.lauf = function () {
    if (!this.schreib || !roh[this.tabelle]) return basis.call(this);
    const [art, werte] = this.schreib, liste = tabellen[this.tabelle], termine = this.tabelle === 'bookings';
    const stoesst = (n) => termine && liste.some((x) => x.id !== n.id && x.user_id === n.user_id && x.status !== 'cancelled'
      && Date.parse(x.start_time) < Date.parse(n.end_time) && Date.parse(x.end_time) > Date.parse(n.start_time));
    const fertig = (n) => { if (termine) n.services = tabellen.services.find((d) => d.id === n.service_id) || null; return n; };
    roh[this.tabelle].push({ art, werte: werte ? clone(werte) : null });
    if (art === 'insert') {
      const neu = [].concat(werte).map((w) => ({ id: crypto.randomUUID(), created_at: new Date().toISOString(), ...w }));
      if (neu.some(stoesst)) return sperre;
      liste.push(...neu.map(fertig));
      return { data: clone(neu), error: null };
    }
    const treffer = liste.filter((r) => this.filter.every((f) => f(r)));
    if (art === 'update') {
      if (treffer.some((r) => stoesst({ ...r, ...werte }))) return sperre;
      treffer.forEach((r) => fertig(Object.assign(r, werte)));
    } else treffer.forEach((r) => liste.splice(liste.indexOf(r), 1));
    return { data: clone(treffer), error: null };
  };
}`;

const ARTEN = [
  { code: 'INTERN_MEETING', titel: 'Teamsitzung', von: '18:00', bis: '18:45' },
  { code: 'INTERN_FAHRT', titel: 'Fahrtzeit', von: '18:45', bis: '19:15' },
  { code: 'INTERN_VERWALTUNG', titel: 'Verwaltung', von: '19:15', bis: '20:00' },
];

async function oeffneMaske(page) {
  await page.locator('#calBlockerBtn').evaluate((b) => b.click());
  await page.locator('#kalenderBlockerModal').waitFor({ state: 'visible' });
}
async function fuelle(page, a) {
  await page.locator(`#kalenderBlockerModal input[value="${a.code}"]`).check({ force: true });
  assert.equal(await page.locator('#kbTitel').inputValue(), a.titel, 'Titel folgt der Art');
  if (!(await page.locator('#kbPerson').inputValue())) {
    await page.locator('#kbPerson').selectOption(await page.locator('#kbPerson option:not([value=""])').first().getAttribute('value'));
  }
  await page.locator('#kbVon').fill(a.von);
  await page.locator('#kbVon').dispatchEvent('change');
  await page.locator('#kbBis').fill(a.bis);
}
const speichere = async (page) => { await page.locator('#kbSpeichern').click(); await page.locator('#kalenderBlockerModal').waitFor({ state: 'hidden' }); await ruhe(page, 500); };

const laeufe = [
  { name: 'rechner-neu-hell', theme: 'hell', breite: 1280, hoehe: 900, design: 'neu' },
  { name: 'rechner-neu-dunkel', theme: 'dunkel', breite: 1280, hoehe: 900, design: 'neu' },
  { name: 'rechner-alt-hell', theme: 'hell', breite: 1280, hoehe: 900, design: 'alt' },
  { name: 'handy-390-hell', theme: 'hell', breite: 390, hoehe: 844, design: 'neu' },
  { name: 'handy-390-dunkel', theme: 'dunkel', breite: 390, hoehe: 844, design: 'neu' },
];

const server = await starteServer();
const browser = await starteBrowser();

async function pruefe(l) {
  const n = await oeffneDashboard(browser, { basis: server.basis, szenario: 'voll', rolle: 'owner', fixtureAnpassen: mitGedaechtnis, ...l });
  const { page } = n;
  const k = konsoleBeobachten(page);
  await wechsle(page, 'calendar');
  await ruhe(page, 600);
  const handy = l.breite < 700;
  if (handy) {
    // Einstieg über das Ansichtsblatt, weil die Werkzeugleiste am Handy ausgeblendet ist.
    await page.locator('.px-kal-ansicht').click();
    await page.locator('button:not(#calBlockerBtn):visible', { hasText: 'Blocker / Intern' }).click();
    await page.locator('#kalenderBlockerModal').waitFor({ state: 'visible' });
    await page.locator('#kalenderBlockerModal .modal-footer [data-kb="zu"]').click();
  } else {
    assert.equal(await page.locator('#calBlockerBtn').isVisible(), true, `${l.name}: Knopf sichtbar`);
    if (l.design === 'neu') assert.ok((await page.locator('#calBlockerBtn').boundingBox()).height >= 44, `${l.name}: Knopf 44 px`);
  }

  // Pflichtfeld: leerer Titel wird genannt, nichts gespeichert
  await oeffneMaske(page);
  await page.locator('#kbTitel').fill('');
  await page.locator('#kbSpeichern').click();
  assert.match(await page.locator('#kbFehler').innerText(), /Titel/);
  const mass = await page.locator('#kalenderBlockerModal .modal').evaluate((m) => ({
    ueber: m.scrollWidth > m.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth + 1,
    klein: [...m.querySelectorAll('button, input:not([type=radio]), select, .kb-typ')].filter((e) => e.offsetParent && e.getBoundingClientRect().height < 43.5).map((e) => `${e.id || e.className} ${e.getBoundingClientRect().height}`),
  }));
  assert.deepEqual(mass, { ueber: false, klein: [] }, `${l.name}: kein Überlauf, Tippziele 44 px`);
  if (FOTOS) await page.screenshot({ path: `${FOTOS}/${l.name}-maske.png` });
  await page.locator('#kalenderBlockerModal .modal-footer [data-kb="zu"]').click();

  for (const a of ARTEN) { await oeffneMaske(page); await fuelle(page, a); await speichere(page); }

  const geschrieben = await page.evaluate(() => window.__kb);
  const dienste = geschrieben.services.filter((s) => s.art === 'insert').flatMap((s) => s.werte);
  assert.deepEqual(dienste.map((s) => s.code).sort(), ARTEN.map((a) => a.code).sort(), `${l.name}: Leistungen genau einmal angelegt`);
  assert.ok(dienste.every((s) => s.is_internal === true && Number(s.price) === 0 && s.is_online_meeting === true));
  const termine = geschrieben.bookings.filter((b) => b.art === 'insert').map((b) => b.werte);
  assert.equal(termine.length, 3);
  for (const b of termine) {
    assert.equal(b.lead_id, null); assert.equal(b.status, 'confirmed'); assert.equal(b.room_id, null);
    for (const f of ['verordnung_id', 'customer_phone', 'customer_email']) assert.equal(b[f] ?? null, null, f);
  }

  if (!handy) { await page.locator('.cal-view-btn[data-view="day"]').click(); await ruhe(page, 600); }
  const bloecke = page.locator('#dvColsWrap .dv-booking-block.kal-intern');
  assert.equal(await bloecke.count(), 3, `${l.name}: drei Blocker im Tag`);
  const texte = await bloecke.allInnerTexts();
  for (const a of ARTEN) assert.ok(texte.some((t) => t.includes(a.titel) && /intern/i.test(t)), `${l.name}: ${a.titel}`);
  await bloecke.first().scrollIntoViewIfNeeded();
  if (FOTOS) await page.screenshot({ path: `${FOTOS}/${l.name}-tag.png` });

  // Überlappung: verständliche Meldung, Maske bleibt mit Eingaben offen
  await oeffneMaske(page); await fuelle(page, ARTEN[0]);
  const person = await page.evaluate(() => window.__kb.bookings.find((b) => b.art === 'insert').werte.user_id);
  await page.locator('#kbPerson').selectOption(person);
  await page.locator('#kbSpeichern').click();
  await page.locator('#kbFehler').waitFor({ state: 'visible' });
  assert.match(await page.locator('#kbFehler').innerText(), /schon einen Termin/);
  await page.locator('#kalenderBlockerModal .modal-footer [data-kb="zu"]').click();

  // Rechtsklick: nur „Eintrag bearbeiten“
  if (!handy) {
    await bloecke.first().click({ button: 'right' });
    assert.deepEqual(await page.locator('.kal-kontextmenue [role="menuitem"]').allInnerTexts(), ['Eintrag bearbeiten']);
    await page.keyboard.press('Escape');
  }

  // Klick öffnet die eigene Maske, nie das Patientenpanel
  await bloecke.first().click();
  await page.locator('#kalenderBlockerModal').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#bkActionModal').isVisible(), false, `${l.name}: Patientenpanel bleibt zu`);
  assert.equal(await page.locator('#bookingModal').isVisible(), false, `${l.name}: Terminmaske bleibt zu`);
  await page.locator('#kbTitel').fill('Team Runde');
  await speichere(page);
  assert.ok((await bloecke.allInnerTexts()).some((t) => t.includes('Team Runde')), `${l.name}: geändert, Name nicht gedreht`);

  // Woche und Monat
  if (!handy) {
    for (const [ansicht, sel] of [['week', '.wv-booking-block.kal-intern'], ['month', '.month-event-pill.kal-intern']]) {
      await page.locator(`.cal-view-btn[data-view="${ansicht}"]`).click();
      await ruhe(page, 600);
      if (ansicht === 'week') assert.equal(await page.locator(sel).count(), 3, `${l.name}: Woche`);
      if (FOTOS) await page.screenshot({ path: `${FOTOS}/${l.name}-${ansicht}.png` });
    }
    await page.locator('.cal-view-btn[data-view="day"]').click();
    await ruhe(page, 600);
  }

  // Entfernen mit Rückfrage
  await bloecke.first().click();
  await page.locator('#kalenderBlockerModal [data-kb="loeschen"]').click();
  await page.locator('#confirmModal').waitFor({ state: 'visible' });
  await page.locator('#confirmModal').getByRole('button', { name: 'Entfernen', exact: true }).click();
  await page.locator('#kalenderBlockerModal').waitFor({ state: 'hidden' });
  await ruhe(page, 500);
  assert.equal(await bloecke.count(), 2, `${l.name}: entfernt`);

  konsoleAuswerten(k, l.name);
  assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], l.name);
  await n.kontext.close();
  return l.name;
}

try {
  // Getrennte Browserkontexte: die Läufe stören sich nicht.
  const erg = await Promise.all(laeufe.map(pruefe));
  console.log(JSON.stringify({ ok: true, erg }));
} finally {
  await browser.close();
  await server.stop?.();
  await server.ende?.();
}
