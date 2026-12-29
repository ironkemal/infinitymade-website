/** Zu planende Rezepte im Kalender (module/kalender-rezepte.js, Phase 2.1):
 *  Prüft eingeklappten Startzustand (keine Patientennamen vor Klick), Badge-Zähler,
 *  Sortierung (0/6 vor teilweise verplant), Suche & Reset, Start der Buchungsmaske,
 *  Escape-Fokus, Ladefehler (Erneut laden), Rechte-Sperre ohne `prescriptions`,
 *  Hell/Dunkel, Alt/Neu und Handy 390 px — ohne Login, ohne Live-Netz. */
import assert from 'node:assert/strict';
import { oeffneDashboard, starteBrowser, starteServer, ruhe, wechsle } from '../redesign-harness.mjs';
import { konsoleBeobachten, konsoleAuswerten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '18769';

const mitOffenenRezepten = (src) => {
  const inject = `
  const krRxNull = {
    ...voll.prescriptions[0],
    id: uid('5', 801), patient_id: leads[0].id, therapie_bereich: 'physio',
    status: 'confirmed', rezeptart: 'kassen', heilmittel: 'KG-Testplan',
    anzahl_einheiten: 6, ausstellungsdatum: '2026-10-20', is_dringend: false,
    hausbesuch: false, extern_abgerechnet_am: null, behandlungsbeginn: null,
    prescription_sessions: [1,2,3,4,5,6].map(n => ({ id: uid('6', 800 + n), prescription_id: uid('5', 801), session_number: n, status: 'planned', heilmittel_index: 0, booking_id: null, bookings: null })),
    leads: { first_name: leads[0].first_name, last_name: leads[0].last_name, patientennummer: leads[0].patientennummer, versichertennummer: leads[0].versichertennummer, business_id: null },
  };
  const krRxTeil = {
    ...voll.prescriptions[0],
    id: uid('5', 802), patient_id: leads[1].id, therapie_bereich: 'physio',
    status: 'in_therapy', rezeptart: 'privat', heilmittel: 'MT-Teilplan',
    anzahl_einheiten: 6, ausstellungsdatum: '2026-10-05', is_dringend: false,
    hausbesuch: true, extern_abgerechnet_am: null, behandlungsbeginn: '2026-10-10',
    prescription_sessions: [
      { id: uid('6', 811), prescription_id: uid('5', 802), session_number: 1, status: 'done', heilmittel_index: 0, booking_id: uid('3', 1), bookings: null },
      { id: uid('6', 812), prescription_id: uid('5', 802), session_number: 2, status: 'done', heilmittel_index: 0, booking_id: uid('3', 2), bookings: null },
      { id: uid('6', 813), prescription_id: uid('5', 802), session_number: 3, status: 'planned', heilmittel_index: 0, booking_id: null, bookings: null },
      { id: uid('6', 814), prescription_id: uid('5', 802), session_number: 4, status: 'planned', heilmittel_index: 0, booking_id: null, bookings: null },
      { id: uid('6', 815), prescription_id: uid('5', 802), session_number: 5, status: 'planned', heilmittel_index: 0, booking_id: null, bookings: null },
      { id: uid('6', 816), prescription_id: uid('5', 802), session_number: 6, status: 'planned', heilmittel_index: 0, booking_id: null, bookings: null },
    ],
    leads: { first_name: leads[1].first_name, last_name: leads[1].last_name, patientennummer: leads[1].patientennummer, versichertennummer: leads[1].versichertennummer, business_id: null },
  };
  voll.prescriptions = [krRxTeil, krRxNull];
  voll.prescription_sessions = [...krRxNull.prescription_sessions, ...krRxTeil.prescription_sessions];
  `;
  return src.replace('const tabellen = SZENARIO', `${inject}\n  const tabellen = SZENARIO`);
};

const ohnePrescriptions = (src) => src.replace(
  "role: 'employee', email: 'mitarbeiterin@example.invalid',",
  "role: 'employee', email: 'mitarbeiterin@example.invalid', module_visibility: { prescriptions: false, calendar: true },",
).replace("module !== 'abrechnung'", "module === 'calendar'");

const server = await starteServer();
const browser = await starteBrowser();
const erg = [];

try {
  // 1) Rechner, neues Design, hell: Einklapp-Start, Zähler, Sortierung, Suche, Buchung, Escape
  {
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, hoehe: 900,
      rolle: 'owner', design: 'neu', fixtureAnpassen: mitOffenenRezepten,
    });
    const k = konsoleBeobachten(n.page);
    await wechsle(n.page, 'calendar');
    await ruhe(n.page, 600);

    const btn = n.page.locator('#calRezepteBtn');
    await btn.waitFor({ state: 'visible' });
    assert.equal(await btn.getAttribute('aria-expanded'), 'false');
    assert.equal(await n.page.locator('#calRezeptePanel').isHidden(), true, 'Panel startet eingeklappt');
    assert.equal(await n.page.locator('#calRezepteListe').innerHTML(), '', 'keine Patientennamen vor Klick im DOM');
    assert.equal(await n.page.locator('#calRezepteBadge').innerText(), '2', 'Badge zeigt 2 offene Rezepte');

    await btn.click();
    await n.page.locator('#calRezeptePanel').waitFor({ state: 'visible' });
    await n.page.locator('.cal-rezepte-karte').first().waitFor({ state: 'visible' });

    const karten = await n.page.locator('.cal-rezepte-karte').allInnerTexts();
    assert.equal(karten.length, 2);
    assert.match(karten[0], /0\/6 verplant/, '0/6 verplant steht vor teilweise verplant');
    assert.match(karten[1], /2\/6 verplant/, '2/6 verplant folgt danach');

    // Suche & Reset
    await n.page.locator('#calRezepteSuche').fill('MT-Teilplan');
    assert.equal(await n.page.locator('.cal-rezepte-karte').count(), 1);
    assert.equal(await n.page.locator('#calRezepteBadge').innerText(), '2', 'Badge bleibt Gesamtanzahl');
    await n.page.locator('#calRezepteSuche').fill('gibtesnicht');
    assert.match(await n.page.locator('#calRezepteListe').innerText(), /Keine Verordnung passt zur Suche/);
    await n.page.locator('[data-kr-reset]').click();
    assert.equal(await n.page.locator('.cal-rezepte-karte').count(), 2);

    // Klick startet bestehende Serienplanung vor dem Panel
    await n.page.locator('.cal-rezepte-karte').first().click();
    await n.page.locator('#bookingModal.active, #bookingModal.show, #bookingModal:not([hidden])').first().waitFor({ state: 'visible', timeout: 5000 });
    const modalVorPanel = await n.page.evaluate(() => {
      const m = document.getElementById('bookingModal');
      const p = document.getElementById('calRezeptePanel');
      return (Number(getComputedStyle(m).zIndex) || 1000) > (Number(getComputedStyle(p).zIndex) || 0);
    });
    assert.equal(modalVorPanel, true, 'Buchungsmaske liegt über dem Panel');
    await n.page.keyboard.press('Escape');
    await ruhe(n.page, 300);
    await n.page.evaluate(() => document.querySelectorAll('.modal-overlay.active').forEach((m) => m.classList.remove('active')));

    // Escape schließt Panel und gibt Fokus zurück
    await n.page.locator('#calRezepteSuche').focus();
    await n.page.keyboard.press('Escape');
    assert.equal(await n.page.locator('#calRezeptePanel').isHidden(), true, 'Escape schließt Panel');
    assert.equal(await n.page.evaluate(() => document.activeElement?.id), 'calRezepteBtn', 'Fokus zurück auf Knopf');

    konsoleAuswerten(k, 'rechner-neu-hell');
    assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], 'rechner-neu-hell');
    erg.push('rechner-neu-hell');
    await n.kontext.close();
  }

  // 2) Handy 390 px, dunkles Design
  {
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme: 'dunkel', szenario: 'voll', breite: 390, hoehe: 844,
      rolle: 'owner', design: 'neu', fixtureAnpassen: mitOffenenRezepten,
    });
    const k = konsoleBeobachten(n.page);
    await wechsle(n.page, 'calendar');
    await ruhe(n.page, 600);
    await n.page.locator('#calRezepteBtn').waitFor({ state: 'attached' });
    await n.page.locator('#calRezepteBtn').evaluate((b) => b.click());
    await n.page.locator('#calRezeptePanel').waitFor({ state: 'visible' });
    await n.page.locator('.cal-rezepte-karte').first().waitFor({ state: 'visible' });
    const ueberlauf = await n.page.evaluate(() => {
      const p = document.getElementById('calRezeptePanel');
      return p.scrollWidth > p.clientWidth + 1;
    });
    assert.equal(ueberlauf, false, 'Handy 390 px: kein horizontaler Überlauf im Panel');
    konsoleAuswerten(k, 'handy-390-dunkel');
    assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], 'handy-390-dunkel');
    erg.push('handy-390-dunkel');
    await n.kontext.close();
  }

  // 3) Ladefehler (PR-02): zeigt Erneut laden
  {
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme: 'hell', szenario: 'fehler', breite: 1280, hoehe: 900,
      rolle: 'owner', design: 'alt',
    });
    const k = konsoleBeobachten(n.page);
    await wechsle(n.page, 'calendar');
    await ruhe(n.page, 600);
    await n.page.locator('#calRezepteBtn').click();
    await n.page.locator('#calRezepteListe [data-hw-aktion="neu-laden"]').waitFor({ state: 'visible' });
    assert.match(await n.page.locator('#calRezepteListe').innerText(), /konnten nicht geladen werden/);
    erg.push('ladefehler-alt');
    await n.kontext.close();
  }

  // 4) Rechte-Sperre (PR-06): Mitarbeiter ohne prescriptions sieht weder Knopf noch Panel
  {
    const n = await oeffneDashboard(browser, {
      basis: server.basis, theme: 'hell', szenario: 'voll', breite: 1280, hoehe: 900,
      rolle: 'employee', design: 'neu', fixtureAnpassen: ohnePrescriptions,
    });
    const k = konsoleBeobachten(n.page);
    await wechsle(n.page, 'calendar');
    await ruhe(n.page, 600);
    assert.equal(await n.page.locator('#calRezepteBtn').isHidden(), true, 'ohne Recht kein Knopf');
    assert.equal(await n.page.locator('#calRezeptePanel').isHidden(), true, 'ohne Recht kein Panel');
    konsoleAuswerten(k, 'ohne-recht');
    assert.deepEqual([...n.protokoll.seitenfehler, ...n.protokoll.konsole], [], 'ohne-recht');
    erg.push('ohne-recht');
    await n.kontext.close();
  }

  console.log(JSON.stringify({ ok: true, erg }));
} finally {
  await browser.close();
  await server.stop?.();
  await server.ende?.();
}
