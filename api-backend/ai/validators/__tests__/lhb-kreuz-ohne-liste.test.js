// Kreuz „LHB / BVB“ ohne Eintrag der Diagnose auf der Liste (gkv-302, 25.4): Physio und Ergo bleiben Entwurf, auch unter der
// Höchstmenge. Logopädie meldet denselben Code mit eigenem Satz; Podologie, Blanko und andere Rezeptarten wie bisher. Erfundene Daten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validateRezept } from '../validate.js';
import { validateLhbBvb } from '../lhbBvbRules.js';
import * as regeln from '../katalogRules.js';
import { entwurfStand, pruefungNachArt } from '../../../lib/rezept-felder.js';

const TEXT = 'Diese Diagnose steht nicht auf der Liste für LHB/BVB. Bitte die Kennzeichnung entfernen. Mit einer Genehmigung der Krankenkasse '
  + 'bleibt die Verordnung vorerst Entwurf, weil sich die Genehmigung noch nicht erfassen lässt.';
const LOGO_TEXT = 'Langfristiger oder besonderer Bedarf ist angekreuzt, die Diagnose steht aber nicht auf der Diagnoseliste. '
  + 'Dafür braucht es eine Genehmigung der Krankenkasse. Bitte das Kreuz mit dem Vordruck vergleichen.';
const CODE = 'NOT_ON_LHB_BVB_LIST';
const basis = { ausstellungsdatum: '2026-12-14', behandlungsbeginn: '2026-12-16', patient_geburtsdatum: '1980-01-01', rezept_typ: 'standard', is_lhb_bvb: true };
const PHYSIO = { ...basis, icd10: 'M54.5', diagnosegruppe: 'WS', heilmittel: 'KG', therapie_bereich: 'physiotherapie', anzahl_einheiten: 6, frequenz: '1x pro Woche' };
const ERGO = { ...basis, icd10: 'M19.04', diagnosegruppe: 'SB1', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', leitsymptomatik: '1000',
  therapie_bereich: 'ergotherapie', anzahl_einheiten: 6, frequenz: '1x pro Woche' };
const LOGO = { ...basis, icd10: 'R49.0', diagnosegruppe: 'ST1', heilmittel: 'Stimmtherapie', therapie_bereich: 'stimme', anzahl_einheiten: 6, frequenz: '1x pro Woche' };
const PODO = { ...basis, icd10: 'E11.74', diagnosegruppe: 'DF', heilmittel: 'Hornhautabtragung', leitsymptomatik: 'a', therapie_bereich: 'podo', anzahl_einheiten: 3, frequenz: '1x pro Monat' };

const pruefe = (/** @type {any} */ rezept) => {
  const v = validateRezept(rezept);
  const alle = [...v.blockers, ...v.warnings, ...(v.hinweise || [])];
  return { v, treffer: alle.filter(b => b.code === CODE), entwurf: entwurfStand({ proceedAnyway: false, validation: v }).entwurf };
};

for (const [name, rezept] of /** @type {const} */ ([['Physio M54.5, WS', PHYSIO], ['Ergo M19.04, SB1', ERGO]])) {
  for (const [menge, typ] of /** @type {const} */ ([[6, 'standard'], [12, 'standard'], [6, undefined], [6, null]])) {
    test(`${name}, ${menge} Einheiten, Kreuz (rezept_typ ${typ}): Klärung, Entwurf`, () => {
      const { v, treffer, entwurf } = pruefe({ ...rezept, anzahl_einheiten: menge, rezept_typ: typ });
      assert.deepEqual(treffer.map(b => [b.msg, b.art, b.field]), [[TEXT, 'klaerung', 'icd10']]);
      assert.deepEqual(v.blockers, [], 'eine Klärung, keine Sperre');
      assert.equal(entwurf, true);
    });
  }
  test(`${name}: ohne Kreuz bestätigt wie bisher`, () => {
    const { v, entwurf } = pruefe({ ...rezept, is_lhb_bvb: false });
    assert.deepEqual([v.warnings.filter(w => w.art === 'klaerung'), entwurf], [[], false]);
  });
  test(`${name}: ausdrücklicher Typ „lhb_bvb“ nennt denselben Satz`, () => {
    const { v, treffer } = pruefe({ ...rezept, rezept_typ: 'lhb_bvb' });
    assert.deepEqual([treffer.map(b => b.msg), v.ok], [[TEXT], false]);
  });
}

test('Fachbereich fehlt: die Diagnosegruppe entscheidet', () => {
  assert.equal(pruefe({ ...PHYSIO, therapie_bereich: null }).treffer.length, 1);
  assert.equal(pruefe({ ...ERGO, therapie_bereich: '' }).treffer.length, 1);
  assert.deepEqual(pruefe({ ...LOGO, therapie_bereich: null }).treffer.map(b => b.msg), [LOGO_TEXT]);
  assert.equal(pruefe({ ...PODO, therapie_bereich: null }).treffer.length, 0);
});

test('Gelistete Diagnose mit Kreuz bleibt bestätigt, auch in Schreibweisen ohne Punkt oder mit Kennzeichen', () => {
  for (const icd10 of ['G35.0', 'g35.0 ', 'G350', 'G35.0G', 'G35.0 G']) {
    assert.equal(pruefe({ ...PHYSIO, icd10, diagnosegruppe: 'ZN', heilmittel: 'KG-ZNS' }).treffer.length, 0, icd10);
    assert.equal(pruefe({ ...ERGO, icd10, diagnosegruppe: 'EN2' }).treffer.length, 0, icd10);
  }
  assert.equal(pruefe({ ...PHYSIO, icd10: 'G35.0', diagnosegruppe: 'ZN', heilmittel: 'KG-ZNS' }).entwurf, false);
  assert.equal(pruefe({ ...ERGO, icd10: 'G35.0', diagnosegruppe: 'EN2' }).entwurf, false);
  assert.equal(pruefe({ ...PHYSIO, icd10: 'M545' }).treffer.length, 1, 'nicht gelistet bleibt nicht gelistet');
});

test('Stichtag der Liste: G23.2 zählt erst ab 2027', () => {
  for (const mehr of [{ ...PHYSIO, diagnosegruppe: 'ZN', heilmittel: 'KG-ZNS' }, { ...ERGO, diagnosegruppe: 'EN1' }]) {
    const alt = pruefe({ ...mehr, icd10: 'G23.2', ausstellungsdatum: '2026-12-30', behandlungsbeginn: '2027-01-05' });
    const neu = pruefe({ ...mehr, icd10: 'G23.2', ausstellungsdatum: '2027-01-04', behandlungsbeginn: '2027-01-05' });
    assert.deepEqual([alt.treffer.length, alt.entwurf, neu.treffer.length, neu.entwurf], [1, true, 0, false], mehr.diagnosegruppe);
  }
});

test('Logo: Kreuz ohne Liste ist eine Klärung mit eigenem Satz, sonst ändert sich nichts', () => {
  for (const rezept_typ of ['standard', null]) for (const icd10 of ['R49.0', ...LEER]) {
    const mit = pruefe({ ...LOGO, icd10, rezept_typ }), ohne = pruefe({ ...LOGO, icd10, rezept_typ, is_lhb_bvb: false });
    assert.deepEqual(mit.treffer.map(b => [b.msg, b.art, b.field]), [[LOGO_TEXT, 'klaerung', 'is_lhb_bvb']]);
    assert.deepEqual([mit.entwurf, ohne.entwurf, ohne.treffer], [true, false, []]);
    assert.deepEqual({ ...mit.v, warnings: mit.v.warnings.filter(w => w.code !== CODE) }, ohne.v);
  }
});

test('Unverändert: Podologie und Blanko', () => {
  assert.deepEqual(pruefe(PODO).v, pruefe({ ...PODO, is_lhb_bvb: false }).v);
  for (const rezept of [PHYSIO, ERGO]) {
    assert.equal(pruefe({ ...rezept, is_blanko: true }).treffer.length, 0);
    assert.equal(pruefe({ ...rezept, rezept_typ: null, heilmittel: 'BLANKOVERORDNUNG' }).treffer.length, 0);
  }
  assert.match(String(validateLhbBvb({ ...LOGO, rezept_typ: 'lhb_bvb' }).blockers[0].msg), /^ICD-10 R49\.0 ist nicht auf der KBV-Diagnoseliste/);
});

test('Unverändert: Privat, Selbstzahler und BG kennen die Liste der Kassen nicht', () => {
  for (const rezept of [PHYSIO, ERGO]) for (const art of ['privat', 'selbstzahler', 'bg']) {
    const validation = pruefungNachArt(validateRezept(/** @type {any} */ (rezept)), { rezeptart: art, anzahl: 6 });
    assert.deepEqual([...validation.blockers, ...validation.warnings].filter((/** @type {any} */ b) => b.code === CODE), [], art);
  }
});

test('Ein Satz, eine Stelle für die spätere Genehmigung', () => {
  assert.equal(regeln.LHB_NICHT_AUF_LISTE, TEXT);
  assert.equal(regeln.hatGueltigeLhbGenehmigung({ ...PHYSIO, genehmigung: '2026-12-01' }), false);
});

// ── Kein lesbarer ICD-10-Code ───────────────────────────────────────────────
const OHNE_ICD = 'Für LHB/BVB fehlt ein lesbarer ICD-10-Code. Bitte die Diagnose nachtragen oder die Kennzeichnung entfernen.';
const LEER = ['', null, undefined, '   ', 'Rückenschmerz'];
const lhbCodes = (/** @type {any} */ v) => [...v.blockers, ...v.warnings].filter(b => /LHB/.test(b.code) && b.code !== 'LHB_HINT');
for (const [name, rezept] of /** @type {const} */ ([['Physio', PHYSIO], ['Ergo', ERGO]])) {
  test(`${name}: Kreuz ohne lesbaren ICD-10-Code ist eine Klärung und bleibt Entwurf`, () => {
    for (const icd10 of LEER) for (const rezept_typ of ['standard', null]) for (const anzahl_einheiten of [1, 10]) {
      const { v, entwurf } = pruefe({ ...rezept, icd10, rezept_typ, anzahl_einheiten });
      assert.deepEqual(lhbCodes(v).map(b => [b.code, b.msg, b.field, b.art]), [['LHB_ICD_FEHLT', OHNE_ICD, 'icd10', 'klaerung']], JSON.stringify([icd10, rezept_typ]));
      assert.deepEqual([v.blockers, entwurf], [[], true]);
    }
  });
  test(`${name}: ausdrücklicher Typ „lhb_bvb“ ohne lesbaren ICD-10-Code nennt denselben Satz`, () => {
    for (const icd10 of LEER) {
      const { v, entwurf } = pruefe({ ...rezept, icd10, rezept_typ: 'lhb_bvb' });
      assert.deepEqual([lhbCodes(v).map(b => [b.code, b.msg, b.field]), entwurf], [[['LHB_ICD_FEHLT', OHNE_ICD, 'icd10']], true], String(icd10));
    }
  });
  test(`${name}: ohne Kreuz, mit Blanko, privat, als Selbstzahler oder BG bleibt der fehlende ICD wie bisher`, () => {
    for (const icd10 of LEER) {
      const ohne = pruefe({ ...rezept, icd10, is_lhb_bvb: false });
      assert.deepEqual([lhbCodes(ohne.v), ohne.entwurf], [[], false], String(icd10));
      assert.deepEqual(lhbCodes(pruefe({ ...rezept, icd10, is_blanko: true }).v), []);
      for (const art of ['privat', 'selbstzahler', 'bg']) {
        assert.deepEqual(lhbCodes(pruefungNachArt(validateRezept(/** @type {any} */ ({ ...rezept, icd10 })), { rezeptart: art, anzahl: 6 })), [], art);
      }
    }
  });
}
test('Podologie ohne ICD: das Kreuz ändert nichts', () => {
  for (const rezept of [PODO]) for (const icd10 of LEER) {
    assert.deepEqual(pruefe({ ...rezept, icd10 }).v, pruefe({ ...rezept, icd10, is_lhb_bvb: false }).v);
  }
});
