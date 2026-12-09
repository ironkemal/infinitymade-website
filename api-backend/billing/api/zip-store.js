// Minimaler ZIP-Schreiber ohne Kompression ("stored", ZIP32) — bewusst ohne neue Abhängigkeit
// (Auftrag Abrechnungsdateien-Export, docs/AUFTRAG-ABRECHNUNGSDATEIEN-EXPORT.md: keine Lizenz-/Box-Paketfrage).
// Jeder Eintrag wird als Ganzes übergeben (DTA-Dateien sind klein); die Datei wird eintragsweise
// geschrieben, der Speicherbedarf ist also ein Eintrag, nicht das ganze Archiv.
import { crc32 } from 'node:zlib';

export const ZIP_MAX_EINTRAEGE = 65535;
export const ZIP_MAX_BYTES = 0xFFFFFFFF - 1024 * 1024; // ZIP32 mit Reserve für das Verzeichnis

/** DOS-Zeit/-Datum (lokale Angaben genügen, Spezifikation kennt keine Zeitzone). */
function dosZeit(d) {
  const zeit = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const datum = ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return { zeit, datum };
}

/** Pfad im Archiv: nur Vorwärts-Schrägstriche, keine Laufwerke, kein .., keine Steuerzeichen. */
export function saubererZippfad(pfad) {
  const teile = String(pfad).replace(/\\/g, '/').split('/')
    .map((t) => t.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').trim())
    .filter((t) => t && t !== '.' && t !== '..');
  if (teile.length === 0) throw new Error('ZIP_PFAD_LEER');
  return teile.join('/');
}

/**
 * @param {(chunk: Buffer) => void | Promise<void>} schreibe  nimmt die Archivbytes der Reihe nach
 * @param {{ jetzt?: Date }} [opt]
 */
export function createZipStore(schreibe, { jetzt = new Date() } = {}) {
  /** @type {Array<{ name: Buffer, crc: number, groesse: number, offset: number }>} */
  const verzeichnis = [];
  let offset = 0;
  const { zeit, datum } = dosZeit(jetzt);

  /** @param {Buffer} b */
  const raus = async (b) => { await schreibe(b); offset += b.length; };

  return {
    /** @param {string} pfad @param {Buffer} inhalt */
    async datei(pfad, inhalt) {
      if (verzeichnis.length >= ZIP_MAX_EINTRAEGE) throw new Error('ZIP_ZU_VIELE_EINTRAEGE');
      const name = Buffer.from(saubererZippfad(pfad), 'utf8');
      if (offset + inhalt.length + name.length + 30 > ZIP_MAX_BYTES) throw new Error('ZIP_ZU_GROSS');
      const crc = crc32(inhalt);
      const kopf = Buffer.alloc(30);
      kopf.writeUInt32LE(0x04034b50, 0);
      kopf.writeUInt16LE(20, 4);            // Version
      kopf.writeUInt16LE(0x0800, 6);        // UTF-8-Namen
      kopf.writeUInt16LE(0, 8);             // stored
      kopf.writeUInt16LE(zeit, 10);
      kopf.writeUInt16LE(datum, 12);
      kopf.writeUInt32LE(crc, 14);
      kopf.writeUInt32LE(inhalt.length, 18);
      kopf.writeUInt32LE(inhalt.length, 22);
      kopf.writeUInt16LE(name.length, 26);
      kopf.writeUInt16LE(0, 28);
      verzeichnis.push({ name, crc, groesse: inhalt.length, offset });
      await raus(kopf); await raus(name); await raus(inhalt);
    },
    /** Schreibt das Zentralverzeichnis. Danach keine Einträge mehr. */
    async ende() {
      const start = offset;
      for (const e of verzeichnis) {
        const z = Buffer.alloc(46);
        z.writeUInt32LE(0x02014b50, 0);
        z.writeUInt16LE(20, 4); z.writeUInt16LE(20, 6);
        z.writeUInt16LE(0x0800, 8); z.writeUInt16LE(0, 10);
        z.writeUInt16LE(zeit, 12); z.writeUInt16LE(datum, 14);
        z.writeUInt32LE(e.crc, 16); z.writeUInt32LE(e.groesse, 20); z.writeUInt32LE(e.groesse, 24);
        z.writeUInt16LE(e.name.length, 28);
        z.writeUInt32LE(e.offset, 42);
        await raus(z); await raus(e.name);
      }
      const groesse = offset - start;
      if (offset > 0xFFFFFFFF) throw new Error('ZIP_ZU_GROSS');
      const ende = Buffer.alloc(22);
      ende.writeUInt32LE(0x06054b50, 0);
      ende.writeUInt16LE(verzeichnis.length, 8); ende.writeUInt16LE(verzeichnis.length, 10);
      ende.writeUInt32LE(groesse, 12); ende.writeUInt32LE(start, 16);
      await raus(ende);
    },
    get eintraege() { return verzeichnis.length; },
    get bytes() { return offset; },
  };
}
