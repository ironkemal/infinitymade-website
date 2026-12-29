// Über der Höchstmenge erbracht: Physio und Podologie halten vor der Kassendatei an, nie still gekürzt (gkv-302, 27.12.2026). Was die
// Regeln offen lassen, ist nur ein Hinweis. Echte Router, erfundene Daten. Preise 2026 von Hand: KG 29,63 €, Zuzahlung 2,96 € je Einheit.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

const { mapPrescriptionToDtaShape, mapVerordnungToDtaShape } = await import('./abrechnung.routes.js');
const { betraegeDerKassendatei } = await import('../zuzahlung/verordnung-soll.js');

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, []));

const KASSE = '108310400';
const offen = { status: 'completed', abrechnung_status: 'bereit', abrechnung_id: null, belegnummer: null };
const KG = '20501', KMT = '20106', MT = '21201', WAERME = '21501', KAELTE = '21534', MLD = '20201', BANDAGE = '20204', INHALATION = '21801';
const tag = (/** @type {number} */ i, abstand = 3) => new Date(Date.UTC(2026, 8, 1 + abstand * i, 9)).toISOString();
const sitzungen = (/** @type {number} */ n, mehr = {}, ab = 0) => Array.from({ length: n }, (_, i) =>
  ({ id: `s${ab + i}`, session_number: ab + i + 1, status: 'done', done_at: tag(ab + i), heilmittel_index: 0, ergaenzend_erbracht: false, bookings: null, ...mehr }));
/** @param {number} n erbracht @param {any} [mehr] */
const vo = (n, mehr = {}) => ({ ...physioVerordnung('v1'), ...offen, is_blanko: false, is_lhb_bvb: false, rezept_typ: 'standard', anzahl_einheiten: n, prescription_sessions: sitzungen(n), ...mehr });
/** Mehrere Heilmittel: [code, verordnet, erbracht]. @param {Array<[string, number, number]>} liste @param {any} [mehr] */
function mehrere(liste, mehr = {}) {
  let ab = 0;
  const s = liste.flatMap(([, , erbracht], i) => { const teil = sitzungen(erbracht, { heilmittel_index: i }, ab); ab += erbracht; return teil; });
  return vo(0, { anzahl_einheiten: liste.reduce((a, [, v]) => a + v, 0), prescription_sessions: s,
    heilmittel_items: liste.map(([code, einheiten]) => ({ code, einheiten, bezeichnung: code })), ...mehr });
}
/** @param {any} rx @returns {{ code: string | null, text: string, hinweise: string[] }} */
function urteil(rx) {
  try {
    const p = mapPrescriptionToDtaShape({ befreiungen: [], ...rx }, rx.leads, rx.aerzte, new Map(), 'physiotherapy');
    return { code: null, text: '', hinweise: /** @type {any} */ (p).mengenHinweise || [] };
  } catch (e) {
    const f = /** @type {any} */ (e);
    if (f.status !== 422) throw e;
    return { code: f.code, text: f.message, hinweise: [] };
  }
}
const frei = (/** @type {any} */ rx) => assert.deepEqual(urteil(rx), { code: null, text: '', hinweise: [] });
const hinweis = (/** @type {any} */ rx, /** @type {RegExp} */ muster) => {
  const u = urteil(rx); assert.equal(u.code, null, u.text); assert.equal(u.hinweise.length, 1, JSON.stringify(u)); assert.match(u.hinweise[0], muster);
};
const haelt = (/** @type {any} */ rx, /** @type {RegExp} */ muster, code = 'PHYSIO_UEBER_HOECHSTMENGE') => {
  const u = urteil(rx); assert.equal(u.code, code, JSON.stringify(u)); assert.match(u.text, muster);
};
const SATZ = 'Für WS sind höchstens 6 Einheiten abrechenbar, erbracht sind 8. Die Behandlungen darüber zahlt die Kasse nicht. '
  + 'Bitte Diagnose und Diagnosegruppe mit der Verordnung vergleichen. Sonst bitte mit der Arztpraxis oder der Krankenkasse klären.';

test('Physio WS: 6 gehen durch, 7 und 8 halten an; Doppelbehandlung zählt 2', () => {
  frei(vo(6));
  haelt(vo(7), /höchstens 6 .* erbracht sind 7\./);
  assert.equal(urteil(vo(8)).text, SATZ);
  haelt(vo(8, { doppelbehandlung: true, prescription_sessions: sitzungen(4) }), /erbracht sind 8\./);
  frei(vo(8, { prescription_sessions: sitzungen(6) }));
});

test('Physio: jede Gruppe mit ihrer Höchstmenge, alte und fremde Gruppen ungeprüft', () => {
  for (const [dg, max] of /** @type {Array<[string, number]>} */ ([['WS', 6], ['EX', 6], ['CS', 6], ['AT', 6], ['GE', 6], ['LY', 6], ['SO1', 6], ['SO2', 6], ['SO3', 6], ['SO4', 6], ['SO5', 6], ['ZN', 10], ['PN', 10]])) {
    frei(vo(max, { diagnosegruppe: dg, icd10: 'Z99.9' }));
    haelt(vo(max + 1, { diagnosegruppe: dg, icd10: 'Z99.9' }), new RegExp(`Für ${dg} sind höchstens ${max} `));
  }
  haelt(vo(8, { diagnosegruppe: 'ws-a' }), /Für WS /);
  for (const dg of ['WS1', 'EX3', 'LY3', 'CD1', '', null]) frei(vo(12, { diagnosegruppe: dg }));
});

test('Physio: Blanko, Privat, Selbstzahler und BG werden nicht geprüft', () => {
  for (const mehr of [{ is_blanko: true }, { rezept_typ: 'blanko' }, { rezeptart: 'privat' }, { rezeptart: 'selbstzahler' }, { rezeptart: 'bg' }]) {
    assert.notEqual(urteil(vo(8, mehr)).code, 'PHYSIO_UEBER_HOECHSTMENGE', JSON.stringify(mehr));
  }
  haelt(vo(8, { rezeptart: null }), /höchstens 6/);
});

test('Physio: Kompressionsbandagierung zählt nicht mit', () => {
  frei(mehrere([[MLD, 6, 6], [BANDAGE, 12, 12]], { diagnosegruppe: 'LY', icd10: 'I89.0' }));
  haelt(mehrere([[MLD, 8, 7], [BANDAGE, 8, 1]], { diagnosegruppe: 'LY', icd10: 'I89.0' }), /erbracht sind 7\./);
});

const LISTE = { icd10: 'G35.0', diagnosegruppe: 'ZN' };
test('Physio LHB/BVB nach Liste: 12 Wochen mal Frequenz, auch ohne Kreuz; ohne Frequenz die Empfehlung', () => {
  for (const kreuz of [true, false]) {
    frei(vo(24, { ...LISTE, is_lhb_bvb: kreuz, frequenz: '1-2x wöchentlich' }));
    haelt(vo(25, { ...LISTE, is_lhb_bvb: kreuz, frequenz: '1-2x wöchentlich' }), /^Für ZN sind höchstens 24 .* 12 Wochen mit der verordneten Frequenz/);
  }
  frei(vo(36, { ...LISTE, frequenz: null }));
  haelt(vo(37, { ...LISTE, frequenz: null }), /höchstens 36 .*weil die Frequenz fehlt/);
});

test('Physio LHB/BVB: unlesbare Frequenz hält an, „täglich“ über 60 ist nur ein Hinweis', () => {
  haelt(vo(20, { ...LISTE, frequenz: 'nach Bedarf' }), /^Die Therapiefrequenz „nach Bedarf“ ist für die Abrechnung nicht lesbar/, 'THERAPIEFREQUENZ_UNLESBAR');
  frei(vo(60, { ...LISTE, frequenz: 'täglich' }));
  hinweis(vo(61, { ...LISTE, frequenz: 'täglich' }), /„Täglich“ .*Sicher abrechenbar sind 60 /);
});

test('Physio LHB/BVB: fehlt nur das Geburtsdatum oder der zweite Code, nennt die Sperre den Beleg', () => {
  const alter = { icd10: 'R26.0', diagnosegruppe: 'SO3', frequenz: '1x wöchentlich' }, lead = physioVerordnung('v1').leads;
  frei(vo(8, { ...alter, leads: { ...lead, geburtsdatum: '1940-01-01' } }));
  haelt(vo(8, { ...alter, leads: { ...lead, geburtsdatum: null } }), /höchstens 6 .*fehlt das Geburtsdatum\. Bitte in der Patientenakte nachtragen\.$/);
  haelt(vo(8, { ...alter }), /Die Behandlungen darüber zahlt die Kasse nicht/);
});

test('Physio, mehrere vorrangige: Summe hält an, je Heilmittel gilt der aufgerundete Anteil', () => {
  haelt(mehrere([[KG, 4, 4], [MT, 4, 4]]), /erbracht sind 8\./);
  frei(mehrere([[KG, 4, 3], [MT, 4, 3]]));
  haelt(mehrere([[KG, 4, 4], [MT, 4, 2]]), /^Von „20501“ sind 4 Einheiten erbracht, abrechenbar sind höchstens 3\. Für WS sind zusammen 6 /, 'PHYSIO_ANTEIL_UEBERSCHRITTEN');
  frei(mehrere([[KG, 3, 3], [MT, 3, 3]]));
  // 5 + 4 auf 6: 3,33 und 2,67. Sicher ist 3 + 3; 4 + 2 ist nur anders gerundet.
  frei(mehrere([[KG, 5, 3], [MT, 4, 3]]));
  hinweis(mehrere([[KG, 5, 4], [MT, 4, 2]]), /Wie dabei gerundet wird, ist nicht geregelt/);
});

test('Physio, ergänzend: zählt nicht zur Höchstmenge, aber höchstens so oft wie vorrangige verordnet', () => {
  frei(vo(6, { ergaenzend_position: WAERME, prescription_sessions: sitzungen(6, { ergaenzend_erbracht: true }) }));
  frei(mehrere([[KG, 6, 6], [WAERME, 6, 6]]));
  frei(mehrere([[KG, 6, 4], [KAELTE, 6, 6]]));
  haelt(mehrere([[KG, 4, 4], [WAERME, 6, 5]]), /^Das ergänzende Heilmittel ist 5 Mal erbracht, abrechenbar ist es höchstens 4 Mal/, 'PHYSIO_ERGAENZEND_UEBER_HOECHSTMENGE');
  hinweis(mehrere([[KG, 12, 6], [WAERME, 12, 8]]), /vom vorrangigen sind nur 6 Einheiten abrechenbar/);
});

test('Physio: vorrangig oder ergänzend entscheidet Position und Diagnosegruppe', () => {
  // Warmpackung ist in SO5 das vorrangige Heilmittel, KMT in AT das ergänzende.
  haelt(vo(8, { heilmittel_position: WAERME, diagnosegruppe: 'SO5', icd10: 'Z99.9' }), /Für SO5 sind höchstens 6 /);
  frei(mehrere([[KG, 6, 6], [KMT, 6, 6]], { diagnosegruppe: 'AT', icd10: 'Z99.9' }));
  haelt(mehrere([[KG, 6, 6], [KMT, 6, 6]]), /erbracht sind 12\./);
  // Inhalation: neben KG ergänzend, allein vorrangig.
  frei(mehrere([[KG, 6, 6], [INHALATION, 6, 6]], { diagnosegruppe: 'AT', icd10: 'Z99.9' }));
  haelt(vo(8, { heilmittel_position: INHALATION, diagnosegruppe: 'AT', icd10: 'Z99.9' }), /Für AT /);
  hinweis(vo(8, { heilmittel_position: KAELTE }), /^Ein ergänzendes Heilmittel ist allein verordnet und 8 Mal erbracht/);
  frei(vo(6, { heilmittel_position: KAELTE }));
  // Zwei verschiedene ergänzende Heilmittel werden nicht zusammengezählt.
  frei(vo(4, { heilmittel_position: WAERME, ergaenzend_position: KAELTE, prescription_sessions: sitzungen(4, { ergaenzend_erbracht: true }) }));
});

test('Physio, Massage: mehr als 12 je Verordnungsfall ist nur ein Hinweis', () => {
  const m = { ...LISTE, heilmittel_position: KMT, frequenz: '2x wöchentlich' };
  frei(vo(12, m));
  hinweis(vo(13, m), /auf 12 Einheiten je Verordnungsfall begrenzt, erbracht sind 13\./);
});

test('Physio: Vorprüfung und Erstellen nennen denselben Satz, nichts wird verbraucht; 6 × KG ergeben 177,78 €', async () => {
  const bereit = (/** @type {any} */ rx) => { stelle([rx], []); lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung'; };
  bereit(vo(8));
  const v = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: ['v1'] });
  assert.deepEqual(v.body.mapFehler.filter((/** @type {any} */ m) => m.severity === 'stop').map((/** @type {any} */ m) => [m.prescriptionId, m.code, m.text]), [['v1', 'PHYSIO_UEBER_HOECHSTMENGE', SATZ]]);
  const r = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
  assert.deepEqual([r.status, r.body.code], [422, 'PHYSIO_UEBER_HOECHSTMENGE'], JSON.stringify(r.body));
  assert.ok(r.body.error.endsWith(SATZ), r.body.error);
  assert.deepEqual([lage.nummern, lage.geschrieben, Object.keys(lage.dateien)], [0, [], []]);

  bereit(vo(6));
  const ok = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
  // 6 × 29,63 = 177,78; Zuzahlung 6 × 2,96 + 10,00 = 27,76
  assert.deepEqual([ok.status, ok.body.totalBrutto, ok.body.totalZu], [200, 177.78, 27.76], JSON.stringify(ok.body));
});

test('Physio: ein offener Punkt steht in der Vorprüfung als Hinweis und hält nichts an', async () => {
  stelle([vo(8, { heilmittel_position: KAELTE, heilmittel: 'Kälte' })], []);
  const v = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: ['v1'] });
  assert.deepEqual(v.body.mapFehler.filter((/** @type {any} */ m) => /MENGE/.test(m.code)).map((/** @type {any} */ m) => [m.prescriptionId, m.severity, m.code]), [['v1', 'warn', 'HOECHSTMENGE_UNGEKLAERT']]);
});

test('Physio-Vorschau: kein Betrag, sondern der Satz; ein Hinweis lässt den Betrag stehen', () => {
  const sicht = (/** @type {any} */ rx) => betraegeDerKassendatei({ rx: { befreiungen: [], ...rx }, sector: 'physiotherapy' });
  assert.deepEqual(sicht(vo(8)), { datei: null, dateiGrund: SATZ, dateiCode: 'PHYSIO_UEBER_HOECHSTMENGE' });
  assert.deepEqual(sicht(vo(6)), { datei: { brutto: 177.78, zuzahlung: 27.76 }, dateiGrund: null });
  const offenerPunkt = sicht(vo(8, { heilmittel_position: KAELTE }));
  assert.ok(Number(offenerPunkt.datei?.brutto) > 0);
  assert.equal(offenerPunkt.dateiHinweise?.length, 1);
});

test('Physio: im alten System begonnen und ohne Behandlungstage hält weiter der bisherige Satz an', () => {
  const u = urteil(vo(6, { prescription_sessions: sitzungen(4), hinweise: 'Teilweise im Altsystem erbracht: 4' }));
  assert.equal(u.code, 'BEHANDLUNGSTAGE_FEHLEN', JSON.stringify(u));
});

test('Physio: die Korrektur eines eingereichten Belegs fordert nicht zum Ändern auf', async () => {
  const rx = vo(8, { belegnummer: 'B-v1', abrechnung_status: 'rejected', absetzung_grund: 'Datenfehler', status: 'billed', abrechnung_id: 'ab-alt' });
  stelle([rx], [zeileZu(rx, { absetzung_eur: 70.01 })]);
  Object.assign(lage.db.abrechnung[0], { status: 'rejected', betriebsart: 'echt', updated_at: '2026-10-01T09:00:00Z' });
  const r = await rufe('POST', '/abrechnung/korrektur', { zeilenIds: ['z-v1'], grund: 'Test', betragBestaetigt: true });
  assert.deepEqual([r.status, r.body.code], [422, 'PHYSIO_UEBER_HOECHSTMENGE'], JSON.stringify(r.body));
  assert.match(r.body.error, /mit mehr Einheiten abgerechnet, als zulässig sind\. Für WS sind höchstens 6 Einheiten abrechenbar, erbracht sind 8\. .*Praxura-Support informieren\.$/);
  assert.doesNotMatch(r.body.error, /vergleichen/);
});

// ── Podologie ──────────────────────────────────────────────────────────────
const behandlungen = (/** @type {number} */ n, codes = ['78010'], abstand = 28) => Array.from({ length: n }, (_, i) =>
  ({ id: `b${i}`, owner_id: 'inhaber', verordnung_id: 'v1', behandlungsdatum: tag(i, abstand).slice(0, 10), hpnr_codes: codes, herkunft: null, storniert_am: null }));
/** @param {any[]} beh @param {any} [mehr] */
function podo(beh, mehr = {}) {
  const rx = { befreiungen: [], ...podoVerordnung('v1'), ...offen, anzahl_einheiten: beh.length, ...mehr };
  try { return mapVerordnungToDtaShape(rx, rx.leads, rx.aerzte, beh).sessions.length; }
  catch (e) { const f = /** @type {any} */ (e); if (f.status !== 422) throw e; return `${f.code}: ${f.message}`; }
}
const UI = { diagnosegruppe: 'UI2', icd10: 'L60.0', leitsymptomatik: 'a' };

test('Podologie: DF 6, NF 6, QF 6, UI1 8, UI2 4; darüber hält die Datei an', () => {
  for (const [dg, max] of /** @type {Array<[string, number]>} */ ([['DF', 6], ['DF-c', 6], ['NF', 6], ['QF', 6], ['UI1', 8], ['UI2', 4]])) {
    const code = dg.startsWith('UI') ? '78610' : '78020', mehr = { ...(dg.startsWith('UI') ? UI : {}), diagnosegruppe: dg };
    assert.equal(podo(behandlungen(max, [code], 7), mehr), max, dg);
    assert.match(String(podo(behandlungen(max + 1, [code], 7), mehr)), new RegExp(`^PODO_UEBER_HOECHSTMENGE: Für ${dg.slice(0, dg.startsWith('UI') ? 3 : 2)} sind höchstens ${max} Behandlungen abrechenbar, erbracht sind ${max + 1}\\.`));
  }
});

test('Podologie: Befundung und Kontrolle zählen nicht mit; Privat und Genehmigungskreuz halten nicht an', () => {
  assert.equal(podo([...behandlungen(6, ['78010', '78030'], 7), { ...behandlungen(1, ['78040'])[0], id: 'e', behandlungsdatum: '2026-08-31' }]), 13);
  assert.equal(podo([...behandlungen(4, ['78610'], 7), { ...behandlungen(1, ['78510'])[0], id: 'k', behandlungsdatum: '2026-10-20' }], UI), 5);
  assert.equal(podo(behandlungen(8), { rezeptart: 'privat' }), 8);
  assert.equal(podo(behandlungen(8), { is_lhb_bvb: true }), 8);
});

test('Podologie: Erstellen hält an und verbraucht nichts, 6 Behandlungen laufen durch', async () => {
  const stand = (/** @type {number} */ n, mehr = {}) => {
    stelle([{ ...podoVerordnung('v1'), ...offen, anzahl_einheiten: n, ...mehr }], []);
    lage.db.profiles[0].sector = 'podologie'; lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
    lage.db.podologie_behandlungen = behandlungen(n, ['78010'], 14);
  };
  stand(8);
  const r = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], betragBestaetigt: true });
  assert.equal(r.status, 422, JSON.stringify(r.body));
  assert.match(JSON.stringify(r.body.details), /Für DF sind höchstens 6 Behandlungen abrechenbar, erbracht sind 8\. Die Behandlungen darüber zahlt die Kasse nicht/);
  assert.deepEqual([lage.nummern, Object.keys(lage.dateien)], [0, []]);
  stand(6);
  const ok = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], betragBestaetigt: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.deepEqual([ok.body.sessionCount, ok.body.warnungen.filter((/** @type {any} */ w) => w.code === 'HOECHSTMENGE_UNGEKLAERT')], [6, []]);
  stand(8, { is_lhb_bvb: true });
  const kreuz = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], betragBestaetigt: true });
  assert.equal(kreuz.status, 200, JSON.stringify(kreuz.body));
  assert.match(kreuz.body.warnungen.find((/** @type {any} */ w) => w.code === 'HOECHSTMENGE_UNGEKLAERT')?.text, /nur mit einer Genehmigung/);
});
