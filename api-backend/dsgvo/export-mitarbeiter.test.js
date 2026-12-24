// Umfang der Datenauskunft: was eine angestellte Person bekommt und was die Inhabung bekommt.
//
// Der echte supabase-js-Client läuft gegen einen kleinen PostgREST-Nachbau. Er kennt die Spalten aus
// db/SCHEMA.sql und lehnt unbekannte Spalten ab wie die Datenbank. Alle Daten sind synthetisch.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
import { exportErstellen, geheimnisseAusblenden } from './export.js';
import { TABELLEN } from './klassifikation.js';
import { exportTabellen } from '../lib/praxis-export.js';
import { FACHBEREICHE } from '../billing/codes/fachbereich.js';

/** @typedef {Record<string, any>} Zeile */

const PRAXIS = '00000000-0000-4000-8000-0000000000a1';
const FRUEHERE_PRAXIS = '00000000-0000-4000-8000-0000000000b2';
const PERSON = '00000000-0000-4000-8000-0000000000c3';
const KOLLEGIN = '00000000-0000-4000-8000-0000000000d4';
const FREMD = 'FREMDBEZUG';
const NICHT_LESBAR = 'Dieser Bereich konnte nicht gelesen werden.';

/** Antworten, aus denen supabase-js `{ data: null, error: null }` macht: kein Fehler, aber auch keine Liste. */
const OHNE_LISTE = /** @type {Record<string, () => Response>} */ ({
  '200 ohne Inhalt': () => new Response('', { status: 200 }),
  '404 ohne Inhalt': () => new Response('', { status: 404 }),
  'JSON null': () => new Response('null', { status: 200, headers: { 'Content-Type': 'application/json' } }),
});

/** @typedef {Array<string | ((url: URL) => boolean)>} Auswahl Tabellen oder einzelne Abfragen */

const ANZAHL_TABELLEN = [
  'behandlungsnotizen', 'booking_requests', 'physio_befunde', 'podologie_behandlungen',
  'podologie_empfangsnachweise', 'praxis_aufgaben', 'therapieberichte',
];
const DATUM = /** @type {Record<string, string>} */ ({
  behandlungsnotizen: 'datum',
  booking_requests: 'created_at',
  physio_befunde: 'befund_datum',
  podologie_behandlungen: 'behandlungsdatum',
  podologie_empfangsnachweise: 'behandlungsdatum',
  praxis_aufgaben: 'created_at',
  therapieberichte: 'versendet_am',
});
const TERMIN_SPALTEN = ['end_time', 'start_time', 'status'];
const FAHRT_SPALTEN = [
  'distance_km', 'end_km', 'fahrt_arrived_at', 'fahrt_ended_at', 'fahrt_started_at',
  'kennzeichen_snapshot', 'kind_snapshot', 'start_km', 'vehicle_id',
];

// ── Schema und Beispieldaten ─────────────────────────────────────────────────

const SCHEMA = readFileSync(new URL('../../db/SCHEMA.sql', import.meta.url), 'utf8');
/** @type {Map<string, Map<string, string>>} Tabelle -> Spalte -> Typ */
const SPALTEN = new Map();
for (const m of SCHEMA.matchAll(/CREATE TABLE\s+(?:public\.)?(\w+)\s*\(([\s\S]*?)\n\);/g)) {
  const spalten = new Map();
  for (const zeile of m[2].split('\n')) {
    const s = zeile.match(/^\s*([a-z_][a-z0-9_]*)\s+(uuid|text\[\]|text|jsonb|integer|bigint|smallint|boolean|date|numeric|timestamp|time|inet|geography|uuid\[\])/);
    if (s) spalten.set(s[1], s[2]);
  }
  SPALTEN.set(m[1], spalten);
}
const mitarbeiterTabellen = TABELLEN.filter((t) => t.mitarbeiterFilter);

/**
 * Zeile mit einem Wert in JEDER Spalte: Kommt eine neue Spalte dazu, prüft der Test sie mit.
 * @param {string} table
 * @param {number} nr
 * @param {Zeile} werte
 * @returns {Zeile}
 */
function zeile(table, nr, werte) {
  const spalten = SPALTEN.get(table);
  assert.ok(spalten?.size, `${table} fehlt in SCHEMA.sql`);
  const ende = String(nr).padStart(12, '0');
  /** @type {Zeile} */
  const r = {};
  for (const [name, typ] of spalten) {
    if (typ === 'uuid') r[name] = `99999999-0000-4000-8000-${ende}`;
    else if (typ === 'text') r[name] = `${FREMD}-${table}-${name}-${nr}`;
    else if (typ.endsWith('[]')) r[name] = [`${FREMD}-${table}-${name}`];
    else if (typ === 'jsonb') r[name] = { text: `${FREMD}-${table}-${name}` };
    else if (typ === 'date') r[name] = '2026-05-04';
    else if (typ === 'timestamp') r[name] = '2026-05-04T10:00:00+00:00';
    else if (typ === 'time') r[name] = '08:00:00';
    else if (typ === 'boolean') r[name] = true;
    else r[name] = nr;
  }
  if (spalten.has('id')) r.id = `10000000-0000-4000-8000-${ende}`;
  return { ...r, ...werte };
}

/**
 * Alle 26 Tabellen mit eigenen Zeilen der Person in der jetzigen Praxis.
 * @returns {Record<string, Zeile[]>}
 */
function bestand() {
  /** @type {Record<string, Zeile[]>} */
  const db = {};
  for (const t of mitarbeiterTabellen) {
    const eigen = { [String(t.mitarbeiterFilter)]: PERSON };
    if (t.table !== 'profiles' && SPALTEN.get(t.table)?.has('owner_id')) eigen.owner_id = PRAXIS;
    db[t.table] = [zeile(t.table, 1, eigen)];
  }
  db.profiles = [zeile('profiles', 1, { id: PERSON, owner_id: PRAXIS, role: 'employee' })];
  db.bookings[0].status = 'confirmed';
  db.fahrten[0].kennzeichen_snapshot = 'SU-PX 1';
  db.fahrten[0].kind_snapshot = 'auto';
  db.time_offs[0].approved_by = KOLLEGIN;
  db.time_offs[0].gemeldet_von = KOLLEGIN;
  db.data_access_log = [zeile('data_access_log', 1, {
    owner_id: PRAXIS, user_id: PERSON, resource: 'ausfall_melden', metadata: { zieltag: '2026-05-05', betroffener_id: KOLLEGIN },
  })];
  return db;
}

/**
 * PostgREST im Kleinen: select, eq, or, order, offset/limit. Filtert wirklich, statt Antworten vorzugeben.
 * @param {Record<string, Zeile[]>} db
 * @param {{ defekt?: Auswahl, ohneListe?: Auswahl, form?: () => Response }} [o] was scheitert, was ohne Liste antwortet
 */
function datenbank(db, { defekt = [], ohneListe = [], form = OHNE_LISTE['JSON null'] } = {}) {
  /** @type {Array<{ table: string, url: URL }>} */
  const anfragen = [];
  const antwort = (/** @type {unknown} */ body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const supabase = createClient('http://auskunft.synthetic.invalid', 'synthetic-key', {
    auth: { persistSession: false },
    global: {
      fetch: async (input) => {
        const url = new URL(String(input));
        assert.equal(url.hostname, 'auskunft.synthetic.invalid');
        const table = url.pathname.split('/').pop() || '';
        anfragen.push({ table, url });
        const trifft = (/** @type {Auswahl} */ auswahl) => auswahl.some((d) => (typeof d === 'string' ? d === table : d(url)));
        if (trifft(ohneListe)) return form();
        if (trifft(defekt)) return antwort({ code: '57014', message: 'canceling statement due to statement timeout' }, 500);
        const spalten = SPALTEN.get(table);
        if (!spalten) return antwort({ code: '42P01', message: `relation "${table}" does not exist` }, 404);
        // Eingebettete Tabellen (`x!inner(owner_id)`) hat nur die Inhabung, hier ohne Belang.
        if (url.searchParams.get('select')?.includes('!inner')) return antwort([]);
        const fehlt = (/** @type {string} */ s) => !spalten.has(s.split('->')[0]);
        const unbekannt = (/** @type {string} */ s) => antwort({ code: '42703', message: `column ${table}.${s} does not exist` }, 400);
        const wert = (/** @type {Zeile} */ r, /** @type {string} */ s) => (s.includes('->>') ? r[s.split('->>')[0]]?.[s.split('->>')[1]] : r[s]);
        /** @param {Zeile} r @param {string} s @param {string} bedingung */
        const passt = (r, s, bedingung) => {
          if (bedingung === 'is.null') return wert(r, s) == null;
          assert.ok(bedingung.startsWith('eq.'), `Filter nicht nachgebaut: ${bedingung}`);
          return wert(r, s) != null && String(wert(r, s)) === bedingung.slice(3);
        };
        let rows = [...(db[table] || [])];
        for (const [s, b] of url.searchParams) {
          if (['select', 'order', 'offset', 'limit'].includes(s)) continue;
          if (s === 'or') {
            const teile = b.replace(/^\(|\)$/g, '').split(',').map((x) => [x.slice(0, x.indexOf('.')), x.slice(x.indexOf('.') + 1)]);
            const schlecht = teile.find(([n]) => fehlt(n));
            if (schlecht) return unbekannt(schlecht[0]);
            rows = rows.filter((r) => teile.some(([n, x]) => passt(r, n, x)));
            continue;
          }
          if (fehlt(s)) return unbekannt(s);
          rows = rows.filter((r) => passt(r, s, b));
        }
        const order = url.searchParams.get('order')?.split('.')[0];
        if (order) {
          if (fehlt(order)) return unbekannt(order);
          rows.sort((a, b) => String(a[order]).localeCompare(String(b[order])));
        } else if (rows.length > 1000) {
          // Ohne ORDER BY ist die Reihenfolge je Abfrage beliebig.
          rows.push(...rows.splice(0, (anfragen.length * 700) % rows.length));
        }
        const von = Number(url.searchParams.get('offset') || 0);
        // PostgREST gibt nie mehr als 1000 Zeilen auf einmal heraus.
        rows = rows.slice(von, von + Math.min(1000, Number(url.searchParams.get('limit') || 1000)));
        const auswahl = url.searchParams.get('select') || '*';
        if (auswahl === '*') return antwort(rows);
        const namen = auswahl.split(',');
        const schlecht = namen.find(fehlt);
        if (schlecht) return unbekannt(schlecht);
        return antwort(rows.map((r) => Object.fromEntries(namen.map((n) => [n, r[n] ?? null]))));
      },
    },
  });
  return { supabase, anfragen };
}

/**
 * @param {Record<string, Zeile[]>} db
 * @param {{ role?: string, userId?: string, istKutu?: boolean, defekt?: Auswahl, ohneListe?: Auswahl, form?: () => Response }} [o]
 */
async function auskunft(db, { role = 'employee', userId = PERSON, istKutu = false, defekt, ohneListe, form } = {}) {
  const { supabase, anfragen } = datenbank(db, { defekt, ohneListe, form });
  const datei = /** @type {any} */ (await exportErstellen(supabase, {
    userId, tenantId: PRAXIS, role, istKutu,
    authUser: { id: userId, email: 'person@praxis.invalid' },
  }));
  return { datei, text: JSON.stringify(datei), anfragen };
}

// ── Angestellte Person ───────────────────────────────────────────────────────

test('Auskunft angestellte Person: Unterlagen mit Patientenbezug nur als Anzahl und Zeitraum', async () => {
  const db = bestand();
  for (const t of ANZAHL_TABELLEN) {
    const eigen = { ...db[t][0] };
    db[t] = [
      { ...eigen, [DATUM[t]]: '2026-03-09' },
      { ...eigen, id: '10000000-0000-4000-8000-000000000002', [DATUM[t]]: '2026-01-05' },
      { ...eigen, id: '10000000-0000-4000-8000-000000000003', [DATUM[t]]: '2026-02-10' },
    ];
  }
  const { datei, anfragen } = await auskunft(db);
  assert.equal(datei.errors_per_table, undefined, 'Ein Abfragefehler wäre hier sonst unbemerkt');
  for (const t of ANZAHL_TABELLEN) {
    const { bezeichnung, ...rest } = datei.data[t];
    assert.deepEqual(rest, { anzahl: 3, erster_tag: '2026-01-05', letzter_tag: '2026-03-09' }, t);
    assert.ok(typeof bezeichnung === 'string' && bezeichnung.length > 5, `${t}: verständliche Bezeichnung`);
    // Schon die Abfrage holt nur die Datumsspalte.
    const eigene = anfragen.filter((a) => a.table === t);
    assert.ok(eigene.length > 0);
    for (const a of eigene) assert.equal(a.url.searchParams.get('select'), DATUM[t], t);
  }
});

test('Auskunft angestellte Person: Termine und Fahrten nur mit der festen Spaltenliste', async () => {
  const { datei } = await auskunft(bestand());
  assert.equal(datei.data.bookings.length, 1);
  assert.deepEqual(Object.keys(datei.data.bookings[0]).sort(), TERMIN_SPALTEN);
  assert.equal(datei.data.bookings[0].start_time, '2026-05-04T10:00:00+00:00');
  assert.equal(datei.data.fahrten.length, 1);
  assert.deepEqual(Object.keys(datei.data.fahrten[0]).sort(), FAHRT_SPALTEN);
});

for (const [bereich, f] of Object.entries(FACHBEREICHE)) {
  test(`Auskunft angestellte Person (${bereich}): kein Wert aus Unterlagen mit Patientenbezug in der Datei`, async () => {
    const db = bestand();
    db.profiles[0].sector = f.sektor;
    db.podologie_behandlungen = bereich === 'podo' ? db.podologie_behandlungen : [];
    db.podologie_empfangsnachweise = bereich === 'podo' ? db.podologie_empfangsnachweise : [];
    db.physio_befunde = bereich === 'podo' ? [] : db.physio_befunde;
    const { datei, text } = await auskunft(db);
    assert.equal(datei.errors_per_table, undefined);
    for (const t of [...ANZAHL_TABELLEN, 'bookings', 'fahrten']) {
      assert.ok(!text.includes(`${FREMD}-${t}-`), `${t}: Inhalt steht in der Datei`);
    }
    assert.equal(datei.data.podologie_behandlungen.anzahl, bereich === 'podo' ? 1 : 0);
    assert.equal(datei.data.physio_befunde.anzahl, bereich === 'podo' ? 0 : 1);
    assert.equal(datei.data.profiles[0].sector, f.sektor);
  });
}

test('Auskunft angestellte Person: eigene Angaben bleiben vollständig', async () => {
  const db = bestand();
  const { datei } = await auskunft(db);
  const ganz = mitarbeiterTabellen.map((t) => t.table)
    .filter((t) => !ANZAHL_TABELLEN.includes(t) && !['bookings', 'fahrten', 'time_offs'].includes(t));
  assert.equal(ganz.length, 16);
  for (const t of ganz) assert.deepEqual(datei.data[t], db[t].map(geheimnisseAusblenden), t);
});

test('Auskunft angestellte Person: Abwesenheiten ohne Kennung anderer Personen, mit Hinweis zur Meldung', async () => {
  const db = bestand();
  const { datei, text } = await auskunft(db);
  const { approved_by: _a, gemeldet_von: _g, ...eigen } = db.time_offs[0];
  assert.deepEqual(datei.data.time_offs, [eigen]);
  assert.ok(eigen.approved_at && eigen.gemeldet_am, 'Zeitpunkte bleiben');
  assert.ok(!text.includes(KOLLEGIN));
  assert.equal(datei.hinweise.abwesenheiten, 'Ist bei einer Abwesenheit „gemeldet_am“ ausgefüllt, wurde sie von einer anderen Person aus dem Team gemeldet. Wer das war, können Sie in der Praxis erfragen, solange es noch gespeichert ist. Die Praxis wägt dabei Ihre Interessen und die der meldenden Person ab.');
});

test('Auskunft angestellte Person: Umfang ist für alle Teamkonten gleich', async () => {
  const db = bestand();
  const vorher = await auskunft(db);
  db.employee_scope_overrides = ['patienten', 'kalender', 'dokumentation'].map((module, i) =>
    zeile('employee_scope_overrides', i + 1, { employee_id: PERSON, module, has_access: false }));
  const nachher = await auskunft(db);
  assert.equal(nachher.datei.data.employee_scope_overrides.length, 3);
  for (const t of [...ANZAHL_TABELLEN, 'bookings', 'fahrten']) {
    assert.deepEqual(nachher.datei.data[t], vorher.datei.data[t], t);
    assert.ok(!nachher.text.includes(`${FREMD}-${t}-`), t);
  }
});

test('Auskunft angestellte Person: nichts aus einer früheren Praxis, Zeilen ohne Praxisangabe bleiben', async () => {
  const db = bestand();
  /** @type {string[]} */
  const mitPraxis = [];
  /** @type {string[]} */
  const darfLeer = [];
  for (const t of mitarbeiterTabellen) {
    if (t.table === 'profiles' || !SPALTEN.get(t.table)?.has('owner_id')) continue;
    mitPraxis.push(t.table);
    const eigen = db[t.table][0];
    db[t.table].push({ ...eigen, id: '20000000-0000-4000-8000-000000000001', owner_id: FRUEHERE_PRAXIS });
    if (!new RegExp(`CREATE TABLE\\s+(?:public\\.)?${t.table}\\s*\\([^;]*?\\n\\s*owner_id uuid NOT NULL`).test(SCHEMA)) {
      darfLeer.push(t.table);
      db[t.table].push({ ...eigen, id: '20000000-0000-4000-8000-000000000002', owner_id: null });
    }
  }
  assert.equal(mitPraxis.length, 17);
  assert.deepEqual(darfLeer.sort(), ['bookings', 'feedbacks', 'podologie_behandlungen', 'time_offs', 'working_hours']);
  const { datei, text } = await auskunft(db);
  assert.equal(datei.errors_per_table, undefined);
  for (const t of mitPraxis) {
    const d = datei.data[t];
    assert.equal(Array.isArray(d) ? d.length : d.anzahl, darfLeer.includes(t) ? 2 : 1, t);
  }
  assert.ok(!text.includes(FRUEHERE_PRAXIS));
});

test('Auskunft angestellte Person: Zeilen anderer Personen derselben Praxis zählen nicht', async () => {
  const db = bestand();
  for (const t of mitarbeiterTabellen) {
    if (t.table === 'profiles') continue;
    db[t.table].push({ ...db[t.table][0], id: '30000000-0000-4000-8000-000000000001', [String(t.mitarbeiterFilter)]: KOLLEGIN });
  }
  const { datei, text } = await auskunft(db);
  for (const t of mitarbeiterTabellen) {
    const d = datei.data[t.table];
    assert.equal(Array.isArray(d) ? d.length : d.anzahl, 1, t.table);
  }
  assert.ok(!text.includes(KOLLEGIN));
});

test('Auskunft angestellte Person: stornierte Behandlungen zählen mit, der Hinweis sagt es', async () => {
  const db = bestand();
  const eigen = db.podologie_behandlungen[0];
  db.podologie_behandlungen = [
    { ...eigen, storniert_am: null },
    { ...eigen, id: '10000000-0000-4000-8000-000000000002', storniert_am: '2026-05-05T08:00:00+00:00' },
  ];
  const { datei } = await auskunft(db);
  assert.equal(datei.data.podologie_behandlungen.anzahl, 2);
  assert.match(JSON.stringify(datei.hinweise), /stornierte Behandlungen/);
});

test('Auskunft angestellte Person: zählt über 1000 Zeilen hinaus', async () => {
  const db = bestand();
  const eigen = db.therapieberichte[0];
  db.therapieberichte = Array.from({ length: 2003 }, (_, i) => ({
    ...eigen, id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
    versendet_am: i === 2002 ? '2026-11-30T09:00:00+00:00' : '2026-04-01T09:00:00+00:00',
  }));
  const { datei } = await auskunft(db);
  assert.equal(datei.data.therapieberichte.anzahl, 2003);
  assert.equal(datei.data.therapieberichte.letzter_tag, '2026-11-30');
});

test('Auskunft angestellte Person: Tage nach Berliner Kalender, fehlendes Datum verfälscht den Zeitraum nicht', async () => {
  const db = bestand();
  const eigen = db.booking_requests[0];
  db.booking_requests = [
    { ...eigen, created_at: '2026-06-30T22:30:00+00:00' },
    { ...eigen, id: '10000000-0000-4000-8000-000000000002', created_at: '2026-12-31T23:30:00+00:00' },
    { ...eigen, id: '10000000-0000-4000-8000-000000000003', created_at: null },
  ];
  db.praxis_aufgaben = [];
  const { datei } = await auskunft(db);
  const { bezeichnung: _b, ...anfragen } = datei.data.booking_requests;
  assert.deepEqual(anfragen, { anzahl: 3, erster_tag: '2026-07-01', letzter_tag: '2027-01-01' });
  const { bezeichnung: _c, ...aufgaben } = datei.data.praxis_aufgaben;
  assert.deepEqual(aufgaben, { anzahl: 0, erster_tag: null, letzter_tag: null });
});

test('Auskunft angestellte Person: Abfragefehler steht als Fehler in der Datei, nie als Anzahl 0', async () => {
  const { datei } = await auskunft(bestand(), { defekt: ['therapieberichte', 'bookings'] });
  assert.deepEqual(Object.keys(datei.errors_per_table).sort(), ['bookings', 'therapieberichte']);
  assert.equal('therapieberichte' in datei.data, false);
  assert.equal('bookings' in datei.data, false);
  assert.equal(datei.hinweise.nicht_lesbar, 'Einige Bereiche konnten nicht gelesen werden und fehlen in dieser Datei. Sie stehen unter „errors_per_table“. Bitte laden Sie die Datei später noch einmal herunter.');
  const ohneFehler = await auskunft(bestand());
  assert.equal('nicht_lesbar' in ohneFehler.datei.hinweise, false);
});

test('Auskunft angestellte Person: Lesefehler beim Ausfallprotokoll wird genannt, auch wenn nur eine Abfrage scheitert', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const gut = await auskunft(bestand());
  assert.equal(gut.datei.data.ausfall_meldungen_protokoll.length, 1);
  assert.equal(gut.datei.errors_per_table, undefined);
  const alsMelder = (/** @type {URL} */ url) => url.pathname.endsWith('/data_access_log') && url.searchParams.has('user_id');
  const alsBetroffene = (/** @type {URL} */ url) => url.pathname.endsWith('/data_access_log') && url.searchParams.has('metadata->>betroffener_id');
  for (const defekt of [['data_access_log'], [alsMelder], [alsBetroffene]]) {
    log.mock.resetCalls();
    const { datei } = await auskunft(bestand(), { defekt });
    assert.deepEqual(Object.keys(datei.errors_per_table || {}), ['ausfall_meldungen_protokoll']);
    assert.match(log.mock.calls.map((c) => c.arguments.join(' ')).join('\n'), /ausfall_meldungen_protokoll.*statement timeout/, 'Ursache im Serverprotokoll');
    assert.equal('ausfall_meldungen_protokoll' in datei.data, false, 'kein halbes Protokoll');
    assert.match(datei.hinweise.nicht_lesbar, /errors_per_table/);
  }
});

for (const [name, form] of Object.entries(OHNE_LISTE)) {
  test(`Auskunft angestellte Person: Antwort ohne Liste (${name}) ist ein Lesefehler, kein leeres Ergebnis`, async () => {
    const { datei } = await auskunft(bestand(), { ohneListe: ['podologie_behandlungen', 'bookings', 'attendance'], form });
    assert.deepEqual(datei.errors_per_table, {
      podologie_behandlungen: NICHT_LESBAR, bookings: NICHT_LESBAR, attendance: NICHT_LESBAR,
    });
    for (const t of ['podologie_behandlungen', 'bookings', 'attendance']) assert.equal(t in datei.data, false, t);
    assert.match(datei.hinweise.nicht_lesbar, /errors_per_table/);

    // Ausfallprotokoll: beide Abfragen müssen eine Liste liefern, sonst fehlt es ganz.
    for (const spalte of ['user_id', 'metadata->>betroffener_id']) {
      const einzeln = await auskunft(bestand(), {
        ohneListe: [(url) => url.pathname.endsWith('/data_access_log') && url.searchParams.has(spalte)], form,
      });
      assert.deepEqual(einzeln.datei.errors_per_table, { ausfall_meldungen_protokoll: NICHT_LESBAR }, spalte);
      assert.equal('ausfall_meldungen_protokoll' in einzeln.datei.data, false, spalte);
    }
  });
}

test('Auskunft angestellte Person: Antwort ohne Liste erst auf Seite 2 ergibt keine Teilmenge', async () => {
  const db = bestand();
  db.therapieberichte = Array.from({ length: 1500 }, (_, i) => ({ ...db.therapieberichte[0], id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
  const { datei } = await auskunft(db, {
    ohneListe: [(url) => url.pathname.endsWith('/therapieberichte') && url.searchParams.get('offset') === '1000'],
  });
  assert.deepEqual(datei.errors_per_table, { therapieberichte: NICHT_LESBAR });
  assert.equal('therapieberichte' in datei.data, false);
});

test('Auskunft Inhabung: Antwort ohne Liste bricht nicht ab, nur diese Tabelle fehlt und wird genannt', async () => {
  const db = { leads: [zeile('leads', 1, { owner_id: PRAXIS })], bookings: [zeile('bookings', 1, { owner_id: PRAXIS })] };
  const { datei } = await auskunft(db, { role: 'owner', userId: PRAXIS, ohneListe: ['bookings'] });
  assert.deepEqual(Object.keys(datei.errors_per_table), ['bookings']);
  assert.equal('bookings' in datei.data, false);
  assert.equal(datei.data.leads.length, 1);
});

test('Auskunft angestellte Person: ohne Person oder Praxis keine einzige Abfrage und keine Datei', async () => {
  for (const leer of [undefined, null, '', '   ']) {
    for (const kennung of [{ userId: leer, tenantId: PRAXIS }, { userId: PERSON, tenantId: leer }]) {
      const { supabase, anfragen } = datenbank(bestand());
      await assert.rejects(exportErstellen(supabase, /** @type {any} */ ({ ...kennung, role: 'employee' })), /ohne Person oder Praxis/);
      assert.equal(anfragen.length, 0, JSON.stringify(kennung));
    }
  }
});

test('Auskunft angestellte Person: Sperrvermerke der Praxis werden weder abgefragt noch ausgegeben', async () => {
  const db = bestand();
  db.aufbewahrung_sperre = [zeile('aufbewahrung_sperre', 1, { owner_id: PRAXIS, kategorie: 'behandlung' })];
  const { datei, text, anfragen } = await auskunft(db);
  assert.deepEqual(datei.gesperrt, []);
  assert.equal(anfragen.some((a) => a.table === 'aufbewahrung_sperre'), false);
  assert.ok(!text.includes(`${FREMD}-aufbewahrung_sperre-`));
  // Gegenprobe: Dieselbe Zeile steht in der Auskunft der Inhabung.
  const inhabung = await auskunft(db, { role: 'owner', userId: PRAXIS });
  assert.equal(inhabung.datei.gesperrt.length, 1);
  assert.equal(inhabung.datei.gesperrt[0].patient_id, db.aufbewahrung_sperre[0].patient_id);
});

test('Auskunft angestellte Person: Blättern in fester Reihenfolge, keine Zeile doppelt oder ausgelassen', async () => {
  const db = bestand();
  const id = (/** @type {number} */ i) => `10000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
  db.attendance = Array.from({ length: 2003 }, (_, i) => ({ ...db.attendance[0], id: id(i) }));
  const { datei } = await auskunft(db);
  assert.deepEqual(datei.data.attendance.map((/** @type {Zeile} */ r) => r.id), Array.from({ length: 2003 }, (_, i) => id(i)));
});

test('Auskunft angestellte Person: Ausfallprotokoll enthält nur Ausfallmeldungen', async () => {
  const db = bestand();
  const [meldung] = db.data_access_log;
  const andere = { ...meldung, resource: 'patient', action: 'read' };
  db.data_access_log = [
    { ...meldung, action: 'INSERT' },
    { ...meldung, id: '10000000-0000-4000-8000-000000000002', user_id: KOLLEGIN, action: 'INSERT', metadata: { zieltag: '2026-05-06', betroffener_id: PERSON } },
    { ...andere, id: '10000000-0000-4000-8000-000000000003', metadata: {} },
    { ...andere, id: '10000000-0000-4000-8000-000000000004', user_id: KOLLEGIN, metadata: { zieltag: '2026-05-07', betroffener_id: PERSON } },
  ];
  const { datei } = await auskunft(db);
  assert.deepEqual(datei.data.ausfall_meldungen_protokoll.map((/** @type {Zeile} */ e) => [e.rolle, e.action, e.zieltag]), [
    ['melder', 'INSERT', '2026-05-05'], ['betroffener', 'INSERT', '2026-05-06'],
  ]);
});

test('Auskunft: Wortlaut eines Datenbankfehlers steht im Serverprotokoll, bei Mitarbeitenden nicht in der Datei', async (t) => {
  const log = t.mock.method(console, 'error', () => {});
  const protokoll = () => log.mock.calls.map((c) => c.arguments.join(' ')).join('\n');
  const { datei, text } = await auskunft(bestand(), { defekt: ['therapieberichte', 'data_access_log'] });
  assert.deepEqual(datei.errors_per_table, {
    therapieberichte: NICHT_LESBAR,
    ausfall_meldungen_protokoll: NICHT_LESBAR,
  });
  assert.ok(!text.includes('statement timeout'));
  assert.match(protokoll(), /therapieberichte.*statement timeout/);
  assert.match(protokoll(), /ausfall_meldungen_protokoll.*statement timeout/);

  // Inhabung: Wortlaut wie bisher auch in der Datei.
  const inhabung = await auskunft(bestand(), { role: 'owner', userId: PRAXIS, defekt: ['therapieberichte'] });
  assert.deepEqual(inhabung.datei.errors_per_table, { therapieberichte: 'canceling statement due to statement timeout' });
});

test('Auskunft angestellte Person: Tabelle ohne festgelegten Umfang bleibt draußen und wird genannt', async () => {
  const db = bestand();
  for (const mitarbeiterUmfang of [undefined, { inhalt: 'unbekannt', praxis: 'pflicht' }, { inhalt: 'alles', praxis: 'unbekannt' }]) {
    const eintrag = /** @type {any} */ ({
      table: 'warteliste', kategorie: 'loeschen', export: null, mitarbeiterFilter: 'user_id', mitarbeiterUmfang,
    });
    db.warteliste = [zeile('warteliste', 1, { user_id: PERSON, owner_id: PRAXIS })];
    TABELLEN.push(eintrag);
    try {
      const { datei, text, anfragen } = await auskunft(db);
      assert.equal('warteliste' in datei.data, false);
      assert.ok(datei.errors_per_table?.warteliste, 'Lücke muss sichtbar sein');
      assert.ok(!text.includes(`${FREMD}-warteliste-`));
      assert.equal(anfragen.some((a) => a.table === 'warteliste'), false, 'ohne Festlegung keine Abfrage');
    } finally {
      TABELLEN.pop();
    }
  }
});

test('Auskunft angestellte Person: Datei erklärt, was fehlt, warum, wer weiterhilft und wo man sich beschwert', async () => {
  const { datei, text } = await auskunft(bestand());
  assert.ok(!/vollständige kopie/i.test(text), 'Die Datei ist keine vollständige Kopie');
  // Wortlaut von legal-de festgelegt (24.12.2026): Änderungen nur nach erneuter Prüfung.
  assert.equal(datei.note, 'Kopie von Daten, die zu Ihrem Konto und Ihrer Beschäftigung gespeichert sind (Art. 15 Abs. 3 DSGVO). Die Datei enthält nicht alles: Was fehlt, warum, und an wen Sie sich wenden können, steht unter „hinweise“.');
  const { abwesenheiten: _a, ...hinweise } = datei.hinweise;
  assert.deepEqual(hinweise, {
    was_fehlt: [
      'Nur Anzahl, erster und letzter Tag, ohne Inhalt: Ihnen zugeordnete Behandlungen, von Ihnen geprüfte Empfangsnachweise, von Ihnen versendete Therapieberichte, Ihnen zugeordnete Befunde, von Ihnen verfasste Behandlungsnotizen, Ihnen zugeordnete Terminanfragen, von Ihnen angelegte Aufgaben. Gezählt wird jeder gespeicherte Eintrag, auch stornierte Behandlungen und Notizen und frühere Fassungen eines Befunds oder einer Notiz.',
      'Nur einzelne Angaben: Fahrten (nur Zeiten, Kilometer und Fahrzeug), Termine (nur Beginn, Ende und Status).',
      'Falls Sie mit diesem Konto früher in einer anderen Praxis gearbeitet haben: Termine, Behandlungen, Arbeitszeiten und ähnliche Einträge von dort sind nicht enthalten. Bitte fragen Sie dort nach. Pausenzeiten, Einstellungen und Einträge ohne gespeicherte Praxis können auch aus dieser Zeit stammen.',
      'Ihr Name oder Ihre Kennung kann auch an anderen Stellen gespeichert sein, zum Beispiel in Zugriffs- und Änderungsprotokollen oder als Vermerk, wer etwas erfasst hat. Diese Stellen sind hier nicht einzeln aufgeführt.',
      'Nicht enthalten sind Angaben zu Zwecken, Empfängern, Speicherdauer und Herkunft der Daten und zu Ihren weiteren Rechten (Art. 15 Abs. 1 DSGVO). Bitte fragen Sie danach in der Praxis.',
    ],
    warum: 'Unterlagen, von denen Sie nur die Anzahl oder einzelne Angaben sehen, enthalten Daten von Patientinnen und Patienten oder können sie enthalten, zum Beispiel Namen, Diagnosen und Adressen. Diese Daten unterliegen der Schweigepflicht, und Ihre Kopie darf die Rechte anderer Personen nicht beeinträchtigen (Art. 15 Abs. 4 DSGVO, § 29 Abs. 1 Satz 2 BDSG).',
    an_wen_wenden: 'Wenn Sie mehr wissen möchten, wenden Sie sich bitte an die Praxisinhaberin oder den Praxisinhaber. Für die Unterlagen der Praxis und Ihre Beschäftigtendaten ist die Praxis verantwortlich. Bei technischen Fragen zur Datei oder zu Daten, die Praxura selbst verarbeitet: support@praxura.de. Bitte schicken Sie die Datei dabei nicht mit.',
    beschwerde: 'Sie können sich bei einer Datenschutz-Aufsichtsbehörde beschweren, zum Beispiel in dem Bundesland, in dem die Praxis liegt (Art. 77 DSGVO). Sie können Ihr Auskunftsrecht auch gerichtlich geltend machen (Art. 79 DSGVO).',
  });
});

test('Auskunft angestellte Person in der Box: derselbe Umfang wie in der Cloud', async () => {
  const cloud = await auskunft(bestand());
  const box = await auskunft(bestand(), { istKutu: true });
  assert.deepEqual(box.datei.data, cloud.datei.data);
  assert.deepEqual(box.datei.hinweise, cloud.datei.hinweise);
  assert.equal(box.datei.errors_per_table, undefined);
});

// ── Inhabung: unverändert ────────────────────────────────────────────────────

for (const [bereich, f] of Object.entries(FACHBEREICHE)) {
  for (const istKutu of [false, true]) {
    test(`Auskunft Inhabung (${bereich}, ${istKutu ? 'Box' : 'Cloud'}): alle Zeilen und Spalten wie bisher`, async () => {
      /** @type {Record<string, Zeile[]>} */
      const db = {};
      const soll = TABELLEN.filter((t) => t.export && !(istKutu && t.nurSaas));
      for (const t of soll) {
        const spalte = String(t.export?.filter);
        if (spalte.includes('.')) continue;
        db[t.table] = [zeile(t.table, 1, { [spalte]: PRAXIS }), zeile(t.table, 2, { [spalte]: FRUEHERE_PRAXIS })];
      }
      db.profiles[0].sector = f.sektor;
      db.prescriptions[0].therapie_bereich = f.therapieBereich;
      const { datei, anfragen } = await auskunft(db, { role: 'owner', userId: PRAXIS, istKutu });
      assert.equal(datei.errors_per_table, undefined);
      assert.deepEqual(Object.keys(datei), ['generated_at', 'user_id', 'legal_basis', 'note', 'auth', 'data', 'errors_per_table', 'gesperrt']);
      assert.equal(datei.note, 'Vollständige Kopie der zu Ihrer Person gespeicherten Daten. Bei Fragen: support@praxura.de');
      assert.deepEqual(Object.keys(datei.data), soll.map((t) => t.table));
      for (const t of mitarbeiterTabellen.filter((x) => x.export)) {
        assert.deepEqual(datei.data[t.table], [geheimnisseAusblenden(db[t.table][0])], t.table);
        const [a] = anfragen.filter((x) => x.table === t.table);
        assert.equal(a.url.searchParams.get('select'), '*', t.table);
        assert.equal(a.url.searchParams.has('or'), false, t.table);
      }
      assert.equal(datei.data.prescriptions[0].therapie_bereich, f.therapieBereich);
    });
  }
}

test('Praxis-ZIP: keine Spaltenliste aus dem Mitarbeiter-Umfang', () => {
  for (const istKutu of [false, true]) {
    for (const t of exportTabellen(istKutu)) {
      if (t.mitarbeiterFilter) assert.equal(t.export?.select, undefined, t.table);
    }
  }
});
