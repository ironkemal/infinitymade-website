import test from 'node:test';
import assert from 'node:assert/strict';
import { PHYSIO_PREISFENSTER } from '../api-backend/billing/codes/physio_positions.js';
import { gkvPhysioPreis, gkvPhysioPreiseAm, GKV_PHYSIO_PREISE_HEUTE, GKV_PHYSIO_STAFFEL } from './physio-gkv-preise.js';

test('Staffel deckt jedes Fenster der Abrechnungsdatei, Preise identisch', () => {
  for (const [code, staffel] of Object.entries(GKV_PHYSIO_STAFFEL)) {
    assert.deepEqual(Object.keys(staffel).sort(), PHYSIO_PREISFENSTER.map(f => f.gueltig_ab), code);
    for (const f of PHYSIO_PREISFENSTER) {
      assert.equal(staffel[f.gueltig_ab], f.positionen.find(p => p.x === code)?.preis, `${code} @ ${f.gueltig_ab}`);
    }
  }
  assert.ok(Object.keys(GKV_PHYSIO_STAFFEL).length >= 55);
});

test('Stichtag 31.12./01.01. wählt das richtige Fenster', () => {
  assert.equal(gkvPhysioPreis('X0501', '2026-12-31'), 29.63);
  assert.equal(gkvPhysioPreis('X0501', '2027-01-01'), 30.47);
  assert.equal(gkvPhysioPreiseAm('2027-06-01').X0702, 91.46);
  assert.equal(gkvPhysioPreis('X0000', '2027-01-01'), undefined);
});

test('Proxy liefert den heute gültigen Preis', () => {
  const heute = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  assert.equal(GKV_PHYSIO_PREISE_HEUTE.X0501, gkvPhysioPreis('X0501', heute));
  assert.equal(GKV_PHYSIO_PREISE_HEUTE?.['X9999'], undefined);
});
