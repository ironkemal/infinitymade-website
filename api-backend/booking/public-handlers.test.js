import test, { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { slotParameter } from './slot-parameter.js';
import { meetErlaubt } from './meet-regel.js';
import * as guards from './public-guards.js';
import { requestToken } from './status.js';
import { escHtml, mailBetreff } from './html-escape.js';
import { pruefeWidgetAnfrage, pruefeOeffentlichePatientAngaben, pruefeKontaktNeuePerson, baueWidgetNotiz } from './widget-guards.js';
import { patientenNameMuster } from './patienten-namensabgleich.js';
import { raumBuchungsFehler, raumNameFuerBuchung } from '../lib/raum-automatik.js';
import { normalisiereTelefon } from '../lib/telefon.js';
import { POW_FEHLERTEXT, pruefeLoesung as realPruefeLoesung, stelleAufgabe } from '../lib/anfrage-pow.js';
import { createHash } from 'node:crypto';
import { sendePraxisHinweis as realSendePraxisHinweis, sendePatientTerminBestaetigung as realSendePatientTerminBestaetigung, sendeEingangsbestaetigung as realSendeEingangsbestaetigung } from '../lib/system-mails.js';

const serverSrc = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const extract = (s, e) => serverSrc.slice(serverSrc.indexOf(s), serverSrc.indexOf(e));
const bookingCode = extract("app.post('/api/booking/create'", '// 5. Verify Company Code');
const requestCode = extract("app.post('/api/booking-request/create'", '// GET /api/booking-request/list');

let bookingHandler, requestHandler, currentDb, lastAuditOwner;
// Rechenaufgabe (#394): Standard „gelöst“, einzelne Tests schalten auf die echte Prüfung bzw. „verbraucht“.
const POW_G = 'synthetisches-geheimnis-fuer-tests-0123456789';
const POW_OK = () => ({ ok: true, challenge: 'c'.repeat(64), laeuftAb: '2099-01-01T00:00:00.000Z' });
let powPruefen = POW_OK;
let powVerbrauchen = async () => ({ ok: true });
let powVerbrauchZaehler = 0;
let lastMail = null;
let slotsCounter = 0, mailCounter = 0, calendarCounter = 0, approvedCounter = 0, logAccessCounter = 0;

const mockSupabase = {
  async rpc(fn, { p_anfrage, p_patient }) {
    assert.equal(fn, 'buchungsanfrage_mit_patient');
    currentDb.rpcCalls++;
    if (currentDb.rpcError) return { data: null, error: currentDb.rpcError };
    const patient_id = 'PN';
    const id = 'BR';
    currentDb.writes.push({ table: 'patients', data: { id: patient_id, ...p_patient, owner_id: p_anfrage.owner_id } });
    currentDb.writes.push({ table: 'booking_requests', data: { id, ...p_anfrage, patient_id } });
    return { data: { id, patient_id }, error: null };
  },
  from(table) {
    let filters = {}, write = null;
    const b = {
      select: () => b,
      eq: (col, val) => { filters[col] = val; return b; },
      is: (col, val) => { filters[col] = val; return b; },
      insert: (p) => {
        write = p;
        for (const r of (Array.isArray(p) ? p : [p])) {
          currentDb.writes.push({ table, data: { id: table === 'bookings' ? 'B' : 'BR', ...r } });
        }
        return b;
      },
      gte: () => b,
      limit: () => b,
      forUpdate: () => b,
      maybeSingle: () => b.then(),
      single: () => b.then(),
      then: (res) => {
        if (write && currentDb.bookingInsertError && table === 'bookings') {
          const out = { data: null, error: currentDb.bookingInsertError };
          return res ? res(out) : Promise.resolve(out);
        }
        if (currentDb.error) {
          const out = { data: null, error: currentDb.error };
          return res ? res(out) : Promise.resolve(out);
        }
        if (write) {
          const last = currentDb.writes[currentDb.writes.length - 1]?.data || { id: 'B' };
          const out = { data: last, error: null };
          return res ? res(out) : Promise.resolve(out);
        }
        currentDb.reads++;
        const list = currentDb.tables[table] || [];
        const match = list.find(r => Object.entries(filters).every(([k, v]) => r[k] === v)) || null;
        const out = { data: match, error: null };
        return res ? res(out) : Promise.resolve(out);
      }
    };
    return b;
  }
};

const ctx = vm.createContext({
  ...guards, slotParameter,
  raumBuchungsFehler, raumNameFuerBuchung, normalisiereTelefon,
  POW_GEHEIMNIS: POW_G, POW_FEHLERTEXT,
  pruefeLoesung: (pow, opt) => powPruefen(pow, opt),
  verbraucheLoesung: async (...a) => { powVerbrauchZaehler++; return powVerbrauchen(...a); },
  requestToken, escHtml, mailBetreff, pruefeWidgetAnfrage, pruefeOeffentlichePatientAngaben, pruefeKontaktNeuePerson, baueWidgetNotiz, patientenNameMuster, ANFRAGEN_TAGESDECKEL: 100,
  app: {
    post(path, ...m) {
      const fn = m[m.length - 1];
      if (path === '/api/booking/create') bookingHandler = fn;
      if (path === '/api/booking-request/create') requestHandler = fn;
    }
  },
  publicBookingLimiter: (req, res, next) => next?.(),
  bookingRequestLimiter: (req, res, next) => next?.(),
  bookingRequestAdresseLimiter: (req, res, next) => next?.(),
  slotsLookupLimiter: (req, res, next) => next?.(),
  supabase: mockSupabase,
  getAvailableSlots: async () => { slotsCounter++; return { slots: ['10:00'] }; },
  berlinLocalToUTC: (d, t) => new Date(`${d}T${t || '00:00'}:00Z`),
  timeToMins: (t) => { const [h, m] = (t || '00:00').split(':').map(Number); return h * 60 + m; },
  utcToBerlinMinutes: () => 0,
  BUSINESS_TZ: 'Europe/Berlin',
  SLOT_STEP_MINUTES: 15,
  newOAuthClient: () => { calendarCounter++; throw new Error('newOAuthClient called'); },
  google: { auth: { OAuth2: function() { throw new Error('OAuth2 called'); } } },
  calendar: () => { throw new Error('calendar called'); },
  logAccess: (_supabase, entry) => { logAccessCounter++; lastAuditOwner = entry.ownerId; },
  meetErlaubt,
  // Für die Auto-Annehmen-Fälle (A4): ohne diese Stubs endete der Weg vor dem Zähler in einem ReferenceError.
  gehoertZurPraxis: async (empId, ownerId) => empId === F.therapist.id && ownerId === F.owner.id,
  leadAusAnfrage: async () => F.lead.id,
  vorhandeneAkte: async () => F.lead.id,
  akteNachAnnahme: async () => F.lead.id,
  leadAlsGebuchtMarkieren: async () => {},
  createBookingsFromRequest: () => { approvedCounter++; throw new Error('approved helper called'); },
  createBookingsFromRequestFactory: () => () => { approvedCounter++; throw new Error('approved helper called'); },
  // A5: Echte Systemmail-Helfer mit injiziertem Transport-Capture + sofortigem Nachlauf im Sandbox-Test.
  sendePraxisHinweis: (opt) => realSendePraxisHinweis({
    ...opt,
    env: { SMTP_HOST: 'synthetic.invalid', SMTP_FROM: 'synthetic@example.invalid' },
    kutu: () => false,
    transportFabrik: () => ({ sendMail: (m) => { lastMail = m; mailCounter++; return Promise.resolve({ messageId: 'm1' }); }, close() {} }),
  }),
  sendePatientTerminBestaetigung: (opt) => realSendePatientTerminBestaetigung({
    ...opt,
    env: { SMTP_HOST: 'synthetic.invalid', SMTP_FROM: 'synthetic@example.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' },
    kutu: () => false,
    transportFabrik: () => ({ sendMail: (m) => { lastMail = m; mailCounter++; return Promise.resolve({ messageId: 'm1' }); }, close() {} }),
  }),
  sendeEingangsbestaetigung: (opt) => realSendeEingangsbestaetigung({
    ...opt,
    env: { SMTP_HOST: 'synthetic.invalid', SMTP_FROM: 'synthetic@example.invalid' },
    kutu: () => false,
    transportFabrik: () => ({ sendMail: (m) => { lastMail = m; mailCounter++; return Promise.resolve({ messageId: 'm1' }); }, close() {} }),
  }),
  setImmediate: (fn) => { fn(); },
  // Seit AUFTRAG-MAILVERSAND waehlt lib/mail.js mailKanal() den Weg; hier: Box-/SaaS-SMTP aus der Umgebung.
  mailKanal: async () => ({
    weg: 'smtp', quelle: 'env',
    transport: () => ({ sendMail: (m) => { lastMail = m; mailCounter++; return Promise.resolve(); } }),
    from: () => 'synthetic@example.invalid',
  }),
  appBaseUrl: () => 'https://synthetic.invalid',
  process: { env: { SMTP_HOST: 'synthetic.invalid', SUPABASE_SERVICE_ROLE_KEY: 'test-secret' } },
  console, Date, Error, Math, parseInt, parseFloat, String, Number, Boolean, Object, Array, Promise, JSON
});

vm.runInContext(bookingCode, ctx);
vm.runInContext(requestCode, ctx);

const F = {
  owner: { id: 'O', role: 'owner', owner_id: null, is_active: true, email: null, business_name: 'Praxis O', auto_approve: false },
  therapist: { id: 'T', role: 'employee', owner_id: 'O', is_active: true },
  service: { id: 'S', name: 'Svc', duration_minutes: 60, price: 50, owner_id: 'O', is_group: false, is_online_meeting: false, is_internal: false },
  lead: { id: 'L', owner_id: 'O' },
  patient: { id: 'P', owner_id: 'O' }
};

function resetDb(overrides = {}) {
  powPruefen = POW_OK; powVerbrauchen = async () => ({ ok: true }); powVerbrauchZaehler = 0;
  lastMail = null; lastAuditOwner = undefined; slotsCounter = 0; mailCounter = 0; calendarCounter = 0; approvedCounter = 0; logAccessCounter = 0;
  currentDb = {
    tables: {
      profiles: [F.owner, F.therapist],
      services: [F.service],
      leads: [F.lead],
      patients: [F.patient],
      calendar_integrations: [],
      bookings: [],
      booking_requests: [],
      ...overrides.tables
    },
    writes: [],
    reads: 0,
    rpcCalls: 0,
    rpcError: overrides.rpcError || null,
    bookingInsertError: overrides.bookingInsertError || null,
    error: overrides.error || null
  };
}

const mockRes = () => {
  const res = {
    statusCode: 200,
    body: null,
    status(code) { res.statusCode = code; return res; },
    json(data) { res.body = data; return res; }
  };
  return res;
};

describe('Public Booking Handlers Guard & Honeypot Suite', () => {
  beforeEach(() => resetDb());

  it('Honeypot trapped returns 200 { success: true } with ZERO DB/slots/calendar/mail on both routes', async () => {
    const resBooking = mockRes();
    await bookingHandler({ body: { website: 'spam.com', serviceId: 'S' } }, resBooking);
    assert.equal(resBooking.statusCode, 200);
    assert.deepEqual(resBooking.body, { success: true });
    assert.equal(currentDb.reads, 0);
    assert.equal(currentDb.writes.length, 0);
    assert.equal(slotsCounter, 0);
    assert.equal(mailCounter, 0); assert.equal(calendarCounter, 0);

    const resReq = mockRes();
    await requestHandler({ body: { website: 'bot-fill', owner_id: 'O' } }, resReq);
    assert.equal(resReq.statusCode, 200);
    assert.deepEqual(resReq.body, { success: true });
    assert.equal(currentDb.reads, 0);
    assert.equal(currentDb.writes.length, 0);
    assert.equal(slotsCounter, 0);
    assert.equal(mailCounter, 0); assert.equal(calendarCounter, 0);
  });

  it('Honeypot invalid types return 400 Ungültige Anfrage with ZERO DB on both routes', async () => {
    const resBooking = mockRes();
    await bookingHandler({ body: { website: 12345 } }, resBooking);
    assert.equal(resBooking.statusCode, 400);
    assert.equal(resBooking.body?.error, 'Ungültige Anfrage');
    assert.equal(currentDb.reads, 0);
    assert.equal(currentDb.writes.length, 0);

    const resReq = mockRes();
    await requestHandler({ body: { website: true } }, resReq);
    assert.equal(resReq.statusCode, 400);
    assert.equal(resReq.body?.error, 'Ungültige Anfrage');
    assert.equal(currentDb.reads, 0);
    assert.equal(currentDb.writes.length, 0);
  });

  it('Legacy valid anonymous booking writes exactly 1 with owner O from service, ignoring body owner attacker', async () => {
    const res = mockRes();
    const req = {
      body: {
        userId: 'T', serviceId: 'S', leadId: 'L',
        date: '2099-01-01', time: '10:00',
        customerName: 'Max Mustermann', customerEmail: 'max@example.com',
        owner_id: 'ATTACKER_ID'
      },
      headers: {}, ip: '127.0.0.1', path: '/api/booking/create'
    };
    await bookingHandler(req, res);
    assert.equal(res.statusCode, 200);
    assert.equal(currentDb.writes.length, 1);
    assert.equal(currentDb.writes[0].table, 'bookings');
    assert.equal(currentDb.writes[0].data.owner_id, 'O');
    assert.equal(lastAuditOwner, 'O');
    assert.notEqual(currentDb.writes[0].data.owner_id, 'ATTACKER_ID');
    assert.equal(slotsCounter, 1);
  });

  it('Canonical owner priority: service owner_id O over user_id OTHER with therapist valid under O', async () => {
    resetDb({
      tables: {
        services: [{ ...F.service, id: 'S2', owner_id: 'O', user_id: 'OTHER' }]
      }
    });
    const res = mockRes();
    await bookingHandler({
      headers: {}, body: { userId: 'T', serviceId: 'S2', leadId: 'L', date: '2099-01-01', time: '10:00', customerName: 'Max', customerEmail: 'm@ex.com' }
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(currentDb.writes.length, 1);
    assert.equal(currentDb.writes[0].data.owner_id, 'O');
    assert.equal(lastAuditOwner, 'O');
  });

  it('Root check: root owner as therapist (data.id === canonicalOwnerId) succeeds', async () => {
    const res = mockRes();
    await bookingHandler({
      headers: {}, body: { userId: 'O', serviceId: 'S', leadId: 'L', date: '2099-01-01', time: '10:00', customerName: 'Max', customerEmail: 'm@ex.com' }
    }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(currentDb.writes.length, 1);
    assert.equal(currentDb.writes[0].data.owner_id, 'O');
    assert.equal(lastAuditOwner, 'O');
  });

  it('Booking rejects before slots and zero writes on invalid guards', async () => {
    resetDb({ tables: { profiles: [{ ...F.owner, is_active: false }, F.therapist] } });
    let res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Ungültige Praxis');
    assert.equal(slotsCounter, 0);
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { services: [{ ...F.service, is_internal: true }] } });
    res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Service nicht verfügbar');
    assert.equal(slotsCounter, 0);
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { profiles: [F.owner, { ...F.therapist, owner_id: 'FOREIGN' }] } });
    res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Ungültiger Therapeut');
    assert.equal(slotsCounter, 0);
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { profiles: [F.owner, { ...F.therapist, is_active: false }] } });
    res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Therapeut nicht verfügbar');
    assert.equal(slotsCounter, 0);
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { leads: [{ id: 'L', owner_id: 'FOREIGN' }] } });
    res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', leadId: 'L', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Ungültiger Lead');
    assert.equal(slotsCounter, 0);
    assert.equal(currentDb.writes.length, 0);
  });

  it('Request: Sitzungszahl nur 1 bis 99, sonst 400 ohne Schreibzugriff', async () => {
    for (const feld of ['verordnung_sitzungen', 'session_count']) {
      for (const wert of [100, 1e9, '1000000000', '0x10', '1e1', '+5', ' 5', '5.0', '00', -1, 1.5, 'viele', [5], { n: 5 }, true]) {
        resetDb();
        const res = mockRes();
        await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', [feld]: wert } }, res);
        assert.equal(res.statusCode, 400, `${feld}=${JSON.stringify(wert)}`);
        assert.equal(currentDb.writes.length, 0);
      }
      for (const wert of [undefined, null, '', 1, 99, '12']) {
        resetDb();
        const res = mockRes();
        await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', [feld]: wert } }, res);
        assert.notEqual(res.statusCode, 400, `${feld}=${JSON.stringify(wert)}: ${JSON.stringify(res.body)}`);
        assert.ok(currentDb.writes.length > 0);
      }
    }
  });

  it('Request rejects foreign service / patient / inactive employee / invalid owner with zero writes', async () => {
    resetDb({ tables: { services: [{ ...F.service, owner_id: 'FOREIGN' }] } });
    let res = mockRes();
    await requestHandler({ body: { owner_id: 'O', service_id: 'S', payment_type: 'selbstzahler', dsgvo_consent: true } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Service not found');
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { patients: [{ id: 'P', owner_id: 'FOREIGN' }] } });
    res = mockRes();
    await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', dsgvo_consent: true } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Ungültiger Patient');
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { profiles: [F.owner, { ...F.therapist, is_active: false }] } });
    res = mockRes();
    await requestHandler({ body: { owner_id: 'O', employee_id: 'T', payment_type: 'selbstzahler', dsgvo_consent: true } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Therapeut nicht verfügbar');
    assert.equal(currentDb.writes.length, 0);

    resetDb({ tables: { profiles: [{ ...F.owner, owner_id: 'PARENT' }] } });
    res = mockRes();
    await requestHandler({ body: { owner_id: 'O', payment_type: 'selbstzahler', dsgvo_consent: true } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.error, 'Ungültige Praxis');
    assert.equal(currentDb.writes.length, 0);
  });

  it('Service-free request works and creates exactly 1 booking_request without mail/helper', async () => {
    const res = mockRes();
    await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', dsgvo_consent: true } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(currentDb.writes.length, 1);
    assert.equal(currentDb.writes[0].table, 'booking_requests');
    assert.equal(approvedCounter, 0);
    assert.equal(mailCounter, 0); assert.equal(calendarCounter, 0);
  });

  // Befund A4, 01.12.2026: GKV/BG waren nur in der Oberfläche ausgenommen. Die Typenliste
  // schreibt die Praxis selbst per PostgREST — der Server muss die Regel selbst durchsetzen.
  for (const art of ['gkv', 'bg']) {
    it(`Auto-Annehmen: ${art} wird auch bei gespeicherter Freigabe nie automatisch angenommen`, async () => {
      const owner = { ...F.owner, booking_auto_approve: true, booking_auto_approve_types: ['selbstzahler', 'pkv', art] };
      resetDb({ tables: { profiles: [owner, F.therapist] } });
      const res = mockRes();
      await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: art, employee_id: 'T',
        preferred_date: '2030-01-07', preferred_time: '10:00', dsgvo_consent: true } }, res);
      assert.equal(approvedCounter, 0);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.status, 'pending');
    });
  }

  it('Auto-Annehmen: Selbstzahler mit Freigabe erreicht weiterhin den Annahmeweg (Gegenprobe)', async () => {
    const owner = { ...F.owner, booking_auto_approve: true, booking_auto_approve_types: ['selbstzahler'] };
    resetDb({ tables: { profiles: [owner, F.therapist] } });
    await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', employee_id: 'T', service_id: 'S',
      preferred_date: '2030-01-07', preferred_time: '10:00', dsgvo_consent: true } }, mockRes());
    assert.equal(approvedCounter, 1);
  });

  // 10.12.2026: „Weiß ich nicht, die Praxis wählt“ schickt keine Leistung; ein Termin ohne Leistung
  // darf nicht automatisch entstehen, die Anfrage bleibt offen.
  it('Auto-Annehmen: ohne Leistung bleibt die Anfrage offen', async () => {
    const owner = { ...F.owner, booking_auto_approve: true, booking_auto_approve_types: ['selbstzahler'] };
    resetDb({ tables: { profiles: [owner, F.therapist] } });
    const res = mockRes();
    await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', employee_id: 'T',
      preferred_date: '2030-01-07', preferred_time: '10:00', dsgvo_consent: true } }, res);
    assert.equal(approvedCounter, 0);
    assert.ok(res.statusCode < 300, `Anfrage angenommen (Status ${res.statusCode})`);
  });

  // Befund C4 (01.12.2026): „kein-email“ in der Kartei — die Online-Buchung prüfte das Format nicht.
  it('Online-Buchung: ungültige E-Mail wird vor jedem Schreibzugriff abgewiesen, leere bleibt erlaubt', async () => {
    resetDb();
    const res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2030-01-07', time: '10:00', customerName: 'TEST Person', customerEmail: 'kein-email', customerPhone: '0170' } }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /E-Mail/);
    assert.equal(currentDb.writes.length, 0);
  });

  it('Widget-Anfrage: kein Auto-Annehmen, Token, Notiz vom Server, Praxis-Mail ohne Freitext', async () => {
    const owner = { ...F.owner, email: 'praxis@example.invalid', booking_auto_approve: true, booking_auto_approve_types: ['selbstzahler'] };
    resetDb({ tables: { profiles: [owner, F.therapist] } });
    const res = mockRes();
    await requestHandler({ body: {
      source: 'widget', owner_id: 'O', payment_type: 'selbstzahler', employee_id: 'T',
      patient: { vorname: "O'Brien", nachname: 'Muster', geburtsdatum: '1980-02-03', telefon: '0123456' },
      notizen: '<img src=x onerror=alert(1)>',
      widget: { anliegen: 'ohne_rezept', hausbesuch: false, flexibel: true, mitteilung: 'Hallo <b>Welt</b>' },
    } }, res);
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.status, 'pending');
    assert.equal(currentDb.rpcCalls, 1);
    assert.match(res.body.token, /^[0-9a-f]{32}$/);
    assert.equal(approvedCounter, 0);
    const gespeichert = currentDb.writes.find((w) => w.table === 'booking_requests').data;
    assert.equal(gespeichert.notizen, 'Anliegen: Ohne Rezept – Fußpflege / Beratung\nZeit: flexibel\nMitteilung: Hallo Welt');
    assert.equal(gespeichert.preferred_date, null);
    assert.equal(gespeichert.preferred_time, null);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(mailCounter, 1);
    assert.ok(!/Hallo|img|Notiz:/.test(lastMail.html), 'Freitext gehoert nicht in die Praxis-Mail');
    assert.ok(lastMail.html.includes('Dashboard'));
  });

  it('Neupatient: Archivkonflikt oder veralteter RPC-Cache führt zu keinem getrennten Insert', async () => {
    const body = { owner_id: 'O', payment_type: 'selbstzahler', patient: { vorname: 'QA', nachname: 'Muster', geburtsdatum: '1980-02-03', telefon: '0151 2345678' } };
    for (const [rpcError, status] of [
      [{ code: '42501', message: 'STANDORT_ARCHIVIERT' }, 409],
      [{ code: 'PGRST202' }, 503],
      [{ code: '42883' }, 500],
    ]) {
      resetDb({ rpcError });
      const res = mockRes();
      await requestHandler({ body }, res);
      assert.equal(res.statusCode, status);
      assert.equal(currentDb.rpcCalls, 1);
      assert.equal(currentDb.writes.length, 0);
    }
  });

  it('Widget-Anfrage ohne Kontakt wird serverseitig abgelehnt (direkter POST)', async () => {
    const res = mockRes();
    await requestHandler({ body: {
      source: 'widget', owner_id: 'O', payment_type: 'selbstzahler',
      patient: { vorname: 'Max', nachname: 'Muster', geburtsdatum: '1980-02-03' },
      widget: { anliegen: 'rezept', flexibel: true },
    } }, res);
    assert.equal(res.statusCode, 400);
    assert.match(res.body.error, /E-Mail oder Telefon/);
    assert.equal(currentDb.writes.length, 0);
  });

  it('Mehrere E-Mail-Adressen werden auch OHNE source=widget abgelehnt (S-56)', async () => {
    const res = mockRes();
    await requestHandler({ body: {
      owner_id: 'O', payment_type: 'selbstzahler',
      patient: { vorname: 'Max', nachname: 'Muster', geburtsdatum: '1980-02-03', email: 'a@x.de, b@y.de' },
    } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(currentDb.writes.length, 0);
  });

  it('Group parent room exhaustion returns 409 before participant, mail or calendar work', async () => {
    resetDb({
      tables: { services: [{ ...F.service, is_group: true }] },
      bookingInsertError: { code: 'P0001', message: 'Kein freier Raum mit der benötigten Ausstattung' }
    });
    const res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body.error, raumBuchungsFehler(currentDb.bookingInsertError));
    assert.equal(currentDb.writes.length, 1);
    assert.equal(currentDb.writes[0].data.is_group, true);
    assert.equal(currentDb.writes[0].data.group_parent_id, undefined);
    assert.equal(mailCounter, 0);
    assert.equal(calendarCounter, 0);
    assert.equal(logAccessCounter, 0);
  });

  it('Unrelated group parent insert errors remain generic 500 without downstream work', async () => {
    resetDb({
      tables: { services: [{ ...F.service, is_group: true }] },
      bookingInsertError: { code: 'XX000', message: 'private database detail' }
    });
    const res = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, res);
    assert.equal(res.statusCode, 500);
    assert.equal(res.body.error, 'Interner Serverfehler');
    assert.equal(currentDb.writes.length, 1);
    assert.equal(mailCounter, 0);
    assert.equal(calendarCounter, 0);
  });

  it('Invalid public booking slot controls stop before slot lookup, writes or mail', async () => {
    for (const patch of [{step:-1},{step:0},{step:'junk'},{step:0.1},{buffer:-1},{buffer:'5junk'}]) {
      resetDb(); const res=mockRes();
      await bookingHandler({body:{userId:'T',serviceId:'S',date:'2099-01-01',time:'10:00',...patch}},res);
      assert.equal(res.statusCode,400,JSON.stringify(patch));
      assert.equal(slotsCounter,0); assert.equal(currentDb.writes.length,0);
      assert.equal(mailCounter,0); assert.equal(calendarCounter,0);
    }
  });

  // Befund B1 (02.12.2026): Telefonnummern konsistent prüfen und im E.164-Format normalisieren
  it('Online-Buchung & Anfrage: ungültige Telefonnummer wird vor jedem Schreibzugriff abgewiesen', async () => {
    for (const bad of ['abc', '0170', '0170+123456', '1234567890123456']) {
      resetDb();
      const resB = mockRes();
      await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2030-01-07', time: '10:00', customerName: 'TEST Person', customerPhone: bad } }, resB);
      assert.equal(resB.statusCode, 400, `booking ${bad}`);
      assert.match(resB.body.error, /Telefonnummer/);
      assert.equal(currentDb.writes.length, 0);

      resetDb();
      const resR = mockRes();
      await requestHandler({ body: { owner_id: 'O', payment_type: 'selbstzahler', dsgvo_consent: true, patient: { vorname: 'Erika', nachname: 'Muster', geburtsdatum: '1980-01-01', telefon: bad } } }, resR);
      assert.equal(resR.statusCode, 400, `request ${bad}`);
      assert.match(resR.body.error, /Telefonnummer/);
      assert.equal(currentDb.writes.length, 0);
    }
  });

  it('Online-Buchung: Lead-Suche per Telefon normalisiert 0170/... auf +49... statt nackter Ziffern', async () => {
    resetDb({ tables: { leads: [{ id: 'L-ALT', owner_id: 'O', phone: '+49 170 1234567', phone_normalized: '+491701234567', status: 'new' }] } });
    // update-Stub auf mockSupabase wird bei existierendem Lead aufgerufen
    const origFrom = mockSupabase.from;
    const updates = [];
    mockSupabase.from = (table) => {
      const b = origFrom(table);
      b.limit = () => b;
      b.update = (u) => { updates.push({ table, u }); return b; };
      return b;
    };
    try {
      const res = mockRes();
      await bookingHandler({ headers: {}, body: { userId: 'T', serviceId: 'S', date: '2030-01-07', time: '10:00', customerName: 'Erika Muster', customerPhone: '0170 / 123 45 67' } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(currentDb.writes.filter(w => w.table === 'leads').length, 0, 'bestehender Lead muss über +491701234567 gefunden werden, keine Dublette');
      assert.ok(updates.some(x => x.table === 'bookings' && x.u.lead_id === 'L-ALT'), 'Buchung wird mit dem gefundenen Lead verknüpft');
    } finally {
      mockSupabase.from = origFrom;
    }
  });

  it('Database error 500 returns Interner Serverfehler with no effects on both routes', async () => {
    resetDb({ error: new Error('Postgres connection failed') });
    const resBooking = mockRes();
    await bookingHandler({ body: { userId: 'T', serviceId: 'S', date: '2099-01-01', time: '10:00' } }, resBooking);
    assert.equal(resBooking.statusCode, 500);
    assert.equal(resBooking.body?.error, 'Interner Serverfehler');
    assert.equal(slotsCounter, 0);
    assert.equal(currentDb.writes.length, 0);

    const resReq = mockRes();
    await requestHandler({ body: { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler', dsgvo_consent: true } }, resReq);
    assert.equal(resReq.statusCode, 500);
    assert.equal(resReq.body?.error, 'Interner Serverfehler');
    assert.equal(currentDb.writes.length, 0);
  });
});

describe('Rechenaufgabe vor der Terminanfrage (#394, S-06)', () => {
  beforeEach(() => resetDb());
  const gueltigerKoerper = { owner_id: 'O', patient_id: 'P', payment_type: 'selbstzahler' };
  const loese = (/** @type {any} */ a) => {
    for (let n = 0; n <= a.maxnumber; n++) if (createHash('sha256').update(a.salt + n).digest('hex') === a.challenge) return n;
    throw new Error('keine Lösung');
  };

  it('ohne Lösung: 400 POW_ERFORDERLICH, keine DB, nichts verbraucht', async () => {
    powPruefen = realPruefeLoesung;
    const res = mockRes();
    await requestHandler({ body: { ...gueltigerKoerper } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(res.body?.code, 'POW_ERFORDERLICH');
    assert.equal(currentDb.reads, 0);
    assert.equal(currentDb.writes.length, 0);
    assert.equal(powVerbrauchZaehler, 0);
  });

  it('gefälschte Lösung: 400 POW_UNGUELTIG; echte Lösung: wird einmal verbraucht und läuft weiter', async () => {
    powPruefen = realPruefeLoesung;
    const a = stelleAufgabe({ geheimnis: POW_G, max: 10_000 });
    const n = loese(a);
    const falsch = mockRes();
    await requestHandler({ body: { ...gueltigerKoerper, pow: { ...a, number: n + 1 } } }, falsch);
    assert.equal(falsch.statusCode, 400);
    assert.equal(falsch.body?.code, 'POW_UNGUELTIG');
    assert.equal(powVerbrauchZaehler, 0);
    const echt = mockRes();
    await requestHandler({ body: { ...gueltigerKoerper, pow: Buffer.from(JSON.stringify({ ...a, number: n })).toString('base64') } }, echt);
    assert.notEqual(echt.body?.code, 'POW_UNGUELTIG');
    assert.equal(powVerbrauchZaehler, 1);
    assert.ok(currentDb.reads > 0, 'nach der Lösung arbeitet die Route mit der DB weiter');
  });

  it('Feldfehler kostet die Lösung nicht (Prüfung vor dem Verbrauch)', async () => {
    const res = mockRes();
    await requestHandler({ body: { owner_id: 'O', payment_type: 'selbstzahler', patient: { vorname: 'Erika', nachname: 'Muster', geburtsdatum: '1980-01-01', telefon: 'x'.repeat(200) } } }, res);
    assert.equal(res.statusCode, 400);
    assert.equal(powVerbrauchZaehler, 0);
    assert.equal(currentDb.reads, 0);
  });

  it('schon verbrauchte Lösung: 409 POW_VERBRAUCHT, keine Praxis-Abfrage, nichts geschrieben', async () => {
    powVerbrauchen = async () => ({ ok: false, code: 'POW_VERBRAUCHT' });
    const res = mockRes();
    await requestHandler({ body: { ...gueltigerKoerper } }, res);
    assert.equal(res.statusCode, 409);
    assert.equal(res.body?.code, 'POW_VERBRAUCHT');
    assert.equal(currentDb.reads, 0);
    assert.equal(currentDb.writes.length, 0);
  });
});
