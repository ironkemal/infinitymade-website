/**
 * TI-Angaben der Praxis auf offensichtliche Tippfehler prüfen: warnt nur, blockiert nie (onprem O-292).
 * KIM-Adressen enden immer auf „.kim.telematik“. Für die Telematik-ID prüfen wir nur den groben Aufbau
 * (Ziffern, Trenner, Rest ohne Leerzeichen), weil jeder Kartenherausgeber den Rest selbst festlegt.
 * Erste Verwendung: Einstellungen → TI-Daten (dashboard.js, tiSaveBtn).
 */

/** @param {{ kim_adresse?: string | null, telematik_id?: string | null }} daten @returns {string[]} Hinweise, leer = unauffällig */
export function tiHinweise({ kim_adresse: kim, telematik_id: id }) {
  const aus = [];
  if (kim && !/^[^\s@]+@[^\s@]+\.kim\.telematik$/i.test(kim)) aus.push('Die KIM-Adresse endet normalerweise auf „.kim.telematik“.');
  if (id && !/^\d+[-.]\S+$/.test(id)) aus.push('Die Telematik-ID beginnt normalerweise mit einer Ziffer und einem Trennzeichen, z. B. „1-“.');
  return aus;
}
