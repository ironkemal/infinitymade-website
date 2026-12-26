import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planeAbsagen, statusZeichen, LEGENDE_STATUS } from './kalender-status.js';

const t = (von, bis, o = {}) => ({ start_time: `2026-02-02T${von}:00`, end_time: `2026-02-02T${bis}:00`, ...o });

test('freier Platz: Absage steht allein, die andere Hälfte bleibt buchbar', () => {
  assert.deepEqual(planeAbsagen([t('09:00', '09:30')], [t('09:30', '10:00')]).map((p) => p.belegt), [false]);
});
test('Platz neu vergeben: Absage wird als belegt gemeldet', () => {
  assert.equal(planeAbsagen([t('09:00', '09:30')], [t('09:15', '09:45')])[0].belegt, true);
});
test('mehrfach abgesagter Platz zeigt nur die jüngste Absage', () => {
  const p = planeAbsagen([t('09:00', '09:30', { id: 'alt', cancelled_at: '2026-01-01' }), t('09:00', '09:30', { id: 'neu', cancelled_at: '2026-01-05' }), t('11:00', '11:30', { id: 'x' })], []);
  assert.deepEqual(p.map((a) => a.absage.id).sort(), ['neu', 'x']);
});
test('Legende: jeder Stand hat ein Zeichen, nur die Absage ist halb breit', () => {
  assert.deepEqual(LEGENDE_STATUS.filter((a) => statusZeichen(a).includes('--halb')), ['cancelled']);
});
test('Absagen bleiben aus den Terminlisten heraus: Spuren und Raster rechnen nur mit echten Terminen', () => {
  for (const f of ['../dashboard.js', './kalender-woche.js', './kalender-monat.js']) assert.match(readFileSync(new URL(f, import.meta.url), 'utf8'), /\.neq\('status', 'cancelled'\)/);
  assert.doesNotMatch(readFileSync(new URL('./kalender-status.js', import.meta.url), 'utf8'), /className = '[^']*(dv|wv)-booking-block/);
});
