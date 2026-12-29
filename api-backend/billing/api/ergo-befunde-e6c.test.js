// Befunde aus dem Browser-Durchstich der Ergotherapie (E6c): Zuzahlungsquittung (B7), echte Positionsnummern
// statt „X4102“ (B6), Beträge der Vorschau = Kassendatei (B2), Begleitzettel speichern und neu erzeugen (B4).
// Fall A und B gegen die Handrechnung: 74,30/518,40 und 93,00/686,80. Echter Router und echtes Supabase-SDK,
// HTTP nur synthetisch (wie gemischte-praxis.test.js).
import test, { after, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

process.env.SUPABASE_URL = 'http://ergo-e6c.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
const ID = 'aaaaaaaa-0000-0000-0000-000000000001';
const AB = 'bbbbbbbb-0000-0000-0000-000000000001';
const IK = '108310400';
/** @type {any} */
const lage = {};
/** @param {any} [extra] */
const setze = (extra = {}) => Object.assign(lage, {
  sektor: 'ergotherapie', profil: {}, rx: null, behandlungen: [], belege: [], belegFehler: false, korrekturen: [], ab: null, zeilen: [], leads: [],
  uploads: [], uploadFehler: false, headerTreffer: true, geschrieben: [], recht: [], zuordnungen: [], userId: 'inhaber', rechtFehler: false,
  speicher: new Map(), entfernt: [], entfernenFehler: false, kopfFehler: false, wettlauf: null, ...extra,
});
setze();
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Ergotherapie Müßig',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Köln', phone: '0123', ik_number: '801234561', steuernummer: '11/222/33333' };
/** @param {any} body @param {number} [status] */
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const methode = options.method || 'GET';
  if (url.pathname === '/auth/v1/user') return json({ id: lage.userId, aud: 'authenticated' });
  if (url.pathname.startsWith('/storage/v1/object/') && methode === 'DELETE') {
    const { prefixes } = JSON.parse(options.body);
    lage.entfernt.push(...prefixes);
    if (lage.entfernenFehler) return json({ statusCode: '500', error: 'Internal', message: 'weg' }, 500);
    for (const pfad of prefixes) lage.speicher.delete(pfad);
    return json(prefixes.map((/** @type {string} */ name) => ({ name })));
  }
  if (url.pathname.startsWith('/storage/v1/object/')) {
    const text = Buffer.from(options.body).toString('utf8');
    const pfad = decodeURIComponent(url.pathname.replace('/storage/v1/object/abrechnungen/', ''));
    const upsert = new Headers(options.headers).get('x-upsert') === 'true';
    lage.uploads.push({ pfad: url.pathname, typ: new Headers(options.headers).get('content-type'), text, upsert });
    if (lage.uploadFehler) return json({ statusCode: '415', error: 'invalid_mime_type', message: 'mime type not supported' }, 400);
    if (lage.speicher.has(pfad) && !upsert) return json({ statusCode: '409', error: 'Duplicate', message: 'The resource already exists' }, 400);
    lage.speicher.set(pfad, text);
    if (lage.wettlauf) await lage.wettlauf.warte();
    return json({ Id: 'x', Key: 'k' });
  }
  if (methode !== 'GET') lage.geschrieben.push({ pfad: url.pathname, suche: url.search, body: options.body ? JSON.parse(options.body) : null });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  const seite = (/** @type {any[]} */ l) => json(Number(url.searchParams.get('offset')) ? [] : l);
  if (url.pathname === '/rest/v1/rpc/get_my_permissions') return lage.rechtFehler ? json({ message: 'synthetic failure' }, 500) : json(lage.recht.includes(JSON.parse(options.body).p_business_id) ? [{ module: 'abrechnung', has_access: true }] : []);
  if (url.pathname === '/rest/v1/employee_business_assignments') return json(lage.zuordnungen.map((/** @type {string} */ business_id) => ({ business_id })));
  if (url.pathname === '/rest/v1/businesses') return json(lage.zuordnungen.map((/** @type {string} */ id) => ({ id })));
  if (url.pathname === '/rest/v1/profiles') return zeile({ ...PROFIL, id: lage.userId, sector: lage.sektor, ...lage.profil, ...(lage.wettlauf ? { street: lage.wettlauf.strasse() } : {}) });
  if (url.pathname === '/rest/v1/prescriptions') return zeile(lage.rx);
  if (url.pathname === '/rest/v1/podologie_behandlungen') return seite(lage.behandlungen);
  if (url.pathname === '/rest/v1/zuzahlung_korrekturen') return seite(lage.korrekturen);
  if (url.pathname === '/rest/v1/belegliste') return lage.belegFehler ? json({ message: 'weg' }, 500) : json(lage.belege.map((/** @type {number} */ b) => ({ prescription_id: ID, amount_eur: b })));
  if (url.pathname === '/rest/v1/abrechnung' && methode === 'PATCH') {
    if (lage.kopfFehler) return json({ message: 'weg' }, 500);
    const treffer = lage.headerTreffer;
    if (lage.wettlauf) lage.headerTreffer = false; // `begleitzettel_path is null` trifft nur beim Ersten
    return json(treffer ? [{ id: AB }] : []);
  }
  if (url.pathname === '/rest/v1/abrechnung') return lage.ab ? zeile(lage.ab) : json([]);
  if (url.pathname === '/rest/v1/abrechnung_zeile') return url.searchParams.get('abrechnung_id') ? (url.searchParams.get('limit') === '1' ? json(lage.zeilen.slice(0, 1)) : seite(lage.zeilen)) : json([]);
  if (url.pathname === '/rest/v1/leads') return seite(lage.leads);
  if (url.pathname === '/rest/v1/kostentraeger') return zeile({ ik: IK, name: 'Testkasse' });
  if (url.pathname === '/rest/v1/terapeut_zertifikat') return zeile({ ik_nummer: '801234561' });
  return json([]);
});
const { default: router, mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { default: zuzahlungRouter } = await import('./zuzahlung.routes.js');
const { calcAbrechnungsfallTotals } = await import('../dta/builder.js');
const app = express();
app.use(express.json(), router, zuzahlungRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

/** @param {string} methode @param {string} pfad */
async function ruf(methode, pfad, body = undefined) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}${pfad}`, { method: methode,
    headers: { Authorization: 'Bearer synthetic', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const text = await res.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch (_e) { /* HTML */ }
  return { status: res.status, text, daten };
}
/** @param {string} position @param {string} text @param {any} [extra] */
const verordnung = (position, text, extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo', heilmittel_position: position, heilmittel: text, abrechnung_status: 'bereit',
  entlassmanagement: false, entlassungsdatum: null, rezeptart: 'kassen', anzahl_einheiten: 10, ausstellungsdatum: '2027-01-04', zuzahlung_befreit: false, befreiungen: [],
  kostentraeger_ik: IK, krankenkasse_ik: IK, icd10: 'G81.0', diagnosegruppe: 'EN2', frequenz: '1x pro Woche', leitsymptomatik: ['a'],
  leads: { first_name: 'Mia', last_name: 'Müßig', geburtsdatum: '1960-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: sitzungen(10), ...extra,
});
/** @param {number} n @param {any} [extra] */
const sitzungen = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `s${i}`, session_number: i + 1, status: 'done', heilmittel_index: 0,
  done_at: new Date(Date.UTC(2027, 0, 11 + 7 * i, 9)).toISOString(), ...extra }));
const FALL_A = verordnung('X4102', 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung');
const FALL_B = verordnung('X4104', 'X4104 – Ergoth. Hirnleistungstraining: Einzelbehandlung',
  { hausbesuch: true, hausbesuch_ort: 'soziale_einrichtung', prescription_sessions: sitzungen(10, { bookings: { hausbesuch: true } }) });

/** Beträge der Quittungszeilen in Cent und der erhaltene Betrag. @param {string} html */
function quittung(html) {
  const cent = (/** @type {string} */ s) => Math.round(Number(s.replace(/\./g, '').replace(',', '.').replace('−', '-')) * 100);
  const tabelle = html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>'));
  const zeilen = [...tabelle.matchAll(/<td class="num">([−-]?[\d.]+,\d\d)\s*€/g)].map(m => cent(m[1]));
  const erhalten = /Erhaltener Betrag:<\/span>\s*<span>([−-]?[\d.]+,\d\d)/.exec(html);
  return { summe: zeilen.reduce((a, b) => a + b, 0), erhalten: erhalten ? cent(erhalten[1]) : null, zeilen };
}
const QUITTUNG = `/prescription/${ID}/rechnung?type=rzg_quittung`;

test('B7 Quittung Fall A und B: Zeilen ergeben den erhaltenen Betrag, 74,30 und 93,00', async () => {
  for (const [rx, soll] of /** @type {Array<[any, number]>} */ ([[FALL_A, 7430], [FALL_B, 9300]])) {
    for (const belege of [[], [soll / 100]]) {
      setze({ rx, belege });
      const r = await ruf('GET', QUITTUNG);
      assert.equal(r.status, 200, r.text.slice(0, 200));
      const q = quittung(r.text);
      assert.deepEqual([q.summe, q.erhalten], [soll, soll], rx.heilmittel);
      assert.match(r.text, /Je Verordnungsblatt \(§ 61 SGB V\)/);
      assert.match(r.text, /Zuzahlung nach § 32 Abs\. 2 und § 61 SGB V/);
      assert.doesNotMatch(r.text, /Rezeptgebühren gem/);
    }
  }
});

test('B7 Teilzahlung: nur das Gezahlte ist erhalten, der Rest steht als offen da', async () => {
  setze({ rx: FALL_A, belege: [20] });
  const r = await ruf('GET', QUITTUNG);
  const q = quittung(r.text);
  assert.deepEqual([r.status, q.summe, q.erhalten], [200, 2000, 2000], r.text.slice(0, 200));
  assert.match(r.text, /Noch nicht gezahlt/);
  assert.match(r.text, /Teilzahlung/);
  assert.doesNotMatch(r.text, /Empfang der Zuzahlung bestätigt/);
});

test('B7 kein Beleg über 0 €: befreit, Kind, Zahlung vollständig storniert', async () => {
  for (const [name, extra] of /** @type {Array<[string, any]>} */ ([
    ['befreit', { rx: { ...FALL_A, zuzahlung_befreit: true } }],
    ['Kind', { rx: { ...FALL_A, leads: { ...FALL_A.leads, geburtsdatum: '2018-05-01' } } }],
    ['storniert', { rx: FALL_A, belege: [74.3, -74.3] }],
  ])) {
    setze(extra);
    const r = await ruf('GET', QUITTUNG);
    assert.equal(r.status, 422, `${name}: ${r.text.slice(0, 200)}`);
    assert.match(r.text, /keine Zuzahlung/, name);
    assert.doesNotMatch(r.text, /<html/);
  }
});

test('B7 Korrektur und Überzahlung: eigene Zeile, Summe stimmt', async () => {
  const korrekturen = [{ id: 'k', prescription_id: ID, alt_betrag_eur: 74.3, neu_betrag_eur: 40, grund_code: 'sonstiges', erfasst_am: '2027-03-20T10:00:00Z' }];
  setze({ rx: FALL_A, korrekturen, belege: [40] });
  let r = await ruf('GET', QUITTUNG);
  let q = quittung(r.text);
  assert.deepEqual([q.summe, q.erhalten], [4000, 4000]);
  assert.match(r.text, /Korrektur der Zuzahlung/);
  setze({ rx: FALL_A, korrekturen, belege: [74.3] });
  r = await ruf('GET', QUITTUNG);
  q = quittung(r.text);
  assert.deepEqual([q.summe, q.erhalten], [7430, 7430]);
  assert.match(r.text, /Mehr gezahlt als fällig/);
});

test('B7 Vorleistung (Altsystem): nicht als hier erhalten ausgegeben', async () => {
  setze({ rx: { ...FALL_A, zuzahlung_altsystem_eur: 30 } });
  const r = await ruf('GET', QUITTUNG);
  const q = quittung(r.text);
  assert.deepEqual([q.summe, q.erhalten], [4430, 4430]);
  assert.match(r.text, /Bereits früher gezahlt oder verrechnet/);
});

test('B7 Kassenbuch nicht lesbar: keine Quittung', async () => {
  setze({ rx: FALL_A, belegFehler: true });
  assert.equal((await ruf('GET', QUITTUNG)).status, 500);
});

test('B7 Physio und Podologie: gleicher Betrag wie bisher, jetzt mit Pauschale', async () => {
  setze({ sektor: 'physiotherapy', rx: { ...FALL_A, therapie_bereich: 'physio', heilmittel_position: 'X0501', heilmittel: 'X0501 – Krankengymnastik', diagnosegruppe: 'WS' } });
  let q = quittung((await ruf('GET', QUITTUNG)).text);
  assert.deepEqual([q.summe, q.erhalten], [4550, 4550]);   // 10 × 3,05 (Preisliste 2027) + 15
  setze({ sektor: 'podologie', rx: { ...FALL_A, therapie_bereich: 'podo', heilmittel_position: '78010', prescription_sessions: [] },
    behandlungen: [{ id: 'b1', verordnung_id: ID, behandlungsdatum: '2026-12-07', hpnr_codes: ['78010'] }] });
  q = quittung((await ruf('GET', QUITTUNG)).text);
  assert.deepEqual([q.summe, q.erhalten], [1361, 1361]);
});

test('B6 Quittung und Zuzahlungsrechnung zeigen 54102, 54104 und 59953, nie den Platzhalter', async () => {
  for (const [rx, nummern] of /** @type {Array<[any, string[]]>} */ ([[FALL_A, ['54102']], [FALL_B, ['54104', '59953']]])) {
    setze({ rx });
    const q = await ruf('GET', QUITTUNG);
    // Vor der ersten Sitzung: Zuzahlungsrechnung als Vorschau, ohne dass etwas gespeichert wird.
    setze({ rx: { ...rx, prescription_sessions: [] } });
    const zu = await ruf('GET', `/prescription/${ID}/zuzahlungsrechnung`);
    for (const r of [q, zu]) {
      assert.equal(r.status, 200, r.text.slice(0, 200));
      for (const n of nummern) assert.ok(r.text.includes(`<td>${n}</td>`), n);
      assert.doesNotMatch(r.text, /\bX\d{4}\b/);
    }
    assert.deepEqual(lage.geschrieben, []);
  }
  setze({ sektor: 'logopaedie', rx: { ...FALL_A, therapie_bereich: 'stimme', heilmittel_position: 'X3103', heilmittel: 'X3103 – Stimmtherapie', diagnosegruppe: 'ST1' } });
  const logo = await ruf('GET', QUITTUNG);
  assert.ok(logo.text.includes('<td>33103</td>'), logo.text.slice(0, 200));
});

test('B2 Vorschau = Kassendatei: Fall A 592,70/74,30/518,40 und Fall B 779,80/93,00/686,80', async () => {
  const faelle = /** @type {Array<[any, number[]]>} */ ([[FALL_A, [592.7, 74.3, 518.4]], [FALL_B, [779.8, 93, 686.8]]]);
  for (const [rx, erwartet] of faelle) {
    setze({ rx });
    const { daten } = await ruf('GET', `/zuzahlung/soll/${ID}`);
    const datei = calcAbrechnungsfallTotals(/** @type {any} */ (mapPrescriptionToDtaShape(structuredClone(rx), rx.leads, null, null, 'ergotherapie')));
    assert.deepEqual([datei.brutto, datei.gesZuzahlung, datei.netto], erwartet, 'Kassendatei');
    assert.deepEqual([daten.datei.brutto, daten.datei.zuzahlung], erwartet.slice(0, 2), 'Vorschau');
    assert.deepEqual([daten.brutto, daten.soll], erwartet.slice(0, 2));
  }
});

test('Entlassfrage offen: Zuzahlung am Empfang bleibt möglich, nur die Kassendatei hält an', async () => {
  const offen = { ...FALL_A, entlassmanagement: null };
  setze({ rx: offen });
  const { status, daten } = await ruf('GET', `/zuzahlung/soll/${ID}`);
  assert.deepEqual([status, daten.soll, daten.datei], [200, 74.3, { brutto: 592.7, zuzahlung: 74.3 }]);
  assert.throws(() => mapPrescriptionToDtaShape(structuredClone(/** @type {any} */ (offen)), offen.leads, null, null, 'ergotherapie'), { status: 422, code: 'ERGO_ENTLASSMERKMAL_UNGEKLAERT' });
});

test('B2 unvollständig oder von Hand korrigiert: `datei` folgt der Kassendatei, `soll` bleibt der Anspruch', async (t) => {
  // Feste Uhr: Ab dem 71. Tag Pause gäbe es keinen vollen Anspruch mehr (E8a).
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-02-22T11:00:00Z') });
  t.after(() => mock.timers.reset());
  const korrekturen = [{ id: 'k', prescription_id: ID, alt_betrag_eur: 74.3, neu_betrag_eur: 40, grund_code: 'sonstiges', erfasst_am: '2027-03-20T10:00:00Z' }];
  for (const [rx, extra] of /** @type {Array<[any, any]>} */ ([[{ ...FALL_A, prescription_sessions: sitzungen(4) }, {}], [FALL_A, { korrekturen }]])) {
    setze({ rx, ...extra });
    const { daten } = await ruf('GET', `/zuzahlung/soll/${ID}`);
    const datei = calcAbrechnungsfallTotals(/** @type {any} */ (mapPrescriptionToDtaShape(structuredClone(rx), rx.leads, null, null, 'ergotherapie')));
    assert.deepEqual(daten.datei, { brutto: datei.brutto, zuzahlung: datei.gesZuzahlung });
    assert.notEqual(daten.soll, daten.datei.zuzahlung);
  }
  setze({ rx: { ...FALL_A, prescription_sessions: [] } });
  assert.equal((await ruf('GET', `/zuzahlung/soll/${ID}`)).daten.datei, null, 'nichts erbracht: keine Kassendatei');
});

// ── B4 Begleitzettel ───────────────────────────────────────────────────────
const KOPF = { id: AB, owner_id: 'inhaber', business_id: null, kostentraeger_ik: IK, dateiname: 'EGEO0001', rechnungsnummer: '2027-W12-1', status: 'erstellt',
  storage_path: `inhaber/2027/03/${AB}/EGEO0001.dta`, begleitzettel_path: null, created_at: '2027-03-22T10:00:00Z' };
const STANDORT_KOPF = { ...KOPF, business_id: 'standort-a' };
const NEUER_PFAD = new RegExp(`^inhaber/2027/03/${AB}/begleitzettel-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\\.html$`);
/** @param {any} [extra] */
const abZeile = (extra = {}) => ({ id: 'z1', therapie_bereich: 'ergo', kostentraeger_ik: IK, karten_ik: IK, einzel_rechnungsnummer: '1', sort_order: 0, belegnummer: '7-1',
  patient_name: 'Mia Lena Müßig', verordnungsdatum: '2027-01-04', brutto_eur: 592.7, zuzahlung_eur: 74.3, netto_eur: 518.4, prescription_id: ID, ...extra });
const ZEILEN = [abZeile(), abZeile({ id: 'z2', sort_order: 1, belegnummer: '8-1', patient_name: 'Helga Winter', brutto_eur: 779.8, zuzahlung_eur: 93, netto_eur: 686.8, prescription_id: 'r2' })];

test('B4 Neu erzeugen: reiner Typ text/html, Umlaut bleibt, Pfad wird nur bei leerem Feld gesetzt', async () => {
  setze({ ab: KOPF, zeilen: ZEILEN });
  const r = await ruf('POST', `/abrechnung/${AB}/begleitzettel`);
  assert.equal(r.status, 200, r.text);
  const pfad = r.daten.begleitzettelPath;
  assert.match(pfad, NEUER_PFAD);
  assert.deepEqual(r.daten, { ok: true, begleitzettelPath: pfad });
  assert.equal(lage.uploads.length, 1);
  const [up] = lage.uploads;
  assert.ok(up.pfad.endsWith(pfad));
  assert.deepEqual([up.typ, up.upsert], ['text/html', false]);
  assert.deepEqual(lage.entfernt, []);
  assert.match(up.text, /<meta charset="utf-8">/i);
  for (const s of ['Müßig', 'Ergotherapie Müßig', '7-1', '8-1', '1.372,50', '167,30', '1.205,20', 'EGEO0001', '2027-W12-1:1']) assert.ok(up.text.includes(s), s);
  const patch = lage.geschrieben.find((/** @type {any} */ g) => g.pfad === '/rest/v1/abrechnung');
  assert.deepEqual(patch.body, { begleitzettel_path: pfad });
  assert.match(patch.suche, /begleitzettel_path=is\.null/);
});

// Rechte liegen am Standort der konkreten Datei; ohne Standort bleibt Zugriff Inhaberin vorbehalten.
const MITARBEITER = { id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' };
const ROUTEN_OHNE_RECHT = [
  ['GET', `/abrechnung/${AB}/zeilen`],
  ['POST', `/abrechnung/${AB}/belegnummern-nachtragen`],
  ['GET', `/abrechnung/${AB}/zahlung`],
  ['POST', `/abrechnung/${AB}/zahlung`],
  ['POST', `/abrechnung/${AB}/begleitzettel`],
  ['GET', `/abrechnung/${AB}/empfaenger-pruefung`],
  ['POST', `/abrechnung/${AB}/upload-zaa`, { contentBase64: '' }],
  ['POST', `/abrechnung/${AB}/mark-sent`, {}],
];
for (const [methode, pfad, body] of ROUTEN_OHNE_RECHT) {
  test(`${methode} ${pfad}: Mitarbeitende ohne Recht am Abrechnungsstandort werden abgewiesen`, async () => {
    setze({ userId: 'mitarbeiter', profil: MITARBEITER, ab: STANDORT_KOPF, recht: [] });
    const r = await ruf(methode, pfad, body);
    assert.equal(r.status, 403, r.text);
    assert.equal(r.daten.error, 'Keine Berechtigung für die Abrechnung.');
  });
}
test('Abrechnungsrecht an anderem Standort reicht nicht; Rechteabfragefehler bleibt geschlossen', async () => {
  setze({ userId: 'mitarbeiter', profil: MITARBEITER, ab: STANDORT_KOPF, recht: ['standort-b'] });
  assert.equal((await ruf('GET', `/abrechnung/${AB}/zahlung`)).status, 403);
  setze({ userId: 'mitarbeiter', profil: MITARBEITER, ab: STANDORT_KOPF, rechtFehler: true });
  assert.equal((await ruf('GET', `/abrechnung/${AB}/zahlung`)).status, 403);
});
test('Fremde Praxis bleibt gesperrt, auch wenn Standortrecht vorhanden ist', async () => {
  setze({ userId: 'mitarbeiter', profil: MITARBEITER, ab: { ...STANDORT_KOPF, owner_id: 'fremd' }, recht: ['standort-a'] });
  const r = await ruf('GET', `/abrechnung/${AB}/zahlung`);
  assert.equal(r.status, 403);
  assert.equal(r.daten.error, 'Nicht berechtigt');
});
test('Mitarbeitende mit Recht am Abrechnungsstandort können Zahlungsstand lesen', async () => {
  setze({ userId: 'mitarbeiter', profil: MITARBEITER, ab: STANDORT_KOPF, recht: ['standort-a'] });
  const r = await ruf('GET', `/abrechnung/${AB}/zahlung`);
  assert.equal(r.status, 200, r.text);
});
test('Datei ohne Standort bleibt Inhaberin vorbehalten', async () => {
  setze({ userId: 'mitarbeiter', profil: MITARBEITER, ab: KOPF, recht: ['standort-a'] });
  assert.equal((await ruf('GET', `/abrechnung/${AB}/zahlung`)).status, 403);
  setze({ ab: KOPF });
  assert.equal((await ruf('GET', `/abrechnung/${AB}/zahlung`)).status, 200);
});

test('B4 Neu erzeugen: schreibt nicht über einen vorhandenen, verworfenen oder fremden Beleg', async () => {
  for (const [name, extra, status] of /** @type {Array<[string, any, number]>} */ ([
    ['vorhanden', { ab: { ...KOPF, begleitzettel_path: 'inhaber/x/begleitzettel.html' } }, 409],
    ['verworfen', { ab: { ...KOPF, status: 'verworfen' } }, 409],
    ['ohne Datei', { ab: { ...KOPF, storage_path: null } }, 409],
    ['fremd', { ab: { ...KOPF, owner_id: 'andere' } }, 403],
    ['unbekannt', { ab: null }, 404],
    ['ohne Zeilen', { ab: KOPF, zeilen: [] }, 422],
    ['Mitarbeiter ohne Recht', { ab: { ...KOPF, owner_id: 'chef' }, profil: { role: 'employee', owner_id: 'chef' } }, 403],
  ])) {
    setze({ zeilen: ZEILEN, ...extra });
    const r = await ruf('POST', `/abrechnung/${AB}/begleitzettel`);
    assert.equal(r.status, status, `${name}: ${r.text}`);
    assert.deepEqual(lage.uploads, [], name);
    assert.ok(!lage.geschrieben.some((/** @type {any} */ g) => g.pfad === '/rest/v1/abrechnung'), name);
  }
});

test('B4 Neu erzeugen: es zählt das Recht am Standort der Abrechnung, ohne Standort nur die Inhaberin', async () => {
  const angestellt = { profil: { role: 'employee', owner_id: 'chef' }, zuordnungen: ['ort-a', 'ort-b'] };
  const chef = { ...KOPF, owner_id: 'chef', business_id: 'ort-a' };
  for (const [name, extra, status] of /** @type {Array<[string, any, number]>} */ ([
    ['Recht nur an B, Abrechnung an A', { ...angestellt, recht: ['ort-b'], ab: chef }, 403],
    ['Recht an A', { ...angestellt, recht: ['ort-a'], ab: chef }, 200],
    ['Recht an A und B, Abrechnung ohne Standort', { ...angestellt, recht: ['ort-a', 'ort-b'], ab: { ...chef, business_id: null } }, 403],
    ['Inhaberin mit Standort', { ab: { ...KOPF, business_id: 'ort-a' } }, 200],
    ['Inhaberin ohne Standort', { ab: KOPF }, 200],
    ['fremde Praxis, gleiches Recht', { ...angestellt, recht: ['ort-a'], ab: { ...chef, owner_id: 'andere' } }, 403],
  ])) {
    setze({ zeilen: ZEILEN, ...extra });
    const r = await ruf('POST', `/abrechnung/${AB}/begleitzettel`);
    assert.equal(r.status, status, `${name}: ${r.text}`);
    assert.equal(lage.uploads.length, status === 200 ? 1 : 0, name);
  }
});

/** Zwei Aufrufe, die beide hochgeladen haben, bevor einer den Kopf setzt; jeder mit eigenem Inhalt. */
function wettlauf() {
  let da = 0; let profile = 0;
  /** @type {() => void} */ let auf = () => {};
  const tor = new Promise(r => { auf = () => r(undefined); });
  return { warte: () => { if (++da === 2) auf(); return tor; }, strasse: () => `Weg-${++profile}` };
}

test('B4 zwei Aufrufe gleichzeitig: einer gewinnt, seine Datei bleibt unverändert, der andere räumt nur seine eigene weg', async () => {
  for (const entfernenFehler of [false, true]) {
    setze({ ab: KOPF, zeilen: ZEILEN, wettlauf: wettlauf(), entfernenFehler });
    const antworten = await Promise.all([1, 2].map(() => ruf('POST', `/abrechnung/${AB}/begleitzettel`)));
    assert.deepEqual(antworten.map(r => r.status).sort(), [200, 409], antworten.map(r => r.text).join());
    const sieger = antworten.find(r => r.status === 200)?.daten.begleitzettelPath;
    const pfade = lage.uploads.map((/** @type {any} */ u) => u.pfad.replace('/storage/v1/object/abrechnungen/', ''));
    assert.equal(new Set(pfade).size, 2, 'jeder Aufruf hat seine eigene Datei');
    assert.notEqual(lage.uploads[0].text, lage.uploads[1].text, 'die Attrappe unterscheidet die Inhalte');
    assert.deepEqual(lage.entfernt, pfade.filter((/** @type {string} */ x) => x !== sieger));
    assert.equal(lage.speicher.get(sieger), lage.uploads[pfade.indexOf(sieger)].text);
    assert.equal(lage.speicher.size, entfernenFehler ? 2 : 1);
    const registriert = lage.geschrieben.filter((/** @type {any} */ g) => g.pfad.endsWith('/artefakt_registriere_veroeffentlicht'));
    assert.deepEqual(registriert.map((/** @type {any} */ g) => g.body.p_items.map((/** @type {any} */ i) => [i.path, i.sha256])),
      [[[sieger, createHash('sha256').update(lage.speicher.get(sieger)).digest('hex')]]]);
  }
});

test('B4 Ausgang am Kopf unbekannt: die Datei bleibt liegen, sie könnte schon eingetragen sein', async () => {
  setze({ ab: KOPF, zeilen: ZEILEN, kopfFehler: true });
  const r = await ruf('POST', `/abrechnung/${AB}/begleitzettel`);
  assert.equal(r.status, 500, r.text);
  assert.deepEqual([lage.entfernt, lage.speicher.size], [[], 1]);
});

test('B4 Name: gedruckt wird der eingefrorene Name ungeteilt, auf dem Blatt und in der Umschlagliste', async () => {
  setze({ ab: KOPF, zeilen: [abZeile({ patient_name: 'Anna von der Heide' }),
    abZeile({ id: 'z2', einzel_rechnungsnummer: '2', karten_ik: '104212505', belegnummer: '8-1', patient_name: 'Ana María <López> García' }),
    abZeile({ id: 'z3', einzel_rechnungsnummer: '2', karten_ik: '104212505', sort_order: 1, belegnummer: '9-1', patient_name: null })] });
  const r = await ruf('POST', `/abrechnung/${AB}/begleitzettel`);
  assert.equal(r.status, 200, r.text);
  const { text } = lage.uploads[0];
  for (const soll of ['<td>Anna von der Heide</td>', '7-1 (Anna von der Heide)', '<td>Ana María &lt;López&gt; García</td>', '8-1 (Ana María &lt;López&gt; García)', '<td>—</td>', '9-1 (—)']) {
    assert.ok(text.includes(soll), soll);
  }
  assert.doesNotMatch(text, /Heide,|García,/);
});

test('B4 Neu erzeugen: Speichern scheitert → klare Meldung, kein Pfad', async () => {
  setze({ ab: KOPF, zeilen: ZEILEN, uploadFehler: true });
  const r = await ruf('POST', `/abrechnung/${AB}/begleitzettel`);
  assert.equal(r.status, 502, r.text);
  assert.equal(r.daten.error, 'Begleitzettel konnte nicht gespeichert werden.');
  assert.ok(!lage.geschrieben.some((/** @type {any} */ g) => g.pfad === '/rest/v1/abrechnung'));
});

test('B4 jeder Upload des Begleitzettels nutzt den reinen Typ, jede Erzeugung meldet den Fehler', () => {
  const lies = (/** @type {string} */ f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const routen = lies('./abrechnung.routes.js');
  for (const quelle of [routen, lies('./zuzahlungsforderung.routes.js')]) assert.doesNotMatch(quelle, /contentType:\s*'text\/html;/);
  assert.equal(routen.match(/begleitzettelFehler/g)?.length, 3, 'create, create-podologie und korrektur nennen den Fehler');
  // Auslieferung an den Browser behält den Zeichensatz.
  assert.match(lies('./artefakt-historie.js'), /'text\/html; charset=utf-8'/);
});
