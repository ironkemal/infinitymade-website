/**
 * Kundenbereich: Passwort-Hash und Einmal-Geheimnisse. Erste Verwendung: ./router.js.
 * scrypt läuft asynchron und höchstens zweimal parallel je Prozess — derselbe Prozess trägt die Praxissoftware.
 */
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';

const PARAM = Object.freeze({ N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
const LAENGE = 32;
const MAX_PARALLEL = 2;
let aktiv = 0;
/** @type {Array<() => void>} */
const warteschlange = [];

/** @param {string} passwort @param {Buffer} salz @returns {Promise<Buffer>} */
async function ableiten(passwort, salz) {
  // Der frei gewordene Platz wird direkt übergeben, deshalb zählt nur der Neuzugang hoch.
  if (warteschlange.length >= 40) throw Object.assign(new Error('Überlastet'), { code: 'UEBERLASTET' });
  if (aktiv >= MAX_PARALLEL) await new Promise((ok) => warteschlange.push(() => ok(undefined)));
  else aktiv++;
  try {
    return await new Promise((ok, fehler) => scrypt(passwort, salz, LAENGE, PARAM, (e, k) => (e ? fehler(e) : ok(k))));
  } finally {
    const naechster = warteschlange.shift();
    if (naechster) naechster(); else aktiv--;
  }
}

/** @param {unknown} p */
export const passwortGueltig = (p) => typeof p === 'string' && p.length >= 12 && p.length <= 128;

/** @param {string} passwort */
export async function hashePasswort(passwort) {
  const salz = randomBytes(16);
  return `scrypt$${PARAM.N}$${salz.toString('base64url')}$${(await ableiten(passwort, salz)).toString('base64url')}`;
}

const LEER_SALZ = Buffer.alloc(16);

/**
 * Prüft das Passwort. Ohne gespeicherten Hash wird trotzdem gerechnet, damit die Antwortzeit nichts verrät.
 * @param {unknown} passwort @param {string | null | undefined} gespeichert
 */
export async function pruefePasswort(passwort, gespeichert) {
  const teile = String(gespeichert || '').split('$');
  const echt = teile.length === 4 && teile[0] === 'scrypt' && teile[1] === String(PARAM.N);
  const eingabe = typeof passwort === 'string' ? passwort.slice(0, 128) : '';
  const ist = await ableiten(eingabe, echt ? Buffer.from(teile[2], 'base64url') : LEER_SALZ);
  if (!echt) return false;
  const soll = Buffer.from(teile[3], 'base64url');
  return soll.length === ist.length && timingSafeEqual(soll, ist);
}

export const neuesGeheimnis = () => randomBytes(32).toString('base64url');
/** @param {string} wert */
export const sha256 = (wert) => createHash('sha256').update(wert).digest('hex');
