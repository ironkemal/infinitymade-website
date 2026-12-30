/** Ergo, Scheibe E10, im echten Dashboard mit erfundenen Daten:
 *  Ergo-Gruppentermin (3 Personen) im Kalender über Schnellknopf/Kontextmenü öffnen, Abschlussfenster prüfen
 *  (keine Vorauswahl, V-55/D-32 Hinweis, gleicher Volltext gesperrt, Fremdname gesperrt, alte Praxis-Box UPDATE_NOETIG,
 *  erfolgreicher Abschluss) sowie Abrechnungs-Auswahlliste (3 Anwesende → 54209 + Betrag; 2 Anwesende → Parallel-Sperre).
 *  Aufruf: node tools/browser-probe/ergo-gruppe-probe.mjs (Port 8225) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { betraegeDerKassendatei } from '../../api-backend/billing/zuzahlung/verordnung-soll.js';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8225';
const UHR = '2026-11-20T11:30:00+01:00', HEUTE = '2026-11-20';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000010${String(n).padStart(2, '0')}`;
const GRUPPE_ID = '40000000-0000-4000-8000-000000001000';
const KIND_IDS = [
  '40000000-0000-4000-8000-000000001001',
  '40000000-0000-4000-8000-000000001002',
  '40000000-0000-4000-8000-000000001003',
];
const VO_OK = vo(1), VO_ZWEI = vo(2), VO_GRUPPE_EINZEL = vo(3), VO_GRUPPE_GRP = vo(4);

const MFB_GRP = {
  id: '30000000-0000-4000-8000-000000000199',
  title: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min',
  name: 'Motorisch-funktionelle Behandlung: Gruppenbehandlung (3-6 Patienten) 45 Min',
  code: 'MFB-G', gkv_position_nr: 'X4209', duration_minutes: 45, duration: 45, price: 20.75,
  is_group: true, group_capacity: 6, employee_services: [],
};
const dienste = [
  ...ERGO_GKV_KATALOG.map((e, i) => ({
    id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
    title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code,
    duration_minutes: e.duration, duration: e.duration, price: e.price,
    is_group: false, group_capacity: null, employee_services: [],
  })),
  MFB_GRP,
];

const termine = [
  {
    id: GRUPPE_ID, user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null,
    lead_id: null, service_id: MFB_GRP?.id, customer_name: 'Gruppe: MFB Gruppe',
    start_time: `${HEUTE}T09:00:00Z`, end_time: `${HEUTE}T09:45:00Z`,
    status: 'confirmed', is_group: true, group_capacity: 6, group_parent_id: null,
    hausbesuch: false, notes: null, created_at: '2026-10-01T08:00:00Z',
  },
  ...KIND_IDS.map((id, i) => ({
    id, user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null,
    lead_id: pat(i + 1), service_id: MFB_GRP?.id,
    start_time: `${HEUTE}T09:00:00Z`, end_time: `${HEUTE}T09:45:00Z`,
    status: 'confirmed', is_group: false, group_capacity: null, group_parent_id: GRUPPE_ID,
    hausbesuch: false, notes: null, created_at: '2026-10-01T08:00:00Z',
  })),
];

const rxBasis = (/** @type {string} */ id, /** @type {string} */ patientId, /** @type {any} */ mehr = {}) => ({
  id, patient_id: patientId, lead_id: patientId, therapie_bereich: 'ergo', status: 'completed',
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',
  heilmittel_position: '54102', heilmittel_items: null, diagnosegruppe: 'SB1', leitsymptomatik: '1000', icd10: 'M54.5',
  anzahl_einheiten: 4, frequenz: '1x wöchentlich', doppelbehandlung: false,
  behandlungsbeginn: '2027-01-11', gueltig_bis: null, ausstellungsdatum: '2027-01-04',
  entlassmanagement: false, entlassungsdatum: null, hinweise: null,
  doctor_lanr: '123456601', doctor_bsnr: '987654321', unterschrift_vorhanden: true,
  updated_at: '2027-01-04T08:00:00Z', created_at: '2027-01-04T08:00:00Z', ...mehr,
});

const verordnungen = [
  rxBasis(VO_OK, pat(1), { abrechnung_status: 'bereit' }),
  rxBasis(VO_ZWEI, pat(2), { abrechnung_status: 'bereit' }),
  rxBasis(VO_GRUPPE_EINZEL, pat(1), { status: 'in_therapy', abrechnung_status: null }),
  rxBasis(VO_GRUPPE_GRP, pat(3), { status: 'in_therapy', abrechnung_status: null, heilmittel: 'X4209 – MFB Gruppe', heilmittel_position: '54209' }),
];

const sitzungen = [
  ...Array.from({ length: 4 }, (_, i) => ({
    id: `60000000-0000-4000-8000-0000000010${String(i + 1).padStart(2, '0')}`,
    owner_id: OWNER, prescription_id: VO_OK, session_number: i + 1, heilmittel_index: 0,
    status: 'done', done_at: new Date(Date.UTC(2027, 0, 11 + 7 * i, 9)).toISOString(),
    gruppe_teilnehmer: 3, booking_id: null, created_at: '2027-01-04T08:00:00Z',
  })),
  ...Array.from({ length: 4 }, (_, i) => ({
    id: `60000000-0000-4000-8000-0000000020${String(i + 1).padStart(2, '0')}`,
    owner_id: OWNER, prescription_id: VO_ZWEI, session_number: i + 1, heilmittel_index: 0,
    status: 'done', done_at: new Date(Date.UTC(2027, 0, 11 + 7 * i, 9)).toISOString(),
    gruppe_teilnehmer: 2, booking_id: null, created_at: '2027-01-04T08:00:00Z',
  })),
  { id: '60000000-0000-4000-8000-000000003001', owner_id: OWNER, prescription_id: VO_GRUPPE_EINZEL, session_number: 1, heilmittel_index: 0, status: 'planned', done_at: null, gruppe_teilnehmer: null, booking_id: KIND_IDS[0], created_at: '2026-10-01T08:00:00Z' },
  { id: '60000000-0000-4000-8000-000000003002', owner_id: OWNER, prescription_id: VO_GRUPPE_EINZEL, session_number: 2, heilmittel_index: 0, status: 'planned', done_at: null, gruppe_teilnehmer: null, booking_id: KIND_IDS[1], created_at: '2026-10-01T08:00:00Z' },
  { id: '60000000-0000-4000-8000-000000003003', owner_id: OWNER, prescription_id: VO_GRUPPE_GRP, session_number: 1, heilmittel_index: 0, status: 'planned', done_at: null, gruppe_teilnehmer: null, booking_id: KIND_IDS[2], created_at: '2026-10-01T08:00:00Z' },
];

// Betrag & Position direkt aus dem Server-Code
const vollOk = {
  ...verordnungen[0], rezeptart: 'kassen', is_blanko: false, is_lhb_bvb: false, zuzahlung_befreit: false,
  hausbesuch: false, befreiungen: [], leads: { geburtsdatum: '1960-01-01' },
  prescription_sessions: sitzungen.filter((s) => s.prescription_id === VO_OK).map((s) => ({ ...s, bookings: null })),
};
const serverOk = betraegeDerKassendatei({ rx: vollOk, sector: 'ergotherapie', heute: '2027-02-01' });
assert.equal(serverOk.datei?.brutto, 83);
assert.equal(serverOk.datei?.zuzahlung, 23.32);
assert.deepEqual(serverOk.dateiPositionen, ['54209']);

const einschub = `
Object.assign(tabellen, ${JSON.stringify({
  prescriptions: verordnungen,
  prescription_sessions: sitzungen,
  bookings: termine,
  booking_leistungen: [],
  podologie_behandlungen: [],
  diagnosegruppen: [{ code: 'SB1', label: 'SB1', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 }],
})});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  const nackt = t.prescriptions.map((r) => {
    const l = leadVon(r.patient_id);
    return { owner_id: OWNER, user_id: OWNER, patient_name: l?.name || 'Patient', rezept_typ: 'standard', is_blanko: false, is_lhb_bvb: false, rezeptart: 'kassen',
      zuzahlung_befreit: false, hausbesuch: false, is_dringend: false, krankenkasse: l?.krankenkasse || 'AOK', krankenkasse_ik: '101575519', kostentraeger_ik: '101575519',
      versichertennummer: l?.versichertennummer || 'A123456780', doctor_name: 'Dr. med. Erfunden', leads: l, ...r };
  });
  const bk = t.bookings;
  t.prescription_sessions = t.prescription_sessions.map((s) => ({ ...s, bookings: bk.find((b) => b.id === s.booking_id) || null, prescriptions: nackt.find((r) => r.id === s.prescription_id) || null }));
  t.prescriptions = nackt.map((r) => ({ ...r, prescription_sessions: t.prescription_sessions.filter((s) => s.prescription_id === r.id) }));
  t.bookings = bk.map((b) => {
    const l = leadVon(b.lead_id);
    return { ...b, customer_name: b.customer_name || l?.name, customer_phone: l?.phone || null, leads: l, services: t.services.find((s) => s.id === b.service_id) || null, prescription_sessions: t.prescription_sessions.filter((s) => s.booking_id === b.id) };
  });
}
window.__e10 = true;
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e10 = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const bild = async (page, name) => { if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' }); };

async function lesbar(page, ort, name) {
  await ort.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await ruhe(page, 150);
  const r = await ort.evaluate((e) => {
    const zahl = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const hell = ([a, b, c]) => {
      const [x, y, z] = [a, b, c].map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * x + 0.7152 * y + 0.7222 * z;
    };
    const lagen = [];
    for (let p = e; p; p = p.parentElement) {
      const c = zahl(getComputedStyle(p).backgroundColor);
      if (c.length === 3 || c[3] > 0) lagen.push(c);
      if (c.length === 3 || c[3] === 1) break;
    }
    let grund = [255, 255, 255];
    for (const c of lagen.reverse()) {
      const a = c.length === 3 ? 1 : c[3];
      grund = grund.map((g, i) => g * (1 - a) + c[i] * a);
    }
    const [h1, h2] = [hell(zahl(getComputedStyle(e).color)), hell(grund)].sort((x, y) => y - x);
    return {
      ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      raus: e.getBoundingClientRect().right > document.documentElement.clientWidth + 1,
      kontrast: (h1 + 0.05) / (h2 + 0.05),
    };
  });
  assert.ok(r.ueber <= 1 && !r.raus, `${name}: seitlicher Überlauf ${JSON.stringify(r)}`);
  assert.ok(r.kontrast >= 4.5, `${name}: Kontrast ${r.kontrast.toFixed(2)}`);
}

async function seite({ breite, theme }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', breite, hoehe: 900, uhr: UHR, theme, fixtureAnpassen });
  app.page.setDefaultTimeout(20000);
  const zustand = { updateNoetig: false, gesendet: /** @type {any[]} */ ([]) };
  await app.page.route('**/api/**/zuzahlung/soll/**', (r) => {
    const id = new URL(r.request().url()).pathname.split('/').at(-1) || '';
    if (id === VO_ZWEI) {
      return r.fulfill({
        status: 422,
        json: {
          code: 'ERGO_PARALLEL_GESPERRT',
          error: 'Bei 2 Anwesenden liegt eine Parallelbehandlung vor. Parallelbehandlung hat eigene Voraussetzungen und ist noch nicht freigeschaltet.',
        },
      });
    }
    return r.fulfill({
      json: {
        ...serverOk, unbekannt: false, soll: 23.32, forderung: 23.32, brutto: 83,
        einheiten: 4, abzug: 0, guthaben: 0, prozent: 8.32, pauschale: 15, befreit: false, quelle: 'erbracht',
        nicht_abrechenbar: [],
      },
    });
  });
  await app.page.route('**/api/billing/positions', (r) => r.fulfill({
    json: { positions: ERGO_GKV_KATALOG.map((e) => ({ x: e.code, bezeichnung: e.title, preis: e.price })) },
  }));
  await app.page.route('**/api/booking/*/gruppe-abschliessen', async (r) => {
    const body = r.request().postDataJSON();
    zustand.gesendet.push(body);
    if (zustand.updateNoetig) {
      return r.fulfill({ status: 503, json: { code: 'UPDATE_NOETIG', error: 'Für den Gruppenabschluss ist zuerst das Praxis-Update nötig.' } });
    }
    return r.fulfill({ json: { anwesend: body.teilnehmer.filter((/** @type {any} */ t) => t.erschienen).length, verordnungen: [VO_GRUPPE_EINZEL], abgerechnet_abweichend: 0 } });
  });
  return Object.assign(app, {
    zustand,
    beobachtung: konsoleBeobachten(app.page, {
      erlaubt: [
        { muster: /status of 422/, grund: 'gewollter 422-Sperrfall bei 2 Anwesenden (Parallelbehandlung)' },
        { muster: /status of 503/, grund: 'gewollter 503-Fall alte Praxis-Box (UPDATE_NOETIG)' },
      ],
    }),
  });
}

async function zu(app, was) {
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`);
  assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`);
  await app.kontext.close();
}

async function ablauf({ breite, theme, name }) {
  const app = await seite({ breite, theme });
  const { page, zustand } = app;

  // 1. Kalender Tagesansicht: Ergo-Gruppe über Schnellknopf → Kontextmenü → Abschlussfenster
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);

  const block = page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Gruppenbehandlung' }).first();
  await block.waitFor();
  const trigger = block.locator('[data-cal-status-btn]');
  await trigger.waitFor();
  await trigger.click();
  await page.locator('.kal-kontextmenue').getByText('Gruppe abschließen').click();

  const overlay = page.locator('#ergoGruppeAbschlussOverlay');
  await overlay.waitFor({ state: 'visible' });
  await ruhe(page, 200);

  // Keine Vorauswahl
  const pressed = await overlay.locator('[data-eg-da][aria-pressed="true"]').count();
  assert.equal(pressed, 0, `${name}: keine Vorauswahl bei Erschienen`);

  // V-55/D-32 Hinweis sichtbar & lesbar
  const v55 = overlay.locator('[data-eg-hinweis]').filter({ hasText: /Zustimmung.*Einvernehmen.*Vermerk/ }).first();
  await v55.waitFor();
  await lesbar(page, v55, `${name}/V55-Hinweis`);
  await bild(page, `${name}-1-dialog`);

  // Speichern ohne Auswahl → Fehler
  await overlay.locator('[data-eg-speichern]').click();
  const fehlerEl = overlay.locator('[data-eg-fehler]');
  await fehlerEl.getByText(/Erschienen/).waitFor();
  await lesbar(page, fehlerEl, `${name}/Fehler-Auswahl`);

  // Alle 3 auf Ja + gemeinsames „Was gemacht“ übernehmen + gleicher Wirkungstext → Sperre
  for (let i = 0; i < 3; i++) await overlay.locator(`[data-eg-da="${i}"][data-wert="ja"]`).click();
  await overlay.locator('#egAlleWas').fill('Feinmotorik mit Knete');
  await overlay.locator('[data-eg-uebernehmen]').click();
  for (let i = 0; i < 3; i++) await overlay.locator(`[data-eg-wirkung="${i}"]`).fill('ruhige Mitarbeit');
  await overlay.locator('[data-eg-speichern]').click();
  await fehlerEl.getByText(/individuelle Wirkung/).waitFor();

  // Fremdnamen-Sperre prüfen (Nachname des 2. Teilnehmers in Notiz des 1.)
  const zweiterName = await overlay.locator('[data-eg-kind]').nth(1).locator('strong').innerText();
  const fremdNachname = zweiterName.includes(',') ? zweiterName.split(',')[0].trim() : zweiterName.trim().split(/\s+/).at(-1);
  await overlay.locator('[data-eg-wirkung="0"]').fill(`Hat gut mit ${fremdNachname} gearbeitet`);
  await overlay.locator('[data-eg-wirkung="1"]').fill('gute Konzentration');
  await overlay.locator('[data-eg-wirkung="2"]').fill('sicherer Griff');
  await overlay.locator('[data-eg-speichern]').click();
  await fehlerEl.getByText(/Nachname einer anderen/).waitFor();

  // Alte Praxis-Box (503 UPDATE_NOETIG): Maske bleibt offen & bedienbar
  await overlay.locator('[data-eg-wirkung="0"]').fill('eigenständig und ruhig');
  zustand.updateNoetig = true;
  await overlay.locator('[data-eg-speichern]').click();
  await fehlerEl.getByText(/Praxis-Update nötig/).waitFor();
  assert.equal(await overlay.isVisible(), true, `${name}: Maske bleibt bei UPDATE_NOETIG bedienbar`);

  // Erfolgreicher Abschluss
  zustand.updateNoetig = false;
  await overlay.locator('[data-eg-speichern]').click();
  await overlay.waitFor({ state: 'detached' });
  const letzter = zustand.gesendet.at(-1);
  assert.equal(letzter.teilnehmer.length, 3);
  assert.equal(letzter.teilnehmer.every((/** @type {any} */ t) => t.erschienen === true && t.notiz.includes('Leistung: Feinmotorik mit Knete')), true);
  ok(`${name}: Gruppenabschluss-Fenster (Auswahl, V-55, gleicher Text, Fremdname, Update-Hinweis, Speichern)`);

  // 2. Abrechnungs-Auswahlliste: 3 Anwesende (59,68 € Kassenanteil) & 2 Anwesende (Parallel-Sperre)
  await wechsle(page, 'abrechnung');
  await page.locator('[data-ab-goto="neu"]').first().click();
  const liste = page.locator('#abAuswahlContent');
  await liste.locator('.ab-gruppe-header').first().waitFor();
  await ruhe(page, 500);
  await liste.locator('.ab-gruppe-header').first().click();
  await ruhe(page, 300);
  const text = await liste.innerText();
  assert.match(text, /59,68/, `${name}: Kassenanteil für 3 Anwesende (54209)`);
  assert.match(text, /Parallelbehandlung/, `${name}: 2 Anwesende zeigen Parallel-Sperre`);
  const sperrText = liste.getByText(/Parallelbehandlung/).filter({ visible: true }).first();
  await lesbar(page, sperrText, `${name}/Abrechnung-Sperre`);
  await bild(page, `${name}-2-abrechnung`);
  ok(`${name}: Auswahlliste zeigt Gruppenbetrag (59,68 €) und Parallel-Sperre`);

  await zu(app, name);
}

const groessen = (process.env.PROBE_BREITEN || '1280,1280d,390,390d').split(',').map((b) => ({
  breite: parseInt(b, 10),
  theme: b.endsWith('d') ? 'dunkel' : 'hell',
}));
const auftraege = groessen.map((g) => () => ablauf({ ...g, name: `${g.breite}-${g.theme}` }).catch((e) => {
  throw new Error(`${g.breite}-${g.theme}: ${e.message}`);
}));
const rot = /** @type {string[]} */ ([]);
try {
  await Promise.all(Array.from({ length: 2 }, async () => {
    for (let a = auftraege.shift(); a; a = auftraege.shift()) await a().catch((e) => rot.push(e.message));
  }));
} finally {
  await browser.close();
  await server.stop();
}
for (const r of rot) console.error(`FEHLER ${r}`);
console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
if (rot.length) process.exitCode = 1;
