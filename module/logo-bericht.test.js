import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baueAnfrage, empfiehltBeides, logoBerichtHtml, ladeDokuText, vorbelegung } from './logo-bericht.js';

const VO = { ausstellungsdatum: '2026-11-02', diagnosegruppe: 'SP1', einzel_minuten: '45', gruppe_minuten: '', frequenz: '1-2x wöchentlich', doppelbehandlung: false, hausbesuch: true, einheiten_verordnet: 10, bericht_angefordert: true, zeilen: [], icd: ['F80.1'], diagnose: '' };
const VORGABEN = { patient: { vorname: 'Mia', nachname: 'Muster', geburtsdatum: '2021-03-04', krankenkasse: 'Testkasse' }, arzt: { name: 'Dr. Erfunden', email: 'arzt@example.invalid' }, verordnung: VO, erbracht: { anzahl: 8, von: '2026-11-05', bis: '2026-12-17' } };

test('Vorbelegung kommt aus der Verordnung, ohne Angabe bleibt sie leer', () => {
  assert.deepEqual(vorbelegung(VO), { einzel_minuten: '45', gruppe_minuten: '', frequenz: '1-2x wöchentlich', doppelbehandlung: false, hausbesuch: true });
  assert.deepEqual(vorbelegung({}), { einzel_minuten: '', gruppe_minuten: '', frequenz: '', doppelbehandlung: false, hausbesuch: false });
});

test('Fehlt die Behandlungszeit auf der Verordnung, sagt es die Maske und nennt keine 30 Minuten', () => {
  const html = logoBerichtHtml({ ...VORGABEN, verordnung: { ...VO, einzel: true, einzel_minuten: '', zeit_angenommen: true } });
  assert.match(html, /steht keine Behandlungszeit/); assert.doesNotMatch(html, /30/);
});

test('Maske: beide Vorlagen, beide Hinweise, Kreuz der Verordnung sichtbar', () => {
  const html = logoBerichtHtml(VORGABEN);
  for (const w of ['Verordnungsbericht (Anhang A)', 'Ausführlicher Bericht auf Anforderung (Anhang C)', 'auf der Verordnung angekreuzt', 'Anhang B', 'Mia Muster', 'Dokumentation einfügen']) assert.ok(html.includes(w), w);
  assert.match(html, /data-lb-kreuz="ja"/);
  assert.match(logoBerichtHtml({ ...VORGABEN, verordnung: { ...VO, bericht_angefordert: false } }), /data-lb-kreuz="nein"/);
});

test('Maske Anhang C: nur diese Verordnung, ohne Hausbesuch und Frequenz in der Übersicht', () => {
  const liste = (/** @type {any} */ v) => /<dl[\s\S]*<\/dl>/.exec(logoBerichtHtml(v))?.[0] || '';
  const voll = liste({ ...VORGABEN, verordnung: { ...VO, einzel: true } });
  assert.ok(voll.includes('8 (diese Verordnung)')); assert.ok(voll.includes('05.11.2026 bis 17.12.2026 (diese Verordnung)')); assert.ok(voll.includes('Einzeltherapie 45 Minuten'));
  assert.doesNotMatch(voll, /Hausbesuch|1-2x/);
  assert.doesNotMatch(liste({ ...VORGABEN, erbracht: { anzahl: null, von: '', bis: '' } }), /diese Verordnung/);
  assert.match(logoBerichtHtml(VORGABEN), /data-lb-an="hausbesuch" checked/, 'Anhang A behält die Empfehlung');
});

test('Hinweis: Beendigung oder Pause ohne Fortführung, aber Angaben zur weiteren Therapie', () => {
  const a = (/** @type {string[]} */ empfehlungen, mehr = {}) => ({ empfehlungen, einzel_minuten: '', gruppe_minuten: '', frequenz: '', doppelbehandlung: false, hausbesuch: false, ...mehr });
  for (const e of [['pause'], ['beendigung'], ['beendigung', 'wiedervorstellung']]) {
    for (const m of [{ einzel_minuten: '45' }, { gruppe_minuten: '45' }, { frequenz: '1x' }, { doppelbehandlung: true }, { hausbesuch: true }]) assert.equal(empfiehltBeides(a(e, m)), true, JSON.stringify([e, m]));
    assert.equal(empfiehltBeides(a(e, { frequenz: '  ' })), false, 'rechts leer');
  }
  for (const e of [[], ['fortfuehrung'], ['fortfuehrung', 'pause'], ['wiedervorstellung']]) assert.equal(empfiehltBeides(a(e, { einzel_minuten: '45' })), false, String(e));
});

test('Maske: Texte aus der Datenbank werden maskiert', () => {
  const html = logoBerichtHtml({ ...VORGABEN, patient: { ...VORGABEN.patient, vorname: '<img src=x>' } });
  assert.ok(!html.includes('<img')); assert.ok(html.includes('&lt;img'));
});

test('Anfrage: gleiche Kennung bei jeder Wiederholung, Angaben und Verlauf getrennt', () => {
  const w = { vorlage: 'anhang_a', verlauf: 'gut', an_email: ' a@example.invalid ', angaben: { therapeutische_diagnose: 'SES' } };
  const a = baueAnfrage({ aktion: 'mail', rxId: 'r1', berichtId: 'k1', werte: w });
  assert.deepEqual(a, { aktion: 'mail', prescription_id: 'r1', bericht_id: 'k1', vorlage: 'anhang_a', verlauf: 'gut', an_email: 'a@example.invalid', angaben: { therapeutische_diagnose: 'SES' } });
  assert.equal(baueAnfrage({ aktion: 'druck', rxId: 'r1', berichtId: 'k1', werte: w }).bericht_id, 'k1');
});

/** @param {Record<string, any>} antwort */
const sb = (antwort) => ({ from: (/** @type {string} */ t) => {
  /** @type {any} */ const b = {}; const r = antwort[t] || { data: [], error: null };
  for (const m of ['select', 'eq', 'neq', 'lte', 'order', 'limit', 'not', 'is', 'in', 'range']) b[m] = () => b;
  b.maybeSingle = async () => r; b.then = (/** @type {any} */ ja, /** @type {any} */ nein) => Promise.resolve(r).then(ja, nein);
  return b;
} });
const rx = { data: { owner_id: 'o1', patient_id: 'p1' }, error: null };
const sitzung = (/** @type {string} */ id, /** @type {string} */ vo, /** @type {string} */ notes) => ({ id, prescription_id: vo, booking_id: null, status: 'done', done_at: '2026-11-05T09:00:00Z', notes, prescriptions: { id: vo } });

test('Dokumentation: nur Einträge dieser Verordnung', async () => {
  const text = await ladeDokuText(sb({ prescriptions: rx, prescription_sessions: { data: [sitzung('s1', 'r1', 'Lautbildung geübt'), sitzung('s2', 'fremd', 'Knie mobilisiert')], error: null } }), 'r1');
  assert.equal(text, '05.11.2026: Lautbildung geübt');
});

test('Dokumentation: jeder Ladefehler wird gemeldet statt still weggelassen', async () => {
  const fehler = { data: null, error: { code: 'XX', message: 'synthetisch' } };
  for (const t of ['prescriptions', 'behandlungsnotizen', 'prescription_sessions', 'bookings']) {
    await assert.rejects(ladeDokuText(sb({ prescriptions: rx, [t]: fehler }), 'r1'), /Dokumentation konnte nicht geladen werden/, t);
  }
});

test('Dokumentation: gemeinsamer Termin mit einer Physio-Verordnung bringt deren Einträge nicht in den Logo-Bericht', async () => {
  const notiz = (/** @type {string} */ id, /** @type {string | null} */ vo, /** @type {string} */ text) => ({ id, eintrag_id: id, version: 1, ist_aktuell: true, kategorie: 'behandlung', text, datum: '2026-11-05', created_at: `2026-11-05T09:0${id}:00Z`, booking_id: 'b1', prescription_id: vo });
  const am = (/** @type {any} */ s) => ({ ...s, booking_id: 'b1' });
  const text = await ladeDokuText(sb({
    prescriptions: rx,
    behandlungsnotizen: { data: [notiz('1', 'r1', 'Wortfindung'), notiz('2', 'physio', 'Kraftgrad 4'), notiz('3', null, 'Mutter war dabei')], error: null },
    prescription_sessions: { data: [am(sitzung('s1', 'physio', 'Knie mobilisiert')), am(sitzung('s2', 'r1', 'Gemeinsam')), am(sitzung('s3', 'physio', 'Gemeinsam'))], error: null },
  }), 'r1');
  for (const w of ['Wortfindung', 'Mutter war dabei', 'Gemeinsam']) assert.ok(text.includes(w), w);
  assert.doesNotMatch(text, /Kraftgrad|Knie/);
});
