import test from 'node:test';
import assert from 'node:assert/strict';
import { istPraxisPfad } from './storage-pfad.js';

const O = '11111111-1111-4111-8111-111111111111';
const FREMD = '22222222-2222-4222-8222-222222222222';

test('istPraxisPfad: Pfade der eigenen Praxis gelten', () => {
  for (const p of [`${O}/a.pdf`, `${O}/anfragen/x.jpg`, `${O}/p/rezept/r/lhb_genehmigung_1.pdf`, `${O}/Bescheid März (2).pdf`, `${O}/a..b.pdf`, `${O}/.htaccess`]) {
    assert.equal(istPraxisPfad(p, O), true, p);
  }
});

test('istPraxisPfad: fremder Ordner, Sondersegmente und Sonderzeichen werden abgelehnt', () => {
  const schlecht = [
    `${FREMD}/a.pdf`, `/${O}/a.pdf`, `${O}a/a.pdf`, `${O}`, `${O}/`, ` ${O}/a.pdf`,
    `${O}/../${FREMD}/a.pdf`, `${O}/x/..`, `${O}/./a.pdf`, `${O}/x/.`, `${O}//a.pdf`, `${O}/x/`,
    `${O}/%2e%2e/a.pdf`, `${O}/..\\a.pdf`, `${O}/a.pdf?x=1`, `${O}/a.pdf#x`,
    `${O}/.\t./a.pdf`, `${O}/a\n.pdf`, `${O}/a\r.pdf`, `${O}/a\u0000.pdf`, `${O}/a\u007f.pdf`, `${O}/a\u0085.pdf`, `${O}/a\u2028.pdf`, `${O}/a\ud800.pdf`,
    `${O}/a.pdf `, `${O}/.. `, `${O}/ ../a.pdf`, `${O}/a.pdf\u00a0`, 'https://example.org/a.pdf',
  ];
  for (const p of schlecht) assert.equal(istPraxisPfad(p, O), false, JSON.stringify(p));
});

test('istPraxisPfad: was gilt, bleibt auch nach URL-Normalisierung im eigenen Ordner', () => {
  const basis = 'http://storage.local/object/patient-documents/';
  for (const teil of ['a', '.', '..', '...', '.. ', ' ..', '%2e%2e', '\t..', '..\\', ';..', '．．', '‥', 'a:b', '@x']) {
    const p = `${O}/${teil}/datei.pdf`;
    if (istPraxisPfad(p, O)) assert.ok(new URL(basis + p).pathname.startsWith(`/object/patient-documents/${O}/`), JSON.stringify(p));
  }
});

test('istPraxisPfad: Unterordner ist verbindlich', () => {
  assert.equal(istPraxisPfad(`${O}/formulare/a.pdf`, O, 'formulare'), true);
  assert.equal(istPraxisPfad(`${O}/dokumente/a.pdf`, O, 'formulare'), false);
  assert.equal(istPraxisPfad(`${O}/formulare-alt/a.pdf`, O, 'formulare'), false);
  assert.equal(istPraxisPfad(`${O}/formulare/`, O, 'formulare'), false);
  assert.equal(istPraxisPfad(`${O}/formulare/../dokumente/a.pdf`, O, 'formulare'), false);
});

test('istPraxisPfad: ohne brauchbare Inhaber-ID oder Text immer nein', () => {
  for (const id of ['', undefined, null, '..', 'a/b', 5]) assert.equal(istPraxisPfad(`${id}/a.pdf`, id), false, String(id));
  for (const p of [null, undefined, 5, {}, [`${O}/a.pdf`], '']) assert.equal(istPraxisPfad(p, O), false);
});
