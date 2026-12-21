// Minimaler ZIP-Schreiber (PKZIP 2.0, Methode „deflate“ oder „stored“, UTF-8-Namen), ohne Abhängigkeit.
// Ein Eintrag liegt jeweils nur kurz im Speicher; die Bytes gehen sofort an `schreibe`. Kein ZIP64:
// höchstens 65.000 Einträge und je Eintrag < 4 GB (Aufrufer prüft; sonst wirft add()).
import zlib from 'node:zlib';

const CRC_TABELLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

/** @param {Buffer} buf */
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABELLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** DOS-Zeit/-Datum (lokal = UTC hier, reicht für ein Archiv). @param {Date} d */
function dosZeit(d) {
  const jahr = Math.max(1980, d.getUTCFullYear());
  const zeit = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const datum = ((jahr - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  return { zeit, datum };
}

export const ZIP_MAX_EINTRAEGE = 65_000;

/**
 * @param {(chunk: Buffer) => void | Promise<void>} schreibe  nimmt die ZIP-Bytes der Reihe nach
 * @param {{ jetzt?: Date }} [opt]
 */
export function createZip(schreibe, { jetzt = new Date() } = {}) {
  let offset = 0;
  /** @type {Array<{ name: Buffer, crc: number, komp: number, gross: number, methode: number, ort: number }>} */
  const zentral = [];
  const { zeit, datum } = dosZeit(jetzt);
  const ausgabe = async (/** @type {Buffer} */ b) => { await schreibe(b); offset += b.length; };

  return {
    get anzahl() { return zentral.length; },
    /**
     * @param {string} name  Pfad im Archiv, „/“ als Trenner, ohne führenden „/“ und ohne „..“
     * @param {Buffer | string} daten
     */
    async add(name, daten) {
      if (zentral.length >= ZIP_MAX_EINTRAEGE) throw new Error('zu viele Einträge');
      if (!name || name.startsWith('/') || name.split('/').includes('..') || name.includes('\\')) throw new Error('ungültiger Name: ' + name);
      const roh = Buffer.isBuffer(daten) ? daten : Buffer.from(String(daten), 'utf8');
      if (roh.length >= 0xffffffff) throw new Error('Eintrag zu groß');
      const nameBuf = Buffer.from(name, 'utf8');
      const komprimiert = roh.length ? zlib.deflateRawSync(roh) : Buffer.alloc(0);
      const nutzeDeflate = roh.length > 0 && komprimiert.length < roh.length;
      const nutz = nutzeDeflate ? komprimiert : roh;
      const methode = nutzeDeflate ? 8 : 0;
      const crc = crc32(roh);
      const kopf = Buffer.alloc(30);
      kopf.writeUInt32LE(0x04034b50, 0);
      kopf.writeUInt16LE(20, 4);
      kopf.writeUInt16LE(0x0800, 6); // UTF-8-Namen
      kopf.writeUInt16LE(methode, 8);
      kopf.writeUInt16LE(zeit, 10);
      kopf.writeUInt16LE(datum, 12);
      kopf.writeUInt32LE(crc, 14);
      kopf.writeUInt32LE(nutz.length, 18);
      kopf.writeUInt32LE(roh.length, 22);
      kopf.writeUInt16LE(nameBuf.length, 26);
      kopf.writeUInt16LE(0, 28);
      const ort = offset;
      await ausgabe(kopf); await ausgabe(nameBuf); if (nutz.length) await ausgabe(nutz);
      zentral.push({ name: nameBuf, crc, komp: nutz.length, gross: roh.length, methode, ort });
    },
    async fertig() {
      const start = offset;
      for (const e of zentral) {
        const k = Buffer.alloc(46);
        k.writeUInt32LE(0x02014b50, 0);
        k.writeUInt16LE(20, 4); k.writeUInt16LE(20, 6);
        k.writeUInt16LE(0x0800, 8);
        k.writeUInt16LE(e.methode, 10);
        k.writeUInt16LE(zeit, 12); k.writeUInt16LE(datum, 14);
        k.writeUInt32LE(e.crc, 16); k.writeUInt32LE(e.komp, 20); k.writeUInt32LE(e.gross, 24);
        k.writeUInt16LE(e.name.length, 28);
        k.writeUInt32LE(e.ort, 42);
        await ausgabe(k); await ausgabe(e.name);
      }
      const groesse = offset - start;
      const ende = Buffer.alloc(22);
      ende.writeUInt32LE(0x06054b50, 0);
      ende.writeUInt16LE(zentral.length, 8); ende.writeUInt16LE(zentral.length, 10);
      ende.writeUInt32LE(groesse, 12); ende.writeUInt32LE(start, 16);
      await ausgabe(ende);
    },
  };
}
