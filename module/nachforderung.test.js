import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nachforderungHtml, postenHtml } from './nachforderung.js';

const posten = { key: 'k', datum: '2026-10-05', positionsnummer: '33103', statt: '33102', anzahl: 2, einzelbetrag: 19, zuzahlung: 1.9, gesperrt: null };

test('nur unter einer Erstrechnung, nicht unter Nachforderung, Korrektur oder Zuzahlungsforderung', () => {
  const z = [{ id: 'z1', belegnummer: 'v1', patient_name: '<b>x</b>' }];
  assert.match(nachforderungHtml(z, {}), /Vergessene Leistung nachfordern/);
  assert.ok(!nachforderungHtml(z, {}).includes('<b>x'));
  for (const vkz of ['02', '03', '04']) assert.equal(nachforderungHtml(z, { verarbeitungskennzeichen: vkz }), '');
});

test('Posten: Differenz, Sperrgrund ohne Haken, Frist und die vier Hinweise; zu viel berechnet ohne Datei', () => {
  const html = postenHtml({ frist: '2027-07-31', zuViel: [], posten: [posten, { ...posten, key: 'g', gesperrt: 'GEKUERZT', sperrtext: 'gekürzt' }] });
  for (const teil of [/33103 statt 33102/, /Differenz 19,00/, /disabled/, /31\.07\.2027/, /ohne Urbelege/, /VKZ 04/, /zusätzlich/]) assert.match(html, teil);
  assert.match(postenHtml({ frist: '2027-07-31', posten: [], zuViel: [{ datum: '2026-10-05' }] }), /Bitte der Kasse melden/);
  assert.ok(!postenHtml({ frist: '2027-07-31', zuViel: [], posten: [{ ...posten, gesperrt: 'x', sperrtext: 'y' }] }).includes('data-nf-erstellen'));
});

test('B4/B5: abgelaufene Frist benannt, Texte der Fachabnahme', () => {
  const html = postenHtml({ frist: '2027-07-31', fristAbgelaufen: true, zuViel: [], posten: [posten] });
  assert.match(html, /31\.07\.2027 <strong>abgelaufen<\/strong>/);
  assert.match(html, /10 % des nachgeforderten Betrags, falls zuzahlungspflichtig/);
  assert.match(nachforderungHtml([{ id: 'z' }], {}), /die Angaben in Praxura berichtigen, nicht die Verordnung auf Papier/);
});

test('B3: Freigabe nur unter einer versendeten echten Nachforderung ohne Geld', () => {
  const z = [{ id: 'z', status: 'eingereicht' }];
  const ab = { id: 'a', verarbeitungskennzeichen: '02', betriebsart: 'echt', status: 'gesendet' };
  assert.match(nachforderungHtml(z, ab), /data-nf-abgewiesen="a"/);
  for (const [zz, mehr] of [[z, { betriebsart: 'test' }], [z, { status: 'accepted' }], [z, { status: 'verworfen' }],
    [[{ ...z[0], absetzung_eur: 1 }], {}], [[{ ...z[0], status: 'akzeptiert' }], {}]]) assert.equal(nachforderungHtml(zz, { ...ab, ...mehr }), '');
});
