import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  ladeAbwesenheiten, ladeAbwesenheitenMitStatus, istAbwesend, abwesendeMitarbeiterIds, abwesenheitsGrund,
  abwesenheitTypLabel, setzeGrundSichtbar, setzeAbwesenheitVerwaltung, setzeAbwesenheitAusfall, darfAbwesenheitSehen,
  darfAbwesenheitVerwalten, ABWESENHEIT_NUR_LEITUNG,
} from './abwesenheit.js';

test('Ohne gesetzte Rolle ist alles gesperrt (fail closed)', () => {
  assert.equal(darfAbwesenheitSehen('a'), false);
  assert.equal(darfAbwesenheitVerwalten(), false);
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10', reason: 'Grippe' }], 'a', '2026-09-10'), 'Abwesend');
  setzeGrundSichtbar(() => true); // Ausgangslage der folgenden Tests: Inhabersicht
});

const EIN_TAG = [{ employee_id: 'a', start_date: '2026-09-10T00:00:00+00:00', end_date: '2026-09-10T23:59:59+00:00' }];

test('istAbwesend erkennt den genauen Tag', () => {
  assert.equal(istAbwesend(EIN_TAG, 'a', '2026-09-10'), true);
  assert.equal(istAbwesend(EIN_TAG, 'a', '2026-09-09'), false);
  assert.equal(istAbwesend(EIN_TAG, 'a', '2026-09-11'), false);
});

test('istAbwesend ignoriert fremde Mitarbeiter', () => {
  assert.equal(istAbwesend(EIN_TAG, 'b', '2026-09-10'), false);
});

test('istAbwesend mit leerer/fehlender Liste', () => {
  assert.equal(istAbwesend([], 'a', '2026-09-10'), false);
  assert.equal(istAbwesend(null, 'a', '2026-09-10'), false);
});

test('mehrtaegiger Eintrag deckt den ganzen Zeitraum ab', () => {
  const urlaub = [{ employee_id: 'a', start_date: '2026-09-10T00:00:00+00:00', end_date: '2026-09-14T00:00:00+00:00' }];
  assert.equal(istAbwesend(urlaub, 'a', '2026-09-10'), true);
  assert.equal(istAbwesend(urlaub, 'a', '2026-09-12'), true);
  assert.equal(istAbwesend(urlaub, 'a', '2026-09-14'), true);
  assert.equal(istAbwesend(urlaub, 'a', '2026-09-15'), false);
});

test('reines Datum ohne Uhrzeit (haeufigste Schreibweise) trifft trotzdem den Tag', () => {
  // Eine schreibende Stelle speichert nur 'YYYY-MM-DD' -> Postgres macht daraus 00:00 UTC.
  const nurDatum = [{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10' }];
  assert.equal(istAbwesend(nurDatum, 'a', '2026-09-10'), true);
});

test('abwesendeMitarbeiterIds sammelt ohne Duplikate', () => {
  const zwei = [
    { employee_id: 'a', start_date: '2026-09-10T00:00:00+00:00', end_date: '2026-09-10T23:59:59+00:00' },
    { employee_id: 'b', start_date: '2026-09-10T00:00:00+00:00', end_date: '2026-09-10T23:59:59+00:00' },
    { employee_id: 'a', start_date: '2026-09-10T00:00:00+00:00', end_date: '2026-09-12T23:59:59+00:00' },
  ];
  const ids = abwesendeMitarbeiterIds(zwei, '2026-09-10');
  assert.equal(ids.length, 2);
  assert.ok(ids.includes('a') && ids.includes('b'));
});

test('abwesenheitsGrund: reason vor note vor Typ-Label vor Standardtext', () => {
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10', reason: 'Zahnarzt' }], 'a', '2026-09-10'), 'Zahnarzt');
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10', note: 'Fortbildung extern' }], 'a', '2026-09-10'), 'Fortbildung extern');
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10', type: 'krank' }], 'a', '2026-09-10'), 'Krank');
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10' }], 'a', '2026-09-10'), 'Abwesend');
  assert.equal(abwesenheitsGrund([], 'a', '2026-09-10'), null);
});

test('ladeAbwesenheiten ohne Mitarbeiter fragt gar nicht erst an', async () => {
  const result = await ladeAbwesenheiten(null, { empIds: [], vonISO: 'x', bisISO: 'y' });
  assert.deepEqual(result, []);
});

test('ladeAbwesenheiten filtert ueber employee_id und Zeitraum', async () => {
  /** @type {any[]} */
  const aufrufe = [];
  const fake = {
    /** @param {string} tabelle */
    from(tabelle) { aufrufe.push(['from', tabelle]); return this; },
    /** @param {string} felder */
    select(felder) { aufrufe.push(['select', felder]); return this; },
    /**
     * @param {string} spalte
     * @param {any} werte
     */
    in(spalte, werte) { aufrufe.push(['in', spalte, werte]); return this; },
    /**
     * @param {string} spalte
     * @param {any} wert
     */
    lte(spalte, wert) { aufrufe.push(['lte', spalte, wert]); return this; },
    /**
     * @param {string} spalte
     * @param {any} wert
     */
    gte(spalte, wert) { aufrufe.push(['gte', spalte, wert]); return Promise.resolve({ data: EIN_TAG }); },
  };
  const result = await ladeAbwesenheiten(fake, { empIds: ['a'], vonISO: '2026-09-08T00:00:00Z', bisISO: '2026-09-14T23:59:59Z' });
  assert.deepEqual(result, EIN_TAG);
  assert.deepEqual(aufrufe[0], ['from', 'time_offs']);
  assert.deepEqual(aufrufe[2], ['in', 'employee_id', ['a']]);
});

test('Kollegen sehen nur „Abwesend", nie den Grund', () => {
  const eintrag = [{ employee_id: 'a', start_date: '2026-09-10', end_date: '2026-09-10', reason: 'Krankheit', type: 'krank' }];
  setzeGrundSichtbar(id => id === 'ich');
  try {
    assert.equal(abwesenheitsGrund(eintrag, 'a', '2026-09-10'), 'Abwesend');
    assert.equal(abwesenheitsGrund([{ ...eintrag[0], employee_id: 'ich' }], 'ich', '2026-09-10'), 'Krankheit');
  } finally {
    setzeGrundSichtbar(() => true);
  }
});

test('Chrome1911 Enddatum, Überlappung und Abbruch', async () => {
  const { abwesenheitFreigeben } = await import('./abwesenheit.js');
  setzeAbwesenheitVerwaltung(() => true);
  let count = 1, abfragen = 0, fragen = 0;
  const q = { select(){ return this; }, eq(){return this;}, in(){return this;}, is(){return this;},
    lt(/** @type {string} */ key, /** @type {string} */ val){ assert.equal(val,'2026-12-25T23:00:00.000Z'); return this; },
    gt(/** @type {string} */ key, /** @type {string} */ val){ assert.equal(val,'2026-12-23T23:00:00.000Z'); return {count,error:null}; } };
  const deps = { ownerId:'Chrome1911',empId:'Chrome1911 Physio',von:'2026-12-24',bis:'2026-12-25',
    supabase: { from(){abfragen++; return q;} }, showToast(){}, showConfirmModal(){fragen++; return false;} };
  assert.equal(await abwesenheitFreigeben({...deps,bis:'2026-12-20'}),false);
  assert.equal(abfragen,0);
  assert.equal(await abwesenheitFreigeben(deps),false);
  assert.equal(fragen,1);
  count = 0; assert.equal(await abwesenheitFreigeben(deps),true);
});

test('ladeAbwesenheiten nutzt team_abwesenheiten()-RPC fuer Kollegen (Art. 9 DSGVO) und time_offs nur fuer eigene Eintraege', async () => {
  /** @type {any[]} */
  const rpcAufrufe = [];
  /** @type {any[]} */
  const tabellenAufrufe = [];
  const fake = {
    /** @param {string} name @param {any} args */
    rpc(name, args) {
      rpcAufrufe.push([name, args]);
      return Promise.resolve({
        data: [
          { id: '1', employee_id: 'ich', start_date: '2026-09-10', end_date: '2026-09-10' },
          { id: '2', employee_id: 'kollege', start_date: '2026-09-11', end_date: '2026-09-11' },
          { id: '3', employee_id: 'anderer', start_date: '2026-09-12', end_date: '2026-09-12' },
        ],
        error: null,
      });
    },
    /** @param {string} t */
    from(t) { tabellenAufrufe.push(['from', t]); return this; },
    select() { return this; },
    /** @param {string} col @param {any} vals */
    in(col, vals) { tabellenAufrufe.push(['in', col, vals]); return this; },
    lte() { return this; },
    gte() {
      return Promise.resolve({
        data: [{ id: '1', employee_id: 'ich', start_date: '2026-09-10', end_date: '2026-09-10', type: 'urlaub', reason: 'Urlaub' }],
      });
    },
  };
  setzeGrundSichtbar(id => id === 'ich');
  try {
    const res = await ladeAbwesenheiten(fake, { empIds: ['ich', 'kollege'], vonISO: '2026-09-08T00:00:00Z', bisISO: '2026-09-14T23:59:59Z' });
    assert.equal(rpcAufrufe.length, 1);
    assert.equal(rpcAufrufe[0][0], 'team_abwesenheiten');
    assert.deepEqual(tabellenAufrufe[1], ['in', 'employee_id', ['ich']]);
    assert.equal(res.length, 2);
    assert.equal(res.find(r => r.employee_id === 'ich')?.reason, 'Urlaub');
    assert.equal(res.find(r => r.employee_id === 'kollege')?.reason, undefined);
  } finally {
    setzeGrundSichtbar(() => true);
  }
});

test('RPC-Ausfall: Rueckfall laedt fuer Kollegen nie reason/note/type und meldet die Luecke', async () => {
  /** @type {Array<{ felder: string, ids: string[] }>} */
  const abfragen = [];
  let felder = '', meldungen = 0;
  const fake = {
    rpc() { return Promise.resolve({ data: null, error: { message: 'function not found' } }); },
    from() { return this; },
    /** @param {string} f */
    select(f) { felder = f; return this; },
    /** @param {string} _spalte @param {string[]} ids */
    in(_spalte, ids) { abfragen.push({ felder, ids }); return this; },
    lte() { return this; },
    gte() { return Promise.resolve({ data: EIN_TAG }); },
  };
  setzeGrundSichtbar(id => id === 'ich');
  setzeAbwesenheitAusfall(() => { meldungen++; });
  try {
    const zeitraum = { vonISO: '2026-09-08T00:00:00Z', bisISO: '2026-09-14T23:59:59Z' };
    const status = await ladeAbwesenheitenMitStatus(fake, { empIds: ['ich', 'a'], ...zeitraum });
    assert.equal(status.unvollstaendig, true);
    assert.equal(meldungen, 0, 'Status-Variante meldet nicht selbst');
    assert.deepEqual(abfragen.map(x => x.ids), [['ich'], ['a']]);
    assert.match(abfragen[0].felder, /reason/);
    assert.doesNotMatch(abfragen[1].felder, /reason|note|type|\*/);
    assert.deepEqual(await ladeAbwesenheiten(fake, { empIds: ['a'], ...zeitraum }), EIN_TAG);
    assert.equal(meldungen, 1);
  } finally {
    setzeGrundSichtbar(() => true);
    setzeAbwesenheitAusfall(() => {});
  }
});

test('Fehler beim direkten Lesen gilt ebenfalls als Luecke, nicht als „niemand abwesend"', async () => {
  const fake = { from() { return this; }, select() { return this; }, in() { return this; }, lte() { return this; },
    gte() { return Promise.resolve({ data: null, error: { message: 'offline' } }); } };
  assert.deepEqual(await ladeAbwesenheitenMitStatus(fake, { empIds: ['a'], vonISO: 'x', bisISO: 'y' }), { zeilen: [], unvollstaendig: true });
});

test('Nicht-Inhaber: Freigabe endet vor jeder Abfrage mit Hinweis', async () => {
  const { abwesenheitFreigeben } = await import('./abwesenheit.js');
  /** @type {string[]} */
  const toasts = [];
  setzeAbwesenheitVerwaltung(() => false);
  const ok = await abwesenheitFreigeben({
    supabase: { from() { throw new Error('darf nicht abfragen'); } }, ownerId: 'o', empId: 'ich',
    von: '2026-12-24', bis: '2026-12-24', showToast: m => { toasts.push(m); }, showConfirmModal: () => true,
  });
  assert.equal(ok, false);
  assert.deepEqual(toasts, [ABWESENHEIT_NUR_LEITUNG]);
});

test('abwesenheitTypLabel und abwesenheitsGrund: type=abwesend und leerer/null Typ zeigen sauber „Abwesend“', () => {
  assert.equal(abwesenheitTypLabel('abwesend'), 'Abwesend');
  assert.equal(abwesenheitTypLabel(null), 'Abwesend');
  assert.equal(abwesenheitTypLabel(''), 'Abwesend');
  assert.equal(abwesenheitTypLabel(undefined), 'Abwesend');
  assert.equal(abwesenheitTypLabel('urlaub'), 'Urlaub');
  assert.equal(abwesenheitTypLabel('krank'), 'Krank');

  setzeGrundSichtbar(() => true);
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-12-01T00:00:00Z', end_date: '2026-12-01T00:00:00Z', type: 'abwesend' }], 'a', '2026-12-01'), 'Abwesend');
  assert.equal(abwesenheitsGrund([{ employee_id: 'a', start_date: '2026-12-01T00:00:00Z', end_date: '2026-12-01T00:00:00Z', type: null }], 'a', '2026-12-01'), 'Abwesend');
});
