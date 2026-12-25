import test from 'node:test';
import assert from 'node:assert/strict';
import { vergleicheVerordnung } from './rezept-abgleich.js';

const barcode = (r = {}, a = {}) => ({
  arzt: { ausstellungsdatum: '2026-10-07', ...a },
  rezept: { diagnosegruppe: 'DF', icd10: 'E11.74', icd10_2: null, heilmittel: 'Hornhautabtragung', anzahl_einheiten: 6, frequenz: '1-2', heilmittel_items: null, ...r },
});
const text = (r = {}, a = {}) => barcode(r, a);
const stand = (b, t) => Object.fromEntries(vergleicheVerordnung(b, t).map((x) => [x.feld, x.stand]));
const eins = (feld, b, t) => vergleicheVerordnung(b, t).find((x) => x.feld === feld);

test('Gleiche Angaben: überall gleich, nichts zum Übernehmen', () => {
  const befunde = vergleicheVerordnung(barcode(), text());
  assert.equal(befunde.length, 6);
  assert.ok(befunde.every((b) => b.stand === 'gleich' && !b.ziel));
});

test('Nicht gelesen ist nie ein Unterschied', () => {
  assert.ok(vergleicheVerordnung(barcode(), null).every((b) => b.stand === 'unlesbar' && !b.ziel));
  assert.equal(stand(barcode(), text({ icd10: undefined })).icd10, 'unlesbar');
});

test('Unterschied nennt beide Werte und das Maskenfeld', () => {
  const b = eins('einheiten', barcode(), text({ anzahl_einheiten: 10 }));
  assert.deepEqual([b.stand, b.barcode, b.papier, b.ziel], ['anders', '6', '10', { id: 'rzAnzahl', wert: '10' }]);
  const d = eins('ausstellungsdatum', barcode(), text({}, { ausstellungsdatum: '2026-10-01' }));
  assert.deepEqual([d.barcode, d.papier, d.ziel.wert], ['07.10.2026', '01.10.2026', '2026-10-01']);
});

test('ICD-10: Sicherheit, Seite und Zusatzzeichen zählen nicht, Kürzen ist ein Unterschied', () => {
  assert.equal(stand(barcode({ icd10: 'E11.74 G R' }), text()).icd10, 'gleich');
  assert.equal(stand(barcode({ icd10: 'G63.2*' }), text({ icd10: 'G63.2' })).icd10, 'gleich');
  assert.equal(stand(barcode({ icd10: 'E11.7' }), text()).icd10, 'anders');
});

test('ICD-10: Der gelesene Kode darf in jedem der beiden Felder stehen; bei zwei Kodes wird kein Feld geraten', () => {
  const zwei = barcode({ icd10: 'E11.74', icd10_2: 'L60.0' });
  assert.equal(stand(zwei, text({ icd10: 'L60.0' })).icd10, 'gleich');
  const fremd = eins('icd10', zwei, text({ icd10: 'G62.9' }));
  assert.equal(fremd.stand, 'anders'); assert.equal(fremd.ziel, undefined);
});

test('Nur auf dem Papier: Nachtrag mit Vorschlag', () => {
  const b = eins('diagnosegruppe', barcode({ diagnosegruppe: null }), text());
  assert.deepEqual([b.stand, b.barcode, b.papier, b.ziel], ['nachtrag', '', 'DF', { id: 'rzDg', wert: 'DF' }]);
});

test('Heilmittel: Podologie über die Position, sonst nur „ansehen", nie ein behaupteter Unterschied', () => {
  assert.equal(stand(barcode(), text({ heilmittel: 'Nagelbearbeitung' })).heilmittel, 'ansehen');
  assert.equal(stand(barcode(), text({ heilmittel: 'Podologische Behandlung (groß)' })).heilmittel, 'anders');
  const kg = eins('heilmittel', barcode({ heilmittel: 'KG' }), text({ heilmittel: 'Krankengymnastik' }));
  assert.equal(kg.stand, 'ansehen'); assert.equal(kg.ziel, undefined);
  assert.equal(stand(barcode({ heilmittel: 'Manuelle Therapie' }), text({ heilmittel: 'manuelle  Therapie.' })).heilmittel, 'gleich');
});

test('Mehrere Heilmittelzeilen: Heilmittel und Einheiten werden nicht verglichen', () => {
  const b = barcode({ anzahl_einheiten: 12, heilmittel_items: [{ bezeichnung: 'KG', einheiten: 6 }, { bezeichnung: 'MT', einheiten: 6 }] });
  const s = stand(b, text());
  assert.equal(s.einheiten, 'unlesbar'); assert.equal(s.heilmittel, 'unlesbar'); assert.equal(s.icd10, 'gleich');
});

test('Frequenz: Schreibweisen gleichgesetzt, nur Anzeige', () => {
  assert.equal(stand(barcode({ frequenz: '1 - 2x wöchentlich' }), text()).frequenz, 'gleich');
  const b = eins('frequenz', barcode({ frequenz: '3' }), text());
  assert.equal(b.stand, 'anders'); assert.equal(b.ziel, undefined);
});
