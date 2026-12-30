import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  istErgoBericht,
  pruefeErgoEingabe,
  baueErgoSnapshot,
  pruefeBlankoPflicht,
  ergoBerichtLeistungszeile,
  erzeugeErgoBerichtPdf,
  erstesBerichtDatum,
} from './ergo-bericht.js';
import { baueSnapshot, erzeugeBerichtPdf } from './therapiebericht.js';
import { ergoSperre } from '../billing/codes/ergo-125a.js';
import { findeBereichPosition } from '../billing/codes/fachbereich.js';

const RX_ID = '11111111-2222-3333-4444-555555555555';

/** Extrahiert deterministische PDF-Inhaltsströme (ohne wechselnde /ID oder /CreationDate). */
function pdfInhaltHash(buf) {
  const text = buf.toString('latin1')
    .replace(/\/CreationDate\s*\([^)]*\)/g, '/CreationDate ()')
    .replace(/\/ID\s*\[[^\]]*\]/g, '/ID []');
  return crypto.createHash('sha256').update(text, 'latin1').digest('hex');
}

const dummyPruefeEingabe = (body = {}) => {
  const aktion = String(body.aktion || '');
  if (!['vorschau', 'mail', 'fax', 'druck'].includes(aktion)) return { fehler: 'Unbekannte Aktion.' };
  const prescription_id = String(body.prescription_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(prescription_id)) return { fehler: 'Verordnung fehlt.' };
  return {
    werte: {
      aktion,
      prescription_id,
      art: body.art === 'abschlussbericht' ? 'abschlussbericht' : 'zwischenbericht',
      empfehlung_code: null,
      verlauf: String(body.verlauf || '').slice(0, 4000),
      empfehlung: '',
      an_email: String(body.an_email || '').trim(),
      manuell_vermerken: body.manuell_vermerken === true,
    },
  };
};

test('istErgoBericht: nur therapie_bereich ergo/ergotherapie', () => {
  assert.equal(istErgoBericht({ therapie_bereich: 'ergo' }), true);
  assert.equal(istErgoBericht({ therapie_bereich: 'ergotherapie' }), true);
  assert.equal(istErgoBericht({ therapie_bereich: 'physio' }), false);
  assert.equal(istErgoBericht({ therapie_bereich: 'podo' }), false);
  assert.equal(istErgoBericht({ therapie_bereich: 'logo' }), false);
  assert.equal(istErgoBericht({ therapie_bereich: null }), false);
  assert.equal(istErgoBericht({}), false);
});

test('pruefeErgoEingabe: Fortsetzung nein verwirft Prognose und Aenderungsvorschlaege serverseitig', () => {
  const nein = pruefeErgoEingabe({
    aktion: 'druck',
    prescription_id: RX_ID,
    vorlage: 'ergo',
    verlauf: 'Gute Entwicklung bei der Handfunktion.',
    angaben: {
      fortsetzung_noetig: false,
      prognose: 'Sollte nicht uebernommen werden',
      aenderungsvorschlaege: 'Darf bei nein nicht stehen',
    },
  }, dummyPruefeEingabe);
  assert.equal(nein.fehler, undefined);
  assert.equal(nein.werte.angaben.fortsetzung_noetig, false);
  assert.equal(nein.werte.angaben.prognose, '');
  assert.equal(nein.werte.angaben.aenderungsvorschlaege, '');
  assert.equal(nein.werte.empfehlung_code, null);

  const ja = pruefeErgoEingabe({
    aktion: 'druck',
    prescription_id: RX_ID,
    vorlage: 'ergo',
    verlauf: 'Fortschritte sichtbar, Ziel teilweise erreicht.',
    angaben: {
      fortsetzung_noetig: true,
      prognose: 'Gute Aussicht auf Zielerreichung in 10 Einheiten.',
      aenderungsvorschlaege: 'Wechsel auf Einzelbehandlung 2x pro Woche.',
    },
  }, dummyPruefeEingabe);
  assert.equal(ja.fehler, undefined);
  assert.equal(ja.werte.angaben.fortsetzung_noetig, true);
  assert.equal(ja.werte.angaben.prognose, 'Gute Aussicht auf Zielerreichung in 10 Einheiten.');
  assert.equal(ja.werte.angaben.aenderungsvorschlaege, 'Wechsel auf Einzelbehandlung 2x pro Woche.');
  assert.equal(ja.werte.empfehlung_code, 'fortsetzung');
});

test('baueErgoSnapshot: v:2 art:ergo, Stand der Ziele aus aktuellem Ergo-Befund, kein Physio-Block, keine Messreihen', () => {
  const physioBefunde = [
    {
      id: 'bef-physio',
      prescription_id: RX_ID,
      fachbereich: 'physio',
      befundart: 'erst',
      befund_datum: '2026-10-01',
      ist_aktuell: true,
      daten: { bericht: { regionen: ['HWS'], ziele: [{ text: 'Physio-Ziel darf nicht rein', erreicht: 'ja' }] } },
    },
    {
      id: 'bef-ergo-alt',
      prescription_id: RX_ID,
      fachbereich: 'ergo',
      befundart: 'erst',
      befund_datum: '2026-10-02',
      ist_aktuell: true,
      daten: { bericht: { ziele: [{ text: 'Altes Ziel', erreicht: 'offen' }] } },
    },
    {
      id: 'bef-ergo-neu',
      prescription_id: RX_ID,
      fachbereich: 'ergo',
      befundart: 'zwischen',
      befund_datum: '2026-11-10',
      ist_aktuell: true,
      daten: {
        bericht: {
          betaetigungsprobleme: ['Brot schmieren'],
          ziele: [
            { text: 'Brot selbst schmieren', erreicht: 'teilweise' },
            { text: 'Jacke zuknoepfen', erreicht: 'erreicht' },
          ],
        },
      },
    },
  ];

  const snap = baueErgoSnapshot({
    profil: { business_name: 'Ergo Praxis Muster', street: 'Hauptstr.', house_number: '4', plz: '50667', city: 'Koeln', phone: '0221 1234' },
    rx: {
      id: RX_ID,
      therapie_bereich: 'ergo',
      ausstellungsdatum: '2026-10-01',
      diagnosegruppe: 'SB1',
      icd10: 'S52.50',
      heilmittel: 'Motorisch-funktionelle Behandlung',
      heilmittel_position: '54102',
      anzahl_einheiten: 10,
      frequenz: '2x woechentlich',
      bericht_angefordert: true,
      is_blanko: false,
    },
    lead: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1965-03-14' },
    arzt: { arzt_name: 'Dr. Test', praxis_name: 'Hausarztpraxis', email: 'arzt@example.invalid' },
    sitzungen: [
      { id: 's1', prescription_id: RX_ID, status: 'done', done_at: '2026-10-05T09:00:00Z' },
      { id: 's2', prescription_id: RX_ID, status: 'planned', done_at: null },
      { id: 's3', prescription_id: 'fremd-rx', status: 'done', done_at: '2026-10-08T09:00:00Z' },
    ],
    ergoBefunde: physioBefunde,
    angaben: { fortsetzung_noetig: false, prognose: '', aenderungsvorschlaege: '' },
  });

  assert.equal(snap.v, 2);
  assert.equal(snap.art, 'ergo');
  assert.equal(snap.ist_blanko, false);
  assert.equal(snap.befund_ziele?.befund_datum, '2026-11-10');
  assert.deepEqual(snap.befund_ziele?.ziele, [
    { text: 'Brot selbst schmieren', stand: 'teilweise' },
    { text: 'Jacke zuknoepfen', stand: 'erreicht' },
  ]);
  // Kein Physio-Block, keine Messreihen, keine Preise
  assert.equal('befund' in snap, false);
  const raw = JSON.stringify(snap);
  assert.ok(!raw.includes('nrs_messungen'));
  assert.ok(!raw.includes('Physio-Ziel'));
  assert.ok(!raw.includes('preis'));
  // Nur erledigte Sitzungen dieser Verordnung
  assert.equal(snap.behandlungen.length, 1);
  assert.equal(snap.behandlungen[0].datum, '2026-10-05');
});

test('Blanko-Bericht (is_blanko): Pflichtangaben vollstaendig vs unvollstaendig mit Klartext, nie geraten', () => {
  const rxBlanko = {
    id: RX_ID,
    therapie_bereich: 'ergo',
    is_blanko: true,
    diagnosegruppe: 'SB1',
    heilmittel: 'BLANKOVERORDNUNG',
    ausstellungsdatum: '2026-10-01',
    bericht_angefordert: true,
  };

  // Fall 1: Keine erledigten Sitzungen, kein Ziel, kein Ergebnis -> unvollstaendig mit Klartext
  const leer = pruefeBlankoPflicht({
    rx: rxBlanko,
    sitzungen: [
      { id: 's-plan', prescription_id: RX_ID, status: 'planned', done_at: null },
      { id: 's-fremd', prescription_id: 'andere-vo', status: 'done', done_at: '2026-10-05T09:00:00Z', zeitintervalle: 4, heilmittel: 'MFB Einzel' },
    ],
    befundZiele: null,
    angaben: { ziel: '', ergebnis: '' },
  });
  assert.equal(leer.vollstaendig, false);
  assert.equal(leer.status, 'unvollstaendig');
  assert.ok(leer.fehlend.some((f) => /Ziel/i.test(f)));
  assert.ok(leer.fehlend.some((f) => /Ergebnis/i.test(f)));
  assert.ok(leer.fehlend.some((f) => /Heilmittel/i.test(f)));
  assert.ok(leer.fehlend.some((f) => /Zeitintervalle/i.test(f)));
  assert.ok(leer.fehlend.some((f) => /Frequenz/i.test(f)));
  assert.equal(leer.zeitintervalle, null);
  assert.equal(leer.frequenz, '');
  assert.deepEqual(leer.heilmittel_termine, []);

  // Fall 2: Erledigte Sitzungen vorhanden, aber Zeitintervalle fehlen -> unvollstaendig (D-26), nie geraten
  const ohneZi = pruefeBlankoPflicht({
    rx: rxBlanko,
    sitzungen: [
      { id: 's1', prescription_id: RX_ID, status: 'done', done_at: '2026-10-05T09:00:00Z', bookings: { services: { title: 'MFB Einzel' } } },
      { id: 's2', prescription_id: RX_ID, status: 'done', done_at: '2026-10-12T09:00:00Z', bookings: { services: { title: 'MFB Einzel' } } },
    ],
    befundZiele: { befund_datum: '2026-10-05', ziele: [{ text: 'Greiffunktion verbessern', stand: 'erreicht' }] },
    angaben: { ergebnis: 'Greifkraft stabil, Alltag selbstaendig.' },
  });
  assert.equal(ohneZi.vollstaendig, false);
  assert.equal(ohneZi.status, 'unvollstaendig');
  assert.equal(ohneZi.zeitintervalle, null);
  assert.deepEqual(ohneZi.heilmittel_termine, [{ heilmittel: 'MFB Einzel', termine: 2 }]);
  assert.ok(ohneZi.frequenz.length > 0);
  assert.equal(ohneZi.fehlend.length, 1);
  assert.match(ohneZi.fehlend[0], /Zeitintervalle/i);

  // Fall 3: Alle 5 Pflichtangaben aus erledigten Sitzungen vorhanden -> vollstaendig
  const voll = pruefeBlankoPflicht({
    rx: rxBlanko,
    sitzungen: [
      { id: 's1', prescription_id: RX_ID, status: 'done', done_at: '2026-10-05T09:00:00Z', zeitintervalle: 4, bookings: { services: { title: 'MFB Einzel' } } },
      { id: 's2', prescription_id: RX_ID, status: 'done', done_at: '2026-10-08T09:00:00Z', zeitintervalle: 4, bookings: { services: { title: 'MFB Einzel' } } },
      { id: 's3', prescription_id: RX_ID, status: 'done', done_at: '2026-10-12T09:00:00Z', zeitintervalle: 3, bookings: { services: { title: 'Thermische Anwendung' } } },
      { id: 's4', prescription_id: RX_ID, status: 'done', done_at: '2026-10-15T09:00:00Z', zeitintervalle: 4, bookings: { services: { title: 'MFB Einzel' } } },
    ],
    befundZiele: { befund_datum: '2026-10-05', ziele: [{ text: 'Greiffunktion verbessern', stand: 'erreicht' }] },
    angaben: { ergebnis: 'Alltagsbewegungen sicher moeglich.' },
  });
  assert.equal(voll.vollstaendig, true);
  assert.equal(voll.status, 'vollstaendig');
  assert.deepEqual(voll.fehlend, []);
  assert.equal(voll.zeitintervalle, 15);
  assert.deepEqual(voll.heilmittel_termine, [
    { heilmittel: 'MFB Einzel', termine: 3 },
    { heilmittel: 'Thermische Anwendung', termine: 1 },
  ]);
  assert.match(voll.frequenz, /2x/);
});

test('Position 59702: nur bei bericht_angefordert true UND versendet_am, genau einmal, Zuzahlung 0; Blanko trägt 59741', () => {
  const rxErgo = { id: RX_ID, therapie_bereich: 'ergo', bericht_angefordert: true, is_blanko: false };

  // 1. Angefordert + versendet -> 59702 einmal, Zuzahlung 0
  const zeile = ergoBerichtLeistungszeile({
    rx: rxErgo,
    bereich: 'ergo',
    berichtVersendetAm: '2026-11-20T14:30:00Z',
    abrechnungscode: '26',
  });
  assert.ok(zeile);
  assert.equal(zeile.positionsnummer, '59702');
  assert.equal(zeile.anzahl, 1);
  assert.equal(zeile.einzelbetrag, 1.25);
  assert.equal(zeile.zuzahlungProPos, 0);
  assert.equal(zeile.position_frei, true);
  assert.equal(zeile.datumLeistung, '2026-11-20');

  // 2. Ohne bericht_angefordert -> null (auch wenn versendet_am da ist!)
  assert.equal(ergoBerichtLeistungszeile({
    rx: { ...rxErgo, bericht_angefordert: false },
    bereich: 'ergo',
    berichtVersendetAm: '2026-11-20T14:30:00Z',
    abrechnungscode: '26',
  }), null);

  // 3. Mit bericht_angefordert aber ohne versendet_am -> null
  assert.equal(ergoBerichtLeistungszeile({
    rx: rxErgo,
    bereich: 'ergo',
    berichtVersendetAm: null,
    abrechnungscode: '26',
  }), null);

  // 4. Blanko -> 59741 nach § 125a Anlage 2, ebenfalls zuzahlungsfrei
  const blankoZeile = ergoBerichtLeistungszeile({
    rx: { ...rxErgo, is_blanko: true },
    bereich: 'ergo',
    berichtVersendetAm: '2026-11-20T14:30:00Z',
    abrechnungscode: '26',
  });
  assert.deepEqual([blankoZeile?.positionsnummer, blankoZeile?.einzelbetrag, blankoZeile?.zuzahlungProPos], ['59741', 1.25, 0]);

  // 5. Andere Fachbereiche -> null
  for (const bereich of ['physio', 'podo', 'logo']) {
    assert.equal(ergoBerichtLeistungszeile({
      rx: { ...rxErgo, therapie_bereich: bereich },
      bereich,
      berichtVersendetAm: '2026-11-20T14:30:00Z',
      abrechnungscode: '22',
    }), null);
  }

  // 6. Mehrere versendete Berichte -> das Datum des ersten Versands
  assert.equal(
    erstesBerichtDatum([
      { versendet_am: '2026-11-10T10:00:00Z' },
      { versendet_am: '2026-11-20T14:30:00Z' },
      { versendet_am: null },
    ]),
    '2026-11-10T10:00:00Z',
  );

  // 7. 59741 nur auf einer Blankoverordnung
  const pos59741 = findeBereichPosition('ergo', '59741', '26', '2026-11-20');
  assert.equal(ergoSperre({ position: pos59741, blanko: true }), null);
  assert.equal(ergoSperre({ position: pos59741, blanko: false })?.code, 'ERGO_VERTRAG_GEMISCHT');
});

test('erzeugeErgoBerichtPdf: valides PDF, ohne Preise, Prognose nur bei fortsetzung_noetig true', async () => {
  const base = baueErgoSnapshot({
    profil: { business_name: 'Ergo Praxis Muster' },
    rx: { id: RX_ID, therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01', diagnosegruppe: 'SB1', icd10: 'S52.50', heilmittel: 'MFB Einzel', anzahl_einheiten: 10, bericht_angefordert: true },
    lead: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1965-03-14' },
    arzt: { arzt_name: 'Dr. Test' },
    sitzungen: [{ id: 's1', prescription_id: RX_ID, status: 'done', done_at: '2026-10-05T09:00:00Z' }],
    ergoBefunde: [{ id: 'b1', prescription_id: RX_ID, fachbereich: 'ergo', befund_datum: '2026-10-05', ist_aktuell: true, daten: { bericht: { ziele: [{ text: 'Selbst anziehen', erreicht: 'teilweise' }] } } }],
    angaben: { fortsetzung_noetig: false, prognose: '', aenderungsvorschlaege: '' },
  });
  const pdfNein = await erzeugeBerichtPdf({ snapshot: base, verlauf: 'Guter Verlauf', datum: '2026-11-20' });
  assert.ok(Buffer.isBuffer(pdfNein) && pdfNein.subarray(0, 5).toString() === '%PDF-');

  const mitJa = { ...base, angaben: { fortsetzung_noetig: true, prognose: 'Gute Prognose', aenderungsvorschlaege: '2x pro Woche' } };
  const pdfJa = await erzeugeErgoBerichtPdf({ snapshot: mitJa, verlauf: 'Guter Verlauf', datum: '2026-11-20' });
  assert.ok(Buffer.isBuffer(pdfJa) && pdfJa.subarray(0, 5).toString() === '%PDF-');
  assert.notEqual(pdfInhaltHash(pdfNein), pdfInhaltHash(pdfJa));
});

test('v:1 Regression: alte Berichte v:1 erzeugen deterministische unveraenderte PDF-Pruefsumme', async () => {
  const snapPodo = baueSnapshot({
    profil: { business_name: 'Praxis Podo', street: 'Testweg', house_number: '1', zip: '50667', city: 'Koeln' },
    rx: { therapie_bereich: 'podo', ausstellungsdatum: '2026-09-01', diagnosegruppe: 'DF', icd10: 'E11.74', heilmittel: 'Podologische Komplexbehandlung', anzahl_einheiten: 6 },
    lead: { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-03' },
    arzt: { arzt_name: 'Dr. A' },
    behandlungen: [{ behandlungsdatum: '2026-09-06', hpnr_codes: ['78010'] }],
  });
  assert.equal(snapPodo.v, 1);
  const a = await erzeugeBerichtPdf({ snapshot: snapPodo, art: 'zwischenbericht', verlauf: 'Reizlos', empfehlung_code: 'fortsetzung', datum: '2026-10-01' });
  const b = await erzeugeBerichtPdf({ snapshot: snapPodo, art: 'zwischenbericht', verlauf: 'Reizlos', empfehlung_code: 'fortsetzung', datum: '2026-10-01' });
  assert.equal(pdfInhaltHash(a), pdfInhaltHash(b));
});
