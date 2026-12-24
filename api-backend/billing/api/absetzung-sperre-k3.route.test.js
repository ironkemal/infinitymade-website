// SK0, Korrektur 3 und 4: Ein bezahlter oder laufender Beleg sperrt immer, auch ein älterer und auch ohne abgesetzten daneben. Dazu
// der Weg heraus, die Belegnummer beim Wieder-Öffnen und Belege aus Testdateien. Echte Router, siehe Harness.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, [], 'jede Änderung an Beleg und Verordnung ist mandantengefiltert'));
const KASSE = '108310400';
const [OKT, NOV, DEZ] = ['2026-10-01T09:00:00Z', '2026-11-01T09:00:00Z', '2026-12-01T09:00:00Z'];
const VOLL = /** @type {Record<string, any>} */ ({ physio: { absetzung_eur: 70.01 }, podo: { brutto_eur: 108.3, zuzahlung_eur: 20.83, netto_eur: 87.47, absetzung_eur: 87.47 } });

/** Ergo und Logo rechnen seit eda42b4c nach eigener Preisliste. */
const EIGEN = /** @type {Record<string, any>} */ ({ ergo: { heilmittel: 'Motorisch-funktionelle Behandlung', heilmittel_position: '54102', diagnosegruppe: 'SB1' }, logo: { heilmittel: 'Stimm-, Sprech- und Sprachtherapie', heilmittel_position: '33102', diagnosegruppe: 'ST1', icd10: 'R49.0' } });

/** Eine Verordnung mit beliebig vielen Belegen, jeder in seiner Abrechnung (`ab-<id>`, Rechnung `R-<id>`). `zeigt` = Beleg, auf den sie zeigt.
 * @param {string} bereich @param {any} rxMehr @param {Array<{ id: string, am: string | null, status: string, ab?: any, [k: string]: any }>} belege @param {string | null} zeigt */
function baue(bereich, rxMehr, belege, zeigt) {
  const podo = bereich === 'podo';
  const rx = { ...(podo ? podoVerordnung('v1') : physioVerordnung('v1')), ...EIGEN[bereich], therapie_bereich: bereich, abrechnung_id: zeigt && `ab-${zeigt}`, ...rxMehr };
  if (podo && ['rejected', 'teilabsetzung'].includes(rx.abrechnung_status)) rx.absetzung_betrag ??= 87.47;
  stelle([rx], belege.map(({ id, am, status, ab, ...mehr }) => zeileZu(rx, { ...VOLL[podo ? 'podo' : 'physio'],
    ...(['abgesetzt', 'teilabgesetzt', 'nachgereicht'].includes(status) ? {} : { absetzung_eur: 0, absetzung_grund: null, absetzung_am: null }), id, abrechnung_id: `ab-${id}`, status, ...mehr })));
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  lage.db.abrechnung = belege.map(b => ({ id: `ab-${b.id}`, owner_id: 'inhaber', rechnungsnummer: `R-${b.id}`, created_at: b.am, updated_at: OKT, kostentraeger_ik: KASSE, betriebsart: 'echt',
    status: { eingereicht: 'gesendet', akzeptiert: 'accepted' }[b.status] ?? 'rejected', ...b.ab }));
}
/** @param {string} id */
const vkz01 = (id) => rufe('POST', `/abrechnung/zeile/${id}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' });
/** @param {string} id */
const korrektur = (id) => rufe('POST', '/abrechnung/korrektur', { zeilenIds: [id], grund: 'Test', betragBestaetigt: true });
/** @param {any} body */
const status = (body) => rufe('PATCH', '/verordnung/v1/abrechnungsstatus', body);
const oeffne = () => status({ status: 'aktiv', grund: 'datei_abgewiesen' });
const create = () => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'] });
const createPodo = () => rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ['v1'], offeneEinheitenBestaetigt: true, betragBestaetigt: true });
/** @param {string} id @param {number} betragEur */
const betrag = (id, betragEur) => rufe('PATCH', `/abrechnung/zeile/${id}/absetzung`, { betragEur, grund: 'Laut Schreiben' });
/** Rückmeldung der Kasse zu einem Beleg einlesen; die Datenbankfunktion ist nachgebildet (db/SCHEMA-RLS.sql, zaa_fehler_anwenden). @param {string} id */
const kasseMeldetFehler = (id) => {
  lage.rpc.zaa_fehler_anwenden = ({ p_abrechnung, p_gruende, p_vord_status, p_datum }) => {
    let zeilen = 0;
    for (const g of p_gruende) {
      const neu = { absetzung_grund: g.grund, absetzung_am: p_datum };
      Object.assign(lage.db.prescriptions.find(v => v.id === g.prescription_id), neu, { abrechnung_status: p_vord_status });
      for (const z of lage.db.abrechnung_zeile) if (z.abrechnung_id === p_abrechnung && z.prescription_id === g.prescription_id) { Object.assign(z, neu, { status: 'abgesetzt' }); zeilen++; }
    }
    return { konflikt: false, zeilen };
  };
  return rufe('POST', `/abrechnung/ab-${id}/upload-zaa`, { filename: 'zaa.txt', contentBase64: Buffer.from('Bericht ZAA\n147-12\t101\tPositionsnummer unbekannt\n').toString('base64') });
};
/** @param {any} r @param {number} st @param {string} [code] @param {string} [fall] */
const abgelehnt = (r, st, code, fall = '') => {
  assert.equal(r.status, st, `${fall} ${JSON.stringify(r.body)}`);
  if (code) assert.equal(r.body.code, code, `${fall} ${JSON.stringify(r.body)}`);
  assert.deepEqual([lage.nummern, lage.geschrieben], [0, []], `${fall}: nichts verbraucht, nichts geschrieben`);
};
/** @param {any} r @param {string} [fall] */
const ok = (r, fall = '') => assert.equal(r.status, 200, `${fall} ${JSON.stringify(r.body)}`);
/** @param {string} id */
const zeile = (id) => lage.db.abrechnung_zeile.find(z => z.id === id);
const rx = () => lage.db.prescriptions[0];
const DOPPELT = 'BELEG_SCHON_NEU_EINGEREICHT';

// ── K3-B1: welcher andere Beleg sperrt? ──────────────────────────────────────────────────────────────────────────────
/** Je Zustand laut Datenbankregel: sperrt ein anderer Beleg, der älter bzw. neuer ist als der abgesetzte, aus dem neu eingereicht werden soll? */
const SPERRT = /** @type {Record<string, { aelter: boolean, neuer: boolean }>} */ ({
  eingereicht: { aelter: true, neuer: true },
  akzeptiert: { aelter: true, neuer: true },
  abgesetzt: { aelter: false, neuer: true },
  teilabgesetzt: { aelter: false, neuer: true },   // mit vollem Betrag; nur teilweise abgesetzt siehe unten
  nachgereicht: { aelter: false, neuer: false },
});

test('K3-B1 die Tabelle nennt jeden Zustand, den die Datenbank für einen Beleg erlaubt', () => {
  const regel = readFileSync(new URL('../../../db/SCHEMA.sql', import.meta.url), 'utf8').match(/CONSTRAINT abrechnung_zeile_status_check CHECK \((.*)\);/)?.[1] || '';
  assert.deepEqual([...regel.matchAll(/'([a-z]+)'::text/g)].map(m => m[1]).sort(), Object.keys(SPERRT).sort());
});

for (const [st, sperrt] of Object.entries(SPERRT)) {
  test(`K3-B1 anderer Beleg „${st}": älter ${sperrt.aelter ? 'sperrt' : 'frei'}, neuer ${sperrt.neuer ? 'sperrt' : 'frei'}, auf jedem Weg`, async () => {
    for (const lageDatum of /** @type {const} */ (['aelter', 'neuer'])) {
      const belege = [{ id: 'z-anderer', am: lageDatum === 'aelter' ? OKT : DEZ, status: st }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }];
      for (const [weg, bereich, rxMehr, zeigt, lauf] of /** @type {Array<[string, string, any, string | null, () => Promise<any>]>} */ ([
        ['Korrektur Physio', 'physio', {}, 'z-hier', () => korrektur('z-hier')],
        ['Korrektur Podologie', 'podo', {}, 'z-hier', () => korrektur('z-hier')],
        ['VKZ 01', 'ergo', {}, 'z-hier', () => vkz01('z-hier')],
        ['Statusdialog', 'podo', {}, 'z-hier', oeffne],
        ['Erstrechnung', 'physio', { abrechnung_status: 'bereit' }, null, create],
        ['Erstrechnung Podologie', 'podo', { abrechnung_status: 'bereit' }, null, createPodo],
      ])) {
        baue(bereich, rxMehr, belege, zeigt);
        const fall = `${weg}, ${st}, ${lageDatum}`;
        // Beim Erstellen zählt der jüngste abgesetzte Beleg: ein neuerer abgesetzter ist dann selbst der Ausgangspunkt.
        const selbst = zeigt === null && ['abgesetzt', 'teilabgesetzt'].includes(st);
        if (sperrt[lageDatum] && !selbst) abgelehnt(await lauf(), 409, DOPPELT, fall); else ok(await lauf(), fall);
      }
    }
  });
}

test('K3-B1 Kette nachgereicht, bezahlt, abgesetzt: vom dritten Beleg geht nichts hinaus', async () => {
  baue('physio', {}, [{ id: 'z-1', am: OKT, status: 'nachgereicht' }, { id: 'z-2', am: NOV, status: 'akzeptiert' }, { id: 'z-3', am: DEZ, status: 'abgesetzt' }], 'z-3');
  abgelehnt(await korrektur('z-3'), 409, DOPPELT);
  abgelehnt(await vkz01('z-3'), 409, DOPPELT);
});

test('K3-B1 Testdatei, verworfener Entwurf und Zuzahlungsforderung sperren auch als älterer offener Beleg nicht', async () => {
  for (const ab of [{ betriebsart: 'test' }, { status: 'verworfen' }, { verarbeitungskennzeichen: '03' }]) {
    baue('physio', {}, [{ id: 'z-alt', am: OKT, status: 'eingereicht', ab }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }], 'z-hier');
    ok(await korrektur('z-hier'), JSON.stringify(ab));
  }
});

test('K3-B1 ein älterer offener Beleg ist nur teilweise abgesetzt: auch die Korrektur aus dem neueren sperrt', async () => {
  for (const [bereich, teil] of /** @type {const} */ ([['physio', 26.67], ['podo', 29.16]])) {
    baue(bereich, {}, [{ id: 'z-alt', am: OKT, status: 'teilabgesetzt', absetzung_eur: teil }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }], 'z-hier');
    abgelehnt(await korrektur('z-hier'), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
  }
});

test('K3-B1 worauf die Verordnung zeigt: erledigter oder unbekannter Beleg sperrt, eine Testdatei nicht', async () => {
  const hier = { id: 'z-hier', am: NOV, status: 'abgesetzt' };
  for (const lauf of [korrektur, vkz01]) {
    baue('physio', {}, [hier, { id: 'z-weg', am: OKT, status: 'nachgereicht' }], 'z-weg');
    abgelehnt(await lauf('z-hier'), 409, DOPPELT, 'zeigt auf „nachgereicht"');
    baue('physio', {}, [hier], 'z-ohne-beleg');
    abgelehnt(await lauf('z-hier'), 409, DOPPELT, 'Beleg fehlt');
    baue('physio', {}, [hier, { id: 'z-test', am: DEZ, status: 'eingereicht', ab: { betriebsart: 'test' } }], 'z-test');
    ok(await lauf('z-hier'), 'Testdatei');
  }
});

// ── K3-B1: die Meldung und der Weg heraus ────────────────────────────────────────────────────────────────────────────
/** „Bezahlt" steht an der Abrechnung, nicht am Beleg: Der Beleg selbst kann abgesetzt gewesen sein. */
const ALS_BEZAHLT = /\. Die Abrechnung ist als bezahlt eingetragen\. Eine zweite/;
test('K3-B1 Meldung: nennt Beleg, Abrechnung und den wahren Stand, nicht „neuere Abrechnung"', async () => {
  for (const [st, ab, wort] of /** @type {Array<[string, any, RegExp]>} */ ([['eingereicht', { status: 'paid' }, ALS_BEZAHLT], ['akzeptiert', { status: 'paid' }, ALS_BEZAHLT], ['akzeptiert', {}, /Kasse hat ihn angenommen/], ['eingereicht', {}, /gilt also als noch bei der Kasse/]])) {
    baue('physio', {}, [{ id: 'z-alt', am: OKT, status: st, ab, belegnummer: '147-12' }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }], 'z-hier');
    const { body } = await korrektur('z-hier');
    for (const w of [wort, /Beleg 147-12 in der Abrechnung R-z-alt/, /zweite Forderung wäre doppelt/]) assert.match(body.error, w);
    assert.doesNotMatch(body.error, /neuere/);
    assert.equal(body.zeilenId, 'z-alt', '„Absetzung klären" führt zu diesem Beleg');
  }
});

for (const [name, am] of [['älter', OKT], ['neuer', DEZ]]) {
  test(`K3-B1 Weg heraus Podologie, Verordnung zeigt auf den anderen Beleg (${name}): Absetzung im Statusdialog eintragen, dann Korrektur`, async () => {
    baue('podo', { abrechnung_status: 'gesendet' }, [{ id: 'z-anderer', am, status: 'eingereicht' }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }], 'z-anderer');
    const r = await korrektur('z-hier');
    abgelehnt(r, 409, DOPPELT);
    assert.match(r.body.error, /über „Status" die „Absetzung" mit Betrag eintragen/);
    ok(await status({ status: 'abgesetzt', grund: 'Laut Schreiben', betrag: 87.47 }));
    assert.deepEqual([zeile('z-anderer').status, zeile('z-anderer').absetzung_eur], ['abgesetzt', 87.47]);
    ok(await korrektur(am === OKT ? 'z-hier' : 'z-anderer'));
    assert.equal(lage.db.abrechnung_zeile.filter(z => z.status === 'eingereicht').length, 1);
  });
  for (const bereich of ['physio', 'ergo', 'logo']) for (const [weg, lauf] of /** @type {Array<[string, (id: string) => Promise<any>]>} */ ([['Korrektur', korrektur], ['VKZ 01', vkz01]])) {
    test(`K3-B1 Weg heraus ${bereich}, Verordnung zeigt auf den anderen Beleg (${name}): Rückmeldung einlesen, Betrag eintragen, dann ${weg}`, async () => {
      baue(bereich, { abrechnung_status: 'in_abrechnung', belegnummer: '147-12' }, [{ id: 'z-anderer', am, status: 'eingereicht' }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }], 'z-anderer');
      const r = await lauf('z-hier');
      abgelehnt(r, 409, DOPPELT);
      assert.match(r.body.error, /„ZAA hochladen"/);
      ok(await kasseMeldetFehler('z-anderer'));
      assert.equal(zeile('z-anderer').status, 'abgesetzt');
      assert.equal((await lauf(am === OKT ? 'z-hier' : 'z-anderer')).body.code, 'ABSETZUNG_BETRAG_FEHLT', 'ohne Betrag bleibt es gesperrt');
      ok(await betrag('z-anderer', 70.01));
      ok(await lauf(am === OKT ? 'z-hier' : 'z-anderer'));
    });
  }
}

test('K3-B1 kein Weg heraus, wenn die Verordnung schon weitergezogen ist: die Meldung verspricht keinen und nennt den Support', async () => {
  for (const bereich of ['podo', 'physio']) {
    baue(bereich, { belegnummer: '147-12' }, [{ id: 'z-alt', am: OKT, status: 'eingereicht' }, { id: 'z-hier', am: NOV, status: 'abgesetzt' }], 'z-hier');
    const r = await korrektur('z-hier');
    abgelehnt(r, 409, DOPPELT);
    assert.match(r.body.error, /lässt sich das hier nicht mehr eintragen\. Bitte den Support informieren/);
    assert.doesNotMatch(r.body.error, /„Status"|ZAA hochladen/);
    // Belegt, dass es wirklich keinen gibt: weder der Betrag noch die Rückmeldung der Kasse erreicht den alten Beleg.
    assert.equal((await betrag('z-alt', bereich === 'podo' ? 87.47 : 70.01)).status, 422);
    const zaa = await kasseMeldetFehler('z-alt');
    assert.deepEqual([zaa.status, zaa.body.nichtZugeordnet, zeile('z-alt').status], [200, 1, 'eingereicht']);
  }
});

test('K3-B1 Altbestand Podologie: der alte Beleg blieb „eingereicht"; frei bis zur nächsten Absetzung, dann gesperrt', async () => {
  // Bis 26.11.2026 (2b9d82fa) setzte der Statusdialog „Absetzung" nur an der Verordnung. „In Behandlung" löste sie, der Beleg blieb stehen.
  baue('podo', { abrechnung_status: 'bereit' }, [{ id: 'z-alt', am: OKT, status: 'eingereicht' }], null);
  ok(await createPodo());
  assert.deepEqual(lage.db.abrechnung_zeile.map(z => z.status), ['eingereicht', 'eingereicht']);
  Object.assign(lage, { nummern: 0, geschrieben: [] });
  ok(await status({ status: 'abgesetzt', grund: 'Laut Schreiben', betrag: 87.47 }));
  Object.assign(lage, { nummern: 0, geschrieben: [] });
  const r = await oeffne();
  abgelehnt(r, 409, DOPPELT);
  assert.match(r.body.error, /Support/);
});

// ── K3-W1: Belegnummer beim Wieder-Öffnen ────────────────────────────────────────────────────────────────────────────
test('K3-W1 Statusdialog „In Behandlung": die Belegnummer bleibt an der Verordnung, eine vorhandene ändert sich nie', async () => {
  for (const [vorher, nachher] of [[null, 'B-v1'], ['B-fest', 'B-fest']]) {
    baue('podo', { belegnummer: vorher }, [{ id: 'z-1', am: OKT, status: 'abgesetzt', belegnummer: 'B-v1' }], 'z-1');
    ok(await oeffne());
    assert.deepEqual([rx().abrechnung_id, rx().belegnummer], [null, nachher]);
  }
});

// ── K3-W2: Belege aus Testdateien ────────────────────────────────────────────────────────────────────────────────────
for (const [name, bereich, lauf, teil] of /** @type {Array<[string, string, () => Promise<any>, number]>} */ ([['create', 'physio', create, 26.67], ['create-podologie', 'podo', createPodo, 29.16]])) {
  test(`K3-W2 ${name}: eine abgesetzte Zeile aus einer Testdatei sperrt nicht, eine echte daneben schon`, async () => {
    const probe = { id: 'z-test', am: DEZ, status: 'abgesetzt', absetzung_eur: 0, ab: { betriebsart: 'test' } };
    for (const abrechnung_status of ['bereit', null]) for (const zeigt of [null, 'z-test']) {
      baue(bereich, { abrechnung_status }, [probe], zeigt);
      ok(await lauf(), `${abrechnung_status}, zeigt auf ${zeigt}`);
      assert.equal(zeile('z-test').status, 'abgesetzt', 'die Testzeile bleibt, wie sie ist');
    }
    baue(bereich, { abrechnung_status: 'bereit' }, [probe, { id: 'z-echt', am: OKT, status: 'abgesetzt', absetzung_eur: teil }], null);
    abgelehnt(await lauf(), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
    baue(bereich, { abrechnung_status: 'rejected' }, [probe, { id: 'z-echt', am: OKT, status: 'abgesetzt' }], 'z-echt');
    abgelehnt(await lauf(), 422, 'VKZ01_GRUND_FEHLT');
  });
}

test('K3-W2 steht die Verordnung selbst wegen einer Testdatei auf „abgesetzt", bleibt der bekannte Weg offen', async () => {
  const probe = { id: 'z-test', am: OKT, status: 'abgesetzt', ab: { betriebsart: 'test' } };
  baue('podo', {}, [probe], 'z-test');
  abgelehnt(await createPodo(), 422, 'VKZ01_GRUND_FEHLT');
  ok(await oeffne());
  ok(await createPodo());
  baue('physio', {}, [probe], 'z-test');
  abgelehnt(await create(), 422, 'VKZ01_GRUND_FEHLT');
  ok(await vkz01('z-test'));
  ok(await create());
});

// ── K4-B1: „bereit" oder ohne Status, und kein abgesetzter Beleg ─────────────────────────────────────────────────────
const ID = '00000000-0000-4000-8000-000000000001';
const BEREICHE = ['physio', 'ergo', 'logo', 'podo'];
/** @param {string} bereich */
const erstelle = (bereich) => bereich === 'podo'
  ? rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: [ID], offeneEinheitenBestaetigt: true, betragBestaetigt: true })
  : rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: [ID] });
const liste = async () => (await rufe('POST', '/abrechnung/absetzung-sperren', { verordnungIds: [ID] })).body.sperren?.[ID];

test('K4-B1 bezahlt oder angenommen sperrt überall, eingereicht auch; frei bleibt nur Podologie ohne Zeiger', async () => {
  const daneben = [[], [{ id: 'z-weg', am: OKT, status: 'nachgereicht' }], [{ id: 'z-test', am: DEZ, status: 'abgesetzt', ab: { betriebsart: 'test' } }]];
  for (const bereich of BEREICHE) for (const abrechnung_status of ['bereit', null]) for (const zeigt of [null, 'z-1']) for (const mehr of daneben) {
    for (const [st, ab, bezahlt] of /** @type {Array<[string, any, boolean]>} */ ([['akzeptiert', {}, true], ['akzeptiert', { status: 'paid' }, true], ['eingereicht', { status: 'paid' }, true], ['eingereicht', { status: 'erstellt' }, false], ['eingereicht', { status: 'gesendet' }, false], ['eingereicht', { status: 'accepted' }, false]])) {
      const fall = [bereich, abrechnung_status, zeigt, st, ab.status, mehr[0]?.status].join(', ');
      baue(bereich, { id: ID, abrechnung_status }, [{ id: 'z-1', am: NOV, status: st, ab }, ...mehr], zeigt);
      const frei = bereich === 'podo' && !zeigt && !bezahlt;
      assert.equal((await liste())?.code, frei ? undefined : DOPPELT, `Auswahlliste: ${fall}`);
      if (frei) { ok(await erstelle(bereich), fall); continue; }
      const r = await erstelle(bereich);
      abgelehnt(r, 409, DOPPELT, fall);
      assert.equal(r.body.zeilenId, 'z-1', fall);
      assert.match(r.body.error, ab.status === 'paid' ? ALS_BEZAHLT : bezahlt ? /hat ihn angenommen/ : /gilt also als noch bei der Kasse/, fall);
    }
  }
});

test('K5 Altbestand Podologie ohne Zeiger, alte Abrechnung bezahlt: gesperrt; die Meldung nennt nur die Abrechnung bezahlt und den Support', async () => {
  for (const abrechnung_status of ['bereit', null]) for (const st of ['eingereicht', 'akzeptiert']) {
    const fall = `${abrechnung_status}, ${st}`;
    baue('podo', { id: ID, abrechnung_status }, [{ id: 'z-alt', am: OKT, status: st, ab: { status: 'paid' } }], null);
    const gelistet = await liste();
    const r = await erstelle('podo');
    abgelehnt(r, 409, DOPPELT, fall);
    for (const text of [gelistet?.error, r.body.error]) {
      assert.match(text, ALS_BEZAHLT, fall);
      assert.doesNotMatch(text, /Er ist bezahlt|Beleg ist bezahlt|hat ihn angenommen/, fall);
      assert.match(text, /lässt sich das hier nicht mehr eintragen\. Bitte den Support informieren\./, fall);
    }
  }
});

test('K4-B1 frei bleiben: kein Beleg, „nachgereicht", Testdatei, verworfener Entwurf und Zuzahlungsforderung (VKZ 03)', async () => {
  for (const bereich of BEREICHE) for (const [name, belege] of /** @type {Array<[string, any[]]>} */ ([
    ['kein Beleg', []], ['nachgereicht', [{ status: 'nachgereicht' }]], ['nachgereicht, bezahlte Abrechnung', [{ status: 'nachgereicht', ab: { status: 'paid' } }]], ['Testdatei', [{ status: 'eingereicht', ab: { betriebsart: 'test' } }]],
    ['verworfen', [{ status: 'eingereicht', ab: { status: 'verworfen' } }]], ['VKZ 03', [{ status: 'eingereicht', ab: { verarbeitungskennzeichen: '03' } }]], ['VKZ 03 bezahlt', [{ status: 'eingereicht', ab: { verarbeitungskennzeichen: '03', status: 'paid' } }]],
  ])) {
    baue(bereich, { id: ID, abrechnung_status: 'bereit' }, belege.map(b => ({ id: 'z-1', am: OKT, ...b })), null);
    assert.equal(await liste(), undefined, `${bereich}, ${name}`);
    ok(await erstelle(bereich), `${bereich}, ${name}`);
  }
});

test('K4-B1 andere Zustände bleiben wie bisher: die Statusprüfung der Wege antwortet, nicht diese Sperre', async () => {
  for (const [bereich, st] of [['physio', 'in_abrechnung'], ['physio', 'paid'], ['podo', 'gesendet'], ['podo', 'storniert']]) {
    baue(bereich, { id: ID, abrechnung_status: st }, [{ id: 'z-1', am: OKT, status: 'eingereicht' }], 'z-1');
    assert.equal(await liste(), undefined, st);
    const r = await erstelle(bereich);
    abgelehnt(r, 409, undefined, st);
    assert.equal(r.body.code, undefined, st);
  }
});

test('K4-B1 Weg heraus bei „bereit": Podologie nennt den Support, weil der Statusdialog ablehnt; sonst führt die Rückmeldung der Kasse weiter', async () => {
  baue('podo', { id: ID, abrechnung_status: 'bereit' }, [{ id: 'z-1', am: OKT, status: 'eingereicht' }], 'z-1');
  const podo = await erstelle('podo');
  assert.match(podo.body.error, /Bitte den Support informieren/);
  assert.doesNotMatch(podo.body.error, /„Status"/);
  assert.equal((await rufe('PATCH', `/verordnung/${ID}/abrechnungsstatus`, { status: 'abgesetzt', grund: 'Laut Schreiben', betrag: 87.47 })).status, 409, 'aus „bereit" gibt es kein „Absetzung"');
  baue('physio', { id: ID, abrechnung_status: 'bereit', belegnummer: '147-12' }, [{ id: 'z-1', am: OKT, status: 'eingereicht', belegnummer: '147-12' }], 'z-1');
  assert.match((await erstelle('physio')).body.error, /„ZAA hochladen"/);
  ok(await kasseMeldetFehler('z-1'));
  ok(await betrag('z-1', 70.01));
  ok(await korrektur('z-1'));
});

for (const bereich of ['physio', 'podo']) {
  test(`K4-B1 ${bereich}: abgebrochenes Erstellen lässt sich wiederholen, ob der eigene Entwurf verworfen ist oder stehen blieb`, async () => {
    for (const aufraeumen of [true, false]) {
      baue(bereich, { id: ID, abrechnung_status: 'bereit' }, [], null);
      lage.stoerung = (m, t) => m === 'PATCH' && (t === 'prescriptions' || (t === 'abrechnung' && !aufraeumen)) ? 'synthetisch' : null;
      assert.ok((await erstelle(bereich)).status >= 400);
      lage.stoerung = null;
      const [entwurf] = lage.db.abrechnung;
      assert.deepEqual([entwurf.status === 'verworfen', lage.db.abrechnung_zeile.length, rx().abrechnung_status, rx().abrechnung_id], [aufraeumen, 0, 'bereit', null], 'Entwurf ohne Beleg');
      ok(await erstelle(bereich), `aufgeräumt: ${aufraeumen}`);
      assert.equal(lage.db.abrechnung_zeile.length, 1);
    }
  });
  test(`K4-B1 ${bereich}: scheitert erst ein Schritt nach der Verknüpfung, ist die Verordnung vergeben und es entsteht keine zweite Rechnung`, async () => {
    for (const [methode, tabelle, feld] of [['PATCH', 'prescriptions', 'belegnummer'], ['POST', 'abrechnung_zeile', '']]) {
      baue(bereich, { id: ID, abrechnung_status: 'bereit', belegnummer: null }, [], null);
      lage.stoerung = (m, t, daten) => m === methode && t === tabelle && (!feld || feld in daten) ? 'synthetisch' : null;
      ok(await erstelle(bereich));
      lage.stoerung = null;
      const vorher = lage.db.abrechnung.length;
      assert.notEqual(rx().abrechnung_status, 'bereit');
      assert.equal((await erstelle(bereich)).status, 409, tabelle);
      assert.equal(lage.db.abrechnung.length, vorher);
    }
  });
}

test('K4-B1 Altfall bis 14.12.2026 (e83d483c): Datei und Beleg stehen, die Verordnung blieb „bereit"; keine zweite Rechnung', async () => {
  for (const bereich of ['physio', 'ergo', 'logo']) {
    baue(bereich, { id: ID, abrechnung_status: 'bereit', belegnummer: '147-12' }, [{ id: 'z-1', am: NOV, status: 'eingereicht', belegnummer: '147-12' }], null);
    const r = await erstelle(bereich);
    abgelehnt(r, 409, DOPPELT, bereich);
    assert.match(r.body.error, /Beleg 147-12 in der Abrechnung R-z-1.*Support/);
  }
});

test('K4-B1 Privat, Selbstzahler und BG: keine Sperre in der Liste, und der Kassenweg nennt weiter seinen eigenen Grund', async () => {
  for (const bereich of ['physio', 'podo']) for (const rezeptart of ['privat', 'selbstzahler', 'bg']) {
    baue(bereich, { id: ID, abrechnung_status: 'bereit', rezeptart }, [], null);
    assert.equal(await liste(), undefined);
    const r = await erstelle(bereich);
    abgelehnt(r, 422, undefined, `${bereich}, ${rezeptart}`);
    assert.notEqual(r.body.code, DOPPELT);
  }
});
