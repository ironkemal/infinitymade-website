/**
 * Eine gemeinsame Abbildung Nutzlast → Regelmotor, für Anlegen und Ändern.
 *
 * @param {any} rezept   `rezept` aus der Anfrage
 * @param {any} arzt     `arzt` aus der Anfrage (Ausstellungsdatum)
 * @param {string | null | undefined} geburtsdatum  des Patienten
 * @param {{ entlassmanagement?: any, entlassungsdatum?: any }} [entlass]  geprüftes Paar oder gespeicherter Stand
 * @returns {import('./validate.js').RezeptEingabe & Record<string, unknown>}
 */
export function rezeptEingabe(rezept, arzt, geburtsdatum, entlass = {}) {
  return {
    icd10: rezept.icd10,
    icd10_2: rezept.icd10_2,
    diagnose_freitext: rezept.diagnose_text,
    diagnosegruppe: rezept.diagnosegruppe,
    therapie_bereich: rezept.therapie_bereich ?? rezept.therapiebereich,
    rezept_typ: rezept.rezept_typ,
    // Fehlt der Schlüssel, wurde sie nicht erhoben; leer heißt „nicht angekreuzt“.
    leitsymptomatik: rezept.leitsymptomatik === undefined ? undefined : rezept.leitsymptomatik ?? '',
    pat_leitsymptomatik: rezept.pat_leitsymptomatik,
    heilmittel: rezept.heilmittel,
    heilmittel_position: rezept.heilmittel_position,
    heilmittel_feld_text: rezept.heilmittel_feld_text,
    heilmittel_items: rezept.heilmittel_items,
    ergaenzendes_heilmittel: rezept.ergaenzendes_heilmittel,
    ergaenzend_position: rezept.ergaenzend_position,
    ergaenzend_einheiten: rezept.ergaenzend_einheiten ?? rezept.anzahl_ergaenzend,
    anzahl_einheiten: rezept.anzahl_einheiten,
    doppelbehandlung: !!rezept.doppelbehandlung,
    aus_import: rezept.aus_import === true,
    frequenz: rezept.frequenz,
    ausstellungsdatum: arzt?.ausstellungsdatum,
    behandlungsbeginn: rezept.behandlungsbeginn,
    is_dringend: !!rezept.is_dringend,
    hausbesuch: !!rezept.hausbesuch,
    is_blanko: !!rezept.is_blanko,
    is_lhb_bvb: !!rezept.is_lhb_bvb,
    entlassmanagement: entlass.entlassmanagement,
    entlassungsdatum: entlass.entlassungsdatum,
    patient_geburtsdatum: geburtsdatum,
  };
}
