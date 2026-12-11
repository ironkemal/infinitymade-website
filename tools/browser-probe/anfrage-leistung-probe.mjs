/**
 * Lokale Browserprobe (10.12.2026): Leistungsauswahl der öffentlichen Terminanfrage.
 * Synthetische Physio-Praxis mit zwei Standorten, jede Leistung doppelt in `services`.
 * Prüft: keine Doppelungen, Kurzinfo, „Mehr erfahren“, Suche, leerer Treffer, Auswahl bleibt,
 * und im Datenschritt: ohne E-Mail/Telefon und mit Geburtsdatum in der Zukunft kein Weiter.
 * Aufruf: node tools/browser-probe/anfrage-leistung-probe.mjs [bildordner]
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { stelleAufgabe } from '../../api-backend/lib/anfrage-pow.js';
import { leistungenEinmalig } from '../../api-backend/lib/leistungen-einmalig.js';
import { starteBrowser, starteServer } from '../redesign-harness.mjs';

const bildOrdner = process.argv[2] || null;
if (bildOrdner) await mkdir(bildOrdner, { recursive: true });
const praxisId = '20000000-0000-4000-8000-000000000001';
const TITEL = ['Elektrotherapie', 'Heiße Rolle', 'Kältetherapie', 'KG Atemtherapie (Mukoviszidose) Einzel',
  'KG-Gerät (bis 3 Pat., parallel)', 'KG-ZNS Bobath Erwachsene Einzel', 'Krankengymnastik Einzel', 'Manuelle Lymphdrainage 45 min',
  'Manuelle Therapie', 'Warmpackung (Fango)', 'Hausbesuchszuschlag (Pos. 18510)'];
const roh = TITEL.flatMap((name, i) => [1, 2].map((standort) => ({
  id: `20000000-0000-4000-8000-${String(i * 10 + standort).padStart(12, '0')}`, name, duration: 20, gkv_position_nr: null, kostentraeger_typ: null, description: null,
})));
const leistungen = leistungenEinmalig(roh);
assert.equal(leistungen.length, TITEL.length);

const fixture = `
  export const createClient = () => ({
    rpc: async (name, args) => {
      if (name === 'public_praxis_sector') return { data: 'physiotherapie', error: null };
      if (name === 'public_praxis_angaben') return { data: [{ praxis_name: 'Physio Musterpraxis', strasse: 'Musterweg', hausnummer: '1', plz: '00000', ort: 'Musterstadt' }], error: null };
      throw new Error('Unerwarteter öffentlicher RPC ' + name);
    }
  });`;

const fehler = [];
const server = await starteServer();
const browser = await starteBrowser();
try {
  for (const breite of [1280, 390]) {
    const kontext = await browser.newContext({ viewport: { width: breite, height: 900 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: 'block' });
    await kontext.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      const s = `${route.request().method()} ${url.pathname}`;
      if (url.origin !== server.basis) return route.abort();
      if (s === 'GET /vendor/supabase-js.js') return route.fulfill({ contentType: 'text/javascript', body: fixture });
      if (s === 'GET /api/config') return route.fulfill({ json: { supabaseUrl: 'https://synthetic.invalid', supabaseAnonKey: 'synthetisch', apiBase: '/api', telemetryEnabled: false } });
      if (s === 'GET /api/services/public') return route.fulfill({ json: { services: leistungen } });
      if (s === 'GET /api/team/public') return route.fulfill({ json: { team: [] } });
      if (s === 'GET /api/booking-request/challenge') return route.fulfill({ json: stelleAufgabe({ geheimnis: 'synthetisch-0123456789-abcdefghij', max: 10_000 }) });
      if (url.pathname.startsWith('/api/')) return route.fulfill({ json: {} });
      return route.continue();
    });
    const page = await kontext.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => fehler.push(`${breite}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error') fehler.push(`${breite} Konsole: ${m.text().slice(0, 200)}`); });
    await page.goto(`${server.basis}/booking-request.html?business=${praxisId}`);
    // Bestandspatient: Suche mit TT/MM/JJJJ, unvollständiges Datum -> Hinweis, kein Serveraufruf
    await page.locator('#toggleExisting').click();
    await page.locator('#lookupNachname').fill('Probe');
    await page.locator('#lookupGeburt-tag').fill('07');
    await page.locator('#lookupGeburt-jahr').fill('1958');
    await page.locator('#step0Next').click();
    assert.match(await page.locator('#lookupGeburtError').textContent(), /vollständig/);
    assert.equal(await page.locator('label[for="lookupGeburt-tag"]').count(), 1, 'Label zeigt auf das Tagfeld');
    if (bildOrdner) await page.locator('#existingPatientForm').screenshot({ path: join(bildOrdner, `suche-geburt-${breite}.png`) });
    await page.getByRole('button', { name: 'Neuer Patient', exact: true }).click();
    await page.locator('#step0Next').click();
    await page.locator('#pay-selbst').click();
    await page.locator('#step1Next').click();

    const karten = page.locator('#servicesGrid .br-leistung:not(.br-leistung-offen)');
    const titelSel = '#servicesGrid .br-leistung:not(.br-leistung-offen) .card-title';
    await karten.first().waitFor();
    // Vorschlag 5: Handy-Leiste klebt unten, Fehler ohne Auswahl scrollt ins Bild
    const nav = page.locator('#step-2 .br-nav');
    const navPos = await nav.evaluate((e) => getComputedStyle(e).position);
    assert.equal(navPos, breite < 720 ? 'sticky' : 'static', `Navigation ${breite}px`);
    if (breite < 720) {
      await page.waitForTimeout(400); // Einblend-Animation des Schritts (translateY 8px) abwarten
      const box = await nav.boundingBox();
      const vh = page.viewportSize().height;
      assert.ok(box && box.y + box.height <= vh + 1 && box.y > vh - 140, `Weiter-Leiste unten sichtbar (${JSON.stringify(box)}/${vh})`);
    }
    await page.locator('#step2Next').click();
    await page.waitForTimeout(500);
    const fehlerBox = await page.locator('#serviceError').boundingBox();
    assert.ok(fehlerBox && fehlerBox.y >= 0 && fehlerBox.y < page.viewportSize().height, 'Fehlermeldung im Bild');
    assert.match(await page.locator('#serviceError').textContent(), /Praxis wählt/);
    if (bildOrdner) await page.screenshot({ path: join(bildOrdner, `leistung-ohne-auswahl-${breite}.png`) });
    await page.evaluate(() => window.scrollTo(0, 0));
    const titel = await page.locator(titelSel).allTextContents();
    // „Weiß ich nicht, die Praxis wählt“: bei Selbstzahler als letzte Karte (GKV/BG: erste)
    const offen = page.locator('#servicesGrid .br-leistung-offen');
    assert.equal(await page.locator('#servicesGrid > .br-leistung').last().getAttribute('class'), 'br-leistung br-leistung-offen');
    assert.equal(new Set(titel).size, titel.length, 'keine doppelten Leistungen');
    assert.equal(titel.length, TITEL.length);
    assert.ok(await page.locator('#leistungSucheWrap').isVisible(), 'Suche sichtbar ab 6 Leistungen');
    // Vorschlag 3: ab 10 Leistungen Zwischenüberschriften, beim Suchen flach
    const koepfe = await page.locator('#servicesGrid .br-leistung-gruppe').allTextContents();
    assert.ok(koepfe.length >= 2 && koepfe[0] === 'Krankengymnastik', `Gruppen: ${koepfe.join(', ')}`);
    const pnfKarte = karten.filter({ hasText: 'Bobath' });
    assert.match(await pnfKarte.locator('.card-desc').textContent(), /Bobath-Konzept/);
    const zuschlag = karten.filter({ hasText: 'Hausbesuchszuschlag' });
    assert.equal(await zuschlag.locator('.card-desc, .br-leistung-mehr').count(), 0, 'Abrechnungsposition ohne Text');
    if (bildOrdner) await page.screenshot({ path: join(bildOrdner, `leistung-liste-${breite}.png`), fullPage: true });

    // Mehr erfahren: klappt auf, wählt nicht aus, klappt wieder zu
    const mehr = pnfKarte.locator('.br-leistung-mehr');
    await mehr.click();
    assert.equal(await mehr.getAttribute('aria-expanded'), 'true');
    assert.ok(await pnfKarte.locator('.br-leistung-details').isVisible());
    assert.match(await pnfKarte.locator('.br-leistung-details').textContent(), /Allgemeine Beschreibung/);
    assert.equal(await pnfKarte.locator('.br-select-card').getAttribute('aria-pressed'), 'false', 'Aufklappen wählt nicht aus');
    if (bildOrdner) await pnfKarte.screenshot({ path: join(bildOrdner, `leistung-details-${breite}.png`) });
    await mehr.click();
    assert.ok(await pnfKarte.locator('.br-leistung-details').isHidden());

    // Auswahl, dann Suche: gewählte Leistung bleibt sichtbar
    await karten.filter({ hasText: 'Manuelle Therapie' }).locator('.br-select-card').click();
    await page.locator('#leistungSuche').fill('wärme');
    const gefiltert = await page.locator(titelSel).allTextContents();
    assert.deepEqual(gefiltert, ['Manuelle Therapie', 'Heiße Rolle', 'Warmpackung (Fango)'], 'Auswahl + Treffer');
    assert.match(await page.locator('#leistungTreffer').textContent(), /2 von 11 Leistungen/);
    assert.equal(await page.locator('#servicesGrid .br-leistung-gruppe').count(), 0, 'Suche: keine Überschriften');
    await page.locator('#leistungSuche').fill('Lymphe');
    assert.ok((await page.locator(titelSel).allTextContents()).includes('Manuelle Lymphdrainage 45 min'));
    await page.locator('#leistungSuche').fill('zahnarzt');
    assert.match(await page.locator('.br-leistung-leer').textContent(), /Keine Leistung zu „zahnarzt“/);
    if (bildOrdner) await page.screenshot({ path: join(bildOrdner, `leistung-leer-${breite}.png`) });
    assert.ok(await offen.isVisible(), 'Praxis-wählt-Karte auch bei leerer Suche');
    await page.getByRole('button', { name: 'Suche zurücksetzen' }).click();
    assert.equal(await page.locator(titelSel).count(), TITEL.length);
    assert.equal(await page.locator('#servicesGrid .br-leistung.selected .card-title').textContent(), 'Manuelle Therapie');
    await offen.locator('.br-select-card').click();
    assert.equal(await page.locator('#servicesGrid .br-leistung.selected').count(), 1);
    assert.equal(await offen.locator('.br-select-card').getAttribute('aria-pressed'), 'true');
    assert.ok(await page.locator('#sessionPicker').isVisible(), 'Sitzungszahl auch ohne Leistung');
    if (bildOrdner) await offen.screenshot({ path: join(bildOrdner, `leistung-offen-${breite}.png`) });

    // Weiter bis zum Datenschritt
    await page.locator('#step2Next').click();
    const zeitWahl = page.locator('#step-3 .br-select-card, #step-3 button[data-tag], #step-3 .br-chip').first();
    if (await zeitWahl.count()) await zeitWahl.click().catch(() => {});
    await page.locator('#step-3').getByRole('button', { name: 'Montag', exact: true }).click().catch(() => {});
    await page.locator('#step-3').getByRole('button', { name: /Vormittags/ }).click().catch(() => {});
    await page.locator('#step3Next').click();
    await page.locator('#patVorname').waitFor();
    await page.locator('#patVorname').fill('Synthetisch');
    await page.locator('#patNachname').fill('Probe');
    // Geburtsdatum als TT/MM/JJJJ (Vorschlag 4): leer, unmöglich, Zukunft, dann richtig
    assert.equal(await page.locator('#patGeburt').getAttribute('type'), 'hidden');
    await page.locator('#step5Next').click();
    assert.match(await page.locator('#patGeburtError').textContent(), /Bitte Geburtsdatum eingeben/);
    assert.equal(await page.locator('#patGeburt-tag').evaluate((e) => e.classList.contains('error')), true, 'Fehlerrahmen gespiegelt');
    await page.locator('#patGeburt-tag').pressSequentially('31021958');
    assert.equal(await page.locator('#patGeburt-monat').inputValue(), '02', 'springt nach 2 Ziffern weiter');
    assert.equal(await page.locator('#patGeburt-jahr').inputValue(), '1958');
    await page.locator('#step5Next').click();
    assert.match(await page.locator('#patGeburtError').textContent(), /gibt es nicht/);
    await page.locator('#patGeburt-tag').fill('01');
    await page.locator('#patGeburt-monat').fill('01');
    await page.locator('#patGeburt-jahr').fill('2099');
    await page.locator('#step5Next').click();
    assert.match(await page.locator('#patGeburtError').textContent(), /prüfen Sie das Geburtsdatum/);
    assert.match(await page.locator('#patTelefonError').textContent(), /E-Mail oder Telefon/);
    if (bildOrdner) await page.screenshot({ path: join(bildOrdner, `daten-fehler-${breite}.png`), fullPage: true });
    await page.locator('#patGeburt-tag').fill('');
    await page.locator('#patGeburt-tag').pressSequentially('3');
    await page.locator('#patGeburt-monat').focus(); // blur füllt auf „03“
    assert.equal(await page.locator('#patGeburt-tag').inputValue(), '03');
    await page.locator('#patGeburt-monat').fill('02');
    await page.locator('#patGeburt-jahr').fill('1990');
    assert.equal(await page.locator('#patGeburt').inputValue(), '1990-02-03');
    assert.equal((await page.locator('#patGeburtError').textContent()).trim(), '', 'Fehler verschwindet nach Korrektur');
    await page.locator('#patTelefon').fill('0151 2345678');
    if (bildOrdner) await page.locator('#patGeburt-tag').locator('xpath=ancestor::div[contains(@class,"br-field")][1]').screenshot({ path: join(bildOrdner, `geburt-${breite}.png`) });
    await page.locator('#step5Next').click();
    await page.locator('#patVorname').waitFor({ state: 'hidden' });
    assert.match(await page.locator('#summaryRows').textContent(), /Wählt die Praxis/);

    // Querformat-Check: nichts läuft seitlich aus
    const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(ueberlauf <= 1, `waagrechter Überlauf ${ueberlauf}px bei ${breite}`);
    await kontext.close();
  }
  assert.deepEqual(fehler, [], 'Seiten-/Konsolenfehler');
  console.log('anfrage-leistung-probe: OK (1280 + 390 px)');
} finally {
  await browser.close();
  await server.stop();
}
