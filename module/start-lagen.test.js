// Zählregeln der Startansichten: Jede Seite nennt nur, was wirklich ansteht, und nennt nie einen Namen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ANFRAGEN_LAGEN } from './anfragen-ansicht.js';
import { WARTE_LAGEN } from './warteliste-ansicht.js';
import { lagenVon, VERORDNUNG_LAGEN } from './verordnung-ansicht.js';
import { notizZahlen } from './notizen-ansicht.js';
import { ohneStandard } from './vorlagen-ansicht.js';
import { FAHRT_LAGEN } from './fahrtenbuch-ansicht.js';

const HEUTE = '2026-12-27';

test('Anfragen: Berliner Kalendertag zählt, offenes Gegenangebot nicht als unbeantwortet', () => {
  const alt = (r) => ANFRAGEN_LAGEN.alt.trifft(r, [], HEUTE);
  assert.equal(alt({ created_at: '2026-12-26T22:59:00Z' }), true, '23:59 Uhr gestern');
  assert.equal(alt({ created_at: '2026-12-26T23:01:00Z' }), false, '00:01 Uhr heute');
  assert.equal(alt({}), false);
});

test('Warteliste: Abgelaufenes zählt nur als abgelaufen', () => {
  const lagen = (e) => Object.keys(WARTE_LAGEN).filter((k) => WARTE_LAGEN[k].trifft(e, HEUTE));
  assert.deepEqual(lagen({ priority: 3 }), ['dringend', 'flexibel']);
  assert.deepEqual(lagen({ priority: 1 }), ['flexibel']);
  assert.deepEqual(lagen({ priority: 3, gueltig_bis: '2026-12-26' }), ['abgelaufen']);
  assert.deepEqual(lagen({ priority: 3, gueltig_bis: HEUTE }), ['dringend', 'flexibel'], 'heute gilt der Wunsch noch');
});

test('Verordnungen: Frist und Prüfbefund zählen unabhängig, Ruhendes gar nicht', () => {
  const v = (o) => ({ quelle: 'physio', status: 'active', offen: 0, geplant: 0, ...o });
  assert.deepEqual(lagenVon(v({ entwurf: true, offen: 3 }), HEUTE), ['pruefen']);
  assert.deepEqual(lagenVon(v({ offen: 2 }), HEUTE), ['termine']);
  assert.deepEqual(lagenVon(v({ status: 'completed' }), HEUTE), ['bereit']);
  assert.deepEqual(lagenVon(v({ status: 'completed', pruefung: { bittePruefen: true } }), HEUTE), ['pruefen'], 'nicht zugleich bereit');
  assert.deepEqual(lagenVon(v({ status: 'extern_abgerechnet', offen: 2 }), HEUTE), []);
  assert.deepEqual(lagenVon(v({ status: 'abgesetzt' }), HEUTE), ['kasse']);
  assert.deepEqual(lagenVon({ quelle: 'podologie', status: 'abrechenbar', offen: 0 }, HEUTE), ['bereit']);
  for (const k of ['frist', 'pruefen', 'termine']) assert.ok(VERORDNUNG_LAGEN[k]);
});

test('Notizen: heute, sieben Tage einschließlich heute, nur Personen der Liste', () => {
  const wann = new Map([['a', '2026-12-27T08:00:00Z'], ['b', '2026-12-21T08:00:00Z'], ['c', '2026-12-20T08:00:00Z'], ['fremd', '2026-12-27T08:00:00Z']]);
  assert.deepEqual(notizZahlen(['a', 'b', 'c', 'd'], wann, HEUTE), { heute: 1, woche: 2, gesamt: 3 });
});

test('Vorlagen: ohne Standard zählt die ganze Art, nicht die weitere Fassung', () => {
  const v = (id, vorlage_type, is_default) => ({ id, vorlage_type, is_default });
  assert.deepEqual(ohneStandard([v('1', 'bg', true), v('2', 'bg', false), v('3', 'privat', false)]).map((x) => x.id), ['3']);
});

test('Fahrtenbuch: laufende Fahrt von heute ist nicht „nicht beendet“', () => {
  const offen = (f) => FAHRT_LAGEN.offen.trifft(f, HEUTE), km = (f) => FAHRT_LAGEN.km.trifft(f, HEUTE);
  assert.equal(offen({ fahrt_started_at: '2026-12-27T10:00:00' }), false);
  assert.equal(offen({ fahrt_started_at: '2026-12-26T10:00:00' }), true);
  assert.equal(km({ fahrt_ended_at: '2026-12-26T11:00:00', end_km: null }), true);
  assert.equal(km({ fahrt_ended_at: '2026-12-26T11:00:00', end_km: 0 }), false);
});
