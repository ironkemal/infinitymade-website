import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leadGeburtsdatum, leadHausbesuch, leadMetadataZusammenfuehren, normalisiereAusfallvereinbarungDatum, normalisiereBehandlungsort, besuchsort } from './lead-felder.js';

test('Geburtsdatum: Spalte gewinnt, sonst metadata, sonst null', () => {
  assert.equal(leadGeburtsdatum({ geburtsdatum: '1980-01-02', metadata: { geburtsdatum: '1990-01-01' } }), '1980-01-02');
  assert.equal(leadGeburtsdatum({ geburtsdatum: null, metadata: { geburtsdatum: '1990-01-01' } }), '1990-01-01');
  assert.equal(leadGeburtsdatum({ geburtsdatum: '', metadata: {} }), null);
  assert.equal(leadGeburtsdatum(null), null);
});

test('Hausbesuch: true aus Spalte oder metadata', () => {
  assert.equal(leadHausbesuch({ hausbesuch: true }), true);
  assert.equal(leadHausbesuch({ hausbesuch: false, metadata: { hausbesuch: true } }), true);
  assert.equal(leadHausbesuch({ hausbesuch: null, metadata: { hausbesuch: true } }), true);
  assert.equal(leadHausbesuch({ hausbesuch: false, metadata: { hausbesuch: false } }), false);
  assert.equal(leadHausbesuch({}), false);
  assert.equal(leadHausbesuch(undefined), false);
});

test('Merge: unbekannte Schluessel bleiben, Formschluessel werden ersetzt/geleert', () => {
  const alt = { versichertennummer: 'A123456789', krankenkasse: 'AOK', geburtsdatum: '1990-01-01', hausbesuch: true };
  const neu = leadMetadataZusammenfuehren(alt, { krankenkasse: null, versichertenstatus: '10000' }, ['geburtsdatum', 'hausbesuch']);
  assert.deepEqual(neu, { versichertennummer: 'A123456789', versichertenstatus: '10000' });
});

test('Merge: leeres Ergebnis wird null, Eingabe wird nicht veraendert', () => {
  const alt = { geburtsdatum: '1990-01-01' };
  assert.equal(leadMetadataZusammenfuehren(alt, {}, ['geburtsdatum']), null);
  assert.deepEqual(alt, { geburtsdatum: '1990-01-01' });
  assert.equal(leadMetadataZusammenfuehren(null, {}), null);
  assert.deepEqual(leadMetadataZusammenfuehren(null, { a: 1 }), { a: 1 });
});

test('B-02 (#419): normalisiereAusfallvereinbarungDatum akzeptiert nur JJJJ-MM-TT', () => {
  assert.equal(normalisiereAusfallvereinbarungDatum('2026-12-13'), '2026-12-13');
  assert.equal(normalisiereAusfallvereinbarungDatum(' 2026-08-10 '), '2026-08-10');
  assert.equal(normalisiereAusfallvereinbarungDatum(''), null);
  assert.equal(normalisiereAusfallvereinbarungDatum('13.12.2026'), null);
  assert.equal(normalisiereAusfallvereinbarungDatum(null), null);
});

test('E17: Behandlungsort wird gesäubert, leer ist null, höchstens 300 Zeichen', () => {
  assert.equal(normalisiereBehandlungsort('  Kita Sonnenhof \n Musterweg 3 '), 'Kita Sonnenhof Musterweg 3');
  assert.equal(normalisiereBehandlungsort('   '), null);
  assert.equal(normalisiereBehandlungsort(undefined), null);
  assert.equal(normalisiereBehandlungsort('x'.repeat(400))?.length, 300);
});

test('E17: Besuchsort nimmt den abweichenden Ort, sonst die Wohnadresse', () => {
  const lead = { street: 'Hauptstraße 1', plz: '53721', city: 'Siegburg' };
  assert.equal(besuchsort(lead), 'Hauptstraße 1, 53721 Siegburg');
  assert.equal(besuchsort({ ...lead, behandlungsort: 'Pflegeheim Am Park, Zimmer 12' }), 'Pflegeheim Am Park, Zimmer 12');
  assert.equal(besuchsort({ ...lead, behandlungsort: ' ' }), 'Hauptstraße 1, 53721 Siegburg');
  assert.equal(besuchsort(null), '');
});
