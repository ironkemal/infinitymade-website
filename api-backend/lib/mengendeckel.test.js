import { test } from 'node:test';
import assert from 'node:assert/strict';
import { itemsMitDeckel, mengenDeckel } from './mengendeckel.js';
import { physioLeistungszeilen, teileLeistungen } from '../billing/codes/physio-leistungszeilen.js';

const LOGO = { id: 'rx', therapie_bereich: 'stimme', rezeptart: 'kassen', diagnosegruppe: 'SP1', icd10: 'R47.8', frequenz: '1x pro Woche',
  heilmittel: 'Sprachtherapie 45 Min.', heilmittel_position: '33103', anzahl_einheiten: 14, ausstellungsdatum: '2026-05-04',
  leads: { geburtsdatum: '2018-01-01' } };
/** @param {number} n @param {any} [mehr] */
const erbracht = (n, mehr = {}) => Array.from({ length: n }, (_, i) => ({ id: `s${i + 1}`, status: 'done',
  done_at: new Date(Date.UTC(2026, 4, 6 + 7 * i, 8)).toISOString(), ...mehr }));
/** @param {any} rx */
const einheiten = (rx, n = 14, mehr = {}) => physioLeistungszeilen(rx, erbracht(n, mehr), 'logo')
  .filter((z) => z.art === 'vorrangig').reduce((a, z) => a + z.anzahl, 0);

test('Logo: 14 verordnet bei Höchstmenge 10 → zehn abrechenbar, der Rest bleibt sichtbar', () => {
  assert.deepEqual(mengenDeckel(LOGO, 'stimme'), { verordnet: 14, max: 10, ueber: true, zeilen: [10], gueltigBis: '2027-02-04' });
  const t = teileLeistungen(LOGO, erbracht(14), 'logo');
  assert.equal(t.zeilen.length, 10);
  assert.deepEqual(t.nicht.map((n) => [n.sessionId, n.einheiten, n.grund]),
    [['s11', 1, 'menge'], ['s12', 1, 'menge'], ['s13', 1, 'menge'], ['s14', 1, 'menge']]);
});

test('Physio, Podologie, Privat, BG und Gruppen eines anderen Bereichs haben keinen Deckel', () => {
  for (const b of ['physio', 'podo', null]) assert.equal(mengenDeckel({ ...LOGO, therapie_bereich: b }, b), null, String(b));
  for (const art of ['privat', 'selbstzahler', 'bg']) assert.equal(mengenDeckel({ ...LOGO, rezeptart: art }, 'logo'), null, art);
  assert.equal(mengenDeckel({ ...LOGO, diagnosegruppe: 'SPZ' }, 'logo'), null, 'zahnärztliche Gruppe steht nicht im Katalog');
  assert.equal(mengenDeckel(LOGO, 'ergo'), null, 'Logopädiegruppe in der Ergotherapie');
  assert.equal(mengenDeckel({ ...LOGO, diagnosegruppe: 'WS' }, 'logo'), null, 'Gruppe eines anderen Bereichs');
});

test('Doppelbehandlung hebt den Deckel nicht: 14 Einheiten in sieben Terminen, fünf zählen', () => {
  assert.equal(einheiten({ ...LOGO, doppelbehandlung: true }, 7), 10);
  const t = teileLeistungen({ ...LOGO, doppelbehandlung: true, diagnosegruppe: 'SP5', anzahl_einheiten: 21 }, erbracht(11), 'logo');
  assert.equal(t.zeilen.reduce((a, z) => a + z.anzahl, 0), 20);
});

test('Sitzung ohne abrechenbare Einheit trägt auch keinen Hausbesuch', () => {
  const z = physioLeistungszeilen({ ...LOGO, hausbesuch: true }, erbracht(14, { bookings: { hausbesuch: true } }), 'logo');
  assert.equal(z.filter((x) => x.art === 'hausbesuch').length, 10);
});

test('zwei Zeilen: 6 + 8 bei Deckel 10 → 4 + 6; 5 + 5 darf die Praxis wählen, 6 + 4 nicht', () => {
  const items = [{ code: '33103', einheiten: 6 }, { code: '33104', einheiten: 8 }];
  const rx = { ...LOGO, heilmittel_items: items };
  assert.deepEqual(mengenDeckel(rx, 'logo')?.zeilen, [4, 6]);
  const je = (/** @type {any} */ w) => itemsMitDeckel(rx, 'logo', w)?.map((i) => i.einheiten_zulaessig);
  assert.deepEqual(je(undefined), [4, 6]);
  assert.deepEqual(je([5, 5]), [5, 5]);
  assert.deepEqual(je([6, 4]), [4, 6]);
  const sitzungen = erbracht(14).map((s, i) => ({ ...s, heilmittel_index: i < 6 ? 0 : 1 }));
  const z = physioLeistungszeilen(rx, sitzungen, 'logo');
  assert.deepEqual([z.filter((x) => x.code === '33103').length, z.filter((x) => x.code === '33104').length], [4, 6]);
});

test('gespeicherter Deckel über der zulässigen Menge zählt nicht', () => {
  const rx = { ...LOGO, heilmittel_items: [{ code: '33103', einheiten: 14, einheiten_zulaessig: 14 }] };
  assert.equal(mengenDeckel(rx, 'logo')?.max, 10);
  assert.equal(einheiten(rx), 10);
  assert.equal(itemsMitDeckel(rx, 'logo')?.[0].einheiten_zulaessig, 10);
});

test('Speichern: verordnete Menge bleibt, eine Zeile nur bei Überschreitung', () => {
  assert.deepEqual(itemsMitDeckel(LOGO, 'logo'),
    [{ code: '33103', bezeichnung: 'Sprachtherapie 45 Min.', einheiten: 14, doppelbehandlung: false, einheiten_zulaessig: 10 }]);
  assert.equal(itemsMitDeckel({ ...LOGO, anzahl_einheiten: 10 }, 'logo'), null);
  // Menge später auf 10 gesenkt: die Deckelzeile geht mit.
  assert.equal(itemsMitDeckel({ ...LOGO, anzahl_einheiten: 10, heilmittel_items: [{ code: '33103', einheiten: 10, doppelbehandlung: false }] }, 'logo'), null);
  const ergo = [{ code: 'X4102', einheiten: 14, einheiten_zulaessig: 1 }];
  assert.deepEqual(itemsMitDeckel({ ...LOGO, heilmittel_items: ergo }, 'ergo'), [{ code: 'X4102', einheiten: 14 }]);
});

test('LHB: SP5 mit 60 Einheiten bei 2x pro Woche → 24; 1x pro Woche mit 20 → 12', () => {
  const lhb = { ...LOGO, icd10: 'I69.3', diagnosegruppe: 'SP5', is_lhb_bvb: true, leads: { geburtsdatum: '1950-01-01' } };
  assert.equal(mengenDeckel({ ...lhb, anzahl_einheiten: 60, frequenz: '2x pro Woche' }, 'logo')?.max, 24);
  assert.equal(mengenDeckel({ ...lhb, anzahl_einheiten: 20, frequenz: '1x pro Woche' }, 'logo')?.max, 12);
});

test('Gültigkeit: letzter Tag zählt, der Tag danach nicht; Früheres bleibt abrechenbar', () => {
  const rx = { ...LOGO, anzahl_einheiten: 10, ausstellungsdatum: '2026-02-01' };
  assert.equal(mengenDeckel(rx, 'logo')?.gueltigBis, '2026-09-01');
  const s = [['a', '2026-02-10T08:00:00Z'], ['b', '2026-09-01T21:30:00Z'], ['c', '2026-09-01T22:30:00Z']].map(([id, done_at]) => ({ id, done_at }));
  const t = teileLeistungen(rx, s, 'logo');
  assert.deepEqual(t.zeilen.map((z) => z.sessionId), ['a', 'b']);
  assert.deepEqual(t.nicht, [{ sessionId: 'c', done_at: '2026-09-01T22:30:00Z', einheiten: 1, grund: 'gueltigkeit' }]);
});

test('Gültigkeit: 7 oder 9 Monate, Monatsletzter, Entlassmanagement', () => {
  const bis = (/** @type {any} */ mehr) => mengenDeckel({ ...LOGO, ...mehr }, 'logo')?.gueltigBis;
  assert.equal(bis({ anzahl_einheiten: 10, ausstellungsdatum: '2026-07-31' }), '2027-02-28');
  assert.equal(bis({ anzahl_einheiten: 11, ausstellungsdatum: '2026-07-31' }), '2027-04-30');
  assert.equal(bis({ anzahl_einheiten: 6, is_lhb_bvb: true, ausstellungsdatum: '2026-02-01' }), '2026-11-01');
  assert.equal(bis({ anzahl_einheiten: 6, entlassmanagement: true }), null);
});
