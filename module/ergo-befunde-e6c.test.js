// E6c (24.12.2026): Vorschau aus der Kassendatei (B2), Begleitzettel neu erzeugen (B4), echte Nummern für Menschen (B6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { serverBetraegeUebernehmen, baueGruppen, auswahlStand, einstiegZahlen, einstiegText, ansichtNachErstellung, betragFehltHtml } from './abrechnung-auswahl.js';
import { begleitzettelFehlt, aktionenHtml } from './abrechnung-detail.js';
import { begleitzettelHinweisHtml, erzeugeBegleitzettel } from './begleitzettel-neu.js';
import { heilmittelText, positionText } from './heilmittel-anzeige.js';
import { formatMultiHeilmittelTitel } from './heilmittel-kuerzel.js';
import { fuelleBelegPositionen } from './rechnung-druck.js';
import { positionsnummerFuer, leistungFuerMenschen, heilmittelText as serverText } from '../api-backend/billing/codes/fachbereich.js';

const zeile = (id, fachbereich, extra = {}) => ({ id, ik: '108310400', iks: ['108310400'], bereich: 'physio', fachbereich, positionBekannt: true,
  brutto: 592.7, zuzahlung: 74.3, soll: 518.4, ...extra });
const DATEI = { a: { brutto: 592.7, soll: 74.3, datei: { brutto: 592.7, zuzahlung: 74.3 } }, b: { brutto: 779.8, soll: 93, datei: { brutto: 779.8, zuzahlung: 93 } } };

test('B2 Ergo: die Vorschau zeigt die Beträge der Kassendatei, Hausbesuch eingeschlossen', async () => {
  // Fall B steht im Browser ohne Hausbesuch da, Fall A mit einer unbekannten Position.
  const zeilen = [zeile('a', 'ergo', { positionBekannt: false, brutto: 0, zuzahlung: 0, soll: 0 }), zeile('b', 'ergo', { brutto: 611.4, zuzahlung: 76.1, soll: 535.3 })];
  await serverBetraegeUebernehmen(zeilen, async id => DATEI[id]);
  assert.deepEqual(zeilen.map(z => [z.brutto, z.zuzahlung, z.soll, z.betragFehlt]), [[592.7, 74.3, 518.4, false], [779.8, 93, 686.8, false]]);
});

test('B2 Ergo: gezeigt wird die Datei, nicht der von Hand korrigierte Anspruch', async () => {
  const z = zeile('a', 'ergo');
  await serverBetraegeUebernehmen([z], async () => ({ brutto: 592.7, soll: 50, datei: { brutto: 592.7, zuzahlung: 74.3 } }));
  assert.deepEqual([z.zuzahlung, z.soll], [74.3, 518.4]);
});

test('B2 Ergo und Logo: ohne Antwort des Servers „Betrag nicht verfügbar“, nirgends eine Teilsumme', async () => {
  for (const antwort of [{ ladefehler: {} }, { unbekannt: true }, { brutto: 1, soll: 1 }, { brutto: 1, soll: 1, datei: null }, null]) {
    for (const bereich of ['ergo', 'logo']) {
      const zeilen = [zeile('a', bereich), zeile('b', bereich)];
      await serverBetraegeUebernehmen(zeilen, async id => id === 'a' ? DATEI.a : antwort);
      assert.deepEqual([zeilen[1].betragFehlt, zeilen[1].brutto, zeilen[1].soll], [true, 0, 0]);
      const gruppen = baueGruppen(zeilen);
      assert.equal(gruppen[0].betragFehlt, true);
      assert.equal(auswahlStand(gruppen, new Set(['a', 'b'])).betragFehlt, true);
      assert.equal(auswahlStand(gruppen, new Set(['a'])).betragFehlt, undefined, 'nur Zeilen mit Betrag gewählt');
      assert.equal(einstiegText({ ...einstiegZahlen(gruppen), klaeren: 0 }), '2 bereit · Betrag nicht verfügbar');
    }
  }
});

test('P2 Physio: über der Höchstmenge steht der Satz der Kassendatei statt eines Betrags; ein offener Punkt ist nur ein Hinweis', async () => {
  const zeilen = [zeile('a', 'physio'), zeile('b', 'physio'), zeile('c', 'physio')];
  await serverBetraegeUebernehmen(zeilen, async id => ({
    a: { brutto: 237.04, soll: 33.68, datei: null, dateiGrund: 'Für WS sind höchstens 6 Einheiten abrechenbar.', dateiCode: 'PHYSIO_UEBER_HOECHSTMENGE' },
    b: { brutto: 177.78, soll: 27.76, datei: null, dateiGrund: 'Anderer Grund, wie bisher nur in der Vorprüfung.' },
    c: { brutto: 177.78, soll: 27.76, datei: { brutto: 177.78, zuzahlung: 27.76 }, dateiHinweise: ['Bitte klären.'] } })[id]);
  assert.deepEqual([zeilen[0].betragFehlt, zeilen[0].brutto, zeilen[0].zuzahlung, zeilen[0].soll], [true, 0, 0, 0]);
  assert.match(betragFehltHtml(zeilen[0]), /höchstens 6 Einheiten/);
  assert.equal(baueGruppen(zeilen)[0].betragFehlt, true, 'nirgends eine Teilsumme');
  for (const z of zeilen.slice(1)) assert.deepEqual([z.betragFehlt, z.betragGrund, z.brutto, z.zuzahlung, z.soll], [undefined, undefined, 177.78, 27.76, 150.02]);
  assert.deepEqual([zeilen[1].hinweise, zeilen[2].hinweise], [undefined, [{ art: 'warn', text: 'Bitte klären.' }]]);
});

test('E6d Ergo und Logo: hält die Kassendatei an, steht der Grund an der Zeile; sonst keiner', async () => {
  const grund = 'Volljährigkeit zwischen den Leistungen. <Bitte> klären.';
  for (const bereich of ['ergo', 'logo']) {
    const zeilen = [zeile('a', bereich), zeile('b', bereich), zeile('c', bereich), zeile('d', 'physio')];
    await serverBetraegeUebernehmen(zeilen, async id => ({ a: DATEI.a, b: { soll: 41.51, brutto: 592.7, datei: null, dateiGrund: grund }, c: { ladefehler: {} }, d: { brutto: 1, soll: 1, datei: null, dateiGrund: grund } })[id]);
    assert.deepEqual(zeilen.map(z => z.betragGrund), [undefined, grund, undefined, undefined]);
    assert.deepEqual(zeilen.map(z => z.betragFehlt), [false, true, true, undefined]);
    const html = betragFehltHtml(zeilen[1], esc);
    assert.match(html, /Volljährigkeit zwischen den Leistungen\. &lt;Bitte/);
    assert.equal(betragFehltHtml(zeilen[0]) + betragFehltHtml(zeilen[2]) + betragFehltHtml(zeilen[3]), '');
  }
  assert.match(readFileSync(new URL('./abrechnung-auswahl.js', import.meta.url), 'utf8'), /betragText\(z\.soll, z\.betragFehlt\)\)\}\$\{betragFehltHtml\(z\)\}/, 'steht in der Betragszelle');
});

test('B2 Physio: Beträge und Verhalten bei Fehler wie bisher', async () => {
  const p = (id, x = {}) => ({ ...zeile(id, 'physio'), brutto: 304.7, zuzahlung: 45.5, soll: 259.2, ...x });
  const zeilen = [p('a'), p('b'), p('c'), p('d', { positionBekannt: false })];
  const gefragt = [];
  await serverBetraegeUebernehmen(zeilen, async id => { gefragt.push(id); return { a: { brutto: 304.7, soll: 45.5, datei: { brutto: 1, zuzahlung: 1 } }, b: { ladefehler: {} }, c: { unbekannt: true } }[id]; });
  for (const z of zeilen) assert.deepEqual([z.brutto, z.zuzahlung, z.soll, z.betragFehlt], [304.7, 45.5, 259.2, undefined], z.id);
  assert.deepEqual(gefragt.sort(), ['a', 'b', 'c']);
});

const esc = (/** @type {unknown} */ s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

test('B4 nach dem Erstellen: Hinweis mit „Neu erzeugen“, die Ansicht bleibt stehen', () => {
  const html = begleitzettelHinweisHtml({ abrechnungId: 'ab"1', begleitzettelFehler: 'x' }, esc);
  assert.match(html, /Begleitzettel konnte nicht gespeichert werden\./);
  assert.match(html, /<button[^>]*class="ab-begleit-neu[^>]*data-id="ab&quot;1"[^>]*>Neu erzeugen<\/button>/);
  assert.equal(begleitzettelHinweisHtml({ abrechnungId: 'ab-1' }, esc), '');
  assert.equal(ansichtNachErstellung(1, 1), null);
});

test('B4 Bisherige Abrechnungen: Knopf nur, wenn der Zettel wirklich fehlt', () => {
  const ab = { id: 'ab-1', status: 'draft', storage_path: 'o/a.dta', begleitzettel_path: null, test_indicator: false };
  assert.equal(begleitzettelFehlt(ab), true);
  assert.match(aktionenHtml(ab), /Begleitzettel konnte nicht gespeichert werden\.[\s\S]*data-ab-akt="begleit-neu"[^>]*>Neu erzeugen/);
  for (const anders of [{ begleitzettel_path: 'o/b.html' }, { storage_path: null }, { status: 'verworfen' }]) {
    assert.equal(begleitzettelFehlt({ ...ab, ...anders }), false, JSON.stringify(anders));
    assert.doesNotMatch(aktionenHtml({ ...ab, ...anders }), /begleit-neu/);
  }
});

test('B4 Neu erzeugen: ruft den Weg des Servers und gibt dessen Meldung weiter', async () => {
  const alt = globalThis.fetch; const rufe = [];
  const supabase = { auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } };
  const antworten = [new Response(JSON.stringify({ ok: true, begleitzettelPath: 'o/b.html' })), new Response(JSON.stringify({ error: 'Begleitzettel konnte nicht gespeichert werden.' }), { status: 502 })];
  globalThis.fetch = /** @type {any} */ (async (url, init) => { rufe.push([url, init.method, init.headers.Authorization]); return antworten.shift(); });
  try {
    const p = { supabase, apiBase: '/api', abrechnungId: 'ab-1' };
    assert.equal(await erzeugeBegleitzettel(p), 'o/b.html');
    await assert.rejects(erzeugeBegleitzettel(p), /Begleitzettel konnte nicht gespeichert werden\./);
    assert.deepEqual(rufe[0], ['/api/billing/abrechnung/ab-1/begleitzettel', 'POST', 'Bearer tok']);
  } finally { globalThis.fetch = alt; }
});

test('B4 Begleitzettel kommt als Datei: der Speicher liefert HTML als text/plain aus', () => {
  const quelle = readFileSync(new URL('./abrechnung-detail.js', import.meta.url), 'utf8');
  assert.match(quelle, /case 'begleit':\s+return downloadAbrechnungFile\(ab\.begleitzettel_path, null, 'begleit', `Begleitzettel_[^`]+\.html`\)/);
});

test('B6 Nummer und Text für Menschen: gleiche Regel wie der Server, Physio und Podologie unverändert', () => {
  for (const [bereich, code] of [['ergo', 'X4102'], ['ergo', 'X9953'], ['ergotherapie', 'X9952'], ['logo', 'X3103'], ['stimme', 'X9901'], ['ergo', '54102'], ['ergo', '64102']]) {
    assert.equal(positionText(code, bereich), leistungFuerMenschen(bereich, { position: code }).position, `${bereich} ${code}`);
  }
  assert.equal(positionText('X4102'), positionsnummerFuer('ergo', 'X4102'));
  for (const code of ['X0501', 'X9950', '78010', '20501', '']) assert.equal(positionText(code, 'physio'), code);
  assert.equal(positionText(null), '');
  for (const f of [heilmittelText, serverText]) {
    assert.equal(f('X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung'), 'Motorisch-funktionelle Behandlung: Einzelbehandlung');
    assert.equal(f('X0501 – Krankengymnastik'), 'X0501 – Krankengymnastik');
    assert.equal(f(null), '');
  }
});

test('B6 Karte: Name statt „X4104“, wenn der Katalog den Code nicht kennt', () => {
  assert.equal(formatMultiHeilmittelTitel({ heilmittel: 'X4104 – Hirnleistungstraining', heilmittel_position: 'X4104' }, {}), 'Hirnleistungstraining');
  assert.equal(formatMultiHeilmittelTitel({ heilmittel_position: 'X4104' }, {}), '54104');
  assert.equal(formatMultiHeilmittelTitel({ heilmittel_items: [{ code: 'X4104', bezeichnung: 'X4104 – Hirnleistungstraining', einheiten: 5 }, { code: 'X4102', einheiten: 5 }] }, {}), 'Hirnleistungstraining 5 · 54102 5');
  assert.equal(formatMultiHeilmittelTitel({ heilmittel: 'X4104 – Hirnleistungstraining' }, {}), 'Hirnleistungstraining');
  assert.equal(formatMultiHeilmittelTitel({ heilmittel: 'X9999 – Unbekannt' }, {}), 'X9999 – Unbekannt', 'Physio wie bisher');
});

test('B6 Rechnung: Position ohne vorangestellten Code', () => {
  const nodes = new Map();
  const alt = globalThis.document;
  globalThis.document = /** @type {any} */ ({ getElementById: id => { if (!nodes.has(id)) nodes.set(id, { style: {}, textContent: '', innerHTML: '' }); return nodes.get(id); } });
  try {
    fuelleBelegPositionen({ invoice_type: 'privat', line_items: [{ title: 'X4102 – Motorisch', quantity: 1, unit_price: 1 }, { title: 'X0501 – KG', quantity: 1, unit_price: 1 }] },
      { formatEur: n => String(n), escapeHtml: s => s, aggregateInvLines: x => x });
    assert.match(nodes.get('invvLineBody').innerHTML, /<td>Motorisch<\/td>/);
    assert.match(nodes.get('invvLineBody').innerHTML, /<td>X0501 – KG<\/td>/);
  } finally { globalThis.document = alt; }
});
