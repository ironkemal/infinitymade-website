import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { preisFehltErgoLogo } from '../zuzahlung/verordnung-soll.js';
import { validateBelegEntry, generateCsvString, stornierteZuzahlungIdsAusHistorie, offeneZuzahlungsBelege } from '../belegliste/helper.js';
import { ladeAktivenZuBeleg, zuBelegStatusFuerSaldo } from '../zuzahlung/zu-beleg.js';
import { SALDO_BELEGARTEN } from '../zuzahlung/bezahlt.js';
import { alleSeiten } from '../../lib/praxis-nutzung.js';
import { belegArtFuerAnzeige, rechnungsartRechnungen } from '../../lib/beleg-art.js';
import { geldsperreZurVerordnung, hatGesetzlicheZuzahlung, KEINE_GESETZLICHE_ZUZAHLUNG } from '../../lib/rezept-felder.js';
import { berlinHeute, berlinTagesgrenzen } from '../../lib/berlin-tag.js';
import { KONTO_ZUGANG_FELDER, kontoZugangSelect, pruefeKontoZugang } from '../../lib/konto-zugang.js';

// Exercise the actual registered route handlers with an in-memory, owner-scoped
// PostgREST adapter. No production credentials, HTTP requests or database writes.
const source = fs.readFileSync(new URL('./abrechnung.routes.js', import.meta.url), 'utf8');
const routeSource = source.slice(source.indexOf("router.get('/belegliste',"), source.indexOf('// POST /api/billing/abrechnung/preflight'));
/**
 * @param {any[]} [initialRows]
 * @param {{ employee?: boolean, abrechnungRecht?: boolean, queryError?: any, insertError?: any, ctx?: Record<string, any>, invoices?: any[], prescriptions?: any[], rpcError?: any }} [opts]
 */
function fixture(initialRows = [], { employee = false, abrechnungRecht = true, queryError = null, insertError = null, ctx = {}, invoices = [], prescriptions = [], rpcError = null } = {}) {
  const rows = structuredClone(initialRows);
  const invRows = structuredClone(invoices);
  const rxRows = structuredClone(prescriptions);
  /** @type {Record<string, any>} */
  const handlers = {};
  /** @type {any[]} */
  const calls = [];
  const tableRows = (/** @type {string} */ table) => (table === 'invoices' ? invRows : table === 'prescriptions' ? rxRows : rows);
  const supabase = {
    auth: { getUser: async () => ({ data: { user: { id: employee ? 'employee' : 'owner' } } }) },
    /** @param {string} table */
    from(table) {
      /** @type {Array<(r: any) => boolean>} */
      const filters = [];
      /** @type {any} */
      let insertion;
      /** @type {any} */
      let updatePatch = null;
      /** @type {{ k: string, auf: boolean } | null} */
      let sortierung = null;
      let start = 0;
      let ende = Infinity;
      const q = {
        select() { return q; },
        /** @param {string} k @param {any} v */
        eq(k, v) { filters.push((/** @type {any} */ r) => r[k] === v); return q; },
        /** @param {string} k @param {any} v */
        neq(k, v) { filters.push((/** @type {any} */ r) => r[k] !== v); return q; },
        /** @param {string} k @param {any} v */
        is(k, v) { filters.push((/** @type {any} */ r) => (r[k] ?? null) === v); return q; },
        /** @param {string} k @param {any[]} v */
        in(k, v) { filters.push((/** @type {any} */ r) => v.includes(r[k])); return q; },
        /** @param {string} k @param {string} v */
        gte(k, v) { calls.push(['gte', k, v]); filters.push((/** @type {any} */ r) => Date.parse(r[k]) >= Date.parse(v)); return q; },
        /** @param {string} k @param {string} v */
        lt(k, v) { calls.push(['lt', k, v]); filters.push((/** @type {any} */ r) => Date.parse(r[k]) < Date.parse(v)); return q; },
        /** @param {string} k @param {{ ascending?: boolean }} [o] */
        order(k, o) { sortierung = { k, auf: o?.ascending !== false }; return q; },
        /** @param {number} von @param {number} bis */
        range(von, bis) { start = von; ende = bis + 1; return q; },
        /** @param {any} v */
        insert(v) { insertion = v; return q; },
        /** @param {any} v */
        update(v) { updatePatch = v; return q; },
        async maybeSingle() {
          const list = tableRows(table);
          const found = list.find((/** @type {any} */ r) => filters.every(f => f(r))) || (table === 'prescriptions' ? rows.find((/** @type {any} */ r) => filters.every(f => f(r))) : null) || null;
          return { data: found, error: queryError };
        },
        async single() {
          if (table === 'profiles') return { data: { id: employee ? 'employee' : 'owner', role: employee ? 'employee' : 'owner', owner_id: employee ? 'owner' : null, is_active: true, plan_status: 'active' } };
          if (insertError) return { data: null, error: insertError };
          const row = { ...insertion, id: 'new-' + rows.length, beleg_nr: rows.length + 1, created_at: '2026-10-16T10:00:00Z' };
          rows.push(row);
          return { data: row };
        },
        /** @param {any} resolve @param {any} [reject] */
        then(resolve, reject) {
          const list = tableRows(table);
          if (updatePatch) {
            const matched = list.filter((/** @type {any} */ r) => filters.every(f => f(r)));
            for (const m of matched) Object.assign(m, updatePatch);
            return Promise.resolve({ data: matched, error: queryError }).then(resolve, reject);
          }
          const treffer = list.filter((/** @type {any} */ r) => filters.every(f => f(r)));
          const s = sortierung;
          if (s) treffer.sort((/** @type {any} */ a, /** @type {any} */ b) => (s.auf ? 1 : -1) * (Number(a[s.k]) - Number(b[s.k])));
          // PostgREST kappt jede Antwort still bei 1000 Zeilen.
          const fehler = typeof queryError === 'function' ? queryError(table, start) : queryError;
          return Promise.resolve({ data: fehler ? null : treffer.slice(start, Math.min(ende, start + 1000)), error: fehler }).then(resolve, reject);
        },
      };
      return q;
    },
    // 0186 zuzahlung_beleg_buchen: wie die DB — Saldo zum Buchungszeitpunkt gegen den geprüften Stand.
    /** @param {string} name @param {any} args */
    async rpc(name, args) {
      calls.push(['rpc', name, args]);
      if (rpcError) return { data: null, error: rpcError };
      if (name !== 'zuzahlung_beleg_buchen') return { data: null, error: { code: 'PGRST202', message: 'unbekannt' } };
      const saldo = rows.filter((/** @type {any} */ r) => r.owner_id === args.p_owner_id && r.prescription_id === args.p_prescription_id
        && SALDO_BELEGARTEN.includes(r.type)).reduce((/** @type {number} */ sum, /** @type {any} */ r) => sum + Number(r.amount_eur || 0), 0);
      if (Math.round(saldo * 100) !== Math.round(args.p_ist_erwartet * 100)) return { data: null, error: { code: 'PT409', message: 'ZUZAHLUNG_STAND_GEAENDERT' } };
      const row = { id: 'new-' + rows.length, beleg_nr: rows.length + 1, created_at: '2026-10-16T10:00:00Z', owner_id: args.p_owner_id, type: 'zuzahlung',
        amount_eur: args.p_betrag, patient_id: args.p_patient_id, prescription_id: args.p_prescription_id, abrechnung_id: args.p_abrechnung_id,
        invoice_id: args.p_invoice_id, storno_von: null, reference_text: args.p_reference_text, created_by: args.p_created_by, zahlart: args.p_zahlart, storno_reason: null };
      rows.push(row);
      return { data: row, error: null };
    },
  };
  const praxenFuerPruefung = async () => ['biz-1'];
  const hatAbrechnungsRecht = async (/** @type {any} */ { auth, ownerId }) => (auth?.role === 'owner' && auth.userId === ownerId) || Boolean(abrechnungRecht);
  vm.runInNewContext(routeSource, { praxenFuerPruefung, hatAbrechnungsRecht, preisFehltErgoLogo, ...ctx, supabase, KONTO_ZUGANG_FELDER, kontoZugangSelect, pruefeKontoZugang, validateBelegEntry, generateCsvString, stornierteZuzahlungIdsAusHistorie, offeneZuzahlungsBelege, SALDO_BELEGARTEN, alleSeiten, ladeAktivenZuBeleg, zuBelegStatusFuerSaldo, belegArtFuerAnzeige, rechnungsartRechnungen, geldsperreZurVerordnung, hatGesetzlicheZuzahlung, KEINE_GESETZLICHE_ZUZAHLUNG, berlinTagesgrenzen, berlinHeute, Buffer, console: { error() {} }, router: {
    /** @param {string} path @param {any} fn */
    get(path, fn) { handlers['GET ' + path] = fn; },
    /** @param {string} path @param {any} fn */
    post(path, fn) { handlers['POST ' + path] = fn; },
  } });
  return {
    rows,
    invRows,
    rxRows,
    calls,
    /**
     * @param {string} key
     * @param {{ query?: Record<string, any>, body?: Record<string, any>, token?: string | null }} [reqOpts]
     * @returns {Promise<{ status: number, output: any }>}
     */
    async call(key, { query = {}, body = {}, token = 'synthetic' } = {}) {
      let status = 200;
      /** @type {any} */
      let output;
      const res = { status(/** @type {number} */ code) { status = code; return this; }, json(/** @type {any} */ value) { output = value; return this; }, send(/** @type {any} */ value) { output = value; return this; }, setHeader() {} };
      await handlers[key]({ headers: token ? { authorization: 'Bearer ' + token } : {}, query, body }, res);
      return { status, output };
    },
  };
}
/** @param {Record<string, any>} [extra] */
const payment = (extra = {}) => ({ id: 'original', owner_id: 'owner', beleg_nr: 1, type: 'zuzahlung', amount_eur: 30, zahlart: 'bar', patient_id: 'patient', prescription_id: 'rx', abrechnung_id: null, invoice_id: null, created_at: '2026-10-16T09:00:00Z', ...extra });

test('Einzelstorno übernimmt Betrag, Zahlart und Bezüge vom mandantengebundenen Original', async () => {
  const f = fixture([payment()], { employee: true });
  const result = await f.call('POST /belegliste', { body: { type: 'storno', original_id: 'original', amount_eur: -999, zahlart: 'paypal', patient_id: 'fremd', prescription_id: 'fremd', abrechnung_id: 'fremd' } });
  assert.equal(result.status, 201);
  assert.equal(result.output.amount_eur, -30);
  assert.equal(result.output.zahlart, 'bar');
  assert.equal(result.output.patient_id, 'patient');
  assert.equal(result.output.prescription_id, 'rx');
  assert.equal(result.output.abrechnung_id, null);
  assert.equal(result.output.owner_id, 'owner');
  assert.equal(result.output.created_by, 'employee');
  const cash = await f.call('GET /belegliste', { query: { zahlart: 'bar' } });
  assert.equal(cash.output.reduce((/** @type {number} */ sum, /** @type {any} */ r) => sum + r.amount_eur, 0), 0);
  const csv = await f.call('GET /belegliste/export', { query: { zahlart: 'bar' } });
  assert.match(csv.output.toString('latin1'), /-30,00/);
});

test('Fremder Mandant, Storno, negativer und fehlender Originalbeleg bleiben unverändert', async () => {
  for (const [row, expected] of /** @type {Array<[any, number]>} */ ([[payment({ owner_id: 'other' }), 404], [payment({ type: 'storno' }), 400], [payment({ amount_eur: -30 }), 400]])) {
    const f = fixture([row]);
    assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', original_id: 'original' } })).status, expected);
    assert.equal(f.rows.length, 1);
  }
  const f = fixture();
  assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', amount_eur: -30 } })).status, 400);
  assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', original_id: 'missing' } })).status, 404);
  assert.equal(f.rows.length, 0);
});

test('Legacy-Rezeptstorno berechnet Saldo serverseitig, behält bekannte oder unbekannte Zahlart', async () => {
  for (const zahlart of ['bar', null]) {
    const f = fixture([payment({ zahlart }), payment({ id: 'prior', type: 'storno', amount_eur: -10, zahlart }), payment({ owner_id: 'other', amount_eur: 999 })]);
    const result = await f.call('POST /belegliste', { body: { type: 'storno', prescription_id: 'rx', amount_eur: -20, zahlart: 'paypal', patient_id: 'fremd' } });
    assert.equal(result.status, 201);
    assert.equal(result.output.amount_eur, -20);
    assert.equal(result.output.zahlart, zahlart);
    assert.equal(result.output.patient_id, 'patient');
  }
});

test('Legacy-Rezeptstorno blockiert veralteten Saldo, Zahlartmischung einschließlich NULL und uneindeutige Bezüge', async () => {
  for (const extra of [{ amount_eur: -99 }, { amount_eur: -60, rows: [payment({ id: 'second', zahlart: 'ec' })] }, { amount_eur: -60, rows: [payment({ id: 'second', zahlart: null })] }, { amount_eur: -60, rows: [payment({ id: 'second', invoice_id: 'invoice-2' })] }]) {
    const f = fixture([payment(), ...(extra.rows || [])]);
    const count = f.rows.length;
    assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', prescription_id: 'rx', amount_eur: extra.amount_eur } })).status, 409);
    assert.equal(f.rows.length, count);
  }
});

test('Rechnungsbezug sperrt Journal-only Storno, damit Rechnungssaldo nicht abweicht', async () => {
  for (const body of [{ type: 'storno', original_id: 'original' }, { type: 'storno', prescription_id: 'rx', amount_eur: -30 }]) {
    const f = fixture([payment({ invoice_id: 'invoice' })]);
    const result = await f.call('POST /belegliste', { body });
    assert.equal(result.status, 409);
    assert.match(result.output.error, /Rechnungsstatus/);
    assert.equal(f.rows.length, 1);
  }
});

test('Lesefehler und fehlende Authentisierung erzeugen keine Gegenbuchung', async () => {
  const f = fixture([payment()], { queryError: { message: 'synthetic read failure' } });
  assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', original_id: 'original' } })).status, 500);
  assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', prescription_id: 'rx', amount_eur: -30 } })).status, 500);
  assert.equal((await f.call('POST /belegliste', { token: null })).status, 401);
  assert.equal(f.rows.length, 1);
});

for (const key of ['GET /belegliste', 'GET /belegliste/export']) {
  test(key + ': Berliner Tagesfilter enthält frühe Zahlung und letzte Mikrosekunde, schließt Folgetag aus', async () => {
    const f = fixture([
      payment({ amount_eur: 11, created_at: '2026-10-15T22:30:00Z' }),
      payment({ beleg_nr: 2, amount_eur: 22, created_at: '2026-10-16T21:59:59.999999Z' }),
      payment({ beleg_nr: 3, amount_eur: 33, created_at: '2026-10-16T22:00:00Z' }),
    ]);
    const result = await f.call(key, { query: { from: '2026-10-16', to: '2026-10-16' } });
    assert.equal(result.status, 200);
    if (key.endsWith('export')) {
      const csv = result.output.toString('latin1');
      assert.match(csv, /11,00/); assert.match(csv, /22,00/); assert.doesNotMatch(csv, /33,00/);
    } else assert.deepEqual(result.output.map((/** @type {any} */ r) => r.amount_eur), [22, 11], 'neueste zuerst');
  });
  test(key + ': DST23/25h und offene Grenzen verwenden dieselben halb offenen Intervalle', async () => {
    for (const [day, start, end, hours] of /** @type {Array<[string, string, string, number]>} */ ([
      ['2026-03-29', '2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z', 23],
      ['2026-10-25', '2026-10-24T22:00:00.000Z', '2026-10-25T23:00:00.000Z', 25],
    ])) {
      const f = fixture();
      assert.equal((await f.call(key, { query: { from: day, to: day } })).status, 200);
      assert.deepEqual(f.calls, [['gte', 'created_at', start], ['lt', 'created_at', end]]);
      assert.equal((Date.parse(end) - Date.parse(start)) / 3600000, hours);
      const open = fixture();
      assert.equal((await open.call(key, { query: { to: day } })).status, 200);
      assert.deepEqual(open.calls, [['lt', 'created_at', end]]);
      const fromOnly = fixture();
      assert.equal((await fromOnly.call(key, { query: { from: day } })).status, 200);
      assert.deepEqual(fromOnly.calls, [['gte', 'created_at', start]]);
    }
  });
  test(key + ': ungültige Daten und umgekehrter Zeitraum liefern 400', async () => {
    for (const query of [{ from: '2026-02-30' }, { to: '2026-13-01' }, { from: ['2026-10-16'] }, { from: '2026-10-17', to: '2026-10-16' }]) {
      assert.equal((await fixture().call(key, { query })).status, 400);
    }
  });
}

test('Journal und CSV liefern mehr als 1000 Belege vollständig, auch Storno und Saldo jenseits der ersten Seite', async () => {
  const belege = Array.from({ length: 2500 }, (_, i) => payment({ id: 'b' + (i + 1), beleg_nr: i + 1, amount_eur: 1, prescription_id: 'rx' + (i + 1) }));
  // 1100 Stornos: der letzte (Beleg 1100) liegt hinter der ersten Storno-Seite.
  const stornos = Array.from({ length: 1100 }, (_, i) => payment({ id: 's' + (i + 1), beleg_nr: 2501 + i, type: 'storno', amount_eur: -1, prescription_id: 'rx' + (i + 1), storno_von: 'b' + (i + 1) }));
  // Altbestand ohne Verweis: nur über die Saldo-Historie erkennbar, Beleg 2400 liegt auf Seite 3.
  stornos.push(payment({ id: 'alt', beleg_nr: 3601, type: 'storno', amount_eur: -1, prescription_id: 'rx2400', storno_von: null }));
  const f = fixture([...belege, ...stornos]);
  const journal = await f.call('GET /belegliste');
  assert.equal(journal.status, 200);
  assert.equal(journal.output.length, 3601);
  assert.equal(new Set(journal.output.map((/** @type {any} */ r) => r.id)).size, 3601, 'kein Beleg doppelt');
  assert.deepEqual([journal.output[0].beleg_nr, journal.output.at(-1).beleg_nr], [3601, 1], 'neueste zuerst');
  const storniert = (/** @type {string} */ id) => journal.output.find((/** @type {any} */ r) => r.id === id).bereits_storniert;
  assert.deepEqual([storniert('b1'), storniert('b1100'), storniert('b1101'), storniert('b2400')], [true, true, false, true]);
  const csv = (await f.call('GET /belegliste/export')).output.toString('latin1').trim().split(/\r?\n/);
  assert.equal(csv.length, 3603, 'sep-Zeile, Kopfzeile und alle Belege');
  assert.match(csv.at(-1), /3601/);
});

for (const key of ['GET /belegliste', 'GET /belegliste/export']) {
  test(key + ': Lesefehler liefert 500, nie ein unvollständiges Journal', async () => {
    const f = fixture([payment()], { queryError: { message: 'synthetic read failure' } });
    assert.equal((await f.call(key)).status, 500);
  });
}

test('Alter Journal-Client löst exakte Belegnummer auf, auch ohne Rezept; kein Gesamtsaldo-Storno', async () => {
  for (const prescription_id of ['rx', null]) {
    const f = fixture([payment({ prescription_id }), payment({ id: 'second', beleg_nr: 2, amount_eur: 50 })]);
    const result = await f.call('POST /belegliste', { body: { type: 'storno', amount_eur: -30, prescription_id, reference_text: 'STORNO für Beleg-Nr: 1 (Testbeleg)' } });
    assert.equal(result.status, 201);
    assert.equal(result.output.amount_eur, -30);
    assert.equal(result.output.zahlart, 'bar');
    assert.equal(result.output.prescription_id, prescription_id);
  }
  const f = fixture([payment({ owner_id: 'other' })]);
  assert.equal((await f.call('POST /belegliste', { body: { type: 'storno', amount_eur: -30, reference_text: 'STORNO für Beleg-Nr: 1 (Testbeleg)' } })).status, 404);
  for (const number of ['9007199254740993', '1abc', '1.5', '-1']) {
    const result = await fixture([payment()]).call('POST /belegliste', { body: { type: 'storno', amount_eur: -30, reference_text: `STORNO für Beleg-Nr: ${number} (Testbeleg)` } });
    assert.equal(result.status, 400);
  }
});

test('Nicht endliche Beträge bleiben auch bei normalen Zahlungseingängen gesperrt', async () => {
  for (const amount_eur of [Infinity, -Infinity, 'Infinity']) {
    assert.equal((await fixture().call('POST /belegliste', { body: { type: 'zuzahlung', amount_eur } })).status, 400);
  }
});

test('Einzelstorno schreibt storno_von; Insert-Fehler 23505/23514 wird als 409 gemeldet', async () => {
  const f = fixture([payment()]);
  const ok = await f.call('POST /belegliste', { body: { type: 'storno', original_id: 'original' } });
  assert.equal(ok.status, 201);
  assert.equal(ok.output.storno_von, 'original');
  for (const code of ['23505', '23514']) {
    const g = fixture([payment()], { insertError: { code, message: 'x' } });
    const dup = await g.call('POST /belegliste', { body: { type: 'storno', original_id: 'original' } });
    assert.equal(dup.status, 409, code);
    assert.match(dup.output.error, /bereits storniert/);
  }
});

test('GET markiert bereits stornierte Originale, auch bei Filter und Altformat ohne storno_von', async () => {
  const f = fixture([
    payment({ id: 'a', beleg_nr: 1 }),
    payment({ id: 'b', beleg_nr: 2 }),
    payment({ id: 'c', beleg_nr: 3 }),
    { id: 's1', owner_id: 'owner', beleg_nr: 4, type: 'storno', amount_eur: -30, storno_von: 'a', reference_text: 'x', created_at: '2026-10-16T09:30:00Z' },
    { id: 's2', owner_id: 'owner', beleg_nr: 5, type: 'storno', amount_eur: -30, storno_von: null, reference_text: 'STORNO für Beleg-Nr: 2 (Altbestand)', created_at: '2026-10-16T09:31:00Z' },
  ]);
  const all = await f.call('GET /belegliste');
  const flag = Object.fromEntries(all.output.map((/** @type {any} */ r) => [r.id, r.bereits_storniert]));
  assert.deepEqual(flag, { a: true, b: true, c: false, s1: false, s2: false });
  const filtered = await f.call('GET /belegliste', { query: { type: 'zuzahlung' } });
  assert.deepEqual(filtered.output.map((/** @type {any} */ r) => [r.id, r.bereits_storniert]).sort(), [['a', true], ['b', true], ['c', false]]);
});

test('GET: durch Rezept-Saldo-Storno ausgeglichene Zuzahlung gilt als storniert, offene nicht', async () => {
  const f = fixture([
    payment({ id: 'z1', beleg_nr: 1, prescription_id: 'rxA' }),
    { id: 's1', owner_id: 'owner', beleg_nr: 2, type: 'storno', amount_eur: -30, storno_von: null, prescription_id: 'rxA', reference_text: 'STORNO Zuzahlung: X', created_at: '2026-10-16T09:30:00Z' },
    payment({ id: 'z2', beleg_nr: 3, prescription_id: 'rxB' }),
    payment({ id: 'z3', beleg_nr: 4, prescription_id: null }),
  ]);
  const out = await f.call('GET /belegliste');
  const flag = Object.fromEntries(out.output.map((/** @type {any} */ r) => [r.id, r.bereits_storniert]));
  assert.deepEqual(flag, { z1: true, s1: false, z2: false, z3: false });
});

/** Soll-Funktion als Attrappe; gerechnet wird in zuzahlung/verordnung-soll.test.js. @param {Record<string, any>} soll */
const mitSoll = (soll) => ({
  ladeVerordnungFuerSoll: async (/** @type {any} */ sb, /** @type {string} */ id, /** @type {string} */ owner) =>
    (await sb.from('prescriptions').select('*').eq('id', id).eq('owner_id', owner).maybeSingle()).data,
  ermittleZuzahlungSoll: async () => ({ erbracht: { podo: false }, volleMenge: false, unbekannt: false, quelle: 'erbracht', totals: {}, ...soll }),
});
/** @param {any} f @param {string} rxId @param {number} betrag */
const kassiere = (f, rxId, betrag) => f.call('POST /belegliste', { body: { type: 'zuzahlung', amount_eur: betrag, zahlart: 'bar', prescription_id: rxId, patient_id: 'p' } });

test('Podologie: Kassieren über die Zuzahlung der erbrachten Behandlungen wird abgelehnt (gkv-302, 21.10.2026)', async () => {
  const ctx = mitSoll({ erbracht: { podo: true }, forderung: 18.47 });
  const rx = { id: 'rx-podo', owner_id: 'owner', therapie_bereich: 'podo', zuzahlung_befreit: false };
  const r1 = await kassiere(fixture([rx], { ctx }), 'rx-podo', 31.66);
  assert.equal(r1.status, 422);
  assert.match(r1.output.error, /erbrachten Behandlungen \(18,47/);
  assert.equal((await kassiere(fixture([rx], { ctx }), 'rx-podo', 18.47)).status, 201);
});

test('Physio: voller Betrag geht, zweites Kassieren wird abgelehnt (Ops #419)', async () => {
  const rx = { id: 'rx-kg', owner_id: 'owner', therapie_bereich: 'physio' };
  const f = fixture([rx], { ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 }) });
  assert.equal((await kassiere(f, 'rx-kg', 18.89)).status, 422);
  assert.equal((await kassiere(f, 'rx-kg', 18.88)).status, 201);
  const doppelt = await kassiere(f, 'rx-kg', 18.88);
  assert.equal(doppelt.status, 422);
  assert.match(doppelt.output.error, /dieser Verordnung \(18,88 €, bereits kassiert 18,88 €\)/);
  assert.equal(f.rows.filter(r => r.type === 'zuzahlung').length, 1);
});

test('Physio: nach Abbruch gilt nur das Erbrachte, nach Teilzahlung nur der Rest', async () => {
  const rx = { id: 'rx-kg', owner_id: 'owner', therapie_bereich: 'physio' };
  const ctx = mitSoll({ volleMenge: true, quelle: 'korrektur', forderung: 12.96 });
  assert.equal((await kassiere(fixture([rx], { ctx }), 'rx-kg', 18.88)).status, 422);
  const teil = fixture([rx, payment({ prescription_id: 'rx-kg', amount_eur: 10 })], { ctx });
  assert.equal((await kassiere(teil, 'rx-kg', 2.97)).status, 422);
  assert.equal((await kassiere(teil, 'rx-kg', 2.96)).status, 201);
});

test('Soll nicht ermittelbar: nichts wird gebucht; fremde Verordnung 404', async () => {
  const rx = { id: 'rx-kg', owner_id: 'owner', therapie_bereich: 'physio' };
  const kaputt = fixture([rx], { ctx: { ...mitSoll({}), ermittleZuzahlungSoll: async () => { throw new Error('db weg'); } } });
  assert.equal((await kassiere(kaputt, 'rx-kg', 5)).status, 503);
  const fachlich = fixture([rx], { ctx: { ...mitSoll({}), ermittleZuzahlungSoll: async () => { throw Object.assign(new Error('über Menge'), { status: 422 }); } } });
  assert.equal((await kassiere(fachlich, 'rx-kg', 5)).status, 422);
  const fremd = fixture([{ ...rx, owner_id: 'other' }], { ctx: mitSoll({}) });
  assert.equal((await kassiere(fremd, 'rx-kg', 5)).status, 404);
  for (const f of [kaputt, fachlich, fremd]) assert.equal(f.rows.length, 1);
});

test('Physio ohne Vertragspreis und Logopädie mit bekannter Position: keine Obergrenze (wie bisher)', async () => {
  const kg = { id: 'rx-p', owner_id: 'owner', therapie_bereich: 'physio' };
  assert.equal((await kassiere(fixture([kg], { ctx: mitSoll({ volleMenge: true, unbekannt: true, forderung: 0 }) }), 'rx-p', 20)).status, 201);
  const logo = { id: 'rx-l', owner_id: 'owner', therapie_bereich: 'stimme', heilmittel_position: 'X3103' };
  assert.equal((await kassiere(fixture([logo], { ctx: mitSoll({ forderung: 0 }) }), 'rx-l', 20)).status, 201);
});

test('Ergo und Logo ohne Vertragspreis: 422, es wird nichts gebucht', async () => {
  const ergo = { id: 'rx-e', owner_id: 'owner', therapie_bereich: 'ergo', heilmittel_position: 'X0501' };
  const fe = fixture([ergo], { ctx: mitSoll({ volleMenge: true, unbekannt: true, forderung: 0 }) });
  const re = await kassiere(fe, 'rx-e', 20);
  assert.equal(re.status, 422);
  assert.match(re.output.error, /kein Vertragspreis/);
  assert.equal(fe.rows.length, 1);
  const logo = { id: 'rx-l', owner_id: 'owner', therapie_bereich: 'stimme', heilmittel_position: 'X0501' };
  const fl = fixture([logo], { ctx: mitSoll({ forderung: 0 }) });
  assert.equal((await kassiere(fl, 'rx-l', 20)).status, 422);
  assert.equal(fl.rows.length, 1);
});

test('F8+F9: kassieren → ZU bezahlt → Storno setzt ZU wieder auf offen & schreibt storno_von → erneut kassieren (EC) setzt ZU wieder auf bezahlt und lässt Altbeleg storniert', async () => {
  const rx = { id: 'rx-f8', owner_id: 'owner', therapie_bereich: 'physio', zuzahlung_kassiert_am: '2026-12-14T10:00:00Z', zuzahlung_zahlart: 'bar' };
  const zu = { id: 'zu-1', owner_id: 'owner', prescription_id: 'rx-f8', invoice_type: 'zuzahlung', status: 'paid', payment_status: 'paid', paid_at: '2026-12-14T10:00:00Z', payment_method: 'bar', kassenzuzahlung: 27.76, total_patient: 27.76, storno_von: null };
  const f = fixture(
    [payment({ id: 'b5', beleg_nr: 5, prescription_id: 'rx-f8', amount_eur: 27.76, zahlart: 'bar' })],
    { ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 27.76 }), invoices: [zu], prescriptions: [rx] },
  );

  // 1. Storno aus Terminpanel (nur prescription_id, kein original_id)
  const st = await f.call('POST /belegliste', { body: { type: 'storno', prescription_id: 'rx-f8', amount_eur: -27.76, storno_reason: 'Falsche Zahlart' } });
  assert.equal(st.status, 201);
  assert.equal(st.output.storno_von, 'b5', 'F9: Einzeloriginal muss in storno_von verknüpft werden');
  assert.equal(f.invRows[0].status, 'sent', 'F8: ZU-Rechnung muss wieder offen (sent) sein');
  assert.equal(f.invRows[0].payment_status, 'pending', 'F8: payment_status muss wieder pending sein');
  assert.equal(f.invRows[0].paid_at, null);
  assert.equal(f.invRows[0].payment_method, null);
  assert.equal(f.rxRows[0].zuzahlung_kassiert_am, null);

  // 2. Erneut kassieren mit EC
  const k2 = await f.call('POST /belegliste', { body: { type: 'zuzahlung', amount_eur: 27.76, zahlart: 'ec', prescription_id: 'rx-f8', patient_id: 'patient' } });
  assert.equal(k2.status, 201);
  assert.equal(f.invRows[0].status, 'paid', 'F8: nach erneutem Kassieren wieder bezahlt');
  assert.equal(f.invRows[0].payment_status, 'paid');
  assert.equal(f.invRows[0].payment_method, 'karte');

  // 3. GET /belegliste: alter Beleg b5 bleibt storniert, neuer Beleg nicht
  const list = await f.call('GET /belegliste');
  const byId = Object.fromEntries(list.output.map((/** @type {any} */ r) => [r.id, r.bereits_storniert]));
  assert.equal(byId.b5, true, 'F9: bereits stornierter Beleg b5 darf kein Storno mehr anbieten');
  assert.equal(byId[k2.output.id], false, 'neuer EC-Beleg bleibt stornierbar');

  // 4. Zweiter Rezeptstorno (EC) scheitert NICHT an altem Bar-Beleg
  const st2 = await f.call('POST /belegliste', { body: { type: 'storno', prescription_id: 'rx-f8', amount_eur: -27.76, storno_reason: 'Test' } });
  assert.equal(st2.status, 201);
  assert.equal(st2.output.zahlart, 'ec');
  assert.equal(st2.output.storno_von, k2.output.id);
  assert.equal(f.invRows[0].status, 'sent');
});

test('F9 Altbestand: Storno ohne storno_von bleibt auch nach erneutem Kassieren wirksam', async () => {
  const f = fixture([
    payment({ id: 'alt-5', beleg_nr: 5, prescription_id: 'rx-alt', amount_eur: 27.76, zahlart: 'bar' }),
    { id: 'alt-6', owner_id: 'owner', beleg_nr: 6, type: 'storno', amount_eur: -27.76, zahlart: 'bar', storno_von: null, prescription_id: 'rx-alt', reference_text: 'STORNO Zuzahlung', created_at: '2026-12-14T10:05:00Z' },
    payment({ id: 'neu-7', beleg_nr: 7, prescription_id: 'rx-alt', amount_eur: 27.76, zahlart: 'ec' }),
  ]);
  const list = await f.call('GET /belegliste');
  const byId = Object.fromEntries(list.output.map((/** @type {any} */ r) => [r.id, r.bereits_storniert]));
  assert.equal(byId['alt-5'], true, 'Altbeleg vor Null-Durchgang bleibt storniert');
  assert.equal(byId['neu-7'], false, 'Neuer Beleg nach Null-Durchgang ist offen');
});

test('Erstattung (0183): erneut kassieren geht, danach storniert der Rezept-Knopf nur den neuen Beleg', async () => {
  const f = fixture([
    payment({ id: 'z1', beleg_nr: 1, prescription_id: 'rx-e', amount_eur: 18.88, invoice_id: 'zu-e' }),
    { id: 'e1', owner_id: 'owner', beleg_nr: 2, type: 'erstattung', amount_eur: -18.88, zahlart: 'bar', prescription_id: 'rx-e', invoice_id: 'zu-e', reference_text: 'Erstattung', created_at: '2026-12-14T10:00:00Z' },
  ], { ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 }), prescriptions: [{ id: 'rx-e', owner_id: 'owner', therapie_bereich: 'physio' }] });
  const neu = await kassiere(f, 'rx-e', 18.88);
  assert.equal(neu.status, 201, JSON.stringify(neu.output));
  assert.notEqual((await kassiere(f, 'rx-e', 1)).status, 201, 'mehr als das Soll bleibt gesperrt');
  const st = await f.call('POST /belegliste', { body: { type: 'storno', prescription_id: 'rx-e', amount_eur: -18.88, storno_reason: 'Test' } });
  assert.equal(st.status, 201, JSON.stringify(st.output));
  assert.equal(st.output.storno_von, neu.output.id);
});

// Unabhängige Prüfung des Blätterns (Zahlungsjournal-Abschluss 14.12.): Grenzen, Filter, Summen, Lesefehler auf Seite 2.
/** @param {number} n @param {(i: number) => Record<string, any>} [extra] */
const vieleBelege = (n, extra = () => ({})) => Array.from({ length: n }, (_, i) => payment({ id: 'v' + (i + 1), beleg_nr: i + 1, amount_eur: (i % 7) + 0.5, prescription_id: 'rx' + (i + 1), ...extra(i) }));
/** @param {Buffer} buf @returns {string[][]} Datenzeilen ohne sep- und Kopfzeile */
const csvZeilen = (buf) => buf.toString('latin1').trim().split(/\r?\n/).slice(2).map(z => z.split(';').map(f => f.replace(/^"|"$/g, '')));
/** @param {number[]} betraege */
const cent = (betraege) => betraege.reduce((s, b) => s + Math.round(b * 100), 0);

test('Journal und CSV bei genau 0, 1000 und 1001 Belegen', async () => {
  for (const n of [0, 1000, 1001]) {
    const f = fixture(vieleBelege(n));
    const journal = await f.call('GET /belegliste');
    assert.equal(journal.status, 200);
    assert.equal(journal.output.length, n, `${n} im Journal`);
    const csv = await f.call('GET /belegliste/export');
    assert.equal(csv.status, 200);
    assert.equal(csvZeilen(csv.output).length, n, `${n} in der CSV`);
  }
});

test('Filter Art, Zahlart und Zeitraum über mehr als 1000 Belege: Journal = CSV = Datenbank', async () => {
  // 3000 Belege über zwei Berliner Tage, Zahlart und Art wechseln.
  const alle = vieleBelege(3000, i => ({
    zahlart: i % 2 ? 'ec' : 'bar',
    type: i % 3 ? 'zuzahlung' : 'barverkauf',
    created_at: i < 1700 ? '2026-10-15T09:00:00Z' : '2026-10-16T09:00:00Z',
  }));
  /** @type {Array<[Record<string, string>, (r: any) => boolean]>} */
  const faelle = [
    [{}, () => true],
    [{ zahlart: 'bar' }, r => r.zahlart === 'bar'],
    [{ type: 'barverkauf' }, r => r.type === 'barverkauf'],
    [{ from: '2026-10-15', to: '2026-10-15' }, r => r.created_at.startsWith('2026-10-15')],
    [{ zahlart: 'ec', type: 'zuzahlung', from: '2026-10-16', to: '2026-10-16' }, r => r.zahlart === 'ec' && r.type === 'zuzahlung' && r.created_at.startsWith('2026-10-16')],
  ];
  for (const [query, passt] of faelle) {
    const f = fixture(alle);
    const erwartet = alle.filter(passt);
    const journal = (await f.call('GET /belegliste', { query })).output;
    const csv = csvZeilen((await f.call('GET /belegliste/export', { query })).output);
    const was = JSON.stringify(query);
    assert.ok(erwartet.length > 0, was);
    assert.equal(journal.length, erwartet.length, 'Journal ' + was);
    assert.equal(csv.length, erwartet.length, 'CSV ' + was);
    assert.equal(cent(journal.map((/** @type {any} */ r) => r.amount_eur)), cent(erwartet.map(r => r.amount_eur)), 'Summe Journal ' + was);
    assert.equal(cent(csv.map(z => Number(z[5].replace(',', '.')))), cent(erwartet.map(r => r.amount_eur)), 'Summe CSV ' + was);
    assert.deepEqual(csv.map(z => Number(z[0])), erwartet.map(r => r.beleg_nr), 'CSV aufsteigend, jeder Beleg genau einmal ' + was);
  }
});

for (const key of ['GET /belegliste', 'GET /belegliste/export']) {
  test(key + ': Lesefehler erst auf Seite 2 gibt 500 statt einer halben Liste', async () => {
    let getroffen = false;
    const f = fixture(vieleBelege(1500), { queryError: (/** @type {string} */ _t, /** @type {number} */ start) => {
      if (start !== 1000) return null;
      getroffen = true;
      return { message: 'synthetic read failure' };
    } });
    const r = await f.call(key);
    assert.ok(getroffen, 'Seite 2 wurde wirklich gelesen');
    assert.equal(r.status, 500);
  });
}

// Gesamttest 14.12.2026 (0186): zwei gleichzeitige Kassierungen derselben Zuzahlung buchten beide.
test('Zuzahlung mit Verordnung: gleichzeitige Kassierung bucht nur einmal (PT409 → 409)', async () => {
  const rx = { id: 'rx-kg', owner_id: 'owner', therapie_bereich: 'physio' };
  const f = fixture([rx], { ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 }) });
  const [a, b] = await Promise.all([kassiere(f, 'rx-kg', 18.88), kassiere(f, 'rx-kg', 18.88)]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const abgelehnt = a.status === 409 ? a : b;
  assert.match(abgelehnt.output.error, /gerade.*gebucht|neu laden/i);
  assert.equal(f.rows.filter(r => r.type === 'zuzahlung').length, 1);
  const rpc = f.calls.filter(c => c[0] === 'rpc');
  assert.equal(rpc.length, 2);
  assert.equal(rpc[0][2].p_ist_erwartet, 0);
  assert.equal(rpc[0][2].p_owner_id, 'owner');
});

test('Zuzahlung mit Verordnung: fehlende DB-Funktion → 503, kein Rückfall-Insert', async () => {
  const rx = { id: 'rx-kg', owner_id: 'owner', therapie_bereich: 'physio' };
  const f = fixture([rx], { ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 }), rpcError: { code: 'PGRST202', message: 'Could not find the function' } });
  const r = await kassiere(f, 'rx-kg', 18.88);
  assert.equal(r.status, 503);
  assert.equal(f.rows.filter(x => x.type === 'zuzahlung').length, 0);
});

// Gesamttest 14.12.2026 (F-J1): Zahlung auf Privat-/Selbstzahler-/BG-Rechnung mit Verordnung ist gespeichert als
// type='zuzahlung' (rechnung_zahlung_buchen). Journal, Filter und CSV zeigen sie als Rechnung.
test('Journal/CSV: Rechnungszahlung mit Verordnung erscheint als Rechnung, Filter trennt nach Rechnungsart', async () => {
  const belege = [
    payment({ id: 'zu', beleg_nr: 1, amount_eur: 10, invoice_id: null }),
    payment({ id: 'priv', beleg_nr: 2, amount_eur: 20, invoice_id: 'inv-privat' }),
    payment({ id: 'zurech', beleg_nr: 3, amount_eur: 5, invoice_id: 'inv-zuzahlung' }),
    payment({ id: 'fremd', beleg_nr: 4, amount_eur: 7, invoice_id: 'inv-fremd' }),
    payment({ id: 'rech', beleg_nr: 5, type: 'rechnung', amount_eur: 30, prescription_id: null, invoice_id: 'inv-sz' }),
  ];
  const invoices = [
    { id: 'inv-privat', owner_id: 'owner', invoice_type: 'privat' },
    { id: 'inv-zuzahlung', owner_id: 'owner', invoice_type: 'zuzahlung' },
    { id: 'inv-fremd', owner_id: 'other', invoice_type: 'privat' },
    { id: 'inv-sz', owner_id: 'owner', invoice_type: 'selbstzahler' },
  ];
  const f = fixture(belege, { invoices });
  const alle = await f.call('GET /belegliste');
  const art = Object.fromEntries(alle.output.map((/** @type {any} */ r) => [r.id, r.anzeige_art]));
  assert.deepEqual(art, { zu: 'zuzahlung', priv: 'rechnung', zurech: 'zuzahlung', fremd: 'zuzahlung', rech: 'rechnung' });
  assert.equal(alle.output.find((/** @type {any} */ r) => r.id === 'priv').type, 'zuzahlung', 'gespeicherter Typ bleibt');
  const zu = await f.call('GET /belegliste', { query: { type: 'zuzahlung' } });
  assert.deepEqual(zu.output.map((/** @type {any} */ r) => r.id).sort(), ['fremd', 'zu', 'zurech']);
  const rech = await f.call('GET /belegliste', { query: { type: 'rechnung' } });
  assert.deepEqual(rech.output.map((/** @type {any} */ r) => r.id).sort(), ['priv', 'rech']);
  const csv = (await f.call('GET /belegliste/export', { query: { type: 'rechnung' } })).output.toString('latin1');
  assert.match(csv, /"000002";[^\r\n]*;"rechnung";/);
  assert.doesNotMatch(csv, /"000001";/);
  const csvAlle = (await f.call('GET /belegliste/export')).output.toString('latin1');
  assert.match(csvAlle, /"000001";[^\r\n]*;"zuzahlung";/);
  assert.match(csvAlle, /"000002";[^\r\n]*;"rechnung";/);
});

// R2 Option B (16.12.2026): Therapeut ohne Abrechnungsrecht darf Zuzahlung kassieren,
// aber weder Belegliste/Export lesen noch Belege stornieren. Empfang mit Recht darf alles.
test('R2 Option B: Therapeut ohne Abrechnungsrecht darf kassieren, aber nicht Journal/Export/Storno', async () => {
  const orig = payment({ id: 'p-1', beleg_nr: 1, amount_eur: 18.88, prescription_id: 'rx-1' });
  const rx = { id: 'rx-1', owner_id: 'owner', therapie_bereich: 'physio' };
  const fTher = fixture([orig], { employee: true, abrechnungRecht: false, prescriptions: [rx], ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 }) });
  assert.equal((await fTher.call('GET /belegliste')).status, 403, 'GET /belegliste gesperrt');
  assert.equal((await fTher.call('GET /belegliste/export')).status, 403, 'CSV-Export gesperrt');
  assert.equal((await fTher.call('POST /belegliste', { body: { type: 'storno', original_id: 'p-1', storno_reason: 'Test' } })).status, 403, 'Storno gesperrt');

  const fKass = fixture([], { employee: true, abrechnungRecht: false, prescriptions: [rx], ctx: mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 }) });
  const kass = await kassiere(fKass, 'rx-1', 18.88);
  assert.equal(kass.status, 201, 'Kassieren bleibt für Therapeut offen');

  const fEmpf = fixture([orig], { employee: true, abrechnungRecht: true });
  assert.equal((await fEmpf.call('GET /belegliste')).status, 200, 'Empfang mit Recht darf Journal lesen');
  assert.equal((await fEmpf.call('GET /belegliste/export')).status, 200, 'Empfang mit Recht darf CSV exportieren');
  assert.equal((await fEmpf.call('POST /belegliste', { body: { type: 'storno', original_id: 'p-1', storno_reason: 'Fehlbuchung' } })).status, 201, 'Empfang mit Recht darf stornieren');
});

test('Privat-, Selbstzahler-, BG-Verordnung: keine „Zuzahlung“ buchbar, in keinem Fachbereich (gkv-302 16.12.2026)', async () => {
  // Attrappe meldet bewusst eine Forderung: die Sperre darf nicht von der Soll-Rechnung abhängen (Logopädie rechnet keins).
  const ctx = mitSoll({ volleMenge: true, quelle: 'verordnet', forderung: 18.88 });
  for (const [art, bereich] of [['privat', 'physio'], ['selbstzahler', 'ergo'], ['bg', 'physio'], ['privat', 'logo'], ['privat', 'podo']]) {
    const rx = { id: 'rx-p', owner_id: 'owner', therapie_bereich: bereich, rezeptart: art };
    const f = fixture([rx], { ctx });
    const r = await kassiere(f, 'rx-p', 10);
    assert.equal(r.status, 422, `${art}/${bereich}`);
    assert.match(r.output.error, /keine gesetzliche Zuzahlung/);
    assert.equal(f.rows.filter((/** @type {any} */ b) => b.type === 'zuzahlung').length, 0, `${art}/${bereich}: nichts gebucht`);
  }
  for (const art of [null, 'kassen']) {
    const rx = { id: 'rx-k', owner_id: 'owner', therapie_bereich: 'physio', rezeptart: art };
    assert.equal((await kassiere(fixture([rx], { ctx }), 'rx-k', 18.88)).status, 201, String(art));
  }
});

test('Zuzahlung ohne Verordnung: 400, nichts gebucht (gkv-302 16.12.2026)', async () => {
  const f = fixture();
  const r = await f.call('POST /belegliste', { body: { type: 'zuzahlung', amount_eur: 10, zahlart: 'bar', patient_id: 'patient' } });
  assert.equal(r.status, 400);
  assert.match(r.output.error, /nur zu einer Verordnung/);
  assert.equal(f.rows.length, 0);
  assert.equal(f.calls.filter((/** @type {any} */ c) => c[0] === 'rpc').length, 0);
});

test('Druck Zuzahlungsrechnung und rzg_quittung lehnen Privat/SZ/BG ab, bevor ein Beleg entsteht (gkv-302 16.12.2026)', () => {
  // Beide Druckwege rechnen dasselbe Soll; ohne die Sperre druckte der Beleg Summe 0 neben Positionen mit Zuzahlung.
  const treffer = [...source.matchAll(/if \(zuSoll\.quelle === 'keine_gesetzliche'\) return res\.status\(422\)\.type\('text\/plain'\)\.send\(KEINE_GESETZLICHE_ZUZAHLUNG\);/g)];
  assert.equal(treffer.length, 2);
  for (const t of treffer) {
    const davor = source.slice(Math.max(0, /** @type {number} */ (t.index) - 900), t.index);
    assert.match(davor, /ermittleZuzahlungSoll\(/, 'direkt nach der Soll-Rechnung');
    const danach = source.indexOf('sollFuerBeleg(zuSoll)', t.index);
    assert.ok(danach > t.index && danach - /** @type {number} */ (t.index) < 600, 'vor dem Belegbau (sollFuerBeleg)');
  }
});
