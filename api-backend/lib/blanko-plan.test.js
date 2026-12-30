// E9b Teil 2: Therapieplan der Ergo-Blankoverordnung und voraussichtliche Zuzahlung (Vertrag § 125a, § 3 und § 6).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pruefeTherapieplan } from './blanko-plan-pruefung.js';
import { leseTherapieplan, speichereTherapieplan, voraussichtlicheZuzahlung } from './blanko-plan.js';

const ITEMS = [{ code: '54142' }, { code: '54341' }, { code: '54147' }];
const PLAN = { termine: 10, frequenz: '2x wöchentlich', analyse: false, zeilen: [{ heilmittel_index: 0, termine: 10, intervalle_je_termin: 3 }] };
const RX = { id: 'r1', owner_id: 'o1', patient_id: 'p1', updated_at: '2026-12-30T10:00:00Z', therapie_bereich: 'ergo', rezeptart: 'kassen', is_blanko: true, diagnosegruppe: 'SB1',
  status: 'confirmed', abrechnung_status: null, ausstellungsdatum: '2026-12-01', heilmittel_items: ITEMS, therapieplan: PLAN, leads: { geburtsdatum: '1970-01-01' }, prescription_sessions: [], befreiungen: [] };
const mit = (/** @type {any} */ x) => ({ ...RX, ...x });

test('Zuzahlung nach Handrechnung, Blattbetrag nach dem ersten Behandlungstag', () => {
  // 10 Termine × 3 Intervalle + 10 × Vor- und Nachbereitung = 40 Intervalle; 40 × 1,98 € = 79,20 €; + 10 € = 89,20 €
  assert.deepEqual(voraussichtlicheZuzahlung(RX, '2026-12-30'), { betrag: 89.20, grund: null, blatt: 10, anteil: 79.20 });
  // ab 2027 15 € je Verordnung: 94,20 €
  assert.equal(voraussichtlicheZuzahlung(RX, '2027-01-04').betrag, 94.20);
  // Druck im Dezember, erster Termin im Januar: schon der neue Blattbetrag; ein abgesagter Termin zählt nicht.
  const termin = (/** @type {string} */ start_time, status = 'confirmed') => ({ status: 'planned', bookings: { start_time, status } });
  assert.equal(voraussichtlicheZuzahlung(mit({ prescription_sessions: [termin('2027-01-05T09:00:00Z')] }), '2026-12-30').blatt, 15);
  assert.equal(voraussichtlicheZuzahlung(mit({ prescription_sessions: [termin('2026-12-31T09:00:00Z', 'cancelled'), termin('2027-01-05T09:00:00Z')] }), '2026-12-30').blatt, 15);
  assert.equal(voraussichtlicheZuzahlung(mit({ prescription_sessions: [termin('2026-12-31T23:30:00Z')] }), '2026-12-30').blatt, 15, 'Berliner Kalendertag');
  assert.equal(voraussichtlicheZuzahlung(mit({ prescription_sessions: [termin('2026-12-31T09:00:00Z')] }), '2026-12-30').blatt, 10);
  // schon 2026 begonnen: es bleibt bei 10 €
  assert.equal(voraussichtlicheZuzahlung(mit({ prescription_sessions: [{ status: 'done', done_at: '2026-12-30T09:00:00Z' }] }), '2027-01-04').betrag, 89.20);
  // Analyse zu Beginn: 4,97 € dazu; ohne Angabe gibt es keinen Plan
  assert.equal(voraussichtlicheZuzahlung(mit({ therapieplan: { ...PLAN, analyse: true } }), '2026-12-30').betrag, 94.17);
  assert.equal(voraussichtlicheZuzahlung(mit({ therapieplan: { ...PLAN, analyse: undefined } }), '2026-12-30').grund, 'kein_plan');
  // Hausbesuch verordnet: 10 × 2,87 € = 28,70 € dazu; ohne Ort kein Betrag, sondern der Grund
  assert.equal(voraussichtlicheZuzahlung(mit({ hausbesuch: true, hausbesuch_ort: 'haeuslich' }), '2026-12-30').betrag, 117.90);
  assert.match(String(voraussichtlicheZuzahlung(mit({ hausbesuch: true }), '2026-12-30').hinweis), /Ort des Hausbesuchs fehlt/);
  // Thermische Anwendung an 5 Terminen: 5 × 0,89 € = 4,45 € dazu, ohne Zeitintervall
  assert.equal(voraussichtlicheZuzahlung(mit({ therapieplan: { ...PLAN, zeilen: [...PLAN.zeilen, { heilmittel_index: 1, termine: 5, intervalle_je_termin: 0 }] } }), '2026-12-30').betrag, 93.65);
});

test('Ohne Zuzahlung: befreit, unter 18, privat; ohne Plan kein Betrag', () => {
  assert.deepEqual([voraussichtlicheZuzahlung(mit({ leads: { geburtsdatum: '2015-01-01' } }), '2026-12-30').betrag, voraussichtlicheZuzahlung(mit({ leads: { geburtsdatum: '2015-01-01' } }), '2026-12-30').grund], [0, 'befreit']);
  assert.equal(voraussichtlicheZuzahlung(mit({ befreiungen: [{ jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' }] }), '2026-12-30').grund, 'befreit');
  assert.equal(voraussichtlicheZuzahlung(mit({ rezeptart: 'privat' }), '2026-12-30').grund, 'keine_gesetzliche');
  assert.deepEqual([voraussichtlicheZuzahlung(mit({ therapieplan: null })).betrag, voraussichtlicheZuzahlung(mit({ therapieplan: null })).grund], [null, 'kein_plan']);
});

test('Grenzen: 30 bis 180 Minuten je Termin, Beratung höchstens zweimal, nur gewählte Heilmittel', () => {
  const zeile = (/** @type {any} */ x) => pruefeTherapieplan({ ...PLAN, zeilen: [{ ...PLAN.zeilen[0], ...x }] }, ITEMS).ok;
  assert.deepEqual([1, 2, 12, 13].map((n) => zeile({ intervalle_je_termin: n })), [false, true, true, false]);
  assert.equal(zeile({ heilmittel_index: 7 }), false);
  assert.equal(zeile({ termine: 11 }), false);
  const beratung = (/** @type {number} */ termine) => pruefeTherapieplan({ ...PLAN, zeilen: [...PLAN.zeilen, { heilmittel_index: 2, termine, intervalle_je_termin: 1 }] }, ITEMS).ok;
  assert.deepEqual([beratung(2), beratung(3)], [true, false]);
  assert.equal(pruefeTherapieplan({ ...PLAN, frequenz: ' ' }, ITEMS).ok, false);
  assert.equal(pruefeTherapieplan(null, ITEMS).ok, false);
});

/** @param {any} rx */
function datenbank(rx) {
  /** @type {any[]} */ const geschrieben = [];
  /** @type {any[]} */ const filter = [];
  const from = (/** @type {string} */ t) => {
    /** @type {any} */ const k = { select: () => k, is: () => k, in: () => k, order: () => k, range: () => k,
      eq: (/** @type {string} */ s, /** @type {any} */ w) => { filter.push([t, s, w]); return k; },
      update: (/** @type {any} */ p) => { geschrieben.push(p); return k; },
      maybeSingle: () => Promise.resolve({ data: rx, error: null }),
      then: (/** @type {any} */ ok) => Promise.resolve({ data: t === 'prescriptions' ? [{ id: 'r1', updated_at: 'neu' }] : [], error: null }).then(ok) };
    return k;
  };
  return { sb: { from }, geschrieben, filter };
}

test('Speichern ändert nur den Plan, nur im eigenen Mandanten, und nur bei Ergo-Blanko vor der Abrechnung', async () => {
  const d = datenbank({ ...RX, therapieplan: null });
  const r = await speichereTherapieplan(d.sb, { tenantId: 'o1', id: 'r1', plan: PLAN, erwartetUpdatedAt: RX.updated_at });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(d.geschrieben[0]).sort(), ['therapieplan', 'updated_at']);
  assert.ok(d.filter.filter(([t, s, w]) => t === 'prescriptions' && s === 'owner_id' && w === 'o1').length >= 2);
  for (const [rx, status] of /** @type {const} */ ([[{ is_blanko: false }, 422], [{ therapie_bereich: 'physio' }, 422], [{ belegnummer: '1' }, 409], [{ updated_at: '2026-12-30T11:00:00Z' }, 409]])) {
    const x = datenbank({ ...RX, ...rx });
    assert.equal((await speichereTherapieplan(x.sb, { tenantId: 'o1', id: 'r1', plan: PLAN, erwartetUpdatedAt: RX.updated_at })).status, status, JSON.stringify(rx));
    assert.equal(x.geschrieben.length, 0);
  }
  assert.equal((await leseTherapieplan(datenbank(RX).sb, { tenantId: 'o1', id: 'r1' })).body.zuzahlung.grund, null);
});
