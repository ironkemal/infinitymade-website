import test from 'node:test';
import assert from 'node:assert/strict';
import { dauernVon, passt, zeilenVon } from './leistungen-ansicht.js';

const KATALOG = [{ code: '78010', kuerzel: 'klein', title: 'Behandlung klein', price: 36.1 }, { code: '78020', kuerzel: 'groß', title: 'Behandlung groß', price: 51.92 }];

test('Leistungen: keine Position geht verloren, auch fehlende und fremde GKV-Nummern stehen da', () => {
  const { eigene, gkv } = zeilenVon([
    { id: '1', title: 'Fußpflege', price: 30, duration_minutes: 30 },
    { id: '2', title: 'Behandlung klein', gkv_position_nr: '78010' },
    { id: '3', title: 'Bericht', gkv_position_nr: 'X1906' },
    { id: '4', title: 'Blocker', is_internal: true },
  ], KATALOG);
  assert.deepEqual(eigene.map((z) => z.id), ['4', '1']);
  assert.deepEqual(gkv.map((z) => z.id), ['katalog:78020', '2', '3']);
});

test('Leistungen: Dauer und Preis aus price_config, sonst Altbestand', () => {
  assert.deepEqual(dauernVon({ price_config: { durations: { 60: { active: true, price: 80 }, 30: { active: true, price: 45 }, 20: { active: false, price: 1 } } } }), [{ min: 30, preis: 45 }, { min: 60, preis: 80 }]);
  assert.deepEqual(dauernVon({ price_config: { durations: {} }, duration_minutes: 30 }), []);
  assert.deepEqual(dauernVon({ duration_minutes: 20, price: '12' }), [{ min: 20, preis: '12' }]);
});

test('Leistungen: Suche findet Name, Kürzel, Position und Abrechnungsart', () => {
  const { eigene, gkv } = zeilenVon([{ id: '1', title: 'Fußpflege', code: 'FP', kostentraeger_typ: 'selbstzahler' }], KATALOG);
  for (const q of ['fuß', 'fp', 'selbst']) assert.equal(passt(eigene[0], q), true, q);
  assert.equal(passt(gkv[0], '78020'), true);
  assert.equal(passt(eigene[0], 'gkv'), false);
});
