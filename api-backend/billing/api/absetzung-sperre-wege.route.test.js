// SK0, Korrektur 1: Altbestand, zweite Einreichung und halbe Schreibvorgänge auf allen Wegen. Echte Router, siehe Harness.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, [], 'jede Änderung an Beleg und Verordnung ist mandantengefiltert'));
const KASSE = '108310400';
const PODO = { brutto_eur: 108.3, zuzahlung_eur: 20.83, netto_eur: 87.47 };
const BETRAG_FORMAT = 'Bitte einen Betrag in Euro und Cent eintragen (höchstens zwei Nachkommastellen).';

/** Voll abgesetzter Fall. @param {string} id @param {any} [rxMehr] @param {any} [zMehr] */
const physio = (id, rxMehr = {}, zMehr = {}) => { const rx = { ...physioVerordnung(id), ...rxMehr }; return { rx, z: zeileZu(rx, { absetzung_eur: 70.01, ...zMehr }) }; };
/** @param {string} id @param {any} [rxMehr] @param {any} [zMehr] */
const podo = (id, rxMehr = {}, zMehr = {}) => { const rx = { ...podoVerordnung(id), absetzung_betrag: 87.47, ...rxMehr }; return { rx, z: zeileZu(rx, { ...PODO, absetzung_eur: 87.47, ...zMehr }) }; };
/** Neuerer Beleg derselben Verordnung in einer zweiten Abrechnung. @param {{ rx: any, z: any }} f @param {any} [zMehr] */
const neuer = (f, zMehr = {}) => ({ ...f.z, id: `${f.z.id}-neu`, abrechnung_id: 'ab-neu', status: 'akzeptiert', absetzung_eur: 0, ...zMehr });
/** @param {Array<{ rx: any, z: any }>} faelle @param {{ zeilen?: any[], ab?: any, art?: string }} [mehr] */
function baue(faelle, { zeilen = [], ab = null, art = 'erprobung' } = {}) {
  stelle(faelle.map(f => f.rx), [...faelle.map(f => f.z), ...zeilen]);
  lage.db.terapeut_zertifikat[0].betriebsart = art;
  if (ab) lage.db.abrechnung.push({ id: 'ab-neu', owner_id: 'inhaber', rechnungsnummer: '2026-50-1', created_at: '2026-12-10T09:00:00Z', kostentraeger_ik: KASSE, status: 'paid', betriebsart: 'echt', ...ab });
}
/** @param {string} id @param {string} [grund] */
const vkz01 = (id, grund = 'datei_abgewiesen') => rufe('POST', `/abrechnung/zeile/z-${id}/vkz01-ausnahme`, { grund });
/** @param {string[]} ids */
const create = (ids) => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids });
/** @param {string[]} ids @param {any} [mehr] */
const createPodo = (ids, mehr = {}) => rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ids, offeneEinheitenBestaetigt: true, ...mehr });
/** @param {string[]} ids @param {any} [mehr] */
const korrektur = (ids, mehr = {}) => rufe('POST', '/abrechnung/korrektur', { zeilenIds: ids.map(i => `z-${i}`), grund: 'Test', ...mehr });
/** @param {string} id @param {any} body */
const status = (id, body) => rufe('PATCH', `/verordnung/${id}/abrechnungsstatus`, body);
/** @param {string} id @param {any} betragEur */
const betrag = (id, betragEur) => rufe('PATCH', `/abrechnung/zeile/z-${id}/absetzung`, { betragEur, grund: 'Laut Schreiben' });
/** @param {any} r @param {number} st @param {string} [code] */
const abgelehnt = (r, st, code) => {
  assert.equal(r.status, st, JSON.stringify(r.body));
  if (code) assert.equal(r.body.code, code);
  assert.equal(lage.nummern, 0, 'keine Nummer verbraucht');
  assert.deepEqual(lage.geschrieben, [], 'nichts geschrieben');
};
const zeile = (id = 'v1') => lage.db.abrechnung_zeile.find(z => z.id === `z-${id}`);
const rx = (id = 'v1') => lage.db.prescriptions.find(v => v.id === id);
/** Die Datenbank kennt nur UUIDs. @param {number} n */
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
/** Podologie, über den Statusdialog mit Grund wieder geöffnet und auf „Bereit" gesetzt. @param {string} id @param {any} [rxMehr] @param {any} [zMehr] */
const podoBereit = (id, rxMehr = {}, zMehr = {}) => podo(id, { abrechnung_status: 'bereit', absetzung_betrag: null, ...rxMehr }, zMehr);
/** @param {any} r */
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.body));

// ── B1: dieselbe Rückfrage auf allen drei Podologie-Wegen ────────────────────────────────────────────────────────────
test('B1 „abgesetzt" → „in Behandlung": geratener Altbetrag fragt einmal nach, bestätigt geht es', async () => {
  baue([podo('v1', { absetzung_betrag: null })]);
  const r = await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' });
  abgelehnt(r, 428, 'ABSETZUNG_BETRAG_BESTAETIGEN');
  assert.equal(r.body.bestaetigungErforderlich, true);
  assert.match(r.body.error, /B-v1/);
  ok(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen', betragBestaetigt: true }));
  assert.equal(rx().abrechnung_id, null);
});

test('B1 create-podologie: geratener Altbetrag fragt nach, wenn die Verordnung schon wieder geöffnet ist', async () => {
  baue([podo('v1', { absetzung_betrag: null })]);
  for (const mehr of [{}, { betragBestaetigt: true }]) abgelehnt(await createPodo(['v1'], mehr), 422, 'VKZ01_GRUND_FEHLT');
  for (const mehr of [{ abrechnung_status: 'bereit', abrechnung_id: null }, { abrechnung_status: null, abrechnung_id: null }]) {
    baue([podo('v1', { absetzung_betrag: null, ...mehr })]);
    abgelehnt(await createPodo(['v1']), 428, 'ABSETZUNG_BETRAG_BESTAETIGEN');
    abgelehnt(await createPodo(['v1'], { betragBestaetigt: 'ja' }), 428, 'ABSETZUNG_BETRAG_BESTAETIGEN');
    ok(await createPodo(['v1'], { betragBestaetigt: true }));
  }
});

test('B1 die Bestätigung hebt keine Sperre auf', async () => {
  baue([podo('v1', { absetzung_betrag: 29.16 }, { absetzung_eur: 29.16 })]);
  abgelehnt(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen', betragBestaetigt: true }), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
  abgelehnt(await createPodo(['v1'], { betragBestaetigt: true }), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
});

// ── B2: nie zweimal neu einreichen ───────────────────────────────────────────────────────────────────────────────────
test('B2 VKZ 01: Verordnung steht schon bezahlt in einer neueren Abrechnung', async () => {
  const f = physio('v1', { abrechnung_id: 'ab-neu', abrechnung_status: 'paid' });
  baue([f], { zeilen: [neuer(f)], ab: {} });
  abgelehnt(await vkz01('v1'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
  assert.equal(rx().abrechnung_status, 'paid');
});

test('B2 Altfall: alte Zeile steht noch auf „abgesetzt", der neuere Beleg entscheidet, auf jedem Weg', async () => {
  for (const abrechnung_id of ['ab-alt', null]) for (const abrechnung_status of ['rejected', 'bereit']) {
    const f = physio('v1', { abrechnung_id, abrechnung_status });
    baue([f], { zeilen: [neuer(f)], ab: {} });
    abgelehnt(await vkz01('v1'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
    abgelehnt(await korrektur(['v1']), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
    abgelehnt(await create(['v1']), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
    const p = podo('v1', { abrechnung_id, abrechnung_status, ...(abrechnung_status === 'bereit' ? { absetzung_betrag: null } : {}) });
    baue([p], { zeilen: [neuer(p)], ab: {} });
    abgelehnt(await createPodo(['v1'], { betragBestaetigt: true }), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
    if (abrechnung_id && abrechnung_status === 'rejected') abgelehnt(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
  }
});

test('B2 neuerer Beleg ohne Datum gilt als neuer; Testdatei, verworfener Entwurf und Zuzahlungsforderung zählen nicht', async () => {
  const f = physio('v1');
  baue([f], { zeilen: [neuer(f)], ab: { created_at: null } });
  abgelehnt(await vkz01('v1'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
  for (const ab of [{ betriebsart: 'test' }, { status: 'verworfen' }, { verarbeitungskennzeichen: '03' }]) {
    const g = physio('v1');
    baue([g], { zeilen: [neuer(g)], ab });
    ok(await vkz01('v1'));
  }
});

test('B2 zweimal abgesetzt: der neueste Beleg zählt, beide gehen danach auf „nachgereicht"', async () => {
  const f = physio('v1', { abrechnung_id: 'ab-neu', abrechnung_status: 'bereit' });
  baue([f], { zeilen: [neuer(f, { status: 'abgesetzt', absetzung_eur: 70.01 })], ab: { status: 'rejected' } });
  abgelehnt(await vkz01('v1'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
  ok(await create(['v1']));
  assert.deepEqual(lage.db.abrechnung_zeile.map(z => z.status), ['nachgereicht', 'nachgereicht', 'eingereicht']);
});

test('B2 fremde Verordnung am eigenen Beleg: 404, nichts geschrieben', async () => {
  const f = physio('v1', { owner_id: 'fremd' });
  baue([f]);
  f.z.owner_id = 'inhaber';
  abgelehnt(await vkz01('v1'), 404);
});

test('B2 zwei gleichzeitige Aufrufe: einer gewinnt, danach weder VKZ 01 noch Korrektur ein zweites Mal', async () => {
  baue([physio('v1')]);
  const [a, b] = await Promise.all([vkz01('v1'), vkz01('v1')]);
  assert.deepEqual([a.status, b.status].sort(), [200, 409]);
  assert.equal([a, b].find(x => x.status === 409)?.body.code, 'BELEG_SCHON_NEU_EINGEREICHT');
  assert.equal(zeile().status, 'abgesetzt', 'beim Vorbereiten noch nicht nachgereicht');
  ok(await create(['v1']));
  assert.equal(zeile().status, 'nachgereicht');
  assert.equal(zeile().absetzung_eur, 70.01, 'die Geschichte bleibt am Beleg');
  assert.equal((await vkz01('v1')).status, 422);
  assert.equal((await korrektur(['v1'])).status, 422);
  assert.equal(lage.nummern, 2);
});

test('B2 zwei gleichzeitige Einreichungen derselben Verordnung: eine Datei, der andere Entwurf wird verworfen', async () => {
  for (const [bau, lauf] of /** @type {Array<[() => any, () => Promise<any>]>} */ ([
    [() => physio('v1', { abrechnung_status: 'bereit' }), () => create(['v1'])], [() => physio('v1'), () => korrektur(['v1'])],
    [() => podo('v1'), () => korrektur(['v1'])], [() => podoBereit('v1'), () => createPodo(['v1'], { betragBestaetigt: true })]])) {
    baue([bau()]);
    // Schranke: Beide haben gelesen und geprüft, bevor einer schreibt. Sonst scheitert der zweite je nach Tempo schon am Eingang.
    /** @type {Array<() => void>} */ const warten = [];
    lage.stoerung = (m, t) => m === 'POST' && t === 'abrechnung'
      ? new Promise(weiter => { warten.push(() => weiter(null)); if (warten.length === 2) warten.forEach(w => w()); }) : null;
    const [a, b] = await Promise.all([lauf(), lauf()]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409], JSON.stringify([a.body, b.body]));
    assert.equal(lage.db.abrechnung.filter(x => x.storage_path).length, 1);
    assert.equal(lage.db.abrechnung.filter(x => x.status === 'verworfen').length, 1);
    assert.equal(lage.db.abrechnung_zeile.filter(z => z.status === 'eingereicht').length, 1);
  }
});

test('B2 Podologie: „in Behandlung" gleichzeitig mit der Korrektur, nur eines geht durch', async () => {
  baue([podo('v1')]);
  lage.stoerung = (m, t, d) => { if (m === 'PATCH' && t === 'prescriptions' && d.abrechnung_id === null) Object.assign(rx(), { abrechnung_id: 'ab-neu', abrechnung_status: 'gesendet', absetzung_betrag: null }); return null; };
  const r = await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.equal(rx().abrechnung_id, 'ab-neu');
});

test('B2 Testdatei: die alte Zeile bleibt abgesetzt, erst die echte Einreichung setzt sie auf „nachgereicht"', async () => {
  baue([podo('v1')], { art: 'test' });
  ok(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }));
  ok(await createPodo(['v1'], { betragBestaetigt: true }));
  assert.equal(zeile().status, 'abgesetzt');
  assert.deepEqual([rx().abrechnung_id, rx().abrechnung_status], [null, null]);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  ok(await createPodo(['v1'], { betragBestaetigt: true }));
  assert.equal(zeile().status, 'nachgereicht');
  assert.equal(rx().absetzung_betrag, null);
});

// ── B3: der Server sagt, was gesperrt ist ────────────────────────────────────────────────────────────────────────────
test('B3 Sperrliste: je Verordnung Grund und Beleg, fremde und freie fehlen', async () => {
  const [v1, v2, v3, v4, v5, v6, unbekannt] = [1, 2, 3, 4, 5, 6, 7].map(uuid);
  const neu = physio(v3);
  const teil = physio(v1, {}, { absetzung_eur: 26.67 });
  baue([teil, physio(v2, { abrechnung_status: 'bereit' }), neu, podo(v4, { absetzung_betrag: null, abrechnung_status: 'bereit' }, { absetzung_eur: 0 }), physio(v5, { owner_id: 'fremd' }, { absetzung_eur: 1, owner_id: 'fremd' }), physio(v6)], { zeilen: [neuer(neu)], ab: {} });
  const r = await rufe('POST', '/abrechnung/absetzung-sperren', { verordnungIds: [v1, v2, v3, v4, v5, v6, unbekannt] });
  ok(r);
  assert.deepEqual(Object.fromEntries(Object.entries(r.body.sperren).map(([k, s]) => [k, s.code])),
    { [v1]: 'TEILABSETZUNG_NICHT_UNTERSTUETZT', [v3]: 'BELEG_SCHON_NEU_EINGEREICHT', [v4]: 'ABSETZUNG_BETRAG_FEHLT', [v6]: 'VKZ01_GRUND_FEHLT' });
  assert.deepEqual([r.body.sperren[v1].zeilenId, r.body.sperren[v1].abrechnungId, r.body.sperren[v1].belegnummer], [`z-${v1}`, 'ab-alt', `B-${v1}`]);
  assert.equal(r.body.sperren[v3].abrechnungId, 'ab-neu', 'geklärt wird am neueren Beleg');
  assert.equal(r.body.sperren[v6].abrechnungId, 'ab-alt', '„Absetzung klären" führt zum abgesetzten Beleg');
  assert.deepEqual(lage.geschrieben, []);
  assert.equal((await rufe('POST', '/abrechnung/absetzung-sperren', { verordnungIds: v1 })).status, 400);
  lage.stoerung = (m, t) => m === 'GET' && t === 'abrechnung_zeile' && 'weg';
  assert.equal((await rufe('POST', '/abrechnung/absetzung-sperren', { verordnungIds: [v1] })).body.code, 'ABSETZUNG_NICHT_LESBAR');
});

test('Lange Liste: ein Beleg hinter der Antwortgrenze der Datenbank wird nicht übersehen', async () => {
  const viele = Array.from({ length: 120 }, (_, i) => physio(uuid(i), { abrechnung_status: 'bereit' }, i === 119 ? { absetzung_eur: 26.67 } : {}));
  baue(viele);
  lage.maxZeilen = 40;
  const r = await rufe('POST', '/abrechnung/absetzung-sperren', { verordnungIds: viele.map(f => f.rx.id) });
  ok(r);
  assert.deepEqual(Object.keys(r.body.sperren), [uuid(119)]);
  baue(viele.slice(-3));
  lage.maxZeilen = 1;
  lage.stoerung = (m, t) => { if (t === 'prescriptions') lage.maxZeilen = 1000; else if (t === 'abrechnung_zeile') lage.maxZeilen = 1; return null; };
  abgelehnt(await create([117, 118, 119].map(uuid)), 422, 'TEILABSETZUNG_NICHT_UNTERSTUETZT');
});

// ── W2: ein halber Schreibvorgang verliert keinen Betrag und meldet keinen Erfolg ────────────────────────────────────
for (const [name, bau, lauf] of /** @type {Array<[string, () => any, () => Promise<any>]>} */ ([
  ['Korrektur Physio', () => physio('v1'), () => korrektur(['v1'])], ['Korrektur Podologie', () => podo('v1'), () => korrektur(['v1'])],
  ['Erstrechnung Physio', () => physio('v1', { abrechnung_status: 'bereit', status: 'confirmed' }), () => create(['v1'])], ['Erstrechnung Podologie', () => podoBereit('v1'), () => createPodo(['v1'], { betragBestaetigt: true })]])) {
  test(`W2 ${name}: Veröffentlichung scheitert, Entwurf verworfen, Verordnung samt Betrag wie vorher`, async () => {
    baue([bau()]);
    const { abrechnung_id, abrechnung_status, absetzung_betrag, status: st } = rx();
    lage.stoerung = (m, t, d) => m === 'PATCH' && t === 'abrechnung' && d.storage_path && 'Schreibfehler';
    const r = await lauf();
    assert.equal(r.status, 500, JSON.stringify(r.body));
    assert.deepEqual({ ...rx(), leads: 0, aerzte: 0, prescription_sessions: 0, ...{ abrechnung_id, abrechnung_status, absetzung_betrag, status: st } }, { ...rx(), leads: 0, aerzte: 0, prescription_sessions: 0 });
    assert.equal(rx().abrechnung_id, 'ab-alt');
    assert.equal(zeile().status, 'abgesetzt');
    assert.equal(lage.db.abrechnung.at(-1).status, 'verworfen');
    assert.equal(lage.db.abrechnung_zeile.length, 1);
    lage.stoerung = null;
    ok(await lauf());
  });
  test(`W2 ${name}: Kopf doch geschrieben, nur die Antwort ging verloren: nichts zurückdrehen, Status unklar`, async () => {
    baue([bau()]);
    lage.stoerung = (m, t, d) => { if (m === 'PATCH' && t === 'abrechnung' && d.storage_path) { Object.assign(lage.db.abrechnung.at(-1), d); return 'Verbindung weg'; } return null; };
    const r = await lauf();
    assert.ok([409, 500].includes(r.status), JSON.stringify(r.body));
    assert.notEqual(rx().abrechnung_id, 'ab-alt', 'die Verordnung bleibt an der veröffentlichten Datei');
    assert.ok(Object.keys(lage.dateien).length >= 2, 'Dateien bleiben');
    assert.equal(zeile().absetzung_eur, 87.47 === zeile().netto_eur ? 87.47 : 70.01, 'der Betrag steht weiter am Beleg');
  });
}

test('W2 Statusdialog: Beleg nicht geschrieben, dann bleibt auch die Verordnung beim alten Stand', async () => {
  baue([podo('v1', { abrechnung_status: 'gesendet', absetzung_betrag: null }, { status: 'eingereicht', absetzung_eur: 0, absetzung_grund: null })]);
  lage.stoerung = (m, t) => m === 'PATCH' && t === 'abrechnung_zeile' && 'Schreibfehler';
  const r = await status('v1', { status: 'abgesetzt', grund: 'Schreiben', betrag: 87.47 });
  assert.equal(r.status, 500, JSON.stringify(r.body));
  assert.deepEqual([rx().abrechnung_status, rx().absetzung_betrag, rx().absetzung_grund], ['gesendet', null, null]);
  lage.stoerung = null;
  ok(await status('v1', { status: 'abgesetzt', grund: 'Schreiben', betrag: 87.47 }));
  assert.deepEqual([rx().absetzung_betrag, zeile().absetzung_eur, zeile().status], [87.47, 87.47, 'abgesetzt']);
});

test('W2 Betrag nachtragen: jeder Schreibfehler wird gemeldet, kein Teilstand löst die Rückfrage aus', async () => {
  for (const tabelle of ['prescriptions', 'abrechnung_zeile']) {
    baue([podo('v1', { absetzung_betrag: null }, { absetzung_eur: 0 })]);
    lage.stoerung = (m, t) => m === 'PATCH' && t === tabelle && 'Schreibfehler';
    assert.equal((await betrag('v1', 87.47)).status, 500);
    lage.stoerung = null;
    abgelehntTrotzTeilstand(await korrektur(['v1']));
    ok(await betrag('v1', 87.47));
    ok(await korrektur(['v1']));
  }
});
/** @param {any} r */
function abgelehntTrotzTeilstand(r) { assert.equal(r.status, 422, JSON.stringify(r.body)); assert.equal(lage.nummern, 0); }

test('W2 alte Zeile lässt sich nicht markieren: Datei gilt, die Antwort warnt, ein zweiter Versuch bleibt gesperrt', async () => {
  for (const [f, lauf] of /** @type {Array<[any, () => Promise<any>]>} */ ([[physio('v1'), () => korrektur(['v1'])], [podoBereit('v1'), () => createPodo(['v1'], { betragBestaetigt: true })], [physio('v1', { abrechnung_status: 'bereit' }), () => create(['v1'])]])) {
    baue([f]);
    lage.stoerung = (m, t, d) => m === 'PATCH' && t === 'abrechnung_zeile' && d.status === 'nachgereicht' && 'Schreibfehler';
    const r = await lauf();
    ok(r);
    assert.ok(r.body.warnungen.some((/** @type {any} */ w) => w.code === 'ALTER_BELEG_NICHT_MARKIERT'), JSON.stringify(r.body));
    assert.equal((await lauf()).body.code, 'BELEG_SCHON_NEU_EINGEREICHT');
  }
});

// ── W3, W5, K1, K2 ───────────────────────────────────────────────────────────────────────────────────────────────────
test('W3 Betrag eintragen: Komma, Text und negativ bekommen dieselbe Meldung wie im Statusdialog', async () => {
  baue([podo('v1', { abrechnung_status: 'gesendet', absetzung_betrag: null }, { absetzung_eur: 0 })]);
  for (const wert of ['70,01', 'abc', -5, 26.675, '1e2', '0x10']) {
    const [a, b] = [await betrag('v1', wert), await status('v1', { status: 'abgesetzt', grund: 'Schreiben', betrag: wert })];
    assert.deepEqual([a.status, a.body.error], [422, BETRAG_FORMAT], String(wert));
    assert.deepEqual([b.status, b.body.error], [422, BETRAG_FORMAT], String(wert));
  }
  for (const leer of [undefined, null, '', 0]) assert.equal((await betrag('v1', leer)).status, 400);
  assert.deepEqual(lage.geschrieben, []);
});

test('W5 „teilweise abgesetzt" → „abgesetzt" ohne Betrag: nachfragen, der alte Teilbetrag bleibt unangetastet', async () => {
  baue([podo('v1', { abrechnung_status: 'teilabsetzung', absetzung_betrag: 29.16 }, { status: 'teilabgesetzt', absetzung_eur: 29.16 })]);
  const r = await status('v1', { status: 'abgesetzt', grund: 'Jetzt alles' });
  abgelehnt(r, 422, 'ABSETZUNG_BETRAG_FEHLT');
  ok(await status('v1', { status: 'abgesetzt', grund: 'Jetzt alles', betrag: 87.47 }));
  assert.deepEqual([rx().absetzung_betrag, zeile().absetzung_eur, zeile().status], [87.47, 87.47, 'abgesetzt']);
});

test('K1 Kassenanteil 0 €: eigene Meldung statt „Betrag fehlt"', async () => {
  baue([physio('v1', {}, { netto_eur: 0, absetzung_eur: 0, brutto_eur: 10, zuzahlung_eur: 10 })]);
  const r = await korrektur(['v1']);
  abgelehnt(r, 422, 'KEIN_KASSENANTEIL');
  assert.match(r.body.error, /0 €/);
});

test('K2 Absetzung ohne Beleg: die Meldung nennt die Verordnung so, wie die Praxis sie kennt; auch bei „teilweise abgesetzt"', async () => {
  for (const abrechnung_status of ['rejected', 'teilabsetzung']) {
    const { rx: v } = podo('0a1b2c3d-0000', { abrechnung_status });
    stelle([v], []);
    const r = await createPodo([v.id]);
    abgelehnt(r, 422, 'ABSETZUNG_BETRAG_FEHLT');
    assert.match(r.body.error, /Mia Test/);
    assert.match(r.body.error, /25\.08\.2026/);
    assert.doesNotMatch(r.body.error, /0a1b2c3d/);
  }
});

// ── W4: Mandantengrenze und Betrag beim Einreichen ───────────────────────────────────────────────────────────────────
test('W4 Beleg eines anderen Mandanten entscheidet nichts, weder sperrend noch erlaubend', async () => {
  const f = physio('v1', { abrechnung_status: 'bereit' }, { owner_id: 'fremd', absetzung_eur: 26.67 });
  baue([f]);
  ok(await create(['v1']));
  baue([podo('v1', {}, { owner_id: 'fremd' })]);
  const r = await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' });
  abgelehnt(r, 422, 'ABSETZUNG_BETRAG_FEHLT');
});

test('W4 Podologie wieder geöffnet: der Betrag bleibt am alten Beleg, ein verlorener Anspruch stellt die Verordnung zurück', async () => {
  baue([podoBereit('v1'), podoBereit('v2')]);
  ok(await createPodo(['v1', 'v2'], { betragBestaetigt: true }));
  assert.deepEqual([rx('v1').absetzung_betrag, rx('v1').abrechnung_status, zeile('v1').absetzung_eur], [null, 'gesendet', 87.47]);
  baue([podoBereit('v1'), podoBereit('v2')]);
  lage.stoerung = (m, t, d) => { if (m === 'PATCH' && t === 'prescriptions' && d.abrechnung_status === 'gesendet') rx('v2').abrechnung_status = 'gesendet'; return null; };
  const r = await createPodo(['v1', 'v2'], { betragBestaetigt: true });
  assert.equal(r.status, 409, JSON.stringify(r.body));
  assert.deepEqual([rx('v1').absetzung_betrag, rx('v1').abrechnung_status, rx('v1').abrechnung_id], [null, 'bereit', 'ab-alt']);
});
