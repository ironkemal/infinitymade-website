// S6-vorab: Diagnosetext in der Kassendatei der Logopädie, zahnärztliche Diagnosegruppen, Sperre der Zahnarztverordnung.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { preflight } from '../dta/preflight.js';
import { buildDtaFile } from '../dta/builder.js';
import { physioFixture, podoFixture } from '../dta/fixtures.js';
import { REGEL_SCHWERE } from '../dta/regel-schwere.js';
import { diagnosetextNurLogo } from '../dta/logo-pruefung.js';
import { DIAGNOSEGRUPPEN } from '../../ai/catalogs/rezept-optionen.js';
import { validateRezept } from '../../ai/validators/validate.js';
import { diagnosegruppen, getDiagnosegruppe } from '../../ai/validators/catalog.js';
import { ZAHNARZT_GRUPPEN, zahnarztGruppe } from '../../ai/validators/logoZeilenRegeln.js';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape, mapVerordnungToDtaShape } = await import('./abrechnung.routes.js');

const LEAD = { first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000', patientennummer: 7 };
const BEREICH = /** @type {Record<string, any>} */ ({
  physio: ['physiotherapy', { therapie_bereich: 'physio', diagnosegruppe: 'WS', icd10: 'M54.5', heilmittel_position: 'X0501', heilmittel: 'Krankengymnastik' }],
  ergo: ['ergotherapie', { therapie_bereich: 'ergo', diagnosegruppe: 'EN2', icd10: 'I69.3', heilmittel_position: 'X4102', heilmittel: 'Ergotherapie' }],
  logo: ['logopaedie', { therapie_bereich: 'stimme', diagnosegruppe: 'SP1', icd10: 'F80.1', heilmittel_position: 'X3103', heilmittel: 'Sprachtherapie 45 Min' }],
});
/** @param {string} b @param {Record<string, any>} [extra] @returns {any} */
const zeile = (b, extra = {}) => ({
  id: 'aaaaaaaa-0000-0000-0000-000000000001', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400', ausstellungsdatum: '2026-08-03',
  frequenz: '2x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 6, zuzahlung_befreit: false, befreiungen: [], entlassmanagement: false,
  doctor_lanr: '999999900', doctor_bsnr: '180000700', status: 'confirmed', diagnose_freitext: null,
  prescription_sessions: [{ id: 's0', status: 'done', done_at: '2026-08-10T08:00:00Z', session_number: 1, heilmittel_index: 0 }],
  ...BEREICH[b][1], ...extra,
});
/** Erstrechnung und Vorprüfung: Zeile wie aus der Abfrage, durch dieselbe Stelle wie in den Routen. @param {any} rx @param {string} b @returns {any} */
const erst = (rx, b) => mapPrescriptionToDtaShape(diagnosetextNurLogo([rx], BEREICH[b][0])[0], LEAD, null, null, BEREICH[b][0]);
/** Korrektur und Nachforderung laden alle Spalten und gehen ohne diese Stelle in dieselbe Abbildung. @param {any} rx @param {string} b @returns {any} */
const spaeter = (rx, b) => mapPrescriptionToDtaShape(rx, LEAD, null, null, BEREICH[b][0]);
/** @param {any} v */
const eingabe = (v) => { const i = /** @type {any} */ (structuredClone(physioFixture)); i.prescriptions[0].verordnung = { ...i.prescriptions[0].verordnung, ...v }; return i; };
/** Nur das DIA einer sonst gültigen Datei. @param {any} v */
const dia = (v) => { const { icd10, icd10Liste, diagnosetext } = v; return String(buildDtaFile(eingabe({ icd10, icd10Liste, diagnosetext })).content).match(/DIA\+[^']*'/g); };
const TEXT = 'Late Talker, expressive Sprache';

test('Logo: mit ICD geht kein Text in die Datei, ohne ICD der Text; auf allen Wegen gleich', () => {
  for (const weg of [erst, spaeter]) {
    assert.deepEqual(dia(weg(zeile('logo', { diagnose_freitext: TEXT }), 'logo').verordnung), ["DIA+F80.1'"]);
    assert.deepEqual(dia(weg(zeile('logo', { icd10: '', icd10_2: 'R47.0', diagnose_freitext: TEXT }), 'logo').verordnung), ["DIA+R47.0'"], 'zweites ICD-Feld zählt auch');
    const ohne = weg(zeile('logo', { icd10: null, diagnose_freitext: ` ${TEXT} ` }), 'logo').verordnung;
    assert.equal(ohne.diagnosetext, TEXT);
    assert.match(String(dia(ohne)), /^DIA\+\+Late Talker/);
    assert.throws(() => weg(zeile('logo', { icd10: null, diagnose_freitext: '  ' }), 'logo'), { status: 422, code: 'LOGO_DIAGNOSE_FEHLT' });
  }
});

test('Physio und Ergo: Erstrechnung bleibt ohne Text, auch die Sperre ohne ICD; Korrektur und Nachforderung unverändert mit Text', () => {
  for (const b of ['physio', 'ergo']) {
    const icd = BEREICH[b][1].icd10;
    assert.deepEqual(dia(erst(zeile(b, { diagnose_freitext: TEXT }), b).verordnung), [`DIA+${icd}'`], b);
    const ohne = erst(zeile(b, { icd10: null, diagnose_freitext: TEXT }), b).verordnung;
    assert.equal(ohne.diagnosetext, '');
    assert.ok(preflight(eingabe({ icd10: ohne.icd10, icd10Liste: ohne.icd10Liste, diagnosetext: ohne.diagnosetext })).errors.some((/** @type {any} */ e) => e.code === 'V:01015'), b);
    assert.equal(spaeter(zeile(b, { diagnose_freitext: 'L'.repeat(71) }), b).verordnung.diagnosetext.length, 71, `${b}: vorbestehend`);
  }
});

test('Eine Praxis mit zwei Bereichen: der Bereich der Verordnung entscheidet, sonst der Sektor', () => {
  const [p, l, ohneBereich] = diagnosetextNurLogo([zeile('physio', { diagnose_freitext: TEXT }), zeile('logo', { diagnose_freitext: TEXT }), zeile('logo', { therapie_bereich: null, diagnose_freitext: TEXT })], 'logopaedie');
  assert.deepEqual([p.diagnose_freitext, l.diagnose_freitext, ohneBereich.diagnose_freitext], [undefined, TEXT, TEXT]);
  assert.equal(diagnosetextNurLogo([zeile('logo', { therapie_bereich: null, diagnose_freitext: TEXT })], 'physiotherapy')[0].diagnose_freitext, undefined);
  for (const sektor of ['logo', 'logopaedie', 'stimme']) assert.equal(diagnosetextNurLogo([zeile('logo', { diagnose_freitext: TEXT })], sektor)[0].diagnose_freitext, TEXT, sektor);
});

test('Beide Abfragen lesen den Text und gehen durch dieselbe Stelle, bevor abgebildet wird', () => {
  const quelle = readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
  const abfragen = [...quelle.matchAll(/const ladeRx = \(mitEntlass\)[\s\S]*?\.select\(`([\s\S]*?)`\)([\s\S]*?)mapPrescriptionToDtaShape\(r, r\.leads/g)];
  assert.equal(abfragen.length, 2);
  for (const [, spalten, danach] of abfragen) {
    assert.match(spalten, /icd10, icd10_2, diagnose_freitext, diagnosegruppe/);
    assert.match(danach, /const rechnungsSektor = [^\n]*\n\s+diagnosetextNurLogo\(rxRows, rechnungsSektor\);/);
  }
});

test('Logo: 70 Zeichen gehen, 71 halten mit klarer Meldung an; mit ICD hält nichts an; gekürzt wird nie', () => {
  for (const weg of [erst, spaeter]) {
    assert.equal(weg(zeile('logo', { icd10: null, diagnose_freitext: 'ä'.repeat(70) }), 'logo').verordnung.diagnosetext.length, 70);
    assert.throws(() => weg(zeile('logo', { icd10: null, diagnose_freitext: 'L'.repeat(71) }), 'logo'), {
      status: 422, code: 'LOGO_DIAGNOSETEXT_ZU_LANG',
      message: 'Der Diagnosetext hat 71 Zeichen, in die Kassendatei passen 70. Bitte sinngleich kürzen. Die Verordnung selbst nicht ändern.',
    });
    assert.equal(weg(zeile('logo', { diagnose_freitext: 'L'.repeat(71) }), 'logo').verordnung.diagnosetext, '');
  }
});

test('Podologie unverändert: Text neben dem ICD, auch mit 71 Zeichen', () => {
  const v = /** @type {any} */ (mapVerordnungToDtaShape({ ...zeile('physio'), therapie_bereich: 'podo', diagnosegruppe: 'DF', icd10: 'E11.74', heilmittel_position: '78010', diagnose_freitext: 'L'.repeat(71) },
    LEAD, { lanr: '999999900', bsnr: '180000700' }, [{ id: 'b', behandlungsdatum: '2026-08-10', hpnr_codes: ['78010'] }]));
  assert.equal(v.verordnung.diagnosetext.length, 71);
  const i = /** @type {any} */ (structuredClone(podoFixture));
  i.prescriptions[0].verordnung.diagnosetext = 'L'.repeat(71);
  assert.ok(!preflight(i).errors.some((/** @type {any} */ e) => /DIAGNOSETEXT|V:0102/.test(e.code)));
});

test('SPZ, SCZ, OFZ: eigene Quelle nach Heilmittelkatalog Zahnärzte, die 44 ärztlichen Gruppen bleiben', () => {
  assert.deepEqual(Object.keys(ZAHNARZT_GRUPPEN), ['SPZ', 'SCZ', 'OFZ']);
  for (const [dg, name] of [['SPZ', 'Störungen des Sprechens'], ['SCZ', 'Störungen des oralen Schluckakts'], ['OFZ', 'Orofaziale Funktionsstörungen']]) {
    const g = /** @type {any} */ (zahnarztGruppe(` ${dg.toLowerCase()} `));
    assert.deepEqual([g.title, g.hoechstmenge, g.orientierende_menge, g.frequency_hint, g.zeiten_einzel, g.leitsymptomatik], [name, 10, 30, '1-3 x wöchentlich', [30, 45, 60], {}]);
    assert.equal(getDiagnosegruppe(dg), null, 'nicht im ärztlichen Katalog');
  }
  for (const dg of ['SP1', 'SC', 'SF', 'SPZ1', '', null, 'constructor']) assert.equal(zahnarztGruppe(dg), null, String(dg));
  assert.equal(DIAGNOSEGRUPPEN.length, 44);
  for (const dg of Object.keys(ZAHNARZT_GRUPPEN)) {
    assert.ok(!DIAGNOSEGRUPPEN.includes(/** @type {any} */ (dg)));
    assert.ok(!JSON.stringify(diagnosegruppen.logo).includes(`"${dg}"`));
  }
});

const speichern = (/** @type {Record<string, any>} */ extra) => validateRezept(/** @type {any} */ ({ ...zeile('logo'), patient_geburtsdatum: '1980-01-01', ...extra }));
const codes = (/** @type {any[]} */ l) => l.map((b) => b.code);

test('Speichern: SPZ, SCZ, OFZ sind bekannt, die Verordnung bleibt aber Entwurf; andere Bereiche und Gruppen wie bisher', () => {
  for (const diagnosegruppe of ['SPZ', 'SCZ', 'OFZ']) {
    const r = speichern({ diagnosegruppe });
    assert.equal(r.ok, false);
    assert.deepEqual(codes(r.blockers), ['ZAHNARZT_NICHT_ABRECHENBAR']);
    assert.match(r.blockers[0].msg, /Zahnärztliche Verordnung .* noch nicht mit der Kasse/);
    assert.deepEqual(codes(r.warnings), []);
    assert.deepEqual(codes(speichern({ diagnosegruppe, therapie_bereich: 'physio', icd10: 'M54.5' }).blockers), ['DG_UNKNOWN'], 'nur Logopädie');
    const zuViel = speichern({ diagnosegruppe, anzahl_einheiten: 11 });
    assert.equal(/** @type {any} */ (zuViel.warnings.find((w) => w.code === 'OVER_HOECHSTMENGE'))?.max_allowed, 10);
    // Ärztliche Diagnoseliste (LHB/BVB): gilt nicht für den Zahnarzt und darf die Sperre nicht umgehen.
    const lhb = speichern({ diagnosegruppe, icd10: 'I69.3' });
    assert.deepEqual([codes(lhb.blockers), codes(lhb.warnings), lhb.engine], [['ZAHNARZT_NICHT_ABRECHENBAR'], [], 'standard']);
    const mitTyp = speichern({ diagnosegruppe, icd10: 'I69.3', rezept_typ: 'lhb_bvb' });
    assert.ok(codes(mitTyp.blockers).includes('ZAHNARZT_NICHT_ABRECHENBAR'));
  }
  assert.deepEqual(codes(speichern({ diagnosegruppe: 'XX9', icd10: 'R47.8' }).blockers), ['DG_UNKNOWN']);
  assert.deepEqual(codes(speichern({}).blockers), []);
});

test('Kassendatei: Zahnarztverordnung bleibt gesperrt, als Entwurf und auch als bestätigte Zeile', () => {
  for (const diagnosegruppe of ['SPZ', 'SCZ', 'OFZ']) {
    for (const weg of [erst, spaeter]) {
      // Nummer, Kennzeichen 1 und 9999 fehlen noch; mit ärztlicher Nummer und Buchstabe a liefe die Zeile sonst durch.
      const v = weg(zeile('logo', { diagnosegruppe }), 'logo').verordnung;
      const r = preflight(eingabe(v));
      assert.deepEqual(codes(r.errors).filter((c) => c.startsWith('V:')), ['V:01021'], diagnosegruppe);
      assert.ok(!codes(r.warnings).includes('V:01019'), 'nicht mehr „nicht im Katalog“');
      assert.throws(() => buildDtaFile({ ...eingabe(v), preflight: true }), /V:01021/, 'auch Korrektur und Nachforderung bauen die Datei so');
    }
  }
  const quelle = readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
  assert.match(quelle, /rxRows\.some\(r => r\.status === 'parsed'\)\) \{\s+return res\.status\(409\)\.json\(\{ code: 'VERORDNUNG_ENTWURF'/, 'Entwurf hält in der Route an');
  assert.equal(REGEL_SCHWERE['V:01021']?.schwere, 'hart');
  // Andere Gruppen und dieselben Kürzel in anderen Bereichen: weiter nur die Warnung.
  for (const [diagnosegruppe, heilmittelBereich] of [['WS2', '3'], ['CD2a', '3'], ['SPZ', '1'], ['SPZ', '4']]) {
    const r = preflight(eingabe({ diagnosegruppe, heilmittelBereich }));
    assert.ok(codes(r.warnings).includes('V:01019') && !codes(r.errors).includes('V:01021'), `${diagnosegruppe}/${heilmittelBereich}`);
  }
});
