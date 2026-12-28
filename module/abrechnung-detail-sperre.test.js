// SK0: gesperrte Belege sind nicht auswählbar, nennen den Grund und führen zum Betrag.
import { test } from 'node:test';
import assert from 'node:assert/strict';
const els = {};
const mk = (id) => (els[id] ||= { id, dataset: {}, style: {}, innerHTML: '', textContent: '', querySelectorAll: () => [], addEventListener() {} });
globalThis.document = { getElementById: mk, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
globalThis.window = { open() {}, addEventListener() {} };
let zeilen = [];
globalThis.fetch = async () => ({ ok: true, json: async () => ({ abrechnung: { id: 'a1', status: 'rejected', dateiname: 'TSOL1', betriebsart: 'echt' }, gruppen: [{ einzel_rechnungsnummer: '1', zeilen, netto_eur: 1 }], zeilen, geld: {} }) });
const m = await import('./abrechnung-detail.js');
/** @type {any[]} */
const geoeffnet = [];
m.initAbrechnungDetail({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 't' } } }) } }, apiBase: 'http://x',
  // wie in dashboard.js: verträgt keine Zahlen
  escapeHtml: s => !s ? '' : s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'), showToast() {}, nachDownload: async () => {}, aktionen: { verordnungStatus: (/** @type {string} */ id, /** @type {() => any} */ onFertig) => geoeffnet.push([id, onFertig]) } });

const zeile = (id, extra = {}) => ({ id, status: 'abgesetzt', prescription_id: 'v', belegnummer: `B-${id}`, einzel_rechnungsnummer: '1', therapie_bereich: 'physio', netto_eur: 70.01, absetzung_eur: 70.01, ...extra });
const sperre = { code: 'TEILABSETZUNG_NICHT_UNTERSTUETZT', error: 'Beleg B-z1: Nur ein Teil <b>', hinweis: 'Nur ein Teil <b>' };
const zeige = async (...z) => { zeilen = z; await m.zeigeAbrechnungDetail('a1'); return els.abDetailContent.innerHTML; };

test('gesperrt: keine Auswahl, kein VKZ-01-Knopf, Hinweis und Betrag-Knopf; frei bleibt auswählbar', async () => {
  const html = await zeige(zeile('z1', { absetzung_eur: 26.67, korrektur_sperre: sperre }), zeile('z2'));
  assert.ok(!html.includes('class="ab-kor-check" data-id="z1"'));
  assert.ok(html.includes('class="ab-kor-check" data-id="z2"'));
  assert.ok(!html.includes('ab-kor-check" data-id="z2" checked'), 'nichts vorausgewählt');
  assert.match(html, /data-ab-gesperrt="z1"/);
  assert.match(html, /Korrektur gesperrt\.<\/strong> Nur ein Teil &lt;b&gt;/);
  assert.match(html, /data-ab-akt="absetzung-erfassen" data-id="z1"/);
  assert.ok(!html.includes('data-ab-akt="vkz01-ausnahme" data-id="z1"'));
  assert.ok(html.includes('data-ab-akt="vkz01-ausnahme" data-id="z2"'));
  assert.match(html, /<option value="urbelege_fehlten">/);
});

test('alles gesperrt: kein Korrekturknopf, aber der Weg zum Betrag', async () => {
  const html = await zeige(zeile('z1', { absetzung_eur: 0, korrektur_sperre: { ...sperre, code: 'ABSETZUNG_BETRAG_FEHLT' } }));
  assert.ok(!html.includes('data-ab-akt="korrektur"'));
  assert.match(html, /Betrag erfassen<\/button>/);
  assert.match(html, /data-kassenanteil="70.01"/);
});

test('kein Verweis auf Papier oder Kassenportal, eingetragener Betrag bleibt änderbar', async () => {
  const html = await zeige(zeile('z1'), zeile('z2', { belegnummer: null }));
  // Der Nachforderungs-Abschnitt nennt Papier nur verneinend (SN B5, Wortlaut der Fachabnahme); alles andere bleibt geprüft.
  assert.doesNotMatch(html.replace('nicht die Verordnung auf Papier.', ''), /Papier|Kassenportal/);
  assert.match(html, /Betrag ändern<\/button>/);
});

test('K4: auch die gesperrte VKZ-01-Zeile nennt den Weg zum Betrag', async () => {
  const html = await zeige(zeile('z1', { absetzung_eur: 0, korrektur_sperre: { ...sperre, code: 'ABSETZUNG_BETRAG_FEHLT' } }));
  const vkz01 = html.split('data-vkz01-zeile="z1"')[1];
  assert.ok(vkz01, 'die Zeile ist sichtbar');
  assert.match(vkz01, /data-ab-akt="absetzung-erfassen" data-id="z1"/);
});

test('Podologie: neben der Korrektur führt ein Knopf zum Statusdialog der Verordnung, erst der Betrag, dann der Status', async () => {
  const podo = (/** @type {string} */ id, extra = {}) => zeile(id, { therapie_bereich: 'podo', prescription_id: `v-${id}`, uri_sammel: 'x', ...extra });
  const html = await zeige(podo('z1'), podo('z2', { absetzung_eur: 0, korrektur_sperre: { ...sperre, code: 'ABSETZUNG_BETRAG_FEHLT' } }), zeile('z3'));
  assert.match(html, /data-ab-akt="verordnung-status" data-id="v-z1"/);
  assert.match(html, /class="ab-kor-check" data-id="z1"/, 'der Regelfall steht daneben');
  assert.ok(!html.includes('data-ab-akt="verordnung-status" data-id="v-z2"'), 'zuerst den Betrag klären');
  assert.ok(!html.includes('data-ab-akt="vkz01-ausnahme" data-id="z1"'), 'der Weg über die Route gilt nicht für Podologie');
  assert.ok(html.includes('data-ab-akt="vkz01-ausnahme" data-id="z3"') && !html.includes('data-id="v"'), 'die anderen Bereiche bleiben beim eigenen Knopf');
});

test('Podologie: der Knopf öffnet den Statusdialog dieser Verordnung, danach lädt die Abrechnung neu', async () => {
  /** @type {Array<() => any>} */ const klicks = [];
  const knopf = { dataset: { abAkt: 'verordnung-status', id: 'v-z1' }, addEventListener: (/** @type {string} */ _t, /** @type {any} */ f) => klicks.push(f) };
  mk('abDetailContent').querySelectorAll = (/** @type {string} */ s) => (s === '[data-ab-akt]' ? [knopf] : []);
  await zeige(zeile('z1', { therapie_bereich: 'podo', prescription_id: 'v-z1' }));
  for (const f of klicks) await f();
  mk('abDetailContent').querySelectorAll = () => [];
  assert.deepEqual(geoeffnet.map(([id]) => id), ['v-z1']);
  els.abDetailContent.innerHTML = '';
  await geoeffnet[0][1]();
  assert.match(els.abDetailContent.innerHTML, /data-ab-akt="verordnung-status"/);
});

test('Podologie „Teilabsetzung" mit vollem Betrag: der Text nennt zuerst „Absetzung", dann „In Behandlung"', async () => {
  const podo = (/** @type {string} */ status) => zeige(zeile('z1', { therapie_bereich: 'podo', prescription_id: 'v-z1', status }));
  assert.match(await podo('teilabgesetzt'), /Status zuerst auf „Absetzung" setzen, dann auf „In Behandlung" und den Grund wählen/);
  const html = await podo('abgesetzt');
  assert.match(html, /Status auf „In Behandlung" setzen und den Grund wählen/);
  assert.doesNotMatch(html, /zuerst auf „Absetzung"/);
});
