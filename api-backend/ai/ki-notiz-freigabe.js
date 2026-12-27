/**
 * ki-notiz-freigabe.js — Betreiber-Schalter für die sprachliche Überarbeitung von Behandlungsnotizen (27.12.2026).
 *
 * Behandlungsnotizen enthalten Diagnosen. legal-de und guvenlik (S-109) lassen den Weg über Azure deshalb nur mit
 * erfundenen Patienten in ausdrücklich genannten Testkonten zu. AI_NOTIZ_MANDANTEN = Mandanten-IDs, mit Komma getrennt.
 * Leer oder ein einziger ungültiger Eintrag → für alle gesperrt. Lizenz und AI_ALLOW_FREETEXT öffnen diese Tür NICHT.
 */
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const NOTIZ_TASK = 'notiz-korrektur';

/**
 * @param {unknown} tenantId
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function notizKorrekturFreigegeben(tenantId, env = process.env) {
  const roh = String(env.AI_NOTIZ_MANDANTEN || '').trim().toLowerCase();
  if (!roh || typeof tenantId !== 'string') return false;
  const liste = roh.split(',').map((s) => s.trim());
  return liste.every((s) => RE_UUID.test(s)) && liste.includes(tenantId.toLowerCase());
}
