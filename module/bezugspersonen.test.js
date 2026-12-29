// E17: Bezugspersonen — Prüfregeln passen zum CHECK der Tabelle, Eingaben Dritter werden nie als HTML gelesen.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROLLEN, hatBezugspersonen, pruefeBezugsperson } from './bezugspersonen.js';

const sql = fs.readFileSync(new URL('../api-backend/db/migrations/0197_bezugspersonen.sql', import.meta.url), 'utf8');
const src = fs.readFileSync(new URL('./bezugspersonen.js', import.meta.url), 'utf8');

test('Rollen stimmen mit dem CHECK der Tabelle überein', () => {
  const imCheck = [...(sql.match(/rolle IN\s*\(([^)]+)\)/)?.[1] || '').matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual(Object.keys(ROLLEN).sort(), imCheck.sort());
});

test('nur Ergotherapie und Logopädie', () => {
  assert.deepEqual(['ergotherapie', 'logopaedie', 'physiotherapy', 'podologie', 'praxis'].map(hatBezugspersonen), [true, true, false, false, false]);
});

test('Pflicht sind nur Name und Beziehung, Vertretung bleibt ungeklärt', () => {
  const { werte, fehler } = pruefeBezugsperson({ name: '  Erika   Beispiel ', rolle: 'mutter' });
  assert.equal(fehler, null);
  assert.deepEqual(werte, { name: 'Erika Beispiel', rolle: 'mutter', vertretungsberechtigt: 'ungeklaert', abholberechtigt: false, telefon: null, email: null });
});

test('Fehler nennen das Feld', () => {
  const feld = (/** @type {Record<string, unknown>} */ x) => pruefeBezugsperson({ name: 'A', rolle: 'vater', ...x }).fehler?.feld;
  assert.equal(feld({ name: ' ' }), 'name');
  assert.equal(feld({ name: 'x'.repeat(121) }), 'name');
  assert.equal(feld({ rolle: 'nachbar' }), 'rolle');
  assert.equal(feld({ rolle: 'toString' }), 'rolle');
  assert.equal(feld({ telefon: 'ruf an' }), 'telefon');
  assert.equal(feld({ telefon: '1'.repeat(41) }), 'telefon');
  assert.equal(feld({ email: 'ohne-at' }), 'email');
  assert.equal(feld({ telefon: '02241 123456', email: 'a@example.invalid' }), undefined);
});

test('jeder Zugriff ist auf die Praxis begrenzt', () => {
  const zugriffe = src.match(/\.(update|delete)\([^)]*\)\.eq\('id'[^;]*?\.eq\('owner_id', d\.ownerId\)/g) || [];
  assert.equal(zugriffe.length, 2);
  assert.match(src, /\.eq\('owner_id', ownerId\)\.eq\('lead_id', leadId\)/);
});
