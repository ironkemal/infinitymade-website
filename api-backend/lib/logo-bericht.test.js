// Berichte der Logopädie (v:2): Eingaben, Werte aus der Verordnung, gezeichneter Ausdruck.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { baueLogoSnapshot, druckbar, pruefeLogoEingabe } = await import('./logo-bericht.js');
const { erzeugeBerichtPdf } = await import('./therapiebericht.js');
const { pruefeEingabe } = await import('../routes/dokument-mail.js');

const RX = '11111111-2222-3333-4444-555555555555';
const KENNUNG = '99999999-2222-4333-8444-555555555555';
const basis = { aktion: 'druck', prescription_id: RX, bericht_id: KENNUNG, vorlage: 'anhang_a' };
const pruefe = (/** @type {any} */ mehr) => pruefeLogoEingabe({ ...basis, ...mehr }, pruefeEingabe);

const rx = (mehr = {}) => ({ therapie_bereich: 'stimme', ausstellungsdatum: '2026-11-02', diagnosegruppe: 'SP1', icd10: 'F80.1', heilmittel: 'Sprech- und Sprachtherapie 45 Min', heilmittel_position: '33103', anzahl_einheiten: 10, frequenz: '1-2x wöchentlich', hausbesuch: true, bericht_angefordert: true, ...mehr });
const lead = { first_name: 'Mia', last_name: 'Muster', geburtsdatum: '2021-03-04', krankenkasse: 'Testkasse' };
const arzt = { arzt_name: 'Dr. Erfunden', email: 'arzt@example.invalid', fax: '030 111', telefon: '030 222' };
const erbracht = (/** @type {string} */ done_at, mehr = {}) => ({ status: 'done', done_at, heilmittel_index: 0, ...mehr });
const baue = (mehr = {}) => baueLogoSnapshot({ vorlage: 'anhang_a', profil: { business_name: 'Praxis Erfunden' }, rx: rx(), lead, arzt, sitzungen: [erbracht('2026-11-30T23:30:00Z'), erbracht('2026-11-05T09:00:00Z')], ...mehr });

/** Zeichenströme aus dem PDF. @param {Buffer} pdf */
function stroeme(pdf) {
  const roh = pdf.toString('latin1'); let aus = '';
  for (const m of roh.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    if (roh.slice(m.index - 3, m.index) === 'end') continue;
    try {
      aus += inflateSync(pdf.subarray(start, roh.indexOf('endstream', start))).toString('latin1') + '\n';
    } catch { /* kein Zeichenstrom */ }
  }
  return aus;
}
/** Sichtbarer Text: pdfkit schreibt die Standardschrift als Hex in WinAnsi. @param {Buffer} pdf */
const text = (pdf) => [...stroeme(pdf).matchAll(/\[(.*?)\] TJ/g)].map((z) => [...z[1].matchAll(/<([0-9a-f]*)>/g)].map((h) => Buffer.from(h[1], 'hex').toString('latin1')).join('') + '\n').join('');
/** Textzeilen im Fußbereich (untere 92 pt). @param {Buffer} pdf */
const unten = (pdf) => [...stroeme(pdf).matchAll(/1 0 0 1 [\d.]+ ([\d.]+) Tm/g)].filter((m) => Number(m[1]) < 92).length;
const seiten = (/** @type {Buffer} */ pdf) => (pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length;
const drucke = (/** @type {any} */ snapshot, verlauf = '') => erzeugeBerichtPdf({ snapshot, verlauf, datum: '2026-12-28T10:00:00Z' });

test('Eingabe: nur die zwei Vorlagen, Kennung Pflicht zum Speichern, Vorschau ohne', () => {
  for (const vorlage of ['anhang_x', '', null, 'toString', ['anhang_a']]) assert.ok(pruefe({ vorlage }).fehler, String(vorlage));
  assert.ok(pruefe({ bericht_id: '' }).fehler);
  assert.equal(pruefe({ bericht_id: '', aktion: 'vorschau' }).fehler, undefined);
  assert.equal(pruefe({ bericht_id: '', aktion: 'vorgaben' }).werte.aktion, 'vorgaben');
});

test('Eingabe: Anhang A nimmt keine Felder von Anhang C mit', () => {
  const { angaben } = pruefe({ angaben: { prognose: 'geheim', anforderer: 'md', empfehlungen: ['beginn', 'pause', 'quatsch'], einzel_minuten: '45', hausbesuch: 'ja' } }).werte;
  assert.deepEqual(angaben.empfehlungen, ['pause']);
  assert.ok(!JSON.stringify(angaben).includes('geheim')); assert.ok(!('anforderer' in angaben));
  assert.equal(angaben.hausbesuch, false, 'nur ein echtes Ja zählt');
});

test('Eingabe: Kodes der Datenbank nur, wenn sie wirklich passen', () => {
  const kode = (/** @type {string[]} */ empfehlungen) => pruefe({ angaben: { empfehlungen } }).werte.empfehlung_code;
  assert.equal(kode(['fortfuehrung']), 'fortsetzung');
  for (const e of [['beendigung'], ['wiedervorstellung'], ['pause'], ['fortfuehrung', 'andere_therapie'], []]) assert.equal(kode(e), null, String(e));
  assert.equal(pruefe({}).werte.art, 'abschlussbericht'); assert.equal(pruefe({ vorlage: 'anhang_c' }).werte.art, 'zwischenbericht');
});

test('Eingabe: ausführlicher Bericht geht nur an die Stelle, die ihn angefordert hat', () => {
  const c = (/** @type {any} */ m) => pruefe({ vorlage: 'anhang_c', ...m });
  assert.match(c({ aktion: 'mail' }).fehler, /wer den Bericht angefordert hat/);
  assert.match(c({ aktion: 'mail', angaben: { anforderer: 'md' } }).fehler, /E-Mail-Adresse der Stelle/);
  assert.match(c({ aktion: 'fax', angaben: { anforderer: 'md' } }).fehler, /Fax/);
  assert.equal(c({ aktion: 'fax', angaben: { anforderer: 'arzt' } }).fehler, undefined);
  assert.equal(c({ aktion: 'mail', an_email: 'md@example.invalid', angaben: { anforderer: 'md' } }).fehler, undefined);
  assert.equal(baue({ vorlage: 'anhang_c', angaben: { anforderer: 'md' } }).arzt, null);
  assert.equal(baue({ vorlage: 'anhang_c', angaben: { anforderer: '' } }).arzt, null, 'ohne Auswahl keine Empfängerin');
  assert.equal(baue({ vorlage: 'anhang_c', angaben: { anforderer: 'arzt' } }).arzt?.name, 'Dr. Erfunden');
});

test('Snapshot: Werte aus der Verordnung, Tage nach Berliner Zeit', () => {
  const s = baue();
  assert.equal(s.v, 2); assert.equal(s.vorlage, 'anhang_a');
  assert.deepEqual([s.verordnung.einzel_minuten, s.verordnung.gruppe_minuten, s.verordnung.hausbesuch, s.verordnung.frequenz, s.verordnung.diagnosegruppe], ['45', '', true, '1-2x wöchentlich', 'SP1']);
  assert.deepEqual(s.erbracht, { anzahl: 2, von: '2026-11-05', bis: '2026-12-01' });
});

test('Snapshot: ohne Zeitangabe keine erfundenen 30 Minuten, ohne Sitzung keine Null', () => {
  const s = baue({ rx: rx({ heilmittel: 'Stimm-, Sprech- und Sprachtherapie', heilmittel_position: null, heilmittel_items: [{ bezeichnung: 'Sprachtherapie 30 Min', code: '33102', einheiten: 10, minuten_angenommen: true }] }), sitzungen: [] });
  assert.equal(s.verordnung.einzel_minuten, ''); assert.equal(s.verordnung.zeit_angenommen, true); assert.equal(s.erbracht.anzahl, null);
});

test('Snapshot: abgegebene Menge zählt Einheiten wie die Abrechnung, nicht Termine', () => {
  const tage = (/** @type {number} */ n, mehr = {}) => Array.from({ length: n }, (_, i) => erbracht(`2026-11-${String(i + 3).padStart(2, '0')}T09:00:00Z`, mehr));
  const menge = (/** @type {any} */ r, /** @type {any[]} */ sitzungen) => { const s = baue({ rx: rx(r), sitzungen }); return [s.verordnung.einheiten_verordnet, s.erbracht.anzahl]; };
  assert.deepEqual(menge({ anzahl_einheiten: 20, doppelbehandlung: true }, tage(10)), [20, 20], 'Doppelbehandlung');
  assert.deepEqual(menge({ anzahl_einheiten: 5, doppelbehandlung: true }, tage(3)), [5, 5], 'ungerade Menge: letzter Termin ist eine Einheit');
  const zwei = { anzahl_einheiten: 10, heilmittel_items: [{ code: '33103', einheiten: 6, doppelbehandlung: true }, { code: '33102', einheiten: 4 }] };
  assert.deepEqual(menge(zwei, [...tage(2), ...tage(3, { heilmittel_index: 1 })]), [10, 7], 'nur eine Zeile doppelt');
  assert.deepEqual(menge({}, [...tage(2), { status: 'cancelled', done_at: null, heilmittel_index: 0 }, { status: 'planned', done_at: null, heilmittel_index: 0, bookings: { status: 'cancelled', start_time: '2026-11-20T09:00:00Z' } }]), [10, 2], 'abgesagt zählt nicht');
  assert.deepEqual(menge({}, [{ status: 'planned', done_at: null, heilmittel_index: 0 }]), [10, null], 'nichts erbracht bleibt leer');
  assert.equal(baue({ sitzungen: [erbracht('2026-11-05T09:00:00Z'), { status: 'cancelled', done_at: '2026-12-20T09:00:00Z', heilmittel_index: 0 }] }).erbracht.bis, '2026-11-05', 'abgesagter Tag gehört nicht zum Zeitraum');
});

test('Snapshot: ärztliche Diagnose und Krankenkasse nur in Anhang C, das Formular A kennt sie nicht', () => {
  const a = JSON.stringify(baue()), c = JSON.stringify(baue({ vorlage: 'anhang_c' }));
  for (const w of ['F80.1', 'Testkasse']) { assert.ok(!a.includes(w), w); assert.ok(c.includes(w), w); }
});

test('Anhang A: Wortlaut des Formulars, Fußzeile, Platz für Stempel und Unterschrift, ein Blatt', async () => {
  const pdf = await drucke(baue({ angaben: { therapeutische_diagnose: 'Sprachentwicklungsstörung', empfehlungen: ['fortfuehrung'], einzel_minuten: '45', hausbesuch: true } }), 'Wortschatz wächst.');
  const s = text(pdf);
  for (const w of ['Verordnungs-Bericht', 'Personalien der oder des Versicherten', 'Verordnungsdatum', '02.11.2026', 'Diagnosegruppe', 'SP1', 'Sprachentwicklungsstörung', 'Einzeltherapie Minuten', '45', 'Wortschatz', 'Praxisstempel oder Adressdaten', 'Unterschrift Therapeutin / Therapeut', 'Anhang A zu Anlage 1', '§ 16 Absatz 7 HeilM-RL']) assert.ok(s.includes(w), w);
  assert.equal(seiten(pdf), 1);
});

test('Anhang A: leere Angaben erscheinen nicht als Wert', async () => {
  const s = text(await drucke(baue({ rx: { therapie_bereich: 'stimme' }, lead: null, arzt: null, sitzungen: [] })));
  for (const w of ['undefined', 'null', 'NaN', 'keine', '30', 'Zwischenbericht']) assert.ok(!s.includes(w), w);
  assert.ok(s.includes('Therapeutische Diagnose'));
});

test('Anhang A: langer Verlauf läuft auf ein zweites Blatt mit Zuordnung, kein Wort fehlt', async () => {
  const pdf = await drucke(baue(), Array.from({ length: 550 }, (_, i) => `w${i}`).join(' '));
  const s = text(pdf);
  assert.equal(seiten(pdf), 2);
  assert.ok(s.includes('w0 ') && s.includes('w549') && s.includes('Siehe Fortsetzung') && s.includes('geb. 04.03.2021 · Verordnung vom 02.11.2026 · Bericht vom 28.12.2026 · Blatt 2'));
});

test('Anhang C: Felder des Formulars und Angaben von Hand', async () => {
  const angaben = { anforderer: 'md', anforderer_name: 'MD Testland', in_behandlung: 'ja', therapeutische_diagnose: 'TD', diagnostik: 'DIAG', status: 'STAT', ziele: 'ZIEL', inhalt: 'INH', stand: 'STD', compliance: 'CMP', prognose: 'PROG', empfehlungen: ['pause'], begruendung: 'BEGR' };
  const s = text(await drucke(baue({ vorlage: 'anhang_c', angaben }), 'VERL'));
  for (const w of ['auf Anforderung von', 'MD Testland', 'Testkasse', 'Bisher verordnete', 'Bisher abgegebene', 'von 05.11.2026 bis 01.12.2026', 'Therapeutische Diagnostik', 'Statusfeststellung', 'Prognose', 'Praxisstempel', 'TD', 'DIAG', 'STAT', 'ZIEL', 'INH', 'STD', 'CMP', 'PROG', 'BEGR', 'VERL', 'F80.1']) assert.ok(s.includes(w), w);
  assert.ok(!s.includes('Dr. Erfunden'));
});

test('Anhang C: ohne gewählten Anforderer steht keine Arztpraxis auf dem Ausdruck', async () => {
  assert.ok(!text(await drucke(baue({ vorlage: 'anhang_c' }))).includes('Dr. Erfunden'));
  assert.ok(text(await drucke(baue({ vorlage: 'anhang_c', angaben: { anforderer: 'arzt' } }))).includes('Dr. Erfunden'));
});

test('Anhang C: Verordnungsdatum immer, Menge und Zeitraum nur für diese Verordnung', async () => {
  const s = text(await drucke(baue({ vorlage: 'anhang_c' })));
  for (const w of ['10, Verordnung vom 02.11.2026', '2 (diese Verordnung)', 'von 05.11.2026 bis 01.12.2026 (diese Verordnung)']) assert.ok(s.includes(w), w);
  const leer = text(await drucke(baue({ vorlage: 'anhang_c', rx: rx({ anzahl_einheiten: null }), sitzungen: [] })));
  assert.match(leer, /_{8,}, Verordnung vom 02\.11\.2026/); assert.ok(!leer.includes('(diese Verordnung)'));
  assert.match(text(await drucke(baue({ vorlage: 'anhang_c', rx: rx({ ausstellungsdatum: null }) }))), /10, Verordnung vom _{8,}/);
});

test('Hausbesuch und Frequenz stehen nur in Anhang A', async () => {
  const c = text(await drucke(baue({ vorlage: 'anhang_c' })));
  for (const w of ['Hausbesuch', 'Frequenz', '1-2x']) assert.ok(!c.includes(w), w);
  const a = text(await drucke(baue({ angaben: { frequenz: '1-2x wöchentlich', hausbesuch: true } })));
  for (const w of ['Hausbesuch', 'Frequenz', '1-2x']) assert.ok(a.includes(w), w);
});

test('Anhang C: Fußzeile des Formulars und richtige Seitenzahl auf jeder Seite, auch nach Deckblatt und mit Passwort', async () => {
  const fuss = ['Anhang C zu Anlage 1 zum Vertrag nach § 125 Absatz 1 SGB V: Bericht', 'Für die Versicherte oder den Versicherten von Ärztinnen oder Ärzten, Medizinischem Dienst und anderen vergleichbaren',
    'Institutionen angeforderter Bericht', '(kein Bericht i. S. § 13 Absatz 2 lit. d, § 16 Absatz 7 HeilM-RL oder § 11 Absatz 2 lit. c, § 15 Absatz 5 HeilM-RL ZÄ)'];
  const lang = Array.from({ length: 2000 }, (_, i) => `w${i}`).join(' ');
  for (const verlauf of ['kurz', lang]) {
    const snapshot = baue({ vorlage: 'anhang_c' });
    const pdf = await drucke(snapshot, verlauf), n = seiten(pdf), s = text(pdf);
    assert.ok(n >= 2);
    for (const w of fuss) assert.equal(s.split(w).length - 1, n, w);
    for (let i = 1; i <= n; i++) assert.equal(s.split(`Seite ${i} von ${n}\n`).length - 1, 1, `Seite ${i}`);
    assert.equal(unten(pdf), 5 * n, 'im Fußbereich steht nur die Fußzeile');
    if (verlauf === lang) for (const w of ['w0 ', 'w1999']) assert.ok(s.includes(w), w);
    const fax = await erzeugeBerichtPdf({ snapshot, verlauf, datum: '2026-12-28T10:00:00Z' }, { faxDeckblatt: true });
    assert.equal(seiten(fax), n + 1); assert.ok(text(fax).includes(`Seite ${n} von ${n}\n`)); assert.equal(text(fax).split(fuss[0]).length - 1, n, 'Deckblatt ohne Fußzeile');
    assert.equal(seiten(await erzeugeBerichtPdf({ snapshot, verlauf, datum: '2026-12-28T10:00:00Z' }, { passwort: '123456' })), n);
  }
  assert.ok(!text(await drucke(baue())).includes('Seite 1 von'), 'Anhang A bleibt');
});

test('Fremde Buchstaben zerstören die Zeile nicht', async () => {
  assert.equal(druckbar('Ayşe Yıldız Łucja „gut“ – 5 €'), 'Ayse Yildiz Lucja „gut“ – 5 €');
  assert.ok(text(await drucke(baue({ lead: { ...lead, first_name: 'Ayşe' } }))).includes('Ayse'));
});

test('Unbekannte Vorlage im Archiv: Fehler statt halbem Bericht', async () => {
  await assert.rejects(drucke({ ...baue(), vorlage: 'x' }), /Berichtsvorlage unbekannt/);
});

test('Feste Felder von Anhang A: längste erlaubte Eingaben stehen vollständig auf dem Ausdruck', async () => {
  const lang = (/** @type {number} */ n) => Array.from({ length: 200 }, (_, i) => `Wort${i}`).join(' ').slice(0, n - 4).trimEnd() + ' END';
  const { angaben } = pruefe({ angaben: { therapeutische_diagnose: lang(500), empfehlungen: ['wiedervorstellung', 'andere_therapie'], wiedervorstellung: 'in sechs Wochen nach dem Hörtest, ggf. X1', andere_therapie: 'Ergotherapie, danach Physiotherapie X2' } }).werte;
  const s = text(await drucke(baue({ angaben })));
  for (const w of ['END', 'ggf. ', 'X2']) assert.ok(s.includes(w), w);
  assert.ok(!s.includes('…'));
});
