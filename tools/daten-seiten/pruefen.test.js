import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extrahiereRlDaten, obPasst, sha256Normalisiert, textImBereich } from './pruefen.mjs';

const RL = [
  'SP5',
  'Störungen der Sprache nach Abschluss der',
  'Sprachentwicklung',
  '- Hirnleistungstraining/ neuro-psycholo-',
  'gisch orientierte Behandlung',
  'Grob- und Feinmotorik, Gleichge-',
  'wicht',
];

test('textImBereich: echte Texte trotz Silbentrennung und Spaltenmischung', () => {
  assert.ok(textImBereich(RL, '1-7', 'Störungen der Sprache nach Abschluss der Sprachentwicklung'));
  assert.ok(textImBereich(RL, '1-7', 'Hirnleistungstraining/ neuropsychologisch orientierte Behandlung'));
  assert.ok(textImBereich(RL, '1-7', 'Grob- und Feinmotorik (z.B. Gleichgewicht)'));
});

test('textImBereich: erfundenes Wort fällt durch', () => {
  assert.equal(textImBereich(RL, '1-7', 'Störungen der Sprache nach Schlaganfall'), false);
  assert.equal(textImBereich(RL, '1-7', ''), false);
  assert.equal(textImBereich(RL, 'kaputt', 'Sprache'), false);
});

test('obPasst: Grundzahl gleich, Sonderfall-Text erlaubt, andere Zahl nicht', () => {
  assert.ok(obPasst(18, 18));
  assert.ok(obPasst(null, null));
  assert.ok(obPasst(18, 'bis zu 18 Einheiten; bis zu 50 Einheiten längstens bis zur Vollendung des 18. Lebensjahres'));
  assert.equal(obPasst(18, 'bis zu 30 Einheiten'), false);
  assert.equal(obPasst(18, 20), false);
});

test('sha256Normalisiert liefert identischen Hash für CRLF und LF bei Textdateien', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'praxura-pruefen-sha-'));
  try {
    const lfPfad = join(tmp, 'rl-lf.txt');
    const crlfPfad = join(tmp, 'rl-crlf.txt');
    writeFileSync(lfPfad, 'Zeile 1\nZeile 2\n', 'utf8');
    writeFileSync(crlfPfad, 'Zeile 1\r\nZeile 2\r\n', 'utf8');
    assert.equal(sha256Normalisiert(lfPfad), sha256Normalisiert(crlfPfad));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('extrahiereRlDaten extrahiert Stand und Inkrafttreten aus dem Dateinamen', () => {
  assert.deepEqual(
    extrahiereRlDaten('wissensbank/gemeinsam/heilmittel-richtlinie/HeilM-RL_2025-05-15_iK-2025-08-05.txt'),
    { stand: '2025-05-15', gueltig_ab: '2025-08-05' }
  );
  assert.deepEqual(extrahiereRlDaten('ohne-datum.txt'), { stand: null, gueltig_ab: null });
});
