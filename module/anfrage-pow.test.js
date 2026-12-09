import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { istPowFehler, loeseAufgabe, powVorrat, sendeMitPow } from './anfrage-pow.js';
import { pruefeLoesung, stelleAufgabe } from '../api-backend/lib/anfrage-pow.js';

if (!globalThis.crypto) /** @type {any} */ (globalThis).crypto = webcrypto;
const G = 'synthetisches-geheimnis-fuer-tests-0123456789';
const digest = async (/** @type {string} */ s) => new Uint8Array(createHash('sha256').update(s).digest());

test('Browser-Löser findet die Lösung, die der Server annimmt (echtes crypto.subtle)', async () => {
  const a = stelleAufgabe({ geheimnis: G, max: 5_000 });
  const pow = await loeseAufgabe(a);
  assert.ok(pow);
  assert.equal(pruefeLoesung(pow, { geheimnis: G }).ok, true);
});

test('unbrauchbare Aufgabe → null', async () => {
  assert.equal(await loeseAufgabe(/** @type {any} */ ({ algorithm: 'MD5' })), null);
  const a = stelleAufgabe({ geheimnis: G, max: 5_000 });
  assert.equal(await loeseAufgabe({ ...a, challenge: '0'.repeat(64), maxnumber: 50 }, { digest }), null);
});

test('Vorrat: vorgerechnet wird einmal genommen, danach frisch; alt (> 8 min) wird verworfen', async () => {
  let geholt = 0;
  let uhr = 0;
  const v = powVorrat({ holeAufgabe: async () => { geholt++; return stelleAufgabe({ geheimnis: G, max: 2_000 }); }, digest, jetzt: () => uhr });
  v.starte();
  assert.ok(await v.nimm());
  assert.equal(geholt, 1);
  assert.ok(await v.nimm());          // kein Vorrat mehr → frisch
  assert.equal(geholt, 2);
  v.starte();                          // geholt 3
  uhr = 9 * 60_000;
  assert.ok(await v.nimm());          // zu alt → noch einmal frisch
  assert.equal(geholt, 4);
});

test('Übergang: alter Server (404 auf /challenge) → ohne Lösung; andere Fehler kommen beim Absenden an', async () => {
  const alt = powVorrat({ holeAufgabe: async () => { throw Object.assign(new Error('x'), { status: 404 }); }, digest });
  alt.starte();
  assert.equal(await alt.nimm(), null);
  const kaputt = powVorrat({ holeAufgabe: async () => { throw Object.assign(new Error('x'), { status: 503 }); }, digest });
  kaputt.starte();                     // darf nicht als unbehandelte Ablehnung enden
  await assert.rejects(kaputt.nimm());
});

test('sendeMitPow: bei Rechenaufgaben-Fehler genau einmal still neu, sonst Fehler durchreichen', async () => {
  const v = powVorrat({ holeAufgabe: async () => stelleAufgabe({ geheimnis: G, max: 2_000 }), digest });
  /** @type {(string|null)[]} */
  const gesendet = [];
  const ergebnis = await sendeMitPow(v, async (pow) => {
    gesendet.push(pow);
    if (gesendet.length === 1) throw Object.assign(new Error('verbraucht'), { code: 'POW_VERBRAUCHT' });
    return 'ok';
  });
  assert.equal(ergebnis, 'ok');
  assert.equal(gesendet.length, 2);
  assert.notEqual(gesendet[0], gesendet[1]);

  let versuche = 0;
  await assert.rejects(sendeMitPow(v, async () => { versuche++; throw Object.assign(new Error('abgelaufen'), { code: 'POW_ABGELAUFEN' }); }), /abgelaufen/);
  assert.equal(versuche, 2);           // nicht endlos
  versuche = 0;
  await assert.rejects(sendeMitPow(v, async () => { versuche++; throw Object.assign(new Error('400'), { status: 400 }); }));
  assert.equal(versuche, 1);
  assert.equal(istPowFehler({ code: 'POW_UNGUELTIG' }), true);
  assert.equal(istPowFehler(new Error('x')), false);
});
