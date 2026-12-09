/**
 * anwesenheit-ziel.js — Für wen wird gestempelt? (09.12.2026, guvenlik-Auflagen)
 *
 * Ohne `employee_id` für sich selbst. Für eine andere Person nur die Inhaber:in und nur für ein
 * aktives Mitarbeiterkonto der eigenen Praxis. Rolle und Mandant kommen aus `req.auth`, nie aus
 * dem Anfragetext. Alle Ablehnungen eines fremden Ziels antworten gleich (404), damit sich nicht
 * ausprobieren lässt, welche Konten es gibt.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NICHT_GEFUNDEN = { status: 404, error: 'Mitarbeiter nicht gefunden' };

/**
 * @param {any} sb Supabase-Client (Service Role)
 * @param {{ auth: { userId: string, tenantId?: string | null, role?: string | null }, zielId?: unknown }} o
 * @returns {Promise<{ userId: string, fremd: boolean } | { status: number, error: string }>}
 */
export async function anwesenheitZiel(sb, { auth, zielId }) {
  if (zielId === undefined || zielId === null || zielId === auth.userId) return { userId: auth.userId, fremd: false };
  if (auth.role !== 'owner' || auth.userId !== auth.tenantId) return { status: 403, error: 'Nur die Praxisleitung kann für andere eintragen' };
  if (typeof zielId !== 'string' || !UUID.test(zielId)) return NICHT_GEFUNDEN;
  const { data, error } = await sb.from('profiles').select('id, owner_id, role, is_active, plan_status').eq('id', zielId).maybeSingle();
  if (error) return { status: 500, error: 'Mitarbeiter konnte nicht geprüft werden' };
  if (!data || data.role !== 'employee' || data.owner_id !== auth.userId || data.is_active === false || data.plan_status === 'deleted') {
    return NICHT_GEFUNDEN;
  }
  return { userId: data.id, fremd: true };
}
