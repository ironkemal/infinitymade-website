/** Ergo, Scheibe E8a, im echten Dashboard mit erfundenen Daten: Pause nach dem 4. von 10 Terminen in Akte und Abrechnung,
 *  laufende Pause, Entlassfrist, zweite Verordnung zur selben Diagnose, Knopf „Folgetermin“ am Termin.
 *  Beträge und gesperrte Termine rechnet derselbe Server-Code wie die Kassendatei, nicht die Probe.
 *  Aufruf: node tools/browser-probe/ergo-pausen-probe.mjs   (eigener Port 8192, PROBE_BILD=<Ordner> legt Bilder ab,
 *  PROBE_BREITEN=390,390d wählt Breiten, d = dunkel) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { teileLeistungen } from '../../api-backend/billing/codes/physio-leistungszeilen.js';
import { betraegeDerKassendatei } from '../../api-backend/billing/zuzahlung/verordnung-soll.js';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT ||= '8209';
const UHR = '2026-11-20T10:15:00+01:00', HEUTE = '2026-11-20';
const OWNER = '10000000-0000-4000-8000-000000000001';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000008${String(n).padStart(2, '0')}`;
const VO = { akte: vo(1), laeuft: vo(2), entlass: vo(3), abrechnung: vo(4), nichts: vo(5), aelter: vo(6), neuer: vo(7), offen: vo(8) };
const PATIENT = { [VO.akte]: pat(1), [VO.laeuft]: pat(2), [VO.entlass]: pat(3), [VO.abrechnung]: pat(4), [VO.nichts]: pat(5), [VO.aelter]: pat(7), [VO.neuer]: pat(7), [VO.offen]: pat(8) };
const VIER = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'], SECHS = [...VIER, '2026-11-10', '2026-11-17'];

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({ id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, title: e.title, name: e.title,
  code: e.kuerzel, gkv_position_nr: e.code, duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [] }));
const MFB = dienste.find((d) => d.gkv_position_nr === 'X4102');
const termin = (/** @type {number} */ n, /** @type {string} */ lead, /** @type {string} */ tag, /** @type {string} */ uhr, mehr = {}) => ({ id: `40000000-0000-4000-8000-0000000008${String(n).padStart(2, '0')}`,
  user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null, lead_id: lead, service_id: MFB?.id, start_time: `${tag}T${uhr}:00Z`, end_time: `${tag}T${uhr.slice(0, 2)}:45:00Z`,
  status: 'confirmed', hausbesuch: false, notes: null, created_at: '2026-10-01T08:00:00Z', ...mehr });
const termine = [termin(1, PATIENT[VO.akte], '2026-11-24', '09:00'), termin(2, PATIENT[VO.offen], HEUTE, '10:00'),
  ...SECHS.map((tag, i) => termin(11 + i, PATIENT[VO.akte], tag, '08:00', { status: 'completed' }))];

/** Zehn Einheiten, erbracht an `tage`, der Rest geplant. @param {string} id @param {string[]} tage @param {string | null} [geplanterTermin] */
const sitzungen = (id, tage, geplanterTermin = null) => Array.from({ length: 10 }, (_, i) => ({ id: `6${id.slice(1, -4)}${id.slice(-2)}${String(i + 1).padStart(2, '0')}`, owner_id: OWNER, prescription_id: id,
  session_number: i + 1, heilmittel_index: 0, status: tage[i] ? 'done' : 'planned', done_at: tage[i] ? `${tage[i]}T09:00:00Z` : null,
  booking_id: i === tage.length ? geplanterTermin : (id === VO.akte && termine[2 + i]?.id) || null, created_at: '2026-10-01T08:00:00Z' }));
const rx = (/** @type {string} */ id, /** @type {any} */ mehr = {}) => ({ id, patient_id: PATIENT[id], lead_id: PATIENT[id], therapie_bereich: 'ergo', status: 'in_therapy',
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', heilmittel_position: '54102', heilmittel_items: null, diagnosegruppe: 'EN2', leitsymptomatik: '1000', icd10: 'G35.0',
  anzahl_einheiten: 10, behandlungseinheiten: null, frequenz: '1x wöchentlich', doppelbehandlung: false, behandlungsbeginn: '2026-10-05', gueltig_bis: null, ausstellungsdatum: '2026-10-02', entlassmanagement: false,
  entlassungsdatum: null, hinweise: null, doctor_lanr: '123456601', doctor_bsnr: '987654321', updated_at: '2026-10-02T08:00:00Z', created_at: '2026-10-02T08:00:00Z', ...mehr });
const ARZT = '70000000-0000-4000-8000-000000000001';
const verordnungen = [
  rx(VO.akte, { zuzahlung_eur: 69.3 }), rx(VO.laeuft),
  rx(VO.entlass, { hausbesuch: true, hausbesuch_ort: 'haeuslich', ausstellungsdatum: '2026-11-04', behandlungsbeginn: '2026-11-09', entlassmanagement: true, entlassungsdatum: '2026-11-05' }),
  rx(VO.abrechnung, { abrechnung_status: 'bereit' }),
  rx(VO.nichts, { abrechnung_status: 'bereit', unterschrift_vorhanden: false, icd10: null, icd10_2: null, diagnose_freitext: null, ausstellungsdatum: '2026-10-19', behandlungsbeginn: '2026-11-10', entlassmanagement: true, entlassungsdatum: '2026-10-20' }),
  rx(VO.aelter, { arzt_id: ARZT }), rx(VO.neuer, { arzt_id: ARZT, status: 'confirmed', ausstellungsdatum: '2026-11-16', behandlungsbeginn: null }),
  rx(VO.offen, { status: 'confirmed', ausstellungsdatum: '2026-11-16', behandlungsbeginn: null }),
];
const zeilen = [...sitzungen(VO.akte, SECHS, termine[0].id), ...sitzungen(VO.laeuft, VIER), ...sitzungen(VO.entlass, ['2026-11-09', '2026-11-16', '2026-11-18']), ...sitzungen(VO.abrechnung, SECHS),
  ...sitzungen(VO.nichts, ['2026-11-10', '2026-11-12']), ...sitzungen(VO.aelter, [...VIER, '2026-11-09', '2026-11-16']), ...sitzungen(VO.neuer, []), ...sitzungen(VO.offen, [], termine[1].id)];

/** Antwort von GET /zuzahlung/soll/:id für die Zeilen der Abrechnung, aus dem Server-Code. @param {string} id */
function sollVomServer(id) {
  const voll = { ...verordnungen.find((r) => r.id === id), rezeptart: 'kassen', is_blanko: false, is_lhb_bvb: false, zuzahlung_befreit: false, hausbesuch: false, befreiungen: [], leads: { geburtsdatum: '1960-01-01' },
    prescription_sessions: zeilen.filter((z) => z.prescription_id === id).map((z) => ({ ...z, bookings: null })) };
  const { nicht } = teileLeistungen(voll, voll.prescription_sessions.filter((z) => z.status === 'done'), 'ergo');
  const b = betraegeDerKassendatei({ rx: voll, sector: 'ergotherapie', heute: HEUTE });
  return { ...b, unbekannt: false, soll: b.datei?.zuzahlung ?? 0, forderung: b.datei?.zuzahlung ?? 0, brutto: b.datei?.brutto ?? 0, einheiten: 4, abzug: 0, guthaben: 0, prozent: 0, pauschale: 0, befreit: false, quelle: 'erbracht',
    nicht_abrechenbar: JSON.parse(JSON.stringify(nicht)) };
}
const soll = { [VO.abrechnung]: sollVomServer(VO.abrechnung), [VO.nichts]: sollVomServer(VO.nichts), [VO.akte]: sollVomServer(VO.akte), [VO.entlass]: sollVomServer(VO.entlass) };
assert.equal(soll[VO.abrechnung].datei?.zuzahlung, 33.72, 'Server rechnet vier Termine');

const einschub = `
Object.assign(tabellen, ${JSON.stringify({ prescriptions: verordnungen, prescription_sessions: zeilen, bookings: termine, booking_leistungen: [], podologie_behandlungen: [],
    diagnosegruppen: [{ code: 'EN2', label: 'Erkrankungen des Nervensystems', bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b', 'c'], icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 }] })});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
{
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  const nackt = t.prescriptions.map((r) => { const l = leadVon(r.patient_id); return { owner_id: OWNER, user_id: OWNER, patient_name: l.name, rezept_typ: 'standard', is_blanko: false, is_lhb_bvb: false, rezeptart: 'kassen',
    abrechnung_status: null, zuzahlung_befreit: false, hausbesuch: false, is_dringend: false, krankenkasse: l.krankenkasse, krankenkasse_ik: '101575519', kostentraeger_ik: '101575519', versichertennummer: l.versichertennummer, doctor_name: 'Dr. med. Erfunden', leads: l, ...r }; });
  const bk = t.bookings;
  t.prescription_sessions = t.prescription_sessions.map((s) => ({ ...s, bookings: bk.find((b) => b.id === s.booking_id) || null, prescriptions: nackt.find((r) => r.id === s.prescription_id) || null }));
  t.prescriptions = nackt.map((r) => ({ ...r, prescription_sessions: t.prescription_sessions.filter((s) => s.prescription_id === r.id) }));
  t.bookings = bk.map((b) => { const l = leadVon(b.lead_id); return { ...b, customer_name: l?.name, customer_phone: l?.phone, leads: l, services: t.services.find((s) => s.id === b.service_id) || null, prescription_sessions: t.prescription_sessions.filter((s) => s.booking_id === b.id) }; });
}
window.__e8a = true;
// L-36: Diese Patientin wohnt an der Anschrift der Praxis.
for (const p of [].concat(tabellen.profiles)) Object.assign(p, { street: 'Musterstraße', house_number: '1', zip: '53721' });
Object.assign(tabellen.leads.find((l) => l.id === '20000000-0000-4000-8000-000000000003') || {}, { street: 'Musterstr. 1', plz: '53721', behandlungsort: null });
// Pausengründe schreiben und lesen, dazu der Fehlerfall „schon abgerechnet“.
window.__pausen = [];
window.__rxZeile = (id) => tabellen.prescriptions.find((r) => r.id === id);
window.__rsAntwort = ({ tabelle, roh, schreib, daten }) => {
  if (tabelle !== 'prescription_unterbrechungen') return undefined;
  if (window.__pausenFehler) return { data: null, error: { code: 'PT409', message: 'ABGERECHNET' } };
  const wert = (k) => roh.find((r) => r.startsWith(k + '.eq.'))?.split('.eq.')[1];
  const rx = tabellen.prescriptions.find((r) => r.id === (schreib === 'insert' ? daten.prescription_id : wert('prescription_id')));
  const alt = rx.unterbrechungen || [];
  window.__pausen.push([schreib, daten || roh]);
  if (schreib === 'insert') { rx.unterbrechungen = [...alt, { von: daten.von, bis: daten.bis, grund: daten.grund }]; return { data: null, error: null }; }
  const nicht = roh.find((r) => r.startsWith('bis.neq.'))?.split('.neq.')[1];
  const weg = alt.filter((u) => u.von === wert('von') && u.bis !== nicht);
  rx.unterbrechungen = alt.filter((u) => !weg.includes(u));
  return { data: weg.map((u) => ({ id: u.von })), error: null };
};
`;
const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'").replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'window.__e8a = true']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer();
const browser = await starteBrowser();
let anzahl = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const bild = async (page, name) => { if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' }); };
/** Kein seitlicher Überlauf, und der Text im Element ist gut lesbar (4,5:1) und nicht abgeschnitten. */
async function lesbar(page, ort, name) {
  await ort.evaluate((e) => e.scrollIntoView({ block: 'center' })); await ruhe(page, 200);
  const r = await ort.evaluate((e) => {
    const zahl = (s) => (s.match(/[\d.]+/g) || []).map(Number);
    const hell = ([a, b, c]) => { const [x, y, z] = [a, b, c].map((v) => { const n = v / 255; return n <= 0.03928 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4; }); return 0.2126 * x + 0.7152 * y + 0.0722 * z; };
    const lagen = []; for (let p = e; p; p = p.parentElement) { const c = zahl(getComputedStyle(p).backgroundColor); if (c.length === 3 || c[3] > 0) lagen.push(c); if (c.length === 3 || c[3] === 1) break; }
    let grund = [255, 255, 255]; for (const c of lagen.reverse()) { const a = c.length === 3 ? 1 : c[3]; grund = grund.map((g, i) => g * (1 - a) + c[i] * a); }
    const [h1, h2] = [hell(zahl(getComputedStyle(e).color)), hell(grund)].sort((x, y) => y - x);
    return { ueber: document.documentElement.scrollWidth - document.documentElement.clientWidth, raus: e.getBoundingClientRect().right > document.documentElement.clientWidth + 1, kontrast: (h1 + 0.05) / (h2 + 0.05) };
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
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`); assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`);
  await app.kontext.close();
}

async function akte({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page } = app;
  const detail = page.locator('#vordDetailContent'); let offen = false;
  const oeffne = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    if (offen) for (const knopf of breite < 700 ? ['.topbar .px-back-btn', '.topbar .px-back-btn'] : ['#vordDetailClose']) { await page.locator(knopf).click(); await ruhe(page, 400); }
    offen = true;
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await detail.locator('#rzMaskeWrap').waitFor(); await ruhe(page, 500);
  };
  const satz = (/** @type {RegExp} */ r) => detail.getByText(r).filter({ visible: true }).first();
  const pruefe = async (/** @type {RegExp} */ r, /** @type {string} */ kurz) => { await satz(r).waitFor().catch(() => assert.fail(`${name}/${kurz}: ${r} fehlt`)); await lesbar(page, satz(r), `${name}/${kurz}`); await bild(page, `${name}-${kurz}`); };

  await oeffne(VO.akte);
  await pruefe(/15 Tage Pause vom 26\.10\.2026 bis 10\.11\.2026/, '1-akte-pause');
  const text = await detail.innerText();
  assert.match(text, /4 von 4/); assert.doesNotMatch(text, /6 von 4|6 von 10|90 Tage|3 Monate/);
  assert.equal(await detail.locator('[data-verfallen]').count(), 2, `${name}: zwei Termine als nicht abrechenbar markiert`);
  assert.equal(await detail.locator('.badge-ueberzaehlig').count(), 1, `${name}: der geplante Termin gilt als überzählig`);
  await detail.locator('[data-verfallen]').first().evaluate((e) => e.scrollIntoView({ block: 'center' })); await bild(page, `${name}-2-akte-termine`);
  ok(`${name}: Akte nennt Pause, zählt 4 von 4 und markiert die Termine danach`);

  await oeffne(VO.entlass);
  await pruefe(/nach der Frist im Entlassmanagement/, '4-entlassfrist');
  await pruefe(/dieselbe Anschrift wie die Praxis[\s\S]*zahlt die Kasse keinen Hausbesuch/, '5a-hausbesuch-praxis');
  await oeffne(VO.neuer);
  await pruefe(/Es läuft noch eine Verordnung mit derselben Diagnose[\s\S]*2\. Verordnung derselben Ärztin oder desselben Arztes/, '5-doppelte-verordnung');
  ok(`${name}: Entlassfrist und zweite Verordnung an der Verordnung`);

  // Patientenakte, Reiter „Verordnungen“
  await page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), PATIENT[VO.laeuft]);
  await page.locator('#pdTabRezepte').click();
  const laeuft = page.getByText(/Letzter Termin am 26\.10\.2026, seitdem 25 Tage/).filter({ visible: true }).first();
  await laeuft.waitFor(); await lesbar(page, laeuft, `${name}/laufende Pause`); await bild(page, `${name}-3-pause-laeuft`);
  ok(`${name}: laufende Pause in der Patientenakte`);

  // Gespeichert sind 69,30 €, nach der Pause nimmt der Server nur 33,72 €: Der Knopf schlägt den zweiten Betrag vor.
  await page.evaluate((id) => /** @type {any} */ (window).openPatientDetail(id), PATIENT[VO.akte]);
  await page.locator('#pdTabRezepte').click();
  await page.locator(`.rx-mark-paid[data-id="${VO.akte}"]`).filter({ visible: true }).first().click();
  const kasse = page.getByText(/33,72/).filter({ visible: true }).last();
  await kasse.waitFor(); await ruhe(page, 300); await bild(page, `${name}-10-bezahlt-knopf`);
  assert.doesNotMatch(await page.locator('body').innerText(), /69,30/, `${name}: der gespeicherte Betrag steht nirgends`);
  ok(`${name}: „Bezahlt“ schlägt 33,72 € vor`);
  await zu(app, name);
}

/** E8b: Grund eintragen, Termine zählen wieder; Fehler steht am Knopf; entfernen sperrt erneut. */
async function pausengrund({ breite, theme, name }) {
  const app = await seite({ breite, theme, erlaubt: [{ muster: /^\[pausengrund\]/, grund: 'gewollter Fehlerfall: Verordnung schon abgerechnet' }] }); const { page } = app;
  const detail = page.locator('#vordDetailContent');
  await wechsle(page, 'verordnungen');
  await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
  await page.locator(`#vordTbody [data-vord-id="${VO.akte}"]`).click();
  const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
  await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
  if (await auf.isVisible()) await auf.click();
  const kasten = detail.locator('[data-pausengrund]'); await kasten.waitFor(); await ruhe(page, 500);
  await lesbar(page, kasten, `${name}/Kasten`); await bild(page, `${name}-11-grund-leer`);
  const wahl = kasten.locator('[data-pause-grund]'), knopf = kasten.locator('[data-pause-eintragen]');
  assert.equal(await wahl.inputValue(), '', `${name}: nichts vorausgewählt`);
  if (breite < 700) for (const e of [wahl, knopf]) assert.ok(((await e.boundingBox())?.height || 0) >= 40, `${name}: Tippfläche ${JSON.stringify(await e.boundingBox())}`);
  const fehler = detail.locator('[data-termin-fehler]');
  await knopf.click(); await fehler.getByText('Bitte zuerst einen Grund wählen.').waitFor();
  await wahl.selectOption('K');
  await page.evaluate(() => { /** @type {any} */ (window).__pausenFehler = true; });
  await knopf.click(); await fehler.getByText(/schon abgerechnet/).waitFor(); await lesbar(page, fehler, `${name}/Fehler`);
  assert.equal(await wahl.inputValue(), 'K', `${name}: Auswahl bleibt nach dem Fehler`);
  await page.evaluate(() => { /** @type {any} */ (window).__pausenFehler = false; });
  await knopf.click(); await kasten.getByText(/Begründet: 15 von höchstens 70 Tagen/).waitFor(); await ruhe(page, 400);
  assert.equal(await detail.locator('[data-verfallen]').count(), 0, `${name}: Termine zählen wieder`);
  assert.match(await detail.innerText(), /6 von 10/); await lesbar(page, kasten, `${name}/eingetragen`); await bild(page, `${name}-12-grund-da`);
  await kasten.locator('[data-pause-weg]').click(); await kasten.locator('[data-pause-eintragen]').waitFor(); await ruhe(page, 300);
  assert.equal(await detail.locator('[data-verfallen]').count(), 2, `${name}: ohne Grund wieder gesperrt`);
  ok(`${name}: Pausengrund eintragen, Fehler, entfernen`);
  await zu(app, name);
}

/** E18c: mit der Arztpraxis geänderte Frequenz eintragen, Fehler des Servers am Knopf, entfernen. */
async function frequenz({ breite, theme, name }) {
  const app = await seite({ breite, theme, erlaubt: [{ muster: /422/, grund: 'gewollter Fehlerfall: Datum vor der Ausstellung' }] }); const { page } = app;
  const detail = page.locator('#vordDetailContent'), gesendet = /** @type {any[]} */ ([]);
  await page.route('**/rezept/*/frequenz-aenderung', async (r) => {
    const rumpf = r.request().postDataJSON(); gesendet.push(rumpf);
    if (rumpf.am && rumpf.am < '2026-10-02') return r.fulfill({ status: 422, json: { code: 'DATUM_UNGUELTIG', error: 'Das Datum der Absprache muss zwischen Ausstellungsdatum und heute liegen.' } });
    await page.evaluate(([id, f, am]) => { Object.assign(/** @type {any} */ (window).__rxZeile(id), { frequenz_geaendert: f, frequenz_geaendert_am: am }); }, [VO.akte, rumpf.frequenz, rumpf.am]);
    return r.fulfill({ json: { success: true } });
  });
  await wechsle(page, 'verordnungen');
  await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
  await page.locator(`#vordTbody [data-vord-id="${VO.akte}"]`).click();
  const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
  await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
  if (await auf.isVisible()) await auf.click();
  const kasten = detail.locator('[data-frequenz-aenderung]'); await kasten.waitFor(); await ruhe(page, 500);
  const knopf = kasten.locator('[data-frequenz-speichern]'), fehler = detail.locator('[data-termin-fehler]');
  assert.equal(await knopf.isVisible(), false, `${name}: zugeklappt, stört den Alltag nicht`);
  await kasten.locator('summary').click(); await lesbar(page, kasten, `${name}/Frequenz`); await bild(page, `${name}-13-frequenz-leer`);
  await knopf.click(); await fehler.getByText(/neue Frequenz und das Datum/).waitFor();
  assert.equal(gesendet.length, 0, `${name}: Unvollständiges geht nicht zum Server`);
  await kasten.locator('[data-frequenz-neu]').fill('2x pro Woche'); await kasten.locator('[data-frequenz-am]').fill('2026-09-30');
  await knopf.click(); await fehler.getByText(/zwischen Ausstellungsdatum und heute/).waitFor(); await lesbar(page, fehler, `${name}/Fehler Frequenz`);
  assert.equal(await kasten.locator('[data-frequenz-neu]').inputValue(), '2x pro Woche', `${name}: Eingabe bleibt nach dem Fehler`);
  await kasten.locator('[data-frequenz-am]').fill('2026-10-12'); await knopf.click();
  const stand = kasten.locator('[data-frequenz-stand]'); await stand.getByText(/2x pro Woche, mit der Arztpraxis vereinbart am 12\.10\.2026\. Verordnet: 1x wöchentlich/).waitFor(); await ruhe(page, 400);
  await lesbar(page, stand, `${name}/Frequenz eingetragen`); await bild(page, `${name}-14-frequenz-da`);
  assert.equal(gesendet.at(-1).expected_updated_at, '2026-10-02T08:00:00Z', `${name}: gelesener Stand geht mit`);
  await kasten.locator('[data-frequenz-weg]').click(); await kasten.locator('summary').waitFor();
  assert.deepEqual([gesendet.at(-1).frequenz, gesendet.at(-1).am], [null, null]);
  ok(`${name}: geänderte Frequenz eintragen, Fehler, entfernen`);
  await zu(app, name);
}

async function abrechnung({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page } = app;
  await wechsle(page, 'abrechnung');
  await page.locator('[data-ab-goto="neu"]').first().click();
  const liste = page.locator('#abAuswahlContent');
  await liste.getByText(/15 Tage Pause/).first().waitFor({ state: 'attached' }); await ruhe(page, 600);
  await liste.locator('.ab-gruppe-header').first().click(); await ruhe(page, 300);
  const satz = liste.getByText(/15 Tage Pause vom 26\.10\.2026 bis 10\.11\.2026/).filter({ visible: true }).first();
  await satz.waitFor();
  await lesbar(page, satz, `${name}/Abrechnung`); await bild(page, `${name}-6-abrechnung`);
  const text = await liste.innerText();
  assert.match(text, /2 erbrachte Einheiten sind nicht mit der Kasse abrechenbar, weil die Pause davor zu lang war: 10\.11\.2026, 17\.11\.2026/);
  assert.match(text, /203,36/, `${name}: Kassenanteil der vier Termine`);
  assert.equal((text.match(/15 Tage Pause/g) || []).length, 1, `${name}: der Satz steht einmal da`);
  assert.doesNotMatch(text, /Betrag nicht verfügbar/, `${name}: verfallene Verordnung zählt mit 0`);
  const wahl = (/** @type {string} */ wer) => liste.locator('tr', { hasText: wer }).locator('input[type="checkbox"]').first();
  assert.equal(await wahl('Karl').isEnabled(), true, `${name}: Teilabrechnung ist auswählbar`);
  assert.equal(await wahl('Maria').isEnabled(), false, `${name}: ohne abrechenbaren Termin gesperrt`);
  const nichts = liste.getByText(/Entlassmanagement/).filter({ visible: true }).first();
  await nichts.waitFor(); await lesbar(page, nichts, `${name}/ohne abrechenbaren Termin`); await bild(page, `${name}-7-abrechnung-nichts`);
  // E18a: Alles Fehlende steht auf einmal da, mit dem Weg zum Nachtragen.
  for (const satz of [/Diagnose fehlt, weder ICD-10-Code noch Text/, /Unterschrift der Arztpraxis ist nicht bestätigt/]) {
    const el = liste.getByText(satz).filter({ visible: true }).first(); await el.waitFor(); await lesbar(page, el, `${name}/fehlende Angabe`);
  }
  assert.equal((text.match(/Diagnose fehlt/g) || []).length, 1, `${name}: nur die unvollständige Verordnung ist betroffen`);
  ok(`${name}: Abrechnung nennt Pause, Tage und nur den Betrag der vier Termine`);
  await zu(app, name);
}

async function folgetermin({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page } = app;
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);
  await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Otto' }).first().click();
  const knopf = page.locator('#bkActionFolgeBtn'); await knopf.waitFor(); await ruhe(page, 400);
  assert.ok(((await knopf.boundingBox())?.height || 0) >= (breite < 700 ? 44 : 32), `${name}: Knopfhöhe`);
  await bild(page, `${name}-8-folgetermin-knopf`);
  await knopf.click();
  await page.locator('#bookingModal').waitFor({ state: 'visible' }); await ruhe(page, 900);
  const maske = await page.evaluate(() => ({ start: /** @type {any} */ (document.getElementById('bkStart')).value, rx: /** @type {any} */ (document.getElementById('bkSelectedRxId')).value, name: /** @type {any} */ (document.getElementById('bkCustomerSearch')).value }));
  await bild(page, `${name}-9-folgetermin-maske`);
  assert.match(maske.start, /^2026-11-27T11:00/, `${name}: eine Woche später, gleiche Uhrzeit (${JSON.stringify(maske)})`);
  assert.equal(maske.rx, VO.offen, `${name}: Verordnung bleibt gewählt`);
  ok(`${name}: „Folgetermin“ öffnet den Termin eine Woche später mit derselben Verordnung`);
  await zu(app, name);
}

const groessen = (process.env.PROBE_BREITEN || '1280,1280d,390,390d').split(',').map((b) => ({ breite: parseInt(b, 10), theme: b.endsWith('d') ? 'dunkel' : 'hell' }));
const auftraege = groessen.flatMap((g) => [akte, pausengrund, frequenz, abrechnung, folgetermin].filter((f) => !process.env.PROBE_NUR || process.env.PROBE_NUR.split(',').includes(f.name)).map((f) => () => f({ ...g, name: `${g.breite}-${g.theme}` }).catch((e) => { throw new Error(`${f.name} ${g.breite}-${g.theme}: ${e.message}`); })));
const rot = /** @type {string[]} */ ([]);
try {
  await Promise.all(Array.from({ length: 2 }, async () => { for (let a = auftraege.shift(); a; a = auftraege.shift()) await a().catch((e) => rot.push(e.message)); }));
} finally { await browser.close(); await server.stop(); }
for (const r of rot) console.error(`FEHLER ${r}`);
console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot`);
if (rot.length) process.exitCode = 1;
