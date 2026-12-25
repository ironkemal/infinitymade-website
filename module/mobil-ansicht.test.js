/** Reine Regeln der Handy-Ansicht (Kemal 25.12.2026): Gerät, Leiste, Blatt, Wischen, Zurück. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mobilArt } from './mobil-lage.js';
import { ziehenSchliesst } from './mobil-blatt.js';
import { zurueckEntscheid } from './mobil-zurueck.js';
import { leistenPlan } from './mobil-shell.js';
import { wischRichtung, tagPlus } from './kalender-mobil.js';

test('Telefon, Tablet hochkant, sonst Rechner', () => {
  assert.equal(mobilArt({ breite: 390, schirmB: 390, schirmH: 844, hochkant: true }), 'telefon');
  assert.equal(mobilArt({ breite: 844, schirmB: 844, schirmH: 390, hochkant: false }), 'telefon');   // Telefon quer
  assert.equal(mobilArt({ breite: 820, schirmB: 820, schirmH: 1180, hochkant: true }), 'tablet');
  assert.equal(mobilArt({ breite: 1024, schirmB: 1024, schirmH: 768, hochkant: false }), null);      // Tablet quer
  assert.equal(mobilArt({ breite: 1440, schirmB: 1440, schirmH: 900, hochkant: false }), null);
});
test('Leiste zeigt nur Erlaubtes und füllt Lücken auf', () => {
  assert.deepEqual(leistenPlan(() => true), ['overview', 'calendar', 'kunden']);
  const ohnePatienten = leistenPlan((/** @type {string} */ p) => p !== 'kunden');
  assert.equal(ohnePatienten.includes('kunden'), false);
  assert.deepEqual(ohnePatienten.slice(0, 2), ['overview', 'calendar']);
});
test('Blatt schließt nach weitem oder schnellem Ziehen, nicht nach kurzem', () => {
  assert.equal(ziehenSchliesst(200, 600), true);
  assert.equal(ziehenSchliesst(60, 60), true);
  assert.equal(ziehenSchliesst(10, 400), false);
});
test('Wischen: nur klar waagerecht und zügig', () => {
  assert.equal(Math.abs(wischRichtung(-120, 10, 200)), 1);
  assert.equal(wischRichtung(-120, 10, 200), -wischRichtung(120, 10, 200));
  assert.equal(wischRichtung(60, 90, 200), 0);
  assert.equal(wischRichtung(8, 0, 100), 0);
});
test('tagPlus übersteht Monats- und Zeitumstellung', () => {
  assert.equal(tagPlus('2026-10-24', 1), '2026-10-25');
  assert.equal(tagPlus('2026-10-25', 1), '2026-10-26');
  assert.equal(tagPlus('2026-12-31', 1), '2027-01-01');
  assert.equal(tagPlus('2026-03-01', -1), '2026-02-28');
});
test('Zurück am Gerät schließt zuerst die offene Ebene', () => {
  const wache = { pxWache: true, pxIdx: 2 }, basis = { pxIdx: 2 };
  assert.equal(zurueckEntscheid({ vorher: wache, jetzt: basis, gleicheAdresse: true, ebene: true }), 'schliessen');
  assert.equal(zurueckEntscheid({ vorher: wache, jetzt: basis, gleicheAdresse: true, ebene: false }), 'weiter');       // Ebene schon mit X zu: gleich eine Seite weiter
  assert.equal(zurueckEntscheid({ vorher: wache, jetzt: { pxIdx: 0 }, gleicheAdresse: true, ebene: false }), 'nichts');
  assert.equal(zurueckEntscheid({ vorher: basis, jetzt: { pxIdx: 1 }, gleicheAdresse: true, ebene: false }), 'nichts');
});
