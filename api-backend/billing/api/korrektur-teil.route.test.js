// SK1: Korrektur nach Teilabsetzung (VKZ 04). Original über die echte Erstrechnung, Korrektur über die echte Route.
// Fallnummern: review/SK1/abnahmefaelle.md. Erwartete Beträge sind von Hand gerechnet (33103 76,06 €, ZZ 7,61 €).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lage, rufe, stelle, podoVerordnung, schliessen } from './absetzung-sperre.harness.mjs';

const { setzeUrsprungsPositionen } = await import('../utils/korrektur-positionen.js');
const { rueckfrageGeratenerBetrag } = await import('../utils/absetzung-sperre.js');
const { ermittleZuzahlungSoll } = await import('../zuzahlung/verordnung-soll.js');
const { createClient } = await import('@supabase/supabase-js');
const supabase = createClient(String(process.env.SUPABASE_URL), 'synthetic');
after(schliessen);
const KASSE = '108310400';
const LEAD = { id: 'p', first_name: 'Mia', last_name: 'Test', geburtsdatum: '1980-01-01', versichertennummer: 'A123456780', versichertenstatus: '10001',
  patientennummer: 7, street: 'Teststr. 1', plz: '12345', city: 'Musterstadt' };
const plus = (/** @type {string} */ iso, /** @type {number} */ n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const reihe = (/** @type {number} */ n, start = '2026-10-05') => Array.from({ length: n }, (_, i) => plus(start, i * 4));
/** @param {string[]} tage @param {(i: number) => number} [zeileDesTermins] */
const termine = (tage, zeileDesTermins = () => 0) => tage.map((t, i) => ({ id: `s${i}`, session_number: i + 1, status: 'done', done_at: `${t}T09:00:00Z`,
  heilmittel_index: zeileDesTermins(i), ergaenzend_erbracht: false, bookings: null }));

/** @param {string} id @param {any} [mehr] */
const logo = (id, mehr = {}) => ({ id, owner_id: 'inhaber', patient_id: 'p', arzt_id: 'a', status: 'confirmed', rezeptart: 'kassen', zuzahlung_befreit: false,
  entlassmanagement: false, kostentraeger_ik: KASSE, krankenkasse_ik: KASSE, versichertennummer: 'A123456780', ausstellungsdatum: '2026-09-28',
  abrechnung_id: null, abrechnung_status: 'bereit', absetzung_betrag: null, absetzung_grund: null, extern_abgerechnet_am: null, leads: structuredClone(LEAD),
  aerzte: { id: 'a', arzt_name: 'Dr. Muster', lanr: '123456601', bsnr: '123456700' }, therapie_bereich: 'stimme', heilmittel: 'Sprachtherapie',
  heilmittel_position: 'X3103', anzahl_einheiten: 10, icd10: 'R47.8', diagnosegruppe: 'SP1', frequenz: '2x wöchentlich', leitsymptomatik: ['a'],
  belegnummer: id, prescription_sessions: termine(reihe(10)), ...mehr });

/** @param {any[]} rezepte @param {string} [sector] */
function baue(rezepte, sector = 'logopaedie') {
  stelle(rezepte, []);
  lage.db.abrechnung = [];
  lage.db.profiles[0].sector = sector;
}
/** Reicht ein und gibt die eingefrorenen Belege zurück. @param {string[]} ids */
async function einreichen(ids) {
  const r = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return lage.db.abrechnung_zeile;
}
/** @param {any} z @param {number} betrag */
function absetzen(z, betrag) {
  Object.assign(z, { status: betrag < Number(z.netto_eur) ? 'teilabgesetzt' : 'abgesetzt', absetzung_eur: betrag, absetzung_grund: 'Einheit gestrichen', absetzung_am: '2026-12-20' });
  const rx = lage.db.prescriptions.find(p => p.id === z.prescription_id);
  Object.assign(rx, { abrechnung_status: betrag < Number(z.netto_eur) ? 'teilabsetzung' : 'rejected', absetzung_betrag: betrag });
}
/** @param {any} z @param {number[] | Array<[number, number]> | null} wahl @param {any} [mehr] */
const korrektur = (z, wahl, mehr = {}) => rufe('POST', '/abrechnung/korrektur', {
  zeilenIds: [z.id], grund: 'Test',
  ...(wahl ? { auswahl: { [z.id]: wahl.map(w => (Array.isArray(w) ? { i: w[0], anzahl: w[1] } : { i: w })) } } : {}), ...mehr });
/** Die zuletzt geschriebene Datei als Segmente. */
function datei() {
  const eintrag = Object.entries(lage.dateien).filter(([p]) => p.endsWith('.dta')).at(-1);
  return (eintrag?.[1].toString('latin1') || '').split("'").map(s => s.trim()).filter(Boolean);
}
const seg = (/** @type {string} */ tag) => datei().filter(s => s.startsWith(`${tag}+`));
const stand = () => ({ nummern: lage.nummern, dateien: Object.keys(lage.dateien).length, ab: lage.db.abrechnung.length, zeilen: lage.db.abrechnung_zeile.length });
/** Abgelehnt ohne Nummer, Datei oder Zeile. @param {() => Promise<any>} lauf @param {number} status @param {string} code */
async function haelt(lauf, status, code) {
  const vorher = stand();
  const r = await lauf();
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code, JSON.stringify(r.body));
  assert.deepEqual(stand(), vorher);
  return r;
}
/** Erstrechnung 10 × 33103: brutto 760,60, ZZ 76,10 + 10 = 86,10, Kasse 674,50. */
async function zehn(mehr = {}) {
  baue([logo('v1', mehr)]);
  const [z] = await einreichen(['v1']);
  assert.deepEqual([z.brutto_eur, z.zuzahlung_eur, z.netto_eur], [760.6, 86.1, 674.5]);
  return z;
}

test('Fall 01, 06: eine von zehn, nur sie geht hinaus, Gebühr 0', async () => {
  const z = await zehn();
  absetzen(z, 68.45);                                   // 76,06 − 7,61
  const r = await korrektur(z, [3]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 1);
  assert.match(seg('EHE')[0], /\+33103\+1,00\+76,06\+20261017\+7,61/);
  assert.equal(seg('BES')[0], 'BES+76,06+7,61+7,61+0,00');
  assert.match(seg('FKT')[0], /^FKT\+04\+/);
  const neu = lage.db.abrechnung_zeile.at(-1);
  assert.deepEqual([neu.brutto_eur, neu.zuzahlung_eur, neu.netto_eur], [76.06, 7.61, 68.45]);
  assert.deepEqual(neu.leistungen, [{ datum: '2026-10-17', positionsnummer: '33103', anzahl: 1, einzelbetrag: 76.06 }]);
  assert.equal(lage.db.abrechnung.at(-1).verarbeitungskennzeichen, '04');
  assert.equal(z.status, 'nachgereicht');
});

test('Fall 02, N2: weicht die heutige Verordnung am gewählten Tag ab: Halt, nie ein gemischter Preis', async () => {
  for (const [stoeren, tag] of /** @type {Array<[() => void, RegExp]>} */ ([
    [() => { lage.db.prescriptions[0].heilmittel_position = 'X3102'; }, /05\.10\.2026.*33103/],   // heute 30 Minuten
    [() => { lage.db.prescriptions[0].prescription_sessions[0].done_at = '2026-10-06T09:00:00Z'; }, /05\.10\.2026/],
  ])) {
    const z = await zehn();
    absetzen(z, 68.45);
    stoeren();
    const r = await haelt(() => korrektur(z, [0]), 422, 'TERMIN_ABWEICHUNG');
    assert.match(r.body.error, tag);
    assert.match(r.body.error, /berichtigen/i);
  }
});

test('N2: genügende Menge je Tag; bei ganzer Absetzung nach Teilkorrektur gilt die Prüfung nicht', async () => {
  baue([logo('v1', { diagnosegruppe: 'ST1', icd10: 'R49.0', doppelbehandlung: true, prescription_sessions: termine(reihe(5)) })]);
  const [z] = await einreichen(['v1']);
  absetzen(z, 136.9);
  lage.db.prescriptions[0].doppelbehandlung = false;       // heute nur noch eine Einheit am Tag
  await haelt(() => korrektur(z, [0]), 422, 'TERMIN_ABWEICHUNG');
  assert.equal((await korrektur(z, [[0, 1]], { restBestaetigt: true })).status, 200);
});

test('Fall 02: zwei Preise auf einer Verordnung', async () => {
  const items = [['33103', 6], ['33102', 4]].map(([code, einheiten], i) => ({ code, einheiten, einheiten_zulaessig: einheiten, zeile: i }));
  baue([logo('v1', { heilmittel_items: items, prescription_sessions: termine(reihe(10), i => (i < 6 ? 0 : 1)) })]);
  const [z] = await einreichen(['v1']);
  // 6 × 76,06 + 4 × 57,06 = 684,60 · ZZ 6 × 7,61 + 4 × 5,71 + 10 = 78,50
  assert.deepEqual([z.brutto_eur, z.zuzahlung_eur], [684.6, 78.5]);
  absetzen(z, 51.35);                                   // 57,06 − 5,71
  const r = await korrektur(z, [6]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('BES')[0], 'BES+57,06+5,71+5,71+0,00');
});

test('Fall 03, 04, 05: zu viel, zu wenig, Teil eines Preises', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  await haelt(() => korrektur(z, [0, 1]), 422, 'AUSWAHL_UEBER_ABSETZUNG');
  await haelt(() => korrektur(z, [0, 1], { hoehererPreis: true }), 422, 'AUSWAHL_UEBER_ABSETZUNG');
  await haelt(() => korrektur(z, [0], { hoehererPreis: true }), 422, 'KEIN_HOEHERER_PREIS');
  await haelt(() => korrektur(z, null), 422, 'AUSWAHL_FEHLT');
  z.absetzung_eur = 40;
  const teil = await haelt(() => korrektur(z, [0]), 422, 'TEILPREIS_GEKUERZT');
  assert.match(teil.body.error, /Kasse nachfragen.*Teil eines Preises.*noch nicht/);
  z.absetzung_eur = 136.9;                              // zwei Einheiten gekürzt, nur eine gewählt
  const rest = await haelt(() => korrektur(z, [0]), 428, 'AUSWAHL_UNTER_ABSETZUNG');
  assert.equal(rest.body.bestaetigungErforderlich, true);
  const r = await korrektur(z, [0], { restBestaetigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('Fall 04: höherer richtiger Preis nur mit ausdrücklicher Angabe, Preis aus der berichtigten Verordnung', async () => {
  baue([logo('v1', { heilmittel_position: 'X3102' })]);
  const [z] = await einreichen(['v1']);
  absetzen(z, 51.35);
  lage.db.prescriptions[0].heilmittel_position = 'X3103';   // berichtigt: 45 statt 30 Minuten
  await haelt(() => korrektur(z, [0, 1], { hoehererPreis: true }), 422, 'AUSWAHL_UEBER_ABSETZUNG');
  const r = await korrektur(z, [0], { hoehererPreis: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('BES')[0], 'BES+76,06+7,61+7,61+0,00');
  assert.deepEqual(lage.db.abrechnung_zeile.at(-1).leistungen, [{ datum: '2026-10-05', positionsnummer: '33103', anzahl: 1, einzelbetrag: 76.06, statt: '33102' }]);
});

test('Fall 07: nach Teilkorrektur ganz abgesetzt: Positionen und Gebühr aus der letzten Datei, nie die bezahlten', async () => {
  const z = await zehn();
  lage.db.abrechnung[0].betriebsart = 'echt';               // Testdateien fordern nichts und sperren nichts
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung'; // Ein Testlauf erledigt keinen echten Beleg (G7)
  absetzen(z, 68.45);
  assert.equal((await korrektur(z, [0])).status, 200);
  lage.db.abrechnung.at(-1).betriebsart = 'echt';
  const neu = lage.db.abrechnung_zeile.at(-1);
  absetzen(neu, 68.45);
  // Keine neue Erstrechnung, auf keinem Weg: neun Termine sind bezahlt.
  await haelt(() => rufe('POST', `/abrechnung/zeile/${neu.id}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' }), 409, 'TEILWEISE_BEZAHLT');
  Object.assign(lage.db.prescriptions[0], { abrechnung_status: 'bereit' });
  await haelt(() => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] }), 409, 'TEILWEISE_BEZAHLT');
  Object.assign(lage.db.prescriptions[0], { abrechnung_status: 'rejected' });
  const r = await korrektur(neu, null);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 1);
  assert.equal(seg('BES')[0], 'BES+76,06+7,61+7,61+0,00');
});

test('Fall 07: volle Absetzung der Erstrechnung nimmt die Gebühr genau einmal mit', async () => {
  const z = await zehn();
  absetzen(z, 674.5);
  const r = await korrektur(z, null);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 10);
  assert.equal(seg('BES')[0], 'BES+760,60+86,10+76,10+10,00');
});

test('Fall 08: Doppelbehandlung, Anzahl 2,00 und auch einzeln wählbar', async () => {
  const tage = reihe(5);
  baue([logo('v1', { diagnosegruppe: 'ST1', icd10: 'R49.0', doppelbehandlung: true, prescription_sessions: termine(tage) })]);
  const [z] = await einreichen(['v1']);
  assert.equal(z.leistungen[0].anzahl, 2);
  absetzen(z, 136.9);                                   // 2 × 68,45
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(seg('EHE')[0], /\+33103\+2,00\+76,06\+20261005\+7,61/);
  assert.equal(seg('BES')[0], 'BES+152,12+15,22+15,22+0,00');
});

test('Fall 09: Kind: keine Zuzahlung, auch wenn die Akte heute erwachsen sagt', async () => {
  baue([logo('v1', { leads: { ...LEAD, geburtsdatum: '2012-05-05' } })]);
  const [z] = await einreichen(['v1']);
  assert.equal(z.zuzahlung_eur, 0);
  absetzen(z, 76.06);
  lage.db.prescriptions[0].leads.geburtsdatum = '1980-01-01';
  const r = await korrektur(z, [2]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(lage.db.abrechnung_zeile.at(-1).zuzahlung_eur, 0);
  assert.match(seg('BES')[0], /^BES\+76,06/);
});

test('Fall 09: Volljährigkeit ab Mitte der Serie: je Tag wie im Original', async () => {
  // Geburtstag 25.10.2008: fünf Termine vorher frei, fünf danach mit Zuzahlung.
  baue([logo('v1', { leads: { ...LEAD, geburtsdatum: '2008-10-25' } })]);
  const [z] = await einreichen(['v1']);
  assert.deepEqual([z.brutto_eur, z.zuzahlung_eur], [760.6, 38.05]);
  absetzen(z, 144.51);                                  // frei 76,06 + pflichtig 68,45
  lage.db.prescriptions[0].leads.geburtsdatum = '1980-01-01';   // die Akte hätte heute Kennzeichen 3
  const r = await korrektur(z, [0, 9]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('BES')[0], 'BES+152,12+7,61+7,61+0,00');
  assert.equal(seg('ZHE')[0].split('+')[4], '5');
});

test('Fall 10: URI aus der Originaldatei, nicht aus created_at oder heutiger IK', async () => {
  const z = await zehn();
  const rec = seg('REC')[0].split('+'), nummer = rec[1], datum = rec[2];
  lage.db.abrechnung[0].created_at = '2026-01-02T10:00:00Z';
  lage.db.terapeut_zertifikat[0].ik_nummer = '260123451';
  absetzen(z, 68.45);
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('URI')[0], `URI+441234561+${nummer}+${datum}+v1`);
});

test('Fall 11: Originaldatei fehlt oder ist verändert: Halt, bei Teil- wie bei Vollabsetzung', async () => {
  for (const betrag of [68.45, 674.5]) {
    for (const stoeren of [
      () => { lage.db.abrechnung[0].dta_sha256 = 'a'.repeat(64); },
      () => { delete lage.dateien[`abrechnungen/${lage.db.abrechnung[0].storage_path}`]; },
      () => { lage.db.abrechnung[0].dta_sha256 = null; },
    ]) {
      const z = await zehn();
      absetzen(z, betrag);
      stoeren();
      await haelt(() => korrektur(z, betrag < 674.5 ? [0] : null), 422, 'URSPRUNG_NICHT_LESBAR');
    }
  }
});

test('Fall 12: zwei Karten-IK: die URI zeigt auf Einzelnummer 2 und deren Beleg', async () => {
  baue([logo('v1'), logo('v2', { krankenkasse_ik: '104212505' })]);
  lage.db.kostentraeger.push({ ik: '104212505', name: 'Zweite Karte', abrechnender_kt_ik: KASSE, datensatz_status: 'echt', active: true, payer_type: 'gkv' });
  const zeilen = await einreichen(['v1', 'v2']);
  const z = zeilen.find(x => x.einzel_rechnungsnummer === '2');
  assert.ok(z);
  absetzen(z, 68.45);
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(seg('URI')[0], new RegExp(`:2\\+\\d{8}\\+${z.belegnummer}$`));
});

test('Fall 15: zweite Korrektur auf denselben Beleg ist gesperrt', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  assert.equal((await korrektur(z, [0])).status, 200);
  const vorher = stand();
  const r = await korrektur(z, [1]);
  assert.equal(r.status, 422, JSON.stringify(r.body));       // Beleg ist „nachgereicht"
  assert.deepEqual(stand(), vorher);
});

test('Fall 16: zwei gleichzeitige Korrekturen: eine gewinnt, die andere 409', async () => {
  const z = await zehn();
  lage.db.abrechnung[0].betriebsart = 'erprobung';        // Ursprung keine Testdatei (F1)
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung'; // nur eine echte Korrektur verknüpft (G9)
  absetzen(z, 68.45);
  /** @type {Array<() => void>} */ const warten = [];
  lage.stoerung = (m, t) => (m === 'POST' && t === 'abrechnung'
    ? new Promise(weiter => { warten.push(() => weiter(null)); if (warten.length === 2) warten.forEach(w => w()); }) : null);
  const [a, b] = await Promise.all([korrektur(z, [0]), korrektur(z, [1])]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], JSON.stringify([a.body, b.body]));
  assert.equal(lage.db.abrechnung_zeile.filter(x => x.status === 'eingereicht').length, 1);
});

test('Abbruch zwischen Anlegen und Datei: Entwurf verworfen, Beleg bleibt offen, der zweite Versuch geht', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  lage.stoerung = (m, t, d) => (m === 'PATCH' && t === 'abrechnung' && d.storage_path ? 'Verbindung weg' : null);
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 500, JSON.stringify(r.body));
  assert.equal(z.status, 'teilabgesetzt');
  assert.equal(lage.db.prescriptions[0].abrechnung_status, 'teilabsetzung');
  assert.equal(lage.db.abrechnung_zeile.length, 1);
  lage.stoerung = null;
  assert.equal((await korrektur(z, [0])).status, 200);
});

test('Fall 14: VKZ 01 bleibt bei Teilabsetzung gesperrt', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  await haelt(() => rufe('POST', `/abrechnung/zeile/${z.id}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' }), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
});

test('Auswahl, die nicht zur Datei passt', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  for (const wahl of [[99], [0, 0], [[0, 2]], [[0, 0]], [[0, 0.5]], []]) {
    await haelt(() => korrektur(z, /** @type {any} */ (wahl)), 422, wahl.length ? 'AUSWAHL_UNGUELTIG' : 'AUSWAHL_FEHLT');
  }
});

test('Positionen-Liste und Belegansicht: Werte aus der Datei, Kennzeichen der Teilabsetzung', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  const r = await rufe('GET', `/abrechnung/zeile/${z.id}/positionen`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.positionen.length, 10);
  assert.deepEqual(r.body.positionen[0], { i: 0, datum: '2026-10-05', positionsnummer: '33103', anzahl: 1, einzelbetrag: 76.06, zuzahlung: 7.61 });
  const ansicht = await rufe('GET', `/abrechnung/${z.abrechnung_id}/zeilen`);
  assert.equal(ansicht.body.zeilen[0].positionsweise, 'auswahl');
});

test('Fall 28, 29: fremde Praxis 404, Mitarbeitende ohne Abrechnungsrecht 403', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  z.owner_id = 'fremd';
  assert.equal((await korrektur(z, [0])).status, 404);
  assert.equal((await rufe('GET', `/abrechnung/zeile/${z.id}/positionen`)).status, 404);
  z.owner_id = 'inhaber';
  lage.nutzer = 'mitarbeiter';
  lage.db.profiles.push({ id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' });
  lage.db.employee_business_assignments = [];
  await haelt(() => korrektur(z, [0]), 403, 'KEINE_BERECHTIGUNG');
  assert.equal((await rufe('GET', `/abrechnung/zeile/${z.id}/positionen`)).status, 403);
});

for (const [name, sector, rx, eins] of /** @type {Array<[string, string, any, number]>} */ ([
  ['Fall 33 Physio', 'physiotherapy', { therapie_bereich: 'physio', heilmittel: 'KG', heilmittel_position: '20501', icd10: 'M54.5', diagnosegruppe: 'WS', frequenz: '1x pro Woche' }, 0],
  ['Fall 34 Ergo', 'ergotherapy', { therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', icd10: 'M54.5', diagnosegruppe: 'SB1', frequenz: '1x pro Woche' }, 0],
])) {
  test(`${name}: Teilabsetzung nach derselben Regel`, async () => {
    baue([logo('v1', rx)], sector);
    const [z] = await einreichen(['v1']);
    const erste = z.leistungen[eins];
    const zz = Math.round(erste.einzelbetrag * 10) / 100;
    absetzen(z, Math.round((erste.einzelbetrag - zz) * 100) / 100);
    const r = await korrektur(z, [eins]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(seg('EHE').length, 1);
    assert.equal(lage.db.abrechnung_zeile.at(-1).brutto_eur, erste.einzelbetrag);
  });
}

/** Die zuletzt eingereichte Datei nachträglich ändern (samt Prüfsumme). @param {(text: string) => string} wie */
function aendereDatei(wie) {
  const ab = lage.db.abrechnung.at(-1);
  const pfad = `abrechnungen/${ab.storage_path}`;
  const text = wie(lage.dateien[pfad].toString('latin1'));
  lage.dateien[pfad] = Buffer.from(text, 'latin1');
  ab.dta_sha256 = createHash('sha256').update(lage.dateien[pfad]).digest('hex');
}
const echt = () => { lage.db.abrechnung.at(-1).betriebsart = 'echt'; };
/** Erstrechnung, Korrektur, erneut abgesetzt. */
async function zweiStufen() {
  const z = await zehn();
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  const [, nummer, datum] = seg('REC')[0].split('+');
  echt();
  absetzen(z, 68.45);
  assert.equal((await korrektur(z, [0])).status, 200);
  echt();
  const neu = lage.db.abrechnung_zeile.at(-1);
  absetzen(neu, 68.45);
  return { neu, uri: `URI+441234561+${nummer}+${datum}+v1` };
}

test('N1: 01, 04, 04: die URI zeigt immer auf die Erstrechnung, auch bei neuer Praxis-IK', async () => {
  let { neu, uri } = await zweiStufen();
  assert.equal(seg('URI')[0], uri);
  lage.db.terapeut_zertifikat[0].ik_nummer = '260123451';
  for (let stufe = 2; stufe <= 3; stufe++) {
    const r = await korrektur(neu, null);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(seg('URI')[0], uri, `Stufe ${stufe}`);
    echt();
    neu = lage.db.abrechnung_zeile.at(-1);
    absetzen(neu, 68.45);
  }
});

test('N1: auch die teilweise Korrektur einer 04 behält die Ursprungs-URI', async () => {
  const z = await zehn();
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  const [, nummer, datum] = seg('REC')[0].split('+');
  echt();
  absetzen(z, 136.9);
  assert.equal((await korrektur(z, [0, 1])).status, 200);
  echt();
  const neu = lage.db.abrechnung_zeile.at(-1);
  absetzen(neu, 68.45);
  assert.equal((await korrektur(neu, [1])).status, 200);
  assert.equal(seg('URI')[0], `URI+441234561+${nummer}+${datum}+v1`);
});

test('N1: 04-Datei ohne vollständige URI: 422', async () => {
  for (const wie of [(/** @type {string} */ t) => t.replace(/URI\+[^']*'/, ''), (/** @type {string} */ t) => t.replace(/(URI\+[^']*\+)v1'/, "$1'")]) {
    const { neu } = await zweiStufen();
    aendereDatei(wie);
    await haelt(() => korrektur(neu, null), 422, 'URSPRUNG_NICHT_LESBAR');
  }
});

test('N3: ganze Korrektur mit heute anderem Abrechnungscode oder Tarifkennzeichen: Halt', async () => {
  for (const [von, nach] of [['EHE+', 'EHE+99:0000000+'], [/(EHE\+\d\d):\d+/g, '$1:1111111']]) {
    const z = await zehn();
    absetzen(z, 674.5);
    aendereDatei(t => (typeof von === 'string' ? t.replace(/EHE\+[^+]*\+/g, String(nach)) : t.replace(von, String(nach))));
    const r = await haelt(() => korrektur(z, null), 422, 'TARIF_ABWEICHUNG');
    assert.match(r.body.error, /Tarif/);
  }
});

test('N4: Halt-Texte versprechen keine Nachforderung des Rests', async () => {
  const z = await zehn();
  z.absetzung_eur = 40; z.status = 'teilabgesetzt';
  absetzen(z, 40);
  const teil = await haelt(() => korrektur(z, [0]), 422, 'TEILPREIS_GEKUERZT');
  assert.match(teil.body.error, /Eine Korrektur über einen Teil eines Preises erstellt Praxura noch nicht\./);
  absetzen(z, 136.9);
  const rest = await haelt(() => korrektur(z, [0]), 428, 'AUSWAHL_UNTER_ABSETZUNG');
  assert.match(rest.body.error, /Den Rest kann Praxura danach nicht mehr einreichen\./);
});

test('N5: höherer Preis bei Zuzahlungskennzeichen 5: Halt', async () => {
  baue([logo('v1', { heilmittel_position: 'X3102', leads: { ...LEAD, geburtsdatum: '2008-10-25' } })]);
  const [z] = await einreichen(['v1']);
  assert.equal(seg('ZHE')[0].split('+')[4], '5');
  absetzen(z, 57.06);                                       // erster Termin, vor dem 18. Geburtstag
  lage.db.prescriptions[0].heilmittel_position = 'X3103';
  await haelt(() => korrektur(z, [0], { hoehererPreis: true }), 422, 'HOEHERER_PREIS_KZ5');
});

test('N7: Hausbesuch: die Pauschalzeile lässt sich allein erneut fordern', async () => {
  const sitzungen = termine(reihe(3)).map(s => ({ ...s, bookings: { hausbesuch: true } }));
  baue([logo('v1', { hausbesuch: true, prescription_sessions: sitzungen })]);
  const [z] = await einreichen(['v1']);
  const i = z.leistungen.findIndex(l => l.positionsnummer === '39901');
  assert.ok(i >= 0, JSON.stringify(z.leistungen));
  const preis = z.leistungen[i].einzelbetrag;
  const zz = Math.round(preis * 10) / 100;
  absetzen(z, Math.round((preis - zz) * 100) / 100);
  const liste = await rufe('GET', `/abrechnung/zeile/${z.id}/positionen`);
  const j = liste.body.positionen.find((/** @type {any} */ p) => p.positionsnummer === '39901').i;
  const r = await korrektur(z, [j]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 1);
  assert.match(seg('EHE')[0], /\+39901\+1,00\+/);
});

test('G3: Kilometer oder gebrochene Menge in der Originaldatei: 422 vor der Nummer, ganz wie teilweise', async () => {
  for (const [ehe, betrag] of /** @type {Array<[string, number]>} */ ([["7,00+0,30+20261005+0,00+7'", 2.1], ["12,50+0,30+20261005+0,00'", 3.75]])) {
    for (const ganz of [true, false]) {
      const z = await zehn();
      aendereDatei(t => t.replace(/(EHE\+[^']*')/, `$1EHE+23:00501+39907+${ehe}`)
        .replace(/BES\+[^+']*/, `BES+${(760.6 + betrag).toFixed(2).replace('.', ',')}`));
      const brutto = Math.round((760.6 + betrag) * 100) / 100, netto = Math.round((674.5 + betrag) * 100) / 100;
      Object.assign(z, { brutto_eur: brutto, netto_eur: netto });
      absetzen(z, ganz ? netto : 68.45);
      const r = await haelt(() => korrektur(z, ganz ? null : [0]), 422, 'URSPRUNG_KILOMETER');
      assert.match(r.body.error, /Kilometer kann Praxura noch nicht erneut einreichen/);
    }
  }
});

test('N7: Podologie: Teilabsetzung über die Route, nur der gekürzte Termin geht hinaus', async () => {
  stelle([{ ...podoVerordnung('v1'), abrechnung_id: null, abrechnung_status: 'bereit', absetzung_betrag: null }], []);
  lage.db.abrechnung = [];
  const create = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true });
  assert.equal(create.status, 200, JSON.stringify(create.body));
  const [z] = lage.db.abrechnung_zeile;
  assert.deepEqual([z.brutto_eur, z.zuzahlung_eur], [108.3, 20.83]);
  Object.assign(z, { status: 'teilabgesetzt', absetzung_eur: 32.49, absetzung_grund: 'Termin gestrichen' });
  Object.assign(lage.db.prescriptions[0], { abrechnung_status: 'teilabsetzung', absetzung_betrag: 32.49 });
  const r = await korrektur(z, [1]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 1);
  assert.match(seg('EHE')[0], /^EHE\+71:00501\+78010\+1,00\+36,10\+20260908\+3,61$/);
  assert.equal(seg('BES')[0], 'BES+36,10+3,61+3,61+0,00');
  assert.match(seg('URI')[0], /^URI\+441234561\+/);
});

test('G1: nur ganze Zahlen im Bereich wählen eine Position', async () => {
  const z = await zehn();
  absetzen(z, 136.9);
  for (const wahl of [[{ i: '0' }, { i: 0 }], [{ i: 'toString' }], [{ i: -1 }], [{ i: 0.5 }], [{ i: 10 }], [{}], [null]]) {
    await haelt(() => korrektur(z, null, { auswahl: { [z.id]: wahl } }), 422, 'AUSWAHL_UNGUELTIG');
  }
});

test('G2: höherer Preis: 10 % vom neuen Preis, auch wenn die Person heute befreit ist', async () => {
  baue([logo('v1', { heilmittel_position: 'X3102' })]);
  const [z] = await einreichen(['v1']);
  absetzen(z, 51.35);
  Object.assign(lage.db.prescriptions[0], { heilmittel_position: 'X3103', zuzahlung_befreit: true });
  const r = await korrektur(z, [0], { hoehererPreis: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(seg('EHE')[0], /\+33103\+1,00\+76,06\+20261005\+7,61/);
});

test('G2: höherer Preis mit weniger Einheiten am Tag als gewählt: Halt', async () => {
  baue([logo('v1', { heilmittel_position: 'X3102', diagnosegruppe: 'ST1', icd10: 'R49.0', doppelbehandlung: true, prescription_sessions: termine(reihe(5)) })]);
  const [z] = await einreichen(['v1']);
  absetzen(z, 102.7);                                       // 2 × 51,35
  Object.assign(lage.db.prescriptions[0], { heilmittel_position: 'X3103', doppelbehandlung: false });
  await haelt(() => korrektur(z, [0], { hoehererPreis: true }), 422, 'TERMIN_ABWEICHUNG');
});

// Rechenzeit des Prozesses statt Uhrzeit: Wartezeit auf einen belasteten Rechner zählt nicht, ein exponentielles Verfahren schon.
test('G3: 60 Positionen mit 30 Preisen: die Prüfung auf ganze Positionen kostet unter 100 ms Rechenzeit', () => {
  const positionen = Array.from({ length: 60 }, (_, i) => ({ i, anzahl: 1, einzelbetrag: Math.round((17.11 + (i % 30) * 1.37 + (((i % 30) * 7919) % 101) / 100) * 100) / 100, zuzahlung: 0, datum: '2026-10-05',
    positionsnummer: '33103', abrechnungscode: '23', tarifkennzeichen: '00501' }));
  const brutto = Math.round(positionen.reduce((a, p) => a + p.einzelbetrag, 0) * 100) / 100;
  const start = process.cpuUsage();
  assert.throws(() => setzeUrsprungsPositionen({ tarif: {}, sessions: [], verordnung: {} }, {
    zeile: { belegnummer: 'v1', brutto_eur: brutto, zuzahlung_eur: 0, absetzung_eur: 1000.01 },
    ursprung: { positionen, brutto, zuzahlung: 0, pauschale: 0, mitSteuer: false }, wahl: [{ i: 0 }], teil: true, hoehererPreis: false, restBestaetigt: false }));
  const ms = process.cpuUsage(start).user / 1000;
  assert.ok(ms < 100, `${Math.round(ms)} ms Rechenzeit`);
});

test('G4: die Rückfrage nennt bei Teilabsetzung den Betrag, „ganzer Kassenanteil“ nur bei voller', () => {
  const rx = { therapie_bereich: 'podo', absetzung_betrag: null };
  const text = (/** @type {number} */ eur) => rueckfrageGeratenerBetrag([{ rx, zeile: { belegnummer: 'B1', netto_eur: 87.47, absetzung_eur: eur } }], false)?.error || '';
  assert.match(text(32.49), /B1.*32,49 €.*Schreiben der Kasse\?/);
  assert.doesNotMatch(text(32.49), /ganzen Kassenanteil/);
  assert.match(text(87.47), /ganzen Kassenanteil/);
});

test('G6: ohne Recht „Abrechnung“ auch kein VKZ 01 und kein Absetzungsbetrag', async () => {
  const z = await zehn();
  absetzen(z, 674.5);
  lage.nutzer = 'mitarbeiter';
  lage.db.profiles.push({ id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' });
  lage.db.employee_business_assignments = [];
  await haelt(() => rufe('POST', `/abrechnung/zeile/${z.id}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' }), 403, 'KEINE_BERECHTIGUNG');
  await haelt(() => rufe('PATCH', `/abrechnung/zeile/${z.id}/absetzung`, { betragEur: 10, grund: 'Laut Schreiben' }), 403, 'KEINE_BERECHTIGUNG');
  assert.equal(z.absetzung_eur, 674.5);
});

test('G7: Korrektur im Testbetrieb lässt die echte Zeile abgesetzt, die echte Korrektur geht danach', async () => {
  const z = await zehn();
  lage.db.abrechnung[0].betriebsart = 'echt';
  absetzen(z, 68.45);
  assert.equal((await korrektur(z, [0])).status, 200);
  assert.equal(z.status, 'teilabgesetzt');
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(z.status, 'nachgereicht');
});

test('G8: neuer Beleg nicht speicherbar: Korrektur verworfen und gemeldet, alles steht wie vorher', async () => {
  const z = await zehn();
  lage.db.abrechnung[0].betriebsart = 'erprobung';        // Ursprung keine Testdatei (F1)
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung'; // nur eine echte Korrektur verknüpft (G9)
  absetzen(z, 68.45);
  lage.stoerung = (m, t) => (m === 'POST' && t === 'abrechnung_zeile' ? 'Verbindung weg' : null);
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 500, JSON.stringify(r.body));
  assert.equal(r.body.code, 'BELEG_NICHT_GESPEICHERT');
  assert.equal(z.status, 'teilabgesetzt');
  assert.equal(lage.db.abrechnung.at(-1).status, 'verworfen');
  assert.equal(lage.db.prescriptions[0].abrechnung_status, 'teilabsetzung');
  assert.equal(lage.db.prescriptions[0].abrechnung_id, z.abrechnung_id);
  lage.stoerung = null;
  assert.equal((await korrektur(z, [0])).status, 200);
});

test('G9: Testkorrektur auf echten Beleg lässt die Verordnung unberührt, die echte geht danach (teilweise, ganz, Podologie)', async () => {
  const podo = async () => {
    stelle([{ ...podoVerordnung('v1'), abrechnung_id: null, abrechnung_status: 'bereit', absetzung_betrag: null }], []);
    lage.db.abrechnung = [];
    const c = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    return lage.db.abrechnung_zeile[0];
  };
  for (const [anlegen, betrag, wahl] of /** @type {Array<[() => Promise<any>, number, number[] | null]>} */ ([
    [zehn, 68.45, [0]], [zehn, 674.5, null], [podo, 32.49, [1]], [podo, 87.47, null]])) {
    const z = await anlegen();
    const [, nummer] = seg('REC')[0].split('+');
    lage.db.abrechnung[0].betriebsart = 'echt';
    absetzen(z, betrag);
    const vorher = JSON.stringify(lage.db.prescriptions[0]);
    const probe = await korrektur(z, wahl);
    assert.equal(probe.status, 200, JSON.stringify(probe.body));
    assert.equal(JSON.stringify(lage.db.prescriptions[0]), vorher);
    lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
    const r = await korrektur(z, wahl);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(lage.db.prescriptions[0].abrechnung_id, r.body.abrechnungId);
    assert.equal(z.status, 'nachgereicht');
    assert.equal(seg('URI')[0].split('+')[2], nummer);
  }
});

test('G9: scheitert die Testkorrektur auf echten Beleg am Kopf, bleibt die Verordnung unberührt', async () => {
  const z = await zehn();
  lage.db.abrechnung[0].betriebsart = 'echt';
  absetzen(z, 68.45);
  const vorher = JSON.stringify(lage.db.prescriptions[0]);
  /** @type {string[]} */ const geschrieben = [];
  lage.stoerung = (m, t, d) => {
    if (m === 'PATCH' && t === 'prescriptions') geschrieben.push(t);
    return m === 'PATCH' && t === 'abrechnung' && d.storage_path ? 'Verbindung weg' : null;
  };
  assert.equal((await korrektur(z, [0])).status, 500);
  assert.deepEqual(geschrieben, []);
  assert.equal(JSON.stringify(lage.db.prescriptions[0]), vorher);
});

test('F1: echte oder Erprobungs-Korrektur auf einen Beleg aus einer Testdatei: 422 vor der Nummer, auch gemischt', async () => {
  for (const art of ['erprobung', 'echt']) {
    const z = await zehn();
    absetzen(z, 68.45);
    Object.assign(lage.db.terapeut_zertifikat[0], { betriebsart: art, zulassung_referenz: 'AZ-1', zulassung_datum: '2026-01-01' });
    await haelt(() => korrektur(z, [0]), 422, 'URSPRUNG_TESTDATEI');
  }
  baue([logo('v1'), logo('v2')]);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  await einreichen(['v1']);
  lage.db.terapeut_zertifikat[0].betriebsart = 'test';
  await einreichen(['v2']);
  const [a, b] = lage.db.abrechnung_zeile;
  absetzen(a, 68.45); absetzen(b, 68.45);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  await haelt(() => rufe('POST', '/abrechnung/korrektur', { zeilenIds: [a.id, b.id], grund: 'Test', auswahl: { [a.id]: [{ i: 0 }], [b.id]: [{ i: 0 }] } }), 422, 'URSPRUNG_TESTDATEI');
});

test('Verdacht 5: eine Teil-04 verkleinert das Zuzahlungs-Soll nicht', async () => {
  const z = await zehn();
  lage.db.abrechnung[0].betriebsart = 'echt';
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  lage.db.zuzahlung_korrekturen = []; lage.db.zuzahlung_guthaben = [];
  const soll = async () => (await ermittleZuzahlungSoll({ supabase, rx: { ...structuredClone(lage.db.prescriptions[0]), therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102' }, tenantId: 'inhaber' })).soll;
  z.created_at = '2026-10-01T00:00:00Z';
  assert.equal(await soll(), 86.1);
  absetzen(z, 68.45);
  assert.equal((await korrektur(z, [0])).status, 200);
  lage.db.abrechnung_zeile.at(-1).created_at = '2026-11-01T00:00:00Z';
  lage.db.abrechnung_zeile.reverse();                     // neueste zuerst, die Attrappe sortiert nicht
  assert.equal(await soll(), 86.1);
});
