import test from 'node:test';
import assert from 'node:assert/strict';
import { alterText, bucheZahlung, hinweiseAus, ladeOffenePosten, offenePostenHtml, offeneTeileText } from './offene-posten.js';

const p = (/** @type {any} */ extra = {}) => ({ art: 'rechnung', id: 'r1', bezeichnung: 'Privatrechnung', nummer: 'RE-1', patient_id: 'l1', patient: 'Test, A', datum: '2026-12-01', tage: 13, gesamt: 100, bezahlt: 40, betrag: 60, ...extra });
/** @param {any[]} posten @param {any} [extra] @returns {any} */
const daten = (posten, extra = {}) => {
  const summe = (/** @type {any[]} */ l) => ({ anzahl: l.length, summe: l.reduce((s, x) => s + x.betrag, 0) });
  const von = (/** @type {string} */ art) => summe(posten.filter((x) => x.art === art));
  return { posten, summen: { gesamt: summe(posten), rechnung: von('rechnung'), ausfall: von('ausfall'), zuzahlung: von('zuzahlung') }, ungeklaert: 0, zuzahlung_extern: false, nur_eigene_standorte: false, mehrere_standorte: false, ...extra };
};
const GEMISCHT = daten([p(), p({ art: 'ausfall', id: 'a1', bezeichnung: 'Ausfallrechnung', nummer: 'AF-0001', bezahlt: 0, gesamt: 35, betrag: 35 }), p({ art: 'zuzahlung', id: 'z1', bezeichnung: 'Zuzahlung', nummer: null, bezahlt: 0, gesamt: 18.88, betrag: 18.88 })]);

test('Liste: Summe, Rest, Alter und Knopf je Posten', () => {
  const html = offenePostenHtml(GEMISCHT);
  assert.match(html, /113,88 €/);
  assert.match(html, /40,00 € von 100,00 € bezahlt/);
  assert.match(html, /13 Tage/);
  for (const k of ['rechnung:r1', 'ausfall:a1', 'zuzahlung:z1']) assert.ok(html.includes(`data-op-zahlung="${k}"`), k);
  const ma = offenePostenHtml(GEMISCHT, { istInhaber: false });
  assert.ok(!ma.includes('data-op-zahlung="ausfall:a1"'), 'Ausfall bucht nur der Inhaber (Server: 403)');
  assert.deepEqual([alterText(0), alterText(1), alterText(null)], ['heute', '1 Tag', '—']);
});

test('Liste: Filter mit eigener Summe, lange Listen gekürzt, leer, Text maskiert', () => {
  const html = offenePostenHtml(GEMISCHT, { filter: 'zuzahlung' });
  assert.match(html, /Summe dieser Auswahl: <strong>18,88 €/);
  assert.ok(!html.includes('rechnung:r1'));
  const viele = daten(Array.from({ length: 30 }, (_, i) => p({ id: `r${i}` })));
  assert.equal(offenePostenHtml(viele).match(/data-op-zahlung/g)?.length, 25);
  assert.match(offenePostenHtml(viele), /Alle 30 anzeigen/);
  assert.equal(offenePostenHtml(viele, { alle: true }).match(/data-op-zahlung/g)?.length, 30);
  assert.match(offenePostenHtml(daten([])), /Nichts offen/);
  assert.ok(!offenePostenHtml(daten([p({ patient: '<img src=x>' })])).includes('<img'));
});

test('Hinweise: was in der Summe fehlt, steht da', () => {
  assert.deepEqual(hinweiseAus(daten([])), []);
  assert.match(hinweiseAus(daten([], { ungeklaert: 1 }))[0], /1 Verordnung /);
  assert.match(hinweiseAus(daten([], { ungeklaert: 2 }))[0], /2 Verordnungen/);
  assert.match(hinweiseAus(daten([], { zuzahlung_extern: true }))[0], /anderen System/);
  assert.deepEqual(hinweiseAus(daten([], { nur_eigene_standorte: true, mehrere_standorte: true })), ['Nur Posten Ihrer Standorte.']);
});

test('Auswertung: Aufschlüsselung, unlesbar ist nicht „nichts offen“', () => {
  assert.equal(offeneTeileText({ offen_gesamt_summe: 113.88, offene_rechnungen: 1, offene_zuzahlungen: 2, ausfallrechnungen: { offen: 1 }, zuzahlungen_ungeklaert: 3 }), '1 Rechnung · 2 Zuzahlungen · 1 Ausfallrechnung · 3 nicht berechenbar');
  assert.equal(offeneTeileText({ offen_gesamt_summe: 0 }), 'Nichts offen');
  assert.equal(offeneTeileText({ offen_gesamt_summe: null }), 'nicht verfügbar');
});

test('Zahlung buchen: je Art der vorhandene Weg, Restbetrag und Nachkassieren', async () => {
  /** @type {any[]} */
  const rufe = [];
  const merke = (/** @type {string} */ name) => async (/** @type {any} */ o) => { rufe.push([name, o]); return true; };
  const deps = { apiBase: '/api', token: 't', profile: () => ({}), showToast() {}, starteZahlungseingang: merke('rechnung'), kassiereZuzahlung: merke('zuzahlung'), kassiereAusfall: merke('ausfall') };
  assert.equal(await bucheZahlung(/** @type {any} */ (p()), deps), true);
  await bucheZahlung(/** @type {any} */ (p({ art: 'zuzahlung', id: 'z1', betrag: 8.88, nachkassieren: true })), deps);
  await bucheZahlung(/** @type {any} */ (p({ art: 'ausfall', id: 'a1' })), deps);
  assert.deepEqual(rufe.map(([n]) => n), ['rechnung', 'zuzahlung', 'ausfall']);
  assert.equal(rufe[0][1].invoiceId, 'r1');
  assert.deepEqual(rufe[1][1], { rxId: 'z1', patientId: 'l1', patientName: 'Test, A', betragEur: 8.88, rest: true });
});

test('Laden: 403 = kein Recht, Fehler und kaputte Antwort = Fehler', async () => {
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } };
  const lade = (/** @type {number} */ status, /** @type {any} */ body) => ladeOffenePosten({ supabase, apiBase: '/api', fetchFn: /** @type {any} */ (async () => ({ ok: status < 400, status, json: async () => body })) });
  assert.equal((await lade(200, GEMISCHT)).status, 'ok');
  assert.equal((await lade(403, {})).status, 'kein_recht');
  assert.equal((await lade(500, {})).status, 'fehler');
  assert.equal((await lade(200, { posten: [] })).status, 'fehler');
});
