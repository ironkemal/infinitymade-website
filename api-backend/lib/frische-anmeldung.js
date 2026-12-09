/**
 * frische-anmeldung.js — war die letzte echte Anmeldung dieser Sitzung vor höchstens N Minuten? (Phase E, 09.12.2026)
 *
 * Warum: Eine vergessene Kiosk-PIN ließ sich nicht zurücksetzen (Ändern verlangt die alte PIN). Zurücksetzen ohne
 * alte PIN darf nur, wer sich gerade neu angemeldet hat — sonst könnte jede:r am entsperrten Praxis-PC die PIN einer
 * fremden Sitzung überschreiben.
 *
 * Quelle ist der `amr`-Claim des Supabase-Zugriffstokens (Zeitpunkt der Anmeldemethode dieser Sitzung). Er bleibt beim
 * Token-Refresh gleich (live gemessen 09.12.2026), anders als `iat`. Nicht `last_sign_in_at`: das gilt je Person, eine
 * Anmeldung am anderen Gerät würde diese Sitzung „frisch“ machen (guvenlik W-E-KIOSK-1).
 *
 * Nur NACH `supabase.auth.getUser(token)` aufrufen: die Funktion prüft keine Signatur, sie liest den schon geprüften Token.
 * Erste Verwendung: `POST /api/kiosk/pin/reset` in api-backend/server.js.
 */

export const REAUTH_MINUTEN = 10;

/**
 * @param {string|null|undefined} token  geprüfter Bearer-Token
 * @param {{ jetztMs?: number, maxMinuten?: number }} [opt]
 * @returns {boolean}
 */
export function anmeldungFrisch(token, { jetztMs = Date.now(), maxMinuten = REAUTH_MINUTEN } = {}) {
  if (typeof token !== 'string') return false;
  const teile = token.split('.');
  if (teile.length !== 3) return false;
  let claims;
  try { claims = JSON.parse(Buffer.from(teile[1], 'base64url').toString('utf8')); } catch { return false; }
  const amr = Array.isArray(claims?.amr) ? claims.amr : [];
  const zeiten = amr.map((e) => Number(e?.timestamp)).filter((z) => Number.isFinite(z) && z > 0);
  if (!zeiten.length) return false;
  const juengste = Math.max(...zeiten) * 1000;
  // Kleine Uhrabweichung nach vorn erlauben, nicht mehr.
  return juengste <= jetztMs + 60_000 && jetztMs - juengste <= maxMinuten * 60_000;
}
