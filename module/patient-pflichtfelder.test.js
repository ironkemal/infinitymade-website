import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pruefePatientPflicht, patientKontaktFehler, normalisiereTelefon, pruefeTelefonFormat } from './patient-pflichtfelder.js';

const heute = new Date('2026-11-17T10:00:00');

test('Fund 1: Geburtsdatum in der Zukunft wird abgelehnt', () => {
  assert.match(pruefePatientPflicht({ geburtsdatum: '2030-01-01', versicherungsart: 'gkv', praxis: true, heute }), /Zukunft/);
});

test('Fund 1: Geburtsdatum vor 1900 wird abgelehnt', () => {
  assert.match(pruefePatientPflicht({ geburtsdatum: '1899-12-31', versicherungsart: 'gkv', praxis: true, heute }), /prüfen/);
});

test('Fund 1: Versicherungsart ist in der Praxis Pflicht', () => {
  assert.match(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: undefined, praxis: true, heute }), /Versicherungsart/);
  assert.equal(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: 'privat', praxis: true, heute }), null);
  assert.equal(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: null, praxis: false, heute }), null);
});

test('Prüfbericht 20.12.2026: GKV-Patient braucht eine Krankenkasse, Privat nicht', () => {
  assert.match(String(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: 'gkv', krankenkasse: '', praxis: true, heute })), /Krankenkasse/);
  assert.match(String(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: 'gkv', krankenkasse: '   ', praxis: true, heute })), /Krankenkasse/);
  assert.equal(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: 'gkv', krankenkasse: 'TK', praxis: true, heute }), null);
  assert.equal(pruefePatientPflicht({ geburtsdatum: '1975-04-12', versicherungsart: 'privat', krankenkasse: '', praxis: true, heute }), null);
});

test('leeres und heutiges Geburtsdatum', () => {
  assert.match(pruefePatientPflicht({ geburtsdatum: '', versicherungsart: 'gkv', praxis: true, heute }), /erforderlich/);
  assert.equal(pruefePatientPflicht({ geburtsdatum: '2026-11-17', versicherungsart: 'gkv', praxis: true, heute }), null);
});

// M-02 (Live-Gesamttest 10.12.2026): 31.02. → Datumsfeld leer, aber validity.badInput.
test('ungültig getipptes Geburtsdatum meldet „kein gültiges Datum“ statt „erforderlich“', () => {
  const m = pruefePatientPflicht({ geburtsdatum: '', ungueltig: true, versicherungsart: 'gkv', praxis: true, heute });
  assert.match(String(m), /kein gültiges Datum/);
  assert.doesNotMatch(String(m), /erforderlich/);
});

// P1-7 Nachtrag (17.11.2026): Schnellerfassung nahm 2030 als Geburtsdatum an.
test('Schnellerfassung prüft ein angegebenes Geburtsdatum', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const quelle = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const start = quelle.indexOf("    const geburt = document.getElementById('sfGeburt')");
  const zeile = quelle.slice(start, quelle.indexOf('\n', start));
  for (const [wert, sollFehler] of [['2030-01-01', true], ['1975-04-12', false], ['', false]]) {
    const errorEl = { textContent: '', style: {} };
    const ctx = { errorEl, pruefePatientPflicht, document: { getElementById: () => ({ value: wert, focus() {} }) } };
    vm.runInNewContext(`(() => {\n${zeile}\n})()`, ctx);
    assert.equal(!!errorEl.textContent, sollFehler, wert);
  }
});

test('Befund B1: patientKontaktFehler prüft Telefon und Handy, normalisiereTelefon vereint Schreibweisen', () => {
  assert.equal(patientKontaktFehler('10115', 'a@b.de', '0170 1234567', '+49 (0) 151 9876543'), null);
  assert.equal(patientKontaktFehler('', '', '', ''), null);
  assert.match(String(patientKontaktFehler('10115', '', 'abc', '')), /Telefonnummer/);
  assert.match(String(patientKontaktFehler('10115', '', '0170', '')), /Telefonnummer/);
  assert.match(String(patientKontaktFehler('10115', '', '0170+123456', '')), /Telefonnummer/);
  assert.match(String(patientKontaktFehler('10115', '', '0170 1234567', 'ungueltig')), /Handynummer/);
  assert.equal(pruefeTelefonFormat('+43 664 1234567'), null);
  assert.equal(normalisiereTelefon('0170 / 123-45 67'), '+491701234567');
  assert.equal(normalisiereTelefon('+49 (0) 170 1234567'), '+491701234567');
  assert.equal(normalisiereTelefon('0049 (0) 30 123456'), '+4930123456');
  assert.equal(normalisiereTelefon('+44 (0)20 7946 0000'), '+442079460000');
  assert.equal(normalisiereTelefon('+43 (0) 660 1234567'), '+436601234567');
  assert.equal(normalisiereTelefon('+39 06 1234567'), '+39061234567');
  assert.equal(normalisiereTelefon('(0)170 1234567'), '+491701234567');
  assert.equal(normalisiereTelefon('   '), null);
  assert.equal(normalisiereTelefon('---'), null);
});

test('Befund B1: Schnellerfassung prüft das Telefonformat', async () => {
  const { readFileSync } = await import('node:fs');
  const vm = await import('node:vm');
  const quelle = readFileSync(new URL('../dashboard.js', import.meta.url), 'utf8');
  const start = quelle.indexOf("    const telefon = (document.getElementById('sfTelefon')");
  const zeile = quelle.slice(start, quelle.indexOf('\n', start));
  for (const [wert, sollFehler] of [['abc', true], ['0170', true], ['0170 1234567', false], ['', false]]) {
    const errorEl = { textContent: '', style: {} };
    const ctx = { errorEl, patientKontaktFehler, document: { getElementById: () => ({ value: wert, focus() {} }) } };
    vm.runInNewContext(`(() => {\n${zeile}\n})()`, ctx);
    assert.equal(!!errorEl.textContent, sollFehler, wert);
  }
});
