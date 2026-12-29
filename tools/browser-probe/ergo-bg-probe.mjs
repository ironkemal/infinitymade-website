/** Ergo, Scheibe E15b (BG / DGUV), im echten Dashboard mit erfundenen Daten:
 *  Beginnfrist 14/7 Tage (ersatzweise ab Ausstellung, Feld 8 fehlt), Gültigkeit 2 Monate,
 *  Langzeitverordnung (Kostenzusage + Pause > 4 Wochen), Rechnung ohne stillen § 125 Kassenpreis.
 *  Aufruf: node tools/browser-probe/ergo-bg-probe.mjs   (eigener Port 8195) */
import assert from 'node:assert/strict';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8195';
const UHR = '2026-12-05T10:15:00+01:00';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000015${String(n).padStart(2, '0')}`;
const VO = { dringend: vo(1), abgelaufen2m: vo(2), langzeit: vo(3), rechnung: vo(4) };
const PATIENT = { [VO.dringend]: pat(1), [VO.abgelaufen2m]: pat(2), [VO.langzeit]: pat(3), [VO.rechnung]: pat(4) };

const gkvDienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code, is_gkv: true,
  duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [],
}));
const eigenDienst = {
  id: '30000000-0000-4000-8000-000000000999',
  title: 'BG Einzelbehandlung (eigen)', name: 'BG Einzelbehandlung (eigen)', code: 'BG-E',
  gkv_position_nr: null, is_gkv: false, duration_minutes: 45, duration: 45, price: 65, employee_services: [],
};
const dienste = [...gkvDienste, eigenDienst];
const MFB = gkvDienste.find((d) => d.gkv_position_nr === 'X4102');

const termin = (/** @type {number} */ n, /** @type {string} */ lead, /** @type {string} */ tag, /** @type {string} */ svcId) => ({
  id: `40000000-0000-4000-8000-0000000015${String(n).padStart(2, '0')}`,
  user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null, lead_id: lead, service_id: svcId,
  start_time: `${tag}T09:00:00Z`, end_time: `${tag}T09:45:00Z`,
  status: 'completed', hausbesuch: false, notes: null, created_at: '2026-10-01T08:00:00Z',
});

const termine = [
  termin(1, PATIENT[VO.rechnung], '2026-11-10', MFB?.id || ''),
  termin(2, PATIENT[VO.rechnung], '2026-11-17', eigenDienst.id),
];

const sitzung = (/** @type {string} */ id, /** @type {number} */ nr, /** @type {string | null} */ tag, /** @type {string | null} */ bookingId = null) => ({
  id: `6${id.slice(1, -4)}${id.slice(-2)}${String(nr).padStart(2, '0')}`,
  owner_id: OWNER, prescription_id: id, session_number: nr, heilmittel_index: 0,
  status: tag ? 'done' : 'planned', done_at: tag ? `${tag}T09:00:00Z` : null,
  booking_id: bookingId, created_at: '2026-10-01T08:00:00Z',
});

const bgRx = (/** @type {string} */ id, /** @type {any} */ mehr = {}) => ({
  id, patient_id: PATIENT[id], lead_id: PATIENT[id], therapie_bereich: 'ergo', rezeptart: 'bg',
  status: 'in_therapy', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: null, heilmittel_items: null,
  diagnosegruppe: null, leitsymptomatik: null, icd10: null, anzahl_einheiten: 10, behandlungseinheiten: null,
  frequenz: '2x wöchentlich', doppelbehandlung: false, behandlungsbeginn: null, gueltig_bis: null,
  ausstellungsdatum: '2026-10-01', entlassmanagement: false, entlassungsdatum: null, hinweise: null,
  bg_traeger_name: 'BG Holz und Metall', bg_traeger_anschrift: 'Musterstr. 1\n12345 Musterstadt',
  bg_unfalltag: '2026-09-20', bg_aktenzeichen: 'AZ-BG-15', bg_kostenzusage_datum: null,
  bg_kostenzusage_zeichen: null, bg_einverstaendnis_am: '2026-10-01',
  updated_at: '2026-10-01T08:00:00Z', created_at: '2026-10-01T08:00:00Z', ...mehr,
});

const verordnungen = [
  bgRx(VO.dringend, { status: 'confirmed', ausstellungsdatum: '2026-11-20', is_dringend: true }),
  bgRx(VO.abgelaufen2m, { ausstellungsdatum: '2026-10-01', behandlungsbeginn: '2026-10-05' }),
  bgRx(VO.langzeit, { ausstellungsdatum: '2026-10-01', behandlungsbeginn: '2026-10-05', is_lhb_bvb: true, bg_kostenzusage_datum: null }),
  bgRx(VO.rechnung, { ausstellungsdatum: '2026-11-05', behandlungsbeginn: '2026-11-10', bg_kostenzusage_datum: '2026-11-04' }),
];

const zeilen = [
  sitzung(VO.abgelaufen2m, 1, '2026-10-05'),
  sitzung(VO.langzeit, 1, '2026-10-05'),
  sitzung(VO.langzeit, 2, '2026-11-03'),
  sitzung(VO.rechnung, 1, '2026-11-10', termine[0].id),
  sitzung(VO.rechnung, 2, '2026-11-17', termine[1].id),
];

const einschub = `
Object.assign(tabellen, ${JSON.stringify({ prescriptions: verordnungen, prescription_sessions: zeilen, bookings: termine, booking_leistungen: [], podologie_behandlungen: [] })});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  const nackt = t.prescriptions.map((r) => { const l = leadVon(r.patient_id); return { owner_id: OWNER, user_id: OWNER, patient_name: l.name, rezept_typ: 'standard', is_blanko: false, is_lhb_bvb: false, abrechnung_status: null, zuzahlung_befreit: false, hausbesuch: false, is_dringend: false, leads: l, ...r }; });
  const bk = t.bookings;
  t.prescription_sessions = t.prescription_sessions.map((s) => ({ ...s, bookings: bk.find((b) => b.id === s.booking_id) || null, prescriptions: nackt.find((r) => r.id === s.prescription_id) || null }));
  t.prescriptions = nackt.map((r) => ({ ...r, prescription_sessions: t.prescription_sessions.filter((s) => s.prescription_id === r.id) }));
  t.bookings = bk.map((b) => { const l = leadVon(b.lead_id); return { ...b, customer_name: l?.name, customer_phone: l?.phone, leads: l, services: t.services.find((s) => s.id === b.service_id) || null, prescription_sessions: t.prescription_sessions.filter((s) => s.booking_id === b.id) }; });
}
window.__e15b = true;
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e15b = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };

try {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', breite: 1280, hoehe: 900, theme: 'hell', uhr: UHR, fixtureAnpassen });
  const { page } = app;
  const beobachtung = konsoleBeobachten(page);
  page.setDefaultTimeout(20000);

  const detail = page.locator('#vordDetailContent');
  let offen = false;
  const oeffne = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    if (offen) { await page.locator('#vordDetailClose').click(); await ruhe(page, 300); }
    offen = true;
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await detail.locator('#rzMaskeWrap').waitFor();
    await ruhe(page, 400);
  };

  await oeffne(VO.dringend);
  await detail.getByText(/7 Tage, dringend/).filter({ visible: true }).first().waitFor();
  await detail.getByText(/Feld 8/).filter({ visible: true }).first().waitFor();
  ok('BG dringend: 7-Tage-Beginnfrist mit Hinweis auf fehlendes Feld 8 sichtbar');

  await oeffne(VO.abgelaufen2m);
  await detail.getByText(/01\.12\.2026.*2 Monate/i).filter({ visible: true }).first().waitFor();
  ok('BG Regelverordnung: 2-Monats-Gültigkeit abgelaufen sichtbar');

  await oeffne(VO.langzeit);
  await detail.getByText(/schriftliche Kostenzusage/).filter({ visible: true }).first().waitFor();
  await detail.getByText(/29 Tage unterbrochen.*4 Wochen/).filter({ visible: true }).first().waitFor();
  ok('BG Langzeitverordnung: Kostenzusage-Warnung und Pause > 4 Wochen (29 Tage) sichtbar');

  await wechsle(page, 'rechnungen');
  await page.locator('#invNewBtn').click();
  await page.locator('#invPatientSelect').selectOption(PATIENT[VO.rechnung]);
  await ruhe(page, 500);
  const vordText = await page.locator('#invVordList').innerText();
  assert.match(vordText, /65,00/);
  assert.doesNotMatch(vordText, /59,27/);
  ok('BG Rechnung: kein stiller § 125 Kassenpreis übernommen, eigener Preis bleibt sichtbar');

  assert.deepEqual(app.protokoll.seitenfehler, [], 'Seitenfehler');
  assert.deepEqual(beobachtung.fehler, [], 'Konsole');
  await app.kontext.close();
  console.log(`\nE15b-Browserprobe bestanden (${anzahl} Prüfungen).`);
} finally {
  await browser.close();
  await server.stop();
}
