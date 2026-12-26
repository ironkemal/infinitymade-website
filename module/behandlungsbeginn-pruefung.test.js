/**
 * E6f Punkt 1: Behandlungsbeginn bei Ergo/Logo beim Lesen aus den erbrachten Sitzungen ableiten.
 * `sitzung_abschliessen` setzt das Feld nur bei Physio; ohne Ableitung gilt jede begonnene
 * Verordnung ab Tag 29 als „nicht mehr gültig“.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';
import { verordnungFuerAendern, verordnungFuerBackend } from './verordnung-an-backend.js';
import { behandlungsbeginnFuerPruefung, beginnFuerMaske } from './behandlungsbeginn-pruefung.js';
import { behandlungsbeginnFuerPruefung as serverBeginn } from '../api-backend/lib/behandlungsbeginn.js';

const HEUTE = '2026-02-10';
const REGELN = regelnFuerBereich('ergotherapie', [
  { code: 'SB1', label: 'SB1', hoechstmenge: 10, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_ranges: [] },
]);
const sitzung = (done_at, status = 'done') => ({ id: String(done_at), status, done_at });
const zeile = (sitzungen, ueber = {}) => ({
  therapie_bereich: 'ergo', diagnosegruppe: 'SB1', leitsymptomatik: '1000', icd10: 'M54.5',
  heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', anzahl_einheiten: 10, frequenz: '1-2x wöchentlich',
  ausstellungsdatum: '2026-01-04', behandlungsbeginn: null, is_dringend: false,
  versichertennummer: 'A123456780', krankenkasse_ik: '101575519', doctor_lanr: '123456601', doctor_bsnr: '987654321', rezeptart: 'kassen',
  leads: { geburtsdatum: '1980-05-05' }, prescription_sessions: sitzungen, ...ueber,
});
const fristCodes = (row) => pruefeVerordnung(voAusGespeicherterVerordnung(row), REGELN, { heute: HEUTE }).befunde
  .filter(b => /^(FRIST|BEGINN)_/.test(b.code)).map(b => b.code);

test('begonnen am 12.01.: am 10.02. keine Fristmeldung und kein Entwurfsgrund', () => {
  const row = zeile([sitzung('2026-01-19T09:00:00Z'), sitzung('2026-01-12T09:00:00Z'), sitzung(null, 'planned')]);
  assert.equal(voAusGespeicherterVerordnung(row).behandlungsbeginn, '2026-01-12');
  assert.deepEqual(fristCodes(row), []);
  assert.deepEqual(pruefeVerordnung(voAusGespeicherterVerordnung(row), REGELN, { heute: HEUTE }).befunde.filter(b => b.schwere !== 'hinweis'), []);
});

test('ohne erbrachte Sitzung bleibt die Warnung', () => {
  assert.deepEqual(fristCodes(zeile([])), ['FRIST_ABGELAUFEN']);
  assert.deepEqual(fristCodes(zeile([sitzung(null, 'planned'), sitzung(null, 'cancelled')])), ['FRIST_ABGELAUFEN']);
});

test('letzter zulässiger Tag geht, Tag 29 bleibt Klärung', () => {
  assert.deepEqual(fristCodes(zeile([sitzung('2026-02-01T09:00:00Z')])), []);
  assert.deepEqual(fristCodes(zeile([sitzung('2026-02-02T09:00:00Z')])), ['FRIST_VERSAEUMT']);
  assert.deepEqual(fristCodes(zeile([sitzung('2026-01-19T09:00:00Z')], { is_dringend: true })), ['FRIST_VERSAEUMT']);
});

test('zurückgenommene Sitzung und „completed“ ohne Zeitpunkt zählen nicht', () => {
  assert.deepEqual(fristCodes(zeile([sitzung(null, 'planned')])), ['FRIST_ABGELAUFEN']);
  assert.deepEqual(fristCodes(zeile([sitzung('2026-01-12T09:00:00Z', 'cancelled')])), ['FRIST_ABGELAUFEN']);
  assert.deepEqual(fristCodes(zeile([sitzung(null, 'done')])), ['FRIST_ABGELAUFEN']);
});

test('Sitzung um 23:30 Uhr Berliner Zeit zählt am selben Tag, 00:30 Uhr am nächsten', () => {
  assert.equal(voAusGespeicherterVerordnung(zeile([sitzung('2026-02-01T22:30:00Z')])).behandlungsbeginn, '2026-02-01');
  assert.equal(voAusGespeicherterVerordnung(zeile([sitzung('2026-02-01T23:30:00Z')])).behandlungsbeginn, '2026-02-02');
});

test('Logopädie und Physio wie Ergo; Podologie und Ernährung behalten nur das gespeicherte Feld', () => {
  const s = [sitzung('2026-01-12T09:00:00Z')];
  for (const b of ['stimme', 'logo', 'ergo', 'ergotherapie', 'physio', 'physiotherapy']) assert.equal(voAusGespeicherterVerordnung(zeile(s, { therapie_bereich: b })).behandlungsbeginn, '2026-01-12', b);
  for (const b of ['podo', 'podologie', 'ernaehrung', '', null]) {
    assert.equal(voAusGespeicherterVerordnung(zeile(s, { therapie_bereich: b })).behandlungsbeginn, '', String(b));
    assert.equal(voAusGespeicherterVerordnung(zeile(s, { therapie_bereich: b, behandlungsbeginn: '2026-01-20' })).behandlungsbeginn, '2026-01-20', String(b));
  }
});

// Scheibe P1, Fehler A: Eine begonnene Physio-Verordnung galt beim Prüfen in der Maske ab Tag 29 als „nicht mehr gültig“.
const PHYSIO_REGELN = regelnFuerBereich('physio', [
  { code: 'WS', label: 'WS', hoechstmenge: 6, icd_accept: [], icd_exclude: [], icd_accept_unsicher: [], icd_ranges: [] },
]);
/** Wie die Maske: Beginn aus beginnFuerMaske(). Ausgestellt am 04.01.2026. */
const physioCodes = (sitzungen, { heute = '2026-02-02', altsystemBeginn = '', ...ueber } = {}) => {
  const vo = voAusGespeicherterVerordnung(zeile([], { therapie_bereich: 'physio', diagnosegruppe: 'WS', heilmittel: 'KG', heilmittel_position: '20501', anzahl_einheiten: 6, ...ueber }));
  const behandlungsbeginn = beginnFuerMaske({ therapieBereich: 'physio', sitzungen, altsystemBeginn }, '2026-01-04', heute);
  return pruefeVerordnung({ ...vo, behandlungsbeginn }, PHYSIO_REGELN, { heute }).befunde.filter(b => /^(FRIST|BEGINN)_/.test(b.code)).map(b => b.code);
};
test('Physio in der Maske: an Tag 5 begonnen, an Tag 29 und 60 kein Fristbefund', () => {
  const s = [sitzung('2026-01-09T09:00:00Z'), sitzung(null, 'planned')];
  for (const heute of ['2026-02-02', '2026-03-05']) {
    assert.deepEqual(physioCodes(s, { heute }), [], heute);
    assert.deepEqual(physioCodes([], { heute, altsystemBeginn: '2026-01-08' }), [], `Altsystem ${heute}`);
  }
});
test('Physio in der Maske: nicht begonnen, zu spät, dringend und vor Ausstellung bleiben Befunde', () => {
  assert.deepEqual(physioCodes([]), ['FRIST_ABGELAUFEN']);
  assert.deepEqual(physioCodes([sitzung(null, 'planned'), sitzung('2026-01-12T09:00:00Z', 'cancelled')]), ['FRIST_ABGELAUFEN']);
  assert.deepEqual(physioCodes([sitzung('2026-02-02T09:00:00Z')], { heute: '2026-02-10' }), ['FRIST_VERSAEUMT']);
  assert.deepEqual(physioCodes([sitzung('2026-01-18T09:00:00Z')], { is_dringend: true }), []);
  assert.deepEqual(physioCodes([sitzung('2026-01-19T09:00:00Z')], { is_dringend: true }), ['FRIST_VERSAEUMT']);
  assert.deepEqual(physioCodes([sitzung('2026-01-12T09:00:00Z')], { altsystemBeginn: '2026-01-02' }), ['BEGINN_VOR_AUSSTELLUNG']);
});

test('gespeicherter Beginn: früherer Altsystem-Tag gilt, ein Tag vor der Ausstellung wird weiter gemeldet', () => {
  const s = [sitzung('2026-01-19T09:00:00Z')];
  assert.equal(voAusGespeicherterVerordnung(zeile(s, { behandlungsbeginn: '2026-01-08' })).behandlungsbeginn, '2026-01-08');
  assert.deepEqual(fristCodes(zeile(s, { behandlungsbeginn: '2026-01-02' })), ['BEGINN_VOR_AUSSTELLUNG']);
});

test('Server und Browser leiten denselben Tag ab', () => {
  const tage = ['2026-01-12T09:00:00Z', '2026-02-01T22:30:00Z', '2026-02-01T23:30:00Z', '2026-02-02T09:00:00Z'];
  for (const therapie_bereich of ['ergo', 'stimme', 'physio', 'podo', 'ernaehrung', null]) {
    for (const behandlungsbeginn of [null, '2026-01-08', '2026-01-02', '2027-01-01']) {
      for (const sitzungen of [[], [sitzung(tage[0])], tage.map(t => sitzung(t)), [sitzung(tage[1]), sitzung(null, 'done'), sitzung(tage[0], 'cancelled')]]) {
        const rx = { therapie_bereich, ausstellungsdatum: '2026-01-04', behandlungsbeginn };
        assert.equal(behandlungsbeginnFuerPruefung(rx, sitzungen, HEUTE), serverBeginn(rx, sitzungen, HEUTE), JSON.stringify({ rx, sitzungen }));
      }
    }
  }
});

test('Liste und Detail laden den Zeitpunkt der Sitzung mit', () => {
  for (const datei of ['verordnung-uebersicht.js', 'verordnung-detail.js']) {
    const text = readFileSync(new URL(datei, import.meta.url), 'utf8');
    const selects = [...text.matchAll(/prescription_sessions ?\(\s*id,[^()]*/g)].map(m => m[0]);
    assert.ok(selects.length, datei);
    for (const s of selects) assert.match(s, /\bdone_at\b/, `${datei}: ${s}`);
  }
});

test('Maske: Beginn der bearbeiteten Verordnung, bei Podologie weiter leer', () => {
  const b = (therapieBereich, mehr = {}) => ({ therapieBereich, sitzungen: [sitzung('2026-01-12T09:00:00Z')], ...mehr });
  assert.equal(beginnFuerMaske(b('ergo'), '2026-01-04', HEUTE), '2026-01-12');
  assert.equal(beginnFuerMaske(b('stimme'), '2026-01-04', HEUTE), '2026-01-12');
  assert.equal(beginnFuerMaske(b('ergo', { altsystemBeginn: '2026-01-08' }), '2026-01-04', HEUTE), '2026-01-08');
  assert.equal(beginnFuerMaske(b('ergo', { sitzungen: [] }), '2026-01-04', HEUTE), '');
  assert.equal(beginnFuerMaske(b('physio'), '2026-01-04', HEUTE), '2026-01-12');
  assert.equal(beginnFuerMaske(b('physio', { altsystemBeginn: '2026-01-08' }), '2026-01-04', HEUTE), '2026-01-08');
  for (const bereich of ['podo', 'ernaehrung', '']) assert.equal(beginnFuerMaske(b(bereich, { altsystemBeginn: '2026-01-08' }), '2026-01-04', HEUTE), '', bereich);
  assert.equal(beginnFuerMaske(null, '2026-01-04', HEUTE), '');
  const knopf = readFileSync(new URL('verordnung-pruefen-knopf.js', import.meta.url), 'utf8');
  assert.match(knopf, /behandlungsbeginn:\s*beginnFuerMaske\(bearbeitung\(\), wert\('rzAusstDate'\)\)/);
});

test('der abgeleitete Tag geht nie an den Server', () => {
  const maske = readFileSync(new URL('verordnung-maske.js', import.meta.url), 'utf8');
  const start = maske.indexOf('function nutzlastAusMaske');
  assert.ok(start > 0);
  const nutzlast = maske.slice(start, maske.indexOf('\n}\n', start)).replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(nutzlast, /behandlungsbeginn/);
  const basis = { therapie_bereich: 'ergo', heilmittel: 'MFB', anzahl_einheiten: 10, ausstellungsdatum: '2026-01-04' };
  for (const r of [verordnungFuerAendern({ nutzlast: basis, patientFelder: {} }), verordnungFuerBackend({ nutzlast: basis, patientFelder: {} })]) {
    assert.equal(r.parsed.rezept.behandlungsbeginn, null);
  }
});
