// node api-backend/billing/zuzahlung/zuzahlungPrint.test.js
import { renderZuzahlungsrechnung } from '../pdf/zuzahlungsrechnung.template.js';
import assert from 'node:assert/strict';

let pass = 0, fail = 0;
/**
 * @param {string} name
 * @param {() => void} fn
 */
function test(name, fn) {
  try { fn(); console.log('  ok   ' + name); pass++; }
  catch (e) { console.log('  FAIL ' + name + '\n       ' + (e instanceof Error ? e.message : String(e))); fail++; }
}

console.log('Zuzahlungsrechnung print generation test');

test('correctly maps fields to A4 printout structure', () => {
  const opts = {
    praxis: { name: 'Therapiezentrum', strasse: 'Musterweg 1', plz_ort: '53721 Siegburg', telefon: '123' },
    patient: { vorname: 'Jane', nachname: 'Doe', strasse: 'Bahnstr. 4', plz: '53721', ort: 'Siegburg' },
    rechnung: { nummer: 'ZU-12345', datum: new Date(), faelligkeit: new Date() },
    sessions: [{ datum: new Date(), position: 'X0501', bezeichnung: 'KG', brutto: 35.00, zuzahlung: 3.50 }],
    totals: { brutto: 35.00, prozZuzahlung: 3.50, pauschZuzahlung: 10.00, gesZuzahlung: 13.50 }
  };
  const html = renderZuzahlungsrechnung(opts);
  assert.ok(html.includes('ZU-12345'), 'should contain invoice number');
  assert.ok(html.includes('Jane Doe'), 'should contain patient name');
  // German formatting check
  assert.ok(html.includes('13,50') && html.includes('€'), 'should contain total amount');
});

test('Physio: verordnete Zeilen ohne Datum, Grundlage, Korrektur und bereits gezahlt (Ops #419)', () => {
  const html = renderZuzahlungsrechnung({
    sessions: [{ datum: '2026-12-07', position: 'X0501', zuzahlung: 2.96 }, { datum: null, geplant: true, position: 'X0501', zuzahlung: 2.96 }],
    totals: { prozZuzahlung: 8.88, pauschZuzahlung: 10, gesZuzahlung: 18.88, grundlage: 'Fällig am 1. Behandlungstag', anpassung: -1, bereitsGezahlt: 8, offen: 10.88 },
  });
  for (const t of ['<td>verordnet</td>', 'Fällig am 1. Behandlungstag', 'Korrektur', 'davon bereits gezahlt', '10,88']) assert.ok(html.includes(t), t);
  const podo = renderZuzahlungsrechnung({ sessions: [{ datum: '2026-12-07', zuzahlung: 3 }], totals: { gesZuzahlung: 13 } });
  for (const t of ['verordnet</td>', 'Korrektur', 'bereits gezahlt']) assert.ok(!podo.includes(t), t);
});

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail > 0 ? 1 : 0);
