/**
 * diktat-wav.js — Aufnahme des Browsers in das eine Format wandeln, das der lokale Diktat-Dienst der Box annimmt:
 * WAV, PCM 16 Bit, mono, 16 kHz (24.12.2026). So braucht der Server keinen allgemeinen Mediendekoder.
 */
export const DIKTAT_RATE = 16000;

/**
 * Mehrere Kanäle zu einem mischen. Rein und testbar.
 * @param {Float32Array[]} kanaele
 */
export function mischeMono(kanaele) {
  if (kanaele.length === 1) return kanaele[0];
  const aus = new Float32Array(kanaele[0]?.length || 0);
  for (const k of kanaele) for (let i = 0; i < aus.length; i++) aus[i] += k[i] / kanaele.length;
  return aus;
}

/**
 * @param {Float32Array} werte Abtastwerte −1 … 1 bei 16 kHz
 * @returns {ArrayBuffer}
 */
export function kodiereWav(werte) {
  const puffer = new ArrayBuffer(44 + werte.length * 2);
  const v = new DataView(puffer);
  /** @param {number} o @param {string} t */
  const text = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  text(0, 'RIFF'); v.setUint32(4, 36 + werte.length * 2, true); text(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, DIKTAT_RATE, true); v.setUint32(28, DIKTAT_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, werte.length * 2, true);
  for (let i = 0; i < werte.length; i++) {
    const s = Math.max(-1, Math.min(1, werte[i]));
    v.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true);
  }
  return puffer;
}

/**
 * @param {Blob} aufnahme
 * @returns {Promise<Blob>}
 */
export async function wandleInWav(aufnahme) {
  // decodeAudioData rechnet auf die Rate des Kontexts um — deshalb ein Kontext mit 16 kHz.
  const kontext = new OfflineAudioContext(1, 1, DIKTAT_RATE);
  const ton = await kontext.decodeAudioData(await aufnahme.arrayBuffer());
  const kanaele = Array.from({ length: ton.numberOfChannels }, (_, i) => ton.getChannelData(i));
  return new Blob([kodiereWav(mischeMono(kanaele))], { type: 'audio/wav' });
}
