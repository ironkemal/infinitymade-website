/**
 * Ergo, Scheibe E9b Teil 1, im echten Dashboard mit erfundenen Daten:
 *   1. SB1 Grün (128 ZI): Ampel-Balken mit Zahl + Wort, feste § 125a-Heilmittelwahl, verwendetes Heilmittel gesperrt, „Behandlung beenden“ mit Hinweis „Arzt informieren“
 *   2. SB1 Gelb (129 ZI): Hinweis, dass die Kasse informieren kann
 *   3. SB1 Rot (177 ZI): 9 %-Hinweis ohne Betrag; PS3 Rot (201 ZI)
 *   4. LHB/BVB Blanko: Ampel gilt nicht (kein Balken)
 *   5. Echtes Abschlussfenster (schliesseSitzungAb): 15-Min-Knöpfe (nichts vorausgefüllt), V/N Vorgabe an, Live-Summe, Sperre < 30 und > 180 Min, Sperre 3. Beratung, erfolgreicher Abschluss mit leistungen
 *
 * Aufruf: node tools/browser-probe/ergo-blanko-behandlung-probe.mjs
 *   (eigener Port 8220, PROBE_BILD=<Ordner> legt Screenshots ab, PROBE_BREITEN=1280,1280d,390,390d)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8220';
const UHR = '2026-03-10T10:15:00+01:00';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000092${String(n).padStart(2, '0')}`;
const VO = { sb1Gruen: vo(1), sb1Gelb: vo(2), sb1Rot: vo(3), ps3Rot: vo(4), lhb: vo(5) };
const PATIENT = {
  [VO.sb1Gruen]: pat(1),
  [VO.sb1Gelb]: pat(2),
  [VO.sb1Rot]: pat(3),
  [VO.ps3Rot]: pat(4),
  [VO.lhb]: pat(5),
};
const BOOKING_ID = '60000000-0000-4000-8000-000000009201';

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code,
  duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [],
}));

const rx = (/** @type {string} */ id, /** @type {any} */ mehr = {}) => ({
  id, patient_id: PATIENT[id], lead_id: PATIENT[id], therapie_bereich: 'ergo', status: 'in_therapy',
  rezept_typ: 'blanko', is_blanko: true, is_lhb_bvb: false, rezeptart: 'kassen',
  heilmittel: 'BLANKOVERORDNUNG', heilmittel_position: null,
  heilmittel_items: [
    { code: '54142', bezeichnung: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' },
    { code: '54147', bezeichnung: 'Motorisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)' },
  ],
  diagnosegruppe: 'SB1', leitsymptomatik: '1000', icd10: 'M15.0',
  anzahl_einheiten: null, behandlungseinheiten: null, frequenz: null, doppelbehandlung: false,
  behandlungsbeginn: '2026-03-04', gueltig_bis: '2026-06-22', ausstellungsdatum: '2026-03-02',
  entlassmanagement: false, entlassungsdatum: null, hinweise: null,
  doctor_lanr: '123456601', doctor_bsnr: '987654321',
  updated_at: '2026-03-02T08:00:00Z', created_at: '2026-03-02T08:00:00Z', ...mehr,
});

const verordnungen = [
  rx(VO.sb1Gruen),
  rx(VO.sb1Gelb),
  rx(VO.sb1Rot),
  rx(VO.ps3Rot, {
    diagnosegruppe: 'PS3', icd10: 'F32.1',
    heilmittel_items: [{ code: '54145', bezeichnung: 'Psychisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' }],
  }),
  rx(VO.lhb, { diagnosegruppe: 'PS4', icd10: 'F00.1', is_lhb_bvb: true }),
];

// Sitzungen mit Leistungen für die Grenzfälle + 2 bereits erbrachte Beratungstermine auf VO.sb1Gruen
const sitzungen = [
  // SB1 Grün: 120 ZI MFB + 4 ZI Beratung + 4 ZI Beratung = 128 ZI (2 Beratungstermine bereits erbracht!)
  { id: '70000000-0000-4000-8000-000000009201', prescription_id: VO.sb1Gruen, booking_id: '60000000-0000-4000-8000-000000009211', session_number: 1, status: 'done', done_at: '2026-03-04T09:00:00Z', heilmittel_index: 0, leistungen: [{ heilmittel_index: 0, intervalle: 120, vor_nachbereitung: false }] },
  { id: '70000000-0000-4000-8000-000000009202', prescription_id: VO.sb1Gruen, booking_id: '60000000-0000-4000-8000-000000009212', session_number: 2, status: 'done', done_at: '2026-03-06T09:00:00Z', heilmittel_index: 1, leistungen: [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: false }] },
  { id: '70000000-0000-4000-8000-000000009203', prescription_id: VO.sb1Gruen, booking_id: '60000000-0000-4000-8000-000000009213', session_number: 3, status: 'done', done_at: '2026-03-08T09:00:00Z', heilmittel_index: 1, leistungen: [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: false }] },
  // Offener Termin heute für Abschlussfenster-Test
  { id: '70000000-0000-4000-8000-000000009204', prescription_id: VO.sb1Gruen, booking_id: BOOKING_ID, session_number: 4, status: 'planned', done_at: null, heilmittel_index: 0, leistungen: null },
  // SB1 Gelb: 129 ZI
  { id: '70000000-0000-4000-8000-000000009205', prescription_id: VO.sb1Gelb, booking_id: null, session_number: 1, status: 'done', done_at: '2026-03-05T09:00:00Z', heilmittel_index: 0, leistungen: [{ heilmittel_index: 0, intervalle: 128, vor_nachbereitung: true }] },
  // SB1 Rot: 177 ZI
  { id: '70000000-0000-4000-8000-000000009206', prescription_id: VO.sb1Rot, booking_id: null, session_number: 1, status: 'done', done_at: '2026-03-05T09:00:00Z', heilmittel_index: 0, leistungen: [{ heilmittel_index: 0, intervalle: 176, vor_nachbereitung: true }] },
  // PS3 Rot: 201 ZI
  { id: '70000000-0000-4000-8000-000000009207', prescription_id: VO.ps3Rot, booking_id: null, session_number: 1, status: 'done', done_at: '2026-03-05T09:00:00Z', heilmittel_index: 0, leistungen: [{ heilmittel_index: 0, intervalle: 200, vor_nachbereitung: true }] },
  // LHB/BVB: 220 ZI (Ampel gilt nicht!)
  { id: '70000000-0000-4000-8000-000000009208', prescription_id: VO.lhb, booking_id: null, session_number: 1, status: 'done', done_at: '2026-03-05T09:00:00Z', heilmittel_index: 0, leistungen: [{ heilmittel_index: 0, intervalle: 220, vor_nachbereitung: false }] },
];

const diagnosegruppen = [
  { code: 'SB1', label: 'Erkrankungen der Wirbelsäule, Gelenke und Extremitäten', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 },
  { code: 'PS3', label: 'Wahnhafte und affektive Störungen', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 20, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 2 },
  { code: 'PS4', label: 'Dementielle Syndrome', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 3 },
];

const einschub = `
Object.assign(tabellen, ${JSON.stringify({ prescriptions: verordnungen, prescription_sessions: sitzungen, bookings: [], booking_leistungen: [], podologie_behandlungen: [], diagnosegruppen })});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || t.leads[0]);
  t.prescriptions = t.prescriptions.map((r) => {
    const l = leadVon(r.patient_id);
    const rxSitz = t.prescription_sessions.filter((s) => s.prescription_id === r.id);
    return {
      owner_id: OWNER, user_id: OWNER, patient_name: l.name, abrechnung_status: null,
      zuzahlung_befreit: false, hausbesuch: false, is_dringend: false,
      krankenkasse: l.krankenkasse, krankenkasse_ik: '101575519', kostentraeger_ik: '101575519',
      versichertennummer: l.versichertennummer, doctor_name: 'Dr. med. Erfunden',
      leads: l, prescription_sessions: rxSitz, ...r,
    };
  });
  const sb1Rx = t.prescriptions.find((r) => r.id === ${JSON.stringify(VO.sb1Gruen)});
  const lead1 = leadVon(sb1Rx.patient_id);
  const termin = {
    id: ${JSON.stringify(BOOKING_ID)},
    owner_id: OWNER, user_id: OWNER, business_id: t.businesses[0]?.id || null,
    service_id: t.services[0]?.id || null, lead_id: lead1.id,
    start_time: '2026-03-10T09:00:00+01:00', end_time: '2026-03-10T10:00:00+01:00',
    customer_name: lead1.name, customer_phone: lead1.phone || '',
    status: 'confirmed', hausbesuch: false, is_group: false, group_parent_id: null,
    services: { title: t.services[0]?.title || 'Ergotherapie', code: 'MFB', color: '#2F6B4A', is_internal: false },
    prescription_sessions: [{ id: '70000000-0000-4000-8000-000000009204', session_number: 4, heilmittel_index: 0, status: 'planned', prescriptions: clone(sb1Rx) }],
  };
  t.bookings = [termin];
}
window.__e9b1Requests = [];
const _origFetch = window.fetch;
window.fetch = async (input, init = {}) => {
  const url = typeof input === 'string' ? input : (input?.url || '');
  if (url.endsWith('/analyse')) return new Response(JSON.stringify({ moeglich: true, gesetzt: false, grund: null, hinweis: null, position: '54003' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (url.includes('/sitzung-abschliessen') || /\\/rezept\\//.test(url)) {
    const body = init.body ? JSON.parse(String(init.body)) : null;
    window.__e9b1Requests.push({ url, method: init.method || 'GET', body });
    if (url.includes('/sitzung-abschliessen')) {
      return new Response(JSON.stringify({ prescriptionIds: [${JSON.stringify(VO.sb1Gruen)}] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response(JSON.stringify({ success: true, prescription_id: ${JSON.stringify(VO.sb1Gruen)}, updated_at: '2026-03-10T09:30:00Z' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }
  return _origFetch(input, init);
};
window.__sb = createClient;
window.__e9b1Stand = [];
window.__rsAntwort = ({ tabelle, roh, schreib, daten }) => {
  if (tabelle !== 'prescriptions' || schreib !== 'update' || !Object.hasOwn(daten || {}, 'status')) return undefined;
  window.__e9b1Stand.push(clone(daten));
  return { data: [{ id: roh.find((r) => r.startsWith('id.eq.'))?.split('.eq.')[1] }], error: null };
};
window.__e9b1 = true;
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e9b1 = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

if (process.env.PROBE_BILD) mkdirSync(process.env.PROBE_BILD, { recursive: true });

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const bild = async (page, name) => {
  if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' });
};

/** Kein seitlicher Überlauf, Textkontrast mindestens 4,5:1. */
async function lesbar(page, ort, name) {
  await ort.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await ruhe(page, 180);
  const r = await ort.evaluate((e) => {
    const zahl = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const hell = ([a, b, c]) => {
      const [x, y, z] = [a, b, c].map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; });
      return 0.2126 * x + 0.7152 * y + 0.0722 * z;
    };
    const lagen = [];
    for (let p = e; p; p = p.parentElement) {
      const c = zahl(getComputedStyle(p).backgroundColor);
      if (c.length === 3 || c[3] > 0) lagen.push(c);
      if (c.length === 3 || c[3] === 1) break;
    }
    let grund = [255, 255, 255];
    for (const c of lagen.reverse()) { const a = c.length === 3 ? 1 : c[3]; grund = grund.map((g, i) => g * (1 - a) + c[i] * a); }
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

async function lauf({ breite, theme, name }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', breite, hoehe: 900, theme, uhr: UHR, fixtureAnpassen });
  const { page } = app;
  const beobachtung = konsoleBeobachten(page);
  page.setDefaultTimeout(20000);

  const detail = page.locator('#vordDetailContent');
  let offen = false;
  const oeffne = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    if (offen) {
      for (const knopf of breite < 700 ? ['.topbar .px-back-btn', '.topbar .px-back-btn'] : ['#vordDetailClose']) {
        if (await page.locator(knopf).isVisible().catch(() => false)) {
          await page.locator(knopf).click();
          await ruhe(page, 250);
        }
      }
    }
    offen = true;
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await detail.locator('#rzMaskeWrap').waitFor();
    await ruhe(page, 400);
  };

  // 1. SB1 Grün (128 ZI) + Heilmittel-Wahl + „Behandlung beenden“
  await oeffne(VO.sb1Gruen);
  const ampelGruen = detail.locator('[data-blanko-ampel]');
  await ampelGruen.waitFor();
  assert.match(await ampelGruen.innerText(), /Grün/);
  assert.match(await ampelGruen.innerText(), /128 ZI/);
  await lesbar(page, ampelGruen.locator('.blanko-ampel-badge'), `${name}/sb1-gruen-badge`);
  await lesbar(page, ampelGruen.locator('.blanko-ampel-zahl'), `${name}/sb1-gruen-zahl`);

  const hmWahl = detail.locator('[data-blanko-hm-wahl]');
  await hmWahl.waitFor();
  assert.equal(await hmWahl.locator('[data-blanko-hm-code="54142"]').isDisabled(), true, `${name}: verwendetes 54142 muss gesperrt sein`);
  assert.equal(await hmWahl.locator('[data-blanko-hm-code="54145"]').count(), 0, `${name}: PFB darf bei SB1 nicht angeboten werden`);
  await hmWahl.locator('[data-blanko-hm-code="54341"]').check();
  await hmWahl.locator('[data-blanko-hm-speichern]').click();
  await ruhe(page, 300);
  const patchReq = await page.evaluate(() => window.__e9b1Requests.find((r) => r.url.endsWith('/blanko-heilmittel')));
  assert.ok(patchReq, `${name}: Heilmittelauswahl nicht gesendet`);
  assert.deepEqual(patchReq.body.heilmittel_items.map((i) => i.code), ['54142', '54147', '54341']);
  await lesbar(page, hmWahl.locator('.blanko-hm-chip').first(), `${name}/sb1-hm-chip`);
  await bild(page, `${name}-1-sb1-gruen`);
  ok(`${name}: SB1 Grün (128 ZI) + Heilmittelwahl gespeichert`);

  // 2. SB1 Gelb (129 ZI)
  await oeffne(VO.sb1Gelb);
  const ampelGelb = detail.locator('[data-blanko-ampel]');
  await ampelGelb.waitFor();
  assert.match(await ampelGelb.innerText(), /Gelb/);
  assert.match(await ampelGelb.innerText(), /129 ZI/);
  assert.match(await ampelGelb.innerText(), /Krankenkasse.*informier/i);
  await lesbar(page, ampelGelb.locator('.blanko-ampel-hinweis'), `${name}/sb1-gelb-hinweis`);
  ok(`${name}: SB1 Gelb (129 ZI)`);

  // 3. SB1 Rot (177 ZI) + PS3 Rot (201 ZI)
  await oeffne(VO.sb1Rot);
  const ampelRot = detail.locator('[data-blanko-ampel]');
  await ampelRot.waitFor();
  assert.match(await ampelRot.innerText(), /Rot/);
  assert.match(await ampelRot.innerText(), /177 ZI/);
  assert.match(await ampelRot.innerText(), /9\s*%/);
  assert.doesNotMatch(await ampelRot.innerText(), /€|EUR/);
  await lesbar(page, ampelRot.locator('.blanko-ampel-hinweis'), `${name}/sb1-rot-hinweis`);
  await bild(page, `${name}-2-sb1-rot`);

  await oeffne(VO.ps3Rot);
  const ps3Ampel = detail.locator('[data-blanko-ampel]');
  await ps3Ampel.waitFor();
  assert.match(await ps3Ampel.innerText(), /Rot/);
  assert.match(await ps3Ampel.innerText(), /201 ZI/);
  ok(`${name}: SB1 Rot (177 ZI) & PS3 Rot (201 ZI)`);

  // 4. LHB/BVB: Ampel gilt nicht
  await oeffne(VO.lhb);
  const lhbHinweis = detail.locator('[data-blanko-ampel-lhb]');
  await lhbHinweis.waitFor();
  assert.match(await lhbHinweis.innerText(), /LHB\/BVB.*Ampel gilt nicht/i);
  assert.equal(await detail.locator('[data-blanko-ampel]').count(), 0);
  await lesbar(page, lhbHinweis, `${name}/lhb-hinweis`);
  ok(`${name}: LHB/BVB Ampel ausgenommen`);

  // Beenden fragt nach und schreibt erst nach der Bestätigung
  await detail.locator('[data-blanko-beenden]').click();
  const frage = page.locator('#confirmModal');
  await frage.getByRole('button', { name: 'Behandlung beenden' }).waitFor();
  await frage.getByRole('button', { name: 'Zurück' }).click();
  await detail.locator('[data-blanko-beenden]').click();
  await frage.getByRole('button', { name: 'Behandlung beenden' }).click();
  await frage.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__e9b1Stand.length > 0);
  assert.deepEqual(await page.evaluate(() => window.__e9b1Stand), [{ status: 'completed', abrechnung_status: 'bereit' }], `${name}: Beenden schreibt genau einmal`);
  ok(`${name}: Behandlung beenden mit Rückfrage`);

  // 5. Echtes Abschlussfenster (schliesseSitzungAb über Termin-Abschluss)
  await page.evaluate(async (bookingId) => {
    const mod = await import('/module/behandlungsdoku.js?v=20261230of5');
    const { data: b } = await window.__sb().from('bookings').select('*').eq('id', bookingId).maybeSingle();
    window.__e9b1AbschlussPromise = mod.schliesseSitzungAb({
      supabase: window.__sb(),
      getOwnerId: () => '10000000-0000-4000-8000-000000000001',
      userId: () => '10000000-0000-4000-8000-000000000001',
      getBusinessId: () => null,
      showToast: () => {},
      frage: () => Promise.resolve(true),
      frageGrund: () => Promise.resolve(null),
      darf: () => true,
      sektor: () => 'ergotherapie',
    }, { booking: b, apiBase: '/api', findeLead: async () => b.lead_id });
  }, BOOKING_ID);

  const fenster = page.locator('#dokuFenster');
  await fenster.locator('[data-blanko-abschluss]').waitFor();
  const summe = fenster.locator('[data-blanko-summe]');
  assert.equal(await summe.innerText(), '0 Minuten', `${name}: nichts darf vorausgefüllt sein`);
  assert.equal(await fenster.locator('[data-blanko-vn]').isChecked(), true, `${name}: V/N Vorgabe muss an sein`);

  const analyse = fenster.locator('[data-analyse]');
  assert.equal(await analyse.isChecked(), false, `${name}: Analyse darf nicht vorab angehakt sein`);
  await analyse.check();
  await lesbar(page, fenster.locator('[data-analyse-block] label'), `${name}/abschluss-analyse`);

  // Unter 30 Min (15 Min) → Sperre mit Klartext
  await fenster.locator('[data-blanko-min="15"][data-hm-idx="0"]').click();
  await fenster.locator('[data-abschliessen]').click();
  assert.match(await fenster.locator('[data-fehler]').innerText(), /30 Minuten/);

  // 3. Beratung (idx 1) → Sperre mit Klartext (2 bereits erbracht)
  await fenster.locator('[data-blanko-min="15"][data-hm-idx="0"]').click(); // zurück auf 0
  await fenster.locator('[data-blanko-min="30"][data-hm-idx="1"]').click();
  await fenster.locator('[data-abschliessen]').click();
  assert.match(await fenster.locator('[data-fehler]').innerText(), /zwei/i);

  // Über 180 Min (120 + 75 = 195 Min) → Sperre mit Klartext
  await fenster.locator('[data-blanko-min="120"][data-hm-idx="0"]').click();
  await fenster.locator('[data-blanko-min="75"][data-hm-idx="1"]').click();
  await fenster.locator('[data-abschliessen]').click();
  assert.match(await fenster.locator('[data-fehler]').innerText(), /180 Minuten/);

  // Gültig: 60 Min MFB + V/N → Live-Summe + erfolgreicher POST
  await fenster.locator('[data-blanko-min="75"][data-hm-idx="1"]').click(); // Beratung auf 0
  await fenster.locator('[data-blanko-min="60"][data-hm-idx="0"]').click();
  assert.equal(await summe.innerText(), '60 Minuten + 15 Minuten Vor- und Nachbereitung');
  await lesbar(page, summe, `${name}/abschluss-summe`);
  await lesbar(page, fenster.locator('[data-blanko-min="60"][data-hm-idx="0"]'), `${name}/abschluss-min-aktiv`);
  await bild(page, `${name}-3-abschluss-60min`);

  await fenster.locator('[data-abschliessen]').click();
  await fenster.waitFor({ state: 'detached' });
  const abschlussReq = await page.evaluate(() => window.__e9b1Requests.find((r) => r.url.includes('/sitzung-abschliessen')));
  assert.ok(abschlussReq, `${name}: POST /sitzung-abschliessen nicht gesendet`);
  assert.equal(abschlussReq.body.analyse, true, `${name}: Analyse muss mitgehen`);
  assert.deepEqual(abschlussReq.body.leistungen, [{ heilmittel_index: 0, intervalle: 4, vor_nachbereitung: true }]);
  ok(`${name}: Abschlussfenster (0/15/195/3. Beratung gesperrt, 60 Min + V/N erfolgreich)`);

  assert.deepEqual(app.protokoll.seitenfehler, [], `${name}: Seitenfehler`);
  assert.deepEqual(beobachtung.fehler, [], `${name}: Konsolenfehler`);
  await app.kontext.close();
}

const ALLE = [
  { breite: 1280, theme: 'hell',   name: '1280-hell' },
  { breite: 1280, theme: 'dunkel', name: '1280-dunkel' },
  { breite: 390,  theme: 'hell',   name: '390-hell' },
  { breite: 390,  theme: 'dunkel', name: '390-dunkel' },
];
const auswahl = (process.env.PROBE_BREITEN || '').split(',').map(s => s.trim()).filter(Boolean);
const laeufe = auswahl.length
  ? ALLE.filter(a => auswahl.includes(String(a.breite) + (a.theme === 'dunkel' ? 'd' : '')))
  : ALLE;

try {
  for (const l of laeufe) await lauf(l);
  console.log(`\nPASS  ${anzahl} Prüfungen (Ergo E9b Teil 1 Blanko-Behandlung, Port ${process.env.REDESIGN_PORT})`);
} finally {
  await browser.close();
  await server.stop();
}
