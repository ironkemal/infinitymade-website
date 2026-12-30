// Scheibe E10 — Gruppenbehandlung in der Ergotherapie (3 bis 6 Personen):
// Echte Aufrufer (Kassendatei, GET /zuzahlung/soll/:id, Quittung, Mahnung) gegen Handrechnung für 1, 2, 3, 6 und 7 Anwesende
// sowie Unverändert-Nachweis für Physio, Logopädie und Podologie.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://ergo-e10.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
const ID = 'eeeeeeee-0000-4000-8000-000000000010';
const IK = '108310400';

/** @type {{ rx: any, befreiungen: any[], belege: any[], sektor: string }} */
const lage = { rx: null, befreiungen: [], belege: [], sektor: 'ergotherapie' };
const PROFIL = {
  id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active',
  business_name: 'Ergotherapie Beispiel', sector: 'ergotherapie',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Köln', phone: '0123',
  ik_number: '801234561', steuernummer: '11/222/33333',
};

/** @param {any} body */
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
console.warn = () => {};
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : (z ? [z] : []));
  if (url.pathname === '/rest/v1/profiles') return zeile({ ...PROFIL, sector: lage.sektor });
  if (url.pathname === '/rest/v1/prescriptions') return zeile(lage.rx);
  if (url.pathname === '/rest/v1/zuzahlung_befreiung') return json(Number(url.searchParams.get('offset')) ? [] : lage.befreiungen);
  if (url.pathname === '/rest/v1/belegliste') return json(lage.belege);
  if (url.pathname === '/rest/v1/kostentraeger') return zeile({ ik: IK, name: 'Testkasse' });
  return json([]);
});

const { default: router, mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { default: zuzahlungRouter } = await import('./zuzahlung.routes.js');
const { calcAbrechnungsfallTotals } = await import('../dta/builder.js');
const { mahnStaendeNachSoll } = await import('../zuzahlung/mahn-stand.js');
const { physioLeistungszeilen } = await import('../codes/physio-leistungszeilen.js');

const app = express();
app.use(express.json(), router, zuzahlungRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise((r) => server.close(r)); });

const cent = (/** @type {number | string} */ n) => Math.round(Number(n) * 100);

/** @param {number} n @param {number | null} [gruppeTeilnehmer] */
const sitzungen = (n, gruppeTeilnehmer = null) => Array.from({ length: n }, (_, i) => ({
  id: `s${i}`, session_number: i + 1, status: 'done', heilmittel_index: 0,
  gruppe_teilnehmer: gruppeTeilnehmer,
  done_at: new Date(Date.UTC(2027, 0, 11 + 7 * i, 9)).toISOString(),
}));

/** @param {string} position @param {string} text @param {any} [extra] */
const verordnung = (position, text, extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo',
  heilmittel_position: position, heilmittel: text, abrechnung_status: 'bereit', status: 'completed',
  entlassmanagement: false, entlassungsdatum: null, rezeptart: 'kassen',
  anzahl_einheiten: 4, ausstellungsdatum: '2027-01-04', zuzahlung_befreit: false,
  zuzahlung_eur: 99.99, hinweise: null, befreiungen: [],
  kostentraeger_ik: IK, krankenkasse_ik: IK, icd10: 'M54.5', diagnosegruppe: 'SB1',
  frequenz: '1x wöchentlich', leitsymptomatik: ['a'],
  leads: { first_name: 'Mia', last_name: 'Müßig', geburtsdatum: '1960-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: sitzungen(4), ...extra,
});

/** @param {string} pfad */
async function ruf(pfad) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}${pfad}`, { headers: { Authorization: 'Bearer synthetic' } });
  return { status: res.status, text: await res.text() };
}

/** Supabase-Attrappe für mahnStaendeNachSoll (nutzt dieselbe Rx-Lage). */
const mahnSupabase = /** @type {any} */ ({
  from(/** @type {string} */ tabelle) {
    /** @type {any} */
    const q = {
      select: () => q, eq: () => q, in: () => q, is: () => q, order: () => q,
      range: (/** @type {number} */ von) => Promise.resolve({
        data: von > 0 ? [] : (tabelle === 'prescriptions' ? [structuredClone(lage.rx)] : []),
        error: null,
      }),
    };
    return q;
  },
});

/** Vergleicht alle vier Wege (Auswahlliste/Vorschau, Quittung, Mahnung, Kassendatei). @param {any} rx */
async function vierWege(rx) {
  Object.assign(lage, { rx: structuredClone(rx), befreiungen: [], sektor: 'ergotherapie' });
  const vorschauRes = await ruf(`/zuzahlung/soll/${ID}`);
  assert.equal(vorschauRes.status, 200, vorschauRes.text);
  const vorschau = JSON.parse(vorschauRes.text);

  const dtaShape = mapPrescriptionToDtaShape(structuredClone(rx), rx.leads, null, null, 'ergotherapie');
  const dta = calcAbrechnungsfallTotals(/** @type {any} */ (dtaShape));
  const dtaPos = [...new Set((dtaShape.sessions || []).map((/** @type {any} */ s) => s.positionsnummer))];

  lage.rx = structuredClone(rx);
  const qRes = await ruf(`/prescription/${ID}/rechnung?type=rzg_quittung`);
  assert.equal(qRes.status, 200, qRes.text.slice(0, 200));
  const tbody = qRes.text.slice(qRes.text.indexOf('<tbody>'), qRes.text.indexOf('</tbody>'));
  const qBetraege = [...tbody.matchAll(/<td class="num">([\d.]+,\d\d)\s*€/g)]
    .map((m) => cent(m[1].replace(/\./g, '').replace(',', '.')));

  const staende = await mahnStaendeNachSoll({
    supabase: mahnSupabase, tenantId: 'inhaber', sector: 'ergotherapie',
    rxs: [{ id: ID, therapie_bereich: 'ergo' }],
    staende: new Map([[ID, { gesamt: 99.99, bezahlt_eur: 0, rest: 99.99, bezahlt: false }]]),
    saldoByRx: new Map(),
  });
  const mahn = staende.get(ID);

  return {
    vorschau: [cent(vorschau.datei.brutto), cent(vorschau.datei.zuzahlung)],
    vorschauPos: vorschau.dateiPositionen,
    soll: cent(vorschau.soll),
    datei: [cent(dta.brutto), cent(dta.gesZuzahlung), cent(dta.netto)],
    dateiPos: dtaPos,
    quittung: qBetraege.reduce((a, b) => a + b, 0),
    quittungHtml: tbody,
    mahnung: mahn?.unklar ? null : cent(mahn?.rest ?? -1),
  };
}

const { ergoGruppenPosition } = await import('../codes/physio-leistungszeilen.js');

test('E10 · 3 Anwesende (MFB X4102 → 54209): Auswahlliste, Quittung, Mahnung und Kassendatei stimmen mit Handrechnung überein', async () => {
  // Handrechnung aus ergo_positions.js (01.07.2026): 54209 = 20,75 €, Zuzahlung 2,08 €, Blattgebühr 2027 = 15,00 €
  // 4 Einheiten: Brutto = 4 × 20,75 = 83,00 € (8300 ct), Zuzahlung = 4 × 2,08 + 15,00 = 23,32 € (2332 ct), Netto = 59,68 € (5968 ct)
  const rx = verordnung('X4102', 'Motorisch-funktionelle Behandlung: Einzelbehandlung', {
    prescription_sessions: sitzungen(4, 3),
  });
  const r = await vierWege(rx);
  assert.deepEqual(r.vorschau, [8300, 2332]);
  assert.deepEqual(r.vorschauPos, ['54209']);
  assert.equal(r.soll, 2332);
  assert.deepEqual(r.datei, [8300, 2332, 5968]);
  assert.deepEqual(r.dateiPos, ['54209']);
  assert.equal(r.quittung, 2332);
  assert.match(r.quittungHtml, /54209/);
  assert.equal(r.mahnung, 2332);
});

test('E10 · 6 Anwesende (SPB X4103 → 54210): Auswahlliste, Quittung, Mahnung und Kassendatei stimmen mit Handrechnung überein', async () => {
  // Handrechnung aus ergo_positions.js: 54210 = 27,66 €, Zuzahlung 2,77 €, Blattgebühr 2027 = 15,00 €
  // 3 Einheiten: Brutto = 3 × 27,66 = 82,98 € (8298 ct), Zuzahlung = 3 × 2,77 + 15,00 = 23,31 € (2331 ct), Netto = 59,67 € (5967 ct)
  const rx = verordnung('X4103', 'Sensomotorisch-perzeptive Behandlung: Einzelbehandlung', {
    diagnosegruppe: 'EN1', icd10: 'G80.9', anzahl_einheiten: 3,
    prescription_sessions: sitzungen(3, 6),
  });
  const r = await vierWege(rx);
  assert.deepEqual(r.vorschau, [8298, 2331]);
  assert.deepEqual(r.vorschauPos, ['54210']);
  assert.equal(r.soll, 2331);
  assert.deepEqual(r.datei, [8298, 2331, 5967]);
  assert.deepEqual(r.dateiPos, ['54210']);
  assert.equal(r.quittung, 2331);
  assert.match(r.quittungHtml, /54210/);
  assert.equal(r.mahnung, 2331);
});

test('E10 · alle vier Heilmittel (MFB, SPB, HLT, PFB) inkl. TM werden für 3–6 Anwesende korrekt auf Gruppenposition abgebildet', () => {
  const paare = [
    ['X4102', 'X4209'], ['54102', '54209'], ['X4122', 'X4229'],
    ['X4103', 'X4210'], ['54103', '54210'], ['X4123', 'X4230'],
    ['X4104', 'X4211'], ['54104', '54211'], ['X4124', 'X4231'],
    ['X4105', 'X4212'], ['54105', '54212'], ['X4125', 'X4232'],
    ['X4209', 'X4209'], ['54212', '54212'],
  ];
  for (const [eingang, erwartet] of paare) {
    const z = physioLeistungszeilen(
      { id: 'r1', heilmittel_position: eingang, anzahl_einheiten: 1 },
      [{ id: 's1', done_at: '2027-01-11T09:00:00Z', gruppe_teilnehmer: 4 }],
      'ergo',
    );
    assert.equal(z[0].code, erwartet, `${eingang} → ${erwartet}`);
  }
});

test('E10 · 2 Anwesende → Klartext-Sperre (Parallelbehandlung noch nicht freigeschaltet) auf allen Wegen', async () => {
  const rx = verordnung('X4102', 'Motorisch-funktionelle Behandlung: Einzelbehandlung', {
    prescription_sessions: sitzungen(4, 2),
  });
  Object.assign(lage, { rx: structuredClone(rx), befreiungen: [], sektor: 'ergotherapie' });

  assert.throws(
    () => mapPrescriptionToDtaShape(structuredClone(rx), rx.leads, null, null, 'ergotherapie'),
    (/** @type {any} */ e) => e?.status === 422 && e?.code === 'ERGO_PARALLEL_GESPERRT' && /Parallelbehandlung/.test(e.message),
  );

  const sollRes = await ruf(`/zuzahlung/soll/${ID}`);
  assert.equal(sollRes.status, 422);
  const sollBody = JSON.parse(sollRes.text);
  assert.equal(sollBody.code, 'ERGO_PARALLEL_GESPERRT');
  assert.match(sollBody.error, /Parallelbehandlung/);

  const qRes = await ruf(`/prescription/${ID}/rechnung?type=rzg_quittung`);
  assert.equal(qRes.status, 422);
  assert.match(qRes.text, /Parallelbehandlung/);

  const staende = await mahnStaendeNachSoll({
    supabase: mahnSupabase, tenantId: 'inhaber', sector: 'ergotherapie',
    rxs: [{ id: ID, therapie_bereich: 'ergo' }],
    staende: new Map([[ID, { gesamt: 99.99, bezahlt_eur: 0, rest: 99.99, bezahlt: false }]]),
    saldoByRx: new Map(),
  });
  assert.equal(staende.get(ID)?.unklar, true);
});

test('E10 · 7 Anwesende → Sperre (über 6) auf allen Wegen', async () => {
  const rx = verordnung('X4102', 'Motorisch-funktionelle Behandlung: Einzelbehandlung', {
    prescription_sessions: sitzungen(4, 7),
  });
  Object.assign(lage, { rx: structuredClone(rx), befreiungen: [], sektor: 'ergotherapie' });

  assert.throws(
    () => mapPrescriptionToDtaShape(structuredClone(rx), rx.leads, null, null, 'ergotherapie'),
    (/** @type {any} */ e) => e?.status === 422 && e?.code === 'ERGO_GRUPPE_ZU_GROSS' && /3 bis 6/.test(e.message),
  );

  const sollRes = await ruf(`/zuzahlung/soll/${ID}`);
  assert.equal(sollRes.status, 422);
  assert.equal(JSON.parse(sollRes.text).code, 'ERGO_GRUPPE_ZU_GROSS');

  const qRes = await ruf(`/prescription/${ID}/rechnung?type=rzg_quittung`);
  assert.equal(qRes.status, 422);

  const staende = await mahnStaendeNachSoll({
    supabase: mahnSupabase, tenantId: 'inhaber', sector: 'ergotherapie',
    rxs: [{ id: ID, therapie_bereich: 'ergo' }],
    staende: new Map([[ID, { gesamt: 99.99, bezahlt_eur: 0, rest: 99.99, bezahlt: false }]]),
    saldoByRx: new Map(),
  });
  assert.equal(staende.get(ID)?.unklar, true);
});

test('E10 · 1 Anwesender (D-33): ohne Begründung Sperre mit Ausweg; mit Begründung Einzelposition auf allen Wegen', async () => {
  const ohne = verordnung('X4209', 'Motorisch-funktionelle Behandlung: Gruppenbehandlung', {
    hinweise: null, anzahl_einheiten: 2, prescription_sessions: sitzungen(2, 1),
  });
  Object.assign(lage, { rx: structuredClone(ohne), befreiungen: [], sektor: 'ergotherapie' });
  assert.throws(
    () => mapPrescriptionToDtaShape(structuredClone(ohne), ohne.leads, null, null, 'ergotherapie'),
    (/** @type {any} */ e) => e?.status === 422 && e?.code === 'ERGO_EINZEL_OHNE_BEGRUENDUNG' && /Begründung/.test(e.message),
  );
  const sollOhne = await ruf(`/zuzahlung/soll/${ID}`);
  assert.equal(sollOhne.status, 422);
  assert.equal(JSON.parse(sollOhne.text).code, 'ERGO_EINZEL_OHNE_BEGRUENDUNG');

  // Mit Begründung auf der Verordnung → Einzelposition 54102 (59,27 €, Zuzahlung 5,93 €)
  // 2 Einheiten: Brutto = 118,54 € (11854 ct), Zuzahlung = 2 × 5,93 + 15,00 = 26,86 € (2686 ct), Netto = 91,68 € (9168 ct)
  const mit = { ...ohne, hinweise: 'Übrige Teilnehmende erkrankt, Arztpraxis informiert' };
  const r = await vierWege(mit);
  assert.deepEqual(r.vorschau, [11854, 2686]);
  assert.deepEqual(r.vorschauPos, ['54102']);
  assert.deepEqual(r.datei, [11854, 2686, 9168]);
  assert.deepEqual(r.dateiPos, ['54102']);
  assert.equal(r.quittung, 2686);
  assert.equal(r.mahnung, 2686);
});

test('E10 · gruppe_teilnehmer leer bleibt unverändert; Physio, Logopädie und Podologie bleiben unberührt', () => {
  const leer = physioLeistungszeilen(
    { id: 'r1', heilmittel_position: 'X4102', anzahl_einheiten: 1 },
    [{ id: 's1', done_at: '2027-01-11T09:00:00Z', gruppe_teilnehmer: null }],
    'ergo',
  );
  assert.equal(leer[0].code, 'X4102');

  for (const [bereich, code] of [['physio', 'X0501'], ['logo', '33102'], ['podo', '78010']]) {
    for (const n of [1, 2, 3, 7]) {
      const z = physioLeistungszeilen(
        { id: 'r2', heilmittel_position: code, anzahl_einheiten: 1 },
        [{ id: 's1', done_at: '2027-01-11T09:00:00Z', gruppe_teilnehmer: n }],
        bereich,
      );
      assert.equal(z[0].code, code, `${bereich} bei ${n} Anwesenden unverändert`);
    }
  }
});

test('E10 · 1 Anwesender: ein Therapieziel im Hinweisfeld ist keine Begründung', () => {
  for (const hinweise of ['Feinmotorik rechte Hand verbessern', '  ']) {
    assert.throws(() => ergoGruppenPosition('X4102', 1, { hinweise }), (/** @type {any} */ e) => e.code === 'ERGO_EINZEL_OHNE_BEGRUENDUNG');
  }
  assert.equal(ergoGruppenPosition('X4102', 1, { hinweise: 'Ziel: Kraft. Gruppe: übrige Teilnehmende abgesagt' }), 'X4102');
});
