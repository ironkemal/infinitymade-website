import test from 'node:test';
import assert from 'node:assert/strict';
import { erstelleAkteRueckweg } from './akte-rueckweg.js';

function aufbau({ ablehnen = false } = {}) {
  const el = () => ({ hidden: false, kinder: [], append(k) { this.kinder.push(k); }, prepend(k) { this.kinder.unshift(k); }, get firstElementChild() { return this.kinder[0]; }, addEventListener() {} });
  const main = el(); let aktiv = 'kunden'; const hoerer = []; const geoeffnet = [];
  const wechsle = async (id) => { if (ablehnen && id === 'kunden') return; aktiv = id; hoerer.forEach((f) => f()); };
  const r = erstelleAkteRueckweg({ wechsle, getAktiv: () => aktiv, oeffneAkte: (id) => { geoeffnet.push(id); }, panelVerlauf: { onAenderung: (cb) => hoerer.push(cb) },
    doc: { getElementById: () => main, createElement: el } });
  return { r, wechsle, main, geoeffnet, aktiv: () => aktiv, sichtbar: () => !!main.kinder[0] && !main.kinder[0].hidden };
}
test('Rechnung aus der Akte: Leiste bleibt im Zielbereich, ein Klick öffnet dieselbe Akte', async () => {
  const a = aufbau();
  await a.r.fuehreAus('p1', 'TEST Muster', () => a.wechsle('rechnungen'));
  assert.ok(a.sichtbar()); assert.equal(a.main.kinder[0].firstElementChild.textContent, '‹ Zurück zur Akte: TEST Muster');
  await a.r.zurueck();
  assert.equal(a.aktiv(), 'kunden'); assert.deepEqual(a.geoeffnet, ['p1']); assert.ok(!a.sichtbar());
});
test('Maske ohne Bereichswechsel (Termin): zurück ohne Wechsel', async () => {
  const a = aufbau(); await a.r.fuehreAus('p2', '', () => {}); assert.ok(a.sichtbar());
  await a.r.zurueck(); assert.deepEqual(a.geoeffnet, ['p2']);
});
test('Dritter Bereich: Leiste und gemerkter Patient sind weg', async () => {
  const a = aufbau(); await a.r.fuehreAus('p1', 'x', () => a.wechsle('rechnungen'));
  await a.wechsle('calendar'); assert.ok(!a.sichtbar()); await a.r.zurueck(); assert.deepEqual(a.geoeffnet, []);
});
test('Ungespeichertes behalten: Akte öffnet nicht, Leiste bleibt', async () => {
  const a = aufbau({ ablehnen: true }); await a.r.fuehreAus('p1', 'x', () => a.wechsle('rechnungen'));
  await a.r.zurueck(); assert.equal(a.aktiv(), 'rechnungen'); assert.deepEqual(a.geoeffnet, []); assert.ok(a.sichtbar());
});
test('Fehler beim Öffnen: Leiste bleibt als Rückweg', async () => {
  const a = aufbau(); await assert.rejects(a.r.fuehreAus('p1', 'x', async () => { throw new Error('x'); })); assert.ok(a.sichtbar());
});
