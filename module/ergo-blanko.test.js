/**
 * Scheibe E9a (Browser + Parität): Blankoverordnung Ergotherapie annehmen (§ 125a SGB V).
 * Prüft Browser-Prüfmotor (`verordnung-pruefung.js`), Parallel-VO-Warnung (`verordnung-klaerung.js`),
 * Karte (`blanko-hinweis.js`) und Detailansicht (`verordnung-detail.js`).
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';
import { doppelteErgoSaetze } from './verordnung-klaerung.js';
import { renderBlankoHinweis } from './blanko-hinweis.js';
import { verordnungDetailHtml } from './verordnung-detail.js';

const ERGO_REGELN = regelnFuerBereich('ergotherapie', []);

const basis = (/** @type {Record<string, any>} */ mehr = {}) => ({
  bereich: 'ergotherapie',
  rezeptart: 'gkv',
  versichertennummer: 'A123456780',
  kasseIk: '104212505',
  arztLanr: '123456601',
  arztBsnr: '987654321',
  ausstellungsdatum: '2026-03-02',
  diagnosegruppe: 'SB1',
  icd: 'M15.0',
  heilmittel: 'BLANKOVERORDNUNG',
  heilmittelPosition: '',
  anzahl: '',
  frequenz: '',
  blanko: true,
  ...mehr,
});

// ── B-01 / B-02 / B-03 im Browser ───────────────────────────────────────────

test('Browser B-01/B-03: Ergo-Blanko SB1/PS3/PS4 ohne Anzahl, Position und Frequenz ist ok (kein Blocker)', () => {
  for (const dg of ['SB1', 'PS3', 'PS4']) {
    const res = pruefeVerordnung(basis({ diagnosegruppe: dg }), ERGO_REGELN, { heute: '2026-03-10' });
    assert.equal(res.ok, true, `${dg}: ${JSON.stringify(res.befunde)}`);
    assert.equal(res.befunde.some(b => b.schwere === 'blocker'), false, dg);
    assert.equal(res.befunde.some(b => b.code === 'PFLICHT_ANZAHL' || b.code === 'PFLICHT_FREQUENZ' || b.code === 'POSITION_FEHLT'), false, dg);
    const gueltig = res.befunde.find(b => b.code === 'BLANKO_GUELTIG_BIS');
    assert.ok(gueltig, `${dg}: BLANKO_GUELTIG_BIS fehlt`);
    assert.match(gueltig.text, /22\.06\.2026/);
  }
});

test('Browser B-02: Widerspruch Haken ↔ Text erzeugt Klartext-Frage', () => {
  const ohneText = pruefeVerordnung(basis({ blanko: true, heilmittel: '' }), ERGO_REGELN, { heute: '2026-03-10' });
  assert.ok(ohneText.befunde.some(b => b.code === 'BLANKO_HAKEN_OHNE_TEXT'));

  const ohneHaken = pruefeVerordnung(basis({ blanko: false, heilmittel: 'Blanko-VO' }), ERGO_REGELN, { heute: '2026-03-10' });
  assert.ok(ohneHaken.befunde.some(b => b.code === 'BLANKO_TEXT_OHNE_HAKEN'));
});

test('Browser B-03: Trotzdem eingetragene Werte werden mit Hinweis ignoriert', () => {
  const res = pruefeVerordnung(basis({ anzahl: 10, frequenz: '2x wöchentlich', ergaenzendesHeilmittel: 'Wärme' }), ERGO_REGELN, { heute: '2026-03-10' });
  assert.equal(res.ok, true, JSON.stringify(res.befunde));
  const h = res.befunde.find(b => b.code === 'BLANKO_ZUSATZANGABEN_IGNORIERT');
  assert.ok(h);
  assert.equal(h.schwere, 'hinweis');
});

// ── B-20 / B-22 / B-39 im Browser ───────────────────────────────────────────

test('Browser B-22 (c): SB2 mit Blanko → Blocker mit Klartext', () => {
  const res = pruefeVerordnung(basis({ diagnosegruppe: 'SB2' }), ERGO_REGELN, { heute: '2026-03-10' });
  assert.equal(res.ok, false);
  const b = res.befunde.find(x => x.code === 'BLANKO_DG_NICHT_ZUGELASSEN');
  assert.ok(b, JSON.stringify(res.befunde));
  assert.equal(b.schwere, 'blocker');
  assert.match(b.text, /SB1, PS3 und PS4/);
});

test('Browser B-20 (a) & (b): PS3 ohne Wort (Angaben fehlen vs. vollständig)', () => {
  const unvollstaendig = pruefeVerordnung(basis({ diagnosegruppe: 'PS3', blanko: false, heilmittel: '', anzahl: '' }), ERGO_REGELN, { heute: '2026-03-10' });
  assert.ok(unvollstaendig.befunde.some(b => b.code === 'BLANKO_WORT_UND_ANGABEN_FEHLEN'));

  const vollstaendig = pruefeVerordnung(basis({
    diagnosegruppe: 'PS3', blanko: false, heilmittel: 'Psychisch-funktionelle Behandlung',
    heilmittelPosition: '54105', anzahl: 10, frequenz: '2x wöchentlich', leitsymptomatik: ['a'],
  }), ERGO_REGELN, { heute: '2026-03-10' });
  assert.equal(vollstaendig.ok, true, JSON.stringify(vollstaendig.befunde));
  assert.ok(vollstaendig.befunde.some(b => b.code === 'ERGO_NORMALE_VERORDNUNG_STATT_BLANKO' && b.schwere === 'hinweis'));
});

test('Browser B-39 (d): Blanko + Entlassmanagement → Blocker', () => {
  const res = pruefeVerordnung(basis({ entlassmanagement: true, entlassungsdatum: '2026-03-01' }), ERGO_REGELN, { heute: '2026-03-05' });
  assert.equal(res.ok, false);
  assert.ok(res.befunde.some(b => b.code === 'BLANKO_ENTLASSMANAGEMENT_VERBOTEN' && b.schwere === 'blocker'));
});

// ── B-08 / B-09: Warnung Parallel-VO bei Blanko (ICD-10 zweistellig + 16 Wochen) ──

test('B-08 / B-09: Laufende Blanko warnt bei zweiter VO (Blanko oder § 125) mit gleichem zweistelligem ICD + DG', () => {
  const laufendeBlanko = {
    id: 'alt', therapie_bereich: 'ergo', rezeptart: 'kassen', status: 'in_therapy',
    is_blanko: true, diagnosegruppe: 'PS3', icd10: 'F32.1', ausstellungsdatum: '2026-03-02',
    gueltig_bis: '2026-06-22', prescription_sessions: [],
  };
  const neueNormale = {
    id: 'neu1', therapie_bereich: 'ergo', rezeptart: 'kassen', status: 'confirmed',
    is_blanko: false, diagnosegruppe: 'PS3', icd10: 'F33.0', ausstellungsdatum: '2026-04-10',
  };
  const neueBlanko = { ...neueNormale, id: 'neu2', is_blanko: true };

  // Tag 112 (2026-06-22): läuft noch → Warnung (auch für normale VO und bei anderem 3.-Zeichen F33.0 vs F32.1)
  assert.equal(doppelteErgoSaetze(neueNormale, [laufendeBlanko], '2026-06-22').length, 1);
  assert.match(doppelteErgoSaetze(neueBlanko, [laufendeBlanko], '2026-04-15')[0], /Blankoverordnung.*eigene/i);

  // Tag 113 (2026-06-23): 16 Wochen vorbei → läuft nicht mehr → keine Warnung
  assert.deepEqual(doppelteErgoSaetze(neueNormale, [laufendeBlanko], '2026-06-23'), []);

  // Anderer zweistelliger ICD (F41.0 vs F32.1) → keine Warnung
  assert.deepEqual(doppelteErgoSaetze({ ...neueNormale, icd10: 'F41.0' }, [laufendeBlanko], '2026-04-15'), []);
});

// ── Punkt 7: Ansicht in Karte und Akte ──────────────────────────────────────

test('Punkt 7: Karte (renderBlankoHinweis) zeigt für Ergo-Blanko Gültig-bis und ehrlichen Sperrsatz', () => {
  const html = renderBlankoHinweis({
    therapie_bereich: 'ergo', is_blanko: true, diagnosegruppe: 'SB1', ausstellungsdatum: '2026-03-02', gueltig_bis: '2026-06-22',
  }, 2, new Date(2026, 2, 10));
  assert.match(html, /Blankoverordnung, gültig bis 22\.06\.2026/);
  assert.match(html, /Abrechnung folgt nach Freischaltung/);
  assert.doesNotMatch(html, /Vergütungszone|GRÜNE ZONE|ROTE ZONE/);
});

test('Punkt 7: Detailansicht (verordnung-detail.js) zeigt Ergo-Blanko-Hinweis und kein „(Behandlungsbeginn)“ bei Gültig bis', () => {
  const html = verordnungDetailHtml({
    id: 'rx1', therapie_bereich: 'ergo', is_blanko: true, rezept_typ: 'blanko',
    diagnosegruppe: 'SB1', icd10: 'M15.0', heilmittel: 'BLANKOVERORDNUNG',
    ausstellungsdatum: '2026-03-02', gueltig_bis: '2026-06-22',
    prescription_sessions: [],
  }, { quelle: 'physio' });
  assert.match(html, /Blankoverordnung, gültig bis 22\.06\.2026/);
  assert.match(html, /Abrechnung folgt nach Freischaltung/);
  assert.doesNotMatch(html, /Gültig bis \(Behandlungsbeginn\)/);
});

// ── Review E9a (Koordinator, 29.12.2026) ─────────────────────────────────────
test('Review: unzulässige Diagnosegruppe zeigt kein Gültigkeitsdatum als Blankoverordnung', () => {
  const codes = (/** @type {any} */ mehr) => pruefeVerordnung(basis(mehr), ERGO_REGELN, { heute: '2026-03-10' }).befunde.map((/** @type {any} */ b) => b.code);
  assert.ok(codes({}).includes('BLANKO_GUELTIG_BIS'));
  assert.ok(!codes({ diagnosegruppe: 'SB2' }).includes('BLANKO_GUELTIG_BIS'));
});

test('Review: Karte einer Physio-Verordnung mit SB1 bleibt die Physio-Karte', () => {
  const html = renderBlankoHinweis({ is_blanko: true, therapie_bereich: 'physio', diagnosegruppe: 'SB1' });
  assert.doesNotMatch(html, /Abrechnung folgt nach Freischaltung/);
});
