// Route-Test GET /api/billing/datev/export — Standort als Kostenstelle (Ops #410).
// In-Memory-Adapter statt Supabase: keine Zugangsdaten, kein Netz, keine Schreibzugriffe.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.SUPABASE_URL ||= 'http://127.0.0.1:54321';
process.env.SUPABASE_SERVICE_ROLE_KEY ||= 'synthetic-unused-key';
const { createDatevRouter } = await import('./datev.routes.js');

const T = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const S1 = '11111111-1111-4111-8111-111111111111';
const S2 = '22222222-2222-4222-8222-222222222222';

/**
 * Wie PostgREST: jede Antwort endet still nach 1000 Zeilen, `.range()` blättert, lange IN-Listen
 * scheitern an der URL-Länge. `fehler(tabelle, von)` liefert für eine Seite einen Lesefehler.
 * @param {Record<string, any[]>} tabellen
 * @param {{ fehler?: (tabelle: string, von: number) => boolean }} [opt]
 */
function fakeSupabase(tabellen, { fehler } = {}) {
  /** @type {string[]} */
  const gelesen = [];
  /** @type {Record<string, string>} */
  const spalten = {};
  return {
    gelesen, spalten,
    /** @param {string} tabelle */
    from(tabelle) {
      gelesen.push(tabelle);
      /** @type {Array<(r: any) => boolean>} */
      const f = [];
      /** @type {Array<{ k: string, auf: boolean }>} */
      const sortierung = [];
      let start = 0;
      let ende = Infinity;
      let zuLang = false;
      const q = {
        select(/** @type {string} */ s) { spalten[tabelle] = s; return q; },
        /** @param {string} k @param {any} v */
        eq(k, v) { f.push(r => r[k] === v); return q; },
        /** @param {string} k @param {any[]} v */
        in(k, v) { if (v.length > 200) zuLang = true; f.push(r => v.includes(r[k])); return q; },
        /** @param {string} k @param {string} v */
        gte(k, v) { f.push(r => String(r[k]) >= v); return q; },
        /** @param {string} k @param {string} v */
        lt(k, v) { f.push(r => String(r[k]) < v); return q; },
        /** @param {string} k @param {string} v */
        lte(k, v) { f.push(r => String(r[k]) <= v); return q; },
        /** @param {string} k @param {{ ascending?: boolean }} [o] */
        order(k, o) { sortierung.push({ k, auf: o?.ascending !== false }); return q; },
        /** @param {number} von @param {number} bis */
        range(von, bis) { start = von; ende = bis + 1; return q; },
        async maybeSingle() { return { data: (tabellen[tabelle] || []).find(r => f.every(x => x(r))) || null, error: null }; },
        /** @param {any} ok @param {any} [nein] */
        then(ok, nein) {
          if (zuLang) return Promise.resolve({ data: null, error: { code: '414', message: 'URI too long' } }).then(ok, nein);
          if (fehler?.(tabelle, start)) return Promise.resolve({ data: null, error: { code: 'XX000', message: 'synthetic read failure' } }).then(ok, nein);
          const treffer = (tabellen[tabelle] || []).filter(r => f.every(x => x(r)));
          treffer.sort((a, b) => {
            for (const s of sortierung) {
              const c = a[s.k] < b[s.k] ? -1 : a[s.k] > b[s.k] ? 1 : 0;
              if (c) return s.auf ? c : -c;
            }
            return 0;
          });
          return Promise.resolve({ data: treffer.slice(start, Math.min(ende, start + 1000)), error: null }).then(ok, nein);
        },
      };
      return q;
    },
  };
}

/** @param {any} supabase */
async function export_(supabase, query = { from: '2026-04-01', to: '2026-04-30' }) {
  const router = /** @type {any} */ (createDatevRouter({ supabase }));
  const layer = router.stack.find((/** @type {any} */ l) => l.route?.path === '/datev/export');
  const handler = layer.route.stack.at(-1).handle;
  let status = 200;
  /** @type {any} */
  let body;
  const res = {
    status(/** @type {number} */ c) { status = c; return res; },
    json(/** @type {any} */ v) { body = v; return res; },
    send(/** @type {any} */ v) { body = v; return res; },
    setHeader() {},
  };
  await handler({ query, auth: { tenantId: T } }, res);
  return { status, body };
}

/** @param {Record<string, string> | undefined} kostenstellen */
const daten = (kostenstellen) => ({
  profiles: [{ id: T, datev_einstellungen: { beraternummer: '1234567', mandantennummer: '1', ...(kostenstellen ? { kostenstellen } : {}) } }],
  belegliste: [
    { id: 'b1', owner_id: T, beleg_nr: 1, type: 'zuzahlung', zahlart: 'bar', amount_eur: 10, created_at: '2026-04-02T08:00:00.000Z', prescription_id: 'p1' },
    { id: 'b2', owner_id: T, beleg_nr: 2, type: 'rechnung', zahlart: 'bar', amount_eur: 80, created_at: '2026-04-03T08:00:00.000Z', invoice_id: 'i2' },
    { id: 'b3', owner_id: T, beleg_nr: 3, type: 'barverkauf', zahlart: 'bar', amount_eur: 5, created_at: '2026-04-04T08:00:00.000Z' },
  ],
  abrechnung_zahlung: [
    { owner_id: T, art: 'zahlung', betrag_eur: 500, datum: '2026-04-10', einzel_rechnungsnummer: 'A1', business_id: S2 },
  ],
  invoices: [{ id: 'i2', owner_id: T, invoice_type: 'privat', invoice_number: 'RE-2', business_id: S2 }],
  prescriptions: [{ id: 'p1', owner_id: T, business_id: S1 }],
});

/** @param {Buffer} csv @returns {Map<string, string>} Belegfeld 1 → KOST1 */
const kost1JeBeleg = (csv) => new Map(csv.toString('latin1').split('\r\n').slice(2).filter(Boolean)
  .map(z => z.split(';')).map(f => [f[10].replace(/"/g, ''), f[36]]));

test('DATEV-Export: Standort → KOST1 aus Verordnung, Rechnung und GKV-Zahlung; Verkauf ohne Verweis leer', async () => {
  const sb = fakeSupabase(daten({ [S1]: '100', [S2]: '200' }));
  const { status, body } = await export_(sb);
  assert.equal(status, 200);
  const k = kost1JeBeleg(body);
  assert.equal(k.get('1'), '"100"');
  assert.equal(k.get('2'), '"200"');
  assert.equal(k.get('3'), '');
  assert.equal(k.get('A1'), '"200"');
});

test('DATEV-Export: Zahlungen auf zwei Rechnungen derselben Datei sind am Belegfeld zu unterscheiden', async () => {
  const d = daten(undefined);
  d.belegliste = [];
  d.abrechnung_zahlung = /** @type {any[]} */ (['1', '2'].map(nr => ({ owner_id: T, art: 'zahlung', betrag_eur: 100 * Number(nr), datum: '2026-04-10',
    einzel_rechnungsnummer: nr, business_id: null, abrechnung: { rechnungsnummer: 'R2026-W15-007' } })));
  const sb = fakeSupabase(d);
  const { status, body } = await export_(sb);
  assert.equal(status, 200);
  assert.deepEqual(buchungsZeilen(body).map(f => [f[0], f[10], f[13]]), [
    ['100,00', '"R2026-W15-007/1"', '"GKV-Zahlung RE R2026-W15-007:1"'],
    ['200,00', '"R2026-W15-007/2"', '"GKV-Zahlung RE R2026-W15-007:2"'],
  ]);
  assert.match(sb.spalten.abrechnung_zahlung, /abrechnung:abrechnung_id\s*\(rechnungsnummer\)/, 'die Sammelnummer wird mitgelesen');
});

test('DATEV-Export: ohne eingetragene Kostenstellen KOST1 leer und keine Verordnungsabfrage', async () => {
  const sb = fakeSupabase(daten(undefined));
  const { status, body } = await export_(sb);
  assert.equal(status, 200);
  assert.deepEqual([...kost1JeBeleg(body).values()], ['', '', '', '']);
  assert.ok(!sb.gelesen.includes('prescriptions'));
});

/** @param {Buffer} csv @returns {string[][]} Buchungszeilen ohne die zwei Kopfzeilen */
const buchungsZeilen = (csv) => csv.toString('latin1').split('\r\n').slice(2).filter(Boolean).map(z => z.split(';'));
/** Summe in Cent, Soll positiv, Haben negativ. @param {string[][]} zeilen */
const centSumme = (zeilen) => zeilen.reduce((s, f) => s + (f[1] === '"H"' ? -1 : 1) * Math.round(Number(f[0].replace(',', '.')) * 100), 0);

/** Viele Buchungen: 2400 Belege (davon 1200 Stornos auf Rechnungen), 1300 GKV-Zahlungen, alle im April. */
function vieleBuchungen() {
  const p = (/** @type {number} */ n) => String(n).padStart(5, '0');
  /** @type {any[]} */
  const belegliste = [];
  /** @type {any[]} */
  const invoices = [];
  /** @type {any[]} */
  const prescriptions = [];
  for (let i = 1; i <= 1200; i += 1) {
    invoices.push({ id: 'i' + p(i), owner_id: T, invoice_type: 'privat', invoice_number: 'RE-' + i, business_id: S2 });
    prescriptions.push({ id: 'p' + p(i), owner_id: T, business_id: S1 });
    belegliste.push({ id: 'b' + p(i), owner_id: T, beleg_nr: i, type: 'rechnung', zahlart: 'ec', amount_eur: 10, created_at: '2026-04-02T08:00:00.000Z', invoice_id: 'i' + p(i), prescription_id: 'p' + p(i) });
  }
  for (let i = 1; i <= 1200; i += 1) {
    belegliste.push({ id: 's' + p(i), owner_id: T, beleg_nr: 1200 + i, type: 'storno', zahlart: 'ec', amount_eur: -3, created_at: '2026-04-20T08:00:00.000Z', storno_von: 'b' + p(i) });
  }
  /** @type {any[]} */
  const abrechnung_zahlung = Array.from({ length: 1300 }, (_, i) => ({ id: 'z' + p(i), owner_id: T, art: 'zahlung', betrag_eur: 1, datum: '2026-04-15', einzel_rechnungsnummer: 'A' + i, business_id: S2 }));
  return {
    profiles: [{ id: T, datev_einstellungen: { beraternummer: '1234567', mandantennummer: '1', kostenstellen: { [S1]: '100', [S2]: '200' } } }],
    belegliste, abrechnung_zahlung, invoices, prescriptions,
  };
}

test('DATEV-Export: mehr als 1000 Belege und GKV-Zahlungen kommen vollständig, Summe wie in der Datenbank', async () => {
  const d = vieleBuchungen();
  const { status, body } = await export_(fakeSupabase(d));
  assert.equal(status, 200);
  const zeilen = buchungsZeilen(body);
  assert.equal(zeilen.length, 2400 + 1300, 'jeder Beleg und jede GKV-Zahlung eine Buchung');
  const dbCent = [...d.belegliste.map(b => b.amount_eur), ...d.abrechnung_zahlung.map(z => z.betrag_eur)]
    .reduce((s, v) => s + Math.round(v * 100), 0);
  assert.equal(centSumme(zeilen), dbCent);
  const k = new Map(zeilen.map(f => [f[10].replace(/"/g, ''), f]));
  // Storno 2400 verweist auf Beleg 1200: Original, Rechnung und Standort jenseits der ersten Seite bzw. des ersten Blocks.
  assert.match(k.get('2400')?.[13] || '', /RE-1200/);
  assert.equal(k.get('2400')?.[36], '"200"');
  assert.equal(k.get('A1299')?.[36], '"200"');
});

test('DATEV-Export: genau 1000, 1001 und 0 Belege', async () => {
  for (const n of [0, 1000, 1001]) {
    const d = vieleBuchungen();
    d.belegliste = d.belegliste.slice(0, n);
    d.abrechnung_zahlung = d.abrechnung_zahlung.slice(0, n);
    const { status, body } = await export_(fakeSupabase(d));
    assert.equal(status, 200);
    assert.equal(buchungsZeilen(body).length, 2 * n, `${n} Belege + ${n} GKV-Zahlungen`);
  }
});

for (const [tabelle, von] of /** @type {Array<[string, number]>} */ ([['belegliste', 1000], ['abrechnung_zahlung', 1000], ['invoices', 0], ['prescriptions', 0]])) {
  test(`DATEV-Export: Lesefehler (${tabelle}, ab Zeile ${von}) bricht ab, keine unvollständige Datei`, async () => {
    let getroffen = false;
    const sb = fakeSupabase(vieleBuchungen(), { fehler: (t, s) => { const ja = t === tabelle && s === von; getroffen ||= ja; return ja; } });
    const { status, body } = await export_(sb);
    assert.ok(getroffen, 'die Fehlerseite wurde wirklich gelesen');
    assert.equal(status, 500);
    assert.ok(!Buffer.isBuffer(body) && typeof body === 'object', 'keine CSV');
  });
}

test('DATEV-Export: Zahlungstag zählt, nicht der Tag der Eingabe (§ 11 EStG)', async () => {
  const d = /** @type {any} */ (daten(undefined));
  d.abrechnung_zahlung = [];
  d.belegliste = [
    { id: 'b1', owner_id: T, beleg_nr: 1, type: 'rechnung', zahlart: 'ueberweisung', amount_eur: 80, created_at: '2026-05-04T08:00:00.000Z', invoice_id: 'i2' },
    { id: 'b2', owner_id: T, beleg_nr: 2, type: 'rechnung', zahlart: 'ueberweisung', amount_eur: 70, created_at: '2026-04-02T08:00:00.000Z', invoice_id: 'i2' },
    { id: 'b3', owner_id: T, beleg_nr: 3, type: 'barverkauf', zahlart: 'bar', amount_eur: 5, created_at: '2026-04-04T08:00:00.000Z' },
  ];
  d.rechnung_zahlungen = [
    { id: 'z1', owner_id: T, beleg_id: 'b1', zahlungsdatum: '2026-04-29' },
    { id: 'z2', owner_id: T, beleg_id: 'b2', zahlungsdatum: '2026-03-30' },
  ];
  const { status, body } = await export_(fakeSupabase(d));
  assert.equal(status, 200);
  // Im April: die im Mai gebuchte Aprilzahlung und der Verkauf, nicht die Märzzahlung.
  assert.deepEqual(buchungsZeilen(body).map((/** @type {string[]} */ f) => [f[0], f[9]]), [['5,00', '0404'], ['80,00', '2904']]);
});
