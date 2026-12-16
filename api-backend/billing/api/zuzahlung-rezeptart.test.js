// Zuzahlungskorrektur und Guthaben-Verrechnung nur auf Kassenverordnungen (gkv-302 16.12.2026).
// Echte Route-Handler, Supabase-Client gegen eine fetch-Attrappe: keine Netzanfrage, keine Schreibzugriffe.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = 'http://zuzahlung-rezeptart.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';

/** @type {{ tabellen: Record<string, any[]>, schreibend: string[] }} */
const stand = { tabellen: {}, schreibend: [] };

globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ eingabe, /** @type {any} */ init = {}) => {
  const url = new URL(typeof eingabe === 'string' ? eingabe : eingabe.url);
  const methode = String(init.method || 'GET').toUpperCase();
  const json = (/** @type {any} */ body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  if (url.pathname === '/auth/v1/user') return json({ id: 'owner', aud: 'authenticated', role: 'authenticated' });
  const tabelle = url.pathname.replace('/rest/v1/', '');
  if (methode !== 'GET') { stand.schreibend.push(`${methode} ${tabelle}`); return json({ message: 'Attrappe: nicht erwartet' }, 500); }
  const idFilter = url.searchParams.get('id');
  let zeilen = stand.tabellen[tabelle] || [];
  if (idFilter?.startsWith('eq.')) zeilen = zeilen.filter(z => String(z.id) === idFilter.slice(3));
  const accept = String(new Headers(init.headers).get('accept') || '');
  if (accept.includes('vnd.pgrst.object')) {
    return zeilen.length ? json(zeilen[0]) : json({ code: 'PGRST116', message: '0 rows' }, 406);
  }
  return json(zeilen);
});

const { default: router } = await import('./zuzahlung.routes.js');

/** @param {string} pfad */
function handler(pfad) {
  const layer = /** @type {any[]} */ (router.stack).find(l => l.route?.path === pfad && l.route.methods.post);
  assert.ok(layer, pfad);
  return layer.route.stack.at(-1).handle;
}

/** @param {string} pfad @param {{ params?: any, body?: any }} req */
async function rufe(pfad, { params = {}, body = {} }) {
  let status = 200;
  /** @type {any} */
  let output;
  const res = { status(/** @type {number} */ c) { status = c; return this; }, json(/** @type {any} */ v) { output = v; return this; } };
  await handler(pfad)({ headers: { authorization: 'Bearer synthetic' }, params, body }, res);
  return { status, output };
}

/** @param {string | null} rezeptart */
function bestand(rezeptart) {
  stand.schreibend = [];
  stand.tabellen = {
    profiles: [{ id: 'owner', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', sector: 'physiotherapy' }],
    prescriptions: [{
      id: 'rx-1', owner_id: 'owner', patient_id: 'pat-1', business_id: null, rezeptart,
      heilmittel_position: 'X0501', heilmittel_items: [], ausstellungsdatum: '2026-12-01', anzahl_einheiten: 6,
      zuzahlung_eur: 20, zuzahlung_befreit: false, abrechnung_status: null, belegnummer: null,
      leads: { geburtsdatum: '1970-01-01' }, prescription_sessions: [],
    }],
    zuzahlung_guthaben: [{ id: 'gh-1', owner_id: 'owner', patient_id: 'pat-1', betrag_eur: 5, rest_eur: 5, status: 'offen' }],
    belegliste: [],
  };
}

for (const art of ['privat', 'selbstzahler', 'bg']) {
  test(`Zuzahlungskorrektur auf ${art}-Verordnung: 422, nichts geschrieben`, async () => {
    bestand(art);
    const r = await rufe('/zuzahlung/korrektur', { body: { prescription_id: 'rx-1', neuer_betrag_eur: 0, grund: 'Test', grund_code: 'sonstiges' } });
    assert.equal(r.status, 422);
    assert.match(r.output.error, /keine gesetzliche Zuzahlung/);
    assert.deepEqual(stand.schreibend, []);
  });

  test(`Zuzahlungskorrektur-Vorschau auf ${art}-Verordnung: ebenfalls 422`, async () => {
    bestand(art);
    const r = await rufe('/zuzahlung/korrektur', { body: { prescription_id: 'rx-1', neuer_betrag_eur: 0, vorschau: true } });
    assert.equal(r.status, 422);
  });

  test(`Guthaben auf ${art}-Verordnung anrechnen: 422, nichts geschrieben`, async () => {
    bestand(art);
    const r = await rufe('/zuzahlung/guthaben/:id/verrechnen', { params: { id: 'gh-1' }, body: { prescription_id: 'rx-1' } });
    assert.equal(r.status, 422);
    assert.match(r.output.error, /keine gesetzliche Zuzahlung/);
    assert.deepEqual(stand.schreibend, []);
  });
}

for (const art of [null, 'kassen']) {
  test(`Kassenverordnung (${art}): Korrektur-Vorschau läuft weiter`, async () => {
    bestand(art);
    const r = await rufe('/zuzahlung/korrektur', { body: { prescription_id: 'rx-1', neuer_betrag_eur: 10, vorschau: true } });
    assert.equal(r.status, 200, JSON.stringify(r.output));
    assert.equal(r.output.vorschau, true);
    assert.deepEqual(stand.schreibend, []);
  });

  test(`Kassenverordnung (${art}): Verrechnen passiert die Rezeptart-Sperre`, async () => {
    bestand(art);
    const r = await rufe('/zuzahlung/guthaben/:id/verrechnen', { params: { id: 'gh-1' }, body: { prescription_id: 'rx-1' } });
    // Die Attrappe lehnt jeden Schreibzugriff ab: der erste Schreibversuch (Protokoll) beweist, dass die Sperre nicht griff.
    assert.notEqual(r.status, 422, JSON.stringify(r.output));
    assert.deepEqual(stand.schreibend, ['POST zuzahlung_korrekturen']);
  });
}
