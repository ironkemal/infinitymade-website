import test from 'node:test';
import assert from 'node:assert/strict';
import {
  tagVon, datumsGrenzen, pruefeDatum, gruppiereNachTag, ordneFassungen, vorlageFuerNeu, kurzZeilen, hygieneText,
  vergleicheFassungen, vergleichHtml, standHtml, leisteHtml, alleHtml, herkunftText, ladeVerlauf, ladeFassung,
  NICHT_ERFASST, VERLAUF_MAX,
} from './anamnese-verlauf.js';
import { FORMULARE } from './anamnese-formulare.js';

// Alle Daten erfunden. Kein Patient, keine Praxis.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const HEUTE = '2026-11-29';
const fassung = (version, tag, extra = {}) => ({
  id: `id-${version}`, version, aufnahmedatum: tag, created_at: `${tag || '2026-01-01'}T09:00:00Z`,
  quelle: 'praxis', geprueft_am: null, ist_aktuell: false, uebernommen_von: null, felder: {}, ...extra,
});
const VERBOTEN = /MRSA|multiresistent|andere übertragbare/i;
const WERTEND = /verbessert|verschlechtert|trend|risiko steigt/i;

// ── Datum ───────────────────────────────────────────────────────────────────

test('Datum: ohne Anamnese gibt es keine Untergrenze, Obergrenze ist heute', () => {
  const g = datumsGrenzen({ modus: 'neu', gueltig: null, heute: HEUTE });
  assert.deepEqual(g, { min: '', max: HEUTE });
  assert.equal(pruefeDatum(HEUTE, g), '');
  assert.equal(pruefeDatum('1999-01-01', g), '');
});

test('Datum: neu nicht vor dem Tag der gültigen Fassung', () => {
  const gueltig = fassung(3, '2026-11-10', { ist_aktuell: true });
  const g = datumsGrenzen({ modus: 'neu', gueltig, verlauf: [gueltig], heute: HEUTE });
  assert.equal(g.min, '2026-11-10');
  assert.equal(pruefeDatum('2026-11-10', g), '');
  assert.match(pruefeDatum('2026-11-09', g), /Frühestens 10\.11\.2026/);
});

test('Datum: Zukunft ist gesperrt, ungültige Eingaben ebenfalls', () => {
  const g = datumsGrenzen({ modus: 'neu', gueltig: null, heute: HEUTE });
  assert.match(pruefeDatum('2026-11-30', g), /Zukunft/);
  assert.match(pruefeDatum('', g), /gültiges Datum/);
  assert.match(pruefeDatum('29.11.2026', g), /gültiges Datum/);
  assert.match(pruefeDatum(null, g), /gültiges Datum/);
});

test('Datum: Korrektur darf zurück, aber nicht vor die vorherige Aufnahme', () => {
  const v1 = fassung(1, '2026-03-01'); const v2 = fassung(2, '2026-06-01'); const v3 = fassung(3, '2026-11-10', { ist_aktuell: true });
  const g = datumsGrenzen({ modus: 'korrektur', gueltig: v3, verlauf: [v3, v2, v1], heute: HEUTE });
  assert.equal(g.min, '2026-06-01');
  assert.equal(pruefeDatum('2026-07-15', g), '');
  assert.equal(pruefeDatum('2026-06-01', g), '');
  assert.notEqual(pruefeDatum('2026-05-31', g), '');
  // Dieselbe Verlaufszeile mit Modus „neu": Untergrenze bleibt der gültige Stand.
  assert.equal(datumsGrenzen({ modus: 'neu', gueltig: v3, verlauf: [v3, v2, v1], heute: HEUTE }).min, '2026-11-10');
});

test('Datum: Korrektur der ersten Fassung hat keine Untergrenze', () => {
  const v1 = fassung(1, '2026-03-01', { ist_aktuell: true });
  const g = datumsGrenzen({ modus: 'korrektur', gueltig: v1, verlauf: [v1], heute: HEUTE });
  assert.equal(g.min, '');
  assert.equal(pruefeDatum('2020-01-01', g), '');
});

test('Datum: verlaufOk=false → Korrektur hat dieselbe Grenze wie neu', () => {
  const v2 = fassung(2, '2026-06-01'); const v3 = fassung(3, '2026-11-10', { ist_aktuell: true });
  const g = datumsGrenzen({ modus: 'korrektur', gueltig: v3, verlauf: [v2], verlaufOk: false, heute: HEUTE });
  assert.equal(g.min, '2026-11-10');
});

test('Datum: mehrere Fassungen am selben Tag zählen nicht als „davor"', () => {
  const a = fassung(1, '2026-06-01'); const b = fassung(2, '2026-11-10'); const c = fassung(3, '2026-11-10', { ist_aktuell: true });
  const g = datumsGrenzen({ modus: 'korrektur', gueltig: c, verlauf: [c, b, a], heute: HEUTE });
  assert.equal(g.min, '2026-06-01', 'Version 2 liegt am selben Tag und begrenzt nicht');
});

test('Datum: gültige Alt-Zeile mit Zukunftsdatum sperrt nicht jedes Datum', () => {
  const g = datumsGrenzen({ modus: 'neu', gueltig: fassung(1, '2027-02-01', { ist_aktuell: true }), heute: HEUTE });
  assert.deepEqual(g, { min: HEUTE, max: HEUTE });
  assert.equal(pruefeDatum(HEUTE, g), '');
});

test('Datum: aufnahmedatum NULL → Erfassungstag (created_at)', () => {
  const alt = { id: 'x', version: 1, aufnahmedatum: null, created_at: '2026-05-04T10:30:00', ist_aktuell: true };
  assert.equal(tagVon(alt), '2026-05-04');
  const g = datumsGrenzen({ modus: 'neu', gueltig: alt, verlauf: [alt], heute: HEUTE });
  assert.equal(g.min, '2026-05-04');
  assert.equal(tagVon(null), '');
});

// ── Gruppieren, Ordnen ──────────────────────────────────────────────────────

test('gruppiereNachTag: jüngster Tag zuerst, je Tag höchste Version zuerst', () => {
  const v = [fassung(1, '2026-03-01'), fassung(2, '2026-11-10'), fassung(3, '2026-11-10'), fassung(4, '2026-05-05')];
  const g = gruppiereNachTag(v);
  assert.deepEqual(g.map((x) => x.tag), ['2026-11-10', '2026-05-05', '2026-03-01']);
  assert.deepEqual(g[0].fassungen.map((f) => f.version), [3, 2]);
  assert.deepEqual(gruppiereNachTag(), []);
});

test('ordneFassungen: älter zuerst, bei gleichem Tag nach Version, in beiden Eingaberichtungen', () => {
  const a = fassung(1, '2026-03-01'); const b = fassung(2, '2026-11-10'); const c = fassung(3, '2026-11-10');
  assert.deepEqual(ordneFassungen(b, a).map((f) => f.version), [1, 2]);
  assert.deepEqual(ordneFassungen(a, b).map((f) => f.version), [1, 2]);
  assert.deepEqual(ordneFassungen(c, b).map((f) => f.version), [2, 3]);
  assert.deepEqual(ordneFassungen(b, c).map((f) => f.version), [2, 3]);
  // Spätere Version mit früherem Datum (Korrektur) ist die ältere.
  const korr = fassung(5, '2026-02-01');
  assert.deepEqual(ordneFassungen(korr, c).map((f) => f.version), [5, 3]);
});

// ── Vorlage für eine neue Anamnese ──────────────────────────────────────────

test('vorlageFuerNeu Physio: Beschwerden und Schmerz leer, Stammangaben bleiben, Original unverändert', () => {
  const row = {
    id: 'p1', hauptbeschwerde: 'Rücken', beschwerde_seit: '3 Wochen', beschwerde_verlauf: 'zunehmend', schmerz_skala: 7,
    schmerz_art: 'dumpf', diagnose: 'Lumbago', rezept_sitzungen: 6, medikamente: 'Ibuprofen', allergien: 'Latex',
    besondere_wuensche: 'keine Behandlung am Hals', notizen: 'intern: ruhig', vorerkrankungen: 'Asthma', felder: {},
  };
  const kopie = JSON.stringify(row);
  const neu = vorlageFuerNeu(FORMULARE.physio, row);
  for (const k of ['hauptbeschwerde', 'beschwerde_seit', 'beschwerde_verlauf', 'schmerz_skala', 'schmerz_art', 'diagnose', 'rezept_sitzungen']) {
    assert.equal(neu[k], null, k);
  }
  assert.equal(neu.medikamente, 'Ibuprofen');
  assert.equal(neu.allergien, 'Latex');
  assert.equal(neu.besondere_wuensche, 'keine Behandlung am Hals');
  assert.equal(neu.notizen, 'intern: ruhig');
  assert.equal(neu.vorerkrankungen, 'Asthma');
  assert.equal(JSON.stringify(row), kopie, 'Original unverändert');
  assert.equal(vorlageFuerNeu(FORMULARE.physio, null), null);
});

test('vorlageFuerNeu Podo: Anliegen leer, Gerinnung bleibt, Original unverändert', () => {
  const row = { id: 'q1', hauptbeschwerde: 'Nagel', felder: { anliegen: 'Nagel', anliegen_text: 'x', gerinnung: ['ass'], allergien: ['latex'], diabetes: 'typ2' } };
  const kopie = JSON.stringify(row);
  const neu = vorlageFuerNeu(FORMULARE.podo, row);
  assert.equal(neu.felder.anliegen, undefined);
  assert.equal(neu.felder.anliegen_text, undefined);
  assert.deepEqual(neu.felder.gerinnung, ['ass']);
  assert.deepEqual(neu.felder.allergien, ['latex']);
  assert.equal(neu.felder.diabetes, 'typ2');
  assert.equal(JSON.stringify(row), kopie, 'Original unverändert (felder ist eine Kopie)');
  assert.notEqual(neu.felder, row.felder);
});

test('vorlageFuerNeu Ergo/Logo: Hauptanliegen leer, Rest bleibt', () => {
  for (const fb of ['ergo', 'logo']) {
    const neu = vorlageFuerNeu(FORMULARE[fb], { felder: { hauptanliegen: 'a', medikamente: 'b' } });
    assert.equal(neu.felder.hauptanliegen, undefined, fb);
    // Ergo Fassung 2 hat EIN Feld für Erkrankungen, Medikamente und Allergien: der alte Wert steht dort mit Beschriftung.
    if (fb === 'ergo') assert.equal(neu.felder.gesundheit, 'Medikamente: b');
    else assert.equal(neu.felder.medikamente, 'b', fb);
  }
});

// ── Kurzübersicht ───────────────────────────────────────────────────────────

const text = (zeilen, label) => zeilen.find((z) => z.label === label)?.text;

test('kurzZeilen Physio: leer → sechs Zeilen „nicht erfasst"', () => {
  const z = kurzZeilen(FORMULARE.physio, { felder: {} });
  assert.equal(z.length, 6);
  assert.ok(z.every((x) => x.text === NICHT_ERFASST));
});

test('kurzZeilen Physio: gefüllt, Wünsche als siebte Zeile, höchstens sieben', () => {
  const z = kurzZeilen(FORMULARE.physio, {
    felder: {}, hauptbeschwerde: 'Rücken', beschwerde_seit: '3 Wochen', schmerz_skala: 6, schmerz_art: 'dumpf', beschwerde_verlauf: 'konstant',
    medikamente: 'Ibuprofen', allergien: 'keine', vorerkrankungen: 'Asthma', operationen: 'Knie', besondere_wuensche: 'Frau bevorzugt',
  });
  assert.equal(z.length, 7);
  assert.match(text(z, 'Hauptbeschwerde'), /Rücken · seit: 3 Wochen/);
  assert.match(text(z, 'Schmerz'), /^6\/10 · dumpf · konstant$/);
  assert.equal(text(z, 'Besondere Wünsche'), 'Frau bevorzugt');
});

test('kurzZeilen Physio: Schmerz 0 → „0/10", null → nicht erfasst', () => {
  assert.equal(text(kurzZeilen(FORMULARE.physio, { felder: {}, schmerz_skala: 0 }), 'Schmerz'), '0/10');
  assert.equal(text(kurzZeilen(FORMULARE.physio, { felder: {}, schmerz_skala: null }), 'Schmerz'), NICHT_ERFASST);
  assert.equal(text(kurzZeilen(FORMULARE.physio, { felder: {} }), 'Schmerz'), NICHT_ERFASST);
});

test('kurzZeilen Podo: leer → höchstens sieben Zeilen, alles „nicht erfasst"', () => {
  const z = kurzZeilen(FORMULARE.podo, { felder: {} });
  assert.ok(z.length <= 7);
  assert.ok(z.every((x) => x.text === NICHT_ERFASST), JSON.stringify(z));
});

test('kurzZeilen Podo: Diabetes nein blendet HbA1c aus; volle Fassung bleibt bei sieben', () => {
  const nein = kurzZeilen(FORMULARE.podo, { felder: { diabetes: 'nein' } });
  assert.equal(nein.some((x) => x.label === 'HbA1c'), false);
  const voll = kurzZeilen(FORMULARE.podo, {
    felder: { diabetes: 'typ2', diabetes_seit: 2015, gerinnung: ['ass'], allergien: ['latex'], hba1c_wert: 7.2, hba1c_datum: '2026-10-01',
      weitere_medikamente: ['kortison'], infektion: 'nein', neuropathie: 'ja', pavk: 'nein', ulkus: 'nein', amputation: 'nein', niere: 'nein' },
  });
  assert.equal(voll.length, 7);
  assert.match(text(voll, 'HbA1c'), /7,2 %.*gemessen am 01\.10\.2026/);
  assert.match(text(voll, 'Diabetes'), /Typ 2 · seit 2015/);
  assert.match(text(voll, 'Gerinnungshemmung'), /ASS/);
});

test('kurzZeilen Podo: Fuß-Risiko mit nein / unbekannt / teilweise / leer', () => {
  const risiko = (felder) => text(kurzZeilen(FORMULARE.podo, { felder }), 'Fuß-Risiko');
  assert.equal(risiko({}), NICHT_ERFASST);
  assert.equal(risiko({ neuropathie: 'nein', pavk: 'nein', ulkus: 'nein', amputation: 'nein', niere: 'nein' }), 'alle fünf Fragen: nein');
  assert.equal(risiko({ neuropathie: 'unbekannt', pavk: 'nein', ulkus: 'nein', amputation: 'nein', niere: 'nein' }), 'Neuropathie: unbekannt');
  assert.equal(risiko({ neuropathie: 'ja', pavk: 'nein', ulkus: 'nein', amputation: 'nein', niere: 'dialyse' }), 'Neuropathie · Niereninsuffizienz / Dialyse'.replace('Niereninsuffizienz / Dialyse', 'Dialyse'));
  const teil = risiko({ neuropathie: 'ja', pavk: 'nein' });
  assert.match(teil, /Neuropathie/);
  assert.match(teil, /3 von 5 nicht erfasst/);
  assert.doesNotMatch(teil, /alle fünf/);
});

test('kurzZeilen Ergo und Logo: fünf Zeilen, leer = nicht erfasst', () => {
  for (const fb of ['ergo', 'logo']) {
    const leer = kurzZeilen(FORMULARE[fb], { felder: {} });
    assert.equal(leer.length, 5, fb);
    assert.ok(leer.every((x) => x.text === NICHT_ERFASST), fb);
    const mit = kurzZeilen(FORMULARE[fb], { felder: { hauptanliegen: 'Handkraft', allergien: 'keine' }, hauptbeschwerde: 'Handkraft', allergien: 'keine' });
    assert.ok(mit.length <= 7);
    assert.ok(mit.some((x) => x.text !== NICHT_ERFASST), fb);
  }
});

// ── Infektion: neutral ──────────────────────────────────────────────────────

let zaehler = 0;
const podo = (infektion, extra = {}) => ({ id: `fassung-${++zaehler}`, version: 1, aufnahmedatum: '2026-05-01', created_at: '2026-05-01T08:00:00Z', felder: { infektion, ...extra } });

test('Infektion: kurzZeilen nennt nie Erreger oder Art', () => {
  for (const w of ['mrsa', 'andere', 'nein', 'unbekannt', null]) {
    const z = kurzZeilen(FORMULARE.podo, podo(w));
    assert.doesNotMatch(JSON.stringify(z), VERBOTEN, String(w));
  }
  assert.equal(text(kurzZeilen(FORMULARE.podo, podo('mrsa')), 'Hygiene'), 'Hygiene-Hinweis vorhanden');
  assert.equal(text(kurzZeilen(FORMULARE.podo, podo('andere')), 'Hygiene'), 'Hygiene-Hinweis vorhanden');
  assert.equal(hygieneText('nein'), 'kein Hinweis angegeben');
  assert.equal(hygieneText('unbekannt'), 'nicht geklärt');
  assert.equal(hygieneText(undefined), NICHT_ERFASST);
});

test('Infektion: Vergleich und HTML neutral, auch bei mrsa → andere (Änderung bleibt sichtbar)', () => {
  const alt = podo('mrsa'); const neu = { ...podo('andere'), id: 'neu', version: 2, aufnahmedatum: '2026-06-01' };
  const diff = vergleicheFassungen(FORMULARE.podo, alt, neu);
  assert.equal(diff.length, 1, 'Änderung muss trotz gleichem Neutraltext sichtbar sein');
  assert.equal(diff[0].label, 'Hygiene');
  assert.match(diff[0].neu, /Angabe geändert/);
  assert.doesNotMatch(JSON.stringify(diff), VERBOTEN);
  const html = vergleichHtml(FORMULARE.podo, neu, alt, esc);
  assert.doesNotMatch(html, VERBOTEN);
  assert.match(html, /Angabe geändert/);
  const stand = standHtml({ def: FORMULARE.podo, row: neu, verlauf: [neu, alt], ersteller: '', esc });
  assert.doesNotMatch(stand, VERBOTEN);
  // nein → mrsa: Unterschied sichtbar, neutral
  const d2 = vergleicheFassungen(FORMULARE.podo, podo('nein'), podo('mrsa'));
  assert.equal(d2.length, 1);
  assert.equal(d2[0].neu, 'Hygiene-Hinweis vorhanden');
  assert.doesNotMatch(JSON.stringify(d2), VERBOTEN);
  // gleich → kein Unterschied
  assert.deepEqual(vergleicheFassungen(FORMULARE.podo, podo('mrsa'), podo('mrsa')), []);
});

// ── Vergleich ───────────────────────────────────────────────────────────────

test('Vergleich: nur Unterschiede, Podo beginnt mit Gerinnung', () => {
  const alt = { felder: { diabetes: 'typ2', gerinnung: ['nein'], allergien: ['latex'], anliegen: 'Nagel' } };
  const neu = { felder: { diabetes: 'typ2', gerinnung: ['doak'], allergien: ['latex'], anliegen: 'Hornhaut', bemerkungen: 'neu' }, notizen: 'neu' };
  const diff = vergleicheFassungen(FORMULARE.podo, alt, neu);
  assert.equal(diff[0].id, 'gerinnung');
  assert.ok(!diff.some((x) => x.id === 'diabetes' || x.id === 'allergien'), 'Gleiches fehlt');
  assert.ok(diff.some((x) => x.id === 'anliegen'));
  assert.equal(diff.find((x) => x.id === 'anliegen').alt, 'Nagel');
  assert.equal(vergleicheFassungen(FORMULARE.podo, alt, alt).length, 0);
});

test('Vergleich: leer wird als „nicht erfasst" gezeigt, nie als „keine"', () => {
  const diff = vergleicheFassungen(FORMULARE.podo, { felder: {} }, { felder: { gerinnung: ['ass'] } });
  assert.equal(diff[0].alt, NICHT_ERFASST);
});

test('Vergleich Physio: Schmerz 0 gegen null ist ein Unterschied; Reihenfolge Hauptbeschwerde zuerst', () => {
  const diff = vergleicheFassungen(FORMULARE.physio, { felder: {}, schmerz_skala: null, notizen: 'a' }, { felder: {}, schmerz_skala: 0, hauptbeschwerde: 'x', notizen: 'b' });
  assert.deepEqual(diff.slice(0, 2).map((x) => x.id), ['hauptbeschwerde', 'schmerz_skala']);
  assert.equal(diff[1].alt, NICHT_ERFASST);
  assert.equal(diff[1].neu, '0');
});

test('Vergleich: keine wertenden Wörter in Tabelle, Hinweis und Spaltenköpfen', () => {
  const a = { id: 'a', version: 1, aufnahmedatum: '2026-01-01', created_at: '2026-01-01T00:00:00Z', schmerz_skala: 8, felder: {} };
  const b = { id: 'b', version: 2, aufnahmedatum: '2026-02-01', created_at: '2026-02-01T00:00:00Z', schmerz_skala: 2, felder: {} };
  assert.doesNotMatch(vergleichHtml(FORMULARE.physio, a, b, esc), WERTEND);
  assert.doesNotMatch(vergleichHtml(FORMULARE.physio, b, a, esc), WERTEND);
  assert.doesNotMatch(vergleichHtml(FORMULARE.physio, a, a, esc), WERTEND);
  assert.match(vergleichHtml(FORMULARE.physio, a, a, esc), /Keine Unterschiede/);
  assert.doesNotMatch(standHtml({ def: FORMULARE.physio, row: b, verlauf: [a, b], ersteller: '', esc }), WERTEND);
  // Ältere Fassung steht links, unabhängig von der Aufrufreihenfolge.
  const h = vergleichHtml(FORMULARE.physio, b, a, esc);
  assert.ok(h.indexOf('01.01.2026') < h.indexOf('01.02.2026'));
});

// ── Herkunft ────────────────────────────────────────────────────────────────

test('herkunftText: Aufnahme und Erfassung getrennt, Nachtrag, ungeprüft', () => {
  const t = herkunftText({ aufnahmedatum: '2026-03-01', created_at: '2026-03-01T10:00:00', version: 2, quelle: 'praxis', geprueft_am: null });
  assert.match(t, /Aufnahme am 01\.03\.2026/);
  assert.match(t, /erfasst am 01\.03\.2026/);
  assert.match(t, /Version 2/);
  assert.match(t, /ungeprüft/);
  assert.doesNotMatch(t, /Nachtrag/);
  const nach = herkunftText({ aufnahmedatum: '2026-02-01', created_at: '2026-03-01T10:00:00', version: 1, quelle: 'kiosk', geprueft_am: '2026-03-02T08:00:00Z', uebernommen_von: 'x' }, 'Erika Beispiel');
  assert.match(nach, /Aufnahme am 01\.02\.2026/);
  assert.match(nach, /erfasst am 01\.03\.2026 von Erika Beispiel \(Nachtrag\)/);
  assert.match(nach, /Kiosk/);
  assert.match(nach, /interne Praxisangaben aus früherer Fassung übernommen/);
  assert.doesNotMatch(nach, /unverändert bestätigt/);
  assert.match(nach, /geprüft am 02\.03\.2026/);
  assert.doesNotMatch(nach, /ungeprüft/);
});

// ── HTML-Escaping ───────────────────────────────────────────────────────────

const BOESE = '"><img src=x onerror=alert(1)><script>alert(2)</script>';
// Nach dem Escaping darf kein echtes Tag und kein aus einem Attribut ausbrechendes Anführungszeichen übrig sein.
const rein = (h) => { assert.doesNotMatch(h, /<img|<script/i); assert.doesNotMatch(h, /"[^"<>]*>\s*<img/i); };

test('Escaping: leisteHtml (Id, Version, Datum)', () => {
  const v = [{ ...fassung(1, '2026-03-01'), id: BOESE, version: BOESE, ist_aktuell: true }, { ...fassung(2, '2026-03-01'), id: `${BOESE}2` }];
  const h = leisteHtml(v, BOESE, esc);
  rein(h);
  assert.match(h, /&lt;img/);
});

test('Escaping: standHtml, alleHtml, vergleichHtml mit bösartigen Werten', () => {
  const def = FORMULARE.physio;
  const row = { id: BOESE, version: BOESE, aufnahmedatum: '2026-03-01', created_at: '2026-03-01T00:00:00Z', ist_aktuell: false, felder: {},
    hauptbeschwerde: BOESE, medikamente: BOESE, allergien: BOESE, schmerz_art: BOESE, besondere_wuensche: BOESE };
  const andere = { ...row, id: `${BOESE}b`, version: 2, aufnahmedatum: '2026-04-01', hauptbeschwerde: `${BOESE}x` };
  rein(standHtml({ def, row, verlauf: [row, andere], ersteller: BOESE, esc }));
  rein(alleHtml(def, row, esc));
  const v = vergleichHtml(def, row, andere, esc);
  rein(v);
  assert.match(v, /&lt;script&gt;/);
  const p = { ...podo('nein'), felder: { diabetes: 'typ2', anliegen: BOESE, weitere_medikamente_text: BOESE, weitere_medikamente: ['keine'] } };
  rein(alleHtml(FORMULARE.podo, p, esc));
  rein(standHtml({ def: FORMULARE.podo, row: p, verlauf: [p], ersteller: '', esc }));
  rein(vergleichHtml(FORMULARE.podo, p, podo('mrsa'), esc));
});

test('leisteHtml: Tage, gültig, mehrere Fassungen, Grenze bei 200', () => {
  const v = [fassung(3, '2026-11-10', { ist_aktuell: true }), fassung(2, '2026-11-10'), fassung(1, '2026-03-01')];
  const h = leisteHtml(v, 'id-3', esc);
  assert.equal((h.match(/class="ga-e anam-tag"/g) || []).length, 2);
  assert.match(h, /gültig · 2 Fassungen/);
  assert.match(h, /anam-versionen/);
  assert.doesNotMatch(leisteHtml(v, 'id-1', esc), /anam-versionen/);
  assert.doesNotMatch(h, /letzten 200/);
  const viele = Array.from({ length: VERLAUF_MAX }, (_, i) => fassung(i + 1, '2026-01-01'));
  assert.match(leisteHtml(viele, 'x', esc), /letzten 200 Fassungen/);
});

test('standHtml: gültige Fassung ohne Hinweis, frühere schreibgeschützt, Vergleichsauswahl nur bei mehreren', () => {
  const a = fassung(1, '2026-03-01'); const b = fassung(2, '2026-11-10', { ist_aktuell: true });
  const gueltig = standHtml({ def: FORMULARE.physio, row: b, verlauf: [b, a], ersteller: '', esc });
  assert.match(gueltig, /Letzter Stand \(gültig\)/);
  assert.match(gueltig, /anamVergleichWahl/);
  const frueher = standHtml({ def: FORMULARE.physio, row: a, verlauf: [b, a], ersteller: '', esc });
  assert.match(frueher, /Frühere Fassung vom 01\.03\.2026/);
  assert.match(frueher, /Nur zur Ansicht/);
  assert.doesNotMatch(standHtml({ def: FORMULARE.physio, row: b, verlauf: [b], ersteller: '', esc }), /anamVergleichWahl/);
  assert.match(alleHtml(FORMULARE.ergo, { felder: {} }, esc), /Keine Angaben erfasst/);
});

// ── Lesezugriffe mit Fake-Client ────────────────────────────────────────────

function fakeClient({ data = [], error = null, wirft = false } = {}) {
  const log = { tabelle: null, select: null, eq: [], order: null, limit: null, maybeSingle: false };
  const q = {
    select(s) { log.select = s; return q; },
    eq(k, v) { log.eq.push([k, v]); return q; },
    order(k, o) { log.order = [k, o]; return q; },
    limit(n) { log.limit = n; return q; },
    maybeSingle() { log.maybeSingle = true; return q; },
    then(ok, fail) { return (wirft ? Promise.reject(new Error('Netz weg')) : Promise.resolve({ data, error })).then(ok, fail); },
  };
  return { log, from(t) { log.tabelle = t; return q; } };
}

test('ladeVerlauf: filtert owner_id, patient_id und fachbereich, neueste Version zuerst, Limit', async () => {
  const sb = fakeClient({ data: [{ id: 'a' }] });
  const r = await ladeVerlauf(sb, 'pat-1', 'podo', 'own-1');
  assert.deepEqual(r, { rows: [{ id: 'a' }], fehler: false });
  assert.equal(sb.log.tabelle, 'anamnese');
  assert.deepEqual(sb.log.eq.sort(), [['fachbereich', 'podo'], ['owner_id', 'own-1'], ['patient_id', 'pat-1']].sort());
  assert.deepEqual(sb.log.order, ['version', { ascending: false }]);
  assert.equal(sb.log.limit, VERLAUF_MAX);
  assert.doesNotMatch(sb.log.select, /felder|notizen|\*/, 'nur Kopfdaten');
});

test('ladeVerlauf: Fehler und Ausnahmen kommen als fehler zurück, werfen nie', async () => {
  const e = await ladeVerlauf(fakeClient({ error: { message: 'kaputt' } }), 'p', 'physio', 'o');
  assert.deepEqual(e, { rows: [], fehler: 'kaputt' });
  const e2 = await ladeVerlauf(fakeClient({ error: {} }), 'p', 'physio', 'o');
  assert.equal(e2.fehler, true);
  const x = await ladeVerlauf(fakeClient({ wirft: true }), 'p', 'physio', 'o');
  assert.deepEqual(x, { rows: [], fehler: 'Netz weg' });
  const n = await ladeVerlauf(fakeClient({ data: null }), 'p', 'physio', 'o');
  assert.deepEqual(n, { rows: [], fehler: false });
  const kaputt = await ladeVerlauf({ from() { throw new Error('sofort'); } }, 'p', 'physio', 'o');
  assert.equal(kaputt.fehler, 'sofort');
});

test('ladeFassung: filtert id, owner_id, patient_id und fachbereich', async () => {
  const sb = fakeClient({ data: { id: 'f1' } });
  const r = await ladeFassung(sb, 'f1', 'pat-1', 'ergo', 'own-1');
  assert.deepEqual(r, { row: { id: 'f1' }, fehler: false });
  assert.deepEqual(sb.log.eq.sort(), [['fachbereich', 'ergo'], ['id', 'f1'], ['owner_id', 'own-1'], ['patient_id', 'pat-1']].sort());
  assert.equal(sb.log.select, '*');
  assert.equal(sb.log.maybeSingle, true);
});

test('ladeFassung: Fehler, keine Zeile und Ausnahme → row null mit fehler', async () => {
  assert.deepEqual(await ladeFassung(fakeClient({ error: { message: 'rls' } }), 'f', 'p', 'physio', 'o'), { row: null, fehler: 'rls' });
  assert.deepEqual(await ladeFassung(fakeClient({ data: null }), 'f', 'p', 'physio', 'o'), { row: null, fehler: true });
  assert.deepEqual(await ladeFassung(fakeClient({ wirft: true }), 'f', 'p', 'physio', 'o'), { row: null, fehler: 'Netz weg' });
});

test('mitPraxisWerten: Kiosk behält nur den GESPEICHERTEN Praxiswert, nie einen aus dem Bogen', async () => {
  const { mitPraxisWerten, hatPraxisWerte } = await import('./anamnese-verlauf.js');
  const { FORMULARE: F } = await import('./anamnese-formulare.js');
  const eingabe = { diabetes: 'nein', infektion: 'nein' };
  assert.deepEqual(mitPraxisWerten(F.podo, eingabe, { felder: { infektion: 'mrsa' } }), { diabetes: 'nein', infektion: 'mrsa' });
  assert.deepEqual(mitPraxisWerten(F.podo, eingabe, null), { diabetes: 'nein' });
  assert.equal(eingabe.infektion, 'nein', 'Eingabe bleibt unverändert');
  assert.equal(hatPraxisWerte(F.podo, { felder: { infektion: 'mrsa' } }), true);
  assert.equal(hatPraxisWerte(F.podo, { felder: { diabetes: 'nein' } }), false);
  assert.equal(hatPraxisWerte(F.physio, { notizen: 'x' }), true);
});

test('herkunftText: Kiosk-Fassung nennt die Quelle interner Angaben, nie „unverändert bestätigt"', async () => {
  const { herkunftText: h } = await import('./anamnese-verlauf.js');
  const row = { aufnahmedatum: '2026-03-01', created_at: '2026-03-01T10:00:00', version: 3, quelle: 'kiosk', uebernommen_von: 'q' };
  assert.match(h(row, '', [{ id: 'q', version: 2, aufnahmedatum: '2026-02-01' }]), /interne Praxisangaben aus Fassung vom 01\.02\.2026 \(Version 2\) übernommen/);
  assert.match(h(row), /aus früherer Fassung/);
  assert.doesNotMatch(h(row), /unverändert bestätigt/);
  assert.match(h({ ...row, quelle: 'praxis' }), /unverändert bestätigt/);
});
