// Korrektur 1 zu E6d: Hält eine von mehreren Verordnungen die Abrechnung an, nennt die Meldung jede betroffene Verordnung
// mit Patient und Ausstellungsdatum (Punkt 1). Ergotherapie: nicht mehr Einheiten als zulässig in der Kassendatei (Punkt 3).
// Echte Router und zustandsbehafteter Speicher, siehe Harness. Alle Daten sind erfunden.
import { test, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { format } from 'node:util';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

const { bildeVerordnungenAb } = await import('../utils/verordnungen-abbilden.js');
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');

after(schliessen);
const KASSE = '108310400';
const echt = { error: console.error, warn: console.warn };
/** @type {string[]} */ let protokoll = [];
beforeEach(() => { protokoll = []; console.error = console.warn = (...a) => { protokoll.push(format(...a)); }; });
afterEach(() => { Object.assign(console, echt); });

/** @param {number} n */
const uuid = (n) => `0000000${n}-0000-4000-8000-000000000000`;
const MFB = 'Motorisch-funktionelle Behandlung: Einzelbehandlung';
const ERGO = { therapie_bereich: 'ergo', heilmittel: MFB, heilmittel_position: '54102', diagnosegruppe: 'SB1', icd10: 'M54.5', frequenz: '1x wöchentlich' };
const NAMEN = [['Martin', 'Scholz'], ['Erika', 'Brandt'], ['Jonas', 'Winter']];

/** Drei bereite Verordnungen, ausgestellt am 23., 24. und 25.08.2026. @param {any} bereich @param {any[]} [extra] je Verordnung */
function drei(bereich, extra = []) {
  return [0, 1, 2].map((i) => {
    const rx = (bereich === 'podo' ? podoVerordnung : physioVerordnung)(uuid(i + 1));
    return { ...rx, ...(bereich === 'ergo' ? ERGO : {}), patient_id: `p${i}`, patient_name: `${NAMEN[i][0]} ${NAMEN[i][1]}`, ausstellungsdatum: `2026-08-${23 + i}`,
      abrechnung_id: null, abrechnung_status: 'bereit', belegnummer: null,
      leads: { ...rx.leads, id: `p${i}`, patientennummer: 10 + i, first_name: NAMEN[i][0], last_name: NAMEN[i][1] }, ...extra[i] };
  });
}
/** @param {any[]} verordnungen @param {any[]} [zeilen] @param {string} [sektor] */
function baue(verordnungen, zeilen = [], sektor = 'ergotherapie') {
  stelle(verordnungen, zeilen);
  lage.db.profiles[0].sector = sektor;
}
const create = () => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: lage.db.prescriptions.map(v => v.id) });
/** Angehalten, ohne Nummer, ohne Datei, ohne Beleg — und kein Name im Protokoll. */
function nichtsPassiert() {
  assert.equal(lage.nummern, 0, 'keine Rechnungsnummer verbraucht');
  assert.deepEqual(Object.keys(lage.dateien), []);
  assert.deepEqual(lage.geschrieben.filter(g => g !== 'PATCH prescriptions'), []);
  for (const name of NAMEN.flat()) assert.ok(!protokoll.join('\n').includes(name), `Name im Protokoll: ${protokoll.join('\n')}`);
}
const OFFEN = { entlassmanagement: null };
const ENTLASS = 'Entlassmanagement muss vor Abrechnung ausdrücklich anhand der Verordnung bestätigt oder ausgeschlossen sein.';

for (const [bereich, code] of [['ergo', 'ERGO_ENTLASSMERKMAL_UNGEKLAERT'], ['physio', 'PHYSIO_ENTLASSMERKMAL_UNGEKLAERT']]) {
  const sektor = bereich === 'ergo' ? 'ergotherapie' : 'physiotherapy';
  test(`Erstellen ${bereich}: zwei von drei Verordnungen mit offener Frage werden beide genannt`, async () => {
    baue(drei(bereich, [{}, OFFEN, OFFEN]), [], sektor);
    const r = await create();
    assert.equal(r.status, 422, JSON.stringify(r.body));
    assert.deepEqual(r.body, { code, prescriptionId: uuid(2),
      error: `Brandt, Erika (Verordnung vom 24.08.2026): ${ENTLASS}\nWinter, Jonas (Verordnung vom 25.08.2026): ${ENTLASS}` });
    nichtsPassiert();
    assert.match(protokoll.join('\n'), new RegExp(`${code}.*${uuid(2)}`), 'das Protokoll nennt Code und Verordnung');
  });

  test(`Erstellen ${bereich}: eine offene Verordnung wird allein genannt`, async () => {
    baue(drei(bereich, [{}, {}, OFFEN]), [], sektor);
    const r = await create();
    assert.deepEqual([r.status, r.body], [422, { code, prescriptionId: uuid(3), error: `Winter, Jonas (Verordnung vom 25.08.2026): ${ENTLASS}` }]);
    nichtsPassiert();
  });
}

test('Erstellen: verschiedene Gründe stehen je an ihrer Verordnung, der Code ist der des ersten', async () => {
  baue(drei('ergo', [{ is_blanko: true }, {}, { hausbesuch: true, hausbesuch_ort: null,
    prescription_sessions: physioVerordnung('x').prescription_sessions.map((/** @type {any} */ s) => ({ ...s, bookings: { hausbesuch: true } })) }]));
  const r = await create();
  assert.equal(r.status, 422, JSON.stringify(r.body));
  const [a, b, ...mehr] = r.body.error.split('\n');
  assert.match(a, /^Scholz, Martin \(Verordnung vom 23\.08\.2026\): .*Blanko/i);
  assert.match(b, /^Winter, Jonas \(Verordnung vom 25\.08\.2026\): Ort des Hausbesuchs fehlt\./);
  assert.deepEqual([mehr, r.body.prescriptionId], [[], uuid(1)]);
  assert.notEqual(r.body.code, 'HAUSBESUCH_ORT_FEHLT');
  nichtsPassiert();
});

test('Erstellen: der Hausbesuch-Konflikt zweier Verordnungen steht mit in der Liste', async () => {
  const hb = { hausbesuch: true, hausbesuch_ort: 'haeuslich', prescription_sessions: physioVerordnung('x').prescription_sessions.map((/** @type {any} */ s) => ({ ...s, bookings: { hausbesuch: true } })) };
  const [a, b, c] = drei('ergo', [hb, hb, OFFEN]);
  b.patient_id = a.patient_id; b.leads = a.leads;
  baue([a, b, c]);
  const r = await create();
  assert.deepEqual([r.status, r.body.code, r.body.prescriptionId], [422, 'HAUSBESUCH_DOPPELT_AM_TAG', uuid(1)]);
  const zeilen = r.body.error.split('\n');
  assert.equal(zeilen.length, 3);
  assert.match(zeilen[0], /^Scholz, Martin \(Verordnung vom 23\.08\.2026\): Am 01\.09\.2026 steht für diesen Patienten/);
  assert.match(zeilen[1], /^Scholz, Martin \(Verordnung vom 24\.08\.2026\): Am 01\.09\.2026 /);
  assert.match(zeilen[2], /^Winter, Jonas /);
  nichtsPassiert();
});

for (const bereich of ['ergo', 'physio']) {
  test(`Sammelkorrektur ${bereich}: beide offenen Verordnungen mit Namen, keine Nummer verbraucht`, async () => {
    const verordnungen = drei(bereich, [{}, OFFEN, OFFEN]).map(v => ({ ...v, abrechnung_id: 'ab-alt', abrechnung_status: 'rejected' }));
    baue(verordnungen, verordnungen.map(v => zeileZu(v, { absetzung_eur: 70.01 })), bereich === 'ergo' ? 'ergotherapie' : 'physiotherapy');
    const r = await rufe('POST', '/abrechnung/korrektur', { zeilenIds: verordnungen.map(v => `z-${v.id}`), grund: 'Test', betragBestaetigt: true });
    assert.deepEqual([r.status, r.body], [422, { code: `${bereich.toUpperCase()}_ENTLASSMERKMAL_UNGEKLAERT`, prescriptionId: uuid(2),
      error: `Brandt, Erika (Verordnung vom 24.08.2026): ${ENTLASS}\nWinter, Jonas (Verordnung vom 25.08.2026): ${ENTLASS}` }]);
    nichtsPassiert();
  });
}

test('Helfer: nur 422 wird gesammelt, andere Fehler gehen unverändert weiter', () => {
  const rx = drei('ergo');
  assert.deepEqual(bildeVerordnungenAb(rx, (r, i) => `${i}:${r.id}`), rx.map((r, i) => `${i}:${r.id}`));
  for (const fehler of [new TypeError('kaputt'), Object.assign(new Error('Kassenbuch'), { status: 500 }), Object.assign(new Error('gemischt'), { status: 400 })]) {
    assert.throws(() => bildeVerordnungenAb(rx, (r, i) => { if (i === 0) throw Object.assign(new Error('offen'), { status: 422 }); throw fehler; }), e => e === fehler);
  }
});

test('Helfer: Kennung am Anfang fällt weg, ohne Patient oder Datum bleibt der Satz lesbar, `validation` bleibt', () => {
  const wirf = (/** @type {any} */ mehr) => (/** @type {any} */ r) => { throw Object.assign(new Error(`Verordnung ${r.id.slice(0, 8)} (Mia (alt) Test): Tage fehlen.`), { status: 422, code: 'X', ...mehr }); };
  const fang = (/** @type {any} */ rx, mehr = {}) => { try { bildeVerordnungenAb([rx], wirf(mehr)); } catch (e) { return /** @type {any} */ (e); } };
  const id = uuid(1);
  assert.equal(fang({ id, patient_name: 'Mia (alt) Test', ausstellungsdatum: '2027-01-04', leads: { first_name: 'Mia', last_name: 'Test' } }).message, 'Test, Mia (Verordnung vom 04.01.2027): Tage fehlen.');
  assert.match(fang({ id, ausstellungsdatum: '2027-01-04', leads: null }).message, /^Verordnung vom 04\.01\.2027: /);
  assert.match(fang({ id, leads: { last_name: 'Test' } }).message, /^Test \(Verordnung ohne Ausstellungsdatum\): /);
  const validation = { ok: false };
  assert.equal(fang({ id, leads: null }, { validation }).validation, validation);
});

// ── Punkt 3: Höchstmenge in Kassendatei und Vorprüfung ─────────────────────

/** `n` erbrachte Termine, wöchentlich ab 01.09.2026. @param {number} n @param {any} [extra] */
const termine = (n, extra = {}) => Array.from({ length: n }, (_, i) => ({ id: `t${i}`, session_number: i + 1, status: 'done', heilmittel_index: 0, ergaenzend_erbracht: false, bookings: null,
  done_at: new Date(Date.UTC(2026, 8, 1 + i, 9)).toISOString(), ...extra }));
/** Kassendatei: Zahl der vorrangigen Einheiten oder der Fehler. @param {number} n @param {any} [extra] @param {any} [jeTermin] */
function datei(n, extra = {}, jeTermin = {}) {
  const rx = { ...drei('ergo')[0], anzahl_einheiten: 60, befreiungen: [], prescription_sessions: termine(n, jeTermin), ...extra };
  try { return mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'ergotherapie').sessions.reduce((/** @type {number} */ s, /** @type {any} */ z) => s + z.anzahl, 0); }
  catch (e) { return /** @type {any} */ (e); }
}
/** @param {any} e @param {RegExp} satz */
const haeltAn = (e, satz) => { assert.deepEqual([e.status, e.code], [422, 'ERGO_UEBER_HOECHSTMENGE'], String(e.stack || e)); assert.match(e.message, satz); };

test('Höchstmenge Ergo: 10 gehen, 11 halten an, mit Zahl und Ausweg', () => {
  assert.equal(datei(10), 10);
  haeltAn(datei(11), /^Für SB1 sind höchstens 10 Einheiten abrechenbar, erbracht sind 11\. (?!.*(?:zurücknehmen|ankreuzen)).*Bitte Diagnose und Diagnosegruppe mit der Verordnung vergleichen\. .*klären\.$/);
  haeltAn(datei(12, { diagnosegruppe: 'SB 1-a' }), /^Für SB1 sind höchstens 10 Einheiten abrechenbar, erbracht sind 12\. /);
  assert.equal(datei(20, { diagnosegruppe: 'PS2', heilmittel_position: '54105' }), 20);
  haeltAn(datei(21, { diagnosegruppe: 'PS2', heilmittel_position: '54105' }), /^Für PS2 sind höchstens 20 /);
});

test('Höchstmenge Ergo: Doppelbehandlung zählt je Einheit', () => {
  assert.equal(datei(5, { doppelbehandlung: true }), 10);
  haeltAn(datei(6, { doppelbehandlung: true }), /höchstens 10 .* sind 12\./);
});

test('Höchstmenge Ergo: ergänzende Heilmittel, Hausbesuche und Schiene zählen nicht mit', () => {
  const erg = { ergaenzend_position: '54301', ergaenzend_einheiten: 10 };
  assert.equal(datei(10, erg, { ergaenzend_erbracht: true }), 20);
  assert.equal(datei(10, { hausbesuch: true, hausbesuch_ort: 'haeuslich' }, { bookings: { hausbesuch: true } }), 20);
  haeltAn(datei(11, { ...erg, ergaenzend_einheiten: 11 }, { ergaenzend_erbracht: true }), /erbracht sind 11\./);
  haeltAn(datei(11, { heilmittel_items: [{ code: '54102', einheiten: 6 }, { code: '54103', einheiten: 5 }],
    prescription_sessions: termine(11).map((s, i) => ({ ...s, heilmittel_index: i < 6 ? 0 : 1 })) }), /erbracht sind 11\./);
});

test('Höchstmenge Ergo: LHB/BVB nach Liste mit und ohne Kreuz, 24 bei zweimal pro Woche; das Kreuz allein gibt nichts', () => {
  const zweimal = { frequenz: '2x pro Woche' };
  const LISTE = { icd10: 'G35.0', diagnosegruppe: 'EN2', is_lhb_bvb: true };
  // gkv-302 25.4: Ohne Listeneintrag gibt es weder mehr Einheiten noch 04, auch nicht unter der Höchstmenge.
  for (const n of [6, 11, 24]) assert.equal(/** @type {any} */ (datei(n, { ...zweimal, is_lhb_bvb: true })).code, 'LHB_KREUZ_OHNE_ANSPRUCH', String(n));
  for (const lhb of [LISTE, { ...LISTE, is_lhb_bvb: false }]) {
    assert.equal(datei(24, { ...zweimal, ...lhb }), 24, JSON.stringify(lhb));
    haeltAn(datei(25, { ...zweimal, ...lhb }), /höchstens 24 Einheiten abrechenbar.*erbracht sind 25\./);
  }
  // Auf der Liste, aber für eine andere Diagnosegruppe: keine Ausnahme.
  haeltAn(datei(11, { ...zweimal, icd10: 'G35.0' }), /^Für SB1 sind höchstens 10 /);
  // Seltener als wöchentlich: 12 Wochen ergeben 3, es gilt aber mindestens die Regelhöchstmenge (gkv-302, 24.12.2026).
  assert.equal(datei(10, { ...LISTE, frequenz: 'monatlich' }), 10);
  haeltAn(datei(11, { ...LISTE, frequenz: 'monatlich' }), /^Für EN2 sind höchstens 10 Einheiten abrechenbar, erbracht sind 11\. /);
  // Ohne Frequenz gilt die Empfehlung des Katalogs (bis zu 3 je Woche).
  assert.equal(datei(36, { ...LISTE, frequenz: null }), 36);
  haeltAn(datei(37, { ...LISTE, frequenz: null }), /höchstens 36 Einheiten .* weil die Frequenz fehlt\./);
  // Nicht lesbar: Es hält die Frequenz an, keine geratene Menge.
  assert.match(datei(30, { ...LISTE, frequenz: 'nach Bedarf' }).message, /^Die Therapiefrequenz „nach Bedarf“ ist für die Abrechnung nicht lesbar\./);
  // „Täglich“: 60 sind sicher zulässig. Diagnosegruppe unbekannt: keine Sperre.
  assert.equal(datei(60, { ...LISTE, frequenz: 'täglich' }), 60);
  // Darüber ließ der Deckel bis zur Korrektur 1 still 10 weg.
  const taeglich = /** @type {any} */ (datei(70, { ...LISTE, frequenz: 'täglich', anzahl_einheiten: 84 }));
  assert.deepEqual([taeglich.status, taeglich.code], [422, 'ERGO_ANTEIL_UEBERSCHRITTEN'], String(taeglich));
  for (const diagnosegruppe of ['XX9', null]) assert.equal(/** @type {any} */ (datei(30, { diagnosegruppe })).code, 'ERGO_DIAGNOSEGRUPPE', 'ohne gültige Gruppe keine Datei (E18a)');
});

const ZWEI_HEILMITTEL = [{ code: '54102', bezeichnung: MFB, einheiten: 6 }, { code: '54103', bezeichnung: 'Sensomotorisch-perzeptive Behandlung', einheiten: 6 }];
/** 6 + 6 verordnet, zulässig 5 + 5; erbracht a + b. @param {number} a @param {number} b */
const jeHeilmittel = (a, b) => ({ anzahl_einheiten: 12, heilmittel_items: ZWEI_HEILMITTEL, prescription_sessions: termine(a + b).map((s, i) => ({ ...s, heilmittel_index: i < a ? 0 : 1 })) });

test('Zwei Heilmittel: 6 + 4 und 4 + 6 halten an, 5 + 5 geht mit allen 10', () => {
  assert.equal(datei(10, jeHeilmittel(5, 5)), 10);
  for (const [a, b, name] of /** @type {[number, number, string][]} */ ([[6, 4, 'Motorisch-funktionelle'], [4, 6, 'Sensomotorisch-perzeptive']])) {
    const e = /** @type {any} */ (datei(10, jeHeilmittel(a, b)));
    assert.deepEqual([e.status, e.code], [422, 'ERGO_ANTEIL_UEBERSCHRITTEN'], String(e));
    assert.match(e.message, new RegExp(`${name}.*6 Einheiten erbracht, abrechenbar sind höchstens 5`));
  }
});

test('Zwei Heilmittel 6 + 4: Vorprüfung und Erstellen halten mit demselben Satz an', async () => {
  baue(drei('ergo', [{}, jeHeilmittel(6, 4), {}]));
  const v = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: lage.db.prescriptions.map(r => r.id) });
  const stop = v.body.mapFehler.filter((/** @type {any} */ m) => m.severity === 'stop');
  assert.deepEqual(stop.map((/** @type {any} */ m) => [m.prescriptionId, m.code]), [[uuid(2), 'ERGO_ANTEIL_UEBERSCHRITTEN']]);
  const r = await create();
  assert.deepEqual([r.status, r.body.code, r.body.error], [422, 'ERGO_ANTEIL_UEBERSCHRITTEN', `Brandt, Erika (Verordnung vom 24.08.2026): ${stop[0].text}`]);
  nichtsPassiert();
});

test('Höchstmenge: Logopädie bekommt keine Ergo-Sperre', () => {
  const rx = { ...drei('ergo')[0], therapie_bereich: 'logo', heilmittel: 'Stimmtherapie', heilmittel_position: '33102', diagnosegruppe: 'ST1', icd10: 'R49.0', anzahl_einheiten: 60, befreiungen: [], prescription_sessions: termine(12) };
  // Dort kürzt der Mengendeckel auf die zulässigen 10, statt anzuhalten (lib/mengendeckel.js).
  assert.equal(mapPrescriptionToDtaShape(rx, rx.leads, rx.aerzte, null, 'logopaedie').sessions.length, 10);
});

test('Höchstmenge Ergo: Erstellen und Vorprüfung nennen dieselbe Verordnung', async () => {
  baue(drei('ergo', [{}, { anzahl_einheiten: 12, prescription_sessions: termine(12) }, {}]));
  const v = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: lage.db.prescriptions.map(r => r.id) });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  const stop = v.body.mapFehler.filter((/** @type {any} */ m) => m.severity === 'stop');
  assert.deepEqual(stop.map((/** @type {any} */ m) => [m.prescriptionId, m.code]), [[uuid(2), 'ERGO_UEBER_HOECHSTMENGE']]);
  const gelesen = lage.abfragen.filter(a => a.startsWith('GET prescriptions') && /heilmittel_position/.test(a));
  assert.ok(gelesen.some(a => /entlassmanagement/.test(a) && /entlassungsdatum/.test(a)), 'die Vorprüfung liest das Entlassmerkmal, sonst hält sie immer daran an');
  const r = await create();
  assert.deepEqual([r.status, r.body.code, r.body.prescriptionId], [422, 'ERGO_UEBER_HOECHSTMENGE', uuid(2)]);
  assert.equal(r.body.error, `Brandt, Erika (Verordnung vom 24.08.2026): ${stop[0].text}`);
  nichtsPassiert();
});
