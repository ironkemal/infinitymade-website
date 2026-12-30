import test from 'node:test';
import assert from 'node:assert/strict';
import { createSitzungsabschluss } from '../booking/sitzung-abschliessen.js';
import { ERGO_BLANKO_ABRECHENBAR, ergoSperre } from '../billing/codes/ergo-125a.js';
import { pruefeHeilmittelItems } from './heilmittel-items-pruefen.js';
import { fixture } from './rezept-erfassung.harness.mjs';
import {
  berechneBlankoAmpel,
  pruefeBlankoHeilmittelAuswahl,
  pruefeBlankoLeistungen,
} from './ergo-blanko-behandlung.js';

const TERMIN_ID = '11111111-1111-4111-8111-111111111111';
const TENANT_ID = '22222222-2222-4222-8222-222222222222';
const USER_ID = '33333333-3333-4333-8333-333333333333';
const RX_ID = '44444444-4444-4444-8444-444444444444';
const START = '2026-03-10T09:00:00.000Z';

/**
 * Hilfsfunktion für echte Route-Aufrufe an createSitzungsabschluss.
 * @param {import('express').RequestHandler} handler
 * @param {any} reqPatch
 */
async function rufeAbschlussAuf(handler, reqPatch = {}) {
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

/**
 * Nachgebildeter authentifizierter Supabase-Client für Blanko-Abschluss-Tests.
 * @param {{ rx: any, erledigte?: any[], rpcRes?: any, spalteFehlt?: boolean }} o
 */
function blankoClient({ rx, erledigte = [], rpcRes = { data: [RX_ID], error: null }, spalteFehlt = false }) {
  /** @type {any[]} */
  const rpcAufrufe = [];
  return {
    rpcAufrufe,
    from(/** @type {string} */ table) {
      /** @type {Record<string, any>} */
      const f = {};
      const chain = {
        select(/** @type {string} */ cols) { f.cols = cols; return chain; },
        eq(/** @type {string} */ k, /** @type {any} */ v) { f[k] = v; return chain; },
        neq(/** @type {string} */ k, /** @type {any} */ v) { f[`neq_${k}`] = v; return chain; },
        in(/** @type {string} */ k, /** @type {any} */ v) { f[`in_${k}`] = v; return chain; },
        async maybeSingle() {
          if (table === 'prescriptions') return { data: rx, error: null };
          return { data: null, error: null };
        },
        then(/** @type {any} */ ok, /** @type {any} */ err) {
          if (table === 'prescription_sessions') {
            if (spalteFehlt && String(f.cols || '').includes('leistungen')) {
              return Promise.resolve({ data: null, error: { code: '42703', message: 'column prescription_sessions.leistungen does not exist' } }).then(ok, err);
            }
            if (f.booking_id === TERMIN_ID) {
              return Promise.resolve({ data: [{ id: 'sess-cur', prescription_id: rx.id, booking_id: TERMIN_ID, status: 'planned', prescriptions: rx }], error: null }).then(ok, err);
            }
            if (f.prescription_id === rx.id) {
              return Promise.resolve({ data: erledigte, error: null }).then(ok, err);
            }
          }
          return Promise.resolve({ data: [], error: null }).then(ok, err);
        },
      };
      return chain;
    },
    async rpc(/** @type {string} */ name, /** @type {any} */ args) {
      rpcAufrufe.push({ name, args });
      return typeof rpcRes === 'function' ? rpcRes(name, args) : rpcRes;
    },
  };
}

// ── 1. Heilmittelwahl je Diagnosegruppe (B-04, B-29, B-43, 0208) ─────────────

test('Heilmittelwahl Blanko: SB1 erlaubt MFB/Thermo/Schiene, lehnt PFB/HLT/SPB/§125/TM/54503 ab', () => {
  const ok = pruefeBlankoHeilmittelAuswahl(
    [{ code: '54142' }, { code: '54147' }, { code: '54341' }],
    { diagnosegruppe: 'SB1' },
  );
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.items?.map((i) => i.code), ['54142', '54147', '54341']);
  assert.ok(ok.items?.every((i) => i.einheiten === undefined), 'Blanko speichert keine festen Einheiten');

  for (const code of ['54145', '54144', '54103', '54102', '54162', '54503']) {
    const nein = pruefeBlankoHeilmittelAuswahl([{ code }], { diagnosegruppe: 'SB1' });
    assert.equal(nein.ok, false, `SB1 muss ${code} ablehnen`);
    assert.equal(nein.status, 422);
  }
});

test('Heilmittelwahl Blanko: PS3 und PS4 erlauben PFB/HLT, lehnen MFB/Thermo/Schiene ab', () => {
  for (const dg of ['PS3', 'PS4']) {
    const ok = pruefeBlankoHeilmittelAuswahl([{ code: '54145' }, { code: '54144' }, { code: '54149' }], { diagnosegruppe: dg });
    assert.equal(ok.ok, true, dg);
    for (const code of ['54142', '54341', '54445', '54105']) {
      const nein = pruefeBlankoHeilmittelAuswahl([{ code }], { diagnosegruppe: dg });
      assert.equal(nein.ok, false, `${dg} muss ${code} ablehnen`);
    }
  }
});

test('Heilmittelwahl über echte Route PATCH /api/rezept/:id: gültig gespeichert, unzulässige Position 422, HEILMITTEL_IN_VERWENDUNG 409', async () => {
  const basisRx = {
    id: RX_ID, owner_id: 'synthetic-tenant', therapie_bereich: 'ergo', status: 'confirmed',
    rezeptart: 'kassen', rezept_typ: 'blanko', is_blanko: true, diagnosegruppe: 'SB1',
    heilmittel: 'BLANKOVERORDNUNG', heilmittel_items: [{ code: '54142', bezeichnung: 'MFB Einzel (15 Min)' }],
    updated_at: '2026-03-02T08:00:00Z',
  };
  const body = (/** @type {any} */ items) => ({
    expected_updated_at: basisRx.updated_at,
    parsed: {
      patient: { first_name: 'Test', last_name: 'Muster' },
      arzt: { ausstellungsdatum: '2026-03-02', lanr: '123456601', bsnr: '987654321' },
      rezept: {
        therapiebereich: 'ergo', is_blanko: true, rezept_typ: 'blanko', diagnosegruppe: 'SB1',
        icd10: 'M15.0', heilmittel: 'BLANKOVERORDNUNG', heilmittel_items: items,
      },
    },
  });

  // Zulässige Auswahl für SB1
  const f1 = fixture({ existing: basisRx });
  const r1 = await f1.invoke('patch', body([{ code: '54142' }, { code: '54341' }]));
  assert.equal(r1.statusCode, 200);

  // Unzulässige Auswahl (PFB 54145 auf SB1) → 422 über echte Route
  const f2 = fixture({ existing: basisRx });
  const r2 = await f2.invoke('patch', body([{ code: '54145' }]));
  assert.equal(r2.statusCode, 422);
  assert.match(r2.body.error, /SB1|unzulässig|nicht zulässig/i);

  // HEILMITTEL_IN_VERWENDUNG (Trigger 0208) → 409 mit Klartext
  const f3 = fixture({ existing: basisRx, prescriptionError: { code: 'PT409', message: 'HEILMITTEL_IN_VERWENDUNG' } });
  const r3 = await f3.invoke('patch', body([{ code: '54147' }]));
  assert.equal(r3.statusCode, 409);
  assert.equal(r3.body.code, 'HEILMITTEL_IN_VERWENDUNG');
  assert.match(r3.body.error, /verwendet|verschoben|entfernt/i);
});

// ── 2. Termin abschließen über echten Handler (B-11, B-12, B-19, B-29, Alt-Box) ─

test('Sitzungsabschluss Blanko (echter Handler): Grenzfälle 29/30/180/195 Minuten und Vor-/Nachbereitung', async () => {
  const rx = {
    id: RX_ID, therapie_bereich: 'ergo', is_blanko: true, rezept_typ: 'blanko', diagnosegruppe: 'SB1',
    heilmittel_items: [{ code: '54142' }, { code: '54341' }],
  };

  // 15 Min (1 ZI, < 30 Min) → 422
  const r15 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => blankoClient({ rx }) }), {
    body: { startzeit: START, notiz: '', leistungen: [{ heilmittel_index: 0, intervalle: 1, vor_nachbereitung: true }] },
  });
  assert.equal(r15.status, 422);
  assert.match(r15.body.error, /30 Minuten/);

  // 29 Minuten (nicht ganzzahliges Intervall: 29/15) → 422
  const r29 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => blankoClient({ rx }) }), {
    body: { startzeit: START, notiz: '', leistungen: [{ heilmittel_index: 0, intervalle: 29 / 15, vor_nachbereitung: false }] },
  });
  assert.equal(r29.status, 422);

  // 30 Min (2 ZI) + V/N → 200 und 4-Parameter-RPC
  const c30 = blankoClient({ rx });
  const r30 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => c30 }), {
    body: { startzeit: START, notiz: '', leistungen: [{ heilmittel_index: 0, intervalle: 2, vor_nachbereitung: true }] },
  });
  assert.equal(r30.status, 200);
  assert.deepEqual(c30.rpcAufrufe[0].args.p_leistungen, [{ heilmittel_index: 0, intervalle: 2, vor_nachbereitung: true }]);

  // 180 Min (12 ZI) + Thermo (0 ZI, B-29) → 200
  const c180 = blankoClient({ rx });
  const r180 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => c180 }), {
    body: {
      startzeit: START, notiz: '',
      leistungen: [
        { heilmittel_index: 0, intervalle: 12, vor_nachbereitung: true },
        { heilmittel_index: 1, intervalle: 0, vor_nachbereitung: false },
      ],
    },
  });
  assert.equal(r180.status, 200);

  // 195 Min (13 ZI, > 180 Min) → 422
  const r195 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => blankoClient({ rx }) }), {
    body: { startzeit: START, notiz: '', leistungen: [{ heilmittel_index: 0, intervalle: 13, vor_nachbereitung: false }] },
  });
  assert.equal(r195.status, 422);
  assert.match(r195.body.error, /180 Minuten/);

  // Thermo mit intervalle > 0 (verletzt B-29) → 422
  const rThermo = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => blankoClient({ rx }) }), {
    body: {
      startzeit: START, notiz: '',
      leistungen: [
        { heilmittel_index: 0, intervalle: 2, vor_nachbereitung: false },
        { heilmittel_index: 1, intervalle: 1, vor_nachbereitung: false },
      ],
    },
  });
  assert.equal(rThermo.status, 422);
});

test('B-19 Beratung im häuslichen/sozialen Umfeld (echter Handler): 2 Termine erlaubt, 3. Termin mit 422 abgelehnt', async () => {
  const rx = {
    id: RX_ID, therapie_bereich: 'ergo', is_blanko: true, rezept_typ: 'blanko', diagnosegruppe: 'SB1',
    heilmittel_items: [{ code: '54142' }, { code: '54147' }],
  };
  const beratung = [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: true }];

  // 1 vorheriger Beratungstermin → 2. erlaubt (200)
  const c2 = blankoClient({
    rx,
    erledigte: [{ id: 's1', booking_id: 'b-alt-1', status: 'done', leistungen: [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: true }] }],
  });
  const r2 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => c2 }), {
    body: { startzeit: START, notiz: '', leistungen: beratung },
  });
  assert.equal(r2.status, 200);

  // 2 vorherige Beratungstermine → 3. abgelehnt (422), RPC wird nicht aufgerufen
  const c3 = blankoClient({
    rx,
    erledigte: [
      { id: 's1', booking_id: 'b-alt-1', status: 'done', leistungen: [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: true }] },
      { id: 's2', booking_id: 'b-alt-2', status: 'done', leistungen: [{ heilmittel_index: 1, intervalle: 4, vor_nachbereitung: false }] },
    ],
  });
  const r3 = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => c3 }), {
    body: { startzeit: START, notiz: '', leistungen: beratung },
  });
  assert.equal(r3.status, 422);
  assert.match(r3.body.error, /zwei Termine|höchstens.*zwei/i);
  assert.equal(c3.rpcAufrufe.length, 0);
});

test('Alte Praxis-Box ohne Spalte leistungen oder 4. Parameter: Klartext-Hinweis auf Update', async () => {
  const rx = {
    id: RX_ID, therapie_bereich: 'ergo', is_blanko: true, rezept_typ: 'blanko', diagnosegruppe: 'SB1',
    heilmittel_items: [{ code: '54142' }],
  };
  const body = { startzeit: START, notiz: '', leistungen: [{ heilmittel_index: 0, intervalle: 2, vor_nachbereitung: true }] };

  const rSpalte = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => blankoClient({ rx, spalteFehlt: true }) }), { body });
  assert.equal(rSpalte.status, 409);
  assert.equal(rSpalte.body.code, 'UPDATE_NOETIG');
  assert.match(rSpalte.body.error, /Update/i);

  const rParam = await rufeAbschlussAuf(createSitzungsabschluss({
    clientFuerToken: () => blankoClient({ rx, rpcRes: { data: null, error: { code: 'PGRST202', message: 'Could not find the function public.sitzung_abschliessen' } } }),
  }), { body });
  assert.equal(rParam.status, 409);
  assert.equal(rParam.body.code, 'UPDATE_NOETIG');
  assert.match(rParam.body.error, /Update/i);
});

// ── 3. Ampel-Grenzen (B-13 bis B-18, G-47, G-48) ─────────────────────────────

test('Ampel SB1 (128/129, 176/177), PS3/PS4 (176/177, 200/201), LHB/BVB ausgenommen', () => {
  const mitZi = (/** @type {number} */ zi) => [{ status: 'done', leistungen: [{ heilmittel_index: 0, intervalle: zi, vor_nachbereitung: false }] }];

  assert.equal(berechneBlankoAmpel({ diagnosegruppe: 'SB1', sitzungen: mitZi(128) }).phase, 'gruen');
  const sb1Gelb = berechneBlankoAmpel({ diagnosegruppe: 'SB1', sitzungen: mitZi(129) });
  assert.equal(sb1Gelb.phase, 'gelb');
  assert.match(sb1Gelb.hinweis, /Krankenkasse.*informier/i);
  assert.equal(berechneBlankoAmpel({ diagnosegruppe: 'SB1', sitzungen: mitZi(176) }).phase, 'gelb');
  const sb1Rot = berechneBlankoAmpel({ diagnosegruppe: 'SB1', sitzungen: mitZi(177) });
  assert.equal(sb1Rot.phase, 'rot');
  assert.equal(sb1Rot.roteZi, 1);
  assert.match(sb1Rot.hinweis, /9\s*%/);
  assert.doesNotMatch(sb1Rot.hinweis, /€|EUR/);

  for (const dg of ['PS3', 'PS4']) {
    assert.equal(berechneBlankoAmpel({ diagnosegruppe: dg, sitzungen: mitZi(176) }).phase, 'gruen');
    assert.equal(berechneBlankoAmpel({ diagnosegruppe: dg, sitzungen: mitZi(177) }).phase, 'gelb');
    assert.equal(berechneBlankoAmpel({ diagnosegruppe: dg, sitzungen: mitZi(200) }).phase, 'gelb');
    const rot = berechneBlankoAmpel({ diagnosegruppe: dg, sitzungen: mitZi(201) });
    assert.equal(rot.phase, 'rot');
    assert.equal(rot.roteZi, 1);
  }

  // V/N zählt mit (BA1 Z.250-258)
  const mitVn = berechneBlankoAmpel({
    diagnosegruppe: 'SB1',
    sitzungen: [
      { status: 'done', leistungen: [{ heilmittel_index: 0, intervalle: 128, vor_nachbereitung: true }] },
    ],
  });
  assert.equal(mitVn.zi, 129);
  assert.equal(mitVn.phase, 'gelb');

  // LHB/BVB: Ampel gilt nicht (B-16)
  const lhb = berechneBlankoAmpel({ diagnosegruppe: 'PS4', isLhbBvb: true, sitzungen: mitZi(250) });
  assert.equal(lhb.gilt, false);
  assert.equal(lhb.phase, null);
});

// ── 4. Regression & Abrechnungssperre ────────────────────────────────────────

test('Abrechnungssperre für Ergo-Blanko bleibt geschlossen (E9c öffnet erst)', () => {
  assert.equal(ERGO_BLANKO_ABRECHENBAR, false);
  assert.equal(ergoSperre({ position: null, blanko: true, zweck: 'abrechnung' })?.code, 'ERGO_BLANKO_NICHT_ABRECHENBAR');
});

test('Regression: Physio, Podologie, Logo und Ergo § 125 bleiben bei pruefeHeilmittelItems unverändert', () => {
  assert.equal(pruefeHeilmittelItems([{ code: 'X0501', einheiten: 6 }], { therapie_bereich: 'physio' }).ok, true);
  assert.equal(pruefeHeilmittelItems([{ code: '54102', einheiten: 10 }], { therapie_bereich: 'ergo', is_blanko: false }).ok, true);
  assert.equal(pruefeHeilmittelItems([{ code: '33103', einheiten: 10 }], { therapie_bereich: 'stimme' }).ok, true);
  assert.equal(pruefeHeilmittelItems(['78902'], { therapie_bereich: 'podo' }).ok, true);
});

test('Abschluss ohne Leistungen: bei Ergo-Blanko 422, bei § 125 und Physio wie bisher, alte Box nicht blockiert', async () => {
  const lauf = async (/** @type {any} */ rx, spalteFehlt = false) => {
    const c = blankoClient({ rx: { id: RX_ID, diagnosegruppe: 'SB1', ...rx }, spalteFehlt });
    const r = await rufeAbschlussAuf(createSitzungsabschluss({ clientFuerToken: () => c }), { body: { startzeit: START, notiz: '' } });
    return [r.status, c.rpcAufrufe.length];
  };
  assert.deepEqual(await lauf({ therapie_bereich: 'ergo', is_blanko: true }), [422, 0]);
  assert.deepEqual(await lauf({ therapie_bereich: 'ergo', rezept_typ: 'blanko' }), [422, 0]);
  assert.deepEqual(await lauf({ therapie_bereich: 'ergo', is_blanko: false }), [200, 1]);
  assert.deepEqual(await lauf({ therapie_bereich: 'physio', is_blanko: true }), [200, 1]);
  assert.deepEqual(await lauf({ therapie_bereich: 'ergo', is_blanko: true }, true), [200, 1]);
});

test('180 Minuten je Tag über zwei Termine: 120 + 60 geht, 120 + 75 nicht, ein anderer Tag zählt nicht', async () => {
  const rx = { id: RX_ID, therapie_bereich: 'ergo', is_blanko: true, diagnosegruppe: 'SB1', heilmittel_items: [{ code: '54142' }] };
  const frueher = (/** @type {string} */ done_at) => [{ id: 's1', booking_id: 'b-alt', status: 'done', done_at, leistungen: [{ heilmittel_index: 0, intervalle: 8, vor_nachbereitung: true }] }];
  const lauf = async (/** @type {string} */ done_at, /** @type {number} */ intervalle) => (await rufeAbschlussAuf(
    createSitzungsabschluss({ clientFuerToken: () => blankoClient({ rx, erledigte: frueher(done_at) }) }),
    { body: { startzeit: START, notiz: '', leistungen: [{ heilmittel_index: 0, intervalle, vor_nachbereitung: false }] } })).status;
  const vortag = new Date(Date.parse(START) - 86400_000).toISOString();
  assert.deepEqual([await lauf(START, 4), await lauf(START, 5), await lauf(vortag, 5)], [200, 422, 200]);
});
