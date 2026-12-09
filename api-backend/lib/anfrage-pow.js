/**
 * anfrage-pow.js — Rechenaufgabe (Proof-of-Work, ALTCHA-Typ) vor der öffentlichen Terminanfrage (guvenlik S-06, Ops #394).
 *
 * Warum: Rate-Limits je Adresse und der Tagesdeckel je Praxis halten eine Flut aus vielen Adressen nicht auf — sie
 * leert den Deckel und die Praxis bekommt Unsinn. Eine Rechenaufgabe kostet einen echten Menschen ~1 Sekunde, eine
 * Flut aber Rechenzeit je Anfrage. Kein Drittanbieter-Captcha, kein CDN (G8): der eigene Server stellt und prüft.
 *
 * Ablauf: `stelleAufgabe()` → Client sucht `number` mit sha256(salt + number) == challenge → `pruefeLoesung()` prüft
 * Signatur (HMAC, zeitkonstant), Ablauf und Rechnung. Einmaligkeit prüft der Aufrufer in der DB (Tabelle
 * `anfrage_pow_verbrauch`, clusterweit — die Box hat kein Redis). Rein, ohne DB und ohne Netz.
 *
 * guvenlik 09.12.2026 (kein Veto, Auflagen): Salt endet mit `&`, `expires` hat genau 10 Ziffern, `number` 1–7 Ziffern —
 * sonst ließen sich Ziffern von `number` nach `expires` schieben (ALTCHA-Splicing, CVE-2025-68113). Ablauf höchstens
 * 15 Minuten. Keine Bindung an die Praxis (Aufgaben sind kostenlos, sie brächte nichts). PoW hält Skripte ohne Löser
 * ab, nicht einen gezielten Angreifer mit vielen Adressen — S-06 bleibt teilweise offen (S-55 Mail-Bündelung).
 *
 * Erste Verwendung: api-backend/server.js (`GET /api/booking-request/challenge`, `POST /api/booking-request/create`).
 */
import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

export const POW_GUELTIG_SEK = 10 * 60;
export const POW_MAX_STANDARD = 100_000;
const POW_MAX_UNTEN = 10_000;
const POW_MAX_OBEN = 1_000_000;
const POW_ABLAUF_HOECHSTENS_MS = 15 * 60 * 1000;
const SALT = /^[0-9a-f]{32}\?expires=(\d{10})&$/;

/** @param {string} s */
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
/** @param {string} geheimnis @param {string} s */
const hmac = (geheimnis, s) => createHmac('sha256', geheimnis).update(s).digest('hex');

/**
 * Schwierigkeit aus der Umgebung, begrenzt; ohne Angabe der Standard.
 * @param {unknown} wert
 */
export function powMax(wert) {
  const n = Number(wert);
  if (!Number.isInteger(n)) return POW_MAX_STANDARD;
  return Math.min(POW_MAX_OBEN, Math.max(POW_MAX_UNTEN, n));
}

/**
 * Geheimnis: eigenes Env (mindestens 32 Zeichen, sonst Startabbruch), sonst zur Laufzeit aus dem Service-Schlüssel
 * abgeleitet (kein neuer Pflichtwert, nie im Image).
 * @param {{ ANFRAGE_POW_SECRET?: string, SUPABASE_SERVICE_ROLE_KEY?: string }} env
 */
export function powGeheimnis(env) {
  const eigenes = String(env.ANFRAGE_POW_SECRET || '');
  if (eigenes && eigenes.length < 32) throw new Error('ANFRAGE_POW_SECRET_ZU_KURZ');
  if (eigenes) return eigenes;
  const basis = String(env.SUPABASE_SERVICE_ROLE_KEY || '');
  if (!basis) throw new Error('POW_GEHEIMNIS_FEHLT');
  return hmac(basis, 'praxura-anfrage-pow-v1');
}

/**
 * @param {{ geheimnis: string, max?: number, jetzt?: number }} opts
 */
export function stelleAufgabe({ geheimnis, max = POW_MAX_STANDARD, jetzt = Date.now() }) {
  const ablauf = Math.floor(jetzt / 1000) + POW_GUELTIG_SEK;
  const salt = `${randomBytes(16).toString('hex')}?expires=${ablauf}&`;
  const challenge = sha256(salt + randomInt(0, max + 1));
  return { algorithm: 'SHA-256', challenge, maxnumber: max, salt, signature: hmac(geheimnis, challenge) };
}

/**
 * Prüft eine Lösung. Einmaligkeit (DB) prüft der Aufrufer mit `challenge` und `laeuftAb`.
 * @param {unknown} pow  base64(JSON) oder Objekt {algorithm, challenge, number, salt, signature}
 * @param {{ geheimnis: string, max?: number, jetzt?: number }} opts
 * @returns {{ ok: true, challenge: string, laeuftAb: string } | { ok: false, code: 'POW_ERFORDERLICH' | 'POW_UNGUELTIG' | 'POW_ABGELAUFEN' }}
 */
export function pruefeLoesung(pow, { geheimnis, max = POW_MAX_OBEN, jetzt = Date.now() }) {
  if (pow == null || pow === '') return { ok: false, code: 'POW_ERFORDERLICH' };
  /** @type {any} */
  let p = pow;
  if (typeof pow === 'string') {
    if (pow.length > 1024) return { ok: false, code: 'POW_UNGUELTIG' };
    try { p = JSON.parse(Buffer.from(pow, 'base64').toString('utf8')); } catch { return { ok: false, code: 'POW_UNGUELTIG' }; }
  }
  if (!p || typeof p !== 'object' || p.algorithm !== 'SHA-256') return { ok: false, code: 'POW_UNGUELTIG' };
  const { challenge, salt, signature } = p;
  const zahl = String(p.number ?? '');
  if (typeof challenge !== 'string' || !/^[0-9a-f]{64}$/.test(challenge)) return { ok: false, code: 'POW_UNGUELTIG' };
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/.test(signature)) return { ok: false, code: 'POW_UNGUELTIG' };
  const m = typeof salt === 'string' ? SALT.exec(salt) : null;
  if (!m) return { ok: false, code: 'POW_UNGUELTIG' };
  if (!/^\d{1,7}$/.test(zahl) || Number(zahl) > max) return { ok: false, code: 'POW_UNGUELTIG' };
  const soll = Buffer.from(hmac(geheimnis, challenge), 'hex');
  if (!timingSafeEqual(soll, Buffer.from(signature, 'hex'))) return { ok: false, code: 'POW_UNGUELTIG' };
  const ablaufMs = Number(m[1]) * 1000;
  if (ablaufMs < jetzt) return { ok: false, code: 'POW_ABGELAUFEN' };
  if (sha256(salt + zahl) !== challenge) return { ok: false, code: 'POW_UNGUELTIG' };
  return { ok: true, challenge, laeuftAb: new Date(Math.min(ablaufMs, jetzt + POW_ABLAUF_HOECHSTENS_MS)).toISOString() };
}

/** Text für die Antwort; der Client löst bei jedem dieser Codes einmal still neu. */
export const POW_FEHLERTEXT = Object.freeze({
  POW_ERFORDERLICH: 'Die Sicherheitsprüfung fehlt. Bitte senden Sie die Anfrage erneut.',
  POW_UNGUELTIG: 'Die Sicherheitsprüfung ist ungültig. Bitte senden Sie die Anfrage erneut.',
  POW_ABGELAUFEN: 'Die Sicherheitsprüfung ist abgelaufen. Bitte senden Sie die Anfrage erneut.',
  POW_VERBRAUCHT: 'Diese Anfrage wurde bereits gesendet. Bitte senden Sie sie erneut.',
});

/**
 * Einmaligkeit: merkt die Aufgabe bis zu ihrem Ablauf (Tabelle `anfrage_pow_verbrauch`, nur Service-Rolle) und
 * räumt dabei Abgelaufenes ab. Doppelte Aufgabe → `POW_VERBRAUCHT` (409). Andere DB-Fehler wirft sie.
 * @param {any} sb Supabase-Client mit Service-Rolle
 * @param {{ challenge: string, laeuftAb: string }} loesung Ergebnis von `pruefeLoesung`
 * @param {number} [jetzt]
 * @returns {Promise<{ ok: true } | { ok: false, code: 'POW_VERBRAUCHT' }>}
 */
export async function verbraucheLoesung(sb, { challenge, laeuftAb }, jetzt = Date.now()) {
  const weg = await sb.from('anfrage_pow_verbrauch').delete().lt('laeuft_ab', new Date(jetzt).toISOString());
  if (weg?.error) console.warn('[anfrage-pow] Aufräumen:', weg.error.code || 'Fehler');
  const { error } = await sb.from('anfrage_pow_verbrauch').insert({ challenge, laeuft_ab: laeuftAb });
  if (!error) return { ok: true };
  if (error.code === '23505') return { ok: false, code: 'POW_VERBRAUCHT' };
  throw error;
}
