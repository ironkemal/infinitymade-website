// Dieselbe Ergo-Verordnung von Hand, per Barcode, aus dem gedruckten Text und per Import:
// Am Ende steht dieselbe Zeile in `prescriptions`, und die Prüfung meldet dasselbe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../../tools/test-browser-config.mjs';
import { fixture } from './rezept-erfassung.harness.mjs';
import { validateRezept } from '../ai/validators/validate.js';

const modul = (/** @type {string} */ name) => import(new URL(`../../module/${name}`, import.meta.url).href);
const HEUTE = '2026-10-20';

// ── Maske ohne Browser: Felder nach id, wie sie die Module ansprechen ────────
/** @type {Map<string, any>} */
let felder = new Map();
/** @returns {any} */
const element = (id = '') => ({
  // Wie im Browser: ein Eingabefeld hält immer Text.
  id, _wert: '', get value() { return this._wert; }, set value(w) { this._wert = w == null ? '' : String(w); }, get ownerDocument() { return globalThis.document; }, checked: false, hidden: false, textContent: '', dataset: {}, style: {}, children: [],
  classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, setAttribute() {}, removeAttribute() {}, append() {}, prepend() {}, appendChild() {},
  insertBefore() {}, insertAdjacentElement() {}, remove() {}, replaceChildren() {}, querySelector: () => null, querySelectorAll: () => [], closest: () => null, contains: () => false,
});
const FEHLT = ['rzHmExtraLines', 'rzPodoNagel', 'rzPodoAnlass', 'rzEntlassBox'];
globalThis.document = /** @type {any} */ ({
  ...element(), body: element(), documentElement: element(), createElement: () => element(),
  getElementById: (/** @type {string} */ id) => {
    if (FEHLT.includes(id)) return null;
    if (!felder.has(id)) felder.set(id, element(id));
    return felder.get(id);
  },
});
const g = (/** @type {string} */ id) => /** @type {any} */ (document.getElementById(id));

// Leitsymptomatik lesen und schreiben wie das echte Dashboard, aus dessen Quelltext.
const quelle = readFileSync(new URL('../../dashboard.js', import.meta.url), 'utf8');
const ausDashboard = (/** @type {string} */ name) => {
  const start = quelle.indexOf(`function ${name}(`), ende = quelle.indexOf('\n}\n', start) + 2;
  assert.ok(start > 0 && ende > start, name);
  return new Function(`return (${quelle.slice(start, ende)});`)();
};
const lsApply = ausDashboard('lsApply'), lsCollect = ausDashboard('lsCollect');

const maske = await modul('verordnung-maske.js');
const { verordnungFuerBackend } = await modul('verordnung-an-backend.js');
const { ocrAlsVerordnung } = await modul('verordnung-aus-ocr.js');
const { parseMuster13Barcode } = await modul('rezept-barcode.js');
const { parseMuster13Text } = await modul('rezept-text-scan.js');
const { pruefeVerordnungen, voRumpf, VO_SPALTEN } = await modul('verordnung-import.js');
const { ergoSpalten } = await modul('verordnung-import-ergo.js');
const { leseCsv, ordneSpaltenZu } = await modul('patienten-import.js');
const { behandlungsbeginnFrist } = await modul('heilmittel-fristen.js');

const leer = () => {
  felder = new Map();
  maske.setzeMaskeBruecke({
    bereich: () => 'ergo', lsApply, setFrequenz: (/** @type {string} */ id, /** @type {string} */ w) => { g(id).value = w; },
    setTherapiebereich: (/** @type {string} */ w) => { g('rzTherapieBereich').value = w; }, setHausbesuch: (/** @type {boolean} */ w) => { g('rzHausbesuch').checked = w; },
  });
};
/** Was auf dem Papier steht. */
const FAELLE = /** @type {any[]} */ ([
  { name: 'SB1', dg: 'SB1', ls: 'a', icd: 'M18.1', hm: 'MFB', hand: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', code: 'X4102', db: '54102', n: 10, freq: '1x wöchentlich' },
  { name: 'EN1', dg: 'EN1', ls: 'ab', icd: 'F82.9', hm: 'Sensomotorisch-perzeptive Behandlung', hand: 'X4103 – Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min)', code: 'X4103', db: '54103', n: 10, freq: '1x wöchentlich' },
  { name: 'PS3 als Blankoverordnung', dg: 'PS3', ls: 'a', icd: 'F20.0', blanko: true },
  { name: 'EN3 mit Hausbesuch', dg: 'EN3', ls: 'b', icd: 'G82.2', hm: 'motorisch-funktionell', hand: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', code: 'X4102', db: '54102', n: 6, freq: '2x wöchentlich', hb: 'soziale_einrichtung' },
  // Fehler auf dem Papier: Jeder Weg muss denselben Fehler melden, keiner führt eine eigene Regelliste.
  { name: 'SB1 mit nicht zugelassenem Heilmittel', dg: 'SB1', ls: 'a', icd: 'M18.1', hm: 'SPB', hand: 'X4103 – Sensomotorisch-perzeptive Behandlung: Einzelbehandlung (60 Min)', code: 'X4103', db: '54103', n: 10, freq: '1x wöchentlich', meldet: ['HM_NICHT_ZULAESSIG'] },
  { name: 'SB1 über der Höchstmenge', dg: 'SB1', ls: 'a', icd: 'M18.1', hm: 'MFB', hand: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', code: 'X4102', db: '54102', n: 14, freq: '1x wöchentlich', meldet: ['OVER_HOECHSTMENGE'] },
  { name: 'Kreuz LHB/BVB ohne Anspruch', dg: 'SB1', ls: 'a', icd: 'M18.1', hm: 'MFB', hand: 'X4102 – Motorisch-funktionelle Behandlung: Einzelbehandlung (45 Min)', code: 'X4102', db: '54102', n: 14, freq: '1x wöchentlich', lhb: true, meldet: ['NOT_ON_LHB_BVB_LIST', 'OVER_HOECHSTMENGE'] },
]);

/** Was der Mensch in jedem Weg am Papier ergänzt: Patient, Arzt, Kästchen. Das liefert weder Barcode noch Text vollständig. */
function ergaenze(/** @type {any} */ f, ausBarcode = false) {
  Object.assign(g('rzLanr'), { value: '123456601' }); Object.assign(g('rzBsnr'), { value: '123456700' });
  g('rzPatKasseIk').value = '104212505'; g('rzUnterschrift').checked = true;
  // Leitsymptomatik, Frequenz und Hausbesuch trägt der Barcode selbst, dort ergänzt niemand etwas.
  if (!ausBarcode) { lsApply('rz', f.ls, null); g('rzFreq').value = f.freq || ''; g('rzHausbesuch').checked = !!f.hb; }
  g('rzEntlassWrap').dataset.entlassAktiv = '1'; g('rzEntlass').value = 'nein';
  g('rzHbOrt').value = f.hb || '';
  g('rzBlanko').checked = !!f.blanko; g('rzLhbBvb').checked = !!f.lhb;
}
/** Wie saveRezept(): Maske lesen und den Rumpf für den Server bauen. */
function ausMaske() {
  const ausst = g('rzAusstDate').value;
  return verordnungFuerBackend({
    nutzlast: maske.nutzlastAusMaske({
      patientId: 'synthetic-patient', arztId: null, ausstDate: ausst, icd10: g('rzIcd').value, gueltigBis: behandlungsbeginnFrist(ausst, false),
      anzahl: parseInt(g('rzAnzahl').value, 10) || null, isDringend: false, lanr: g('rzLanr').value, bsnr: g('rzBsnr').value, leitsymptomatik: lsCollect('rz'),
    }),
    patientFelder: { rzPatVorname: 'Erika', rzPatName: 'Muster', rzPatGeb: '01.02.1950', rzPatVersNr: 'A123456780', rzPatKasseIk: '104212505' },
  });
}
const WEGE = /** @type {Record<string, (f: any) => any>} */ ({
  hand(f) {
    leer(); g('rzTherapieBereich').value = 'ergo';
    g('rzDg').value = f.dg; g('rzIcd').value = f.icd; g('rzAusstDate').value = '2026-10-15';
    if (!f.blanko) { g('rzHm').value = f.hand; g('rzHmPosition').value = f.code; g('rzAnzahl').value = String(f.n); }
    ergaenze(f);
    return ausMaske();
  },
  barcode(f) {
    leer();
    const feld = ['13', '', '10', 'Muster', 'Erika', '19500201', '20281231', '104212505', 'A123456780', '1', '00', '00', '123456700', '123456601', '20261015', '4',
      `${f.icd} G`, '', f.dg, f.ls, '', f.blanko ? 'BLANKOVERORDNUNG' : f.hm, f.blanko ? '' : String(f.n), '', '', '', '', '', '', f.freq || '', '', f.hb ? '1' : '0', ''];
    const { parsed } = parseMuster13Barcode(feld.join('\t'));
    assert.equal(parsed.rezept.is_blanko, f.blanko ? true : null);
    maske.fuelleMuster13(ocrAlsVerordnung(parsed), { alsVorlage: false });
    assert.equal(g('rzBlanko').checked, !!f.blanko, 'Blanko kommt aus dem Barcode');
    ergaenze(f, true);
    return ausMaske();
  },
  text(f) {
    leer();
    const parsed = parseMuster13Text(`Heilmittelverordnung 13\nErgotherapie\nDiagnosegruppe ${f.dg} ICD-10 ${f.icd}\nAusgestellt am 15.10.2026\nVERORDNETES HEILMITTEL\n${
      f.blanko ? 'BLANKOVERORDNUNG' : `${f.hm} ${f.n} Behandlungseinheiten`}`);
    maske.fuelleMuster13(ocrAlsVerordnung(parsed), { alsVorlage: false, lokalerScan: true });
    assert.equal(g('rzBlanko').checked, !!f.blanko, 'Blanko kommt aus dem Text');
    ergaenze(f);
    return ausMaske();
  },
  import(f) {
    const z = /** @type {Record<string, string>} */ ({
      Nachname: 'Muster', Vorname: 'Erika', Geburtsdatum: '01.02.1950', Versichertennummer: 'A123456780', 'IK Krankenkasse': '104212505', Ausstellungsdatum: '15.10.2026',
      LANR: '123456601', BSNR: '123456700', Diagnosegruppe: f.dg, 'ICD-10': f.icd, Leitsymptomatik: f.ls, 'Heilmittel 1': f.hm || '', 'Einheiten 1': f.n ? String(f.n) : '',
      Frequenz: f.freq || '', Entlassmanagement: 'nein', Hausbesuch: f.hb ? 'ja' : 'nein', 'Hausbesuch Ort': f.hb ? 'soziale Einrichtung' : '', Blanko: f.blanko ? 'ja' : 'nein', 'LHB/BVB': f.lhb ? 'ja' : 'nein',
    });
    const csv = `${Object.keys(z).join(';')}\n${Object.values(z).join(';')}\n`;
    const [zeile] = pruefeVerordnungen(csv, ordneSpaltenZu(leseCsv(csv)[0], ergoSpalten(VO_SPALTEN)), {
      bereich: 'ergo', heute: HEUTE, patienten: [{ id: 'synthetic-patient', first_name: 'Erika', last_name: 'Muster', geburtsdatum: '1950-02-01', versichertennummer: 'A123456780', krankenkasse_ik: '104212505' }],
    }).zeilen;
    assert.deepEqual(zeile.fehler, []);
    return voRumpf(zeile.verordnung, HEUTE);
  },
});

for (const f of FAELLE) {
  test(`${f.name}: Hand, Barcode, Text und Import ergeben dieselbe Zeile und dieselben Meldungen`, async () => {
    /** @type {Record<string, any>} */
    const zeilen = {}, meldungen = /** @type {Record<string, any>} */ ({});
    for (const [weg, baue] of Object.entries(WEGE)) {
      const srv = fixture();
      const res = await srv.invoke('post', baue(f));
      assert.equal(res.statusCode, 200, `${weg}: ${JSON.stringify(res.body)}`);
      const { hinweise, confirmed_at: _zeit, ...row } = /** @type {any} */ (srv.writes.find(q => q.table === 'prescriptions')?.value);
      if (weg === 'import') assert.match(hinweise, /^Aus Altsystem übernommen/); else assert.equal(hinweise, null, weg);
      zeilen[weg] = row;
      const e = await validateRezept(/** @type {any} */ (srv.validationInputs[0]));
      meldungen[weg] = [...(e.blockers || []), ...(e.warnings || [])].map(b => b.code).sort();
    }
    for (const weg of ['barcode', 'text', 'import']) {
      assert.deepEqual(zeilen[weg], zeilen.hand, weg);
      assert.deepEqual(meldungen[weg], meldungen.hand, weg);
    }
    if (f.meldet || f.name === 'SB1') assert.deepEqual(meldungen.hand, f.meldet || []);
    if (f.blanko) assert.ok(meldungen.hand.includes('BLANKO_NICHT_VERFUEGBAR'));
    if (f.lhb) assert.equal(zeilen.hand.is_lhb_bvb, true);
    // 14 verordnet bleiben 14, zulässig sind 10; auf jedem Weg gleich, weil der Server rechnet (E6e).
    if (f.n === 14) for (const weg of Object.keys(WEGE)) assert.deepEqual(zeilen[weg].heilmittel_items.map((/** @type {any} */ it) => [it.einheiten, it.einheiten_zulaessig]), [[14, 10]], weg);
    const r = zeilen.hand;
    assert.deepEqual([r.therapie_bereich, r.diagnosegruppe, r.is_blanko, r.heilmittel_position ?? null, r.anzahl_einheiten ?? null, r.hausbesuch, r.hausbesuch_ort ?? null],
      ['ergo', f.dg, !!f.blanko, f.db || null, f.n || null, !!f.hb, f.hb || null]);
    assert.equal(r.heilmittel, f.blanko ? 'Blankoverordnung' : f.hand);
  });
}
