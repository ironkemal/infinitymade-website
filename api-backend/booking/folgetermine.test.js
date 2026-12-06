import { test } from 'node:test';
import assert from 'node:assert/strict';
import { folgeterminePruefen } from './folgetermine.js';

test('fehlendes Feld: keine Liste, kein Fehler (alte Clients)', () => {
  assert.deepEqual(folgeterminePruefen(undefined), {});
  assert.deepEqual(folgeterminePruefen(null), {});
});

test('leere Liste bleibt eine Liste (nur der erste Termin)', () => {
  assert.deepEqual(folgeterminePruefen([]), { liste: [] });
});

test('sortiert, entfernt Doppelte, kürzt Sekunden', () => {
  const r = folgeterminePruefen([{ date: '2026-12-15', time: '15:00:00' }, { date: '2026-12-09', time: '15:00' }, { date: '2026-12-15', time: '15:00' }]);
  assert.deepEqual(r.liste, [{ date: '2026-12-09', time: '15:00' }, { date: '2026-12-15', time: '15:00' }]);
});

test('ungültige Eingaben werden abgelehnt', () => {
  for (const x of ['x', {}, [{ date: '2026-02-30', time: '10:00' }], [{ date: '2026-12-09', time: '25:00' }], [{ date: '2026-12-09' }], [null], [{ date: 5, time: '10:00' }]]) {
    assert.ok(folgeterminePruefen(x).fehler, JSON.stringify(x));
  }
});

test('Obergrenze 98', () => {
  const viele = Array.from({ length: 99 }, (_, i) => ({ date: new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10), time: '10:00' }));
  assert.ok(folgeterminePruefen(viele).fehler);
  assert.equal(folgeterminePruefen(viele.slice(0, 98)).liste?.length, 98);
});
