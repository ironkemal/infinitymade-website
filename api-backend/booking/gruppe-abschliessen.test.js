import test from 'node:test';
import assert from 'node:assert/strict';
import { createGruppenabschluss, createGruppenruecknahme, createSitzungsruecknahme } from './sitzung-abschliessen.js';

const GRUPPE = '11111111-1111-4111-8111-111111111111';
const KIND_A = '22222222-2222-4222-8222-222222222222';
const KIND_B = '33333333-3333-4333-8333-333333333333';
const START = '2026-12-29T09:00:00.000Z';

/** @param {any} handler @param {any} body */
async function rufe(handler, body, id = GRUPPE) {
  let status = 200;
  /** @type {any} */
  let payload = null;
  const req = {
    params: { id },
    body,
    auth: { tenantId: 'owner-1', userId: 'user-1' },
    headers: { authorization: 'Bearer tok-1' },
  };
  const res = {
    status(/** @type {number} */ s) { status = s; return this; },
    json(/** @type {any} */ p) { payload = p; return this; },
  };
  await handler(req, res);
  return { status, body: payload };
}

test('gruppe-abschliessen: übergibt Teilnehmerliste an RPC und liefert Ergebnis', async () => {
  /** @type {any} */
  let aufruf = null;
  const handler = createGruppenabschluss({
    clientFuerToken: () => ({
      rpc: async (/** @type {string} */ fn, /** @type {any} */ args) => {
        aufruf = { fn, args };
        return { data: { anwesend: 3, verordnungen: ['rx-1'], abgerechnet_abweichend: 0 }, error: null };
      },
    }),
  });
  const teilnehmer = [
    { booking_id: KIND_A, erschienen: true, notiz: 'Greiftraining; Wirkung: sicherer Griff' },
    { booking_id: KIND_B, erschienen: false, grund: 'Abgesagt' },
  ];
  const r = await rufe(handler, { startzeit: START, teilnehmer });
  assert.equal(r.status, 200);
  assert.equal(r.body.anwesend, 3);
  assert.equal(aufruf.fn, 'gruppe_abschliessen');
  assert.deepEqual(aufruf.args, { p_gruppe_id: GRUPPE, p_startzeit: START, p_teilnehmer: teilnehmer });
});

test('gruppe-abschliessen: NOTIZ_GRUPPENTEXT meldet Handlungsanweisung; Kind-Fehler trägt detail', async () => {
  const h1 = createGruppenabschluss({
    clientFuerToken: () => ({
      rpc: async () => ({ data: null, error: { code: 'PT409', message: 'NOTIZ_GRUPPENTEXT' } }),
    }),
  });
  const r1 = await rufe(h1, { startzeit: START, teilnehmer: [{ booking_id: KIND_A, erschienen: true, notiz: 'gleich' }] });
  assert.equal(r1.status, 409);
  assert.equal(r1.body.code, 'NOTIZ_GRUPPENTEXT');
  assert.match(r1.body.error, /Wirkung/);

  const h2 = createGruppenabschluss({
    clientFuerToken: () => ({
      rpc: async () => ({ data: null, error: { code: 'PT409', message: 'ENTWURF', details: KIND_B } }),
    }),
  });
  const r2 = await rufe(h2, { startzeit: START, teilnehmer: [{ booking_id: KIND_B, erschienen: true }] });
  assert.equal(r2.status, 409);
  assert.equal(r2.body.detail, KIND_B);
  assert.match(r2.body.error, /Entwurf/);
});

test('gruppe-abschliessen & gruppe-zuruecknehmen: fehlende RPC (alte Praxis-Box) liefert 503 UPDATE_NOETIG', async () => {
  for (const code of ['PGRST202', '42883']) {
    const hAbschluss = createGruppenabschluss({
      clientFuerToken: () => ({ rpc: async () => ({ data: null, error: { code, message: 'function not found' } }) }),
    });
    const r1 = await rufe(hAbschluss, { startzeit: START, teilnehmer: [{ booking_id: KIND_A, erschienen: true }] });
    assert.equal(r1.status, 503, code);
    assert.equal(r1.body.code, 'UPDATE_NOETIG');
    assert.match(r1.body.error, /Update/);

    const hZurueck = createGruppenruecknahme({
      clientFuerToken: () => ({ rpc: async () => ({ data: null, error: { code, message: 'function not found' } }) }),
    });
    const r2 = await rufe(hZurueck, { startzeit: START, nurPruefen: true });
    assert.equal(r2.status, 503, code);
    assert.equal(r2.body.code, 'UPDATE_NOETIG');
    assert.match(r2.body.error, /Update/);
  }
});

test('sitzung-zuruecknehmen: GRUPPE_GANZ liefert 409 mit Hinweis auf ganze Gruppe', async () => {
  const h = createSitzungsruecknahme({
    clientFuerToken: () => ({ rpc: async () => ({ data: null, error: { code: 'PT409', message: 'GRUPPE_GANZ' } }) }),
  });
  const r = await rufe(h, { startzeit: START, nurPruefen: true }, KIND_A);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Gruppe/);
});
