import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NAV_REGISTRY } from '../nav-registry.js';
import { menueFuerPerson, GRUPPE_WEITERE } from './menue-mitarbeiter.js';

const sichtbar = (profil) => NAV_REGISTRY[profil].filter((e) => e.roles.includes('employee'));
const direkt = (liste) => liste.filter((e) => e.sidebarPosition === 'top').map((e) => e.id);
const behandelnd = { rolle: 'employee', rechte: { anamnese: true } };

test('Behandelnde: Tagesgeschäft direkt, Rest unter „Weitere“, Einstellungen unten', () => {
  const m = menueFuerPerson(sichtbar('physiotherapy'), behandelnd);
  assert.deepEqual(direkt(m), ['overview', 'calendar', 'warteliste', 'kunden', 'verordnungen', 'fahrtenbuch']);
  assert.ok(m.filter((e) => !e.sidebarPosition).every((e) => e.group === GRUPPE_WEITERE.id));
  assert.equal(m.find((e) => e.id === 'settings').sidebarPosition, 'bottom');
});

test('Podologie: Fußbefund steht direkt', () => {
  assert.ok(direkt(menueFuerPerson(sichtbar('podologie'), behandelnd)).includes('fussstatus'));
});

test('kein Eintrag geht verloren oder kommt dazu', () => {
  for (const profil of Object.keys(NAV_REGISTRY)) {
    const vorher = sichtbar(profil);
    const nachher = menueFuerPerson(vorher, behandelnd);
    assert.deepEqual(nachher.map((e) => e.id).sort(), vorher.map((e) => e.id).sort(), profil);
  }
});

test('was die Rechte ausblenden, bleibt ausgeblendet', () => {
  const ohne = sichtbar('physiotherapy').filter((e) => e.id !== 'fahrtenbuch');
  assert.ok(!menueFuerPerson(ohne, behandelnd).some((e) => e.id === 'fahrtenbuch'));
});

test('Inhaber und Empfang behalten ihr Menü unverändert', () => {
  const liste = sichtbar('physiotherapy');
  assert.equal(menueFuerPerson(liste, { rolle: 'owner', rechte: null }), liste);
  assert.equal(menueFuerPerson(liste, { rolle: 'employee', rechte: { b2c: true, calendar: true } }), liste);
  assert.equal(menueFuerPerson(liste, { rolle: 'employee', rechte: {} }), liste);
});

test('die Registry selbst wird nicht verändert', () => {
  const vorher = JSON.stringify(NAV_REGISTRY);
  menueFuerPerson(sichtbar('podologie'), behandelnd);
  assert.equal(JSON.stringify(NAV_REGISTRY), vorher);
});
