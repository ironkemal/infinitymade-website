import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:9';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-test-key';
const { createVerordnungScanRouter } = await import('./verordnung-scan.js');

const OWNER = '10000000-0000-4000-8000-000000000001';
const KOLLEGE = '10000000-0000-4000-8000-000000000002';
const FREMD = '10000000-0000-4000-8000-000000000009';
const PFAD = `${OWNER}/p/rezept/r/verordnung_scan_x.jpg`;

/** @param {{ zeile?: any, fehler?: string }} [cfg] */
function aufbau({ zeile = {}, fehler = '' } = {}) {
  /** @type {string[]} */ const ablauf = [];
  /** @type {any[]} */ const protokoll = [];
  /** @type {any[]} */ let zeilen = [{ id: 7, owner_id: OWNER, art: 'verordnung_scan', prescription_id: 'r', storage_path: PFAD, uploaded_by: KOLLEGE, ...zeile }];
  const supabase = {
    from(/** @type {string} */ tabelle) {
      /** @type {Array<[string, any]>} */ const filter = [];
      let loeschen = false;
      const treffer = () => zeilen.filter((z) => filter.every(([k, v]) => String(z[k]) === String(v)));
      const q = {
        select() {
          if (!loeschen) return q;
          ablauf.push('zeile');
          if (fehler === 'zeile') return Promise.resolve({ data: null, error: { code: 'X' } });
          const weg = treffer(); zeilen = zeilen.filter((z) => !weg.includes(z));
          return Promise.resolve({ data: weg, error: null });
        },
        eq(/** @type {string} */ k, /** @type {any} */ v) { filter.push([k, v]); return q; },
        delete() { loeschen = true; return q; },
        maybeSingle: async () => ({ data: treffer()[0] || null, error: null }),
        insert: async (/** @type {any} */ z) => {
          assert.equal(tabelle, 'data_access_log');
          ablauf.push('protokoll'); protokoll.push(z);
          return { error: fehler === 'protokoll' ? { code: 'X' } : null };
        },
      };
      return q;
    },
    storage: { from: (/** @type {string} */ b) => ({ remove: async (/** @type {string[]} */ p) => {
      assert.equal(b, 'patient-documents'); ablauf.push(`datei:${p[0]}`);
      return { error: fehler === 'datei' ? { statusCode: '500' } : null };
    } }) },
  };
  return { supabase, ablauf, protokoll, zeilen: () => zeilen };
}

/** @param {any} b @param {{ userId?: string, tenantId?: string, id?: string, grund?: any }} [o] */
async function ruf(b, { userId = OWNER, tenantId = OWNER, id = '7', grund = 'falscher_patient' } = {}) {
  const app = express(); app.use(express.json());
  app.use('/api', createVerordnungScanRouter({ supabase: b.supabase, skipRateLimit: true,
    requireAuth: (/** @type {any} */ req, /** @type {any} */ _r, /** @type {any} */ n) => { req.auth = { userId, tenantId }; n(); } }));
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  try {
    const port = /** @type {any} */ (server.address()).port;
    const r = await fetch(`http://127.0.0.1:${port}/api/verordnung-scan/${id}/entfernen`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grund }) });
    return { status: r.status, json: /** @type {any} */ (await r.json()) };
  } finally { server.close(); }
}

test('Inhaber entfernt: erst Protokoll, dann Datei, zuletzt Zeile', async () => {
  const b = aufbau();
  assert.deepEqual(await ruf(b), { status: 200, json: { ok: true, entfernt: 1 } });
  assert.deepEqual(b.ablauf, ['protokoll', `datei:${PFAD}`, 'zeile']);
  assert.equal(b.zeilen().length, 0);
  assert.deepEqual(b.protokoll[0].metadata, { grund: 'falscher_patient', prescription_id: 'r' });
  assert.ok(!JSON.stringify(b.protokoll).includes(PFAD));
});

test('Wer den Scan abgelegt hat, darf ihn entfernen; andere Mitarbeitende nicht', async () => {
  assert.equal((await ruf(aufbau(), { userId: KOLLEGE })).status, 200);
  const b = aufbau({ zeile: { uploaded_by: 'jemand-anderes' } });
  assert.equal((await ruf(b, { userId: KOLLEGE })).status, 403);
  assert.deepEqual(b.ablauf, []);
});

test('Fremde Praxis, andere Anlagen, falsche Eingaben: nichts passiert', async () => {
  for (const [cfg, opt, status] of /** @type {Array<[any, any, number]>} */ ([
    [{}, { userId: FREMD, tenantId: FREMD }, 404],
    [{ zeile: { art: 'lhb_genehmigung' } }, {}, 404],
    [{}, { grund: 'keine Lust' }, 400],
    [{}, { grund: undefined }, 400],
    [{}, { id: 'abc' }, 400],
    [{ zeile: { storage_path: `${FREMD}/p/x.jpg` } }, {}, 500],
    [{ zeile: { storage_path: `${OWNER}/../x.jpg` } }, {}, 500],
  ])) {
    const b = aufbau(cfg);
    assert.equal((await ruf(b, opt.grund === undefined && 'grund' in opt ? { grund: '' } : opt)).status, status);
    assert.ok(!b.ablauf.some((s) => s.startsWith('datei') || s === 'zeile'));
    assert.equal(b.zeilen().length, 1);
  }
});

test('Ohne Protokoll keine Löschung; bei Dateifehler bleibt die Zeile', async () => {
  const p = aufbau({ fehler: 'protokoll' });
  assert.equal((await ruf(p)).status, 500);
  assert.deepEqual(p.ablauf, ['protokoll']);
  const d = aufbau({ fehler: 'datei' });
  assert.equal((await ruf(d)).status, 500);
  assert.equal(d.zeilen().length, 1);
});
