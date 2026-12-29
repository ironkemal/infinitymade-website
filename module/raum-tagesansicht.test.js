import test from 'node:test';
import assert from 'node:assert/strict';
import { spurenVerteilen, spaltenModell, blockGeometrie, OHNE_RAUM_ID, RAUM_TAGES_SELECT, modellMitGeraet, freiZeitraum } from './raum-tagesansicht.js';

const t = (id, room, von, bis, extra = {}) => ({
  id, room_id: room, status: 'confirmed', customer_name: `Patient ${id}`,
  start_time: `2026-11-02T${von}:00`, end_time: `2026-11-02T${bis}:00`, ...extra,
});

test('Spuren: hintereinander bleibt eine Spur', () => {
  const e = spurenVerteilen([t('a', 'r', '09:00', '09:30'), t('b', 'r', '09:30', '10:00')]);
  assert.deepEqual(e.map(x => [x.spur, x.spuren]), [[0, 1], [0, 1]]);
});

test('Spuren: Überschneidung ergibt zwei Spuren für beide', () => {
  const e = spurenVerteilen([t('a', 'r', '09:00', '10:00'), t('b', 'r', '09:30', '10:30')]);
  assert.deepEqual(e.map(x => [x.termin.id, x.spur, x.spuren, x.gleichzeitig]), [['a', 0, 2, 2], ['b', 1, 2, 2]]);
});

test('Spuren: spätere Gruppe fängt wieder bei einer Spur an', () => {
  const e = spurenVerteilen([t('a', 'r', '09:00', '10:00'), t('b', 'r', '09:30', '10:30'), t('c', 'r', '11:00', '11:30')]);
  assert.deepEqual(e.map(x => x.spuren), [2, 2, 1]);
});

test('Spaltenmodell: eine Spalte je Raum in Reihenfolge, Termine nach room_id', () => {
  const raeume = [{ id: 'r1', name: 'Raum 1', plaetze: 1 }, { id: 'r2', name: 'Wärme', plaetze: 2 }];
  const m = spaltenModell(raeume, [t('a', 'r1', '09:00', '09:30'), t('b', 'r2', '09:00', '09:30')]);
  assert.deepEqual(m.spalten.map(s => [s.id, s.eintraege.length]), [['r1', 1], ['r2', 1]]);
});

test('Spaltenmodell: Ohne-Raum-Spalte nur, wenn es solche Termine gibt', () => {
  const raeume = [{ id: 'r1', name: 'Raum 1', plaetze: 1 }];
  assert.equal(spaltenModell(raeume, [t('a', 'r1', '09:00', '09:30')]).spalten.length, 1);
  const m = spaltenModell(raeume, [t('a', null, '09:00', '09:30'), t('b', 'unbekannt', '10:00', '10:30')]);
  const lose = m.spalten.at(-1);
  assert.equal(lose.id, OHNE_RAUM_ID);
  assert.equal(lose.name, 'Ohne Raum');
  assert.equal(lose.eintraege.length, 2);
});

test('Spaltenmodell: abgesagte Termine und Gruppenkinder zählen nicht', () => {
  const raeume = [{ id: 'r1', name: 'Raum 1', plaetze: 1 }];
  const m = spaltenModell(raeume, [t('a', 'r1', '09:00', '09:30', { status: 'cancelled' }), t('b', 'r1', '09:00', '09:30', { group_parent_id: 'x' }), t('c', 'r1', '10:00', '10:30')]);
  assert.deepEqual(m.spalten[0].eintraege.map(e => e.termin.id), ['c']);
});

test('Altbestand: parallele Termine bleiben sichtbar und sind als Überbelegung markiert', () => {
  const m = spaltenModell([{ id: 'w', name: 'Wärme', plaetze: 2 }], [t('a', 'w', '09:00', '09:30'), t('b', 'w', '09:00', '09:30')]);
  assert.deepEqual(m.spalten[0].eintraege.map(e => [e.spur, e.spuren, e.ueberbelegt]), [[0, 2, true], [1, 2, true]]);
  assert.equal(m.spalten[0].ueberbelegt, true);
});

test('Überschneidung bei 1 Platz: beide nebeneinander, nur als Hinweis markiert', () => {
  const m = spaltenModell([{ id: 'r', name: 'Raum', plaetze: 1 }], [t('a', 'r', '09:00', '09:30'), t('b', 'r', '09:15', '09:45')]);
  assert.equal(m.spalten[0].eintraege.length, 2);
  assert.ok(m.spalten[0].eintraege.every(e => e.ueberbelegt));
  assert.equal(m.spalten[0].ueberbelegt, true);
});


test('Blockgeometrie: Position, Höhe und Spurbreite', () => {
  const e = spurenVerteilen([t('a', 'r', '09:00', '10:00'), t('b', 'r', '09:30', '10:30')]);
  const g = blockGeometrie(e[1], 8);
  assert.equal(g.top, (90 / 30) * 56);
  assert.equal(g.hoehe, 2 * 56);
  assert.equal(g.breite, 50);
  assert.equal(g.links, 50);
});

test('Keine Räume: leeres Modell, keine Spalten', () => {
  assert.deepEqual(spaltenModell([], []).spalten, []);
  assert.deepEqual(spaltenModell(undefined, undefined).spalten, []);
});

test('F5: Raum-Select enthält room_id und das volle Termin-Select', async () => {
  const { TERMIN_SELECT } = await import('./termin-laden.js');
  assert.ok(RAUM_TAGES_SELECT.split(',').includes('room_id'));
  assert.ok(RAUM_TAGES_SELECT.startsWith(TERMIN_SELECT));
});

test('F5: zeichnen() fragt bookings mit RAUM_TAGES_SELECT ab, nicht mit TERMIN_SELECT', async () => {
  const { readFile } = await import('node:fs/promises');
  const quelle = await readFile(new URL('./raum-tagesansicht.js', import.meta.url), 'utf8');
  assert.match(quelle, /from\('bookings'\)\.select\(RAUM_TAGES_SELECT\)/);
  assert.doesNotMatch(quelle, /from\('bookings'\)\.select\(TERMIN_SELECT\)/);
});

test('Gerätefilter: nur passende Räume, ausgeblendete Termine werden nicht zu „Ohne Raum“', () => {
  const raeume = [{ id: 'r1', name: 'Raum 1', ausstattung: ['Ultraschall'] }, { id: 'r2', name: 'Raum 2', ausstattung: [] }];
  const modell = spaltenModell(raeume, [t('a', 'r1', '09:00', '09:30'), t('b', 'r2', '09:00', '09:30'), t('c', null, '10:00', '10:30')]);
  assert.deepEqual(modellMitGeraet(modell, raeume, 'ultraschall').spalten.map(s => [s.id, s.eintraege.length]), [['r1', 1]]);
  assert.deepEqual(modellMitGeraet(modell, raeume, 'Laser').spalten, []);
  assert.equal(modellMitGeraet(modell, raeume, ''), modell);
});

test('Frei-Zeitraum: Raster des Tages, heute erst ab jetzt, vergangene Tage ohne Angabe', () => {
  const um = zeit => new Date(`2026-11-02T${zeit}:00`).getTime();
  const raster = { von: 8, bis: 20 };
  assert.deepEqual(freiZeitraum('2026-11-02', raster, new Date('2026-11-01T12:00:00').getTime()), { von: um('08:00'), bis: um('20:00') });
  assert.deepEqual(freiZeitraum('2026-11-02', raster, um('10:15')), { von: um('10:15'), bis: um('20:00') });
  assert.equal(freiZeitraum('2026-11-02', raster, um('20:00')), null);
  assert.equal(freiZeitraum('2026-11-02', { von: 8, bis: 24 }, um('10:15')).bis, new Date('2026-11-03T00:00:00').getTime());
});
