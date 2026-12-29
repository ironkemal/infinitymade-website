// @ts-check
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GERAETE_VORSCHLAEGE, geraeteListe, geraeteDesStandorts, hatGeraet, raeumeMitGeraet, geraeteKurz, raumFenster, geraetBelegung, geraetHinweis,
} from './geraete-plan.js';
import { raumDetails } from './raum-details.js';

const raeume = [
  { id: 'r1', name: 'Raum 1', business_id: 'b1', ausstattung: ['Ultraschall', 'Schlingentisch'] },
  { id: 'r2', name: 'Raum 2', business_id: 'b1', ausstattung: ['ultraschall ', 'Äther', 'Fango / Wärme'] },
  { id: 'r3', name: 'Raum 3', business_id: 'b1', ausstattung: [] },
  { id: 'r4', name: 'Alt', business_id: 'b1', aktiv: false, ausstattung: ['Laser'] },
  { id: 'r5', name: 'Anderer Standort', business_id: 'b2', ausstattung: ['Kältetherapie'] },
];
const um = (/** @type {string} */ zeit) => new Date(`2026-11-02T${zeit}:00`).getTime();
const termin = (/** @type {string} */ raum, /** @type {string} */ von, /** @type {string} */ bis, extra = {}) => ({
  id: `${raum}-${von}`, room_id: raum, status: 'confirmed', start_time: new Date(um(von)).toISOString(), end_time: new Date(um(bis)).toISOString(), ...extra,
});
const alsText = (/** @type {{ start: number, ende: number }[]} */ fenster) => fenster.map(f => [f.start, f.ende].map(z => new Date(z).toTimeString().slice(0, 5)).join('-'));

test('Geräteliste: jede Schreibweise einmal, deutsch sortiert, Räume ohne Ausstattung stören nicht', () => {
  assert.deepEqual(geraeteListe(raeume.slice(0, 3)), ['Äther', 'Fango / Wärme', 'Schlingentisch', 'Ultraschall']);
  assert.deepEqual(geraeteListe([{ id: 'x', name: 'x' }, { id: 'y', name: 'y', ausstattung: null }]), []);
  assert.deepEqual(geraeteListe(undefined), []);
});

test('Geräte des Standorts: ohne inaktive Räume und ohne andere Standorte', () => {
  assert.deepEqual(geraeteDesStandorts(raeume, 'b1'), ['Äther', 'Fango / Wärme', 'Schlingentisch', 'Ultraschall']);
  assert.deepEqual(geraeteDesStandorts(raeume, 'b2'), ['Kältetherapie']);
});

test('Filter: Schreibweise egal, Teilwort reicht nicht, ohne Gerät alle Räume', () => {
  assert.deepEqual(raeumeMitGeraet(raeume, 'ULTRASCHALL').map(r => r.id), ['r1', 'r2']);
  assert.equal(hatGeraet(raeume[0], 'Ultra'), false);
  assert.equal(raeumeMitGeraet(raeume, '').length, raeume.length);
  assert.deepEqual(raeumeMitGeraet(raeume, 'Gibt es nicht'), []);
});

test('Kurzform nennt höchstens zwei Geräte und zählt den Rest', () => {
  assert.equal(geraeteKurz(raeume[0]), 'Schlingentisch, Ultraschall');
  assert.equal(geraeteKurz(raeume[1]), 'Äther, Fango / Wärme +1');
  assert.equal(geraeteKurz(raeume[2]), '');
});

test('Zeitfenster: Überlappung verschmilzt, Rand wird abgeschnitten, Absage und Nichterscheinen belegen nicht', () => {
  const termine = [
    termin('r1', '07:30', '08:30'), termin('r1', '10:00', '11:00'), termin('r1', '10:30', '11:30'),
    termin('r1', '14:00', '15:00', { status: 'cancelled' }), termin('r1', '15:00', '16:00', { status: 'no_show' }),
    termin('r1', '16:00', '17:00', { group_parent_id: 'g' }), termin('r2', '09:00', '09:30'),
  ];
  const f = raumFenster(raeume[0], termine, um('08:00'), um('18:00'));
  assert.deepEqual(alsText(f.belegt), ['08:00-08:30', '10:00-11:30']);
  assert.deepEqual(alsText(f.frei), ['08:30-10:00', '11:30-18:00']);
});

test('Zeitfenster: zu kurze Lücke zählt nicht als frei, leerer Zeitraum ergibt nichts', () => {
  const f = raumFenster(raeume[0], [termin('r1', '08:00', '09:00'), termin('r1', '09:05', '10:00')], um('08:00'), um('10:00'));
  assert.deepEqual(f.frei, []);
  assert.deepEqual(raumFenster(raeume[0], [], um('10:00'), um('10:00')).frei, []);
});

test('Hinweis: freie Zeiten je Raum, sonst klare Meldung', () => {
  const termine = [termin('r1', '08:00', '18:00'), termin('r2', '09:00', '10:00')];
  assert.equal(geraetHinweis('Ultraschall', geraetBelegung(raeume, 'Ultraschall', termine, um('08:00'), um('18:00'))),
    'Frei laut Kalender: Raum 1 belegt · Raum 2 08:00–09:00, 10:00–18:00');
  assert.equal(geraetHinweis('Schlingentisch', geraetBelegung(raeume, 'Schlingentisch', termine, um('08:00'), um('18:00'))),
    'Kein Raum mit „Schlingentisch“ ist im angezeigten Zeitraum frei.');
  assert.equal(geraetHinweis('Laser X', geraetBelegung(raeume, 'Laser X', termine, um('08:00'), um('18:00'))), 'Kein Raum mit „Laser X“ vorhanden.');
});

test('Vorschläge erfüllen die Regeln der Raumausstattung', () => {
  assert.deepEqual(raumDetails('', [...GERAETE_VORSCHLAEGE]).ausstattung, [...GERAETE_VORSCHLAEGE]);
  assert.equal(geraeteListe([{ id: 'v', name: 'v', ausstattung: [...GERAETE_VORSCHLAEGE] }]).length, GERAETE_VORSCHLAEGE.length);
});
