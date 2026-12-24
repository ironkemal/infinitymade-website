// Podologie-Praxis mit Physio-, Ergo- oder Logo-Verordnung (und umgekehrt): Es zählt der Bereich der
// Verordnung, nicht der Sektor der Praxis. Bis 23.12.2026 rechnete eine Podologie-Praxis solche
// Verordnungen mit 0 € oder mit einem Podologie-Preis (78010 an einer Ergo-Verordnung = 36,10 €).
// Echter Router und echtes Supabase-SDK, HTTP nur synthetisch. Beträge von Hand: 10 % je Position + 10 €.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://gemischt.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
/** @type {{ sektor: string, rx: any, behandlungen: any[], geschrieben: string[] }} */
const lage = { sektor: 'podologie', rx: null, behandlungen: [], geschrieben: [] };
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Praxis Muster',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Musterstadt', phone: '0123', ik_number: '123456789', steuernummer: '11/222/33333' };
/** @param {any} body */
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  if ((options.method || 'GET') !== 'GET') lage.geschrieben.push(url.pathname);
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  if (url.pathname === '/rest/v1/profiles') return zeile({ ...PROFIL, sector: lage.sektor });
  if (url.pathname === '/rest/v1/prescriptions') return zeile(lage.rx);
  if (url.pathname === '/rest/v1/podologie_behandlungen') return json(Number(url.searchParams.get('offset')) ? [] : lage.behandlungen);
  return json([]);
});
const { default: router, mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { ermittleZuzahlungSoll, ermittleZuzahlungSollStapel, preisFehltErgoLogo, volleMengeAbErstemTermin } = await import('../zuzahlung/verordnung-soll.js');
const { createClient } = await import('@supabase/supabase-js');
const supabase = /** @type {any} */ (createClient(process.env.SUPABASE_URL, 'synthetic-service-key', { auth: { persistSession: false } }));
const app = express();
app.use(express.json(), router);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

/** @param {string | null} bereich @param {string} position @param {any} [extra] */
const verordnung = (bereich, position, extra = {}) => ({
  id: 'aaaaaaaa-0000-0000-0000-000000000001', owner_id: 'inhaber', patient_id: 'p', therapie_bereich: bereich, heilmittel_position: position,
  rezeptart: 'kassen', heilmittel: 'Testleistung', anzahl_einheiten: 1, ausstellungsdatum: '2026-12-01', zuzahlung_befreit: false,
  kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', icd10: 'M54.5',
  leads: { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', patientennummer: 7 },
  prescription_sessions: [{ id: 's1', session_number: 1, status: 'done', done_at: '2026-12-07T09:00:00Z', heilmittel_index: 0 }], ...extra,
});
/** @param {any} rx @param {string} sektor @param {any[]} [behandlungen] */
async function rechne(rx, sektor, behandlungen = []) {
  Object.assign(lage, { sektor, rx, behandlungen, geschrieben: [] });
  const p = { supabase, tenantId: 'inhaber', sector: sektor, heute: '2026-12-14' };
  const einzeln = await ermittleZuzahlungSoll({ ...p, rx: structuredClone(rx) });
  const stapel = (await ermittleZuzahlungSollStapel({ ...p, rxs: [structuredClone(rx)] })).get(rx.id);
  assert.deepEqual(stapel, einzeln, 'Einzel- und Stapelweg rechnen gleich');
  return einzeln;
}
/** @param {string} pfad */
async function drucke(pfad) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}/prescription/${lage.rx.id}/${pfad}`, { headers: { Authorization: 'Bearer synthetic' } });
  return { status: res.status, text: await res.text() };
}

// Bereich, Positionen, Einzelpreis, Zuzahlung mit 10 € Pauschale
const FAELLE = /** @type {const} */ ([
  ['physio', ['X0501', '20501'], 29.63, 12.96, '12,96'],
  ['ergo', ['X4102', '54102'], 59.27, 15.93, '15,93'],
  ['stimme', ['X3103', '33103'], 76.06, 17.61, '17,61'],
]);

test('Podologie-Praxis: Physio-, Ergo- und Logo-Verordnung rechnen mit ihrer eigenen Preisliste', async () => {
  for (const [bereich, codes, brutto, soll] of FAELLE) for (const code of codes) {
    const r = await rechne(verordnung(bereich, code), 'podologie');
    assert.deepEqual([r.totals.brutto, r.soll, r.forderung, r.unbekannt], [brutto, soll, soll, false], `${bereich} ${code}`);
    assert.equal(preisFehltErgoLogo(r, lage.rx, 'podologie'), false);
  }
});

test('Podologie-Praxis: ein Podologie-Code an einer fremden Verordnung bekommt keinen Podologie-Preis', async () => {
  // Ergotherapie: kein Soll, sondern der Hinweis, das Heilmittel neu zu wählen (E6a).
  await assert.rejects(rechne(verordnung('ergo', '78010'), 'podologie'), { status: 422, message: /Heilmittel bitte neu wählen/ });
  assert.equal((await drucke('rechnung?type=rzg_quittung')).status, 422, 'ergo');
  for (const bereich of ['physio', 'stimme']) {
    const r = await rechne(verordnung(bereich, '78010'), 'podologie');
    assert.deepEqual([r.totals.brutto, r.unbekannt], [0, true], bereich);
    assert.equal(preisFehltErgoLogo(r, lage.rx, 'podologie'), bereich !== 'physio', bereich);
    assert.equal((await drucke('rechnung?type=rzg_quittung')).status, 422, bereich);
  }
});

test('Druckweg in der Podologie-Praxis: RZG-Quittung und Zuzahlungsrechnung zeigen den richtigen Betrag', async () => {
  for (const [bereich, [code], , , text] of FAELLE) {
    Object.assign(lage, { sektor: 'podologie', rx: verordnung(bereich, code), behandlungen: [], geschrieben: [] });
    const quittung = await drucke('rechnung?type=rzg_quittung');
    assert.equal(quittung.status, 200, `${bereich}: ${quittung.text.slice(0, 200)}`);
    assert.ok(quittung.text.includes(text), `${bereich}: ${text} fehlt auf der Quittung`);
    if (bereich === 'stimme') continue;   // Logopädie zeigt vor der ersten Sitzung keinen Betrag
    lage.rx = verordnung(bereich, code, { prescription_sessions: [] });
    const vorschau = await drucke('zuzahlungsrechnung');
    assert.equal(vorschau.status, 200, `${bereich}: ${vorschau.text.slice(0, 200)}`);
    assert.ok(vorschau.text.includes(text), `${bereich}: ${text} fehlt in der Vorschau`);
    assert.deepEqual(lage.geschrieben, [], 'eine Vorschau schreibt nichts');
  }
});

test('Podologie-Verordnung behält den Podologie-Preis, in jeder Praxis', async () => {
  const behandlung = [{ id: 'b1', verordnung_id: verordnung('podo', '').id, behandlungsdatum: '2026-12-07', hpnr_codes: ['78010'] }];
  for (const sektor of ['podologie', 'physiotherapy', 'ergotherapie', 'logopaedie']) {
    const r = await rechne(verordnung('podo', '78010', { prescription_sessions: [] }), sektor, behandlung);
    assert.deepEqual([r.erbracht.podo, r.totals.brutto, r.soll], [true, 36.1, 13.61], sektor);
  }
});

test('volle Menge ab dem ersten Termin nur beim exakten Wert, wie Oberfläche (istVolleMenge) und Datenbank', () => {
  for (const [bereich, sektor, erwartet] of /** @type {const} */ ([
    ['physio', 'podologie', true], ['ergo', 'logopaedie', true], [null, 'physiotherapy', true], [null, 'ergotherapie', true],
    ['physiotherapie', 'physiotherapy', false], ['physiotherapy', 'physiotherapy', false], ['ergotherapie', 'ergotherapie', false],
    ['stimme', 'physiotherapy', false], ['podo', 'physiotherapy', false], [null, 'podologie', false], [null, 'praxis', false],
  ])) assert.equal(volleMengeAbErstemTermin({ therapie_bereich: bereich }, sektor), erwartet, `${bereich}/${sektor}`);
});

test('Kassendatei: Podologie-Verordnung im falschen Abbildungsweg → 422 mit deutscher Meldung', () => {
  for (const [bereich, sektor] of [['podo', 'podologie'], ['podo', 'physiotherapy'], ['podologie', 'physiotherapy'], [null, 'podologie'], ['', 'podologie']]) {
    for (const code of ['78010', 'X0501']) {
      const rx = verordnung(bereich, code);
      assert.throws(() => mapPrescriptionToDtaShape(rx, rx.leads, null, null, /** @type {string} */ (sektor)),
        { status: 422, code: 'PODOLOGIE_FALSCHER_ABRECHNUNGSWEG', message: /Podologie-Abrechnung/ }, `${bereich}/${sektor} ${code}`);
    }
  }
});
