// Tor „Kassenabrechnung / Zuzahlung extern“ (0181). In-Memory, kein Netz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createExternGate, externAbgerechnetKonflikt, sperrenFuer } from './extern-betrieb.js';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const M = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

/** @param {{ inhaber?: any, mitarbeiter?: any, fehler?: 'ich' | 'inhaber' | null, user?: string | null }} o */
function db({ inhaber = {}, mitarbeiter = {}, fehler = null, user = A } = {}) {
  const profile = /** @type {Record<string, any>} */ ({
    [A]: { id: A, role: 'owner', owner_id: null, kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura', ...inhaber },
    [M]: { id: M, role: 'employee', owner_id: A, kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura', ...mitarbeiter },
  });
  return {
    auth: { getUser: async () => ({ data: { user: user ? { id: user } : null } }) },
    from: () => {
      let id = ''; let spalten = '';
      const q = {
        select(/** @type {string} */ s) { spalten = s; return q; },
        eq(/** @type {string} */ _k, /** @type {string} */ v) { id = v; return q; },
        async maybeSingle() {
          const einstellung = spalten.includes('zuzahlung_kasse');
          if ((fehler === 'inhaber' && einstellung) || (fehler === 'ich' && !einstellung)) return { data: null, error: { code: '42703' } };
          return { data: profile[id] || null, error: null };
        },
      };
      return q;
    },
  };
}

/** @param {any} supabase @param {any} req */
async function lauf(supabase, req) {
  const erg = /** @type {any} */ ({ weiter: false, status: 200, body: null });
  const res = {
    status(/** @type {number} */ c) { erg.status = c; return res; },
    type() { return res; },
    json(/** @type {any} */ b) { erg.body = b; return res; },
    send(/** @type {any} */ b) { erg.body = b; return res; },
  };
  await createExternGate({ supabase })({ method: 'POST', headers: { authorization: 'Bearer t' }, query: {}, ...req }, res, () => { erg.weiter = true; });
  return erg;
}

const KASSE = ['/abrechnung/create', '/abrechnung/create-podologie', '/abrechnung/korrektur', '/abrechnung/x/upload-signed',
  '/abrechnung/zeile/x/vkz01-ausnahme', '/abrechnung/zuzahlungsforderung'];
const ZUZAHLUNG = [
  { path: '/belegliste', body: { type: 'zuzahlung' } }, { path: '/zuzahlung/korrektur' }, { path: '/zuzahlung/guthaben/x/verrechnen' },
  { path: '/mahnwesen/create', body: { prescriptionId: 'x' } }, { path: '/abrechnung/zuzahlungsforderung' },
  { method: 'GET', path: '/prescription/x/zuzahlungsrechnung' }, { method: 'GET', path: '/prescription/x/rechnung', query: { type: 'rzg_quittung' } },
];

test('Bestandspraxis ohne Einstellung: kein Weg gesperrt', async () => {
  for (const path of KASSE) assert.equal((await lauf(db(), { path })).weiter, true, path);
  for (const r of ZUZAHLUNG) assert.equal((await lauf(db(), r)).weiter, true, r.path);
});

test('Kassenabrechnung extern: jeder Erstellweg endet mit 409, auch anders geschrieben', async () => {
  const s = db({ inhaber: { kassenabrechnung_extern: true } });
  for (const path of [...KASSE, '/Abrechnung/CREATE', '/abrechnung/create/', '/abrechnung/create//']) {
    const r = await lauf(s, { path });
    assert.deepEqual([r.weiter, r.status, r.body?.code], [false, 409, 'KASSENABRECHNUNG_EXTERN'], path);
  }
  assert.equal((await lauf(s, { path: '/belegliste', body: { type: 'zuzahlung' } })).weiter, true, 'Zuzahlung bleibt eigene Einstellung');
});

test('Kassenabrechnung extern: Rückmeldungen und Zahlungen zu Altläufen bleiben offen', () => {
  for (const path of ['/abrechnung/x/mark-sent', '/abrechnung/x/annahme-bestaetigen', '/abrechnung/x/upload-zaa', '/abrechnung/x/zahlung', '/extern-abgerechnet']) {
    assert.deepEqual(sperrenFuer({ method: 'POST', path }), [], path);
  }
  assert.deepEqual(sperrenFuer({ method: 'PATCH', path: '/abrechnung/zeile/x/absetzung' }), []);
});

test('Zuzahlung extern: Kassieren, Beleg, Korrektur, Guthaben und Mahnung gesperrt; Storno frei', async () => {
  const s = db({ inhaber: { zuzahlung_kasse: 'extern' } });
  for (const r of ZUZAHLUNG) {
    const e = await lauf(s, r);
    assert.deepEqual([e.weiter, e.status], [false, 409], r.path);
  }
  for (const r of [
    { path: '/belegliste', body: { type: 'storno' } }, { path: '/belegliste', body: { type: 'verkauf' } },
    { path: '/mahnwesen/create', body: { ausfallrechnungId: 'x' } }, { path: '/abrechnung/create' },
    { method: 'GET', path: '/prescription/x/rechnung', query: { type: 'rechnung_privat' } }, { method: 'GET', path: '/belegliste' },
  ]) assert.equal((await lauf(s, r)).weiter, true, r.path);
});

test('Mitarbeiter: es zählt die Zeile des Inhabers, nie die eigene', async () => {
  assert.equal((await lauf(db({ user: M, inhaber: { kassenabrechnung_extern: true } }), { path: '/abrechnung/create' })).status, 409);
  assert.equal((await lauf(db({ user: M, mitarbeiter: { kassenabrechnung_extern: true } }), { path: '/abrechnung/create' })).weiter, true);
});

test('Lesefehler oder fehlende Spalten sperren mit 503', async () => {
  for (const s of [db({ fehler: 'ich' }), db({ fehler: 'inhaber' }), db({ inhaber: { kassenabrechnung_extern: undefined } }), db({ inhaber: { zuzahlung_kasse: null } })]) {
    const r = await lauf(s, { path: '/abrechnung/create' });
    assert.deepEqual([r.weiter, r.status, r.body?.code], [false, 503, 'EXTERN_NICHT_PRUEFBAR']);
  }
});

test('Druckwege tragen das Token in der Adresse', async () => {
  const s = db({ inhaber: { zuzahlung_kasse: 'extern' } });
  const r = await lauf(s, { method: 'GET', path: '/prescription/x/zuzahlungsrechnung', headers: {}, query: { token: 't' } });
  assert.equal(r.status, 409);
  assert.match(String(r.body), /anderen System/);
});

test('ohne Anmeldung antwortet die Route selbst', async () => {
  assert.equal((await lauf(db({ user: null }), { path: '/abrechnung/create' })).weiter, true);
  assert.equal((await lauf(db(), { path: '/abrechnung/create', headers: {} })).weiter, true);
});

test('markierte Verordnungen: Konflikt nennt nur Ids', () => {
  assert.equal(externAbgerechnetKonflikt([{ id: '1', extern_abgerechnet_am: null }]), null);
  const k = externAbgerechnetKonflikt([{ id: '1' }, { id: '2', extern_abgerechnet_am: '2026-12-01' }]);
  assert.deepEqual(k?.verordnungen, ['2']);
});

test('Verdrahtung: Tor vor allen Billing-Routern, Prüfung in allen drei Erstellwegen vor dem Anlegen', () => {
  const server = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');
  const ersteBilling = server.indexOf("app.use('/api/billing'");
  assert.ok(server.slice(ersteBilling, server.indexOf('\n', ersteBilling)).includes('createExternGate({ supabase })'));
  const routen = readFileSync(new URL('../api/abrechnung.routes.js', import.meta.url), 'utf8');
  for (const start of ["router.post('/abrechnung/create',", "router.post('/abrechnung/create-podologie',", "router.post('/abrechnung/korrektur',"]) {
    const teil = routen.slice(routen.indexOf(start));
    const pruefung = teil.indexOf('externAbgerechnetKonflikt(');
    const anlegen = teil.search(/\.from\('abrechnung'\)\s*\.insert\(/);
    assert.ok(pruefung > 0 && pruefung < anlegen, start);
  }
});

test('/create und /korrektur: erst verknüpfen, dann veröffentlichen; Fehler verwirft den Entwurf', () => {
  const routen = readFileSync(new URL('../api/abrechnung.routes.js', import.meta.url), 'utf8');
  for (const [start, fehler] of [["router.post('/abrechnung/create',", 'if (upRxErr) {'], ["router.post('/abrechnung/korrektur',", 'if (rxUpdErr) {']]) {
    const teil = routen.slice(routen.indexOf(start));
    const verknuepft = teil.indexOf(fehler);
    const veroeffentlicht = teil.indexOf('await registriereVeroeffentlicht(');
    assert.ok(verknuepft > 0 && verknuepft < veroeffentlicht, start);
    assert.match(teil.slice(verknuepft, verknuepft + 400), /status\(409\)\.json\(await verwirfOhneVerordnungen/);
  }
});
