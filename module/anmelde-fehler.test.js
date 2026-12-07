import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istZugangsfehler } from './anmelde-fehler.js';

test('falsche Zugangsdaten (Code und Text) zählen als Zugangsfehler', () => {
  assert.equal(istZugangsfehler({ code: 'invalid_credentials', message: 'x' }), true);
  assert.equal(istZugangsfehler({ message: 'Invalid login credentials' }), true);
});

test('gesperrtes Konto sieht aus wie falsche Zugangsdaten (S-77)', () => {
  assert.equal(istZugangsfehler({ code: 'user_banned', message: 'User is banned' }), true);
  assert.equal(istZugangsfehler({ message: 'User is banned' }), true);
  assert.equal(istZugangsfehler({ code: 'USER_BANNED' }), true);
});

test('Netzwerk-, Limit-, Server- und Bestätigungsfehler bleiben getrennt', () => {
  assert.equal(istZugangsfehler({ code: 'over_request_rate_limit', message: 'Too many requests' }), false);
  assert.equal(istZugangsfehler({ code: 'email_not_confirmed', message: 'Email not confirmed' }), false);
  assert.equal(istZugangsfehler({ message: 'Failed to fetch' }), false);
  assert.equal(istZugangsfehler(new TypeError('NetworkError')), false);
  assert.equal(istZugangsfehler({ status: 500, message: 'Internal error' }), false);
});

test('leere und seltsame Eingaben werfen nicht', () => {
  assert.equal(istZugangsfehler(null), false);
  assert.equal(istZugangsfehler(undefined), false);
  assert.equal(istZugangsfehler({}), false);
  assert.equal(istZugangsfehler('User is banned'), false);
});
