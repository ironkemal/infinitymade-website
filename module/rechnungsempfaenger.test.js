// Abweichender Rechnungsempfänger (0211): Regeln, Snapshot, Ansicht und PDF. Nur erfundene Daten.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { brauchtEinwilligung, dritterFuerEntwurf, dritterSnapshot, druckfassung, einwilligungsText, monate, pruefeDritten, pruefeEmpfaenger, unter18 } from './rechnungsempfaenger.js';
import { rechnungSnapshotsGeprueft } from './rechnung-snapshot.js';
import { mountRechnungsansicht, openInvView } from './rechnung-ansicht.js';
import { fuelleBelegPositionen } from './rechnung-druck.js';
import { aggregateInvLines } from './rechnung-editor.js';
import * as server from '../api-backend/lib/rechnung-pdf.js';

const HEUTE = '2027-01-10';
const PATIENT = { first_name: 'Erika', last_name: 'Beispiel', geburtsdatum: '1980-03-04' };
const an = (x) => ({ rechnung_an_art: 'person', rechnung_an_beziehung: 'andere', rechnung_an_name: 'Otto Zahler', rechnung_an_strasse: 'Weg 2', rechnung_an_plz: '53721',
  rechnung_an_ort: 'Siegburg', rechnung_an_email: null, rechnung_an_nachweis_am: null, rechnung_an_kostenuebernahme_am: null, ...x });
const FIRMA = an({ rechnung_an_art: 'firma', rechnung_an_beziehung: null, rechnung_an_name: 'Muster GmbH' });
const snapVon = (e, x = {}) => dritterSnapshot({ patient: PATIENT, empfaenger: e, invoiceType: 'privat', bereich: 'physio', heute: HEUTE, ...x });

test('nur Privat- und Selbstzahlerrechnungen gehen an Dritte', () => {
  for (const typ of ['zuzahlung', 'gkv', 'bg', 'ausfall', null, undefined]) assert.equal(snapVon(FIRMA, { invoiceType: typ }), null, String(typ));
  for (const typ of ['privat', 'selbstzahler']) assert.equal(snapVon(FIRMA, { invoiceType: typ }).art, 'dritter');
  assert.equal(snapVon({ rechnung_an_art: null }), null);
});

test('Einwilligung: Firma immer, Person nur ohne Vertretungsrecht', () => {
  const kind = '2010-01-01';
  assert.equal(brauchtEinwilligung(FIRMA, kind, HEUTE), true);
  assert.equal(brauchtEinwilligung(an({}), kind, HEUTE), true);
  assert.equal(brauchtEinwilligung(an({ rechnung_an_beziehung: 'vertretung' }), kind, HEUTE), false);
  assert.equal(brauchtEinwilligung(an({ rechnung_an_beziehung: 'vertretung' }), '2009-01-10', HEUTE), true, 'ab dem 18. Geburtstag');
  assert.equal(brauchtEinwilligung(an({ rechnung_an_beziehung: 'betreuung' }), null, HEUTE), true);
  assert.equal(brauchtEinwilligung(an({ rechnung_an_beziehung: 'betreuung', rechnung_an_nachweis_am: '2027-01-01' }), null, HEUTE), false);
  assert.equal(unter18('2009-01-11', HEUTE), true);
  assert.equal(unter18(null, HEUTE), false);
});

test('Snapshot: gedruckt wird nur, was der Einwilligungstext nennt', () => {
  const firma = snapVon(FIRMA);
  assert.equal(firma.leistung, 'Physiotherapeutische Behandlung');
  assert.equal(firma.diagnose, false);
  assert.deepEqual(firma.bezug, ['Behandelte Person: Erika Beispiel', 'Leistungsempfänger: Erika Beispiel']);
  assert.doesNotMatch(JSON.stringify(firma), /1980|04\.03/);
  assert.deepEqual(snapVon(an({ rechnung_an_kostenuebernahme_am: '2027-01-02' })).bezug, ['Behandelte Person: Erika Beispiel', 'Geboren: 04.03.1980']);
  assert.doesNotMatch(JSON.stringify(snapVon(an({}), { invoiceType: 'selbstzahler' })), /04\.03\.1980/);
  assert.equal(snapVon(an({})).diagnose, false);
  assert.equal(snapVon(an({ rechnung_an_beziehung: 'vertretung' }), { patient: { ...PATIENT, geburtsdatum: '2015-01-01' } }).diagnose, true);
  assert.match(einwilligungsText(FIRMA), /Muster GmbH, Weg 2, 53721 Siegburg/);
});

test('Eingaben: Pflichtfelder, Zukunft, Vertretung nur unter 18', () => {
  const o = { geburtsdatum: '1980-03-04', heute: HEUTE };
  assert.equal(pruefeEmpfaenger(an({}), o), null);
  assert.equal(pruefeEmpfaenger({ rechnung_an_art: null }, o), null);
  assert.match(pruefeEmpfaenger(an({ rechnung_an_beziehung: null }), o), /Beziehung/);
  assert.match(pruefeEmpfaenger(an({ rechnung_an_plz: null }), o), /Anschrift/);
  assert.match(pruefeEmpfaenger(an({ rechnung_an_email: 'a@b' }), o), /E-Mail/);
  assert.match(pruefeEmpfaenger(an({ rechnung_an_beziehung: 'vertretung' }), o), /unter 18/);
  assert.match(pruefeEmpfaenger(FIRMA, { ...o, zustimmung: '2027-01-11' }), /Zukunft/);
});

/** Supabase-Attrappe: leads-Zeile und Antwort der Prüf-Funktion. */
const sbMit = (lead, pruef, leadFehler = null) => ({
  from: (t) => { const q = { select: () => q, eq: () => q, maybeSingle: async () => (t === 'leads' ? { data: leadFehler ? null : lead, error: leadFehler } : { data: { therapie_bereich: 'podo' }, error: null }) }; return q; },
  rpc: async () => pruef,
});

test('Entwurf: zulässig → Dritter, sonst Rückfrage; Abbruch speichert nicht; Lesefehler nie still', async () => {
  const q = { patientId: 'p', rezeptId: 'r', invoiceType: 'privat', sektor: 'physiotherapy' }, lead = { ...PATIENT, ...FIRMA };
  const frei = await dritterFuerEntwurf(sbMit(lead, { data: null, error: null }), q, async () => assert.fail('keine Rückfrage'));
  assert.equal(frei.snap.leistung, 'Podologische Behandlung', 'Bereich der Verordnung vor Bereich der Praxis');
  /** @type {any} */ let dialog;
  const frage = (ok) => async (o) => { dialog = o; return ok; };
  assert.deepEqual(await dritterFuerEntwurf(sbMit(lead, { data: 'EINWILLIGUNG_FEHLT' }), q, frage(true)), { snap: null });
  assert.match(dialog.message, /Muster GmbH.*keine gültige Einwilligung/);
  assert.equal(await dritterFuerEntwurf(sbMit(lead, { data: 'EINWILLIGUNG_FEHLT' }), q, frage(false)), null);
  assert.equal(await dritterFuerEntwurf(sbMit(lead, null, { message: 'weg' }), q, undefined), null);
  assert.deepEqual(await dritterFuerEntwurf(sbMit(lead, null), { ...q, invoiceType: 'zuzahlung' }, undefined), { snap: null });
  assert.ok(await pruefeDritten(sbMit(null, { data: null, error: { message: 'x' } }), 'p', { art: 'dritter' }, false), 'Prüffehler zählt als Nein');
});

test('rechnungSnapshotsGeprueft setzt den Dritten ein', async () => {
  const snap = await rechnungSnapshotsGeprueft(sbMit({ ...PATIENT, ...FIRMA }, { data: null, error: null }), { profil: { business_name: 'P', street: 'Weg 1' }, patientId: 'p', rezeptId: null, invoiceType: 'selbstzahler', sektor: 'logopaedie' }, {});
  assert.equal(snap.empfaenger_snapshot.name, 'Muster GmbH');
  assert.equal(snap.empfaenger_snapshot.leistung, 'Logopädische Behandlung');
  assert.equal(snap.aussteller_snapshot.name, 'P');
});

test('Monate und Firmenfassung: Browser und Server gleich', () => {
  for (const [von, bis] of [['2027-03-02', '2027-03-20'], ['2027-03-02', '2027-04-01'], ['2027-03-31T22:30:00Z', null], ['2026-12-31T23:30:00Z', null], [null, null]]) assert.equal(monate(von, bis), server.monate(von, bis), `${von}`);
  assert.equal(monate('2027-03-02', '2027-04-01'), 'März 2027 – April 2027');
  assert.equal(monate('2027-03-31T22:30:00Z', null), 'April 2027');
  const inv = { notes: 'geheim', empfaenger_snapshot: snapVon(FIRMA), line_items: [{ title: 'MLD', unit_price: 10, quantity: 2, ust_satz: 0, leistungsdaten: ['2027-03-02'], leistungsdatum: '2027-03-02' }] };
  assert.deepEqual(druckfassung(inv), server.druckfassung(inv));
  const eigen = { notes: 'x', empfaenger_snapshot: { art: 'patient' } };
  assert.equal(druckfassung(eigen), eigen);
});

// ── Ansicht und PDF ─────────────────────────────────────────────────────────
const RX = { heilmittel: 'Manuelle Lymphdrainage', icd10: 'C50.9', diagnosegruppe: 'LY2', ausstellungsdatum: '2027-02-20', frequenz: '2x wöchentlich', rezeptart: 'privat', aerzte: { arzt_name: 'Dr. Geheim', lanr: '123456601', bsnr: '987654300' } };
const AKTE = { ...PATIENT, street: 'Privatweg 9', plz: '99999', city: 'Wohnort', krankenkasse: 'Testkasse', versichertennummer: 'A123456789', email: 'p@example.invalid' };
const rechnung = (snap) => ({ id: 'i', patient_id: 'p', prescription_id: 'r', invoice_type: 'privat', status: 'sent', payment_status: 'pending', invoice_number: 'R-1', issued_at: '2027-04-02', created_at: '2027-04-01',
  leistung_von: '2027-03-02', leistung_bis: '2027-03-09', notes: 'Notiz zur Lymphe', subtotal: 80, total_patient: 80, kassenzuzahlung: 0, steuerhinweis_text: 'Umsatzsteuerfrei',
  aussteller_snapshot: { name: 'Testpraxis', strasse: 'Weg 1', plzOrt: '12345 Ort', bank: {} }, empfaenger_snapshot: snap,
  line_items: [{ title: 'MLD 45', unit_price: 40, quantity: 1, leistungsdaten: ['2027-03-02'], leistungsdatum: '2027-03-02' }, { title: 'KG', unit_price: 40, quantity: 1, leistungsdaten: ['2027-03-09'], leistungsdatum: '2027-03-09' }] });

async function ansicht(inv, pruef = { data: null, error: null }) {
  const nodes = new Map(), meldungen = [];
  global.document = /** @type {any} */ ({ getElementById: (id) => { if (!nodes.has(id)) nodes.set(id, { textContent: '', innerHTML: '', hidden: false, style: {}, parentElement: { style: {} }, removeAttribute() {}, addEventListener() {} }); return nodes.get(id); } });
  const from = (t) => { const q = { select: () => q, eq: () => q, in: () => (t === 'prescription_sessions' ? Promise.resolve({ data: [] }) : q), maybeSingle: async () => ({ data: t === 'leads' ? AKTE : RX }) }; return q; };
  mountRechnungsansicht({ liste: () => [inv], profile: () => ({}), escapeHtml: (s) => s, formatEur: (n) => `${n} €`, supabase: { from, rpc: async () => pruef }, leistungszeitraum: () => ({}), fuelleBelegPositionen, aggregateInvLines, merkeRechnung() {}, showToast: (m) => meldungen.push(m) });
  await openInvView('i');
  const n = (id) => nodes.get(id) || {};
  const text = ['invvPatient', 'invvLeistungszeitraum', 'invvRx', 'invvLineBody', 'invvNotes', 'invvTotalLabel'].map((id) => `${n(id).textContent}\n${n(id).innerHTML}`).join('\n');
  return { text, druckGesperrt: n('invvPrintBtn').disabled, rxVersteckt: n('invvRxBlock').hidden, meldungen };
}
async function pdfText(inv) {
  const pdf = await server.erzeugeRechnungPdf({ inv, patient: AKTE, rx: RX, profil: {} });
  const doc = await getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
  let s = '';
  for (let i = 1; i <= doc.numPages; i++) s += (await (await doc.getPage(i)).getTextContent()).items.map((x) => /** @type {any} */ (x).str).join(' ') + '\n';
  return s.replace(/\s+/g, ' ');
}
const IMMER_VERBOTEN = /Dr\. Geheim|123456601|987654300|20\.02\.2027|wöchentlich|Testkasse|A123456789|Privatweg|Wohnort/;

test('Firma: weder Ansicht noch PDF verraten Einzelheiten der Behandlung', async () => {
  const inv = rechnung(snapVon(FIRMA)), a = await ansicht(inv);
  for (const [wo, text] of [['Ansicht', a.text], ['PDF', await pdfText(inv)]]) {
    assert.doesNotMatch(text, IMMER_VERBOTEN, wo);
    assert.doesNotMatch(text, /C50|LY2|Lymph|MLD|KG|04\.03\.1980|0[29]\.03\.2027/, wo);
    assert.match(text, /Muster GmbH/, wo); assert.match(text, /Behandelte Person: Erika Beispiel/, wo);
    assert.match(text, /Physiotherapeutische Behandlung/, wo); assert.match(text, /März 2027/, wo); assert.match(text, /2×/, wo);
  }
  assert.equal(a.rxVersteckt, true); assert.equal(a.druckGesperrt, false);
});

test('Angehörige: Heilmittel und Tage ja, Diagnose und Arzt nein; Datenschutzhinweis steht drauf', async () => {
  const inv = rechnung(snapVon(an({}))), a = await ansicht(inv);
  for (const [wo, text] of [['Ansicht', a.text], ['PDF', await pdfText(inv)]]) {
    assert.doesNotMatch(text, IMMER_VERBOTEN, wo); assert.doesNotMatch(text, /C50|LY2/, wo);
    assert.match(text, /Otto Zahler/, wo); assert.match(text, /Lymphdrainage/, wo); assert.match(text, /02\.03\.2027/, wo); assert.match(text, /Hinweis zum Datenschutz/, wo);
  }
});

test('gesetzliche Vertretung sieht die Diagnose, den Arzt weiterhin nicht', async () => {
  const inv = rechnung(snapVon(an({ rechnung_an_beziehung: 'vertretung' }), { patient: { ...PATIENT, geburtsdatum: '2015-01-01' } }));
  for (const text of [(await ansicht(inv)).text, await pdfText(inv)]) { assert.match(text, /C50\.9/); assert.doesNotMatch(text, IMMER_VERBOTEN); }
});

test('ohne gültige Einwilligung ist der Druck gesperrt; an den Patienten bleibt alles wie bisher', async () => {
  const zu = await ansicht(rechnung(snapVon(FIRMA)), { data: 'EINWILLIGUNG_FEHLT', error: null });
  assert.equal(zu.druckGesperrt, true); assert.match(zu.meldungen.join(' '), /keine gültige Einwilligung/);
  const p = await ansicht(rechnung({ v: 1, art: 'patient', name: 'Erika Beispiel' }), { data: 'X', error: null });
  assert.equal(p.druckGesperrt, false); assert.match(p.text, /C50\.9/); assert.match(p.text, /Dr\. Geheim/); assert.match(p.text, /Notiz zur Lymphe/);
});

test('unbekannte Empfängerart fällt nie still auf den Patienten zurück', async () => {
  const inv = rechnung({ v: 2, art: 'neu', name: 'X' }), a = await ansicht(inv);
  assert.match(a.text, /Empfänger kann nicht angezeigt werden/); assert.doesNotMatch(a.text, /Privatweg/);
  assert.throws(() => server.empfaengerZeilen(inv, AKTE));
});

test('Leistungsempfänger bleibt bei einer Firma immer der Patient, auch mit Kostenübernahme (ST-06)', () => {
  assert.ok(snapVon({ ...FIRMA, rechnung_an_kostenuebernahme_am: '2027-01-02' }).bezug.includes('Leistungsempfänger: Erika Beispiel'));
});

test('Stornobeleg an eine Firma nennt die Originalrechnung, aber nicht den Grund', async () => {
  const inv = { storno_von: 'o1', invoice_number: 'INV-2027-0002', issued_at: '2027-01-10', invoice_type: 'privat', notes: 'Storno zu INV-2027-0001 — Diagnose falsch',
    line_items: [{ title: 'Krankengymnastik', quantity: 1, unit_price: -30 }], total_patient: -30, empfaenger_snapshot: snapVon(FIRMA) };
  const buf = await server.erzeugeRechnungPdf({ inv, original: { invoice_number: 'INV-2027-0001', issued_at: '2027-01-05' } });
  const doc = await getDocument({ data: new Uint8Array(buf) }).promise;
  const text = (await (await doc.getPage(1)).getTextContent()).items.map((i) => i.str).join(' ');
  assert.match(text, /Stornorechnung/); assert.match(text, /INV-2027-0001 vom 05\.01\.2027/);
  assert.doesNotMatch(text, /Diagnose|Krankengymnastik/);
});
