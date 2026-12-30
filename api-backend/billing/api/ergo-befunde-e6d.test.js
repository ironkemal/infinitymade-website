// Prüflücken der Ergotherapie (E6d): Begleitzettel neu erzeugt = Begleitzettel der Dateierzeugung, und Geldfälle, in denen
// Vorschau, Kassendatei und Quittung centgleich sein müssen. Echter Router, echter Dateibau, echtes Supabase-SDK, HTTP nur
// synthetisch (wie ergo-befunde-e6c.test.js).
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://ergo-e6d.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
const ID = 'aaaaaaaa-0000-0000-0000-000000000001';
const IK = '108310400';
/** @type {{ rx: any, befreiungen: any[], belege: any[], sektor: string }} */
const lage = { rx: null, befreiungen: [], belege: [], sektor: 'ergotherapie' };
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Ergotherapie Müßig', sector: 'ergotherapie',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Köln', phone: '0123', ik_number: '801234561', steuernummer: '11/222/33333' };
/** @param {any} body */
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
console.warn = () => {}; // fehlende Papierannahmestelle der erfundenen Kassen
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  if (url.pathname === '/rest/v1/profiles') return zeile({ ...PROFIL, sector: lage.sektor });
  if (url.pathname === '/rest/v1/prescriptions') return zeile(lage.rx);
  if (url.pathname === '/rest/v1/zuzahlung_befreiung') return json(Number(url.searchParams.get('offset')) ? [] : lage.befreiungen);
  if (url.pathname === '/rest/v1/belegliste') return json(lage.belege);
  if (url.pathname === '/rest/v1/kostentraeger') return zeile({ ik: IK, name: 'Testkasse' });
  return json([]);
});
const { default: router, mapPrescriptionToDtaShape, baueBegleitzettel } = await import('./abrechnung.routes.js');
const { default: zuzahlungRouter } = await import('./zuzahlung.routes.js');
const { dateiAusZeilen } = await import('./begleitzettel-neu.routes.js');
const { buildDtaFile, calcAbrechnungsfallTotals } = await import('../dta/builder.js');
const { zeilenAusDta, betraegeFuerVerordnung } = await import('../utils/abrechnung-zeilen.js');
const { podoFixture } = await import('../dta/fixtures.js');
const { validateRezept } = await import('../../ai/validators/validate.js');
const { entwurfStand } = await import('../../lib/rezept-felder.js');
const { legsFuer, abrechnungscodeAusLegs, tarifkennzeichenAusLegs } = await import('../codes/legs.js');
const app = express();
app.use(express.json(), router, zuzahlungRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

// ── Begleitzettel: neu erzeugt = beim Erstellen der Datei erzeugt ──────────

/** Verordnung Nr. `nr` (Beleg `B-<nr>`, nr × 10 €) für Kostenträger und Karten-IK. @param {number} nr @param {string} kt @param {string} karte */
function dtaVerordnung(nr, kt, karte) {
  const p = /** @type {any} */ (structuredClone(podoFixture.prescriptions[0]));
  const legs = legsFuer('ergotherapie');
  Object.assign(p.patient, { belegnummer: `B-${nr}`, vorname: `Vor${nr}`, nachname: `Nach${nr}` });
  Object.assign(p.verordnung, { heilmittelBereich: '4', therapiefrequenz: '1', kostentraegerIk: kt, krankenkasseIk: karte, zuzahlungskennzeichen: '0' });
  p.tarif = { abrechnungscode: abrechnungscodeAusLegs(legs), tarifkennzeichen: tarifkennzeichenAusLegs(legs) };
  p.sessions = [{ positionsnummer: '54102', datumLeistung: '2026-08-27', anzahl: 1, einzelbetrag: nr * 10, zuzahlungProPos: 0 }];
  return p;
}

/**
 * Baut die Datei, friert die Zeilen ein, liest sie in der Reihenfolge der Datenbank (Nummer als Text) und druckt beide Zettel.
 * Einzige erlaubte Abweichung: „Nachname, Vorname“ beim Erstellen, „Vorname Nachname“ aus der eingefrorenen Zeile.
 * @param {Array<[string, string]>} belegung  je Verordnung Kostenträger und Karten-IK
 */
async function beideZettel(belegung) {
  const prescriptions = belegung.map(([kt, karte], i) => dtaVerordnung(i + 1, kt, karte));
  const dta = buildDtaFile(/** @type {any} */ ({ ...structuredClone(podoFixture), vkz: '01', rechnung: { ...podoFixture.rechnung, datum: '2026-08-28' }, prescriptions }));
  const kostentraegerIk = belegung[0][0];
  const zeilen = zeilenAusDta({ abrechnungId: 'ab', ownerId: 'inhaber', kostentraegerIk, dta, prescriptions, quellen: prescriptions.map((_, i) => ({ id: `rx${i}` })) })
    .map((z, i) => /** @type {any} */ ({ ...z, id: String(1000 - i) }));
  const text = (/** @type {any} */ a, /** @type {any} */ b) => (a < b ? -1 : a > b ? 1 : 0);
  zeilen.sort((a, b) => text(a.einzel_rechnungsnummer, b.einzel_rechnungsnummer) || a.sort_order - b.sort_order || text(a.id, b.id));
  const rahmen = { kk: { ik: kostentraegerIk, name: 'Testkasse' }, kostentraegerIk, now: new Date('2026-08-28T10:00:00Z'), praxis: { name: 'Ergotherapie Müßig', ik: '801234561' },
    sammelRechnungsnummer: '2026-W35-1', bereich: 'ergotherapie', eigenerAbrechnungscode: '26' };
  const belege = prescriptions.map(p => ({ belegnummer: p.patient.belegnummer, patient_nachname: p.patient.nachname, patient_vorname: p.patient.vorname,
    verordnungsdatum: p.verordnung.ausstellungsdatum, brutto: betraegeFuerVerordnung(p).brutto.toFixed(2) }));
  const neu = dateiAusZeilen(dta.filename, zeilen);
  return { dta, neu, erstellt: (await baueBegleitzettel({ ...rahmen, dta, belege })).replace(/(Nach\d+), (Vor\d+)/g, '$2 $1'), neuHtml: await baueBegleitzettel({ ...rahmen, ...neu }) };
}
/** Je Gruppe Nummer, Kassen, Summen und die Belege, auf die ihre Indizes zeigen. @param {any[]} gruppen @param {(i: number) => string} beleg */
const kern = (gruppen, beleg) => gruppen.map(g => ({ nr: g.einzelRechnungsnummer, kt: g.kostentraegerIk, karte: g.kartenIk, anzahl: g.prescriptionCount, summen: g.totals,
  belege: g.prescriptionIndices.map(beleg) }));

const KT = ['101000000', '102000000', '103000000'];
const karte = (/** @type {number} */ n) => String(104000000 + n);
test('Begleitzettel neu = beim Erstellen: elf Gesamtrechnungen, mehrere Karten-IK, gemischte Kostenträger', async () => {
  for (const [name, belegung, nummern] of /** @type {Array<[string, Array<[string, string]>, string]>} */ ([
    ['eine Gesamtrechnung', [[KT[0], karte(1)], [KT[0], karte(1)], [KT[0], karte(1)]], '0'],
    // Zwölf Verordnungen, elf Karten-IK: die letzte gehört noch zur ersten Gesamtrechnung.
    ['elf Gesamtrechnungen', [...Array.from({ length: 11 }, (_, i) => /** @type {[string, string]} */ ([KT[0], karte(i + 1)])), [KT[0], karte(1)]], '1 2 3 4 5 6 7 8 9 10 11'],
    // Kostenträger A mit zwei Karten-IK, B mit einer, verschachtelt eingegeben; dieselbe Karten-IK 1 auch bei B.
    ['mehrere Karten-IK, zwei Kostenträger', [[KT[0], karte(1)], [KT[1], karte(1)], [KT[0], karte(2)], [KT[1], karte(1)], [KT[0], karte(1)]], '1 2 3'],
    ['zwölf Gesamtrechnungen, drei Kostenträger', Array.from({ length: 24 }, (_, i) => /** @type {[string, string]} */ ([KT[i % 3], karte(i % 12)])), '1 2 3 4 5 6 7 8 9 10 11 12'],
  ])) {
    const { dta, neu, erstellt, neuHtml } = await beideZettel(belegung);
    const soll = kern(dta.gruppen, i => `B-${i + 1}`);
    assert.equal(soll.map(g => g.nr).join(' '), nummern, name);
    assert.deepEqual(kern(neu.dta.gruppen, i => neu.belege[i].belegnummer), soll, name);
    assert.equal(neuHtml, erstellt, name);
  }
});

test('Begleitzettel neu: zwei Kostenträger mit derselben Karten-IK ohne Einzelnummern bleiben zwei Gesamtrechnungen', async () => {
  // Je Kostenträger nur eine Karten-IK, also keine Sammelrechnung: beide Gesamtrechnungen tragen „0“. Ihre Reihenfolge
  // steht dann in keiner Spalte; verglichen werden Inhalt und Summen.
  const { dta, neu } = await beideZettel([[KT[0], karte(1)], [KT[1], karte(1)], [KT[0], karte(1)]]);
  const nachKasse = (/** @type {any[]} */ g) => [...g].sort((a, b) => Number(a.kt) - Number(b.kt));
  assert.equal(dta.gruppen.length, 2);
  assert.deepEqual(nachKasse(kern(neu.dta.gruppen, i => neu.belege[i].belegnummer)), nachKasse(kern(dta.gruppen, i => `B-${i + 1}`)));
});

// ── Geldfälle: Vorschau = Kassendatei = Quittung ───────────────────────────
// Sollwerte von Hand aus codes/ergo_positions.js, Preise ab 01.07.2026 (Zuzahlung je Position = 10 %, kaufmännisch gerundet):
//   54102  59,27 € → 5,927 → 5,93 €      54107  158,05 € → 15,805 → 15,81 €      54209  20,75 € → 2,075 → 2,08 €
// Dazu 15 € je Verordnungsblatt (erster Behandlungstag ab 01.01.2027), wenn der erste Behandlungstag zuzahlungspflichtig ist.

/** Behandlungstage: ab 11.01.2027 wöchentlich, Termin 4 ist der 01.02.2027. @param {number} n */
const sitzungen = (n) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, session_number: i + 1, status: 'done', heilmittel_index: 0,
  done_at: new Date(Date.UTC(2027, 0, 11 + 7 * i, 9)).toISOString() }));
/** @param {string} position @param {string} text @param {any} [extra] */
const verordnung = (position, text, extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo', heilmittel_position: position, heilmittel: text, abrechnung_status: 'bereit', status: 'completed',
  entlassmanagement: false, entlassungsdatum: null, rezeptart: 'kassen', anzahl_einheiten: 10, ausstellungsdatum: '2027-01-04', zuzahlung_befreit: false, befreiungen: [],
  kostentraeger_ik: IK, krankenkasse_ik: IK, icd10: 'M54.5', diagnosegruppe: 'SB1', frequenz: '1x wöchentlich', leitsymptomatik: ['a'],
  leads: { first_name: 'Mia', last_name: 'Müßig', geburtsdatum: '1960-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: sitzungen(10), ...extra,
});
const MFB = 'Motorisch-funktionelle Behandlung: Einzelbehandlung';

/** @param {string} pfad */
async function ruf(pfad) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}${pfad}`, { headers: { Authorization: 'Bearer synthetic' } });
  return { status: res.status, text: await res.text() };
}
/** @param {any} rx @param {any[]} [befreiungen] */
const kassendatei = (rx, befreiungen = []) =>
  mapPrescriptionToDtaShape(structuredClone({ ...rx, befreiungen }), rx.leads, null, null, 'ergotherapie');
/** Alle drei Wege in Cent. @param {any} rx @param {any[]} [befreiungen] */
async function dreiWege(rx, befreiungen = []) {
  const cent = (/** @type {number | string} */ n) => Math.round(Number(n) * 100);
  Object.assign(lage, { rx: structuredClone(rx), befreiungen });
  const vorschau = await ruf(`/zuzahlung/soll/${ID}`);
  assert.equal(vorschau.status, 200, vorschau.text);
  const { datei, soll } = JSON.parse(vorschau.text);
  const dta = calcAbrechnungsfallTotals(/** @type {any} */ (kassendatei(rx, befreiungen)));
  lage.rx = structuredClone(rx);
  const q = await ruf(`/prescription/${ID}/rechnung?type=rzg_quittung`);
  assert.equal(q.status, 200, q.text.slice(0, 200));
  const betraege = [...q.text.slice(q.text.indexOf('<tbody>'), q.text.indexOf('</tbody>')).matchAll(/<td class="num">([\d.]+,\d\d)\s*€/g)]
    .map(m => cent(m[1].replace(/\./g, '').replace(',', '.')));
  return { vorschau: [cent(datei.brutto), cent(datei.zuzahlung)], soll: cent(soll), datei: [cent(dta.brutto), cent(dta.gesZuzahlung), cent(dta.netto)],
    quittung: betraege.reduce((a, b) => a + b, 0) };
}
/** @param {any} ist @param {number} brutto @param {number} zuzahlung @param {string} name  Beträge in Cent */
const centgleich = (ist, brutto, zuzahlung, name) => assert.deepEqual(ist,
  { vorschau: [brutto, zuzahlung], soll: zuzahlung, datei: [brutto, zuzahlung, brutto - zuzahlung], quittung: zuzahlung }, name);

test('Geldfall a) Befreiung ab Termin 4 einer Zehner-Serie', async () => {
  // Brutto 10 × 59,27 = 592,70. Pflichtig sind Termin 1 bis 3: 3 × 5,93 = 17,79, dazu 15,00 je Blatt = 32,79. Netto 559,91.
  const befreiung = [{ id: 'b', patient_id: 'p', jahr: 2027, befreit_ab: '2027-02-01', befreit_bis: '2027-12-31' }];
  centgleich(await dreiWege(verordnung('X4102', MFB), befreiung), 59270, 3279, 'ab 01.02.2027');
  // Einen Tag später befreit: Termin 4 ist noch pflichtig, 4 × 5,93 + 15,00 = 38,72.
  centgleich(await dreiWege(verordnung('X4102', MFB), [{ ...befreiung[0], befreit_ab: '2027-02-02' }]), 59270, 3872, 'ab 02.02.2027');
});

test('Geldfall b) Doppelbehandlung laut Verordnung: zwei Einheiten am selben Tag', async () => {
  // Zehn Einheiten an fünf Tagen: 5 × 2 × 59,27 = 592,70; 5 × 2 × 5,93 = 59,30 + 15,00 = 74,30. Netto 518,40.
  centgleich(await dreiWege(verordnung('X4102', MFB, { doppelbehandlung: true, prescription_sessions: sitzungen(5) })), 59270, 7430, 'fünf Tage');
  // Neun Einheiten: am fünften Tag nur noch eine. 9 × 59,27 = 533,43; 9 × 5,93 = 53,37 + 15,00 = 68,37.
  centgleich(await dreiWege(verordnung('X4102', MFB, { doppelbehandlung: true, anzahl_einheiten: 9, prescription_sessions: sitzungen(5) })), 53343, 6837, 'ungerade Menge');
});

test('Geldfall c) mehr verordnet als Höchstmenge: ohne Bestätigung Entwurf, gerechnet wird nur die zulässige Menge', async () => {
  // SB1: höchstens 10 Einheiten. Bis zur Bestätigung „Höchstens 10 abrechnen“ bleibt die Verordnung Entwurf, und Entwürfe nimmt keine
  // Abrechnung an (409 VERORDNUNG_ENTWURF, verordnung-entwurf-routes.test.js). Mehr Erbrachtes hält die Kassendatei an (E6e, lib/ergo-mengendeckel.test.js).
  const stand = (/** @type {number} */ anzahl) => entwurfStand({ validation: validateRezept({ icd10: 'M54.5', diagnosegruppe: 'SB1', therapie_bereich: 'ergo',
    heilmittel_position: '54102', heilmittel: MFB, anzahl_einheiten: anzahl, frequenz: '1x wöchentlich', ausstellungsdatum: '2027-01-04', leitsymptomatik: '1000' }) });
  assert.equal(stand(12).entwurf, true);
  assert.match(stand(12).gruende.join(' '), /Von 12 verordneten Einheiten sind höchstens 10 abrechenbar/);
  assert.deepEqual(stand(10), { entwurf: false, gruende: [] });
  // Auf 10 korrigiert und bestätigt: 592,70 / 74,30 / 518,40. Eine elfte Behandlung nimmt weder Vorschau noch Kassendatei an.
  centgleich(await dreiWege(verordnung('X4102', MFB)), 59270, 7430, 'zehn Einheiten');
  const elf = verordnung('X4102', MFB, { prescription_sessions: sitzungen(11) });
  assert.throws(() => kassendatei(elf), { status: 422, code: 'HEILMITTEL_UEBER_MENGE' });
  Object.assign(lage, { rx: elf, befreiungen: [] });
  const vorschau = await ruf(`/zuzahlung/soll/${ID}`);
  assert.deepEqual([vorschau.status, JSON.parse(vorschau.text).code], [422, 'HEILMITTEL_UEBER_MENGE']);
});

test('Geldfall d) Rundungskante: 10 % der Position enden auf einem halben Cent', async () => {
  // Gerundet wird je Position, nicht aus der Summe (das wären 20,75).
  // 10 × 20,75 = 207,50; 10 × 2,08 = 20,80 + 15,00 = 35,80. Netto 171,70.
  centgleich(await dreiWege(verordnung('X4209', 'Motorisch-funktionelle Behandlung: Gruppenbehandlung')), 20750, 3580, '54209');
});

test('Nur einmal je Fall: Analyse und Beratung im Umfeld halten als Heilmittel der Verordnung auf jedem Geldweg an', async () => {
  for (const code of ['X4002', 'X4107', 'X4108', 'X4109', 'X4112']) {
    const rx = verordnung(code, 'Einmalige Leistung');
    assert.throws(() => kassendatei(rx), { status: 422, code: 'ERGO_POSITION_NUR_EINMAL' }, code);
    Object.assign(lage, { rx, befreiungen: [] });
    const vorschau = await ruf(`/zuzahlung/soll/${ID}`);
    assert.deepEqual([vorschau.status, JSON.parse(vorschau.text).code], [422, 'ERGO_POSITION_NUR_EINMAL'], code);
  }
});

test('Geldfall e) Kind wird während der Serie 18: Kassendatei hält an, davor und danach stimmen alle Wege', async () => {
  const geboren = (/** @type {string} */ geburtsdatum) => verordnung('X4102', MFB, { leads: { ...verordnung('X4102', MFB).leads, geburtsdatum } });
  // 18. Geburtstag am Termin 4 (01.02.2027) und am letzten Termin (15.03.2027): offene Vertragsfrage, keine Datei.
  for (const geburtsdatum of ['2009-02-01', '2009-03-15']) {
    assert.throws(() => kassendatei(geboren(geburtsdatum)), { status: 422, code: 'ZUZAHLUNG_ALTERSWECHSEL_OFFEN' }, geburtsdatum);
  }
  // 18 schon am ersten Termin: voll pflichtig, 10 × 5,93 + 15,00 = 74,30.
  centgleich(await dreiWege(geboren('2009-01-11')), 59270, 7430, 'am ersten Termin 18');
  // 18 erst am Tag nach dem letzten Termin: durchgehend frei, 0,00; über 0 € gibt es keine Quittung.
  const kind = geboren('2009-03-16');
  const dta = calcAbrechnungsfallTotals(/** @type {any} */ (kassendatei(kind)));
  assert.deepEqual([dta.brutto, dta.gesZuzahlung, dta.netto], [592.7, 0, 592.7]);
  Object.assign(lage, { rx: kind, befreiungen: [] });
  assert.deepEqual(JSON.parse((await ruf(`/zuzahlung/soll/${ID}`)).text).datei, { brutto: 592.7, zuzahlung: 0 });
  assert.equal((await ruf(`/prescription/${ID}/rechnung?type=rzg_quittung`)).status, 422);
});

// ── Korrektur 1, Punkt 2 und 3: Was die Kassendatei anhält, zeigt die Vorschau nicht als Betrag ──

/** Vorschau, Quittung und der Satz, mit dem die Kassendatei anhält (null = hält nicht an). @param {any} rx @param {any} [mehr] */
async function angehalten(rx, { befreiungen = [], belege = [], sektor = 'ergotherapie' } = {}) {
  let grund = null;
  try { mapPrescriptionToDtaShape(structuredClone({ ...rx, befreiungen }), rx.leads, null, null, sektor); }
  catch (e) { const f = /** @type {any} */ (e); assert.equal(f.status, 422, f.stack); grund = f.message; }
  const anfrage = async (/** @type {string} */ pfad) => { Object.assign(lage, { rx: structuredClone(rx), befreiungen, belege, sektor }); return ruf(pfad); };
  try {
    const v = await anfrage(`/zuzahlung/soll/${ID}`);
    assert.equal(v.status, 200, v.text);
    const { datei, dateiGrund, soll } = JSON.parse(v.text);
    return { grund, datei, dateiGrund, soll, quittung: await anfrage(`/prescription/${ID}/rechnung?type=rzg_quittung`) };
  } finally { Object.assign(lage, { belege: [], befreiungen: [], sektor: 'ergotherapie' }); }
}
const LOGO = { therapie_bereich: 'logo', heilmittel: 'Stimm-, Sprech- und Sprachtherapie', heilmittel_position: '33102', diagnosegruppe: 'ST1', icd10: 'R49.0' };
const leads18 = { ...verordnung('X4102', MFB).leads, geburtsdatum: '2009-02-01' };

for (const [bereich, extra] of /** @type {Array<[string, any]>} */ ([['Ergo', {}], ['Logo', LOGO]])) {
  test(`Alterswechsel ${bereich}: kein Betrag in der Vorschau, keine errechnete Quittung, Kassieren bleibt möglich`, async () => {
    const rx = verordnung('X4102', MFB, { leads: leads18, ...extra });
    const a = await angehalten(rx);
    assert.match(a.grund, /Volljährigkeit zwischen den Leistungen/);
    assert.deepEqual([a.datei, a.dateiGrund], [null, a.grund]);
    assert.ok(a.soll > 0, 'das Soll zum Kassieren bleibt');
    assert.deepEqual([a.quittung.status, a.quittung.text], [422, a.grund]);
    // Gebuchtes Geld wird quittiert, storniertes nicht.
    const b = await angehalten(rx, { belege: [{ amount_eur: 20 }] });
    assert.equal(b.quittung.status, 200, b.quittung.text.slice(0, 200));
    assert.match(b.quittung.text, /20,00/);
    const c = await angehalten(rx, { belege: [{ amount_eur: 20 }, { amount_eur: -20 }] });
    assert.deepEqual([c.quittung.status, /keine Zuzahlung angefallen oder eingegangen/.test(c.quittung.text)], [422, true]);
  });
}

test('Vorschau Ergo: mehrfacher Wechsel, fehlender Nachweis und fehlende Tage tragen den Satz der Kassendatei', async () => {
  const frei = (/** @type {string} */ ab, /** @type {string} */ bis) => ({ id: ab, patient_id: 'p', jahr: 2027, befreit_ab: ab, befreit_bis: bis });
  for (const [name, rx, befreiungen, satz] of /** @type {Array<[string, any, any[], RegExp]>} */ ([
    ['mehrfach', verordnung('X4102', MFB), [frei('2027-01-18', '2027-01-25'), frei('2027-02-15', '2027-12-31')], /wechselt während der Behandlung mehrmals/],
    ['Nachweis', verordnung('X4102', MFB, { ausstellungsdatum: '2026-12-28', zuzahlung_befreit: true }), [], /ohne gültigen Nachweis über den Jahreswechsel/],
    ['Tage', verordnung('X4102', MFB, { behandlungsbeginn: '2027-01-05' }), [], /Die Behandlung begann am 05\.01\.2027/],
  ])) {
    const a = await angehalten(rx, { befreiungen });
    assert.match(a.grund, satz, name);
    assert.deepEqual([a.datei, a.dateiGrund], [null, a.grund], name);
  }
});

test('Vorschau Ergo: mehr Einheiten als zulässig, kein Betrag; ohne Halt bleibt `dateiGrund` leer', async () => {
  const zwoelf = verordnung('X4102', MFB, { anzahl_einheiten: 12, prescription_sessions: sitzungen(12) });
  const a = await angehalten(zwoelf);
  assert.match(a.grund, /^Für SB1 sind höchstens 10 Einheiten abrechenbar, erbracht sind 12\. /);
  assert.deepEqual([a.datei, a.dateiGrund], [null, a.grund]);
  // Zwei offene Fragen zugleich: Vorschau und Kassendatei nennen dieselbe zuerst.
  const beides = await angehalten({ ...zwoelf, leads: leads18 });
  assert.match(beides.grund, /Volljährigkeit zwischen den Leistungen/);
  assert.deepEqual([beides.datei, beides.dateiGrund], [null, beides.grund]);
  // gkv-302 25.4: Das Kreuz allein hebt nichts auf, erst der Listeneintrag.
  const kreuz = await angehalten({ ...zwoelf, is_lhb_bvb: true, frequenz: '2x pro Woche' });
  assert.match(kreuz.grund, /^Diese Diagnose steht nicht auf der Liste für LHB\/BVB\. /);
  assert.deepEqual([kreuz.datei, kreuz.dateiGrund], [null, kreuz.grund]);
  const lhb = await angehalten({ ...zwoelf, icd10: 'G35.0', diagnosegruppe: 'EN2', is_lhb_bvb: true, frequenz: '2x pro Woche' });
  assert.deepEqual([lhb.grund, lhb.dateiGrund, lhb.datei?.brutto], [null, null, 711.24]);
});

test('Quittung Physio: Alterswechsel ohne Buchung wie bisher, der errechnete Betrag wird quittiert', async () => {
  const rx = verordnung('20501', 'KG', { therapie_bereich: 'physio', diagnosegruppe: 'WS', leads: leads18, anzahl_einheiten: 6, prescription_sessions: sitzungen(6), therapiefrequenz: '1', frequenz: '1x pro Woche' });
  const a = await angehalten(rx, { sektor: 'physiotherapy' });
  assert.ok(a.grund, 'auch die Physio-Datei hält an');
  assert.equal(a.quittung.status, 200, a.quittung.text.slice(0, 200));
});

// ── E8a: Die Pausenprüfung hält Privat- und BG-Verordnungen nicht an ──

test('Privat und BG, drei Einheiten im alten Programm und acht hier bei zehn verordneten: die Zuzahlungsabfrage antwortet', async () => {
  const hinweise = 'Aus Altsystem übernommen am 11.01.2027. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 08.01.2027.';
  for (const rezeptart of ['privat', 'bg']) {
    lage.rx = verordnung('X4102', MFB, { rezeptart, hinweise, behandlungsbeginn: '2027-01-05', prescription_sessions: sitzungen(8) });
    const r = await ruf(`/zuzahlung/soll/${ID}`);
    assert.equal(r.status, 200, `${rezeptart}: ${r.text}`);
    assert.deepEqual(JSON.parse(r.text).nicht_abrechenbar, [], rezeptart);
  }
});
