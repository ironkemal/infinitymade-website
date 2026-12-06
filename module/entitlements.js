// Berechtigungen der Praxis (Paket, Grenzen, Nutzung) — Oberflaechen-Seite von GET /api/entitlements.
// Der Server entscheidet und setzt Grenzen durch; dieses Modul zeigt nur an und haelt EINEN Stand
// (ersetzt PLAN_EMPLOYEE_LIMITS/ENTERPRISE_PLANS in dashboard.js).

/** @type {any} */
let stand = null;

/** Nach dem Anmelden einmal laden. Fehler sind nicht fatal: dann gilt der sichere Vorgabewert. */
export async function entitlementsLaden({ apiBase, token, fetchImpl = fetch }) {
  stand = null;
  if (!token) return null;
  try {
    const r = await fetchImpl(`${apiBase}/entitlements`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return null;
    stand = await r.json();
  } catch {
    stand = null;
  }
  return stand;
}

/** Aktueller Stand oder null (noch nicht geladen / nicht erreichbar). */
export function entitlements() {
  return stand;
}

/**
 * Duerfen mehrere Standorte angelegt/genutzt werden?
 * Vor dem Laden: Box = ja (wie bisher), SaaS = nein (sicherer Vorgabewert).
 * @param {boolean} istKutu
 */
export function mehrereStandorteErlaubt(istKutu) {
  return stand ? stand.mehrere_standorte === true : istKutu === true;
}

/** Nur fuer Tests. */
export function entitlementsZuruecksetzen() {
  stand = null;
}
