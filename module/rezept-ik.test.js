import test from 'node:test';
import assert from 'node:assert/strict';
import { ikAbweichung, ikVorbelegen, merkeIkVomPapier, praxisIk } from './rezept-ik.js';

const db = (tabellen) => ({ from: (t) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => tabellen[t] ?? { data: null, error: null } }) }) }) });
const ctx = (ownerId, profil) => ({ getOwnerId: () => ownerId, getProfile: () => profil });

test('Reihenfolge wie in der Kassendatei: Zertifikat vor Profil', async () => {
  const beide = db({ terapeut_zertifikat: { data: { ik_nummer: '590000001' } } });
  assert.equal(await praxisIk(beide, ctx('o1', { id: 'o1', ik_number: '590000002' })), '590000001');
  assert.equal(await praxisIk(db({}), ctx('o2', { id: 'o2', ik_number: '590000002' })), '590000002');
});

test('Mitarbeitende bekommen die IK der Praxis; nicht feststellbar ist nicht „fehlt“', async () => {
  const c = ctx('o3', { id: 'm1', ik_number: '' });
  assert.equal(await praxisIk(db({ profiles: { data: { ik_number: '590000003' } } }), c), '590000003');
  assert.equal(await praxisIk(db({}), c), null);
  assert.equal(await praxisIk(db({}), ctx('o4', { id: 'o4' })), '');
});

test('Feld: füllt leer, lässt Handeingabe stehen, sagt wo die IK fehlt', async () => {
  const el = {}; let nach = null;
  const feld = { value: '', dataset: {}, after: (x) => { nach = x; el.rzIkHinweis = x; } };
  el.rzIkLE = feld;
  globalThis.document = { getElementById: (id) => el[id] || null, createElement: () => ({ style: {}, setAttribute() {} }) };
  await ikVorbelegen(db({}), ctx('o5', { id: 'o5' }));
  assert.equal(feld.value, ''); assert.match(nach.textContent, /Einstellungen › Krankenkasse/);
  await ikVorbelegen(db({}), ctx('o5', { id: 'o5', ik_number: '590000005' }));
  assert.equal(feld.value, '590000005'); assert.match(nach.textContent, /Aus Ihren Einstellungen/);
  merkeIkVomPapier('590000009');
  assert.equal(feld.value, '590000005'); assert.match(nach.textContent, /andere IK.*590000009.*590000005/);
  const lauf = ikVorbelegen(db({}), ctx('o5', { id: 'o5', ik_number: '590000005' }));   // nächste Verordnung
  await lauf; assert.doesNotMatch(nach.textContent, /590000009/);
  feld.value = '111111111'; delete feld.dataset.auto;
  await ikVorbelegen(db({}), ctx('o5', { id: 'o5', ik_number: '590000005' }));
  assert.equal(feld.value, '111111111');
});

test('Andere IK auf dem Papier: Warnung, die eigene bleibt', () => {
  assert.match(ikAbweichung('590000009', '590 000 001'), /590000009.*590000001/);
  assert.equal(ikAbweichung('590000001', '590000001'), ''); assert.equal(ikAbweichung('', '590000001'), '');
});
