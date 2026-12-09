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

/**
 * Zeigt die Oberflaeche die §302-Abrechnung? Server-Wert (S-80), Rueckfall = bisherige Planregel
 * (aelterer Server ohne Feld oder Stand noch nicht geladen).
 * @param {boolean} planRegel Ergebnis der bisherigen Plan-Pruefung
 */
export function abrechnung302Erlaubt(planRegel) {
  return stand && typeof stand.abrechnung302 === 'boolean' ? stand.abrechnung302 : planRegel === true;
}

/** Nur fuer Tests. */
export function entitlementsZuruecksetzen() {
  stand = null;
}

/**
 * Klartext fuer Fehler beim Anlegen eines Standorts (DB-Sperre 0149). Alles andere: Rueckfalltext.
 * @param {{ message?: string } | null | undefined} error
 * @param {string} rueckfall
 * @returns {string}
 */
export function standortFehlerText(error, rueckfall) {
  const m = String(error?.message || '');
  if (m.includes('STANDORT_LIMIT')) return 'Standort-Limit erreicht: Ihr Lizenzpaket umfasst keine weiteren Standorte. Bitte Lizenz prüfen.';
  if (m.includes('LIZENZ_GESPERRT')) return 'Die Lizenz erlaubt derzeit keine neuen Standorte. Bitte Lizenz prüfen.';
  // 0153: Ist die Standortfreigabe aktiv, legt nur Praxura Zusatzstandorte an (Konsey 07.12.2026, Ops #401).
  if (m.includes('STANDORT_OPS_FREIGABE_ERFORDERLICH')) return 'Weitere Standorte richtet Praxura für Sie ein. Bitte melden Sie sich beim Support.';
  return rueckfall;
}
