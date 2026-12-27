/** Logopädie mit mehreren Heilmittelzeilen: Zeilenwahl im Terminfenster, offene Termine je Zeile, Tausch, Detailansicht. */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { rendereVeroKarten, waehleVerordnung } from './termin-verordnung.js';
import { verteileOffeneSitzungen } from './termin-aktionen.js';
import { planeOffeneTermine } from './verordnung-serie.js';
import { tauscheHeilmittel } from './sitzung-abgleich.js';
import { verordnungDetailHtml } from './verordnung-detail.js';
import { ergoDauer, heilmittelDerVerordnung } from './termin-dauer.js';
import { passendeLeistungId } from './verordnung-leistung-match.js';
import { LOGO_TEXT } from './logo-zeilen-regeln.js';
import { datenbank } from '../tools/test-supabase-attrappe.js';

const w = /** @type {any} */ (globalThis);
const LEISTUNGEN = [
  { id: 'l30', title: 'Stimmtherapie 30', gkv_position_nr: '33102', duration_minutes: 30 },
  { id: 'l45', title: 'Stimmtherapie 45', gkv_position_nr: '33103', duration_minutes: 45 },
  { id: 'l60', title: 'Stimmtherapie 60', gkv_position_nr: '33104', duration_minutes: 60 },
];
const RX = {
  id: 'rx', patient_id: 'p1', status: 'confirmed', therapie_bereich: 'stimme', diagnosegruppe: 'SP1', anzahl_einheiten: 10, heilmittel: 'Stimmtherapie', heilmittel_position: '33102',
  heilmittel_items: [{ code: '33102', bezeichnung: 'Stimmtherapie 30', einheiten: 5 }, { code: '33103', bezeichnung: 'Stimmtherapie 45', einheiten: 5 }],
};
const sitzungen = (vergeben = /** @type {number[]} */ ([])) => [...Array(10)].map((_, i) => ({
  id: `s${i + 1}`, prescription_id: 'rx', session_number: i + 1, heilmittel_index: i < 5 ? 0 : 1, status: 'planned', booking_id: vergeben.includes(i + 1) ? `b${i + 1}` : null,
}));

/** Ein Element, das nur kann, was die Module hier brauchen. */
function element(/** @type {any} */ mehr = {}) {
  const el = /** @type {any} */ ({
    value: '', style: {}, dataset: {}, hidden: false, textContent: '', innerHTML: '', kinder: [], ohren: {},
    setAttribute(/** @type {string} */ n, /** @type {string} */ v) { el[n] = v; }, append(/** @type {any[]} */ ...k) { el.kinder.push(...k); },
    replaceChildren(/** @type {any[]} */ ...k) { el.kinder = k; }, contains: () => false,
    addEventListener(/** @type {string} */ e, /** @type {any} */ f) { (el.ohren[e] ||= []).push(f); },
    loese(/** @type {string} */ e) { for (const f of el.ohren[e] || []) f({ target: el }); },
    querySelectorAll: () => [], querySelector: () => null, ...mehr,
  });
  return el;
}
/** @type {Record<string, any>} */ let dom;
beforeEach(() => {
  dom = Object.fromEntries(['bkIsSelbstzahler', 'bkSelectedRxId', 'bkSelectedSessionId', 'bkSelbstzahlerBtn', 'bkSessionPickerBlock', 'bkSessionDots', 'bkSessionPickerTitle', 'bkSessionPickerInfo',
    'bkSessionZeilen', 'bkService', 'bkAnzahl', 'bkDurationValue'].map((id) => [id, element()]));
  w.document = { getElementById: (/** @type {string} */ id) => dom[id] || null, querySelectorAll: () => [], querySelector: () => null, createElement: () => element() };
  w.window = w;
  w._pendingRxSession = null;
});
/** @param {any[]} s @param {any} [rx] */
async function oeffne(s, rx = RX, mehr = {}) {
  /** @type {any[]} */ const leistung = [];
  await waehleVerordnung(rx, s, { leistungen: LEISTUNGEN, aufDienstleistung: (/** @type {any} */ r, /** @type {any} */ o) => {
    leistung.push(o?.serviceId || r.heilmittel_position);
    dom.bkService.value = o?.serviceId || passendeLeistungId(r, LEISTUNGEN) || '';
  }, ...mehr });
  return leistung;
}
const zeilenText = () => dom.bkSessionZeilen.kinder.map((/** @type {any} */ k) => k.kinder.map((/** @type {any} */ x) => x.textContent).join(' · '));

test('Fall 11: Ohne Leistung gilt die erste Zeile mit offenen Terminen, mit 45-Minuten-Leistung Zeile 2', async () => {
  await oeffne(sitzungen());
  assert.equal(w._pendingRxSession.sessionId, 's1');
  assert.deepEqual(zeilenText(), ['Einzel 30 Min · 5 von 5 offen', 'Einzel 45 Min · 5 von 5 offen']);
  dom.bkService.value = 'l45';
  assert.deepEqual(await oeffne(sitzungen()), ['l45']);
  assert.equal(w._pendingRxSession.sessionId, 's6');
  assert.deepEqual(dom.bkSessionZeilen.kinder.map((/** @type {any} */ k) => k['aria-pressed']), ['false', 'true']);
  dom.bkService.value = '';
  await oeffne(sitzungen([1, 2, 3, 4, 5]));
  assert.equal(w._pendingRxSession.sessionId, 's6', 'erste Zeile voll: nächste mit offenen Terminen');
});

test('Fall 11: Tippen auf eine Zeile und Wechsel der Leistung wählen die Einheit der Zeile', async () => {
  await oeffne(sitzungen([1]));
  dom.bkSessionZeilen.kinder[1].loese('click');
  assert.equal(w._pendingRxSession.sessionId, 's6');
  assert.equal(dom.bkService.value, 'l45');
  dom.bkService.value = 'l30';
  dom.bkService.loese('change');
  assert.equal(w._pendingRxSession.sessionId, 's2');
  assert.equal(dom.bkSelectedSessionId.value, 's2');
});

test('Fall 12: Passt die Leistung zu einer vollen Zeile, wird keine Einheit der anderen Zeile genommen', async () => {
  dom.bkService.value = 'l30';
  await oeffne(sitzungen([1, 2, 3, 4, 5]));
  assert.equal(w._pendingRxSession, null);
  assert.equal(dom.bkSelectedSessionId.value, '');
  assert.match(dom.bkSessionPickerInfo.textContent, /^Einzel 30 Min: alle 5 Termine sind vergeben/);
  assert.equal(dom.bkSessionZeilen.kinder[0].disabled, true);
});

test('Fall 27: Ladefehler der Sitzungen steht im Fenster', async () => {
  const db = datenbank({ prescription_sessions: sitzungen().slice(0, 1) }, { fehler: (v) => (v.art === 'select' && v.nr === 2 ? 'Netz weg' : null) });
  await oeffne([], RX, { sb: db });
  assert.match(dom.bkSessionPickerInfo.textContent, /konnten nicht geladen werden/);
  assert.equal(w._pendingRxSession, null);
});

test('Fall 29, 30: Physio und Ergo mit zwei Heilmitteln: keine Zeilenwahl, Punkte wie bisher', async () => {
  for (const [therapie_bereich, codes] of /** @type {[string, string[]][]} */ ([['physio', ['20501', '21201']], ['ergo', ['54102', '54103']]])) {
    dom.bkService.value = 'l45';
    await oeffne(sitzungen(), { ...RX, therapie_bereich, heilmittel_items: codes.map((code) => ({ code, bezeichnung: code, einheiten: 5 })) });
    assert.equal(w._pendingRxSession.sessionId, 's1');
    assert.deepEqual(dom.bkSessionZeilen.kinder, []);
    assert.equal(dom.bkSessionDots.innerHTML.match(/data-sess-id/g)?.length, 10);
    assert.match(dom.bkSessionDots.innerHTML, /width:32px/);
  }
});

test('Fall 14: Offene Termine: eine Zeile nach der anderen, mit ihrer Leistung und Zahl', async () => {
  /** @type {any[]} */ const plan = [];
  /** @type {any[]} */ const toasts = [];
  const los = (/** @type {any} */ rx, /** @type {any[]} */ s) => verteileOffeneSitzungen({
    rx, offen: s.length, sitzungen: s, booking: { service_id: 'laufend', customer_name: 'Test Person' }, patientId: 'p1', schliessePanel: undefined,
    starteSerienplanung: async (/** @type {any} */ p) => { plan.push(p); }, toast: (/** @type {any[]} */ ...a) => toasts.push(a),
  });
  await los(RX, sitzungen().slice(2));
  assert.deepEqual([plan[0].anzahl, plan[0].heilmittel_position, plan[0].service_id], [3, 'X3102', null]);
  assert.match(toasts[0][0], /Einzel 30 Min \(3×\)\. Danach bitte Einzel 45 Min \(5×\)/);
  await los(RX, sitzungen().slice(7));
  assert.deepEqual([plan[1].anzahl, plan[1].heilmittel_position], [3, 'X3103'], 'angehakte Einheiten der zweiten Zeile');
  assert.equal(toasts.length, 1);
  await los({ ...RX, therapie_bereich: 'physio' }, sitzungen());
  assert.deepEqual([plan[2].anzahl, plan[2].heilmittel_position, plan[2].service_id], [10, '33102', 'laufend'], 'Physio wie bisher');
});

test('Fall 14, 20, 22: Planung aus der Liste: je Zeile, und nie an Entwurf oder abgerechneter Verordnung', async () => {
  const los = async (/** @type {any} */ mehr) => {
    const db = datenbank({ prescriptions: [{ ...RX, owner_id: 'o1', ...mehr }], prescription_sessions: sitzungen([1, 2]) });
    /** @type {any[]} */ const plan = [];
    await planeOffeneTermine({ supabase: db, ownerId: 'o1', v: { id: 'rx', vorname: 'Test', nachname: 'Person' }, starteSerienplanung: async (p) => { plan.push(p); }, toast: () => {} });
    return { db, plan };
  };
  assert.equal((await los({})).plan[0].anzahl, 3);
  for (const zu of [{ status: 'parsed' }, { status: 'billed' }, { extern_abgerechnet_am: '2027-01-10' }]) {
    const { db, plan } = await los(zu);
    assert.equal(plan.length, 0);
    assert.equal(db.vorgaenge.some((v) => v.art !== 'select'), false, JSON.stringify(zu));
  }
});

test('Fall 16: Der Tausch schreibt beide Zeilen auf einmal; bricht er ab, bleibt der alte Stand', async () => {
  const [a, , , , , b] = sitzungen();
  const gut = datenbank({ prescription_sessions: sitzungen([1]) });
  await tauscheHeilmittel({ supabase: gut, a, b });
  const zeile = (/** @type {any} */ db, /** @type {string} */ id) => db.tabellen.prescription_sessions.find((/** @type {any} */ s) => s.id === id);
  assert.deepEqual([zeile(gut, 's1').heilmittel_index, zeile(gut, 's6').heilmittel_index, zeile(gut, 's1').booking_id], [1, 0, 'b1']);
  assert.equal(gut.vorgaenge.filter((v) => v.art !== 'select').length, 1);

  const kaputt = datenbank({ prescription_sessions: sitzungen() }, { fehler: (v) => (v.art === 'upsert' ? 'Netz weg' : null) });
  await assert.rejects(tauscheHeilmittel({ supabase: kaputt, a, b }), (/** @type {any} */ e) => e.message === 'Netz weg');
  assert.deepEqual(kaputt.tabellen.prescription_sessions, sitzungen());

  for (const anders of [{ status: 'done' }, { heilmittel_index: 0 }]) {
    const db = datenbank({ prescription_sessions: sitzungen().map((s) => (s.id === 's6' ? { ...s, ...anders } : s)) });
    await assert.rejects(tauscheHeilmittel({ supabase: db, a, b }), /inzwischen geändert/);
    assert.equal(db.vorgaenge.some((v) => v.art !== 'select'), false);
  }
});

test('Fall 01, 09: Die Detailansicht zeigt jede Zeile mit Menge und dauerhaft die angenommene Zeit', () => {
  const html = (/** @type {any} */ rx) => verordnungDetailHtml({ ...RX, prescription_sessions: sitzungen(), ...rx }, { escapeHtml: String });
  const text = html({});
  assert.match(text, /5 × Einzel 30 Min/);
  assert.match(text, /5 × Einzel 45 Min/);
  assert.equal(text.includes(LOGO_TEXT.zeitAngenommen), false);
  assert.equal(html({ heilmittel_items: [{ code: '33102', einheiten: 10, minuten_angenommen: true }] }).includes(LOGO_TEXT.zeitAngenommen), true);
  assert.doesNotMatch(html({ therapie_bereich: 'physio' }), /1\. Heilmittel/);
});

test('Fall 11, 15: Leistung und Dauer folgen der Zeile, auch mit X-Nummer; Doppelbehandlung verdoppelt', async () => {
  const mitX = LEISTUNGEN.map((l) => ({ ...l, title: 'Stimmtherapie', gkv_position_nr: l.gkv_position_nr.replace('33', 'X3') }));
  assert.equal(passendeLeistungId({ heilmittel: 'Stimmtherapie', heilmittel_position: '33103' }, mitX), 'l45');
  assert.equal(passendeLeistungId({ heilmittel: 'X3104 – Stimmtherapie', heilmittel_position: null }, mitX), 'l60');
  const leer = datenbank({});
  const dauer = async (/** @type {string} */ position, doppelbehandlung = false) => (await ergoDauer({ supabase: leer, ownerId: 'o1', dienst: { id: 'x' },
    rx: heilmittelDerVerordnung({ id: 'rx', heilmittel_items: [{ code: '33104' }, { code: position, doppelbehandlung }] }, 1) }))?.minuten;
  assert.deepEqual([await dauer('33102'), await dauer('X3103'), await dauer('33104'), await dauer('33220'), await dauer('33223')], [30, 45, 60, 45, 90]);
  assert.equal(await dauer('33102', true), 60);
  assert.equal(await dauer('20501'), undefined, 'Physio: bisheriger Weg');
  const eine = heilmittelDerVerordnung({ id: 'rx', heilmittel_position: '33103', heilmittel_items: [{ code: '33103' }] });
  assert.equal(await ergoDauer({ supabase: leer, ownerId: 'o1', dienst: { id: 'x' }, rx: eine }), null, 'ein Heilmittel: Dauer der Leistung wie bisher');
});

test('Fall 19: Doppelbehandlung in Zeile 2: das Terminfenster schlägt 90 Minuten vor', async () => {
  const doppel = { ...RX, heilmittel_items: [RX.heilmittel_items[0], { ...RX.heilmittel_items[1], doppelbehandlung: true }] };
  /** @type {any[]} */ const gewaehlt = [];
  await waehleVerordnung(doppel, sitzungen([1, 2, 3, 4, 5]), { leistungen: LEISTUNGEN, aufDienstleistung: (/** @type {any} */ r) => { gewaehlt.push(r); } });
  const vorschlag = await ergoDauer({ supabase: datenbank({}), ownerId: 'o1', dienst: LEISTUNGEN[1], rx: gewaehlt.at(-1) });
  assert.equal(vorschlag?.minuten, 90);
});

test('Fall 21: Die Verordnungskarte zählt eine Einheit am abgesagten Termin nicht als geplant', () => {
  const container = element({ appendChild(/** @type {any} */ k) { container.kinder.push(k); } });
  const eine = (/** @type {string} */ status) => ({ ...sitzungen([1])[0], bookings: { status } });
  const text = (/** @type {string} */ status) => {
    container.kinder = [];
    rendereVeroKarten({ container, rxs: [{ ...RX, prescription_sessions: [eine(status)] }], onSelect() {}, escapeHtml: String });
    return container.kinder.map((/** @type {any} */ k) => k.innerHTML).join('');
  };
  assert.match(text('confirmed'), /1 geplant/);
  assert.doesNotMatch(text('cancelled'), /1 geplant/);
});
