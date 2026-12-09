import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anmeldungFrisch } from './frische-anmeldung.js';

const tok = (claims) => `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
const JETZT = 1_800_000_000_000;
const s = (min) => Math.floor((JETZT - min * 60_000) / 1000);

test('frisch nur mit amr-Zeitstempel ≤ 10 Minuten, iat zählt nicht', () => {
  assert.equal(anmeldungFrisch(tok({ amr: [{ method: 'password', timestamp: s(3) }] }), { jetztMs: JETZT }), true);
  assert.equal(anmeldungFrisch(tok({ amr: [{ method: 'password', timestamp: s(11) }] }), { jetztMs: JETZT }), false);
  // Refresh: iat neu, amr alt → nicht frisch
  assert.equal(anmeldungFrisch(tok({ iat: s(0), amr: [{ method: 'password', timestamp: s(60) }] }), { jetztMs: JETZT }), false);
  // mehrere Methoden: die jüngste zählt (z. B. OAuth nach Passwort)
  assert.equal(anmeldungFrisch(tok({ amr: [{ method: 'password', timestamp: s(90) }, { method: 'oauth', timestamp: s(2) }] }), { jetztMs: JETZT }), true);
});

test('kaputte oder fehlende Angaben sind nie frisch', () => {
  for (const t of [null, undefined, '', 'a.b', 'a.!!.c', tok({}), tok({ amr: [] }), tok({ amr: [{ timestamp: 'x' }] })]) {
    assert.equal(anmeldungFrisch(/** @type {any} */ (t), { jetztMs: JETZT }), false);
  }
  // Zeitstempel weit in der Zukunft
  assert.equal(anmeldungFrisch(tok({ amr: [{ timestamp: s(-5) }] }), { jetztMs: JETZT }), false);
});
