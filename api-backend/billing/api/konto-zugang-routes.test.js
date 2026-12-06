// Regressions- und Sicherheitsprobe (guvenlik S-65 / S-67 / S-38):
// Prüft an den echten Express-Routern unter api-backend/billing/api/, dass
// deaktivierte Mitarbeitende (is_active=false/null), verwaiste Mitarbeitende
// (owner_id=null) und gelöschte Konten (plan_status='deleted') VOR jeder
// Fachabfrage fail-closed mit HTTP 403 abgewiesen werden — inkl. nurInhaber-
// Fail-Closed bei fehlendem/fehlerhaftem Profil in abrechnung.routes.js.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://konto-zugang-routes.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';

const originalFetch = globalThis.fetch;
/** @type {any} */
let currentProfile = null;
let currentProfileStatus = 200;
let currentUserId = 'emp-1';
/** @type {string[]} */
let businessTables = [];
/** @type {string[]} */
let profileSelects = [];

/**
 * @param {any} body
 * @param {number} [status]
 */
const jsonResp = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

globalThis.fetch = async (input) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  assert.equal(url.origin, process.env.SUPABASE_URL, 'Kein echter Netzaufruf erlaubt');

  if (url.pathname === '/auth/v1/user') {
    return jsonResp({ id: currentUserId, aud: 'authenticated' });
  }
  if (url.pathname === '/rest/v1/profiles') {
    profileSelects.push(url.searchParams.get('select') || '');
    if (currentProfileStatus !== 200) {
      return jsonResp({ message: 'synthetic db error', code: '42501' }, currentProfileStatus);
    }
    return jsonResp(currentProfile);
  }
  businessTables.push(url.pathname);
  return jsonResp({ error: 'unexpected business read' }, 500);
};

const [
  { default: ausfallRouter },
  { default: mahnwesenRouter },
  { default: verordnungStatusRouter },
  { default: wartelisteRouter },
  { default: zuzahlungRouter },
  { default: rechnungZahlungRouter },
  { default: abrechnungRouter },
] = await Promise.all([
  import('./ausfall.routes.js'),
  import('./mahnwesen.routes.js'),
  import('./verordnung-status.routes.js'),
  import('./warteliste.routes.js'),
  import('./zuzahlung.routes.js'),
  import('./rechnung-zahlung.routes.js'),
  import('./abrechnung.routes.js'),
]);

const app = express();
app.use(express.json());
app.use('/api/billing', ausfallRouter);
app.use('/api/billing', mahnwesenRouter);
app.use('/api/billing', verordnungStatusRouter);
app.use('/api/warteliste', wartelisteRouter);
app.use('/api/billing', zuzahlungRouter);
app.use('/api/billing', rechnungZahlungRouter);
app.use('/api/billing', abrechnungRouter);

const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;

after(async () => {
  globalThis.fetch = originalFetch;
  await new Promise((resolve) => server.close(resolve));
});

const ROUTEN = [
  { name: 'ausfall', method: 'GET', path: '/api/billing/ausfall/list', text: false },
  { name: 'mahnwesen', method: 'GET', path: '/api/billing/mahnwesen/offene', text: false },
  { name: 'verordnung-status', method: 'GET', path: '/api/billing/verordnung/abrechnungsstatus/uebersicht', text: false },
  { name: 'warteliste', method: 'GET', path: '/api/warteliste', text: false },
  { name: 'zuzahlung', method: 'GET', path: '/api/billing/zuzahlung/guthaben', text: false },
  { name: 'rechnung-zahlung', method: 'GET', path: '/api/billing/rechnungen/inv-1/zahlungen', text: false },
  { name: 'abrechnung (nurInhaber)', method: 'GET', path: '/api/billing/abrechnung/stand', text: false },
  { name: 'abrechnung (mandantUndAbrechnung)', method: 'GET', path: '/api/billing/abrechnung/ab-1/zeilen', text: false },
  { name: 'abrechnung (belegliste)', method: 'GET', path: '/api/billing/belegliste', text: false },
  { name: 'abrechnung (belegliste/export plaintext)', method: 'GET', path: '/api/billing/belegliste/export', text: true },
];

const SZENARIEN = [
  {
    label: 'deaktivierter Mitarbeiter (is_active=false)',
    userId: 'emp-1',
    profile: { id: 'emp-1', role: 'employee', owner_id: 'owner-1', is_active: false, plan_status: 'active' },
    expectedError: 'Zugang deaktiviert',
  },
  {
    label: 'Mitarbeiter mit is_active=null (fail closed)',
    userId: 'emp-1',
    profile: { id: 'emp-1', role: 'employee', owner_id: 'owner-1', is_active: null, plan_status: 'active' },
    expectedError: 'Zugang deaktiviert',
  },
  {
    label: 'verwaister Mitarbeiter (owner_id=null)',
    userId: 'emp-1',
    profile: { id: 'emp-1', role: 'employee', owner_id: null, is_active: true, plan_status: 'active' },
    expectedError: 'Forbidden',
  },
  {
    label: 'gelöschter Inhaber (plan_status=deleted)',
    userId: 'owner-1',
    profile: { id: 'owner-1', role: 'owner', owner_id: null, is_active: false, plan_status: 'deleted' },
    expectedError: 'Konto gelöscht',
  },
];

for (const route of ROUTEN) {
  for (const sz of SZENARIEN) {
    test(`${route.name}: ${sz.label} -> 403 vor jeder Fachabfrage`, async () => {
      currentUserId = sz.userId;
      currentProfile = sz.profile;
      currentProfileStatus = 200;
      businessTables = [];
      profileSelects = [];

      const res = await originalFetch(origin + route.path, {
        method: route.method,
        headers: {
          Authorization: 'Bearer synthetic-token',
          ...(route.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(route.method === 'POST' ? { body: '{}' } : {}),
      });

      assert.equal(res.status, 403);
      assert.deepEqual(businessTables, [], `Keine Fachabfrage erlaubt auf ${route.path}`);
      assert.ok(profileSelects.length >= 1, 'Profil muss geladen worden sein');
      assert.ok(
        profileSelects[0].includes('is_active') && profileSelects[0].includes('plan_status'),
        `Select auf ${route.name} muss is_active und plan_status laden, erhalten: ${profileSelects[0]}`,
      );
      if (route.text) {
        assert.equal(await res.text(), sz.expectedError);
      } else {
        assert.deepEqual(await res.json(), { error: sz.expectedError });
      }
    });
  }
}

test('abrechnung nurInhaber (/abrechnung/stand): fehlendes Profil und Profil-DB-Fehler -> 403 fail closed (kein Fail-Open)', async () => {
  for (const [label, status, profile] of [
    ['Profil fehlt', 200, null],
    ['Profil-DB-Fehler', 500, null],
  ]) {
    currentUserId = 'owner-1';
    currentProfileStatus = /** @type {number} */ (status);
    currentProfile = profile;
    businessTables = [];

    const res = await originalFetch(origin + '/api/billing/abrechnung/stand', {
      headers: { Authorization: 'Bearer synthetic-token' },
    });
    assert.equal(res.status, 403, `${label} muss 403 liefern`);
    assert.deepEqual(await res.json(), { error: 'Profile not found' });
    assert.deepEqual(businessTables, [], `${label} darf keine Fachabfrage ausführen`);
  }
});

test('falsches Authorization-Schema (Basic statt Bearer) -> 401 ohne Auth- oder DB-Abfrage', async () => {
  for (const path of ['/api/billing/ausfall/list', '/api/billing/mahnwesen/offene', '/api/warteliste', '/api/billing/verordnung/abrechnungsstatus/uebersicht']) {
    businessTables = [];
    profileSelects = [];
    const res = await originalFetch(origin + path, {
      headers: { Authorization: 'Basic dXNlcjpwYXNz' },
    });
    assert.equal(res.status, 401, `${path} muss Basic-Header mit 401 ablehnen`);
    assert.deepEqual(profileSelects, []);
    assert.deepEqual(businessTables, []);
  }
});
