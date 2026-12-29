// SN: Nachforderung (VKZ 02). Original über die echte Erstrechnung. Fallnummern: review/SN/abnahmefaelle.md.
// Von Hand gerechnet: 33102 57,06 €, 33103 76,06 €, Hausbesuch 39901 23,06 €, Zuzahlung 10 % je Einheit.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lage, rufe, stelle, podoVerordnung, physioVerordnung, schliessen } from './absetzung-sperre.harness.mjs';

const { fristEnde } = await import('./nachforderung.js');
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

const seg = (/** @type {string} */ tag) => (Object.entries(lage.dateien).filter(([p]) => p.endsWith('.dta')).at(-1)?.[1].toString('latin1') || '')
  .split("'").map(s => s.trim()).filter(s => s.startsWith(`${tag}+`));
const stand = () => ({ nummern: lage.nummern, dateien: Object.keys(lage.dateien).length, ab: lage.db.abrechnung.length, zeilen: lage.db.abrechnung_zeile.length });
const rx = () => lage.db.prescriptions[0];
const hausbesuch = (/** @type {number} */ i) => { rx().hausbesuch = true; rx().prescription_sessions[i].bookings = { id: `b${i}`, user_id: null, service_id: null, hausbesuch: true, services: null }; };
/** Erstrechnung, angenommen; die Verordnung wird danach geändert, als wäre beim Rechnen etwas vergessen worden.
 * @param {any} [mehr] @param {{ sector?: string, rezept?: any, pfad?: string, body?: any }} [o] */
async function erst(mehr = {}, o = {}) {
  baue([o.rezept || logo('v1', mehr)], o.sector);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  const r = await rufe('POST', o.pfad || '/abrechnung/create', o.body || { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  lage.db.abrechnung[0].status = 'accepted';
  return lage.db.abrechnung_zeile[0];
}
const posten = async (/** @type {any} */ z) => {
  const r = await rufe('GET', `/abrechnung/zeile/${z.id}/nachforderung`);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
/** Fordert alle freien Posten (oder die genannten) an. @param {any} z @param {any} [o] */
async function fordere(z, o = {}) {
  const v = await posten(z);
  const wahl = o.wahl ? o.wahl(v.posten) : v.posten.filter((/** @type {any} */ p) => !p.gesperrt);
  return rufe('POST', `/abrechnung/zeile/${z.id}/nachforderung`, { posten: wahl.map((/** @type {any} */ p) => p.key),
    gesehenCent: wahl.reduce((/** @type {number} */ a, /** @type {any} */ p) => a + Math.round(p.einzelbetrag * 100) * p.anzahl, 0), bestaetigt: true, ...o.body });
}
/** Abgelehnt, ohne Nummer, Datei oder Zeile. @param {() => Promise<any>} lauf @param {number} status @param {string} code */
async function haelt(lauf, status, code) {
  const vorher = stand();
  const r = await lauf();
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code, JSON.stringify(r.body));
  assert.deepEqual(stand(), vorher);
  return r;
}
const kurz = (/** @type {any[]} */ liste) => liste.map(p => `${p.datum} ${p.positionsnummer} ${p.anzahl}x ${p.einzelbetrag} ${p.zuzahlung}${p.gesperrt ? ` ${p.gesperrt}` : ''}`);
function absetzen(z, betrag) {
  Object.assign(z, { status: betrag < Number(z.netto_eur) ? 'teilabgesetzt' : 'abgesetzt', absetzung_eur: betrag, absetzung_grund: 'Einheit gestrichen', absetzung_am: '2026-12-20' });
  Object.assign(rx(), { abrechnung_status: betrag < Number(z.netto_eur) ? 'teilabsetzung' : 'rejected', absetzung_betrag: betrag });
}
const korrektur = (/** @type {any} */ z, /** @type {number[] | null} */ wahl) => rufe('POST', '/abrechnung/korrektur',
  { zeilenIds: [z.id], grund: 'Test', ...(wahl ? { auswahl: { [z.id]: wahl.map(i => ({ i })) } } : {}) });

test('Doppelforderung: nichts vergessen heißt kein Posten, weder vor noch nach der Nachforderung', async () => {
  const z = await erst();
  assert.deepEqual((await posten(z)).posten, []);
  hausbesuch(0);
  assert.equal((await fordere(z)).status, 200);
  assert.deepEqual((await posten(z)).posten, []);
  await haelt(() => rufe('POST', `/abrechnung/zeile/${z.id}/nachforderung`, { posten: ['2026-10-05|39901||2306|231'], gesehenCent: 2306, bestaetigt: true }), 409, 'STAND_GEAENDERT');
});

test('Fall 05: gekürzter Termin nie über 02, auch nach der 04 nicht; andere Termine bleiben frei', async () => {
  const z = await erst({ heilmittel_position: 'X3102' });
  absetzen(z, 51.35);                                   // 57,06 − 5,71: ein Termin
  assert.equal((await korrektur(z, [0])).status, 200);
  lage.db.abrechnung.at(-1).status = 'accepted';
  await haelt(() => rufe('GET', `/abrechnung/zeile/${lage.db.abrechnung_zeile.at(-1).id}/nachforderung`), 422, 'KEINE_ERSTRECHNUNG');
  rx().heilmittel_position = 'X3103';                    // tatsächlich waren es 45 Minuten
  const p = (await posten(z)).posten;
  assert.deepEqual(p.map((/** @type {any} */ x) => x.gesperrt), ['GEKUERZT', ...Array(9).fill(null)]);
  await haelt(() => fordere(z, { wahl: (/** @type {any[]} */ l) => l }), 422, 'GEKUERZT');
});

test('Fall 05, 06: gekürzt ohne 04: berechnete Positionen gesperrt, vergessener Hausbesuch am selben Tag frei; danach geht die 04', async () => {
  const z = await erst({ prescription_sessions: termine(reihe(9)) });
  absetzen(z, 68.45);
  hausbesuch(0);
  rx().prescription_sessions.push({ ...rx().prescription_sessions[1], id: 'sx', session_number: 10, done_at: '2026-11-12T09:00:00Z', bookings: null });
  assert.deepEqual(kurz((await posten(z)).posten), ['2026-10-05 39901 1x 23.06 2.31', '2026-11-12 33103 1x 76.06 7.61']);
  const r = await fordere(z, { wahl: (/** @type {any[]} */ l) => l.filter(p => p.positionsnummer === '39901') });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 1);
  const k = await korrektur(z, [0]);
  assert.equal(k.status, 200, JSON.stringify(k.body));   // die offene 02 sperrt die Korrektur der 01 nicht
  assert.equal(seg('EHE').length, 1);
  assert.match(seg('EHE')[0], /\+33103\+1,00\+76,06\+/);
});

test('Kürzung nicht ablesbar (Rest bewusst nicht gefordert): jede berechnete Position gesperrt', async () => {
  const z = await erst({ heilmittel_position: 'X3102' });
  absetzen(z, 102.7);                                    // zwei Termine abgesetzt, nur einer erneut gefordert
  assert.equal((await rufe('POST', '/abrechnung/korrektur', { zeilenIds: [z.id], grund: 'Test', restBestaetigt: true, auswahl: { [z.id]: [{ i: 0 }] } })).status, 200);
  rx().heilmittel_position = 'X3103';
  assert.deepEqual((await posten(z)).posten.map((/** @type {any} */ x) => x.gesperrt), ['GEKUERZT', ...Array(9).fill('KUERZUNG_UNBEKANNT')]);
});

test('Ganz abgesetzt: erst die 04; danach ist Vergessenes frei, und die 04 nimmt Nachgefordertes nicht noch einmal mit', async () => {
  const z = await erst();
  absetzen(z, 674.5);
  hausbesuch(0);
  assert.deepEqual((await posten(z)).posten.map((/** @type {any} */ p) => p.gesperrt), ['ERST_KORREKTUR']);
  Object.assign(rx().prescription_sessions[0], { bookings: null });
  assert.equal((await korrektur(z, null)).status, 200);
  hausbesuch(0);
  assert.deepEqual(kurz((await posten(z)).posten), ['2026-10-05 39901 1x 23.06 2.31']);
});

test('Ganze 04 nach einer 02: Positionen aus der Originaldatei, das Nachgeforderte bleibt draußen', async () => {
  const z = await erst();
  hausbesuch(0);
  assert.equal((await fordere(z)).status, 200);
  absetzen(z, 674.5);
  const r = await korrektur(z, null);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('EHE').length, 10);
  assert.ok(!seg('EHE').some(s => s.includes('39901')));
});

test('Doppelforderung: offene 02 verhindert eine neue Erstrechnung', async () => {
  const z = await erst();
  hausbesuch(0);
  assert.equal((await fordere(z)).status, 200);
  absetzen(z, 674.5);
  await rufe('POST', `/abrechnung/zeile/${z.id}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' });
  Object.assign(rx(), { abrechnung_status: 'bereit', abrechnung_id: null, absetzung_betrag: null });
  await haelt(() => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] }), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
});

test('Abgesetzte 02: keine Korrektur, kein VKZ 01, keine Verordnungsänderung; die 01 bleibt korrigierbar', async () => {
  const z = await erst();
  hausbesuch(0);
  assert.equal((await fordere(z)).status, 200);
  const nach = lage.db.abrechnung_zeile.at(-1);
  Object.assign(nach, { status: 'abgesetzt', absetzung_eur: 20.75, absetzung_grund: 'x', absetzung_am: '2026-12-20' });
  await haelt(() => korrektur(nach, null), 422, 'NACHFORDERUNG_ABGESETZT');
  await haelt(() => rufe('POST', `/abrechnung/zeile/${nach.id}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' }), 422, 'NACHFORDERUNG_ABGESETZT');
  await haelt(() => rufe('GET', `/abrechnung/zeile/${nach.id}/positionen`), 422, 'NACHFORDERUNG_ABGESETZT');
  const zeilen = await rufe('GET', `/abrechnung/${nach.abrechnung_id}/zeilen`);
  assert.equal(zeilen.body.zeilen[0].korrektur_sperre.code, 'NACHFORDERUNG_ABGESETZT');
  absetzen(z, 68.45);
  const k = await korrektur(z, [1]);
  assert.equal(k.status, 200, JSON.stringify(k.body));
  assert.equal(nach.status, 'abgesetzt');
});

test('Fall 01, 10, 17, 23: vergessener Hausbesuch: eigene 02 mit URI, ohne Gebühr; Verordnung und Ursprung unverändert', async () => {
  const z = await erst();
  const [, nummer, datum] = seg('REC')[0].split('+');
  hausbesuch(0);
  const vorher = [JSON.stringify(rx()), JSON.stringify(z), JSON.stringify(lage.db.abrechnung[0])];
  const r = await fordere(z);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('FKT')[0].split('+')[1], '02');
  assert.equal(seg('URI')[0], `URI+441234561+${nummer.split(':')[0]}:${nummer.split(':')[1]}+${datum}+v1`);
  assert.equal(seg('EHE').length, 1);
  assert.match(seg('EHE')[0], /^EHE\+23:00501\+39901\+1,00\+23,06\+20261005\+2,31$/);
  assert.equal(seg('BES')[0], 'BES+23,06+2,31+2,31+0,00');
  assert.deepEqual([JSON.stringify(rx()), JSON.stringify(z), JSON.stringify(lage.db.abrechnung[0])], vorher);
  const ab = lage.db.abrechnung.at(-1), neu = lage.db.abrechnung_zeile.at(-1);
  assert.deepEqual([ab.verarbeitungskennzeichen, ab.total_eur, ab.zuzahlung_total, neu.netto_eur, neu.prescription_id], ['02', 23.06, 2.31, 20.75, 'v1']);
});

test('Fall 02, 10: 30 statt 45 Minuten: Differenz 19,00 € je Einheit, Zuzahlung 1,90 €', async () => {
  const z = await erst({ heilmittel_position: 'X3102' });
  rx().heilmittel_position = 'X3103';
  assert.deepEqual(kurz((await posten(z)).posten), reihe(10).map(t => `${t} 33103 1x 19 1.9`));
  const r = await fordere(z);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('BES')[0], 'BES+190,00+19,00+19,00+0,00');
  assert.deepEqual((await posten(z)).posten, []);
});

test('Fall 03: zwei fehlende Einheiten, nur sie gehen hinaus', async () => {
  const z = await erst({ prescription_sessions: termine(reihe(8)) });
  rx().prescription_sessions = termine(reihe(10));
  assert.equal((await fordere(z)).status, 200);
  assert.equal(seg('EHE').length, 2);
  assert.equal(seg('BES')[0], 'BES+152,12+15,22+15,22+0,00');
});

test('Fall 12: Kind: keine Zuzahlung', async () => {
  const z = await erst({ heilmittel_position: 'X3102', leads: { ...LEAD, geburtsdatum: '2012-05-05' } });
  rx().heilmittel_position = 'X3103';
  assert.equal((await fordere(z)).status, 200);
  assert.match(seg('BES')[0], /^BES\+190,00(\+0,00)*$/);
  assert.ok(seg('EHE').every(e => /\+19,00\+\d{8}(\+0,00)?$/.test(e)), seg('EHE')[0]);
});

test('Befreit seit der Rechnung: die Akte passt nicht mehr, Halt', async () => {
  const z = await erst({ heilmittel_position: 'X3102' });
  Object.assign(rx(), { heilmittel_position: 'X3103', zuzahlung_befreit: true });
  const p = (await posten(z)).posten;
  assert.ok(p.every((/** @type {any} */ x) => x.gesperrt === 'ZUZAHLUNG_UNKLAR'), JSON.stringify(p));
  await haelt(() => fordere(z, { wahl: (/** @type {any[]} */ l) => l }), 422, 'ZUZAHLUNG_UNKLAR');
});

test('Fall 15: zu viel berechnet: kein Posten, Hinweis', async () => {
  const z = await erst();
  rx().heilmittel_position = 'X3102';
  const v = await posten(z);
  assert.deepEqual(v.posten, []);
  assert.equal(v.zuViel.length, 10);
});

test('Verschobener Termin ist keine vergessene Leistung', async () => {
  const z = await erst();
  rx().prescription_sessions[0].done_at = '2026-11-20T09:00:00Z';
  const v = await posten(z);
  assert.deepEqual(v.posten.map((/** @type {any} */ p) => p.gesperrt), ['UNKLAR']);
  await haelt(() => fordere(z, { wahl: (/** @type {any[]} */ l) => l }), 422, 'UNKLAR');
});

test('Fall 08: Behandlung nach dem Rechnungsdatum: keine Nachforderung', async () => {
  const z = await erst({ prescription_sessions: termine(reihe(9)) });
  rx().prescription_sessions.push({ ...rx().prescription_sessions[0], id: 'sx', session_number: 10, done_at: '2027-03-01T09:00:00Z' });
  assert.deepEqual((await posten(z)).posten.map((/** @type {any} */ p) => p.gesperrt), ['NACH_RECHNUNG']);
});

test('Fall 09, 18: nicht angenommen, Testdatei als Ursprung, Originaldatei fehlt: Halt ohne Nummer', async () => {
  const z = await erst();
  hausbesuch(0);
  lage.db.abrechnung[0].status = 'gesendet';
  await haelt(() => rufe('GET', `/abrechnung/zeile/${z.id}/nachforderung`), 422, 'NICHT_ANGENOMMEN');
  lage.db.abrechnung[0].status = 'accepted';
  lage.db.abrechnung[0].dta_sha256 = 'f'.repeat(64);
  await haelt(() => rufe('GET', `/abrechnung/zeile/${z.id}/nachforderung`), 422, 'URSPRUNG_NICHT_LESBAR');
});

test('Testlauf auf echten Beleg: ändert nichts und sperrt die echte Nachforderung nicht; Test-Ursprung nie echt', async () => {
  const z = await erst();
  hausbesuch(0);
  lage.db.terapeut_zertifikat[0].betriebsart = 'test';
  const vorher = JSON.stringify(rx());
  assert.equal((await fordere(z)).status, 200);
  assert.equal(JSON.stringify(rx()), vorher);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  assert.equal((await fordere(z)).status, 200);
  lage.db.abrechnung[0].betriebsart = 'test';
  hausbesuch(1);
  await haelt(() => fordere(z), 422, 'URSPRUNG_TESTDATEI');
});

test('Rückfrage, Auswahl und Betrag: ohne Bestätigung 428, fremde Werte abgelehnt', async () => {
  const z = await erst();
  hausbesuch(0);
  await haelt(() => fordere(z, { body: { bestaetigt: 'true' } }), 428, 'NACHFORDERUNG_BESTAETIGEN');
  for (const posten_ of [[], ['toString'], [0], 'x', ['2026-10-05|39901||2306|231', '2026-10-05|39901||2306|231']]) {
    const r = await rufe('POST', `/abrechnung/zeile/${z.id}/nachforderung`, { posten: posten_, gesehenCent: 2306, bestaetigt: true });
    assert.ok([409, 422].includes(r.status), JSON.stringify([posten_, r.status, r.body]));
  }
  await haelt(() => fordere(z, { body: { gesehenCent: 1 } }), 409, 'STAND_GEAENDERT');
  assert.equal(lage.db.abrechnung.length, 1);
});

test('Fall 20, 21: zwei gleichzeitige Klicks: genau eine Datei', async () => {
  const z = await erst();
  hausbesuch(0);
  /** @type {Array<() => void>} */ const warten = [];
  lage.stoerung = (m, t) => (m === 'POST' && t === 'abrechnung' && warten.length < 2       // danach schreibt der Verlierer noch die verworfene Nummer
    ? new Promise(weiter => { warten.push(() => weiter(null)); if (warten.length === 2) warten.forEach(w => w()); }) : null);
  const [a, b] = await Promise.all([fordere(z), fordere(z)]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409], JSON.stringify([a.body, b.body]));
  assert.equal(lage.db.abrechnung_zeile.length, 2);
});

test('Speichern scheitert (Datei-Kopf, neuer Beleg): verworfen, kein 200, der zweite Versuch geht', async () => {
  for (const stoerung of [(/** @type {string} */ m, /** @type {string} */ t) => m === 'POST' && t === 'abrechnung_zeile',
    (/** @type {string} */ m, /** @type {string} */ t, /** @type {any} */ d) => m === 'PATCH' && t === 'abrechnung' && !!d.storage_path]) {
    const z = await erst();
    hausbesuch(0);
    lage.stoerung = (m, t, d) => (stoerung(m, t, d) ? 'Verbindung weg' : null);
    const r = await fordere(z);
    assert.equal(r.status, 500, JSON.stringify(r.body));
    assert.equal(lage.db.abrechnung.at(-1).status, 'verworfen');
    lage.stoerung = null;
    assert.equal((await fordere(z)).status, 200);
  }
});

test('Fall 25, 26: fremder Mandant 404, ohne Recht „Abrechnung“ 403', async () => {
  const z = await erst();
  hausbesuch(0);
  z.owner_id = 'fremd';
  assert.equal((await rufe('GET', `/abrechnung/zeile/${z.id}/nachforderung`)).status, 404);
  z.owner_id = 'inhaber';
  lage.nutzer = 'mitarbeiter';
  lage.db.profiles.push({ id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' });
  lage.db.employee_business_assignments = [];
  for (const m of ['GET', 'POST']) {
    await haelt(() => rufe(m, `/abrechnung/zeile/${z.id}/nachforderung`, m === 'POST' ? { posten: ['x'] } : undefined), 403, 'KEINE_BERECHTIGUNG');
  }
});

test('Bereiche: Physio, Ergo und Podologie fordern eine vergessene Einheit ohne Gebühr nach', async () => {
  for (const [sector, bauen] of /** @type {Array<[string, () => any]>} */ ([
    ['physiotherapy', () => physioVerordnung('v1')],
    ['ergotherapie', () => ({ ...physioVerordnung('v1'), therapie_bereich: 'ergo', heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', icd10: 'M19.04', diagnosegruppe: 'SB1' })],
    ['podologie', () => podoVerordnung('v1')]])) {
    const rezept = { ...bauen(), status: 'confirmed', abrechnung_id: null, abrechnung_status: 'bereit', ausstellungsdatum: '2026-08-25', belegnummer: 'v1' };
    const podo = sector === 'podologie';
    let z;
    if (podo) {
      stelle([rezept], []); lage.db.abrechnung = []; lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
      const spaeter = lage.db.podologie_behandlungen.pop();
      const c = await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true });
      assert.equal(c.status, 200, JSON.stringify(c.body));
      lage.db.abrechnung[0].status = 'accepted'; [z] = lage.db.abrechnung_zeile;
      lage.db.podologie_behandlungen.push(spaeter);
    } else {
      const letzte = rezept.prescription_sessions.pop();
      z = await erst({}, { sector, rezept });
      rx().prescription_sessions.push(letzte);
    }
    const v = await posten(z);
    assert.equal(v.posten.length, 1, `${sector}: ${JSON.stringify(v)}`);
    const r = await fordere(z);
    assert.equal(r.status, 200, `${sector}: ${JSON.stringify(r.body)}`);
    assert.equal(seg('EHE').length, 1, sector);
    assert.equal(seg('FKT')[0].split('+')[1], '02', sector);
    const bes = seg('BES')[0].split('+');
    assert.equal(bes[4], '0,00', `${sector}: keine Gebühr`);
    assert.deepEqual((await posten(z)).posten, [], sector);
  }
});

test('Frist: neun Kalendermonate ab Monatsende des Abschlusses', () => {
  assert.equal(fristEnde('2026-10-05'), '2027-07-31');
  assert.equal(fristEnde('2026-05-31'), '2027-02-28');
});

test('Fall 11: 2027, 45 statt 30 Minuten: Differenz 19,00 €, Zuzahlung 1,90 €, keine 15 € Gebühr', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2027-03-01T10:00:00Z') });
  const z = await erst({ heilmittel_position: 'X3102', ausstellungsdatum: '2027-01-02',
    prescription_sessions: termine(reihe(1, '2027-01-04')), anzahl_einheiten: 1 });
  rx().heilmittel_position = 'X3103';
  assert.deepEqual(kurz((await posten(z)).posten), ['2027-01-04 33103 1x 19 1.9']);
  const r = await fordere(z);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('BES')[0], 'BES+19,00+1,90+1,90+0,00');
});

test('Verordnete Gruppe ohne Gruppentermin: Erstrechnung, Vorprüfung, 02 und 04 halten an, keine Nummer, keine Datei', async () => {
  const code = 'LOGO_GRUPPE_OHNE_TERMIN';
  const gruppe = { heilmittel: 'Gruppentherapie', heilmittel_position: 'X3222' };
  for (const bookings of [null, { id: 'b', is_group: false, group_parent_id: null, hausbesuch: false, services: null }]) {
    baue([logo('v1', { ...gruppe, prescription_sessions: termine(reihe(10)).map(s => ({ ...s, bookings })) }), logo('v2')]);
    await haelt(() => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] }), 422, code);
    const v = await rufe('POST', '/abrechnung/preflight', { prescriptionIds: ['v1', 'v2'] });
    assert.equal(v.status, 200, JSON.stringify(v.body));
    assert.deepEqual(v.body.mapFehler.filter((/** @type {any} */ m) => m.severity === 'stop').map((/** @type {any} */ m) => [m.prescriptionId, m.code]), [['v1', code]]);
  }
  // Kam das Original (vor diesem Halt oder als Einzel) schon in die Kasse, hält auch der zweite Weg an.
  const z = await erst();
  Object.assign(rx(), gruppe);
  await haelt(() => rufe('GET', `/abrechnung/zeile/${z.id}/nachforderung`), 422, code);
  await haelt(() => rufe('POST', `/abrechnung/zeile/${z.id}/nachforderung`, { posten: ['2026-10-05|33222||4185|419'], gesehenCent: 4185, bestaetigt: true }), 422, code);
  absetzen(z, 68.45);
  await haelt(() => korrektur(z, [0]), 422, code);
  absetzen(z, 674.5);
  await haelt(() => korrektur(z, null), 422, code);
});

test('Fall 13: Befreiung ab Serienmitte: Differenz vor der Befreiung mit Zuzahlung, danach ohne', async () => {
  baue([logo('v1', { heilmittel_position: 'X3102', prescription_sessions: termine(reihe(6)), anzahl_einheiten: 6 })]);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  lage.db.zuzahlung_befreiung = [{ id: 'b', owner_id: 'inhaber', patient_id: 'p', jahr: 2026, befreit_ab: '2026-10-16', befreit_bis: '2026-12-31' }];
  const c = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
  assert.equal(c.status, 200, JSON.stringify(c.body));
  lage.db.abrechnung[0].status = 'accepted';
  rx().heilmittel_position = 'X3103';
  const z = lage.db.abrechnung_zeile[0];
  assert.deepEqual((await posten(z)).posten.map((/** @type {any} */ p) => p.zuzahlung), [1.9, 1.9, 1.9, 0, 0, 0]);
  const r = await fordere(z);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(seg('BES')[0].split('+')[2], '5,70');
});

test('Nach verworfenem und geglücktem Versuch geht die nächste Nachforderung', async () => {
  const z = await erst();
  hausbesuch(0);
  lage.stoerung = (m, t) => (m === 'POST' && t === 'abrechnung_zeile' ? 'Verbindung weg' : null);
  assert.equal((await fordere(z)).status, 500);
  lage.stoerung = null;
  assert.equal((await fordere(z)).status, 200);
  hausbesuch(1);
  const r = await fordere(z);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

/** Kasse hat die Datei beantwortet: Kopf `rejected`. */
const abgewiesen = () => { lage.db.abrechnung[0].status = 'rejected'; };
const nachbar = (/** @type {any} */ z, /** @type {any} */ mehr) => lage.db.abrechnung_zeile.push({ ...z, id: 'n', prescription_id: 'v2', ...mehr });

test('B1: rejected mit Kürzung am eigenen oder am Nachbarbeleg zählt als angenommen, ohne Betrag nicht', async () => {
  for (const fall of ['ohne', 'eigen', 'nachbar', 'nachgereicht']) {
    const z = await erst();
    hausbesuch(0);
    abgewiesen();
    if (fall === 'eigen') absetzen(z, 68.45);
    if (fall === 'nachbar') nachbar(z, { status: 'teilabgesetzt', absetzung_eur: 10 });
    if (fall === 'nachgereicht') nachbar(z, { status: 'nachgereicht', absetzung_eur: null });
    if (fall === 'ohne') await haelt(() => rufe('GET', `/abrechnung/zeile/${z.id}/nachforderung`), 422, 'NICHT_ANGENOMMEN');
    else assert.ok((await posten(z)).posten.length, fall);
  }
});

test('B4: Frist nur aus Tagen bis zum Rechnungsdatum; vorbei heißt abgelaufen, nicht gesperrt', async (t) => {
  const z = await erst({ prescription_sessions: termine(reihe(9)) });
  rx().prescription_sessions.push({ ...rx().prescription_sessions[0], id: 'sx', session_number: 10, done_at: '2027-03-01T09:00:00Z' });
  const v = await posten(z);
  assert.deepEqual([v.frist, v.fristAbgelaufen], [fristEnde(reihe(9).at(-1)), false]);
  hausbesuch(0);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2028-01-10T10:00:00Z') });
  const spaet = await posten(z);
  assert.equal(spaet.fristAbgelaufen, true);
  assert.ok(spaet.posten.some((/** @type {any} */ p) => !p.gesperrt));
});

/** Erstrechnung plus 02 in Erprobung, die 02 ist versendet. */
async function versendet() {
  const z = await erst();
  hausbesuch(0);
  assert.equal((await fordere(z)).status, 200);
  const ab = lage.db.abrechnung.at(-1);
  ab.status = 'gesendet';
  lage.db.abrechnung_zahlung = [];
  return { z, ab, nach: lage.db.abrechnung_zeile.at(-1) };
}
const frei = (/** @type {string} */ id, body = { bestaetigt: true }) => rufe('POST', `/abrechnung/${id}/nachforderung-abgewiesen`, body);

test('B3: abgewiesene 02 wird freigegeben; danach neue 02 mit neuer Nummer und URI auf die 01', async () => {
  const { z, ab } = await versendet();
  const [, ersteUri] = [seg('REC')[0], seg('URI')[0]];
  const nummern = Object.keys(lage.dateien).length, vergeben = lage.nummern;
  await haelt(() => frei(ab.id, {}), 428, 'ABWEISUNG_BESTAETIGEN');
  const r = await frei(ab.id);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(ab.status, 'verworfen');
  assert.match(ab.verwerfungsgrund, /^ANNAHMESTELLE_ABGEWIESEN/);
  assert.equal(Object.keys(lage.dateien).length, nummern, 'Datei bleibt');
  const zweite = await fordere(z);
  assert.equal(zweite.status, 200, JSON.stringify(zweite.body));
  assert.ok(lage.nummern > vergeben, 'neue Nummer');          // die Attrappe liefert immer dieselbe Zahl
  assert.notEqual(zweite.body.abrechnungId, ab.id);
  assert.equal(seg('URI')[0], ersteUri);
  assert.equal(seg('FKT')[0].split('+')[1], '02');
});

test('B3: Betrag, Zahlung, falscher Stand, falsche Datei, fremd oder ohne Recht: keine Freigabe', async () => {
  for (const [code, status, stoeren] of /** @type {Array<[string, number, (x: any) => void]>} */ ([
    ['NACHFORDERUNG_MIT_GELD', 409, ({ nach }) => { nach.absetzung_eur = 1; }],
    ['NACHFORDERUNG_MIT_GELD', 409, ({ nach }) => { nach.status = 'akzeptiert'; }],
    ['NACHFORDERUNG_MIT_GELD', 409, ({ ab }) => { lage.db.abrechnung_zahlung = [{ id: 'z', owner_id: 'inhaber', abrechnung_id: ab.id, betrag_eur: 1 }]; }],
    ['STAND_GEAENDERT', 409, ({ ab }) => { ab.status = 'paid'; }],
    ['STAND_GEAENDERT', 409, ({ ab }) => { ab.status = 'accepted'; }],
    ['KEINE_NACHFORDERUNG', 422, ({ ab }) => { ab.betriebsart = 'test'; }],
    ['KEINE_NACHFORDERUNG', 422, ({ ab }) => { ab.verarbeitungskennzeichen = '01'; }],
    ['NICHT_GEFUNDEN', 404, ({ ab }) => { ab.owner_id = 'fremd'; }]])) {
    const x = await versendet();
    stoeren(x);
    const vorher = x.ab.status;
    await haelt(() => frei(x.ab.id), status, code);
    if (code === 'NACHFORDERUNG_MIT_GELD') await haelt(() => frei(x.ab.id, {}), status, code);   // nicht erst rückfragen
    assert.equal(x.ab.status, vorher);
  }
  const { ab } = await versendet();
  lage.nutzer = 'mitarbeiter';
  lage.db.profiles.push({ id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' });
  lage.db.employee_business_assignments = [];
  await haelt(() => frei(ab.id), 403, 'KEINE_BERECHTIGUNG');
});

test('B3: Zahlung während der Freigabe: zurückgedreht und gemeldet; danach erfasstes Geld zählt wieder als gefordert', async () => {
  const { z, ab } = await versendet();
  lage.stoerung = (m, t, d) => {
    if (m === 'PATCH' && t === 'abrechnung' && d.status === 'verworfen') lage.db.abrechnung_zahlung.push({ id: 'z', owner_id: 'inhaber', abrechnung_id: ab.id, betrag_eur: 1 });
    return null;
  };
  const r = await frei(ab.id);
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(r.body.code, 'NACHFORDERUNG_MIT_GELD');
  assert.equal(ab.status, 'gesendet');
  lage.stoerung = null;
  lage.db.abrechnung_zahlung = [];
  assert.equal((await frei(ab.id)).status, 200);
  lage.db.abrechnung_zahlung = [{ id: 'z', owner_id: 'inhaber', abrechnung_id: ab.id, betrag_eur: 1 }];
  assert.deepEqual((await posten(z)).posten, []);
});
