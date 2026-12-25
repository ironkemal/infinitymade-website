import { test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
// ai/auth.js baut beim Laden einen Supabase-Client — ohne URL wirft supabase-js.
// Dummy-Werte, kein Netz: alle Aufrufe gehen an den Mock unten.
process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-dummy';
const { createDsgvoRouter } = await import('./dsgvo.js');
const { exportErstellen } = await import('../dsgvo/export.js');
const { antworttextFallB, kontoLoeschen } = await import('../dsgvo/loeschen.js');

/**
 * Startet einen temporaeren Express-Server auf einem freien Port fuer isolierte Route-Tests.
 * @param {any} router
 * @param {(baseUrl: string) => Promise<void>} fn
 */
async function withServer(router, fn) {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', /** @type {() => void} */ (resolve)));
  const port = (/** @type {import('node:net').AddressInfo} */ (server.address())).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

/**
 * Erzeugt einen flexiblen Mock-Supabase-Client fuer DSGVO-Tests.
 * @param {Record<string, any>} [handlers]
 */
function createMockSupabase(handlers = {}) {
  /** @type {{ deleteUser: number, updateUserById: number, rpcCalls: any[], insertedLogs: any[] }} */
  const calls = {
    deleteUser: 0,
    updateUserById: 0,
    rpcCalls: [],
    insertedLogs: [],
  };

  const client = {
    calls,
    auth: {
      admin: {
        getUserById: async (/** @type {string} */ id) => ({
          data: { user: { id, email: `owner-${id}@praxis-test.de` } },
          error: null,
        }),
        updateUserById: async (/** @type {string} */ id, /** @type {any} */ payload) => {
          calls.updateUserById++;
          return { data: { id, ...payload }, error: null };
        },
        deleteUser: async (/** @type {string} */ _id) => {
          calls.deleteUser++;
          throw new Error('deleteUser darf NIE aufgerufen werden!');
        },
      },
    },
    rpc: async (/** @type {string} */ fnName, /** @type {any} */ params) => {
      calls.rpcCalls.push({ fnName, params });
      if (fnName === 'artefakt_owner_freeze') return { data: true, error: null };
      return { data: null, error: null };
    },
    storage: {
      from: (/** @type {string} */ _bucket) => ({
        list: async () => ({ data: [], error: null }),
        remove: async () => ({ data: [], error: null }),
      }),
    },
    from: (/** @type {string} */ tableName) => {
      let selectedCols = '*';
      /** @type {any[]} */
      const filters = [];

      const query = {
        select: (/** @type {any} */ cols) => {
          selectedCols = cols;
          return query;
        },
        eq: (/** @type {string} */ col, /** @type {any} */ val) => {
          filters.push({ type: 'eq', col, val });
          return query;
        },
        not: (/** @type {string} */ col, /** @type {string} */ op, /** @type {any} */ val) => {
          filters.push({ type: 'not', col, op, val });
          return query;
        },
        in: (/** @type {string} */ col, /** @type {any} */ vals) => {
          filters.push({ type: 'in', col, vals });
          return query;
        },
        gte: (/** @type {string} */ col, /** @type {any} */ val) => {
          filters.push({ type: 'gte', col, val });
          return query;
        },
        limit: (/** @type {any} */ _n) => query,
        order: () => query,
        gt: (/** @type {string} */ col, /** @type {any} */ val) => {
          filters.push({ type: 'gt', col, val });
          return query;
        },
        range: async () => {
          if (tableName === 'abrechnung_artefakt_version') return { data: [], error: null, count: 0 };
          if (handlers[tableName]?.select) {
            const res = await handlers[tableName].select(filters);
            return { data: res, error: null };
          }
          return { data: [], error: null };
        },
        maybeSingle: async () => {
          if (handlers[tableName]?.maybeSingle) {
            return handlers[tableName].maybeSingle(filters);
          }
          return { data: null, error: null };
        },
        single: async () => {
          if (handlers[tableName]?.single) {
            return handlers[tableName].single(filters);
          }
          return { data: null, error: null };
        },
        update: (/** @type {any} */ payload) => ({
          eq: async (/** @type {string} */ col, /** @type {any} */ val) => {
            if (handlers[tableName]?.update) {
              return handlers[tableName].update(payload, { col, val });
            }
            return { data: null, error: null };
          },
        }),
        delete: () => ({
          eq: async (/** @type {string} */ col, /** @type {any} */ val) => {
            if (handlers[tableName]?.delete) {
              return handlers[tableName].delete({ col, val });
            }
            return { data: null, error: null };
          },
          in: async (/** @type {string} */ col, /** @type {any} */ vals) => {
            if (handlers[tableName]?.delete) {
              return handlers[tableName].delete({ col, vals });
            }
            return { data: null, error: null };
          },
        }),
        insert: async (/** @type {any} */ rows) => {
          if (tableName === 'data_access_log') {
            calls.insertedLogs.push(rows);
          }
          if (handlers[tableName]?.insert) {
            return handlers[tableName].insert(rows);
          }
          return { data: rows, error: null };
        },
        then: (/** @type {any} */ resolve) => {
          if (handlers[tableName]?.select) {
            Promise.resolve(handlers[tableName].select(filters)).then((res) => {
              resolve({ data: res, error: null });
            });
          } else {
            resolve({ data: [], error: null });
          }
        },
      };

      return query;
    },
  };

  return client;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Route-Tests fuer POST /dsgvo/loeschen
// ─────────────────────────────────────────────────────────────────────────────

test('DSGVO Route: 404 in der Box (istKutu = true)', async () => {
  const router = createDsgvoRouter({
    istKutu: () => true,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'usr-1', tenantId: 'usr-1', role: 'owner' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/loeschen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'LÖSCHEN' }),
    });

    assert.equal(res.status, 404);
    const body = await res.json();
    assert.equal(body.error, 'Not found');
  });
});

test('DSGVO Route: 403 fuer Mitarbeiter (role != owner)', async () => {
  const router = createDsgvoRouter({
    istKutu: () => false,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'emp-1', tenantId: 'usr-1', role: 'employee' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/loeschen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'LÖSCHEN' }),
    });

    assert.equal(res.status, 403);
    const body = await res.json();
    assert.match(body.error, /Praxisinhaber/);
  });
});

test('DSGVO Route: 400 wenn confirm nicht "LÖSCHEN" lautet', async () => {
  const router = createDsgvoRouter({
    istKutu: () => false,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'usr-1', tenantId: 'usr-1', role: 'owner' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/loeschen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'ja bitte' }),
    });

    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'Bestätigung fehlt');
  });
});

test('DSGVO Route: 429 bei bereits laufendem Loeschantrag (Doppelantrag-Sperre)', async () => {
  const mockSupabase = createMockSupabase({
    data_access_log: {
      select: (/** @type {any[]} */ filters) => {
        const isDeletionCheck = filters.some((f) => f.val === 'dsgvo_deletion');
        if (isDeletionCheck) {
          return [{ id: 'existing-log-1', action: 'dsgvo_deletion' }];
        }
        return [];
      },
    },
  });

  const router = createDsgvoRouter({
    istKutu: () => false,
    supabase: mockSupabase,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'usr-1', tenantId: 'usr-1', role: 'owner' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/loeschen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'LÖSCHEN' }),
    });

    assert.equal(res.status, 429);
    const body = await res.json();
    assert.match(body.error, /bereits im Löschprozess/);
  });
});

test('DSGVO Route: 409 wenn vor der Loeschung kein Export innerhalb 24h vorliegt', async () => {
  const mockSupabase = createMockSupabase({
    data_access_log: {
      select: (/** @type {any[]} */ _filters) => {
        // Kein Export-Log vorhanden
        return [];
      },
    },
  });

  const router = createDsgvoRouter({
    istKutu: () => false,
    supabase: mockSupabase,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'usr-1', tenantId: 'usr-1', role: 'owner' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/loeschen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'LÖSCHEN' }),
    });

    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.code, 'EXPORT_FEHLT');
  });
});

test('DSGVO Route: 502 wenn Stripe-Kuendigung fehlschlaegt (Abo aktiv, aber kein Key)', async () => {
  const mockSupabase = createMockSupabase({
    data_access_log: {
      select: (/** @type {any[]} */ filters) => {
        const isExportCheck = filters.some((f) => f.val === 'dsgvo_export');
        if (isExportCheck) {
          return [{ id: 'export-log-1', action: 'dsgvo_export' }];
        }
        return [];
      },
    },
    profiles: {
      maybeSingle: () => ({
        data: { stripe_subscription_id: 'sub_live_123', stripe_customer_id: 'cus_123' },
        error: null,
      }),
    },
  });

  const router = createDsgvoRouter({
    istKutu: () => false,
    supabase: mockSupabase,
    stripeKey: null, // Fehlender Key fuehrt zu kontrolliertem Abbruch
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'usr-1', tenantId: 'usr-1', role: 'owner' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/loeschen`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: 'LÖSCHEN' }),
    });

    assert.equal(res.status, 502);
    const body = await res.json();
    assert.equal(body.success, false);
    assert.match(body.message, /Abo konnte nicht gekündigt werden/);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Route-Tests fuer GET /dsgvo/export
// ─────────────────────────────────────────────────────────────────────────────

test('DSGVO Route: GET /dsgvo/export liefert 200, Content-Disposition und protokolliert im Access-Log', async () => {
  const mockSupabase = createMockSupabase({
    aufbewahrung_sperre: {
      select: () => [],
    },
    profiles: {
      select: () => [{ id: 'usr-1', role: 'owner', email: 'owner@test.de' }],
    },
  });

  const router = createDsgvoRouter({
    istKutu: () => false,
    supabase: mockSupabase,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
      req.auth = { userId: 'usr-1', tenantId: 'usr-1', role: 'owner' };
      next();
    },
    skipRateLimit: true,
  });

  await withServer(router, async (baseUrl) => {
    const res = await fetch(`${baseUrl}/dsgvo/export`);
    assert.equal(res.status, 200);
    assert.equal(
      res.headers.get('content-disposition'),
      'attachment; filename="dsgvo-export-usr-1.json"'
    );

    const body = await res.json();
    assert.equal(body.user_id, 'usr-1');
    assert.equal(body.legal_basis, 'DSGVO Art. 15 (Recht auf Auskunft)');
    assert.ok(Array.isArray(body.gesperrt));

    // Access-Log-Pruefung
    const exportLogged = mockSupabase.calls.insertedLogs.some(
      (entry) => entry.action === 'dsgvo_export' && entry.user_id === 'usr-1'
    );
    assert.ok(exportLogged, 'Export muss in data_access_log geschrieben werden');
  });
});

test('DSGVO Route: GET /dsgvo/export ohne Praxis oder Person endet mit neutralem Fehler, ohne Datei und ohne Abfrage', async (t) => {
  t.mock.method(console, 'error', () => {});
  for (const auth of [{ userId: 'emp-1', tenantId: '' }, { userId: 'emp-1' }, { userId: '', tenantId: 'owner-1' }]) {
    const mockSupabase = createMockSupabase();
    const from = t.mock.method(mockSupabase, 'from');
    const router = createDsgvoRouter({
      istKutu: () => false,
      supabase: mockSupabase,
      requireAuth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => {
        req.auth = { ...auth, role: 'employee' };
        next();
      },
      skipRateLimit: true,
    });
    await withServer(router, async (baseUrl) => {
      const res = await fetch(`${baseUrl}/dsgvo/export`);
      assert.equal(res.status, 500);
      assert.equal(res.headers.get('content-disposition'), null, 'keine Datei');
      assert.deepEqual(await res.json(), { error: 'Export konnte nicht erstellt werden' });
    });
    assert.equal(from.mock.callCount(), 0, JSON.stringify(auth));
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Antworttext-Format (antworttextFallB)
// ─────────────────────────────────────────────────────────────────────────────

test('antworttextFallB: formatiert Daten im deutschen Format DD.MM.YYYY und nennt Rechtsgrundlagen', () => {
  const gesperrt = [
    {
      kategorie: 'behandlung',
      label: 'Behandlungsdokumentation, Verordnungen',
      grundlage: '§ 630f Abs. 3 BGB',
      gesperrt_bis: '2036-12-31',
    },
    {
      kategorie: 'beleg',
      label: 'Rechnungen und Abrechnungsdateien',
      grundlage: '§ 147 Abs. 1 Nr. 4 AO, § 14b UStG',
      gesperrt_bis: '2034-12-31',
    },
    {
      kategorie: 'geschaeftsbrief',
      label: 'Mahnungen',
      grundlage: '§ 147 Abs. 1 Nr. 3 AO',
      gesperrt_bis: '2032-12-31',
    },
  ];

  const text = antworttextFallB(gesperrt);

  // Deutsches Datumsformat DD.MM.YYYY
  assert.ok(text.includes('31.12.2036'), 'Muss deutsches Datum 31.12.2036 enthalten');
  assert.ok(text.includes('31.12.2034'), 'Muss deutsches Datum 31.12.2034 enthalten');
  assert.ok(text.includes('31.12.2032'), 'Muss deutsches Datum 31.12.2032 enthalten');

  // Rechtsgrundlagen
  assert.ok(text.includes('§ 630f Abs. 3 BGB'));
  assert.ok(text.includes('§ 147 Abs. 1 Nr. 4 AO, § 14b UStG'));
  assert.ok(text.includes('§ 147 Abs. 1 Nr. 3 AO'));

  // Einleitung und Erklaerung
  assert.match(text, /Ihr Konto wurde gelöscht – mit einer Ausnahme/);
  assert.match(text, /Betriebsprüfung/);
});

test('antworttextFallB: gibt Standardmeldung aus wenn kein Sperrbestand verbleibt', () => {
  const text = antworttextFallB([]);
  assert.equal(
    text,
    'Ihr Konto wurde gelöscht. Es verbleiben keine aufbewahrungspflichtigen Unterlagen.'
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Kern-Garantien von kontoLoeschen
// ─────────────────────────────────────────────────────────────────────────────

test('kontoLoeschen: bricht bei existierendem Abo ohne Stripe-Key sofort mit status=fehler und stripe_fehler=true ab', async () => {
  const mockSupabase = createMockSupabase({
    profiles: {
      maybeSingle: () => ({
        data: { stripe_subscription_id: 'sub_abc_999' },
        error: null,
      }),
    },
  });

  const res = await kontoLoeschen(mockSupabase, {
    ownerId: 'usr-1',
    vorgangId: 'vorgang-1',
    stripeKey: /** @type {any} */ (null),
  });

  assert.equal(res.status, 'fehler');
  assert.equal(res.stripe_fehler, true);
  assert.deepEqual(res.gesperrt, []);
  assert.ok(res.unerwartet.includes('stripe'));
  // Keine weiteren Aktionen ausgefuehrt
  assert.equal(mockSupabase.calls.updateUserById, 0);
  assert.equal(mockSupabase.calls.deleteUser, 0);
});

test('kontoLoeschen: ruft NIE auth.admin.deleteUser auf, sondern bannt per updateUserById und beendet Sitzungen', async () => {
  const mockSupabase = createMockSupabase({
    profiles: {
      maybeSingle: () => ({
        data: { stripe_subscription_id: null },
        error: null,
      }),
      select: () => [
        { id: 'emp-1' },
      ],
      update: () => ({ error: null }),
    },
    prescriptions: {
      select: () => [],
    },
    aufbewahrung_sperre: {
      insert: () => ({ error: null }),
    },
    businesses: {
      select: () => [{ id: 'biz-1' }],
      delete: () => ({ error: null }),
    },
    leads: {
      select: () => [],
      delete: () => ({ error: null }),
    },
  });

  const res = await kontoLoeschen(mockSupabase, {
    ownerId: 'usr-1',
    vorgangId: 'vorgang-2',
    stripeKey: /** @type {any} */ (null),
  });

  // deleteUser darf unter keinen Umstaenden aufgerufen worden sein!
  assert.equal(
    mockSupabase.calls.deleteUser,
    0,
    'auth.admin.deleteUser darf NIE aufgerufen werden (guvenlik S-40)'
  );

  // updateUserById muss fuer Owner und Mitarbeiter aufgerufen worden sein (2 Aufrufe)
  assert.equal(
    mockSupabase.calls.updateUserById,
    2,
    'Owner und Mitarbeiter muessen per updateUserById gebannt werden'
  );

  // Sitzungsbeendigung via RPC aufgerufen
  const rpcCalls = mockSupabase.calls.rpcCalls.filter((c) => c.fnName === 'auth_sitzungen_beenden');
  assert.equal(rpcCalls.length, 2, 'auth_sitzungen_beenden muss fuer alle Accounts aufgerufen werden');

  assert.ok(res.status === 'geloescht' || res.status === 'teilweise_geloescht');
});

test('erstelleExport (Mitarbeiter Art. 15): enthält eigene Ausfallmeldungen als Melder und Betroffener ohne Fremddaten', async () => {
  /** @type {Array<{ table: string, filters: Array<{ col: string, val: unknown }> }>} */
  const queries = [];
  const logRows = [
    {
      id: 'log-1',
      owner_id: 'owner-1',
      resource: 'ausfall_melden',
      user_id: 'emp-1',
      occurred_at: '2026-12-01T08:15:00Z',
      action: 'INSERT',
      metadata: { betroffener_id: 'emp-2', zieltag: '2026-12-01' },
    },
    {
      id: 'log-2',
      owner_id: 'owner-1',
      resource: 'ausfall_melden',
      user_id: 'emp-3',
      occurred_at: '2026-12-01T09:30:00Z',
      action: 'INSERT',
      metadata: { betroffener_id: 'emp-1', zieltag: '2026-12-02' },
    },
    {
      id: 'log-fremd',
      owner_id: 'owner-2',
      resource: 'ausfall_melden',
      user_id: 'emp-1',
      occurred_at: '2026-12-01T10:00:00Z',
      action: 'INSERT',
      metadata: { betroffener_id: 'emp-9', zieltag: '2026-12-03' },
    },
  ];

  /** @param {string} table */
  const from = (table) => {
    /** @type {Array<{ col: string, val: unknown }>} */
    const filters = [];
    const evalData = () => {
      queries.push({ table, filters: [...filters] });
      if (table !== 'data_access_log') return [];
      return logRows.filter((row) => filters.every((f) => {
        if (f.col === 'metadata->>betroffener_id') return row.metadata?.betroffener_id === f.val;
        return /** @type {Record<string, unknown>} */ (row)[f.col] === f.val;
      }));
    };
    const q = {
      select: () => q,
      eq: (/** @type {string} */ col, /** @type {unknown} */ val) => {
        filters.push({ col, val });
        return q;
      },
      or: () => q,
      order: () => q,
      range: async () => ({ data: evalData(), error: null }),
      then: (/** @type {(v: any) => any} */ resolve, /** @type {(e: any) => any} */ reject) =>
        Promise.resolve({ data: evalData(), error: null }).then(resolve, reject),
    };
    return q;
  };

  const payload = /** @type {any} */ (await exportErstellen(
    /** @type {any} */ ({ from }),
    { userId: 'emp-1', tenantId: 'owner-1', role: 'employee', authUser: { id: 'emp-1', email: 'emp@praxis-test.de' } }
  ));

  assert.equal(payload.errors_per_table, undefined, 'Alle Tabellen der angestellten Person sind lesbar');
  const eintraege = /** @type {Array<Record<string, unknown>>} */ (payload.data.ausfall_meldungen_protokoll || []);
  assert.equal(eintraege.length, 2, 'Melder- und Betroffenen-Eintrag desselben Mandanten');
  assert.deepEqual(
    eintraege.map((e) => ({ rolle: e.rolle, zieltag: e.zieltag, action: e.action })),
    [
      { rolle: 'melder', zieltag: '2026-12-01', action: 'INSERT' },
      { rolle: 'betroffener', zieltag: '2026-12-02', action: 'INSERT' },
    ]
  );
  // Keine fremden Personen-IDs im Export-Eintrag
  for (const e of eintraege) {
    assert.equal('betroffener_id' in e, false);
    assert.equal('user_id' in e, false);
  }
  const dalQueries = queries.filter((q) => q.table === 'data_access_log');
  assert.ok(dalQueries.length >= 2);
  for (const dq of dalQueries) {
    assert.ok(dq.filters.some((f) => f.col === 'owner_id' && f.val === 'owner-1'), 'Mandantenfilter muss gesetzt sein');
  }
});
