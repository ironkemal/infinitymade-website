/**
 * ki-notiz-freigabe.js — Betreiber-Schalter für die sprachliche Überarbeitung von Behandlungsnotizen (27.12.2026).
 *
 * Behandlungsnotizen enthalten Diagnosen. legal-de und guvenlik (S-109) lassen den Weg über Azure deshalb nur mit
 * erfundenen Patienten in ausdrücklich genannten Testkonten zu. AI_NOTIZ_MANDANTEN = Mandanten-IDs, mit Komma getrennt.
 * Leer oder ein einziger ungültiger Eintrag → für alle gesperrt. Lizenz und AI_ALLOW_FREETEXT öffnen diese Tür NICHT.
 *
 * Zweiter Weg (30.12.2026, vorübergehend, O-302): Kemals eigene Testbox, genau eine feste Adresse, befristet. Vorschau, Maskierung,
 * Inhaber-Freigabe, Sperren und Inhaltsprüfung gelten dort unverändert. Alle anderen Boxen bleiben zu.
 */
const TESTBOX = 'https://tinte-baum-60.box.praxura.de';
const TESTBOX_BIS = Date.parse('2027-01-31T23:59:59Z');
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const NOTIZ_TASK = 'notiz-korrektur';

/**
 * @param {unknown} tenantId
 * @param {Record<string, string | undefined>} [env]
 * @param {number} [jetzt]
 * @returns {boolean}
 */
export function notizKorrekturFreigegeben(tenantId, env = process.env, jetzt = Date.now()) {
  if (typeof tenantId === 'string' && RE_UUID.test(tenantId.toLowerCase()) && env.SUPABASE_PUBLIC_URL && env.SITE_URL === TESTBOX && jetzt <= TESTBOX_BIS) return true;
  const roh = String(env.AI_NOTIZ_MANDANTEN || '').trim().toLowerCase();
  if (!roh || typeof tenantId !== 'string') return false;
  const liste = roh.split(',').map((s) => s.trim());
  return liste.every((s) => RE_UUID.test(s)) && liste.includes(tenantId.toLowerCase());
}
