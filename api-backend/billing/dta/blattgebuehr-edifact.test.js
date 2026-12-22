// Ops #415 — Verordnungsblattgebühr 10/15 € bis in den EDIFACT-Text (BES/GZF) und UNH-Version V21/V22.
// Quelle: § 61 S. 3 SGB V i. d. F. BGBl. 2026 I Nr. 228 (W-43) · Anlage 1 TP5 V21/V22 Stand 18.12.2026 § 5.5.3.3.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDtaFile } from './builder.js';
import { pruefeDatenstrom } from './preflight.js';
import { physioFixture } from './fixtures.js';

/** @typedef {import('./preflight.js').DtaInput} DtaInput */
const DEZ = ['2026-12-28', '2027-01-04', '2027-01-11'];
const JAN = ['2027-01-04', '2027-01-11', '2027-01-18'];

/**
 * @param {string} datum @param {string[]} tage
 * @param {{ kz?: string, frei?: number[], pauschaleFrei?: boolean, vkz?: string, einzel?: number, zu?: number }} [o]
 */
function datei(datum, tage, { kz = '3', frei = [], pauschaleFrei, vkz = '01', einzel = 30, zu = 3 } = {}) {
  const f = /** @type {any} */ (structuredClone(physioFixture));
  f.rechnung.datum = datum;   // preflight:false in der Fixture — Leistungstage liegen heute noch in der Zukunft
  f.vkz = vkz;
  f.absender.ik = '801234561';   // gültige Prüfziffer — das URI-Segment (VKZ 03) prüft sie
  const p = f.prescriptions[0];
  p.verordnung.ausstellungsdatum = '2026-12-15';
  p.verordnung.zuzahlungskennzeichen = kz;
  if (pauschaleFrei !== undefined) p.verordnung.pauschaleFrei = pauschaleFrei;   // so setzen es beide Mapper (tagesstatus.js)
  p.sessions = tage.map((d, i) => ({
    positionsnummer: '20501', datumLeistung: d, anzahl: 1, einzelbetrag: einzel,
    zuzahlungProPos: frei.includes(i) ? 0 : zu, position_frei: frei.includes(i),
  }));
  if (vkz === '03') {
    p.urspruenglich = { ikLeistungserbringer: '801234561', sammelRechnungsnummer: 'R2027-W03-001',
      einzelRechnungsnummer: '0', rechnungsdatum: '2027-01-20', belegnummer: p.patient.belegnummer };
  }
  const { content } = buildDtaFile(/** @type {DtaInput} */ (f));
  pruefeDatenstrom(content);
  const seg = content.split("'");
  return {
    geld: seg.find((s) => /^(BES|GZF)\+/.test(s)),
    ges: seg.find((s) => s.startsWith('GES+00')),
    unh: seg.filter((s) => s.startsWith('UNH')).map((s) => s.split('+')[2]),
  };
}

for (const [name, datum, tage, opt, geld, version] of /** @type {Array<[string, string, string[], any, string, string]>} */ ([
  ['Dez-Beginn, Januar-Datei',      '2027-01-20', DEZ, {}, 'BES+90,00+19,00+9,00+10,00', '21'],
  ['Dez-Beginn, Februar-Datei',     '2027-02-10', DEZ, {}, 'BES+90,00+19,00+9,00+10,00', '22'],
  ['Jan-Beginn, V21',               '2027-01-20', JAN, {}, 'BES+90,00+24,00+9,00+15,00', '21'],
  ['Jan-Beginn, V22',               '2027-02-01', JAN, {}, 'BES+90,00+24,00+9,00+15,00', '22'],
  ['Grenztag 31.12.2026',           '2027-01-20', ['2026-12-31', '2027-01-04'], {}, 'BES+60,00+16,00+6,00+10,00', '21'],
  ['Grenztag 01.01.2027',           '2027-01-20', ['2027-01-01', '2027-01-04'], {}, 'BES+60,00+21,00+6,00+15,00', '21'],
  ['Deckel Brutto − 10 %',          '2027-01-20', ['2027-01-04'], { einzel: 12, zu: 1.2 }, 'BES+12,00+12,00+1,20+10,80', '21'],
  ['KZ 4: 2026 pflichtig → frei',   '2027-01-20', DEZ, { kz: '4', frei: [1, 2] }, 'BES+90,00+13,00+3,00+10,00', '21'],
  ['KZ 5: 2026 frei → pflichtig',   '2027-01-20', DEZ, { kz: '5', frei: [0] }, 'BES+90,00+6,00+6,00+0,00', '21'],
  ['H1: Dez frei, Jan pflichtig',   '2027-01-20', DEZ, { kz: '5', frei: [0], pauschaleFrei: true }, 'BES+90,00+6,00+6,00+0,00', '21'],
  ['H1: frei ausgestellt, ab Jan',  '2027-01-20', JAN, { kz: '5', pauschaleFrei: false }, 'BES+90,00+24,00+9,00+15,00', '21'],
  ['VKZ 03, Beginn 2026',           '2027-03-01', DEZ, { kz: '2', vkz: '03' }, 'GZF+19,00+9,00+10,00', '22'],
  ['VKZ 03, Beginn 2027',           '2027-03-01', JAN, { kz: '2', vkz: '03' }, 'GZF+24,00+9,00+15,00', '22'],
])) {
  test(`EDIFACT Blattgebühr — ${name}`, () => {
    const d = datei(datum, tage, opt);
    assert.equal(d.geld, geld);
    assert.deepEqual(d.unh, [`SLGA:${version}:0:0`, `SLLA:${version}:0:0`]);
    const zu = geld.split('+')[geld.startsWith('BES') ? 2 : 1];
    assert.equal(/** @type {string} */ (d.ges).split('+')[geld.startsWith('BES') ? 4 : 2], zu, 'SLGA-Summe trägt dieselbe Zuzahlung');
  });
}

test('EDIFACT H1: pflichtig ausgestellt, alle Leistungstage frei → KZ 4, keine Zuzahlung in Fall und Sammelrechnung', () => {
  const d = datei('2027-02-10', JAN, { kz: '4', frei: [0, 1, 2], pauschaleFrei: true });
  assert.equal(d.geld, 'BES+90,00');   // ohne Zuzahlung enden die Felder nach dem Brutto, wie bei KZ 1
  assert.equal(d.geld, datei('2027-02-10', JAN, { kz: '1', frei: [0, 1, 2] }).geld);
  assert.equal(d.ges, datei('2027-02-10', JAN, { kz: '1', frei: [0, 1, 2] }).ges);
});
