// Einheitliche Telefonnummern-Normalisierung und Formatprüfung (Befund B1).
//
// Regeln sind deckungsgleich mit:
//   - module/patient-pflichtfelder.js (`normalisiereTelefon`)
//   - widget/booking-widget.logic.js (`validateContact`)
//   - api-backend/db/migrations/0144_normalize_phone_klammer_null_ausland.sql (`public.normalize_phone`)
//
// Ziel:
//   - Deutsche und internationale Nummern kanonisch auf E.164-ähnliches Format
//     bringen (`+491701234567`), inkl. Bereinigung der Verkehrsausscheidungsziffer
//     `(0)` nach `+49` / `0049` (z. B. `+49 (0) 170 1234567` → `+491701234567`).
//   - Leer-/Sonderzeichen-Strings liefern `null` (nie `""`, damit DB-Abgleiche
//     wie `phone_normalized = customer_phone_normalized` nicht fälschlich greifen).
//   - Kurze/vorwahlfreie Nummern ohne `+`/`0`/`49` erhalten KEIN erfundenes `+`.

const TELEFON_ZEICHEN_RE = /^[0-9+()\/\-.\s]+$/;

/**
 * Normalisiert eine Telefonnummer für Speicherung und Abgleich (`phone_normalized`).
 *
 * @param {unknown} p
 * @returns {string | null}
 */
export function normalisiereTelefon(p) {
  if (p == null) return null;
  const trimmed = String(p).trim();
  if (!trimmed) return null;

  const hasPlus = trimmed.startsWith('+');
  const rohZiffern = trimmed.replace(/[^0-9]/g, '');
  // „(0)“ in Klammern ist die optionale Verkehrsnull hinter einer Landesvorwahl (+44 (0)20, +43 (0) 660, +49 (0)170)
  // und gehört nicht zur Nummer. Nur bei internationaler Schreibweise entfernen; national bleibt die 0 die Vorwahl-Null.
  const international = hasPlus || rohZiffern.startsWith('00');
  const digits = (international ? trimmed.replace(/\(\s*0\s*\)/g, '') : trimmed).replace(/[^0-9]/g, '');
  if (!digits) return null;

  if (hasPlus) {
    if (digits.startsWith('490') && digits.length >= 9) {
      return '+49' + digits.slice(3);
    }
    return '+' + digits;
  }

  if (digits.startsWith('00')) {
    const rest = digits.slice(2);
    if (!rest) return null;
    if (rest.startsWith('490') && rest.length >= 9) {
      return '+49' + rest.slice(3);
    }
    return '+' + rest;
  }

  if (digits.startsWith('0')) {
    const rest = digits.slice(1);
    if (!rest) return null;
    return '+49' + rest;
  }

  if (digits.startsWith('490') && digits.length >= 10 && digits.length <= 16) {
    return '+49' + digits.slice(3);
  }

  if (digits.startsWith('49') && digits.length >= 10 && digits.length <= 15) {
    return '+' + digits;
  }

  return digits;
}

/**
 * Ziffernschlüssel für tolerant-konsistente Vergleiche (z. B. `0170 1234567` === `+49 (0) 170 1234567`).
 *
 * @param {unknown} p
 * @returns {string}
 */
export function telefonVergleichsschluessel(p) {
  const norm = normalisiereTelefon(p);
  return norm ? norm.replace(/[^0-9]/g, '') : '';
}

/**
 * Prüft das Format einer optionalen Telefonnummer.
 * Leere Werte sind zulässig (`null`); bei ungültigem Wert kommt eine deutsche Fehlermeldung.
 *
 * @param {unknown} wert
 * @param {{ feld?: string }} [opts]
 * @returns {string | null}
 */
export function pruefeTelefon(wert, { feld = 'Telefonnummer' } = {}) {
  if (wert == null || wert === '') return null;
  if (typeof wert !== 'string') return `Bitte prüfen Sie die ${feld}.`;
  const trimmed = wert.trim();
  if (!trimmed) return null;
  if (trimmed.length > 40) return `Bitte prüfen Sie die ${feld}.`;
  if (!TELEFON_ZEICHEN_RE.test(trimmed)) return `Bitte prüfen Sie die ${feld}.`;
  if (trimmed.slice(1).includes('+')) return `Bitte prüfen Sie die ${feld}.`;
  const ziffern = trimmed.replace(/\D/g, '');
  if (ziffern.length < 6 || ziffern.length > 15) return `Bitte prüfen Sie die ${feld}.`;
  return null;
}
