/** Ergo, Scheibe E6f, im echten Dashboard mit erfundenen Daten: erbrachte Verordnung nach Tag 28 speichern,
 *  Hinweis ohne Entwurf, Serie behält ihre Verordnung, Zuzahlungszeile beim Kind,
 *  begonnen übernommene Verordnung: zu viel kassiert und Zuzahlungskorrektur (E11a).
 *  mehr verordnet als zulässig: bestätigen, planen, Zähler am Termin, gespeicherte Altfälle (E6e, PROBE_NUR=menge).
 *  Einheit ohne ganzen Doppeltermin und „Neu berechnen“ nach einer Korrektur (E6e, PROBE_NUR=neuRechnen).
 *  Aufruf: node tools/browser-probe/ergo-e6f-probe.mjs   (eigener Port 8193, PROBE_BILD=<Ordner> legt Bilder ab,
 *  PROBE_BREITEN=390,390d wählt Breiten, d = dunkel,
 *  PROBE_WURZEL=<Ordner> prüft einen anderen Code-Stand, z. B. die ausgepackte Vorversion) */
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { oeffneDashboard, ruhe, starteBrowser, starteServer, wechsle } from '../redesign-harness.mjs';
import { ERGO_GKV_KATALOG } from '../../module/ergo-logo-gkv-katalog.js';
import { konsoleBeobachten } from './konsole.mjs';

process.env.REDESIGN_PORT = '8193';
const UHR = '2027-02-10T10:15:00+01:00';
const OWNER = '10000000-0000-4000-8000-000000000001', MITARB = '10000000-0000-4000-8000-000000000002';
const pat = (/** @type {number} */ n) => `20000000-0000-4000-8000-00000000000${n}`;
const vo = (/** @type {number} */ n) => `50000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`;
const [ERIKA, HANS, PETRA, KARL, OTTO] = [pat(1), pat(2), pat(3), pat(4), pat(8)], ALT = pat(5);
const VO = { erbracht: vo(1), falsch: vo(2), serie: vo(3), kind: vo(4), geburtstag: vo(5), begonnen: vo(6), ueber: vo(7), altEntwurf: vo(8), altBestaetigt: vo(9), zwoelf: vo(10), doppelt: vo(11), veraltet: vo(12) };
const ALT3 = 'Aus Altsystem übernommen am 01.02.2027. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 29.01.2027.';
const SB1 = { diagnosegruppe: 'SB1', icd10: 'M19.9', ausstellungsdatum: '2027-01-15', behandlungsbeginn: '2027-01-20', frequenz: '1x wöchentlich' };
const DECKEL = [{ code: 'X4102', bezeichnung: 'Motorisch-funktionelle Behandlung', einheiten: 12, doppelbehandlung: false, einheiten_zulaessig: 10 }];
/** Zwei Heilmittel, zusammen höchstens 10. */
const zwei = (/** @type {number} */ a, /** @type {number} */ b, doppelbehandlung = false, zulaessig = [5, 5]) => [
  { code: 'X4102', bezeichnung: 'Motorisch-funktionelle Behandlung', einheiten: a, einheiten_zulaessig: zulaessig[0], doppelbehandlung },
  { code: 'X4103', bezeichnung: 'Sensomotorisch-perzeptive Behandlung', einheiten: b, einheiten_zulaessig: zulaessig[1], doppelbehandlung: false }];
const MENGE = [{ code: 'OVER_HOECHSTMENGE', art: 'klaerung', field: 'anzahl_einheiten', msg: 'Von 12 verordneten Einheiten sind höchstens 10 abrechenbar. Bitte die Arztpraxis informieren. Die Verordnung muss dafür nicht geändert werden.' }];

const dienste = ERGO_GKV_KATALOG.map((e, i) => ({ id: `30000000-0000-4000-8000-0000000001${String(i).padStart(2, '0')}`, title: e.title, name: e.title,
  code: e.kuerzel, gkv_position_nr: e.code, duration_minutes: e.duration, duration: e.duration, price: e.price, employee_services: [] }));
const MFB = dienste.find((d) => d.gkv_position_nr === 'X4102');
const rx = (/** @type {string} */ id, /** @type {string} */ patient, /** @type {any} */ mehr) => ({ id, patient_id: patient, lead_id: patient, therapie_bereich: 'ergo', status: 'confirmed',
  heilmittel: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', heilmittel_position: '54102', heilmittel_items: null, diagnosegruppe: 'EN1',
  leitsymptomatik: '1000', icd10: 'I69.4', anzahl_einheiten: 10, behandlungseinheiten: null, frequenz: '1-2x wöchentlich', doppelbehandlung: false, behandlungsbeginn: null,
  gueltig_bis: null, ausstellungsdatum: '2027-02-01', doctor_lanr: '123456601', doctor_bsnr: '987654321', updated_at: '2027-02-01T08:00:00Z', created_at: '2027-02-01T08:00:00Z', ...mehr });
const verordnungen = [
  rx(VO.erbracht, ERIKA, { ausstellungsdatum: '2027-01-04', gueltig_bis: '2027-02-01', status: 'in_therapy' }),
  rx(VO.falsch, HANS, { diagnosegruppe: 'SB1', icd10: 'M19.9', heilmittel: 'X4104 – Hirnleistungstraining: Einzelbehandlung (45 Min)', heilmittel_position: '54104' }),
  rx(VO.serie, OTTO, { ausstellungsdatum: '2027-02-10' }),
  rx(VO.kind, PETRA, { icd10: 'G80.0' }), rx(VO.geburtstag, KARL, { icd10: 'G80.0' }),
  // 3 von 10 Einheiten im alten System, dort 69,30 € kassiert, in Praxura nichts erbracht.
  rx(VO.begonnen, ALT, { ausstellungsdatum: '2027-01-15', behandlungsbeginn: '2027-01-20', status: 'cancelled', zuzahlung_altsystem_eur: 69.3,
    hinweise: 'Aus Altsystem übernommen am 01.02.2027. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 29.01.2027.' }),
];
verordnungen.push(
  rx(VO.ueber, pat(7), { ...SB1, status: 'parsed', anzahl_einheiten: 12, heilmittel_items: DECKEL, warnings: MENGE, hinweise: ALT3 }),
  // Altfälle: Entwurf mit 12 ohne Deckelfeld, und eine früher auf 10 gesenkte, bestätigte Verordnung.
  rx(VO.altEntwurf, HANS, { ...SB1, status: 'parsed', anzahl_einheiten: 12, warnings: MENGE }), rx(VO.altBestaetigt, HANS, { ...SB1, ausstellungsdatum: '2027-01-08' }),
  rx(VO.zwoelf, ERIKA, { ...SB1, status: 'in_therapy', anzahl_einheiten: 12, heilmittel_items: DECKEL, hinweise: ALT3 }),
  rx(VO.doppelt, pat(7), { ...SB1, anzahl_einheiten: 12, heilmittel_items: zwei(6, 6, true) }),
  // „Einheiten korrigieren“ hat 6 + 6 auf 4 + 6 gesenkt, die zulässige Menge ist noch die alte.
  rx(VO.veraltet, pat(7), { ...SB1, ausstellungsdatum: '2027-01-08', anzahl_einheiten: 10, heilmittel_items: zwei(4, 6) }));
const sitzung = (/** @type {string} */ id, /** @type {number} */ n, /** @type {any} */ mehr = {}) => ({ id: `6${id.slice(1, -3)}${id.at(-1)}${String(n).padStart(2, '0')}`, owner_id: OWNER, prescription_id: id, session_number: n, heilmittel_index: 0, status: 'planned', done_at: null, booking_id: null, created_at: '2027-02-01T08:00:00Z', ...mehr });
const zehn = (/** @type {string} */ id) => Array.from({ length: 10 }, (_, i) => sitzung(id, i + 1));
/** Sitzungen zu zwei Heilmitteln, eigene Kennungen. */
const geteilt = (/** @type {string} */ id, /** @type {number} */ a, /** @type {number} */ b) => Array.from({ length: a + b }, (_, i) =>
  sitzung(id, i + 1, { id: id.replace(/^5/, '6').replace(/.{4}$/, `${id.slice(-2)}${String(i + 1).padStart(2, '0')}`).replace('0000000009', '0000000008'), heilmittel_index: i < a ? 0 : 1 }));
const termin = (/** @type {number} */ n, /** @type {string} */ lead, /** @type {string} */ von, /** @type {string} */ bis, mehr = {}) => ({ id: `40000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`,
  user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null, lead_id: lead, service_id: MFB?.id, start_time: von, end_time: bis, status: 'confirmed', hausbesuch: false, notes: null, created_at: '2027-02-01T08:00:00Z', ...mehr });
const termine = [
  termin(1, ERIKA, '2027-01-12T09:00:00Z', '2027-01-12T09:45:00Z', { status: 'completed' }),
  termin(2, PETRA, '2027-02-10T12:00:00Z', '2027-02-10T12:45:00Z'), termin(3, KARL, '2027-02-10T14:00:00Z', '2027-02-10T14:45:00Z'),
  termin(4, ALT, '2027-02-10T10:00:00Z', '2027-02-10T10:45:00Z'),
  termin(5, ERIKA, '2027-02-10T16:00:00Z', '2027-02-10T16:45:00Z'),
];
const sitzungen = [
  sitzung(VO.erbracht, 1, { status: 'done', done_at: '2027-01-12T09:45:00Z', booking_id: termine[0].id }), ...zehn(VO.erbracht).slice(1), ...zehn(VO.falsch), ...zehn(VO.serie),
  sitzung(VO.kind, 1, { booking_id: termine[1].id }), ...zehn(VO.kind).slice(1), sitzung(VO.geburtstag, 1, { booking_id: termine[2].id }), ...zehn(VO.geburtstag).slice(1),
  sitzung(VO.begonnen, 1, { booking_id: termine[3].id }), ...zehn(VO.begonnen).slice(1, 7),
  ...geteilt(VO.doppelt, 2, 5), ...geteilt(VO.veraltet, 4, 5),
  ...zehn(VO.altBestaetigt), sitzung(VO.zwoelf, 7, { booking_id: termine[4].id }),
  ...zehn(VO.zwoelf).slice(0, 6).map((s, i) => ({ ...s, status: 'done', done_at: `2027-02-0${i + 1}T09:00:00Z` })),
];
const gruppe = (/** @type {string} */ code, /** @type {string} */ label) => ({ code, label, bereich: 'ergotherapie', aktiv: true, hoechstmenge: 10, untergruppen: ['a', 'b', 'c'],
  icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_auto_select: [], icd_ranges: [], icd_enforcement: 'warn', sort: 1 });

/** Attrappe mit Gedächtnis: Schreiben auf Sitzungen und Termine wirkt, alles andere wird nur gezählt. */
const einschub = `
Object.assign(tabellen, ${JSON.stringify({ prescriptions: verordnungen, prescription_sessions: sitzungen, bookings: termine, booking_leistungen: [], podologie_behandlungen: [], diagnosegruppen: [gruppe('EN1', 'ZNS-Schädigungen'), gruppe('SB1', 'Wirbelsäule, Gelenke')] })});
tabellen.services = ${JSON.stringify(dienste)}.map((d) => ({ ...tabellen.services[0], ...d }));
for (const [id, geb] of ${JSON.stringify([[PETRA, '2019-05-05'], [KARL, '2009-03-20']])}) { const l = tabellen.leads.find((x) => x.id === id); l.geburtsdatum = geb; l.birth_date = geb; }
const frisch = () => {
  const t = tabellen, leadVon = (id) => clone(t.leads.find((l) => l.id === id) || null);
  const flach = (r, ...weg) => Object.fromEntries(Object.entries(r).filter(([k]) => !weg.includes(k)));
  const rx = t.prescriptions.map((r) => { const l = leadVon(r.patient_id); return { ...flach(r, 'prescription_sessions', 'leads'), owner_id: OWNER, user_id: OWNER, patient_name: l.name, rezept_typ: 'standard', is_blanko: false, is_lhb_bvb: false,
    rezeptart: 'kassen', abrechnung_status: null, zuzahlung_befreit: false, hausbesuch: false, is_dringend: false, krankenkasse: l.krankenkasse, krankenkasse_ik: '101575519', kostentraeger_ik: '101575519', versichertennummer: l.versichertennummer, doctor_name: 'Dr. med. Erfunden', leads: l }; });
  const bk = t.bookings.map((b) => flach(b, 'prescription_sessions', 'leads', 'services'));
  const se = t.prescription_sessions.map((s) => flach(s, 'bookings', 'prescriptions'));
  t.prescription_sessions = se.map((s) => ({ ...s, bookings: bk.find((b) => b.id === s.booking_id) || null, prescriptions: rx.find((r) => r.id === s.prescription_id) || null }));
  t.prescriptions = rx.map((r) => ({ ...r, prescription_sessions: t.prescription_sessions.filter((s) => s.prescription_id === r.id) }));
  t.bookings = bk.map((b) => { const l = leadVon(b.lead_id); return { ...b, customer_name: l?.name, customer_phone: l?.phone, leads: l, services: t.services.find((s) => s.id === b.service_id) || null, prescription_sessions: t.prescription_sessions.filter((s) => s.booking_id === b.id) }; });
};
frisch();
window.__e6f = { setze: (id, mehr) => { Object.assign(tabellen.prescriptions.find((r) => r.id === id), mehr); frisch(); }, stand: () => clone({ bookings: tabellen.bookings, sessions: tabellen.prescription_sessions }),
  termineAn: (rumpf) => { const neu = rumpf.slots.map((s, i) => { const start = new Date(s.date + 'T' + s.time + ':00'); return { id: 'serie-' + i, user_id: s.employeeId, owner_id: OWNER, employee_id: s.employeeId, business_id: null, lead_id: rumpf.leadId, service_id: rumpf.serviceId,
    start_time: start.toISOString(), end_time: new Date(+start + rumpf.duration * 6e4).toISOString(), status: 'confirmed', hausbesuch: false, notes: null, created_at: new Date().toISOString() }; }); tabellen.bookings.push(...neu); frisch(); return neu; } };
window.__rsAntwort = ({ tabelle, filter, schreib, daten, art }) => {
  if (!schreib || !['prescription_sessions', 'booking_leistungen'].includes(tabelle)) return;
  const zeilen = Array.isArray(daten) ? daten : [daten]; let r;
  if (schreib === 'update') { r = tabellen[tabelle].filter((z) => filter.every((f) => f(z))); r.forEach((z) => Object.assign(z, daten)); }
  else if (schreib === 'delete') r = [];
  else { r = zeilen.map((z, i) => ({ id: 'neu-' + tabellen[tabelle].length + '-' + i, booking_id: null, ...z })).filter((z) => tabelle !== 'prescription_sessions' || !tabellen[tabelle].some((x) => x.prescription_id === z.prescription_id && x.session_number === z.session_number)); tabellen[tabelle].push(...r); }
  const ids = r.map((z) => ({ id: z.id })); frisch();
  return { data: art === 'liste' ? ids : ids[0] || null, error: null };
};
`;
const fixtureAnpassen = (/** @type {string} */ f) => {
  const neu = f.replace("sector: 'podologie'", "sector: 'ergotherapie'")
    .replace('__rsAntwort({ tabelle: this.tabelle,', '__rsAntwort({ filter: this.filter, tabelle: this.tabelle,')
    .replace('      log.rpc.push(name);\n', "      log.rpc.push(name);\n      if (name === 'search_diagnosen') return { data: ['I69.4', 'M19.9', 'G80.0'].filter((c) => String(args.p_q || '').startsWith(c)).map((code) => ({ kind: 'icd', code, titel: 'Erfundener Titel', bereich: args.p_bereich, terminal: true, in_sector: true })), error: null };\n")
    .replace('const wertAn = ', `${einschub}\nconst wertAn = `);
  for (const m of ["sector: 'ergotherapie'", 'filter: this.filter,', "name === 'search_diagnosen'", 'window.__e6f = ']) assert.ok(neu.includes(m), `Fixture-Anker fehlt: ${m}`);
  return neu;
};

const server = await starteServer(process.env.PROBE_WURZEL ? { wurzel: process.env.PROBE_WURZEL } : {});
const browser = await starteBrowser();
let anzahl = 0, ladezeit = 0;
const ok = (/** @type {string} */ was) => { anzahl++; console.log(`ok   ${was}`); };
const bild = async (page, name) => { if (process.env.PROBE_BILD) await page.screenshot({ path: join(process.env.PROBE_BILD, `${name}.png`), animations: 'disabled' }); };
const rahmen = async (page, name) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) <= 1, `${name}: Seite läuft seitlich über`);
/** Teilbefreiung wie der Server sie meldet: der 18. Geburtstag liegt in der Serie, ein Rest bleibt offen. */
const SOLL = { quelle: 'verordnet', einheiten: 10, brutto: 592.7, abzug: 0, guthaben: 0, unbekannt: false };
const soll = { [VO.kind]: { ...SOLL, soll: 0, forderung: 0, prozent: 0, pauschale: 0, befreit: true }, [VO.geburtstag]: { ...SOLL, soll: 32.79, forderung: 32.79, prozent: 17.79, pauschale: 15, befreit: false },
  [VO.begonnen]: { ...SOLL, quelle: 'erbracht', einheiten: 3, brutto: 177.81, soll: 27.79, abzug: 69.3, forderung: 0, prozent: 17.79, pauschale: 10, befreit: false } };

async function seite({ erlaubt, ...o }) {
  const auf = () => oeffneDashboard(browser, { basis: server.basis, design: 'neu', hoehe: 900, uhr: UHR, fixtureAnpassen, ...o });
  // Nur das Laden der Seite darf auf einem ausgelasteten Rechner einmal wiederholt werden; es wird gezählt und genannt.
  const app = await auf().catch((e) => { if (!/page\.goto: Timeout/.test(e.message)) throw e; ladezeit++; return auf(); });
  const { page } = app; page.setDefaultTimeout(20000);
  const post = /** @type {{weg: string, rumpf: any}[]} */ ([]);
  const antworte = async (r) => {
    const q = r.request(), weg = new URL(q.url()).pathname, rumpf = q.postData() ? q.postDataJSON() : null;
    if (weg.includes('/zuzahlung/soll/')) return r.fulfill({ json: soll[weg.split('/').at(-1)] || { ...SOLL, soll: 74.3, forderung: 74.3, prozent: 59.3, pauschale: 15, befreit: false } });
    if (q.method() === 'GET') return r.fallback();
    post.push({ weg: `${q.method()} ${weg}`, rumpf });
    if (weg.endsWith('/zuzahlung/korrektur') && rumpf.neue_einheiten === 5) return r.fulfill({ json: { neuBetrag: 39.65, saldo_eur: 69.3, guthaben: 0, restforderung: 0, guthaben_vorhanden_eur: 41.51, guthaben_zuviel_eur: 11.86, hinweis: MEHR_GUTHABEN } });
    if (weg.endsWith('/zuzahlung/korrektur')) return r.fulfill({ json: { neuBetrag: 27.79, saldo_eur: 69.3, guthaben: 41.51, restforderung: 0 } });
    if (weg.endsWith('/termin-pruefen')) return r.fulfill({ json: { konflikte: [], vorschlaege: [] } });
    if (weg.endsWith('/batch-create-explicit')) { const created = await page.evaluate((b) => /** @type {any} */ (window).__e6f.termineAn(b), rumpf); return r.fulfill({ json: { created, conflicts: [], count: created.length } }); }
    if (weg.endsWith('/arzt/resolve')) return r.fulfill({ json: { arzt_id: null, arzt: null, created: false, enriched: [] } });
    if (weg.endsWith('/menge-bestaetigen')) {
      // Wie der Server: Die Mengenklärung bleibt als bestätigter Hinweis gespeichert.
      await page.evaluate(([id, warnings]) => /** @type {any} */ (window).__e6f.setze(id, { status: 'confirmed', warnings }), [VO.ueber, MENGE.map((w) => ({ ...w, art: 'hinweis', bestaetigt: true }))]);
      return r.fulfill({ json: { success: true, status: 'confirmed', hoechstens: 10, heilmittel_items: DECKEL, entwurf_gruende: [] } });
    }
    if (weg.endsWith('/menge-neu-rechnen')) {
      if (post.filter((p) => p.weg.endsWith('/menge-neu-rechnen')).length === 1) return r.fulfill({ status: 503, json: { error: 'Der Server ist gerade nicht erreichbar. Bitte noch einmal versuchen.' } });
      const items = zwei(4, 6, false, [4, 6]);
      await page.evaluate(([id, heilmittel_items]) => /** @type {any} */ (window).__e6f.setze(id, { heilmittel_items }), [VO.veraltet, items]);
      return r.fulfill({ json: { success: true, status: 'confirmed', anzahl_einheiten: 10, heilmittel_items: items, updated_at: '2027-02-10T09:16:00Z' } });
    }
    if (/\/api\/rezept\//.test(weg)) return r.fulfill({ json: { success: true, prescription_id: weg.split('/').at(-1), status: rumpf.proceed_anyway ? 'parsed' : 'confirmed', updated_at: '2027-02-10T09:16:00Z', entwurf_gruende: [] } });
    return r.fallback();
  };
  await page.route('**/api/**', antworte);
  return Object.assign(app, { post, beobachtung: konsoleBeobachten(page, { erlaubt }) });
}
const MEHR_GUTHABEN = 'Aus dieser Verordnung gibt es schon 41,51 € Guthaben, das sind 11,86 € mehr, als jetzt zusteht. Es wurde nichts gelöscht, bitte prüfen.';
async function zu(app, was) {
  assert.deepEqual(app.protokoll.seitenfehler, [], `${was}: Seitenfehler`); assert.deepEqual(app.beobachtung.fehler, [], `${was}: Konsole`);
  await app.kontext.close();
}

async function speichern({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page, post } = app;
  const oeffne = async (id) => {
    await wechsle(page, 'verordnungen');
    await page.evaluate((i) => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click(), id);
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await page.locator('#vordDetailContent #rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await page.locator('#vordDetailContent #rzMaskeWrap').waitFor();
    await page.waitForFunction(() => !/** @type {any} */ (document.getElementById('rzSaveBtn')).dataset.patientLoading && /** @type {any} */ (document.getElementById('rzDg')).value);
    await page.evaluate(() => { const u = /** @type {any} */ (document.getElementById('rzUnterschrift')); if (!u.checked) u.click(); });
    await ruhe(page, 300);
  };
  const dialog = page.locator('#confirmModal');
  const patch = () => post.filter((p) => p.weg.startsWith('PATCH /api/rezept/'));

  // Punkte 1 und 2: Ausstellung 04.01., erste Sitzung 12.01., heute 10.02.; I69.4 trägt nur einen Hinweis.
  await oeffne(VO.erbracht);
  await page.locator('#rzSaveBtn').click();
  await page.waitForFunction(() => !/** @type {any} */ (document.getElementById('confirmModal')).hidden || /aktualisiert/.test(document.getElementById('toastContainer')?.textContent || ''));
  if (await dialog.isVisible()) assert.fail(`${name}: Rückfrage trotz erbrachter Sitzung: ${(await dialog.innerText()).slice(0, 400)}`);
  assert.equal(patch().length, 1);
  assert.equal(!!patch()[0].rumpf.proceed_anyway, false, 'bestätigt gespeichert');
  assert.doesNotMatch(JSON.stringify(patch()[0].rumpf), /2027-01-12/, 'abgeleiteter Beginn geht nie mit');
  await page.locator('#rzPruefErgebnis', { hasText: 'I69.4' }).waitFor();
  assert.doesNotMatch(await page.locator('#rzPruefErgebnis').innerText(), /nicht mehr gültig/);
  await page.locator('#rzPruefErgebnis').scrollIntoViewIfNeeded(); await rahmen(page, name);
  await bild(page, `${name}-1-bestaetigt-hinweis-bleibt`);
  ok(`${name}: erbrachte Verordnung nach Tag 28 und I69.4 bestätigt gespeichert, Hinweis bleibt`);

  // Unzulässiges Heilmittel bleibt Entwurf.
  // Am Handy führt der Pfeil der Kopfleiste zurück: erst zur Kurzansicht, dann zur Liste.
  for (const knopf of breite < 700 ? ['.topbar .px-back-btn', '.topbar .px-back-btn'] : ['#vordDetailClose']) { await page.locator(knopf).click(); await ruhe(page, 400); }
  await oeffne(VO.falsch);
  await page.locator('#rzSaveBtn').click();
  await dialog.waitFor({ state: 'visible' });
  assert.match(await dialog.innerText(), /Als Entwurf speichern\?/);
  await bild(page, `${name}-2-unzulaessig-entwurf`);
  assert.equal(patch().length, 1, 'vor der Bestätigung nichts gesendet');
  ok(`${name}: unzulässiges Heilmittel fragt weiter nach dem Entwurf`);
  await zu(app, name);
}

async function serie({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page, post } = app;
  const karte = page.locator(`#bkVeroCards .bk-vero-card[data-rx-id="${VO.serie}"]`), feld = page.locator('#bkSelectedRxId');
  const stapel = () => post.filter((p) => p.weg.endsWith('/batch-create-explicit'));
  await wechsle(page, 'calendar');
  await page.evaluate(() => document.getElementById('calAddBookingBtn')?.click());
  await page.locator('#bkCustomerSearch').fill('Otto Platzhalter');
  await page.locator(`#bkCustomerList li[data-id="${OTTO}"]`).click();
  await karte.waitFor();
  await page.waitForFunction((id) => /** @type {any} */ (document.getElementById('bkSelectedRxId')).value === id, VO.serie, { timeout: 8000 }).catch(() => assert.fail(`${name}: einzige offene Verordnung ist nicht vorausgewählt`));
  assert.equal(await karte.getAttribute('aria-pressed'), 'true');
  ok(`${name}: einzige offene Verordnung ist vorausgewählt`);

  await page.locator('#bkStart').fill('2027-02-09T11:00');
  await page.waitForFunction(() => !/** @type {any} */ (document.getElementById('bkSelectedRxId')).value);
  assert.equal(await karte.getAttribute('aria-pressed'), 'false', 'Karte ist sichtbar nicht gewählt');
  assert.match(await page.locator('#bkSessionPickerInfo').innerText(), /Ausstellungsdatum/);
  await page.locator('#bkSessionPickerInfo').scrollIntoViewIfNeeded();
  await bild(page, `${name}-3-start-zu-frueh`);
  if (await page.locator('#bookingModal details.bk-mehr:not([open]) summary').count()) await page.locator('#bookingModal details.bk-mehr:not([open]) summary').first().click();
  await page.locator('#bkSeriesToggle').check();
  await page.locator('#bkSeriesRecurrence').selectOption('1x pro Woche');
  await page.locator('#bkAnzahl').fill('10');
  await page.locator('#bkSaveBtn').click();
  const meldung = page.getByText(/Verordnung nicht zugeordnet/).first(); await meldung.waitFor();
  assert.equal(await meldung.evaluate((e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!t && (e === t || e.contains(t)); }), true, 'Meldung ist wirklich zu sehen, nicht unter der Fußleiste');
  assert.equal(stapel().length, 0, 'Riegel: keine Serie ohne Zuordnung');
  await rahmen(page, name); await bild(page, `${name}-4-riegel`);
  ok(`${name}: Start vor Ausstellung löst die Karte, Speichern hält an`);

  await page.locator('#bkStart').fill('2027-02-11T11:00');
  await page.waitForFunction((id) => /** @type {any} */ (document.getElementById('bkSelectedRxId')).value === id, VO.serie);
  assert.equal(await karte.getAttribute('aria-pressed'), 'true', 'ohne neuen Klick wieder gewählt');
  assert.equal(await page.locator('#bkAnzahl').inputValue(), '10');
  await karte.scrollIntoViewIfNeeded(); await bild(page, `${name}-5-wieder-verbunden`);
  await page.locator('#bkSaveBtn').click();
  await page.getByRole('button', { name: 'Auswahl übernehmen', exact: true }).click();
  await page.locator('#bookingModal').waitFor({ state: 'hidden' });
  await page.waitForFunction((id) => /** @type {any} */ (window).__e6f.stand().sessions.filter((s) => s.prescription_id === id && s.booking_id).length === 10, VO.serie);
  const s = await page.evaluate(() => /** @type {any} */ (window).__e6f.stand());
  const serienTermine = s.bookings.filter((b) => b.id.startsWith('serie-')).map((b) => b.id).sort();
  assert.equal(serienTermine.length, 10);
  assert.deepEqual(s.sessions.filter((x) => x.prescription_id === VO.serie).map((x) => x.booking_id).sort(), serienTermine);
  assert.equal(await feld.inputValue() === '' || stapel().length === 1, true);
  ok(`${name}: nach Datumskorrektur alle 10 Termine verknüpft`);
  await zu(app, name);
}

async function kind({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page } = app;
  const oeffne = async (wer) => {
    await wechsle(page, 'calendar');
    if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
    await ruhe(page, 400);
    await page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: wer }).first().click();
    await page.locator('#bkRxGeldZeile').filter({ hasText: /€|befreit/ }).waitFor();
    await ruhe(page, 500);
    await page.locator('#bkRxGeldZeile').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  };
  const warn = page.locator('#bkRxZuzahlungWarn');
  await oeffne('Petra');
  await bild(page, `${name}-6-kind-befreit`);
  assert.match(await page.locator('#bkRxGeldZeile').innerText(), /befreit/i);
  if (await warn.isVisible()) assert.doesNotMatch(await warn.innerText(), /offen|Kassieren/, `${name}: „befreit“ und „offen“ zugleich`);
  ok(`${name}: Kind unter 18, beide Zeilen sagen „befreit“`);
  await page.locator('#bkActionModal').getByRole('button', { name: /^(Zurück|✕)/ }).filter({ visible: true }).first().click();
  await oeffne('Karl');
  await bild(page, `${name}-7-geburtstag-in-serie`);
  assert.match(await page.locator('#bkRxGeldZeile').innerText(), /32,79/);
  assert.match(await warn.innerText(), /offen/); assert.match(await warn.innerText(), /Kassieren/);
  await rahmen(page, name);
  ok(`${name}: 18. Geburtstag in der Serie bleibt kassierbar`);

  // Begonnen übernommen und abgebrochen: 3 × 5,93 + 10 = 27,79 € fällig, 69,30 € kassiert → 41,51 € zu viel.
  await page.locator('#bkActionModal').getByRole('button', { name: /^(Zurück|✕)/ }).filter({ visible: true }).first().click();
  await oeffne('Maria');
  await page.locator('#bkRxGeldZeile').filter({ hasText: /41,51.€ zu viel/ }).waitFor();
  assert.match(await warn.innerText(), /Nichts zu kassieren/); assert.doesNotMatch(await warn.innerText(), /offen|Kassieren\b/);
  await rahmen(page, name); await bild(page, `${name}-8-zu-viel-kassiert`);
  await warn.locator('[data-zuzahl="korrektur"]').click();
  const fenster = page.locator('#_zkModal [role=dialog]');
  await fenster.getByText('41,51').first().waitFor();
  const text = (await fenster.innerText()).replace(/\s+/g, ' ');
  for (const teil of ['0 von 7', 'Im alten System erbracht 3 von 10 Einheiten', 'Vorbelegt mit 3 Einheiten, davon 3 aus dem alten System.', 'Bereits kassiert 69,30', 'Neuer Betrag 27,79']) assert.ok(text.includes(teil), `${name}: ${teil} fehlt in ${text}`);
  assert.equal(await fenster.locator('#_zkEinheiten').inputValue(), '3');
  const passt = () => fenster.evaluate((e) => [...e.querySelectorAll('*')].every((k) => !k.getClientRects().length || k.getBoundingClientRect().right <= document.documentElement.clientWidth));
  assert.equal(await passt(), true, `${name}: Korrekturfenster passt`);
  assert.equal(await fenster.locator('#_zkHinweis').isVisible(), false, `${name}: ohne vorhandenes Guthaben kein Hinweis`);
  await bild(page, `${name}-9-korrektur`);
  // Zweite Korrektur mit 5 Einheiten: Das alte Guthaben ist nun zu hoch, das steht im Fenster.
  await fenster.locator('#_zkEinheiten').fill('5');
  await fenster.locator('#_zkHinweis', { hasText: MEHR_GUTHABEN }).waitFor({ state: 'visible' });
  assert.equal(await passt(), true, `${name}: Korrekturfenster mit Hinweis passt`);
  await bild(page, `${name}-10-korrektur-hinweis`);
  ok(`${name}: zu viel Kassiertes steht in der Geldzeile und im Korrekturfenster`);
  await zu(app, name);
}

/** Verordnung in voller Ansicht öffnen und zurück zur Liste. @param {any} app @param {{ breite: number, name: string }} o */
function verordnungsweg(app, { breite, name }) {
  const { page } = app;
  const detail = page.locator('#vordDetailContent');
  const oeffne = async (/** @type {string} */ id) => {
    await wechsle(page, 'verordnungen');
    await page.evaluate(() => /** @type {any} */ (document.querySelector('#vordFilter [data-filter="alle"]'))?.click());
    await page.locator(`#vordTbody [data-vord-id="${id}"]`).click();
    const auf = page.locator('#vordKurz [data-ga-akt="oeffnen"]');
    await detail.locator('#rzMaskeWrap').or(auf).first().waitFor();
    if (await auf.isVisible()) await auf.click();
    await detail.locator('#rzMaskeWrap').waitFor().catch(async (e) => { await bild(page, `${name}-FEHLER`); throw new Error(`${id}: ${e.message} ${app.protokoll.seitenfehler} ${app.beobachtung.fehler}`); }); await ruhe(page, 500);
  };
  const zurueck = async () => { for (const knopf of breite < 700 ? ['.topbar .px-back-btn', '.topbar .px-back-btn'] : ['#vordDetailClose']) { await page.locator(knopf).click(); await ruhe(page, 400); } };
  return { detail, oeffne, zurueck };
}

/** Mehr verordnet als zulässig: 12 verordnet, 10 zulässig, 3 im alten System → 7 Termine in Praxura (E6e). */
async function menge({ breite, theme, name }) {
  const app = await seite({ breite, theme }); const { page, post } = app;
  const { detail, oeffne, zurueck } = verordnungsweg(app, { breite, name });
  const knopf = detail.locator('[data-menge-bestaetigen] button');

  await oeffne(VO.ueber);
  assert.equal(await knopf.innerText(), 'Höchstens 10 abrechnen');
  assert.doesNotMatch(await detail.innerText(), /78xxx|Altbestand/, `${name}: kein Podologie-Satz`);
  await knopf.scrollIntoViewIfNeeded(); await rahmen(page, name); await bild(page, `${name}-11-menge-offen`);
  await knopf.click();
  await page.getByText('Bestätigt. Höchstens 10 Einheiten werden abgerechnet.').first().waitFor();
  assert.equal(post.filter((p) => p.weg.endsWith('/menge-bestaetigen')).length, 1);
  const angelegt = await page.evaluate((id) => /** @type {any} */ (window).__e6f.stand().sessions.filter((s) => s.prescription_id === id).length, VO.ueber);
  assert.equal(angelegt, 7, `${name}: 10 zulässige minus 3 alte`);
  await ruhe(page, 500); assert.equal(await knopf.count(), 0, 'nach der Bestätigung kein Knopf mehr');
  await detail.getByText('12 verordnet, 10 abrechenbar', { exact: true }).waitFor();
  assert.equal(await detail.getByText('Bitte prüfen', { exact: true }).count(), 0, `${name}: nach der Bestätigung nichts mehr zu prüfen`);
  await detail.getByText('12 verordnet, 10 abrechenbar', { exact: true }).scrollIntoViewIfNeeded(); await rahmen(page, name);
  await bild(page, `${name}-12-menge-bestaetigt`);
  ok(`${name}: 12 verordnet, bestätigt mit 10, 7 Sitzungen angelegt`);

  await zurueck(); await oeffne(VO.altEntwurf);
  assert.equal(await knopf.innerText(), 'Nur die zulässige Menge abrechnen');
  await knopf.scrollIntoViewIfNeeded(); await bild(page, `${name}-13-altfall-entwurf`);
  await zurueck(); await oeffne(VO.altBestaetigt);
  assert.equal(await knopf.count(), 0); assert.equal(await page.locator('#rzAnzahl').inputValue(), '10');
  await rahmen(page, name);
  ok(`${name}: Altfälle öffnen, Entwurf mit 12 bestätigbar, bestätigte 10 unverändert`);

  // Am Termin: 3 alte und 6 neue sind erbracht, der offene Termin ist der letzte.
  await wechsle(page, 'calendar');
  if (!await page.locator('.px-kal').isVisible()) await page.locator('.cal-view-btn[data-view="day"]').click();
  await ruhe(page, 400);
  const block = page.locator('#dvColsWrap .dv-booking-block').filter({ hasText: 'Erika' }).first();
  await block.click();
  await page.locator('#bkRxRemainingText').filter({ hasText: '9 von 10 Behandlungen erbracht — noch 1 offen' }).waitFor();
  assert.equal(await page.locator('#bkRxLetzterTermin').isVisible(), true, `${name}: letzte Behandlung angesagt`);
  await page.locator('#bkRxRemainingText').evaluate((e) => e.scrollIntoView({ block: 'center' }));
  await rahmen(page, name); await bild(page, `${name}-14-termin-letzte-behandlung`);
  ok(`${name}: Terminfenster zählt gegen 10 und sagt die letzte Behandlung an`);
  await zu(app, name);
}

/** 6 doppelt + 6 bei höchstens 10: neun Einheiten in sieben Terminen, die zehnte wird genannt. Danach „Neu berechnen“. */
async function neuRechnen({ breite, theme, name }) {
  const app = await seite({ breite, theme, erlaubt: [{ muster: /status of 503/, grund: 'absichtlicher Fehlversuch beim Neuberechnen' }] }); const { page, post } = app;
  const { detail, oeffne, zurueck } = verordnungsweg(app, { breite, name });
  await oeffne(VO.doppelt);
  const satz = detail.locator('[data-rest-einheit]');
  assert.equal(await satz.innerText(), '1 Einheit bleibt übrig, sie ergibt keinen ganzen Doppeltermin.');
  assert.equal(await detail.locator('[data-menge-neu]').count(), 0);
  await satz.evaluate((e) => e.scrollIntoView({ block: 'center' })); await rahmen(page, name); await bild(page, `${name}-15-rest-einheit`);
  ok(`${name}: übrige Einheit steht an der Verordnung`);

  await zurueck(); await oeffne(VO.veraltet);
  const knopf = detail.locator('[data-menge-neu]'), fehler = detail.locator('[data-menge-neu-fehler]');
  const anzahl = () => page.evaluate((id) => /** @type {any} */ (window).__e6f.stand().sessions.filter((s) => s.prescription_id === id).length, VO.veraltet);
  assert.ok((await knopf.boundingBox())?.height >= 44, `${name}: Knopf mindestens 44 px hoch`);
  await knopf.click();
  await fehler.filter({ hasText: 'nicht erreichbar' }).waitFor();
  assert.deepEqual([await knopf.isEnabled(), await anzahl()], [true, 9]);
  await knopf.evaluate((e) => e.scrollIntoView({ block: 'center' })); await rahmen(page, name); await bild(page, `${name}-16-neu-berechnen-fehler`);
  await knopf.click();
  await page.getByText('Abrechenbare Menge neu berechnet.').first().waitFor();
  await ruhe(page, 500);
  assert.deepEqual([await knopf.count(), await anzahl(), post.filter((p) => p.weg.endsWith('/menge-neu-rechnen')).length], [0, 10, 2]);
  await rahmen(page, name); await bild(page, `${name}-17-neu-berechnet`);
  ok(`${name}: Neu berechnen, erst Fehler, dann 10 statt 9 Sitzungen`);
  await zu(app, name);
}

const groessen = (process.env.PROBE_BREITEN || '1280,1280d,390,390d,820,1180d').split(',').map((b) => ({ breite: parseInt(b, 10), theme: b.endsWith('d') ? 'dunkel' : 'hell' }));
const auftraege = groessen.flatMap((g) => [speichern, serie, kind, menge, neuRechnen].filter((f) => !process.env.PROBE_NUR || process.env.PROBE_NUR.split(',').includes(f.name)).map((f) => () => f({ ...g, name: `${g.breite}-${g.theme}` }).catch((e) => { throw new Error(`${f.name} ${g.breite}-${g.theme}: ${e.message}`); })));
const rot = /** @type {string[]} */ ([]);
try {
  await Promise.all(Array.from({ length: Number(process.env.PROBE_PARALLEL || 2) }, async () => { for (let a = auftraege.shift(); a; a = auftraege.shift()) await a().catch((e) => rot.push(e.message)); }));
} finally { await browser.close(); await server.stop(); }
for (const r of rot) console.error(`FEHLER ${r}`);
console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot, ${ladezeit} Ladevorgänge wiederholt`);
if (rot.length) process.exitCode = 1;
