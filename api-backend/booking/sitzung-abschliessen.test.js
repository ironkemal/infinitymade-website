import test from 'node:test';
import assert from 'node:assert/strict';
import { createSitzungsabschluss, createSitzungsruecknahme } from './sitzung-abschliessen.js';

const TERMIN_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const RX_ID = '44444444-4444-4444-8444-444444444444';
const START = '2026-11-19T09:00:00.000Z';

/**
 * @param {import('express').RequestHandler} handler
 * @param {any} reqPatch
 */
async function rufeAuf(handler, reqPatch = {}) {
  let statusCode = 200;
  /** @type {any} */
  let jsonBody = null;
  const req = /** @type {any} */ ({
    params: { id: TERMIN_ID },
    body: { startzeit: START, notiz: '' },
    auth: { tenantId: TENANT_ID, userId: USER_ID },
    headers: { authorization: 'Bearer test-jwt' },
    ...reqPatch,
  });
  const res = /** @type {any} */ ({
    status(/** @type {number} */ code) { statusCode = code; return res; },
    json(/** @type {any} */ body) { jsonBody = body; return res; },
  });
  await handler(req, res, () => {});
  return { status: statusCode, body: jsonBody };
}

test('lehnt ungültige Eingaben und fehlende Anmeldung mit 400/401 ab', async () => {
  const handler = createSitzungsabschluss({ clientFuerToken: () => { throw new Error('darf nicht laufen'); } });

  const r1 = await rufeAuf(handler, { params: { id: 'keine-uuid' } });
  assert.equal(r1.status, 400);

  const r2 = await rufeAuf(handler, { body: { startzeit: 'kein-datum' } });
  assert.equal(r2.status, 400);

  const r3 = await rufeAuf(handler, { body: { startzeit: START, notiz: 123 } });
  assert.equal(r3.status, 400);

  const r4 = await rufeAuf(handler, { headers: {} });
  assert.equal(r4.status, 401);
});

test('Chrome1911 sendet nur Termin, Startzeit und Notiz mit authentifiziertem Client', async () => {
  const handler = createSitzungsabschluss({ clientFuerToken: token => {
    assert.equal(token, 'test-jwt');
    return { async rpc(/** @type {string} */ name, /** @type {object} */ args) {
      assert.equal(name, 'sitzung_abschliessen');
      assert.deepEqual(args, { p_booking_id: TERMIN_ID, p_startzeit: START, p_notiz: null });
      return { data: [RX_ID], error: null };
    } };
  } });
  assert.deepEqual(await rufeAuf(handler), { status: 200, body: { prescriptionIds: [RX_ID] } });
});

test('Chrome1911 übersetzt fachliche RPC-Ablehnungen und gibt interne Fehler neutral zurück', async () => {
  for (const [code,message,status,text] of [
    ['PT401','ANMELDUNG',401,'anmelden'], ['PT404','TERMIN_FEHLT',404,'nicht gefunden'],
    ['PT409','KEINE_SITZUNG',409,'offene Einheit'], ['PT409','ZUKUNFT',409,'Zukunft'],
    ['PT409','ENTWURF',409,'Entwurf'], ['PT409','PODO',409,'Podologie'], ['PT409','GRUPPE',409,'Gruppe'],
    ['PT409','STATUS',409,'Status'], ['PT409','FAHRT',409,'Fahrt'], ['PT409','VERORDNUNG_FEHLT',409,'Verordnung'],
    ['PT409','TERMIN_GEAENDERT',409,'geändert'], ['XX000','interne Diagnose',503,'nicht bestätigt'],
  ]) {
    const handler = createSitzungsabschluss({ clientFuerToken: () => ({ rpc: async () => ({error: {code,message}}) }) });
    const r = await rufeAuf(handler);
    assert.equal(r.status, status);
    assert.ok(r.body.error.includes(text));
  }
});

for (const [name, code, message, status, error] of /** @type {const} */ ([
  ['Fall 10: NOTIZ_NICHT_SPEICHERBAR (PT409) kommt als 409 mit wörtlicher Meldung', 'PT409', 'NOTIZ_NICHT_SPEICHERBAR', 409,
    'Ihr Text wurde nicht gespeichert, zum Beispiel weil das Recht ‚Notizen‘ fehlt. Bitte sichern Sie ihn oder wenden Sie sich an die Praxisleitung.'],
  ['Fall 18: PRAXIS_NUR_LESEN (P0001 aus 0189) kommt als 403 mit wörtlicher Meldung', 'P0001', 'PRAXIS_NUR_LESEN', 403,
    'Die Praxis ist auf „Nur Lesen“ gestellt. Es wurde nichts gespeichert.'],
])) test(name, async () => {
  const r = await rufeAuf(createSitzungsabschluss({ clientFuerToken: () => ({ rpc: async () => ({ error: { code, message } }) }) }));
  assert.deepEqual([r.status, r.body.error], [status, error]);
});

const RUECK = { zurueckgenommen: true, selber_tag: true, kassiert_eur: 0, notiz_bleibt: false, verordnungen: [] };

test('#419 Rücknahme: ungültige Angaben und fehlende Anmeldung erreichen die Datenbank nicht', async () => {
  const handler = createSitzungsruecknahme({ clientFuerToken: () => { throw new Error('darf nicht laufen'); } });
  assert.equal((await rufeAuf(handler, { params: { id: 'x' } })).status, 400);
  assert.equal((await rufeAuf(handler, { body: { startzeit: 'x' } })).status, 400);
  assert.equal((await rufeAuf(handler, { body: { startzeit: START, grund: 1 } })).status, 400);
  assert.equal((await rufeAuf(handler, { body: { startzeit: START, nurPruefen: 'ja' } })).status, 400);
  assert.equal((await rufeAuf(handler, { headers: {} })).status, 401);
});

test('#419 Rücknahme: ruft die Datenbank mit dem Nutzer-JWT, Prüfen und Schreiben getrennt', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const handler = createSitzungsruecknahme({ clientFuerToken: token => ({ async rpc(/** @type {string} */ name, /** @type {any} */ args) {
    aufrufe.push([token, name, args]);
    return { data: { ...RUECK, zurueckgenommen: !args.p_nur_pruefen }, error: null };
  } }) });
  assert.equal((await rufeAuf(handler, { body: { startzeit: START, nurPruefen: true } })).body.zurueckgenommen, false);
  assert.equal((await rufeAuf(handler, { body: { startzeit: START, grund: 'Fehlklick' } })).body.zurueckgenommen, true);
  assert.deepEqual(aufrufe, [
    ['test-jwt', 'sitzung_zuruecknehmen', { p_booking_id: TERMIN_ID, p_startzeit: START, p_grund: null, p_nur_pruefen: true }],
    ['test-jwt', 'sitzung_zuruecknehmen', { p_booking_id: TERMIN_ID, p_startzeit: START, p_grund: 'Fehlklick', p_nur_pruefen: false }],
  ]);
});

test('#419 Rücknahme: übersetzt Sperren und Konflikte, interne Fehler bleiben neutral', async () => {
  for (const [code, message, status, text] of /** @type {Array<[string, string, number, string]>} */ ([
    ['PT403', 'NUR_INHABER', 403, 'Praxisleitung'], ['PT409', 'RECHNUNG', 409, 'Rechnung stornieren'],
    ['PT409', 'ABGERECHNET', 409, 'abgerechnet'], ['PT409', 'EXTERN', 409, 'Markierung'], ['PT409', 'GRUND', 400, 'Grund'],
    ['55000', 'PHYSIO_CLAIMED_SESSION_FROZEN', 409, 'abgerechnet'], ['PT409', 'PHYSIO_SOURCE_OWNER_BUSY', 409, 'Sekunden'],
    ['23P01', 'conflicting key value violates exclusion constraint', 409, 'belegt'], ['42501', 'STANDORT_ARCHIVIERT', 409, 'archiviert'],
    ['P0001', 'PRAXIS_NUR_LESEN', 403, 'Nur Lesen'], ['PGRST202', 'interne Diagnose', 503, 'nicht bestätigt'],
  ])) {
    const handler = createSitzungsruecknahme({ clientFuerToken: () => ({ rpc: async () => ({ error: { code, message } }) }) });
    const r = await rufeAuf(handler);
    assert.equal(r.status, status, message);
    assert.ok(r.body.error.includes(text), message);
    assert.ok(!r.body.error.includes('interne Diagnose'));
  }
});

test('#419 Rücknahme: unklare Antwort gilt nicht als Erfolg', async () => {
  for (const data of [null, {}, { ...RUECK, zurueckgenommen: false }]) {
    const handler = createSitzungsruecknahme({ clientFuerToken: () => ({ rpc: async () => ({ data, error: null }) }) });
    assert.equal((await rufeAuf(handler)).status, 503);
  }
});
