// Mehrere Rechnungen in einer Datei: Die Zahlung landet bei der gewählten Rechnung, auch wenn zwei alte beide :0 heißen.
// Dazu der Hinweis auf nicht gespeicherte Belegnummern.
import { test } from 'node:test';
import assert from 'node:assert/strict';
/** @type {Record<string, any>} */
const els = {};
const mk = (/** @type {string} */ id) => (els[id] ||= { id, dataset: {}, style: {}, innerHTML: '', textContent: '', value: '', querySelectorAll: () => [], addEventListener() {}, focus() {} });
globalThis.document = /** @type {any} */ ({ getElementById: mk, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} });
globalThis.window = /** @type {any} */ ({ open() {}, addEventListener() {} });
/** @type {any} */ let antwort = {};
/** @type {any} */ let nachtrag = { ok: true, nachgetragen: 1, offen: 0 };
/** @type {Array<{ url: string, body: any }>} */ const gesendet = [];
globalThis.fetch = /** @type {any} */ (async (/** @type {string} */ url, /** @type {any} */ o = {}) => {
  if (o.method === 'POST') gesendet.push({ url, body: o.body ? JSON.parse(o.body) : null });
  return { ok: true, json: async () => (/nachtragen$/.test(url) ? nachtrag : o.method === 'POST' ? { ok: true } : antwort) };
});
const m = await import('./abrechnung-detail.js');
/** @type {any} */ let modal = null;
/** @type {any[]} */ const toasts = [];
m.initAbrechnungDetail({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } }, apiBase: 'http://x',
  escapeHtml: (/** @type {any} */ s) => !s ? '' : s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  showToast: (/** @type {any[]} */ ...a) => toasts.push(a), showHtmlModal: (/** @type {any} */ o) => { modal = o; }, nachDownload: async () => {}, aktionen: {} });

/** @param {string} nr @param {string} karte */
const gruppe = (nr, karte) => ({ einzel_rechnungsnummer: nr, karten_ik: karte, netto_eur: 10, brutto_eur: 10, zuzahlung_eur: 0, absetzung_eur: 0,
  zeilen: [{ id: `z-${karte}`, status: 'eingereicht', belegnummer: 'B', einzel_rechnungsnummer: nr, karten_ik: karte, netto_eur: 10 }] });
/** Zeigt die Datei und drückt den Knopf dieser Aktion. @param {any} daten @param {string} akt */
async function druecke(daten, akt) {
  antwort = { abrechnung: { id: 'a1', status: 'accepted', dateiname: 'ESOL1', betriebsart: 'echt', zaa_uploaded_at: null }, geld: {}, ...daten, zeilen: daten.gruppen.flatMap((/** @type {any} */ g) => g.zeilen) };
  /** @type {Array<() => any>} */ const klicks = [];
  const knopf = { dataset: { abAkt: akt }, disabled: false, textContent: 'x', addEventListener: (/** @type {string} */ _t, /** @type {any} */ f) => klicks.push(f) };
  mk('abDetailContent').querySelectorAll = (/** @type {string} */ s) => (s === '[data-ab-akt]' ? [knopf] : []);
  await m.zeigeAbrechnungDetail('a1');
  const html = els.abDetailContent.innerHTML;
  mk('abDetailContent').querySelectorAll = () => [];
  for (const f of klicks) await f();
  return html;
}
/** @param {any[]} gruppen @returns {Promise<Array<[string, string]>>} Wert und Text der Auswahl */
async function auswahl(gruppen) {
  modal = null;
  await druecke({ gruppen }, 'zahlung-erfassen');
  return [...modal.html.matchAll(/<option value="([^"]*)">([^<]*)<\/option>/g)].map(o => [o[1], o[2]]);
}
/** @param {string} wert */
async function bucheAuf(wert) {
  gesendet.length = 0;
  Object.assign(mk('abZahlBetrag'), { value: '40' }); Object.assign(mk('abZahlDatum'), { value: '2026-12-20' });
  Object.assign(mk('abZahlRechnung'), { value: wert }); Object.assign(mk('abZahlNotiz'), { value: '' });
  await modal.onConfirm();
  return gesendet[0].body;
}

test('Zahlung: zwei alte Rechnungen :0 sind getrennt wählbar und kommen getrennt beim Server an', async () => {
  const o = await auswahl([gruppe('0', '101000001'), gruppe('0', '101000002')]);
  assert.equal(o.length, 3, 'ganze Datei und zwei Rechnungen');
  assert.equal(new Set(o.map(([w]) => w)).size, 3, 'jede Auswahl hat einen eigenen Wert');
  assert.match(o[2][1], /101000002/);
  const zweite = await bucheAuf(o[2][0]);
  assert.deepEqual([zweite.einzelRechnungsnummer, zweite.kartenIk], ['0', '101000002']);
  const erste = await bucheAuf(o[1][0]);
  assert.deepEqual([erste.einzelRechnungsnummer, erste.kartenIk], ['0', '101000001']);
});

test('Zahlung: neue Rechnungen :1 und :2, „Ganze Datei" bleibt ohne Rechnung', async () => {
  const o = await auswahl([gruppe('1', '101000001'), gruppe('2', '101000002')]);
  assert.match(o[2][1], /Gesamtrechnung 2/);
  const zweite = await bucheAuf(o[2][0]);
  assert.deepEqual([zweite.einzelRechnungsnummer, zweite.kartenIk], ['2', '101000002']);
  const ganze = await bucheAuf(o[0][0]);
  assert.deepEqual([ganze.einzelRechnungsnummer, ganze.kartenIk ?? null], [null, null]);
});

test('Zahlung: bei einer Rechnung keine Auswahl, Buchung ohne Rechnungsnummer wie bisher', async () => {
  assert.deepEqual(await auswahl([gruppe('0', '101000001')]), []);
  assert.equal((await bucheAuf('')).einzelRechnungsnummer, null);
});

test('Belegnummer offen: Hinweis mit Knopf, der Nachtrag ruft den Server und lädt neu', async () => {
  const gruppen = [gruppe('0', '101000001')];
  const ohne = await druecke({ gruppen, belegnummernOffen: { nachholbar: 0, ohneZeile: 0 } }, 'x');
  assert.doesNotMatch(ohne, /belegnummern-nachtragen|Belegnummer noch nicht/);
  gesendet.length = 0; toasts.length = 0;
  const html = await druecke({ gruppen, belegnummernOffen: { nachholbar: 1, ohneZeile: 0 } }, 'belegnummern-nachtragen');
  assert.match(html, /1 Verordnung/);
  assert.match(html, /data-ab-akt="belegnummern-nachtragen"[^>]*>Belegnummer nachtragen</);
  assert.deepEqual(gesendet.map(g => g.url), ['http://x/billing/abrechnung/a1/belegnummern-nachtragen']);
  assert.match(toasts[0][0], /nachgetragen/);
  nachtrag = { ok: true, nachgetragen: 0, offen: 1 }; toasts.length = 0;
  await druecke({ gruppen, belegnummernOffen: { nachholbar: 1, ohneZeile: 0 } }, 'belegnummern-nachtragen');
  assert.equal(toasts[0][1], 'error');
});

test('Belegnummer offen ohne gespeicherte Zeile: Support statt Knopf', async () => {
  const html = await druecke({ gruppen: [], belegnummernOffen: { nachholbar: 0, ohneZeile: 2 } }, 'x');
  assert.match(html, /2 Verordnungen/);
  assert.match(html, /Support/);
  assert.doesNotMatch(html, /belegnummern-nachtragen/);
});

test('Meldung nach dem Erstellen: alte Belege und offene Belegnummern werden beide genannt, anderes nicht', async () => {
  const { altBelegWarnung } = await import('./absetzung-klaeren.js');
  const [alt, offen] = [{ code: 'ALTER_BELEG_NICHT_MARKIERT', text: 'Alter Beleg.' }, { code: 'BELEGNUMMER_OFFEN', text: 'Nummer offen.' }];
  assert.equal(altBelegWarnung({ warnungen: [{ code: 'V:01016', text: 'ICD' }, alt] }), 'Alter Beleg.');
  assert.equal(altBelegWarnung({ warnungen: [offen] }), 'Nummer offen.');
  assert.equal(altBelegWarnung({ warnungen: [alt, offen] }), 'Alter Beleg. Nummer offen.');
  assert.equal(altBelegWarnung({}), '');
});
