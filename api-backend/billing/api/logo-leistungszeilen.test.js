// S2a: Leistungszeilen der Logopädie — Hausbesuch 39901, Berichte, Telemedizin, Gruppe. Fallnummern: Abnahmefälle S2.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://localhost:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'test-key';
const { mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { betragFuerEinheiten } = await import('./zuzahlung.routes.js');
const { betraegeDerKassendatei, ermittleZuzahlungSollStapel } = await import('../zuzahlung/verordnung-soll.js');
const { physioLeistungszeilen } = await import('../codes/physio-leistungszeilen.js');
const { hausbesuchKonflikteErgo } = await import('../codes/ergo-hausbesuch-tag.js');
const { logoHinweise } = await import('../dta/logo-pruefung.js');
const { resolvePreis } = await import('../preise/resolver.js');
const { buildDtaFile } = await import('../dta/builder.js');
await import('../../../tools/test-browser-config.mjs');   // die Oberfläche braucht eine (erfundene) Konfiguration
const { serverBetraegeUebernehmen } = await import('../../../module/abrechnung-auswahl.js');
const { ermittleGeldstand } = await import('../../../module/rezeptinfo-geld.js');

const LEAD = { first_name: 'Frieda', last_name: 'Test', geburtsdatum: '1941-11-08', versichertennummer: 'C345678908', versichertenstatus: '50001', patientennummer: 7 };
/** T04: Pflegeheim, SC, 10 Behandlungen mit Hausbesuch ab 11.01.2027. */
const T04_TAGE = ['2027-01-11', '2027-01-14', '2027-01-18', '2027-01-21', '2027-01-25', '2027-01-28', '2027-02-01', '2027-02-04', '2027-02-08', '2027-02-11'];
/** @param {string[]} tage @param {any} [mehr] */
const termine = (tage, mehr = {}) => tage.map((t, i) => ({ id: `s${i}`, status: 'done', done_at: `${t}T09:00:00Z`, session_number: i + 1, heilmittel_index: 0, bookings: { hausbesuch: true }, ...mehr }));
/** @param {Record<string, any>} [extra] @returns {any} */
const rx = (extra = {}) => ({ id: 'aaaaaaaa-0000-0000-0000-000000000004', patient_id: 'p1', kostentraeger_ik: '100111117', krankenkasse_ik: '100222224', ausstellungsdatum: '2027-01-04',
  icd10: 'R13.1', diagnosegruppe: 'SC', frequenz: '2x wöchentlich', leitsymptomatik: ['a'], anzahl_einheiten: 10, zuzahlung_befreit: false, befreiungen: [], entlassmanagement: false,
  therapie_bereich: 'stimme', heilmittel_position: '33102', heilmittel: 'Schlucktherapie', hausbesuch: true, hausbesuch_ort: 'soziale_einrichtung',
  prescription_sessions: termine(T04_TAGE), leads: LEAD, ...extra });
/** @param {Record<string, any>} [extra] @param {any} [lead] @returns {any} */
const datei = (extra = {}, lead = LEAD) => mapPrescriptionToDtaShape(rx(extra), lead, null, null, 'logopaedie');
const positionen = (/** @type {any} */ d) => d.sessions.map((/** @type {any} */ s) => s.positionsnummer);
const hb = (/** @type {any} */ d) => d.sessions.filter((/** @type {any} */ s) => s.positionsnummer === '39901');
const cent = (/** @type {number} */ v) => Math.round(v * 100);
const summe = (/** @type {any} */ d, /** @type {string} */ feld) => d.sessions.reduce((/** @type {number} */ s, /** @type {any} */ z) => s + cent(z[feld]) * z.anzahl, 0);

// Von Hand: 10 × 57,06 + 10 × 23,06 = 801,20 €. Zuzahlung 10 × 5,71 + 10 × 2,31 = 80,20 € + 15,00 € (2027) = 95,20 €. Kasse 706,00 €.
test('Fall 07 (T04): je Termin genau eine 39901 zu 23,06 €, Zuzahlung 2,31 €, an jedem der drei Orte', () => {
  for (const ort of ['haeuslich', 'soziale_einrichtung', 'tagespflege_kurzzeit_betreut']) {
    const d = datei({ hausbesuch_ort: ort });
    assert.equal(d.sessions.length, 20, ort);
    assert.deepEqual(hb(d).map((/** @type {any} */ s) => [s.datumLeistung, s.anzahl, s.einzelbetrag, s.zuzahlungProPos]), T04_TAGE.map((t) => [t, 1, 23.06, 2.31]));
    assert.equal(summe(d, 'einzelbetrag'), 80120);
    assert.equal(summe(d, 'zuzahlungProPos') + 1500, 9520);
    assert.equal(d.verordnung.hausbesuch, true);
  }
});

test('Fall 07, 20 (T04): Datei, Zuzahlungsroute, offene Posten, Korrektur und Anzeige im Browser liefern denselben Cent', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2027-02-14T09:00:00Z') });
  const d = datei();
  const g = buildDtaFile({ absender: { ik: '260123451', name: 'Testpraxis' }, empfaenger: { ik: '660987651', name: 'DAS' },
    rechnung: { sammelRechnungsnummer: 'T04', einzelRechnungsnummer: '0', datum: new Date('2027-02-14T09:00:00Z'), datennummer: 1, rechnungsart: '1' },
    prescriptions: [{ ...d, patient: { ...d.patient, belegnummer: 'T04' } }], kind: 'test', vkz: '01', transfernummer: 1 });
  const ges = String(g.content).split("'").map((s) => s.trim()).find((s) => s.startsWith('GES+00'));
  assert.match(String(ges), /^GES\+00\+706,00\+801,20\+95,20/);

  const server = betraegeDerKassendatei({ rx: rx(), sector: 'logopaedie', heute: '2027-02-14' });
  assert.deepEqual(server.datei, { brutto: 801.2, zuzahlung: 95.2 });
  const zeile = { id: 'x', positionBekannt: true, fachbereich: 'logo', brutto: 0, zuzahlung: 0, soll: 0 };
  await serverBetraegeUebernehmen([zeile], async () => ({ ...server, hinweise: [] }));
  assert.deepEqual([zeile.brutto, zeile.zuzahlung, zeile.soll], [801.2, 95.2, 706]);
  // Geldzeile: ohne Serverwert kein Betrag (die Browser-Rechnung kennt die 39901 nicht), mit ihm derselbe Cent.
  const position = { price: 57.06 };
  assert.equal(ermittleGeldstand({ rx: rx(), erbracht: 10, zahler: 'gkv', position }).unbekannt, true);
  // Terminfenster: die zweite Zuzahlungszeile bietet keinen Browser-Betrag zum Kassieren an, der Storno bleibt nach dem Kassieren.
  assert.equal(ermittleGeldstand({ rx: rx(), erbracht: 10, zahler: 'gkv', position }).nurServer, true);
  assert.match((await import('node:fs')).readFileSync(new URL('../../../dashboard.js', import.meta.url), 'utf8'), /const betrag = podoRx \|\| nurAusstellungFrei \|\| gerechnet\.nurServer /);
  // S2b: auch ohne Hausbesuch gilt bei Logo nur der Serverwert (Alter, 18. Geburtstag); andere Bereiche rechnen weiter selbst.
  assert.equal(ermittleGeldstand({ rx: rx({ hausbesuch: false }), erbracht: 10, zahler: 'gkv', position }).unbekannt, true);
  assert.equal(ermittleGeldstand({ rx: rx({ therapie_bereich: 'ergo' }), erbracht: 10, zahler: 'gkv', position }).unbekannt, false);
  const mitSoll = ermittleGeldstand({ rx: rx(), erbracht: 10, zahler: 'gkv', position, soll: { soll: 95.2, forderung: 95.2, brutto: 801.2 } });
  assert.deepEqual([mitSoll.gesamt, mitSoll.brutto], [95.2, 801.2]);

  const leer = () => { const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: [], error: null }) }); for (const m of ['select', 'eq', 'in', 'is', 'order', 'range']) q[m] = () => q; return q; };
  const soll = (await ermittleZuzahlungSollStapel({ supabase: /** @type {any} */ ({ from: leer }), rxs: [rx()], tenantId: 't', sector: 'logopaedie', heute: '2027-02-14' })).get(rx().id);
  assert.equal(soll?.soll, 95.2);
  assert.equal(soll?.totals.brutto, 801.2);
  assert.equal(soll?.zeilen.filter((z) => z.session.art === 'hausbesuch' && z.label.startsWith('Hausbesuch')).length, 10);

  assert.equal(betragFuerEinheiten({ rx: rx(), lead: LEAD, sector: 'logopaedie', einheiten: 10, heute: '2027-02-14' }).betrag, 95.2);
  // 3 Einheiten: 3 × 5,71 + 3 × 2,31 + 15,00 = 39,06 €
  assert.equal(betragFuerEinheiten({ rx: rx(), lead: LEAD, sector: 'logopaedie', einheiten: 3, heute: '2027-02-14' }).betrag, 39.06);
});

test('Fall 08: ohne Kreuz auf der Verordnung oder ohne Hausbesuch am Termin keine 39901', () => {
  for (const extra of [{ hausbesuch: false }, { hausbesuch: false, hausbesuch_ort: null }, { prescription_sessions: termine(T04_TAGE, { bookings: { hausbesuch: false } }) },
    { prescription_sessions: termine(T04_TAGE, { bookings: null }) }]) {
    const d = datei(extra);
    assert.equal(hb(d).length, 0, JSON.stringify(Object.keys(extra)));
    assert.equal(d.sessions.length, 10);
  }
});

test('Fall 08: Telemedizin bekommt nie eine 39901 und hält vor der Kassendatei an', () => {
  for (const code of ['33122', 'X3122', 'X3240']) {
    assert.deepEqual(physioLeistungszeilen(rx({ heilmittel_position: code }), termine(['2027-01-11']), 'logo').map((z) => z.art), ['vorrangig'], code);
  }
  assert.throws(() => datei({ heilmittel_position: '33122' }), { status: 422, code: 'TELEMEDIZIN_NICHT_ABRECHENBAR' });
});

test('Fall 09 (E66): der Ort ändert in der Logopädie nichts, auch ohne ihn die eigene 39901 und nie eine Physio-Nummer', () => {
  for (const hausbesuch_ort of [null, '', 'krankenhaus', 'constructor']) {
    assert.deepEqual(datei({ hausbesuch_ort }).sessions, datei().sessions, String(hausbesuch_ort));
  }
});

test('Fall 10 a: zwei Termine mit Hausbesuch am selben Berliner Tag halten an; mit entferntem Kreuz eine 39901', () => {
  const zwei = (/** @type {boolean} */ zweiter) => [...termine(['2027-01-11']), { ...termine(['2027-01-11'])[0], id: 's9', session_number: 2, done_at: '2027-01-11T15:00:00Z', bookings: { hausbesuch: zweiter } }];
  const st3 = { diagnosegruppe: 'ST3', icd10: 'R49.1' };
  assert.throws(() => datei({ ...st3, prescription_sessions: zwei(true) }), { status: 422, code: 'HAUSBESUCH_DOPPELT_AM_TAG', message: /11\.01\.2027.*eine Anfahrt.*entfernen.*zwei.*Krankenkasse klären/ });
  assert.equal(hb(datei({ ...st3, prescription_sessions: zwei(false) })).length, 1);
  // Doppelbehandlung ist ein Einsatz: ein Termin, Anzahl 2, eine Pauschale.
  const doppelt = datei({ doppelbehandlung: true, prescription_sessions: termine(['2027-01-11']) });
  assert.deepEqual(doppelt.sessions.map((/** @type {any} */ s) => [s.positionsnummer, s.anzahl]), [['33102', 2], ['39901', 1]]);
});

test('Fall 10: geplante Termine (Zuzahlungskorrektur) zählen je Tag eine Pauschale und halten nicht an', () => {
  const geplant = { id: 'g', session_number: 2, status: 'planned', heilmittel_index: 0, bookings: { hausbesuch: true, start_time: '2027-01-11T15:00:00Z', status: 'confirmed' } };
  // 2 × 5,71 + 1 × 2,31 + 15,00 = 28,73 €
  assert.equal(betragFuerEinheiten({ rx: rx({ prescription_sessions: [...termine(['2027-01-11']), geplant] }), lead: LEAD, sector: 'logopaedie', einheiten: 2, heute: '2027-01-11' }).betrag, 28.73);
});

test('Fall 10 a: zwei Logo-Verordnungen mit Hausbesuch am selben Tag halten beide an, Ergo zählt für sich', async () => {
  const andere = (/** @type {any} */ extra) => ({ ...rx({ id: 'bbbbbbbb-0000-0000-0000-000000000000', prescription_sessions: termine(['2027-01-11']) }), ...extra });
  const db = (/** @type {any[]} */ zeilen) => ({ from: () => { let ab = 0; const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: zeilen.slice(ab), error: null }), range: (/** @type {number} */ von) => { ab = von; return q; } }); for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q; return q; } });
  const pruefe = (/** @type {any} */ extra) => hausbesuchKonflikteErgo(db([rx(), andere(extra)]), { rxRows: [rx()], tenantId: 't', sektor: 'logopaedie' });
  const k = (await pruefe({})).get(rx().id);
  assert.equal(k?.code, 'HAUSBESUCH_DOPPELT_AM_TAG');
  assert.match(String(k?.message), /11\.01\.2027.*Logopädie-Verordnung.*eine Anfahrt.*entfernen/);
  assert.doesNotMatch(String(k?.message), /nur einer je Tag/);
  assert.equal((await pruefe({ therapie_bereich: 'ergo' })).size, 0);
  assert.equal((await pruefe({ rezeptart: 'privat' })).size, 0);
  assert.equal((await pruefe({ prescription_sessions: termine(['2027-01-12']) })).size, 0);
});

test('Fall 10 b: Gruppe als Hausbesuch erzeugt keine 39901, sondern warnt; ohne Gruppentermin hält die Datei an', () => {
  const gruppe = { diagnosegruppe: 'ST1', icd10: 'R49.0', heilmittel_position: '33222', prescription_sessions: termine(['2027-01-11']) };
  assert.deepEqual(physioLeistungszeilen(rx(gruppe), termine(['2027-01-11']), 'logo').map((z) => z.code), ['33222']);
  assert.throws(() => datei(gruppe), { status: 422, code: 'LOGO_GRUPPE_OHNE_TERMIN' });
  assert.match(logoHinweise(rx(gruppe)).join(' '), /Gruppentherapie als Hausbesuch.*39901/);
  assert.deepEqual(logoHinweise(rx()), []);
});

test('Fall 11: Einrichtung ohne Kreuz — 17 Jahre, 19 Jahre mit und ohne Schule: keine 39901, Hinweis auf das Kreuz', () => {
  // Ein Feld für den Schulbesuch gibt es nicht; beide 19-Jährigen sehen für das Programm gleich aus.
  for (const geburtsdatum of ['2009-06-01', '2007-06-01']) {
    const extra = { hausbesuch: false, hausbesuch_ort: null };
    assert.equal(hb(datei(extra, { ...LEAD, geburtsdatum })).length, 0, geburtsdatum);
    assert.match(logoHinweise(rx(extra)).join(' '), /nicht angekreuzt.*Kreuz der Arztpraxis.*Kita oder Schule/);
  }
});

test('Fall 16: Therapiebericht angekreuzt: keine 33302 (kein Fertigstellungstag gespeichert), aber sichtbarer Hinweis; Beträge wie ohne Kreuz', () => {
  const mit = datei({ bericht_angefordert: true, bericht_status: 'erledigt' });
  assert.ok(!positionen(mit).includes('33302'));
  assert.equal(mit.verordnung.therapieberichtAngefordert, true);
  assert.deepEqual(mit.sessions, datei().sessions);
  assert.match(logoHinweise(rx({ bericht_angefordert: true })).join(' '), /^Therapiebericht angekreuzt, bitte gesondert klären/);
  assert.doesNotMatch(logoHinweise(rx()).join(' '), /Therapiebericht/);
});

test('Fall 03, 17: Telemedizin und 33303 sind mit Grund gesperrt, nie still 0 €; 33302 bleibt auflösbar', () => {
  for (const code of ['X3122', '33123', 'X3244']) {
    assert.throws(() => resolvePreis({ bereich: 'logo', code, datum: '2027-01-11' }), { status: 422, code: 'TELEMEDIZIN_NICHT_ABRECHENBAR', message: /Telemedizin/ });
  }
  for (const code of ['X3303', '33303']) {
    assert.throws(() => resolvePreis({ bereich: 'logo', code, datum: '2027-01-11', abrechnung: true }), { status: 422, code: 'BERICHT_33303_GESPERRT' });
  }
  assert.equal(resolvePreis({ bereich: 'logo', code: '33302', datum: '2027-01-11' }).preis_eur, 6.72);
  assert.throws(() => datei({ heilmittel_position: '33303', hausbesuch: false }), { code: 'BERICHT_33303_GESPERRT' });
});

test('S11-Zusatzprüfung: eine Privatleistung mit Kassennummer 33103 kommt nie in Kassendatei oder gesetzliche Zuzahlung', async () => {
  for (const rezeptart of ['privat', 'selbstzahler', 'bg']) {
    const privat = { rezeptart, heilmittel_position: '33103' };
    assert.throws(() => datei(privat), { status: 422, code: 'NICHT_GKV_ABRECHENBAR' }, rezeptart);
    const leer = () => { const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: [], error: null }) }); for (const m of ['select', 'eq', 'in', 'is', 'order', 'range']) q[m] = () => q; return q; };
    const soll = (await ermittleZuzahlungSollStapel({ supabase: /** @type {any} */ ({ from: leer }), rxs: [rx(privat)], tenantId: 't', sector: 'logopaedie', heute: '2027-02-14' })).get(rx().id);
    assert.deepEqual([soll?.quelle, soll?.soll, soll?.forderung], ['keine_gesetzliche', 0, 0], rezeptart);
  }
  // Kassenverordnung, am Termin hängt eine Privatleistung mit Nummer 33104: abgerechnet wird nur die verordnete Position.
  const bookings = { hausbesuch: false, service_id: 'sv', services: { id: 'sv', gkv_position_nr: '33104', kostentraeger_typ: 'privat', price: '200' } };
  assert.deepEqual(positionen(datei({ prescription_sessions: termine(['2027-01-11'], { bookings }) })), ['33102']);
});

test('Fall 35, 36: Ergo und Physio unverändert — zwei Termine am Tag halten dort nicht an, Ergo setzt eine Pauschale, Physio je Termin', () => {
  const zwei = [...termine(['2027-01-11']), { ...termine(['2027-01-11'])[0], id: 's9', session_number: 2, done_at: '2027-01-11T15:00:00Z' }];
  const codes = (/** @type {string} */ bereich, /** @type {string} */ code) => physioLeistungszeilen(rx({ heilmittel_position: code }), zwei, bereich).filter((z) => z.art === 'hausbesuch').map((z) => z.code);
  assert.deepEqual(codes('ergo', 'X4102'), ['X9953']);
  assert.deepEqual(codes('physio', 'X0501'), ['X9951', 'X9951']);
});

test('E66: Diagnostik, Bericht und Hausbesuch als verordnetes Heilmittel halten an, statt je Termin abgerechnet zu werden', () => {
  for (const code of ['33010', 'X3010', 'x3011', '33302', 'X9901', ' 39901 ']) {
    assert.throws(() => datei({ heilmittel_position: code, hausbesuch: false }), { status: 422, code: 'LOGO_KEIN_HEILMITTEL', message: /als Heilmittel/ }, code);
  }
  const zeile = (/** @type {string} */ code) => ({ hausbesuch: false, anzahl_einheiten: 10, prescription_sessions: termine(['2027-01-11']), heilmittel_items: [{ code: '33102', einheiten: 9 }, { code, einheiten: 1 }] });
  assert.throws(() => datei(zeile('33010')), { status: 422, code: 'LOGO_KEIN_HEILMITTEL' });
  assert.doesNotThrow(() => datei(zeile('33103')));
});

// E67.4 (Gemini B1/B2): Was die Kasse nicht bezahlt oder storniert ist, löst keinen Hausbesuch-Halt aus. Nur Logopädie.
const doppelterTag = (/** @type {string} */ tag) => [...termine([tag]), { ...termine([tag])[0], id: 's9', session_number: 2, done_at: `${tag}T15:00:00Z` }];
const st3 = { diagnosegruppe: 'ST3', icd10: 'R49.1' };

// Verordnet 12, zulässig 10: der elfte Termin ist Übermenge.
const elfTermine = (/** @type {string} */ tag) => [...termine(T04_TAGE), { ...termine([tag])[0], id: 's10', session_number: 11, done_at: `${tag}T15:00:00Z` }];

test('E67.4: zweiter Termin am Tag über der zulässigen Menge oder nach Ablauf hält nicht an', () => {
  const ueber = datei({ ...st3, anzahl_einheiten: 12, prescription_sessions: elfTermine('2027-02-11') });
  assert.deepEqual([ueber.sessions.length, hb(ueber).length], [20, 10]);
  // Beide nach Ablauf, ein früherer Termin gilt.
  const spaet = datei({ ...st3, prescription_sessions: [...termine(['2027-01-11']), ...doppelterTag('2028-06-05').map((s, i) => ({ ...s, id: `n${i}` }))] });
  assert.deepEqual(positionen(spaet), ['33102', '39901']);
  // Zählen beide, hält es weiter an.
  assert.throws(() => datei({ ...st3, prescription_sessions: doppelterTag('2027-01-11') }), { code: 'HAUSBESUCH_DOPPELT_AM_TAG' });
});

test('E67.4: über zwei Verordnungen zählen nur abrechenbare Termine nicht stornierter Verordnungen', async () => {
  const andere = (/** @type {any} */ extra) => ({ ...rx({ id: 'bbbbbbbb-0000-0000-0000-000000000000', prescription_sessions: termine(['2027-01-11']) }), ...extra });
  const db = (/** @type {any[]} */ zeilen) => ({ from: () => { let ab = 0; const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: zeilen.slice(ab), error: null }), range: (/** @type {number} */ von) => { ab = von; return q; } }); for (const m of ['select', 'eq', 'in', 'order']) q[m] = () => q; return q; } });
  const anzahl = async (/** @type {any} */ eigene, /** @type {any} */ extra) => (await hausbesuchKonflikteErgo(db([eigene, andere(extra)]), { rxRows: [eigene], tenantId: 't', sektor: 'logopaedie' })).size;
  assert.equal(await anzahl(rx(), {}), 1);
  assert.equal(await anzahl(rx(), { status: 'cancelled' }), 0, 'storniert');
  assert.equal(await anzahl(rx(), { status: 'parsed' }), 1, 'Entwurf zählt');
  // Nach Ablauf der anderen Verordnung (ausgestellt 2025).
  assert.equal(await anzahl(rx(), { ausstellungsdatum: '2025-01-06' }), 0, 'abgelaufen');
  // Die eigene Übermenge zählt ebenso wenig: der Konflikttag liegt nur am elften Termin.
  const eigene = rx({ ...st3, anzahl_einheiten: 12, prescription_sessions: elfTermine('2027-02-15') });
  assert.equal(await anzahl(eigene, { prescription_sessions: termine(['2027-02-15']) }), 0, 'eigene Übermenge');
  // Ein Datenfehler der anderen Verordnung sperrt nicht die ganze Abrechnung mit fremder Meldung: dann zählen alle Termine.
  assert.equal(await anzahl(rx(), { ...st3, anzahl_einheiten: 1, prescription_sessions: termine(['2027-01-11', '2027-01-14']) }), 1, 'mehr erbracht als verordnet');
});

test('E67.4: Ergo bleibt unverändert, auch mit stornierter Verordnung', async () => {
  const ergo = { therapie_bereich: 'ergo', diagnosegruppe: 'SB1', heilmittel_position: '54102', heilmittel: 'Ergotherapie' };
  const a = rx({ ...ergo, prescription_sessions: termine(['2027-01-11']) });
  const b = { ...a, id: 'bbbbbbbb-0000-0000-0000-000000000000', status: 'cancelled' };
  let auswahl = '';
  const db = { from: () => { const q = /** @type {any} */ ({ then: (/** @type {any} */ ok) => ok({ data: [a, b], error: null }), select: (/** @type {string} */ s) => { auswahl = s; return q; }, range: (/** @type {number} */ von) => (von ? { then: (/** @type {any} */ ok) => ok({ data: [], error: null }) } : q) }); for (const m of ['eq', 'in', 'order']) q[m] = () => q; return q; } };
  assert.equal((await hausbesuchKonflikteErgo(db, { rxRows: [a], tenantId: 't', sektor: 'ergotherapie' })).size, 1);
  assert.equal(auswahl, 'id, patient_id, therapie_bereich, rezeptart, hausbesuch, prescription_sessions (status, done_at, bookings:booking_id (hausbesuch))');
});
