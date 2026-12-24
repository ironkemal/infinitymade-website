// S-98/S-99: Löschen mit mehr als 1000 Zeilen und Beilagen abgelaufener Terminanfragen.
// Die Fake-Datenbank filtert, sortiert und kappt wie PostgREST (still bei 1000 Zeilen).
import test from 'node:test';
import assert from 'node:assert/strict';
import { kontoLoeschen, bereinigeStorage } from './loeschen.js';
import { fristenSchritt, starteFristen } from './fristen.js';
import { TABELLEN } from './klassifikation.js';
import { praxisExportSchreiben } from '../lib/praxis-export.js';

const O = 'owner-1';
const DECKEL = 1000;
const id = (/** @type {string} */ p, /** @type {number} */ i) => `${p}-${String(i).padStart(5, '0')}`;
const reihe = (/** @type {number} */ n, /** @type {(i: number) => any} */ f) => Array.from({ length: n }, (_, i) => f(i));

/**
 * @param {Record<string, any[]>} tabellen
 * @param {{ dateien?: Record<string, string[]>, lesefehlerAb?: Record<string, number>, removeFehler?: string, beimAuflisten?: () => void, nachSeite?: (t: string) => void }} [o]
 */
function fakeDb(tabellen, { dateien = {}, lesefehlerAb = {}, removeFehler = '', beimAuflisten, nachSeite } = {}) {
  /** @type {string[]} */ const ablauf = [];
  /** @type {string[]} */ const ohneSortierung = [];
  const db = {
    ablauf, ohneSortierung, tabellen, dateien,
    rpc: async (/** @type {string} */ fn) => ({ data: fn === 'artefakt_owner_freeze', error: null }),
    from(/** @type {string} */ t) {
      /** @type {Array<(r: any) => boolean>} */ const f = [];
      let op = 'select'; let sort = false; let von = 0; let bis = DECKEL - 1; let einzeln = false; let blaettert = false; let weiter = false;
      /** @type {any} */ let werte = null;
      /** @type {any} */
      const q = {
        select() { return q; },
        delete() { op = 'delete'; return q; },
        update(/** @type {any} */ w) { op = 'update'; werte = w; return q; },
        upsert() { op = 'upsert'; return q; },
        eq(/** @type {string} */ k, /** @type {any} */ v) { f.push((r) => k.includes('.') || r[k] === v); return q; },
        in(/** @type {string} */ k, /** @type {any[]} */ v) {
          assert.ok(v.length <= 200, `${t}.${k}: ${v.length} Werte in einer URL`);
          const s = new Set(v); f.push((r) => s.has(r[k])); return q;
        },
        lt(/** @type {string} */ k, /** @type {any} */ v) { f.push((r) => r[k] < v); return q; },
        gt(/** @type {string} */ k, /** @type {any} */ v) { weiter = true; f.push((r) => r[k] > v); return q; },
        is(/** @type {string} */ k, /** @type {any} */ v) { f.push((r) => (r[k] ?? null) === v); return q; },
        not(/** @type {string} */ k) { f.push((r) => (r[k] ?? null) !== null); return q; },
        order(/** @type {string} */ k) { assert.equal(k, 'id'); sort = true; return q; },
        range(/** @type {number} */ a, /** @type {number} */ b) { von = a; bis = b; blaettert = true; return q; },
        limit(/** @type {number} */ n) { bis = von + n - 1; blaettert = true; return q; },
        maybeSingle() { einzeln = true; return q; },
        then(/** @type {any} */ ok, /** @type {any} */ nein) {
          const alle = tabellen[t] || [];
          const treffer = alle.filter((r) => f.every((p) => p(r)));
          let out;
          if (op === 'delete') {
            tabellen[t] = alle.filter((r) => !treffer.includes(r));
            if (treffer.length) ablauf.push(`zeile:${t}`);
            out = { data: null, error: null, count: treffer.length };
          } else if (op === 'update') {
            for (const r of treffer) Object.assign(r, werte);
            out = { data: null, error: null, count: treffer.length };
          } else if (op === 'upsert') out = { data: null, error: null };
          else if (einzeln) out = { data: treffer[0] || null, error: null };
          else if (lesefehlerAb[t] !== undefined && (weiter || von >= lesefehlerAb[t])) out = { data: null, error: { message: 'Lesefehler' } };
          else {
            if (blaettert && !sort) ohneSortierung.push(t);
            if (sort) treffer.sort((a, b) => (a.id < b.id ? -1 : 1));
            out = { data: treffer.slice(von, Math.min(bis, von + DECKEL - 1) + 1), error: null, count: treffer.length };
            if (blaettert) nachSeite?.(t);
          }
          return Promise.resolve(out).then(ok, nein);
        },
      };
      return q;
    },
    storage: { from: (/** @type {string} */ b) => ({
      list: async (/** @type {string} */ prefix, /** @type {any} */ { limit, offset = 0 }) => {
        const namen = [...new Set((dateien[b] || []).filter((p) => p.startsWith(`${prefix}/`)).map((p) => p.slice(prefix.length + 1)))];
        const eintraege = [...new Set(namen.map((n) => n.split('/')[0]))].sort()
          .map((name) => ({ name, id: namen.includes(name) ? name : null }));
        beimAuflisten?.();
        return { data: eintraege.slice(offset, offset + limit), error: null };
      },
      remove: async (/** @type {string[]} */ pfade) => {
        if (removeFehler && pfade.some((p) => p.includes(removeFehler))) return { data: null, error: { message: 'Speicher nicht erreichbar' } };
        ablauf.push(`datei:${pfade.length}`);
        dateien[b] = (dateien[b] || []).filter((p) => !pfade.includes(p));
        return { data: [], error: null };
      },
      download: async () => ({ data: new Blob(['x']), error: null }),
    }) },
  };
  return db;
}

test('bereinigeStorage: alle 2500 aufzubewahrenden Dateien bleiben, alle 1500 losen gehen (S-98)', async () => {
  const behalten = reihe(2500, (i) => `${O}/p/${id('beleg', i)}.pdf`);
  const lose = reihe(1500, (i) => `${O}/p/${id('lose', i)}.pdf`);
  const db = fakeDb({ patient_dokumente: behalten.map((p, i) => ({ id: id('d', i), owner_id: O, storage_path: p })) },
    { dateien: { 'patient-documents': [...lose, ...behalten] } });
  /** @type {string[]} */ const unerwartet = [];
  await bereinigeStorage(db, O, unerwartet, []);
  assert.deepEqual(unerwartet, []);
  assert.deepEqual(db.dateien['patient-documents'], behalten);
  assert.deepEqual(db.ohneSortierung, []);
});

test('bereinigeStorage: Lesefehler auf einer späteren Seite → in diesem Bucket wird nichts gelöscht', async () => {
  const behalten = reihe(1500, (i) => `${O}/p/${id('beleg', i)}.pdf`);
  const db = fakeDb({ patient_dokumente: behalten.map((p, i) => ({ id: id('d', i), owner_id: O, storage_path: p })) },
    { dateien: { 'patient-documents': [...behalten, `${O}/p/lose.pdf`] }, lesefehlerAb: { patient_dokumente: 1000 } });
  /** @type {string[]} */ const unerwartet = [];
  await bereinigeStorage(db, O, unerwartet, []);
  assert.deepEqual(unerwartet, ['storage:patient-documents']);
  assert.equal(db.dateien['patient-documents'].length, 1501);
});

test('bereinigeStorage: während des Auflistens hochgeladene Datei mit Eintrag bleibt', async () => {
  const neu = `${O}/p/neu.pdf`;
  /** @type {Record<string, any[]>} */ const tab = { patient_dokumente: [] };
  /** @type {Record<string, string[]>} */ const dateien = { 'patient-documents': [`${O}/a/lose.pdf`] };
  const db = fakeDb(tab, { dateien, beimAuflisten: () => {
    if (tab.patient_dokumente.length) return;
    dateien['patient-documents'].push(neu, `${O}/a/neu2.pdf`);
    tab.patient_dokumente.push({ id: 'd1', owner_id: O, storage_path: neu }, { id: 'd2', owner_id: O, storage_path: `${O}/a/neu2.pdf` });
  } });
  await bereinigeStorage(db, O, [], []);
  assert.deepEqual(dateien['patient-documents'], [neu, `${O}/a/neu2.pdf`]);
});

test('bereinigeStorage: zwischen zwei Seiten gelöschte Zeile lässt keine andere überspringen', async () => {
  const pfade = reihe(1500, (i) => `${O}/p/${id('beleg', i)}.pdf`);
  /** @type {Record<string, any[]>} */ const tab = { patient_dokumente: pfade.map((p, i) => ({ id: id('d', i), owner_id: O, storage_path: p })) };
  let einmal = true;
  const db = fakeDb(tab, { dateien: { 'patient-documents': [...pfade] }, nachSeite: (t) => {
    if (t === 'patient_dokumente' && einmal) { einmal = false; tab.patient_dokumente = tab.patient_dokumente.slice(1); }
  } });
  await bereinigeStorage(db, O, [], []);
  assert.deepEqual(db.dateien['patient-documents'], pfade);
});

test('kontoLoeschen: Behandeltes bleibt auch jenseits von 1000 Zeilen, Unbehandeltes geht vollständig', async () => {
  // 1200 offene Verordnungen; jede trägt zwei erledigte Sitzungen, nur die letzten 100 keine.
  const vos = reihe(1200, (i) => ({ id: id('vo', i), owner_id: O, status: 'issued', image_storage_path: `${O}/${id('vo', i)}.jpg` }));
  const sitzungen = reihe(2200, (i) => ({ id: id('s', i), prescription_id: id('vo', Math.floor(i / 2)), status: 'done' }));
  // 1300 Termine, an den letzten 1100 hängt eine Fahrt.
  const termine = reihe(1300, (i) => ({ id: id('t', i), owner_id: O }));
  const fahrten = reihe(1100, (i) => ({ id: id('f', i), owner_id: O, booking_id: id('t', i + 200) }));
  const leads = reihe(1100, (i) => ({ id: id('l', i), owner_id: O, email: 'x' }));
  const db = fakeDb({
    profiles: [{ id: O }], prescriptions: vos, prescription_sessions: sitzungen, bookings: termine, fahrten, leads,
    anamnese: [{ id: 'a', patient_id: id('l', 1099) }],
  }, { dateien: { prescriptions: vos.map((v) => v.image_storage_path) } });
  const erg = await kontoLoeschen(db, { ownerId: O, vorgangId: 'v' });
  assert.deepEqual(erg.unerwartet, []);
  assert.deepEqual(db.tabellen.prescriptions.map((v) => v.id), reihe(1100, (i) => id('vo', i)));
  assert.equal(db.dateien.prescriptions.length, 1100, 'Bild jeder behandelten Verordnung bleibt');
  assert.deepEqual(db.tabellen.bookings.map((t) => t.id), reihe(1100, (i) => id('t', i + 200)));
  assert.deepEqual(db.tabellen.leads.map((l) => [l.id, l.email]), [[id('l', 1099), null]]);
  assert.deepEqual(db.ohneSortierung, []);
});

test('kontoLoeschen: Lesefehler auf Seite 2 der Bezüge → keine Verordnung und kein Termin wird gelöscht', async () => {
  const db = fakeDb({
    profiles: [{ id: O }],
    prescriptions: reihe(50, (i) => ({ id: id('vo', i), owner_id: O, status: 'issued' })),
    prescription_sessions: reihe(1500, (i) => ({ id: id('s', i), prescription_id: id('vo', 0), booking_id: id('t', 0), status: 'done' })),
    bookings: reihe(5, (i) => ({ id: id('t', i), owner_id: O })),
  }, { lesefehlerAb: { prescription_sessions: 1000 } });
  const erg = await kontoLoeschen(db, { ownerId: O, vorgangId: 'v' });
  assert.equal(db.tabellen.prescriptions.length, 50);
  assert.equal(db.tabellen.bookings.length, 5);
  assert.ok(erg.unerwartet.includes('bookings'));
});

test('Praxisexport: Dokumentpfade jenseits von 1000 Zeilen, sortiert gelesen', async () => {
  const db = fakeDb({ patient_dokumente: reihe(2100, (i) => ({ id: id('d', i), owner_id: O, storage_path: `${O}/${id('d', i)}.pdf` })) });
  const m = await praxisExportSchreiben(db, { ownerId: O, istKutu: true, schreibe: () => {} });
  assert.equal(m.dokumente.length, 2100);
  assert.deepEqual(db.ohneSortierung, []);
});

// ── S-99 ──────────────────────────────────────────────────────────────────────
const JETZT = Date.parse('2026-12-24T00:00:00Z');
const ALT = '2026-01-01T00:00:00Z';
const tabellen = TABELLEN.filter((t) => t.table === 'booking_requests');
const anfrage = (/** @type {string} */ i, /** @type {any} */ mehr = {}) => ({ id: i, owner_id: O, status: 'declined', created_at: ALT, dokument_pfad: `${O}/anfragen/${i}.pdf`, ...mehr });

test('Frist: erst die Beilage, dann die Zeile; Angenommenes, Neues und Zeilen ohne Beilage richtig behandelt', async () => {
  const abgelaufen = reihe(250, (i) => anfrage(id('r', i)));
  const bleibt = [anfrage('x-approved', { status: 'approved' }), anfrage('x-neu', { created_at: '2026-12-20T00:00:00Z' })];
  const db = fakeDb({ booking_requests: [...abgelaufen, anfrage('ohne', { dokument_pfad: null }), ...bleibt] },
    { dateien: { 'patient-documents': [...abgelaufen, ...bleibt].map((r) => r.dokument_pfad) } });
  assert.deepEqual(await fristenSchritt(db, { tabellen, jetzt: JETZT }), [{ table: 'booking_requests', geloescht: 251 }]);
  assert.deepEqual(db.tabellen.booking_requests, bleibt);
  assert.deepEqual(db.dateien['patient-documents'], bleibt.map((r) => r.dokument_pfad));
  assert.deepEqual(db.ablauf, ['zeile:booking_requests', ...reihe(3, (i) => [`datei:${i < 2 ? 100 : 50}`, 'zeile:booking_requests']).flat()]);
});

test('Frist: Speicherfehler → Zeile bleibt, Fehler gemeldet, nächster Lauf holt nach', async () => {
  // Das erste Paket scheitert, das zweite läuft trotzdem.
  const kaputt = fakeDb({ booking_requests: reihe(150, (i) => anfrage(id('r', i))) }, { removeFehler: id('r', 0) });
  const [r] = await fristenSchritt(kaputt, { tabellen, jetzt: JETZT });
  assert.match(String(r.fehler), /Datei nicht gelöscht: Speicher nicht erreichbar/);
  assert.equal(kaputt.tabellen.booking_requests.length, 100);
  const heil = fakeDb(kaputt.tabellen);
  assert.deepEqual(await fristenSchritt(heil, { tabellen, jetzt: JETZT }), [{ table: 'booking_requests', geloescht: 100 }]);
});

test('Frist: nach einem Fehler wartet der Lauf eine Stunde, dann versucht er es erneut', async () => {
  const db = fakeDb({ booking_requests: [anfrage('r1')] }, { removeFehler: 'r1' });
  let uhr = JETZT + 3_600_000;
  /** @type {string[]} */ const zeilen = [];
  const h = starteFristen({ supabase: db, env: {}, jetzt: () => uhr, log: { log: (z) => { zeilen.push(z); } },
    timer: /** @type {any} */ ({ setTimeout: () => null, setInterval: () => null }) });
  const fehler = () => zeilen.filter((z) => z.includes('booking_requests: FEHLER')).length;
  await h?.tick();
  uhr += 60_000;
  await h?.tick();
  assert.equal(fehler(), 1);
  uhr += 3_600_000;
  await h?.tick();
  assert.equal(fehler(), 2);
});

test('Frist: nur die eigene Beilage; Pfad auf andere Datei oder Praxis löscht nichts und wird gemeldet', async () => {
  const pfade = [`${O}/p1/befund.pdf`, 'owner-2/anfragen/r2.pdf', `${O}/anfragen/../p1/x.pdf`, `${O}/anfragen/r-anders.pdf`];
  const db = fakeDb({ booking_requests: [...pfade.map((p, i) => anfrage(`r${i + 1}`, { dokument_pfad: p })), anfrage('r9')] },
    { dateien: { 'patient-documents': [...pfade, `${O}/anfragen/r9.pdf`] } });
  const [r] = await fristenSchritt(db, { tabellen, jetzt: JETZT });
  assert.match(String(r.fehler), /4 Zeile\(n\) mit unerwartetem Dateipfad/);
  assert.deepEqual(db.dateien['patient-documents'], pfade);
  assert.equal(db.tabellen.booking_requests.length, 4);
});
