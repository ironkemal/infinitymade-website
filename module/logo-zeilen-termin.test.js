import { test } from 'node:test';
import assert from 'node:assert/strict';
import { istLogoVerordnung, logoMehrzeilig, logoZeilen, pruefeTag, zeileFuerTermin } from './logo-zeilen-termin.js';
import { LOGO_TEXT } from './logo-zeilen-regeln.js';

const vo = (/** @type {any[]} */ items, mehr = {}) => ({ id: 'rx', therapie_bereich: 'stimme', diagnosegruppe: 'SP1', heilmittel_items: items, ...mehr });
const zwei = vo([{ code: '33102', einheiten: 5 }, { code: '33103', einheiten: 5 }]);
/** @param {[number, any][]} l */
const sitzungen = (l) => l.map(([heilmittel_index, mehr], i) => ({ id: `s${i + 1}`, session_number: i + 1, heilmittel_index, status: 'planned', booking_id: null, ...mehr }));

test('Nur Logopädie: Physio, Ergo und Podologie laufen nicht über diese Regeln', () => {
  for (const b of ['stimme', 'logo', 'logopaedie']) assert.equal(istLogoVerordnung({ therapie_bereich: b }), true, b);
  for (const b of ['physio', 'ergo', 'podo', null, undefined, '']) {
    assert.equal(istLogoVerordnung({ therapie_bereich: b }), false, String(b));
    assert.equal(logoMehrzeilig({ ...zwei, therapie_bereich: b }), false, String(b));
  }
  assert.equal(logoMehrzeilig(zwei), true);
  assert.equal(logoMehrzeilig(vo([{ code: '33102', einheiten: 5 }])), false);
  assert.equal(logoMehrzeilig(vo([])), false);
});

test('Fall 12, 19: Zähler je Zeile, Doppelbehandlung nur für ihre Zeile', () => {
  const rx = vo([{ code: '33102', einheiten: 5, doppelbehandlung: true }, { code: '33103', einheiten: 4 }]);
  const z = logoZeilen(rx, sitzungen([[0, { booking_id: 'b1' }], [0, { status: 'done', booking_id: 'b2' }], [0, {}], [1, {}], [1, {}], [1, {}], [1, {}]]));
  assert.deepEqual(z.map((x) => [x.name, x.ziel, x.vergeben, x.offen.length]), [['Einzel 30 Min', 3, 2, 1], ['Einzel 45 Min', 4, 0, 4]]);
  // Fünfmal vergeben: nichts mehr offen, auch wenn eine Zeile zu viel in der Datenbank steht.
  const voll = logoZeilen(zwei, sitzungen([...Array(5)].map((_, i) => /** @type {[number, any]} */ ([0, { booking_id: `b${i}` }])).concat([[0, {}], [1, {}]])));
  assert.deepEqual(voll.map((x) => x.offen.length), [0, 1]);
});

test('Deckel und abgesagte Termine zählen je Zeile mit', () => {
  const rx = vo([{ code: '33103', einheiten: 8, einheiten_zulaessig: 2 }, { code: '33102', einheiten: 4, einheiten_zulaessig: 3 }]);
  const z = logoZeilen(rx, sitzungen([[0, { booking_id: 'b1', bookings: { status: 'cancelled' } }], [0, { booking_id: 'b2', bookings: { status: 'confirmed' } }], [0, {}], [0, {}], [1, {}]]));
  assert.deepEqual(z.map((x) => [x.ziel, x.vergeben, x.offen.length]), [[2, 1, 1], [3, 0, 1]]);
});

test('Fall 11, 13: die passende Zeile nach Position, dann Zeit; nie geraten', () => {
  const z = logoZeilen(zwei);
  const index = (/** @type {any} */ t, zeilen = z) => zeileFuerTermin(zeilen, t)?.index ?? null;
  assert.equal(index({ dienst: { gkv_position_nr: 'X3103' } }), 1);
  assert.equal(index({ dienst: { code: '33102' } }), 0);
  assert.equal(index({ dienst: { gkv_position_nr: '33102' }, minuten: 45 }), 0, 'die Leistung zählt vor der Dauer');
  assert.equal(index({ dienst: { gkv_position_nr: '33104' }, minuten: 45 }), null, '60 Minuten stehen nicht auf der Verordnung');
  assert.equal(index({ dienst: { title: 'Therapie' }, minuten: 45 }), 1);
  assert.equal(index({ minuten: 45, hausbesuch: true }), null, 'beim Hausbesuch steckt die Fahrt in der Dauer');
  assert.equal(index({ minuten: 50 }), null);
  assert.equal(index({}), null);
  assert.equal(index({ dienst: { gkv_position_nr: '33104' } }, logoZeilen(vo([{ code: '33102', einheiten: 5 }]))), 0, 'eine Zeile: immer sie');
  // Einzel und Gruppe je 45 Minuten: Die Dauer allein entscheidet nicht.
  const gemischt = logoZeilen(vo([{ code: '33103', einheiten: 6 }, { code: '33220', einheiten: 4 }]));
  assert.deepEqual(gemischt.map((x) => x.name), ['Einzel 45 Min', 'Gruppe 45 Min']);
  assert.equal(index({ minuten: 45 }, gemischt), null);
  assert.equal(index({ dienst: { gkv_position_nr: '33222' } }, gemischt), 1, 'andere Gruppengröße, dieselbe Zeile');
  // Doppelbehandlung 2 × 30 dauert 60 Minuten.
  assert.equal(index({ minuten: 60 }, logoZeilen(vo([{ code: '33102', einheiten: 6, doppelbehandlung: true }, { code: '33103', einheiten: 4 }]))), 0);
});

test('Zwei am Tag: gesperrt, Rückfrage oder frei', () => {
  const z = logoZeilen(zwei);
  assert.deepEqual(pruefeTag(zwei, z, 0, []), {});
  assert.deepEqual(pruefeTag(zwei, z, 0, [0]), { halt: LOGO_TEXT.selberTag });
  assert.match(String(pruefeTag(zwei, z, 0, [1]).frage), /anderes Heilmittel/);
  assert.deepEqual(pruefeTag(zwei, z, 0, [1, 0]), { halt: LOGO_TEXT.selberTag });
  assert.deepEqual(pruefeTag({ ...zwei, diagnosegruppe: 'ST3' }, z, 0, [0, 1]), {});
  const doppelt = vo([{ code: '33102', einheiten: 6, doppelbehandlung: true }, { code: '33103', einheiten: 4 }]);
  assert.match(String(pruefeTag(doppelt, logoZeilen(doppelt), 0, [0]).frage), /Doppeltermin/);
  assert.deepEqual(pruefeTag(doppelt, logoZeilen(doppelt), 1, [1]), { halt: LOGO_TEXT.selberTag });
  // Alte Einheit ohne Zeile: bei mehreren Zeilen nur Rückfrage, bei einer Zeile sicher dasselbe Heilmittel.
  assert.ok(pruefeTag(zwei, z, 0, [null]).frage);
  const eine = vo([], { heilmittel_position: '33103', anzahl_einheiten: 10 });
  assert.deepEqual(pruefeTag(eine, logoZeilen(eine), 0, [null]), { halt: LOGO_TEXT.selberTag });
});
