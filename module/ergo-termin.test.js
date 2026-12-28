// Ergotherapie in der Terminmaske (E6a): Regelleistungszeit, Leistungszuordnung, Suchwörter, alte Positionen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ERGO_PREISFENSTER } from '../api-backend/billing/codes/ergo_positions.js';
import { pruefeKatalog as serverPruefung } from '../api-backend/ai/validators/katalogRules.js';
import { ERGO_GKV_KATALOG, LOGO_GKV_KATALOG, ergoPosition, ergoRegelzeit, ergoSuchwort } from './ergo-logo-gkv-katalog.js';
import { ergoDauer, heilmittelDerVerordnung, merkeDauerVerordnung } from './termin-dauer.js';
import { passendeLeistungId } from './verordnung-leistung-match.js';
import { loesePosition } from './verordnung-import.js';
import { erbrachteEinheiten } from './zuzahlung-korrektur.js';
import { hausbesuchOrtAusFeld, markiereOffenenOrt, zeigeOrtAlsTitel } from './hausbesuch-ort.js';
import { pruefeKatalog } from './katalog-regeln.js';
import { searchHeilmittel } from '../katalog-suche.js';

/** Supabase-Attrappe: `minuten` = von Hand eingetragene Dauern bisheriger Termine. @param {number[]} minuten */
function db(minuten = []) {
  const abfragen = /** @type {string[]} */ ([]);
  const kette = (/** @type {any} */ data) => {
    const o = /** @type {any} */ ({ then: (/** @type {any} */ f) => f({ data }) });
    for (const m of ['select', 'eq', 'is', 'in', 'not', 'order', 'limit']) o[m] = () => o;
    return o;
  };
  const start = Date.parse('2026-12-01T08:00:00Z');
  const termine = minuten.map((m, i) => ({
    id: `b${i}`, start_time: new Date(start).toISOString(), end_time: new Date(start + m * 60000).toISOString(),
  }));
  return { abfragen, from(/** @type {string} */ t) { abfragen.push(t); return kette(t === 'bookings' ? termine : []); } };
}
/** @param {any} dienst @param {any} rx @param {number[]} [gelernt] */
const dauer = (dienst, rx, gelernt) => ergoDauer({ supabase: db(gelernt), ownerId: 'o1', dienst, rx });
const dienst = (/** @type {string} */ x) => ({ id: `s-${x}`, gkv_position_nr: x, code: 'Kürzel', duration_minutes: 20 });
const verordnung = (/** @type {string|null} */ pos, doppelbehandlung = false) => ({ id: 'rx1', heilmittel_position: pos, doppelbehandlung });

test('Regelleistungszeit = Dauer der Abrechnungsliste, für jede Ergotherapie-Position beider Schreibweisen', () => {
  for (const f of ERGO_PREISFENSTER) for (const p of /** @type {any[]} */ (f.positionen)) {
    const soll = p.x === 'X4002' ? null : p.dauer == null ? undefined : Number(p.dauer);
    assert.equal(ergoRegelzeit(p.x), soll, p.x);
    assert.equal(ergoRegelzeit(p.hpnr), soll, p.hpnr);
  }
});

test('Vorgabe des Auftrags: Einzel 45/60/45/75, Parallel 45/60/45/75, Gruppe 45/60/60/105, Umfeld 120', () => {
  const zeiten = (/** @type {number[]} */ ...n) => n.map(x => ergoRegelzeit(`54${x}`));
  assert.deepEqual(zeiten(102, 103, 104, 105), [45, 60, 45, 75]);
  assert.deepEqual(zeiten(205, 206, 207, 208), [45, 60, 45, 75]);
  assert.deepEqual(zeiten(209, 210, 211, 212), [45, 60, 60, 105]);
  assert.deepEqual(zeiten(107, 108, 109, 112), [120, 120, 120, 120]);
});

test('Physio, Podologie und Logopädie bekommen keinen Ergo-Vorschlag und keine zusätzliche Abfrage', async () => {
  for (const code of ['X0501', '20501', '78010', 'X3103', '33103', 'X9952', '24102', '21302', '', null]) {
    assert.equal(ergoPosition(code), null, String(code));
    const supabase = db([50, 50, 50]);
    assert.equal(await ergoDauer({ supabase, ownerId: 'o1', dienst: { id: 's', gkv_position_nr: code, duration_minutes: 25 }, rx: verordnung(code, true) }), null);
    assert.deepEqual(supabase.abfragen, []);
  }
});

test('Vorschlag kommt aus der Position, nicht aus der hinterlegten Dauer der Leistung', async () => {
  assert.deepEqual(await dauer(dienst('X4103'), verordnung('54103')), { minuten: 60, hinweis: 'Regelzeit laut Vertrag' });
  assert.equal((await dauer(dienst('X4105'), null))?.minuten, 75, 'Leistung ohne Verordnung gewählt');
  assert.equal((await dauer({ id: 's', title: 'Eigene Leistung', duration_minutes: 30 }, verordnung('54105')))?.minuten, 75, 'eigene Leistung ohne Nummer');
  assert.equal((await dauer(dienst('X4107'), verordnung('54102')))?.minuten, 120, 'andere Ergo-Leistung bewusst gewählt');
});

test('Doppelbehandlung: ein Termin mit doppelter Dauer; nur für das Heilmittel der Verordnung', async () => {
  assert.deepEqual(await dauer(dienst('X4102'), verordnung('54102', true)), { minuten: 90, hinweis: 'Doppelbehandlung: 2 × 45 Min. laut Vertrag' });
  assert.equal((await dauer(dienst('X4103'), verordnung('54102', true)))?.minuten, 60);
});

test('von Hand gelernte Dauer hat Vorrang, auch bei der Doppelbehandlung', async () => {
  assert.deepEqual(await dauer(dienst('X4102'), verordnung('54102'), [50, 50, 55]), { minuten: 50, hinweis: 'aus 3 bisherigen Terminen' });
  assert.equal((await dauer(dienst('X4102'), verordnung('54102', true), [50, 50, 50]))?.minuten, 100);
  assert.equal((await dauer(dienst('X4102'), verordnung('54102', true), [90, 90, 100]))?.minuten, 90, 'gelernt sind schon Doppeltermine');
  assert.equal((await dauer(dienst('X4102'), verordnung('54102'), [50, 50]))?.minuten, 45, 'zwei Werte reichen nicht');
});

test('Analyse: kein Vorschlag, aber ein Hinweis; gelernte Dauer gilt', async () => {
  const a = await dauer(dienst('X4002'), null);
  assert.equal(a?.minuten, 0);
  assert.match(String(a?.hinweis), /keine feste Zeit/);
  assert.equal((await dauer(dienst('X4002'), null, [60, 60, 60]))?.minuten, 60);
});

test('gemerkte Verordnung gilt nur, solange sie in der Maske gewählt ist', async () => {
  const vorher = globalThis.document;
  const feld = { value: 'rx1' };
  globalThis.document = /** @type {any} */ ({ getElementById: (/** @type {string} */ id) => (id === 'bkSelectedRxId' ? feld : null) });
  try {
    merkeDauerVerordnung(verordnung('54102', true));
    const ruf = () => ergoDauer({ supabase: db(), ownerId: 'o1', dienst: dienst('X4102') });
    assert.equal((await ruf())?.minuten, 90);
    feld.value = '';
    assert.equal((await ruf())?.minuten, 45, 'neue Maske ohne Verordnung');
    feld.value = 'rx2';
    assert.equal((await ruf())?.minuten, 45, 'andere Verordnung');
  } finally { merkeDauerVerordnung(null); globalThis.document = vorher; }
});

test('mehrere Heilmittel: Position und Doppelbehandlung der Zeile, zu der die Sitzung gehört', () => {
  const rx = { id: 'rx1', heilmittel_position: '54102', doppelbehandlung: false,
    heilmittel_items: [{ code: '54102', einheiten: 6 }, { code: '54103', einheiten: 4, doppelbehandlung: true }] };
  assert.deepEqual(heilmittelDerVerordnung(rx, 1), { id: 'rx1', heilmittel_position: '54103', doppelbehandlung: true });
  assert.equal(heilmittelDerVerordnung(rx)?.doppelbehandlung, false);
  assert.equal(heilmittelDerVerordnung({ ...rx, heilmittel_items: [], doppelbehandlung: true })?.doppelbehandlung, true);
});

test('Verordnung 54102 findet die Leistung X4102, alte falsche Nummern finden nichts', () => {
  const dienste = ERGO_GKV_KATALOG.map(e => ({ id: e.code, title: e.title, code: e.kuerzel, gkv_position_nr: e.code }));
  for (const e of ERGO_GKV_KATALOG) {
    assert.equal(passendeLeistungId({ heilmittel_position: `5${e.code.slice(1)}` }, dienste), e.code);
    assert.equal(passendeLeistungId({ heilmittel: `${e.code} – ${e.title}` }, dienste), e.code);
  }
  assert.equal(passendeLeistungId({ heilmittel_position: '24102' }, dienste), null);
});

test('„HLT“ und „neuropsychologisch orientierte Behandlung“ führen in Suche und Import auf 54104', async () => {
  const rufe = /** @type {any[]} */ ([]);
  const sb = { rpc: async (/** @type {string} */ _n, /** @type {any} */ p) => { rufe.push(p.p_q); return { data: [], error: null }; } };
  for (const q of ['HLT', 'hlt', 'neuro', 'Neuropsychologisch orientierte Behandlung', 'moto']) await searchHeilmittel(sb, q, { bereich: 'ergo' });
  for (const q of ['HLT', 'neuro']) await searchHeilmittel(sb, q, { bereich: 'physio' });
  assert.deepEqual(rufe, ['Hirnleistungstraining', 'Hirnleistungstraining', 'Hirnleistungstraining: Einzelbehandlung',
    'Hirnleistungstraining: Einzelbehandlung', 'moto', 'HLT', 'neuro']);
  // Genau diese Texte stehen im Titel der Position 54104 (search_heilmittel sucht im Titel).
  const titel = ERGO_GKV_KATALOG.find(e => e.code === 'X4104')?.title ?? '';
  assert.ok(titel.includes(ergoSuchwort('HLT')) && titel.includes(ergoSuchwort('neuropsychologisch')));
  for (const q of ['HLT', 'Neuropsychologisch orientierte Behandlung', 'Hirnleistungstraining', '54104', 'X4104']) {
    assert.equal(loesePosition(q, ERGO_GKV_KATALOG)?.code, 'X4104', q);
  }
  assert.equal(loesePosition('HLT', LOGO_GKV_KATALOG), null);
});

test('„Belastungserprobung“ ist keine eigene Leistung', () => {
  const titel = [...ERGO_GKV_KATALOG.map(e => e.title), ...ERGO_PREISFENSTER.flatMap(f => f.positionen.map((/** @type {any} */ p) => p.label))];
  assert.deepEqual(titel.filter(t => /belastungserprobung/i.test(t)), []);
  assert.equal(loesePosition('Belastungserprobung', ERGO_GKV_KATALOG), null);
});

test('alte falsche Position: „Heilmittel bitte neu wählen“, in Maske und Server gleich, ohne Umdeutung', () => {
  const gruppe = { heilmittel_vorrangig: ['MFB', 'SPB', 'HLT', 'PFB'] };
  for (const pruefe of [pruefeKatalog, serverPruefung]) {
    for (const code of ['24102', '21302', 'X0501', '54999']) {
      const { warnungen } = pruefe('EN1', /** @type {any} */ (gruppe), { heilmittelPosition: code, heilmittel: 'Motorisch-funktionelle Behandlung' });
      const w = warnungen.filter((/** @type {any} */ x) => x.code === 'HM_POSITION_UNGUELTIG');
      assert.equal(w.length, 1, code);
      assert.match(w[0].msg, new RegExp(`${code} .*Heilmittel bitte neu wählen`));
    }
    for (const code of ['54102', 'X4102', '54208', null, '']) {
      const { warnungen } = pruefe('EN1', /** @type {any} */ (gruppe), { heilmittelPosition: code, heilmittel: 'Motorisch-funktionelle Behandlung' });
      assert.deepEqual(warnungen.filter((/** @type {any} */ x) => x.code === 'HM_POSITION_UNGUELTIG'), [], String(code));
    }
  }
});

test('Zuzahlungskorrektur: Ergo-Doppelbehandlung zählt zwei Einheiten je Termin, Physio unverändert Sitzungen', () => {
  const sitzungen = (/** @type {number} */ n, index = 0) => Array.from({ length: n }, () => ({ status: 'done', heilmittel_index: index }));
  const rx = { therapie_bereich: 'ergo', anzahl_einheiten: 10, doppelbehandlung: true, prescription_sessions: [...sitzungen(3), { status: 'planned' }] };
  assert.equal(erbrachteEinheiten(rx), 6);
  assert.equal(erbrachteEinheiten({ ...rx, doppelbehandlung: false }), 3);
  assert.equal(erbrachteEinheiten({ ...rx, anzahl_einheiten: 5 }), 5, 'nie mehr als verordnet');
  assert.equal(erbrachteEinheiten({ ...rx, therapie_bereich: 'physio' }), 3);
  assert.equal(erbrachteEinheiten({ ...rx, doppelbehandlung: false,
    heilmittel_items: [{ einheiten: 6 }, { einheiten: 4, doppelbehandlung: true }], prescription_sessions: [...sitzungen(2), ...sitzungen(1, 1)] }), 4);
});

test('Ort des Hausbesuchs: fehlt er an einer Ergo-Verordnung, wird er nicht still zu „Wohnung“', () => {
  const feld = () => {
    const f = /** @type {any} */ ({ value: '', optionen: [], querySelector: () => null, prepend(/** @type {any} */ o) { this.optionen.unshift(o); } });
    f.ownerDocument = { createElement: () => ({}) };
    return f;
  };
  const offen = feld();
  markiereOffenenOrt({ therapie_bereich: 'ergo', hausbesuch: true, hausbesuch_ort: null }, null, offen);
  assert.equal(offen.optionen[0].textContent, 'Ort wählen …');
  assert.equal(hausbesuchOrtAusFeld(offen.value), null);
  for (const rx of [{ therapie_bereich: 'physio', hausbesuch: true }, { therapie_bereich: 'ergo', hausbesuch: false },
    { therapie_bereich: 'ergo', hausbesuch: true, hausbesuch_ort: 'haeuslich' }]) {
    const f = feld();
    markiereOffenenOrt(rx, 'podologie', f);
    assert.deepEqual([f.optionen.length, hausbesuchOrtAusFeld(f.value)], [0, 'haeuslich']);
  }
  assert.equal(hausbesuchOrtAusFeld('soziale_einrichtung'), 'soziale_einrichtung');
  // Alte Verordnung ohne eigenen Bereich: der Bereich der Praxis entscheidet.
  const alt = { therapie_bereich: null, hausbesuch: true, hausbesuch_ort: null };
  const ergoPraxis = feld();
  markiereOffenenOrt(alt, 'ergotherapie', ergoPraxis);
  assert.equal(ergoPraxis.optionen.length, 1);
  const physioPraxis = feld();
  markiereOffenenOrt(alt, 'physiotherapy', physioPraxis);
  assert.equal(physioPraxis.optionen.length, 0);
});

test('#rzHbOrt: title nennt die gewählte Option', () => {
  const feld = { id: 'rzHbOrt', title: '', selectedIndex: 1, options: [{ text: 'Wohnung' }, { text: 'Tages-/Kurzzeitpflege, betreutes Wohnen' }] };
  zeigeOrtAlsTitel({ target: feld });
  assert.equal(feld.title, 'Tages-/Kurzzeitpflege, betreutes Wohnen');
  const anderes = { id: 'x', title: 'bleibt', selectedIndex: 0, options: [{ text: 'a' }] };
  zeigeOrtAlsTitel({ target: anderes });
  assert.equal(anderes.title, 'bleibt');
});
