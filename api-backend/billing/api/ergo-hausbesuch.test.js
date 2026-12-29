// Ergotherapie: Hausbesuch, Zuzahlung am ersten Tag, Kassieren und Abbruch — von Hand gerechnet.
//
// Vertrag § 125 Ergotherapie, Anlage 2 (ab 01.07.2026): X4102 MFB 59,27 € / 5,93 € · X9952 häuslich 28,69 € / 2,87 € ·
// X9953 soziale Einrichtung 18,71 € / 1,87 €. Verordnungsblatt 10 €, ab Behandlungsbeginn 2027 15 €.
//   10 × MFB häuslich:  59,30 + 28,70 =  88,00 → 98,00 € (2026) · 103,00 € (2027)
//   10 × MFB im Heim:   59,30 + 18,70 =  78,00 → 88,00 € (2026) ·  93,00 € (2027)
//   Kind: 0 € · befreit ab Termin 4: 3 × (5,93 + 2,87) + 10 = 36,40 €
//   Abbruch, 10 bezahlt, 6 erbracht: 69,30 − 45,58 = 23,72 € zurück (= 4 × 5,93, Blattbetrag bleibt);
//   mit Hausbesuch häuslich 98,00 − 62,80 = 35,20 € zurück (= 4 × 8,80)
import test, { after, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://ergo-hausbesuch.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const ID = 'bbbbbbbb-0000-0000-0000-000000000001';
const IK = '108310400';
const originalFetch = globalThis.fetch;
/** @type {{ rolle: 'owner' | 'employee', rx: any, rxListe: any[], befreiungen: any[], korrekturen: any[], belege: any[], geschrieben: Array<{ pfad: string, body: any }> }} */
const lage = { rolle: 'owner', rx: null, rxListe: [], befreiungen: [], korrekturen: [], belege: [], geschrieben: [] };
/** @param {any} body */
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  const nutzer = lage.rolle === 'owner' ? 'inhaber' : 'empfang';
  if (url.pathname === '/auth/v1/user') return json({ id: nutzer, aud: 'authenticated' });
  const methode = options.method || 'GET';
  const body = options.body ? JSON.parse(options.body) : null;
  if (methode !== 'GET') lage.geschrieben.push({ pfad: url.pathname, body });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  const seite = (/** @type {any[]} */ z) => json(Number(url.searchParams.get('offset') || 0) ? [] : z);
  switch (url.pathname) {
    case '/rest/v1/profiles':
      // Empfang: Mitarbeiterkonto ohne Behandler-Kennzeichen (is_behandler false).
      return zeile(url.searchParams.get('id') === 'eq.empfang'
        ? { id: 'empfang', role: 'employee', owner_id: 'inhaber', is_active: true, is_behandler: false, sector: null }
        : { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', sector: 'ergotherapie' });
    case '/rest/v1/prescriptions': return url.searchParams.get('id')?.startsWith('eq.') ? zeile(lage.rx) : seite(lage.rxListe);
    case '/rest/v1/zuzahlung_befreiung': return seite(lage.befreiungen);
    case '/rest/v1/zuzahlung_korrekturen': return methode === 'POST' ? zeile({ id: 'k1', erfasst_am: '2026-12-14T10:00:00Z' }) : seite(lage.korrekturen);
    case '/rest/v1/zuzahlung_guthaben': return methode === 'POST' ? zeile({ id: 'g1' }) : json([]);
    case '/rest/v1/belegliste': return seite(lage.belege);
    case '/rest/v1/rpc/zuzahlung_beleg_buchen': {
      const beleg = { id: 'b' + lage.belege.length, beleg_nr: lage.belege.length + 1, type: 'zuzahlung', prescription_id: ID, amount_eur: body.p_betrag, created_at: '2026-12-14T10:00:00Z' };
      lage.belege.push(beleg);
      return json(beleg);
    }
    default: return json([]);
  }
});
const { default: router, mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { hausbesuchKonflikteErgo } = await import('../codes/ergo-hausbesuch-tag.js');
const { default: zuzahlungRouter } = await import('./zuzahlung.routes.js');
const { ermittleZuzahlungSoll } = await import('../zuzahlung/verordnung-soll.js');
const { haengeBefreiungenAn } = await import('../zuzahlung/tagesstatus.js');
const { betraegeFuerVerordnung } = await import('../utils/abrechnung-zeilen.js');
const { createClient } = await import('@supabase/supabase-js');
const supabase = /** @type {any} */ (createClient(process.env.SUPABASE_URL, 'synthetic-service-key', { auth: { persistSession: false } }));
const app = express();
app.use(express.json(), router, zuzahlungRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

/** @param {string} methode @param {string} pfad @param {any} [body] */
async function ruf(methode, pfad, body) {
  const res = await originalFetch(`http://127.0.0.1:${port}${pfad}`, { method: methode,
    headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  try { return { status: res.status, daten: JSON.parse(text), text }; } catch (_e) { return { status: res.status, daten: null, text }; }
}

/** n-ter Termin: montags ab `start`. @param {string} start @param {number} n */
const tag = (start, n) => new Date(Date.parse(`${start}T09:00:00Z`) + n * 7 * 86400000).toISOString();
/** Serie aus n Terminen, die ersten `erledigt` erbracht. @param {{ start?: string, n?: number, erledigt?: number, hb?: boolean }} [o] */
const serie = ({ start = '2026-07-06', n = 10, erledigt = 0, hb = true } = {}) => Array.from({ length: n }, (_, i) => ({
  id: `s${i + 1}`, session_number: i + 1, heilmittel_index: 0, status: i < erledigt ? 'done' : 'planned', done_at: i < erledigt ? tag(start, i) : null,
  bookings: { hausbesuch: hb, start_time: tag(start, i), status: i < erledigt ? 'completed' : 'confirmed' },
}));
/** @param {any} [extra] */
const mfb = (extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102',
  entlassmanagement: false, entlassungsdatum: null, abrechnung_status: null, rezeptart: 'kassen', anzahl_einheiten: 10, ausstellungsdatum: '2026-07-01', zuzahlung_befreit: false, is_blanko: false,
  hausbesuch: true, hausbesuch_ort: 'haeuslich', kostentraeger_ik: IK, krankenkasse_ik: IK, icd10: 'G81.0', diagnosegruppe: 'EN2', frequenz: '1x pro Woche',
  leitsymptomatik: ['a'], leads: { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: serie(), ...extra,
});
/** @param {any} rx @param {string} [heute] @param {any[]} [befreiungen] */
async function soll(rx, heute = '2026-07-06', befreiungen = []) {
  Object.assign(lage, { befreiungen, korrekturen: [], belege: [] });
  return ermittleZuzahlungSoll({ supabase, rx: structuredClone(rx), tenantId: 'inhaber', sector: 'ergotherapie', heute });
}
/** Summe, die die Kasse aus der Datei abzieht (gleiche Rechnung wie dta/builder.js). @param {any} rx @param {any[]} [befreiungen] */
async function datei(rx, befreiungen = []) {
  Object.assign(lage, { befreiungen });
  const kopie = structuredClone(rx);
  await haengeBefreiungenAn(supabase, 'inhaber', [kopie]);
  const d = /** @type {any} */ (mapPrescriptionToDtaShape(kopie, kopie.leads, null, null, 'ergotherapie'));
  return { d, zuzahlung: betraegeFuerVerordnung(d).zuzahlung };
}
/** @param {any} d @returns {Record<string, number>} */
const nachPosition = (d) => d.sessions.reduce((/** @type {any} */ m, /** @type {any} */ s) => ({ ...m, [s.positionsnummer]: (m[s.positionsnummer] || 0) + s.anzahl }), {});

const FAELLE = /** @type {Array<[string, any, string, any, number, any[]]>} */ ([
  // Name, Verordnung, Serienbeginn, erwartete Positionen, Betrag
  ['häuslich, Beginn 2026', {}, '2026-07-06', { 54102: 10, 59952: 10 }, 98, []],
  ['häuslich, Beginn 2027', { ausstellungsdatum: '2026-12-28' }, '2027-01-04', { 54102: 10, 59952: 10 }, 103, []],
  ['Heim, Beginn 2026', { hausbesuch_ort: 'soziale_einrichtung' }, '2026-07-06', { 54102: 10, 59953: 10 }, 88, []],
  ['Heim, Beginn 2027', { hausbesuch_ort: 'soziale_einrichtung', ausstellungsdatum: '2026-12-28' }, '2027-01-04', { 54102: 10, 59953: 10 }, 93, []],
  ['Tages-/Kurzzeitpflege, betreutes Wohnen', { hausbesuch_ort: 'tagespflege_kurzzeit_betreut' }, '2026-07-06', { 54102: 10, 59953: 10 }, 88, []],
  ['Kind', { leads: { ...mfb().leads, geburtsdatum: '2018-01-01' } }, '2026-07-06', { 54102: 10, 59952: 10 }, 0, []],
  ['ohne Hausbesuch', { hausbesuch: false, hausbesuch_ort: null }, '2026-07-06', { 54102: 10 }, 69.3, []],
]);

test('Soll am ersten Tag = Zuzahlung in der Kassendatei nach zehn Terminen, auf den Cent', async () => {
  for (const [name, extra, start, positionen, betrag, befreiungen] of FAELLE) {
    const heute = start;
    for (const erledigt of [0, 1, 6, 10]) {
      const s = await soll(mfb({ ...extra, prescription_sessions: serie({ start, erledigt }) }), heute, befreiungen);
      assert.equal(s.soll, betrag, `${name}, ${erledigt} erbracht`);
      assert.equal(s.unbekannt, false, name);
    }
    // Vor dem ersten Termin: nichts gebucht, die ganze Serie ist nur verordnet.
    assert.equal((await soll(mfb({ ...extra, prescription_sessions: [] }), heute, befreiungen)).soll, betrag, `${name}, ohne Termine`);
    const { d, zuzahlung } = await datei(mfb({ ...extra, prescription_sessions: serie({ start, erledigt: 10 }) }), befreiungen);
    assert.deepEqual(nachPosition(d), positionen, name);
    assert.equal(zuzahlung, betrag, `${name}: Kassendatei`);
  }
});

test('befreit ab Termin 4: drei Termine mit Hausbesuch und Verordnungsblatt bleiben zu zahlen', async () => {
  const ab = tag('2026-07-06', 3).slice(0, 10);
  const befreiungen = [{ id: 'z', patient_id: 'p', jahr: 2026, befreit_ab: ab, befreit_bis: '2026-12-31' }];
  const rx = mfb({ prescription_sessions: serie({ erledigt: 10 }) });
  assert.equal((await soll(rx, '2026-09-10', befreiungen)).soll, 36.4);
  assert.equal((await datei(rx, befreiungen)).zuzahlung, 36.4);
});

test('Ort fehlt oder ist unbekannt: Soll und Kassendatei halten mit Klartext an', async () => {
  for (const hausbesuch_ort of [null, '', 'garten', 'toString']) {
    const rx = mfb({ hausbesuch_ort, prescription_sessions: serie({ erledigt: 10 }) });
    const erwartet = { status: 422, code: 'HAUSBESUCH_ORT_FEHLT', message: /Ort des Hausbesuchs fehlt.*Verordnung/ };
    await assert.rejects(soll(rx), erwartet, String(hausbesuch_ort));
    await assert.rejects(datei(rx), erwartet, String(hausbesuch_ort));
    lage.rx = rx;
    const r = await ruf('POST', '/belegliste', { type: 'zuzahlung', amount_eur: 10, prescription_id: ID, zahlart: 'bar' });
    assert.equal(r.status, 422, r.text);
    assert.match(r.daten.error, /Ort des Hausbesuchs fehlt/);
  }
  // Kreuz fehlt oder Termin in der Praxis: der Ort spielt keine Rolle.
  assert.equal((await soll(mfb({ hausbesuch: false, hausbesuch_ort: null }))).soll, 69.3);
  assert.equal((await soll(mfb({ hausbesuch_ort: null, prescription_sessions: serie({ erledigt: 10, hb: false }) }))).soll, 69.3);
});

test('Logopädie ohne eigenen Eintrag hält an, statt eine Physio-Position abzurechnen', () => {
  const rx = mfb({ therapie_bereich: 'stimme', heilmittel_position: 'X3103', befreiungen: [], prescription_sessions: serie({ erledigt: 1 }) });
  assert.throws(() => mapPrescriptionToDtaShape(rx, rx.leads, null, null, 'logopaedie'), { status: 422, code: 'PREIS_POSITION_UNBEKANNT' });
});

test('Zwei Verordnungen eines Patienten: ein Hausbesuch je Tag, sonst hält die Kassendatei an', async () => {
  const a = mfb({ prescription_sessions: serie({ erledigt: 2, n: 2 }) });
  const b = mfb({ id: 'cccccccc-0000-0000-0000-000000000002', hausbesuch_ort: 'soziale_einrichtung', prescription_sessions: serie({ erledigt: 1, n: 1 }) });
  const pruefe = () => hausbesuchKonflikteErgo(supabase, { rxRows: [a], tenantId: 'inhaber', sektor: 'ergotherapie' });
  lage.rxListe = [a, b];
  const konflikt = (await pruefe()).get(ID);
  assert.equal(konflikt?.code, 'HAUSBESUCH_DOPPELT_AM_TAG');
  assert.match(konflikt?.message || '', /06\.07\.2026/);
  // Anderer Tag, Termin in der Praxis, Hausbesuch nicht verordnet, anderer Fachbereich, Privatverordnung: kein Einwand.
  for (const anders of [{ prescription_sessions: serie({ start: '2026-07-07', erledigt: 1, n: 1 }) }, { prescription_sessions: serie({ erledigt: 1, n: 1, hb: false }) },
    { prescription_sessions: serie({ n: 1 }) }, { hausbesuch: false }, { therapie_bereich: 'physio' }, { rezeptart: 'privat' }, { patient_id: 'q' }]) {
    lage.rxListe = [a, { ...b, ...anders }];
    assert.equal((await pruefe()).size, 0, JSON.stringify(anders));
  }
});

test('Kassieren am Empfang: genau das Soll geht, ein Cent mehr nicht; auch ohne Behandler-Kennzeichen', async () => {
  for (const rolle of /** @type {const} */ (['owner', 'employee'])) {
    Object.assign(lage, { rolle, rx: mfb({ prescription_sessions: serie({ start: '2026-12-14' }) }), befreiungen: [], korrekturen: [], belege: [], geschrieben: [] });
    const beleg = (/** @type {number} */ amount_eur) => ruf('POST', '/belegliste', { type: 'zuzahlung', amount_eur, prescription_id: ID, zahlart: 'bar' });
    const zuViel = await beleg(98.01);
    assert.equal(zuViel.status, 422, `${rolle}: ${zuViel.text}`);
    assert.match(zuViel.daten.error, /98,00 €/);
    assert.deepEqual(lage.geschrieben, [], 'nichts gebucht');
    assert.equal((await beleg(50)).status, 201, rolle);
    assert.equal((await beleg(48.01)).status, 422, `${rolle}: Rest überschritten`);
    assert.equal((await beleg(48)).status, 201, rolle);
    assert.equal((await beleg(0.01)).status, 422, `${rolle}: alles bezahlt`);
  }
  lage.rolle = 'owner';
});

test('Abbruch: 10 bezahlt, 6 erbracht — zurück geht die Zuzahlung von vier Terminen, der Blattbetrag bleibt', async (t) => {
  // Feste Uhr kurz nach dem 6. Termin: Ab dem 71. Tag Pause gäbe es keine volle Menge mehr (E8a).
  mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-08-20T11:00:00Z') });
  t.after(() => mock.timers.reset());
  for (const [name, extra, bezahlt, neu, zurueck] of /** @type {Array<[string, any, number, number, number]>} */ ([
    ['ohne Hausbesuch', { hausbesuch: false, hausbesuch_ort: null }, 69.3, 45.58, 23.72],
    ['häuslich', {}, 98, 62.8, 35.2],
    ['Heim', { hausbesuch_ort: 'soziale_einrichtung' }, 88, 56.8, 31.2],
  ])) {
    const hb = !!(extra.hausbesuch ?? true);
    const rx = mfb({ ...extra, zuzahlung_eur: bezahlt, prescription_sessions: serie({ erledigt: 6, hb }) });
    Object.assign(lage, { rx, befreiungen: [], korrekturen: [], belege: [{ prescription_id: ID, type: 'zuzahlung', amount_eur: bezahlt }], geschrieben: [] });
    const v = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 6, vorschau: true });
    assert.deepEqual([v.status, v.daten.neuBetrag, v.daten.guthaben], [200, neu, zurueck], `${name}: ${v.text}`);
    const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 6, grund: 'Abbruch nach 6', grund_code: 'abbruch' });
    assert.equal(r.status, 201, r.text);
    assert.equal(lage.geschrieben.find(g => g.pfad.endsWith('zuzahlung_guthaben'))?.body.betrag_eur, zurueck, name);
    // Kassendatei der sechs Termine: derselbe Betrag wie die Korrektur.
    assert.equal((await datei(rx)).zuzahlung, neu, name);
    // Volle Menge in der Korrektur = Soll am ersten Tag.
    const voll = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 10, vorschau: true });
    assert.equal(voll.daten.neuBetrag, bezahlt, name);
  }
});

test('Doppelbehandlung im Heim: ein Termin, zwei Einheiten, ein Hausbesuch', async () => {
  // 10 Einheiten in 5 Terminen: 10 × 5,93 + 5 × 1,87 + 10 = 78,65 €; Abbruch nach 3 Terminen: 6 × 5,93 + 3 × 1,87 + 10 = 51,19 €
  const extra = { doppelbehandlung: true, hausbesuch_ort: 'soziale_einrichtung' };
  assert.equal((await soll(mfb({ ...extra, prescription_sessions: [] }))).soll, 78.65);
  const fertig = await datei(mfb({ ...extra, prescription_sessions: serie({ n: 5, erledigt: 5 }) }));
  assert.deepEqual([nachPosition(fertig.d), fertig.zuzahlung], [{ 54102: 10, 59953: 5 }, 78.65]);
  Object.assign(lage, { rx: mfb({ ...extra, zuzahlung_eur: 78.65, prescription_sessions: serie({ n: 5, erledigt: 3 }) }), belege: [{ prescription_id: ID, type: 'zuzahlung', amount_eur: 78.65 }] });
  const v = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 6, vorschau: true });
  assert.deepEqual([v.daten.neuBetrag, v.daten.guthaben], [51.19, 27.46], v.text);
});

test('alte falsche Position: „Heilmittel bitte neu wählen“ auf jedem Geldweg, keine Umdeutung', async () => {
  for (const heilmittel_position of ['24102', '21302', 'X1302']) {
    const rx = mfb({ heilmittel_position, hausbesuch: false, zuzahlung_eur: 20, prescription_sessions: serie({ erledigt: 1, hb: false }) });
    const erwartet = { status: 422, code: 'PREIS_POSITION_UNBEKANNT', message: new RegExp(`${heilmittel_position}.*Heilmittel bitte neu wählen`) };
    await assert.rejects(soll(rx), erwartet, heilmittel_position);
    await assert.rejects(datei(rx), erwartet, heilmittel_position);
    Object.assign(lage, { rx, geschrieben: [] });
    for (const [methode, pfad, body] of /** @type {Array<[string, string, any]>} */ ([
      ['GET', `/zuzahlung/soll/${ID}`, null],
      ['POST', '/belegliste', { type: 'zuzahlung', amount_eur: 5, prescription_id: ID, zahlart: 'bar' }],
      ['POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 1, vorschau: true }],
    ])) {
      const r = await ruf(methode, pfad, body);
      assert.equal(r.status, 422, `${pfad}: ${r.text}`);
      assert.match(r.daten.error, /Heilmittel bitte neu wählen/, pfad);
    }
    assert.deepEqual(lage.geschrieben, []);
  }
});
