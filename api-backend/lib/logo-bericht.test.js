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
const baue = (mehr = {}) => baueLogoSnapshot({ vorlage: 'anhang_a', profil: { business_name: 'Praxis Erfunden' }, rx: rx(), lead, arzt, sitzungen: [{ done_at: '2026-11-30T23:30:00Z' }, { done_at: '2026-11-05T09:00:00Z' }], ...mehr });

/** Sichtbarer Text aus dem PDF: pdfkit schreibt die Standardschrift als Hex in WinAnsi. @param {Buffer} pdf */
function text(pdf) {
  const roh = pdf.toString('latin1'); let aus = '';
  for (const m of roh.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length;
    if (roh.slice(m.index - 3, m.index) === 'end') continue;
    try {
      const s = inflateSync(pdf.subarray(start, roh.indexOf('endstream', start))).toString('latin1');
      for (const z of s.matchAll(/\[(.*?)\] TJ/g)) aus += [...z[1].matchAll(/<([0-9a-f]*)>/g)].map((h) => Buffer.from(h[1], 'hex').toString('latin1')).join('') + '\n';
    } catch { /* kein Zeichenstrom */ }
  }
  return aus;
}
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
