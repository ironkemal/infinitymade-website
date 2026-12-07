// A2 Ehrlicher Versandstatus: /approve, /decline, /offer und /message warten
// mit Zeitlimit ab, trennen Entscheidung & Mailstatus, rollen bei Mailfehler nie
// zurück und liefern Kopiertext (mailEntwurf).
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import * as status from './status.js';
import { anfrageCommit } from './anfrage-commit.js';
import { folgeterminePruefen } from './folgetermine.js';
import { createBookingsFromRequestFactory } from './from-request.js';
import { entwurfBestaetigt, entwurfAbgelehnt, entwurfGegenangebot, entwurfNachricht } from '../lib/mail-entwurf.js';
import * as mailLib from '../lib/mail.js';

const source = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const schnitt = (/** @type {string} */ von, /** @type {string} */ bis) => {
  const a = source.indexOf(von);
  const b = source.indexOf(bis, a);
  assert.ok(a >= 0 && b > a, `Marker fehlt: ${von} … ${bis}`);
  return source.slice(a, b);
};
const code = [
  schnitt("app.post('/api/booking-request/approve'", '// POST /api/booking-request/cancel'),
  schnitt("app.post('/api/booking-request/offer'", '// POST /api/booking-request/accept-offer'),
].join('\n');

const MORGEN = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);

/** @param {{ sendMailImpl?: (...a: any[]) => Promise<any>, kanalWeg?: 'smtp' | 'kein', kanalFehler?: string | null, kanalThrows?: boolean, kutu?: boolean, email?: string | null }} [opts] */
function umgebung(opts = {}) {
  const { sendMailImpl = async () => ({}), kanalWeg = 'smtp', kanalFehler = null, kanalThrows = false, kutu = false, email = 'pat@example.invalid' } = opts;
  const reqRow = {
    id: 'anf-1', owner_id: 'owner-1', patient_id: 'pat-1', employee_id: 'owner-1',
    status: 'pending', preferred_date: MORGEN, preferred_time: '10:00',
    verordnung_sitzungen: 1, updated_at: '2026-12-01T08:00:00Z',
    patients: { vorname: 'Erika', nachname: 'Muster', email },
  };
  let closed = 0;
  let mailFinished = false;
  const supabase = {
    from(/** @type {string} */ t) {
      /** @type {any} */
      const b = {
        select: () => b, eq: () => b,
        update: (/** @type {any} */ patch) => {
          if (t === 'booking_requests') Object.assign(reqRow, patch);
          return b;
        },
        maybeSingle: async () => ({
          data: t === 'profiles'
            ? { id: 'owner-1', business_name: 'Testpraxis', email: 'praxis@example.invalid', owner_first_name: 'Anna', owner_last_name: 'Therapie' }
            : { ...reqRow },
          error: null,
        }),
      };
      return b;
    },
    rpc: async () => ({ data: { booking_id: 'bk-1', booking_ids: ['bk-1'], sessions_created: 1 }, error: null }),
  };
  const createBookingsFromRequest = createBookingsFromRequestFactory({
    supabase,
    berlinLocalToUTC: (/** @type {string} */ d, /** @type {string} */ t) => new Date(`${d}T${t}:00Z`),
    generateRecurringDates: () => [],
    getAvailableSlots: async () => ({ slots: ['09:00', '10:00', '11:00'] }),
  });
  /** @type {Record<string, any>} */
  const routen = {};
  const kanal = {
    weg: kanalWeg,
    quelle: kanalWeg === 'smtp' ? 'db' : null,
    fehler: kanalFehler,
    preset: 'ionos',
    absender: 'praxis@example.invalid',
    from: (/** @type {string} */ n) => `"${n || 'Praxis'}" <praxis@example.invalid>`,
    transport: () => ({
      sendMail: async (/** @type {any} */ m) => {
        try { return await sendMailImpl(m); }
        finally { mailFinished = true; }
      },
      close: () => { closed++; },
    }),
  };
  vm.runInNewContext(code, {
    ...status,
    crypto, Buffer, Date, URL, setTimeout, clearTimeout,
    process: { env: { SUPABASE_SERVICE_ROLE_KEY: 'test-key', MAIL_SEND_TIMEOUT_MS: '80' } },
    app: { post: (/** @type {string} */ p, /** @type {any[]} */ ...m) => { routen[p.split('/').pop() || ''] = m.at(-1); } },
    requireAuthAI() {}, bookingRequestApprovalLimiter() {}, bookingRequestLimiter() {},
    supabase, anfrageCommit, folgeterminePruefen, createBookingsFromRequest,
    gehoertZurPraxis: async () => true,
    anfrageKorrekturenPruefen: async () => ({ aenderungen: {} }),
    vorhandeneAkte: async () => 'lead-1',
    akteNachAnnahme: async () => 'lead-1',
    leadAlsGebuchtMarkieren: async () => {},
    mailKanal: async () => { if (kanalThrows) throw new Error('db hiccup'); return kanal; },
    mailEntwurfStattVersand: (/** @type {any} */ k) => Boolean(kutu && k?.weg !== 'smtp'),
    entwurfBestaetigt, entwurfAbgelehnt, entwurfGegenangebot, entwurfNachricht,
    fehlerHinweis: mailLib.fehlerHinweis,
    sendeMailEhrlich: (/** @type {any} */ o) => /** @type {any} */ (mailLib).sendeMailEhrlich({ zeitlimitMs: 80, logger: { error() {} }, ...o }),
    meldeVerbindungsfehler: async () => {},
    appBaseUrl: () => 'https://app.praxura.invalid',
    renderePraxuraMail: (/** @type {any} */ o) => ({ html: `<p>${o.titel}</p>`, text: o.titel }),
    baueMailOptionen: (/** @type {any} */ o) => o,
    getAvailableSlots: async () => ({ slots: ['09:00', '10:00', '11:00'] }),
    console: { error() {}, warn() {}, log() {} },
  });
  /** @param {string} name @param {any} body */
  const call = async (name, body) => {
    const res = { code: 200, body: /** @type {any} */ (null), status(/** @type {number} */ c) { this.code = c; return this; }, json(/** @type {any} */ b) { this.body = b; return this; } };
    await routen[name]({ auth: { userId: 'owner-1', tenantId: 'owner-1' }, body }, res);
    return res;
  };
  return { call, reqRow, getClosed: () => closed, getMailFinished: () => mailFinished };
}

for (const [route, payload] of /** @type {Array<[string, any]>} */ ([
  ['approve', { request_id: 'anf-1', owner_id: 'owner-1' }],
  ['decline', { request_id: 'anf-1', owner_id: 'owner-1', reason: 'Kein Platz' }],
  ['offer', { request_id: 'anf-1', owner_id: 'owner-1', reason: 'Alternativen', alternatives: [{ date: MORGEN, time: '11:00', employee_id: 'owner-1' }] }],
])) {
  test(`A2 /booking-request/${route}: wartet Versand ab und meldet mail_status="angenommen"`, async () => {
    const u = umgebung({
      sendMailImpl: async () => { await new Promise((r) => setTimeout(r, 20)); return { accepted: ['pat@example.invalid'] }; },
    });
    const res = await u.call(route, payload);
    assert.equal(res.code, 200);
    assert.equal(u.getMailFinished(), true, 'Server muss Versand abwarten (kein Fire-and-Forget)');
    assert.equal(res.body.mail_status, 'angenommen');
    assert.equal(res.body.mailEntwurf, undefined);
  });

  test(`A2 /booking-request/${route}: SMTP-Fehler macht Entscheidung NICHT rueckgaengig + liefert Kopiertext`, async () => {
    const u = umgebung({
      sendMailImpl: async () => { throw Object.assign(new Error('auth'), { code: 'EAUTH' }); },
    });
    const res = await u.call(route, payload);
    assert.equal(res.code, 200, 'Entscheidung bleibt gespeichert (200)');
    assert.equal(res.body.mail_status, 'nicht_gesendet');
    assert.equal(res.body.mail_fehler_code, 'EAUTH');
    assert.ok(res.body.mailEntwurf?.to === 'pat@example.invalid');
    assert.ok(res.body.mailEntwurf?.text?.length > 10);
  });

  test(`A2 /booking-request/${route}: Timeout liefert mail_status="unklar" + Kopiertext`, async () => {
    const u = umgebung({ sendMailImpl: () => new Promise(() => {}) });
    const res = await u.call(route, payload);
    assert.equal(res.code, 200);
    assert.equal(res.body.mail_status, 'unklar');
    assert.equal(res.body.mail_fehler_code, 'ETIMEDOUT');
    assert.ok(res.body.mailEntwurf?.to === 'pat@example.invalid');
  });

  test(`A2 /booking-request/${route}: ohne SMTP (SaaS) meldet nicht_eingerichtet + Kopiertext`, async () => {
    const u = umgebung({ kanalWeg: 'kein', kutu: false });
    const res = await u.call(route, payload);
    assert.equal(res.code, 200);
    assert.equal(res.body.mail_status, 'nicht_eingerichtet');
    assert.ok(res.body.mailEntwurf?.to === 'pat@example.invalid');
  });
}

test('A2 /booking-request/message: 200 angenommen, 502 bei Fehler/Timeout mit mail_status + Kopiertext, 503 SaaS ohne SMTP', async () => {
  const ok = umgebung();
  const rOk = await ok.call('message', { request_id: 'anf-1', owner_id: 'owner-1', text: 'Hallo' });
  assert.equal(rOk.code, 200);
  assert.equal(rOk.body.mail_status, 'angenommen');

  const err = umgebung({ sendMailImpl: async () => { throw Object.assign(new Error('auth'), { code: 'EAUTH' }); } });
  const rErr = await err.call('message', { request_id: 'anf-1', owner_id: 'owner-1', text: 'Hallo' });
  assert.equal(rErr.code, 502, 'nie 200 bei Fehler (Alt-Frontend-Kompatibilitaet)');
  assert.equal(rErr.body.mail_status, 'nicht_gesendet');
  assert.ok(rErr.body.mailEntwurf?.to === 'pat@example.invalid');

  const hang = umgebung({ sendMailImpl: () => new Promise(() => {}) });
  const rHang = await hang.call('message', { request_id: 'anf-1', owner_id: 'owner-1', text: 'Hallo' });
  assert.equal(rHang.code, 502);
  assert.equal(rHang.body.mail_status, 'unklar');
  assert.ok(rHang.body.mailEntwurf?.to === 'pat@example.invalid');

  const saasNoSmtp = umgebung({ kanalWeg: 'kein', kutu: false });
  const rSaas = await saasNoSmtp.call('message', { request_id: 'anf-1', owner_id: 'owner-1', text: 'Hallo' });
  assert.equal(rSaas.code, 503);
  assert.equal(rSaas.body.mail_status, 'nicht_eingerichtet');
  assert.ok(rSaas.body.mailEntwurf?.to === 'pat@example.invalid');

  const boxNoSmtp = umgebung({ kanalWeg: 'kein', kutu: true, kanalFehler: 'PASSWORT_NICHT_LESBAR' });
  const rBox = await boxNoSmtp.call('message', { request_id: 'anf-1', owner_id: 'owner-1', text: 'Hallo' });
  assert.equal(rBox.code, 200);
  assert.equal(rBox.body.mail_status, 'nicht_eingerichtet');
  assert.match(rBox.body.mail_hinweis || '', /Passwort/i);
  assert.ok(rBox.body.mailEntwurf?.to === 'pat@example.invalid');
  assert.equal(ok.getClosed(), 1, 'transport.close() muss bei Erfolg aufgerufen werden');
  assert.equal(err.getClosed(), 1, 'transport.close() muss bei Fehler aufgerufen werden');
  assert.equal(hang.getClosed(), 1, 'transport.close() muss bei Timeout aufgerufen werden');
});

test('A2 Review-Haertung: Fehler bei Mail-Vorbereitung nach DB-Commit liefert 200 statt 500 + Kopiertext', async () => {
  const u = umgebung({ kanalThrows: true });
  const r = await u.call('approve', { request_id: 'anf-1', owner_id: 'owner-1' });
  assert.equal(r.code, 200);
  assert.equal(r.body.mail_status, 'nicht_gesendet');
  assert.ok(r.body.mailEntwurf?.to === 'pat@example.invalid');
});
