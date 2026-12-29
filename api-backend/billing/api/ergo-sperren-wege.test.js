// Abrechnungssperren der Ergotherapie auf jedem Geldweg: Kassendatei, Vorprüfung, Zuzahlungs-Soll, Quittung,
// Zuzahlungsrechnung, Zuzahlungskorrektur, dazu Position setzen und Auswahlliste. Echter Router und echtes
// Supabase-SDK, HTTP nur synthetisch (wie gemischte-praxis.test.js). Die Regel selbst: codes/ergo-sperren.test.js.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://ergo-sperren.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
/** @type {{ sektor: string, rx: any, rxFehler: boolean, rechnung: any, korrekturen: any[], guthaben: any, saldo: number, geschrieben: Array<{ pfad: string, body: any }>, gelesen: string[] }} */
const lage = { sektor: 'ergotherapie', rx: null, rxFehler: false, rechnung: null, korrekturen: [], guthaben: null, saldo: 0, geschrieben: [], gelesen: [] };
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Praxis Muster',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Musterstadt', phone: '0123', ik_number: '801234561', steuernummer: '11/222/33333' };
const IK = '108310400';
/** @param {any} body */
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  if ((options.method || 'GET') !== 'GET') lage.geschrieben.push({ pfad: url.pathname, body: options.body ? JSON.parse(options.body) : null });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  if (url.pathname === '/rest/v1/profiles') return zeile({ ...PROFIL, sector: lage.sektor });
  if (url.pathname === '/rest/v1/prescriptions' && lage.rxFehler) return new Response('{"message":"db weg"}', { status: 500, headers: { 'Content-Type': 'application/json' } });
  if (url.pathname === '/rest/v1/invoices' && lage.rechnung) return zeile(lage.rechnung);
  if (url.pathname === '/rest/v1/rechnung_zahlungen') return zeile({ id: ID });
  if (url.pathname === '/rest/v1/zuzahlung_korrekturen' && options.method !== 'POST') return json(Number(url.searchParams.get('offset') || 0) ? [] : lage.korrekturen);
  if (url.pathname === '/rest/v1/prescriptions') { lage.gelesen.push(url.searchParams.get('select') || ''); return zeile(lage.rx); }
  if (url.pathname === '/rest/v1/zuzahlung_guthaben' && lage.guthaben) return zeile(lage.guthaben);
  if (url.pathname === '/rest/v1/zuzahlung_korrekturen' && options.method === 'POST') return zeile({ id: 'k1', erfasst_am: '2026-12-14T10:00:00Z' });
  if (url.pathname === '/rest/v1/belegliste') return json(lage.saldo ? [{ prescription_id: ID, amount_eur: lage.saldo }] : []);
  if (url.pathname === '/rest/v1/kostentraeger') return zeile({ ik: IK, name: 'Testkasse', abrechnender_kt_ik: null, aktiv: true, valid_from: '2020-01-01', valid_to: null });
  if (url.pathname === '/rest/v1/kostentraeger_annahmestellen') return zeile({ partner_ik: IK, verknuepfungsart: '02', abrechnungscode: '00', art_datenlieferung: '07', bundesland: null, valid_from: '2020-01-01', valid_to: null });
  return json([]);
});
const { default: router, mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { default: rechnungRouter } = await import('./rechnung-zahlung.routes.js');
const { default: zuzahlungRouter, betragFuerEinheiten } = await import('./zuzahlung.routes.js');
const { ermittleZuzahlungSoll, ermittleZuzahlungSollStapel, SOLL_FELDER } = await import('../zuzahlung/verordnung-soll.js');
const { createClient } = await import('@supabase/supabase-js');
const supabase = /** @type {any} */ (createClient(process.env.SUPABASE_URL, 'synthetic-service-key', { auth: { persistSession: false } }));
const app = express();
app.use(express.json(), router, zuzahlungRouter, rechnungRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

const ID = 'aaaaaaaa-0000-0000-0000-000000000001';
/** @param {string | null} position @param {any} [extra] */
const verordnung = (position, extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo', heilmittel_position: position, abrechnung_status: 'bereit',
  entlassmanagement: false, entlassungsdatum: null, rezeptart: 'kassen', heilmittel: 'Testleistung', anzahl_einheiten: 1, ausstellungsdatum: '2026-12-01', zuzahlung_befreit: false,
  kostentraeger_ik: IK, krankenkasse_ik: IK, icd10: 'G81.0', diagnosegruppe: 'EN2', frequenz: '1x pro Woche', leitsymptomatik: ['a'], befreiungen: [],
  leads: { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: [{ id: 's1', session_number: 1, status: 'done', done_at: '2026-12-07T09:00:00Z', heilmittel_index: 0 }], ...extra,
});
/** @param {string} methode @param {string} pfad @param {any} [body] */
async function ruf(methode, pfad, body) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}${pfad}`, { method: methode,
    headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch (_e) { /* HTML-Beleg */ }
  return { status: res.status, text, daten };
}
/** @param {any} rx @param {string} [sektor] */
const setze = (rx, sektor = 'ergotherapie') => Object.assign(lage, { sektor, rx, rxFehler: false, rechnung: null, korrekturen: [], guthaben: null, saldo: 0, geschrieben: [], gelesen: [] });
/** @param {any} rx */
const abbilden = (rx) => mapPrescriptionToDtaShape(rx, rx.leads, null, null, 'ergotherapie');

// Verordnung, erwarteter Code, Anfang der Meldung
const GESPERRT = /** @type {const} */ ([
  [verordnung('X4122'), 'TELEMEDIZIN_NICHT_ABRECHENBAR', 'Telemedizin kann noch nicht abgerechnet werden.'],
  [verordnung('54122'), 'TELEMEDIZIN_NICHT_ABRECHENBAR', 'Telemedizin kann noch nicht abgerechnet werden.'],
  [verordnung('54162'), 'TELEMEDIZIN_NICHT_ABRECHENBAR', 'Telemedizin kann noch nicht abgerechnet werden.'],
  [verordnung('54503'), 'POSITION_54503_ALTFALL', '54503 darf nur für Behandlungen abgerechnet werden'],
  [verordnung('54142'), 'ERGO_VERTRAG_GEMISCHT', 'Position 54142'],
  [verordnung('X4102', { is_blanko: true }), 'ERGO_BLANKO_NICHT_ABRECHENBAR', 'Blankoverordnungen der Ergotherapie'],
  [verordnung('54142', { is_blanko: true }), 'ERGO_BLANKO_NICHT_ABRECHENBAR', 'Blankoverordnungen der Ergotherapie'],
  [verordnung(null, { is_blanko: true, prescription_sessions: [] }), 'ERGO_BLANKO_NICHT_ABRECHENBAR', 'Blankoverordnungen der Ergotherapie'],
  [verordnung('X4102', { heilmittel_items: [{ code: 'X4102', einheiten: 1 }, { code: 'X4122', einheiten: 1 }], anzahl_einheiten: 2,
    prescription_sessions: [1, 2].map(n => ({ id: `s${n}`, session_number: n, status: 'done', done_at: `2026-12-0${n + 6}T09:00:00Z`, heilmittel_index: n - 1 })) }),
  'TELEMEDIZIN_NICHT_ABRECHENBAR', 'Telemedizin kann noch nicht abgerechnet werden.'],
]);
const name = (/** @type {any} */ rx) => `${rx.heilmittel_position}${rx.is_blanko ? ' blanko' : ''}${rx.heilmittel_items ? ' mit Zeilen' : ''}`;

test('Kassendatei: jede Sperre hält mit 422 an, die erlaubte Nachbarposition läuft', () => {
  for (const [rx, code] of GESPERRT) assert.throws(() => abbilden(rx), { status: 422, code }, name(rx));
  const d = /** @type {any} */ (abbilden(verordnung('X4102')));
  assert.deepEqual([d.sessions[0].positionsnummer, d.sessions[0].einzelbetrag, d.tarif], ['54102', 59.27, { abrechnungscode: '26', tarifkennzeichen: '00501' }]);
});

test('Zuzahlungs-Soll: einzeln 422, im Stapel ohne Betrag statt mit falschem', async () => {
  const p = { supabase, tenantId: 'inhaber', sector: 'ergotherapie', heute: '2026-12-14' };
  for (const [rx, code] of GESPERRT) {
    setze(rx);
    await assert.rejects(ermittleZuzahlungSoll({ ...p, rx: structuredClone(rx) }), { status: 422, code }, name(rx));
    assert.equal((await ermittleZuzahlungSollStapel({ ...p, rxs: [structuredClone(rx)] })).get(ID), null, name(rx));
  }
  const frei = verordnung('X4102');
  setze(frei);
  assert.equal((await ermittleZuzahlungSoll({ ...p, rx: structuredClone(frei) })).soll, 15.93);
  assert.match(SOLL_FELDER, /\bis_blanko\b/, 'ohne die Spalte greift die Blanko-Sperre im Soll nicht');
});

test('Privat-, Selbstzahler- und BG-Verordnungen haben kein gesetzliches Soll und werfen hier nicht', async () => {
  for (const rezeptart of ['privat', 'selbstzahler', 'bg']) {
    const rx = verordnung('X4122', { rezeptart, is_blanko: true });
    setze(rx);
    const s = await ermittleZuzahlungSoll({ supabase, tenantId: 'inhaber', sector: 'ergotherapie', heute: '2026-12-14', rx: structuredClone(rx) });
    assert.deepEqual([s.quelle, s.soll], ['keine_gesetzliche', 0], rezeptart);
  }
});

test('Quittung, Zuzahlungsrechnung und Soll-Abfrage zeigen den Satz der Sperre', async () => {
  for (const [rx, , satz] of GESPERRT) for (const pfad of [`/prescription/${ID}/rechnung?type=rzg_quittung`, `/prescription/${ID}/zuzahlungsrechnung`, `/zuzahlung/soll/${ID}`]) {
    setze(rx);
    const r = await ruf('GET', pfad);
    assert.equal(r.status, 422, `${name(rx)} ${pfad}: ${r.text.slice(0, 200)}`);
    assert.ok((r.daten?.error ?? r.text).startsWith(satz), `${name(rx)} ${pfad}: ${r.text.slice(0, 200)}`);
    assert.deepEqual(lage.geschrieben, [], 'kein Beleg, keine Nummer');
  }
  for (const pfad of [`/prescription/${ID}/rechnung?type=rzg_quittung`, `/zuzahlung/soll/${ID}`]) {
    setze(verordnung('X4102'));
    const r = await ruf('GET', pfad);
    assert.equal(r.status, 200, r.text.slice(0, 200));
    assert.ok(/15[.,]93/.test(r.text), pfad);
  }
});

test('Zuzahlungskorrektur: dieselbe Sperre, die Route liest die Blanko-Spalte mit', async () => {
  for (const [rx, code] of GESPERRT) {
    if (!rx.prescription_sessions.length) continue;
    assert.throws(() => betragFuerEinheiten({ rx, lead: rx.leads, sector: 'ergotherapie', einheiten: 2, heute: '2026-12-14' }), { status: 422, code }, name(rx));
  }
  setze(verordnung('X4102', { is_blanko: true }));
  const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 1, vorschau: true });
  assert.equal(r.status, 422, r.text);
  assert.match(lage.gelesen[0], /\bis_blanko\b/);
});

// Die ergänzende Position gehört dazu; auch eine 54503 neben erlaubter Hauptposition sperrt.
const GESPERRT_KORREKTUR = /** @type {Array<[any, string, string]>} */ ([...GESPERRT,
  [verordnung('X4102', { ergaenzend_position: 'X4122' }), 'TELEMEDIZIN_NICHT_ABRECHENBAR', 'Telemedizin'],
  [verordnung('X4102', { heilmittel_items: [{ code: 'X4503', einheiten: 1 }] }), 'POSITION_54503_ALTFALL', '54503'],
  [verordnung('X4102', { therapie_bereich: null, is_blanko: true }), 'ERGO_BLANKO_NICHT_ABRECHENBAR', 'Blankoverordnungen']]);

test('Zuzahlungskorrektur: gesperrte Verordnung nimmt keine Einheiten und keinen höheren Betrag an, auch nicht in der Vorschau', async () => {
  for (const [vorlage, code, satz] of GESPERRT_KORREKTUR) for (const vorschau of [true, false]) {
    for (const [gespeichert, eingabe] of /** @type {Array<[number | null, any]>} */ ([
      [20, { neue_einheiten: 0 }], [20, { neue_einheiten: 1 }], [20, { neue_einheiten: 0, neuer_betrag_eur: 5 }],
      [20, { neuer_betrag_eur: 20.01 }], [20, { neuer_betrag_eur: 25 }], [null, { neuer_betrag_eur: 0.01 }],
    ])) {
      setze({ ...vorlage, zuzahlung_eur: gespeichert });
      const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, grund: 'Korrektur Test', grund_code: 'abbruch', vorschau, ...eingabe });
      const wo = `${name(vorlage)} ${JSON.stringify(eingabe)} vorschau=${vorschau}: ${r.text}`;
      assert.deepEqual([r.status, r.daten?.code], [422, code], wo);
      assert.ok(r.daten.error.startsWith(satz), wo);
      assert.deepEqual(lage.geschrieben, [], wo);
    }
  }
});

test('Zuzahlungskorrektur: Senken bleibt auf der gesperrten Verordnung möglich, zu viel Kassiertes wird Guthaben', async () => {
  for (const [vorlage] of GESPERRT_KORREKTUR) for (const [gespeichert, neu, saldo] of /** @type {Array<[number | null, number, number]>} */ ([[20, 0, 20], [20, 20, 0], [20, 5, 20], [null, 0, 20]])) {
    setze({ ...vorlage, zuzahlung_eur: gespeichert });
    lage.saldo = saldo;
    const vorschau = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neuer_betrag_eur: neu, vorschau: true });
    assert.deepEqual([vorschau.status, vorschau.daten.neuBetrag, vorschau.daten.guthaben], [200, neu, Math.max(0, saldo - neu)], vorschau.text);
    assert.deepEqual(lage.geschrieben, []);
  }
  setze(verordnung('X4102', { is_blanko: true, zuzahlung_eur: 20 }));
  const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neuer_betrag_eur: 0, grund: 'Rückgabe', grund_code: 'sonstiges' });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(lage.geschrieben.map(g => g.pfad), ['/rest/v1/zuzahlung_korrekturen', '/rest/v1/prescriptions']);
  assert.deepEqual(lage.geschrieben[1].body, { zuzahlung_eur: 0 });
});

test('Zuzahlungskorrektur: erlaubte Ergo- und Physio-Verordnung nehmen Einheiten und höheren Betrag wie bisher', async () => {
  for (const [position, bereich] of [['X4102', 'ergo'], ['X0501', 'physio']]) {
    for (const eingabe of [{ neue_einheiten: 0 }, { neue_einheiten: 1 }, { neuer_betrag_eur: 25 }]) {
      setze(verordnung(position, { therapie_bereich: bereich, is_blanko: bereich === 'physio', zuzahlung_eur: 20 }));
      const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, vorschau: true, ...eingabe });
      assert.equal(r.status, 200, `${bereich} ${JSON.stringify(eingabe)}: ${r.text}`);
    }
  }
});

test('Guthaben verrechnen: auf eine gesperrte Verordnung 422 und nichts geschrieben, sonst wie bisher', async () => {
  const guthaben = { id: 'g1', owner_id: 'inhaber', patient_id: 'p', betrag_eur: 5, rest_eur: 5, status: 'offen' };
  for (const [vorlage, code, satz] of GESPERRT_KORREKTUR) {
    setze({ ...vorlage, zuzahlung_eur: 25 });
    lage.guthaben = guthaben;
    const r = await ruf('POST', '/zuzahlung/guthaben/g1/verrechnen', { prescription_id: ID });
    assert.deepEqual([r.status, r.daten?.code], [422, code], `${name(vorlage)}: ${r.text}`);
    assert.ok(r.daten.error.startsWith(satz), r.text);
    assert.deepEqual(lage.geschrieben, []);
  }
  for (const [position, bereich] of [['X4102', 'ergo'], ['X0501', 'physio']]) {
    setze(verordnung(position, { therapie_bereich: bereich, is_blanko: bereich === 'physio', zuzahlung_eur: 25 }));
    lage.guthaben = guthaben;
    const r = await ruf('POST', '/zuzahlung/guthaben/g1/verrechnen', { prescription_id: ID });
    assert.deepEqual([r.status, r.daten?.neues_soll_eur], [200, 20], r.text);
  }
});

test('Soll-Abfrage liefert den Fehlercode mit, damit der Rechnungseditor die Sperre erkennt', async () => {
  for (const [rx, code] of GESPERRT) {
    setze(rx);
    assert.equal((await ruf('GET', `/zuzahlung/soll/${ID}`)).daten.code, code, name(rx));
  }
});

test('Vorprüfung nennt die Sperre je Verordnung, auch bei einer BG-Verordnung', async () => {
  for (const [rx, code, satz] of GESPERRT) {
    setze(rx);
    const r = await ruf('POST', '/abrechnung/preflight', { prescriptionIds: [ID] });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.daten.mapFehler.map((/** @type {any} */ m) => [m.severity, m.code, m.text.startsWith(satz)]), [['stop', code, true]], name(rx));
    assert.equal(r.daten.results, null);
  }
  setze(verordnung('X4102'));
  const frei = await ruf('POST', '/abrechnung/preflight', { prescriptionIds: [ID] });
  assert.deepEqual(frei.daten.mapFehler, [], frei.text);
  assert.deepEqual(frei.daten.results.errors, []);
  setze(verordnung('X4102', { rezeptart: 'bg' }));
  const bg = await ruf('POST', '/abrechnung/preflight', { prescriptionIds: [ID] });
  assert.match(lage.gelesen[0], /\brezeptart\b/, 'ohne die Spalte erkennt die Vorprüfung keine BG-Verordnung');
  assert.deepEqual(bg.daten.mapFehler.map((/** @type {any} */ m) => [m.severity, m.code]), [['stop', 'NICHT_GKV_ABRECHENBAR']]);
});

test('DGUV: eine BG-Verordnung kommt für Ergo und Logo nie in eine Kassendatei, auch nicht mit Karten-IK', () => {
  for (const [bereich, position] of [['ergo', 'X4102'], ['stimme', 'X3103']]) {
    for (const rezeptart of ['bg', 'privat', 'selbstzahler']) {
      const rx = verordnung(position, { therapie_bereich: bereich, rezeptart });
      assert.throws(() => abbilden(rx), { status: 422, code: 'NICHT_GKV_ABRECHENBAR', message: /nicht GKV-abrechenbar/ }, `${bereich} ${rezeptart}`);
    }
    assert.doesNotThrow(() => abbilden(verordnung(position, { therapie_bereich: bereich, rezeptart: 'kassen', ...(bereich === 'stimme' ? { diagnosegruppe: 'SP1' } : {}) })));
  }
});

test('Position setzen: gesperrte Position 422 und nichts geschrieben, erlaubte Position wird gespeichert', async () => {
  for (const [position, blanko, code] of /** @type {const} */ ([
    ['X4122', false, 'TELEMEDIZIN_NICHT_ABRECHENBAR'], ['54122', false, 'TELEMEDIZIN_NICHT_ABRECHENBAR'], ['54162', true, 'TELEMEDIZIN_NICHT_ABRECHENBAR'],
    ['54503', true, 'POSITION_54503_ALTFALL'], ['X4503', false, 'POSITION_54503_ALTFALL'],
    ['54142', false, 'ERGO_VERTRAG_GEMISCHT'], ['X4142', false, 'ERGO_VERTRAG_GEMISCHT'], ['X4102', true, 'ERGO_VERTRAG_GEMISCHT'],
  ])) {
    setze(verordnung('X4102', { is_blanko: blanko }));
    const r = await ruf('PATCH', `/prescription/${ID}/position`, { position });
    assert.deepEqual([r.status, r.daten?.code], [422, code], `${position} ${blanko}: ${r.text}`);
    assert.deepEqual(lage.geschrieben, []);
    assert.match(lage.gelesen[0], /\bis_blanko\b/);
  }
  for (const [position, blanko, gespeichert] of /** @type {const} */ ([['54103', false, 'X4103'], ['54142', true, 'X4142']])) {
    setze(verordnung('X4102', { is_blanko: blanko }));
    const r = await ruf('PATCH', `/prescription/${ID}/position`, { position });
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(lage.geschrieben.map(g => g.body), [{ heilmittel_position: gespeichert }]);
  }
});

test('Auswahlliste: Ergo ohne gesperrte Positionen, Physio und Logopädie unverändert', async () => {
  setze(verordnung('X4102'));
  const ergo = (await ruf('GET', '/positions?date=2026-12-23')).daten.positions;
  assert.equal(ergo.length, 24, '40 Positionen nach § 125 minus 16 Telemedizin');
  assert.equal(ergo.some((/** @type {any} */ p) => p.telemed), false);
  for (const x of ['X4142', 'X4162', 'X4503', 'X4445']) assert.equal(ergo.some((/** @type {any} */ p) => p.x === x), false, x);
  assert.ok(ergo.some((/** @type {any} */ p) => p.x === 'X4102'));
  const { preisfensterFuer } = await import('../codes/fachbereich.js');
  for (const [sektor, bereich] of /** @type {const} */ ([['physiotherapy', 'physio'], ['logopaedie', 'logo']])) {
    setze(verordnung('X0501'), sektor);
    const liste = (await ruf('GET', '/positions?date=2026-12-23')).daten.positions;
    const fenster = preisfensterFuer(bereich).find(f => f.gueltig_ab <= '2026-12-23' && f.gueltig_bis >= '2026-12-23');
    assert.deepEqual(liste.map((/** @type {any} */ p) => p.x), fenster?.positionen.map(p => p.x), sektor);
  }
});

test('Therapiefrequenz: Ergo, Logo und Physio „0“ ohne Angabe und 422 bei unlesbarer', () => {
  const frequenz = (/** @type {string} */ bereich, /** @type {string} */ position, /** @type {any} */ wert) => {
    const rx = verordnung(position, { therapie_bereich: bereich, frequenz: wert });
    return /** @type {any} */ (mapPrescriptionToDtaShape({ ...rx, icd10: 'M54.5', diagnosegruppe: bereich === 'stimme' ? 'SP1' : 'WS', entlassmanagement: false }, rx.leads, null, null, 'physiotherapy')).verordnung.therapiefrequenz;
  };
  for (const [bereich, position] of [['ergo', 'X4102'], ['stimme', 'X3103']]) {
    for (const [wert, soll] of [['', '0'], [null, '0'], ['1-3x wöchentlich', '3'], ['1x pro Woche', '1'], ['1x alle 4 Wochen', '1'], ['Flex (1–8 Wochen)', '1']]) {
      assert.equal(frequenz(/** @type {string} */ (bereich), /** @type {string} */ (position), wert), soll, `${bereich} ${wert}`);
    }
    assert.throws(() => frequenz(bereich, position, 'nach Bedarf'), { status: 422, code: 'THERAPIEFREQUENZ_UNLESBAR' }, bereich);
  }
  // Physio liest seit c73b0280 (main, 27.12.2026) genauso streng: keine Angabe „0“, Abstand in Wochen „1“, Unlesbares und „2x täglich“ halten an.
  for (const [wert, soll] of [['', '0'], [null, '0'], ['1-3x wöchentlich', '3'], ['1x alle 4–6 Wochen', '1'], ['Flex (1–8 Wochen)', '1'], ['Täglich', '7']]) {
    assert.equal(frequenz('physio', 'X0501', wert), soll, `physio ${wert}`);
  }
  assert.throws(() => frequenz('physio', 'X0501', 'nach Bedarf'), { status: 422, code: 'THERAPIEFREQUENZ_UNLESBAR' });
  assert.throws(() => frequenz('physio', 'X0501', '2x täglich'), { status: 422, code: 'THERAPIEFREQUENZ_MEHRMALS_TAEGLICH' });
});

test('Soll: gesperrte Verordnung hält auch ohne erbrachte Sitzung an, eine alte Korrektur gibt keinen Betrag frei', async () => {
  const korrektur = { id: 'k0', prescription_id: ID, alt_betrag_eur: 0, neu_betrag_eur: 25, grund_code: 'abbruch', erfasst_am: '2026-12-10T10:00:00Z' };
  const p = { supabase, tenantId: 'inhaber', sector: 'ergotherapie', heute: '2026-12-14' };
  const leer = { status: 'cancelled', abrechnung_status: null, prescription_sessions: [] };
  const frei = { ...verordnung('X4102', leer), id: 'bbbbbbbb-0000-0000-0000-000000000002' };
  for (const [vorlage, code, satz] of GESPERRT_KORREKTUR) {
    const rx = { ...vorlage, ...leer };
    setze(rx);
    lage.korrekturen = [korrektur];
    await assert.rejects(ermittleZuzahlungSoll({ ...p, rx: structuredClone(rx) }), { status: 422, code }, name(rx));
    const stapel = await ermittleZuzahlungSollStapel({ ...p, rxs: [structuredClone(rx), structuredClone(frei)] });
    assert.equal(stapel.get(ID), null, name(rx));
    assert.equal(stapel.get(frei.id)?.soll, 0, 'die übrigen Verordnungen bleiben in der Liste');
    const druck = await ruf('GET', `/zuzahlung/soll/${ID}`);
    assert.deepEqual([druck.status, druck.daten.code], [422, code], name(rx));
    const beleg = await ruf('POST', '/belegliste', { type: 'zuzahlung', amount_eur: 5, zahlart: 'bar', prescription_id: ID });
    assert.equal(beleg.status, 422, beleg.text);
    assert.ok(beleg.daten.error.startsWith(satz), beleg.text);
    assert.deepEqual(lage.geschrieben, []);
  }
  setze(frei);
  lage.korrekturen = [{ ...korrektur, prescription_id: frei.id }];
  assert.equal((await ermittleZuzahlungSoll({ ...p, rx: structuredClone(frei) })).soll, 25, 'erlaubte Verordnung: die Korrektur gilt wie bisher');
});

const rechnung = (/** @type {any} */ extra = {}) => ({ id: ID, owner_id: 'inhaber', business_id: null, total_patient: 20, status: 'draft', payment_status: null,
  invoice_number: null, patient_name: 'Test', prescription_id: ID, verordnung_id: null, invoice_type: 'gkv', storno_von: null, ...extra });
const ZAHLUNG = { eingegangener_betrag: 20, gegenkonto_code: '1200' };
/** @type {Array<[string, string, any]>} */
const RECHNUNGSWEGE = [['abschliessen', `/rechnungen/${ID}/abschliessen`, {}], ['zahlung', `/rechnungen/${ID}/zahlung`, ZAHLUNG],
  ['zahlung mit Ausbuchen', `/rechnungen/${ID}/zahlung`, { ...ZAHLUNG, restbetrag_modus: 'ausbuchen' }]];

test('GKV-Rechnung: Abschließen und Zahlung halten bei gesperrter Verordnung an, bevor etwas geschrieben wird', async () => {
  for (const [vorlage, code, satz] of GESPERRT_KORREKTUR) for (const [weg, pfad, body] of RECHNUNGSWEGE) for (const art of ['gkv', null]) {
    setze(vorlage);
    lage.rechnung = rechnung({ invoice_type: art });
    const r = await ruf('POST', pfad, body);
    const wo = `${weg} ${art} ${name(vorlage)}: ${r.text}`;
    assert.deepEqual([r.status, r.daten?.code], [422, code], wo);
    assert.ok(r.daten.error.startsWith(satz), wo);
    assert.deepEqual(lage.geschrieben, [], wo);
  }
});

test('Rechnung: Privat, Selbstzahler, BG, erlaubte Ergo-, Physio- und Podologie-Verordnung laufen wie bisher', async () => {
  const gesperrt = verordnung('X4122', { is_blanko: true });
  /** @type {Array<[string, any, any]>} */
  const frei = [
    ...['privat', 'selbstzahler', 'bg'].map(art => /** @type {[string, any, any]} */ ([art, gesperrt, { invoice_type: art }])),
    ['Privatverordnung', { ...gesperrt, rezeptart: 'privat' }, { invoice_type: null }],
    ['ohne Verordnung', null, { prescription_id: null, invoice_type: null }],
    ['Ergo erlaubt', verordnung('X4102'), {}],
    ['Physio Blanko', verordnung('X0501', { therapie_bereich: 'physio', is_blanko: true }), {}],
    ['Podologie', verordnung('78010', { therapie_bereich: 'podo' }), { prescription_id: null, verordnung_id: ID }],
  ];
  for (const [wer, rx, extra] of frei) for (const [weg, pfad, body] of RECHNUNGSWEGE) {
    setze(rx);
    lage.rechnung = rechnung(extra);
    const r = await ruf('POST', pfad, body);
    assert.ok(r.status === 200 || r.status === 201, `${wer} ${weg}: ${r.status} ${r.text}`);
    assert.equal(lage.geschrieben.length, 1, `${wer} ${weg}`);
  }
});

test('Rechnung: Storno, Zahlungsstorno und Erstattung bleiben bei gesperrter Verordnung offen', async () => {
  for (const [vorlage] of GESPERRT_KORREKTUR) for (const [pfad, body, rpc] of /** @type {Array<[string, any, string]>} */ ([
    ['storno', { grund: 'Fehler' }, 'rechnung_stornieren'],
    [`zahlungen/${ID}/storno`, { grund: 'Fehler' }, 'rechnung_zahlung_stornieren'],
    [`zahlungen/${ID}/erstatten`, { betrag_eur: 5, gegenkonto_code: '1200', grund: 'Rückgabe' }, 'rechnung_zahlung_erstatten'],
  ])) {
    setze(vorlage);
    lage.rechnung = rechnung({ status: 'sent' });
    const r = await ruf('POST', `/rechnungen/${ID}/${pfad}`, body);
    assert.equal(r.status, 201, `${pfad}: ${r.text}`);
    assert.deepEqual(lage.geschrieben.map(g => g.pfad), [`/rest/v1/rpc/${rpc}`]);
  }
});

test('Rechnung und Kassenbuch: Verordnung nicht lesbar, dann wird nichts geschrieben', async () => {
  for (const [weg, pfad, body] of [...RECHNUNGSWEGE, ['Kassenbuch', '/belegliste', { type: 'rechnung', amount_eur: 5, zahlart: 'bar', prescription_id: ID }]]) {
    setze(verordnung('X4102'));
    Object.assign(lage, { rechnung: rechnung(), rxFehler: true });
    const r = await ruf('POST', /** @type {string} */ (pfad), body);
    assert.equal(r.status, 503, `${weg}: ${r.text}`);
    assert.match(r.daten.error, /nichts gebucht/);
    assert.deepEqual(lage.geschrieben, []);
  }
});

test('Kassenbuch Typ „rechnung“: gesperrte GKV-Verordnung 422, Privatverordnung und Typ „ausfall“ wie bisher', async () => {
  const beleg = { amount_eur: 5, zahlart: 'bar', prescription_id: ID };
  for (const [vorlage, code, satz] of GESPERRT_KORREKTUR) {
    setze(vorlage);
    const r = await ruf('POST', '/belegliste', { ...beleg, type: 'rechnung' });
    assert.deepEqual([r.status, r.daten?.code], [422, code], `${name(vorlage)}: ${r.text}`);
    assert.ok(r.daten.error.startsWith(satz), r.text);
    assert.deepEqual(lage.geschrieben, []);
    setze(vorlage);
    assert.equal((await ruf('POST', '/belegliste', { ...beleg, type: 'ausfall' })).status, 201, name(vorlage));
    setze({ ...vorlage, rezeptart: 'privat' });
    assert.equal((await ruf('POST', '/belegliste', { ...beleg, type: 'rechnung' })).status, 201, name(vorlage));
  }
  for (const rx of [verordnung('X4102'), verordnung('X0501', { therapie_bereich: 'physio', is_blanko: true })]) {
    setze(rx);
    assert.equal((await ruf('POST', '/belegliste', { ...beleg, type: 'rechnung' })).status, 201, name(rx));
  }
});
