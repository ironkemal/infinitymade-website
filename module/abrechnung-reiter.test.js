import test from 'node:test';
import assert from 'node:assert/strict';
import { planeAbrechnung, wege } from './abrechnung-reiter.js';
import { NAV_REGISTRY } from '../nav-registry.js';

const fuer = (profil, rolle, ohne = []) => NAV_REGISTRY[profil].filter((e) => e.roles.includes(rolle) && !ohne.includes(e.id));
const ids = (l) => l.map((e) => e.id);

test('Inhaber: fünf Reiter in Reihenfolge des Geldwegs, in der Gruppe bleibt nichts übrig', () => {
  for (const profil of ['podologie', 'physiotherapy', 'praxis']) {
    const { rest, reiter } = planeAbrechnung(fuer(profil, 'owner'));
    assert.deepEqual(ids(reiter), ['abrechnung', 'rechnungen', 'mahnwesen', 'belegliste', 'statistik'], profil);
    assert.deepEqual(rest.filter((e) => e.group === 'abrechnung'), [], profil);
    assert.equal(rest.length + reiter.length, fuer(profil, 'owner').length, `${profil}: kein Eintrag verloren`);
    assert.equal(rest.find((e) => e.id === 'verordnungen').group, 'patienten');
    assert.equal(rest[rest.findIndex((e) => e.id === 'kunden') + 1].id, 'verordnungen', `${profil}: direkt hinter Patienten`);
  }
});
test('Ohne §302-Tarif: kein Reiter und kein Weg „Krankenkasse“', () => {
  const sichtbar = fuer('physiotherapy', 'owner', ['abrechnung']);
  assert.ok(!ids(planeAbrechnung(sichtbar).reiter).includes('abrechnung'));
  const w = wege((id) => ids(sichtbar).includes(id));
  assert.deepEqual(w.kasse, []); assert.equal(w.patient.length, 3);
});
test('Angestellte und Praxen mit nur einem Geldbereich behalten das bisherige Menü', () => {
  for (const [profil, rolle] of [['physiotherapy', 'employee'], ['podologie', 'employee'], ['default', 'owner']]) {
    const sichtbar = fuer(profil, rolle); const { rest, reiter } = planeAbrechnung(sichtbar);
    assert.deepEqual(reiter, []); assert.equal(rest, sichtbar);
  }
});
test('Einträge außerhalb der Gruppe (kurzes Menü „Weitere“) werden nicht gebündelt', () => {
  const sichtbar = fuer('physiotherapy', 'owner').map((e) => ({ ...e, group: 'weitere' }));
  assert.deepEqual(planeAbrechnung(sichtbar).reiter, []);
});
test('Übersicht nennt nur erlaubte Ziele; Behandeln führt in der Podologie zu „Behandlungen“, sonst zu „Verordnungen“', () => {
  for (const [profil, ziel] of [['podologie', 'podologie-billing'], ['physiotherapy', 'verordnungen']]) {
    const erlaubt = ids(fuer(profil, 'owner')); const w = wege((id) => erlaubt.includes(id));
    assert.equal(w.kasse[0][2], ziel);
    for (const [, , z] of [...w.kasse, ...w.patient, ...w.nachschlagen]) assert.ok(erlaubt.includes(z), z);
  }
  const w = wege((id) => ['abrechnung', 'rechnungen'].includes(id));
  assert.deepEqual(w.patient.map((s) => s[2]), ['rechnungen', 'rechnungen']); assert.deepEqual(w.nachschlagen, []);
});
