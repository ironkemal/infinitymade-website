// Ergotherapie, Teilabrechnung nach einer zu langen Pause (E8a): Kassendatei, Vorschau, Quittung, Mahnung und die Planung im
// Browser nennen dieselben Termine und denselben Betrag. Echte Router, echter Dateibau, HTTP nur synthetisch.
//
// Von Hand gerechnet (54102 ab 01.07.2026: 59,27 €, Zuzahlung 10 % = 5,927 → 5,93 € je Termin):
//   Zehn verordnet, nach dem 4. Termin 28 Tage Pause ohne Grund, zehn erbracht → vier abrechenbar, sechs nicht.
//   Brutto 4 × 59,27 = 237,08 €. Zuzahlung 4 × 5,93 = 23,72 €, dazu je Verordnungsblatt
//     10,00 € bei Beginn im Jahr 2026 → 33,72 €, netto 203,36 € (Datei in Version 21)
//     15,00 € bei Beginn ab 01.01.2027 → 38,72 €, netto 198,36 € (Datei in Version 22)
//   Volle Verordnung (Beginn 2026): Zuzahlung 10 × 5,93 + 10,00 = 69,30 €.
import { readFileSync } from 'node:fs';
import test, { after, mock } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';

process.env.SUPABASE_URL = 'http://ergo-e8a.synthetic.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-service-key';
const originalFetch = globalThis.fetch;
const ID = 'aaaaaaaa-0000-0000-0000-000000000001', IK = '108310400';
/** @type {{ rx: any, mahnungen: any[], belege: any[], zeile: any, sector?: string }} zeile: aus einer früheren Kassenabrechnung */
const lage = { rx: null, mahnungen: [], belege: [], zeile: null };
const PROFIL = { id: 'inhaber', role: 'owner', owner_id: null, is_active: true, plan_status: 'active', business_name: 'Ergotherapie Muster', sector: 'ergotherapie',
  street: 'Musterweg', house_number: '1', zip: '12345', city: 'Köln', phone: '0123', ik_number: '801234561', steuernummer: '11/222/33333',
  kassenabrechnung_extern: false, zuzahlung_kasse: 'praxura' };
const json = (/** @type {any} */ body) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
console.warn = () => {};   // fehlende Papierannahmestelle der erfundenen Kasse
globalThis.fetch = /** @type {any} */ (async (/** @type {any} */ input, /** @type {any} */ options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url), tabelle = url.pathname.split('/').at(-1);
  if (url.pathname === '/auth/v1/user') return json({ id: 'inhaber', aud: 'authenticated' });
  const einzeln = new Headers(options.headers).get('accept')?.includes('vnd.pgrst.object');
  const zeile = (/** @type {any} */ z) => json(einzeln ? z : Number(url.searchParams.get('offset')) ? [] : [z]);
  if (tabelle === 'profiles') return zeile({ ...PROFIL, sector: lage.sector ?? PROFIL.sector });
  if (tabelle === 'prescriptions') return zeile(lage.rx);
  if (tabelle === 'zuzahlung_beleg_buchen') { lage.belege.push(JSON.parse(options.body)); return json({ id: 'b1', beleg_nr: 1 }); }
  if (tabelle === 'abrechnung_zeile' && lage.zeile) return zeile(lage.zeile);
  if (tabelle === 'kostentraeger') return zeile({ ik: IK, name: 'Testkasse' });
  if (tabelle === 'mahnungen' && options.method === 'POST') { lage.mahnungen.push(JSON.parse(options.body)); return json({ id: 'm1', mahnung_nr: 1 }); }
  return json([]);
});
const { default: router, mapPrescriptionToDtaShape } = await import('./abrechnung.routes.js');
const { default: zuzahlungRouter } = await import('./zuzahlung.routes.js');
const { default: mahnRouter } = await import('./mahnwesen.routes.js');
const { buildDtaFile, calcAbrechnungsfallTotals } = await import('../dta/builder.js');
const { podoFixture } = await import('../dta/fixtures.js');
const { tagPlus } = await import('../../lib/ergo-gueltigkeit.js');
const { ergoSperre, erbrachteTermine, planbareSitzungen, terminZielToplam } = await import('../../../module/sitzung-abgleich.js');
const { zuzahlungFuerRezept } = await import('../../../module/zuzahlung-rechnen.js');
const app = express();
app.use(express.json(), router, zuzahlungRouter, mahnRouter);
const server = app.listen(0, '127.0.0.1');
server.keepAliveTimeout = 0;   // sonst schließt der Server unter Last eine Verbindung, die fetch gerade wiederverwendet (ECONNRESET)
await once(server, 'listening');
const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
after(async () => { globalThis.fetch = originalFetch; await new Promise(r => server.close(r)); });

/** @param {string} pfad @param {any} [body] */
async function ruf(pfad, body) {
  const res = await originalFetch(`http://127.0.0.1:${port}${pfad}`, { headers: { Authorization: 'Bearer synthetic', 'Content-Type': 'application/json' },
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  return { status: res.status, text: await res.text() };
}
/** Kalendertage ab `start` mit den genannten Abständen. @param {string} start @param {number[]} abstaende */
const tageAb = (start, abstaende) => abstaende.reduce((t, n) => [...t, tagPlus(/** @type {string} */ (t.at(-1)), n)], [start]);
const PAUSE_NACH_4 = [7, 7, 7, 28, 7, 7, 7, 7, 7];
/** Zehn Einheiten 54102; erbracht an `tage`, der Rest ist geplant. @param {string[]} tage @param {any} [extra] */
const verordnung = (tage, extra = {}) => ({
  id: ID, owner_id: 'inhaber', patient_id: 'p', therapie_bereich: 'ergo', heilmittel_position: 'X4102', heilmittel: 'Motorisch-funktionelle Behandlung: Einzelbehandlung',
  abrechnung_status: 'bereit', status: 'completed', entlassmanagement: false, entlassungsdatum: null, rezeptart: 'kassen', is_blanko: false, anzahl_einheiten: 10,
  ausstellungsdatum: tagPlus(tage[0], -3), zuzahlung_befreit: false, befreiungen: [], kostentraeger_ik: IK, krankenkasse_ik: IK, icd10: 'M54.5', diagnosegruppe: 'SB1',
  frequenz: '1x wöchentlich', leitsymptomatik: ['a'], hinweise: null, heilmittel_items: null, abrechnung_id: 'ab', zuzahlung_kassiert_am: null, zuzahlung_altsystem_eur: null,
  leads: { first_name: 'Mia', last_name: 'Muster', geburtsdatum: '1960-01-01', patientennummer: 7, versichertennummer: 'A123456780', versichertenstatus: '10000' },
  prescription_sessions: Array.from({ length: Math.max(10, tage.length) }, (_, i) => ({ id: `s${i}`, session_number: i + 1, heilmittel_index: 0, booking_id: null,
    status: tage[i] ? 'done' : 'planned', done_at: tage[i] ? `${tage[i]}T09:00:00Z` : null })),
  ...extra,
});
const datei = (/** @type {any} */ rx) => /** @type {any} */ (mapPrescriptionToDtaShape(structuredClone(rx), rx.leads, null, null, 'ergotherapie'));
const cent = (/** @type {number | string} */ n) => Math.round(Number(n) * 100);
/** Offener Betrag in Mahnliste und Mahnbrief (null = keine Mahnung). @param {any} rx @param {number} gespeichert */
async function mahnung(rx, gespeichert) {
  Object.assign(lage, { rx: { ...structuredClone(rx), zuzahlung_eur: gespeichert }, mahnungen: [] });
  const liste = await ruf('/mahnwesen/offene');
  assert.equal(liste.status, 200, liste.text);
  await ruf('/mahnwesen/create', { prescriptionId: ID, level: 1 });
  return { liste: JSON.parse(liste.text)[0]?.zuzahlung_eur ?? null, brief: lage.mahnungen[0]?.amount_eur ?? null };
}

for (const [version, start, datum, zuzahlung, netto] of /** @type {Array<[string, string, string, number, number]>} */ ([
  ['21', '2026-10-05', '2027-01-29', 3372, 20336], ['22', '2027-01-04', '2027-04-15', 3872, 19836],
])) {
  test(`Vier von zehn Terminen: Kassendatei Version ${version}, Vorschau und Quittung centgleich`, async () => {
    const tage = tageAb(start, PAUSE_NACH_4), rx = verordnung(tage), shape = datei(rx);
    assert.deepEqual(shape.sessions.map((/** @type {any} */ s) => s.datumLeistung), tage.slice(0, 4));
    assert.match(shape.sperrHinweis, /^6 erbrachte Termine stehen nicht in der Kassendatei\. 28 Tage Pause vom /);
    const t = calcAbrechnungsfallTotals(shape);
    assert.deepEqual([cent(t.brutto), cent(t.gesZuzahlung), cent(t.netto)], [23708, zuzahlung, netto]);
    const dta = buildDtaFile(/** @type {any} */ ({ ...structuredClone(podoFixture), vkz: '01', rechnung: { ...podoFixture.rechnung, datum }, prescriptions: [shape] }));
    const text = String(/** @type {any} */ (dta).content ?? /** @type {any} */ (dta).edifact ?? Object.values(dta).find((v) => typeof v === 'string' && v.includes('UNH+')));
    assert.ok(text.includes(`SLLA:${version}:0:0`), text.slice(0, 200));
    const ehe = text.split("'").filter((z) => z.trim().startsWith('EHE+'));
    assert.equal(ehe.length, 4);
    assert.ok(!text.includes(tage[4].replace(/-/g, '')), 'fünfter Termin steht nicht in der Datei');

    lage.rx = structuredClone(rx);
    const v = JSON.parse((await ruf(`/zuzahlung/soll/${ID}`)).text);
    assert.deepEqual([cent(v.datei.brutto), cent(v.datei.zuzahlung), cent(v.soll)], [23708, zuzahlung, zuzahlung]);
    assert.equal(v.nicht_abrechenbar.length, 6);
    assert.deepEqual([v.nicht_abrechenbar[0].grund, v.nicht_abrechenbar[0].sperre.tage], ['pause', 28]);
    const q = await ruf(`/prescription/${ID}/rechnung?type=rzg_quittung`);
    assert.equal(q.status, 200, q.text.slice(0, 200));
    assert.ok(q.text.includes((zuzahlung / 100).toFixed(2).replace('.', ',')), 'Quittung nennt den Betrag');
  });
}

test('Mit Grund auf der Verordnung laufen alle zehn, ohne Grund und ohne Termin davor keiner', async () => {
  const tage = tageAb('2026-10-05', PAUSE_NACH_4);
  const mitGrund = datei(verordnung(tage, { unterbrechungen: [{ von: tage[3], bis: tage[4], grund: 'K' }] }));
  assert.deepEqual([mitGrund.sessions.length, mitGrund.sperrHinweis], [10, undefined]);
  const vermerk = 'Aus Altsystem übernommen am 01.12.2026. Teilweise im Altsystem erbracht: 5 Einheit(en), zuletzt am 05.10.2026.';
  const begonnen = verordnung(['2026-12-01'], { hinweise: vermerk, ausstellungsdatum: '2026-09-01' });
  assert.throws(() => datei(begonnen), (/** @type {any} */ e) => e.status === 422);
  assert.equal(ergoSperre(begonnen)?.sperre.von, '2026-10-05', 'letzter Tag im alten Programm zählt für die Pause');
});

test('Höchstmenge und Pause zugleich: Es zählen nur die Termine vor der Pause', () => {
  // SB1 zahlt höchstens 10. Zwölf erbracht, vier davon nach der Pause → acht in der Datei. Einer nach der Pause → elf, die Datei hält an.
  const acht = datei(verordnung(tageAb('2026-10-05', [7, 7, 7, 7, 7, 7, 7, 15, 1, 1, 1]), { anzahl_einheiten: 12 }));
  assert.equal(acht.sessions.length, 8);
  assert.throws(() => datei(verordnung(tageAb('2026-10-05', [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 15]), { anzahl_einheiten: 12 })), { status: 422, code: 'ERGO_UEBER_HOECHSTMENGE' });
});

test('Mahnung fordert nach der Pause nur 33,72 € statt 69,30 €; ohne Pause und in der Physiotherapie wie bisher', async () => {
  const rx = verordnung(tageAb('2026-10-05', PAUSE_NACH_4));
  const am28 = (/** @type {any} */ v) => am('2026-12-28', () => mahnung(v, 69.3));
  assert.deepEqual(await am28(rx), { liste: 33.72, brief: 33.72 });
  assert.deepEqual(await am28(verordnung(tageAb('2026-10-05', [7, 7, 7, 14]))), { liste: 69.3, brief: 69.3 });
  assert.deepEqual(await am28({ ...rx, therapie_bereich: 'physio' }), { liste: 69.3, brief: 69.3 });
});

// ── Korrektur nach der Prüfung: Forderung nur, solange die Kasse noch annimmt ──

const POSITION = { preis: 59.27, zuzahlung: 5.93 };
/** @template T @param {string} tag @param {() => Promise<T>} fn  Berliner Mittag an `tag` */
async function am(tag, fn) {
  mock.timers.enable({ apis: ['Date'], now: Date.parse(`${tag}T11:00:00Z`) });
  try { return await fn(); } finally { mock.timers.reset(); }
}
/** Soll, Betrag im Browser und Mahnung am selben Tag, in Euro. @param {string} heute @param {any} rx */
const forderung = (heute, rx) => am(heute, async () => {
  lage.rx = structuredClone(rx);
  const soll = JSON.parse((await ruf(`/zuzahlung/soll/${ID}`)).text);
  const m = await mahnung(rx, 69.3);
  assert.equal(m.liste, m.brief, 'Liste und Brief der Mahnung');
  return { soll: soll.soll, browser: zuzahlungFuerRezept(rx, POSITION, { volleMenge: true }).gesamt, mahnung: m.liste ?? 0, hinweis: soll.sperre_hinweis };
});

test('Vollständig erbracht: Monate später kein Hinweis auf eine zu lange Pause, vorher und bei echter Pause schon', async () => {
  const offen = { status: 'approved', abrechnung_status: null };
  const voll = verordnung(tageAb('2026-10-05', [3, 4, 3, 4, 3, 4, 3, 4, 3]), offen);
  assert.equal((await forderung('2027-04-01', voll)).hinweis, null, '10 von 10 erbracht');
  assert.match((await forderung('2027-04-01', verordnung(tageAb('2026-10-05', [3, 4, 3]), offen))).hinweis, /Pause zu lang|höchstens 70 Tage/, 'Rest offen');
  assert.ok((await forderung('2027-04-01', verordnung(tageAb('2026-10-05', PAUSE_NACH_4), offen))).hinweis, 'Pause mitten in der Behandlung');
});
const buche = (/** @type {string} */ heute, /** @type {any} */ rx, /** @type {number} */ betrag) => am(heute, async () => {
  Object.assign(lage, { rx: { ...structuredClone(rx), abrechnung_id: null }, belege: [] });
  const r = await ruf('/belegliste', { type: 'zuzahlung', amount_eur: betrag, zahlart: 'bar', patient_id: 'p', prescription_id: ID });
  return { ...r, gebucht: lage.belege.length };
});
const ENTLASSEN = { entlassmanagement: true, entlassungsdatum: '2026-10-01', ausstellungsdatum: '2026-10-01', status: 'approved', abrechnung_status: null };
const alle = (/** @type {number} */ n) => ({ soll: n, browser: n, mahnung: n });

test('Entlassmanagement, Beispiel A: Ein Termin an Tag 7, ab Tag 13 zählt nur noch er (15,93 € statt 69,30 €)', async () => {
  const rx = verordnung(['2026-10-08'], ENTLASSEN);
  for (const [heute, betrag] of /** @type {[string, number][]} */ ([['2026-10-08', 69.3], ['2026-10-13', 69.3], ['2026-10-14', 15.93], ['2026-12-28', 15.93]])) {
    const { hinweis, ...f } = await forderung(heute, rx);
    assert.deepEqual(f, alle(betrag), heute);
    assert.equal(!!hinweis, betrag < 69, heute);
    if (hinweis) assert.match(hinweis, /12\. Tag nach der Entlassung, hier bis 13\.10\.2026/);
  }
  const zuViel = await buche('2026-12-28', rx, 69.3);
  assert.equal(zuViel.status, 422, zuViel.text);
  assert.match(JSON.parse(zuViel.text).error, /15,93 €.*Entlassung/);
  assert.equal(zuViel.gebucht, 0);
  assert.equal((await buche('2026-12-28', rx, 15.93)).gebucht, 1);
});

test('Entlassmanagement, Beispiel B: Erster Termin nach Tag 7, die Verordnung ist ungültig, Soll 0 €', async () => {
  for (const tage of [['2026-10-09'], ['2026-10-09', '2026-10-14']]) {
    const rx = verordnung(tage, ENTLASSEN);
    for (const heute of ['2026-10-09', '2026-10-13', '2026-12-28']) {
      const { hinweis, ...f } = await forderung(heute, rx);
      assert.deepEqual(f, alle(0), `${tage} am ${heute}`);
      assert.match(hinweis, /7\. Tag nach der Entlassung.*nicht mehr gültig/);
    }
    const r = await buche('2026-12-28', rx, 69.3);
    assert.deepEqual([r.status, r.gebucht], [422, 0]);
    assert.match(JSON.parse(r.text).error, /nicht mehr gültig/);
    lage.rx = structuredClone(rx);
    assert.equal(JSON.parse((await ruf(`/zuzahlung/soll/${ID}`)).text).nicht_abrechenbar.length, tage.length, 'jeder erbrachte Termin wird gemeldet');
  }
  // Noch kein Termin: bis Tag 7 wie bisher, danach nichts mehr.
  const leer = verordnung(['2026-10-08'], { ...ENTLASSEN, prescription_sessions: [] });
  assert.equal((await forderung('2026-10-08', leer)).soll, 69.3);
  assert.equal((await forderung('2026-10-09', leer)).soll, 0);
  assert.equal((await forderung('2026-12-28', { ...leer, entlassmanagement: false })).soll, 69.3);
});

test('Laufende Pause: Tag 70 noch voll, Tag 71 nur Erbrachtes; Blanko ist gesperrt, Physio und Logo unverändert', async () => {
  const rx = verordnung(['2026-07-06', '2026-07-13'], { status: 'approved', abrechnung_status: null });
  const [tag70, tag71] = [tagPlus('2026-07-13', 70), tagPlus('2026-07-13', 71)];
  const { hinweis: ohne, ...voll } = await forderung(tag70, rx);
  assert.deepEqual([voll, ohne], [alle(69.3), null]);
  const { hinweis, ...rest } = await forderung(tag71, rx);
  assert.deepEqual(rest, alle(21.86));   // 2 × 5,93 + 10,00
  assert.match(hinweis, /höchstens 70 Tage/);
  const physio = { ...rx, therapie_bereich: 'physio', heilmittel_position: 'X0501', diagnosegruppe: 'EX' };
  assert.equal((await forderung(tag70, physio)).soll, (await forderung(tag71, physio)).soll);
});

test('Schon Bezahltes bleibt: Nach der Sperre gibt es keine Mahnung und keine neue Forderung', async () => {
  const rx = verordnung(['2026-10-08'], { ...ENTLASSEN, zuzahlung_altsystem_eur: 30 });
  const f = await am('2026-12-28', async () => { lage.rx = structuredClone(rx); return JSON.parse((await ruf(`/zuzahlung/soll/${ID}`)).text); });
  assert.deepEqual([f.soll, f.abzug, f.forderung, f.guthaben], [15.93, 30, 0, 0]);
});

test('Mahnung fordert nie mehr als das Soll: Teilabrechnung 4 von 10 ohne Sperre 33,72 € statt 69,30 €', async () => {
  const rx = verordnung(tageAb('2026-12-01', [7, 7, 7]), { abrechnung_status: 'uebermittelt' });
  try {
    lage.zeile = { id: 'z', prescription_id: ID, zuzahlung_eur: 33.72, created_at: '2026-12-23T10:00:00Z',
      abrechnung: { betriebsart: 'echt', verarbeitungskennzeichen: '01', status: 'uebermittelt' } };
    assert.equal((await forderung('2026-12-28', rx)).mahnung, 33.72);
  } finally { lage.zeile = null; }
  assert.equal((await forderung('2026-12-28', rx)).mahnung, 33.72, 'auch ohne gespeicherte Zeile');
  // Betrag nicht bestimmbar (Position ohne Preis): keine Mahnung.
  const ohnePreis = await am('2026-12-28', () => mahnung({ ...rx, heilmittel_position: 'X4999' }, 69.3));
  assert.equal(ohnePreis.brief, null);
});

test('Fachbereich leer in einer Ergo-Praxis: Browser, Soll, Mahnung und Datei zählen dieselben Termine', async () => {
  // Dieselbe Instanz wie im Browser: Die Marke steht im Import von dashboard.js und wandert mit jedem Stand.
  const [adresse] = /fachbereich-begriffe\.js\?v=\w+/.exec(readFileSync(new URL('../../../dashboard.js', import.meta.url), 'utf8')) || [];
  const { setzeFachbereich } = await import(`../../../module/${adresse}`);
  const rx = verordnung(tageAb('2026-10-05', PAUSE_NACH_4), { therapie_bereich: null });
  setzeFachbereich('ergotherapie');
  try {
    const { hinweis: _, ...f } = await forderung('2026-12-28', rx);
    assert.deepEqual(f, alle(33.72));
    assert.deepEqual([datei(rx).sessions.length, erbrachteTermine(rx), terminZielToplam(rx)], [4, 4, 4]);
    // In einer anderen Praxis bleibt alles, wie es war.
    setzeFachbereich('physiotherapy'); lage.sector = 'physiotherapy';
    assert.equal(erbrachteTermine(rx), 10);
    assert.equal((await am('2026-12-28', () => mahnung(rx, 69.3))).liste, 69.3);
  } finally { setzeFachbereich('physiotherapy'); delete lage.sector; }
});

// ── Eigenschaft: Planung, Zähler, Terminserie, Soll, Mahnung und Datei nennen nach jeder Pause dieselbe Zahl ──

/** Wiederholbarer Zufall (mulberry32). @param {number} a */
const zufall = (a) => () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/**
 * Gegenrechnung ohne die Regeldatei: Wie viele der erbrachten Termine zahlt die Kasse, und kann `heute` noch einer dazukommen?
 * @param {string[]} tage @param {number[]} abstaende @param {Set<string>} mitGrund  Tage, an denen eine begründete Pause endet
 * @param {string | null} entlassen @param {string} heute
 */
function gegenrechnung(tage, abstaende, mitGrund, entlassen, heute) {
  const tag = (/** @type {string} */ t) => Date.parse(`${t}T00:00:00Z`) / 864e5;
  const seit = (/** @type {string} */ t) => tag(t) - tag(/** @type {string} */ (entlassen));
  if (entlassen && seit(tage[0]) > 7) return { gueltig: 0, moeglich: false };
  let summe = 0;
  for (let i = 0; i < tage.length; i += 1) {
    const pause = i ? abstaende[i - 1] : 0;
    if (pause > 14) summe += pause;
    if ((entlassen && seit(tage[i]) > 12) || (pause > 14 && (!mitGrund.has(tage[i]) || summe > 70))) return { gueltig: i, moeglich: false };
  }
  const laufend = tag(heute) - tag(/** @type {string} */ (tage.at(-1)));
  return { gueltig: tage.length, moeglich: !(entlassen && seit(heute) > 12) && (laufend <= 14 || summe + laufend <= 70) };
}

test('Eigenschaft: 160 zufällige Verläufe mit Pausen, Entlassung und wechselndem Heute: Soll = Datei plus noch mögliche Termine', async () => {
  const r = zufall(8), gesehen = { pause: 0, pausensumme: 0, entlassung: 0, entlassbeginn: 0, frei: 0, laufendePause: 0, laufendeEntlassung: 0 };
  for (let lauf = 0; lauf < 160; lauf += 1) {
    const abstaende = Array.from({ length: Math.floor(r() * 9) }, () => (r() < 0.6 ? 1 + Math.floor(r() * 14) : [15, 20, 30, 31, 40][Math.floor(r() * 5)]));
    const tage = tageAb('2026-07-06', abstaende), letzter = /** @type {string} */ (tage.at(-1));
    const unterbrechungen = tage.slice(1).flatMap((bis, i) => (abstaende[i] > 14 && r() < 0.85 ? [{ von: tage[i], bis, grund: 'TKFU'[Math.floor(r() * 4)] }] : []));
    const entlassen = r() < 0.4 ? tagPlus('2026-07-06', -Math.floor(r() * 10)) : null;
    const heute = tagPlus(letzter, [0, 3, 14, 15, 30, 70, 71, 100][Math.floor(r() * 8)]);
    // Blattgebühr 10 €: Alle Verläufe beginnen 2026.
    const rx = verordnung(tage, { unterbrechungen, ...(entlassen ? { entlassmanagement: true, entlassungsdatum: entlassen, ausstellungsdatum: entlassen } : {}) });
    const name = `Lauf ${lauf}: ${JSON.stringify({ abstaende, gruende: unterbrechungen.length, entlassen, heute })}`;
    const soll = gegenrechnung(tage, abstaende, new Set(unterbrechungen.map((u) => u.bis)), entlassen, heute);
    const sperre = ergoSperre(rx), mitHeute = ergoSperre(rx, rx.prescription_sessions, heute);
    gesehen[sperre?.sperre.grund ?? (!mitHeute ? 'frei' : mitHeute.sperre.grund === 'entlassung' ? 'laufendeEntlassung' : 'laufendePause')] += 1;
    // Erwartung unabhängig von der Datei: 59,27 € → 5,93 € je Termin, dazu 10 € je Blatt.
    const betrag = (/** @type {number} */ termine) => (termine ? 593 * termine + 1000 : 0), n = soll.gueltig;
    if (n) {
      const shape = datei(rx);
      assert.deepEqual([shape.sessions.length, cent(calcAbrechnungsfallTotals(shape).gesZuzahlung)], [n, betrag(n)], `${name}: Datei`);
      assert.equal(!!shape.sperrHinweis, !!sperre, name);
    } else assert.throws(() => datei(rx), { status: 422, code: 'ERGO_ENTLASS_BEGINN_FRIST' }, `${name}: Datei hält an`);
    assert.equal(n + (sperre?.gesperrt.length ?? 0), tage.length, `${name}: kein Termin verschwindet ohne Meldung`);
    assert.equal(erbrachteTermine(rx), n, `${name}: Zähler`);
    // Planung und Serie kennen `heute` nicht: Ein vergessener Termin muss sich nachtragen lassen.
    assert.equal(terminZielToplam(rx), sperre ? n : 10, `${name}: Terminserie`);
    assert.equal(planbareSitzungen(rx, rx.prescription_sessions).filter((/** @type {any} */ s) => s.status === 'planned').length, sperre ? 0 : 10 - tage.length, `${name}: Planung`);
    const erwartet = betrag(soll.moeglich ? 10 : n);
    await am(heute, async () => {
      assert.equal(cent(zuzahlungFuerRezept(rx, POSITION, { volleMenge: true }).gesamt), erwartet, `${name}: Betrag im Browser`);
      lage.rx = structuredClone(rx);
      const v = JSON.parse((await ruf(`/zuzahlung/soll/${ID}`)).text);
      assert.equal(cent(v.soll), erwartet, `${name}: Soll`);
      assert.deepEqual([cent(v.datei?.zuzahlung ?? 0), v.nicht_abrechenbar.length], [betrag(n), tage.length - n], `${name}: Vorschau`);
      assert.equal(!!v.sperre_hinweis, !soll.moeglich, `${name}: Meldung`);
      const m = await mahnung(rx, betrag(10) / 100);
      assert.deepEqual([cent(m.liste ?? 0), cent(m.brief ?? 0)], [erwartet, erwartet], `${name}: Mahnung`);
    });
  }
  assert.ok(Object.values(gesehen).every((z) => z >= 3), `alle Fälle kommen vor: ${JSON.stringify(gesehen)}`);
});
