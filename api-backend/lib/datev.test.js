import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalisiereEinstellungen, fehlendeAngaben, buchungenAus, erzeugeExtfCsv,
  wirtschaftsjahr, belegfeld, kostenstelle, EXTF_SPALTEN,
} from './datev.js';

const E = normalisiereEinstellungen({ beraternummer: '1234567', mandantennummer: '10001' });

test('Einstellungen: Vorschläge SKR03, SKR04 umgeschaltet, Unsinn verworfen', () => {
  assert.equal(E.geldkonten.kasse, '1000');
  assert.equal(E.erloeskonten.gkv, '8100');
  const v4 = normalisiereEinstellungen({ kontenrahmen: 'SKR04', erloeskonten: { gkv: '4105' }, wj_beginn: '13-01' });
  assert.equal(v4.geldkonten.bank, '1800');
  assert.equal(v4.erloeskonten.gkv, '4105');
  assert.equal(v4.wj_beginn, '01-01');
  assert.deepEqual(fehlendeAngaben(normalisiereEinstellungen({})).length, 2);
  assert.deepEqual(fehlendeAngaben(E), []);
});

test('Buchungen: Belegliste + GKV, Storno als Haben auf dem Konto des Originals, Abschreibung fehlt', () => {
  const b = buchungenAus({
    belege: [
      { id: 'a', beleg_nr: 7, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-03-31T22:30:00Z' },
      { id: 'b', beleg_nr: 8, type: 'rechnung', zahlart: 'ueberweisung', amount_eur: 80, created_at: '2026-04-02T10:00:00Z', invoice_id: 'i1' },
      { id: 'c', beleg_nr: 9, type: 'storno', zahlart: 'ueberweisung', amount_eur: -80, created_at: '2026-04-03T10:00:00Z', storno_von: 'b' },
    ],
    invoiceTypen: new Map([['i1', 'selbstzahler']]),
    invoiceNr: new Map([['i1', 'RE-2026-001']]),
    originale: new Map([['b', { type: 'rechnung', invoice_id: 'i1' }]]),
    gkv: [
      { art: 'zahlung', betrag_eur: 500, datum: '2026-04-10', einzel_rechnungsnummer: 'A.1' },
      { art: 'ruecklastschrift', betrag_eur: -50, datum: '2026-04-11', einzel_rechnungsnummer: 'A.1' },
      { art: 'abschreibung', betrag_eur: 20, datum: '2026-04-12' },
    ],
  }, normalisiereEinstellungen({ beraternummer: '1234567', mandantennummer: '1', erloeskonten: { selbstzahler: '8101' } }));
  assert.equal(b.length, 5);
  assert.equal(b[0].datum, '2026-04-01', 'Berliner Tag, nicht UTC');
  assert.equal(b[0].konto, '1000');
  const storno = b.find(x => x.belegfeld1 === '9');
  assert.ok(storno);
  assert.equal(storno.sh, 'H');
  assert.equal(storno.betrag, 80);
  assert.equal(storno.gegenkonto, '8101');
  assert.equal(storno.konto, '1200');
  assert.ok(!/Muster|Erika/.test(JSON.stringify(b)));
  assert.equal(b.filter(x => x.text.startsWith('GKV')).map(x => x.sh).join(), 'S,H');
});

// Ops #410 (P1-Zusage): Standort als Kostenstelle KOST1, zwei Standorte + ohne Zuordnung.
const S1 = '11111111-1111-4111-8111-111111111111';
const S2 = '22222222-2222-4222-8222-222222222222';
const S3 = '33333333-3333-4333-8333-333333333333';

test('Kostenstellen: nur UUID-Schlüssel, nur DATEV-Zeichen, max. 36, ungültig fällt weg', () => {
  const e = normalisiereEinstellungen({ kostenstellen: { [S1]: ' 100 ', [S2.toUpperCase()]: 'Nord_2', [S3]: 'ä-1', kaputt: '1', ['44444444-4444-4444-8444-444444444444']: 'x'.repeat(37) } });
  assert.deepEqual(e.kostenstellen, { [S1]: '100', [S2]: 'Nord_2' });
  assert.deepEqual(normalisiereEinstellungen({}).kostenstellen, {});
  assert.deepEqual(normalisiereEinstellungen({ kostenstellen: 'x' }).kostenstellen, {});
  assert.equal(kostenstelle('Standort 1'), 'Standort 1');
  assert.equal(kostenstelle('a;b'), '');
});

test('Kostenstellen: Rechnung, Verordnung, Storno, GKV je Standort; ohne Verweis oder Zuordnung leer', () => {
  const e = normalisiereEinstellungen({ beraternummer: '1234567', mandantennummer: '1', kostenstellen: { [S1]: '100', [S2]: '200' } });
  const b = buchungenAus({
    belege: [
      { id: 'a', beleg_nr: 1, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-01T10:00:00Z', prescription_id: 'p1' },
      { id: 'b', beleg_nr: 2, type: 'rechnung', zahlart: 'bar', amount_eur: 80, created_at: '2026-04-02T10:00:00Z', invoice_id: 'i2' },
      { id: 'c', beleg_nr: 3, type: 'storno', zahlart: 'bar', amount_eur: -10, created_at: '2026-04-03T10:00:00Z', storno_von: 'a' },
      { id: 'd', beleg_nr: 4, type: 'barverkauf', zahlart: 'bar', amount_eur: 5, created_at: '2026-04-04T10:00:00Z' },
      { id: 'e', beleg_nr: 5, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-05T10:00:00Z', prescription_id: 'p3' },
      { id: 'f', beleg_nr: 6, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-06T10:00:00Z', prescription_id: 'p0' },
    ],
    originale: new Map([['a', { type: 'zuzahlung', invoice_id: null, prescription_id: 'p1' }]]),
    invoiceStandort: new Map([['i2', S2]]),
    rezeptStandort: new Map([['p1', S1], ['p3', S3], ['p0', null]]),
    gkv: [
      { art: 'zahlung', betrag_eur: 500, datum: '2026-04-10', einzel_rechnungsnummer: 'A.1', business_id: S2 },
      { art: 'zahlung', betrag_eur: 300, datum: '2026-04-11', einzel_rechnungsnummer: 'A.2', business_id: null },
    ],
  }, e);
  /** @param {string} nr */
  const k = (nr) => b.find(x => x.belegfeld1 === nr)?.kost1;
  assert.equal(k('1'), '100', 'Zuzahlung → Standort der Verordnung');
  assert.equal(k('2'), '200', 'Rechnung → Standort der Rechnung');
  assert.equal(k('3'), '100', 'Storno → Standort des Originals');
  assert.equal(k('4'), '', 'Verkauf ohne Verweis → leer');
  assert.equal(k('5'), '', 'Standort ohne Kostenstelle → leer');
  assert.equal(k('6'), '', 'Verordnung ohne Standort → leer');
  assert.equal(k('A.1'), '200');
  assert.equal(k('A.2'), '');
  const ohne = buchungenAus({ belege: [{ beleg_nr: 1, type: 'zuzahlung', amount_eur: 1, created_at: '2026-04-01T10:00:00Z', prescription_id: 'p1' }], rezeptStandort: new Map([['p1', S1]]) }, E);
  assert.equal(ohne[0].kost1, '', 'ohne eingetragene Kostenstellen nie gefüllt');
});

test('GKV-Zahlung nennt Sammel- und Einzelnummer; ohne Einzelnummer wie bisher', () => {
  const gkv = (/** @type {any} */ mehr) => buchungenAus({ gkv: [{ art: 'zahlung', betrag_eur: 500, datum: '2026-04-10', business_id: null, ...mehr }] }, E)[0];
  const sammel = { abrechnung: { rechnungsnummer: 'R2026-W35-002' } };
  const mit = gkv({ einzel_rechnungsnummer: '2', ...sammel });
  assert.equal(belegfeld(mit.belegfeld1), 'R2026-W35-002/2', 'im erlaubten Zeichensatz, unverändert in der Datei');
  assert.equal(mit.text, 'GKV-Zahlung RE R2026-W35-002:2', 'Schreibweise der Abrechnungsdatei');
  assert.notEqual(mit.belegfeld1, gkv({ einzel_rechnungsnummer: '1', ...sammel }).belegfeld1);
  const ohne = gkv({ einzel_rechnungsnummer: null, ...sammel });
  assert.deepEqual([ohne.belegfeld1, ohne.text], ['', 'GKV-Zahlung']);
  // Längste zulässige Nummern (Anlage 1 TP5 V21, Kap. 5.5.2: 14 und 6 Stellen) passen in Belegfeld 1 (36) und den Buchungstext (60).
  const lang = gkv({ art: 'ruecklastschrift', betrag_eur: -1, einzel_rechnungsnummer: '9'.repeat(6), abrechnung: { rechnungsnummer: 'R'.repeat(14) } });
  assert.equal(belegfeld(lang.belegfeld1), lang.belegfeld1);
  assert.ok(lang.text.length <= 60);
});

test('EXTF: KOST1 steht in Feld #37, leer bleibt leer', () => {
  assert.equal(EXTF_SPALTEN.indexOf('KOST1 - Kostenstelle'), 36);
  const zeile = (/** @type {string} */ kost1) => erzeugeExtfCsv(
    [{ betrag: 1, sh: 'S', konto: '1000', gegenkonto: '8100', datum: '2026-04-09', belegfeld1: '1', text: 'x', kost1 }],
    { einstellungen: E, von: '2026-04-01', bis: '2026-04-30' }).toString('latin1').split('\r\n')[2].split(';');
  const mit = zeile('Nord 1');
  assert.equal(mit.length, 125);
  assert.equal(mit[36], '"Nord 1"');
  assert.equal(zeile('')[36], '');
});

test('Wirtschaftsjahr und Belegfeld', () => {
  assert.deepEqual(wirtschaftsjahr('2026-03-01', '07-01'), { beginn: '2025-07-01', naechster: '2026-07-01' });
  assert.equal(belegfeld('A.1 ä;x'), 'A-1---x');
  assert.equal(belegfeld('x'.repeat(40)).length, 36);
});

test('EXTF: Kopf 31 Felder, 125 Spalten je Zeile, CRLF, Latin-1, Komma, TTMM', () => {
  const buf = erzeugeExtfCsv(
    [{ betrag: 1234.5, sh: 'S', konto: '1200', gegenkonto: '8100', datum: '2026-04-09', belegfeld1: 'RE-1', text: 'Zuzahlung Beleg 1 "x" Grüße' }],
    { einstellungen: E, von: '2026-04-01', bis: '2026-04-30', erzeugtAm: new Date('2026-10-22T10:00:00Z') });
  const s = buf.toString('latin1');
  assert.ok(s.endsWith('\r\n'));
  const z = s.split('\r\n');
  assert.equal(z[0].split(';').length, 31);
  assert.match(z[0], /^"EXTF";700;21;"Buchungsstapel";13;20261022120000000;;"";"";"";1234567;10001;20260101;4;20260401;20260430;/);
  assert.equal(z[1].split(';').length, 125);
  assert.equal(z[2].split(';').length, 125);
  assert.match(z[2], /^1234,50;"S";"EUR";;;;1200;8100;;0904;"RE-1";;;"Zuzahlung Beleg 1 ""x"" Grüße";/);
  assert.ok(buf.includes(Buffer.from([0xfc])), 'ü als 0xFC');
});

test('EXTF: Zeitraum über das Wirtschaftsjahr wird abgelehnt', () => {
  assert.throws(() => erzeugeExtfCsv([], { einstellungen: E, von: '2026-12-01', bis: '2027-01-31' }), (/** @param {unknown} e */ e) => (/** @type {{ status?: number }} */ (e))?.status === 400);
});

test('Schritt 8 (0183): Erstattung wird als Haben-Buchung auf Bank/Erlös der Rechnung exportiert', () => {
  const e = normalisiereEinstellungen({ beraternummer: '1234567', mandantennummer: '10001', erloeskonten: { privat: '8102' } });
  const b = buchungenAus({
    belege: [
      { id: 'e1', beleg_nr: 12, type: 'erstattung', zahlart: 'ueberweisung', amount_eur: -40, created_at: '2026-04-14T10:00:00Z', invoice_id: 'i1' },
    ],
    invoiceTypen: new Map([['i1', 'privat']]),
    invoiceNr: new Map([['i1', 'INV-2026-0042']]),
  }, e);
  assert.equal(b.length, 1);
  assert.equal(b[0].sh, 'H');
  assert.equal(b[0].betrag, 40);
  assert.equal(b[0].konto, '1200');
  assert.equal(b[0].gegenkonto, '8102');
  assert.equal(b[0].belegfeld1, '12');
  assert.match(b[0].text, /^Erstattung/);
  assert.match(b[0].text, /INV-2026-0042/);
  const csv = erzeugeExtfCsv(b, { einstellungen: e, von: '2026-04-01', bis: '2026-04-30' }).toString('latin1');
  assert.match(csv, /40,00;"H";"EUR";;;;1200;8102;;1404;"12";;;"Erstattung/);
});

test('Privat-, Selbstzahler- und BG-Rechnung mit Verordnung: Konto und Text der Rechnungsart, nicht Zuzahlung', () => {
  const e = normalisiereEinstellungen({ erloeskonten: { zuzahlung: '8101', privat: '8102', selbstzahler: '8103', bg: '8104' } });
  const b = buchungenAus({
    belege: [
      // rechnung_zahlung_buchen schreibt bei jeder Rechnung mit Verordnung type='zuzahlung'.
      { id: 'p', beleg_nr: 1, type: 'zuzahlung', zahlart: 'bar', amount_eur: 80, created_at: '2026-04-14T10:00:00Z', invoice_id: 'ip', prescription_id: 'rx' },
      { id: 's', beleg_nr: 2, type: 'zuzahlung', zahlart: 'bar', amount_eur: 30, created_at: '2026-04-14T10:00:00Z', invoice_id: 'is', prescription_id: 'rx' },
      { id: 'g', beleg_nr: 3, type: 'zuzahlung', zahlart: 'bar', amount_eur: 40, created_at: '2026-04-14T10:00:00Z', invoice_id: 'ib', prescription_id: 'rx' },
      { id: 'e', beleg_nr: 4, type: 'erstattung', zahlart: 'bar', amount_eur: -20, created_at: '2026-04-14T10:00:00Z', invoice_id: 'ip', prescription_id: 'rx' },
      { id: 'x', beleg_nr: 5, type: 'storno', zahlart: 'bar', amount_eur: -30, created_at: '2026-04-14T10:00:00Z', invoice_id: 'is', prescription_id: 'rx', storno_von: 's' },
      // Echte Zuzahlungen: mit Zuzahlungsrechnung und ohne Rechnung.
      { id: 'z', beleg_nr: 6, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-14T10:00:00Z', invoice_id: 'iz', prescription_id: 'rx' },
      { id: 'o', beleg_nr: 7, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-14T10:00:00Z', prescription_id: 'rx' },
      { id: 'ez', beleg_nr: 8, type: 'erstattung', zahlart: 'bar', amount_eur: -10, created_at: '2026-04-14T10:00:00Z', invoice_id: 'iz', prescription_id: 'rx' },
    ],
    originale: new Map([['s', { type: 'zuzahlung', invoice_id: 'is', prescription_id: 'rx' }]]),
    invoiceTypen: new Map([['ip', 'privat'], ['is', 'selbstzahler'], ['ib', 'bg'], ['iz', 'zuzahlung']]),
  }, e);
  assert.deepEqual(b.map(x => [x.belegfeld1, x.gegenkonto, x.sh, x.text]), [
    ['1', '8102', 'S', 'Rechnung Beleg 1'],
    ['2', '8103', 'S', 'Rechnung Beleg 2'],
    ['3', '8104', 'S', 'Rechnung Beleg 3'],
    ['4', '8102', 'H', 'Erstattung Beleg 4'],
    ['5', '8103', 'H', 'Storno Rechnung Beleg 5'],
    ['6', '8101', 'S', 'Zuzahlung Beleg 6'],
    ['7', '8101', 'S', 'Zuzahlung Beleg 7'],
    ['8', '8101', 'H', 'Erstattung Beleg 8'],
  ]);
});

test('Spaltenüberschriften = Zeile 2 der offiziellen DATEV-Musterdatei (falls lokal vorhanden)', (t) => {
  const hier = path.dirname(fileURLToPath(import.meta.url));
  const muster = path.join(hier, '..', '..', 'wissensbank', 'gemeinsam', 'datev-format', 'Musterdaten_EXTF_Buchungsstapel.csv');
  if (!fs.existsSync(muster)) { t.skip('Musterdatei nicht im Checkout (gitignored, wissensbank W-13)'); return; }
  const zeile2 = fs.readFileSync(muster, 'utf8').split(/\r?\n/)[1];
  assert.equal(EXTF_SPALTEN.join(';'), zeile2);
});
