// Ergotherapie E8a im Browser: Akte, Abrechnung, Termin, Überblick und Folgeverordnung nennen nach einer zu langen Pause
// dieselben Termine wie die Kassendatei. Beträge und Datei: api-backend/billing/api/ergo-pausen-e8a.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erbrachteTermine, ergoSperre, planbareSitzungen, terminZielToplam, zaehlerMenge } from './sitzung-abgleich.js';
import { beginnFrist, fristHinweise } from './verordnung-gueltigkeit.js';
import { checkPrescriptionCompliance, istHarterRiegel } from './abrechnung-freigabe.js';
import { doppelteErgoSaetze, nichtAbrechenbarSaetze, verordnungsfallSaetze } from './verordnung-klaerung.js';
import { serverBetraegeUebernehmen } from './abrechnung-auswahl.js';
import { umsatzRetterAufbereiten } from './ueberblick-listen.js';
import { pruefeFrequenz } from './frequenz-pruefung.js';
import { ladeFolgeTermin, ladeFolgeTermine } from './verordnung-fristen-laden.js';
import { pruefeVerordnung, voAusGespeicherterVerordnung } from './verordnung-pruefung.js';
import { regelnFuerBereich } from './verordnung-regeln.js';
import { euroZustand, kassierbarerBetrag } from './rezeptinfo-geld.js';
import { TERMIN_AKTIONEN, setzeAktionsSichtbarkeit } from './termin-panel.js';

const VIER = ['2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26'];
/** Zehn verordnet, erbracht an `tage`, der Rest geplant. @param {string[]} tage @param {any} [mehr] */
const vo = (tage, mehr = {}) => ({
  id: 'rx', patient_id: 'p', therapie_bereich: 'ergo', status: 'in_therapy', rezeptart: 'kassen', is_blanko: false, hinweise: null, entlassmanagement: false, entlassungsdatum: null,
  ausstellungsdatum: '2026-10-02', behandlungsbeginn: tage[0] || null, anzahl_einheiten: 10, diagnosegruppe: 'EN2', icd10: 'G35.0', heilmittel_items: null, doppelbehandlung: false,
  prescription_sessions: Array.from({ length: 10 }, (_, i) => ({ id: `s${i}`, session_number: i + 1, status: tage[i] ? 'done' : 'planned', done_at: tage[i] ? `${tage[i]}T09:00:00Z` : null, bookings: null })),
  ...mehr,
});
const akte = (/** @type {any} */ rx, /** @type {string} */ heute) => fristHinweise(rx, new Date(`${heute}T08:00:00Z`)).map((h) => `${h.level}: ${h.msg}`);

test('Pause nach dem 4. von 10 Terminen: vier zählen, nichts mehr planbar', () => {
  const rx = vo([...VIER, '2026-11-10', '2026-11-17']);
  assert.deepEqual([erbrachteTermine(rx), terminZielToplam(rx), zaehlerMenge(rx), ergoSperre(rx)?.gesperrt.length], [4, 4, 4, 2]);
  assert.equal(planbareSitzungen(rx, rx.prescription_sessions).filter((/** @type {any} */ s) => s.status === 'planned').length, 0);
  for (const [name, frei] of /** @type {[string, any][]} */ ([['14 Tage', vo([...VIER, '2026-11-09'])], ['Blanko 40 Tage', vo([...VIER, '2026-12-05'], { is_blanko: true })],
    ['privat', vo([...VIER, '2026-11-10'], { rezeptart: 'privat' })], ['Physio', vo([...VIER, '2026-11-10'], { therapie_bereich: 'physio' })],
    ['Grund', vo([...VIER, '2026-11-10'], { unterbrechungen: [{ von: '2026-10-26', bis: '2026-11-10', grund: 'K' }] })]])) {
    assert.deepEqual([ergoSperre(frei), erbrachteTermine(frei), terminZielToplam(frei)], [null, 5, 10], name);
  }
});

test('Akte: verfallener Rest, laufende Pause, Entlassfrist, abgelaufener Beginn; keine 90 Tage', () => {
  assert.match(akte(vo([...VIER, '2026-11-10']), '2026-11-11').join(), /^danger: 15 Tage Pause vom 26\.10\.2026 bis 10\.11\.2026.*neue Verordnung anfordern\.$/);
  assert.deepEqual(akte(vo(VIER), '2026-11-09'), []);
  assert.match(akte(vo(VIER), '2026-11-10').join(), /^warning: Letzter Termin am 26\.10\.2026, seitdem 15 Tage/);
  // Blanko: keine Pausenregel, aber nach 16 Wochen (Ausstellung 02.10.2026) ist Schluss.
  assert.deepEqual(akte(vo(VIER, { is_blanko: true }), '2027-01-22'), []);
  assert.match(akte(vo(VIER, { is_blanko: true }), '2027-01-23').join(), /^danger: Die Blankoverordnung galt 16 Wochen, bis zum 22\.01\.2027\..*Behandlung beenden/);
  const entlassen = { entlassmanagement: true, entlassungsdatum: '2026-10-01' };
  assert.match(akte(vo(['2026-10-05'], entlassen), '2026-10-13').join(), /^warning: Entlassmanagement: Letzter Termin spätestens am 13\.10\.2026 \(12 Tage/);
  assert.match(akte(vo(['2026-10-05'], entlassen), '2026-10-14').join(), /^danger: Entlassmanagement: .*hier bis 13\.10\.2026\. Termine ab dem 14\.10\.2026 zählen nicht mehr/);
  assert.match(akte(vo(['2026-10-09'], entlassen), '2026-10-10').join(), /^danger: .*erste Termin muss spätestens am 7\. Tag .*08\.10\.2026.*nicht mehr gültig/);
  // Laufende Pause: bis 70 Tage fehlt nur der Grund, danach ist der Rest verfallen.
  assert.match(akte(vo(VIER), '2027-01-04').join(), /^warning: .*seitdem 70 Tage Pause/);
  assert.match(akte(vo(VIER), '2027-01-05').join(), /^danger: .*höchstens 70 Tage/);
  assert.match(akte(vo([]), '2026-11-02').join(), /^danger: Behandlungsbeginn-Frist abgelaufen .*Folgeverordnung.*höchstens 28 Tage/);
  const blanko = akte(vo([], { is_blanko: true }), '2026-11-02').join();
  assert.match(blanko, /Behandlungsbeginn-Frist abgelaufen/);
  assert.doesNotMatch(blanko, /Folgeverordnung/, 'Blanko kennt den Ausweg nicht (§ 125a-Vertrag § 2 Abs. 7)');
  assert.match(akte(vo(VIER, { therapie_bereich: 'physio' }), '2027-01-20').join(), /Therapie-Frist abgelaufen/);
});

test('Beginn: 28 Tage, dringlich 14, nach Entlassung 7; Ausstellungstag ist Tag 0', () => {
  const urteil = (/** @type {string} */ beginn, /** @type {any} */ mehr = {}, folge = '') => pruefeVerordnung(/** @type {any} */ ({
    ...voAusGespeicherterVerordnung(/** @type {any} */ ({ ...vo([beginn], { ausstellungsdatum: '2026-10-01', ...mehr }), folge_letzter_termin: folge })) }),
  regelnFuerBereich('ergotherapie'), { heute: '2026-11-20' }).befunde.filter((/** @type {any} */ b) => b.code === 'FRIST_VERSAEUMT').map((/** @type {any} */ b) => b.text);
  assert.deepEqual(urteil('2026-10-29'), []);
  assert.match(urteil('2026-10-30')[0], /höchstens 28 Tage/);
  assert.deepEqual(urteil('2026-10-15', { is_dringend: true }), []);
  assert.equal(urteil('2026-10-16', { is_dringend: true }).length, 1);
  const entlassen = { entlassmanagement: true, entlassungsdatum: '2026-10-01' };
  assert.deepEqual(urteil('2026-10-08', entlassen), []);
  assert.equal(urteil('2026-10-09', entlassen).length, 1);
  assert.equal(beginnFrist({ therapie_bereich: 'ergo', ausstellungsdatum: '2026-10-01', ...entlassen }).tage, 7);
  // Folgeverordnung: letzter Termin der vorherigen am 02.10. → Beginn bis 30.10. in Ordnung. Nach einer Entlassung hilft das nicht.
  assert.deepEqual(urteil('2026-10-30', {}, '2026-10-02'), []);
  assert.equal(urteil('2026-10-31', {}, '2026-10-02').length, 1);
  assert.equal(urteil('2026-10-09', entlassen, '2026-10-02').length, 1);
  // Blanko: Der Ausweg gilt nicht, und die Meldung nennt ihn auch nicht.
  const blanko = urteil('2026-10-30', { is_blanko: true }, '2026-10-02');
  assert.equal(blanko.length, 1);
  assert.doesNotMatch(blanko[0], /Folgeverordnung|28 Tage nach dem letzten|abgesprochen|Absprache/);
});

/** Kette wie supabase-js, liefert immer dieselben Zeilen. @param {any[]} data @param {string[]} log */
const quelle = (data, log, error = null) => ({ from: (/** @type {string} */ t) => { log.push(t); const k = new Proxy({}, { get: (_, n) => (n === 'then' ? (/** @type {any} */ f) => Promise.resolve({ data, error }).then(f) : () => k) }); return k; } });

test('Folgeverordnung laden: nur bei spätem Beginn, nur Ergotherapie, Fehler lässt die Meldung stehen', async () => {
  const alt = vo(['2026-10-01', '2026-10-05'], { id: 'alt', ausstellungsdatum: '2026-08-01', icd10: 'G35.1' }), log = /** @type {string[]} */ ([]);
  const neu = vo(['2026-11-02']);
  assert.equal(await ladeFolgeTermin(quelle([alt, neu], log), neu), '2026-10-05');
  assert.equal(await ladeFolgeTermin(quelle([{ ...alt, patient_id: 'fremd' }], log), neu), '');
  for (const mehr of [{ is_blanko: true }, { rezeptart: 'privat' }, { rezeptart: 'bg' }, { status: 'cancelled' }, { status: 'parsed' }]) {
    assert.equal(await ladeFolgeTermin(quelle([{ ...alt, ...mehr }], log), neu), '', `vorherige ${JSON.stringify(mehr)}`);
  }
  const davor = log.length;
  assert.equal((await ladeFolgeTermine(quelle([alt], log), [{ ...neu, is_blanko: true }, { ...neu, rezeptart: 'privat' }])).size, 0);
  assert.equal((await ladeFolgeTermine(quelle([alt], log), [vo(['2026-10-12']), vo([]), { ...neu, therapie_bereich: 'physio' }])).size, 0);
  assert.equal(log.length, davor, 'keine unnötige Abfrage');
  const warn = console.warn; console.warn = () => {};
  try { assert.equal(await ladeFolgeTermin(quelle([], log, /** @type {any} */ ({ message: 'weg' })), neu), ''); } finally { console.warn = warn; }
});

test('Abrechnung: Teilabrechnung läuft, nur ohne gültigen Termin hält sie an', () => {
  const teil = checkPrescriptionCompliance(/** @type {any} */ (vo([...VIER, '2026-11-10'])), null);
  assert.deepEqual([istHarterRiegel(teil), teil.ergoNichts, teil.has14DayGap], [false, false, false]);
  assert.match(teil.ergoSperrText, /15 Tage Pause/);
  const nichts = checkPrescriptionCompliance(/** @type {any} */ (vo(['2026-10-20'], { entlassmanagement: true, entlassungsdatum: '2026-10-01' })), null);
  assert.deepEqual([istHarterRiegel(nichts), nichts.ergoNichts], [true, true]);
});

test('Abrechnung: Der Satz vom Server ersetzt den Satz des Browsers, statt ihn zu verdoppeln', async () => {
  const { ergoSperrText } = checkPrescriptionCompliance(/** @type {any} */ (vo([...VIER, '2026-11-10'])), null);
  const nicht = [{ done_at: '2026-11-10T09:00:00Z', einheiten: 1, grund: 'pause', sperre: ergoSperre(vo([...VIER, '2026-11-10']))?.sperre }];
  const zeile = /** @type {any} */ ({ id: 'rx', fachbereich: 'ergo', positionBekannt: true, brutto: 0, zuzahlung: 0, soll: 0, hinweise: [{ art: 'warn', text: ergoSperrText }] });
  await serverBetraegeUebernehmen([zeile], async () => ({ datei: { brutto: 237.08, zuzahlung: 33.72 }, nicht_abrechenbar: nicht }));
  assert.equal(zeile.hinweise.length, 1);
  assert.match(zeile.hinweise[0].text, /^1 erbrachte Einheit .*weil die Pause davor zu lang war: 10\.11\.2026\. 15 Tage Pause/);
  assert.equal(nichtAbrechenbarSaetze(null).length, 0);
});

test('Zweite Verordnung: Warnung bei gleicher endstelliger Diagnose und Diagnosegruppe, solange die erste läuft', () => {
  const neu = vo([], { id: 'neu', ausstellungsdatum: '2026-11-02' }), heute = '2026-11-03';
  const satz = (/** @type {any} */ mehr) => doppelteErgoSaetze(neu, [vo(VIER, { id: 'alt', ...mehr })], heute);
  assert.match(satz({})[0], /derselben Diagnose und der Diagnosegruppe EN2 \(ausgestellt am 02\.10\.2026\).*zuerst alle Termine der älteren.*höchstens 28 Tage/);
  for (const [name, mehr] of /** @type {[string, any][]} */ ([['endstellig anders', { icd10: 'G35.1' }], ['andere Gruppe', { diagnosegruppe: 'EN1' }], ['abgeschlossen', { status: 'completed' }],
    ['Entwurf', { status: 'parsed' }], ['storniert', { status: 'cancelled' }], ['privat', { rezeptart: 'privat' }], ['Entlassfrist vorbei', { entlassmanagement: true, entlassungsdatum: '2026-10-01' }], ['dieselbe', { id: 'neu' }]])) assert.deepEqual(satz(mehr), [], name);
  for (const [a, b] of [[{ ...neu, is_blanko: true }, {}], [neu, { is_blanko: true }]]) {
    const text = doppelteErgoSaetze(a, [vo(VIER, { id: 'alt', ...b })], heute)[0];
    assert.match(text, /Blankoverordnung.*eigene Frist/);
    assert.doesNotMatch(text, /28 Tage/);
  }
  assert.deepEqual(doppelteErgoSaetze(neu, [vo([...VIER, '2026-11-10'])], heute), [], 'nach der Pause verfallen, läuft nicht mehr');
});

test('Verordnungsfall: Auskunft ab der zweiten Verordnung, ohne Arzt kein Raten, privat nichts', () => {
  const neu = vo([], { id: 'neu', ausstellungsdatum: '2026-11-02', arzt_id: 'a' }), alt = (/** @type {any} */ mehr = {}) => vo([], { id: 'alt', arzt_id: 'a', ...mehr });
  assert.deepEqual(verordnungsfallSaetze(neu, [alt()]), ['2. Verordnung derselben Ärztin oder desselben Arztes im laufenden Verordnungsfall, die erste ist vom 02.10.2026.']);
  assert.match(verordnungsfallSaetze(neu, [alt({ arzt_id: null })])[0], /^Eine weitere Verordnung passt .*zählt aber nicht mit: Es fehlt der Arzt/);
  assert.deepEqual(verordnungsfallSaetze(neu, []), []);
  for (const status of ['parsed', 'cancelled']) assert.deepEqual(verordnungsfallSaetze(neu, [alt({ status })]), [], status);
  assert.deepEqual(verordnungsfallSaetze({ ...neu, rezeptart: 'privat' }, [alt()]), []);
});

test('Termin anlegen: 14 Tage frei, 15 fragen nach, Blanko nicht, letzter Tag im alten Programm zählt', async () => {
  const frage = (/** @type {string} */ tag, /** @type {any} */ mehr = {}, /** @type {string | null} */ vorher = '2026-10-26') => pruefeFrequenz(/** @type {any} */ ({
    supabase: { from: () => ({ select: () => ({ eq: () => ({ not: async () => ({ data: vorher ? [{ id: 's1', session_number: 1, booking_id: 'b1', bookings: { start_time: `${vorher}T09:00:00Z`, status: 'confirmed' } }] : [] }) }) }) }) },
    rx: { ...vo([]), frequenz: '1x wöchentlich', ...mehr }, neuesDatum: `${tag}T09:00:00Z` }));
  const urteil = async (/** @type {any[]} */ ...a) => /** @type {any} */ (await /** @type {any} */ (frage)(...a)).befund?.urteil ?? null;
  assert.notEqual(await urteil('2026-11-09'), 'unterbrechung');
  assert.equal(await urteil('2026-11-10'), 'unterbrechung');
  assert.notEqual(await urteil('2026-12-05', { is_blanko: true }), 'unterbrechung');
  const hinweise = 'Aus Altsystem übernommen am 01.11.2026. Teilweise im Altsystem erbracht: 3 Einheit(en), zuletzt am 26.10.2026.';
  assert.equal(await urteil('2026-11-10', { hinweise }, null), 'unterbrechung');
  assert.notEqual(await urteil('2026-11-09', { hinweise }, null), 'unterbrechung');
  const entlassen = await frage('2026-10-14', { entlassmanagement: true, entlassungsdatum: '2026-10-01' }, null);
  assert.match(String(/** @type {any} */ (entlassen).meldung), /bis zum 12\. Tag nach der Entlassung, hier bis 13\.10\.2026/);
});

test('Überblick: verfallener Rest zuerst, am 14. Tag Vorwarnung, Blanko ohne Eintrag', () => {
  const eintrag = (/** @type {any} */ rx, /** @type {string} */ heute) => umsatzRetterAufbereiten([rx], [], rx.prescription_sessions.map((/** @type {any} */ s) => ({ ...s, prescription_id: rx.id })), heute)[0];
  assert.deepEqual([eintrag(vo([...VIER, '2026-11-10']), '2026-11-11').etikett, eintrag(vo([...VIER, '2026-11-10']), '2026-11-11').schwere], ['Rest verfallen', 'danger']);
  assert.equal(eintrag(vo(VIER), '2026-11-09').schwere, 'warning');
  assert.equal(eintrag(vo(VIER), '2026-11-10').schwere, 'danger');
  assert.notEqual(eintrag(vo(VIER), '2027-01-04').etikett, 'Rest verfallen');
  assert.match(eintrag(vo(VIER), '2027-01-05').hinweis, /^Pausen über 70 T\./);
  assert.notEqual(eintrag(vo(VIER, { is_blanko: true }), '2026-11-20')?.art, 'unterbrechung');
});

test('Folgetermin: offen, wenn der Aufrufer es erlaubt, sonst zu', () => {
  assert.ok(TERMIN_AKTIONEN.includes('bkActionFolgeBtn'));
  const knopf = /** @type {any} */ ({ hidden: true, dataset: {} }), vorher = globalThis.document;
  /** @type {any} */ (globalThis).document = { getElementById: (/** @type {string} */ id) => (id === 'bkActionFolgeBtn' ? knopf : null) };
  try {
    setzeAktionsSichtbarkeit(true, true); assert.equal(knopf.hidden, false);
    setzeAktionsSichtbarkeit(true, false); assert.equal(knopf.hidden, true);
  } finally { /** @type {any} */ (globalThis).document = vorher; }
});

test('Bezahlt-Knopf der Akte: Ergotherapie nimmt den Betrag vom Server, andere den gespeicherten', async () => {
  const fetchVorher = globalThis.fetch, sb = { auth: { getSession: async () => ({ data: { session: null } }) } };
  const betrag = async (/** @type {any} */ antwort, /** @type {any} */ rx = vo(VIER, { zuzahlung_eur: 69.3 })) => {
    const meldungen = /** @type {string[]} */ ([]);
    let gefragt = 0;
    globalThis.fetch = /** @type {any} */ (async () => { gefragt += 1; return new Response(JSON.stringify(antwort.body), { status: antwort.status ?? 200 }); });
    return { n: await kassierbarerBetrag({ sb, apiBase: '/api', rx, melde: (t) => meldungen.push(t) }), meldungen, gefragt };
  };
  try {
    assert.deepEqual(await betrag({ body: { forderung: 33.72 } }), { n: 33.72, meldungen: [], gefragt: 1 });
    assert.deepEqual(await betrag({ body: { forderung: 0, sperre_hinweis: 'Nicht mehr gültig.' } }), { n: null, meldungen: ['Nicht mehr gültig.'], gefragt: 1 });
    assert.deepEqual(await betrag({ status: 422, body: { error: 'Gesperrt.' } }), { n: null, meldungen: ['Gesperrt.'], gefragt: 1 });
    assert.equal((await betrag({ body: { forderung: 12, unbekannt: true } })).n, null);
    for (const therapie_bereich of ['physio', 'podo', 'stimme']) {
      assert.deepEqual(await betrag({ body: {} }, vo(VIER, { therapie_bereich, zuzahlung_eur: 69.3 })), { n: 69.3, meldungen: [], gefragt: 0 }, therapie_bereich);
    }
  } finally { globalThis.fetch = fetchVorher; }
  const stand = { zahler: 'gkv', gesamt: 0, gesamtSoll: 0, abzug: 0, sperreHinweis: 'Nicht mehr gültig.' };
  assert.equal(euroZustand(vo(['2026-10-09']), stand, null).titel, 'Nicht mehr gültig.');
});
