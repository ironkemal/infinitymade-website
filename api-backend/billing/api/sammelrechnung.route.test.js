// Zwei Krankenkassen-IK unter einem Kostenträger: Sammelrechnung mit eigenen Gesamtrechnungen (Anlage 1 TP5 V21, Kap. 5.3.2 und
// 5.5.2). Geprüft wird jeder Leser der Rechnungsnummer: Datei, eingefrorene Zeilen, Begleitzettel, Korrektur, Detailansicht und
// Zahlung. Echte Router, siehe Harness.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, [], 'jede Änderung an Beleg und Verordnung ist mandantengefiltert'));
const KASSE = '108310400';
const KARTEN = ['108310400', '108310411'];
const LOGO = { therapie_bereich: 'logo', heilmittel: 'Stimm-, Sprech- und Sprachtherapie', heilmittel_position: '33102', diagnosegruppe: 'ST1', icd10: 'R49.0' };
/** @param {number} n */
const uuid = (n) => `0000000${n}-0000-4000-8000-000000000000`;

/** Drei bereite Verordnungen: Karten-IK A, B, A. @param {string} bereich @param {any} [mehr] */
function dreiVerordnungen(bereich, mehr = {}) {
  return [0, 1, 0].map((karte, i) => {
    const rx = bereich === 'podo' ? podoVerordnung(uuid(i + 1)) : physioVerordnung(uuid(i + 1));
    return { ...rx, ...(bereich === 'logo' ? LOGO : {}), krankenkasse_ik: KARTEN[karte], patient_id: `p${i}`, abrechnung_id: null, abrechnung_status: 'bereit',
      belegnummer: null, leads: { ...rx.leads, id: `p${i}`, patientennummer: 10 + i, last_name: `Test${i}` }, ...mehr };
  });
}
/** @param {any[]} verordnungen @param {any[]} [zeilen] */
function baue(verordnungen, zeilen = []) {
  stelle(verordnungen, zeilen);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  lage.db.kostentraeger.push({ ...lage.db.kostentraeger[0], ik: KARTEN[1], name: 'Testkasse Nord', abrechnender_kt_ik: KASSE });
}
const ids = () => lage.db.prescriptions.map(v => v.id);
/** @param {string} bereich */
const erstelle = (bereich) => bereich === 'podo'
  ? rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ids(), offeneEinheitenBestaetigt: true })
  : rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids() });
/** @param {any} r */
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.body));

/** Die einzige Nutzdatei im Speicher, als Nachrichten zerlegt. */
function datei() {
  const pfad = Object.keys(lage.dateien).find(p => /SOL\d{4}\.dta$/.test(p));
  assert.ok(pfad, Object.keys(lage.dateien).join(' '));
  const seg = lage.dateien[pfad].toString('latin1').split("'").map(s => s.trim());
  return seg.join('\n').split(/\n(?=UNH\+)/).slice(1).map((n) => {
    const z = n.split('\n').map(s => s.split('+'));
    const feld = (/** @type {string} */ t) => z.find(f => f[0] === t);
    // Je Verordnung ein Block ab INV: [Belegnummer, Rechnungsnummer des Ursprungs].
    const faelle = z.flatMap((f, i) => (f[0] === 'INV' ? [[f[4], z[i + 1][0] === 'URI' ? z[i + 1][2] : undefined]] : []));
    return { art: z[0][2].split(':')[0], fkt: feld('FKT'), rec: feld('REC'), faelle, ges: z.filter(f => f[0] === 'GES') };
  });
}
const cent = (/** @type {string} */ s) => Math.round(Number(s.replace(/\./g, '').replace(',', '.')) * 100);
const begleitzettel = () => {
  const pfad = Object.keys(lage.dateien).find(p => /egleit/.test(p));
  assert.ok(pfad, Object.keys(lage.dateien).join(' '));
  return lage.dateien[pfad].toString('utf8');
};

/** Datei: Sammel-SLGA, dann :1 und :2 mit je einer SLGA und einer SLLA, Rechnungsart 1, eindeutige Nummern, Summen auf den Cent. @param {string} sammelnummer @param {string} vkz */
function pruefeDatei(sammelnummer, vkz) {
  const d = datei();
  assert.deepEqual(d.map(m => `${m.art} ${m.rec?.[1]}`), ['SLGA', 'SLGA', 'SLLA', 'SLGA', 'SLLA']
    .map((art, i) => `${art} ${sammelnummer}:${[0, 1, 1, 2, 2][i]}`));
  assert.ok(d.every(m => m.fkt?.[1] === vkz && m.rec?.[3] === '1'));
  const slga = d.filter(m => m.art === 'SLGA');
  assert.deepEqual(slga.map(m => [m.fkt?.[2], m.fkt?.[4], m.fkt?.[5]]), [['J', KASSE, ''], ['', KASSE, KARTEN[0]], ['', KASSE, KARTEN[1]]]);
  const summe = (/** @type {any} */ m) => [2, 3, 4].map(i => cent(m.ges.find((/** @type {string[]} */ f) => f[1] === '00')[i] || '0'));
  const [s, a, b] = slga.map(summe);
  assert.deepEqual(s, a.map((v, i) => v + b[i]), 'Sammel-SLGA = Summe der Gesamtrechnungen');
  return d;
}

for (const bereich of ['physio', 'logo', 'podo']) {
  test(`Erstrechnung ${bereich}: zwei Karten-IK ergeben eine Sammelrechnung, in Datei, Zeilen und Begleitzettel dieselben Nummern`, async () => {
    baue(dreiVerordnungen(bereich));
    const r = await erstelle(bereich);
    ok(r);
    const nr = r.body.sammelRechnungsnummer || r.body.rechnungsnummer;
    const d = pruefeDatei(nr, '01');
    const zeilen = lage.db.abrechnung_zeile;
    assert.deepEqual(zeilen.map(z => [z.prescription_id, z.karten_ik, z.einzel_rechnungsnummer, z.sort_order]),
      [[uuid(1), KARTEN[0], '1', 0], [uuid(3), KARTEN[0], '1', 1], [uuid(2), KARTEN[1], '2', 0]]);
    // Jeder Beleg steht in der Datei unter der Nummer, die an seiner Zeile eingefroren ist.
    assert.deepEqual(d.flatMap(m => m.faelle.map(([beleg]) => [beleg, m.rec?.[1]])),
      zeilen.map(z => [z.belegnummer, `${nr}:${z.einzel_rechnungsnummer}`]));
    const html = begleitzettel();
    assert.ok(html.includes(`${nr}:1`) && html.includes(`${nr}:2`), 'je Gesamtrechnung ein Begleitzettel mit eigener Nummer');
    assert.ok(!html.includes(`${nr}:0`));
  });

  test(`Erstrechnung ${bereich}: mit einer Karten-IK bleibt es bei einer Rechnung :0 ohne Sammel-SLGA`, async () => {
    baue(dreiVerordnungen(bereich, { krankenkasse_ik: KARTEN[0] }));
    const r = await erstelle(bereich);
    ok(r);
    const nr = r.body.sammelRechnungsnummer || r.body.rechnungsnummer;
    const d = datei();
    assert.deepEqual(d.map(m => `${m.art} ${m.rec?.[1]} ${m.fkt?.[2]}`), ['SLGA', 'SLLA'].map(a => `${a} ${nr}:0 `));
    assert.deepEqual(d[1].faelle.map(([beleg]) => beleg), lage.db.abrechnung_zeile.map(z => z.belegnummer));
    assert.equal(d[1].faelle.length, 3);
    assert.deepEqual([...new Set(lage.db.abrechnung_zeile.map(z => z.einzel_rechnungsnummer))], ['0']);
  });
}

for (const bereich of ['physio', 'podo']) {
  test(`Korrektur ${bereich}: zwei Karten-IK ergeben eine Sammelrechnung; die URI nennt weiter die alte Nummer`, async () => {
    const verordnungen = dreiVerordnungen(bereich, { abrechnung_id: 'ab-alt', abrechnung_status: 'rejected', ...(bereich === 'podo' ? { absetzung_betrag: 87.47 } : {}) });
    const betrag = bereich === 'podo' ? { brutto_eur: 108.3, zuzahlung_eur: 20.83, netto_eur: 87.47, absetzung_eur: 87.47 } : { absetzung_eur: 70.01 };
    baue(verordnungen, verordnungen.map((v, i) => zeileZu(v, { ...betrag, karten_ik: v.krankenkasse_ik, belegnummer: `B-${i}`, einzel_rechnungsnummer: ['1', '2', '1'][i] })));
    lage.db.abrechnung[0].betriebsart = 'erprobung';
    const alt = lage.db.abrechnung_zeile.map(z => z.id);
    const r = await rufe('POST', '/abrechnung/korrektur', { zeilenIds: alt, grund: 'Test', betragBestaetigt: true });
    ok(r);
    const d = pruefeDatei(r.body.sammelRechnungsnummer, '04');
    assert.deepEqual(d.flatMap(m => m.faelle), [['B-0', '2026-40-1:1'], ['B-2', '2026-40-1:1'], ['B-1', '2026-40-1:2']]);
    assert.deepEqual(lage.db.abrechnung_zeile.filter(z => !alt.includes(z.id)).map(z => [z.belegnummer, z.einzel_rechnungsnummer]), [['B-0', '1'], ['B-2', '1'], ['B-1', '2']]);
  });
}

test('Physio-Publikation: auch dieser Weg übergibt der Datenbank die Einzelnummern der Sammelrechnung', async (t) => {
  process.env.PHYSIO_PUBLIKATION_V1 = '1';
  t.after(() => { delete process.env.PHYSIO_PUBLIKATION_V1; });
  baue(dreiVerordnungen('physio'));
  const hash = 'a'.repeat(64);
  const kopf = { id: 'ab-v1', owner_id: 'inhaber', status: 'erstellt', created_at: '2026-12-20T09:00:00Z', updated_at: '2026-12-20T09:00:00Z', publication_generation: 1, publication_package_sha256: hash, kostentraeger_ik: KASSE };
  lage.db.abrechnung.push(kopf);
  /** @type {any[]} */ let lines = [];
  lage.rpc = {
    physio_v1_hash: () => hash, artefakt_reserve: () => 'registry-1', artefakt_upload_done: () => true, physio_artefakt_readback: () => true,
    abrechnung_physio_abort: () => ({ state: 'aborted', abrechnungId: kopf.id }),
    abrechnung_idempotency_reserve: () => ({ state: 'preparing', worker_granted: true, abrechnungId: kopf.id, generation: 1, input_sha256: hash, updated_at: kopf.updated_at, rechnungsnummer: 'R2026-W51-001', datenaustauschreferenz: 42, transfernummer: 7 }),
    abrechnung_physio_finalize: ({ p_package }) => { lines = p_package.lines; return { ok: true, state: 'published', abrechnungId: kopf.id, zeilenGespeichert: lines.length }; },
  };
  ok(await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids(), idempotencyKey: 'synthetic-sm-0001' }));
  assert.deepEqual(lines.map(l => [l.prescription_id, l.einzel_rechnungsnummer]), [[uuid(1), '1'], [uuid(3), '1'], [uuid(2), '2']]);
  pruefeDatei('R2026-W51-001', '01');
});

// ── Detailansicht und Zahlung ────────────────────────────────────────────────────────────────────────────────────────
/** Eine Abrechnung mit fertigen Zeilen. @param {Array<[string, string, number]>} zeilen Einzelnummer, Karten-IK, Kassenanteil */
function bestand(zeilen) {
  const verordnungen = zeilen.map((_, i) => ({ ...physioVerordnung(`v${i}`), belegnummer: `B-v${i}`, abrechnung_status: 'gesendet' }));
  baue(verordnungen, zeilen.map(([nr, karte, netto], i) => zeileZu(verordnungen[i],
    { status: 'eingereicht', einzel_rechnungsnummer: nr, karten_ik: karte, brutto_eur: netto, zuzahlung_eur: 0, netto_eur: netto, absetzung_grund: null, absetzung_am: null })));
}
const gruppen = async () => {
  const r = await rufe('GET', '/abrechnung/ab-alt/zeilen');
  ok(r);
  return r.body.gruppen.map((/** @type {any} */ g) => [g.einzel_rechnungsnummer, g.karten_ik, g.zeilen.length, g.netto_eur]);
};

test('Detailansicht: alte Datei mit zweimal :0 zeigt zwei Rechnungen, gespeicherte Zeilen bleiben unverändert', async () => {
  bestand([['0', KARTEN[0], 70.01], ['0', KARTEN[1], 40], ['0', KARTEN[0], 10]]);
  const vorher = structuredClone(lage.db.abrechnung_zeile);
  assert.deepEqual(await gruppen(), [['0', KARTEN[0], 2, 80.01], ['0', KARTEN[1], 1, 40]]);
  assert.deepEqual(lage.db.abrechnung_zeile, vorher);
  assert.deepEqual(lage.geschrieben, []);
});

test('Detailansicht: neue Dateien nach Nummer, :10 steht nach :2; eine Altdatei ohne Karten-IK bleibt eine Rechnung', async () => {
  // Die Datenbank sortiert die Nummer als Text: 1, 10, 2.
  bestand([['1', KARTEN[0], 1], ['10', KARTEN[1], 10], ['2', KARTEN[1], 2]]);
  assert.deepEqual((await gruppen()).map((/** @type {any[]} */ g) => g[0]), ['1', '2', '10']);
  bestand([['0', '', 1], ['0', '', 2]]);
  lage.db.abrechnung_zeile.forEach(z => { z.karten_ik = null; });
  assert.deepEqual(await gruppen(), [['0', null, 2, 3]]);
});

/** @param {any} body */
const zahle = (body) => rufe('POST', '/abrechnung/ab-alt/zahlung', { betragEur: 40, datum: '2026-12-20', ...body });

test('Zahlung: neue Rechnung :2 wird unter ihrer Nummer gebucht, ohne Zusatz in der Notiz', async () => {
  bestand([['1', KARTEN[0], 70.01], ['2', KARTEN[1], 40]]);
  ok(await zahle({ einzelRechnungsnummer: '2', kartenIk: KARTEN[1], notiz: 'Avis 1' }));
  const [z] = lage.db.abrechnung_zahlung;
  assert.deepEqual([z.einzel_rechnungsnummer, z.notiz, z.betrag_eur], ['2', 'Avis 1', 40]);
});

test('Zahlung: bei zwei alten Rechnungen :0 hält die Buchung fest, welche Krankenkasse gezahlt hat', async () => {
  for (const [notiz, erwartet] of [[null, `Krankenkasse ${KARTEN[1]}`], ['Avis 1', `Krankenkasse ${KARTEN[1]} · Avis 1`]]) {
    bestand([['0', KARTEN[0], 70.01], ['0', KARTEN[1], 40]]);
    ok(await zahle({ einzelRechnungsnummer: '0', kartenIk: KARTEN[1], notiz }));
    const [z] = lage.db.abrechnung_zahlung;
    assert.deepEqual([z.einzel_rechnungsnummer, z.notiz], ['0', erwartet]);
  }
});

test('Zahlung: mehrdeutige oder fremde Rechnung wird abgewiesen; ohne Rechnung und bei einer Rechnung bleibt alles wie bisher', async () => {
  bestand([['0', KARTEN[0], 70.01], ['0', KARTEN[1], 40]]);
  for (const body of [{ einzelRechnungsnummer: '0' }, { einzelRechnungsnummer: '0', kartenIk: '999999999' }, { einzelRechnungsnummer: '3', kartenIk: KARTEN[0] }]) {
    const r = await zahle(body);
    assert.equal(r.status, 400, JSON.stringify([body, r.body]));
  }
  assert.deepEqual(lage.geschrieben, []);
  ok(await zahle({ notiz: 'Avis 2' }));
  assert.deepEqual([lage.db.abrechnung_zahlung[0].einzel_rechnungsnummer, lage.db.abrechnung_zahlung[0].notiz], [null, 'Avis 2']);
  bestand([['0', KARTEN[0], 70.01]]);
  ok(await zahle({ einzelRechnungsnummer: '0' }));
  assert.deepEqual([lage.db.abrechnung_zahlung[0].einzel_rechnungsnummer, lage.db.abrechnung_zahlung[0].notiz], ['0', null]);
});

test('Zahlung: eine unbekannte Rechnungsnummer wird auch ohne Krankenkasse und auch als Zahl abgewiesen, nichts wird gebucht', async () => {
  bestand([['1', KARTEN[0], 70.01], ['2', KARTEN[1], 40]]);
  for (const einzelRechnungsnummer of ['3', '0', 0, 3, false]) {
    const r = await zahle({ einzelRechnungsnummer });
    assert.equal(r.status, 400, JSON.stringify([einzelRechnungsnummer, r.body]));
  }
  assert.deepEqual(lage.geschrieben, []);
  assert.deepEqual(lage.db.abrechnung_zahlung || [], []);
});

test('Zahlung: die Nummer 0 als Zahl wird bei einer vorhandenen Rechnung :0 gebucht wie als Text', async () => {
  bestand([['0', KARTEN[0], 70.01]]);
  ok(await zahle({ einzelRechnungsnummer: 0 }));
  assert.equal(lage.db.abrechnung_zahlung[0].einzel_rechnungsnummer, '0');
});

test('Zahlung: „Ganze Datei" bleibt möglich, auch bei alten Abrechnungen ohne eingefrorene Zeilen', async () => {
  for (const zeilen of [[], [['1', KARTEN[0], 70.01], ['2', KARTEN[1], 40]]]) for (const body of [{}, { einzelRechnungsnummer: null }, { einzelRechnungsnummer: '' }]) {
    bestand(/** @type {any} */ (zeilen));
    ok(await zahle(body));
    assert.equal(lage.db.abrechnung_zahlung[0].einzel_rechnungsnummer, null);
  }
});
