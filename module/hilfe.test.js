// @ts-check
// Hilfe „Wie geht das?“: Suche, Rechte und — am wichtigsten — zeigt jeder Schritt noch auf einen Knopf, den es gibt?
// Wird ein Knopf umbenannt oder entfernt, schlägt dieser Test fehl, bevor die Hilfe ins Leere zeigt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { HILFE_THEMEN, sucheHilfe } from './hilfe-themen.js';
import { erlaubteThemen } from './hilfe.js';

const wurzel = new URL('../', import.meta.url);
const lies = (/** @type {string} */ p) => fs.readFileSync(new URL(p, wurzel), 'utf8');
const quelle = [lies('dashboard.html'), lies('dashboard.js'),
  ...fs.readdirSync(new URL('module/', wurzel)).filter((f) => f.endsWith('.js') && !f.endsWith('.test.js') && !f.startsWith('hilfe')).map((f) => lies(`module/${f}`))].join('\n');

test('jede gezeigte Stelle gibt es noch im Quelltext', () => {
  for (const t of HILFE_THEMEN) {
    if (t.panel) assert.ok(quelle.includes(`id="panel-${t.panel}"`), `${t.id}: Bereich ${t.panel}`);
    if (t.einstellung) assert.ok(quelle.includes(t.einstellung), `${t.id}: Abschnitt ${t.einstellung}`);
    for (const s of [...t.schritte, ...(t.schritteMobil || [])]) {
      const z = s.ziel;
      if (s.zielText) assert.ok(quelle.includes(s.zielText), `${t.id}: Text „${s.zielText}“`);
      for (const [, name] of (z || '').matchAll(/[#.]([A-Za-z][\w-]*)/g)) {
        const da = new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(quelle);
        assert.ok(da, `${t.id}: „${z}“ gibt es nicht mehr — Schritt in hilfe-themen.js anpassen`);
      }
    }
  }
});

test('Suche findet Alltagsfragen, auch mit Tippfehler und ohne Umlaut', () => {
  for (const [frage, id] of [
    ['Drucker druckt nicht', 'drucker-druckt-nicht'], ['der druker geht nicht', 'drucker-druckt-nicht'],
    ['Wie verbinde ich den Drucker mit Windows', 'drucker-einrichten'], ['neuer Patient', 'patient-anlegen'],
    ['Wie lege ich einen Termin an?', 'termin-anlegen'], ['Rezept eingeben', 'verordnung-erfassen'],
    ['Urlaub', 'abwesenheit'], ['Passwort vergessen', 'mitarbeiter-passwort'], ['öffnungszeiten', 'oeffnungszeiten'],
    ['oeffnungszeiten', 'oeffnungszeiten'], ['praxura auf iphone', 'app-handy'], ['backup', 'sicherung'],
    ['neuen Kollegen hinzufügen', 'mitarbeiter-anlegen'], ['Rechnung schreiben', 'rechnung-schreiben'],
    ['Adresse im Umschlag verrutscht', 'adresse-im-fenster'], ['Internet langsam', 'seite-laedt-nicht'],
  ]) assert.equal(sucheHilfe(frage)[0]?.id, id, frage);
  assert.deepEqual(sucheHilfe('xyzqwert'), []);
  assert.equal(sucheHilfe('').length, HILFE_THEMEN.length);
});

test('nur Themen aus Bereichen, die die Person hat; Sicherung nur auf der Box', () => {
  const ids = (/** @type {any} */ o) => erlaubteThemen(o).map((t) => t.id);
  const wenig = ids({ istKutu: true, hat: (/** @type {string} */ p) => p === 'calendar' });
  assert.ok(wenig.includes('termin-anlegen') && wenig.includes('drucker-druckt-nicht'));
  assert.ok(!wenig.includes('mitarbeiter-anlegen') && !wenig.includes('sicherung'));
  assert.ok(!ids({ istKutu: false, hat: () => true }).includes('sicherung'));
});

test('kurze Schritte, eindeutige Themen, kein Speichern oder Senden der Frage', () => {
  assert.equal(new Set(HILFE_THEMEN.map((t) => t.id)).size, HILFE_THEMEN.length);
  for (const t of HILFE_THEMEN) for (const s of [...t.schritte, ...(t.schritteMobil || [])]) assert.ok(s.text.length <= 170, `${t.id}: Schritt zu lang (${s.text.length})`);
  const code = lies('module/hilfe.js') + lies('module/hilfe-themen.js');
  assert.doesNotMatch(code, /localStorage|sessionStorage|fetch\(|console\.|innerHTML|Sentry/);
});
