/** Ergo, Scheibe E6f, im echten Dashboard mit erfundenen Daten: erbrachte Verordnung nach Tag 28 speichern,
 *  Hinweis ohne Entwurf, Serie behält ihre Verordnung, Zuzahlungszeile beim Kind,
 *  begonnen übernommene Verordnung: zu viel kassiert und Zuzahlungskorrektur (E11a).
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
const VO = { erbracht: vo(1), falsch: vo(2), serie: vo(3), kind: vo(4), geburtstag: vo(5), begonnen: vo(6) };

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
const sitzung = (/** @type {string} */ id, /** @type {number} */ n, /** @type {any} */ mehr = {}) => ({ id: `6${id.slice(1, -3)}${id.at(-1)}${String(n).padStart(2, '0')}`, owner_id: OWNER, prescription_id: id, session_number: n, heilmittel_index: 0, status: 'planned', done_at: null, booking_id: null, created_at: '2027-02-01T08:00:00Z', ...mehr });
const zehn = (/** @type {string} */ id) => Array.from({ length: 10 }, (_, i) => sitzung(id, i + 1));
const termin = (/** @type {number} */ n, /** @type {string} */ lead, /** @type {string} */ von, /** @type {string} */ bis, mehr = {}) => ({ id: `40000000-0000-4000-8000-0000000009${String(n).padStart(2, '0')}`,
  user_id: OWNER, owner_id: OWNER, employee_id: OWNER, business_id: null, lead_id: lead, service_id: MFB?.id, start_time: von, end_time: bis, status: 'confirmed', hausbesuch: false, notes: null, created_at: '2027-02-01T08:00:00Z', ...mehr });
const termine = [
  termin(1, ERIKA, '2027-01-12T09:00:00Z', '2027-01-12T09:45:00Z', { status: 'completed' }),
  termin(2, PETRA, '2027-02-10T12:00:00Z', '2027-02-10T12:45:00Z'), termin(3, KARL, '2027-02-10T14:00:00Z', '2027-02-10T14:45:00Z'),
  termin(4, ALT, '2027-02-10T10:00:00Z', '2027-02-10T10:45:00Z'),
];
const sitzungen = [
  sitzung(VO.erbracht, 1, { status: 'done', done_at: '2027-01-12T09:45:00Z', booking_id: termine[0].id }), ...zehn(VO.erbracht).slice(1), ...zehn(VO.falsch), ...zehn(VO.serie),
  sitzung(VO.kind, 1, { booking_id: termine[1].id }), ...zehn(VO.kind).slice(1), sitzung(VO.geburtstag, 1, { booking_id: termine[2].id }), ...zehn(VO.geburtstag).slice(1),
  sitzung(VO.begonnen, 1, { booking_id: termine[3].id }), ...zehn(VO.begonnen).slice(1, 7),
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
window.__e6f = { stand: () => clone({ bookings: tabellen.bookings, sessions: tabellen.prescription_sessions }),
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

async function seite(o) {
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
    if (/\/api\/rezept\//.test(weg)) return r.fulfill({ json: { success: true, prescription_id: weg.split('/').at(-1), status: rumpf.proceed_anyway ? 'parsed' : 'confirmed', updated_at: '2027-02-10T09:16:00Z', entwurf_gruende: [] } });
    return r.fallback();
  };
  await page.route('**/api/**', antworte);
  return Object.assign(app, { post, beobachtung: konsoleBeobachten(page) });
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

const groessen = (process.env.PROBE_BREITEN || '1280,1280d,390,390d,820,1180d').split(',').map((b) => ({ breite: parseInt(b, 10), theme: b.endsWith('d') ? 'dunkel' : 'hell' }));
const auftraege = groessen.flatMap((g) => [speichern, serie, kind].filter((f) => !process.env.PROBE_NUR || process.env.PROBE_NUR.split(',').includes(f.name)).map((f) => () => f({ ...g, name: `${g.breite}-${g.theme}` }).catch((e) => { throw new Error(`${f.name} ${g.breite}-${g.theme}: ${e.message}`); })));
const rot = /** @type {string[]} */ ([]);
try {
  await Promise.all(Array.from({ length: Number(process.env.PROBE_PARALLEL || 2) }, async () => { for (let a = auftraege.shift(); a; a = auftraege.shift()) await a().catch((e) => rot.push(e.message)); }));
} finally { await browser.close(); await server.stop(); }
for (const r of rot) console.error(`FEHLER ${r}`);
console.log(`${anzahl} geprüft, ${rot.length} Abläufe rot, ${ladezeit} Ladevorgänge wiederholt`);
if (rot.length) process.exitCode = 1;
