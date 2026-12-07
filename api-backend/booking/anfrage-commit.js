// Termine und Anfrageabschluss in EINER Transaktion speichern
// (approve_booking_request_atomic, 0082/0085). Gemeinsam für „Praxis bestätigt"
// (approve) und „Patient nimmt Gegenangebot an" (accept-offer): Zwei gleichzeitige
// Klicks dürfen nie zwei Termine erzeugen.
//
// Kein nichtatomarer Ersatzweg: Fehlt die Funktion, endet der Aufruf mit 503.
//
// Konflikte kommen als PT409 (db/entwuerfe/request_approve_pt409.sql), also direkt als
// HTTP 409. 40001 wird für ältere Datenbankstände noch erkannt, aber nicht neu verwendet.
import { raumBuchungsFehler } from '../lib/raum-automatik.js';

const VERSUCHE = 3;
// Kurze Sperre durch einen anderen Schreibzugriff derselben Praxis.
const VORUEBERGEHEND = /^PHYSIO_SOURCE_OWNER_(BUSY|CHANGED)$/;
const pause = (/** @type {number} */ ms) => new Promise((fertig) => { setTimeout(fertig, ms); });

/**
 * @param {{ rpc: (name: string, args: Record<string, unknown>) => any }} supabase
 * @param {{
 *   requestId: string, ownerId: string, actorId: string, employeeId: string,
 *   erwartetesUpdatedAt: string | null, aenderungen: Record<string, unknown>,
 * }} o
 *   `erwartetesUpdatedAt` unverändert aus der Datenbank übergeben. `Date` kürzt
 *   Mikrosekunden, die Funktion meldet dann fälschlich einen Konflikt.
 * @returns {(rows: any[], metadata: any) => Promise<any>} Commit für createBookingsFromRequest.
 *   Konflikt: `{ conflict: true, art, reason? }` mit `art` = belegt | veraltet | beschaeftigt | regel.
 *   `reason` ist nur für die Praxis bestimmt. Nur `beschaeftigt` wird wiederholt, weil sich
 *   ein veralteter Stand durch Warten nicht ändert.
 */
export function anfrageCommit(supabase, { requestId, ownerId, actorId, employeeId, erwartetesUpdatedAt, aenderungen }) {
  return async (rows, metadata) => {
    const speichern = () => supabase.rpc('approve_booking_request_atomic', {
      p_request_id: requestId, p_owner_id: ownerId, p_actor_id: actorId,
      p_expected_updated_at: erwartetesUpdatedAt, p_employee_id: employeeId,
      p_changes: aenderungen, p_bookings: rows, p_result: metadata,
    });
    const istKonflikt = (/** @type {any} */ e) => e?.code === 'PT409' || e?.code === '40001';
    const istBeschaeftigt = (/** @type {any} */ e) => istKonflikt(e) && VORUEBERGEHEND.test(String(e.message || ''));

    let { data, error } = await speichern();
    for (let versuch = 2; versuch <= VERSUCHE && istBeschaeftigt(error); versuch++) {
      await pause(30 + Math.random() * 60 * versuch);
      ({ data, error } = await speichern());
    }
    if (error) {
      if (error.code === '23P01') return { conflict: true, art: 'belegt' };
      if (istBeschaeftigt(error)) {
        return { conflict: true, art: 'beschaeftigt', reason: 'In der Praxis wird gerade gleichzeitig gespeichert. Bitte versuchen Sie es noch einmal.' };
      }
      if (istKonflikt(error)) {
        return { conflict: true, art: 'veraltet', reason: 'Die Anfrage wurde inzwischen bearbeitet. Bitte laden Sie die Liste neu.' };
      }
      const raumFehler = raumBuchungsFehler(error);
      if (raumFehler) return { conflict: true, art: 'regel', reason: raumFehler };
      if (error.code === 'PGRST202' || error.code === '42883') {
        throw Object.assign(new Error('Atomare Terminbestätigung nicht verfügbar'), { status: 503 });
      }
      throw error;
    }
    if (!data?.booking_id || !Array.isArray(data.booking_ids) || !data.booking_ids.length
      || data.booking_ids.length !== rows.length || !data.booking_ids.includes(data.booking_id)) {
      throw new Error('Atomare Terminbestätigung lieferte kein vollständiges Ergebnis');
    }
    return data;
  };
}
