import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePreis } from './resolver.js';
import { ERGO_PREISFENSTER } from '../codes/ergo_positions.js';
import { LOGO_PREISFENSTER } from '../codes/logo_positions.js';
import { PHYSIO_POSITIONS } from '../codes/physio_positions.js';

// Schienen: Die Anlage 2 nennt keinen festen Preis (Abschnitt A S. 7, B (2)/(4)). Genau diese zwei.
const OHNE_FESTPREIS = ['X4405', 'X4406'];
const BEREICHE = [
  { bereiche: ['ergotherapie', 'ergo'], fenster: ERGO_PREISFENSTER, codes: ['26'] },
  { bereiche: ['logopaedie', 'logo', 'stimme'], fenster: LOGO_PREISFENSTER, codes: ['23', '24', '25'] },
];

test('jede Ergo- und Logo-Position löst in jedem Preisfenster auf, als X-Code und als Nummer', () => {
  const ohnePreis = new Set();
  for (const { bereiche, fenster, codes } of BEREICHE) for (const f of fenster) for (const p of f.positionen) {
    const tage = [f.gueltig_ab, f.gueltig_bis === '9999-12-31' ? '2030-01-02' : f.gueltig_bis];
    for (const bereich of bereiche) for (const datum of tage) for (const code of [p.x, p.hpnr]) {
      for (const abrechnungscode of [undefined, ...codes]) for (const abrechnung of [true, false]) {
        const opts = { bereich, code, datum, abrechnungscode, abrechnung };
        if (fenster === ERGO_PREISFENSTER && p.telemed) {
          assert.throws(() => resolvePreis(opts), { status: 422, code: 'TELEMEDIZIN_NICHT_ABRECHENBAR' }, `${bereich} ${code}`);
          continue;
        }
        // S2a: Logopädie sperrt Telemedizin und den Bericht auf Anforderung mit Grund.
        if (fenster === LOGO_PREISFENSTER && ('telemed' in p && p.telemed || p.hpnr === '33303')) {
          assert.throws(() => resolvePreis(opts), { status: 422, code: p.hpnr === '33303' ? 'BERICHT_33303_GESPERRT' : 'TELEMEDIZIN_NICHT_ABRECHENBAR' }, `${bereich} ${code}`);
          continue;
        }
        if (p.preis == null) {
          ohnePreis.add(p.x);
          assert.throws(() => resolvePreis(opts), { status: 422, code: 'PREIS_NICHT_FESTGELEGT' }, `${bereich} ${code}`);
          continue;
        }
        const r = resolvePreis(opts);
        assert.equal(r.gefunden, true);
        assert.ok(r.preis_eur > 0, code);
        assert.equal(r.preis_eur, p.preis);
        assert.equal(r.zuzahlung_eur, p.zuzahlung ?? 0, code);
        assert.equal(r.position_frei, p.zuzahlung == null, code);
        assert.equal(/** @type {any} */ (r.katalogPosition).positionsnummer, p.hpnr);
      }
    }
  }
  assert.deepEqual([...ohnePreis].sort(), OHNE_FESTPREIS);
});

test('Codes anderer Bereiche werden nicht gefunden', () => {
  const faelle = [
    ...PHYSIO_POSITIONS.flatMap(p => ['logopaedie', 'ergotherapie'].map(b => [b, p.x])),
    ['logopaedie', '20501'], ['ergotherapie', '20501'], ['logopaedie', 'X4102'], ['logopaedie', '54102'],
    ['ergotherapie', 'X3102'], ['ergotherapie', '33102'], ['ergotherapie', '24102'],
    ['physiotherapie', 'X3102'], ['physiotherapie', '33102'], ['physiotherapie', 'X4102'], ['physiotherapie', '54102'],
  ];
  for (const [bereich, code] of faelle) {
    assert.equal(resolvePreis({ bereich, code, datum: '2026-08-10' }).gefunden, false, `${bereich} ${code}`);
    assert.throws(() => resolvePreis({ bereich, code, datum: '2026-08-10', abrechnung: true }),
      { status: 422, code: 'PREIS_POSITION_UNBEKANNT' }, `${bereich} ${code}`);
  }
});

test('ausgeschriebene Nummer einer anderen Leistungserbringergruppe wird abgelehnt', () => {
  for (const [bereich, code, abrechnungscode] of [['ergotherapie', '64102', '26'], ['ergotherapie', '54102', '27'], ['logopaedie', '83102', '23'], ['logopaedie', '33102', '28']]) {
    assert.throws(() => resolvePreis({ bereich, code, abrechnungscode, datum: '2026-08-10', abrechnung: true }),
      { status: 422, code: 'PREIS_POSITION_FALSCHE_LE_GRUPPE' }, bereich + code);
  }
});

test('Leistungstag vor dem ersten Preisfenster wird nicht abgerechnet', () => {
  assert.throws(() => resolvePreis({ bereich: 'ergotherapie', code: 'X4102', datum: '2026-06-30', abrechnung: true }), { status: 422, code: 'PREIS_FENSTER_FEHLT' });
});

test('unbekannter, nicht leerer Bereich wirft, auch ohne abrechnung', () => {
  for (const bereich of ['ernaehrung', 'massage', 'xyz']) for (const abrechnung of [true, false]) {
    assert.throws(() => resolvePreis({ bereich, code: 'X0501', datum: '2026-08-10', abrechnung }), { status: 422, code: 'PREIS_BEREICH_UNBEKANNT' }, bereich);
  }
});

// Festgeschrieben nach Durchsicht aller Aufrufer am 23.12.2026: ohne Bereich ruft nur der alte
// Physio-Weg, 'praxis' ist der Alt-Sektor der ersten Physio-Praxen.
test('diese Altwerte bedeuten Physio', () => {
  const soll = resolvePreis({ bereich: 'physiotherapie', code: 'X0501', datum: '2026-08-10' });
  assert.equal(soll.preis_eur, 29.63);
  for (const bereich of ['', null, undefined, 'praxis', 'physio', 'physiotherapy', 'physiotherapie', 'PHYSIOTHERAPIE']) {
    assert.deepEqual(resolvePreis({ bereich: /** @type {any} */ (bereich), code: 'X0501', datum: '2026-08-10' }), soll, String(bereich));
  }
});
