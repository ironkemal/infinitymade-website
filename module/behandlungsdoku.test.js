import test from 'node:test';
import assert from 'node:assert/strict';
import { baueEintraege, berichtText, darfAendern, fehlerText, filtere, gruppiere, kurzfassung, ladeDoku, speichereEintrag } from './behandlungsdoku-daten.js';
import { eintragHtml, filterAuswahl, letzterEintrag } from './behandlungsdoku.js';

const zeile = (o = {}) => ({ id: 'n1', eintrag_id: 'e1', version: 1, ist_aktuell: true, kategorie: 'behandlung', text: 'MT LWS', wichtig: false,
  booking_id: 'b1', prescription_id: 'r1', datum: '2026-12-01', verfasst_von: 'anna', created_at: '2026-12-01T09:00:00Z', storniert_am: null, ...o });
const sitzung = (o = {}) => ({ id: 's1', prescription_id: 'r1', booking_id: 'b1', session_number: 3, status: 'done', done_at: '2026-12-01T09:00:00Z', notes: null,
  prescriptions: { id: 'r1', heilmittel: 'KG', anzahl_einheiten: 6 }, bookings: { id: 'b1', start_time: '2026-12-01T08:00:00Z' }, ...o });

test('Fassungen: aktuelle sichtbar, Erstverfasser bleibt, Korrektor und frühere Fassung getrennt', () => {
  const [e, ...rest] = baueEintraege([zeile({ id: 'n2', version: 2, text: 'MT HWS', verfasst_von: 'chef', created_at: '2026-12-02T10:00:00Z' }), zeile({ ist_aktuell: false })],
    [{ id: 'd1', notiz_id: 'n1' }, { id: 'd2', notiz_id: 'fremd' }]);
  assert.equal(rest.length, 0);
  assert.deepEqual([e.id, e.text, e.verfasser, e.geaendertVon, e.version], ['n2', 'MT HWS', 'anna', 'chef', 2]);
  assert.deepEqual(e.fassungen.map((f) => f.text), ['MT LWS']);
  assert.deepEqual(e.anhaenge.map((d) => d.id), ['d1'], 'Anhang der alten Fassung bleibt am Eintrag');
});

test('Zeitleiste: mehrere Einträge je Termin, alte Sitzungsnotiz einmal, neueste Gruppe oben, Tag in Berliner Zeit', () => {
  const eintraege = baueEintraege([zeile(), zeile({ id: 'n3', eintrag_id: 'e3', kategorie: 'befund', created_at: '2026-12-01T09:05:00Z' }),
    zeile({ id: 'n4', eintrag_id: 'e4', booking_id: null, datum: '2026-12-10' })]);
  const alt = sitzung({ id: 's0', booking_id: 'b0', notes: 'früher', bookings: { id: 'b0', start_time: '2026-11-30T23:30:00Z' }, done_at: '2026-12-01T00:10:00Z' });
  const g = gruppiere({ eintraege, sitzungen: [sitzung(), alt, { ...alt, id: 's9', prescription_id: 'r2' }] });
  assert.deepEqual(g.map((x) => [x.datum, x.eintraege.length]), [['2026-12-10', 1], ['2026-12-01', 2], ['2026-12-01', 1]]);
  assert.equal(g[0].titel, 'Ohne Termin');
  assert.match(g[1].titel, /Einheit 3 von 6/);
  assert.equal(g[2].eintraege[0].alt, true);
});

test('Filter und Suche; storniert zählt nicht als wichtig', () => {
  const g = gruppiere({ eintraege: baueEintraege([zeile({ wichtig: true, text: 'Marcumar!' }),
    zeile({ id: 'n2', eintrag_id: 'e2', wichtig: true, storniert_am: '2026-12-02T10:00:00Z', storno_grund: 'falsch' })]) });
  assert.equal(filtere(g, { filter: 'wichtig' })[0].eintraege.length, 1);
  assert.equal(filtere(g, { suche: 'marcumar' })[0].eintraege.length, 1);
  assert.equal(filtere(g, { filter: 'ziel' }).length, 0);
  assert.deepEqual(filterAuswahl(g).map(([k]) => k), ['alle', 'wichtig', 'behandlung']);
  assert.equal(kurzfassung(g).gesamt, 1);
});

test('Therapiebericht: Internes und Storniertes bleibt draußen, älteste zuerst', () => {
  const g = gruppiere({ eintraege: baueEintraege([zeile(), zeile({ id: 'n2', eintrag_id: 'e2', kategorie: 'absprache', text: 'zahlt nicht' }),
    zeile({ id: 'n3', eintrag_id: 'e3', booking_id: null, datum: '2026-11-01', kategorie: 'befund', text: 'ROM\n90°' }),
    zeile({ id: 'n4', eintrag_id: 'e4', text: 'falscher Patient', storniert_am: '2026-12-02T10:00:00Z' })]) });
  assert.equal(berichtText(g), '01.11.2026: Befund: ROM 90°\n01.12.2026: MT LWS');
});

test('Ändern: nur Verfasser oder Inhaber, nie alt oder storniert', () => {
  const [e] = baueEintraege([zeile()]);
  assert.equal(darfAendern(e, { userId: 'anna', ownerId: 'chef' }), true);
  assert.equal(darfAendern(e, { userId: 'chef', ownerId: 'chef' }), true);
  assert.equal(darfAendern(e, { userId: 'ben', ownerId: 'chef' }), false);
  assert.equal(darfAendern({ ...e, storno: { am: '', von: null, grund: '' } }, { userId: 'anna', ownerId: 'chef' }), false);
});

test('HTML: Text, Grund, Name und Dateiname sind maskiert; Nachtrag und Korrektur sichtbar', () => {
  const x = '<img src=x onerror=1>';
  const [e] = baueEintraege([zeile({ ist_aktuell: false, text: x }), zeile({ id: 'n2', version: 2, text: x, verfasst_von: 'chef', created_at: '2026-12-05T10:00:00Z', storniert_am: '2026-12-06T10:00:00Z', storniert_von: 'chef', storno_grund: x })],
    [{ id: 'd', notiz_id: 'n2', dateiname: x, mime_type: 'image/png' }]);
  const html = eintragHtml(e, { namen: { anna: x, chef: 'Chef' }, datum: '2026-11-30' });
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /nachgetragen am 01\.12\.2026 · korrigiert am 05\.12\.2026 von Chef/);
  assert.match(html, /storniert am 06\.12\.2026/);
});

const sbMit = (antworten) => ({ from: (t) => { const k = new Proxy({}, { get: (_, n) => n === 'then' ? (ok) => ok(antworten[t] || { data: [], error: null }) : () => k }); return k; } });

test('Laden: fehlende Tabelle ≠ Fehler ≠ leer', async () => {
  const wer = { ownerId: 'o', leadId: 'l' };
  assert.equal((await ladeDoku(sbMit({ behandlungsnotizen: { data: null, error: { code: '42P01' } } }), wer)).verfuegbar, false);
  const f = await ladeDoku(sbMit({ behandlungsnotizen: { data: null, error: { code: '57014' } } }), wer);
  assert.deepEqual([f.verfuegbar, f.fehler], [true, true]);
  const a = await ladeDoku(sbMit({ behandlungsnotizen: { data: [zeile()], error: null }, patient_dokumente: { data: null, error: { code: '57014' } } }), wer);
  assert.deepEqual([a.fehler, a.anhangFehler, a.gruppen.length], [false, true, 1]);
});

test('Speichern: Wiederholung mit gleicher id gilt als gespeichert, geänderter Text nicht', async () => {
  const eintrag = { id: 'x', ownerId: 'o', leadId: 'l', datum: '2026-12-01', kategorie: 'behandlung', text: 'A', wichtig: false };
  const sb = (da) => ({ from: () => ({ insert: async () => ({ error: { code: '23505' } }), select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: da }) }) }) }) });
  assert.equal((await speichereEintrag(sb({ text: 'A', kategorie: 'behandlung', wichtig: false }), eintrag)).ok, true);
  assert.equal((await speichereEintrag(sb({ text: 'B', kategorie: 'behandlung', wichtig: false }), eintrag)).ok, false);
  let gesendet;
  await speichereEintrag({ from: () => ({ insert: async (z) => { gesendet = z; return { error: null }; } }) }, { ...eintrag, basis: baueEintraege([zeile({ version: 1 })])[0] });
  assert.deepEqual([gesendet.eintrag_id, gesendet.version], ['e1', 2]);
  assert.match(fehlerText({ code: 'P0001', message: 'PRAXIS_NUR_LESEN' }), /Nur Lesen/);
  assert.match(fehlerText(new TypeError('Failed to fetch')), /nicht bestätigt/);
});

test('Letzter Eintrag beim Abschließen: anderer Termin, nur Behandlung', () => {
  const g = gruppiere({ eintraege: baueEintraege([zeile({ id: 'n9', eintrag_id: 'e9', booking_id: null, datum: '2026-12-10', kategorie: 'absprache' }), zeile()]) });
  assert.equal(letzterEintrag(g, 'andere')?.text, 'MT LWS');
  assert.equal(letzterEintrag(g, 'b1'), null);
});
