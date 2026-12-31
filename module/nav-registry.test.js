/**
 * Tests fuer die Sidebar-Registry.
 *
 * Warum diese Datei in `module/` liegt, obwohl `nav-registry.js` in der Wurzel
 * steht: `npm test` sucht nach `module/ * * / *.test.js`. Die Registry selbst
 * bleibt, wo sie ist — vier Dateien importieren sie von dort: `dashboard.js`,
 * `admin.js`, `module/fussbefund.js` und `komponenten.html`. (`kalender.js`
 * gehoert NICHT dazu, auch wenn der Name es nahelegt.)
 *
 * Warum es sie ueberhaupt gibt: „Leistungen" wurde am 25.08.2026 von der
 * Gruppe `team` nach `abrechnung` verschoben (Meeting 30.08.2026,
 * „Menuestruktur und Leistungsverwaltung entwirren"). Das ist eine Aenderung,
 * die man in vier Profilen einzeln nachziehen muss — genau die Sorte, bei der
 * eines vergessen wird. Ein Bildschirmfoto beweist es einmal, dieser Test
 * jedes Mal.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { NAV_REGISTRY, SECTOR_ALIASES, resolveSector } from '../nav-registry.js';
import * as registry from '../nav-registry.js';

const PROFILE = ['default', 'physiotherapy', 'podologie', 'praxis'];

const eintrag = (profil, id) => NAV_REGISTRY[profil].find(e => e.id === id);

test('es gibt genau vier Profile', () => {
  assert.deepEqual(Object.keys(NAV_REGISTRY).sort(), [...PROFILE].sort());
});

test('Leistungen steht in JEDEM Profil unter abrechnung', () => {
  for (const profil of PROFILE) {
    const e = eintrag(profil, 'services');
    assert.ok(e, `${profil}: Eintrag "services" fehlt ganz`);
    assert.equal(e.group, 'abrechnung', `${profil}: Leistungen steht unter "${e.group}"`);
  }
});

test('Leistungen steht in keinem Profil mehr unter team', () => {
  for (const profil of PROFILE) {
    assert.notEqual(eintrag(profil, 'services').group, 'team', profil);
  }
});

test('der Umzug hat die Rechte nicht angefasst', () => {
  // Sichtbarkeit haengt an `roles` und `module_visibility`, nie an `group`
  // (dashboard.js, renderSidebar). Aendert jemand hier die Rollen mit, faellt
  // es auf.
  for (const profil of PROFILE) {
    assert.deepEqual(eintrag(profil, 'services').roles, ['owner', 'employee'], profil);
  }
});

test('nur die §302-Abrechnung traegt die id "abrechnung"', () => {
  // Wichtig, weil dashboard.js die Plan-Sperre an `item.id === 'abrechnung'`
  // haengt. Bekaeme "Leistungen" jemals diese id, waere es fuer jede Praxis
  // ohne §302-Zugang unsichtbar.
  //
  // Frueher stand hier `notEqual(eintrag(p,'services').id, eintrag(p,'abrechnung').id)`.
  // Das war tautologisch: beide Seiten wurden UEBER die id gesucht, verglichen
  // wurde also immer 'services' mit 'abrechnung'. Der Test konnte gar nicht
  // fehlschlagen. Jetzt wird die Menge geprueft, nicht die Suche.
  for (const profil of ['physiotherapy', 'praxis']) {
    const traeger = NAV_REGISTRY[profil].filter(e => e.id === 'abrechnung');
    assert.equal(traeger.length, 1, `${profil}: genau ein Eintrag mit id "abrechnung"`);
    assert.equal(traeger[0].label, '§302-Abrechnung', `${profil}: und das ist nicht die Leistungsliste`);
  }
});

test('Team und Verfuegbarkeit bleiben unter team', () => {
  // Gegenprobe: es sollte nur "Leistungen" umgezogen sein, nicht die Gruppe.
  for (const profil of PROFILE) {
    assert.equal(eintrag(profil, 'team').group, 'team', profil);
    assert.equal(eintrag(profil, 'hours').group, 'team', profil);
  }
});

test('Logopaedie und Ergotherapie erben von physiotherapy', () => {
  // Vier Profile decken sechs Fachbereiche ab — deshalb reichen vier.
  assert.equal(SECTOR_ALIASES.logopaedie, 'physiotherapy');
  assert.equal(SECTOR_ALIASES.ergotherapie, 'physiotherapy');
  assert.equal(resolveSector('logopaedie'), 'physiotherapy');
  assert.equal(resolveSector('ergotherapie'), 'physiotherapy');
  assert.equal(resolveSector('irgendwas'), 'default');
});

test('jeder Eintrag traegt eine Gruppe, die es auch gibt', () => {
  // Ein Tippfehler in `group` laesst den Eintrag lautlos aus der Sidebar
  // verschwinden — renderSidebar zeichnet nur bekannte Gruppen.
  const GRUPPEN = ['uebersicht', 'termine', 'patienten', 'rezepte', 'abrechnung', 'team', 'einstellungen'];
  for (const profil of PROFILE) {
    for (const e of NAV_REGISTRY[profil]) {
      assert.ok(GRUPPEN.includes(e.group), `${profil}/${e.id}: unbekannte Gruppe "${e.group}"`);
    }
  }
});

test('Überblick steht oben, Vorlagen, KIM und Einstellungen stehen unten in dieser Reihenfolge', () => {
  for (const profil of PROFILE) {
    const direkt = NAV_REGISTRY[profil].filter(e => e.sidebarPosition).map(e => [e.id, e.sidebarPosition]);
    assert.deepEqual(direkt, [['overview', 'top'], ['vorlagen', 'bottom'], ['kim', 'bottom'], ['settings', 'bottom']], profil);
    assert.deepEqual(eintrag(profil, 'kim').roles, ['owner', 'employee'], profil);
  }
});

test('REGISTRY_VERSION ist weg und kommt nicht zurueck', () => {
  // Sie wurde bei jeder Aenderung hochgezaehlt und von niemandem gelesen.
  // Cache-Busting laeuft ueber `?v=` im Import-Pfad — eine Konstante IN der
  // Datei kann das strukturell nicht leisten. Siehe Kopf von nav-registry.js.
  assert.equal(registry.REGISTRY_VERSION, undefined);
});

test('Podologie-Menue: Fahrtenbuch da, Demo-Modus verfuegbar fuer owner/employee (Demo K16), nichts geloescht', () => {
  const podo = NAV_REGISTRY.podologie;
  const fahrten = podo.find(e => e.id === 'fahrtenbuch');
  assert.ok(fahrten, 'Fahrtenbuch fehlt im Podologie-Menue');
  assert.deepEqual(fahrten.roles, ['owner', 'employee']);
  // Demo K16: Alle Fachbereiche duerfen Demo-Modus nutzen (default roles owner/employee).
  assert.deepEqual(eintrag('podologie', 'beispielmodus').roles, ['owner', 'employee']);
  // Die anderen Fachbereiche behalten ihn ebenfalls.
  assert.deepEqual(eintrag('physiotherapy', 'beispielmodus').roles, ['owner', 'employee']);
  assert.deepEqual(eintrag('praxis', 'beispielmodus').roles, ['owner', 'employee']);
  // Jedes Modul, das es vor der Umstellung gab, gibt es noch (ids sind der module_visibility-Schluessel).
  // Ausnahme: `ueberblick` wurde am 29.11.2026 in `overview` (Label „Überblick“) integriert.
  const VOR_UMSTELLUNG = ['overview', 'calendar', 'anfragen', 'warteliste', 'kunden', 'anamnese', 'notizen',
    'services', 'hours', 'team', 'verordnungen', 'podologie-billing', 'abrechnung', 'rechnungen', 'fussstatus', 'belegliste',
    'mahnwesen', 'statistik', 'b2b', 'b2c', 'beispielmodus', 'feedback', 'vorlagen', 'settings'];
  for (const id of VOR_UMSTELLUNG) assert.ok(eintrag('podologie', id), `podologie/${id} fehlt`);
  for (const profil of PROFILE) {
    assert.equal(eintrag(profil, 'overview')?.label, 'Überblick', `${profil}: overview Label muss Überblick sein`);
    assert.equal(eintrag(profil, 'ueberblick'), undefined, `${profil}: kein doppelter ueberblick-Eintrag`);
  }
});

test('Podologie-Menue: Verteilung nach Arbeitsablauf', () => {
  const gruppe = (id) => eintrag('podologie', id).group;
  assert.equal(gruppe('overview'), 'uebersicht');
  for (const id of ['calendar', 'anfragen', 'warteliste']) assert.equal(gruppe(id), 'termine', id);
  for (const id of ['kunden', 'anamnese', 'notizen', 'verordnungen', 'fussstatus', 'b2c']) assert.equal(gruppe(id), 'patienten', id);
  for (const id of ['podologie-billing', 'abrechnung', 'rechnungen', 'belegliste', 'mahnwesen', 'statistik', 'services']) assert.equal(gruppe(id), 'abrechnung', id);
  for (const id of ['hours', 'team', 'fahrtenbuch', 'b2b']) assert.equal(gruppe(id), 'team', id);
  for (const id of ['vorlagen', 'settings', 'feedback']) assert.equal(gruppe(id), 'einstellungen', id);
});

test('Demo-Modus: Rollen konsistent ueber alle Sektoren und Aliase hinweg', () => {
  for (const sector of ['default', 'physiotherapy', 'podologie', 'praxis']) {
    const item = eintrag(sector, 'beispielmodus');
    if (item) {
      assert.deepEqual(item.roles, ['owner', 'employee'], `${sector}: beispielmodus roles`);
    }
  }
  // Aliases erben ebenfalls physiotherapy mit beispielmodus
  for (const alias of ['logopaedie', 'ergotherapie']) {
    const targetSector = resolveSector(alias);
    const item = eintrag(targetSector, 'beispielmodus');
    assert.deepEqual(item.roles, ['owner', 'employee'], `${alias} -> ${targetSector}: beispielmodus roles`);
  }
});
