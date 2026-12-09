/**
 * anwesenheit-ziel.js — Für wen wird gestempelt? (09.12.2026, guvenlik-Auflagen)
 *
 * Ohne `employee_id` für sich selbst. Für eine andere Person nur die Inhaber:in und nur für ein
 * aktives Mitarbeiterkonto der eigenen Praxis. Rolle und Mandant kommen aus `req.auth`, nie aus
 * dem Anfragetext. Alle Ablehnungen eines fremden Ziels antworten gleich (404), damit sich nicht
 * ausprobieren lässt, welche Konten es gibt.
 */
import { KONTO_ZUGANG_FELDER, pruefeKontoZugang } from './konto-zugang.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NICHT_GEFUNDEN = { status: 404, error: 'Mitarbeiter nicht gefunden' };

/**
 * Darf diese Sitzung für andere stempeln? Meldet GET /api/attendance/today an die App, damit sie
 * Knöpfe für andere nur anbietet, wenn der Server sie auch kennt (sonst stempelt ein älterer
 * Server die Inhaber:in selbst).
 * @param {{ userId?: string | null, tenantId?: string | null, role?: string | null } | null | undefined} auth
 */
export function darfFremdStempeln(auth) {
  return !!auth?.userId && auth.role === 'owner' && auth.userId === auth.tenantId;
}

/**
 * @param {any} sb Supabase-Client (Service Role)
 * @param {{ auth: { userId: string, tenantId?: string | null, role?: string | null }, zielId?: unknown }} o
 * @returns {Promise<{ userId: string, fremd: boolean } | { status: number, error: string }>}
 */
export async function anwesenheitZiel(sb, { auth, zielId }) {
  if (zielId === undefined || zielId === null || zielId === auth.userId) return { userId: auth.userId, fremd: false };
  if (!darfFremdStempeln(auth)) return { status: 403, error: 'Nur die Praxisleitung kann für andere eintragen' };
  if (typeof zielId !== 'string' || !UUID.test(zielId)) return NICHT_GEFUNDEN;
  const { data, error } = await sb.from('profiles').select(KONTO_ZUGANG_FELDER).eq('id', zielId).maybeSingle();
  if (error) return { status: 500, error: 'Mitarbeiter konnte nicht geprüft werden' };
  // Dieselbe Regel wie beim Anmelden: nur wer sich selbst einstempeln dürfte (is_active strikt true).
  const zugang = data ? pruefeKontoZugang(data, zielId) : null;
  if (!zugang?.ok || zugang.role !== 'employee' || zugang.tenantId !== auth.userId) return NICHT_GEFUNDEN;
  return { userId: data.id, fremd: true };
}
