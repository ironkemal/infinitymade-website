import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leseWav, zerlege, WavFehler, RATE, MAX_SEKUNDEN } from './wav.mjs';
import { createServer } from './server.mjs';

/** @param {number} n @param {{rate?: number, kanaele?: number, bits?: number, format?: number, extra?: boolean}} [o] */
function wav(n, { rate = RATE, kanaele = 1, bits = 16, format = 1, extra = false } = {}) {
  const zusatz = extra ? 12 : 0;
  const b = Buffer.alloc(44 + zusatz + n * 2);
  b.write('RIFF', 0, 'latin1'); b.writeUInt32LE(b.length - 8, 4); b.write('WAVEfmt ', 8, 'latin1');
  b.writeUInt32LE(16, 16); b.writeUInt16LE(format, 20); b.writeUInt16LE(kanaele, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * kanaele * bits / 8, 28); b.writeUInt16LE(kanaele * bits / 8, 32); b.writeUInt16LE(bits, 34);
  let p = 36;
  if (extra) { b.write('LIST', p, 'latin1'); b.writeUInt32LE(4, p + 4); p += 12; }
  b.write('data', p, 'latin1'); b.writeUInt32LE(n * 2, p + 4);
  for (let i = 0; i < n; i++) b.writeInt16LE(i % 100, p + 8 + i * 2);
  return b;
}

test('leseWav: liest PCM16 mono 16 kHz, auch mit Zusatzblock', () => {
  assert.equal(leseWav(wav(1000)).length, 1000);
  const x = leseWav(wav(1000, { extra: true }));
  assert.equal(x.length, 1000);
  assert.equal(x[50], Math.fround(50 / 32768));
});

test('leseWav: lehnt alles andere ab', () => {
  for (const b of [Buffer.alloc(0), Buffer.from('OggS'.padEnd(60, 'x')), wav(10, { rate: 48000 }), wav(10, { kanaele: 2 }), wav(10, { bits: 8 }), wav(10, { format: 3 }), wav(RATE * MAX_SEKUNDEN + 1)]) {
    assert.throws(() => leseWav(b), WavFehler);
  }
  const falsch = wav(10); falsch.writeUInt32LE(4_000_000_000, 40);
  assert.throws(() => leseWav(falsch), WavFehler);
});

test('zerlege: schneidet an der leisen Stelle und verliert nichts', () => {
  const x = new Float32Array(RATE * 60).fill(0.5);
  x.fill(0, RATE * 18, RATE * 19);
  const teile = zerlege(x);
  assert.equal(teile.reduce((n, t) => n + t.length, 0), x.length);
  assert.ok(teile.every((t) => t.length <= RATE * 24));
  assert.ok(teile[0].length > RATE * 18 && teile[0].length < RATE * 19);
  assert.equal(zerlege(new Float32Array(RATE)).length, 1);
});

/** @param {(s: Float32Array) => Promise<string>} erkenne @param {(url: string) => Promise<void>} fn */
async function mitServer(erkenne, fn) {
  const s = createServer({ erkenne });
  await new Promise((r) => s.listen(0, '127.0.0.1', () => r(undefined)));
  const a = /** @type {import('node:net').AddressInfo} */ (s.address());
  try { await fn(`http://127.0.0.1:${a.port}`); } finally { s.closeAllConnections(); s.close(); }
}
/** @param {string} url @param {Buffer} body @param {string} [typ] @param {AbortSignal} [signal] */
const sende = (url, body, typ = 'audio/wav', signal) => fetch(`${url}/transkribieren`, { method: 'POST', headers: { 'content-type': typ }, body: new Uint8Array(body), signal });

test('server: gibt Text, Dauer und Zustand zurück', async () => {
  await mitServer(async () => ' Hallo Welt. ', async (url) => {
    assert.equal((await fetch(`${url}/health`)).status, 200);
    const r = await sende(url, wav(RATE * 2));
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.text, 'Hallo Welt.');
    assert.equal(d.sekunden, 2);
    assert.equal((await fetch(`${url}/etwas`)).status, 404);
  });
});

test('server: falsches Format, zu groß, Fehler der Erkennung — ohne Inhalt in Antwort und Log', async () => {
  const alt = console.error; /** @type {string[]} */ const log = [];
  console.error = (...a) => { log.push(a.join(' ')); };
  try {
    await mitServer(async () => { throw new Error('GEHEIMER TEXT'); }, async (url) => {
      assert.equal((await sende(url, wav(10), 'audio/webm')).status, 415);
      assert.equal((await sende(url, Buffer.from('kein wav'.repeat(20)))).status, 400);
      const r = await sende(url, wav(1000));
      assert.equal(r.status, 500);
      assert.doesNotMatch(await r.text(), /GEHEIM/);
    });
  } finally { console.error = alt; }
  assert.equal(log.length, 1);
  assert.doesNotMatch(log[0], /GEHEIM/);
});

test('server: nacheinander, begrenzte Warteschlange, danach wieder frei', async () => {
  let gleichzeitig = 0, max = 0;
  /** @type {(() => void)[]} */ const weiter = [];
  await mitServer(async () => {
    max = Math.max(max, ++gleichzeitig);
    await new Promise((r) => weiter.push(() => r(undefined)));
    gleichzeitig--; return 'x';
  }, async (url) => {
    const alle = Array.from({ length: 6 }, () => sende(url, wav(1000)).then((r) => r.status));
    const timer = setInterval(() => weiter.shift()?.(), 40);
    const st = await Promise.all(alle);
    assert.equal(st.filter((s) => s === 200).length, 4);
    assert.equal(st.filter((s) => s === 503).length, 2);
    assert.equal(max, 1);
    assert.equal((await sende(url, wav(1000))).status, 200);
    clearInterval(timer);
  });
});

test('server: getrennter Aufrufer beendet die Arbeit beim nächsten Stück', async () => {
  let stuecke = 0;
  await mitServer(async () => { stuecke++; await new Promise((r) => setTimeout(r, 120)); return 'x'; }, async (url) => {
    const ab = new AbortController();
    const p = sende(url, wav(RATE * 120), 'audio/wav', ab.signal).catch(() => null);
    setTimeout(() => ab.abort(), 200);
    await p;
    await new Promise((r) => setTimeout(r, 500));
    assert.ok(stuecke >= 1 && stuecke <= 3, String(stuecke));
    assert.equal((await sende(url, wav(1000))).status, 200);
  });
});
