// A3 Atomarer Storno-Link & Serienauswahl: Route-Tests fuer /cancel-preview und /cancel
// inkl. S-75#2 (kein Status-Orakel), S-75#4 (Cache-Control: no-store, URL-Scrubbing, Referrer-Meta)
// und Mailscanner-Schutz (0 DB-Writes beim Preview).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import * as status from './status.js';

const serverSrc = fs.readFileSync(new URL('../server.js', import.meta.url), 'utf8');
const htmlSrc = fs.readFileSync(new URL('../../booking-request.html', import.meta.url), 'utf8');
const jsSrc = fs.readFileSync(new URL('../../booking-request.js', import.meta.url), 'utf8');

const KEY = 'nur-ein-testschluessel';
const REQ_ID = '11111111-2222-4333-8444-555555555555';
const PAT_ID = '22222222-3333-4444-8555-666666666666';
const OWNER_ID = '33333333-4444-4555-8666-777777777777';
const B1 = 'aaaaaaaa-1111-4222-8333-444444444441';
const B2 = 'aaaaaaaa-1111-4222-8333-444444444442';
const VALID_TOKEN = status.requestToken(KEY, REQ_ID, PAT_ID);

test('A3 Sicherheit: /cancel-preview in OEFFENTLICHE_PATIENTEN_PFADE, no-referrer Meta, Token-Scrubbing', () => {
  assert.match(serverSrc, /\/api\/booking-request\/cancel-preview/, 'cancel-preview muss in server.js registriert und oeffentlich freigegeben sein');
  assert.match(htmlSrc, /<meta\s+name="referrer"\s+content="no-referrer"/i, 'booking-request.html braucht no-referrer');
  assert.ok((jsSrc.match(/history\??\.replaceState/g) || []).length >= 2, 'booking-request.js muss Token sowohl bei accept als auch cancel sofort aus URL entfernen (S-75#4)');
});

function buildRouteFixture({ reqRow = null, previewResult = null, cancelImpl = null } = {}) {
  const start = serverSrc.indexOf("app.post('/api/booking-request/cancel-preview'");
  assert.ok(start >= 0, 'Route POST /api/booking-request/cancel-preview fehlt in server.js');
  const end = serverSrc.indexOf('// POST /api/booking-request/offer', start);
  assert.ok(end > start, 'Ende des Cancel-Blocks nicht gefunden');
  const code = serverSrc.slice(start, end);

  let writes = 0;
  /** @type {any[]} */
  const cancelCalls = [];
  /** @type {Record<string, any>} */
  const routen = {};

  const supabase = {
    from() {
      /** @type {any} */
      const b = {
        select: () => b, eq: () => b,
        update: () => { writes++; return b; },
        insert: () => { writes++; return b; },
        delete: () => { writes++; return b; },
        maybeSingle: async () => ({ data: reqRow, error: null }),
      };
      return b;
    },
  };

  vm.runInNewContext(code, {
    ...status,
    process: { env: { SUPABASE_SERVICE_ROLE_KEY: KEY } },
    app: { post: (/** @type {string} */ p, /** @type {any[]} */ ...m) => { routen[p.split('/').pop() || ''] = m.at(-1); } },
    bookingRequestLimiter() {},
    supabase,
    ladeStornoVorschau: async () => previewResult || {
      request_status: 'approved', business_name: 'Testpraxis', is_series: true, cancellable_count: 1,
      bookings: [
        { id: B1, date: '2026-01-01', time: '10:00', end_time: '10:30', service_title: 'KG', cancellable: false, reason_code: 'past' },
        { id: B2, date: '2027-05-01', time: '10:00', end_time: '10:30', service_title: 'KG', cancellable: true, reason_code: null },
      ],
    },
    cancelRequestBookings: async (/** @type {any} */ _sb, /** @type {any} */ req, /** @type {any} */ opt) => {
      cancelCalls.push({ req, opt });
      if (cancelImpl) return cancelImpl(req, opt);
      return { ok: true, request_status: 'approved', cancelled_booking_ids: opt?.bookingIds || [B2], cancelled_count: 1, remaining_active_count: 1 };
    },
    setImmediate: (/** @type {() => void} */ fn) => { fn(); },
    sendePraxisHinweis: async () => ({ gesendet: false }),
    stornoSchluesselZusatz: () => '0',
    console: { error() {}, warn() {}, log() {} },
  });

  const call = async (/** @type {string} */ route, /** @type {any} */ body) => {
    /** @type {Record<string, string>} */
    const headers = {};
    const res = {
      code: 200, body: /** @type {any} */ (null), headers,
      set(/** @type {string} */ k, /** @type {string} */ v) { headers[k.toLowerCase()] = v; return this; },
      status(/** @type {number} */ c) { this.code = c; return this; },
      json(/** @type {any} */ b) { this.body = b; return this; },
    };
    await routen[route]({ body }, res);
    return res;
  };
  return { call, getWrites: () => writes, cancelCalls };
}

test('A3 /cancel-preview: rein lesend (0 Writes), Cache-Control: no-store, kein Status-Orakel (S-75#2)', async () => {
  const activeRow = { id: REQ_ID, owner_id: OWNER_ID, patient_id: PAT_ID, status: 'approved', booking_id: B1, booking_ids: [B1, B2] };
  const cancelledRow = { ...activeRow, status: 'cancelled' };

  // 1. Gueltiger Token -> 200, Cache-Control: no-store, 0 Writes, keine PHI
  const f1 = buildRouteFixture({ reqRow: activeRow });
  const rOk = await f1.call('cancel-preview', { request_id: REQ_ID, token: VALID_TOKEN });
  assert.equal(rOk.code, 200);
  assert.equal(rOk.headers['cache-control'], 'no-store');
  assert.equal(f1.getWrites(), 0, 'Preview darf nichts schreiben (Mailscanner-Schutz)');
  assert.equal(rOk.body.is_series, true);
  assert.equal(rOk.body.bookings.length, 2);

  // 2. Falscher Token auf cancelled vs. nicht-vorhandene Anfrage -> IDENTISCHE 403-Antwort (kein Orakel!)
  const fCancelled = buildRouteFixture({ reqRow: cancelledRow });
  const rBad1 = await fCancelled.call('cancel-preview', { request_id: REQ_ID, token: '0'.repeat(32) });
  const fMissing = buildRouteFixture({ reqRow: null });
  const rBad2 = await fMissing.call('cancel-preview', { request_id: REQ_ID, token: '0'.repeat(32) });
  assert.equal(rBad1.code, 403);
  assert.equal(rBad2.code, 403);
  assert.equal(rBad1.body.error, rBad2.body.error, 'Falscher Token darf Status nicht verraten');
  assert.equal(rBad1.headers['cache-control'], 'no-store');
});

test('A3 /cancel: prueft Token VOR Status (kein Orakel), setzt Cache-Control: no-store, reicht booking_ids weiter', async () => {
  const cancelledRow = { id: REQ_ID, owner_id: OWNER_ID, patient_id: PAT_ID, status: 'cancelled', booking_id: B1, booking_ids: [B1] };
  const fBad = buildRouteFixture({ reqRow: cancelledRow });
  const rBad = await fBad.call('cancel', { request_id: REQ_ID, token: 'f'.repeat(32) });
  assert.equal(rBad.code, 403, 'Falscher Token muss 403 liefern, nicht 409 bereits storniert');
  assert.equal(rBad.headers['cache-control'], 'no-store');

  const activeRow = { id: REQ_ID, owner_id: OWNER_ID, patient_id: PAT_ID, status: 'approved', booking_id: B1, booking_ids: [B1, B2] };
  const fOk = buildRouteFixture({ reqRow: activeRow });
  const rOk = await fOk.call('cancel', { request_id: REQ_ID, token: VALID_TOKEN, booking_ids: [B2] });
  assert.equal(rOk.code, 200);
  assert.equal(rOk.headers['cache-control'], 'no-store');
  assert.deepEqual(fOk.cancelCalls[0].opt.bookingIds, [B2]);
  assert.equal(rOk.body.request_status, 'approved');
  assert.deepEqual(rOk.body.cancelled_booking_ids, [B2]);

  // Ungueltiges booking_ids-Format -> 400
  const rInv = await fOk.call('cancel', { request_id: REQ_ID, token: VALID_TOKEN, booking_ids: [] });
  assert.equal(rInv.code, 400);
});
