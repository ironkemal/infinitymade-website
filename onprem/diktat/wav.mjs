// Strenger WAV-Leser + Zerlegung langer Aufnahmen. Rein, ohne Abhängigkeiten, testbar.
//
// Der Browser liefert genau EIN Format: RIFF/WAVE, PCM16, mono, 16 kHz. Alles andere wird
// abgelehnt — bewusst kein ffmpeg: ein allgemeiner Mediendekoder wäre die größte Angriffsfläche.

export const RATE = 16000;
export const MAX_SEKUNDEN = 185; // 3 Minuten + Rundung

export class WavFehler extends Error {}

/**
 * @param {Buffer} buf
 * @returns {Float32Array}
 */
export function leseWav(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 44) throw new WavFehler('zu kurz');
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') throw new WavFehler('kein WAV');
  let pos = 12;
  let fmtOk = false;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('latin1', pos, pos + 4);
    const laenge = buf.readUInt32LE(pos + 4);
    const start = pos + 8;
    if (start + laenge > buf.length) throw new WavFehler('Blocklänge passt nicht');
    if (id === 'fmt ') {
      if (laenge < 16) throw new WavFehler('fmt zu kurz');
      fmtOk = buf.readUInt16LE(start) === 1 && buf.readUInt16LE(start + 2) === 1
        && buf.readUInt32LE(start + 4) === RATE && buf.readUInt16LE(start + 14) === 16;
      if (!fmtOk) throw new WavFehler('nur PCM16 mono 16 kHz');
    } else if (id === 'data') {
      if (!fmtOk) throw new WavFehler('fmt fehlt');
      if (laenge % 2 !== 0) throw new WavFehler('ungerade Datenlänge');
      const n = laenge / 2;
      if (n > RATE * MAX_SEKUNDEN) throw new WavFehler('zu lang');
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readInt16LE(start + i * 2) / 32768;
      return out;
    }
    pos = start + laenge + (laenge % 2);
  }
  throw new WavFehler('keine Daten');
}

/**
 * Zerlegt lange Aufnahmen an der leisesten Stelle zwischen `min` und `max` Sekunden.
 * Grund: der Speicherbedarf des Modells wächst mit der Länge (gemessen: 16 s → 0,9 GB, 60 s → 1,35 GB).
 *
 * @param {Float32Array} x
 * @param {{min?: number, max?: number}} [opt] Sekunden
 * @returns {Float32Array[]}
 */
export function zerlege(x, { min = 14, max = 24 } = {}) {
  const teile = [];
  const fenster = Math.round(RATE * 0.2);
  const schritt = Math.round(RATE * 0.05);
  let von = 0;
  while (x.length - von > max * RATE) {
    let best = von + max * RATE;
    let leise = Infinity;
    for (let s = von + min * RATE; s + fenster <= von + max * RATE; s += schritt) {
      let e = 0;
      for (let i = s; i < s + fenster; i++) e += x[i] * x[i];
      if (e < leise) { leise = e; best = s + (fenster >> 1); }
    }
    teile.push(x.subarray(von, best));
    von = best;
  }
  if (x.length > von) teile.push(x.subarray(von));
  return teile;
}
