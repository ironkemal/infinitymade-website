/**
 * Zusatzzeile der Rezeptvorderseite (S11): Eine Logopädie-Praxis druckt nie den unveränderten Physio-Standard.
 * Eigene Texte bleiben; die gespeicherte Vorlage wird nicht geändert. Browser-Gegenstück: module/vorlagen-logo.js.
 *
 * Erste Verwendung: billing/api/abrechnung.routes.js (GET /prescription/:id/rechnung?type=rezeptvorderseite).
 *
 * @param {string | null | undefined} zusatz   `content_json.praxis_zusatz`
 * @param {string | null | undefined} sektor   Fachbereich der Praxis
 * @returns {string | null}
 */
export function praxisZusatzFuer(zusatz, sektor) {
  if (sektor === 'logopaedie' && zusatz === 'Physiotherapie & Manuelle Therapie') return 'Logopädie';
  return zusatz || null;
}
