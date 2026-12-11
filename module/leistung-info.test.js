// leistung-info.js: Kurzinfo/Details/Suche der öffentlichen Leistungsauswahl (Melih 10.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leistungInfo, leistungenFiltern, normalisiere, ALLGEMEIN_HINWEIS } from './leistung-info.js';

test('Fachname bekommt einen allgemeinen Satz mit Hinweis', () => {
  const i = leistungInfo({ name: 'KG-ZNS PNF Einzel' });
  assert.match(i.kurz, /PNF/);
  assert.equal(i.hinweis, ALLGEMEIN_HINWEIS);
  assert.ok(i.details.length > 0);
});

test('spezielle Regel schlägt allgemeine (Bobath vor Krankengymnastik, Lymph-Verband vor Lymphdrainage)', () => {
  assert.match(leistungInfo({ name: 'KG-ZNS Bobath Erwachsene Einzel' }).kurz, /Bobath/);
  assert.match(leistungInfo({ name: 'Kompressionsbandagierung' }).kurz, /Kompressionsverband/);
  assert.match(leistungInfo({ name: 'Wärmetherapie Heißluft' }).kurz, /Wärmelampe/);
  assert.match(leistungInfo({ name: 'Podologische Komplexbehandlung (beide Füße)' }).kurz, /beider Füße/);
  assert.match(leistungInfo({ name: 'Erstbefundung klein (Nagelspange)' }).kurz, /Erste Untersuchung/);
});

test('Abrechnungspositionen und unbekannte Namen bekommen keinen Text', () => {
  for (const name of ['Aufschlag für besonderen Aufwand', 'Therapiebericht UI 2', 'Hausbesuchszuschlag (Pos. 18510)', 'tessssss', '', null]) {
    assert.equal(leistungInfo({ name }), null, String(name));
  }
});

test('„Eis“ nur als Wort: Kreis oder heiß lösen keine Kältetherapie aus', () => {
  assert.equal(leistungInfo({ name: 'Kreislauftraining' }), null);
  assert.match(leistungInfo({ name: 'Heiße Rolle' }).kurz, /Handtuch/);
});

test('eigene Beschreibung der Praxis hat Vorrang, ohne allgemeinen Hinweis', () => {
  const kurz = leistungInfo({ name: 'Manuelle Lymphdrainage', description: 'Nach Vodder, 45 Minuten.' });
  assert.deepEqual(kurz, { kurz: 'Nach Vodder, 45 Minuten.', details: [], hinweis: null, such: '' });
  const lang = leistungInfo({ name: 'X', description: 'Wort '.repeat(40).trim() });
  assert.ok(lang.kurz.endsWith('…') && lang.kurz.length <= 112);
  assert.equal(lang.details.length, 1);
});

test('Texte versprechen keine Heilung', () => {
  const namen = ['Krankengymnastik', 'Manuelle Therapie', 'Elektrotherapie', 'Lymphdrainage', 'Nagelspangenbehandlung',
    'Podologische Behandlung (klein)', 'Schmerztherapie', 'Warmpackung (Fango)', 'Ultraschall', 'Traktion'];
  for (const name of namen) {
    const i = leistungInfo({ name });
    const text = [i.kurz, ...i.details].join(' ');
    assert.doesNotMatch(text, /heilt|garantiert|beseitigt|schmerzfrei|sofort|wirksam|jederzeit|Sie bekommen/i, name);
  }
});

test('Suche: Umlaute, Groß/Klein, Suchwörter und mehrere Wörter', () => {
  const liste = [{ name: 'Manuelle Lymphdrainage' }, { name: 'Warmpackung (Fango)' }, { name: 'Krankengymnastik Einzel' }, { name: 'Nagelspangenbehandlung' }];
  assert.deepEqual(leistungenFiltern(liste, 'lymph').map((l) => l.name), ['Manuelle Lymphdrainage']);
  assert.deepEqual(leistungenFiltern(liste, 'WÄRME').map((l) => l.name), ['Warmpackung (Fango)']);
  assert.deepEqual(leistungenFiltern(liste, 'waerme').map((l) => l.name), ['Warmpackung (Fango)']);
  assert.deepEqual(leistungenFiltern(liste, 'eingewachsener nagel').map((l) => l.name), ['Nagelspangenbehandlung']);
  assert.deepEqual(leistungenFiltern(liste, 'physiotherapie').map((l) => l.name), ['Krankengymnastik Einzel']);
  assert.equal(leistungenFiltern(liste, '  ').length, 4);
  assert.equal(leistungenFiltern(liste, 'zahnarzt').length, 0);
});

test('normalisiere', () => {
  assert.equal(normalisiere('  Heiße  Rolle '), 'heisse rolle');
  assert.equal(normalisiere('Fußbehandlung É'), 'fussbehandlung e');
});

test('keine Fehltreffer: zusammengesetzte Namen bekommen keinen fremden Text (legal-de 10.12.2026)', () => {
  for (const name of ['Ernährungsberatung', 'Hilfsmittelberatung', 'Wärmekissen Verkauf', 'Kreislauftraining', 'Gutschein']) {
    assert.equal(leistungInfo({ name }), null, name);
  }
  assert.match(leistungInfo({ name: 'Beratung' }).kurz, /Erstes Gespräch/);
  assert.match(leistungInfo({ name: 'Wärmetherapie' }).kurz, /Wärmeanwendung/);
});

test('Hinweis nennt: keine medizinische Beratung', () => {
  assert.match(ALLGEMEIN_HINWEIS, /keine medizinische Beratung/);
});

test('Gruppen: ab 10 Leistungen, Reihenfolge fest, Massage vor Fuß, sonst null (11.12.2026)', async () => {
  const { leistungenGruppieren, leistungGruppe, GRUPPEN_AB } = await import('./leistung-info.js');
  const n = (/** @type {string} */ name) => ({ name });
  assert.equal(leistungGruppe(n('Fußreflexzonenmassage')), 'Massage und Lymphdrainage');
  assert.equal(leistungGruppe(n('Podologische Komplexbehandlung (beide Füße)')), 'Fußbehandlung');
  assert.equal(leistungGruppe(n('KG-ZNS PNF Einzel')), 'Krankengymnastik');
  assert.equal(leistungGruppe(n('Gutschein')), 'Weitere Leistungen');
  const liste = ['Warmpackung (Fango)', 'Krankengymnastik Einzel', 'Hausbesuch', 'Manuelle Lymphdrainage 45 min', 'Elektrotherapie',
    'Manuelle Therapie', 'KG-Gerät', 'Heiße Rolle', 'Massage Einzel', 'Vojta'].map(n);
  assert.equal(liste.length, GRUPPEN_AB);
  const g = leistungenGruppieren(liste);
  assert.deepEqual(g?.map((x) => x.titel), ['Krankengymnastik', 'Manuelle Therapie', 'Massage und Lymphdrainage', 'Wärme und Kälte', 'Strom, Ultraschall und Geräte', 'Weitere Leistungen']);
  assert.deepEqual(g?.[0].leistungen.map((x) => x.name), ['Krankengymnastik Einzel', 'KG-Gerät', 'Vojta'], 'Reihenfolge innerhalb bleibt');
  assert.equal(g?.flatMap((x) => x.leistungen).length, liste.length, 'nichts geht verloren');
  assert.equal(leistungenGruppieren(liste.slice(0, 9)), null, 'unter 10: flach');
  assert.equal(leistungenGruppieren(Array.from({ length: 12 }, (_, i) => n(`Nagelbearbeitung ${i}`))), null, 'nur eine Gruppe: flach');
});
