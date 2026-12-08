// Verkaufte Pakete der Praxura Box: einzige Quelle fuer Namen und Behandler-Hoechstwerte.
// Quelle: praxura.de (Preisabschnitt: Solo 1, Praxis 2-5, Team 6-10 Behandler:innen, darueber oder bei mehreren
// Standorten individuelles Angebot) und LIZENZ-VERTRAG.md. Preise stehen bewusst nicht hier (Projektregel).
// Reine Daten, kein Netz, keine Datenbank. Die SaaS-Altnamen (starter/professional/klinik/enterprise) stehen in
// lib/entitlements.js und bleiben bis 01.03.2027 unveraendert (Melih 08.12.2026).

/** @typedef {'solo'|'praxis'|'team'} PaketId */

/** Hoechstzahl Behandler:innen und Standorte je Paket (Standardfall; Abweichung nur per Individualangebot). */
export const BOX_PAKETE = Object.freeze({
  solo:   Object.freeze({ name: 'Solo',   max_behandler: 1,  max_standorte: 1 }),
  praxis: Object.freeze({ name: 'Praxis', max_behandler: 5,  max_standorte: 1 }),
  team:   Object.freeze({ name: 'Team',   max_behandler: 10, max_standorte: 1 }),
});

/** Ab dieser Behandlerzahl gibt es kein Standardpaket mehr (individuelles Angebot). */
export const INDIVIDUELL_AB_BEHANDLER = 11;

/** @param {unknown} id @returns {id is PaketId} */
export function istBoxPaket(id) {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(BOX_PAKETE, id);
}

/**
 * Kleinstes Standardpaket fuer eine Behandlerzahl; null = individuelles Angebot (oder ungueltige Zahl).
 * @param {number} anzahl
 * @returns {PaketId | null}
 */
export function paketFuerBehandler(anzahl) {
  if (!Number.isInteger(anzahl) || anzahl < 1) return null;
  for (const [id, p] of Object.entries(BOX_PAKETE)) {
    if (anzahl <= p.max_behandler) return /** @type {PaketId} */ (id);
  }
  return null;
}
