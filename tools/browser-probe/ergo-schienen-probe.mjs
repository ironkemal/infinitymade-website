/**
 * Ergo, Scheibe E7 (temporäre Schienen), im echten Dashboard mit erfundenen Daten:
 * - Eingabe je Schiene in der Verordnung (Betrag frei, 31 Min = 3 × 15 Min, Speichern)
 * - Kostenvoranschlag ab 400,01 € (Status, ±10-%-Prüfung, 54406-Sperre mit Frist)
 * - Sperre ohne MFB/SPB (HLT 54104) und GoBD-Sperre nach Abrechnung
 * - Eingabe am Termin der Anpassung (#bkActionModal)
 * - Abrechnungsauswahl: 54405 (180,00 €) mit Kassenanteil 703,40 € wählbar; 54406 gesperrt
 *
 * Aufruf: node tools/browser-probe/ergo-schienen-probe.mjs
 * (Port 8206, PROBE_BILD=<Ordner> legt Bilder ab, PROBE_BREITEN=1280,1280d,390,390d)
 */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { betraegeDerKassendatei } from '../../api-backend/billing/zuzahlung/verordnung-soll.js';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8206';
const UHR = '2026-10-20T10:15:00+02:00', HEUTE = '2026-10-20';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000007${String(n).padStart(2, '0')}`;
const VO = { schiene: vo(1), kva: vo(2), hlt: vo(3), fest: vo(4) };
const PATIENT = { [VO.schiene]: pat(1), [VO.kva]: pat(2), [VO.hlt]: pat(3), [VO.fest]: pat(4) };

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({
  id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`,
  title: e.title, name: e.title, code: e.kuerzel, gkv_position_nr: e.code,
  duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [],
}));
const MFB = dienste.find((d) => d.gkv_position_nr === 'X4102');

const tage10 = Array.from({ length: 10 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 9, 1 + i * 2));
  return d.toISOString().slice(0, 10);
});

const termine = [{
  id: '40000000-0000-4000-8000-000000000701',
  user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null,
  lead_id: PATIENT[VO.schiene], service_id: MFB?.id,
  start_time: `${HEUTE}T09:00:00Z`, end_time: `${HEUTE}T09:45:00Z`,
  status: 'confirmed', hausbesuch: false, notes: null, created_at: '2026-10-01T08:00:00Z',
}];

/** @param {string} id @param {string[]} tage @param {string | null} [bookingId] */
const sitzungen = (id, tage, bookingId = null) => Array.from({ length: 10 }, (_, i) => ({
  id: `6${id.slice(1, -4)}${id.slice(-2)}${String(i + 1).padStart(2, '0')}`,
  owner_id: OWNER, prescription_id: id, session_number: i + 1, heilmittel_index: 0,
  status: tage[i] ? 'done' : 'planned',
  done_at: tage[i] ? `${tage[i]}T09:00:00Z` : null,
  booking_id: i === 0 ? bookingId : null,
  created_at: '2026-10-01T08:00:00Z',
}));

const rx = (/** @type {string} */ id, /** @type {any} */ mehr = {}) => ({
  id, patient_id: PATIENT[id], lead_id: PATIENT[id], therapie_bereich: 'ergo', status: 'in_therapy',
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)',
  heilmittel_position: '54102', heilmittel_items: null, diagnosegruppe: 'SB1', leitsymptomatik: 'a',
  icd10: 'M18.1', anzahl_einheiten: 10, behandlungseinheiten: null, frequenz: '2x wöchentlich',
  doppelbehandlung: false, behandlungsbeginn: '2026-10-01', gueltig_bis: null,
  ausstellungsdatum: '2026-09-28', entlassmanagement: false, entlassungsdatum: null, hinweise: null,
  unterschrift_vorhanden: true, doctor_lanr: '123456601', doctor_bsnr: '987654321',
  schienen: [], updated_at: '2026-10-01T08:00:00Z', created_at: '2026-10-01T08:00:00Z', ...mehr,
});

const verordnungen = [
  rx(VO.schiene, {
    abrechnung_status: 'bereit',
    schienen: [{ art: 'lagerung', koerperteil: 'Handgelenk', seite: 'rechts', material: 'Thermoplast', minuten: 30, betrag_cent: 18000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
  }),
  rx(VO.kva, {
    abrechnung_status: 'bereit',
    schienen: [{
      art: 'funktion', koerperteil: 'Unterarm', seite: 'links', material: 'Orfit', minuten: 60,
      betrag_cent: 45000, abgegeben_am: '2026-10-19', vorgang: 'neu',
      kva: { art_lokalisation: 'Funktionsschiene Unterarm links', material: 'Orfit', minuten: 60, betrag_cent: 45000, status: 'genehmigt', genehmigt_am: '2026-10-10', genehmigung_nummer: 'GEN-77' },
    }],
  }),
  rx(VO.hlt, {
    heilmittel: 'X4104 – Hirnleistungstraining / neuropsychologisch orientierte Behandlung',
    heilmittel_position: '54104', diagnosegruppe: 'EN1', icd10: 'G35.0', schienen: [],
  }),
  rx(VO.fest, {
    status: 'billed', belegnummer: '101-1',
    schienen: [{ art: 'lagerung', koerperteil: 'Hand', seite: 'links', material: 'Thermoplast', minuten: 30, betrag_cent: 15000, abgegeben_am: '2026-10-05', vorgang: 'neu' }],
  }),
];

const zeilen = [
  ...sitzungen(VO.schiene, tage10, termine[0].id),
  ...sitzungen(VO.kva, tage10),
  ...sitzungen(VO.hlt, tage10.slice(0, 3)),
  ...sitzungen(VO.fest, tage10),
];

/** Antwort von GET /zuzahlung/soll/:id aus dem echten Server-Code. @param {string} id */
function sollVomServer(id) {
  const voll = {
    ...verordnungen.find((r) => r.id === id),
    rezeptart: 'kassen', is_blanko: false, is_lhb_bvb: false, zuzahlung_befreit: false,
    hausbesuch: false, befreiungen: [], leads: { geburtsdatum: '1960-01-01' },
    prescription_sessions: zeilen.filter((z) => z.prescription_id === id).map((z) => ({ ...z, bookings: null })),
  };
  const b = betraegeDerKassendatei({ rx: voll, sector: 'ergotherapie', heute: HEUTE });
  return {
    ...b, unbekannt: false, soll: b.datei?.zuzahlung ?? 0, forderung: b.datei?.zuzahlung ?? 0,
    brutto: b.datei?.brutto ?? 0, einheiten: 10, abzug: 0, guthaben: 0, prozent: 0, pauschale: 0,
    befreit: false, quelle: 'erbracht', nicht_abrechenbar: [],
  };
}

const soll = { [VO.schiene]: sollVomServer(VO.schiene), [VO.kva]: sollVomServer(VO.kva) };
assert.equal(soll[VO.schiene].datei?.brutto, 772.70, 'Server rechnet 10x54102 + 180,00 € Schiene');
assert.equal(soll[VO.schiene].datei?.zuzahlung, 69.30, 'Zuzahlung auf Schiene bleibt 0');
assert.equal(soll[VO.kva].datei, null, '54406 sperrt ganze Verordnung');
assert.match(soll[VO.kva].dateiGrund || '', /bestätigter Schlüssel/);

const einschub = `
Object.assign(tabellen, ${JSON.stringify({
  prescriptions: verordnungen,
  prescription_sessions: zeilen,
  bookings: termine,
  booking_leistungen: [],
  podologie_behandlungen: [],
  diagnosegruppen: [
    { code: 'SB1', label: 'SB1', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 },
    { code: 'EN1', label: 'EN1', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b', 'c'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 2 },
  ],
})});
for (const p of tabellen.profiles) Object.assign(p, { business_name: 'Praxis Test', street: 'Testweg', house_number: '1', plz: '53721', city: 'Siegburg', ik_number: '440000001' });
for (const l of tabellen.leads) l.versichertennummer ||= 'A123456780';
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  const nackt = t.prescriptions.map((r) => {
    const l = leadVon(r.patient_id);
    return {
      owner_id: OWNER, user_id: OWNER, patient_name: l.name, rezept_typ: 'standard', is_blanko: false,
      is_lhb_bvb: false, rezeptart: 'kassen', abrechnung_status: null, zuzahlung_befreit: false,
      hausbesuch: false, is_dringend: false, krankenkasse: l.krankenkasse, krankenkasse_ik: '101575519',
      kostentraeger_ik: '101575519', versichertennummer: l.versichertennummer, doctor_name: 'Dr. med. Erfunden',
      leads: l, ...r,
    };
  });
  const bk = t.bookings;
  t.prescription_sessions = t.prescription_sessions.map((s) => ({
    ...s,
    bookings: bk.find((b) => b.id === s.booking_id) || null,
    prescriptions: nackt.find((r) => r.id === s.prescription_id) || null,
  }));
  t.prescriptions = nackt.map((r) => ({
    ...r,
    prescription_sessions: t.prescription_sessions.filter((s) => s.prescription_id === r.id),
  }));
  t.bookings = bk.map((b) => {
    const l = leadVon(b.lead_id);
    return {
      ...b, customer_name: l?.name, customer_phone: l?.phone, leads: l,
      services: t.services.find((s) => s.id === b.service_id) || null,
      prescription_sessions: t.prescription_sessions.filter((s) => s.booking_id === b.id),
    };
  });
}
window.__e7 = true;
window.__schienenGespeichert = [];
window.__rsAntwort = ({ tabelle, roh, schreib, daten }) => {
  if (tabelle !== 'prescriptions' || schreib !== 'update' || !daten || !Object.hasOwn(daten, 'schienen')) return undefined;
  const id = roh.find((r) => r.startsWith('id.eq.'))?.split('.eq.')[1];
  const rx = tabellen.prescriptions.find((r) => r.id === id);
  if (rx && (rx.belegnummer || rx.status === 'billed')) {
    return { data: null, error: { code: 'P0001', message: 'Abgerechnete Verordnung ist festgeschrieben (GoBD, § 302 SGB V).' } };
  }
  if (rx) rx.schienen = clone(daten.schienen);
  window.__schienenGespeichert.push({ id, schienen: clone(daten.schienen) });
  return { data: rx ? [rx] : [], error: null };
};
`;

const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e7 = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const bild = async (page, name) => {
  if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' });
};

async function lesbar(page, ort, name) {
  await ort.evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await ruhe(page, 200);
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

async function seite({ erlaubt = [], ...o }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', hoehe: 900, uhr: UHR, fixtureAnpassen, ...o });
  app.page.setDefaultTimeout(20000);
  await app.page.route('**/api/**/zuzahlung/soll/**', (r) => {
    const id = new URL(r.request().url()).pathname.split('/').at(-1) || '';
    return r.fulfill({ json: soll[id] || { unbekannt: false, quelle: 'verordnet', einheiten: 10, brutto: 592.7, soll: 69.27, forderung: 69.27, prozent: 59.27, pauschale: 10, abzug: 0, guthaben: 0, befreit: false } });
  });
  await app.page.route('**/api/billing/positions', (r) => r.fulfill({ json: { positions: ERGO_GKV_KATALOG.map((e) => ({ x: e.code, bezeichnung: e.title, preis: e.price })) } }));
  return Object.assign(app, { beobachtung: konsoleBeobachten(app.page, { erlaubt }) });
}

async function zu(app, was) {
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`);
  assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`);
  await app.kontext.close();
}

async function verordnung({ breite, theme, name }) {
  const app = await seite({ breite, theme });
  const { page } = app;
  const detail = page.locator('#vordDetailContent');
  let offen = false;
  const oeffne = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    if (offen) for (const knopf of breite < 700 ? ['.topbar .px-back-btn', '.topbar .px-back-btn'] : ['#vordDetailClose']) { await page.locator(knopf).click(); await ruhe(page, 400); }
    offen = true;
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await detail.locator('#rzMaskeWrap').waitFor();
    await ruhe(page, 500);
  };

  // 1. MFB-Verordnung: Schiene erfassen, Betrag frei, 31 Min = 3 × 15 Min, Speichern, dann > 400,01 € KVA + ±10-%-Warnung
  await oeffne(VO.schiene);
  const kasten = detail.locator('[data-ergo-schienen]');
  await kasten.waitFor();
  await lesbar(page, kasten, `${name}/Schienen-Kasten`);
  assert.match(await kasten.innerText(), /Erstellen eines Kostenvoranschlages/);
  await bild(page, `${name}-1-verordnung-schiene`);

  await kasten.locator('[data-schiene-neu]').click();
  await ruhe(page, 200);
  const neuItem = kasten.locator('[data-schiene-item="1"]');
  assert.equal(await neuItem.locator('[data-sc-feld="betrag_cent"]').inputValue(), '', `${name}: Betrag nie vorausgefüllt`);
  await neuItem.locator('[data-sc-feld="minuten"]').fill('31');
  await neuItem.locator('[data-sc-feld="minuten"]').dispatchEvent('change');
  await ruhe(page, 200);
  assert.match(await neuItem.innerText(), /3 × 15 Min\./, `${name}: 31 Min = 3 × 15 Min`);
  await neuItem.locator('[data-sc-feld="betrag_cent"]').fill('550,01');
  await neuItem.locator('[data-sc-feld="betrag_cent"]').dispatchEvent('change');
  await ruhe(page, 200);
  const kvaBox = neuItem.locator('[data-schiene-kva]');
  await kvaBox.waitFor();
  assert.match(await kvaBox.innerText(), /Pos\. 54406/);
  assert.match(await kvaBox.innerText(), /bestätigter Schlüssel/);
  await kvaBox.locator('[data-sc-feld="kva.betrag_cent"]').fill('500,00');
  await kvaBox.locator('[data-sc-feld="kva.betrag_cent"]').dispatchEvent('change');
  await ruhe(page, 200);
  await neuItem.locator('[data-schiene-abw]').waitFor();
  assert.match(await neuItem.locator('[data-schiene-abw]').innerText(), /mehr als 10 %/);
  await bild(page, `${name}-2-kva-abweichung`);

  // Druck für die Kasse: mit Absender, IK und Versichertennummer
  const [blatt] = await Promise.all([page.waitForEvent('popup'), kvaBox.locator('[data-schiene-kva-druck]').click()]);
  await blatt.getByText('Kostenvoranschlag – Ergotherapeutische').waitFor();
  const druck = await blatt.locator('body').innerText();
  assert.match(druck, /IK: 440000001/, `${name}: IK der Praxis auf dem Kostenvoranschlag`);
  assert.match(druck, /Versichertennummer\s+\S+/);
  assert.match(druck, /500,00 €/);
  await blatt.close();

  // Speichern
  await kasten.locator('[data-schiene-speichern]').click();
  await kasten.locator('[data-schiene-status]').getByText('Gespeichert').waitFor();
  const gespeichert = await page.evaluate(() => /** @type {any} */ (window).__schienenGespeichert.at(-1));
  assert.equal(gespeichert.schienen.length, 2);
  assert.equal(gespeichert.schienen[1].betrag_cent, 55001);
  ok(`${name}: Verordnung Schiene, KVA, 31 Min = 3 Intervalle, ±10-%-Prüfung, Speichern`);

  // 2. HLT ohne MFB/SPB: Schiene gesperrt
  await oeffne(VO.hlt);
  const hltKasten = detail.locator('[data-ergo-schienen]');
  await hltKasten.waitFor();
  assert.match(await hltKasten.innerText(), /motorisch-funktioneller oder sensomotorisch-perzeptiver/);
  assert.equal(await hltKasten.locator('[data-schiene-neu]').count(), 0);
  ok(`${name}: HLT ohne MFB/SPB sperrt Schiene`);

  // 3. Abgerechnete Verordnung: GoBD-Festschreibung
  await oeffne(VO.fest);
  const festKasten = detail.locator('[data-ergo-schienen]');
  await festKasten.waitFor();
  assert.match(await festKasten.innerText(), /festgeschrieben/);
  assert.equal(await festKasten.locator('[data-schiene-speichern]').count(), 0);
  ok(`${name}: Abgerechnete Verordnung zeigt GoBD-Sperre`);

  await zu(app, name);
}

async function termin({ breite, theme, name }) {
  const app = await seite({ breite, theme });
  const { page } = app;
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);
  await page.locator('#dvColsWrap .dv-booking-block').first().click();
  const kasten = page.locator('#bkRxInfoCard [data-ergo-schienen]');
  await kasten.waitFor();
  await ruhe(page, 300);
  await lesbar(page, kasten, `${name}/Termin-Schiene`);
  assert.match(await kasten.innerText(), /Temporäre Schienen/);
  await bild(page, `${name}-3-termin-schiene`);
  ok(`${name}: Schiene am Termin der Anpassung erreichbar und lesbar`);
  await zu(app, name);
}

async function abrechnung({ breite, theme, name }) {
  const app = await seite({ breite, theme });
  const { page } = app;
  await wechsle(page, 'abrechnung');
  await page.locator('[data-ab-goto="neu"]').first().click();
  const liste = page.locator('#abAuswahlContent');
  await liste.locator('.ab-gruppe-header').first().waitFor({ state: 'attached' });
  await ruhe(page, 600);
  await liste.locator('.ab-gruppe-header').first().click();
  await ruhe(page, 400);
  const text = await liste.innerText();
  assert.match(text, /703,40/, `${name}: Kassenanteil 10x54102 + 180 € Schiene = 703,40 €`);
  assert.match(text, /bestätigter Schlüssel/, `${name}: 54406-Sperre sichtbar`);
  const zeilenTr = liste.locator('tbody tr');
  const anzahlTr = await zeilenTr.count();
  let gefundenOk = false, gefundenGesperrt = false;
  for (let i = 0; i < anzahlTr; i++) {
    const tr = zeilenTr.nth(i);
    const t = await tr.innerText();
    const cb = tr.locator('input[type="checkbox"]').first();
    if (t.includes('703,40')) { assert.equal(await cb.isEnabled(), true, `${name}: 54405 wählbar`); gefundenOk = true; }
    if (t.includes('bestätigter Schlüssel')) { assert.equal(await cb.isEnabled(), false, `${name}: 54406 gesperrt`); gefundenGesperrt = true; }
  }
  assert.ok(gefundenOk && gefundenGesperrt, `${name}: beide Abrechnungszeilen geprüft`);
  await bild(page, `${name}-4-abrechnung-schiene`);
  ok(`${name}: Abrechnung zeigt 703,40 € für 54405 und sperrt 54406`);
  await zu(app, name);
}

const groessen = (process.env.PROBE_BREITEN || '1280,1280d,390,390d').split(',').map((b) => ({
  breite: parseInt(b, 10), theme: b.endsWith('d') ? 'dunkel' : 'hell',
}));
const auftraege = groessen.flatMap((g) => [verordnung, termin, abrechnung]
  .filter((f) => !process.env.PROBE_NUR || process.env.PROBE_NUR.split(',').includes(f.name))
  .map((f) => () => f({ ...g, name: `${g.breite}-${g.theme}` }).catch((e) => { throw new Error(`${f.name} ${g.breite}-${g.theme}: ${e.message}`); })));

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
