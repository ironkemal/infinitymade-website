import test from 'node:test';
import assert from 'node:assert/strict';
import { jeMonat, personName } from './fahrtenbuch-ansicht.js';

test('Fahrtenbuch: Monate, Therapeuten und Fahrzeuge werden getrennt summiert', () => {
  const r = (month, user_id, vehicle_id, kennzeichen_snapshot, total_km) => ({ month: `${month}-01T00:00:00+00:00`, user_id, vehicle_id, kennzeichen_snapshot, kind_snapshot: 'gewerblich', trips: 2, total_km: String(total_km), total_minutes: 30 });
  const [okt, sep] = jeMonat([r('2026-09', 'a', 'v1', 'M-X 1', 5), r('2026-10', 'a', 'v1', 'M-X 1', 10), r('2026-10', 'b', 'v1', 'M-X 1', 7.5), r('2026-10', 'b', null, 'M-Y 2', 1)]);
  assert.deepEqual([okt.id, okt.km, okt.trips, okt.min], ['2026-10', 18.5, 6, 90]);
  assert.deepEqual(okt.personen.map((p) => [p.id, p.km]), [['a', 10], ['b', 8.5]]);
  assert.deepEqual(okt.fahrzeuge.map((v) => [v.kennzeichen, v.km]), [['M-X 1', 17.5], ['M-Y 2', 1]]);
  assert.equal(sep.id, '2026-09');
});

test('Fahrtenbuch: E-Mail-Adresse steht nie als Name da', () => {
  assert.equal(personName({ id: '12345678-aaaa', business_name: 'x@example.org' }), 'Teammitglied 12345678');
  assert.equal(personName({ id: '1', owner_first_name: 'Eva', owner_last_name: 'Muster' }), 'Eva Muster');
});
