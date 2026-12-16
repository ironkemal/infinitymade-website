import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

const realFetch = globalThis.fetch;
/** @type {any[]} */
const calls = [];
/** @type {any} */
let state;
const owner = 'owner-1';
const employee = 'employee-1';
const business = 'business-1';
/** @param {any} body @param {number} [status] */
const reply = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Exercise the actual router and Supabase SDK. Only SDK HTTP transport is synthetic.
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
  assert.equal(url.hostname, 'payment-security.invalid', 'SDK requests must stay synthetic');
  const headers = new Headers(options.headers);
  const authorization = headers.get('authorization');
  const body = options.body ? JSON.parse(String(options.body)) : null;
  const method = String(options.method || 'GET').toUpperCase();
  calls.push({ method, path: url.pathname, query: url.searchParams, authorization, body });
  if (url.pathname === '/auth/v1/user') return reply({ id: state.role === 'owner' ? owner : employee });
  if (url.pathname.endsWith('/profiles')) {
    const id = url.searchParams.get('id')?.slice(3);
    if (id === owner) return reply({ id: owner, role: state.ownerRole || 'owner', is_active: true, buchungskonten: null });
    return reply({ id: employee, role: 'employee', owner_id: state.orphan ? null : owner,
      is_active: Object.hasOwn(state, 'active') ? state.active : true });
  }
  if (url.pathname.endsWith('/invoices')) {
    if (method === 'PATCH') return reply([]);
    if (state.foreignInvoice && url.searchParams.get('owner_id') === `eq.${owner}`) return reply(null);
    return reply({
      id: 'invoice-1',
      owner_id: state.foreignInvoice ? 'foreign-owner' : owner,
      business_id: state.nullBusiness ? null : business,
      total_patient: 100,
      status: state.invoiceStatus || 'offen',
      invoice_type: Object.hasOwn(state, 'invoiceType') ? state.invoiceType : 'privat',
      storno_von: state.stornoVon ?? null,
      prescription_id: state.prescriptionId ?? null,
    });
  }
  if (url.pathname.endsWith('/businesses')) return reply(state.foreignBusiness ? null : { id: business, owner_id: owner });
  if (url.pathname.endsWith('/rpc/get_my_permissions')) {
    if (state.permissionError) return reply({ message: 'Unavailable', code: 'XX000' }, 500);
    return reply(Object.hasOwn(state, 'permissions') ? state.permissions : [{ module: 'abrechnung', has_access: false }]);
  }
  if (url.pathname.endsWith('/rechnung_zahlungen')) {
    if (url.searchParams.has('id')) {
      return reply(state.foreignPayment ? null : { id: url.searchParams.get('id')?.slice(3) });
    }
    return reply([]);
  }
  if (url.pathname.endsWith('/rpc/rechnung_zahlung_buchen')) return reply(state.rpcResponse || { ok: true, id: 'payment-1' });
  if (url.pathname.endsWith('/rpc/rechnung_zahlung_stornieren')) {
    if (state.rpcError) return reply(state.rpcError, 400);
    return reply(state.rpcResponse || { storno_id: 's-1', storno_beleg_nr: 5, payment_status: 'pending', gebucht_eur: 0, offen_eur: 100 });
  }
  if (url.pathname.endsWith('/rpc/rechnung_zahlung_erstatten')) {
    if (state.rpcError) return reply(state.rpcError, 400);
    return reply(state.rpcResponse || { erstattung_id: 'e-1', beleg_id: 'b-1', beleg_nr: 6, payment_status: 'partial', gebucht_eur: 60, offen_eur: 40 });
  }
  if (url.pathname.endsWith('/rpc/rechnung_abschliessen')) {
    if (state.rpcError) return reply(state.rpcError, 400);
    return reply(state.rpcResponse || { id: 'invoice-1', invoice_number: 'INV-2026-0042', issued_at: '2026-12-13' });
  }
  if (url.pathname.endsWith('/rpc/rechnung_stornieren')) {
    if (state.rpcError) return reply(state.rpcError, 400);
    return reply(state.rpcResponse || { original_id: 'invoice-1', gegenbeleg_id: 'inv-storno-1', gegenbeleg_nummer: 'INV-2026-0099', storno_am: '2026-12-13', stornierte_zahlungen: 0 });
  }
  throw new Error(`Unexpected SDK request: ${url}`);
};
process.env.SUPABASE_URL = 'https://payment-security.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const { default: router } = await import('./rechnung-zahlung.routes.js');
/** @type {import('node:http').Server} */
let server;
/** @type {string} */
let base;
before(async () => {
  const app = express();
  app.use(express.json());
  app.use(router);
  server = app.listen(0, '127.0.0.1');
  await new Promise((/** @type {any} */ resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
});
after(async () => { globalThis.fetch = realFetch; await new Promise((/** @type {any} */ resolve) => server.close(resolve)); });
/** @param {string} method @param {Record<string, any>} [overrides] @param {Record<string, any>} [body] */
async function request(method, overrides = {}, body = {}) {
  state = { role: 'employee', ...overrides };
  calls.length = 0;
  return realFetch(`${base}/rechnungen/invoice-1/${method === 'GET' ? 'zahlungen' : 'zahlung'}?business_id=attacker-business`, {
    method, headers: { Authorization: `Bearer ${state.token || 'synthetic-user-token'}`, 'Content-Type': 'application/json' },
    ...(method === 'POST' ? { body: JSON.stringify({ eingegangener_betrag: 50, gegenkonto_code: '1200', ...body }) } : {}),
  });
}
function assertDeniedSideEffects() {
  assert.equal(calls.some(c => /rechnung_zahlungen|rechnung_zahlung_buchen/.test(c.path)), false);
  assert.equal(calls.some(c => c.path.endsWith('/profiles') && c.query.get('select')?.includes('buchungskonten')), false);
}
for (const method of ['GET', 'POST']) {
  for (const [label, overrides] of /** @type {Array<[string, Record<string, any>]>} */ ([
    ['denied group or explicit false override', {}],
    ['missing rights', { permissions: [] }],
    ['null rights', { permissions: null }],
    ['malformed rights', { permissions: { abrechnung: true } }],
    ['truthy nonboolean right', { permissions: [{ module: 'abrechnung', has_access: 'true' }] }],
    ['unrelated module grant', { permissions: [{ module: 'calendar', has_access: true }] }],
    // The existing DB RPC returns the effective false after applying a personal
    // deny override to a group grant. The route must honor that result verbatim.
    ['effective override deny', { permissions: [{ module: 'calendar', has_access: true }, { module: 'abrechnung', has_access: false }] }],
    ['permission lookup error', { permissionError: true }],
    ['foreign business', { foreignBusiness: true, permissions: [{ module: 'abrechnung', has_access: true }] }],
    ['null business', { nullBusiness: true }],
    ['inactive employee', { active: false }],
    ['unknown employee activity', { active: null }],
    ['orphan employee', { orphan: true }],
    ['invalid tenant owner', { ownerRole: 'employee' }],
  ])) test(`${method}: rejects ${label} before ledger/accounts/payment`, async () => {
    const res = await request(method, overrides);
    assert.equal(res.status, 403);
    assertDeniedSideEffects();
  });
  test(`${method}: foreign invoice is hidden`, async () => {
    const res = await request(method, { foreignInvoice: true });
    assert.equal(res.status, 404);
    assertDeniedSideEffects();
  });
  for (const role of ['owner', 'employee']) test(`${method}: allows ${role} with authoritative permission scope`, async () => {
    const res = await request(method, { role, permissions: [{ module: 'abrechnung', has_access: true }] }, { business_id: 'attacker-business' });
    assert.equal(res.status, method === 'GET' ? 200 : 201, await res.text());
    const permission = calls.find(c => c.path.endsWith('/rpc/get_my_permissions'));
    if (role === 'employee') {
      assert.equal(permission.authorization, 'Bearer synthetic-user-token');
      assert.equal(permission.body.p_business_id, business);
    } else assert.equal(permission, undefined);
    const invoiceIndex = calls.findIndex(c => c.path.endsWith('/invoices'));
    assert.ok(invoiceIndex >= 0);
    assert.equal(calls[invoiceIndex].query.get('owner_id'), `eq.${owner}`);
    assert.ok(calls[invoiceIndex].query.get('select').includes('business_id'));
    for (const path of ['/rechnung_zahlungen', '/rpc/rechnung_zahlung_buchen']) {
      const index = calls.findIndex(c => c.path.endsWith(path));
      if (index >= 0) {
        assert.ok(index > invoiceIndex);
        if (role === 'employee') assert.ok(index > calls.indexOf(permission));
      }
    }
    const accountsIndex = calls.findIndex(c => c.path.endsWith('/profiles') && c.query.get('select')?.includes('buchungskonten'));
    assert.ok(accountsIndex > invoiceIndex);
    if (role === 'employee') assert.ok(accountsIndex > calls.indexOf(permission));
    if (method === 'POST') {
      const payment = calls.find(c => c.path.endsWith('/rpc/rechnung_zahlung_buchen'));
      assert.equal(payment.body.p_owner_id, owner);
      assert.equal(payment.body.p_invoice_id, 'invoice-1');
      assert.equal(payment.body.p_restbetrag_modus, 'offen_lassen');
      assert.equal(payment.body.p_ausbuchungskonto_code, null);
    }
  });
}
for (const role of ['owner', 'employee']) test(`POST: ${role} can book payment plus writeoff`, async () => {
  const res = await request('POST', { role, permissions: [{ module: 'abrechnung', has_access: true }] }, { restbetrag_modus: 'ausbuchen' });
  assert.equal(res.status, 201);
  const rpc = calls.find(c => c.path.endsWith('/rpc/rechnung_zahlung_buchen'));
  assert.equal(rpc.body.p_restbetrag_modus, 'ausbuchen');
  assert.equal(rpc.body.p_ausbuchungskonto_code, '8700');
  assert.equal(rpc.body.p_created_by, role === 'owner' ? owner : employee);
});
test('Permission lookup uses each request JWT without retaining prior caller context', async () => {
  for (const token of ['synthetic-user-token-one', 'synthetic-user-token-two']) {
    const res = await request('GET', { token, permissions: [{ module: 'abrechnung', has_access: true }] });
    assert.equal(res.status, 200);
    const permission = calls.find(c => c.path.endsWith('/rpc/get_my_permissions'));
    assert.equal(permission.authorization, `Bearer ${token}`);
    assert.deepEqual(permission.body, { p_business_id: business });
  }
});
test('Owner legacy invoice without business remains readable', async () => {
  assert.equal((await request('GET', { role: 'owner', nullBusiness: true })).status, 200);
});
test('0188: hat_rezeptbezug nur bei Verordnung UND Zuzahlungsrechnung — Privat/SZ/BG darf ausbuchen', async () => {
  for (const [invoiceType, prescriptionId, erwartet] of /** @type {Array<[string | null, string | null, boolean]>} */ ([
    ['privat', 'rx-1', false], ['selbstzahler', 'rx-1', false], ['bg', 'rx-1', false],
    ['gkv', 'rx-1', true], [null, 'rx-1', true], ['zuzahlung', 'rx-1', true], ['privat', null, false],
  ])) {
    const res = await request('GET', { role: 'owner', invoiceType, prescriptionId });
    assert.equal(res.status, 200, String(invoiceType));
    assert.equal((await res.json()).rechnung.hat_rezeptbezug, erwartet, `${invoiceType}/${prescriptionId}`);
  }
});

test('Owner legacy invoice without business remains payable', async () => {
  assert.equal((await request('POST', { role: 'owner', nullBusiness: true })).status, 201);
  assert.equal(calls.some(c => c.path.endsWith('/rpc/get_my_permissions')), false);
});
for (const role of ['owner', 'employee']) {
  for (const [label, body] of /** @type {Array<[string, Record<string, any>]>} */ ([
    ['zero amount', { eingegangener_betrag: 0 }],
    ['unknown account', { gegenkonto_code: 'missing' }],
    ['unknown writeoff account', { restbetrag_modus: 'ausbuchen', ausbuchungskonto_code: 'missing' }],
    ['invalid remainder mode', { restbetrag_modus: 'discard' }],
    ['invalid date', { zahlungsdatum: '18.10.2026' }],
  ])) test(`POST: ${role} still rejects ${label} without payment writes`, async () => {
    const res = await request('POST', { role, permissions: [{ module: 'abrechnung', has_access: true }] }, body);
    assert.equal(res.status, 400);
    assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_zahlung_buchen')), false);
  });
}

test('K-2 (#419, 0180): Teilzahlung auf Entwurf — Abschluss macht die RPC atomar, kein zweites PATCH aus der Route', async () => {
  const res = await request('POST', { role: 'owner', invoiceStatus: 'draft', rpcResponse: { zahlung_id: 'z-1', payment_status: 'partial' } }, { eingegangener_betrag: 32.5, restbetrag_modus: 'offen_lassen' });
  assert.equal(res.status, 201);
  assert.equal(calls.some(c => c.method === 'PATCH' && c.path.endsWith('/invoices')), false);
  assert.ok(calls.some(c => c.path.endsWith('/rpc/rechnung_zahlung_buchen')));
});

const VALID_ZAHLUNG_ID = '11111111-2222-3333-4444-555555555555';

/** @param {string} path @param {Record<string, any>} [overrides] @param {Record<string, any>} [body] */
async function postRoute(path, overrides = {}, body = {}) {
  state = { role: 'owner', invoiceStatus: 'sent', ...overrides };
  calls.length = 0;
  return realFetch(`${base}${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${state.token || 'synthetic-user-token'}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('K-3 (#419): Zahlungsstorno prüft Modulrecht (403 ohne abrechnung)', async () => {
  const res = await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/storno`, { role: 'employee', permissions: [] });
  assert.equal(res.status, 403);
  assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_zahlung_stornieren')), false);
});

test('K-3 (#419): Zahlungsstorno lehnt ungültige UUID mit 400 ab', async () => {
  const res = await postRoute('/rechnungen/invoice-1/zahlungen/keine-uuid/storno', { role: 'owner' });
  assert.equal(res.status, 400);
  assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_zahlung_stornieren')), false);
});

test('K-3 (#419): Zahlungsstorno lehnt Zahlung einer anderen Rechnung mit 404 ab', async () => {
  const res = await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/storno`, { role: 'owner', foreignPayment: true });
  assert.equal(res.status, 404);
  const check = calls.find(c => c.method === 'GET' && c.path.endsWith('/rechnung_zahlungen'));
  assert.ok(check, 'Vorabprüfung auf rechnung_zahlungen erwartet');
  assert.equal(check.query.get('invoice_id'), 'eq.invoice-1');
  assert.equal(check.query.get('owner_id'), `eq.${owner}`);
  assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_zahlung_stornieren')), false);
});

test('K-3 (#419): Zahlungsstorno ruft rechnung_zahlung_stornieren auf und liefert 201', async () => {
  const res = await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/storno`, { role: 'owner' }, { grund: '  Doppelbuchung  ' });
  assert.equal(res.status, 201);
  const rpc = calls.find(c => c.path.endsWith('/rpc/rechnung_zahlung_stornieren'));
  assert.ok(rpc);
  assert.deepEqual(rpc.body, { p_zahlung_id: VALID_ZAHLUNG_ID, p_owner_id: owner, p_created_by: owner, p_grund: 'Doppelbuchung' });
});

test('K-3 (#419): Doppelstorno (SQLSTATE 23505) wird als HTTP 409 gemappt', async () => {
  const res = await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/storno`, {
    role: 'owner',
    rpcError: { code: '23505', message: 'Diese Zahlung wurde bereits storniert.' },
  });
  assert.equal(res.status, 409);
});

test('K-1 (#419): Rechnungsstorno prüft Modulrecht (403) sowie Draft/ZU/Gegenbeleg (409)', async () => {
  assert.equal((await postRoute('/rechnungen/invoice-1/storno', { role: 'employee', permissions: [] })).status, 403);
  assert.equal((await postRoute('/rechnungen/invoice-1/storno', { role: 'owner', invoiceStatus: 'draft' })).status, 409);
  assert.equal((await postRoute('/rechnungen/invoice-1/storno', { role: 'owner', invoiceStatus: 'sent', invoiceType: 'zuzahlung' })).status, 409);
  assert.equal((await postRoute('/rechnungen/invoice-1/storno', { role: 'owner', invoiceStatus: 'sent', stornoVon: 'orig-1' })).status, 409);
  assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_stornieren')), false);
});

test('K-1 (#419): Rechnungsstorno ruft rechnung_stornieren auf und liefert 201', async () => {
  const res = await postRoute('/rechnungen/invoice-1/storno', { role: 'employee', permissions: [{ module: 'abrechnung', has_access: true }], invoiceStatus: 'paid' }, { grund: 'Falscher Empfänger' });
  assert.equal(res.status, 201);
  const rpc = calls.find(c => c.path.endsWith('/rpc/rechnung_stornieren'));
  assert.ok(rpc);
  assert.deepEqual(rpc.body, { p_invoice_id: 'invoice-1', p_owner_id: owner, p_created_by: employee, p_grund: 'Falscher Empfänger' });
});

test('B-08/B-10 (#419, 0180): Abschließen prüft Modulrecht (403), fremde Rechnung (404) und Status/Typ (409) vor der RPC', async () => {
  for (const [ov, status] of /** @type {Array<[Record<string, any>, number]>} */ ([
    [{ role: 'employee', permissions: [] }, 403],
    [{ role: 'owner', foreignInvoice: true }, 404],
    [{ role: 'owner', invoiceStatus: 'sent' }, 409],
    [{ role: 'owner', invoiceStatus: 'draft', invoiceType: 'zuzahlung' }, 409],
    [{ role: 'owner', invoiceStatus: 'draft', stornoVon: 'orig-1' }, 409],
  ])) {
    const res = await postRoute('/rechnungen/invoice-1/abschliessen', ov);
    assert.equal(res.status, status, JSON.stringify(ov));
    assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_abschliessen')), false);
  }
});

test('B-08/B-10 (#419, 0180): Abschließen ruft rechnung_abschliessen mit Mandant/Nutzer aus der Anmeldung, nie aus dem Body', async () => {
  const res = await postRoute('/rechnungen/invoice-1/abschliessen',
    { role: 'employee', permissions: [{ module: 'abrechnung', has_access: true }], invoiceStatus: 'draft' },
    { p_owner_id: 'attacker', p_user_id: 'attacker', owner_id: 'attacker' });
  assert.equal(res.status, 200, await res.clone().text());
  assert.deepEqual(await res.json(), { id: 'invoice-1', invoice_number: 'INV-2026-0042', issued_at: '2026-12-13' });
  const rpc = calls.find(c => c.path.endsWith('/rpc/rechnung_abschliessen'));
  assert.ok(rpc);
  assert.deepEqual(rpc.body, { p_invoice_id: 'invoice-1', p_owner_id: owner, p_user_id: employee });
});

test('B-08/B-10 (#419, 0180): Abschließen mappt fehlende Snapshots (23514) auf 409 mit DB-Meldung', async () => {
  const res = await postRoute('/rechnungen/invoice-1/abschliessen', {
    role: 'owner', invoiceStatus: 'draft',
    rpcError: { code: '23514', message: 'Rechnung kann nicht abgeschlossen werden: Praxis- oder Empfaengerangaben sind nicht eingefroren.' },
  });
  assert.equal(res.status, 409);
  assert.match((await res.json()).error, /nicht eingefroren/);
});

test('Schritt 8 (0183): Erstattung prüft Modulrecht (403), UUID/Grund/Betrag (400) und fremde Zahlung (404)', async () => {
  assert.equal((await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/erstatten`, { role: 'employee', permissions: [] }, { betrag_eur: 40, gegenkonto_code: '1200', grund: 'Kulanz' })).status, 403);
  assert.equal((await postRoute('/rechnungen/invoice-1/zahlungen/keine-uuid/erstatten', { role: 'owner' }, { betrag_eur: 40, gegenkonto_code: '1200', grund: 'Kulanz' })).status, 400);
  assert.equal((await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/erstatten`, { role: 'owner' }, { betrag_eur: 40, gegenkonto_code: '1200', grund: '   ' })).status, 400);
  assert.equal((await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/erstatten`, { role: 'owner' }, { betrag_eur: 0, gegenkonto_code: '1200', grund: 'Kulanz' })).status, 400);
  assert.equal((await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/erstatten`, { role: 'owner', foreignPayment: true }, { betrag_eur: 40, gegenkonto_code: '1200', grund: 'Kulanz' })).status, 404);
  assert.equal(calls.some(c => c.path.endsWith('/rpc/rechnung_zahlung_erstatten')), false);
});

test('Schritt 8 (0183): Erstattung ruft rechnung_zahlung_erstatten auf (201) und mappt 23514 auf 409', async () => {
  const res = await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/erstatten`,
    { role: 'employee', permissions: [{ module: 'abrechnung', has_access: true }] },
    { betrag_eur: 40, erstattungsdatum: '2026-12-14', gegenkonto_code: '1200', grund: '  Terminausfall  ' });
  assert.equal(res.status, 201, await res.clone().text());
  const rpc = calls.find(c => c.path.endsWith('/rpc/rechnung_zahlung_erstatten'));
  assert.ok(rpc);
  assert.equal(rpc.body.p_zahlung_id, VALID_ZAHLUNG_ID);
  assert.equal(rpc.body.p_owner_id, owner);
  assert.equal(rpc.body.p_created_by, employee);
  assert.equal(rpc.body.p_betrag_eur, 40);
  assert.equal(rpc.body.p_erstattungsdatum, '2026-12-14');
  assert.equal(rpc.body.p_gegenkonto_code, '1200');
  assert.equal(rpc.body.p_grund, 'Terminausfall');
  assert.equal(rpc.body.p_zahlart, 'ueberweisung');

  const conflict = await postRoute(`/rechnungen/invoice-1/zahlungen/${VALID_ZAHLUNG_ID}/erstatten`, {
    role: 'owner',
    rpcError: { code: '23514', message: 'Erstattungsbetrag ueberschreitet den verbleibenden Zahlungsbetrag.' },
  }, { betrag_eur: 999, gegenkonto_code: '1200', grund: 'Zu hoch' });
  assert.equal(conflict.status, 409);
  assert.match((await conflict.json()).error, /verbleibenden Zahlungsbetrag/);
});
