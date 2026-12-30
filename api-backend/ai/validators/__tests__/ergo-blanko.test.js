/**
 * Scheibe E9a: Blankoverordnung Ergotherapie annehmen (§ 125a SGB V).
 * Matrixzeilen B-01 bis B-09, B-20 bis B-22, B-39; Punkte 1–8.
 * Je Matrixzeile mindestens ein Gut- und ein Schlechtfall.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRezept } from '../validate.js';
import { istBlankoText } from '../katalogRules.js';
import { blankoGueltigBis, istInBlankoGueltigkeit, teileErgoTermine, gleicheBlankoDiagnose, mitFolgeregel } from '../../../lib/ergo-gueltigkeit.js';
import { ERGO_BLANKO_ABRECHENBAR, ergoSperre, blankoHeilmittelFuerDg, istBlankoHeilmittelZulaessig } from '../../../billing/codes/ergo-125a.js';
import { entwurfStand, ergoGeldsperre } from '../../../lib/rezept-felder.js';

const ERGO_BLANKO = (/** @type {Record<string, any>} */ mehr = {}) => ({
  therapie_bereich: 'ergotherapie',
  diagnosegruppe: 'SB1',
  icd10: 'M15.0',
  heilmittel_feld_text: 'BLANKOVERORDNUNG',
  is_blanko: true,
  ausstellungsdatum: '2026-03-02',
  ...mehr,
});

// ── B-01: Zugelassene Diagnosegruppen SB1, PS3, PS4 ─────────────────────────

test('B-01: SB1, PS3, PS4 mit Blanko-Kennzeichnung werden akzeptiert (ohne ICD-/LS-Einschränkung)', () => {
  for (const dg of ['SB1', 'PS3', 'PS4', 'SB1-a', ' ps4 - b ']) {
    const r = validateRezept({ diagnosegruppe: dg, heilmittel_feld_text: 'BLANKOVERORDNUNG', ausstellungsdatum: '2026-03-02' });
    assert.equal(r.engine, 'blanko', dg);
    assert.equal(r.ok, true, `${dg}: ${JSON.stringify(r.blockers)}`);
    assert.deepEqual(r.blockers, [], dg);
  }
});

test('B-01 / B-22: Nicht zugelassene Ergo-DG (SB2, EN1, PS1) mit Blanko → Blocker mit Klartext', () => {
  for (const dg of ['SB2', 'SB3', 'EN1', 'PS1', 'PS2']) {
    const r = validateRezept(ERGO_BLANKO({ diagnosegruppe: dg }));
    assert.equal(r.engine, 'blanko', dg);
    assert.equal(r.ok, false, dg);
    const b = r.blockers.find(x => x.code === 'BLANKO_DG_NICHT_ZUGELASSEN');
    assert.ok(b, `${dg}: BLANKO_DG_NICHT_ZUGELASSEN fehlt (${JSON.stringify(r.blockers)})`);
    assert.match(b.msg, /SB1, PS3 und PS4/);
    assert.match(b.msg, /§ 125/);
    assert.match(b.msg, /streichen|neu/i);
  }
});

// ── B-02: Wort BLANKOVERORDNUNG + verständliche Abkürzungen + Haken/Text-Abgleich ──

test('B-02: istBlankoText erkennt BLANKOVERORDNUNG und verständliche Abkürzungen, keine normalen Heilmittel', () => {
  for (const gut of ['BLANKOVERORDNUNG', 'Blankoverordnung', 'Blanko', 'Blanko-VO', 'BlankoVO', 'Blanko VO', 'Blankoverord.', 'Blankoverordn.', 'Blanko-Verordnung']) {
    assert.equal(istBlankoText(gut), true, gut);
  }
  for (const nein of ['', null, undefined, 'Motorisch-funktionelle Behandlung', 'Hirnleistungstraining', 'Krankengymnastik', 'MFB Einzel']) {
    assert.equal(istBlankoText(nein), false, String(nein));
  }
});

test('B-02: Abkürzung im Feld Heilmittel wird als Ergo-Blankoverordnung erkannt', () => {
  const r = validateRezept({ diagnosegruppe: 'PS3', heilmittel_feld_text: 'Blanko-VO', ausstellungsdatum: '2026-03-02' });
  assert.equal(r.engine, 'blanko');
  assert.equal(r.ok, true, JSON.stringify(r.blockers));
});

test('Punkt 1: Widerspruch Häkchen ↔ Text erzeugt Klartext-Frage (Klärung)', () => {
  const hakenOhneText = validateRezept(ERGO_BLANKO({ heilmittel_feld_text: '', heilmittel: '' }));
  assert.equal(hakenOhneText.engine, 'blanko');
  const w1 = hakenOhneText.warnings.find(w => w.code === 'BLANKO_HAKEN_OHNE_TEXT');
  assert.ok(w1, `BLANKO_HAKEN_OHNE_TEXT fehlt: ${JSON.stringify(hakenOhneText.warnings)}`);
  assert.equal(w1.art, 'klaerung');
  assert.match(w1.msg, /BLANKOVERORDNUNG/);

  const textOhneHaken = validateRezept(ERGO_BLANKO({ is_blanko: false, heilmittel_feld_text: 'BLANKOVERORDNUNG' }));
  assert.equal(textOhneHaken.engine, 'blanko');
  const w2 = textOhneHaken.warnings.find(w => w.code === 'BLANKO_TEXT_OHNE_HAKEN');
  assert.ok(w2, `BLANKO_TEXT_OHNE_HAKEN fehlt: ${JSON.stringify(textOhneHaken.warnings)}`);
  assert.equal(w2.art, 'klaerung');
  assert.match(w2.msg, /Häkchen/);
});

// ── B-03: Pflichtfelder lösen; Zusatzeinträge mit Hinweis ignoriert, nicht gelöscht ──

test('B-03: Anzahl, Heilmittel, ergänzendes Heilmittel und Frequenz leer erlaubt', () => {
  const r = validateRezept(ERGO_BLANKO({
    anzahl_einheiten: null,
    heilmittel: null,
    ergaenzendes_heilmittel: null,
    frequenz: null,
  }));
  assert.equal(r.ok, true, JSON.stringify(r.blockers));
  assert.deepEqual(r.warnings, []);
});

test('B-03: Trotzdem eingetragene Werte werden mit Hinweis ignoriert, nicht gelöscht', () => {
  const eingabe = ERGO_BLANKO({
    anzahl_einheiten: 10,
    heilmittel: 'Motorisch-funktionelle Behandlung',
    ergaenzendes_heilmittel: 'Wärme',
    frequenz: '2x wöchentlich',
  });
  const r = validateRezept(eingabe);
  assert.equal(r.ok, true, JSON.stringify(r.blockers));
  assert.equal(eingabe.anzahl_einheiten, 10, 'Eingabe nicht gelöscht');
  assert.equal(eingabe.frequenz, '2x wöchentlich', 'Frequenz nicht gelöscht');
  const h = (r.hinweise || []).find(x => x.code === 'BLANKO_ZUSATZANGABEN_IGNORIERT');
  assert.ok(h, `Hinweis fehlt: ${JSON.stringify(r.hinweise)}`);
  assert.match(h.msg, /unverbindlich|nicht berücksichtigt/i);
});

// ── B-05, B-06, B-07, B-09: Fristen ─────────────────────────────────────────

test('B-05: 16 Wochen Gültigkeit ab Tag nach Ausstellung (Tag 112 ja, Tag 113 nein)', () => {
  assert.equal(blankoGueltigBis('2026-03-02'), '2026-06-22');
  assert.equal(istInBlankoGueltigkeit('2026-03-02', '2026-03-02'), true, 'Ausstellungstag selbst erlaubt');
  assert.equal(istInBlankoGueltigkeit('2026-03-02', '2026-06-22'), true, 'Tag 112 ja');
  assert.equal(istInBlankoGueltigkeit('2026-03-02', '2026-06-23'), false, 'Tag 113 nein');

  const r = validateRezept(ERGO_BLANKO({ ausstellungsdatum: '2026-03-02' }));
  assert.equal(r.computed.gueltig_bis, '2026-06-22');
  assert.equal(r.computed.gueltig_wochen, 16);
});

test('B-06: Beginn bis Tag 28 (dringlich bis Tag 14), Tag 29 / Tag 15 ungültig', () => {
  const ok28 = validateRezept(ERGO_BLANKO({ ausstellungsdatum: '2026-03-02', behandlungsbeginn: '2026-03-30' }));
  assert.equal(ok28.ok, true, JSON.stringify(ok28.blockers));
  assert.equal(ok28.computed.behandlungsbeginn_spaetestens, '2026-03-30');

  const zuSpaet29 = validateRezept(ERGO_BLANKO({ ausstellungsdatum: '2026-03-02', behandlungsbeginn: '2026-03-31' }));
  assert.equal(zuSpaet29.ok, false);
  assert.ok(zuSpaet29.blockers.some(b => b.code === 'BLANKO_BEGIN_AFTER_28D'));

  const ok14 = validateRezept(ERGO_BLANKO({ ausstellungsdatum: '2026-03-02', is_dringend: true, behandlungsbeginn: '2026-03-16' }));
  assert.equal(ok14.ok, true, JSON.stringify(ok14.blockers));

  const zuSpaet15 = validateRezept(ERGO_BLANKO({ ausstellungsdatum: '2026-03-02', is_dringend: true, behandlungsbeginn: '2026-03-17' }));
  assert.equal(zuSpaet15.ok, false);
  assert.ok(zuSpaet15.blockers.some(b => b.code === 'BLANKO_BEGIN_AFTER_28D'));
});

test('B-07: Pausen über 14 Tage schaden bei Ergo-Blanko nicht und brauchen keinen Grund', () => {
  const { abrechenbar, gesperrt, sperre } = teileErgoTermine({
    termine: [{ tag: '2026-03-05' }, { tag: '2026-04-10' }],
    unterbrechungen: [],
    blanko: true,
  });
  assert.equal(sperre, null);
  assert.equal(abrechenbar.length, 2);
  assert.equal(gesperrt.length, 0);
});

test('B-08 / B-09: Zweistelliger ICD-Abgleich für Blanko und keine Folgeregel', () => {
  assert.equal(gleicheBlankoDiagnose({ diagnosegruppe: 'PS3', icd10: 'F32.1' }, { diagnosegruppe: 'PS3', icd10: 'F33.0' }), true);
  assert.equal(gleicheBlankoDiagnose({ diagnosegruppe: 'PS3', icd10: 'F32.1' }, { diagnosegruppe: 'PS3', icd10: 'F41.0' }), false);
  assert.equal(gleicheBlankoDiagnose({ diagnosegruppe: 'PS3', icd10: 'F32.1' }, { diagnosegruppe: 'PS4', icd10: 'F32.1' }), false);
  assert.equal(mitFolgeregel({ is_blanko: true, rezeptart: 'kassen' }), false);
});

// ── B-20, B-21, B-39: Falsche Kombinationen (a), (b), (d), (e) ──────────────

test('B-20 (a): Wort fehlt und Angaben fehlen bei SB1/PS3/PS4 → Rücksprache vor Beginn', () => {
  const r = validateRezept({
    therapie_bereich: 'ergotherapie',
    diagnosegruppe: 'PS3',
    icd10: 'F32.1',
    heilmittel: '',
    anzahl_einheiten: null,
    ausstellungsdatum: '2026-03-02',
  });
  assert.equal(r.engine, 'standard');
  const w = [...r.blockers, ...r.warnings].find(x => x.code === 'BLANKO_WORT_UND_ANGABEN_FEHLEN');
  assert.ok(w, `BLANKO_WORT_UND_ANGABEN_FEHLEN fehlt: ${JSON.stringify({ b: r.blockers, w: r.warnings })}`);
  assert.match(w.msg, /Rücksprache/);
  assert.match(w.msg, /Unterschrift und Datum/);
});

test('B-20 (b): Wort fehlt, Angaben vollständig bei SB1/PS3/PS4 → normale Verordnung nach § 125', () => {
  const r = validateRezept({
    therapie_bereich: 'ergotherapie',
    diagnosegruppe: 'SB1',
    icd10: 'M15.0',
    heilmittel: 'Motorisch-funktionelle Behandlung',
    heilmittel_position: '54102',
    anzahl_einheiten: 10,
    frequenz: '2x wöchentlich',
    leitsymptomatik: '1000',
    ausstellungsdatum: '2026-03-02',
  });
  assert.equal(r.engine, 'standard');
  assert.equal(r.ok, true, JSON.stringify(r.blockers));
  assert.equal(r.warnings.some(w => w.code === 'BLANKO_WORT_UND_ANGABEN_FEHLEN'), false);
  assert.ok((r.hinweise || []).some(h => h.code === 'ERGO_NORMALE_VERORDNUNG_STATT_BLANKO'));
});

test('B-39 (d): Blanko und Entlassmanagement → Blocker', () => {
  const r = validateRezept(ERGO_BLANKO({ entlassmanagement: true, entlassungsdatum: '2026-03-01' }));
  assert.equal(r.ok, false);
  assert.ok(r.blockers.some(b => b.code === 'BLANKO_ENTLASSMANAGEMENT_VERBOTEN'));
});

test('B-21 (e): Diagnosegruppe ändern nur durch Arzt und vor der Abrechnung', () => {
  const r = validateRezept(ERGO_BLANKO({ diagnosegruppe: 'SB2' }));
  const b = r.blockers.find(x => x.code === 'BLANKO_DG_NICHT_ZUGELASSEN');
  assert.ok(b);
  assert.match(b.msg, /Arzt|Verordnende/i);
  assert.match(b.msg, /vor der Abrechnung/i);
});

// ── B-04 / Punkt 6: Heilmittelwahl aus ergo-125a.js ableiten ────────────────

test('B-04: Heilmittelwahl je DG direkt aus ergo-125a.js (SB1 = MFB/Gruppe/Schiene/Thermo; PS3/PS4 = PFB/HLT/Gruppe)', () => {
  const sb1 = blankoHeilmittelFuerDg('SB1');
  const sb1Codes = sb1.map(p => p.hpnr);
  assert.ok(sb1Codes.includes('54142'), 'SB1 MFB Einzel');
  assert.ok(sb1Codes.includes('54249'), 'SB1 MFB Gruppe');
  assert.ok(sb1Codes.includes('54341'), 'SB1 Thermo');
  assert.ok(sb1Codes.includes('54445'), 'SB1 Schiene bis 400');
  assert.ok(!sb1Codes.includes('54145'), 'SB1 kein PFB');
  assert.ok(!sb1Codes.includes('54144'), 'SB1 kein HLT');
  assert.ok(!sb1Codes.includes('54503'), '54503 bleibt gesperrt');
  assert.ok(!sb1.some(p => p.telemed), 'Telemedizin bleibt ohne Opt-in außen vor');

  for (const dg of ['PS3', 'PS4']) {
    const liste = blankoHeilmittelFuerDg(dg);
    const codes = liste.map(p => p.hpnr);
    assert.ok(codes.includes('54145'), `${dg} PFB Einzel`);
    assert.ok(codes.includes('54252'), `${dg} PFB Gruppe`);
    assert.ok(codes.includes('54144'), `${dg} HLT Einzel`);
    assert.ok(codes.includes('54251'), `${dg} HLT Gruppe`);
    assert.ok(!codes.includes('54142'), `${dg} kein MFB`);
    assert.ok(!codes.includes('54341'), `${dg} kein Thermo`);
    assert.ok(!codes.includes('54445'), `${dg} keine Schiene`);
  }

  assert.deepEqual(blankoHeilmittelFuerDg('SB2'), []);
  assert.equal(istBlankoHeilmittelZulaessig('SB1', 'MFB'), true);
  assert.equal(istBlankoHeilmittelZulaessig('SB1', 'PFB'), false);
  assert.equal(istBlankoHeilmittelZulaessig('SB1', '54341'), true);
  assert.equal(istBlankoHeilmittelZulaessig('PS3', '54341'), false);
  assert.equal(istBlankoHeilmittelZulaessig('PS4', 'HLT'), true);
});

// ── Punkt 8: Abrechnungssperre bleibt; Physio unverändert; Podo/Logo gesperrt ──

test('Punkt 8: Abrechnung der Ergo-Blankoverordnung ist seit E9c offen', () => {
  assert.equal(ERGO_BLANKO_ABRECHENBAR, true);
  assert.equal(ergoSperre({ position: null, blanko: true, zweck: 'abrechnung' }), null);
});

test('Punkt 8: Physio-Blanko (EX) unverändert; Podologie und Logopädie gesperrt mit richtiger Begründung', () => {
  const physio = validateRezept({ icd10: 'M19.01', diagnosegruppe: 'EX', heilmittel_feld_text: 'BLANKOVERORDNUNG', ausstellungsdatum: '2026-05-10' });
  assert.equal(physio.engine, 'blanko');
  assert.equal(physio.ok, true);
  assert.equal(physio.computed.verordnung_typ, 'blanko_physio_shoulder');

  const podo = validateRezept({ icd10: 'E11.74', diagnosegruppe: 'DF', therapie_bereich: 'podologie', is_blanko: true, ausstellungsdatum: '2026-05-10' });
  assert.equal(podo.ok, false);
  assert.equal(podo.blockers[0].code, 'BLANKO_NICHT_VERFUEGBAR');
  assert.match(podo.blockers[0].msg, /Podologie/);
  assert.match(podo.blockers[0].msg, /Ergotherapie/);

  const logo = validateRezept({ icd10: 'R49.0', diagnosegruppe: 'ST1', therapie_bereich: 'logopaedie', is_blanko: true, ausstellungsdatum: '2026-05-10' });
  assert.equal(logo.ok, false);
  assert.equal(logo.blockers[0].code, 'BLANKO_NICHT_VERFUEGBAR');
  assert.match(logo.blockers[0].msg, /^Für Logopädie gibt es keinen Blankovertrag/);
});

// ── Review E9a (Koordinator, 29.12.2026) ─────────────────────────────────────
const reviewVo = (/** @type {any} */ mehr) => validateRezept(/** @type {any} */ ({
  is_blanko: true, diagnosegruppe: 'SB1', icd10: 'M54.5', ausstellungsdatum: '2026-12-01',
  heilmittel: 'BLANKOVERORDNUNG', heilmittel_feld_text: 'BLANKOVERORDNUNG', therapie_bereich: 'ergo', ...mehr }));
const reviewCodes = (/** @type {any} */ r) => [...r.blockers, ...r.warnings, ...(r.hinweise || [])].map((/** @type {any} */ b) => b.code);

test('Review: jede früher erkannte Schreibweise von BLANKOVERORDNUNG bleibt erkannt', () => {
  for (const t of ['BLANKOVERORDNUNG+Wärme', 'BLANKOVERORDNUNGSB1', '„BLANKOVERORDNUNG“', 'BLANKOVERORDNUNG*', 'Blankoverordnungen']) {
    assert.equal(istBlankoText(t), true, t);
  }
});

test('Review: Physio, Podologie und Logopädie nehmen mit Diagnosegruppe SB1 keine Ergo-Blankoverordnung an', () => {
  for (const therapie_bereich of ['physio', 'podo', 'logo', 'stimme']) {
    assert.equal(reviewVo({ therapie_bereich }).ok, false, therapie_bereich);
    const normal = reviewVo({ therapie_bereich, is_blanko: false, heilmittel: 'KG', heilmittel_feld_text: 'KG', anzahl_einheiten: 6, frequenz: '1x' });
    assert.ok(!reviewCodes(normal).some((c) => /BLANKO/.test(c)), therapie_bereich);
  }
  assert.equal(reviewVo({ therapie_bereich: null }).ok, true, 'ohne Bereich entscheidet die Diagnosegruppe');
});

test('Review: Wort im Text, aber Haken fehlt und Typ „standard“ → Klärung, nie eine normale Verordnung', () => {
  const r = reviewVo({ is_blanko: false, rezept_typ: 'standard', anzahl_einheiten: 10, frequenz: '1x wöchentlich', heilmittel_position: '54102' });
  assert.ok(reviewCodes(r).includes('BLANKO_TEXT_OHNE_HAKEN'));
  assert.ok(!reviewCodes(r).includes('ERGO_NORMALE_VERORDNUNG_STATT_BLANKO'));
  assert.equal(entwurfStand({ validation: r }).entwurf, true);
});

test('Review: die Geldsperre hält auch ohne Haken, wenn Text oder Typ „Blanko“ sagen', () => {
  assert.equal(ergoGeldsperre({ therapie_bereich: 'ergo', heilmittel_position: '54102', is_blanko: true })?.code, 'ERGO_VERTRAG_GEMISCHT');
  assert.equal(ergoGeldsperre({ therapie_bereich: 'ergo', heilmittel_items: [{ code: '54142' }], is_blanko: true, heilmittel: 'BLANKOVERORDNUNG' }), null);
  for (const mehr of [{ heilmittel_feld_text: 'BLANKOVERORDNUNG' }, { heilmittel: 'BLANKOVERORDNUNG' }, { rezept_typ: 'blanko' }]) {
    assert.equal(ergoGeldsperre({ therapie_bereich: 'ergo', heilmittel_position: '54102', is_blanko: false, ...mehr })?.code, 'ERGO_BLANKO_NICHT_ABRECHENBAR');
  }
  assert.equal(ergoGeldsperre({ therapie_bereich: 'ergo', heilmittel_position: '54102', is_blanko: false, rezept_typ: 'standard', heilmittel: 'MFB' }), null);
});
