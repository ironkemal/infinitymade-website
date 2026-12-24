// Je Gesamtrechnung (Karten-IK) eine SLGA und genau eine SLLA, darin je Verordnung ein Block INV … BES/GZF.
//   node --test api-backend/billing/dta/slla-je-gesamtrechnung.test.js
//
// Anlage 1 TP5 V21 (V22 wortgleich): Kap. 5.3.2 (Block je Karten-IK: eine SLGA, eine SLLA), Kap. 5.5.3.1 (FKT und REC einmal je
// SLLA, INV „1 - n je SLLA", URI „1 je INV") und Kap. 5.5.3.3 („Die Segmentfolge INV bis BES ist so oft wiederholbar, wie
// Abrechnungsfälle … vorliegen").
//
// Das Soll steht unten von Hand: Segmentfolge, Zähler und Beträge sind aus diesen Kapiteln abgeleitet, nicht aus der Ausgabe kopiert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDtaFile } from './builder.js';
import { podoFixture } from './fixtures.js';
import { pruefeDatenstrom } from './preflight.js';
import { legsFuer, abrechnungscodeAusLegs, tarifkennzeichenAusLegs } from '../codes/legs.js';

const KT = '101000000';
const KARTE = { A: '101000001', B: '101000002' };
const URSPRUNG_IK = '800000000';
/** Fachbereich, Heilmittelbereich in ZHE (1 Physio, 2 Podologie, 3 Logopädie, 4 Ergotherapie), Position. */
const BEREICHE = /** @type {const} */ ([['physiotherapy', '1', '20501'], ['podologie', '2', '78010'], ['logopaedie', '3', '33103'], ['ergotherapie', '4', '54105']]);
/** Rechnungsdatum je Version: V22 gilt ab Erstellungsdatum 01.02.2027. */
const TAG = /** @type {const} */ ({ 21: '2026-08-28', 22: '2027-03-01' });

/**
 * Verordnung Nr. `nr` hat Beleg `B-<nr>`, Preis `nr` × 100 €, keine eigene Zuzahlung (VKZ 03: Forderung nr × 10 € und 10 € Pauschale).
 * @param {readonly [string, string, string]} bereich @param {number} nr @param {string} karte @param {string} vkz
 */
function verordnung([fachbereich, heilmittelBereich, positionsnummer], nr, karte, vkz) {
  const p = /** @type {any} */ (structuredClone(podoFixture.prescriptions[0]));
  const legs = legsFuer(fachbereich);
  Object.assign(p.patient, { belegnummer: `B-${nr}`, nachname: `Test${nr}` });
  Object.assign(p.verordnung, { heilmittelBereich, therapiefrequenz: heilmittelBereich === '2' ? '0' : '1', kostentraegerIk: KT, krankenkasseIk: karte,
    zuzahlungskennzeichen: vkz === '03' ? '2' : '0', ...(vkz === '03' ? { pauschZuzahlung: 10 } : {}) });
  p.tarif = { abrechnungscode: abrechnungscodeAusLegs(legs), tarifkennzeichen: tarifkennzeichenAusLegs(legs) };
  p.sessions = [{ positionsnummer, datumLeistung: '2026-08-27', anzahl: 1, einzelbetrag: nr * 100, zuzahlungProPos: vkz === '03' ? nr * 10 : 0 }];
  if (vkz !== '01') p.urspruenglich = { ikLeistungserbringer: URSPRUNG_IK, sammelRechnungsnummer: `ALT-${nr}`, einzelRechnungsnummer: '0', rechnungsdatum: '2026-08-01', belegnummer: `ALT-B-${nr}` };
  return p;
}
/** @param {any} bereich @param {string[]} karten @param {string} vkz @param {21 | 22} version */
const baue = (bereich, karten, vkz, version) => buildDtaFile(/** @type {any} */ ({
  ...structuredClone(podoFixture), vkz, rechnung: { ...podoFixture.rechnung, datum: TAG[version] },
  prescriptions: karten.map((k, i) => verordnung(bereich, i + 1, k, vkz)),
}));
/** Alle Segmente als Feldlisten. @param {string} inhalt */
const segmente = (inhalt) => inhalt.split("'").map(s => s.trim()).filter(Boolean).map(s => s.split('+'));
/** @param {string} inhalt */
const kopfFolge = (inhalt) => segmente(inhalt).map(f => f[0]).join(' ');

/** Ein Block je Verordnung, von Hand: URI nur außerhalb der Erstrechnung, VKZ 03 schließt mit GZF. @param {string} vkz */
const block = (vkz) => `INV ${vkz === '01' ? '' : 'URI '}NAD EHE ZHE DIA ${vkz === '03' ? 'GZF' : 'BES'}`;
const SLGA = 'UNH FKT REC GES GES NAM UNT';

for (const version of /** @type {const} */ ([21, 22])) for (const vkz of ['01', '02', '03', '04', '10']) {
  test(`V${version}, VKZ ${vkz}: zwei Verordnungen einer Krankenkasse stehen in EINER SLLA`, () => {
    for (const bereich of BEREICHE) {
      const { content, messageCount } = baue(bereich, [KARTE.A, KARTE.A], vkz, version);
      assert.equal(kopfFolge(content), `UNB ${SLGA} UNH FKT REC ${block(vkz)} ${block(vkz)} UNT UNZ`, bereich[0]);
      const seg = segmente(content);
      const alle = (/** @type {string} */ t) => seg.filter(f => f[0] === t);
      assert.deepEqual(alle('UNH').map(f => f.slice(1)), [['00001', `SLGA:${version}:0:0`], ['00002', `SLLA:${version}:0:0`]]);
      // SLGA: 7 Segmente. SLLA: UNH FKT REC UNT = 4, dazu je Verordnung 6 oder, mit URI, 7.
      assert.deepEqual(alle('UNT').map(f => f.slice(1)), [['000007', '00001'], [vkz === '01' ? '000016' : '000018', '00002']]);
      assert.equal(alle('UNZ')[0][1], '000002');
      assert.equal(messageCount, 2);
    }
  });

  test(`V${version}, VKZ ${vkz}: zwei Krankenkassen mit je zwei Verordnungen, je Krankenkasse eine SLLA`, () => {
    for (const bereich of BEREICHE) {
      // Eingabe A, B, B, A: Krankenkasse A bekommt die Verordnungen 1 und 4, Krankenkasse B die Verordnungen 2 und 3.
      const { content, messageCount } = baue(bereich, [KARTE.A, KARTE.B, KARTE.B, KARTE.A], vkz, version);
      const slla = `UNH FKT REC ${block(vkz)} ${block(vkz)} UNT`;
      assert.equal(kopfFolge(content), `UNB ${SLGA} ${SLGA} ${slla} ${SLGA} ${slla} UNZ`, bereich[0]);
      const seg = segmente(content);
      const alle = (/** @type {string} */ t) => seg.filter(f => f[0] === t);
      const fall = vkz === '01' ? '000016' : '000018';
      assert.deepEqual(alle('UNT').map(f => f.slice(1)), [['000007', '00001'], ['000007', '00002'], [fall, '00003'], ['000007', '00004'], [fall, '00005']]);
      assert.equal(alle('UNZ')[0][1], '000005');
      assert.equal(messageCount, 5);
      // Nachrichten: Sammel-SLGA (:0), SLGA und SLLA für A (:1), SLGA und SLLA für B (:2).
      assert.deepEqual(alle('REC').map(f => f[1].split(':')[1]), ['0', '1', '1', '2', '2']);
      assert.deepEqual(alle('FKT').map(f => [f[1], f[5]]), ['', KARTE.A, KARTE.A, KARTE.B, KARTE.B].map(k => [vkz, k]));
      assert.deepEqual(alle('INV').map(f => f[4]), ['B-1', 'B-4', 'B-2', 'B-3']);
      // Summen je Krankenkasse: A 100 + 400, B 200 + 300, Sammelrechnung 1000. VKZ 03: Zuzahlung A 20 + 50, B 30 + 40, zusammen 140.
      const summen = alle('GES').filter(f => f[1] === '00').map(f => f.slice(2, 5).map(b => Number(b.replace(',', '.'))));
      assert.deepEqual(summen, vkz === '03' ? [[140, 0, 140], [70, 0, 70], [70, 0, 70]] : [[1000, 1000, 0], [500, 500, 0], [500, 500, 0]]);
    }
  });

  test(`V${version}, VKZ ${vkz}: jeder Block trägt Name, Ursprung und Betrag seiner eigenen Verordnung`, () => {
    for (const bereich of BEREICHE) {
      const { content } = baue(bereich, [KARTE.A, KARTE.B, KARTE.B, KARTE.A], vkz, version);
      /** @type {string[][][]} */ const bloecke = [];
      for (const f of segmente(content)) { if (f[0] === 'INV') bloecke.push([]); bloecke.at(-1)?.push(f); }
      assert.deepEqual(bloecke.map((b) => {
        const feld = (/** @type {string} */ t) => b.find(f => f[0] === t) || [];
        return [feld('INV')[4], feld('NAD')[1], feld('URI')[2], feld('URI')[4], feld('EHE')[4], feld(vkz === '03' ? 'GZF' : 'BES')[1]];
      }), [1, 4, 2, 3].map(nr => [`B-${nr}`, `Test${nr}`, ...(vkz === '01' ? [undefined, undefined] : [`ALT-${nr}:0`, `ALT-B-${nr}`]),
        `${nr * 100},00`, vkz === '03' ? `${nr * 10 + 10},00` : `${nr * 100},00`]));
    }
  });
}

// Eine Datei von vor dem 24.12.2026: Rechnung :1 mit drei Verordnungen in drei SLLA, Rechnung :2 mit einer (Herkunft: siehe
// zuzahlungsforderung-ursprung.test.js).
const ALT = readFileSync(new URL('./__golden__/ursprung-alt.edi', import.meta.url), 'latin1');

test('Prüfung: eine auf mehrere SLLA verteilte Gesamtrechnung wird mit genau einer Meldung abgewiesen', () => {
  assert.throws(() => pruefeDatenstrom(ALT), (/** @type {Error} */ e) => {
    assert.equal(e.message.split('auf mehrere SLLA verteilt').length - 1, 1, e.message);
    // Die Summen werden weiter über alle SLLA der Gesamtrechnung gebildet: keine Folgemeldung.
    assert.doesNotMatch(e.message, /GES|ohne/);
    return true;
  });
});

test('Prüfung: gespeicherte Ursprungsdateien der alten Form bleiben lesbar, ihre Fehler werden weiter erkannt', () => {
  const alsAlt = (/** @type {string} */ inhalt) => pruefeDatenstrom(inhalt, { altdatei: true });
  // UNB, zweimal SLGA mit 7 und Sammel-SLGA mit 7, SLLA mit 10, 10, 11 und 10, UNZ.
  assert.deepEqual(alsAlt(ALT), { segmente: 64, nachrichten: 7 });
  assert.throws(() => alsAlt(ALT.replace('BES+50,00', 'BES+51,00')), /BES-Brutto/);
  assert.throws(() => alsAlt(ALT.replaceAll('+95,01+138,90+43,89', '+94,01+137,90+43,89')), /SLGA-GES/);
  assert.throws(() => alsAlt(ALT.replace("INV+C123456780+10000++B-3'", '')), /Segmentfolge/);
});
