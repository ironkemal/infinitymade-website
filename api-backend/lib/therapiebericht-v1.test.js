/** Gespeicherte Berichte v:1 (Physio, Ergo, Podologie, früher auch Logopädie) zeichnen wie vor den Logo-Vorlagen.
 *  Die Prüfsummen stammen vom Stand 15103069, aufgenommen vor dem Umbau. Verglichen werden die gezeichneten Seiten;
 *  Datei-ID und Erstellzeit wechseln bei jedem Lauf. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { baueSnapshot, erzeugeBerichtPdf } from './therapiebericht.js';

/** Summe über alle entpackten Zeichenströme. @param {Buffer} pdf */
function gezeichnet(pdf) {
  const h = createHash('sha256');
  let n = 0;
  for (let i = pdf.indexOf('stream\n'); i >= 0; i = pdf.indexOf('stream\n', i + 7)) {
    if (pdf.subarray(i - 3, i).toString() === 'end') continue;
    h.update(inflateSync(pdf.subarray(i + 7, pdf.indexOf('\nendstream', i)))); n++;
  }
  return `${n}:${h.digest('hex').slice(0, 24)}`;
}

const profil = { business_name: 'Praxis Beispiel', praxis_inhaber: 'Inge Beispiel', street: 'Probeweg', house_number: '1', zip: '00000', city: 'Musterort', phone: '000 111', email: 'praxis@example.invalid' };
const lead = { first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-03' };
const arzt = { arzt_name: 'Dr. Erfunden', praxis_name: 'MVZ Probe', adresse: 'Weg 2, 00000 Musterort', fax: '000 222', email: 'arzt@example.invalid', telefon: '000 333' };
const rx = (/** @type {string} */ bereich, extra = {}) => ({ id: 'rx-1', therapie_bereich: bereich, ausstellungsdatum: '2026-11-02', diagnosegruppe: 'WS', icd10: 'M54.2', diagnose_freitext: 'Erfundene Diagnose', heilmittel: 'KG', anzahl_einheiten: 6, ...extra });
const sitzungen = [{ done_at: '2026-11-16T09:00:00Z' }, { done_at: '2026-11-09T09:00:00Z' }];
const physioBefunde = [{ id: 'b1', prescription_id: 'rx-1', befundart: 'erst', befund_datum: '2026-11-09', ist_aktuell: true, created_at: '2026-11-09T09:00:00Z', daten: { bericht: { regionen: ['HWS'], adl: ['Sitzen'] } } }];
const inhalt = { art: 'abschlussbericht', verlauf: 'Verlauf erfunden.\nZweite Zeile.', empfehlung: 'Bitte weiter.', empfehlung_code: 'fortsetzung', datum: new Date('2026-12-01T10:00:00Z') };

/** @type {Record<string, any>} */
const FAELLE = {
  physio: baueSnapshot({ profil, rx: rx('physio'), lead, arzt, behandlungen: sitzungen, physioBefunde: /** @type {any} */ (physioBefunde) }),
  ergo: baueSnapshot({ profil, rx: rx('ergo', { diagnosegruppe: 'SB1', heilmittel: 'Motorisch-funktionelle Behandlung' }), lead, arzt, behandlungen: sitzungen }),
  podo: baueSnapshot({ profil, rx: rx('podo', { diagnosegruppe: 'DF', heilmittel: 'Komplexbehandlung' }), lead, arzt,
    behandlungen: [{ behandlungsdatum: '2026-11-09', hpnr_codes: ['78010'], lokalisation: 'li. Großzehe' }],
    befunde: [{ erstellt_am: '2026-11-09T10:00:00Z', wagner_grad: 1, notiz: 'Rhagade', ist_aktuell: true }] }),
  logoAlt: baueSnapshot({ profil, rx: rx('stimme', { diagnosegruppe: 'SP1', heilmittel: 'Sprachtherapie 45' }), lead, arzt, behandlungen: sitzungen }),
};
/** @type {Record<string, [string, string]>}  ohne und mit Fax-Deckblatt */
const SOLL = {
  physio: ['1:374bc5a2825e65a39641ea43', '2:af270e6df52af63db2a95609'],
  ergo: ['1:f884b7bc2f2c2a65c79618b4', '2:cae048d011a72142eef81f61'],
  podo: ['1:58119a112e633cc52934e993', '2:9183dfd19de2b742cff2499d'],
  logoAlt: ['1:7919e1f60e9e073295863009', '2:d1c22a784e4bfc846dc28927'],
};

for (const [name, snapshot] of Object.entries(FAELLE)) {
  test(`v:1 ${name}: gezeichneter Inhalt unverändert, mit und ohne Fax-Deckblatt`, async () => {
    assert.equal(snapshot.v, 1);
    const ist = [gezeichnet(await erzeugeBerichtPdf({ snapshot, ...inhalt })), gezeichnet(await erzeugeBerichtPdf({ snapshot, ...inhalt }, { faxDeckblatt: true }))];
    assert.deepEqual(ist, SOLL[name]);
  });
}
