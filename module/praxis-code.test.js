// Praxis-Code ↔ Box-Adresse (Konsey 2026-11-29, mobil-app). Host-Prüfung ist Sicherheitsgrenze
// für die Store-App (guvenlik Bedingung 1) — Tricks müssen hier durchfallen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istBoxHost, boxNameAusCode, boxOriginAusCode, boxOriginAusUrl, codeAnzeige } from './praxis-code.js';
import { NAME_FORMAT, WOERTER } from '../merkez/namen.js';

test('Code-Schreibweisen werden zur Box-Adresse', () => {
  for (const e of ['hafer turm 9', 'Hafer-Turm-09', 'hafer.turm.9', '  HAFER  TURM 9 ', 'hafer_turm_9',
    'hafer-turm-9.box.praxura.de', 'https://hafer-turm-9.box.praxura.de/app.html']) {
    assert.equal(boxOriginAusCode(e), 'https://hafer-turm-9.box.praxura.de', e);
  }
  assert.equal(boxNameAusCode('Käse Brot 5'), 'kaese-brot-5');
});

test('Unsinn ergibt null', () => {
  for (const e of ['', 'hafer turm', 'hafer turm 0', 'hafer turm 100', 'hafer turm neun', 'a1 b 3',
    'hafer turm 9 x', 'langeswortxx turm 9', 'praxura.de', 'evil.com']) {
    assert.equal(boxOriginAusCode(e), null, e);
  }
});

test('Host-Tricks fallen durch (geparster Hostname, kein Teilstring)', () => {
  for (const u of [
    'https://hafer-turm-9.box.praxura.de.evil.com/app.html',
    'https://evil.com/hafer-turm-9.box.praxura.de',
    'https://evil.com/?x=https://hafer-turm-9.box.praxura.de',
    'http://hafer-turm-9.box.praxura.de/app.html',
    'https://hafer-turm-9.box.praxura.de:8443/',
    'https://user:pw@hafer-turm-9.box.praxura.de/',
    'https://x.hafer-turm-9.box.praxura.de/',
    'https://box.praxura.de/',
    'javascript:alert(1)',
    'https://demo.example.org/app.html',
  ]) assert.equal(boxOriginAusUrl(u), null, u);
  assert.equal(boxOriginAusUrl('https://hafer-turm-9.box.praxura.de/app.html'), 'https://hafer-turm-9.box.praxura.de');
  assert.equal(boxOriginAusUrl('https://HAFER-turm-9.box.praxura.de/'), 'https://hafer-turm-9.box.praxura.de');
  assert.equal(boxOriginAusUrl('https://demo.example.org/app.html', ['demo.example.org']), 'https://demo.example.org');
});

test('Muster deckt jeden Namen, den merkez vergeben kann', () => {
  const kurz = WOERTER.reduce((a, b) => (b.length < a.length ? b : a));
  const lang = WOERTER.reduce((a, b) => (b.length > a.length ? b : a));
  for (const name of [`${kurz}-${lang}-1`, `${lang}-${kurz}-99`]) {
    assert.ok(NAME_FORMAT.test(name), name);
    assert.ok(istBoxHost(`${name}.box.praxura.de`), name);
    assert.equal(boxNameAusCode(name.replace(/-/g, ' ')), name);
  }
});

test('Anzeige', () => {
  assert.equal(codeAnzeige('https://hafer-turm-9.box.praxura.de'), 'hafer turm 9');
  assert.equal(codeAnzeige('https://demo.example.org'), 'demo.example.org');
});

test('app.html: Code-Abfrage nur auf der Marketing-Domain', async () => {
  const { istFindenSeite } = await import('./app-installieren.js');
  assert.equal(istFindenSeite('praxura.de'), true);
  assert.equal(istFindenSeite('www.praxura.de'), true);
  assert.equal(istFindenSeite('hafer-turm-9.box.praxura.de'), false);
  assert.equal(istFindenSeite('demo.example.org'), false);
  assert.equal(istFindenSeite('localhost', '?finden=1'), true);
});
