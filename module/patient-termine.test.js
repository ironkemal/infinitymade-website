import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@supabase/supabase-js';
import { ladePatientTermine, patientTerminZeile, ladeTermineJePatient } from './patient-termine.js';

/** @param {URL} u @param {RegExp} verboteneWerte */
function assertKeinePiiInQuery(u, verboteneWerte) {
  assert.doesNotMatch(u.search, verboteneWerte, 'P5: PII-Wert darf nicht in GET-URL stehen');
  for (const [k, v] of u.searchParams.entries()) {
    if (k === 'select' || k === 'order' || k === 'offset' || k === 'limit') continue;
    assert.doesNotMatch(`${k}=${v}`, /customer_phone|customer_name|customer_email/i, 'P5: kein PII-Filter in GET-URL');
  }
}

test('Patientenakte blendet Stornos standardmäßig aus und lädt sie auf Wunsch mit (P5: keine Telefonnummer in GET-URL)', async () => {
  const rows = [
    { id: 'aktiv', status: 'confirmed', customer_phone: '0123', start_time: '2030-01-02T10:00:00Z' },
    { id: 'storno', status: 'cancelled', customer_phone: '0123', start_time: '2030-01-01T10:00:00Z' },
    { id: 'fremd', status: 'confirmed', customer_phone: '9999', start_time: '2030-01-03T10:00:00Z' },
  ];
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url) => {
      const u = new URL(url);
      const q = u.searchParams;
      assert.equal(q.get('owner_id'), 'eq.praxis');
      assertKeinePiiInQuery(u, /0123/);
      return new Response(JSON.stringify(q.get('status') === 'neq.cancelled' ? rows.filter((r) => r.status !== 'cancelled') : rows));
    },
  } });
  const opts = { ownerId: 'praxis', lead: { phone: '0123' } };
  assert.deepEqual((await ladePatientTermine(sb, opts)).map((/** @type {any} */ b) => b.id), ['aktiv']);
  assert.deepEqual((await ladePatientTermine(sb, { ...opts, mitAbgesagten: true })).map((/** @type {any} */ b) => b.id), ['aktiv', 'storno']);
});

test('Absagegrund wird als Text angezeigt; historische Einträge haben keine Schreibaktion', () => {
  const html = patientTerminZeile({ status: 'cancelled', cancellation_reason: '<script>alert(1)</script>' }, {
    fmtDate: String, fmtTime: String,
  });
  assert.match(html, /Abgesagt/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>|<button|onclick/);
});

test('ohne Patientenkennung werden keine Termine anderer Patienten geladen', async () => {
  let requested = false;
  const sb = createClient('https://test.invalid', 'test-key', { global: { fetch: /** @type {any} */ (async () => { requested = true; }) } });
  assert.deepEqual(await ladePatientTermine(sb, { ownerId: 'praxis' }), []);
  assert.equal(requested, false);
});

test('Akte mit lead_id: nutzt POST-RPC termine_je_patient + UUID-Detailabfrage ohne Telefonnummer in der URL (P5)', async () => {
  /** @type {Array<{ method: string, url: string }>} */
  const seen = [];
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url, /** @type {any} */ init) => {
      const u = new URL(String(url));
      seen.push({ method: init?.method || 'GET', url: String(url) });
      assertKeinePiiInQuery(u, /\+49/);
      if (u.pathname.endsWith('/rpc/termine_je_patient')) {
        return new Response(JSON.stringify([{ booking_id: 'b-1', lead_id: 'L1', start_time: '2030-01-05T09:00:00Z', status: 'confirmed', via_telefon: false }]), { headers: { 'Content-Type': 'application/json' } });
      }
      assert.equal(u.searchParams.get('id'), 'in.(b-1)');
      return new Response(JSON.stringify([{ id: 'b-1', status: 'confirmed', start_time: '2030-01-05T09:00:00Z' }]), { headers: { 'Content-Type': 'application/json' } });
    },
  } });
  const res = await ladePatientTermine(sb, { ownerId: 'praxis', lead: { id: 'L1', phone: '+49 1' } });
  assert.deepEqual(res.map((/** @type {any} */ r) => r.id), ['b-1']);
  assert.equal(seen[0].method, 'POST');
  assert.match(patientTerminZeile({ status: 'completed' }, { fmtDate: String, fmtTime: String }), /Erledigt/);
});

test('Geteilte Telefonnummer (mitAbgesagten / Fallback) holt nur unzugeordnete Alttermine, niemals fremde lead_id, ohne Telefon in URL (P5)', async () => {
  const rows = [
    { id: 'own', owner_id: 'praxis', lead_id: 'A', customer_phone: '0123', start_time: '2030-01-02T10:00:00Z', status: 'confirmed' },
    { id: 'other', owner_id: 'praxis', lead_id: 'B', customer_phone: '0123', start_time: '2030-01-03T10:00:00Z', status: 'confirmed' },
    { id: 'legacy', owner_id: 'praxis', lead_id: null, customer_phone: '0123', start_time: '2030-01-01T10:00:00Z', status: 'cancelled' },
  ];
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url) => {
      const u = new URL(String(url));
      assertKeinePiiInQuery(u, /0123/);
      if (u.searchParams.get('lead_id') === 'eq.A') {
        return new Response(JSON.stringify(rows.filter((r) => r.lead_id === 'A')));
      }
      if (u.searchParams.get('lead_id') === 'is.null') {
        return new Response(JSON.stringify(rows.filter((r) => r.lead_id === null)));
      }
      return new Response('[]');
    },
  } });
  assert.deepEqual(
    (await ladePatientTermine(sb, { ownerId: 'praxis', lead: { id: 'A', phone: '0123' }, mitAbgesagten: true })).map((/** @type {any} */ r) => r.id),
    ['own', 'legacy']
  );
});

// Befund A1 (01.12.2026): Die Patientenliste schickte alle Telefonnummern als
// customer_phone_normalized=in.(…) in der GET-URL. Jetzt: POST an die RPC 0139, nur Patienten-IDs.
function rpcClient(/** @type {any[]} */ aufrufe, antwort = (/** @type {any} */ body) => body.p_lead_ids.map((/** @type {string} */ id) => ({ lead_id: id, booking_id: 'b-' + id, start_time: '2030-01-07T08:00:00Z', status: 'confirmed', via_telefon: false }))) {
  return createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url, /** @type {any} */ init) => {
      const body = JSON.parse(init?.body || 'null');
      aufrufe.push({ url: String(url), method: init?.method, body });
      const daten = antwort(body);
      return daten instanceof Response ? daten : new Response(JSON.stringify(daten), { headers: { 'Content-Type': 'application/json' } });
    } } });
}

test('Termine je Patient: POST an termine_je_patient, keine Telefonnummer in URL oder Body', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const karte = await ladeTermineJePatient(rpcClient(aufrufe), { ownerId: 'praxis', leadIds: ['L1', 'L2', 'L1', null], businessId: 'B1' });
  assert.equal(aufrufe.length, 1);
  assert.equal(aufrufe[0].method, 'POST');
  assert.equal(new URL(aufrufe[0].url).pathname, '/rest/v1/rpc/termine_je_patient');
  assert.deepEqual(aufrufe[0].body, { p_owner_id: 'praxis', p_lead_ids: ['L1', 'L2'], p_business_id: 'B1' });
  assert.doesNotMatch(JSON.stringify(aufrufe), /phone|\+49/);
  assert.deepEqual([...karte.keys()], ['L1', 'L2']);
  assert.deepEqual(karte.get('L1')?.map((/** @type {any} */ b) => b.id), ['b-L1']);
});

test('Termine je Patient: große Listen in Blöcken zu höchstens 500, ohne Standort = null', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const ids = Array.from({ length: 1201 }, (_, i) => 'L' + i);
  const karte = await ladeTermineJePatient(rpcClient(aufrufe), { ownerId: 'praxis', leadIds: ids });
  assert.deepEqual(aufrufe.map((a) => a.body.p_lead_ids.length), [200, 200, 200, 200, 200, 200, 1]);
  assert.ok(aufrufe.every((a) => a.body.p_business_id === null && a.method === 'POST'));
  assert.equal(karte.size, 1201);
});

test('Termine je Patient: leere Liste fragt nicht, Fehler wird weitergereicht', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  assert.equal((await ladeTermineJePatient(rpcClient(aufrufe), { ownerId: 'praxis', leadIds: [] })).size, 0);
  assert.equal(aufrufe.length, 0);
  const kaputt = rpcClient([], () => new Response(JSON.stringify({ message: 'kaputt', code: '42501' }), { status: 403, headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(() => ladeTermineJePatient(kaputt, { ownerId: 'praxis', leadIds: ['L1'] }), (/** @type {any} */ e) => e?.message === 'kaputt' && e?.code === '42501');
});

// Review 01.12.2026: PostgREST kappt auch RPC-Ergebnisse (max_rows). Volle Seite -> nächste Seite holen.
test('Termine je Patient: volle Seite (1000 Zeilen) wird weitergeblättert', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const sb = rpcClient(aufrufe, () => []);
  let n = 0;
  const seiten = rpcClient(aufrufe, () => (n++ === 0
    ? Array.from({ length: 1000 }, (_, i) => ({ lead_id: 'L1', booking_id: 'b' + i, start_time: '2030-01-07T08:00:00Z', status: 'confirmed', via_telefon: false }))
    : [{ lead_id: 'L1', booking_id: 'b1000', start_time: '2030-01-08T08:00:00Z', status: 'confirmed', via_telefon: false }]));
  void sb;
  const karte = await ladeTermineJePatient(seiten, { ownerId: 'praxis', leadIds: ['L1'] });
  assert.equal(karte.get('L1')?.length, 1001);
  assert.deepEqual(aufrufe.map((a) => new URL(a.url).searchParams.get('offset')), ['0', '1000']);
});

// Review 01.12.2026: Frontend vor Migration 0139 live -> RPC fehlt. Ausweichweg nur über Patienten-IDs
// (UUIDs), nie wieder über Telefonnummern; Alttermine ohne lead_id fehlen dann bis zur Migration.
test('Termine je Patient: fehlende RPC -> Ausweichweg über lead_id, keine Telefonnummer', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const sb = createClient('https://test.invalid', 'test-key', { auth: { persistSession: false }, global: {
    fetch: async (/** @type {any} */ url, /** @type {any} */ init) => {
      aufrufe.push({ url: String(url), method: init?.method || 'GET' });
      if (String(url).includes('/rpc/')) return new Response(JSON.stringify({ code: 'PGRST202', message: 'Could not find the function' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
      return new Response(JSON.stringify([{ id: 'b1', lead_id: 'L1', start_time: '2030-01-07T08:00:00Z', status: 'confirmed' }]), { headers: { 'Content-Type': 'application/json' } });
    } } });
  const karte = await ladeTermineJePatient(sb, { ownerId: 'praxis', leadIds: ['L1'], businessId: 'B1' });
  assert.deepEqual(karte.get('L1'), [{ id: 'b1', start_time: '2030-01-07T08:00:00Z', status: 'confirmed', via_telefon: false }]);
  const get = aufrufe.find((a) => a.method === 'GET');
  const q = new URL(get.url).searchParams;
  assert.equal(q.get('lead_id'), 'in.(L1)');
  assert.equal(q.get('status'), 'neq.cancelled');
  assert.equal(q.get('or'), '(business_id.eq.B1,business_id.is.null)');
  assert.doesNotMatch(JSON.stringify(aufrufe), /phone|\+49/);
});
