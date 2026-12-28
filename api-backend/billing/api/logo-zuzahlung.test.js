// S2b: Zuzahlung der Logopädie — 18. Geburtstag, Kennzeichen, Doppelbehandlung, Parität. Fallnummern: Abnahmefälle S2.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
await import('../../../tools/test-browser-config.mjs');
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { betragFuerEinheiten } = await import('./zuzahlung.routes.js');
const { betraegeDerKassendatei, ermittleZuzahlungSollStapel, ermittleZuzahlungSoll, mitAusstehendenSitzungen } = await import('../zuzahlung/verordnung-soll.js');
const { alterswechselFehler, zuzahlungFuerKassendatei } = await import('../zuzahlung/tagesstatus.js');
const { logoSollHinweise } = await import('../dta/logo-pruefung.js');
const { buildDtaFile } = await import('../dta/builder.js');
const { zuzahlungFuerRezept } = await import('../../../module/zuzahlung-rechnen.js');
const { serverBetraegeUebernehmen } = await import('../../../module/abrechnung-auswahl.js');
const { ermittleGeldstand, euroZustand, bildeGeldstand, istVolleMenge } = await import('../../../module/rezeptinfo-geld.js');

const WORTLAUT = 'Die Verordnung ist als zuzahlungsfrei vermerkt, in der Patientenakte steht für den Ausstellungstag aber kein gültiger Befreiungsausweis. Liegt einer vor, tragen Sie ihn dort ein. Sonst öffnen und speichern Sie die Verordnung noch einmal. Praxura prüft die Befreiung dann neu.';
const HINWEIS18 = 'Der Patient ist am 25.01.2027 18 geworden. Ab diesem Tag berechnet Praxura 10 % Zuzahlung. Bitte prüfen Sie die Papierverordnung. Ist dort „Zuzahlungsfrei“ angekreuzt, klären Sie vor der Abrechnung mit der Kasse, ob die Befreiung weiter gilt. Liegt ein Befreiungsausweis vor, tragen Sie ihn in der Patientenakte ein.';
const GEB = '2009-01-25';   // 18 am 25.01.2027
const T09E = ['2027-01-14', '2027-01-18', '2027-01-21', '2027-01-25', '2027-01-28', '2027-02-01', '2027-02-04', '2027-02-08', '2027-02-11', '2027-02-15'];
const N12 = ['2027-01-11', '2027-01-18', '2027-01-25', '2027-02-01'];
const AUSWEIS = { id: 'b', jahr: 2027, befreit_ab: '2027-01-25', befreit_bis: '2027-12-31' };
const lead = (/** @type {string} */ geburtsdatum) => ({ first_name: 'Kim', last_name: 'Test', geburtsdatum, versichertennummer: 'C345678908', versichertenstatus: '50001', patientennummer: 7 });
/** @param {string[]} tage */
const termine = (tage) => tage.map((t, i) => ({ id: `s${i}`, status: 'done', done_at: t.includes('T') ? t : `${t}T09:00:00Z`, session_number: i + 1, heilmittel_index: 0 }));
/** @param {Record<string, any>} [extra] @param {string} [geb] @returns {any} */
const rx = (extra = {}, geb = GEB) => ({ id: 'aaaaaaaa-0000-0000-0000-000000000009', patient_id: 'p', kostentraeger_ik: '100111117', krankenkasse_ik: '100222224', ausstellungsdatum: '2027-01-04',
  icd10: 'F80.1', diagnosegruppe: 'SP1', frequenz: '2x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 10, zuzahlung_befreit: false, befreiungen: [], entlassmanagement: false,
  therapie_bereich: 'stimme', heilmittel_position: 'X3103', heilmittel: 'Einzeltherapie 45', hausbesuch: false, prescription_sessions: termine(T09E), leads: lead(geb), ...extra });
/** @param {Record<string, any>} [extra] @param {string} [geb] */
const datei = (extra = {}, geb = GEB) => mapPrescriptionToDtaShape(rx(extra, geb), lead(geb), null, null, 'logopaedie');
const cent = (/** @type {number} */ v) => Math.round(v * 100);
const HEUTE = '2027-03-01';
const stub = () => { const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: [], error: null }) }); for (const m of ['select', 'eq', 'in', 'is', 'order', 'range']) q[m] = () => q; return q; };
const supabase = /** @type {any} */ ({ from: stub });

/** Kassendatei bauen und die Summen aus GES, Kennzeichen aus ZHE lesen. */
function kassendatei(/** @type {any} */ d, /** @type {import('node:test').TestContext} */ t) {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(`${HEUTE}T09:00:00Z`) });
  const s = String(buildDtaFile({ absender: { ik: '260123451', name: 'T' }, empfaenger: { ik: '660987651', name: 'D' },
    rechnung: { sammelRechnungsnummer: 'S2B', einzelRechnungsnummer: '0', datum: new Date(), datennummer: 1, rechnungsart: '1' },
    prescriptions: [{ ...d, patient: { ...d.patient, belegnummer: 'S2B' } }], kind: 'test', vkz: '01', transfernummer: 1 }).content).split("'").map((z) => z.trim());
  t.mock.timers.reset();
  return { ges: String(s.find((z) => z.startsWith('GES+00'))), zhe: String(s.find((z) => z.startsWith('ZHE'))).split('+'), ehe: s.filter((z) => z.startsWith('EHE')) };
}

/**
 * Alle Wege zum selben Cent: Kassendatei, Soll (Zuzahlungsroute, Kasse, Beleg), Vorschau „Neue Abrechnung“, Geldzeile.
 * @param {any} v @param {number} zz @param {number} brutto
 */
async function alleWege(v, zz, brutto) {
  const d = mapPrescriptionToDtaShape(v, v.leads, null, null, 'logopaedie');
  assert.equal(d.sessions.reduce((a, s) => a + cent(s.einzelbetrag) * s.anzahl, 0), cent(brutto));
  const server = betraegeDerKassendatei({ rx: v, sector: 'logopaedie', heute: HEUTE });
  assert.deepEqual(server.datei, { brutto, zuzahlung: zz });
  const soll = /** @type {any} */ (await ermittleZuzahlungSoll({ supabase: sollDb(), rx: v, tenantId: 't', sector: 'logopaedie', heute: HEUTE }));
  assert.deepEqual([soll.totals.brutto, soll.soll, soll.forderung], [brutto, zz, zz]);
  const zeile = { id: 'x', positionBekannt: true, fachbereich: 'logo', brutto: 0, zuzahlung: 0, soll: 0 };
  await serverBetraegeUebernehmen([zeile], async () => ({ ...server, hinweise: [] }));
  assert.deepEqual([zeile.brutto, zeile.zuzahlung], [brutto, zz]);
  const stand = ermittleGeldstand({ rx: v, erbracht: v.prescription_sessions.length, zahler: 'gkv', position: { preis: 76.06 },
    soll: { soll: soll.soll, forderung: soll.forderung, brutto: soll.totals.brutto } });
  assert.deepEqual([stand.gesamt, stand.brutto], [zz, brutto]);
}
/** Wie supabase, aber mit den Befreiungsnachweisen der Verordnung. */
function sollDb(/** @type {any[]} */ nachweise = []) {
  return /** @type {any} */ ({ from: (/** @type {string} */ tabelle) => { let ab = 0; const zeilen = tabelle === 'zuzahlung_befreiung' ? nachweise : [];
    const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: zeilen.slice(ab), error: null }), range: (/** @type {number} */ v) => { ab = v; return q; } });
    for (const m of ['select', 'eq', 'in', 'is', 'order']) q[m] = () => q; return q; } });
}

// Von Hand: 10 × 76,06 = 760,60. 3 Termine unter 18 frei, 7 × 7,61 = 53,27, keine Verordnungsgebühr. Kasse 707,33.
test('Fall 23 (T09e): 18. Geburtstag ohne Kreuz rechnet: Kennzeichen 5, 53,27 €, Kasse 707,33 €', async (t) => {
  const d = datei();
  assert.equal(d.verordnung.zuzahlungskennzeichen, '5');
  assert.deepEqual(d.sessions.map((s) => cent(s.zuzahlungProPos)), [0, 0, 0, 761, 761, 761, 761, 761, 761, 761]);
  const f = kassendatei(d, t);
  assert.match(f.ges, /^GES\+00\+707,33\+760,60\+53,27/);
  assert.equal(f.zhe[4], '5');
  await alleWege(rx(), 53.27, 760.6);
  // 3 Einheiten liegen vor dem Geburtstag, die 4. ist pflichtig: 7,61 € ohne Verordnungsgebühr.
  assert.equal(betragFuerEinheiten({ rx: rx(), lead: lead(GEB), sector: 'logopaedie', einheiten: 3, heute: HEUTE }).betrag, 0);
  assert.equal(betragFuerEinheiten({ rx: rx(), lead: lead(GEB), sector: 'logopaedie', einheiten: 4, heute: HEUTE }).betrag, 7.61);
});

// Von Hand: 4 × 76,06 = 304,24. 2 × 7,61 = 15,22. Kasse 289,02.
test('Fall 24 (N12): 2 Termine frei, 2 pflichtig: 15,22 €, Kennzeichen 5', async (t) => {
  const v = { prescription_sessions: termine(N12) };
  const d = datei(v);
  assert.equal(d.verordnung.zuzahlungskennzeichen, '5');
  assert.match(kassendatei(d, t).ges, /^GES\+00\+289,02\+304,24\+15,22/);
  await alleWege(rx(v), 15.22, 304.24);
});

test('Fall 23: der Geburtstag zählt schon als pflichtig; am Geburtstag begonnen fällt die Verordnungsgebühr an', () => {
  // Von Hand: 1 Termin am 25.01.2027: 7,61 + 15,00 = 22,61 €.
  const am = betraegeDerKassendatei({ rx: rx({ prescription_sessions: termine(['2027-01-25']) }), sector: 'logopaedie', heute: HEUTE });
  assert.equal(am.datei?.zuzahlung, 22.61);
  // Einen Tag vorher: unter 18, nichts.
  assert.equal(betraegeDerKassendatei({ rx: rx({ prescription_sessions: termine(['2027-01-24']) }), sector: 'logopaedie', heute: HEUTE }).datei?.zuzahlung, 0);
  // 2026: 7,61 + 10,00 = 17,61 €.
  const v2026 = { ausstellungsdatum: '2026-09-01', prescription_sessions: termine(['2026-09-10']) };
  assert.equal(betraegeDerKassendatei({ rx: rx(v2026, '2008-09-10'), sector: 'logopaedie', heute: HEUTE }).datei?.zuzahlung, 17.61);
  // Jahreswechsel vor dem Geburtstag: 31.12.2026 frei, 04.01.2027 frei, 25.01.2027 pflichtig; Gebühr nach dem ersten Tag: keine.
  const jw = { ausstellungsdatum: '2026-12-21', prescription_sessions: termine(['2026-12-31', '2027-01-04', '2027-01-25']) };
  assert.equal(betraegeDerKassendatei({ rx: rx(jw), sector: 'logopaedie', heute: HEUTE }).datei?.zuzahlung, 7.61);
  // 29. Februar: am 28.02.2026 noch 17, ab 01.03.2026 volljährig.
  for (const [tag, zz] of /** @type {const} */ ([['2026-02-28', 0], ['2026-03-01', 17.61]])) {
    assert.equal(betraegeDerKassendatei({ rx: rx({ ausstellungsdatum: '2026-02-16', prescription_sessions: termine([tag]) }, '2008-02-29'), sector: 'logopaedie', heute: HEUTE }).datei?.zuzahlung, zz, tag);
  }
});

test('Fall 25: Kreuz ohne Ausweis hält mit dem Wortlaut an, auf jedem Weg, auch wenn heute alle Tage frei wären', async () => {
  for (const [name, v] of /** @type {const} */ ([['Serie', {}], ['erst nach dem Geburtstag begonnen', { prescription_sessions: termine(['2027-01-28']) }]])) {
    const extra = { ...v, zuzahlung_befreit: true };
    const halt = (/** @type {any} */ e) => e.status === 422 && e.code === 'ZUZAHLUNG_ALTERSWECHSEL_OFFEN' && e.message.endsWith(`: ${WORTLAUT}`);
    assert.throws(() => datei(extra), halt, name);
    assert.deepEqual(betraegeDerKassendatei({ rx: rx(extra), sector: 'logopaedie', heute: HEUTE }), { datei: null, dateiGrund: `Verordnung aaaaaaaa: ${WORTLAUT}` }, name);
    await assert.rejects(ermittleZuzahlungSoll({ supabase: sollDb(), rx: rx(extra), tenantId: 't', sector: 'logopaedie', heute: HEUTE }), halt, name);
    assert.throws(() => betragFuerEinheiten({ rx: rx(extra), lead: lead(GEB), sector: 'logopaedie', einheiten: 10, heute: HEUTE }), halt, name);
  }
  // Offene Posten zeigen dann keinen Betrag.
  assert.equal((await ermittleZuzahlungSollStapel({ supabase, rxs: [rx({ zuzahlung_befreit: true })], tenantId: 't', sector: 'logopaedie', heute: HEUTE })).get(rx().id), null);
});

test('Fall 25: Browser zeigt denselben Satz, in „Neue Abrechnung“ und in der Geldzeile, nie „befreit“', async () => {
  const satz = `Verordnung aaaaaaaa: ${WORTLAUT}`;
  const ladefehler = { code: 'ZUZAHLUNG_ALTERSWECHSEL_OFFEN', message: satz };
  const zeile = /** @type {any} */ ({ id: 'x', positionBekannt: true, fachbereich: 'logo' });
  await serverBetraegeUebernehmen([zeile], async () => ({ ladefehler }));
  assert.deepEqual([zeile.betragFehlt, zeile.betragGrund], [true, satz]);
  const v = rx({ zuzahlung_befreit: true, rezeptart: 'kassen' });
  const { stand } = bildeGeldstand({ rx: v, erbracht: 10, sector: 'logopaedie', daten: { position: { preis: 76.06 }, ladefehler } });
  const z = euroZustand(v, stand, { insurance_type: 'gkv' });
  assert.deepEqual([z.text, z.aktion, z.titel], ['—', 'keine', satz]);
  // Vor der Antwort des Servers ebenfalls nicht „befreit“.
  const vorher = bildeGeldstand({ rx: v, erbracht: 10, sector: 'logopaedie', daten: { position: { preis: 76.06 } } });
  assert.equal(euroZustand(v, vorher.stand, { insurance_type: 'gkv' }).ton, 'unbekannt');
});

test('Fall 25: mit Ausweis ab dem Geburtstag Kennzeichen 1, kein Halt, auch über den Jahreswechsel', () => {
  for (const extra of [{}, { ausstellungsdatum: '2026-12-21', prescription_sessions: termine(['2026-12-28', '2027-01-25']) }]) {
    const d = datei({ ...extra, zuzahlung_befreit: true, befreiungen: [AUSWEIS] });
    assert.equal(d.verordnung.zuzahlungskennzeichen, '1');
    assert.ok(d.sessions.every((s) => s.zuzahlungProPos === 0));
  }
  // Ausweis erst später: die Tage dazwischen bleiben offen → Halt.
  assert.throws(() => datei({ zuzahlung_befreit: true, befreiungen: [{ ...AUSWEIS, befreit_ab: '2027-02-01' }] }), { code: 'ZUZAHLUNG_ALTERSWECHSEL_OFFEN' });
});

test('Fall 26: durchgehend unter 18 = Kennzeichen 0, mit und ohne Kreuz; Volljährige wie bisher 1 oder 3; VKZ 03 lässt 0 nicht zu', (t) => {
  for (const zuzahlung_befreit of [false, true]) {
    const d = datei({ zuzahlung_befreit }, '2012-05-05');
    assert.equal(d.verordnung.zuzahlungskennzeichen, '0');
    if (!zuzahlung_befreit) {
      const f = kassendatei(d, t);
      assert.match(f.ges, /^GES\+00\+760,60\+760,60\+0,00/);
      assert.equal(f.zhe[4], '0');
    }
  }
  assert.equal(datei({}, '1950-01-01').verordnung.zuzahlungskennzeichen, '3');
  assert.equal(datei({ befreiungen: [{ ...AUSWEIS, befreit_ab: '2027-01-01' }] }, '1950-01-01').verordnung.zuzahlungskennzeichen, '1');
});

test('Fall 35, 36: Physio, Ergo und Aufrufer ohne Bereich halten beim 18. Geburtstag weiter an, Kind bleibt 1', () => {
  const basis = rx();
  for (const bereich of ['physio', 'ergo', null]) {
    assert.throws(() => zuzahlungFuerKassendatei({ rx: basis, geburtsdatum: GEB, tage: T09E, bereich }), { code: 'ZUZAHLUNG_ALTERSWECHSEL_OFFEN', message: /Volljährigkeit zwischen den Leistungen/ }, String(bereich));
    assert.equal(zuzahlungFuerKassendatei({ rx: basis, geburtsdatum: '2012-05-05', tage: T09E, bereich }).kennzeichen, '1');
    // Kreuz und alle Tage frei: wie bisher still 1.
    assert.equal(zuzahlungFuerKassendatei({ rx: { ...basis, zuzahlung_befreit: true }, geburtsdatum: GEB, tage: T09E, bereich }).kennzeichen, '1');
  }
  assert.ok(alterswechselFehler(basis, GEB, T09E));
});

// TA1 § 5.5.3.3: gleiche Position, gleicher Tag, gleicher Preis → ein EHE mit Anzahl.
test('Fall 18: zwei Termine am selben Berliner Tag ergeben ein EHE mit 2,00; mit Doppelbehandlung nie vier', (t) => {
  const zwei = termine(['2027-01-11T09:00:00Z', '2027-01-11T15:00:00Z']);
  const st3 = { diagnosegruppe: 'ST3', icd10: 'R49.0', prescription_sessions: zwei };
  const d = datei(st3, '1950-01-01');
  assert.deepEqual(d.sessions.map((s) => [s.positionsnummer, s.anzahl, s.zuzahlungProPos]), [['33103', 2, 7.61]]);
  // 2 × 76,06 = 152,12; 2 × 7,61 + 15,00 = 30,22.
  const f = kassendatei(d, t);
  assert.equal(f.ehe.length, 1);
  assert.match(f.ehe[0], /\+33103\+2,00\+76,06\+20270111\+7,61$/);
  assert.match(f.ges, /^GES\+00\+121,90\+152,12\+30,22/);
  assert.throws(() => datei({ ...st3, doppelbehandlung: true }, '1950-01-01'), { status: 422, code: 'LOGO_ZWEI_AM_TAG', message: /4 Einheiten/ });
  assert.throws(() => datei({ doppelbehandlung: true, prescription_sessions: zwei }, '1950-01-01'), { code: 'LOGO_ZWEI_AM_TAG' });
  assert.deepEqual(datei({ doppelbehandlung: true, prescription_sessions: termine(['2027-01-11']) }, '1950-01-01').sessions.map((s) => s.anzahl), [2]);
  assert.throws(() => datei({ prescription_sessions: zwei }, '1950-01-01'), { code: 'LOGO_ZWEI_AM_TAG' });
});

// Zwei Zeilen zu 5 Einheiten, doppelt: 6 Termine = 10 Einheiten. 10 × 7,61 + 10,00 = 86,10 (vorher 6 × 7,61 + 10 = 55,66).
const doppelZeilen = () => ({ doppelbehandlung: true, ausstellungsdatum: '2026-08-03', heilmittel_items: [{ code: 'X3103', einheiten: 5, doppelbehandlung: true }, { code: 'X3103', einheiten: 5, doppelbehandlung: true }],
  prescription_sessions: termine(['2026-08-10', '2026-08-13', '2026-08-17', '2026-08-20', '2026-08-24', '2026-08-27']).map((s, i) => ({ ...s, heilmittel_index: i < 3 ? 0 : 1 })) });

test('Fall 19, 20: Doppelbehandlung zählt Einheiten: Browser, Soll und Kassendatei 86,10 €', async () => {
  const v = rx(doppelZeilen(), '1950-01-01');
  const position = { preis: 76.06 };
  const b = zuzahlungFuerRezept(v, position, { findePosition: () => position });
  assert.deepEqual([b.gesamt, b.brutto, b.einheiten], [86.1, 760.6, 10]);
  const ohneNachweise = { ...v, befreiungen: undefined };
  assert.equal(zuzahlungFuerRezept(ohneNachweise, position, { findePosition: () => position }).gesamt, 86.1);
  await alleWege(v, 86.1, 760.6);
});

test('Fall 19: Anzeige je Bereich — Doppelbehandlung, eine Zeile: 3 Termine sind 6 Einheiten', () => {
  const position = { preis: 30 };   // 6 × 3,00 + 10,00 = 28,00 (vorher 3 × 3,00 + 10,00 = 19,00)
  for (const therapie_bereich of ['physio', 'ergo', 'stimme']) {
    const v = { therapie_bereich, ausstellungsdatum: '2026-08-03', anzahl_einheiten: 10, doppelbehandlung: true, befreiungen: [],
      prescription_sessions: termine(['2026-08-10', '2026-08-13', '2026-08-17']) };
    assert.equal(zuzahlungFuerRezept(v, position).gesamt, 28, therapie_bereich);
    assert.equal(zuzahlungFuerRezept({ ...v, befreiungen: undefined }, position).gesamt, 28, therapie_bereich);
    assert.equal(zuzahlungFuerRezept({ ...v, doppelbehandlung: false }, position).gesamt, 19, therapie_bereich);
    // Letzter Termin nur noch eine Einheit: 5 verordnet = 2 + 2 + 1.
    assert.equal(zuzahlungFuerRezept({ ...v, anzahl_einheiten: 5 }, position).einheiten, 5);
  }
});

test('Fall 20: T04 (Hausbesuch), Kind und Befreite liefern auf allen Wegen denselben Cent', async () => {
  const tage = ['2027-01-11', '2027-01-14', '2027-01-18', '2027-01-21', '2027-01-25', '2027-01-28', '2027-02-01', '2027-02-04', '2027-02-08', '2027-02-11'];
  const t04 = { hausbesuch: true, hausbesuch_ort: 'soziale_einrichtung', diagnosegruppe: 'SC', icd10: 'R13.1', heilmittel_position: '33102',
    prescription_sessions: termine(tage).map((s) => ({ ...s, bookings: { hausbesuch: true } })) };
  await alleWege(rx(t04, '1941-11-08'), 95.2, 801.2);
  await alleWege(rx({}, '2012-05-05'), 0, 760.6);
  const frei = { zuzahlung_befreit: true, befreiungen: [{ ...AUSWEIS, befreit_ab: '2027-01-01' }] };
  const v = rx(frei, '1950-01-01');
  assert.deepEqual(betraegeDerKassendatei({ rx: v, sector: 'logopaedie', heute: HEUTE }).datei, { brutto: 760.6, zuzahlung: 0 });
  assert.equal(datei(frei, '1950-01-01').sessions.every((s) => s.zuzahlungProPos === 0), true);
});

test('Fall 21: Logopädie steht nicht in „volle Menge ab dem ersten Termin“', async () => {
  assert.equal(istVolleMenge(rx()), false);
  assert.equal(istVolleMenge({}, 'logopaedie'), false);
  const soll = /** @type {any} */ (await ermittleZuzahlungSoll({ supabase: sollDb(), rx: rx({ prescription_sessions: termine(['2027-01-28']) }), tenantId: 't', sector: 'logopaedie', heute: HEUTE }));
  assert.deepEqual([soll.volleMenge, soll.einheiten], [false, 1]);
});

test('Fall 22: nur geplante Termine nach Ablauf — kein „höchstens 0“, der Termin zählt nicht als Behandlungsbeginn', () => {
  const geplant = { id: 'g', status: 'planned', session_number: 9, heilmittel_index: 0, bookings: { start_time: '2027-09-10T09:00:00Z', status: 'confirmed' } };
  const v = rx({ prescription_sessions: [geplant] }, '1950-01-01');
  const vor = betragFuerEinheiten({ rx: v, lead: lead('1950-01-01'), sector: 'logopaedie', einheiten: 6, heute: '2027-01-12' });
  assert.equal(vor.betrag, 60.66);   // 6 × 7,61 + 15,00
  assert.equal(mitAusstehendenSitzungen(v, '2027-01-12').sitzungen[0].done_at, '2027-01-12');
  assert.throws(() => betragFuerEinheiten({ rx: v, lead: lead('1950-01-01'), sector: 'logopaedie', einheiten: 6, heute: '2027-10-01' }),
    { code: 'MEHR_ALS_ZULAESSIG', message: /^Keine Einheit ist mit der Kasse abrechenbar: Die Verordnung galt bis \d\d\.\d\d\.2027/ });
  // Physio-Logik der geplanten Termine unberührt: dort bleibt der erste Termin der Beginn.
  assert.equal(mitAusstehendenSitzungen({ ...v, therapie_bereich: 'ergo' }, '2027-01-12').sitzungen.at(-1)?.done_at, '2027-09-10');
});

// E67.1: Deckte ein Ausweis den Ausstellungstag, ist das Kreuz erklärt. Dann rechnen und hinweisen, nicht anhalten.
test('E67.1: Ausweis am Ausstellungstag, 18 danach: Kennzeichen 5, 15,22 € und Hinweis statt Halt', () => {
  const v = { ausstellungsdatum: '2026-12-28', zuzahlung_befreit: true, befreiungen: [{ id: 'a', jahr: 2026, befreit_ab: '2026-01-01', befreit_bis: '2026-12-31' }],
    prescription_sessions: termine(['2027-01-18', '2027-01-25', '2027-02-01']) };
  const d = datei(v);
  assert.equal(d.verordnung.zuzahlungskennzeichen, '5');
  // Ab dem Geburtstag 2 × 7,61; die Verordnungsgebühr hängt am ersten Tag (unter 18).
  assert.equal(betraegeDerKassendatei({ rx: rx(v), sector: 'logopaedie', heute: HEUTE }).datei?.zuzahlung, 15.22);
  assert.deepEqual(logoSollHinweise(rx(v)), { hinweise: [HINWEIS18], zuzahlungHinweis: HINWEIS18 });
});

test('E67.1: Hinweis nur mit einem Leistungstag ab dem 18. Geburtstag ohne Ausweis', () => {
  assert.equal(logoSollHinweise(rx()).zuzahlungHinweis, HINWEIS18);
  for (const [name, extra, geb] of /** @type {const} */ ([
    ['Ausweis deckt alle Tage ab dem Geburtstag', { befreiungen: [AUSWEIS] }, GEB],
    ['alle Tage davor', { prescription_sessions: termine(['2027-01-14']) }, GEB],
    ['volljährig bei Ausstellung', {}, '1950-01-01'],
    ['bleibt Kind', {}, '2012-05-05'],
    ['nichts erbracht', { prescription_sessions: [] }, GEB],
    ['privat', { rezeptart: 'privat' }, GEB],
  ])) assert.equal(logoSollHinweise(rx(extra, geb)).zuzahlungHinweis, undefined, name);
  // 29. Februar: volljährig ab 01.03.2026.
  assert.match(String(logoSollHinweise(rx({ ausstellungsdatum: '2026-02-16', prescription_sessions: termine(['2026-03-02']) }, '2008-02-29')).zuzahlungHinweis), /am 01\.03\.2026 18 geworden/);
});

test('E67.1: der Hinweis steht an der Geldzeile', () => {
  const v = rx({ rezeptart: 'kassen' });
  const stand = ermittleGeldstand({ rx: v, erbracht: 10, zahler: 'gkv', position: { preis: 76.06 }, soll: { soll: 53.27, forderung: 53.27, zuzahlungHinweis: HINWEIS18 } });
  assert.equal(stand.hinweisZuzahlung, HINWEIS18);
});

// E67.2: Was die Datei anhält, fordert Praxura auch nicht vom Patienten.
const zweiDoppel = () => ({ doppelbehandlung: true, prescription_sessions: termine(['2027-01-11T09:00:00Z', '2027-01-11T15:00:00Z']) });
for (const [name, extra, code] of /** @type {const} */ ([
  ['zwei Doppeltermine an einem Tag (vier Einheiten)', zweiDoppel(), 'LOGO_ZWEI_AM_TAG'],
  ['zwei Termine an einem Tag ohne Doppelbehandlung', { prescription_sessions: zweiDoppel().prescription_sessions }, 'LOGO_ZWEI_AM_TAG'],
  ['Diagnostik als Heilmittel', { heilmittel_position: '33010' }, 'LOGO_KEIN_HEILMITTEL'],
])) {
  test(`E67.2: ${name} — Soll, Vorschau und Korrektur halten wie die Datei an`, async () => {
    const v = () => rx(extra, '1950-01-01');
    let meldung = '';
    assert.throws(() => datei(extra, '1950-01-01'), (/** @type {any} */ e) => { meldung = e.message; return e.code === code; });
    const halt = { status: 422, code, message: meldung };
    await assert.rejects(ermittleZuzahlungSoll({ supabase: sollDb(), rx: v(), tenantId: 't', sector: 'logopaedie', heute: HEUTE }), halt);
    assert.throws(() => betragFuerEinheiten({ rx: v(), lead: lead('1950-01-01'), sector: 'logopaedie', einheiten: 2, heute: HEUTE }), halt);
    assert.deepEqual(betraegeDerKassendatei({ rx: v(), sector: 'logopaedie', heute: HEUTE }), { datei: null, dateiGrund: meldung });
    const zeile = /** @type {any} */ ({ id: 'x', positionBekannt: true, fachbereich: 'logo' });
    await serverBetraegeUebernehmen([zeile], async () => ({ ladefehler: { code, message: meldung } }));
    assert.equal(zeile.betragGrund, meldung);
  });
}

test('E67.2: geplante Termine am selben Tag und die übrigen Halte der Datei sperren das Soll nicht', async () => {
  const geplant = (/** @type {string} */ id, /** @type {string} */ start) => ({ id, status: 'planned', session_number: 2, heilmittel_index: 0, bookings: { start_time: start, status: 'confirmed' } });
  const v = rx({ prescription_sessions: [...termine(['2027-01-11']), geplant('g1', '2027-01-14T09:00:00Z'), geplant('g2', '2027-01-14T15:00:00Z')] }, '1950-01-01');
  assert.equal(betragFuerEinheiten({ rx: v, lead: lead('1950-01-01'), sector: 'logopaedie', einheiten: 3, heute: '2027-01-12' }).betrag, 37.83);   // 3 × 7,61 + 15
  // Entwurf und unbekannte Diagnosegruppe halten nur die Datei an.
  const soll = /** @type {any} */ (await ermittleZuzahlungSoll({ supabase: sollDb(), rx: rx({ status: 'parsed' }, '1950-01-01'), tenantId: 't', sector: 'logopaedie', heute: HEUTE }));
  assert.equal(soll.soll, 91.1);   // 10 × 7,61 + 15
});

// E67.3 und Klarstellung: ST3 hat keine Höchstzahl je Tag.
const amTag = (/** @type {number} */ n) => termine(Array.from({ length: n }, (_, i) => `2027-01-11T${String(8 + i).padStart(2, '0')}:00:00Z`));
const ST3 = { diagnosegruppe: 'ST3', icd10: 'R49.0' };

test('E67.3: ST3 ohne Doppelbehandlung — kein Halt, ab 3 Einheiten am Tag der Hinweis', () => {
  const hinweis = 'Am 11.01.2027 sind 3 Einheiten eingetragen. Bitte vergleichen Sie das mit der Therapiefrequenz auf der Verordnung.';
  const v = { ...ST3, prescription_sessions: amTag(3) };
  assert.deepEqual(datei(v, '1950-01-01').sessions.map((s) => s.anzahl), [3]);
  assert.deepEqual(logoSollHinweise(rx(v, '1950-01-01')).hinweise, [hinweis]);
  assert.deepEqual(logoSollHinweise(rx({ ...ST3, prescription_sessions: amTag(2) }, '1950-01-01')).hinweise, []);
});

test('E67.3: ST3 mit Doppelbehandlung hält über zwei Einheiten, ohne „mehr als zwei gibt es nicht“', () => {
  assert.throws(() => datei({ ...ST3, ...zweiDoppel() }, '1950-01-01'), { code: 'LOGO_ZWEI_AM_TAG',
    message: 'Am 11.01.2027 sind 4 Einheiten desselben Heilmittels erbracht. Bitte Termine und Verordnung prüfen.' });
  assert.throws(() => datei(zweiDoppel(), '1950-01-01'), { message: /mehr als zwei am Tag gibt es nicht/ });
});

// ── S2b Nacharbeit 2 ────────────────────────────────────────────────────────
test('R2: Doppelbehandlung, ungerade Menge und Übermenge: die Anzeige zählt nie über die verordnete Menge', () => {
  const position = { preis: 30 };
  const v = { therapie_bereich: 'physio', ausstellungsdatum: '2026-08-03', anzahl_einheiten: 5, doppelbehandlung: true, befreiungen: [],
    prescription_sessions: termine(['2026-08-10', '2026-08-13', '2026-08-17', '2026-08-20']) };
  for (const befreiungen of [[], undefined]) assert.equal(zuzahlungFuerRezept({ ...v, befreiungen }, position).einheiten, 5);
  assert.equal(zuzahlungFuerRezept({ ...v, prescription_sessions: [] }, position, { erbracht: 3 }).einheiten, 5);
  const items = { ...v, heilmittel_items: [{ code: 'X0501', einheiten: 5, doppelbehandlung: true }, { code: 'X0501', einheiten: 1 }], anzahl_einheiten: 6 };
  assert.equal(zuzahlungFuerRezept(items, position, { findePosition: () => position }).brutto, 150);
  // Ohne Doppelbehandlung bleibt die Anzeige wie bisher.
  assert.equal(zuzahlungFuerRezept({ ...v, doppelbehandlung: false, anzahl_einheiten: 3 }, position).einheiten, 4);
});

test('R4: ohne therapie_bereich entscheidet der Sektor der Praxis, welche geplanten Termine zählen', () => {
  const geplant = { id: 'g', status: 'planned', session_number: 9, heilmittel_index: 0, bookings: { start_time: '2027-09-10T09:00:00Z', status: 'confirmed' } };
  const v = rx({ prescription_sessions: [geplant], therapie_bereich: undefined }, '1950-01-01');
  assert.equal(mitAusstehendenSitzungen(v, '2027-01-12', 'logo').sitzungen[0].done_at, '2027-01-12');
  assert.equal(betragFuerEinheiten({ rx: v, lead: lead('1950-01-01'), sector: 'logopaedie', einheiten: 6, heute: '2027-01-12' }).betrag, 60.66);
});

test('R1: Logopädie ohne gültiges Geburtsdatum: Soll, Datei und Vorschau halten an, sobald etwas erbracht ist', async () => {
  for (const geb of ['', '2009-02-30', '2009-13-45', 'ungueltig', /** @type {any} */ (null)]) {
    const v = rx({}, geb);
    const stand = betraegeDerKassendatei({ rx: v, sector: 'logopaedie', heute: HEUTE });
    assert.equal(stand.datei, null, String(geb));
    assert.match(String(stand.dateiGrund), /^Geburtsdatum fehlt in der Patientenakte/, String(geb));
    await assert.rejects(ermittleZuzahlungSoll({ supabase: sollDb(), rx: v, tenantId: 't', sector: 'logopaedie', heute: HEUTE }), { code: 'LOGO_GEBURTSDATUM_FEHLT' }, String(geb));
    assert.throws(() => betragFuerEinheiten({ rx: v, lead: lead(geb), sector: 'logopaedie', einheiten: 2, heute: HEUTE }), { code: 'LOGO_GEBURTSDATUM_FEHLT' }, String(geb));
    const offen = rx({ prescription_sessions: [] }, geb);
    assert.ok(betragFuerEinheiten({ rx: offen, lead: lead(geb), sector: 'logopaedie', einheiten: 2, heute: '2027-01-12' }).betrag > 0, String(geb));
  }
});
