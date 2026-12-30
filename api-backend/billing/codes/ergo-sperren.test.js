// Abrechnungssperren der Ergotherapie: die Regel selbst. Die Geldwege prüft api/ergo-sperren-wege.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERGO_BLANKO_ABRECHENBAR, ergoSperre } from './ergo-125a.js';
import { findeBereichPosition } from './fachbereich.js';
import { resolvePreis } from '../preise/resolver.js';

const TELEMEDIZIN = 'Telemedizin kann noch nicht abgerechnet werden. Bitte nicht als normale Behandlung eintragen.';
const BLANKO = 'Blankoverordnungen der Ergotherapie können noch nicht abgerechnet werden.';
const ALTFALL = '54503 darf nur für Behandlungen abgerechnet werden, die vor dem 30.07.2026 begonnen haben. Bitte solche Altfälle im bisherigen Programm abrechnen.';
const pos = (/** @type {string} */ code) => findeBereichPosition('ergo', code, '26', '2026-12-23');
/** @param {string} code @param {any} [opts] */
const sperre = (code, opts = {}) => ergoSperre({ position: pos(code), ...opts });

test('Telemedizin: beide Verträge, als X-Code und als Nummer', () => {
  for (const code of ['X4122', '54122', '64122', '54232']) assert.deepEqual(sperre(code), { code: 'TELEMEDIZIN_NICHT_ABRECHENBAR', message: TELEMEDIZIN }, code);
  assert.deepEqual(sperre('54162', { blanko: true, zweck: 'speichern' }), { code: 'TELEMEDIZIN_NICHT_ABRECHENBAR', message: TELEMEDIZIN });
});

test('Der Schalter sperrt Blankoverordnungen im Ganzen, auch ohne Position; seit E9c ist er offen', () => {
  const erwartet = { code: 'ERGO_BLANKO_NICHT_ABRECHENBAR', message: BLANKO };
  assert.equal(ERGO_BLANKO_ABRECHENBAR, true);
  for (const code of ['54142', '54102', '54162', '54503', '99999']) assert.deepEqual(sperre(code, { blanko: true, blankoAbrechenbar: false }), erwartet, code);
  assert.deepEqual(ergoSperre({ position: null, blanko: true, blankoAbrechenbar: false }), erwartet);
  assert.equal(ergoSperre({ position: null, blanko: true }), null);
  assert.equal(ergoSperre({ position: null, blanko: true, zweck: 'speichern' }), null);
  assert.equal(sperre('54142', { blanko: true, zweck: 'speichern' }), null);
});

test('54503 ist dauerhaft gesperrt, auch nach dem Öffnen der Blankoverordnung', () => {
  const erwartet = { code: 'POSITION_54503_ALTFALL', message: ALTFALL };
  for (const code of ['54503', 'X4503']) {
    assert.deepEqual(sperre(code), erwartet);
    assert.deepEqual(sperre(code, { blanko: true, zweck: 'speichern' }), erwartet);
    assert.deepEqual(sperre(code, { blanko: true, blankoAbrechenbar: true }), erwartet);
  }
});

test('§ 125 und § 125a werden nie gemischt', () => {
  for (const code of ['54142', 'X4142', '54003', '54445', '59741', '59973']) {
    const s = sperre(code);
    assert.equal(s?.code, 'ERGO_VERTRAG_GEMISCHT', code);
    assert.match(s?.message || '', /§ 125a.*normale Verordnung/s);
  }
  for (const code of ['54102', 'X4102', 'X4405', '59952']) for (const opts of [{ zweck: 'speichern' }, { blankoAbrechenbar: true }]) {
    const s = sperre(code, { blanko: true, ...opts });
    assert.equal(s?.code, 'ERGO_VERTRAG_GEMISCHT', code);
    assert.match(s?.message || '', /§ 125 .*Blankoverordnung/s);
  }
});

test('nach dem Öffnen (E9c) rechnet die Blankoverordnung mit § 125a, die normale weiter mit § 125', () => {
  assert.equal(sperre('54142', { blanko: true, blankoAbrechenbar: true }), null);
  assert.equal(sperre('54102', { blankoAbrechenbar: true }), null);
  assert.equal(sperre('54162', { blanko: true, blankoAbrechenbar: true })?.code, 'TELEMEDIZIN_NICHT_ABRECHENBAR');
});

test('resolvePreis fragt die Sperre, auch in der Vorschau; Nachbarpositionen bleiben frei', () => {
  const basis = { bereich: 'ergotherapie', datum: '2026-12-23', abrechnungscode: '26' };
  for (const abrechnung of [true, false]) {
    for (const [code, blanko, erwartet] of /** @type {const} */ ([
      ['X4122', false, 'TELEMEDIZIN_NICHT_ABRECHENBAR'], ['54503', false, 'POSITION_54503_ALTFALL'], ['54142', false, 'ERGO_VERTRAG_GEMISCHT'],
      ['54162', true, 'TELEMEDIZIN_NICHT_ABRECHENBAR'], ['X4102', true, 'ERGO_VERTRAG_GEMISCHT'], ['54503', true, 'POSITION_54503_ALTFALL'],
    ])) assert.throws(() => resolvePreis({ ...basis, code, blanko, abrechnung }), { status: 422, code: erwartet }, code);
    assert.equal(resolvePreis({ ...basis, code: 'X4102', abrechnung }).preis_eur, 59.27);
    assert.equal(resolvePreis({ ...basis, code: '54142', blanko: true, abrechnung }).preis_eur, 19.76);
  }
});

test('Physio, Logopädie und Podologie kennen diese Sperre nicht', () => {
  for (const [bereich, code] of [['physiotherapie', 'X0501'], ['stimme', 'X3122'], ['podologie', '78010']]) {
    const opts = { bereich, code, datum: '2026-12-23' };
    assert.deepEqual(resolvePreis({ ...opts, blanko: true }), resolvePreis(opts), bereich);
  }
});

test('§ 125a gibt es nur für die Zulassung nach § 124 Abs. 1 (Abrechnungscode 26)', () => {
  for (const [code, ac] of [['64142', '27'], ['64142', '26'], ['X4142', '27'], ['54142', '28']]) {
    assert.equal(findeBereichPosition('ergo', code, ac, '2026-12-23'), null, `${code} ${ac}`);
  }
  for (const ac of ['26', undefined]) assert.equal(/** @type {any} */ (findeBereichPosition('ergo', 'X4142', ac, '2026-12-23')).positionsnummer, '54142');
});
