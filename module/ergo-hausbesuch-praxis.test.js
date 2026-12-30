// L-36: Kein Hausbesuch, wenn Praxissitz und Behandlungsort gleich sind (Anlage 2 zum Ergo-Vertrag § 125).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hausbesuchAnPraxis, istPraxisAnschrift } from './ergo-hausbesuch-praxis.js';

const PRAXIS = { street: 'Musterstraße', house_number: '1', zip: '53721' };

test('Gleiche Anschrift, auch anders geschrieben', () => {
  for (const patient of [
    { street: 'Musterstraße 1', plz: '53721' }, { street: 'musterstr. 1', plz: '53721' },
    { street: 'Anderswo 9', plz: '10115', behandlungsort: 'Haus Sonne, Musterstr. 1, 53721 Siegburg' },
    { street: null, plz: null, behandlungsort: 'Musterstraße 1' },
  ]) assert.equal(istPraxisAnschrift(PRAXIS, patient), true, JSON.stringify(patient));
  assert.equal(istPraxisAnschrift({ street: 'Musterstraße 1', plz: '53721' }, { street: 'Musterstr. 1', plz: '53721' }), true, 'Hausnummer im Straßenfeld');
});

test('Andere oder unklare Anschrift: kein Hinweis', () => {
  for (const patient of [
    { street: 'Musterstraße 12', plz: '53721' }, { street: 'Musterstraße 1a', plz: '53721' }, { street: 'Musterstraße 1', plz: '53719' }, { street: '', plz: '' }, null,
    { street: 'Musterstraße 1', plz: '53721', behandlungsort: 'Kita Regenbogen, Waldweg 4' },
    { behandlungsort: 'Musterstraße 12, 53721 Siegburg' }, { behandlungsort: 'Musterstraße 1a, 53721 Siegburg' }, { behandlungsort: 'Musterstraße 1 b' }, { behandlungsort: 'Musterstraße 1, 10115 Berlin' },
  ]) assert.equal(istPraxisAnschrift(PRAXIS, patient), false, JSON.stringify(patient));
  for (const praxis of [null, {}, { street: 'Musterstraße', zip: '53721' }, { street: 'Musterstraße 1' }]) assert.equal(istPraxisAnschrift(praxis, { street: 'Musterstraße', plz: '53721' }), false);
});

const RX = { id: 'rx', owner_id: 'o', business_id: 'b', patient_id: 'p', therapie_bereich: 'ergo', rezeptart: 'kassen', hausbesuch: true };
/** @param {any} tabellen */
const db = (tabellen) => {
  /** @type {string[]} */
  const gelesen = [];
  return { gelesen, from: (/** @type {string} */ t) => { gelesen.push(t); const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: null, error: null, ...tabellen[t] }) }; return q; } };
};

test('Hinweis auch beim Standort der Verordnung, nicht nur bei der Hauptpraxis', async () => {
  const s = db({ profiles: { data: { street: 'Woanders 3', zip: '53721' } }, businesses: { data: PRAXIS }, leads: { data: { street: 'Musterstraße 1', plz: '53721' } } });
  assert.match((await hausbesuchAnPraxis(s, RX))[0], /zahlt die Kasse keinen Hausbesuch/);
});

test('Ohne Hausbesuch, privat und andere Fachbereiche: keine Abfrage', async () => {
  for (const mehr of [{ hausbesuch: false }, { rezeptart: 'privat' }, { therapie_bereich: 'physio' }, { therapie_bereich: 'stimme' }, { therapie_bereich: 'podo' }]) {
    const s = db({});
    assert.deepEqual([await hausbesuchAnPraxis(s, { ...RX, ...mehr }), s.gelesen], [[], []], JSON.stringify(mehr));
  }
});
