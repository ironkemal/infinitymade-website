import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rufnameVon, verstorbenText, namensZusatz, rufnamePasst, pruefeZusatz, warneVerstorben } from './patient-stammdaten.js';

const E = { rufname: '', verstorben: false, verstorbenAm: '' };

test('Rufname nur, wenn er vom Vornamen abweicht', () => {
  assert.equal(rufnameVon({ first_name: 'Johannes', rufname: 'Hannes' }), 'Hannes');
  assert.equal(rufnameVon({ first_name: 'Anna', rufname: 'anna' }), '');
  assert.equal(rufnameVon(null), '');
});

test('Suche: Rufname und Rufname + Nachname', () => {
  const p = { rufname: 'Hannes', first_name: 'Johannes', last_name: 'Beispiel' };
  assert.ok(rufnamePasst(p, 'hann')); assert.ok(rufnamePasst(p, 'hannes beispiel'));
  assert.ok(!rufnamePasst(p, 'peter')); assert.ok(!rufnamePasst({ last_name: 'Beispiel' }, 'beispiel'));
});

test('Texte: mit und ohne Sterbetag', () => {
  assert.equal(verstorbenText({ verstorben: true, verstorben_am: '2026-12-01' }), 'Verstorben am 01.12.2026');
  assert.equal(verstorbenText({ verstorben: true }), 'Verstorben');
  assert.equal(verstorbenText({ verstorben: false }), '');
  assert.equal(namensZusatz({ rufname: 'Hannes', verstorben: true }), 'Rufname Hannes · verstorben');
  assert.equal(namensZusatz({}), '');
});

test('pruefeZusatz: normalisiert, leert den Sterbetag ohne Kennzeichen, lehnt Unmögliches ab', () => {
  assert.deepEqual(pruefeZusatz({ ...E, rufname: '  Hannes  ' }), { fehler: null, werte: { rufname: 'Hannes', verstorben: false, verstorben_am: null } });
  assert.equal(pruefeZusatz({ ...E, verstorbenAm: '2026-12-01' }).werte.verstorben_am, null);
  const tot = { ...E, verstorben: true };
  assert.equal(pruefeZusatz(tot, '2026-12-29').fehler, null);
  assert.equal(pruefeZusatz({ ...tot, verstorbenAm: '2026-12-29' }, '2026-12-29').fehler, null);
  assert.match(String(pruefeZusatz({ ...tot, verstorbenAm: '2026-12-30' }, '2026-12-29').fehler), /Zukunft/);
  assert.match(String(pruefeZusatz({ ...tot, verstorbenAm: '1950-01-01', geburtsdatum: '1960-01-01' }, '2026-12-29').fehler), /vor dem Geburtsdatum/);
  assert.match(String(pruefeZusatz({ ...tot, ungueltig: true }).fehler), /kein gültiges Datum/);
  assert.match(String(pruefeZusatz({ ...E, rufname: 'x'.repeat(81) }).fehler), /80 Zeichen/);
});

test('Terminfenster warnt nur bei Verstorbenen', () => {
  /** @type {string[]} */ const m = [];
  warneVerstorben({ verstorben: false }, (t) => m.push(t)); assert.equal(m.length, 0);
  warneVerstorben({ verstorben: true, verstorben_am: '2026-12-01' }, (t) => m.push(t)); assert.match(m[0], /01\.12\.2026/);
});
