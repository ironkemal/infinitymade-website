// datum-dreiteilig.js: Geburtsdatum TT/MM/JJJJ (Terminanfrage, 10.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datumAusTeilen, teileAusText, datumHinweis } from './datum-dreiteilig.js';

test('gültiges Datum -> ISO, einstellige Werte werden aufgefüllt', () => {
  assert.deepEqual(datumAusTeilen('7', '3', '1958'), { status: 'ok', iso: '1958-03-07' });
  assert.deepEqual(datumAusTeilen('29', '02', '2000'), { status: 'ok', iso: '2000-02-29' });
});

test('leer, unvollständig, unmöglich, außerhalb der Grenzen', () => {
  assert.equal(datumAusTeilen('', '', '').status, 'leer');
  assert.equal(datumAusTeilen('07', '03', '58').status, 'teilweise', 'zweistelliges Jahr ist mehrdeutig');
  assert.equal(datumAusTeilen('07', '', '1958').status, 'teilweise');
  assert.equal(datumAusTeilen('31', '02', '1958').status, 'ungueltig');
  assert.equal(datumAusTeilen('29', '02', '1900').status, 'ungueltig', '1900 ist kein Schaltjahr');
  assert.equal(datumAusTeilen('00', '13', '1958').status, 'ungueltig');
  const g = { min: '1900-01-01', max: '2026-12-10' };
  assert.equal(datumAusTeilen('11', '12', '2026', g).status, 'ausserhalb');
  assert.equal(datumAusTeilen('31', '12', '1899', g).status, 'ausserhalb');
  assert.equal(datumAusTeilen('10', '12', '2026', g).status, 'ok');
  for (const r of [datumAusTeilen('31', '02', '1958'), datumAusTeilen('07', '', '1958')]) assert.equal(r.iso, '');
});

test('eingefügter Text in gängigen Schreibweisen', () => {
  const soll = { tag: '07', monat: '03', jahr: '1958' };
  assert.deepEqual(teileAusText('07.03.1958'), soll);
  assert.deepEqual(teileAusText('1958-03-07'), soll);
  assert.deepEqual(teileAusText('07031958'), soll);
  assert.deepEqual(teileAusText(' 7/3/1958 '), { tag: '7', monat: '3', jahr: '1958' });
  assert.equal(teileAusText('März 1958'), null);
});

test('Hinweis nach Status; leer und ok ohne Text', () => {
  const feld = (/** @type {string|undefined} */ s) => /** @type {any} */ ({ dataset: { datumStatus: s } });
  assert.match(datumHinweis(feld('teilweise')), /vollständig/);
  assert.match(datumHinweis(feld('ungueltig')), /gibt es nicht/);
  assert.match(datumHinweis(feld('ausserhalb')), /prüfen/);
  assert.equal(datumHinweis(feld('leer')), '');
  assert.equal(datumHinweis(feld('ok')), '');
  assert.equal(datumHinweis(null), '');
});
