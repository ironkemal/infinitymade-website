// Pflichtfelder beim Speichern eines Patienten (Dialog „Neuer Patient" / „Patient bearbeiten").
//
// QA TEST-Physio 17.11.2026, Fund 1: „Versicherungsart *" war als Pflicht markiert, wurde aber
// nie geprüft, und ein Geburtsdatum 01.01.2030 ging durch. Die Datumsregel (nicht vor 1900,
// nicht in der Zukunft) gibt es schon im Termin-Widget — hier wiederverwendet, nur der Text
// spricht die Praxis an statt den Patienten.
import { validateBirthDate, validateContact } from '../widget/booking-widget.logic.js?v=20261225bt2';

/**
 * @param {object} p
 * @param {string} p.geburtsdatum      Wert des <input type="date"> ('YYYY-MM-DD' oder '')
 * @param {string|null|undefined} p.versicherungsart  'gkv' | 'privat' | leer
 * @param {string|null|undefined} [p.krankenkasse]    Optional übergeben: bei GKV in der Praxis Pflicht
 * @param {boolean} p.praxis           Heilmittel-Praxis (nur dort ist die Versicherungsart sichtbar)
 * @param {Date} [p.heute]
 * @param {boolean} [p.ungueltig]      `validity.badInput` des Datumsfelds: etwas getippt, aber kein Datum (z. B. 31.02.)
 * @returns {string|null} Fehlermeldung oder null
 */
export function pruefePatientPflicht({ geburtsdatum, versicherungsart, krankenkasse, praxis, heute = new Date(), ungueltig = false }) {
  // M-02 (Live-Gesamttest 10.12.2026): 31.02. liefert value '' — „erforderlich“ war irreführend.
  if (!geburtsdatum) return ungueltig ? 'Das Geburtsdatum ist unvollständig oder kein gültiges Datum (z. B. 31.02.). Bitte prüfen.' : 'Geburtsdatum ist erforderlich.';
  const fehler = validateBirthDate(geburtsdatum, heute);
  if (fehler) {
    if (geburtsdatum > '1900-01-01' && /Zukunft/.test(fehler)) return 'Das Geburtsdatum darf nicht in der Zukunft liegen.';
    return 'Bitte das Geburtsdatum prüfen (nicht vor 1900).';
  }
  if (praxis && versicherungsart !== 'gkv' && versicherungsart !== 'privat') {
    return 'Bitte die Versicherungsart wählen (GKV oder privat).';
  }
  if (praxis && versicherungsart === 'gkv' && krankenkasse !== undefined && !String(krankenkasse || '').trim()) {
    return 'Bei GKV-Patienten ist die Angabe der Krankenkasse erforderlich.';
  }
  return null;
}

/**
 * Normalisiert eine Telefonnummer für Speicherung und Abgleich (`phone_normalized` / `handy_normalized`).
 * Deckungsgleich mit `api-backend/lib/telefon.js` und `public.normalize_phone(text)`.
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
 * Prüft das Format einer optionalen Telefon-/Handynummer (Befund B1).
 * @param {unknown} wert
 * @param {string} [feld]
 * @returns {string | null}
 */
export function pruefeTelefonFormat(wert, feld = 'Telefonnummer') {
  if (wert == null || wert === '') return null;
  if (typeof wert !== 'string') return `Bitte prüfen Sie die ${feld}.`;
  const trimmed = wert.trim();
  if (!trimmed) return null;
  if (trimmed.length > 40 || trimmed.slice(1).includes('+')) return `Bitte prüfen Sie die ${feld}.`;
  const err = validateContact('', trimmed).telefon;
  return err ? `Bitte prüfen Sie die ${feld}.` : null;
}

/**
 * @param {string|null|undefined} plz
 * @param {string|null|undefined} email
 * @param {string|null|undefined} [telefon]
 * @param {string|null|undefined} [handy]
 * @returns {string|null}
 */
export function patientKontaktFehler(plz, email, telefon = '', handy = '') {
  if (plz && !/^\d{5}$/.test(plz)) return 'Bitte eine fünfstellige Postleitzahl eingeben.';
  const emailFehler = validateContact(email || '', '').email;
  if (emailFehler) return emailFehler;
  const telFehler = pruefeTelefonFormat(telefon, 'Telefonnummer');
  if (telFehler) return telFehler;
  return pruefeTelefonFormat(handy, 'Handynummer');
}
