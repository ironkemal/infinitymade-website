// Box oder SaaS? EIN Signal: SUPABASE_PUBLIC_URL ist nur in der Box gesetzt (onprem, O-16/O-145).
export function istKutu() { return !!process.env.SUPABASE_PUBLIC_URL; }

// Express-Middleware fuer Box-only-Endpunkte: im SaaS 404, als gaebe es die
// Route nicht (auch mit gueltigem Token). Vorher je eine Kopie in
// routes/status.js und routes/ueber.js (Kemal 11.10.2026: eine Stelle).
/**
 * @param {unknown} req
 * @param {{ status: (code: number) => { json: (body: unknown) => unknown } }} res
 * @param {() => unknown} next
 */
export const nurKutu = (req, res, next) => (istKutu() ? next() : res.status(404).json({ error: 'Not found' }));

// Plan, mit dem der Box-Inhaber geboren wird (KHS K-2, onprem O-147, 02.10.2026).
// Vorher entstand er mit den Spaltendefaults starter/pending — das §302-Menue
// blieb in der Box unsichtbar. Richtung: jedes Paket bekommt Abrechnung; Paket/
// Preis wird spaeter festgelegt und haengt dann an der Lizenz — dann aendert
// sich NUR diese Zeile. Geschrieben ausschliesslich per service_role
// (setup/router.js), der profiles-Sperrtrigger aus 0053 laesst das durch.
export const KUTU_OWNER_PLAN = Object.freeze({ plan: 'professional', plan_status: 'active' });

// Nur-Lesen gekündigter Praxen (Melih 08.12.2026, 0170, onprem O-279 Auflage 4): EINE Stelle, die
// plan_status deutet. Box: nie (Lizenz regelt dort, plan_status pflegt niemand).
// Gleiche Werte wie public.mandant_schreibbar() in der Datenbank.
export const NUR_LESEN_PLAN_STATUS = Object.freeze(['canceled', 'expired', 'deleted']);
/** @param {unknown} planStatus  plan_status der Inhaberin/des Inhabers der Praxis */
export function praxisNurLesen(planStatus) {
  return !istKutu() && typeof planStatus === 'string' && NUR_LESEN_PLAN_STATUS.includes(planStatus);
}

// Basisadresse der Oberflaeche fuer Links, die der Server baut (Mails,
// OAuth-Redirects) — KHS K2.8, onprem O-150. Box: SITE_URL (compose reicht es
// an `api` durch). SaaS: keine der beiden Variablen gesetzt → wie bisher
// app.praxura.de. ⛔ Bewusst NICHT aus Origin/Host der Anfrage: ein Mail-Link
// aus einem Kopfzeilenwert waere per Host-Header-Injection vergiftbar.
export function appBaseUrl() {
  const roh = (process.env.SITE_URL || process.env.APP_BASE_URL || '').trim();
  return (roh || 'https://app.praxura.de').replace(/\/+$/, '');
}
