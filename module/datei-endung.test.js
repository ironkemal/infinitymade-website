import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dateiEndung } from './datei-endung.js';

test('dateiEndung: übliche Namen', () => {
  assert.equal(dateiEndung('Bescheid.pdf'), 'pdf');
  assert.equal(dateiEndung('Foto.2026.JPG'), 'jpg');
});

test('dateiEndung: Sonderzeichen, Leerzeichen und Pfadteile verschwinden', () => {
  assert.equal(dateiEndung('Bescheid.pdf #2'), 'pdf2');
  assert.equal(dateiEndung('Scan.pdf '), 'pdf');
  assert.equal(dateiEndung('x.%2e%2e/a\\b?c'), '2e2eabc');
  assert.equal(dateiEndung('x.p\u0000d\u0009f'), 'pdf');
  assert.equal(dateiEndung('x.' + 'a'.repeat(50)), 'a'.repeat(10));
});

test('dateiEndung: ohne brauchbare Endung gilt der Ersatz', () => {
  for (const n of ['', null, undefined, 'scan', 'scan.', 'scan.ü/#']) assert.equal(dateiEndung(n), 'pdf');
  assert.equal(dateiEndung('scan', 'bin'), 'bin');
});

test('Befreiungsbeleg und LHB-Genehmigung bilden den Pfad mit dateiEndung', () => {
  for (const [datei, muster] of [
    ['./zuzahlung-befreiung.js', /const ext = dateiEndung\(file\.name\);[\s\S]{0,300}befreiung_\$\{jahrAusAb\}_\$\{Date\.now\(\)\}\.\$\{ext\}/],
    ['./verordnung-nachweis.js', /const endung = dateiEndung\(datei\.name\);[\s\S]{0,200}lhb_genehmigung_\$\{Date\.now\(\)\}\.\$\{endung\}/],
  ]) {
    assert.match(readFileSync(new URL(/** @type {string} */ (datei), import.meta.url), 'utf8'), /** @type {RegExp} */ (muster));
  }
});
