/**
 * anfrage-pow.js — Rechenaufgabe vor der öffentlichen Terminanfrage lösen (guvenlik S-06, Ops #394).
 *
 * Der Server stellt eine Aufgabe (`GET /api/booking-request/challenge`): finde die Zahl `n` mit
 * sha256(salt + n) == challenge. Ein Mensch merkt davon ~1 Sekunde, eine Flut zahlt Rechenzeit je Anfrage.
 * Gerechnet wird mit `crypto.subtle` in einer asynchronen Schleife mit Pausen — die Oberfläche bleibt bedienbar,
 * ein Worker ist nicht nötig. Kein Drittanbieter, kein CDN (G8).
 *
 * guvenlik-Auflage 6: schon beim Öffnen des Formulars vorrechnen; ist die Lösung abgelaufen oder schon verbraucht,
 * einmal still neu lösen statt „Seite neu laden“ (ein Formular mit Upload kann länger als 10 Minuten dauern).
 *
 * Übergang (onprem O-278): Antwortet `/challenge` mit 404, läuft noch der alte Server (Vercel und Backend-Image
 * landen nicht gleichzeitig) — dann ohne Lösung senden. Der neue Server antwortet dort nie 404, die Prüfung bleibt hart.
 *
 * Erste Verwendung: booking-request.js (eigene Anfrageseite) und widget/booking-widget.js (iframe).
 */

/** Lösungen, die älter sind, werden nicht mehr geschickt (Server: Ablauf nach 10 Minuten). */
const VORRAT_HOECHSTENS_MS = 8 * 60 * 1000;
/** Fehlercodes des Servers, nach denen eine frische Lösung hilft. */
const POW_CODES = new Set(['POW_ERFORDERLICH', 'POW_UNGUELTIG', 'POW_ABGELAUFEN', 'POW_VERBRAUCHT']);

/** @param {string} hex */
function hexZuBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** @param {string} s */
const standardDigest = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));

/**
 * Sucht die Lösung. Gibt den Wert für das Feld `pow` (base64 JSON) zurück, oder `null`, wenn es keine gibt.
 * @param {{ algorithm: string, challenge: string, maxnumber: number, salt: string, signature: string }} aufgabe
 * @param {{ digest?: (s: string) => Promise<Uint8Array>, pauseAlle?: number }} [opts]
 * @returns {Promise<string|null>}
 */
export async function loeseAufgabe(aufgabe, { digest = standardDigest, pauseAlle = 1000 } = {}) {
  if (aufgabe?.algorithm !== 'SHA-256' || !/^[0-9a-f]{64}$/.test(String(aufgabe.challenge || ''))) return null;
  const ziel = hexZuBytes(aufgabe.challenge);
  const max = Math.min(Number(aufgabe.maxnumber) || 0, 1_000_000);
  for (let n = 0; n <= max; n++) {
    const h = await digest(aufgabe.salt + n);
    let gleich = h.length === ziel.length;
    for (let i = 0; gleich && i < ziel.length; i++) gleich = h[i] === ziel[i];
    if (gleich) {
      const loesung = { algorithm: aufgabe.algorithm, challenge: aufgabe.challenge, number: n, salt: aufgabe.salt, signature: aufgabe.signature };
      return btoa(JSON.stringify(loesung));
    }
    if (n % pauseAlle === pauseAlle - 1) await new Promise((r) => setTimeout(r, 0));
  }
  return null;
}

/**
 * Vorrat für genau eine Lösung: `starte()` beim Öffnen, `nimm()` beim Absenden (verbraucht sie).
 * @param {{ holeAufgabe: () => Promise<any>, digest?: (s: string) => Promise<Uint8Array>, jetzt?: () => number }} opts
 */
export function powVorrat({ holeAufgabe, digest, jetzt = Date.now }) {
  /** @type {Promise<string|null>|null} */
  let laufend = null;
  let seit = 0;
  const starte = () => {
    seit = jetzt();
    const p = (async () => {
      let aufgabe;
      try {
        aufgabe = await holeAufgabe();
      } catch (e) {
        if (/** @type {any} */ (e)?.status === 404) return null;   // alter Server ohne Rechenaufgabe
        throw e;
      }
      const pow = await loeseAufgabe(aufgabe, digest ? { digest } : {});
      if (!pow) throw new Error('POW_UNGELOEST');
      return pow;
    })();
    p.catch(() => {});   // Fehler erst beim Absenden zeigen
    laufend = p;
    return p;
  };
  return {
    starte,
    /** @returns {Promise<string|null>} `null` nur beim alten Server (404) */
    nimm() {
      const p = laufend && jetzt() - seit < VORRAT_HOECHSTENS_MS ? laufend : starte();
      laufend = null;
      return p;
    },
  };
}

/** @param {any} e */
export const istPowFehler = (e) => POW_CODES.has(String(e?.code || ''));

/**
 * Schickt mit Lösung; meldet der Server einen Rechenaufgaben-Fehler, genau einmal mit frischer Lösung neu.
 * @template T
 * @param {ReturnType<typeof powVorrat>} vorrat
 * @param {(pow: string|null) => Promise<T>} sende  `pow` ist nur beim alten Server `null` — dann Feld weglassen
 * @returns {Promise<T>}
 */
export async function sendeMitPow(vorrat, sende) {
  try {
    return await sende(await vorrat.nimm());
  } catch (e) {
    if (!istPowFehler(e)) throw e;
    return await sende(await vorrat.nimm());
  }
}
