// Kreuz „LHB / BVB“ ohne Anspruch nach Liste: Kassendatei, Vorprüfung und Korrektur halten mit 422 an, nie 04 und nie still 03
// (gkv-302, 25.4). Der alte Beleg bleibt bedienbar: Anzeige, Zahlungseingang, Absetzung und Wieder-Öffnen. Echte Router, erfundene Daten.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { ermittleZuzahlungSoll, betraegeDerKassendatei, SOLL_FELDER } = await import('../zuzahlung/verordnung-soll.js');
const { createClient } = await import('@supabase/supabase-js');

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, []));

const CODE = 'LHB_KREUZ_OHNE_ANSPRUCH';
const TEXT = 'Diese Diagnose steht nicht auf der Liste für LHB/BVB. Bitte die Kennzeichnung entfernen. Mit einer Genehmigung der Krankenkasse '
  + 'bleibt die Verordnung vorerst Entwurf, weil sich die Genehmigung noch nicht erfassen lässt.';
const EINGEREICHT = 'Diese Verordnung wurde mit LHB/BVB abgerechnet, die Diagnose steht aber nicht auf der Liste. Sie kann so nicht erneut eingereicht werden. '
  + 'Bitte mit der Krankenkasse klären, ob eine Genehmigung vorliegt, und den Praxura-Support informieren.';
const KASSE = '108310400';
const ERGO = { therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', diagnosegruppe: 'SB1', icd10: 'M19.04', leitsymptomatik: ['a'] };
const SEKTOR = /** @type {Record<string, string>} */ ({ physio: 'physiotherapy', ergo: 'ergotherapie', logo: 'logopaedie' });
const FAELLE = /** @type {const} */ (['physio', 'ergo']);
const offen = { status: 'completed', abrechnung_status: 'bereit', abrechnung_id: null, belegnummer: null };

/** @param {string} bereich @param {any} [mehr] */
const vo = (bereich, mehr = {}) => ({ ...physioVerordnung('v1'), ...(bereich === 'ergo' ? ERGO : {}), is_blanko: false, is_lhb_bvb: true, rezept_typ: 'standard', ...mehr });
/** Kassendatei: Verordnungsart oder der Fehler. @param {any} rx */
function art(rx) {
  try { return mapPrescriptionToDtaShape({ befreiungen: [], ...rx }, rx.leads, rx.aerzte, new Map(), SEKTOR[rx.therapie_bereich]).verordnung.verordnungsart; }
  catch (e) { return /** @type {any} */ (e); }
}
/** @param {any} e @param {string | RegExp} text */
const haelt = (e, text) => {
  assert.deepEqual([e?.status, e?.code], [422, CODE], String(e?.stack || e));
  if (typeof text === 'string') assert.equal(e.message, text); else assert.match(e.message, text);
};
/** @param {any[]} verordnungen @param {any[]} [zeilen] */
function baue(verordnungen, zeilen = []) {
  stelle(verordnungen, zeilen);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  lage.db.profiles[0].sector = SEKTOR[verordnungen[0].therapie_bereich];
}
const unberuehrt = () => assert.deepEqual([lage.nummern, lage.geschrieben, Object.keys(lage.dateien)], [0, [], []], 'keine Nummer verbraucht, nichts geschrieben');

const LISTE = /** @type {Record<string, any>} */ ({ physio: { icd10: 'G35.0', diagnosegruppe: 'ZN' }, ergo: { icd10: 'G35.0', diagnosegruppe: 'EN2' } });
for (const b of FAELLE) {
  test(`Kassendatei ${b}: nicht gelistet hält an, gelistet ergibt 04, ohne Kreuz 03`, () => {
    haelt(art(vo(b)), TEXT);
    assert.equal(art(vo(b, LISTE[b])), '04');
    assert.equal(art(vo(b, { ...LISTE[b], icd10: 'g35.0 ' })), '04');
    assert.equal(art(vo(b, { is_lhb_bvb: false })), '03');
    assert.equal(art(vo(b, { ...LISTE[b], is_lhb_bvb: false })), '03');
  });
  test(`Kassendatei ${b}: Diagnosegruppe passt nicht, Alter nicht erfüllt, ICD fehlt`, () => {
    haelt(art(vo(b, { icd10: 'G35.0' })), /^Die Diagnosegruppe (WS|SB1) passt nicht zum Eintrag der Diagnose auf der Liste für LHB\/BVB \(dort: .*\)\. .*Kennzeichnung entfernen\.$/);
    const alter = b === 'physio' ? { icd10: 'R26.0', diagnosegruppe: 'SO3' } : { icd10: 'F00.1', diagnosegruppe: 'PS4', heilmittel: 'Hirnleistungstraining', heilmittel_position: '54104' };
    const jung = { ...physioVerordnung('v1').leads, geburtsdatum: '1980-01-01' }, alt = { ...jung, geburtsdatum: '1940-01-01' };
    haelt(art(vo(b, { ...alter, leads: jung })), /^Die Altersbedingung der Liste für LHB\/BVB war am Ausstellungstag nicht erfüllt\. .*Kennzeichnung entfernen\.$/);
    assert.equal(art(vo(b, { ...alter, leads: alt })), '04');
    haelt(art(vo(b, { icd10: null })), /ICD-10/);
  });
  test(`Kassendatei ${b}: Stichtag der Liste`, () => {
    const g23 = { icd10: 'G23.2', diagnosegruppe: b === 'physio' ? 'ZN' : 'EN1' };
    haelt(art(vo(b, { ...g23, ausstellungsdatum: '2026-08-25' })), TEXT);
    const tage2027 = physioVerordnung('v1').prescription_sessions.map((/** @type {any} */ s, /** @type {number} */ i) => ({ ...s, done_at: `2027-01-${11 + 7 * i}T09:00:00Z` }));
    assert.equal(art(vo(b, { ...g23, ausstellungsdatum: '2027-01-04', prescription_sessions: tage2027 })), '04');
  });
  test(`${b}: Vorprüfung und Erstellen nennen denselben Satz, nichts wird verbraucht; ohne Kreuz läuft es durch`, async () => {
    baue([vo(b, offen)]);
    const v = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: ['v1'] });
    assert.deepEqual(v.body.mapFehler.filter((/** @type {any} */ m) => m.severity === 'stop').map((/** @type {any} */ m) => [m.prescriptionId, m.code, m.text]), [['v1', CODE, TEXT]]);
    const r = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
    assert.deepEqual([r.status, r.body.code], [422, CODE], JSON.stringify(r.body));
    assert.ok(r.body.error.endsWith(TEXT), r.body.error);
    unberuehrt();
    baue([vo(b, { ...offen, is_lhb_bvb: false })]);
    const ohne = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
    assert.equal(ohne.status, 200, JSON.stringify(ohne.body));
  });
  test(`${b}: Vorschau trägt den Satz der Kassendatei, der Anspruch an den Patienten bleibt`, async () => {
    const supabase = createClient('http://localhost:54321', 'synthetic');
    baue([vo(b, offen)]);
    const soll = await ermittleZuzahlungSoll({ supabase, rx: vo(b, offen), tenantId: 'inhaber', sector: SEKTOR[b] });
    const ohne = await ermittleZuzahlungSoll({ supabase, rx: vo(b, { ...offen, is_lhb_bvb: false }), tenantId: 'inhaber', sector: SEKTOR[b] });
    assert.equal(soll.soll, ohne.soll);
    assert.ok(Number(soll.soll) > 0);
    assert.deepEqual(betraegeDerKassendatei({ rx: { befreiungen: [], ...vo(b, offen) }, sector: SEKTOR[b] }), { datei: null, dateiGrund: TEXT });
    assert.deepEqual(betraegeDerKassendatei({ rx: { befreiungen: [], ...vo(b, { belegnummer: 'B-1' }) }, sector: SEKTOR[b] }), { datei: null, dateiGrund: EINGEREICHT });
    assert.match(SOLL_FELDER, /\bbelegnummer\b/, 'sonst fordert die Vorschau zum Entfernen eines gesperrten Kreuzes auf');
  });

  // ── Bereits eingereicht ─────────────────────────────────────────────────
  const beleg = (/** @type {any} */ mehr = {}) => {
    const rx = vo(b, { belegnummer: 'B-v1', abrechnung_status: 'rejected', absetzung_grund: 'Datenfehler', ...mehr });
    baue([rx], [zeileZu(rx, { absetzung_eur: 70.01 })]);
    Object.assign(lage.db.abrechnung[0], { status: 'rejected', betriebsart: 'echt', updated_at: '2026-10-01T09:00:00Z' });
    return rx;
  };
  test(`${b}: Korrektur eines festgeschriebenen Belegs hält an, ohne zum Entfernen aufzufordern`, async () => {
    beleg();
    const r = await rufe('POST', '/abrechnung/korrektur', { zeilenIds: ['z-v1'], grund: 'Test', betragBestaetigt: true });
    assert.deepEqual([r.status, r.body.code], [422, CODE], JSON.stringify(r.body));
    assert.ok(r.body.error.endsWith(EINGEREICHT), r.body.error);
    assert.doesNotMatch(r.body.error, /entfernen/);
    unberuehrt();
    beleg({ icd10: 'G35.0' });
    const dg = await rufe('POST', '/abrechnung/korrektur', { zeilenIds: ['z-v1'], grund: 'Test', betragBestaetigt: true });
    assert.match(dg.body.error, /wurde mit LHB\/BVB abgerechnet, die Diagnosegruppe passt aber nicht zum Eintrag der Liste\. .*Praxura-Support informieren\.$/);
    assert.doesNotMatch(dg.body.error, /entfernen/);
  });
  test(`${b}: Korrektur mit gelisteter Diagnose läuft weiter`, async () => {
    beleg(LISTE[b]);
    const r = await rufe('POST', '/abrechnung/korrektur', { zeilenIds: ['z-v1'], grund: 'Test', betragBestaetigt: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  });
  test(`${b}: Anzeige, Zahlungseingang, Absetzung und Wieder-Öffnen des alten Belegs gehen weiter`, async () => {
    beleg();
    const anzeige = await rufe('GET', '/abrechnung/ab-alt/zeilen');
    assert.deepEqual([anzeige.status, anzeige.body.zeilen?.length, anzeige.body.zeilen?.[0].netto_eur], [200, 1, 70.01], JSON.stringify(anzeige.body));
    const geld = await rufe('POST', '/abrechnung/ab-alt/zahlung', { betragEur: 70.01, datum: '2026-11-20' });
    assert.equal(geld.status, 200, JSON.stringify(geld.body));
    assert.equal(lage.db.abrechnung_zahlung.length, 1);
    assert.equal((await rufe('GET', '/abrechnung/ab-alt/zahlung')).body.zahlungen.length, 1);
    beleg();
    // Der Storno im Statusdialog gehört der Podologie; Physio und Ergo tragen die Absetzung ein und öffnen wieder.
    const betrag = await rufe('PATCH', '/abrechnung/zeile/z-v1/absetzung', { betragEur: 70.01, grund: 'Laut Schreiben' });
    assert.equal(betrag.status, 200, JSON.stringify(betrag.body));
    const auf = await rufe('POST', '/abrechnung/zeile/z-v1/vkz01-ausnahme', { grund: 'datei_abgewiesen' });
    assert.equal(auf.status, 200, JSON.stringify(auf.body));
    assert.deepEqual([lage.db.prescriptions[0].is_lhb_bvb, lage.db.prescriptions[0].belegnummer], [true, 'B-v1'], 'der alte Beleg bleibt, wie er eingereicht wurde');
    // Auch wieder geöffnet geht 04 nicht erneut hinaus.
    const neu = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
    assert.deepEqual([neu.status, neu.body.code, lage.nummern], [422, CODE, 0], JSON.stringify(neu.body));
    assert.ok(neu.body.error.endsWith(EINGEREICHT));
  });
}

test('Unverändert: Logo mit Kreuz ergibt 04, Blanko 05', () => {
  assert.equal(art(vo('physio', { therapie_bereich: 'logo', heilmittel: 'Stimmtherapie', heilmittel_position: '33102', diagnosegruppe: 'ST1', icd10: 'R49.0' })), '04');
  const blanko = art(vo('physio', { is_blanko: true, rezept_typ: 'blanko' }));
  assert.notEqual(blanko?.code, CODE);
});

test('Unverändert: Podologie-Datei prüft das Kreuz nicht', async () => {
  const rx = { ...podoVerordnung('v1'), ...offen, is_lhb_bvb: true };
  baue([{ ...rx, therapie_bereich: 'podo' }]);
  lage.db.profiles[0].sector = 'podologie';
  const r = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true, betragBestaetigt: true });
  assert.notEqual(r.body.code, CODE);
});
