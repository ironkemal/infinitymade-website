import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
process.env.SUPABASE_URL = 'http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-unused-key';
const { createAiRouter } = await import('./router.js');
const { lokalesDiktatGrund } = await import('./diktat-lokal.js');
const { createFakeOwnerDecisionStore } = await import('./ki-einwilligung.js');
const { makeUsageAggregateSupplier } = await import('./audit.js');

const id = '22222222-2222-4222-8222-222222222222';
const inhaber = { role: 'owner', userId: id, tenantId: id };
const GEHEIM = 'Frau Musterfrau hat Lasege positiv';

/** @param {number} sekunden */
function wav(sekunden) {
  const b = Buffer.alloc(44 + sekunden * 32000);
  b.write('RIFF', 0, 'latin1'); b.write('WAVE', 8, 'latin1');
  return b;
}

/**
 * @param {{ kutu?: boolean, schalter?: string, gesperrt?: string[], kaputt?: boolean, dienst?: (url: string, init: any) => Promise<Response>, cloudAn?: boolean }} o
 * @param {(h: { url: string, azure: () => number, dienstRufe: any[], zeilen: any[] }) => Promise<void>} fn
 */
async function mit(o, fn) {
  const alt = { a: process.env.SUPABASE_PUBLIC_URL, b: process.env.DIKTAT_LOKAL };
  if (o.kutu === false) delete process.env.SUPABASE_PUBLIC_URL; else process.env.SUPABASE_PUBLIC_URL = 'https://praxis.example';
  if (o.schalter === undefined) process.env.DIKTAT_LOKAL = '1'; else process.env.DIKTAT_LOKAL = o.schalter;
  let azure = 0; /** @type {any[]} */ const dienstRufe = []; /** @type {any[]} */ const zeilen = [];
  const router = createAiRouter({
    store: createFakeOwnerDecisionStore({ defaultEnabled: o.cloudAn === true }),
    configProvider: () => (o.cloudAn ? { mode: 'direkt', valid: true, activationReady: true, mailReady: true, allowFreeText: true, transcribeDeployment: 'x' } : { mode: 'aus', valid: true }),
    authMiddleware: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => { req.auth = inhaber; next(); },
    supabase: /** @type {any} */ ({ from: () => ({ insert: async (/** @type {any} */ z) => { zeilen.push(z); return { error: null }; } }) }),
    aufgabenStore: /** @type {any} */ ({ read: async () => (o.kaputt ? { alleGesperrt: true, gesperrt: [], status: 'KAPUTT' } : { alleGesperrt: false, gesperrt: o.gesperrt || [], status: 'ok' }) }),
    tasks: /** @type {any} */ ({ transkribieren: async () => { azure++; return { text: 'aus der Cloud', _meta: {} }; } }),
    lokalFetch: /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ init) => {
      dienstRufe.push({ url, init });
      return (o.dienst || (async () => Response.json({ text: GEHEIM })))(url, init);
    }),
  });
  const app = express(); app.use('/api/ai', router);
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r));
  const port = /** @type {import('node:net').AddressInfo} */ (server.address()).port;
  try { await fn({ url: `http://127.0.0.1:${port}/api/ai`, azure: () => azure, dienstRufe, zeilen }); } finally {
    server.closeAllConnections(); server.close();
    if (alt.a === undefined) delete process.env.SUPABASE_PUBLIC_URL; else process.env.SUPABASE_PUBLIC_URL = alt.a;
    if (alt.b === undefined) delete process.env.DIKTAT_LOKAL; else process.env.DIKTAT_LOKAL = alt.b;
  }
}
/** @param {string} url @param {Buffer} body @param {string} [typ] */
const sende = (url, body, typ = 'audio/wav') => fetch(`${url}/transkribieren`, { method: 'POST', headers: { 'content-type': typ }, body: new Uint8Array(body) });

test('Box: Text kommt vom festen lokalen Dienst, mit sichtbarer Korrektur — auch bei AI_MODE=aus', async () => {
  await mit({}, async (h) => {
    const r = await sende(h.url, wav(3));
    assert.equal(r.status, 200);
    assert.deepEqual(await r.json(), { success: true, text: 'Frau Musterfrau hat Lasègue positiv', korrekturen: [{ gehoert: 'Lasege', ersetzt: 'Lasègue' }], lokal: true });
    assert.equal(h.dienstRufe[0].url, 'http://diktat:8080/transkribieren');
    assert.equal(h.dienstRufe[0].init.redirect, 'error');
    assert.equal(h.azure(), 0);
    assert.equal(h.zeilen.length, 1);
    assert.equal(h.zeilen[0].model, 'lokal');
    assert.equal(h.zeilen[0].audio_seconds, 3);
    assert.doesNotMatch(JSON.stringify(h.zeilen), /Musterfrau|Las/);
    const cfg = await (await fetch(`${h.url}/_config`)).json();
    assert.equal(cfg.active, false);
    assert.equal(cfg.diktat_lokal, true);
    assert.equal(cfg.diktat_verfuegbar, true);
    assert.match(cfg.aufgaben.find((/** @type {any} */ a) => a.id === 'diktat').label, /Praxis-Server/);
    const stand = await (await fetch(`${h.url}/_healthstate`)).json();
    assert.equal(stand.diktat_lokal, true);
    assert.equal(stand.diktat_lokal_grund, null);
  });
});

test('Box ohne Diktat nennt den Grund: zu wenig Speicher oder nur nicht eingeschaltet; Cloud nennt keinen', async () => {
  await mit({ schalter: '0' }, async (h) => {
    assert.equal(lokalesDiktatGrund(3.8 * 1024 ** 3), 'speicher');
    assert.equal(lokalesDiktatGrund(7.6 * 1024 ** 3), 'aus');
    assert.match((await (await fetch(`${h.url}/_healthstate`)).json()).diktat_lokal_grund, /^(speicher|aus)$/);
  });
  await mit({ schalter: '0', kutu: false }, async () => { assert.equal(lokalesDiktatGrund(3.8 * 1024 ** 3), null); });
});

test('Dienst weg, besetzt oder unsinnig: 503 — Azure wird auch bei aktiver Cloud-KI nie gerufen', async () => {
  const faelle = [
    [async () => { throw new Error('ECONNREFUSED ' + GEHEIM); }, 'DIKTAT_LOKAL_NICHT_BEREIT'],
    [async () => Response.json({ code: 'BESETZT' }, { status: 503 }), 'DIKTAT_LOKAL_BESETZT'],
    [async () => Response.json({ code: 'ERKENNUNG' }, { status: 500 }), 'DIKTAT_LOKAL_NICHT_BEREIT'],
    [async () => new Response('<html>'), 'DIKTAT_LOKAL_NICHT_BEREIT'],
  ];
  for (const [dienst, code] of faelle) {
    await mit({ cloudAn: true, dienst: /** @type {any} */ (dienst) }, async (h) => {
      const r = await sende(h.url, wav(1));
      const t = await r.text();
      assert.equal(r.status, 503);
      assert.equal(JSON.parse(t).code, code);
      assert.doesNotMatch(t + JSON.stringify(h.zeilen), /Musterfrau/);
      assert.equal(h.azure(), 0);
    });
  }
});

test('fremdes Gerät mit dem Namen „diktat“ im Praxisnetz bekommt nichts (S-100)', async () => {
  const { sendeImKutuNetz } = await import('./diktat-lokal.js');
  const netze = () => /** @type {any} */ ({
    lo: [{ address: '127.0.0.1', cidr: '127.0.0.1/8', family: 'IPv4', internal: true }],
    eth0: [{ address: '172.18.0.5', cidr: '172.18.0.5/16', family: 'IPv4', internal: false }],
    eth1: [{ address: '172.19.0.2', cidr: '172.19.0.2/16', family: 'IPv4', internal: false }],
  });
  /** @type {string[]} */ const rufe = [];
  const senden = /** @type {any} */ (async (/** @type {string} */ u) => { rufe.push(u); return Response.json({ text: 'x' }); });
  const gehtAn = (/** @type {string} */ ip) => sendeImKutuNetz('http://diktat:8080/transkribieren', {}, { aufloesen: async () => ip, netze, senden });
  for (const ip of ['192.168.178.40', '10.0.0.7', '8.8.8.8', '127.0.0.1']) await assert.rejects(gehtAn(ip), /DIKTAT_LOKAL_NICHT_BEREIT/);
  assert.deepEqual(rufe, []);
  await gehtAn('172.19.0.3');
  assert.deepEqual(rufe, ['http://172.19.0.3:8080/transkribieren'], 'genau die geprüfte Adresse, kein zweites Auflösen');
});

test('Sperre der Praxis gilt auch lokal und schlägt bei kaputter Datei zu', async () => {
  for (const o of [{ gesperrt: ['diktat'] }, { kaputt: true }]) {
    await mit(o, async (h) => {
      const r = await sende(h.url, wav(1));
      assert.equal((await r.json()).code, 'AI_TASK_GESPERRT');
      assert.equal(h.dienstRufe.length, 0);
      const cfg = await (await fetch(`${h.url}/_config`)).json();
      assert.equal(cfg.diktat_lokal, false);
      assert.equal(cfg.diktat_lokal_eingebaut, true);
    });
  }
});

test('lokal nur WAV und höchstens 3 Minuten, gemessen an den Daten', async () => {
  await mit({}, async (h) => {
    assert.equal((await sende(h.url, wav(1), 'audio/webm')).status, 400);
    assert.equal((await sende(h.url, Buffer.from('x'.repeat(100)))).status, 400);
    assert.equal((await sende(h.url, wav(187))).status, 413);
    assert.equal(h.dienstRufe.length + h.azure(), 0);
  });
});

test('ohne Schalter oder im SaaS bleibt alles beim bisherigen Weg; WAV wird dort abgelehnt', async () => {
  for (const o of [{ schalter: '0' }, { kutu: false }]) {
    await mit({ ...o, cloudAn: true }, async (h) => {
      const r = await sende(h.url, Buffer.from('ton'), 'audio/webm');
      assert.equal((await r.json()).text, 'aus der Cloud');
      assert.equal((await sende(h.url, wav(1))).status, 400);
      assert.equal(h.dienstRufe.length, 0);
      const cfg = await (await fetch(`${h.url}/_config`)).json();
      assert.equal(cfg.diktat_lokal, false);
      assert.equal(cfg.diktat_lokal_eingebaut, false);
    });
  }
});

test('Verbrauchsbericht an die Zentrale enthält kein lokales Diktat', async () => {
  const zeilen = [{ task: 'transkribieren', model: 'lokal', audio_seconds: 60 }, { task: 'transkribieren', model: 'gpt-4o-transcribe', audio_seconds: 5 }];
  /** @type {any} */ const b = { select: () => b, eq: () => b, gte: () => b, lt: () => b, order: () => b, range: async () => ({ data: zeilen, error: null }) };
  const r = await makeUsageAggregateSupplier(/** @type {any} */ ({ from: () => b }), id, { now: Date.UTC(2026, 11, 24, 12) })();
  assert.equal(r.taskTotals.transkribieren.calls, 1);
  assert.equal(r.taskTotals.transkribieren.audio_seconds, 5);
});
