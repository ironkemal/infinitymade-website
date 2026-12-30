// E12 Gegenproben: Rechte (Notizen / Mandantengrenze) und Geld (59702 / 59741) am Server.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';

const { createDokumentMailRouter } = await import('./dokument-mail.js');
const { hatModulRecht } = await import('../lib/modulrecht.js');
const { mapPrescriptionToDtaShape } = await import('../billing/api/abrechnung.routes.js');
const { preflight } = await import('../billing/dta/preflight.js');
const { buildDtaFile } = await import('../billing/dta/builder.js');
const { haengeBerichtVersandAn } = await import('../lib/ergo-bericht.js');

const RX = '11111111-2222-3333-4444-555555555555';
const BERICHT_ID = '22222222-2222-3333-4444-555555555555';

function ergoRouterFixture({
  rxOwner = 'owner-1',
  rxBusiness = 'biz-1',
  rxBereich = 'ergo',
  rxBlanko = false,
  berichtOwner = 'owner-1',
  berichtBusiness = 'biz-1',
  berichtSnapshot = { v: 2, art: 'ergo', praxis: { name: 'Ergo Praxis' }, patient: { name: 'Erika Muster' }, verordnung: { bereich: 'ergo' }, behandlungen: [], befund_ziele: null, angaben: { fortsetzung_noetig: false, prognose: '', aenderungsvorschlaege: '' } },
  rechteRpc = async () => ({ data: [{ module: 'notes', has_access: true }], error: null }),
} = {}) {
  /** @type {any[]} */ const inserts = [];
  /** @type {string[]} */ const geleseneTabellen = [];
  const supabase = {
    from(/** @type {string} */ t) {
      geleseneTabellen.push(t);
      /** @type {Record<string, any>} */ const eqs = {};
      /** @type {any} */ let ins = null;
      /** @type {any} */
      const b = {
        select: () => b,
        eq: (/** @type {string} */ col, /** @type {any} */ val) => { eqs[col] = val; return b; },
        is: () => b,
        in: () => b,
        order: () => b,
        insert: (/** @type {any} */ row) => { ins = row; inserts.push({ table: t, row }); return b; },
        update: () => b,
        single: async () => (ins ? { data: { id: BERICHT_ID }, error: null } : { data: null, error: null }),
        maybeSingle: async () => {
          if (t === 'prescriptions') {
            return {
              data: {
                id: RX, owner_id: rxOwner, business_id: rxBusiness, patient_id: 'lead-1', arzt_id: 'arzt-1',
                patient_name: 'Erika Muster', therapie_bereich: rxBereich, ausstellungsdatum: '2026-10-01',
                diagnosegruppe: 'SB1', icd10: 'S52.50', heilmittel: 'MFB Einzel', heilmittel_position: '54102',
                anzahl_einheiten: 10, frequenz: '2x woechentlich', bericht_angefordert: true, is_blanko: rxBlanko,
              },
              error: null,
            };
          }
          if (t === 'therapieberichte') {
            if (eqs.owner_id && eqs.owner_id !== berichtOwner) return { data: null, error: null };
            return {
              data: {
                id: BERICHT_ID, owner_id: berichtOwner, business_id: berichtBusiness,
                inhalt_snapshot: berichtSnapshot, art: 'zwischenbericht', verlauf: 'Gut',
                empfehlung: null, empfehlung_code: null, versendet_am: '2026-11-20T10:00:00Z',
              },
              error: null,
            };
          }
          if (t === 'profiles') return { data: { id: rxOwner, business_name: 'Ergo Praxis', sector: 'ergotherapie' }, error: null };
          if (t === 'leads') return { data: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1965-03-14' }, error: null };
          if (t === 'aerzte') return { data: { arzt_name: 'Dr. Test', email: 'arzt@example.invalid' }, error: null };
          return { data: null, error: null };
        },
        then: (/** @type {any} */ res, /** @type {any} */ rej) => {
          if (t === 'physio_befunde') {
            return Promise.resolve({
              data: [{ id: 'bef-1', prescription_id: RX, fachbereich: 'ergo', befundart: 'erst', befund_datum: '2026-10-05', ist_aktuell: true, daten: { bericht: { ziele: [{ text: 'Ziel A', erreicht: 'teilweise' }] } } }],
              error: null,
            }).then(res, rej);
          }
          if (t === 'prescription_sessions') {
            return Promise.resolve({
              data: [{ id: 's1', prescription_id: RX, status: 'done', done_at: '2026-10-05T09:00:00Z' }],
              error: null,
            }).then(res, rej);
          }
          return Promise.resolve({ data: [], error: null }).then(res, rej);
        },
      };
      return b;
    },
  };

  const router = createDokumentMailRouter({ supabase, rechteRpc });
  const call = async (/** @type {'post'|'get'} */ method, /** @type {string} */ pfad, { auth, headers = {}, body = {}, params = {} }) => {
    const layer = (/** @type {any} */ (router)).stack.find((/** @type {any} */ l) => l.route?.path === pfad && l.route?.methods?.[method]);
    assert.ok(layer, `Route ${method.toUpperCase()} ${pfad} nicht gefunden`);
    const handler = layer.route.stack.at(-1).handle;
    const res = { code: 200, body: /** @type {any} */ (null), status(/** @type {number} */ c) { this.code = c; return this; }, json(/** @type {any} */ b) { this.body = b; return this; } };
    await handler({ auth, headers, body, params }, res);
    return res;
  };
  return { call, inserts, geleseneTabellen };
}

test('Recht Notizen (notes): hatModulRecht fail-closed fuer Mitarbeiter, Inhaber direkt erlaubt', async () => {
  const owner = { userId: 'o1', role: 'owner' };
  const emp = { userId: 'e1', role: 'employee' };
  assert.equal(await hatModulRecht({ modul: 'notes', auth: owner, ownerId: 'o1', businessIds: ['b1'], token: null }), true);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: ['b1'], token: 'tok', rpc: async () => ({ data: [{ module: 'notes', has_access: true }], error: null }) }), true);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: ['b1'], token: 'tok', rpc: async () => ({ data: [{ module: 'notes', has_access: false }], error: null }) }), false);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: ['b1'], token: 'tok', rpc: async () => ({ data: [{ module: 'abrechnung', has_access: true }], error: null }) }), false);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: ['b1'], token: null }), false);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: [], token: 'tok' }), false);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: ['b1'], token: 'tok', rpc: async () => ({ data: null, error: { code: 'err' } }) }), false);
  assert.equal(await hatModulRecht({ modul: 'notes', auth: emp, ownerId: 'o1', businessIds: ['b1'], token: 'tok', rpc: async () => { throw new Error('boom'); } }), false);
});

test('POST /dokument/therapiebericht (Ergo): Recht notes, fremde Praxis 404, keine messreihen, v:2 art:ergo gespeichert', async () => {
  // 1. Fremde Praxis -> 404
  const fremd = ergoRouterFixture({ rxOwner: 'owner-1' });
  const rFremd = await fremd.call('post', '/dokument/therapiebericht', {
    auth: { tenantId: 'owner-fremd', userId: 'owner-fremd', role: 'owner' },
    body: { aktion: 'druck', prescription_id: RX, vorlage: 'ergo', verlauf: 'Test' },
  });
  assert.equal(rFremd.code, 404);
  assert.equal(fremd.inserts.length, 0);

  // 2. Mitarbeiter OHNE Recht notes -> 403 (auch wenn vorlage weggelassen wird!)
  const ohneRecht = ergoRouterFixture({
    rechteRpc: async () => ({ data: [{ module: 'notes', has_access: false }, { module: 'calendar', has_access: true }], error: null }),
  });
  const r403a = await ohneRecht.call('post', '/dokument/therapiebericht', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    body: { aktion: 'druck', prescription_id: RX, vorlage: 'ergo', verlauf: 'Test' },
  });
  assert.equal(r403a.code, 403);
  assert.equal(r403a.body.code, 'KEINE_BERECHTIGUNG');
  assert.equal(ohneRecht.inserts.length, 0);

  const r403Bypass = await ohneRecht.call('post', '/dokument/therapiebericht', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    body: { aktion: 'vorschau', prescription_id: RX, verlauf: 'Bypass-Versuch' },
  });
  assert.equal(r403Bypass.code, 403);

  // 3. Mitarbeiter MIT Recht notes -> 200, v:2 art:ergo gespeichert, messreihen NIE gelesen
  const mitRecht = ergoRouterFixture({
    rechteRpc: async () => ({ data: [{ module: 'notes', has_access: true }], error: null }),
  });
  const rOk = await mitRecht.call('post', '/dokument/therapiebericht', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    body: {
      aktion: 'druck', prescription_id: RX, vorlage: 'ergo', verlauf: 'Fortschritt gut',
      angaben: { fortsetzung_noetig: false, prognose: 'Darf nicht gespeichert werden' },
    },
  });
  assert.equal(rOk.code, 200);
  assert.equal(mitRecht.inserts.length, 1);
  assert.equal(mitRecht.inserts[0].row.inhalt_snapshot.v, 2);
  assert.equal(mitRecht.inserts[0].row.inhalt_snapshot.art, 'ergo');
  assert.equal(mitRecht.inserts[0].row.inhalt_snapshot.angaben.prognose, '');
  assert.ok(!mitRecht.geleseneTabellen.includes('messreihen'), 'Ergo-Bericht darf messreihen nicht lesen');
});

test('GET /dokument/therapiebericht/:id/pdf: Recht notes beim erneuten Abruf, fremde Praxis 404', async () => {
  // 1. Fremde Praxis -> 404
  const fremd = ergoRouterFixture({ berichtOwner: 'owner-1' });
  const rFremd = await fremd.call('get', '/dokument/therapiebericht/:id/pdf', {
    auth: { tenantId: 'owner-fremd', userId: 'owner-fremd', role: 'owner' },
    params: { id: BERICHT_ID },
  });
  assert.equal(rFremd.code, 404);

  // 2. Mitarbeiter ohne notes -> 403
  const ohne = ergoRouterFixture({
    rechteRpc: async () => ({ data: [{ module: 'notes', has_access: false }], error: null }),
  });
  const r403 = await ohne.call('get', '/dokument/therapiebericht/:id/pdf', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    params: { id: BERICHT_ID },
  });
  assert.equal(r403.code, 403);
  assert.equal(r403.body.code, 'KEINE_BERECHTIGUNG');

  // 3. Mitarbeiter mit notes -> 200 + PDF
  const mit = ergoRouterFixture({
    rechteRpc: async () => ({ data: [{ module: 'notes', has_access: true }], error: null }),
  });
  const rOk = await mit.call('get', '/dokument/therapiebericht/:id/pdf', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    params: { id: BERICHT_ID },
  });
  assert.equal(rOk.code, 200);
  assert.ok(rOk.body.pdf_base64?.length > 100);
});

test('Geld (Punkt 3): mapPrescriptionToDtaShape + preflight + buildDtaFile mit 59702 nur bei Server-Nachweis, Zuzahlung 0', () => {
  const rxBase = {
    id: RX,
    therapie_bereich: 'ergo',
    ausstellungsdatum: '2026-10-01',
    diagnosegruppe: 'SB1',
    icd10: 'S52.50',
    heilmittel: 'MFB Einzel',
    heilmittel_position: '54102',
    anzahl_einheiten: 10,
    frequenz: '1x wöchentlich',
    leitsymptomatik: 'a',
    kostentraeger_ik: '101575519',
    krankenkasse_ik: '101575519',
    zuzahlung_befreit: false,
    hausbesuch: false,
    is_blanko: false,
    entlassmanagement: false,
    befreiungen: [],
    bericht_angefordert: true,
    bericht_status: 'erledigt',
    prescription_sessions: [
      { id: 's1', session_number: 1, status: 'done', done_at: '2026-10-05T09:00:00Z', bookings: { hausbesuch: false } },
      { id: 's2', session_number: 2, status: 'done', done_at: '2026-10-12T09:00:00Z', bookings: { hausbesuch: false } },
    ],
  };
  const lead = { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1965-03-14', versichertennummer: 'A000500015', versichertenstatus: '10000' };
  const doctor = { lanr: '123456601', bsnr: '987654321' };

  // 1. Mit Server-versendet_am (25 Tage nach letztem Termin!) -> 59702 einmal, Zuzahlung 0, Preflight ohne S:01010!
  const mit = mapPrescriptionToDtaShape(rxBase, lead, doctor, null, 'ergotherapie', { berichtVersendetAm: '2026-11-06T12:00:00Z' });
  const berichtZeilen = mit.sessions.filter((s) => s.positionsnummer === '59702');
  assert.equal(berichtZeilen.length, 1);
  assert.equal(berichtZeilen[0].einzelbetrag, 1.25);
  assert.equal(berichtZeilen[0].zuzahlungProPos, 0);
  assert.equal(berichtZeilen[0].position_frei, true);
  assert.equal(berichtZeilen[0].datumLeistung, '2026-11-06');

  const pf = preflight({
    absender: { ik: '801234561', name: 'Ergo Praxis' },
    empfaenger: { ik: '101575519', name: 'Kasse' },
    rechnung: { sammelRechnungsnummer: 'RE1', datennummer: 1, datum: new Date('2026-11-10') },
    prescriptions: [mit],
  });
  assert.equal(pf.errors.filter((e) => e.code === 'S:01010').length, 0, '59702 darf keine 14-Tage-Pause ausloesen');

  const dta = buildDtaFile({
    absender: { ik: '801234561', name: 'Ergo Praxis' },
    empfaenger: { ik: '101575519', name: 'Kasse' },
    rechnung: { sammelRechnungsnummer: 'RE1', einzelRechnungsnummer: '0', datennummer: 1, datum: new Date('2026-11-10') },
    prescriptions: [mit],
    kind: 'test',
    vkz: '01',
    transfernummer: 1,
  });
  assert.ok(String(dta.content || '').includes('59702'));

  // 2. Ohne Server-versendet_am (auch wenn bericht_status 'erledigt' ist!) -> KEIN 59702
  const ohneVersand = mapPrescriptionToDtaShape(rxBase, lead, doctor, null, 'ergotherapie', {});
  assert.equal(ohneVersand.sessions.filter((s) => s.positionsnummer === '59702').length, 0);

  // 3. Ohne bericht_angefordert (auch wenn Server versendet_am hat!) -> KEIN 59702
  const ohneKreuz = mapPrescriptionToDtaShape({ ...rxBase, bericht_angefordert: false }, lead, doctor, null, 'ergotherapie', { berichtVersendetAm: '2026-11-06T12:00:00Z' });
  assert.equal(ohneKreuz.sessions.filter((s) => s.positionsnummer === '59702').length, 0);

  // 4. 0 erbrachte Sitzungen + versendeter Bericht -> 422 KEINE_ERBRACHTEN_SITZUNGEN (nie 59702 allein)
  assert.throws(
    () => mapPrescriptionToDtaShape({ ...rxBase, prescription_sessions: [] }, lead, doctor, null, 'ergotherapie', { berichtVersendetAm: '2026-11-06T12:00:00Z' }),
    (/** @type {any} */ e) => e?.code === 'KEINE_ERBRACHTEN_SITZUNGEN',
  );

  // 5. Betrags-Gegenprobe: Brutto steigt um genau 1,25 €, Zuzahlung bleibt exakt gleich (0 € auf 59702)
  const dtaOhne = buildDtaFile({
    absender: { ik: '801234561', name: 'Ergo Praxis' },
    empfaenger: { ik: '101575519', name: 'Kasse' },
    rechnung: { sammelRechnungsnummer: 'RE1', einzelRechnungsnummer: '0', datennummer: 1, datum: new Date('2026-11-10') },
    prescriptions: [ohneVersand],
    kind: 'test',
    vkz: '01',
    transfernummer: 1,
  });
  assert.equal(Math.round((dta.totals.brutto - dtaOhne.totals.brutto) * 100), 125, '59702 erhoeht Brutto um genau 1,25 EUR');
  assert.equal(dta.totals.zuzahlung, dtaOhne.totals.zuzahlung, '59702 hat Zuzahlung 0 EUR');
});

test('Geld (Punkt 3) Gegenprobe: haengeBerichtVersandAn filtert Mandant, ignoriert ohne Kreuz, nimmt genau das Datum des ersten Versands', async () => {
  /** @type {any[]} */ const filterLog = [];
  const sb = {
    from(/** @type {string} */ t) {
      assert.equal(t, 'therapieberichte');
      const b = {
        select: () => b,
        eq: (/** @type {string} */ c, /** @type {any} */ v) => { filterLog.push([c, v]); return b; },
        in: (/** @type {string} */ c, /** @type {any} */ v) => { filterLog.push([c, v]); return b; },
        not: () => b,
        then: (/** @type {any} */ res) => Promise.resolve({
          data: [
            { prescription_id: 'rx-ok', versendet_am: '2026-11-01T08:00:00Z' },
            { prescription_id: 'rx-ok', versendet_am: '2026-11-15T12:00:00Z' },
          ],
          error: null,
        }).then(res),
      };
      return b;
    },
  };
  const map = await haengeBerichtVersandAn(sb, 'owner-1', [
    { id: 'rx-ok', therapie_bereich: 'ergo', bericht_angefordert: true, is_blanko: false },
    { id: 'rx-blanko', therapie_bereich: 'ergo', bericht_angefordert: true, is_blanko: true },
    { id: 'rx-ohne', therapie_bereich: 'ergo', bericht_angefordert: false, is_blanko: false },
    { id: 'rx-physio', therapie_bereich: 'physio', bericht_angefordert: true, is_blanko: false },
  ]);
  assert.equal(map.size, 1);
  assert.equal(map.get('rx-ok'), '2026-11-01T08:00:00Z');
  assert.deepEqual(filterLog, [['owner_id', 'owner-1'], ['prescription_id', ['rx-ok', 'rx-blanko']]]);
});

test('Rechte (Punkt 6) Gegenproben: fehlendes Token, business_id null, RPC-Fehler -> 403 fail closed', async () => {
  // 1. Mitarbeiter ohne Token auf GET pdf -> 403
  const f1 = ergoRouterFixture();
  const rNoTok = await f1.call('get', '/dokument/therapiebericht/:id/pdf', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: {},
    params: { id: BERICHT_ID },
  });
  assert.equal(rNoTok.code, 403);

  // 2. Mitarbeiter bei Bericht ohne business_id -> 403 (fail closed)
  const f2 = ergoRouterFixture({ berichtBusiness: /** @type {any} */ (null) });
  const rNoBiz = await f2.call('get', '/dokument/therapiebericht/:id/pdf', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    params: { id: BERICHT_ID },
  });
  assert.equal(rNoBiz.code, 403);

  // 3. RPC-Ausnahme auf POST -> 403 (fail closed)
  const f3 = ergoRouterFixture({ rechteRpc: async () => { throw new Error('db down'); } });
  const rErr = await f3.call('post', '/dokument/therapiebericht', {
    auth: { tenantId: 'owner-1', userId: 'emp-1', role: 'employee' },
    headers: { authorization: 'Bearer emp-tok' },
    body: { aktion: 'vorschau', prescription_id: RX, vorlage: 'ergo' },
  });
  assert.equal(rErr.code, 403);
});

test('Ergo-Bericht fragt nur Spalten ab, die es in db/SCHEMA.sql gibt (sonst scheitert jeder Bericht live mit 500)', async () => {
  const { readFileSync } = await import('node:fs');
  const schema = readFileSync(new URL('../../db/SCHEMA.sql', import.meta.url), 'utf8');
  const quelle = readFileSync(new URL('../lib/ergo-bericht.js', import.meta.url), 'utf8');
  /** @param {string} tabelle */
  const spalten = (tabelle) => {
    const m = new RegExp(`CREATE TABLE (?:IF NOT EXISTS )?(?:public\\.)?${tabelle} \\(([\\s\\S]*?)\\n\\)`).exec(schema);
    assert.ok(m, tabelle);
    return new Set(m[1].split('\n').map((z) => /^\s+"?([a-z0-9_]+)"? /.exec(z)?.[1]).filter(Boolean));
  };
  let gefragt = 0;
  for (const m of quelle.matchAll(/from\('(\w+)'\)\s*\.select\('([^']+)'\)/g)) {
    const da = spalten(m[1]);
    const eigene = m[2].replace(/\w+:\w+ \((?:[^()]|\([^()]*\))*\)/g, '').split(',').map((s) => s.trim()).filter(Boolean);
    for (const s of eigene) { assert.ok(da.has(s), `${m[1]}.${s}`); gefragt += 1; }
    const dienst = /services:service_id \(([^()]+)\)/.exec(m[2]);
    for (const s of (dienst?.[1] || '').split(',').map((x) => x.trim()).filter(Boolean)) assert.ok(spalten('services').has(s), `services.${s}`);
  }
  assert.ok(gefragt > 30);
});
