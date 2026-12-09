import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import { createZipStore, saubererZippfad, ZIP_MAX_EINTRAEGE } from './zip-store.js';

async function bauen(dateien) {
  /** @type {Buffer[]} */ const teile = [];
  const z = createZipStore((b) => { teile.push(b); }, { jetzt: new Date(2026, 11, 9, 12, 30, 10) });
  for (const [p, inh] of dateien) await z.datei(p, inh);
  await z.ende();
  return { buf: Buffer.concat(teile), z };
}

/** Liest Zentralverzeichnis und prüft CRC/Größe jedes Eintrags (kleiner Gegenleser). */
function lies(buf) {
  const eocd = buf.length - 22;
  assert.equal(buf.readUInt32LE(eocd), 0x06054b50);
  const n = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const aus = new Map();
  for (let i = 0; i < n; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const crc = buf.readUInt32LE(p + 16); const gr = buf.readUInt32LE(p + 20);
    const nl = buf.readUInt16LE(p + 28); const off = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nl).toString('utf8');
    assert.equal(buf.readUInt32LE(off), 0x04034b50);
    const ln = buf.readUInt16LE(off + 26);
    const daten = buf.subarray(off + 30 + ln, off + 30 + ln + gr);
    assert.equal(crc32(daten), crc, name);
    aus.set(name, daten.toString('utf8'));
    p += 46 + nl;
  }
  return aus;
}

test('ZIP: Einträge, Umlaute, leere Datei, CRC und Verzeichnis stimmen', async () => {
  const { buf, z } = await bauen([['a/ESOL0001.dta', Buffer.from('UNH+1\n')], ['a/ÜBERSICHT äö.csv', Buffer.from('x;y\n')], ['leer.txt', Buffer.alloc(0)]]);
  const m = lies(buf);
  assert.equal(z.eintraege, 3);
  assert.equal(m.get('a/ESOL0001.dta'), 'UNH+1\n');
  assert.equal(m.get('a/ÜBERSICHT äö.csv'), 'x;y\n');
  assert.equal(m.get('leer.txt'), '');
});

test('Pfade: kein .., kein Laufwerk, keine Steuerzeichen, nie leer', () => {
  assert.equal(saubererZippfad('../../etc/passwd'), 'etc/passwd');
  assert.equal(saubererZippfad('C:\\x\\..\\y.txt'), 'C_/x/y.txt');
  assert.equal(saubererZippfad('a//b/./c\u0000d'), 'a/b/c_d');
  assert.throws(() => saubererZippfad('../..'), /ZIP_PFAD_LEER/);
});

test('Grenzen: zu viele Einträge werden klar abgelehnt', async () => {
  const z = createZipStore(() => {});
  for (let i = 0; i < ZIP_MAX_EINTRAEGE; i++) await z.datei(`d/${i}`, Buffer.alloc(0));
  await assert.rejects(() => z.datei('x', Buffer.alloc(0)), /ZIP_ZU_VIELE_EINTRAEGE/);
});
