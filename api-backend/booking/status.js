import crypto from 'node:crypto';

// Statusabfrage fuer das einbettbare Termin-Anfrage-Widget (widget/).
// Der Token ist derselbe HMAC wie im Patientenlink (cancel / accept-offer), damit
// es nur EINEN Mechanismus gibt, der Anfragen einem Patienten zuordnet.
/**
 * @param {string} secret
 * @param {string} requestId
 * @param {string} patientId
 * @returns {string}
 */
export function requestToken(secret, requestId, patientId) {
  return crypto.createHmac('sha256', secret)
    .update(`${requestId}:${patientId}`).digest('hex').substring(0, 32);
}

/**
 * @param {string} expected
 * @param {unknown} given
 * @returns {boolean}
 */
export function tokenMatches(expected, given) {
  if (!expected || typeof given !== 'string') return false;
  // Byte- statt Zeichenlänge: timingSafeEqual wirft bei ungleich langen Buffern,
  // und „ä" ist ein Zeichen, aber zwei Byte.
  const soll = Buffer.from(expected);
  const ist = Buffer.from(given);
  return soll.length === ist.length && crypto.timingSafeEqual(soll, ist);
}

export const ANGEBOT_GUELTIG_MS = 14 * 24 * 60 * 60 * 1000;

/**
 * Token für EINEN Vorschlag aus einem Gegenangebot. Gebunden an Position und
 * Angebotszeitpunkt (ein zweites Angebot entwertet die alten Links) sowie an Datum,
 * Uhrzeit und Therapeut (nachträglich geänderte Vorschläge sind nicht annehmbar).
 * Der Zeitpunkt wird normalisiert: geschrieben wird „…Z", PostgREST liefert
 * „…+00:00" — ohne Normalisierung endete jeder Link mit 403 (01.12.2026).
 * @param {string} secret
 * @param {{ requestId: string, patientId: string | null, index: number, angebotenAt: unknown,
 *   termin: { date?: unknown, time?: unknown, employee_id?: unknown } | null | undefined }} o
 * @returns {string} leer, wenn Zeitpunkt oder Vorschlag fehlt — passt dann nie (tokenMatches)
 */
export function angebotToken(secret, { requestId, patientId, index, angebotenAt, termin }) {
  const zeit = new Date(/** @type {any} */ (angebotenAt ?? NaN));
  if (!termin || Number.isNaN(zeit.getTime())) return '';
  return crypto.createHmac('sha256', secret)
    .update(JSON.stringify(['angebot', requestId, patientId, index, zeit.toISOString(), termin.date, termin.time, termin.employee_id]))
    .digest('hex').substring(0, 32);
}

/**
 * Ein Gegenangebot ist offen, solange die Anfrage wartet und es höchstens 14 Tage alt
 * ist. Der Zeitstempel allein reicht nicht: approve_booking_request_atomic leert ihn nicht.
 * @param {{ status?: string | null, alternativ_angeboten_at?: string | null, [key: string]: unknown } | null | undefined} row
 * @param {number} [jetzt]
 * @returns {boolean}
 */
export function angebotOffen(row, jetzt = Date.now()) {
  if (row?.status !== 'pending' || !row.alternativ_angeboten_at) return false;
  const alter = jetzt - Date.parse(row.alternativ_angeboten_at);
  return Number.isFinite(alter) && alter <= ANGEBOT_GUELTIG_MS;
}

// UTC-Zeitpunkt -> Berliner Ortszeit "YYYY-MM-DDTHH:mm" (DST-sicher ueber Intl).
/**
 * @param {string | number | Date} iso
 * @returns {string | null}
 */
export function berlinLocal(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Berlin', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

// Bewusst knapp: nur Status, Termin und ein Satz. Keine Namen, kein Geburtsdatum,
// keine Anliegen (legal-de 11.10.2026, Art. 5 Abs. 1 lit. c / Art. 32).
/**
 * @param {{ status?: string | null, preferred_date?: string | null, preferred_time?: string | null, alternativ_angeboten_at?: string | null, [key: string]: unknown }} row
 * @param {string | number | Date | null} [firstBookingStart=null]
 * @returns {{ status: 'accepted' | 'rejected' | 'pending', confirmedSlot?: string, message: string }}
 */
export function toPublicStatus(row, firstBookingStart = null) {
  switch (row.status) {
    case 'approved': {
      const slot = firstBookingStart
        ? berlinLocal(firstBookingStart)
        : (row.preferred_date && row.preferred_time
          ? `${row.preferred_date}T${String(row.preferred_time).slice(0, 5)}` : null);
      return {
        status: 'accepted',
        ...(slot ? { confirmedSlot: slot } : {}),
        message: 'Ihr Termin wurde bestätigt.',
      };
    }
    case 'declined':
    case 'cancelled':
      return {
        status: 'rejected',
        message: 'Die Praxis kann Ihre Anfrage leider nicht erfüllen. Bitte nehmen Sie Kontakt auf.',
      };
    default:
      return {
        status: 'pending',
        message: angebotOffen(row)
          ? 'Die Praxis hat Ihnen einen anderen Termin vorgeschlagen. Bitte prüfen Sie Ihre Nachrichten.'
          : 'Ihre Anfrage ist eingegangen. Die Praxis meldet sich bei Ihnen.',
      };
  }
}
