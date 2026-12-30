/**
 * Ergo, Scheibe E9b Teil 2 und E9c (Blankoverordnung), im echten Dashboard mit erfundenen Daten:
 * - Therapieplan ausfüllen und speichern, voraussichtliche Zuzahlung, Druckseite „Information zur Zuzahlung“
 * - „Behandlung beenden“ macht abrechnungsbereit, „Behandlung fortsetzen“ nimmt es zurück
 * - Abrechnungsauswahl: beendete Blankoverordnung mit dem Betrag der Kassendatei wählbar; ohne Leistungen am Termin gesperrt
 *
 * Beträge kommen aus dem echten Server-Code. Aufruf: node tools/browser-probe/ergo-blanko-abrechnung-probe.mjs
 * (Port 8222, PROBE_BILD=<Ordner> legt Bilder ab, PROBE_BREITEN=1280,1280d,390,390d)
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { betraegeDerKassendatei } from '../../api-backend/billing/zuzahlung/verordnung-soll.js';
import { voraussichtlicheZuzahlung } from '../../api-backend/lib/blanko-plan.js';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8222';
const UHR = '2026-11-20T10:15:00+01:00', HEUTE = '2026-11-20';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000095${String(n).padStart(2, '0')}`;
const VO = { laufend: vo(1), fertig: vo(2), luecke: vo(3) };
const MFB = { code: '54142', bezeichnung: 'Motorisch-funktionelle Behandlung: Einzelbehandlung (15 Min)' };
const BERATUNG = { code: '54147', bezeichnung: 'Motorisch-funktionelle Behandlung: Beratung zur Integration in das häusliche und soziale Umfeld (15 Min)' };

const rx = (/** @type {string} */ id, /** @type {number} */ patient, /** @type {any} */ mehr = {}) => ({
  id, patient_id: pat(patient), lead_id: pat(patient), therapie_bereich: 'ergo', status: 'completed', rezept_typ: 'blanko', is_blanko: true, is_lhb_bvb: false,
  rezeptart: 'kassen', heilmittel: 'BLANKOVERORDNUNG', heilmittel_position: null, heilmittel_items: [MFB, BERATUNG], diagnosegruppe: 'SB1', leitsymptomatik: '1000',
  icd10: 'M15.0', anzahl_einheiten: null, behandlungseinheiten: null, frequenz: null, doppelbehandlung: false, behandlungsbeginn: '2026-10-05', gueltig_bis: null,
  ausstellungsdatum: '2026-10-01', entlassmanagement: false, entlassungsdatum: null, hinweise: null, therapieplan: null, schienen: null, zuzahlung_befreit: false,
  hausbesuch: false, hausbesuch_ort: null, abrechnung_status: 'bereit', doctor_lanr: '123456601', doctor_bsnr: '987654321',
  updated_at: '2026-10-01T08:00:00Z', created_at: '2026-10-01T08:00:00Z', ...mehr,
});
const verordnungen = [
  rx(VO.laufend, 1, { status: 'in_therapy', abrechnung_status: null }),
  rx(VO.fertig, 2, { hausbesuch: true, hausbesuch_ort: 'haeuslich' }),
  rx(VO.luecke, 3),
];
const sitzung = (/** @type {string} */ id, /** @type {number} */ n, /** @type {string} */ tag, /** @type {any} */ leistungen) => ({
  id: id.replace(/^5/, '7').replace(/.{2}$/, String(n).padStart(2, '0')).replace('0000000095', `00000095${id.slice(-2)}`), prescription_id: id, booking_id: null, session_number: n,
  status: 'done', done_at: `${tag}T09:00:00Z`, heilmittel_index: 0, leistungen, bookings: { hausbesuch: id === VO.fertig },
});
const l = (/** @type {number} */ heilmittel_index, /** @type {number} */ intervalle, vor_nachbereitung = true) => ({ heilmittel_index, intervalle, vor_nachbereitung });
const zeilen = [
  sitzung(VO.laufend, 1, '2026-10-05', [l(0, 4)]),
  sitzung(VO.fertig, 1, '2026-10-05', [l(0, 4)]), sitzung(VO.fertig, 2, '2026-11-09', [l(1, 3)]),
  sitzung(VO.luecke, 1, '2026-10-05', null),
];
const voll = (/** @type {string} */ id, /** @type {any} */ mehr = {}) => ({ ...verordnungen.find((r) => r.id === id), befreiungen: [], leads: { geburtsdatum: '1960-01-01' },
  prescription_sessions: zeilen.filter((z) => z.prescription_id === id), ...mehr });

/** Antwort von GET /zuzahlung/soll/:id aus dem echten Server-Code. @param {string} id */
function sollVomServer(id) {
  try {
    const b = betraegeDerKassendatei({ rx: voll(id), sector: 'ergotherapie', heute: HEUTE });
    return { ...b, unbekannt: false, soll: b.datei?.zuzahlung ?? 0, forderung: b.datei?.zuzahlung ?? 0, brutto: b.datei?.brutto ?? 0, einheiten: 2, abzug: 0, guthaben: 0,
      prozent: 0, pauschale: 0, befreit: false, quelle: 'erbracht', nicht_abrechenbar: [] };
  } catch (e) { return { status: 422, error: /** @type {any} */ (e).message, code: /** @type {any} */ (e).code }; }
}
const soll = Object.fromEntries(Object.values(VO).map((id) => [id, sollVomServer(id)]));
// Handrechnung nach Anlage 2: (5 + 4) × 19,76 + 2 × 28,69 = 235,22; Zuzahlung 9 × 1,98 + 2 × 2,87 + 10 = 33,56.
assert.deepEqual(soll[VO.fertig].datei, { brutto: 235.22, zuzahlung: 33.56 });
assert.equal(soll[VO.luecke].code, 'ERGO_BLANKO_LEISTUNGEN_FEHLEN');
const KASSE = '201,66';

const PLAN = { termine: 10, frequenz: '2x wöchentlich', analyse: true, zeilen: [{ heilmittel_index: 0, termine: 10, intervalle_je_termin: 4 }] };
const planZuzahlung = { ohne: voraussichtlicheZuzahlung(voll(VO.laufend), HEUTE), mit: voraussichtlicheZuzahlung(voll(VO.laufend, { therapieplan: PLAN }), HEUTE) };
// 10 Termine × (4 Intervalle + Vor- und Nachbereitung) × 1,98 + Analyse 4,97 + 10,00
assert.equal(planZuzahlung.mit.betrag, 113.97, JSON.stringify(planZuzahlung.mit));
const einschub = `
Object.assign(tabellen, ${JSON.stringify({ prescriptions: verordnungen, prescription_sessions: zeilen, bookings: [], booking_leistungen: [], podologie_behandlungen: [],
  diagnosegruppen: [{ code: 'SB1', label: 'SB1', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 }] })});
tabellen.prescriptions = tabellen.prescriptions.map((r) => {
  const p = clone(tabellen.leads.find((x) => x.id === r.patient_id));
  return { owner_id: OWNER, user_id: OWNER, patient_name: p.name, is_dringend: false, krankenkasse: p.krankenkasse, krankenkasse_ik: '101575519', kostentraeger_ik: '101575519',
    versichertennummer: p.versichertennummer, doctor_name: 'Dr. med. Erfunden', leads: p, prescription_sessions: tabellen.prescription_sessions.filter((s) => s.prescription_id === r.id), ...r };
});
window.__e9c = true;
window.__stand = [];
window.__rsAntwort = ({ tabelle, roh, schreib, daten }) => {
  if (tabelle !== 'prescriptions' || schreib !== 'update' || !daten || !Object.hasOwn(daten, 'status')) return undefined;
  const id = roh.find((r) => r.startsWith('id.eq.'))?.split('.eq.')[1];
  const zeile = tabellen.prescriptions.find((r) => r.id === id);
  if (zeile) Object.assign(zeile, clone(daten));
  window.__stand.push({ id, daten: clone(daten) });
  return { data: zeile ? [{ id, abrechnung_status: zeile.abrechnung_status }] : [], error: null };
};
`;
const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e9c = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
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

async function seite({ breite, theme }) {
  const app = await oeffneDashboard(browser, { basis: server.basis, design: 'neu', hoehe: 900, uhr: UHR, fixtureAnpassen, breite, theme });
  const { page } = app;
  page.setDefaultTimeout(20000);
  const plan = { stand: /** @type {any} */ (null), gesendet: /** @type {any[]} */ ([]) };
  await page.route('**/api/**/zuzahlung/soll/**', (r) => {
    const s = soll[new URL(r.request().url()).pathname.split('/').at(-1) || ''] || { unbekannt: true };
    return r.fulfill(s.status ? { status: s.status, json: { error: s.error, code: s.code } } : { json: s });
  });
  await page.route('**/api/billing/positions', (r) => r.fulfill({ json: { positions: ERGO_GKV_KATALOG.map((e) => ({ x: e.code, bezeichnung: e.title, preis: e.price })) } }));
  await page.route('**/rezept/*/therapieplan', (r) => {
    if (r.request().method() === 'POST') { const b = r.request().postDataJSON(); plan.gesendet.push(b); plan.stand = { ...b.therapieplan, am: HEUTE }; }
    return r.fulfill({ json: { therapieplan: plan.stand, zuzahlung: plan.stand ? planZuzahlung.mit : planZuzahlung.ohne } });
  });
  return Object.assign(app, { plan, beobachtung: konsoleBeobachten(page, { erlaubt: [{ muster: /status of 422/, grund: 'Verordnung ohne Leistungen lehnt der Server gewollt ab' }] }) });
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
  await wechsle(page, 'verordnungen');
  await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
  await page.locator(`#vordTbody [data-vord-id="${VO.laufend}"]`).click();
  const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
  await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
  if (await auf.isVisible()) await auf.click();
  const karte = detail.locator('[data-blanko-plan-karte]');
  await karte.waitFor();
  await ruhe(page, 400);

  // 1. Therapieplan
  assert.equal(await karte.locator('[data-plan-drucken]').isVisible(), false, `${name}: ohne Plan nichts zu drucken`);
  await karte.locator('[data-plan-gesamt]').fill('10');
  await karte.locator('[data-plan-frequenz]').fill('2x wöchentlich');
  assert.equal(await karte.locator('[data-plan-analyse]').inputValue(), '', `${name}: Analyse ohne Vorauswahl`);
  await karte.locator('[data-plan-analyse]').selectOption('ja');
  await karte.locator('[data-plan-zeile="0"] [data-plan-termine]').fill('10');
  await karte.locator('[data-plan-zeile="0"] [data-plan-minuten]').selectOption('4');
  await karte.locator('[data-plan-speichern]').click();
  const satz = detail.locator('[data-plan-zuzahlung]', { hasText: '113,97' });
  await satz.waitFor();
  assert.deepEqual(app.plan.gesendet.map((b) => b.therapieplan), [PLAN], `${name}: gespeicherter Plan`);
  await lesbar(page, satz, `${name}/plan-zuzahlung`);
  assert.equal(await detail.locator('[data-plan-drucken]').isVisible(), true, `${name}: Druck nach dem Speichern`);
  await bild(page, `${name}-1-therapieplan`);
  ok(`${name}: Therapieplan gespeichert, voraussichtliche Zuzahlung 113,97 €`);

  // 2. Beenden und zurück
  await detail.locator('[data-blanko-beenden]').click();
  await page.locator('#confirmModal').getByRole('button', { name: 'Behandlung beenden' }).click();
  const fortsetzen = detail.locator('[data-blanko-fortsetzen]');
  await fortsetzen.waitFor();
  assert.deepEqual(await page.evaluate(() => window.__stand.at(-1).daten), { status: 'completed', abrechnung_status: 'bereit' }, `${name}: beendet und abrechnungsbereit`);
  await lesbar(page, fortsetzen, `${name}/fortsetzen`);
  await bild(page, `${name}-2-beendet`);
  await fortsetzen.click();
  await detail.locator('[data-blanko-beenden]').waitFor();
  assert.deepEqual(await page.evaluate(() => window.__stand.at(-1).daten), { status: 'in_therapy', abrechnung_status: null }, `${name}: wieder in Behandlung`);
  ok(`${name}: Behandlung beendet, abrechnungsbereit, wieder fortgesetzt`);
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
  const fertig = liste.locator('tbody tr', { hasText: KASSE }), luecke = liste.locator('tbody tr', { hasText: 'P-1003' });
  assert.equal(await fertig.count(), 1, `${name}: Kassenanteil ${KASSE}: ${await liste.innerText()}`);
  assert.equal(await fertig.locator('input[type="checkbox"]').first().isEnabled(), true, `${name}: beendete Blankoverordnung wählbar`);
  assert.doesNotMatch(await fertig.innerText(), /Heilmittelposition|kein Vertragspreis/i, name);
  assert.equal(await luecke.count(), 1, `${name}: Termin ohne Leistungen: ${(await luecke.allInnerTexts()).join(' || ')}`);
  assert.equal(await luecke.locator('input[type="checkbox"]').first().isEnabled(), false, `${name}: ohne Leistungen gesperrt`);
  await bild(page, `${name}-3-abrechnung`);
  ok(`${name}: beendete Blankoverordnung mit ${KASSE} wählbar, ohne Leistungen gesperrt`);
  await zu(app, name);
}

const groessen = (process.env.PROBE_BREITEN || '1280,1280d,390,390d').split(',').map((b) => ({
  breite: parseInt(b, 10), theme: b.endsWith('d') ? 'dunkel' : 'hell',
}));
const auftraege = groessen.flatMap((g) => [verordnung, abrechnung]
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
