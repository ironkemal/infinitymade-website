// A3 Atomarer Storno-Link & Serienauswahl:
// - cancelRequestBookings ruft ausschließlich die atomare DB-Funktion cancel_booking_request_atomic auf
//   (kein nicht-atomares Tabellen-Update; schützt vergangene/dokumentierte/abgerechnete/Gruppen-Termine).
// - ladeStornoVorschau liest dieselben Absagbarkeits-Kriterien ohne jeden DB-Write (Mailscanner-Schutz)
//   und gibt ausschließlich datensparsame Felder für die Patienten-Vorschau aus (keine PHI).
import { berlinLocal } from './status.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BUSY_VERSUCHE = 3;

/**
 * Sammelt alle gültigen Booking-UUIDs aus booking_id und booking_ids einer Anfrage (dedupliziert).
 * @param {{ booking_id?: string | null, booking_ids?: unknown }} request
 * @returns {string[]}
 */
export function anfrageBookingIds(request) {
  const roh = [
    request?.booking_id,
    ...(Array.isArray(request?.booking_ids) ? request.booking_ids : []),
  ];
  return [...new Set(roh.map((v) => String(v || '').trim()).filter((v) => UUID_RE.test(v)))];
}

/**
 * Prüft, ob eine RPC-Fehlermeldung der transiente 0113-Sperrkonflikt ist.
 * @param {{ code?: string, message?: string } | null | undefined} err
 */
function istSperrKonflikt(err) {
  return err?.code === '40001'
    || (err?.code === 'PT409' && String(err?.message || '').includes('PHYSIO_SOURCE_OWNER_BUSY'));
}

/** @param {number} ms */
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Atomare Stornierung über cancel_booking_request_atomic (A3).
 * Wiederholt ausschließlich kurze Sperrkonflikte (PHYSIO_SOURCE_OWNER_BUSY / 40001) bis zu 3×.
 * @param {{ rpc: (name: string, args: Record<string, unknown>) => Promise<{ data?: any, error?: any }> }} supabase
 * @param {{ id: string, owner_id: string, status?: string }} request
 * @param {{ bookingIds?: string[] | null, reason?: string, pauseMs?: (versuch: number) => number }} [opt]
 */
export async function cancelRequestBookings(supabase, request, opt = {}) {
  const { bookingIds = null, reason, pauseMs = (n) => 60 * n } = opt;
  if (bookingIds !== null) {
    if (!Array.isArray(bookingIds) || bookingIds.length < 1 || bookingIds.length > 99
        || bookingIds.some((id) => typeof id !== 'string' || !UUID_RE.test(id))) {
      throw Object.assign(new Error('Bitte mindestens einen gültigen Termin auswählen.'), { status: 400, code: 'UNGUELTIGE_TERMINAUSWAHL' });
    }
  }

  const args = {
    p_request_id: request.id,
    p_owner_id: request.owner_id,
    p_booking_ids: bookingIds,
    ...(reason ? { p_reason: String(reason).slice(0, 200) } : {}),
  };

  /** @type {any} */
  let lastError = null;
  for (let versuch = 1; versuch <= MAX_BUSY_VERSUCHE; versuch++) {
    const { data, error } = await supabase.rpc('cancel_booking_request_atomic', args);
    if (!error) {
      if (!data || data.ok !== true) {
        throw Object.assign(new Error('Unvollständiges Storno-Ergebnis'), { status: 500, code: 'STORNO_UNVOLLSTAENDIG' });
      }
      return data;
    }
    lastError = error;
    if (istSperrKonflikt(error) && versuch < MAX_BUSY_VERSUCHE) {
      await warte(pauseMs(versuch));
      continue;
    }
    break;
  }

  const code = String(lastError?.code || '');
  const msg = String(lastError?.message || '');
  if (code === 'PGRST202' || code === '42883') {
    throw Object.assign(new Error('Stornierung derzeit nicht verfügbar. Bitte Datenbankstand prüfen.'), { status: 503, code: 'RPC_FEHLT' });
  }
  if (istSperrKonflikt(lastError)) {
    throw Object.assign(new Error('Die Praxis verarbeitet gerade eine Änderung. Bitte versuchen Sie es gleich noch einmal.'), { status: 409, code: 'ANFRAGE_GEAENDERT' });
  }
  if (code === 'PT404') {
    throw Object.assign(new Error('Anfrage nicht gefunden'), { status: 404, code: 'ANFRAGE_NICHT_GEFUNDEN' });
  }
  if (code === 'PT409') {
    if (msg.includes('BEREITS_STORNIERT')) {
      throw Object.assign(new Error('Diese Terminanfrage wurde bereits storniert.'), { status: 409, code: 'BEREITS_STORNIERT' });
    }
    if (msg.includes('ANFRAGE_ABGELEHNT')) {
      throw Object.assign(new Error('Diese Terminanfrage wurde bereits abgelehnt.'), { status: 409, code: 'ANFRAGE_ABGELEHNT' });
    }
    if (msg.includes('TERMIN_NICHT_STORNIERBAR')) {
      throw Object.assign(new Error('Mindestens ein ausgewählter Termin kann nicht mehr online storniert werden. Bitte öffnen Sie den Storno-Link aus Ihrer E-Mail erneut.'), { status: 409, code: 'TERMIN_NICHT_STORNIERBAR' });
    }
    if (msg.includes('KEINE_STORNIERBAREN_TERMINE')) {
      throw Object.assign(new Error('Es sind keine zukünftigen Termine mehr online stornierbar. Bitte kontaktieren Sie die Praxis telefonisch.'), { status: 409, code: 'KEINE_STORNIERBAREN_TERMINE' });
    }
    throw Object.assign(new Error('Ihre Anfrage wurde gerade bearbeitet. Bitte versuchen Sie es noch einmal.'), { status: 409, code: 'ANFRAGE_GEAENDERT' });
  }
  if (code === '23514') {
    throw Object.assign(new Error('Mindestens ein ausgewählter Termin kann nicht mehr online storniert werden.'), { status: 409, code: 'TERMIN_NICHT_STORNIERBAR' });
  }
  if (code === '22023' || code === '42501') {
    throw Object.assign(new Error('Ungültige Terminauswahl.'), { status: 400, code: msg.includes('TERMIN_NICHT_IN_ANFRAGE') ? 'TERMIN_NICHT_IN_ANFRAGE' : 'UNGUELTIGE_TERMINAUSWAHL' });
  }
  throw lastError;
}

/**
 * Rein lesende Vorschau für den Storno-Link (0 DB-Writes, Mailscanner-sicher).
 * Gibt ausschließlich datensparsame Daten ohne PHI aus (S-75 / db-ustasi):
 * grobe Sperrcodes: 'past' | 'already_cancelled' | 'locked' | null.
 * @param {any} supabase
 * @param {{ id: string, owner_id: string, status: string, booking_id?: string | null, booking_ids?: unknown }} request
 * @param {{ jetzt?: Date }} [opt]
 */
export async function ladeStornoVorschau(supabase, request, { jetzt = new Date() } = {}) {
  const { data: ownerP } = await supabase.from('profiles')
    .select('business_name').eq('id', request.owner_id).maybeSingle();
  const business_name = ownerP?.business_name || 'Ihre Praxis';

  const ids = anfrageBookingIds(request);
  if (!ids.length) {
    return {
      request_status: request.status,
      business_name,
      is_series: false,
      cancellable_count: request.status === 'pending' ? 1 : 0,
      bookings: [],
    };
  }

  const { data: bookings, error: bErr } = await supabase.from('bookings')
    .select('id, start_time, end_time, status, no_show, is_group, group_parent_id, fahrt_status, service_id, verordnung_id')
    .in('id', ids)
    .eq('owner_id', request.owner_id)
    .order('start_time', { ascending: true });
  if (bErr) throw bErr;

  const zeilen = Array.isArray(bookings) ? bookings : [];
  const vorhandeneIds = zeilen.map((b) => b.id);
  const serviceIds = [...new Set(zeilen.map((b) => b.service_id).filter(Boolean))];
  const verordnungIds = [...new Set(zeilen.map((b) => b.verordnung_id).filter(Boolean))];

  /** @param {Promise<{ data?: any[] | null, error?: any }>} p */
  const sicherListe = async (p) => {
    const r = await p;
    if (r?.error) throw r.error;
    return Array.isArray(r?.data) ? r.data : [];
  };

  const [
    services,
    childGroups,
    fahrten,
    befunde,
    ausfall,
    korrekturen,
    sessions,
    podoBehandlungen,
  ] = await Promise.all([
    serviceIds.length ? sicherListe(supabase.from('services').select('id, title').in('id', serviceIds)) : Promise.resolve([]),
    vorhandeneIds.length ? sicherListe(supabase.from('bookings').select('group_parent_id').in('group_parent_id', vorhandeneIds)) : Promise.resolve([]),
    vorhandeneIds.length ? sicherListe(supabase.from('fahrten').select('booking_id').in('booking_id', vorhandeneIds)) : Promise.resolve([]),
    vorhandeneIds.length ? sicherListe(supabase.from('pat_fussbefund').select('booking_id').in('booking_id', vorhandeneIds)) : Promise.resolve([]),
    vorhandeneIds.length ? sicherListe(supabase.from('ausfallrechnungen').select('booking_id').in('booking_id', vorhandeneIds)) : Promise.resolve([]),
    vorhandeneIds.length ? sicherListe(supabase.from('booking_status_korrekturen').select('booking_id').in('booking_id', vorhandeneIds)) : Promise.resolve([]),
    vorhandeneIds.length ? sicherListe(supabase.from('prescription_sessions').select('id, booking_id, prescription_id, status').in('booking_id', vorhandeneIds)) : Promise.resolve([]),
    verordnungIds.length ? sicherListe(supabase.from('podologie_behandlungen').select('verordnung_id, behandlungsdatum, storniert_am').in('verordnung_id', verordnungIds)) : Promise.resolve([]),
  ]);

  const sessionIds = sessions.map((s) => s.id).filter(Boolean);
  const alleRxIds = [...new Set([...verordnungIds, ...sessions.map((s) => s.prescription_id).filter(Boolean)])];
  const [ansprueche, rezepte] = await Promise.all([
    sessionIds.length ? sicherListe(supabase.from('prescription_session_abrechnungsanspruch').select('prescription_session_id').in('prescription_session_id', sessionIds)) : Promise.resolve([]),
    alleRxIds.length ? sicherListe(supabase.from('prescriptions').select('id, status, belegnummer, abrechnung_id').in('id', alleRxIds)) : Promise.resolve([]),
  ]);

  const serviceTitel = new Map(services.map((s) => [s.id, s.title]));
  const hasChildren = new Set(childGroups.map((g) => g.group_parent_id));
  const fahrtSet = new Set(fahrten.map((f) => f.booking_id));
  const befundSet = new Set(befunde.map((f) => f.booking_id));
  const ausfallSet = new Set(ausfall.map((a) => a.booking_id));
  const korrSet = new Set(korrekturen.map((k) => k.booking_id));
  const claimSet = new Set(ansprueche.map((a) => a.prescription_session_id));
  const billedRxSet = new Set(
    rezepte
      .filter((rx) => rx.belegnummer != null || rx.abrechnung_id != null || rx.status === 'billed')
      .map((rx) => rx.id),
  );
  const podoTagSet = new Set(
    podoBehandlungen
      .filter((pb) => pb.storniert_am == null && pb.verordnung_id && pb.behandlungsdatum)
      .map((pb) => `${pb.verordnung_id}:${String(pb.behandlungsdatum).slice(0, 10)}`),
  );
  /** @type {Map<string, any[]>} */
  const sessionsByBooking = new Map();
  for (const s of sessions) {
    if (!sessionsByBooking.has(s.booking_id)) sessionsByBooking.set(s.booking_id, []);
    sessionsByBooking.get(s.booking_id)?.push(s);
  }

  const jetztMs = jetzt.getTime();
  const ergebnis = zeilen.map((b) => {
    const startLocal = berlinLocal(b.start_time);
    const endLocal = b.end_time ? berlinLocal(b.end_time) : null;
    const date = startLocal ? startLocal.slice(0, 10) : null;
    const time = startLocal ? startLocal.slice(11, 16) : null;
    const end_time = endLocal ? endLocal.slice(11, 16) : null;
    const startMs = Date.parse(b.start_time);

    /** @type {'already_cancelled' | 'past' | 'locked' | null} */
    let reason_code = null;
    if (b.status === 'cancelled') {
      reason_code = 'already_cancelled';
    } else if (!Number.isFinite(startMs) || startMs <= jetztMs) {
      reason_code = 'past';
    } else {
      const bSessions = sessionsByBooking.get(b.id) || [];
      const gesperrt = b.status !== 'confirmed'
        || b.no_show === true
        || b.is_group === true
        || b.group_parent_id != null
        || hasChildren.has(b.id)
        || b.fahrt_status != null
        || fahrtSet.has(b.id)
        || befundSet.has(b.id)
        || ausfallSet.has(b.id)
        || korrSet.has(b.id)
        || bSessions.some((s) => s.status === 'done' || s.status === 'no_show' || claimSet.has(s.id) || billedRxSet.has(s.prescription_id))
        || (b.verordnung_id != null && (billedRxSet.has(b.verordnung_id) || (date != null && podoTagSet.has(`${b.verordnung_id}:${date}`))));
      if (gesperrt) reason_code = 'locked';
    }

    return {
      id: b.id,
      date,
      time,
      end_time,
      service_title: b.service_id ? (serviceTitel.get(b.service_id) || null) : null,
      cancellable: reason_code === null && request.status !== 'cancelled' && request.status !== 'declined',
      reason_code,
    };
  });

  return {
    request_status: request.status,
    business_name,
    is_series: ergebnis.length > 1,
    cancellable_count: ergebnis.filter((b) => b.cancellable).length,
    bookings: ergebnis,
  };
}
