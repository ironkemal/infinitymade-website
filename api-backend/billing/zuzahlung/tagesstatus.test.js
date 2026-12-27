// H1 (Befreiung wechselt während der Serie) und H2 (Altsystem-Tage fehlen) — bis in die Kassendatei.
//   node --test billing/zuzahlung/tagesstatus.test.js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcAbrechnungsfallTotals } from '../dta/builder.js';
import { befreiungsgrundJeTag, haengeBefreiungenAn, zuzahlungFuerKassendatei } from './tagesstatus.js';

process.env.SUPABASE_URL ||= 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'test-key';
const { mapPrescriptionToDtaShape, mapVerordnungToDtaShape } = await import('../api/abrechnung.routes.js');

const lead = { last_name: 'Muster', first_name: 'Max', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780', versichertenstatus: '10000', patientennummer: 7 };
const B26 = { jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' };
const B27 = { jahr: 2027, befreit_ab: '2027-01-01', befreit_bis: '2027-12-31' };
const basis = {
  id: '11111111-aaaa', kostentraeger_ik: '109999999', krankenkasse_ik: '109999999', verordnungsnummer: 3,
  ausstellungsdatum: '2026-12-10', behandlungsbeginn: null, icd10: 'M54.5', diagnosegruppe: 'WS', anzahl_einheiten: 6,
  entlassmanagement: false, zuzahlung_befreit: false, befreiungen: /** @type {any[]} */ ([]),
};

/** @typedef {{ tage: string[], rx?: any, geb?: string, herkunft?: string[] }} Fall */
/** @type {Record<string, (f: Fall) => any>} */
const WEGE = {
  podo: ({ tage, rx = {}, geb, herkunft = [] }) => mapVerordnungToDtaShape(
    { ...basis, therapie_bereich: 'podo', diagnosegruppe: 'DF', icd10: 'E11.74', ...rx }, { ...lead, ...(geb ? { geburtsdatum: geb } : {}) }, null,
    tage.map((t, i) => ({ id: `b${i}`, behandlungsdatum: t, hpnr_codes: ['78010'], herkunft: herkunft[i] || null }))),
};
WEGE.physio = ({ tage, rx = {}, geb }) => mapPrescriptionToDtaShape(
  { ...basis, heilmittel_position: 'X0501', ...rx, prescription_sessions: tage.map((t, i) => ({ id: `s${i}`, session_number: i + 1, status: 'done', done_at: `${t}T09:00:00Z`, heilmittel_index: 0 })) },
  { ...lead, ...(geb ? { geburtsdatum: geb } : {}) }, null, null, 'physiotherapy');

/** Kennzeichen, Anzahl pflichtiger Zeilen, Pauschale und ob die 10 % genau die pflichtigen Zeilen treffen. */
const bild = (/** @type {any} */ p) => {
  const t = calcAbrechnungsfallTotals(p);
  const pflichtig = p.sessions.filter((/** @type {any} */ s) => s.zuzahlungProPos > 0);
  const summe = Math.round(pflichtig.reduce((/** @type {number} */ a, /** @type {any} */ s) => a + s.zuzahlungProPos * s.anzahl, 0) * 100) / 100;
  assert.equal(t.prozZuzahlung, summe);
  return [p.verordnung.zuzahlungskennzeichen, pflichtig.map((/** @type {any} */ s) => s.datumLeistung), t.pauschZuzahlung];
};

const TAGE = ['2026-12-15', '2026-12-22', '2027-01-04', '2027-01-11'];
const [DEZ, JAN] = [TAGE.slice(0, 2), TAGE.slice(2)];

for (const [weg, map] of Object.entries(WEGE)) {
  test(`${weg}: Befreiung endet am 31.12. → Januar pflichtig, KZ 5, keine Pauschale`, () => {
    assert.deepEqual(bild(map({ tage: TAGE, rx: { zuzahlung_befreit: true, befreiungen: [B26] } })), ['5', JAN, 0]);
  });
  test(`${weg}: Befreiung beginnt am 01.01. → Januar frei, KZ 4, Pauschale 10 €`, () => {
    assert.deepEqual(bild(map({ tage: TAGE, rx: { befreiungen: [B27] } })), ['4', DEZ, 10]);
  });
  test(`${weg}: befreit ausgestellt, erst im neuen Jahr behandelt → KZ 5, 10 % und 15 €`, () => {
    assert.deepEqual(bild(map({ tage: JAN, rx: { zuzahlung_befreit: true, befreiungen: [B26] } })), ['5', JAN, 15]);
  });
  test(`${weg}: pflichtig ausgestellt, alle Tage frei → KZ 4 ohne Betrag`, () => {
    assert.deepEqual(bild(map({ tage: JAN, rx: { befreiungen: [B27] } })), ['4', [], 0]);
  });
  test(`${weg}: ohne Wechsel bleibt es bei KZ 1 und 3`, () => {
    assert.deepEqual(bild(map({ tage: TAGE, rx: { zuzahlung_befreit: true, befreiungen: [B26, B27] } })), ['1', [], 0]);
    assert.deepEqual(bild(map({ tage: TAGE })), ['3', TAGE, 10]);
    assert.deepEqual(bild(map({ tage: JAN })), ['3', JAN, 15]);
    assert.deepEqual(bild(map({ tage: DEZ, rx: { zuzahlung_befreit: true } })), ['1', [], 0]);   // nur Kennzeichen, gleiches Jahr
  });
  test(`${weg}: unklare Fälle halten an, statt zu raten`, () => {
    const code = (/** @type {string} */ c) => (/** @type {any} */ e) => e.status === 422 && e.code === c;
    const spaet = { jahr: 2027, befreit_ab: '2027-01-08', befreit_bis: '2027-12-31' };
    assert.throws(() => map({ tage: TAGE, rx: { zuzahlung_befreit: true, befreiungen: [B26, spaet] } }), code('ZUZAHLUNG_STATUS_MEHRFACH'));
    assert.throws(() => map({ tage: TAGE, rx: { zuzahlung_befreit: true } }), code('BEFREIUNGSNACHWEIS_FEHLT'));
    assert.throws(() => map({ tage: TAGE, rx: { befreiungen: [{ ...B26, befreit_bis: '2027-01-31' }] } }), code('BEFREIUNGSNACHWEIS_UNGUELTIG'));
    assert.throws(() => map({ tage: TAGE, rx: { befreiungen: undefined } }), /nicht geladen/);
  });
  test(`${weg}: H2 — Behandlung begann 2026, erfasst erst ab Januar → Halt statt 15 €`, () => {
    assert.throws(() => map({ tage: JAN, rx: { behandlungsbeginn: '2026-12-15' } }),
      (/** @type {any} */ e) => e.code === 'BEHANDLUNGSTAGE_FEHLEN' && /15\.12\.2026/.test(e.message));
    assert.deepEqual(bild(map({ tage: TAGE, rx: { behandlungsbeginn: '2026-12-15' } })), ['3', TAGE, 10]);
  });
}

test('18. Geburtstag in der Serie: Podologie tagesgenau (KZ 5), Physio/Ergo/Logo halten an', () => {
  const geb = '2008-12-20';
  assert.deepEqual(bild(WEGE.podo({ tage: TAGE, geb })), ['5', TAGE.slice(1), 0]);
  const halt = (/** @type {any} */ e) => e.status === 422 && /ALTERSWECHSEL/.test(e.code);
  assert.throws(() => WEGE.physio({ tage: TAGE, geb }), halt);
  assert.throws(() => zuzahlungFuerKassendatei({ rx: basis, geburtsdatum: geb, tage: TAGE }), halt);   // Ergo/Logo
});

// Ergo und Logo bekommen heute gar keine Kassendatei: resolvePositionsnummer kennt ihre Abrechnungscodes nicht.
// Geprüft wird deshalb die gemeinsame Regel selbst; ihr Soll steht in verordnung-soll.test.js.
test('Ergo/Logo: gemeinsame Regel ohne Podologie-Ausnahme', () => {
  const rx = { ...basis, zuzahlung_befreit: true, befreiungen: [B26] };
  const r = zuzahlungFuerKassendatei({ rx, geburtsdatum: lead.geburtsdatum, tage: TAGE.map(t => `${t}T09:00:00Z`) });
  assert.deepEqual([r.kennzeichen, r.pauschaleFrei, TAGE.map(r.freiAm)], ['5', true, [true, true, false, false]]);
});

test('H2: Import-Hinweis „Teilweise im Altsystem erbracht: 2“ verlangt zwei nachgetragene Tage', () => {
  const hinweise = 'Aus Altsystem übernommen am 02.01.2027. Teilweise im Altsystem erbracht: 2 Einheit(en) — Tage nachtragen.';
  const fehlt = (/** @type {any} */ e) => e.code === 'BEHANDLUNGSTAGE_FEHLEN';
  assert.throws(() => WEGE.podo({ tage: JAN, rx: { hinweise } }), fehlt);
  assert.throws(() => WEGE.podo({ tage: TAGE.slice(1), rx: { hinweise }, herkunft: ['altsystem'] }), fehlt);
  assert.deepEqual(bild(WEGE.podo({ tage: TAGE, rx: { hinweise }, herkunft: ['altsystem', 'altsystem'] })), ['3', TAGE, 10]);
});

// Für Geld und Planung zählt bei Ergo nur der vollständige Vermerk des Imports; die Kassendatei hält schon bei einem Teil davon an.
test('Kassendatei: ein einzelner Satz „Teilweise im Altsystem erbracht“ hält auch bei Ergo weiter an', () => {
  for (const hinweise of ['Teilweise im Altsystem erbracht: 2 Einheit(en).', 'Ziel: Greifen. Teilweise im Altsystem erbracht: 30 Einheit(en), zuletzt am 12.10.2026.']) {
    assert.throws(() => zuzahlungFuerKassendatei({ rx: { ...basis, therapie_bereich: 'ergo', hinweise }, geburtsdatum: lead.geburtsdatum, tage: TAGE.map(t => `${t}T09:00:00Z`) }),
      (/** @type {any} */ e) => e.code === 'BEHANDLUNGSTAGE_FEHLEN');
  }
});

test('Nachweis ohne Enddatum gilt nur bis Jahresende, auch wenn das Kennzeichen gesetzt ist', () => {
  const grund = befreiungsgrundJeTag({ ausstellungsdatum: '2027-01-02', zuzahlung_befreit: true, befreiungen: [{ ...B26, befreit_bis: null }] }, null);
  assert.equal(grund('2027-01-04'), null);
  assert.equal(grund('2026-12-31'), 'befreiungsausweis');
});

test('haengeBefreiungenAn: nur eigener Mandant, nur geltende Nachweise; Lesefehler wirft', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const db = (/** @type {any} */ antwort) => /** @type {any} */ ({ from: (/** @type {string} */ t) => {
    let von = 0;
    /** @type {any} */
    const q = new Proxy({}, { get: (_z, n) => n === 'then'
      ? (/** @type {any} */ ok, /** @type {any} */ nein) => Promise.resolve(von ? { data: [], error: null } : antwort).then(ok, nein)
      : (/** @type {any[]} */ ...a) => { if (n === 'range') von = a[0]; aufrufe.push([t, n, ...a]); return q; } });
    return q;
  } });
  const rxs = [{ patient_id: 'p1' }, { patient_id: 'p2' }, { patient_id: null }];
  await haengeBefreiungenAn(db({ data: [{ id: 'x', patient_id: 'p1', ...B26 }], error: null }), 'praxis', rxs);
  assert.deepEqual(rxs.map((/** @type {any} */ r) => r.befreiungen.length), [1, 0, 0]);
  assert.ok(aufrufe.some(a => a[1] === 'eq' && a[2] === 'owner_id' && a[3] === 'praxis'));
  assert.ok(aufrufe.some(a => a[1] === 'is' && a[2] === 'aufgehoben_am' && a[3] === null));
  await assert.rejects(haengeBefreiungenAn(db({ data: null, error: { message: 'weg' } }), 'praxis', [{ patient_id: 'p1' }]));
});
