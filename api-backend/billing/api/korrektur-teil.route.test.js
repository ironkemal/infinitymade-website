// SK1: Korrektur nach Teilabsetzung (VKZ 04). Original über die echte Erstrechnung, Korrektur über die echte Route.
// Fallnummern: review/SK1/abnahmefaelle.md. Erwartete Beträge sind von Hand gerechnet (33103 76,06 €, ZZ 7,61 €).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, schliessen } from './absetzung-sperre.harness.mjs';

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

test('Fall 02: der Preis kommt aus der Originaldatei, nie aus der heutigen Verordnung', async () => {
  const z = await zehn();
  absetzen(z, 68.45);
  lage.db.prescriptions[0].heilmittel_position = 'X3102';    // heute 30 Minuten zu 57,06
  const r = await korrektur(z, [0]);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.match(seg('EHE')[0], /\+33103\+1,00\+76,06\+20261005\+7,61/);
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
  assert.match(teil.body.error, /Kasse nachfragen.*Nachforderung.*noch nicht/);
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
