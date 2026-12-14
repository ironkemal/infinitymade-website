/**
 * GoBD-compliant ledger helper functions.
 */
import { SALDO_BELEGARTEN } from '../zuzahlung/bezahlt.js';

/**
 * Erlaubte Zahlarten. Muss zum CHECK-Constraint `belegliste_zahlart_check`
 * passen (ursprünglich database_v32_kassieren_zahlart.sql, seit Ops #271 um
 * 'paypal' erweitert — sql-melih/2026-09-08-zahlungsart-automatik.sql).
 */
export const ZAHLARTEN = ['bar', 'ec', 'ueberweisung', 'sonstiges', 'paypal'];

/**
 * Erlaubte Belegtypen beim SCHREIBEN. Die Tabelle kennt per CHECK-Constraint
 * einen Typ mehr — `barverkauf`. Das ist Absicht und kein Auseinanderlaufen:
 * Altbelege dieses Typs bleiben lesbar und stornierbar, neu angelegt werden
 * darf so einer seit 17.09.2026 nicht mehr. Ein frei erfassbarer Barverkauf
 * (beliebiger Betrag + freier Text) hätte Praxura zum elektronischen
 * Aufzeichnungssystem nach § 146a AO gemacht — mit TSE-Pflicht und
 * Bußgeldrisiko beim Hersteller. Der Erfassungsweg im Dashboard ist im
 * selben Zug entfallen; diese Zeile ist die zweite Tür.
 *
 * `rechnung` = Zahlungseingang auf eine Privatrechnung OHNE Rezeptbezug.
 * Hängt die Rechnung an einem Rezept, wird bewusst `zuzahlung` gebucht:
 * Mahnwesen und Kasse filtern auf `SALDO_BELEGARTEN` (zuzahlung/bezahlt.js) und
 * würden eine `rechnung`-Zeile übersehen. Der Typ beschreibt den
 * Geschäftsvorfall, nicht den Erfassungsweg.
 */
export const BELEG_TYPEN = ['zuzahlung', 'storno', 'ausfall', 'rechnung'];

/**
 * Deutsche Beschriftung für den CSV-Export / die Belegliste.
 */
export const ZAHLART_LABELS = {
  bar: 'Bar',
  ec: 'EC-Karte',
  ueberweisung: 'Überweisung',
  sonstiges: 'Sonstiges',
  paypal: 'PayPal',
};

/**
 * Validates a Belegliste entry's types and amount constraints.
 * GoBD cash rules:
 * - Sales and co-payments must be positive (> 0)
 * - Storno / reversals must be negative (< 0)
 * - Zahlart ist optional (Altbelege vor v32 haben keine), muss aber, wenn
 *   angegeben, einer der bekannten Werte sein.
 *
 * @param {string} type - 'zuzahlung' | 'storno' | 'ausfall' | 'rechnung'
 * @param {number} amount - The currency amount in EUR
 * @param {string|null} [zahlart] - 'bar' | 'ec' | 'ueberweisung' | 'sonstiges'
 * @returns {{isValid: boolean, error?: string}} Validation result
 */
export function validateBelegEntry(type, amount, zahlart) {
  // Muss zum CHECK-Constraint der Tabelle passen. Stand 08.09.2026 kennt die
  // DB fünf Typen; dieser Validator kannte lange nur drei. Die Folge war eine
  // stille Umgehung: `ausfall.routes.js:466` schreibt direkt in die Tabelle,
  // weil der POST-Weg seinen eigenen Typ abgelehnt hätte. 'rechnung' kam am
  // 08.09.2026 mit der Bar-Brücke für Privatrechnungen dazu.
  if (!type || !BELEG_TYPEN.includes(type)) {
    return { isValid: false, error: `Ungültiger oder fehlender Typ. Erlaubt: ${BELEG_TYPEN.join(', ')}.` };
  }

  const numAmount = Number(amount);
  if (amount === undefined || !Number.isFinite(numAmount)) {
    return { isValid: false, error: 'Ungültiger oder fehlender Betrag.' };
  }

  if (type === 'storno') {
    if (numAmount >= 0) {
      return { isValid: false, error: 'Stornobuchungen müssen einen negativen Betrag haben.' };
    }
  } else {
    if (numAmount <= 0) {
      return { isValid: false, error: 'Zahlungseingänge müssen einen positiven Betrag haben.' };
    }
  }

  if (zahlart != null && zahlart !== '' && !ZAHLARTEN.includes(zahlart)) {
    return { isValid: false, error: `Ungültige Zahlart. Erlaubt: ${ZAHLARTEN.join(', ')}.` };
  }

  return { isValid: true };
}

/**
 * Formats a list of ledger rows into a GoBD-compliant German CSV format.
 * 
 * @param {Array<{ created_at: string | number | Date, amount_eur: number | string, reference_text?: string | null, zahlart?: string | null, beleg_nr: number | string, type: string }>} rows - Array of database records
 * @returns {string} CSV formatted content
 */
export function generateCsvString(rows) {
  let csv = 'sep=;\r\n';
  csv += 'Beleg-Nr;Datum;Uhrzeit;Typ;Zahlart;Betrag EUR;Referenztext\r\n';

  for (const r of (rows || [])) {
    // Treat the date in Europe/Berlin local timezone
    const d = new Date(r.created_at);
    
    // We target Europe/Berlin timezone offsets. Since standard date UTC conversions
    // could shift dates, we use Intl.DateTimeFormat parts to extract timezone-safe values
    const dtf = new Intl.DateTimeFormat('de-DE', {
      timeZone: 'Europe/Berlin',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hour12: false
    });
    
    const parts = dtf.formatToParts(d);
    /** @param {string} type */
    const part = (type) => parts.find(p => p.type === type)?.value || '';
    const day = part('day');
    const month = part('month');
    const year = part('year');
    const hour = part('hour');
    const minute = part('minute');
    const second = part('second');

    const dateStr = `${day}.${month}.${year}`;
    const timeStr = `${hour}:${minute}:${second}`;
    
    // Replace dot with comma for German currency representations
    const amountStr = Number(r.amount_eur).toFixed(2).replace('.', ',');
    
    // Double quote escape reference texts to protect CSV structure
    const escapedRef = (r.reference_text || '').replace(/"/g, '""');
    
    const zahlartStr = /** @type {Record<string, string>} */ (ZAHLART_LABELS)[r.zahlart || ''] || '';

    csv += `"${String(r.beleg_nr).padStart(6, '0')}";"${dateStr}";"${timeStr}";"${r.type}";"${zahlartStr}";"${amountStr}";"${escapedRef}"\r\n`;
  }

  return csv;
}

/**
 * Ermittelt alle Zuzahlungs-Beleg-IDs, die bereits storniert wurden:
 * 1. direkt über `storno_von` eines Storno-Belegs,
 * 2. im Altbestand (Rezept-Saldo-Storno mit `storno_von IS NULL`): sobald ein Storno
 *    den laufenden Saldo eines Rezepts in Belegnummern-Reihenfolge auf <= 0 drückt,
 *    gelten alle bis dahin gebuchten Zuzahlungen dieses Rezepts als ausgeglichen —
 *    auch wenn später erneut kassiert wird (F9). Dasselbe gilt für eine Erstattung (0183), die das Geld ganz zurückgibt.
 *
 * @param {Array<{ id?: string | null, beleg_nr?: number | string | null, prescription_id?: string | null, type?: string | null, amount_eur?: number | string | null, storno_von?: string | null }>} rows
 * @returns {Set<string>}
 */
export function stornierteZuzahlungIdsAusHistorie(rows) {
  const storniert = new Set();
  /** @type {Map<string, Array<{ id?: string | null, beleg_nr?: number | string | null, type?: string | null, amount_eur?: number | string | null, storno_von?: string | null }>>} */
  const jeRezept = new Map();
  for (const r of rows || []) {
    if (r?.type === 'storno' && r.storno_von) storniert.add(r.storno_von);
    if (!r?.prescription_id || !SALDO_BELEGARTEN.includes(String(r.type))) continue;
    let list = jeRezept.get(r.prescription_id);
    if (!list) { list = []; jeRezept.set(r.prescription_id, list); }
    list.push(r);
  }
  for (const list of jeRezept.values()) {
    const sortiert = [...list].sort((a, b) => Number(a.beleg_nr || 0) - Number(b.beleg_nr || 0));
    let saldoCent = 0;
    /** @type {string[]} */
    const bisherigeZuzahlungen = [];
    for (const r of sortiert) {
      saldoCent += Math.round(Number(r.amount_eur || 0) * 100);
      if (r.type === 'zuzahlung' && r.id) {
        bisherigeZuzahlungen.push(r.id);
      } else if ((r.type === 'erstattung' || (r.type === 'storno' && !r.storno_von)) && saldoCent <= 0) {
        for (const id of bisherigeZuzahlungen) storniert.add(id);
        bisherigeZuzahlungen.length = 0;
      }
    }
  }
  return storniert;
}

/**
 * Liefert die noch offenen (nicht stornierten) Zuzahlungsbelege eines Rezepts.
 *
 * @template {{ id?: string | null, beleg_nr?: number | string | null, prescription_id?: string | null, type?: string | null, amount_eur?: number | string | null, storno_von?: string | null }} T
 * @param {T[]} rows
 * @returns {T[]}
 */
export function offeneZuzahlungsBelege(rows) {
  const storniert = stornierteZuzahlungIdsAusHistorie(rows);
  return (rows || []).filter(r => r?.type === 'zuzahlung' && (!r.id || !storniert.has(r.id)));
}
