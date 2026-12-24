// SK0, Korrektur 2: Abgesetzt heißt nicht „frei für eine neue Erstrechnung". Dazu Belegketten, halbe Rücknahmen und die
// Rechte der Sperrliste. Echte Router, siehe Harness.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { lage, rufe, stelle, physioVerordnung, podoVerordnung, zeileZu, schliessen } from './absetzung-sperre.harness.mjs';

after(schliessen);
afterEach(() => assert.deepEqual(lage.ohneMandant, [], 'jede Änderung an Beleg und Verordnung ist mandantengefiltert'));
const KASSE = '108310400';
const ALT = '2026-10-01T09:00:00Z';
const PODO = { brutto_eur: 108.3, zuzahlung_eur: 20.83, netto_eur: 87.47, absetzung_eur: 87.47 };

/** Voll abgesetzter Fall. @param {string} id @param {any} [rxMehr] @param {any} [zMehr] */
const physio = (id, rxMehr = {}, zMehr = {}) => { const rx = { ...physioVerordnung(id), ...rxMehr }; return { rx, z: zeileZu(rx, { absetzung_eur: 70.01, ...zMehr }) }; };
/** @param {string} id @param {any} [rxMehr] @param {any} [zMehr] */
const podo = (id, rxMehr = {}, zMehr = {}) => { const rx = { ...podoVerordnung(id), absetzung_betrag: 87.47, ...rxMehr }; return { rx, z: zeileZu(rx, { ...PODO, ...zMehr }) }; };
/** @param {Array<{ rx: any, z: any }>} faelle @param {{ zeilen?: any[], abrechnungen?: any[] }} [mehr] */
function baue(faelle, { zeilen = [], abrechnungen = [] } = {}) {
  stelle(faelle.map(f => f.rx), [...faelle.map(f => f.z), ...zeilen]);
  lage.db.terapeut_zertifikat[0].betriebsart = 'erprobung';
  lage.db.abrechnung.push(...abrechnungen.map(a => ({ owner_id: 'inhaber', rechnungsnummer: '2026-50-1', kostentraeger_ik: KASSE, status: 'rejected', betriebsart: 'echt', ...a })));
}
/** @param {string} zeilenId */
const vkz01 = (zeilenId) => rufe('POST', `/abrechnung/zeile/${zeilenId}/vkz01-ausnahme`, { grund: 'datei_abgewiesen' });
/** @param {string[]} ids */
const create = (ids) => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ids });
/** @param {string[]} ids @param {any} [mehr] */
const createPodo = (ids, mehr = {}) => rufe('POST', '/abrechnung/create-podologie', { kostentraegerIk: KASSE, verordnungIds: ids, offeneEinheitenBestaetigt: true, ...mehr });
/** @param {string} zeilenId */
const korrektur = (zeilenId) => rufe('POST', '/abrechnung/korrektur', { zeilenIds: [zeilenId], grund: 'Test', betragBestaetigt: true });
/** @param {string} id @param {any} body */
const status = (id, body) => rufe('PATCH', `/verordnung/${id}/abrechnungsstatus`, body);
/** @param {string[]} verordnungIds */
const sperren = (verordnungIds) => rufe('POST', '/abrechnung/absetzung-sperren', { verordnungIds });
/** @param {any} r @param {number} st @param {string} [code] */
const abgelehnt = (r, st, code) => {
  assert.equal(r.status, st, JSON.stringify(r.body));
  if (code) assert.equal(r.body.code, code, JSON.stringify(r.body));
  assert.equal(lage.nummern, 0, 'keine Nummer verbraucht');
  assert.deepEqual(lage.geschrieben, [], 'nichts geschrieben');
};
const zeile = (id = 'z-v1') => lage.db.abrechnung_zeile.find(z => z.id === id);
const rx = (id = 'v1') => lage.db.prescriptions.find(v => v.id === id);
/** @param {any} r */
const ok = (r) => assert.equal(r.status, 200, JSON.stringify(r.body));
/** @param {number} n */
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

// ── A: aus „abgesetzt" nie ohne Grund als VKZ 01 (plan-gkv302.md 20) ─────────────────────────────────────────────────
test('A Podologie abgesetzt, voller Betrag: direkt gesperrt, nach dem Statusdialog mit Grund frei', async () => {
  baue([podo('v1')]);
  const r = await createPodo(['v1'], { betragBestaetigt: true });
  abgelehnt(r, 422, 'VKZ01_GRUND_FEHLT');
  for (const wort of [/B-v1/, /Korrekturrechnung/, /Urbelege fehlten/, /Datei abgewiesen/, /„Status"/, /„In Behandlung"/]) assert.match(r.body.error, wort);
  assert.doesNotMatch(r.body.error, /VKZ|Nr\. 2/, 'Praxissprache');
  ok(await status('v1', { status: 'aktiv', grund: 'urbelege_fehlten' }));
  ok(await createPodo(['v1'], { betragBestaetigt: true }));
  assert.equal(rx().abrechnung_status, 'gesendet');
  assert.equal(zeile().status, 'nachgereicht');
});

for (const bereich of ['physio', 'ergo', 'logo']) {
  test(`A ${bereich} abgesetzt, voller Betrag: direkt an create gesperrt, die Meldung nennt den Knopf an der Abrechnung`, async () => {
    baue([physio('v1', { therapie_bereich: bereich })]);
    const r = await create(['v1']);
    abgelehnt(r, 422, 'VKZ01_GRUND_FEHLT');
    for (const wort of [/Korrekturrechnung/, /Urbelege fehlten/, /„Als VKZ 01 vorbereiten"/]) assert.match(r.body.error, wort);
    assert.doesNotMatch(r.body.error, /„In Behandlung"/, 'den Statusdialog gibt es hier nicht');
  });
}

test('A Physio nach vkz01-ausnahme: frei und eingereicht', async () => {
  baue([physio('v1')]);
  ok(await vkz01('z-v1'));
  assert.equal(rx().abrechnung_status, 'bereit');
  ok(await create(['v1']));
  assert.equal(zeile().status, 'nachgereicht');
});

test('A Podologie „Teilabsetzung" mit vollem Betrag: zuerst den Status berichtigen, dann mit Grund', async () => {
  baue([podo('v1', { abrechnung_status: 'teilabsetzung' }, { status: 'teilabgesetzt' })]);
  const r = await createPodo(['v1'], { betragBestaetigt: true });
  abgelehnt(r, 422, 'VKZ01_GRUND_FEHLT');
  assert.match(r.body.error, /zuerst .*Status auf „Absetzung"/);
  ok(await status('v1', { status: 'abgesetzt', grund: 'Nichts bezahlt', betrag: 87.47 }));
  ok(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }));
  ok(await createPodo(['v1'], { betragBestaetigt: true }));
});

test('A ohne Absetzung bleibt alles wie bisher: Status leer und „bereit", keine Rückfrage', async () => {
  for (const abrechnung_status of [null, 'bereit']) {
    const p = { ...physioVerordnung('v1'), abrechnung_id: null, abrechnung_status };
    stelle([p], []);
    ok(await create(['v1']));
    stelle([{ ...podoVerordnung('v1'), abrechnung_id: null, abrechnung_status }], []);
    ok(await createPodo(['v1']));
  }
});

// ── B: Physio-Publikation (Schalter) nach vkz01-ausnahme ─────────────────────────────────────────────────────────────
/** Reservierung und Abschluss, soweit dieser Weg an ihnen scheitern kann (db/SCHEMA-RLS.sql, abrechnung_idempotency_reserve). */
function publikation() {
  /** @type {any} */ let kopf;
  const hash = 'a'.repeat(64);
  lage.rpc = {
    physio_v1_hash: () => hash,
    artefakt_reserve: () => 'registry-1',
    artefakt_upload_done: () => true,
    physio_artefakt_readback: () => true,
    abrechnung_physio_abort: () => ({ state: 'aborted', abrechnungId: kopf.id }),
    abrechnung_idempotency_reserve: ({ p_payload }) => {
      const frei = lage.db.prescriptions.filter(r => p_payload.prescription_ids.includes(r.id) && (r.abrechnung_status ?? 'bereit') === 'bereit' && r.abrechnung_id === null);
      if (frei.length !== p_payload.prescription_ids.length) return { fehler: { code: 'PT409', message: 'PHYSIO_SOURCE_SCOPE_OR_CLAIM' } };
      kopf = { id: 'ab-v1', owner_id: 'inhaber', status: 'erstellt', created_at: '2026-12-20T09:00:00Z', updated_at: '2026-12-20T09:00:00Z', publication_generation: 1, publication_package_sha256: hash, kostentraeger_ik: KASSE };
      lage.db.abrechnung.push(kopf);
      return { state: 'preparing', worker_granted: true, abrechnungId: kopf.id, generation: 1, input_sha256: hash, updated_at: kopf.updated_at, rechnungsnummer: 'R2026-W51-001', datenaustauschreferenz: 42, transfernummer: 7 };
    },
    abrechnung_physio_finalize: ({ p_package }) => {
      for (const l of p_package.lines) {
        Object.assign(rx(l.prescription_id), { abrechnung_id: kopf.id, abrechnung_status: 'in_abrechnung' });
        lage.db.abrechnung_zeile.push({ id: `z-${l.prescription_id}-v1`, owner_id: 'inhaber', abrechnung_id: kopf.id, prescription_id: l.prescription_id, status: 'eingereicht', netto_eur: 70.01, absetzung_eur: 0, belegnummer: l.belegnummer });
      }
      return { ok: true, state: 'published', abrechnungId: kopf.id, zeilenGespeichert: p_package.lines.length };
    },
  };
}

test('B mit eingeschalteter Physio-Publikation: nach vkz01-ausnahme läuft die neue Erstrechnung durch', async (t) => {
  process.env.PHYSIO_PUBLIKATION_V1 = '1';
  t.after(() => { delete process.env.PHYSIO_PUBLIKATION_V1; });
  baue([physio('v1')]);
  publikation();
  ok(await vkz01('z-v1'));
  const r = await rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'], idempotencyKey: 'synthetic-sk0k2-0001' });
  ok(r);
  assert.deepEqual(r.body.warnungen, []);
  assert.equal(zeile().status, 'nachgereicht', 'der alte Beleg ist auch hier erledigt');
});

test('K4-B1 Physio-Publikation: abgebrochen oder schon veröffentlicht, derselbe Schlüssel läuft weiter durch', async (t) => {
  process.env.PHYSIO_PUBLIKATION_V1 = '1';
  t.after(() => { delete process.env.PHYSIO_PUBLIKATION_V1; });
  const nochmal = () => rufe('POST', '/abrechnung/create', { kostentraegerIk: KASSE, prescriptionIds: ['v1'], idempotencyKey: 'synthetic-sk0k4-0001' });
  baue([physio('v1', { abrechnung_status: 'bereit', abrechnung_id: null })]);
  lage.db.abrechnung_zeile = [];
  publikation();
  const { abrechnung_physio_finalize } = lage.rpc;
  lage.rpc.abrechnung_physio_finalize = () => ({ fehler: { code: 'XX000', message: 'synthetisch' } });
  assert.ok((await nochmal()).status >= 400);
  assert.deepEqual([rx().abrechnung_status, lage.db.abrechnung_zeile.length], ['bereit', 0], 'Entwurf ohne Beleg');
  lage.rpc.abrechnung_physio_finalize = abrechnung_physio_finalize;
  lage.db.abrechnung = lage.db.abrechnung.filter(a => a.id !== 'ab-v1');   // die Nachbildung legt denselben Entwurf neu an
  ok(await nochmal());
  assert.equal(lage.db.abrechnung_zeile.length, 1);
  // Danach steht die Verordnung auf „in_abrechnung": Die Datenbank erkennt den Schlüssel und gibt das alte Ergebnis zurück.
  lage.rpc.abrechnung_idempotency_reserve = () => ({ ok: true, state: 'published', abrechnungId: 'ab-v1', rechnungsnummer: 'R2026-W51-001', zeilenGespeichert: 1 });
  const r = await nochmal();
  ok(r);
  assert.deepEqual([r.body.replay, lage.db.abrechnung_zeile.length], [true, 1]);
});

test('B Vorbereiten löst den Zeiger; der Bezug bleibt über Beleg und Belegnummer erhalten', async () => {
  baue([physio('v1', { belegnummer: null })]);
  ok(await vkz01('z-v1'));
  assert.deepEqual([rx().abrechnung_id, rx().belegnummer], [null, 'B-v1']);
  assert.deepEqual([zeile().abrechnung_id, zeile().prescription_id, zeile().status], ['ab-alt', 'v1', 'abgesetzt']);
  baue([physio('v1', { belegnummer: 'B-fest' })]);
  ok(await vkz01('z-v1'));
  assert.equal(rx().belegnummer, 'B-fest', 'eine vergebene Belegnummer ändert sich nie');
});

// ── N-B1: welcher Beleg ist der neuere? ──────────────────────────────────────────────────────────────────────────────
/** Zwei Belege derselben Verordnung, die zweite ist die jüngste Absetzung. @param {any} f @param {any} altZeile @param {string | null} altDatum @param {string | null} neuDatum */
const zweiBelege = (f, altZeile, altDatum, neuDatum) => {
  Object.assign(f.z, altZeile);
  baue([f], { zeilen: [{ ...f.z, id: 'z-neu', abrechnung_id: 'ab-neu', status: 'abgesetzt', absetzung_eur: f.z.netto_eur }], abrechnungen: [{ id: 'ab-neu', created_at: neuDatum }] });
  lage.db.abrechnung[0].created_at = altDatum;
};
const DATEN = /** @type {Array<[string, string | null, string | null]>} */ ([['Fall A gleiches Datum', ALT, ALT], ['Fall B alter Beleg ohne Datum', null, '2026-12-10T09:00:00Z'], ['neuer Beleg ohne Datum', ALT, null], ['beide ohne Datum', null, null]]);

for (const [name, alt, neu] of DATEN) {
  test(`N-B1 ${name}: der nachgereichte alte Beleg sperrt den neuen nicht, auf jedem Weg`, async () => {
    const f = () => physio('v1', { abrechnung_id: 'ab-neu' });
    if (neu) {   // ohne Datum der Ursprungsdatei gibt es keine Korrekturrechnung (URI-Segment)
      zweiBelege(f(), { status: 'nachgereicht' }, alt, neu);
      ok(await korrektur('z-neu'));
    }
    zweiBelege(f(), { status: 'nachgereicht' }, alt, neu);
    ok(await vkz01('z-neu'));
    ok(await create(['v1']));
    zweiBelege(podo('v1', { abrechnung_id: 'ab-neu' }), { status: 'nachgereicht' }, alt, neu);
    ok(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }));
    ok(await createPodo(['v1'], { betragBestaetigt: true }));
  });
  test(`N-B1 ${name}, beide Belege noch offen: der Zeiger entscheidet, ohne ihn bleibt es gesperrt`, async () => {
    const f = () => physio('v1', { abrechnung_id: 'ab-neu' });
    zweiBelege(f(), {}, alt, neu);
    abgelehnt(await vkz01('z-v1'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
    if (alt) abgelehnt(await korrektur('z-v1'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
    ok(await vkz01('z-neu'));
    ok(await create(['v1']));
    assert.deepEqual(lage.db.abrechnung_zeile.map(z => z.status), ['nachgereicht', 'nachgereicht', 'eingereicht'], 'Vorbereiten ist keine Sackgasse');
    zweiBelege(podo('v1', { abrechnung_id: 'ab-neu' }), {}, alt, neu);
    ok(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }));
    ok(await createPodo(['v1'], { betragBestaetigt: true }));
    zweiBelege(physio('v1', { abrechnung_id: null, abrechnung_status: 'bereit' }), {}, alt, neu);
    abgelehnt(await create(['v1']), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
  });
}

test('N-B1 ein bezahlter oder noch laufender Beleg ohne klares Datum sperrt auch gegen den Zeiger', async () => {
  for (const st of ['akzeptiert', 'eingereicht']) for (const [, alt, neu] of DATEN) {
    zweiBelege(physio('v1', { abrechnung_id: 'ab-neu' }), { status: st, absetzung_eur: 0 }, alt, neu);
    abgelehnt(await vkz01('z-neu'), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
  }
});

test('N-B1 Kette aus drei Belegen: vom ersten aus wird nie eingereicht, vom letzten schon', async () => {
  const daten = [[ALT, '2026-11-01T09:00:00Z', '2026-12-01T09:00:00Z'], [ALT, ALT, ALT], [null, null, null], [null, ALT, ALT]];
  for (const [a, b, c] of daten) for (const ersterStatus of ['nachgereicht', 'abgesetzt']) for (const zweiterStatus of ['nachgereicht', 'abgesetzt']) {
    const bauDrei = (/** @type {any} */ f) => {
      f.z.status = ersterStatus;
      baue([f], {
        zeilen: [{ ...f.z, id: 'z-2', abrechnung_id: 'ab-2', status: zweiterStatus }, { ...f.z, id: 'z-3', abrechnung_id: 'ab-3', status: 'abgesetzt' }],
        abrechnungen: [{ id: 'ab-2', created_at: b }, { id: 'ab-3', created_at: c }],
      });
      lage.db.abrechnung[0].created_at = a;
    };
    const fall = JSON.stringify([a, b, c, ersterStatus, zweiterStatus]);
    bauDrei(physio('v1', { abrechnung_id: 'ab-3' }));
    for (const r of [await vkz01('z-v1'), await korrektur('z-v1')]) {
      assert.ok(r.status === 409 || r.status === 422, `${fall}: ${JSON.stringify(r.body)}`);
    }
    assert.deepEqual([lage.nummern, lage.geschrieben], [0, []], fall);
    if (c) ok(await korrektur('z-3'));
    bauDrei(physio('v1', { abrechnung_id: 'ab-3' }));
    ok(await vkz01('z-3'));
    ok(await create(['v1']));
    assert.equal(lage.db.abrechnung_zeile.filter(z => z.status === 'eingereicht').length, 1, fall);
    abgelehntOhneNummernpruefung(await create(['v1']));
  }
});
/** @param {any} r */
function abgelehntOhneNummernpruefung(r) { assert.equal(r.status, 409, JSON.stringify(r.body)); }

test('N-W4 R5: zeigt die Verordnung noch auf einen nachgereichten Beleg, öffnet der Statusdialog sie nicht', async () => {
  baue([podo('v1', {}, { status: 'nachgereicht' })]);
  abgelehnt(await status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' }), 409, 'BELEG_SCHON_NEU_EINGEREICHT');
});

test('N-B1 ältere offene Belege lassen sich nicht erledigen: Vorbereiten bricht ab, die Verordnung bleibt abgesetzt', async () => {
  for (const [f, lauf] of /** @type {Array<[any, () => Promise<any>]>} */ ([[physio('v1', { abrechnung_id: 'ab-neu' }), () => vkz01('z-neu')],
    [podo('v1', { abrechnung_id: 'ab-neu' }), () => status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' })]])) {
    zweiBelege(f, {}, ALT, ALT);
    lage.stoerung = (m, t) => m === 'PATCH' && t === 'abrechnung_zeile' && 'Schreibfehler';
    assert.equal((await lauf()).status, 500);
    assert.deepEqual([rx().abrechnung_id, rx().abrechnung_status], ['ab-neu', 'rejected']);
  }
});

test('N-B1 ein älterer offener Beleg ist teilweise bezahlt oder ohne Betrag: Vorbereiten sperrt, statt ihn still abzuhaken', async () => {
  for (const [absetzung_eur, code] of /** @type {Array<[number, string]>} */ ([[26.67, 'TEILABSETZUNG_NICHT_UNTERSTUETZT'], [0, 'ABSETZUNG_BETRAG_FEHLT']])) {
    for (const [f, lauf] of /** @type {Array<[any, () => Promise<any>]>} */ ([[physio('v1', { abrechnung_id: 'ab-neu' }), () => vkz01('z-neu')],
      [podo('v1', { abrechnung_id: 'ab-neu' }), () => status('v1', { status: 'aktiv', grund: 'datei_abgewiesen' })]])) {
      zweiBelege(f, { absetzung_eur }, ALT, '2026-12-10T09:00:00Z');
      abgelehnt(await lauf(), 422, code);
      assert.deepEqual([zeile().status, rx().abrechnung_id], ['abgesetzt', 'ab-neu']);
    }
  }
});

// ── N-W1: Datei verworfen, Verordnungen hängen noch ──────────────────────────────────────────────────────────────────
const WEGE = /** @type {Array<[string, () => any, () => Promise<any>]>} */ ([
  ['Erstrechnung Physio', () => physio('v1', { abrechnung_status: 'bereit', abrechnung_id: null }), () => create(['v1'])],
  ['Korrektur', () => physio('v1'), () => korrektur('z-v1')],
  ['Erstrechnung Podologie', () => podo('v1', { abrechnung_status: 'bereit', abrechnung_id: null, absetzung_betrag: null }), () => createPodo(['v1'], { betragBestaetigt: true })]]);
for (const [name, bau, lauf] of WEGE) {
  test(`N-W1 ${name}: Entwurf verworfen, Rücknahme gescheitert: die Meldung sagt genau das`, async () => {
    baue([bau()]);
    let verknuepft = false;
    lage.stoerung = (m, t, d) => {
      if (m === 'PATCH' && t === 'abrechnung' && d.storage_path) return 'Schreibfehler';
      if (m !== 'PATCH' || t !== 'prescriptions' || !('abrechnung_id' in d)) return null;
      if (verknuepft) return 'Schreibfehler';
      verknuepft = true;
      return null;
    };
    const r = await lauf();
    assert.equal(r.status, 500, JSON.stringify(r.body));
    assert.equal(r.body.code, 'VERORDNUNGEN_HAENGEN_AM_ENTWURF');
    for (const wort of [/verworfen/, /nicht (bei der Kasse )?eingereicht/, /hängen .*noch/, /Support/]) assert.match(r.body.error, wort);
    assert.doesNotMatch(r.body.error, /unklar|beibehalten|wieder wie vorher/);
    const kopf = lage.db.abrechnung.at(-1);
    assert.equal(kopf.status, 'verworfen');
    assert.ok(r.body.error.includes(kopf.rechnungsnummer), 'der Support findet den Vorgang');
    assert.equal(rx().abrechnung_id, kopf.id, 'Reihenfolge: erst verwerfen, dann lösen');
  });
  test(`N-W4 R8 ${name}: die Rücknahme fasst eine Verordnung nicht an, die inzwischen woanders hängt`, async () => {
    baue([bau()]);
    lage.stoerung = (m, t, d) => {
      if (m !== 'PATCH' || t !== 'abrechnung' || !d.storage_path) return null;
      Object.assign(rx(), { abrechnung_id: 'ab-anders', abrechnung_status: 'gesendet' });
      return 'Schreibfehler';
    };
    assert.equal((await lauf()).status, 500);
    assert.deepEqual([rx().abrechnung_id, rx().abrechnung_status], ['ab-anders', 'gesendet']);
  });
}

// ── N-W3, N-K1: wer darf die Sperrliste fragen, und womit ────────────────────────────────────────────────────────────
/** Mitarbeiter mit Zuordnung zu zwei Praxen des Inhabers. @param {(praxis: string, modul: string) => boolean} recht @param {string[]} [praxen] */
function alsMitarbeiter(recht, praxen = ['b1', 'b2']) {
  lage.nutzer = 'mitarbeiter';
  lage.db.profiles.push({ id: 'mitarbeiter', role: 'employee', owner_id: 'inhaber', is_active: true, plan_status: 'active' });
  lage.db.employee_business_assignments = praxen.map(business_id => ({ employee_id: 'mitarbeiter', business_id }));
  lage.db.businesses = [{ id: 'b1', owner_id: 'inhaber' }, { id: 'b2', owner_id: 'inhaber' }, { id: 'b-fremd', owner_id: 'fremd' }];
  lage.rpc.get_my_permissions = ({ p_business_id }) => ['abrechnung', 'calendar'].map(module => ({ module, has_access: recht(p_business_id, module) }));
}

test('N-W3 Sperrliste: Inhaber und Mitarbeiter mit dem Recht „Abrechnung" ja, alle anderen 403', async () => {
  const id = uuid(1);
  const laden = () => baue([physio(id, {}, { absetzung_eur: 26.67 })]);
  laden();
  ok(await sperren([id]));
  laden(); alsMitarbeiter((_, m) => m === 'abrechnung');
  assert.deepEqual(Object.keys((await sperren([id])).body.sperren), [id]);
  laden(); alsMitarbeiter((p, m) => p === 'b2' && m === 'abrechnung');
  ok(await sperren([id]));
  for (const [recht, praxen] of /** @type {Array<[(p: string, m: string) => boolean, string[]?]>} */ ([[(_, m) => m === 'calendar'], [() => false], [() => true, []], [() => true, ['b-fremd']]])) {
    laden(); alsMitarbeiter(recht, praxen);
    const r = await sperren([id]);
    abgelehnt(r, 403, 'KEINE_BERECHTIGUNG');
    assert.equal(r.body.sperren, undefined);
  }
});

test('N-W3, N-W4 R9 Sperrliste: keine UUID und zu lange Listen sind eine falsche Anfrage, kein Serverfehler', async () => {
  baue([]);
  for (const ids of [['abc'], [uuid(1), ''], [`${uuid(1)}x`], [7], [null], 'x', undefined, Array.from({ length: 5001 }, (_, i) => uuid(i))]) {
    assert.equal((await sperren(/** @type {any} */ (ids))).status, 400, JSON.stringify(ids)?.slice(0, 60));
  }
  ok(await sperren(Array.from({ length: 5000 }, (_, i) => uuid(i))));
  ok(await sperren([]));
});

test('N-K1 Sperrliste: fehlt der Beleg, nennt die Meldung den Patienten auch ohne patient_name', async () => {
  const id = uuid(1);
  stelle([physioVerordnung(id)], []);
  const r = await sperren([id]);
  ok(r);
  assert.match(r.body.sperren[id].error, /Mia Test/);
  assert.match(decodeURIComponent(lage.abfragen.find(a => a.startsWith('GET prescriptions')) || ''), /leads:patient_id\(first_name,last_name\)/, 'der Name muss mitgeladen werden');
});
