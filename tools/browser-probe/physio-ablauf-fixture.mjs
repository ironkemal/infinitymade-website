/** Synthetic state adapter for the classic dashboard's Physio browser probe. */
import { ZERTIFIKAT_PFLICHT } from '../../module/physio-katalog-migration.js';

export const PHYSIO_TEST = Object.freeze({
  ownerId: '10000000-0000-4000-8000-000000000001',
  businessId: '10000000-0000-4000-8000-000000000003',
  patientId: '20000000-0000-4000-8000-000000000001',
  patientName: 'Toni Physio-Test',
  serviceId: '30000000-0000-4000-8000-000000000001',
  serviceCode: 'X0501',
  diagnosisGroup: 'WS',
  icd: 'M54.5',
  prescriptionId: '50000000-0000-4000-8000-000000000001',
  units: 6,
});

export function physioFixtureSource(baseSource) {
  return `${baseSource}\ncreateClient = (${installPhysioFixture.toString()})(${JSON.stringify(PHYSIO_TEST)}, {
    tables: tabellen, Query: Abfrage, templateService: services[0], templatePatient: leads[0],
    templateDoctor: voll.aerzte[0], uid, zeit, log, createBaseClient: createClient,
    requiredCertificates: ${JSON.stringify(ZERTIFIKAT_PFLICHT)},
  });`;
}

// Serialized into the existing synthetic SDK, isolated from the application's storage keys.
function installPhysioFixture(test, { tables, Query, templateService, templatePatient, templateDoctor, uid, zeit, log, createBaseClient, requiredCertificates }) {
  const key = 'synthetic-physio-ablauf-v1';
  const state = JSON.parse(sessionStorage.getItem(key) || 'null') || {
    prescriptions: [], bookings: [], sessions: [], bookingServices: [], events: [], errors: [],
  };
  const save = () => sessionStorage.setItem(key, JSON.stringify(state));
  const bad = (operation) => { state.errors.push(operation); save(); };
  const event = (action, data = {}) => { state.events.push({ action, ...data }); save(); };

  const patient = {
    ...templatePatient, first_name: 'Toni', last_name: 'Physio-Test', title: test.patientName, name: test.patientName,
    plz: '00000', krankenkasse: 'Synthetische Testkasse', krankenkasse_ik: '101575519', kostentraeger_ik: '101575519',
    versichertennummer: 'A123456780', versichertenstatus: '10000',
  };
  const service = {
    ...templateService, id: test.serviceId, title: 'Krankengymnastik', name: 'Krankengymnastik', code: 'KG',
    gkv_position_nr: test.serviceCode, duration_minutes: 20, duration: 20, price: 30, employee_services: [],
  };
  const doctor = {
    ...templateDoctor, name: 'Dr. Synthetisch', arzt_name: 'Dr. Synthetisch', lanr: '123456601', bsnr: '987654321',
  };
  const insurer = { ik: patient.krankenkasse_ik, name: patient.krankenkasse, kurzname: patient.krankenkasse, active: true };
  const doctorById = (id) => id === doctor.id ? doctor : null;

  Object.assign(tables, {
    profiles: [tables.profiles[0]],
    leads: [patient], aerzte: [doctor], services: [service], invoices: [], warteliste: [],
    employee_business_assignments: [],
    data_sharing_settings: [], module_visibility: [], user_preferences: [],
    diagnosegruppen: [{
      bereich: 'physiotherapy', code: test.diagnosisGroup, label: 'Wirbelsäulenerkrankungen',
      aktiv: true, hoechstmenge: test.units, untergruppen: ['a', 'b', 'c'],
      icd_accept: [test.icd], icd_exclude: [], icd_enforcement: 'warn', sort: 1,
    }],
    krankenkassen: [insurer], kostentraeger: [insurer], kostentraeger_auswahl: [insurer],
  });
  Object.assign(tables.profiles[0], { sector: 'physiotherapy', business_name: 'Synthetische Physio-Praxis' });
  Object.assign(tables.businesses[0], { name: 'Synthetische Physio-Praxis', business_name: 'Synthetische Physio-Praxis' });

  // Legitimate unused relations on the three screens (dashboard, calendar, prescription).
  for (const table of [
    'admin_users', 'anamnese', 'anamnese_beschwerden', 'ausfallrechnungen', 'behandlungsnotizen', 'patient_dokumente', 'belegliste', 'billing_entitlements', 'booking_requests', 'cancellation_requests', 'custom_days',
    'email_logs', 'employee_permissions', 'employee_services', 'employee_standort_plan', 'feedbacks', 'fahrten',
    'heilmittel_katalog', 'ki_einwilligungen', 'kiosk_pins', 'messreihen', 'patient_bezugspersonen', 'prescription_diagnostik', 'prescription_unterbrechungen', 'patient_consents', 'patient_documents',
    'pat_fussbefund', 'patient_notes', 'podologie_behandlungen', 'praxis_aufgaben', 'praxis_formulare', 'prescription_photos', 'rooms', 'service_prices', 'team_absences',
    'therapist_certificates', 'time_offs', 'ueberweisungen', 'zuzahlung_befreiung',
  ]) tables[table] = [];

  // PostgREST embedded rows are projections of the same state, never copied snapshots.
  function refreshTables() {
    tables.bookings = state.bookings.map((row) => ({
      ...row, leads: patient, services: service,
      booking_leistungen: state.bookingServices.filter((item) => item.booking_id === row.id),
      prescription_sessions: state.sessions.filter((item) => item.booking_id === row.id)
        .map((item) => ({ ...item, prescriptions: state.prescriptions.find((rx) => rx.id === item.prescription_id) || null })),
    }));
    tables.prescription_sessions = state.sessions.map((row) => ({
      ...row, bookings: state.bookings.find((booking) => booking.id === row.booking_id) || null,
      prescriptions: state.prescriptions.find((rx) => rx.id === row.prescription_id) || null,
    }));
    tables.prescriptions = state.prescriptions.map((row) => ({
      ...row, leads: patient, aerzte: doctorById(row.arzt_id),
      prescription_sessions: tables.prescription_sessions.filter((item) => item.prescription_id === row.id),
    }));
    tables.booking_leistungen = state.bookingServices.map((row) => ({ ...row, services: service }));
  }
  refreshTables();

  const bookingBelongs = (id) => state.bookings.some((booking) => booking.id === id);
  const setRow = (target, row, matches) => {
    const saved = target.find(matches);
    if (saved) return Object.assign(saved, row);
    target.push(row);
    return row;
  };
  const ok = (data) => ({ data: structuredClone(data), error: null });
  const originalNot = Query.prototype.not;
  Query.prototype.not = function (column, operator, value) {
    // PostgREST quotes the UUID inside the not-in filter when replacing a service.
    const kg = this.tabelle === 'booking_leistungen' && column === 'service_id' && operator === 'in'
      && value === `("${test.serviceId}")`;
    return originalNot.call(this, column, operator, kg ? [test.serviceId] : value);
  };
  const originalRead = Query.prototype.lauf;
  Query.prototype.lauf = async function () {
    const tab = this.tabelle;
    if (!this.schreib) {
      if (tab === 'services' && tables.services.length === 1) {
        // The dashboard auto-seeds missing catalog entries. Mirror already-installed
        // entries as inactive placeholders while only KG participates in the workflow.
        const catalog = window.GKV_LEISTUNGSKATALOG?.physiotherapy || [];
        tables.services.push(...catalog.filter(({ code }) => code !== test.serviceCode).map(({ code }, i) => ({
          ...service, id: uid('3', i + 2), code, gkv_position_nr: code, title: `Synthetischer Katalogplatzhalter ${code}`,
          is_active: false, price: null, required_certificate: requiredCertificates[code] || null,
        })));
      }
      if (Object.hasOwn(tables, tab)) return originalRead.call(this);
      bad(`Unbekannter Lesezugriff ${tab}`);
      return { data: null, error: { code: 'FIXTURE_REQUIRED', message: `Unbekannte Lesetabelle ${tab}` } };
    }

    // Wie im echten Netz: die Antwort kommt nie im selben Tick. Sonst bleibt z. B. ein verfallenes e.currentTarget unbemerkt.
    await new Promise((fertig) => setTimeout(fertig));
    const [action, data] = this.schreib;
    const rows = Array.isArray(data) ? data : [data];
    const matching = (row) => this.filter.length > 0 && this.filter.every((predicate) => predicate(row));
    let result;

    if (tab === 'prescription_sessions' && action === 'upsert' && state.prescriptions.length === 1 && rows.length
        && rows.every((row) => row.prescription_id === test.prescriptionId && row.status === 'planned' && row.heilmittel_index === 0
          && Number.isInteger(row.session_number) && row.session_number >= 1 && row.session_number <= test.units)) {
      result = rows.map((row) => {
        const existing = state.sessions.find((item) => item.session_number === row.session_number);
        if (existing) return existing;
        const inserted = { ...row, id: uid('6', row.session_number), booking_id: null };
        state.sessions.push(inserted);
        return inserted;
      });
    } else if (tab === 'prescription_sessions' && action === 'update' && data.status === 'planned' && bookingBelongs(data.booking_id)
        && Object.keys(data).length === 2) {
      const slots = state.sessions.filter(matching);
      if (slots.length === 1 && slots[0].status === 'planned' && !slots[0].booking_id
          && !state.sessions.some((row) => row.booking_id === data.booking_id)) {
        result = [Object.assign(slots[0], data)];
      }
    } else if (tab === 'booking_leistungen' && action === 'upsert' && rows.length && rows.every((row) =>
      bookingBelongs(row.booking_id) && row.service_id === test.serviceId && row.owner_id === test.ownerId && row.anzahl === 1 && row.sort_order === 0)) {
      result = rows.map((row) => setRow(state.bookingServices, { ...row }, (item) => item.booking_id === row.booking_id));
    } else if (tab === 'booking_leistungen' && action === 'delete' && this.filter.length === 2
        && !state.bookingServices.some(matching)) {
      // The product removes replaced services after its upsert. Single KG has nothing to delete.
      result = [];
    } else if (tab === 'bookings' && action === 'update' && data.owner_id === test.ownerId && data.user_id === test.ownerId
        && data.lead_id === test.patientId && data.service_id === test.serviceId && data.status === 'confirmed'
        && Date.parse(data.end_time) > Date.parse(data.start_time)) {
      const appointments = state.bookings.filter(matching);
      if (appointments.length === 1 && appointments[0].status === 'confirmed') result = [Object.assign(appointments[0], data)];
    } else if (tab === 'prescriptions' && action === 'update' && Object.keys(data).length === 1
        && (data.status === 'in_therapy' || data.behandlungsbeginn)) {
      // Verordnungsfortschritt nach „Nicht erschienen" und „Doch behandelt".
      result = state.prescriptions.filter(matching).map((row) => Object.assign(row, data));
    } else if (tab === 'bookings' && action === 'update' && data.status === 'completed' && data.no_show === false && Object.keys(data).length === 2) {
      result = state.bookings.filter((row) => matching(row) && row.status === 'no_show').map((row) => Object.assign(row, data));
    } else if (tab === 'prescription_sessions' && action === 'update' && data.status === 'done' && data.done_at) {
      result = state.sessions.filter(matching).map((row) => Object.assign(row, data));
    } else if (tab === 'booking_status_korrekturen' && action === 'insert' && rows.length === 1
        && data.geaendert_von === test.ownerId && bookingBelongs(data.booking_id)) {
      result = [{ ...data }];
    }

    if (!result) {
      bad(`Unerwartetes Schreiben ${tab}.${action}`);
      return { data: null, error: { code: 'FIXTURE_WRITE_REJECTED', message: `Unerwartetes Schreiben ${tab}.${action}` } };
    }
    log.writes.push({ tabelle: tab, art: action });
    event(`${tab}.${action}`, { ids: result.map((row) => row.id || row.booking_id) });
    refreshTables();
    return ok(this.art === 'liste' ? result : result[0] || null);
  };

  const reply = (status, body) => ({ status, body });
  function reject(path) {
    bad(`Unerwartete Testanfrage ${path}`);
    return reply(422, { error: `Unerwartete Testanfrage ${path}` });
  }

  function api(method, path, body) {
    if (method === 'GET' && path === '/api/krankenkassen') {
      return reply(200, { krankenkassen: [{ id: 'synthetic-insurer', name: insurer.name, ik_number: insurer.ik }] });
    }
    if (method === 'POST' && path === '/api/arzt/resolve') {
      if (body?.lanr !== doctor.lanr || body?.bsnr !== doctor.bsnr) return reject(path);
      return reply(200, { arzt_id: doctor.id, arzt: doctor, created: false, enriched: [] });
    }
    if (method === 'POST' && path === '/api/rezept/confirm') {
      const { rezept, arzt } = body?.parsed || {};
      if (state.prescriptions.length || !rezept || body.patient_id !== test.patientId || body.patient_neu || body.proceed_anyway
          || rezept.therapiebereich !== 'physio' || rezept.anzahl_einheiten !== test.units || rezept.doppelbehandlung
          || rezept.diagnosegruppe !== test.diagnosisGroup || rezept.icd10 !== test.icd
          || rezept.heilmittel_position !== test.serviceCode || !arzt?.ausstellungsdatum) return reject(path);
      state.prescriptions.push({
        ...rezept, id: test.prescriptionId, owner_id: test.ownerId, user_id: test.ownerId, patient_id: test.patientId,
        patient_name: test.patientName, therapie_bereich: rezept.therapiebereich, status: 'confirmed',
        arzt_id: doctor.id, doctor_name: doctor.name, ausstellungsdatum: arzt.ausstellungsdatum,
        rezept_typ: 'standard', rezeptart: rezept.rezeptart || 'kassen', abrechnung_status: null,
        krankenkasse: patient.krankenkasse, krankenkasse_ik: patient.krankenkasse_ik,
        created_at: new Date().toISOString(),
      });
      event('prescription.confirm', { id: test.prescriptionId });
      refreshTables();
      return reply(200, { success: true, prescription_id: test.prescriptionId, patient_id: test.patientId, status: 'confirmed' });
    }
    if (method === 'POST' && path === '/api/booking/termin-pruefen') {
      if (body?.empId !== test.ownerId || !Number.isFinite(Date.parse(body.startIso))
          || body.serviceIds?.length !== 1 || body.serviceIds[0] !== test.serviceId) return reject(path);
      return reply(200, { konflikte: [], vorschlaege: [] });
    }
    if (method === 'POST' && path === '/api/booking/batch-create-explicit') {
      const slots = body?.slots;
      if (state.bookings.length || body?.ownerId !== test.ownerId || body.serviceId !== test.serviceId
          || body.leadId !== test.patientId || body.hausbesuch || !Number.isInteger(body.duration) || body.duration <= 0
          || slots?.length !== test.units || slots.some((slot) => slot.employeeId !== test.ownerId || slot.roomId
            || !/^\d{4}-\d{2}-\d{2}$/.test(slot.date) || !/^\d{2}:\d{2}$/.test(slot.time))
          || new Set(slots.map((slot) => `${slot.date}T${slot.time}`)).size !== test.units) return reject(path);
      const created = slots.map((slot, i) => {
        const start = zeit(slot.date, slot.time);
        const end = new Date(Date.parse(start) + body.duration * 60000).toISOString();
        const id = uid('4', i + 1);
        state.bookings.push({
          id, user_id: slot.employeeId, owner_id: test.ownerId, service_id: test.serviceId, lead_id: test.patientId,
          business_id: test.businessId, start_time: start, end_time: end, status: 'confirmed', hausbesuch: false,
          customer_name: body.customerName || null, customer_phone: body.customerPhone || null, notes: body.notes || null,
          created_at: new Date().toISOString(),
        });
        return { ...slot, id, start_time: start, end_time: end };
      });
      event('booking.series', { ids: created.map(({ id }) => id) });
      refreshTables();
      return reply(200, { created, conflicts: [], count: created.length });
    }
    if (method === 'POST' && path === '/api/warteliste/match') {
      // Zwei Aufrufer: Nachrücker zum abgesagten Termin, Wartende zur freien Lücke (kalender-luecke-warteliste.js).
      const luecke = body?.luecke;
      const gueltig = bookingBelongs(body?.booking_id)
        || (luecke?.user_id === test.ownerId && Number.isFinite(Date.parse(luecke.start_time)));
      return gueltig ? reply(200, { candidates: [], total: 0 }) : reject(path);
    }

    const [, bookingId, close] = /^\/api\/booking\/([^/]+)(\/sitzung-abschliessen)?$/.exec(path) || [];
    const booking = state.bookings.find((item) => item.id === bookingId);
    if (method === 'PATCH' && bookingId && !close) {
      if (booking?.status !== 'confirmed' || body?.status !== 'cancelled'
          || Object.keys(body).some((field) => !['status', 'cancellation_reason'].includes(field))) return reject(path);
      const assigned = state.sessions.filter((item) => item.booking_id === bookingId && item.status === 'planned');
      if (assigned.length !== 1) return reject(path);
      booking.status = 'cancelled';
      booking.cancellation_reason = body.cancellation_reason || null;
      assigned[0].booking_id = null;
      event('booking.cancel', { id: bookingId, sessionId: assigned[0].id });
      refreshTables();
      return reply(200, { success: true, booking });
    }
    if (method === 'POST' && close) {
      const assigned = state.sessions.filter((item) => item.booking_id === bookingId);
      if (!booking || !['confirmed', 'completed'].includes(booking.status) || assigned.length !== 1
          || body?.startzeit !== booking.start_time || Date.parse(booking.start_time) > Date.now()) return reject(path);
      const session = assigned[0];
      if (session.status === 'done') {
        event('booking.close.replay', { id: bookingId });
      } else if (!state.events.some(({ action }) => action === 'booking.close.failed')) {
        event('booking.close.failed', { id: bookingId });
        return reply(503, { error: 'Synthetischer Speicherfehler' });
      } else {
        Object.assign(session, { status: 'done', done_at: booking.start_time, notes: body.notiz || null });
        booking.status = 'completed';
        Object.assign(state.prescriptions[0], { status: 'in_therapy',
          behandlungsbeginn: new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin' }).format(new Date(booking.start_time)) });
        event('booking.close', { id: bookingId, sessionId: session.id });
        refreshTables();
      }
      return reply(200, { prescriptionIds: [test.prescriptionId] });
    }
    // Nur das Nötige für den Klickweg; Regeln und Sperren prüft der SQL-Test zu 0182.
    const [, zurueckId] = /^\/api\/booking\/([^/]+)\/sitzung-zuruecknehmen$/.exec(path) || [];
    if (method === 'POST' && zurueckId) {
      const ziel = state.bookings.find((item) => item.id === zurueckId);
      const session = state.sessions.find((item) => item.booking_id === zurueckId && item.status === 'done');
      if (ziel?.status !== 'completed' || !session || body?.startzeit !== ziel.start_time) return reject(path);
      const antwort = { zurueckgenommen: body.nurPruefen !== true, selber_tag: true, kassiert_eur: 18.88, notiz_bleibt: true,
        verordnungen: [{ id: test.prescriptionId, ausstellungsdatum: state.prescriptions[0].ausstellungsdatum, is_dringend: false,
          erste_sitzung: true, naechster_beginn: '2026-10-20' }] };
      if (!antwort.zurueckgenommen) return reply(200, antwort);
      Object.assign(session, { status: 'planned', done_at: null });
      ziel.status = 'confirmed';
      Object.assign(state.prescriptions[0], { status: 'confirmed', behandlungsbeginn: null });
      event('booking.reopen', { id: zurueckId, sessionId: session.id });
      refreshTables();
      return reply(200, antwort);
    }
    return null;
  }

  /** Wer zahlt: Art an der Verordnung und Versicherung am Patienten, für die Anzeige im Termin. */
  const setzeZahler = (rezeptart, versicherung) => {
    for (const rx of state.prescriptions) rx.rezeptart = rezeptart;
    for (const lead of tables.leads) if (lead.id === test.patientId) lead.insurance_type = versicherung;
    refreshTables();
  };
  window.__physioTest = { snapshot: () => structuredClone(state), api, setzeZahler };

  const diagnosis = {
    kind: 'icd', code: test.icd, titel: 'Synthetische Rückenschmerzen', bereich: 'physiotherapy', terminal: true, in_sector: true,
  };
  const group = {
    kind: 'dg', code: test.diagnosisGroup, titel: 'Wirbelsäulenerkrankungen', bereich: 'physiotherapy', terminal: true, in_sector: true,
  };
  const matches = (query, text) => text.toLowerCase().includes(String(query || '').trim().toLowerCase());
  const knownReadRpcs = new Set(['get_default_business', 'get_my_permissions', 'team_abwesenheiten', 'termine_je_patient']);
  return (...args) => {
    const client = createBaseClient(...args);
    const baseRpc = client._rpcLauf;
    client._rpcLauf = async (name, args = {}) => {
      if (name === 'search_heilmittel') {
        const kg = { code: test.serviceCode, label: service.title, kuerzel: 'KG', bereich: 'physiotherapy', dauer: '20' };
        return ok(matches(args.p_q, `${kg.code} ${kg.label} ${kg.kuerzel}`) ? [kg] : []);
      }
      if (name === 'search_diagnosen') {
        const candidates = args.p_kind === 'dg' ? [group] : args.p_kind === 'icd' ? [diagnosis] : [group, diagnosis];
        return ok(candidates.filter(({ code, titel }) => matches(args.p_q, `${code} ${titel}`)));
      }
      // Nur das Nötige für den Klickweg; Regeln und Sperren prüft der SQL-Test zu 0185.
      if (name === 'termin_nicht_erschienen') {
        const ziel = state.bookings.find((item) => item.id === args.p_booking_id);
        if (ziel?.status !== 'confirmed' || ziel.start_time !== args.p_startzeit) return { data: null, error: { code: 'PT409', message: 'TERMIN_GEAENDERT' } };
        const frei = state.sessions.filter((item) => item.booking_id === ziel.id);
        Object.assign(ziel, { status: 'no_show', no_show: true, cancellation_reason: args.p_grund,
          no_show_session_links: frei.map((item) => ({ session_id: item.id, prescription_id: item.prescription_id })) });
        for (const item of frei) Object.assign(item, { booking_id: null, status: 'planned' });
        event('booking.noshow', { id: ziel.id });
        refreshTables();
        return ok({ freigegeben: frei.length, verordnungen: [test.prescriptionId] });
      }
      if (knownReadRpcs.has(name)) return baseRpc(name, args);
      bad(`Unbekannter RPC ${name}`);
      return { data: null, error: { code: 'FIXTURE_REQUIRED', message: `Unbekannter RPC ${name}` } };
    };
    return client;
  };
}
