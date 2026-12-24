// Die Belegnummer sicher festschreiben: Sie wird erst nach Datei und Verknüpfung geschrieben. Scheitert das, wird es begrenzt
// wiederholt, danach gemeldet, in der Abrechnung angezeigt und dort nachgetragen. Echte Router, siehe Harness.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, [], 'jede Änderung an Beleg und Verordnung ist mandantengefiltert'));
const KASSE = '108310400';
const BEREICHE = ['physio', 'podo'];
/** @param {number} n */
const uuid = (n) => `0000000${n}-0000-4000-8000-000000000000`;
const NUMMERN = ['10-1', '11-1', '12-1'];

/** Drei bereite Verordnungen ohne Belegnummer. @param {string} bereich @param {string} [betriebsart] */
function baue(bereich, betriebsart = 'erprobung') {
  stelle([0, 1, 2].map((i) => {
    const rx = bereich === 'podo' ? podoVerordnung(uuid(i + 1)) : physioVerordnung(uuid(i + 1));
    return { ...rx, abrechnung_id: null, abrechnung_status: 'bereit', belegnummer: null, zuzahlung_eur: null, verordnungsnummer: 1,
      patient_id: `p${i}`, leads: { ...rx.leads, id: `p${i}`, patientennummer: 10 + i } };
  }), []);
  lage.db.terapeut_zertifikat[0].betriebsart = betriebsart;
}
/** @param {string} bereich */
const erstelle = (bereich) => {
  const ids = lage.db.prescriptions.map(v => v.id);
  return bereich === 'podo'
    ? rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ids, offeneEinheitenBestaetigt: true })
    : rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids });
};
/** Ruft `f` bei jedem Schreiben einer Belegnummer auf; ein Rückgabetext lässt diesen Aufruf scheitern. @param {(daten: any, n: number) => any} f */
function beimFestschreiben(f) {
  let n = 0;
  lage.stoerung = (m, t, daten) => (m === 'PATCH' && t === 'prescriptions' && 'belegnummer' in daten && daten.belegnummer ? f(daten, ++n) : null);
}
/** @param {any} r */
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.body));
const nummern = () => lage.db.prescriptions.map(v => v.belegnummer);
/** @param {any} r */
const warnung = (r) => r.body.warnungen.find((/** @type {any} */ w) => w.code === 'BELEGNUMMER_OFFEN');
/** @param {any} r */
const oeffne = async (r) => { const d = await rufe('GET', `/abrechnung/${r.body.abrechnungId}/zeilen`); ok(d); return d.body.belegnummernOffen; };
/** @param {any} r */
const trageNach = (r) => rufe('POST', `/abrechnung/${r.body.abrechnungId}/belegnummern-nachtragen`);

for (const bereich of BEREICHE) {
  test(`${bereich}: im Gutfall genau ein Schreibvorgang je Verordnung, Inhalt und Antwort wie bisher`, async () => {
    baue(bereich);
    /** @type {any[]} */ const geschrieben = [];
    beimFestschreiben((daten) => { geschrieben.push(daten); return null; });
    const r = await erstelle(bereich);
    ok(r);
    assert.deepEqual(geschrieben, NUMMERN.map(nr => (bereich === 'podo' ? { belegnummer: nr, zuzahlung_eur: 20.83 } : { belegnummer: nr })));
    assert.deepEqual(r.body.warnungen, []);
  });

  test(`${bereich}: im Gutfall ist beim Öffnen nichts offen`, async () => {
    baue(bereich);
    assert.deepEqual(await oeffne(await erstelle(bereich)), { nachholbar: 0, ohneZeile: 0 });
  });

  test(`${bereich}: ein Fehler, dann Erfolg: alle drei festgeschrieben, keine Meldung`, async () => {
    baue(bereich);
    beimFestschreiben((_, n) => (n === 2 ? 'synthetisch' : null));
    const r = await erstelle(bereich);
    ok(r);
    assert.deepEqual(nummern(), NUMMERN);
    assert.deepEqual(r.body.warnungen, []);
  });

  test(`${bereich}: dauerhafter Fehler bei einer von drei: Datei und Verknüpfung bleiben, Meldung, Anzeige und Nachtrag`, async () => {
    baue(bereich);
    let versuche = 0;
    beimFestschreiben((daten) => (daten.belegnummer === NUMMERN[1] ? `synthetisch ${++versuche}` : null));
    const r = await erstelle(bereich);
    ok(r);
    assert.equal(versuche, 3, 'begrenzt wiederholt');
    assert.deepEqual(nummern(), [NUMMERN[0], null, NUMMERN[2]]);
    // Datei, Verknüpfung und Beleg stehen.
    const kopf = lage.db.abrechnung.find(a => a.id === r.body.abrechnungId);
    assert.ok(kopf.storage_path && lage.dateien[`abrechnungen/${kopf.storage_path}`], 'die Datei bleibt');
    assert.notEqual(kopf.status, 'verworfen');
    assert.ok(lage.db.prescriptions.every(v => v.abrechnung_id === kopf.id && v.abrechnung_status !== 'bereit'));
    assert.equal(lage.db.abrechnung_zeile.length, 3);
    // Die Meldung nennt den Beleg und den Weg, ohne Technik.
    const text = warnung(r)?.text || '';
    for (const wort of [/11-1/, /1 von 3/, /Bisherige/, /Belegnummer nachtragen/]) assert.match(text, wort);
    assert.doesNotMatch(text, /synthetisch|10-1|12-1/);
    // Beim nächsten Öffnen erkennbar, auch wenn der Nachtrag noch einmal scheitert.
    assert.deepEqual(await oeffne(r), { nachholbar: 1, ohneZeile: 0 });
    const nochmal = await trageNach(r);
    ok(nochmal);
    assert.deepEqual([nochmal.body.nachgetragen, nochmal.body.offen], [0, 1]);
    // Störung weg: Der Nachtrag nimmt die eingereichte Nummer, nicht eine neu gebildete.
    lage.stoerung = null;
    lage.db.prescriptions[1].leads.patientennummer = 99;
    const vorher = structuredClone(lage.db.abrechnung_zeile);
    const fertig = await trageNach(r);
    ok(fertig);
    assert.deepEqual([fertig.body.nachgetragen, fertig.body.offen], [1, 0]);
    assert.deepEqual(nummern(), NUMMERN);
    assert.equal(lage.db.prescriptions[1].zuzahlung_eur, bereich === 'podo' ? 20.83 : null);
    assert.deepEqual(lage.db.abrechnung_zeile, vorher, 'eingefrorene Zeilen bleiben');
    assert.deepEqual(await oeffne(r), { nachholbar: 0, ohneZeile: 0 });
    // Ein zweiter Aufruf schreibt nichts mehr.
    lage.geschrieben = [];
    assert.equal((await trageNach(r)).body.nachgetragen, 0);
    assert.deepEqual(lage.geschrieben, []);
  });

  test(`${bereich}: Schreiben gelang, nur die Antwort ging verloren: der zweite Versuch ändert nichts`, async () => {
    baue(bereich);
    beimFestschreiben((daten, n) => {
      if (n !== 1) return null;
      Object.assign(lage.db.prescriptions[0], daten);
      return 'synthetisch';
    });
    const r = await erstelle(bereich);
    ok(r);
    assert.deepEqual(nummern(), NUMMERN);
    assert.deepEqual(r.body.warnungen, []);
  });

  test(`${bereich}: eine inzwischen festgeschriebene Belegnummer wird nie überschrieben`, async () => {
    baue(bereich);
    beimFestschreiben((_, n) => { if (n === 1) Object.assign(lage.db.prescriptions[0], { belegnummer: 'ALT-1', zuzahlung_eur: 5 }); return null; });
    const r = await erstelle(bereich);
    ok(r);
    assert.deepEqual(nummern(), ['ALT-1', NUMMERN[1], NUMMERN[2]]);
    assert.equal(lage.db.prescriptions[0].zuzahlung_eur, 5);
    lage.stoerung = null;
    assert.equal((await trageNach(r)).body.nachgetragen, 0);
    assert.equal(nummern()[0], 'ALT-1');
  });

  test(`${bereich}: geschrieben wird nur im eigenen Mandanten`, async () => {
    baue(bereich);
    beimFestschreiben((_, n) => { if (n === 1) lage.db.prescriptions[0].owner_id = 'fremd'; return null; });
    ok(await erstelle(bereich));
    assert.deepEqual(nummern(), [null, NUMMERN[1], NUMMERN[2]]);
  });

  test(`${bereich}: scheitert auch das Einfrieren der Zeilen, verweist die Meldung an den Support und es wird nichts geraten`, async () => {
    baue(bereich);
    lage.stoerung = (m, t, daten) => ((m === 'PATCH' && t === 'prescriptions' && daten.belegnummer) || (m === 'POST' && t === 'abrechnung_zeile') ? 'synthetisch' : null);
    const r = await erstelle(bereich);
    ok(r);
    assert.match(warnung(r)?.text || '', /Support/);
    assert.doesNotMatch(warnung(r)?.text || '', /nachtragen/);
    lage.stoerung = null;
    assert.deepEqual(await oeffne(r), { nachholbar: 0, ohneZeile: 3 });
    assert.deepEqual([(await trageNach(r)).body.nachgetragen, nummern()], [0, [null, null, null]]);
  });
}

test('Eine eingefrorene Zeile ohne Belegnummer zählt als nicht nachtragbar, statt zu verschwinden', async () => {
  baue('physio');
  beimFestschreiben(() => 'synthetisch');
  const r = await erstelle('physio');
  ok(r);
  lage.stoerung = null;
  lage.db.abrechnung_zeile[1].belegnummer = null;
  assert.deepEqual(await oeffne(r), { nachholbar: 2, ohneZeile: 1 });
  assert.equal((await trageNach(r)).body.nachgetragen, 2);
  assert.deepEqual(nummern(), [NUMMERN[0], null, NUMMERN[2]]);
  assert.deepEqual(await oeffne(r), { nachholbar: 0, ohneZeile: 1 });
});

test('Podologie, Testdatei: weiterhin keine Belegnummer, keine Meldung', async () => {
  baue('podo', 'test');
  const r = await erstelle('podo');
  ok(r);
  assert.deepEqual([nummern(), r.body.warnungen], [[null, null, null], []]);
  assert.deepEqual(await oeffne(r), { nachholbar: 0, ohneZeile: 0 });
});

test('Nachtrag: fremde Abrechnung wird abgewiesen, fremde Verordnung bleibt unberührt', async () => {
  baue('physio');
  beimFestschreiben(() => 'synthetisch');
  const r = await erstelle('physio');
  ok(r);
  lage.stoerung = null;
  lage.db.prescriptions[0].owner_id = 'fremd';
  assert.deepEqual(await oeffne(r), { nachholbar: 2, ohneZeile: 0 });
  assert.equal((await trageNach(r)).body.nachgetragen, 2);
  assert.deepEqual(nummern(), [null, NUMMERN[1], NUMMERN[2]]);
  lage.db.abrechnung.find(a => a.id === r.body.abrechnungId).owner_id = 'fremd';
  lage.db.prescriptions[1].belegnummer = null;
  assert.equal((await trageNach(r)).status, 403);
  assert.equal(nummern()[1], null);
});
