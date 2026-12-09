// Route-Test GET /api/billing/datev/export — Standort als Kostenstelle (Ops #410).
// In-Memory-Adapter statt Supabase: keine Zugangsdaten, kein Netz, keine Schreibzugriffe.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-unused-key';
const { createDatevRouter } = await import('./datev.routes.js');

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const S1 = '11111111-1111-4111-8111-111111111111';
const S2 = '22222222-2222-4222-8222-222222222222';

/** @param {Record<string, any[]>} tabellen */
function fakeSupabase(tabellen) {
  /** @type {string[]} */
  const gelesen = [];
  return {
    gelesen,
    /** @param {string} tabelle */
    from(tabelle) {
      gelesen.push(tabelle);
      /** @type {Array<(r: any) => boolean>} */
      const f = [];
      const q = {
        select() { return q; },
        /** @param {string} k @param {any} v */
        eq(k, v) { f.push(r => r[k] === v); return q; },
        /** @param {string} k @param {any[]} v */
        in(k, v) { f.push(r => v.includes(r[k])); return q; },
        /** @param {string} k @param {string} v */
        gte(k, v) { f.push(r => String(r[k]) >= v); return q; },
        /** @param {string} k @param {string} v */
        lt(k, v) { f.push(r => String(r[k]) < v); return q; },
        /** @param {string} k @param {string} v */
        lte(k, v) { f.push(r => String(r[k]) <= v); return q; },
        order() { return q; },
        async maybeSingle() { return { data: (tabellen[tabelle] || []).find(r => f.every(x => x(r))) || null, error: null }; },
        /** @param {any} ok @param {any} [nein] */
        then(ok, nein) { return Promise.resolve({ data: (tabellen[tabelle] || []).filter(r => f.every(x => x(r))), error: null }).then(ok, nein); },
      };
      return q;
    },
  };
}

/** @param {any} supabase */
async function export_(supabase) {
  const router = /** @type {any} */ (createDatevRouter({ supabase }));
  const layer = router.stack.find((/** @type {any} */ l) => l.route?.path === '/datev/export');
  const handler = layer.route.stack.at(-1).handle;
  let status = 200;
  /** @type {any} */
  let body;
  const res = {
    status(/** @type {number} */ c) { status = c; return res; },
    json(/** @type {any} */ v) { body = v; return res; },
    send(/** @type {any} */ v) { body = v; return res; },
    setHeader() {},
  };
  await handler({ query: { from: '2026-04-01', to: '2026-04-30' }, auth: { tenantId: T } }, res);
  return { status, body };
}

/** @param {Record<string, string> | undefined} kostenstellen */
const daten = (kostenstellen) => ({
  profiles: [{ id: T, datev_einstellungen: { beraternummer: '1234567', mandantennummer: '1', ...(kostenstellen ? { kostenstellen } : {}) } }],
  belegliste: [
    { id: 'b1', owner_id: T, beleg_nr: 1, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-02T08:00:00.000Z', prescription_id: 'p1' },
    { id: 'b2', owner_id: T, beleg_nr: 2, type: 'rechnung', zahlart: 'bar', amount_eur: 80, created_at: '2026-04-03T08:00:00.000Z', invoice_id: 'i2' },
    { id: 'b3', owner_id: T, beleg_nr: 3, type: 'barverkauf', zahlart: 'bar', amount_eur: 5, created_at: '2026-04-04T08:00:00.000Z' },
  ],
  abrechnung_zahlung: [
    { owner_id: T, art: 'zahlung', betrag_eur: 500, datum: '2026-04-10', einzel_rechnungsnummer: 'A1', business_id: S2 },
  ],
  invoices: [{ id: 'i2', owner_id: T, invoice_type: 'privat', invoice_number: 'RE-2', business_id: S2 }],
  prescriptions: [{ id: 'p1', owner_id: T, business_id: S1 }],
});

/** @param {Buffer} csv @returns {Map<string, string>} Belegfeld 1 → KOST1 */
const kost1JeBeleg = (csv) => new Map(csv.toString('latin1').split('\r\n').slice(2).filter(Boolean)
  .map(z => z.split(';')).map(f => [f[10].replace(/"/g, ''), f[36]]));

test('DATEV-Export: Standort → KOST1 aus Verordnung, Rechnung und GKV-Zahlung; Verkauf ohne Verweis leer', async () => {
  const sb = fakeSupabase(daten({ [S1]: '100', [S2]: '200' }));
  const { status, body } = await export_(sb);
  assert.equal(status, 200);
  const k = kost1JeBeleg(body);
  assert.equal(k.get('1'), '"100"');
  assert.equal(k.get('2'), '"200"');
  assert.equal(k.get('3'), '');
  assert.equal(k.get('A1'), '"200"');
});

test('DATEV-Export: ohne eingetragene Kostenstellen KOST1 leer und keine Verordnungsabfrage', async () => {
  const sb = fakeSupabase(daten(undefined));
  const { status, body } = await export_(sb);
  assert.equal(status, 200);
  assert.deepEqual([...kost1JeBeleg(body).values()], ['', '', '', '']);
  assert.ok(!sb.gelesen.includes('prescriptions'));
});
