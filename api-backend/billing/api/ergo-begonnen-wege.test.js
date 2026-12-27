// Übernommene, schon begonnene Ergo-Verordnung auf den Geldwegen neben dem Soll: Zuzahlungskorrektur, Zuzahlungsrechnung,
// Quittung, „extern abgerechnet“ und offene Posten (E11a, Korrektur 1). Echte Router, HTTP nur synthetisch.
//
// Handrechnung: 10 × motorisch-funktionell (59,27 €, Zuzahlung 5,93 € je Einheit), 3 Einheiten im alten System, 2 in Praxura.
//   3 alte = 3 × 5,93 + 10 = 27,79 €   5 erbrachte = 5 × 5,93 + 10 = 39,65 €   Rest 39,65 − 27,79 = 11,86 €
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://ergo-begonnen.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
/** @type {{ rx: any, kassenbuch: number, guthaben: any[], guthabenFehler: boolean, geschrieben: Array<{ pfad: string, body: any }>, gelesen: string[] }} */
const lage = { rx: null, kassenbuch: 0, guthaben: [], guthabenFehler: false, geschrieben: [], gelesen: [] };
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', sector: 'ergotherapie', business_name: 'Praxis Muster',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Musterstadt', phone: '0123', ik_number: '801234561', steuernummer: '11/222/33333', kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' };
const ID = 'aaaaaaaa-0000-0000-0000-000000000001';
/** @param {any} body */
const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  const body = options.body ? JSON.parse(options.body) : null, schreibt = (options.method || 'GET') !== 'GET';
  if (schreibt) lage.geschrieben.push({ pfad: url.pathname, body });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : [z]);
  if (url.pathname === '/rest/v1/profiles') return zeile(PROFIL);
  if (url.pathname === '/rest/v1/prescriptions') { lage.gelesen.push(url.searchParams.get('select') || ''); return Number(url.searchParams.get('offset') || 0) ? json([]) : zeile(lage.rx); }
  if (url.pathname === '/rest/v1/invoices' && schreibt) return zeile({ id: 'zu1', invoice_number: 'ZU-2026-0001', issued_at: '2026-10-30', ...body });
  if (url.pathname === '/rest/v1/zuzahlung_guthaben') {
    if (schreibt) lage.guthaben.push(body);
    else if (lage.guthabenFehler) return new Response(JSON.stringify({ message: 'synthetischer Lesefehler' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    else return json(lage.guthaben.filter(g => url.searchParams.get('quelle_prescription_id') === `eq.${g.quelle_prescription_id}`));
  }
  if (schreibt) return zeile({ id: 'neu', erfasst_am: '2026-10-30T10:00:00Z' });
  if (url.pathname === '/rest/v1/belegliste') return json(lage.kassenbuch ? [{ id: 'b1', prescription_id: ID, type: 'zuzahlung', amount_eur: lage.kassenbuch }] : []);
  return json([]);
});
const { default: router } = await import('./abrechnung.routes.js');
const { default: zuzahlungRouter, betragFuerEinheiten } = await import('./zuzahlung.routes.js');
const { hindernis, leistungsstand } = await import('./extern-abgerechnet.routes.js');
const { ladeOffenePosten } = await import('../offene-posten/offene-posten.js');
const { createClient } = await import('@supabase/supabase-js');
const app = express();
app.use(express.json(), router, zuzahlungRouter);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const adresse = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

const VERMERK = 'Aus Altsystem übernommen am 20.10.2026. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 12.10.2026.';
/** @param {string[]} tage erbrachte Praxura-Termine @param {any} [extra] */
const verordnung = (tage, extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo', heilmittel_position: 'X4102', heilmittel: 'Motorisch-funktionelle Behandlung',
  anzahl_einheiten: 10, ausstellungsdatum: '2026-10-01', behandlungsbeginn: '2026-10-05', hinweise: VERMERK, zuzahlung_altsystem_eur: 27.79,
  rezeptart: 'kassen', zuzahlung_befreit: false, status: 'cancelled', abrechnung_status: null, icd10: 'G81.0', diagnosegruppe: 'EN2', frequenz: '1x pro Woche', befreiungen: [],
  leads: { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: tage.map((t, i) => ({ id: `s${i}`, session_number: i + 1, status: 'done', done_at: `${t}T09:00:00Z`, heilmittel_index: 0 })), ...extra,
});
const ZWEI = ['2026-10-26', '2026-10-28'];
/** @param {any} rx */
const setze = (rx, kassenbuch = 0) => Object.assign(lage, { rx, kassenbuch, guthaben: [], guthabenFehler: false, geschrieben: [], gelesen: [] });
/** @param {string} methode @param {string} pfad @param {any} [body] */
async function ruf(methode, pfad, body) {
  const res = await originalFetch(`http://127.0.0.1:${adresse.port}${pfad}`, { method: methode,
    headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const text = await res.text();
  let daten = null;
  try { daten = JSON.parse(text); } catch (_e) { /* HTML-Beleg */ }
  return { status: res.status, text, daten };
}
/** @param {any} rx @param {number} einheiten */
const betrag = (rx, einheiten) => betragFuerEinheiten({ rx, lead: rx.leads, sector: 'ergotherapie', einheiten, heute: '2026-10-30' }).betrag;

test('Korrektur: 5 Einheiten = 3 alte und 2 neue → 39,65 €, schon kassiert 27,79 €, offen 11,86 €', async () => {
  setze(verordnung(ZWEI));
  const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 5, vorschau: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([r.daten.neuBetrag, r.daten.saldo_eur, r.daten.restforderung, r.daten.guthaben], [39.65, 27.79, 11.86, 0]);
  assert.match(lage.gelesen[0], /\bhinweise\b/);
  assert.match(lage.gelesen[0], /\bzuzahlung_altsystem_eur\b/);
  assert.deepEqual(lage.geschrieben, []);
});

test('Korrektur: zu viel kassiert (69,30 € für 3 Einheiten) → 41,51 € Guthaben, sichtbar und gespeichert', async () => {
  setze(verordnung([], { zuzahlung_altsystem_eur: 69.3 }));
  const vorschau = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 3, vorschau: true });
  assert.deepEqual([vorschau.daten.neuBetrag, vorschau.daten.saldo_eur, vorschau.daten.guthaben], [27.79, 69.3, 41.51], vorschau.text);
  const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 3, grund: 'Behandlung abgebrochen', grund_code: 'abbruch' });
  assert.equal(r.status, 201, r.text);
  assert.equal(lage.geschrieben.find(g => g.pfad.endsWith('zuzahlung_guthaben'))?.body.betrag_eur, 41.51);
});

/** Vorschau und Speichern derselben Korrektur; beide müssen dieselben Zahlen nennen. @param {number} einheiten */
async function korrigiere(einheiten) {
  const angabe = { prescription_id: ID, neue_einheiten: einheiten };
  const vorschau = await ruf('POST', '/zuzahlung/korrektur', { ...angabe, vorschau: true }), vorher = lage.guthaben.length;
  const r = await ruf('POST', '/zuzahlung/korrektur', { ...angabe, grund: 'Behandlung abgebrochen', grund_code: 'abbruch' });
  assert.equal(r.status, 201, r.text);
  const zahlen = (/** @type {any} */ d) => [d.neuBetrag, d.guthaben, d.guthaben_vorhanden_eur, d.guthaben_zuviel_eur, d.hinweis];
  assert.deepEqual(zahlen(vorschau.daten), zahlen(r.daten), 'Vorschau und Speichern zeigen dasselbe');
  return { ...r.daten, angelegt: lage.guthaben.slice(vorher).map(g => g.betrag_eur) };
}

test('Korrektur zweimal: das Guthaben entsteht nur einmal; bei 3 → 5 Einheiten Hinweis statt Löschen', async () => {
  setze(verordnung([], { zuzahlung_altsystem_eur: 69.3 }));
  assert.deepEqual((await korrigiere(3)).angelegt, [41.51]);
  const zweite = await korrigiere(3);
  assert.deepEqual([zweite.guthaben, zweite.angelegt], [0, []]);
  assert.match(zweite.hinweis, /schon 41,51 € Guthaben/);
  // 5 Einheiten: Soll 39,65 €, zu viel kassiert 69,30 − 39,65 = 29,65 €. Vorhanden sind 41,51 €, also 11,86 € zu viel.
  const fuenf = await korrigiere(5);
  assert.deepEqual([fuenf.neuBetrag, fuenf.guthaben, fuenf.guthaben_zuviel_eur, fuenf.angelegt], [39.65, 0, 11.86, []]);
  assert.match(fuenf.hinweis, /11,86 €.*nichts gelöscht/);
  // Umgekehrt fehlt nach 5 Einheiten nur der Unterschied: 41,51 − 29,65 = 11,86 €.
  setze(verordnung([], { zuzahlung_altsystem_eur: 69.3 }));
  assert.deepEqual([(await korrigiere(5)).angelegt, (await korrigiere(3)).angelegt], [[29.65], [11.86]]);
});

test('Korrektur: vorhandenes Guthaben nicht lesbar → Abbruch, nichts gespeichert; Physio liest es nicht', async () => {
  for (const vorschau of [true, false]) {
    setze(verordnung([], { zuzahlung_altsystem_eur: 69.3 }));
    lage.guthabenFehler = true;
    const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 3, grund: 'Behandlung abgebrochen', vorschau });
    assert.equal(r.status, 500, r.text);
    assert.match(r.daten.error, /Guthaben/);
    assert.deepEqual(lage.geschrieben, []);
  }
  setze(verordnung(ZWEI, { therapie_bereich: 'physio', heilmittel_position: 'X0501' }), 100);
  lage.guthabenFehler = true;
  const physio = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 2, vorschau: true });
  assert.equal(physio.status, 200, physio.text);
  assert.ok(physio.daten.guthaben > 0 && !('hinweis' in physio.daten) && !('guthaben_vorhanden_eur' in physio.daten));
});

test('Gespeicherter unmöglicher Vermerk (30 von 10): anhalten statt rechnen, eigener Betrag geht', async () => {
  const falsch = { hinweise: VERMERK.replace('3 Einheit(en)', '30 Einheit(en)') };
  setze(verordnung(ZWEI, falsch));
  const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 5, vorschau: true });
  assert.deepEqual([r.status, r.daten.code], [422, 'ALTSYSTEM_VERMERK_UNMOEGLICH'], r.text);
  assert.equal((await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neuer_betrag_eur: 38, vorschau: true })).status, 200);
  const rechnung = await ruf('GET', `/prescription/${ID}/zuzahlungsrechnung`);
  assert.equal(rechnung.status, 422, rechnung.text);
  assert.match(rechnung.text, /30 Einheiten/);
  assert.deepEqual(lage.geschrieben, []);
  const supabase = /** @type {any} */ (createClient('http://ergo-begonnen.synthetic.invalid', 'synthetic-service-key', { auth: { persistSession: false } }));
  const offen = await ladeOffenePosten({ supabase, tenantId: 'inhaber', heute: '2026-10-30' });
  assert.deepEqual([offen.posten, offen.ungeklaert.map(u => u.id)], [[], [ID]]);
  assert.equal(leistungsstand(verordnung(ZWEI, falsch), [], '2026-10-30').erbracht, 2, 'die Liste bleibt lesbar');
  assert.match(String(hindernis(verordnung(ZWEI, { ...falsch, status: 'completed' }), '2026-10-30')), /Vermerk/);
  assert.equal(hindernis(verordnung(ZWEI, { ...falsch, status: 'completed' })), null, 'in der Liste bleibt sie sichtbar');
  assert.equal(hindernis(verordnung(ZWEI, { status: 'completed' }), '2026-10-30'), null);
});

test('Einzelner Satz ohne Import: gerechnet wird ohne alte Einheiten', () => {
  const satz = VERMERK.slice(VERMERK.indexOf('Teilweise'));
  assert.equal(leistungsstand(verordnung(ZWEI, { hinweise: satz }), [], '2026-10-30').erbracht, 2);
  // Ohne alte Einheiten sind die drei übrigen geplant: gleicher Betrag, aber keine Sperre wegen des fehlenden ersten Tags.
  assert.equal(betrag(verordnung(ZWEI, { hinweise: `Ziel: Greifen. ${VERMERK}`, behandlungsbeginn: null }), 5), 39.65);
});

test('Korrektur: Physio mit übernommenem Betrag rechnet wie bisher ohne ihn', async () => {
  setze(verordnung(ZWEI, { therapie_bereich: 'physio', heilmittel_position: 'X0501' }), 10);
  const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 2, vorschau: true });
  assert.equal(r.daten.saldo_eur, 10, r.text);
});

test('Korrektur nach Einheiten: Doppelbehandlung mit ungerader alter Zahl, Hausbesuch je alter Behandlung', () => {
  assert.equal(betrag(verordnung(['2026-10-26'], { doppelbehandlung: true }), 5), 39.65);
  const ohne = betrag(verordnung(ZWEI), 5);
  // 3 alte Behandlungen mit Hausbesuch, die 2 neuen ohne: der Unterschied ist genau dreimal der Hausbesuch-Anteil.
  const einer = betrag(verordnung([], { hausbesuch: true, hausbesuch_ort: 'haeuslich' }), 1) - betrag(verordnung([]), 1);
  assert.ok(einer > 0);
  assert.equal(Math.round((betrag(verordnung(ZWEI, { hausbesuch: true, hausbesuch_ort: 'haeuslich' }), 5) - ohne) * 100), Math.round(einer * 300));
});

test('Korrektur: Betrag nicht bestimmbar (erster Tag fehlt oder vor dem Vertragspreis) → Klartext, eigener Betrag geht', async () => {
  for (const [beginn, satz] of [[null, /erste Behandlungstag im alten System fehlt/], ['2026-06-24', /24\.06\.2026.*kein Vertragspreis/]]) {
    setze(verordnung(ZWEI, { behandlungsbeginn: beginn, ausstellungsdatum: '2026-06-20' }));
    const r = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neue_einheiten: 5, vorschau: true });
    assert.deepEqual([r.status, r.daten.code], [422, 'ALTSYSTEM_BETRAG_OFFEN'], r.text);
    assert.match(r.daten.error, /** @type {RegExp} */ (satz));
    const vonHand = await ruf('POST', '/zuzahlung/korrektur', { prescription_id: ID, neuer_betrag_eur: 38, vorschau: true });
    assert.deepEqual([vonHand.status, vonHand.daten.restforderung], [200, 10.21], vonHand.text);
  }
});

test('Zuzahlungsrechnung nach Abbruch: 3 Zeilen „früher erbracht“ ohne Datum, 2 mit Datum, bereits gezahlt und Rest', async () => {
  setze(verordnung(ZWEI));
  const r = await ruf('GET', `/prescription/${ID}/zuzahlungsrechnung`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.text.match(/früher erbracht/g)?.length, 3);
  assert.equal(r.text.match(/<td>2[68]\.10\.2026<\/td>/g)?.length, 2);
  for (const zahl of ['39,65', '27,79', '11,86']) assert.ok(r.text.includes(zahl), zahl);
  assert.ok(!r.text.includes('05.10.2026'), 'für alte Einheiten kein Leistungstag behauptet');
  const beleg = lage.geschrieben.find(g => g.pfad.endsWith('/invoices'))?.body;
  assert.deepEqual([beleg.total_patient, beleg.leistung_von, beleg.leistung_bis], [39.65, '2026-10-26', '2026-10-28']);
});

test('Quittung nach Abbruch: alte Einheiten gelistet, erhalten 27,79 € alt und 11,86 € neu', async () => {
  setze(verordnung(ZWEI, { zuzahlung_kassiert_am: '2026-10-28T10:00:00Z' }), 11.86);
  const r = await ruf('GET', `/prescription/${ID}/rechnung?type=rzg_quittung`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.text.match(/früher erbracht/g)?.length, 3);
  for (const satz of ['11,86', 'Bereits früher gezahlt oder verrechnet', '27,79']) assert.ok(r.text.includes(satz), satz);
  assert.ok(!/Noch nicht gezahlt|Mehr gezahlt/.test(r.text), 'die Zeilen gehen auf');
});

test('Extern abgerechnet: alte Einheiten zählen als erbracht, ihr letzter Tag begrenzt das Datum', () => {
  assert.deepEqual(leistungsstand(verordnung(ZWEI), [], '2026-10-30'), { erbracht: 5, verordnet: 10, letzte: '2026-10-28', offen: true });
  assert.deepEqual(leistungsstand(verordnung([]), [], '2026-10-30'), { erbracht: 3, verordnet: 10, letzte: '2026-10-12', offen: true });
  const sieben = ['19', '20', '21', '22', '23', '26', '27'].map(t => `2026-10-${t}`);
  assert.deepEqual(leistungsstand(verordnung(sieben), [], '2026-10-30'), { erbracht: 10, verordnet: 10, letzte: '2026-10-27', offen: false });
  assert.equal(leistungsstand(verordnung([], { therapie_bereich: 'physio', heilmittel_position: 'X0501' }), [], '2026-10-30').erbracht, 0);
});

test('Offene Posten: die begonnene Verordnung zählt ab dem ersten alten Behandlungstag', async () => {
  const supabase = /** @type {any} */ (createClient('http://ergo-begonnen.synthetic.invalid', 'synthetic-service-key', { auth: { persistSession: false } }));
  const lade = async () => (await ladeOffenePosten({ supabase, tenantId: 'inhaber', heute: '2026-10-30' }));
  setze(verordnung(ZWEI));
  assert.deepEqual((await lade()).posten.map(p => [p.gesamt, p.betrag, p.datum]), [[11.86, 11.86, '2026-10-05']]);
  setze(verordnung([], { status: 'active' }));   // läuft weiter, noch kein Praxura-Termin: 69,30 − 27,79
  assert.deepEqual((await lade()).posten.map(p => p.betrag), [41.51]);
  setze(verordnung([], { zuzahlung_altsystem_eur: 69.3 }));   // zu viel kassiert ist keine Forderung
  assert.deepEqual((await lade()).posten, []);
  setze(verordnung(ZWEI, { behandlungsbeginn: null }));       // nicht bestimmbar: ungeklärt statt 0 €
  const offen = await lade();
  assert.deepEqual([offen.posten, offen.ungeklaert.map(u => u.id)], [[], [ID]]);
});
