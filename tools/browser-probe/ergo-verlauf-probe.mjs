/** Ergo, Scheibe E16, im echten Dashboard mit erfundenen Daten:
 *  1. Startseite zeigt erbrachten Ergo-Termin ohne Eintrag am selben Tag unter „Dokumentation offen“.
 *  2. Ergo-Abschlussfenster: Leistung aus Heilmittel vorgeschlagen (änderbar), Wirkung leer (nie vom Vortermin),
 *     „Leistung übernehmen“ lässt Wirkung leer, „Unvollständig“ bei fehlender Wirkung, Umfeldgespräch getrennt gespeichert.
 *  3. Akte → Korrektur eines Ergo-Eintrags erhält die alte Fassung („Frühere Fassungen (1)“).
 *  Aufruf: node tools/browser-probe/ergo-verlauf-probe.mjs   (eigener Port 8216) */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8216';
const UHR = '2026-11-20T10:15:00+01:00';
const HEUTE = '2026-11-20';
const OWNER = '10000000-0000-4000-8000-000000000001';
const PAT = '20000000-0000-4000-8000-000000000001';
const VO = '50000000-0000-4000-8000-000000001601';
const T_ALT = '40000000-0000-4000-8000-000000001601';
const T_OFFEN = '40000000-0000-4000-8000-000000001602';
const T_HEUTE = '40000000-0000-4000-8000-000000001603';
const F = '#dokuFenster';

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000016${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code,
  duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [],
}));
const MFB = dienste.find((d) => d.gkv_position_nr === 'X4102');

const einschub = `
Object.assign(tabellen, {
  behandlungsnotizen: [{
    id: 'n-vor-1', eintrag_id: 'e-vor-1', version: 1, ist_aktuell: true,
    owner_id: '${OWNER}', lead_id: '${PAT}', booking_id: '${T_ALT}', prescription_id: '${VO}',
    datum: '2026-11-13', kategorie: 'behandlung',
    text: 'Leistung: Greiftraining mit Therapieknete\\nWirkung: besser — deutlich weniger Schmerzen',
    wichtig: false, verfasst_von: '${OWNER}', created_at: '2026-11-13T09:45:00Z', storniert_am: null,
  }],
  patient_dokumente: [],
  patient_notes: [],
  booking_leistungen: [],
  podologie_behandlungen: [],
});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const l = clone(tabellen.leads.find((x) => x.id === '${PAT}') || tabellen.leads[0]);
  const rx = {
    id: '${VO}', owner_id: '${OWNER}', user_id: '${OWNER}', patient_id: l.id, lead_id: l.id,
    patient_name: l.name, therapie_bereich: 'ergo', status: 'in_therapy', rezept_typ: 'standard',
    is_blanko: false, is_lhb_bvb: false, rezeptart: 'kassen', abrechnung_status: null,
    heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',
    heilmittel_position: '54102', heilmittel_items: null, diagnosegruppe: 'EN2', leitsymptomatik: '1000',
    icd10: 'G35.0', anzahl_einheiten: 10, frequenz: '1x wöchentlich', doppelbehandlung: false,
    behandlungsbeginn: '2026-11-13', ausstellungsdatum: '2026-11-10', leads: l,
  };
  const termine = [
    { id: '${T_ALT}', user_id: '${OWNER}', owner_id: '${OWNER}', employee_id: '${OWNER}', business_id: null, lead_id: l.id, service_id: '${MFB?.id}', start_time: '2026-11-13T08:00:00Z', end_time: '2026-11-13T08:45:00Z', status: 'completed', hausbesuch: false, notes: null },
    { id: '${T_OFFEN}', user_id: '${OWNER}', owner_id: '${OWNER}', employee_id: '${OWNER}', business_id: null, lead_id: l.id, service_id: '${MFB?.id}', start_time: '${HEUTE}T07:00:00Z', end_time: '${HEUTE}T07:45:00Z', status: 'completed', hausbesuch: false, notes: null },
    { id: '${T_HEUTE}', user_id: '${OWNER}', owner_id: '${OWNER}', employee_id: '${OWNER}', business_id: null, lead_id: l.id, service_id: '${MFB?.id}', start_time: '${HEUTE}T08:30:00Z', end_time: '${HEUTE}T09:15:00Z', status: 'confirmed', hausbesuch: false, notes: null },
  ];
  const sitzungen = [
    { id: 's-alt', owner_id: '${OWNER}', prescription_id: '${VO}', booking_id: '${T_ALT}', session_number: 1, heilmittel_index: 0, status: 'done', done_at: '2026-11-13T08:45:00Z', notes: null },
    { id: 's-offen', owner_id: '${OWNER}', prescription_id: '${VO}', booking_id: '${T_OFFEN}', session_number: 2, heilmittel_index: 0, status: 'done', done_at: '${HEUTE}T07:45:00Z', notes: null },
    { id: 's-heute', owner_id: '${OWNER}', prescription_id: '${VO}', booking_id: '${T_HEUTE}', session_number: 3, heilmittel_index: 0, status: 'planned', done_at: null, notes: null },
  ];
  tabellen.prescription_sessions = sitzungen.map((s) => ({ ...s, bookings: termine.find((b) => b.id === s.booking_id) || null, prescriptions: rx }));
  tabellen.prescriptions = [{ ...rx, prescription_sessions: tabellen.prescription_sessions }];
  tabellen.bookings = termine.map((b) => ({
    ...b, customer_name: l.name, customer_phone: l.phone, leads: l,
    services: tabellen.services.find((s) => s.id === b.service_id) || null,
    prescription_sessions: tabellen.prescription_sessions.filter((s) => s.booking_id === b.id),
  }));
}
window.__doku = () => clone(tabellen.behandlungsnotizen);
window.__rsAntwort = ({ tabelle, schreib, daten }) => {
  if (tabelle === 'behandlungsnotizen' && schreib === 'insert') {
    const t = tabellen.behandlungsnotizen;
    const alt = t.find((z) => z.eintrag_id === daten.eintrag_id && z.ist_aktuell);
    if (alt) alt.ist_aktuell = false;
    const termin = tabellen.bookings.find((b) => b.id === daten.booking_id);
    t.push({
      version: 1, prescription_id: '${VO}', storniert_am: null, ...daten,
      booking_id: alt ? alt.booking_id : daten.booking_id,
      datum: termin ? termin.start_time.slice(0, 10) : daten.datum,
      ist_aktuell: true, verfasst_von: '${OWNER}',
      created_at: new Date(Date.now() + t.length * 1000).toISOString(),
    });
    return { data: null, error: null };
  }
};
window.__e16 = true;
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e16 = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

async function passtInsBild(page, sel, was) {
  const r = await page.evaluate((s) => {
    const box = document.querySelector(s), rand = document.documentElement.clientWidth;
    return {
      doc: document.documentElement.scrollWidth - rand,
      box: box ? box.scrollWidth - box.clientWidth : 0,
      raus: box ? [...box.querySelectorAll('button, input, select, textarea, label, p')]
        .filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > rand + 1)
        .map((e) => e.outerHTML.slice(0, 80)) : [],
    };
  }, sel);
  assert.ok(r.doc <= 1 && r.box <= 1 && !r.raus.length, `${was}: Überlauf ${JSON.stringify(r)}`);
}

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

async function durchlauf({ breite, theme }) {
  const name = `${breite}-${theme}`;
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', breite, hoehe: 900, theme, uhr: UHR, fixtureAnpassen });
  const { page } = app;
  page.setDefaultTimeout(15000);
  const beobachtung = konsoleBeobachten(page);
  const abschlussAnfragen = [];
  await page.route('**/api/booking/*/sitzung-abschliessen', async (route) => {
    const body = route.request().postDataJSON();
    abschlussAnfragen.push(body);
    await route.fulfill({ json: { prescriptionIds: [VO] } });
  });

  // 1. Startseite: „Dokumentation offen“ am selben Tag für T_OFFEN
  const dokuOffen = page.locator('.px-k-doku-offen');
  await dokuOffen.waitFor();
  const offenText = await dokuOffen.innerText();
  assert.match(offenText, /Dokumentation offen \(1\)/, `${name}: genau 1 offener Ergo-Termin heute`);
  assert.match(offenText, /20\.11\.2026/, `${name}: heutiges Datum sichtbar`);
  ok(`${name}: Startseite zeigt erbrachten Ergo-Termin ohne Eintrag am selben Tag`);

  // 2. Kalender → Termin öffnen → Behandlung abschließen (Ergo-Maske)
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);
  await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: '09:30' }).first().click();
  const startBtn = page.locator('#bkActionStartBtn');
  await startBtn.waitFor();
  await startBtn.click();
  await page.locator(F).waitFor();
  await ruhe(page, 400);

  const leistungWert = await page.locator(`${F} [data-text]`).inputValue();
  assert.match(leistungWert, /X4102/, `${name}: Heilmittel vorgeschlagen`);
  assert.equal(await page.locator(`${F} [data-wirkung-text]`).inputValue(), '', `${name}: Wirkung leer`);
  assert.equal(await page.locator(`${F} [name="dokuWirkung"]:checked`).count(), 0, `${name}: keine Wirkungsrichtung vorgewählt`);
  assert.equal(await page.locator(`${F} [data-doku-leer-hinweis]`).isVisible(), true, `${name}: Unvollständig-Hinweis sichtbar`);
  assert.match(await page.locator(`${F} [data-doku-leer-hinweis]`).innerText(), /Unvollständig/i);
  await passtInsBild(page, `${F} .modal`, `${name} Abschlussfenster`);

  // „Leistung übernehmen“ übernimmt nur Leistung, NIE Wirkung
  await page.locator(`${F} [data-letzter] button`).click();
  assert.match(await page.locator(`${F} [data-text]`).inputValue(), /Greiftraining mit Therapieknete/);
  assert.doesNotMatch(await page.locator(`${F} [data-text]`).inputValue(), /Schmerzen|Wirkung/i);
  assert.equal(await page.locator(`${F} [data-wirkung-text]`).inputValue(), '', `${name}: Wirkung bleibt nach Übernahme leer`);
  assert.equal(await page.locator(`${F} [name="dokuWirkung"]:checked`).count(), 0, `${name}: Richtung bleibt nach Übernahme leer`);

  // Wirkung ausfüllen → Hinweis verschwindet; Umfeldgespräch eintragen → getrennt gespeichert
  await page.locator(`${F} label.doku-chip`, { hasText: 'Besser' }).click();
  await page.locator(`${F} [data-wirkung-text]`).fill('Spitzgriff sicherer, Knöpfen gelingt');
  assert.equal(await page.locator(`${F} [data-doku-leer-hinweis]`).isVisible(), false, `${name}: Hinweis weg bei vollständigem Eintrag`);
  await page.locator(`${F} [data-umfeld]`).fill('Elterngespräch zur Hausaufgabensituation');
  await page.locator(`${F} [data-abschliessen]`).click();
  await page.locator(F).waitFor({ state: 'detached' });

  assert.equal(abschlussAnfragen.length, 1);
  assert.match(abschlussAnfragen[0].notiz, /^Leistung:/);
  assert.match(abschlussAnfragen[0].notiz, /Wirkung: besser — Spitzgriff sicherer/);
  assert.doesNotMatch(abschlussAnfragen[0].notiz, /Elterngespräch/);
  const nachAbschluss = await page.evaluate(() => /** @type {any} */ (window).__doku());
  assert.ok(nachAbschluss.some((z) => z.kategorie === 'absprache' && /Elterngespräch/.test(z.text)), `${name}: Umfeldgespräch als eigener Eintrag gespeichert`);
  ok(`${name}: Ergo-Abschluss mit Heilmittel-Vorschlag, leerer Wirkung, Übernahme ohne Wirkung und Umfeldgespräch`);

  // 3. Patientenakte → Korrektur erhält alte Fassung (D-20)
  await page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), PAT);
  await page.locator('.pd-tab[data-tab="notes"]').click();
  const host = page.locator('#pdDokuHost');
  await host.getByText('Greiftraining mit Therapieknete').waitFor();
  await host.locator('[data-doku="korrigieren"]').first().click();
  await page.locator(F).waitFor();
  await page.locator(`${F} [data-text]`).fill('Leistung: Greiftraining (korrigiert)\nWirkung: besser — deutlich weniger Schmerzen');
  await page.locator(`${F} [data-speichern]`).click();
  await page.locator(F).waitFor({ state: 'detached' });
  await host.getByText('Frühere Fassungen (1)').waitFor();
  ok(`${name}: Korrektur in der Akte erhält alte Fassung (Frühere Fassungen)`);

  assert.deepEqual(app.protokoll.seitenfehler, [], `${name}: Seitenfehler`);
  assert.deepEqual(beobachtung.fehler, [], `${name}: Konsole`);
  await app.kontext.close();
}

const laeufe = [
  { breite: 1280, theme: 'hell' },
  { breite: 1280, theme: 'dunkel' },
  { breite: 390, theme: 'hell' },
];
const rot = [];
try {
  for (const l of laeufe) await durchlauf(l).catch((e) => rot.push(`${l.breite}-${l.theme}: ${e.message}`));
} finally {
  await browser.close();
  await server.stop();
}
for (const r of rot) console.error(`FEHLER ${r}`);
console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
if (rot.length) process.exitCode = 1;
