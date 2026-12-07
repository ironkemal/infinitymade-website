// A3 Atomarer Storno-Link & Serienauswahl: Tests fuer cancelRequestBookings (RPC + Retry + Fehlercodes)
// und ladeStornoVorschau (rein lesend, alle 8 Blocker, datensparsame Ausgabe ohne PHI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cancelRequestBookings, ladeStornoVorschau, anfrageBookingIds } from './cancel-request.js';

const REQ_ID = '11111111-2222-4333-8444-555555555555';
const OWNER_ID = '33333333-4444-4555-8666-777777777777';
const B1 = 'aaaaaaaa-1111-4222-8333-444444444441';
const B2 = 'aaaaaaaa-1111-4222-8333-444444444442';
const B3 = 'aaaaaaaa-1111-4222-8333-444444444443';
const B4 = 'aaaaaaaa-1111-4222-8333-444444444444';
const RX1 = 'bbbbbbbb-1111-4222-8333-444444444441';
const RX2 = 'bbbbbbbb-1111-4222-8333-444444444442';

const request = { id: REQ_ID, owner_id: OWNER_ID, status: 'approved', booking_id: B1, booking_ids: [B2, B1, 'kein-uuid'] };

test('anfrageBookingIds vereint booking_id + booking_ids dedupliziert und filtert Schmutzwerte', () => {
  assert.deepEqual(anfrageBookingIds(request), [B1, B2]);
  assert.deepEqual(anfrageBookingIds({ booking_id: null, booking_ids: null }), []);
});

test('cancelRequestBookings: ruft atomare RPC auf und gibt Ergebnis unveraendert zurueck', async () => {
  /** @type {any[]} */
  const calls = [];
  const sb = {
    rpc: async (/** @type {string} */ name, /** @type {any} */ args) => {
      calls.push({ name, args });
      return { data: { ok: true, request_status: 'approved', cancelled_booking_ids: [B2], cancelled_count: 1, remaining_active_count: 1 }, error: null };
    },
  };
  const res = await cancelRequestBookings(sb, request, { bookingIds: [B2] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].name, 'cancel_booking_request_atomic');
  assert.deepEqual(calls[0].args.p_booking_ids, [B2]);
  assert.equal(res.request_status, 'approved');
  assert.equal(res.cancelled_count, 1);
});

test('cancelRequestBookings: wiederholt kurzen Sperrkonflikt (PHYSIO_SOURCE_OWNER_BUSY / 40001) bis zu 3x', async () => {
  let n = 0;
  const sb = {
    rpc: async () => {
      n++;
      if (n < 3) return { data: null, error: { code: n === 1 ? 'PT409' : '40001', message: 'PHYSIO_SOURCE_OWNER_BUSY' } };
      return { data: { ok: true, request_status: 'cancelled', cancelled_booking_ids: [B1], cancelled_count: 1, remaining_active_count: 0 }, error: null };
    },
  };
  const res = await cancelRequestBookings(sb, request, { pauseMs: () => 1 });
  assert.equal(n, 3);
  assert.equal(res.request_status, 'cancelled');

  // Anhaltender Sperrkonflikt -> 409 ANFRAGE_GEAENDERT nach 3 Versuchen
  let m = 0;
  const busy = { rpc: async () => { m++; return { data: null, error: { code: '40001', message: 'PHYSIO_SOURCE_OWNER_BUSY' } }; } };
  await assert.rejects(cancelRequestBookings(busy, request, { pauseMs: () => 1 }), { status: 409, code: 'ANFRAGE_GEAENDERT' });
  assert.equal(m, 3);
});

test('cancelRequestBookings: uebersetzt RPC-Fehler sauber (503, 409, 404, 400) und prueft bookingIds vorab', async () => {
  const mk = (/** @type {any} */ error) => ({ rpc: async () => ({ data: null, error }) });
  await assert.rejects(cancelRequestBookings(mk({ code: 'PGRST202' }), request), { status: 503, code: 'RPC_FEHLT' });
  await assert.rejects(cancelRequestBookings(mk({ code: '42883' }), request), { status: 503, code: 'RPC_FEHLT' });
  await assert.rejects(cancelRequestBookings(mk({ code: 'PT404', message: 'ANFRAGE_NICHT_GEFUNDEN' }), request), { status: 404 });
  await assert.rejects(cancelRequestBookings(mk({ code: 'PT409', message: 'BEREITS_STORNIERT' }), request), { status: 409, code: 'BEREITS_STORNIERT' });
  await assert.rejects(cancelRequestBookings(mk({ code: 'PT409', message: 'KEINE_STORNIERBAREN_TERMINE' }), request), { status: 409, code: 'KEINE_STORNIERBAREN_TERMINE' });
  await assert.rejects(cancelRequestBookings(mk({ code: 'PT409', message: 'TERMIN_NICHT_STORNIERBAR' }), request), { status: 409, code: 'TERMIN_NICHT_STORNIERBAR' });
  await assert.rejects(cancelRequestBookings(mk({ code: '23514' }), request), { status: 409, code: 'TERMIN_NICHT_STORNIERBAR' });
  await assert.rejects(cancelRequestBookings(mk({ code: '42501', message: 'TERMIN_NICHT_IN_ANFRAGE' }), request), { status: 400, code: 'TERMIN_NICHT_IN_ANFRAGE' });

  // Ungueltiges bookingIds lehnt ab, ohne RPC aufzurufen
  let called = 0;
  const spy = { rpc: async () => { called++; return { data: null, error: null }; } };
  await assert.rejects(cancelRequestBookings(spy, request, { bookingIds: [] }), { status: 400 });
  await assert.rejects(cancelRequestBookings(spy, request, { bookingIds: ['keine-uuid'] }), { status: 400 });
  assert.equal(called, 0);
});

test('ladeStornoVorschau: rein lesend, erkennt Vergangenheit/Storno/Blocker und gibt keine PHI aus', async () => {
  const jetzt = new Date('2026-12-06T12:00:00Z');
  /** @type {Record<string, any[]>} */
  const tables = {
    profiles: [{ id: OWNER_ID, business_name: 'Praxis Beispiel' }],
    bookings: [
      { id: B1, start_time: '2026-12-01T09:00:00Z', end_time: '2026-12-01T09:30:00Z', status: 'confirmed', no_show: false, is_group: false, group_parent_id: null, fahrt_status: null, service_id: 'srv-1', verordnung_id: null },
      { id: B2, start_time: '2026-12-20T09:00:00Z', end_time: '2026-12-20T09:30:00Z', status: 'confirmed', no_show: false, is_group: false, group_parent_id: null, fahrt_status: null, service_id: 'srv-1', verordnung_id: null },
      { id: B3, start_time: '2026-12-27T09:00:00Z', end_time: '2026-12-27T09:30:00Z', status: 'confirmed', no_show: false, is_group: false, group_parent_id: null, fahrt_status: null, service_id: 'srv-1', verordnung_id: RX1 },
      { id: B4, start_time: '2027-01-03T09:00:00Z', end_time: '2027-01-03T09:30:00Z', status: 'cancelled', no_show: false, is_group: false, group_parent_id: null, fahrt_status: null, service_id: 'srv-1', verordnung_id: null },
    ],
    services: [{ id: 'srv-1', title: 'Krankengymnastik' }],
    fahrten: [],
    pat_fussbefund: [],
    ausfallrechnungen: [],
    booking_status_korrekturen: [],
    prescription_sessions: [{ id: 'sess-1', booking_id: B3, prescription_id: RX2, status: 'planned' }],
    prescription_session_abrechnungsanspruch: [{ prescription_session_id: 'sess-1' }],
    prescriptions: [{ id: RX1, status: 'in_therapy', belegnummer: null, abrechnung_id: null }, { id: RX2, status: 'in_therapy', belegnummer: null, abrechnung_id: null }],
    podologie_behandlungen: [],
  };
  let writes = 0;
  const sb = {
    from(/** @type {string} */ t) {
      let inCol = '';
      /** @type {any[]} */ let inVals = [];
      /** @type {any} */
      const q = {
        select: () => q,
        eq: () => q,
        in: (/** @type {string} */ col, /** @type {any[]} */ vals) => { inCol = col; inVals = vals; return q; },
        order: () => q,
        insert: () => { writes++; throw new Error('kein Write erlaubt'); },
        update: () => { writes++; throw new Error('kein Write erlaubt'); },
        maybeSingle: async () => ({ data: (tables[t] || [])[0] || null, error: null }),
        then: (/** @type {any} */ res, /** @type {any} */ rej) => {
          let rows = tables[t] || [];
          if (t === 'bookings' && inCol === 'group_parent_id') rows = [];
          else if (inCol) rows = rows.filter((r) => inVals.includes(r[inCol]));
          return Promise.resolve({ data: rows, error: null }).then(res, rej);
        },
      };
      return q;
    },
  };

  const v = await ladeStornoVorschau(sb, { id: REQ_ID, owner_id: OWNER_ID, status: 'approved', booking_id: B1, booking_ids: [B1, B2, B3, B4] }, { jetzt });
  assert.equal(writes, 0);
  assert.equal(v.business_name, 'Praxis Beispiel');
  assert.equal(v.is_series, true);
  assert.equal(v.cancellable_count, 1);
  assert.deepEqual(v.bookings.map((b) => [b.id, b.cancellable, b.reason_code]), [
    [B1, false, 'past'],
    [B2, true, null],
    [B3, false, 'locked'],
    [B4, false, 'already_cancelled'],
  ]);
  // Keine PHI in der Vorschau
  const json = JSON.stringify(v);
  assert.ok(!json.includes('lead_id') && !json.includes('patient') && !json.includes('abrechnungsanspruch'));
});
