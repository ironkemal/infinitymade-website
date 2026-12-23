// Feste Sollwerte für Ergotherapie und Logopädie: Preis und Zuzahlung jeder Position.
//
// Die Zahlen stammen aus einer ZWEITEN, unabhängigen Lesung der Verträge und stehen hier absichtlich als
// Festwerte. Nicht aus ergo_positions.js oder logo_positions.js ableiten: sonst prüft die Liste sich selbst
// und ein Tippfehler um einen Cent bleibt unbemerkt.
//   Ergotherapie (40): Vertrag § 125 Abs. 1 SGB V, Anlage 2 Vergütungsvereinbarung, S. 3–8
//   Logopädie (19):    Vertrag § 125 Abs. 1 SGB V (SSSST), Anlage 2 i. d. F. vom 12.02.2026, Abschnitt 6, S. 5 ff.
// Preisstand 01.07.2026, gelesen im Dezember 2026.
// Neue Preisrunde: neues Fenster hier als eigene Tabelle ergänzen, wieder aus einer zweiten Lesung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolvePreis } from './resolver.js';
import { preisfensterFuer } from '../codes/fachbereich.js';

/** Leistungstag im Fenster ab 01.07.2026. */
const TAG = '2026-12-23';

/** @typedef {[nummer: string, preis: number | null, zuzahlung: number | null]} Soll  null = kein Festpreis bzw. zuzahlungsfrei */
/** @type {Soll[]} */
const ERGO = [
  ['54002', 43.16, 4.32], ['54102', 59.27, 5.93], ['54122', 59.27, 5.93], ['54103', 79.03, 7.90],
  ['54123', 79.03, 7.90], ['54104', 59.27, 5.93], ['54124', 59.27, 5.93], ['54105', 98.79, 9.88],
  ['54125', 98.79, 9.88], ['54107', 158.05, 15.81], ['54127', 158.05, 15.81], ['54108', 182.51, 18.25],
  ['54128', 182.51, 18.25], ['54109', 158.05, 15.81], ['54129', 158.05, 15.81], ['54112', 158.05, 15.81],
  ['54132', 158.05, 15.81], ['54205', 47.42, 4.74], ['54225', 47.42, 4.74], ['54206', 63.23, 6.32],
  ['54226', 63.23, 6.32], ['54207', 47.42, 4.74], ['54227', 47.42, 4.74], ['54208', 79.03, 7.90],
  ['54228', 79.03, 7.90], ['54209', 20.75, 2.08], ['54229', 20.75, 2.08], ['54210', 27.66, 2.77],
  ['54230', 27.66, 2.77], ['54211', 27.66, 2.77], ['54231', 27.66, 2.77], ['54212', 48.41, 4.84],
  ['54232', 48.41, 4.84], ['54301', 8.86, 0.89], ['54405', null, null], ['54406', null, null],
  ['59702', 1.25, null], ['59932', 28.69, 2.87], ['59952', 28.69, 2.87], ['59953', 18.71, 1.87],
];
/** @type {Soll[]} */
const LOGO = [
  ['33010', 120.86, 12.09], ['33011', 60.43, 6.04], ['33102', 57.06, 5.71], ['33122', 57.06, 5.71],
  ['33103', 76.06, 7.61], ['33123', 76.06, 7.61], ['33104', 95.10, 9.51], ['33124', 95.10, 9.51],
  ['33220', 68.45, 6.85], ['33240', 68.45, 6.85], ['33223', 119.83, 11.98], ['33243', 119.83, 11.98],
  ['33222', 34.24, 3.42], ['33242', 34.24, 3.42], ['33224', 59.91, 5.99], ['33244', 59.91, 5.99],
  ['39901', 23.06, 2.31], ['33302', 6.72, null], ['33303', 120.86, null],
];

for (const [bereich, tabelle, anzahl] of /** @type {const} */ ([['ergo', ERGO, 40], ['logo', LOGO, 19]])) {
  test(`${bereich}: Preis und Zuzahlung jeder Position stimmen mit der zweiten Lesung überein`, () => {
    for (const [nummer, preis, zuzahlung] of tabelle) for (const code of [nummer, 'X' + nummer.slice(1)]) {
      const opts = { bereich, code, datum: TAG, abrechnung: true };
      if (preis === null) {
        assert.throws(() => resolvePreis(opts), { status: 422, code: 'PREIS_NICHT_FESTGELEGT' }, code);
        continue;
      }
      const r = resolvePreis(opts);
      assert.deepEqual([r.preis_eur, r.zuzahlung_eur, r.position_frei], [preis, zuzahlung ?? 0, zuzahlung === null], code);
    }
  });

  test(`${bereich}: die Preisliste enthält genau diese ${anzahl} Positionen`, () => {
    assert.equal(tabelle.length, anzahl);
    const fenster = preisfensterFuer(bereich).find((f) => f.gueltig_ab <= TAG && f.gueltig_bis >= TAG);
    assert.deepEqual(fenster?.positionen.map((p) => p.hpnr).sort(), tabelle.map(([nummer]) => nummer).sort());
  });
}
