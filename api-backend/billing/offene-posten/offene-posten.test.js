import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { ID, bestand, db, kg, sitzung } from './testbestand.js';

process.env.SUPABASE_URL ||= 'https://synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-service-role-key';
const { ladeOffenePosten, offeneSummen } = await import('./offene-posten.js');
const { ermittleZuzahlungSoll, ermittleZuzahlungSollStapel } = await import('../zuzahlung/verordnung-soll.js');
const { createOffenePostenRouter } = await import('../api/offene-posten.routes.js');

const HEUTE = '2026-12-14';

test('gemischter Bestand: jede Forderung genau einmal, mit Restbetrag', async () => {
  const supabase = db(bestand());
  const { posten, ungeklaert } = await ladeOffenePosten({ supabase, tenantId: 'o', heute: HEUTE });
  const kurz = Object.fromEntries(posten.map((p) => [p.id, p.betrag]));
  assert.deepEqual(kurz, { [ID(1)]: 60, [ID(2)]: 45, [ID(3)]: 80, [ID(21)]: 35, [ID(101)]: 18.88, [ID(102)]: 8.88, [ID(110)]: 12.96 });
  assert.deepEqual(offeneSummen(posten), {
    gesamt: { anzahl: 7, summe: 260.72 }, rechnung: { anzahl: 3, summe: 185 }, ausfall: { anzahl: 1, summe: 35 }, zuzahlung: { anzahl: 3, summe: 40.72 },
  });
  assert.deepEqual(ungeklaert.map((u) => u.id), [ID(108)]);
  assert.deepEqual(supabase.ohneMandant, []);
});

test('Posten: Alter, Nummer der Zuzahlungsrechnung, Nachkassieren', async () => {
  const { posten } = await ladeOffenePosten({ supabase: db(bestand()), tenantId: 'o', heute: HEUTE });
  const p = (/** @type {number} */ n) => /** @type {any} */ (posten.find((x) => x.id === ID(n)));
  assert.equal(posten[0].id, ID(21), 'ältester zuerst');
  assert.deepEqual([p(21).nummer, p(21).datum, p(21).tage, p(21).patient], ['AF-0003', '2025-01-10', 703, 'Ausfall, Alt']);
  assert.deepEqual([p(101).nummer, p(101).datum, p(101).tage, p(101).nachkassieren], ['ZU-2026-0001', '2026-12-07', 7, false]);
  assert.deepEqual([p(102).gesamt, p(102).bezahlt, p(102).nachkassieren], [18.88, 10, true]);
  assert.deepEqual([p(1).bezeichnung, p(1).gesamt, p(1).bezahlt, p(1).tage], ['Privatrechnung', 100, 40, 24]);
});

test('Kassenforderung: vorbereitet, verworfen oder Testdatei mindert die Patientenschuld nicht', async () => {
  for (const abr of [{ status: 'erstellt' }, { status: 'rejected' }, { status: 'gesendet', betriebsart: 'test' }]) {
    const t = bestand();
    Object.assign(t.abrechnung_zeile[0].abrechnung, abr);
    const { posten } = await ladeOffenePosten({ supabase: db(t), tenantId: 'o', heute: HEUTE });
    assert.equal(posten.find((p) => p.id === ID(109))?.betrag, 18.88, JSON.stringify(abr));
  }
});

test('„Zuzahlung extern“: keine Zuzahlung und keine Zuzahlungsrechnung, der Rest bleibt', async () => {
  const t = bestand();
  t.profiles[0].zuzahlung_kasse = 'extern';
  const r = await ladeOffenePosten({ supabase: db(t), tenantId: 'o', heute: HEUTE });
  assert.equal(offeneSummen(r.posten).gesamt.summe, 220);
  assert.equal(r.zuzahlungExtern, true);
});

test('H1: befreit ausgestellt, im neuen Jahr behandelt → offene Zuzahlung; weiter befreit → keine', async () => {
  for (const [befreiungen, soll] of /** @type {Array<[any[], number | undefined]>} */ ([
    [[{ jahr: 2026, befreit_bis: '2026-12-31' }], 24.15],   // 3 × 3,05 + 15
    [[{ jahr: 2026, befreit_bis: '2026-12-31' }, { jahr: 2027, befreit_bis: '2027-12-31' }], undefined],
  ])) {
    const t = /** @type {any} */ (bestand());
    t.prescriptions = [kg(301, { patient_id: ID(701), zuzahlung_befreit: true,
      prescription_sessions: [4, 6, 8].map((d) => ({ id: `s${d}`, status: 'done', done_at: `2027-01-0${d}T09:00:00Z`, heilmittel_index: 0 })) })];
    t.zuzahlung_befreiung = befreiungen.map((b, i) => ({ id: `bf${i}`, owner_id: 'o', patient_id: ID(701), befreit_ab: `${b.jahr}-01-01`, aufgehoben_am: null, ...b }));
    const { posten } = await ladeOffenePosten({ supabase: db(t), tenantId: 'o', heute: '2027-01-20' });
    assert.equal(posten.find((p) => p.id === ID(301))?.betrag, soll);
  }
});

test('Podologie: nur erbrachte Behandlungen, Stornos zählen nicht', async () => {
  const t = /** @type {any} */ (bestand());
  t.prescriptions = [kg(201, { therapie_bereich: 'podo', heilmittel_position: null, prescription_sessions: [] }), kg(202, { therapie_bereich: 'podo', prescription_sessions: [] })];
  t.invoices = []; t.ausfallrechnungen = [];
  t.podologie_behandlungen = [
    { id: 'p1', owner_id: 'o', verordnung_id: ID(201), behandlungsdatum: '2026-12-02', hpnr_codes: ['78030'], storniert_am: null },
    { id: 'p2', owner_id: 'o', verordnung_id: ID(202), behandlungsdatum: '2026-12-02', hpnr_codes: ['78030'], storniert_am: '2026-12-03' },
  ];
  const { posten, ungeklaert } = await ladeOffenePosten({ supabase: db(t), tenantId: 'o', heute: HEUTE });
  assert.deepEqual(posten.map((p) => [p.id, p.datum]), [[ID(201), '2026-12-02']]);
  assert.deepEqual(ungeklaert, []);
  const einzeln = await ermittleZuzahlungSoll({ supabase: /** @type {any} */ (db(t)), rx: t.prescriptions[0], tenantId: 'o', sector: 'physiotherapy', heute: HEUTE });
  assert.ok(einzeln.forderung > 0);
  assert.equal(posten[0].betrag, einzeln.forderung);
});

test('Sammelweg rechnet jede Verordnung wie der Einzelweg', async () => {
  const t = bestand();
  for (const rx of t.prescriptions) {
    const nur = (/** @type {any[]} */ zeilen) => zeilen.filter((z) => z.prescription_id === rx.id);
    const einzeln = await ermittleZuzahlungSoll({ supabase: /** @type {any} */ (db({ ...t, abrechnung_zeile: nur(t.abrechnung_zeile), zuzahlung_korrekturen: nur(t.zuzahlung_korrekturen) })), rx, tenantId: 'o', sector: 'physiotherapy', heute: HEUTE });
    const stapel = (await ermittleZuzahlungSollStapel({ supabase: /** @type {any} */ (db(t)), rxs: t.prescriptions, tenantId: 'o', sector: 'physiotherapy', heute: HEUTE })).get(rx.id);
    assert.deepEqual(stapel, einzeln, rx.id);
  }
});

test('widersprüchliche Verordnung kippt die Liste nicht, ein Lesefehler schon', async () => {
  const t = bestand();
  t.prescriptions.push(kg(111, { anzahl_einheiten: 1, prescription_sessions: [sitzung(1, '2026-12-01'), sitzung(2, '2026-12-02')] }));
  const { posten, ungeklaert } = await ladeOffenePosten({ supabase: db(t), tenantId: 'o', heute: HEUTE });
  assert.equal(posten.length, 7);
  assert.deepEqual(ungeklaert.map((u) => u.id), [ID(108), ID(111)]);
  for (const tabelle of ['profiles', 'invoices', 'rechnung_zahlungen', 'ausfallrechnungen', 'prescriptions', 'belegliste', 'abrechnung_zeile', 'zuzahlung_korrekturen']) {
    await assert.rejects(() => ladeOffenePosten({ supabase: db(bestand(), [tabelle]), tenantId: 'o', heute: HEUTE }), (e) => !!e, tabelle);
  }
});

/** @param {any} auth @param {string[]} [rechte] @param {string[]} [kaputt] @param {any} [daten] @returns {Promise<{ status: number, body: any }>} */
async function abrufen(auth, rechte = [], kaputt = [], daten = bestand()) {
  const app = express();
  app.use(createOffenePostenRouter({
    supabase: db(daten, kaputt), heute: () => HEUTE, auth: (/** @type {any} */ req, /** @type {any} */ _res, /** @type {any} */ next) => { req.auth = auth; next(); },
    hatRecht: async (/** @type {any} */ { businessIds }) => rechte.includes(businessIds[0]),
  }));
  const server = http.createServer(app);
  await new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(null)));
  try {
    const res = await fetch(`http://127.0.0.1:${/** @type {any} */ (server.address()).port}/offene-posten`, { headers: { authorization: 'Bearer t' } });
    return { status: res.status, body: await res.json() };
  } finally { server.close(); }
}

test('Route: Inhaber sieht alles, Antwort ohne interne Felder', async () => {
  const { status, body } = await abrufen({ userId: 'o', tenantId: 'o', role: 'owner' });
  assert.equal(status, 200);
  assert.equal(body.summen.gesamt.summe, 260.72);
  assert.equal(body.ungeklaert, 1);
  assert.equal(body.nur_eigene_standorte, false);
  assert.equal(body.mehrere_standorte, bestand().businesses.length > 1);
  assert.ok(body.posten.every((/** @type {any} */ p) => !('business_id' in p)));
});

test('Route: Mitarbeiter nur mit Recht und nur für seine Standorte', async () => {
  const ma = { userId: 'm', tenantId: 'o', role: 'employee' };
  assert.equal((await abrufen(ma)).status, 403);
  const b2 = await abrufen(ma, ['b2']);
  assert.deepEqual([b2.body.summen.gesamt.summe, b2.body.nur_eigene_standorte, b2.body.ungeklaert], [45, true, 0]);
  const alle = await abrufen(ma, ['b1', 'b2']);
  assert.deepEqual([alle.body.summen.gesamt.summe, alle.body.nur_eigene_standorte], [260.72, false]);
  // Rechnung ohne Praxis: nur der Inhaber (Regel wie in der Datenbank)
  /** @type {any} */
  const t = bestand();
  t.invoices[0].business_id = null;
  assert.equal((await abrufen(ma, ['b1', 'b2'], [], t)).body.summen.gesamt.summe, 200.72);
  assert.equal((await abrufen({ userId: 'o', tenantId: 'o', role: 'owner' }, [], [], t)).body.summen.gesamt.summe, 260.72);
});

test('Route: Lesefehler = 500 statt Teilsumme', async () => {
  const { status, body } = await abrufen({ userId: 'o', tenantId: 'o', role: 'owner' }, [], ['rechnung_zahlungen']);
  assert.equal(status, 500);
  assert.equal(body.posten, undefined);
});

test('erstattete Zuzahlung ist wieder offen, Teilerstattung nur mit dem erstatteten Teil', async () => {
  for (const [zurueck, offen] of [[18.88, 18.88], [5, 5]]) {
    const t = /** @type {any} */ (bestand());
    t.belegliste.push({ id: 'e1', owner_id: 'o', type: 'erstattung', prescription_id: ID(103), amount_eur: -zurueck });
    const { posten } = await ladeOffenePosten({ supabase: db(t), tenantId: 'o', heute: HEUTE });
    assert.equal(posten.find((p) => p.id === ID(103))?.betrag, offen);
  }
});
