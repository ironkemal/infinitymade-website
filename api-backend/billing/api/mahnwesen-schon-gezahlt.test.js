// Die Mahnung fordert nur, was wirklich noch offen ist: Im alten System kassierte Zuzahlung und verrechnetes Guthaben
// zählen als gezahlt, wie in zuzahlung/verordnung-soll.js. Echter Router und Supabase-SDK, HTTP nur synthetisch.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://mahnwesen-schon-gezahlt.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-test-key';
const originalFetch = globalThis.fetch;
const ID = 'aaaaaaaa-0000-0000-0000-000000000001';
/** @type {{ rx: any, belege: any[], korrekturen: any[], korrekturFehler: boolean, mahnungen: any[] }} */
const lage = { rx: null, belege: [], korrekturen: [], korrekturFehler: false, mahnungen: [] };
/** @param {any} body @param {number} [status] */
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), tabelle = url.pathname.split('/').at(-1);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const liste = (/** @type {any[]} */ z) => json(Number(url.searchParams.get('offset') || 0) ? [] : z);
  // Wie PostgREST: Eine Spalte, die nicht angefragt ist, kommt nicht zurück.
  const auswahl = (/** @type {any} */ z) => Object.fromEntries(Object.entries(z).filter(([k]) => new RegExp(`(^|[\\s,])${k}([\\s,:(]|$)`).test(url.searchParams.get('select') || '')));
  if (tabelle === 'profiles') return json(einzeln ? PROFIL : [PROFIL]);
  if (tabelle === 'prescriptions') return einzeln ? json(auswahl(lage.rx)) : liste([auswahl(lage.rx)]);
  if (tabelle === 'belegliste') return liste(lage.belege);
  if (tabelle === 'zuzahlung_korrekturen') {
    assert.equal(url.searchParams.get('owner_id'), 'eq.inhaber');
    if (lage.korrekturFehler) return json({ message: 'synthetischer Lesefehler' }, 400);
    return liste(lage.korrekturen);
  }
  if (tabelle === 'mahnungen' && options.method === 'POST') { lage.mahnungen.push(JSON.parse(options.body)); return json({ id: 'm1', mahnung_nr: 1 }); }
  // Ergotherapie: Die Mahnung fragt zusätzlich nach dem Soll (zuzahlung/mahn-stand.js).
  if (['mahnungen', 'ausfallrechnungen', 'invoices', 'abrechnung_zeile', 'zuzahlung_guthaben', 'zuzahlung_befreiung'].includes(String(tabelle))) return json([]);
  throw new Error('Unerwartete Testabfrage: ' + url);
});
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Praxis Muster', kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' };
const { default: router } = await import('./mahnwesen.routes.js');
const app = express();
app.use(express.json(), router);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

// Fünf erbrachte Termine 54102: 5 × 5,93 + 10,00 = 39,65 €, derselbe Betrag wie gespeichert.
const ERGO = { heilmittel_position: 'X4102', heilmittel_items: null, anzahl_einheiten: 5, diagnosegruppe: 'SB1', icd10: 'M54.5', rezeptart: 'kassen', is_blanko: false, status: 'completed',
  abrechnung_status: 'uebermittelt', prescription_sessions: [5, 12, 19, 26, 30].map((t, i) => ({ id: `s${i}`, status: 'done', heilmittel_index: 0, done_at: `2026-10-${String(t).padStart(2, '0')}T09:00:00Z` })) };

/** @param {any} rx @param {{ belege?: number[], korrekturen?: any[], korrekturFehler?: boolean }} [rest] */
async function mahne(rx, { belege = [], korrekturen = [], korrekturFehler = false } = {}) {
  Object.assign(lage, {
    rx: { id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'physio', zuzahlung_eur: 39.65, zuzahlung_befreit: false, zuzahlung_altsystem_eur: null,
      abrechnung_id: 'ab', ausstellungsdatum: '2026-10-01', zuzahlung_kassiert_am: null, leads: { first_name: 'Mia', last_name: 'Test' }, ...(rx.therapie_bereich === 'ergo' ? ERGO : {}), ...rx },
    belege: belege.map((amount_eur, i) => ({ id: `b${i}`, prescription_id: ID, amount_eur })),
    korrekturen: korrekturen.map((k, i) => ({ id: `k${i}`, prescription_id: ID, erfasst_am: `2026-10-0${i + 1}T10:00:00Z`, ...k })), korrekturFehler, mahnungen: [],
  });
  const headers = { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' };
  const liste = await originalFetch(`http://127.0.0.1:${port}/mahnwesen/offene`, { headers });
  const brief = await originalFetch(`http://127.0.0.1:${port}/mahnwesen/create`, { method: 'POST', headers, body: JSON.stringify({ prescriptionId: ID, level: 1 }) });
  const zeilen = await liste.json();
  return {
    liste: liste.status === 200 ? zeilen.map((/** @type {any} */ z) => [z.zuzahlung_eur, z.zuzahlung_gesamt, z.bereits_gezahlt]) : liste.status,
    brief: brief.status === 200 ? lage.mahnungen[0].amount_eur : brief.status, text: await brief.text(), angelegt: lage.mahnungen.length,
  };
}
const verrechnet = (/** @type {number} */ alt, /** @type {number} */ neu) => ({ grund_code: 'guthaben_verrechnung', alt_betrag_eur: alt, neu_betrag_eur: neu });

for (const therapie_bereich of ['physio', 'podo', 'stimme', 'ergo']) {
  // 39,65 € gefordert, 27,79 € im alten System gezahlt → 11,86 € offen.
  test(`${therapie_bereich}: im alten System kassierte Zuzahlung wird nicht noch einmal gemahnt`, async () => {
    const r = await mahne({ therapie_bereich, zuzahlung_altsystem_eur: 27.79 });
    assert.deepEqual([r.liste, r.brief], [[[11.86, 39.65, 27.79]], 11.86]);
    assert.match(r.text, /11,86/);
    assert.doesNotMatch(r.text, /39,65/);
  });
  test(`${therapie_bereich}: im alten System voll bezahlt → keine Mahnung`, async () => {
    const r = await mahne({ therapie_bereich, zuzahlung_altsystem_eur: 39.65 });
    assert.deepEqual([r.liste, r.brief, r.angelegt], [[], 400, 0]);
    assert.match(r.text, /bereits bezahlt/);
  });
  test(`${therapie_bereich}: ohne alten Betrag und ohne Guthaben bleibt es bei 39,65 €`, async () => {
    const r = await mahne({ therapie_bereich });
    assert.deepEqual([r.liste, r.brief], [[[39.65, 39.65, 0]], 39.65]);
  });
}

test('Alter Betrag und Kassenbuch zusammen: 39,65 − 27,79 − 5,00 = 6,86 €', async () => {
  const r = await mahne({ zuzahlung_altsystem_eur: 27.79 }, { belege: [5] });
  assert.deepEqual([r.liste, r.brief], [[[6.86, 39.65, 32.79]], 6.86]);
});

test('Alter Betrag und der Rest nur als „kassiert“ vermerkt, ohne Beleg → bezahlt', async () => {
  const r = await mahne({ zuzahlung_altsystem_eur: 27.79, zuzahlung_kassiert_am: '2026-10-20' });
  assert.deepEqual([r.liste, r.brief, r.angelegt], [[], 400, 0]);
});

test('Zu viel im alten System gezahlt und zurückerstattet: 39,65 − 69,30 + 29,65 = 0 €', async () => {
  const r = await mahne({ zuzahlung_altsystem_eur: 69.3 }, { belege: [-29.65] });
  assert.deepEqual([r.liste, r.brief, r.angelegt], [[], 400, 0]);
});

test('Verrechnetes Guthaben steckt schon im gespeicherten Betrag → nicht zweimal abziehen', async () => {
  const r = await mahne({ zuzahlung_eur: 29.65 }, { korrekturen: [verrechnet(39.65, 29.65)] });
  assert.deepEqual([r.liste, r.brief], [[[29.65, 29.65, 0]], 29.65]);
  const zweimal = await mahne({ zuzahlung_eur: 24.65 }, { korrekturen: [verrechnet(39.65, 29.65), verrechnet(29.65, 24.65)] });
  assert.deepEqual([zweimal.liste, zweimal.brief], [[[24.65, 24.65, 0]], 24.65]);
});

test('Podologie: Die Abrechnung schreibt den vollen Betrag zurück, das Guthaben von 10 € bleibt gezahlt → 29,65 €', async () => {
  const r = await mahne({ therapie_bereich: 'podo', zuzahlung_eur: 39.65 }, { korrekturen: [verrechnet(39.65, 29.65)] });
  assert.deepEqual([r.liste, r.brief], [[[29.65, 39.65, 10]], 29.65]);
  // Nur 5 von 6 Terminen erbracht: Der neue volle Betrag ist zufällig so hoch wie vorher der Rest.
  const gleich = await mahne({ therapie_bereich: 'podo', zuzahlung_eur: 29.65 }, { korrekturen: [verrechnet(39.65, 29.65)] });
  assert.deepEqual([gleich.liste, gleich.brief], [[[19.65, 29.65, 10]], 19.65]);
});

test('Abgebrochene Verrechnung: Protokoll ohne geänderten Betrag zählt nicht als gezahlt', async () => {
  const r = await mahne({}, { korrekturen: [verrechnet(39.65, 29.65)] });
  assert.deepEqual([r.liste, r.brief], [[[39.65, 39.65, 0]], 39.65]);
  const nachEiner = await mahne({ zuzahlung_eur: 29.65 }, { korrekturen: [verrechnet(39.65, 29.65), verrechnet(29.65, 19.65)] });
  assert.deepEqual([nachEiner.liste, nachEiner.brief], [[[29.65, 29.65, 0]], 29.65]);
  // Abgebrochen, danach geglückt, dann auf 25 € korrigiert: angerechnet sind einmal 10 €, offen 15 €.
  const spaeter = await mahne({ zuzahlung_eur: 25 }, { korrekturen: [verrechnet(39.65, 29.65), verrechnet(39.65, 29.65), { grund_code: 'abbruch', alt_betrag_eur: 29.65, neu_betrag_eur: 25 }] });
  assert.deepEqual([spaeter.liste, spaeter.brief], [[[15, 25, 10]], 15]);
});

test('Nach der Verrechnung von 10 € auf 25,00 € korrigiert: noch 15,00 € offen', async () => {
  const r = await mahne({ zuzahlung_eur: 25 }, { korrekturen: [verrechnet(39.65, 29.65), { grund_code: 'abbruch', alt_betrag_eur: 29.65, neu_betrag_eur: 25 }] });
  assert.deepEqual([r.liste, r.brief], [[[15, 25, 10]], 15]);
});

test('Korrekturen nicht lesbar → Fehler statt einer zu hohen Mahnung', async () => {
  const r = await mahne({}, { korrekturFehler: true });
  assert.deepEqual([r.liste, r.brief, r.angelegt], [500, 500, 0]);
});
