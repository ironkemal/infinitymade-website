// S0 Teil c: Entlassmanagement auf den Abrechnungswegen (gkv-302, plan-gkv302.md 16.1).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validatePhysioAbrechnung } from '../dta/physio-verfahren.js';
import { haltBeiEntlass } from '../dta/entlass-pruefung.js';
import { ERGO_BLANKO_ABRECHENBAR } from '../codes/ergo-125a.js';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');

const LEAD = {
  first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780',
  versichertenstatus: '10000', patientennummer: 7,
};
const BEREICHE = /** @type {const} */ ([['ergo', 'ERGO', 'X4102', 'EN1'], ['stimme', 'LOGO', 'X3103', 'SP1']]);

/** Entlassung am 01.10.2026; Behandlungstage als Tag nach der Entlassung. */
const rechne = (/** @type {string} */ bereich, /** @type {string} */ position, /** @type {Record<string, any>} */ extra, tage = ['2026-10-02']) => mapPrescriptionToDtaShape({
  id: 'aaaaaaaa-0000-0000-0000-000000000001', kostentraeger_ik: '108310400', krankenkasse_ik: '108310400',
  ausstellungsdatum: '2026-10-01', icd10: 'F80.0', anzahl_einheiten: 6, zuzahlung_befreit: false, befreiungen: [],
  therapie_bereich: bereich, heilmittel_position: position, diagnosegruppe: bereich === 'stimme' ? 'SP1' : 'EN2', entlassmanagement: true, entlassungsdatum: '2026-10-01',
  prescription_sessions: tage.map((t, i) => ({ id: `s${i}`, status: 'done', done_at: `${t}T08:00:00Z`, session_number: i + 1, heilmittel_index: 0 })),
  ...extra,
}, LEAD, null, null, 'physiotherapy', {});

for (const [bereich, p, position, dg] of BEREICHE) {
  const halt = (/** @type {Record<string, any>} */ extra, /** @type {string} */ code, /** @type {string[]|undefined} */ tage = undefined) =>
    assert.throws(() => rechne(bereich, position, { diagnosegruppe: dg, ...extra }, tage), { status: 422, code });

  test(`${bereich}: unbeantwortet hält an, kein stilles Nein`, () => {
    halt({ entlassmanagement: null, entlassungsdatum: null }, `${p}_ENTLASSMERKMAL_UNGEKLAERT`);
    halt({ entlassmanagement: undefined, entlassungsdatum: undefined }, `${p}_ENTLASSMERKMAL_UNGEKLAERT`);
  });
  test(`${bereich}: Dateifeld ZHE ist „4“ bei Ja und leer bei Nein`, () => {
    assert.equal(rechne(bereich, position, {}).verordnung.verordnungsbesonderheiten, '4');
    assert.equal(rechne(bereich, position, { entlassmanagement: false, entlassungsdatum: null }).verordnung.verordnungsbesonderheiten, '');
  });
  test(`${bereich}: Fristen 7 und 12 Kalendertage, Entlasstag zählt nicht`, () => {
    assert.doesNotThrow(() => rechne(bereich, position, {}, ['2026-10-07']));
    assert.doesNotThrow(() => rechne(bereich, position, {}, ['2026-10-08', '2026-10-13']));
    halt({}, `${p}_ENTLASS_BEGINN_FRIST`, ['2026-10-09']);
    if (bereich !== 'ergo') return halt({}, `${p}_ENTLASS_ENDE_FRIST`, ['2026-10-02', '2026-10-14']);
    // Ergotherapie seit E8a: Nur der Rest verfällt (Vertrag § 7 Abs. 4). Die Datei enthält den 02.10., der 14.10. steht in der Meldung.
    const teil = rechne(bereich, position, { diagnosegruppe: dg }, ['2026-10-02', '2026-10-14']);
    assert.deepEqual(teil.sessions.map((/** @type {any} */ s) => String(s.datumLeistung).slice(0, 10)), ['2026-10-02']);
    assert.match(teil.sperrHinweis, /bis 13\.10\.2026/);
  });
  test(`${bereich}: Jahreswechsel, Datum fehlt, Blanko, Leistung vor Entlassung`, () => {
    assert.doesNotThrow(() => rechne(bereich, position, { ausstellungsdatum: '2026-12-28', entlassungsdatum: '2026-12-28' }, ['2027-01-04']));
    halt({ ausstellungsdatum: '2026-12-28', entlassungsdatum: '2026-12-28' }, `${p}_ENTLASS_BEGINN_FRIST`, ['2027-01-05']);
    halt({ entlassungsdatum: null }, `${p}_ENTLASSDATUM_FEHLT`);
    // Blanko ist in Ergo noch und in Logo ganz gesperrt (kein Blankovertrag); die Sperre greift vor der Entlass-Prüfung.
    halt({ is_blanko: true }, bereich === 'stimme' ? 'LOGO_BLANKO' : !ERGO_BLANKO_ABRECHENBAR ? 'ERGO_BLANKO_NICHT_ABRECHENBAR' : `${p}_BLANKO_ENTLASS_UNZULAESSIG`);
    assert.throws(() => haltBeiEntlass({ rx: { is_blanko: true, entlassmanagement: true, entlassungsdatum: '2026-10-01' }, bereich: /** @type {'ergo'|'logo'} */ (p.toLowerCase()), tage: ['2026-10-02'] }),
      { status: 422, code: `${p}_BLANKO_ENTLASS_UNZULAESSIG` });
    halt({ entlassungsdatum: '2026-10-05' }, `${p}_BEGINN_VOR_ENTLASSUNG`);
  });
}

for (const dg of ['SPZ', 'SCZ', 'OFZ']) {
  test(`Zahnarzt-Diagnosegruppe ${dg} mit „Ja“ hält an, mit „Nein“ nicht`, () => {
    assert.throws(() => rechne('stimme', 'X3103', { diagnosegruppe: dg }), { status: 422, code: 'ENTLASS_ZAHNARZT_KENNZEICHEN_OFFEN' });
    assert.doesNotThrow(() => rechne('stimme', 'X3103', { diagnosegruppe: dg, entlassmanagement: false, entlassungsdatum: null }));
  });
}

// Vorher/Nachher: die Codes unten stammen aus physio-verfahren.js vom Stand 1ab828e4.
test('Physio: Fehlercodes und Reihenfolge beim Entlassmanagement unverändert', () => {
  const rx = { ausstellungsdatum: '2026-10-01', anzahl_einheiten: 6, patient_geburtsdatum: '1980-01-01' };
  const lauf = (/** @type {Record<string, any>} */ o, tage = ['2026-10-02']) => validatePhysioAbrechnung({
    sessions: tage.map(t => ({ done_at: `${t}T08:00:00Z` })),
    entlassmanagement: true, entlassdatum: '2026-10-01', ...o, rx: { ...rx, ...(o.rx || {}) },
  }).errors.map(e => e.code);
  assert.deepEqual(lauf({ entlassmanagement: null, entlassdatum: null }), ['PHYSIO_ENTLASSMERKMAL_UNGEKLAERT']);
  assert.deepEqual(lauf({}), []);
  assert.deepEqual(lauf({ entlassdatum: null }), ['PHYSIO_ENTLASSDATUM_FEHLT']);
  assert.deepEqual(lauf({ entlassdatum: '2026-10-05' }), ['PHYSIO_BEGINN_VOR_ENTLASSUNG']);
  assert.deepEqual(lauf({}, ['2026-10-09']), ['PHYSIO_ENTLASS_BEGINN_FRIST']);
  assert.deepEqual(lauf({}, ['2026-10-09', '2026-10-14']), ['PHYSIO_ENTLASS_BEGINN_FRIST', 'PHYSIO_ENTLASS_ENDE_FRIST']);
  assert.deepEqual(lauf({ rx: { is_blanko: true, diagnosegruppe: 'EX', icd10: 'M75.1' } }).slice(0, 1), ['PHYSIO_BLANKO_ENTLASS_UNZULAESSIG']);
  assert.deepEqual(lauf({ rx: { diagnosegruppe: 'SPZ' } }), []);
});
