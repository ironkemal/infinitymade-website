import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { POW_MAX_STANDARD, powGeheimnis, powMax, pruefeLoesung, stelleAufgabe, verbraucheLoesung } from './anfrage-pow.js';

const G = 'synthetisches-geheimnis-fuer-tests-0123456789';
const sha = (/** @type {string} */ s) => createHash('sha256').update(s).digest('hex');

/** @param {ReturnType<typeof stelleAufgabe>} a */
function loese(a) {
  for (let n = 0; n <= a.maxnumber; n++) if (sha(a.salt + n) === a.challenge) return n;
  throw new Error('keine Lösung');
}
const b64 = (/** @type {any} */ o) => Buffer.from(JSON.stringify(o)).toString('base64');

test('Aufgabe → Lösung → gültig', () => {
  const jetzt = Date.parse('2026-12-09T12:00:00Z');
  const a = stelleAufgabe({ geheimnis: G, max: 20_000, jetzt });
  assert.equal(a.algorithm, 'SHA-256');
  assert.equal(a.maxnumber, 20_000);
  assert.match(a.salt, /^[0-9a-f]{32}\?expires=\d{10}&$/);
  const pow = b64({ ...a, number: loese(a) });
  const r = pruefeLoesung(pow, { geheimnis: G, jetzt: jetzt + 60_000 });
  assert.deepEqual(r, { ok: true, challenge: a.challenge, laeuftAb: '2026-12-09T12:10:00.000Z' });
  // Objekt statt base64 geht auch
  assert.equal(pruefeLoesung({ ...a, number: loese(a) }, { geheimnis: G, jetzt }).ok, true);
  // Ablauf höchstens 15 Minuten, auch wenn die Aufgabe (z. B. von einem alten Server) länger liefe
  assert.equal(pruefeLoesung(pow, { geheimnis: G, jetzt: jetzt - 60 * 60_000 }).ok && /** @type {any} */ (pruefeLoesung(pow, { geheimnis: G, jetzt: jetzt - 60 * 60_000 })).laeuftAb, '2026-12-09T11:15:00.000Z');
});

test('falsch, abgelaufen, fremd signiert, fehlt → abgewiesen', () => {
  const jetzt = Date.parse('2026-12-09T12:00:00Z');
  const a = stelleAufgabe({ geheimnis: G, max: 20_000, jetzt });
  const n = loese(a);
  const opt = { geheimnis: G, jetzt };
  assert.deepEqual(pruefeLoesung(null, opt), { ok: false, code: 'POW_ERFORDERLICH' });
  assert.deepEqual(pruefeLoesung('', opt), { ok: false, code: 'POW_ERFORDERLICH' });
  assert.equal(pruefeLoesung(b64({ ...a, number: n + 1 }), opt).ok, false);                       // falsche Zahl
  assert.equal(pruefeLoesung(b64({ ...a, number: n }), { ...opt, geheimnis: G + 'x' }).ok, false); // fremdes Geheimnis
  assert.equal(pruefeLoesung(b64({ ...a, number: n, salt: a.salt.replace(/expires=\d+/, 'expires=9999999999') }), opt).ok, false); // Ablauf verlängert
  assert.deepEqual(pruefeLoesung(b64({ ...a, number: n }), { ...opt, jetzt: jetzt + 11 * 60_000 }), { ok: false, code: 'POW_ABGELAUFEN' });
  for (const kaputt of ['kein-base64-json', 'x'.repeat(3000), b64({ ...a, number: n, algorithm: 'MD5' }), b64({ ...a, number: -1 }),
    b64({ ...a, number: 'abc' }), b64({ ...a, number: n, signature: 'zz' }), b64({ ...a, number: n, challenge: 'x' })]) {
    assert.deepEqual(pruefeLoesung(kaputt, opt), { ok: false, code: 'POW_UNGUELTIG' }, kaputt.slice(0, 40));
  }
});

test('Geheimnis: eigenes Env ab 32 Zeichen, sonst aus dem Service-Schlüssel abgeleitet, sonst Fehler', () => {
  assert.equal(powGeheimnis({ ANFRAGE_POW_SECRET: 'a'.repeat(32) }), 'a'.repeat(32));
  assert.throws(() => powGeheimnis({ ANFRAGE_POW_SECRET: 'kurz', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-key' }), /ANFRAGE_POW_SECRET_ZU_KURZ/);
  const abgeleitet = powGeheimnis({ SUPABASE_SERVICE_ROLE_KEY: 'synthetic-key' });
  assert.match(abgeleitet, /^[0-9a-f]{64}$/);
  assert.notEqual(abgeleitet, 'synthetic-key');
  assert.equal(powGeheimnis({ ANFRAGE_POW_SECRET: '', SUPABASE_SERVICE_ROLE_KEY: 'synthetic-key' }), abgeleitet);
  assert.throws(() => powGeheimnis({}), /POW_GEHEIMNIS_FEHLT/);
});

test('Schwierigkeit: Standard, Grenzen, Unsinn', () => {
  assert.equal(powMax(undefined), POW_MAX_STANDARD);
  assert.equal(powMax('abc'), POW_MAX_STANDARD);
  assert.equal(powMax('50000'), 50_000);
  assert.equal(powMax(5), 10_000);
  assert.equal(powMax(1e9), 1_000_000);
});

test('Splicing (CVE-2025-68113): Ziffern zwischen number und salt verschieben gilt nicht', () => {
  const jetzt = Date.parse('2026-12-09T12:00:00Z');
  const a = stelleAufgabe({ geheimnis: G, max: 20_000, jetzt });
  const n = String(loese(a));
  // Gleiche Verkettung salt+number, aber anders geteilt: Salt verliert das abschließende & bzw. bekommt Ziffern dazu.
  const ohneUnd = a.salt.slice(0, -1);
  assert.equal(pruefeLoesung({ ...a, salt: ohneUnd, number: '&' + n }, { geheimnis: G, jetzt }).ok, false);
  if (n.length > 1) assert.equal(pruefeLoesung({ ...a, salt: a.salt + n[0], number: n.slice(1) }, { geheimnis: G, jetzt }).ok, false);
  assert.equal(pruefeLoesung({ ...a, number: '0' + n }, { geheimnis: G, jetzt }).ok, false);
  assert.equal(pruefeLoesung({ ...a, number: '12345678' }, { geheimnis: G, jetzt }).ok, false);   // > 7 Ziffern
});

test('verbraucheLoesung: einmal ok, zweites Mal POW_VERBRAUCHT, Abgelaufenes wird abgeräumt', async () => {
  /** @type {{ challenge: string, laeuft_ab: string }[]} */
  let zeilen = [{ challenge: 'a'.repeat(64), laeuft_ab: '2026-12-09T11:00:00.000Z' }];
  const sb = {
    from: () => ({
      delete: () => ({ lt: async (/** @type {string} */ _k, /** @type {string} */ grenze) => { zeilen = zeilen.filter((z) => z.laeuft_ab >= grenze); return { error: null }; } }),
      insert: async (/** @type {any} */ z) => {
        if (zeilen.some((x) => x.challenge === z.challenge)) return { error: { code: '23505' } };
        zeilen.push(z); return { error: null };
      },
    }),
  };
  const jetzt = Date.parse('2026-12-09T12:00:00Z');
  const l = { challenge: 'b'.repeat(64), laeuftAb: '2026-12-09T12:10:00.000Z' };
  assert.deepEqual(await verbraucheLoesung(sb, l, jetzt), { ok: true });
  assert.deepEqual(zeilen.map((z) => z.challenge), ['b'.repeat(64)]);   // abgelaufene a… ist weg
  assert.deepEqual(await verbraucheLoesung(sb, l, jetzt), { ok: false, code: 'POW_VERBRAUCHT' });
  const kaputt = { from: () => ({ delete: () => ({ lt: async () => ({ error: null }) }), insert: async () => ({ error: { code: '42501' } }) }) };
  await assert.rejects(verbraucheLoesung(kaputt, l, jetzt));
});
