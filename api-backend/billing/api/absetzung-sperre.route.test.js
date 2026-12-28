// SK0: Eine Teilabsetzung darf auf keinem Weg die schon bezahlten Termine noch einmal fordern. Echte Router, siehe Harness.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
const KASSE = '108310400';
/** @param {string} id @param {any} [extra] */
const physio = (id, extra = {}) => { const rx = physioVerordnung(id); return { rx, z: zeileZu(rx, extra) }; };
/** @param {string} id @param {number | null} absetzung @param {any} [extraRx] */
const podo = (id, absetzung, extraRx = {}) => {
  const rx = { ...podoVerordnung(id), absetzung_betrag: absetzung || null, ...extraRx };
  return { rx, z: zeileZu(rx, { brutto_eur: 108.3, zuzahlung_eur: 20.83, netto_eur: 87.47, absetzung_eur: absetzung }) };
};
/** @param {...{ rx: any, z: any }} faelle */
const stelleFaelle = (...faelle) => stelle(faelle.map(f => f.rx), faelle.map(f => f.z));
/** @param {string[]} ids @param {any} [mehr] */
const korrektur = (ids, mehr = {}) => rufe('POST', '/abrechnung/korrektur', { zeilenIds: ids.map(i => `z-${i}`), grund: 'Test', ...mehr });
/** @param {string} id @param {any} body */
const status = (id, body) => rufe('PATCH', `/verordnung/${id}/abrechnungsstatus`, body);
/** @param {any} r @param {number} st @param {string} [code] */
const abgelehnt = (r, st, code) => {
  assert.equal(r.status, st, JSON.stringify(r.body));
  if (code) assert.equal(r.body.code, code);
  assert.equal(lage.nummern, 0, 'keine Nummer verbraucht');
  assert.deepEqual(lage.geschrieben, [], 'nichts geschrieben');
  assert.deepEqual(Object.keys(lage.dateien), []);
};

const BETRAEGE = /** @type {Array<[string, any, string]>} */ ([
  ['Teilbetrag', 26.67, 'TEILABSETZUNG_NICHT_UNTERSTUETZT'], ['ein Cent zu wenig', 70, 'TEILABSETZUNG_NICHT_UNTERSTUETZT'],
  ['0', 0, 'ABSETZUNG_BETRAG_FEHLT'], ['null', null, 'ABSETZUNG_BETRAG_FEHLT'], ['über Kassenanteil', 70.02, 'ABSETZUNG_BETRAG_ZU_HOCH'],
]);
for (const [name, betrag, code] of BETRAEGE) {
  test(`Korrektur Physio, ${name}: 422, keine Nummer, kein Schreiben`, async () => {
    stelleFaelle(physio('v1', { absetzung_eur: betrag }));
    const r = await korrektur(['v1']);
    // SK1: Teilabsetzung geht mit Auswahl; ohne Auswahl hält die Korrektur weiter an.
    abgelehnt(r, 422, code === 'TEILABSETZUNG_NICHT_UNTERSTUETZT' ? 'AUSWAHL_FEHLT' : code);
    assert.match(r.body.error, /B-v1/);
    assert.doesNotMatch(r.body.error, /Papier|VKZ 01/);
  });
  test(`VKZ 01 vorbereiten, ${name}: 422, Verordnung bleibt abgesetzt`, async () => {
    stelleFaelle(physio('v1', { absetzung_eur: betrag }));
    abgelehnt(await rufe('POST', '/abrechnung/zeile/z-v1/vkz01-ausnahme', { grund: 'datei_abgewiesen' }), 422, code);
  });
  test(`Neue Erstrechnung Physio über „bereit", ${name}: 422`, async () => {
    const f = physio('v1', { absetzung_eur: betrag });
    Object.assign(f.rx, { abrechnung_status: 'bereit', status: 'confirmed' });
    stelleFaelle(f);
    abgelehnt(await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] }), 422, code);
  });
}

test('Korrektur Podologie: Teilbetrag, 0 und null gesperrt', async () => {
  for (const [betrag, code] of /** @type {Array<[number | null, string]>} */ ([[29.16, 'AUSWAHL_FEHLT'], [0, 'ABSETZUNG_BETRAG_FEHLT'], [null, 'ABSETZUNG_BETRAG_FEHLT']])) {
    stelleFaelle(podo('v1', betrag));
    abgelehnt(await korrektur(['v1']), 422, code);
  }
});

test('Mehrere Belege, einer teilabgesetzt: alles gesperrt, der Beleg wird genannt', async () => {
  stelleFaelle(physio('v1', { absetzung_eur: 70.01 }), physio('v2', { absetzung_eur: 26.67 }), physio('v3', { absetzung_eur: 70.01 }));
  const r = await korrektur(['v1', 'v2', 'v3']);
  abgelehnt(r, 422, 'AUSWAHL_FEHLT');
  assert.match(r.body.error, /B-v2/);
});

test('Volle Absetzung Physio: Korrektur läuft wie bisher, 70,01 € mit drei Leistungszeilen', async () => {
  stelleFaelle(physio('v1', { absetzung_eur: 70.01 }));
  const r = await korrektur(['v1']);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(lage.nummern, 2);
  const dta = Object.entries(lage.dateien).find(([p]) => p.endsWith('.dta'))?.[1].toString('latin1') || '';
  assert.equal(dta.match(/EHE\+/g)?.length, 3);
  assert.match(dta, /70,01/);
});

test('Volle Absetzung Podologie mit eingetragenem Betrag: Korrektur läuft ohne Rückfrage, der Betrag wandert nicht mit', async () => {
  stelleFaelle(podo('v1', 87.47));
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung'; // eine Testdatei fasst die Verordnung nicht an (G9)
  const r = await korrektur(['v1']);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(lage.db.prescriptions[0].absetzung_betrag, null);
  assert.equal(lage.db.abrechnung_zeile[0].absetzung_eur, 87.47, 'die Geschichte bleibt am Beleg');
});

test('Podologie, alter geratener Betrag: einmal bestätigen, sonst 428 ohne Nummer', async () => {
  const bau = () => { const f = podo('v1', 87.47); f.rx.absetzung_betrag = null; stelleFaelle(f); };
  bau();
  abgelehnt(await korrektur(['v1']), 428, 'ABSETZUNG_BETRAG_BESTAETIGEN');
  assert.equal((await korrektur(['v1'], { betragBestaetigt: true })).status, 200);
  const teil = podo('v1', 29.16);
  stelleFaelle(teil);
  abgelehnt(await korrektur(['v1'], { betragBestaetigt: true }), 422, 'AUSWAHL_FEHLT');
});

test('Verordnung steht schon in einer neueren Abrechnung: keine zweite volle Forderung', async () => {
  const f = physio('v1', { absetzung_eur: 70.01 });
  Object.assign(f.rx, { abrechnung_id: 'ab-neu', abrechnung_status: 'in_abrechnung' });
  stelleFaelle(f);
  abgelehnt(await korrektur(['v1']), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
});

test('Fremder Mandant: weiter 404 auf allen drei Belegwegen', async () => {
  stelleFaelle(physio('v1', { absetzung_eur: 26.67, owner_id: 'fremd' }));
  abgelehnt(await korrektur(['v1']), 404);
  abgelehnt(await rufe('POST', '/abrechnung/zeile/z-v1/vkz01-ausnahme', { grund: 'datei_abgewiesen' }), 404);
  abgelehnt(await rufe('PATCH', '/abrechnung/zeile/z-v1/absetzung', { betragEur: 70.01, grund: 'Schreiben' }), 404);
});

test('VKZ 01: nur mit einem der zwei Gründe, dann läuft es bei voller Absetzung', async () => {
  stelleFaelle(physio('v1', { absetzung_eur: 70.01 }));
  for (const grund of [undefined, '', 'Urbelege fehlten', 'toString']) {
    abgelehnt(await rufe('POST', '/abrechnung/zeile/z-v1/vkz01-ausnahme', { grund }), 422, 'VKZ01_GRUND_FEHLT');
  }
  assert.equal((await rufe('POST', '/abrechnung/zeile/z-v1/vkz01-ausnahme', { grund: 'urbelege_fehlten' })).status, 200);
  assert.equal(lage.db.prescriptions[0].abrechnung_status, 'bereit');
  const neu = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
  assert.notEqual(neu.body.code, 'ABSETZUNG_BETRAG_FEHLT', JSON.stringify(neu.body));
  assert.notEqual(neu.body.code, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
});

test('Neue Erstrechnung Podologie aus abgesetzt, teilabgesetzt oder bereit: Teilbetrag gesperrt', async () => {
  for (const abrechnung_status of ['rejected', 'teilabsetzung', 'bereit']) {
    stelleFaelle(podo('v1', 29.16, { abrechnung_status, ...(abrechnung_status === 'bereit' ? { absetzung_betrag: null } : {}) }));
    abgelehnt(await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true }), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
  }
  const { rx } = podo('v1', 87.47);
  stelle([rx], []);
  abgelehnt(await rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'] }), 422, 'ABSETZUNG_BETRAG_FEHLT');
});

test('Status „abgesetzt" ohne Betrag: nichts geraten, der Beleg bleibt bei 0 und gesperrt', async () => {
  const f = podo('v1', 0, { abrechnung_status: 'gesendet' });
  Object.assign(f.z, { status: 'eingereicht', absetzung_grund: null });
  stelleFaelle(f);
  assert.equal((await status('v1', { status: 'abgesetzt', grund: 'Schreiben der Kasse' })).status, 200);
  assert.equal(lage.db.abrechnung_zeile[0].status, 'abgesetzt');
  assert.equal(lage.db.abrechnung_zeile[0].absetzung_eur, 0);
  lage.geschrieben.length = 0;
  abgelehnt(await korrektur(['v1']), 422, 'ABSETZUNG_BETRAG_FEHLT');
});

test('Status mit Betrag: über Kassenanteil, krumm oder negativ abgewiesen statt gekürzt', async () => {
  for (const ziel of ['abgesetzt', 'teilabsetzung']) for (const betrag of [87.48, 10.005, -3, 'abc']) {
    const f = podo('v1', 0, { abrechnung_status: 'gesendet' });
    Object.assign(f.z, { status: 'eingereicht', absetzung_grund: null });
    stelleFaelle(f);
    abgelehnt(await status('v1', { status: ziel, grund: 'Schreiben', betrag }), 422);
  }
});

test('Podologie „abgesetzt" → „in Behandlung": Teilbetrag und fehlender Grund gesperrt, volle Absetzung mit Grund geht', async () => {
  stelleFaelle(podo('v1', 29.16));
  abgelehnt(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
  stelleFaelle(podo('v1', 87.47));
  abgelehnt(await status('v1', { status: 'aktiv' }), 422, 'VKZ01_GRUND_FEHLT');
  const r = await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(lage.db.prescriptions[0].abrechnung_id, null);
  assert.equal(lage.db.prescriptions[0].absetzung_betrag, null);
});

test('Storno nach Absetzung mit Betrag scheitert nicht mehr an der Prüfregel der Datenbank', async () => {
  stelleFaelle(podo('v1', 87.47));
  const r = await status('v1', { status: 'storniert', grund: 'Praxis zieht zurück', meldepflichtBestaetigt: true });
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test('Klickweg: Betrag nachtragen, dann Korrektur (Physio und Podologie)', async () => {
  for (const [f, betrag] of /** @type {Array<[{ rx: any, z: any }, number]>} */ ([[physio('v1'), 70.01], [podo('v1', 0), 87.47]])) {
    stelleFaelle(f);
    assert.equal((await korrektur(['v1'])).status, 422);
    const p = await rufe('PATCH', '/abrechnung/zeile/z-v1/absetzung', { betragEur: betrag, grund: 'Laut Schreiben' });
    assert.equal(p.status, 200, JSON.stringify(p.body));
    const r = await korrektur(['v1']);
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
});

test('Betrag eintragen: krumm, negativ, 0 und über Kassenanteil abgewiesen, Berichtigen behält den Kassenwortlaut einmal', async () => {
  stelleFaelle(physio('v1', { absetzung_grund: 'Fehler 123' }));
  for (const [betragEur, status] of [[26.675, 422], [-5, 422], [0, 400], ['abc', 422], [70.02, 422]]) {
    const r = await rufe('PATCH', '/abrechnung/zeile/z-v1/absetzung', { betragEur, grund: 'Schreiben' });
    assert.equal(r.status, status, `${betragEur}: ${r.status}`);
  }
  assert.deepEqual(lage.geschrieben, []);
  await rufe('PATCH', '/abrechnung/zeile/z-v1/absetzung', { betragEur: 26.67, grund: 'Erst so' });
  await rufe('PATCH', '/abrechnung/zeile/z-v1/absetzung', { betragEur: 70.01, grund: 'Dann so' });
  assert.equal(lage.db.abrechnung_zeile[0].absetzung_grund, 'Dann so\n— ZAA-Meldung: Fehler 123');
  assert.equal(lage.db.abrechnung_zeile[0].absetzung_eur, 70.01);
});

test('Zeilenansicht liefert dieselbe Sperre an die Oberfläche', async () => {
  stelleFaelle(physio('v1', { absetzung_eur: 26.67 }), physio('v2', { absetzung_eur: 70.01 }), physio('v3', { status: 'eingereicht' }));
  const r = await rufe('GET', '/abrechnung/ab-alt/zeilen');
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const je = Object.fromEntries(r.body.zeilen.map((/** @type {any} */ z) => [z.id, z.korrektur_sperre?.code ?? null]));
  assert.deepEqual(je, { 'z-v1': 'TEILABSETZUNG_NICHT_UNTERSTUETZT', 'z-v2': null, 'z-v3': null });
});
