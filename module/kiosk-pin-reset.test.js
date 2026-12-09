import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pinSpeicherAnfrage } from './kiosk.js';

// Phase E (09.12.2026): Zurücksetzen schickt nie die alte PIN und geht an die eigene Route.
test('pinSpeicherAnfrage: setzen, ändern, zurücksetzen', () => {
  assert.deepEqual(pinSpeicherAnfrage({ pinSet: false }, '4826', ''), { pfad: '/kiosk/pin/set', body: { pin: '4826' } });
  assert.deepEqual(pinSpeicherAnfrage({ pinSet: true }, '4826', '9071'), { pfad: '/kiosk/pin/set', body: { pin: '4826', currentPin: '9071' } });
  assert.deepEqual(pinSpeicherAnfrage({ pinSet: true, zuruecksetzen: true }, '4826', '9071'), { pfad: '/kiosk/pin/reset', body: { pin: '4826' } });
});
