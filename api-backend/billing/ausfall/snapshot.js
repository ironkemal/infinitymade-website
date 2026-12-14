// Ausfallrechnung — Aussteller/Empfänger-Snapshot (Migration 0076). Ohne Netz/DB, damit testbar;
// Aufrufer: billing/api/ausfall.routes.js (create schreibt, renderInvoiceHtml liest).

import { praxisKopf, ausstellerSnapshot } from '../../lib/rechnung-snapshot.js';

// Snapshot (Migration 0076, KHS §4): Aussteller und Empfänger wie gedruckt, beim Anlegen eingefroren —
// sonst druckt dieselbe AF-Nummer nach Umzug/Umbenennung/Anonymisierung anders (§ 147 Abs. 2 Nr. 1 AO).
// Form wie invoices (0075); Ausfall druckt zusätzlich die Steuernummer, daher ein Schlüssel mehr.
/**
 * @param {{ business_name?: string | null, praxis_inhaber?: string | null, owner_first_name?: string | null, owner_last_name?: string | null, street?: string | null, house_number?: string | null, plz?: string | null, zip?: string | null, city?: string | null, phone?: string | null, email?: string | null, ik_number?: string | null, bank_name?: string | null, iban?: string | null, bic?: string | null, steuernummer?: string | null } | null | undefined} praxisProfile
 * @param {{ standort?: { business_name?: string | null, phone?: string | null } | null, userEmail?: string }} [opts]
 */
export function ausfallAusstellerSnapshot(praxisProfile, { standort = null, userEmail = '' } = {}) {
  const kopf = praxisKopf(praxisProfile, { ersatzEmail: userEmail });
  return {
    ...ausstellerSnapshot(praxisProfile),
    name: standort?.business_name || kopf.name,
    telefon: standort?.phone || kopf.telefon,
    email: kopf.email,
    steuernummer: String(praxisProfile?.steuernummer ?? '').trim(),
  };
}

/**
 * Empfänger aus patientFromBooking() — nur die gedruckten Felder (Art. 5 Abs. 1 lit. c).
 * @param {{ vorname?: string | null, nachname?: string | null, strasse?: string | null, plz?: string | null, ort?: string | null, geburtsdatum?: string | null } | null | undefined} patient
 */
export function ausfallEmpfaengerSnapshot(patient) {
  const p = patient || {};
  const name = [p.vorname, p.nachname].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ');
  if (!name) return null;
  return {
    v: 1, art: 'patient', name,
    strasse: String(p.strasse ?? '').trim() || null,
    plzOrt: [p.plz, p.ort].map((x) => String(x ?? '').trim()).filter(Boolean).join(' ') || null,
    geburtsdatum: p.geburtsdatum ? String(p.geburtsdatum).slice(0, 10) : null,
  };
}

/**
 * Ist die Ausfallvereinbarung spätestens am Termintag (Berliner Datum) unterschrieben? Eine spätere trägt
 * den Termin nicht.
 * @param {string | null | undefined} vereinbarungAm
 * @param {string | Date | null | undefined} terminAm
 */
export function vereinbarungGiltFuerTermin(vereinbarungAm, terminAm) {
  if (!vereinbarungAm || !terminAm) return false;
  const tag = new Date(terminAm).toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
  return String(vereinbarungAm).slice(0, 10) <= tag;
}

/**
 * Hinweis und Unterzeile der Ausfallrechnung, fertig zum Einfrieren in aussteller_snapshot.ausfalltext.
 * Auf eine Vereinbarung beruft sich der Text nur, wenn sie hinterlegt ist und den Termin trägt
 * (Wortlaut legal-de 14.12.2026). Ein eigener Praxistext hat Vorrang.
 * @param {{ vereinbarungAm?: string | null, terminAm?: string | Date | null, eigenerHinweis?: string | null }} p
 */
export function ausfallRechnungstext({ vereinbarungAm = null, terminAm = null, eigenerHinweis = null }) {
  const datum = vereinbarungGiltFuerTermin(vereinbarungAm, terminAm)
    ? String(vereinbarungAm).slice(0, 10).split('-').reverse().join('.')
    : null;
  return {
    unterzeile: datum ? `Ausfallhonorar gemäß Ausfallvereinbarung vom ${datum}` : 'Ausfallhonorar',
    hinweis: eigenerHinweis || (datum
      ? 'Der reservierte Termin wurde nicht wahrgenommen bzw. nicht fristgerecht abgesagt. ' +
        `Gemäß der mit Ihnen am ${datum} getroffenen Ausfallvereinbarung stellen wir Ihnen hierfür ein Ausfallhonorar in Rechnung. ` +
        'Es handelt sich um Schadensersatz — eine Erstattung durch die Krankenkasse ist nicht möglich.'
      : 'Der reservierte Termin wurde nicht wahrgenommen bzw. kurzfristig abgesagt. ' +
        'Hierfür stellen wir Ihnen ein Ausfallhonorar in Rechnung. ' +
        'Eine Erstattung durch die Krankenkasse ist nicht möglich.'),
  };
}
