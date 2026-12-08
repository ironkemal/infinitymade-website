/**
 * meet-regel.js — Darf für diese Leistung ein Google-Meet-Link entstehen?
 *
 * DSGVO-Audit 08.12.2026 (compliance/legal-reviews/2026-12-08-dsgvo-gesamt.md,
 * Empfehlung legal-de, vorläufig entschieden unter Melih-GO 08.12.2026):
 * Videotherapie zulasten der GKV nur über zertifizierte Videodienste nach den
 * § 125-SGB-V-Verträgen; Google Meet ist dafür nicht gelistet. Für Kassenleistungen
 * entsteht deshalb kein Meet-Link. Privat/Selbstzahler/BG bleiben wie bisher
 * (dort trägt die Praxis die Verantwortung für ihren Workspace-AVV).
 *
 * Kassenleistung = `kostentraeger_typ === 'gkv'` oder — für alte Leistungen ohne
 * Typ — eine eingetragene GKV-Positionsnummer.
 */

/**
 * @param {{ is_online_meeting?: boolean|null, kostentraeger_typ?: string|null, gkv_position_nr?: string|null } | null | undefined} service
 * @returns {boolean}
 */
export function meetErlaubt(service) {
  if (!service || service.is_online_meeting !== true) return false;
  if (service.kostentraeger_typ === 'gkv') return false;
  if (!service.kostentraeger_typ && String(service.gkv_position_nr || '').trim() !== '') return false;
  return true;
}
